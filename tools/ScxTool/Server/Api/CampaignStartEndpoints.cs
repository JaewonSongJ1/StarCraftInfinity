using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace ScxTool;

// Endpoints: /api/start-campaign, /api/switch-race (T067: split from HandleRequest).
public static partial class CampaignServer
{
    /// <summary>
    /// Online only accounts make missions (T106, the user 2026-12-24): anyone else gets 401 login_required. True when
    /// refused. Local play (no online mode) is not asked to sign in.
    /// </summary>
    private static bool RefuseWithoutLogin(HttpContext ctx, string userId)
    {
        if (!IsOnlineCloudMode || AiRuntimePolicy.IsAccount(userId)) return false;
        WriteJson(ctx.Response, 401, new { ok = false, error = "login_required", message = "로그인하면 캠페인을 시작하고 미션을 만들 수 있습니다." });
        return true;
    }

    /// <summary>/api/start-campaign, /api/switch-race. True when the request was one of them and is answered.</summary>
    private static bool HandleCampaignStartRoutes(RequestScope r)
    {
        var (ctx, workspaceRoot, webRoot, statePath, settingsPath, replaysDir, path, method, userId, isLocalUser, settings, lastReplayPath, mapsDirExists, installDirExists) = r;

        if (method == "POST" && path == "/api/start-campaign")
        {
            if (RefuseWithoutLogin(ctx, userId)) return true;
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body)
                ? new JsonObject()
                : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());

            string scenarioId = StrategicMapEngine.SanitizeId(req["scenarioId"]?.GetValue<string>() ?? StrategicMapEngine.DefaultScenarioId);
            string rawRace = req["race"]?.GetValue<string>() ?? "Zerg";
            string playerRace = MissionSpecCompiler.NormalizeRace(rawRace);
            string missionLimitRaw = req["missionLimit"]?.ToString() ?? "10";
            int? missionLimit = int.TryParse(missionLimitRaw, out int ml) && ml > 0 ? ml : null;
            bool enableVoice = req["enableVoice"]?.GetValue<bool>() ?? false;
            string? mapImageBase64 = req["mapImageBase64"]?.GetValue<string>();

            var (baseMapsDir, allBaseMaps, _) = FindBaseMaps(workspaceRoot, settings);
            bool simulateMapBuild = allBaseMaps.Count == 0;
            if (simulateMapBuild && !_debugMode)
            {
                WriteJson(ctx.Response, 500, new { ok = false, error = MissingBaseMapsError });
                return true;
            }

            var scDef = StrategicMapEngine.LoadScenario(workspaceRoot, scenarioId);
            if (scDef == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"시나리오 정본(scenario.json)을 찾을 수 없습니다: {scenarioId}" });
                return true;
            }
            if (scDef.InDevelopment)
            {
                // On hold (T062, the user 2026-12-23): no new campaign; a saved one still opens and goes on.
                WriteJson(ctx.Response, 409, new { ok = false, code = "scenario_in_development", error = $"{scDef.Name} 시나리오는 개발 중이라 새 캠페인을 시작할 수 없습니다. 저장된 캠페인은 그대로 이어서 할 수 있습니다." });
                return true;
            }

            var swTotal = Stopwatch.StartNew();
            var aiResStart = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, AiRuntimePolicy.Charge.Mission);
            var effStartSettings = aiResStart.Settings;
            // Initialize per-scenario Single Source of Truth + generate Turn 1 Holistic TurnPlan
            // T133: a fixed seed for the start layout, in debug mode only (tests); otherwise a new one each campaign.
            int? startSeed = _debugMode && req["startSeed"] is JsonValue sv && sv.TryGetValue<int>(out int seedVal) && seedVal > 0 ? seedVal : null;
            var (world, choices, chronicle) = StrategicMapEngine.InitializeCampaign(workspaceRoot, scDef, playerRace, missionLimitRaw, enableVoice, userId, startSeed);
            scDef = StrategicMapEngine.ForWorld(workspaceRoot, scDef, world); // T048
            // T133: the page drew its map picture from the written layout; a drawn layout differs, so the AI does not get it.
            if (world.StartLayout == "varied") mapImageBase64 = null;
            var swStep = Stopwatch.StartNew();
            var turnPlan = TurnDirector.GenerateTurnPlan(workspaceRoot, effStartSettings, scDef, world, choices, chronicle, mapImageBase64);
            long turnDirectorMs = swStep.ElapsedMilliseconds;
            world.CurrentTurnPlan = turnPlan;

            var chosenOffer = turnPlan.MissionOffers.FirstOrDefault(o => o.NodeId.Equals(world.SelectedNodeId, StringComparison.OrdinalIgnoreCase))
                ?? turnPlan.MissionOffers.FirstOrDefault()
                ?? new MissionOffer
                {
                    NodeId = world.SelectedNodeId ?? scDef.Nodes.First().Id,
                    NodeName = scDef.Nodes.FirstOrDefault(n => n.Id == world.SelectedNodeId)?.Name ?? "초기 상륙 거점",
                    Title = $"{scDef.Name} EP01_M01: 첫 교두보",
                    MissionType = "annihilation",
                    MissionTypeLabel = "전면 섬멸전",
                    ArchetypeLabel = "개전 교두보 확보",
                    Overview = $"{scDef.Name} 전선의 첫 교두보를 확보하는 상륙 작전입니다."
                };
            // Opening mission (M01) is always clean warmup annihilation unless TurnDirector picked a grounded opening
            if (chosenOffer.MissionType is "ally_rescue_defense" or "three_way_choice")
            {
                chosenOffer.MissionType = "annihilation";
                chosenOffer.MissionTypeLabel = "전면 섬멸전";
                MissionComposition.Refit(scDef, world, chosenOffer, DifficultyRules.Load(workspaceRoot));   // T121
            }
            world.SelectedNodeId = chosenOffer.NodeId;
            foreach (var n in world.Nodes) n.Flashpoint = n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase);

            var startNodeDef = scDef.Nodes.FirstOrDefault(n => n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase));
            var (pickedBaseMap, baseMapReason) = simulateMapBuild
                ? ("(debug_mock_map).scx", "디버그 모의 (맵 없음)")
                : PickBaseMap(baseMapsDir, allBaseMaps, null, startNodeDef, chosenOffer.MissionType, Random.Shared.Next(1 << 20),
                    1, StrategicMapEngine.ParseNumericLimit(world.MissionLimit), chosenOffer.MissionRole);
            if (!simulateMapBuild) OnlineMapPool.Prefetch(workspaceRoot, baseMapsDir, pickedBaseMap);   // T181: comes down while the AI writes
            string missionId = "EP01_M01";
            string fileName = MissionFileName(1, playerRace, chosenOffer.MissionType);
            string deployFolder = ScenarioDeployFolder(scDef, scenarioId);
            string deployDir = GetDeployDir(settings, deployFolder);

            swStep.Restart();
            var compiled = MissionSpecCompiler.Compile(
                workspaceRoot, effStartSettings, scDef, world, chosenOffer,
                missionId, fileName, pickedBaseMap,
                missionNum: 1, missionLimit: missionLimit,
                mapTiles: BaseMapTiles(baseMapsDir, pickedBaseMap));
            long aiCompileMs = swStep.ElapsedMilliseconds;
            var spec = compiled.Spec;
            spec.VictoryCode = WarVictoryCode(world);   // T192: none when the first mission is the last
            var aiResult = compiled.AiCreative;
            // T106, T163: one of the day's missions counts only when the AI made the mission (its script, not the built-in one)
            aiResStart.FinishMission(aiResult.UsedAi && aiResult.ScriptOutcome != "fallback", aiResult.ErrorKind);

            string genSpecDir = Path.Combine(workspaceRoot, "campaign", "generated_specs");
            string scSpecDir = StrategicMapEngine.GetStore(workspaceRoot).GetGeneratedSpecsDir(userId, scenarioId);
            Directory.CreateDirectory(scSpecDir);
            string specJsonText = JsonSerializer.Serialize(spec, PrettyJson);
            if (isLocalUser)
            {
                Directory.CreateDirectory(genSpecDir);
                File.WriteAllText(Path.Combine(genSpecDir, $"{missionId}_{playerRace}.json"), specJsonText, Utf8NoBom);
            }
            File.WriteAllText(Path.Combine(scSpecDir, $"{missionId}_{playerRace}.json"), specJsonText, Utf8NoBom);

            string? wavDir = null;
            string voiceNote = "";
            long voiceMs = 0;
            if (enableVoice && !simulateMapBuild)
            {
                swStep.Restart();
                var (okVoice, vDir, vMsg) = TryGenerateBriefingVoices(workspaceRoot, missionId, playerRace, spec, null);
                voiceMs = swStep.ElapsedMilliseconds;
                if (okVoice) wavDir = vDir;
                else voiceNote = $" ({vMsg})";
            }

            Dictionary<int, string> assignedCorners;
            string? deployWarning = null;
            long scxSizeBytes = 0;
            string downloadUrl = "";
            long scxBuildMs = 0;
            if (simulateMapBuild)
            {
                assignedCorners = CreateSimulatedCorners(spec.Players);
                DebugLog($"[디버그 모의] 베이스 맵(base_maps)이 없어 {missionId}의 .scx 생성을 건너뜀");
            }
            else
            {
                swStep.Restart();
                string? safeDeployDir = !IsOnlineCloudMode ? TryEnsureDeployDir(settings, deployDir, out deployWarning) : null;
                (assignedCorners, scxSizeBytes) = BuildAndStoreMission(
                    workspaceRoot, userId, scenarioId, spec, baseMapsDir!, wavDir, safeDeployDir, fileName);
                pickedBaseMap = ActualBaseMap(spec, pickedBaseMap, null, ref baseMapReason);
                downloadUrl = BuildMissionDownloadUrl(scenarioId, fileName);
                scxBuildMs = swStep.ElapsedMilliseconds;
            }
            long totalMs = swTotal.ElapsedMilliseconds;
            Console.WriteLine($"[성능] 캠페인 시작 ({scenarioId}) | 총 {totalMs}ms | 전황 분석 AI {turnDirectorMs}ms | 미션 브리핑 AI {aiCompileMs}ms | 음성 {voiceMs}ms | 맵 빌드 {scxBuildMs}ms | {AiQualityLabel(effStartSettings)} | {AiCallLabel("전황 분석", turnPlan.UsedAi, turnPlan.Model, effStartSettings, AiQuality.Use.TurnPlan)} | {MissionCallLabel(aiResult, effStartSettings)}");

            string p1Clock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(0, "SW"));

            world.UsedMaps = new List<string> { pickedBaseMap };
            world.CampaignPhase = "ready_to_play";
            world.CurrentMission = new CurrentMissionRuntime
            {
                Id = missionId,
                Title = spec.Title,
                File = $"output/{fileName}",
                FileName = fileName,
                DownloadUrl = downloadUrl,
                ScxSizeBytes = scxSizeBytes,
                SpecFile = $"campaign/scenarios/{scenarioId}/generated_specs/{missionId}_{playerRace}.json",
                BaseMap = pickedBaseMap,
                StartClock = p1Clock,
                Race = playerRace,
                NodeId = chosenOffer.NodeId,
                NodeName = chosenOffer.NodeName,
                MissionType = spec.MissionType,
                BattleType = chosenOffer.BattleType,
                ChoiceTag = chosenOffer.ChoiceTag,
                DiplomacyTargetFactionId = chosenOffer.DiplomacyTargetFactionId,
                DiplomacyDelta = chosenOffer.DiplomacyDelta,
                EffectId = chosenOffer.EffectId,
                EffectPreview = chosenOffer.EffectPreview,
                PrimaryObjective = compiled.PrimaryObjectiveSummary,
                OptionalObjective = compiled.OptionalObjectiveSummary,
                AssignedCorners = assignedCorners,
                SlotFactionIds = compiled.SlotFactionIds,
                GeneratedAtUtc = DateTime.UtcNow.ToString("o"),
                Status = "ReadyToPlay",
                VictoryCode = KeptVictoryCode(spec.VictoryCode, !simulateMapBuild),
                VictoryCodeCheck = VictoryCodeCheck.Of(KeptVictoryCode(spec.VictoryCode, !simulateMapBuild))   // T196: made once, kept with it
            };
            var targetNodeRt = world.Nodes.FirstOrDefault(n => n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase));
            if (targetNodeRt != null) targetNodeRt.File = fileName;
            StrategicMapEngine.SaveWorldState(workspaceRoot, world, userId);
            aiResStart.CommitMission();   // T106 review 3: the day's mission counts once the mission is saved (T163)

            // Sync legacy campaign_state.json for backwards compatibility (local single-user mode only)
            var state = isLocalUser ? SyncLegacyStateJson(statePath, world) : new JsonObject();

            DebugLog($"미션 시작: {missionId} | 시나리오={scenarioId} | 미션 유형={spec.MissionType} | 파일={fileName} | 시작 위치={p1Clock} | 종족={playerRace} | 난이도=Tier{compiled.DifficultyTier} | {AiQualityLabel(effStartSettings)} | {AiCallLabel("전황 분석", turnPlan.UsedAi, turnPlan.Model, effStartSettings, AiQuality.Use.TurnPlan)} | {MissionCallLabel(aiResult, effStartSettings)} | 맵={MapLogLabel(simulateMapBuild)}{voiceNote}");
            string startMsg = simulateMapBuild
                ? (turnPlan.UsedAi || aiResult.UsedAi ? $"미션이 생성되었습니다. (AI: {turnPlan.Model} · 디버그 시뮬레이션)" : "미션이 생성되었습니다. (디버그 시뮬레이션 — 기본 맵 미설치)")
                : (turnPlan.UsedAi || aiResult.UsedAi ? $"미션이 생성되었습니다. (AI: {turnPlan.Model})" : "미션이 생성되었습니다.");

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                debug = _debugMode,
                simulated = simulateMapBuild,
                aiUsed = turnPlan.UsedAi || aiResult.UsedAi,
                aiProvider = aiResult.UsedAi ? aiResult.Provider : turnPlan.UsedAi ? turnPlan.Provider : aiResult.Provider,   // T102: the mission's model first (the turn plan may use the light one)
                aiModel = aiResult.UsedAi ? aiResult.Model : turnPlan.UsedAi ? turnPlan.Model : aiResult.Model,
                aiNote = aiResult.Note,
                missionId,
                missionTitle = spec.Title,
                missionType = spec.MissionType,
                difficultyTier = compiled.DifficultyTier,   // T052: the rule table tier the enemy was built for
                missionRole = chosenOffer.MissionRole,
                missionTypeLabel = StrategicMapEngine.GetMissionTypeLabelKo(spec.MissionType),
                fileName,
                downloadUrl,
                scxSizeBytes,
                baseMap = pickedBaseMap,
                baseMapReason,
                deployFolder,
                deployPath = Path.Combine(deployDir, fileName),
                deployWarning,
                mapsDirMissing = mapsDirExists == false,
                startClock = p1Clock,
                race = playerRace,
                enableVoice,
                missionLimit = missionLimitRaw,
                message = startMsg,
                aiMode = aiResStart.Mode,
                aiSource = aiResStart.AiSource,   // T106
                aiSourceReason = aiResStart.AiSourceReason,   // T107
                serverAi = aiResStart.ServerAi,   // T163
                aiQuotaExceeded = aiResStart.QuotaExceeded,
                aiNotice = aiResStart.Notice,
                perf = new { totalMs, turnDirectorMs, aiCompileMs, voiceMs, scxBuildMs },
                worldState = world,
                choices,
                chronicle,
                turnPlan,
                state
            });
            return true;
        }

        if (method == "POST" && path == "/api/switch-race")
        {
            if (RefuseWithoutLogin(ctx, userId)) return true;
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body)
                ? new JsonObject()
                : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());

            var legacyState = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();

            string scenarioId = StrategicMapEngine.SanitizeId(
                req["scenarioId"]?.GetValue<string>()
                ?? legacyState["scenarioId"]?.GetValue<string>()
                ?? StrategicMapEngine.DefaultScenarioId);
            string newRace = MissionSpecCompiler.NormalizeRace(req["race"]?.GetValue<string>() ?? "Terran");
            string missionLimitRaw = req["missionLimit"]?.ToString() ?? "10";
            int? missionLimit = int.TryParse(missionLimitRaw, out int ml) && ml > 0 ? ml : null;
            bool enableVoice = req["enableVoice"]?.GetValue<bool>()
                ?? (legacyState["enableVoice"]?.GetValue<bool>() ?? false);
            string? mapImageBase64 = req["mapImageBase64"]?.GetValue<string>();

            var (baseMapsDir, allBaseMaps, _) = FindBaseMaps(workspaceRoot, settings);
            bool simulateMapBuild = allBaseMaps.Count == 0;
            if (simulateMapBuild && !_debugMode)
            {
                WriteJson(ctx.Response, 500, new { ok = false, error = MissingBaseMapsError });
                return true;
            }

            var scDef = StrategicMapEngine.LoadScenario(workspaceRoot, scenarioId);
            if (scDef == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"시나리오 정본을 찾을 수 없습니다: {scenarioId}" });
                return true;
            }

            // T181: the campaign's world, choices and chronicle in one go (three reads at once, not one after another)
            using var readAhead = StrategicMapEngine.GetStore(workspaceRoot).ReadAhead(userId, scenarioId);
            var existingWorld = StrategicMapEngine.LoadWorldState(workspaceRoot, scenarioId, userId);
            if (existingWorld == null && scDef.InDevelopment)
            {
                // Without a save this would start a new campaign: refused as start-campaign refuses it (T070).
                WriteJson(ctx.Response, 409, new { ok = false, code = "scenario_in_development", error = $"{scDef.Name} 시나리오는 개발 중이라 새 캠페인을 시작할 수 없습니다. 저장된 캠페인은 그대로 이어서 할 수 있습니다." });
                return true;
            }
            var aiResSw = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, AiRuntimePolicy.Charge.Mission);
            var effSwSettings = aiResSw.Settings;
            string oldRace = existingWorld?.PlayerRace ?? MissionSpecCompiler.NormalizeRace(legacyState["playerRace"]?.GetValue<string>() ?? "Terran");
            CampaignWorldState world;
            PlayerChoiceLedger choices;
            WarChronicle chronicle;
            string contextNote;

            if (existingWorld != null)
            {
                (world, choices, chronicle, contextNote) = StrategicMapEngine.SwitchRace(workspaceRoot, StrategicMapEngine.ForWorld(workspaceRoot, scDef, existingWorld), existingWorld, newRace, missionLimitRaw, enableVoice, userId);
            }
            else
            {
                (world, choices, chronicle) = StrategicMapEngine.InitializeCampaign(workspaceRoot, scDef, newRace, missionLimitRaw, enableVoice, userId);
                contextNote = $"{StrategicMapEngine.GetFactionForRace(scDef, newRace).Name}의 새 작전을 개시합니다.";
                if (world.StartLayout == "varied") mapImageBase64 = null;   // T133, as in start-campaign
            }

            scDef = StrategicMapEngine.ForWorld(workspaceRoot, scDef, world); // T048
            var turnPlan = TurnDirector.GenerateTurnPlan(workspaceRoot, effSwSettings, scDef, world, choices, chronicle, mapImageBase64, contextNote);
            world.CurrentTurnPlan = turnPlan;

            var chosenOffer = turnPlan.MissionOffers.FirstOrDefault(o => o.NodeId.Equals(world.SelectedNodeId, StringComparison.OrdinalIgnoreCase))
                ?? turnPlan.MissionOffers.FirstOrDefault()
                ?? new MissionOffer
                {
                    NodeId = world.SelectedNodeId ?? scDef.Nodes.First().Id,
                    NodeName = req["nodeName"]?.GetValue<string>() ?? "핵심 전선 거점",
                    Title = $"{scDef.Name} 반격 작전",
                    MissionType = "annihilation",
                    MissionTypeLabel = "전면 섬멸전",
                    ArchetypeLabel = "전선 역습 공세",
                    Overview = contextNote
                };
            world.SelectedNodeId = chosenOffer.NodeId;
            foreach (var n in world.Nodes) n.Flashpoint = n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase);

            int switchIndex = world.History.Count + 1;
            string missionId = $"SW{switchIndex:D2}_M01";
            string fileName = MissionFileName(EpisodeNumber(world), newRace, chosenOffer.MissionType);
            string deployFolder = ScenarioDeployFolder(scDef, scenarioId);
            string deployDir = GetDeployDir(settings, deployFolder);
            var switchNodeDef = scDef.Nodes.FirstOrDefault(n => n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase));
            var (pickedBaseMap, baseMapReason) = simulateMapBuild
                ? ("(debug_mock_map).scx", "디버그 모의 (맵 없음)")
                : PickBaseMap(baseMapsDir, allBaseMaps, world.UsedMaps, switchNodeDef, chosenOffer.MissionType, switchIndex * 7919 + world.UsedMaps.Count,
                    world.CompletedMissions + 1, StrategicMapEngine.ParseNumericLimit(world.MissionLimit), chosenOffer.MissionRole);
            if (!simulateMapBuild) RememberUsedMap(world.UsedMaps, pickedBaseMap);
            if (!simulateMapBuild) OnlineMapPool.Prefetch(workspaceRoot, baseMapsDir, pickedBaseMap);   // T181: comes down while the AI writes

            var compiled = MissionSpecCompiler.Compile(
                workspaceRoot, effSwSettings, scDef, world, chosenOffer,
                missionId, fileName, pickedBaseMap,
                missionNum: 1, missionLimit: missionLimit,
                previousBattleSummary: contextNote,
                mapTiles: BaseMapTiles(baseMapsDir, pickedBaseMap));
            var spec = compiled.Spec;
            spec.VictoryCode = WarVictoryCode(world);   // T192: a new file, a new code; none in the campaign's last mission
            var aiResult = compiled.AiCreative;
            // T106, T163: one of the day's missions counts only when the AI made the mission (its script, not the built-in one)
            aiResSw.FinishMission(aiResult.UsedAi && aiResult.ScriptOutcome != "fallback", aiResult.ErrorKind);

            string genSpecDir = Path.Combine(workspaceRoot, "campaign", "generated_specs");
            string scSpecDir = StrategicMapEngine.GetStore(workspaceRoot).GetGeneratedSpecsDir(userId, scenarioId);
            Directory.CreateDirectory(scSpecDir);
            string specJsonText = JsonSerializer.Serialize(spec, PrettyJson);
            if (isLocalUser)
            {
                Directory.CreateDirectory(genSpecDir);
                File.WriteAllText(Path.Combine(genSpecDir, $"{missionId}_{newRace}.json"), specJsonText, Utf8NoBom);
            }
            File.WriteAllText(Path.Combine(scSpecDir, $"{missionId}_{newRace}.json"), specJsonText, Utf8NoBom);

            string? wavDir = null;
            if (enableVoice && !simulateMapBuild)
            {
                var (okVoice, vDir, _) = TryGenerateBriefingVoices(workspaceRoot, missionId, newRace, spec, null);
                if (okVoice) wavDir = vDir;
            }

            Dictionary<int, string> assignedCorners;
            string? deployWarning = null;
            long scxSizeBytes = 0;
            string downloadUrl = "";
            if (simulateMapBuild)
            {
                assignedCorners = CreateSimulatedCorners(spec.Players);
                DebugLog($"[디버그 모의] 베이스 맵이 없어 종족 변경 미션 {missionId}의 .scx 생성을 건너뜀");
            }
            else
            {
                string? safeDeployDir = !IsOnlineCloudMode ? TryEnsureDeployDir(settings, deployDir, out deployWarning) : null;
                (assignedCorners, scxSizeBytes) = BuildAndStoreMission(
                    workspaceRoot, userId, scenarioId, spec, baseMapsDir!, wavDir, safeDeployDir, fileName, world.UsedMaps);
                pickedBaseMap = ActualBaseMap(spec, pickedBaseMap, world.UsedMaps, ref baseMapReason);
                downloadUrl = BuildMissionDownloadUrl(scenarioId, fileName);
            }

            string p1Clock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(0, "SW"));

            world.CampaignPhase = "ready_to_play";
            world.CurrentMission = new CurrentMissionRuntime
            {
                Id = missionId,
                Title = spec.Title,
                File = $"output/{fileName}",
                FileName = fileName,
                DownloadUrl = downloadUrl,
                ScxSizeBytes = scxSizeBytes,
                SpecFile = $"campaign/scenarios/{scenarioId}/generated_specs/{missionId}_{newRace}.json",
                BaseMap = pickedBaseMap,
                StartClock = p1Clock,
                Race = newRace,
                NodeId = chosenOffer.NodeId,
                NodeName = chosenOffer.NodeName,
                MissionType = spec.MissionType,
                BattleType = chosenOffer.BattleType,
                ChoiceTag = chosenOffer.ChoiceTag,
                DiplomacyTargetFactionId = chosenOffer.DiplomacyTargetFactionId,
                DiplomacyDelta = chosenOffer.DiplomacyDelta,
                EffectId = chosenOffer.EffectId,
                EffectPreview = chosenOffer.EffectPreview,
                PrimaryObjective = compiled.PrimaryObjectiveSummary,
                OptionalObjective = compiled.OptionalObjectiveSummary,
                AssignedCorners = assignedCorners,
                SlotFactionIds = compiled.SlotFactionIds,
                GeneratedAtUtc = DateTime.UtcNow.ToString("o"),
                Status = "ReadyToPlay",
                VictoryCode = KeptVictoryCode(spec.VictoryCode, !simulateMapBuild),
                VictoryCodeCheck = VictoryCodeCheck.Of(KeptVictoryCode(spec.VictoryCode, !simulateMapBuild))   // T196: made once, kept with it
            };
            var tn = world.Nodes.FirstOrDefault(n => n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase));
            if (tn != null) tn.File = fileName;
            StrategicMapEngine.SaveWorldState(workspaceRoot, world, userId);
            aiResSw.CommitMission();   // T106 review 3

            var state = isLocalUser ? SyncLegacyStateJson(statePath, world) : new JsonObject();
            string pFactionName = StrategicMapEngine.GetFaction(scDef, world.PlayerFactionId).Name;
            string msg = oldRace != newRace
                ? $"{pFactionName}({newRace})로 전환되어 새 미션이 생성되었습니다."
                : $"{pFactionName}({newRace}) 새 미션이 생성되었습니다.";
            if (turnPlan.UsedAi || aiResult.UsedAi) msg += $" (AI: {turnPlan.Model})";
            else if (simulateMapBuild) msg += " (디버그 시뮬레이션)";

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                debug = _debugMode,
                simulated = simulateMapBuild,
                aiUsed = turnPlan.UsedAi || aiResult.UsedAi,
                aiProvider = aiResult.UsedAi ? aiResult.Provider : turnPlan.UsedAi ? turnPlan.Provider : aiResult.Provider,   // T102: the mission's model first (the turn plan may use the light one)
                aiModel = aiResult.UsedAi ? aiResult.Model : turnPlan.UsedAi ? turnPlan.Model : aiResult.Model,
                aiSource = aiResSw.AiSource,   // T106
                aiSourceReason = aiResSw.AiSourceReason,   // T107
                serverAi = aiResSw.ServerAi,   // T163
                missionId,
                missionTitle = spec.Title,
                missionType = spec.MissionType,
                difficultyTier = compiled.DifficultyTier,   // T052: the rule table tier the enemy was built for
                missionRole = chosenOffer.MissionRole,
                missionTypeLabel = StrategicMapEngine.GetMissionTypeLabelKo(spec.MissionType),
                fileName,
                downloadUrl,
                scxSizeBytes,
                baseMap = pickedBaseMap,
                baseMapReason,
                deployFolder,
                deployPath = Path.Combine(deployDir, fileName),
                deployWarning,
                mapsDirMissing = mapsDirExists == false,
                startClock = p1Clock,
                race = newRace,
                missionLimit = missionLimitRaw,
                message = msg,
                worldState = world,
                choices,
                chronicle,
                turnPlan,
                state
            });
            return true;
        }

        return false;
    }
}
