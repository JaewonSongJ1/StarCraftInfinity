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

// Endpoints: /api/debug-simulate-win, /api/complete-mission, /api/generate-next-mission (T067: split from HandleRequest).
public static partial class CampaignServer
{
    /// <summary>/api/debug-simulate-win, /api/complete-mission, /api/generate-next-mission. True when the request was one of them and is answered.</summary>
    private static bool HandleCampaignProgressRoutes(RequestScope r)
    {
        var (ctx, workspaceRoot, webRoot, statePath, settingsPath, replaysDir, path, method, userId, isLocalUser, settings, lastReplayPath, mapsDirExists, installDirExists) = r;

        if (method == "POST" && path == "/api/debug-simulate-win")
        {
            if (!_debugMode)
            {
                WriteJson(ctx.Response, 403, new { ok = false, error = "디버깅 모드(-debug=True)에서만 사용할 수 있습니다." });
                return true;
            }
            var state = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();
            var curMission = state["currentMission"]?.AsObject() ?? new JsonObject();
            string curId = curMission["id"]?.GetValue<string>() ?? "EP01_M01";
            string curTitle = curMission["title"]?.GetValue<string>() ?? curId;

            int enemyOrders = Random.Shared.Next(80, 185);
            double apm = Math.Round(115 + Random.Shared.NextDouble() * 55, 1);
            string durationFormatted = $"{Random.Shared.Next(7, 15):D2}:{Random.Shared.Next(0, 60):D2}";

            string liveBfPathDbg = LiveBattlefieldPath(workspaceRoot, userId);
            var liveSnapshotDbg = new JsonObject
            {
                ["updatedAtUtc"] = DateTime.UtcNow.ToString("o"),
                ["pendingUpdate"] = true,
                ["source"] = "debug_simulated",
                ["missionId"] = curId,
                ["missionTitle"] = curTitle,
                ["outcome"] = "victory",
                ["duration"] = durationFormatted,
                ["apm"] = apm,
                ["enemyOrders"] = enemyOrders,
                ["replayFile"] = "(debug simulated)"
            };
            WriteLiveBattlefield(liveBfPathDbg, liveSnapshotDbg);
            DebugLog($"[디버그 승리] {curId} 승리 결과 기록 (경기 시간={durationFormatted}, APM={apm}, 적 명령 수={enemyOrders}) → '전장 상황 업데이트' 대기");

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                debug = true,
                message = "승리 결과가 기록되었습니다. 이제 '전장 상황 업데이트' 버튼을 눌러주세요."
            });
            return true;
        }

        if (method == "POST" && path == "/api/complete-mission")
        {
            JsonObject? reqBody = null;
            try
            {
                using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
                string rawBody = reader.ReadToEnd();
                if (!string.IsNullOrWhiteSpace(rawBody))
                    reqBody = JsonNode.Parse(rawBody)?.AsObject();
            }
            catch { }

            string outcome = reqBody?["outcome"]?.GetValue<string>() ?? QueryValue(ctx, "outcome") ?? "victory";
            string mode = reqBody?["mode"]?.GetValue<string>() ?? QueryValue(ctx, "mode") ?? "analyze";
            bool debugWin = string.Equals(QueryValue(ctx, "debugWin"), "true", StringComparison.OrdinalIgnoreCase);
            string missionLimitRaw = reqBody?["missionLimit"]?.ToString() ?? QueryValue(ctx, "missionLimit") ?? "infinite";
            string? mapImageBase64 = reqBody?["mapImageBase64"]?.GetValue<string>();

            if (debugWin && !_debugMode)
            {
                WriteJson(ctx.Response, 403, new { ok = false, error = "디버깅 모드(-debug=True)에서만 사용할 수 있습니다." });
                return true;
            }

            var legacyState = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();
            string scenarioId = StrategicMapEngine.SanitizeId(
                reqBody?["scenarioId"]?.GetValue<string>()
                ?? QueryValue(ctx, "scenarioId")
                ?? legacyState["scenarioId"]?.GetValue<string>()
                ?? StrategicMapEngine.DefaultScenarioId);

            var scDef = StrategicMapEngine.LoadScenario(workspaceRoot, scenarioId);
            // T181: the campaign's world, choices and chronicle in one go (three reads at once, not one after another)
            using var readAhead = scDef == null ? null : StrategicMapEngine.GetStore(workspaceRoot).ReadAhead(userId, scenarioId);
            var world = StrategicMapEngine.LoadWorldState(workspaceRoot, scenarioId, userId);
            if (scDef != null && world == null)
            {
                string fallbackRace = MissionSpecCompiler.NormalizeRace(legacyState["playerRace"]?.GetValue<string>() ?? "Terran");
                (world, _, _) = StrategicMapEngine.InitializeCampaign(workspaceRoot, scDef, fallbackRace, missionLimitRaw, legacyState["enableVoice"]?.GetValue<bool>() ?? false, userId);
            }

            var scBaseDef = scDef;
            if (scDef != null) scDef = StrategicMapEngine.ForWorld(workspaceRoot, scDef, world); // T048
            string scReplaysDir = StrategicMapEngine.GetStore(workspaceRoot).GetReplaysDir(userId, scenarioId);
            Directory.CreateDirectory(scReplaysDir);
            var existingReps = Directory.GetFiles(scReplaysDir, "*.rep").Length;
            int repNum = existingReps + 1;

            string curId = world?.CurrentMission?.Id ?? legacyState["currentMission"]?["id"]?.GetValue<string>() ?? $"EP02_M{repNum:D2}";
            string curTitle = world?.CurrentMission?.Title ?? legacyState["currentMission"]?["title"]?.GetValue<string>() ?? curId;

            int enemyOrders = 0;
            double apm = 0;
            string durationFormatted = "00:00";
            string replaySourceLabel = "replay";
            string savedRepRel = "";
            ReplayAnalyzer.ReplayReport? analyzedRep = null;

            string liveBfPath = LiveBattlefieldPath(workspaceRoot, userId);
            bool usedPendingDebugSnapshot = false;
            if (!debugWin && _debugMode)
            {
                try
                {
                    var pendingSnap = ReadLiveBattlefield(liveBfPath);
                    if (pendingSnap?["pendingUpdate"]?.GetValue<bool>() == true)
                    {
                        enemyOrders = pendingSnap["enemyOrders"]?.GetValue<int>() ?? 120;
                        apm = pendingSnap["apm"]?.GetValue<double>() ?? 135;
                        durationFormatted = pendingSnap["duration"]?.GetValue<string>() ?? "10:00";
                        replaySourceLabel = "debug_simulated";
                        savedRepRel = "(debug simulated)";
                        usedPendingDebugSnapshot = true;
                        DebugLog($"[디버그 승리] {curId}의 기록된 승리 결과를 전장 상황에 반영");
                    }
                }
                catch { }
            }

            string? uploadedReplayBase64 = reqBody?["replayBase64"]?.GetValue<string>();
            string uploadedReplayName = Path.GetFileName(reqBody?["replayFileName"]?.GetValue<string>() ?? "uploaded.rep");

            if (debugWin)
            {
                enemyOrders = Random.Shared.Next(80, 185);
                apm = Math.Round(115 + Random.Shared.NextDouble() * 55, 1);
                durationFormatted = $"{Random.Shared.Next(7, 15):D2}:{Random.Shared.Next(0, 60):D2}";
                replaySourceLabel = "debug_simulated";
                savedRepRel = "(debug simulated)";
                DebugLog($"[디버그 승리] {curId} 모의 승리 적용 (경기 시간={durationFormatted}, APM={apm}, 적 명령 수={enemyOrders})");
            }
            else if (!string.IsNullOrWhiteSpace(uploadedReplayBase64))
            {
                byte[] repBytes;
                try
                {
                    repBytes = Convert.FromBase64String(uploadedReplayBase64);
                }
                catch
                {
                    WriteJson(ctx.Response, 400, new { ok = false, error = "업로드된 리플레이 데이터(Base64)가 손상되었습니다." });
                    return true;
                }

                if (repBytes.Length < 16 || repBytes.Length > 10 * 1024 * 1024)
                {
                    WriteJson(ctx.Response, 400, new { ok = false, error = "리플레이 파일 크기가 유효하지 않습니다 (최대 10MB)." });
                    return true;
                }

                string savedRepPath = Path.Combine(scReplaysDir, $"{repNum:D2}.rep");
                File.WriteAllBytes(savedRepPath, repBytes);
                try { File.WriteAllBytes(Path.Combine(replaysDir, $"{repNum:D2}.rep"), repBytes); } catch { }

                try
                {
                    analyzedRep = ReplayAnalyzer.AnalyzeBytes(repBytes, uploadedReplayName);
                }
                catch (Exception ex)
                {
                    WriteJson(ctx.Response, 400, new { ok = false, error = $"업로드된 리플레이(.rep) 분석에 실패했습니다: {ex.Message}" });
                    return true;
                }

                string analysisPath = Path.Combine(scReplaysDir, $"{repNum:D2}.analysis.json");
                File.WriteAllText(analysisPath, JsonSerializer.Serialize(analyzedRep, PrettyJson), Encoding.UTF8);

                enemyOrders = analyzedRep.SectorCombatActivity.Sum(s => s.AttackOrTargetOrders);
                apm = analyzedRep.Players.FirstOrDefault()?.Apm ?? 0;
                durationFormatted = analyzedRep.DurationFormatted;
                replaySourceLabel = "uploaded_replay";
                savedRepRel = $"campaign/scenarios/{scenarioId}/replays/{repNum:D2}.rep";
                DebugLog($"업로드된 리플레이 분석: {curId} ({uploadedReplayName}, sha256={analyzedRep.Sha256[..12]}) | 경기 시간={durationFormatted}, APM={apm}, 적 명령 수={enemyOrders}");
            }
            else if (!usedPendingDebugSnapshot)
            {
                if (!File.Exists(lastReplayPath))
                {
                    WriteJson(ctx.Response, 404, new { ok = false, error = $"리플레이 파일을 찾을 수 없습니다: {lastReplayPath}" });
                    return true;
                }

                DateTime replayWriteUtc = File.GetLastWriteTimeUtc(lastReplayPath);
                DateTime? missionGenUtc = null;
                string? genAtStr = world?.CurrentMission?.GeneratedAtUtc ?? legacyState["currentMission"]?["generatedAtUtc"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(genAtStr) &&
                    DateTime.TryParse(genAtStr, null, System.Globalization.DateTimeStyles.RoundtripKind, out DateTime parsedGen))
                {
                    missionGenUtc = parsedGen.ToUniversalTime();
                }

                if (missionGenUtc.HasValue && replayWriteUtc < missionGenUtc.Value)
                {
                    WriteJson(ctx.Response, 409, new
                    {
                        ok = false,
                        notPlayed = true,
                        error = "아직 게임을 플레이하지 않았습니다. 게임을 플레이한 뒤 '전장 상황 업데이트' 버튼을 눌러주세요."
                    });
                    return true;
                }

                string savedRepPath = Path.Combine(scReplaysDir, $"{repNum:D2}.rep");
                File.Copy(lastReplayPath, savedRepPath, overwrite: true);
                try { File.Copy(lastReplayPath, Path.Combine(replaysDir, $"{repNum:D2}.rep"), overwrite: true); } catch { }

                analyzedRep = ReplayAnalyzer.Analyze(savedRepPath);
                string analysisPath = Path.Combine(scReplaysDir, $"{repNum:D2}.analysis.json");
                File.WriteAllText(analysisPath, JsonSerializer.Serialize(analyzedRep, PrettyJson), Encoding.UTF8);

                enemyOrders = analyzedRep.SectorCombatActivity.Sum(s => s.AttackOrTargetOrders);
                apm = analyzedRep.Players.FirstOrDefault()?.Apm ?? 0;
                durationFormatted = analyzedRep.DurationFormatted;
                replaySourceLabel = "replay";
                savedRepRel = $"campaign/scenarios/{scenarioId}/replays/{repNum:D2}.rep";
                DebugLog($"리플레이 분석: {curId} | 경기 시간={durationFormatted}, APM={apm}, 적 명령 수={enemyOrders}");
            }

            // Write real-time battlefield snapshot
            var liveSnapshot = new JsonObject
            {
                ["updatedAtUtc"] = DateTime.UtcNow.ToString("o"),
                ["pendingUpdate"] = false,
                ["source"] = replaySourceLabel,
                ["missionId"] = curId,
                ["missionTitle"] = curTitle,
                ["outcome"] = outcome,
                ["duration"] = durationFormatted,
                ["apm"] = apm,
                ["enemyOrders"] = enemyOrders,
                ["replayFile"] = savedRepRel
            };
            WriteLiveBattlefield(liveBfPath, liveSnapshot);

            if (outcome == "defeat")
            {
                // T182: the same mission made again with other starts (the saved spec, no AI); when it cannot be, the same file
                bool remade = false;
                if (world != null && scDef != null && world.CurrentMission != null)
                {
                    remade = TryRebuildMissionWithNewStarts(workspaceRoot, userId, settings, scDef, world, out string retryNote);
                    Console.WriteLine(remade ? $"[재도전] {curId}: 자리를 바꿔 새로 만듦 ({retryNote})" : $"[재도전] {curId}: 같은 파일로 다시 함 ({retryNote})");
                }
                if (world != null)
                {
                    world.History.Add(new MissionHistoryEntry
                    {
                        MissionId = curId,
                        Title = curTitle,
                        NodeId = world.CurrentMission?.NodeId ?? "",
                        NodeName = world.CurrentMission?.NodeName ?? "",
                        MissionType = world.CurrentMission?.MissionType ?? "annihilation",
                        ReplayFile = savedRepRel,
                        Duration = durationFormatted,
                        Apm = apm,
                        Outcome = "패배 (재도전 대기)"
                    });
                    StrategicMapEngine.SaveWorldState(workspaceRoot, world, userId);
                    if (isLocalUser) SyncLegacyStateJson(statePath, world);
                }

                WriteJson(ctx.Response, 200, new
                {
                    ok = true,
                    action = "retry",
                    newMission = remade,   // T182: true when the mission was made again with other starts (download it again)
                    message = remade
                        ? $"리플레이({durationFormatted}, {apm} APM) 기록 완료. 같은 미션을 시작 위치만 바꿔 새로 만들었습니다. 새 파일로 다시 도전해 주세요."
                        : $"리플레이({durationFormatted}, {apm} APM) 기록 완료. 승리 시에만 다음 미션이 생성됩니다.",
                    worldState = world,
                    state = legacyState
                });
                return true;
            }

            if (scDef == null || world == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"시나리오 상태를 찾을 수 없습니다: {scenarioId}" });
                return true;
            }

            // Update hero XP, level, stats & kills
            var (_, heroBaseDef, _, baseHpDef, baseArmorDef, baseDmgDef, _, _, _) =
                HeroDefaults.For(StrategicMapEngine.GetFaction(scDef, world.PlayerFactionId), world.PlayerRace);
            var h = world.ActiveHero;
            if (string.IsNullOrWhiteSpace(h.Name)) h.Name = heroBaseDef;

            int gainedXp = 40 + (enemyOrders >= 5 ? enemyOrders : 0);
            int gainedKills = Math.Max(1, enemyOrders / 3);
            h.Xp += gainedXp;
            h.Kills += gainedKills;
            int newLevel = 1 + (h.Xp / 60);
            bool leveledUp = newLevel > h.Level;
            if (leveledUp) h.Level = newLevel;
            h.NextXp = h.Level * 60;
            h.Hp = (uint)(baseHpDef + (h.Level - 1) * 150);
            h.Armor = (byte)(baseArmorDef + (h.Level - 1));
            h.Damage = (ushort)(baseDmgDef + (h.Level - 1) * 12);

            world.History.Add(new MissionHistoryEntry
            {
                MissionId = curId,
                Title = curTitle,
                NodeId = world.CurrentMission?.NodeId ?? "",
                NodeName = world.CurrentMission?.NodeName ?? "",
                MissionType = world.CurrentMission?.MissionType ?? "annihilation",
                ReplayFile = savedRepRel,
                Duration = durationFormatted,
                Apm = apm,
                Outcome = $"승리! 공격 명령 {enemyOrders}회 · {h.Name} +{gainedXp} XP{(leveledUp ? $" (Lv.{h.Level} 승급!)" : "")}"
            });

            // Detect 3-way target focus from replay (or fallback to primary enemy on simulated win)
            string? replayFocusFacId = MissionSpecCompiler.DetectThreeWayTargetFromReplay(world.CurrentMission, analyzedRep);
            if (replayFocusFacId == null && string.Equals(world.CurrentMission?.MissionType, "three_way_choice", StringComparison.OrdinalIgnoreCase))
            {
                world.CurrentMission!.SlotFactionIds.TryGetValue(1, out replayFocusFacId);
            }

            // Authoritative Server Victory Resolution (Territory + Diplomacy + Choices + AI Wars + Chronicle)
            var resolution = StrategicMapEngine.ResolveVictory(
                workspaceRoot, scDef, world,
                durationFormatted, apm, enemyOrders,
                replayPrioritizedEnemyFactionId: replayFocusFacId,
                userId: userId);
            // A cleared continent moves the campaign to the next continent's map (T048).
            scDef = StrategicMapEngine.ForWorld(workspaceRoot, scBaseDef!, world);

            // Generate next Turn's Holistic TurnPlan (1 LLM call per turn!)
            var choices = StrategicMapEngine.LoadChoices(workspaceRoot, scDef.Id, userId);
            var chronicle = StrategicMapEngine.LoadChronicle(workspaceRoot, scDef.Id, userId);
            var aiResComp = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, resolution.EndingReached ? AiRuntimePolicy.Charge.None : AiRuntimePolicy.Charge.TurnPlan);
            TurnPlan? turnPlan = null;
            if (!resolution.EndingReached)
            {
                string? majorHint = !string.IsNullOrWhiteSpace(resolution.MajorEventTitle)
                    ? resolution.MajorEventTitle
                    : (resolution.WorldEvents.Count > 0 ? string.Join(" ", resolution.WorldEvents) : null);
                turnPlan = TurnDirector.GenerateTurnPlan(workspaceRoot, aiResComp.Settings, scDef, world, choices, chronicle, mapImageBase64, majorHint);
                world.CurrentTurnPlan = turnPlan;
                StrategicMapEngine.SaveWorldState(workspaceRoot, world, userId);
            }

            var syncedState = isLocalUser ? SyncLegacyStateJson(statePath, world) : new JsonObject();

            DebugLog($"미션 완료: {curId} | 시나리오={scDef.Id} | 턴={world.TurnNumber} | 점령=[{string.Join(", ", resolution.CapturedNodeNames)}] | 세력 간 교전={resolution.AiWarEvents.Count}건 | 다음 미션 후보={turnPlan?.MissionOffers.Count ?? 0}곳 | {AiQualityLabel(aiResComp.Settings)} | {AiCallLabel("전황 분석", turnPlan?.UsedAi ?? false, turnPlan?.Model, aiResComp.Settings, AiQuality.Use.TurnPlan)}");

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                debug = _debugMode,
                action = resolution.EndingReached ? "conquest_complete" : "battlefield_updated",
                territoryEvent = resolution.TerritoryEventType,
                completedMissions = world.CompletedMissions,
                missionLimit = world.MissionLimit,
                endingReached = resolution.EndingReached,
                sectorCleared = resolution.SectorCleared,
                heroLevel = h.Level,
                gainedXp,
                gainedKills,
                leveledUp,
                duration = durationFormatted,
                apm,
                enemyOrders,
                source = replaySourceLabel,
                message = resolution.Message,
                resolution,
                worldState = world,
                choices,
                chronicle,
                turnPlan,
                state = syncedState
            });
            return true;
        }

        if (method == "POST" && path == "/api/generate-next-mission")
        {
            if (RefuseWithoutLogin(ctx, userId)) return true;
            JsonObject? reqBody = null;
            try
            {
                using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
                string rawBody = reader.ReadToEnd();
                if (!string.IsNullOrWhiteSpace(rawBody))
                    reqBody = JsonNode.Parse(rawBody)?.AsObject();
            }
            catch { }

            var legacyState = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();

            string scenarioId = StrategicMapEngine.SanitizeId(
                reqBody?["scenarioId"]?.GetValue<string>()
                ?? QueryValue(ctx, "scenarioId")
                ?? legacyState["scenarioId"]?.GetValue<string>()
                ?? StrategicMapEngine.DefaultScenarioId);

            string? reqNodeId = reqBody?["nodeId"]?.GetValue<string>() ?? QueryValue(ctx, "nodeId");
            string missionLimitRaw = reqBody?["missionLimit"]?.ToString() ?? QueryValue(ctx, "missionLimit") ?? "10";
            string? enableVoiceQs = reqBody?["enableVoice"] != null
                ? reqBody["enableVoice"]!.ToString()
                : QueryValue(ctx, "enableVoice");

            var scDef = StrategicMapEngine.LoadScenario(workspaceRoot, scenarioId);
            // T181: the campaign's world, choices and chronicle in one go (three reads at once, not one after another)
            using var readAhead = scDef == null ? null : StrategicMapEngine.GetStore(workspaceRoot).ReadAhead(userId, scenarioId);
            var world = StrategicMapEngine.LoadWorldState(workspaceRoot, scenarioId, userId);
            if (scDef == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"시나리오 정본을 찾을 수 없습니다: {scenarioId}" });
                return true;
            }
            if (world == null)
            {
                string fallbackRace = MissionSpecCompiler.NormalizeRace(legacyState["playerRace"]?.GetValue<string>() ?? "Terran");
                (world, _, _) = StrategicMapEngine.InitializeCampaign(workspaceRoot, scDef, fallbackRace, missionLimitRaw, legacyState["enableVoice"]?.GetValue<bool>() ?? false, userId);
            }
            scDef = StrategicMapEngine.ForWorld(workspaceRoot, scDef, world); // T048

            if (enableVoiceQs != null)
                world.EnableVoice = string.Equals(enableVoiceQs, "true", StringComparison.OrdinalIgnoreCase);

            var choices = StrategicMapEngine.LoadChoices(workspaceRoot, scDef.Id, userId);
            var chronicle = StrategicMapEngine.LoadChronicle(workspaceRoot, scDef.Id, userId);
            var aiResNext = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, AiRuntimePolicy.Charge.Mission);
            var effNextSettings = aiResNext.Settings;

            // Ensure CurrentTurnPlan exists
            if (world.CurrentTurnPlan == null || world.CurrentTurnPlan.MissionOffers.Count == 0)
            {
                world.CurrentTurnPlan = TurnDirector.GenerateTurnPlan(workspaceRoot, effNextSettings, scDef, world, choices, chronicle);
            }

            // Pick the MissionOffer matching player's selected city!
            MissionOffer? chosenOffer = null;
            if (!string.IsNullOrWhiteSpace(reqNodeId))
            {
                chosenOffer = world.CurrentTurnPlan.MissionOffers
                    .FirstOrDefault(o => o.NodeId.Equals(reqNodeId, StringComparison.OrdinalIgnoreCase));
            }
            chosenOffer ??= world.CurrentTurnPlan.MissionOffers
                .FirstOrDefault(o => o.NodeId.Equals(world.SelectedNodeId, StringComparison.OrdinalIgnoreCase))
                ?? world.CurrentTurnPlan.MissionOffers.FirstOrDefault();

            if (chosenOffer == null)
            {
                WriteJson(ctx.Response, 400, new { ok = false, error = "선택 가능한 작전 목표가 없습니다." });
                return true;
            }

            // Debug server only (tests): build the chosen city as another mission type, with that type's defaults (T032).
            string? debugType = _debugMode ? (reqBody?["debugMissionType"]?.GetValue<string>() ?? QueryValue(ctx, "debugMissionType")) : null;
            if (!string.IsNullOrWhiteSpace(debugType))
            {
                string focus = MissionSpecCompiler.NormalizeResourceFocus(reqBody?["debugResourceFocus"]?.GetValue<string>()) ?? MissionSpecCompiler.PickResourceFocus();
                chosenOffer.MissionType = debugType.Trim().ToLowerInvariant();
                chosenOffer.MissionTypeLabel = StrategicMapEngine.GetMissionTypeLabelKo(chosenOffer.MissionType);
                chosenOffer.SurvivalSeconds = TurnDirector.GetDefaultTimerSeconds(chosenOffer.MissionType, chosenOffer.MissionRole);
                chosenOffer.ResourceFocus = chosenOffer.MissionType == "resource_quota" ? focus : "";
                (chosenOffer.TargetOre, chosenOffer.TargetGas) = chosenOffer.MissionType == "resource_quota" ? MissionSpecCompiler.ResourceTargets(focus) : (0u, 0u);
            }
            string? debugPattern = _debugMode ? (reqBody?["debugBriefingPattern"]?.GetValue<string>() ?? QueryValue(ctx, "debugBriefingPattern")) : null;
            if (!string.IsNullOrWhiteSpace(debugPattern)) chosenOffer.DebugBriefingPattern = debugPattern.Trim();
            // Debug server only (tests): who the player fights in the chosen city (T121): vs_other, mirror, ffa or coalition.
            string? debugComposition = _debugMode ? (reqBody?["debugComposition"]?.GetValue<string>() ?? QueryValue(ctx, "debugComposition")) : null;
            if (!string.IsNullOrWhiteSpace(debugComposition)) MissionComposition.Force(scDef, world, chosenOffer, debugComposition.Trim().ToLowerInvariant(), DifficultyRules.Load(workspaceRoot));
            else if (!string.IsNullOrWhiteSpace(debugType)) MissionComposition.Redecide(scDef, world, chosenOffer, DifficultyRules.Load(workspaceRoot));
            world.LastMissionComposition = chosenOffer.Composition;

            world.SelectedNodeId = chosenOffer.NodeId;
            foreach (var n in world.Nodes) n.Flashpoint = n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase);

            var (baseMapsDir, allBaseMaps, _) = FindBaseMaps(workspaceRoot, settings);
            bool simulateMapBuild = allBaseMaps.Count == 0;
            if (simulateMapBuild && !_debugMode)
            {
                WriteJson(ctx.Response, 500, new { ok = false, error = MissingBaseMapsError });
                return true;
            }

            int nextNum = Math.Max(2, world.CompletedMissions + 1);
            int? missionLimit = StrategicMapEngine.ParseNumericLimit(world.MissionLimit);
            string nextId = $"EP02_M{nextNum:D2}";
            string newFile = MissionFileName(EpisodeNumber(world, atLeast: 2), world.PlayerRace, chosenOffer.MissionType);
            string deployFolder = ScenarioDeployFolder(scDef, scDef.Id);
            string deployDir = GetDeployDir(settings, deployFolder);

            var nextNodeDef = scDef.Nodes.FirstOrDefault(n => n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase));
            var (nextBaseMap, baseMapReason) = simulateMapBuild
                ? ("(debug_mock_map).scx", "디버그 모의 (맵 없음)")
                : PickBaseMap(baseMapsDir, allBaseMaps, world.UsedMaps, nextNodeDef, chosenOffer.MissionType, nextNum * 7919 + world.UsedMaps.Count,
                    nextNum, missionLimit, chosenOffer.MissionRole);
            if (!simulateMapBuild) RememberUsedMap(world.UsedMaps, nextBaseMap);
            if (!simulateMapBuild) OnlineMapPool.Prefetch(workspaceRoot, baseMapsDir, nextBaseMap);   // T181: comes down while the AI writes

            string prevSummary = "";
            if (chronicle.RecentTurns.Count > 0)
            {
                var lastT = chronicle.RecentTurns.Last();
                prevSummary = $"Turn {lastT.Turn}: {lastT.PlayerActionSummary} ({lastT.BattleMetrics}). World Situation: {world.CurrentTurnPlan.WorldSituationSummary}";
            }

            var swNextTotal = Stopwatch.StartNew();
            var swNextStep = Stopwatch.StartNew();
            var compiled = MissionSpecCompiler.Compile(
                workspaceRoot, effNextSettings, scDef, world, chosenOffer,
                nextId, newFile, nextBaseMap,
                missionNum: nextNum, missionLimit: missionLimit,
                previousBattleSummary: prevSummary,
                mapTiles: BaseMapTiles(baseMapsDir, nextBaseMap));
            long nextAiCompileMs = swNextStep.ElapsedMilliseconds;
            var spec = compiled.Spec;
            var aiResult = compiled.AiCreative;
            // T106, T163: one of the day's missions counts only when the AI made the mission (its script, not the built-in one)
            aiResNext.FinishMission(aiResult.UsedAi && aiResult.ScriptOutcome != "fallback", aiResult.ErrorKind);

            string genSpecDir = Path.Combine(workspaceRoot, "campaign", "generated_specs");
            string scSpecDir = StrategicMapEngine.GetStore(workspaceRoot).GetGeneratedSpecsDir(userId, scDef.Id);
            Directory.CreateDirectory(scSpecDir);
            string specJsonText = JsonSerializer.Serialize(spec, PrettyJson);
            if (isLocalUser)
            {
                Directory.CreateDirectory(genSpecDir);
                File.WriteAllText(Path.Combine(genSpecDir, $"{nextId}_{world.PlayerRace}.json"), specJsonText, Utf8NoBom);
            }
            File.WriteAllText(Path.Combine(scSpecDir, $"{nextId}_{world.PlayerRace}.json"), specJsonText, Utf8NoBom);

            string? wavDir = null;
            string voiceNote = "";
            long nextVoiceMs = 0;
            if (world.EnableVoice && !simulateMapBuild)
            {
                swNextStep.Restart();
                var (okVoice, vDir, vMsg) = TryGenerateBriefingVoices(workspaceRoot, nextId, world.PlayerRace, spec, null);
                nextVoiceMs = swNextStep.ElapsedMilliseconds;
                if (okVoice) wavDir = vDir;
                else voiceNote = $" ({vMsg})";
            }

            Dictionary<int, string> assignedCorners;
            string? deployWarning = null;
            long scxSizeBytes = 0;
            string downloadUrl = "";
            long nextScxBuildMs = 0;
            if (simulateMapBuild)
            {
                assignedCorners = CreateSimulatedCorners(spec.Players);
                DebugLog($"[디버그 모의] 베이스 맵이 없어 {nextId}({spec.MissionType})의 .scx 생성을 건너뜀");
            }
            else
            {
                swNextStep.Restart();
                string? safeDeployDir = !IsOnlineCloudMode ? TryEnsureDeployDir(settings, deployDir, out deployWarning) : null;
                (assignedCorners, scxSizeBytes) = BuildAndStoreMission(
                    workspaceRoot, userId, scDef.Id, spec, baseMapsDir!, wavDir, safeDeployDir, newFile, world.UsedMaps);
                nextBaseMap = ActualBaseMap(spec, nextBaseMap, world.UsedMaps, ref baseMapReason);
                downloadUrl = BuildMissionDownloadUrl(scDef.Id, newFile);
                nextScxBuildMs = swNextStep.ElapsedMilliseconds;
            }
            long nextTotalMs = swNextTotal.ElapsedMilliseconds;
            Console.WriteLine($"[성능] 다음 미션 생성 ({scDef.Id}/{nextId}) | 총 {nextTotalMs}ms | 미션 브리핑 AI {nextAiCompileMs}ms | 음성 {nextVoiceMs}ms | 맵 빌드 {nextScxBuildMs}ms | {AiQualityLabel(effNextSettings)} | {MissionCallLabel(aiResult, effNextSettings)}");

            string p1Clock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(0, "SW"));
            world.CampaignPhase = "ready_to_play";
            world.CurrentMission = new CurrentMissionRuntime
            {
                Id = nextId,
                Title = spec.Title,
                File = $"output/{newFile}",
                FileName = newFile,
                DownloadUrl = downloadUrl,
                ScxSizeBytes = scxSizeBytes,
                SpecFile = $"campaign/scenarios/{scDef.Id}/generated_specs/{nextId}_{world.PlayerRace}.json",
                BaseMap = nextBaseMap,
                StartClock = p1Clock,
                Race = world.PlayerRace,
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
                Status = "ReadyToPlay"
            };
            var tn = world.Nodes.FirstOrDefault(n => n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase));
            if (tn != null) tn.File = newFile;
            StrategicMapEngine.SaveWorldState(workspaceRoot, world, userId);
            aiResNext.CommitMission();   // T106 review 3

            var syncedState = isLocalUser ? SyncLegacyStateJson(statePath, world) : new JsonObject();

            DebugLog($"다음 미션 생성: {nextId} | 시나리오={scDef.Id} | 미션 유형={spec.MissionType} | 파일={newFile} | 대상 도시={chosenOffer.NodeName} | 시작 위치={p1Clock} | 난이도=Tier{compiled.DifficultyTier} | {AiQualityLabel(effNextSettings)} | {MissionCallLabel(aiResult, effNextSettings)} | 맵={MapLogLabel(simulateMapBuild)}{voiceNote}");
            string nextMsg = simulateMapBuild
                ? (aiResult.UsedAi ? $"미션이 생성되었습니다. ({chosenOffer.MissionTypeLabel} · AI: {aiResult.Model} · 디버그)" : $"미션이 생성되었습니다. ({chosenOffer.MissionTypeLabel} · 디버그 시뮬레이션)")
                : (aiResult.UsedAi ? $"미션이 생성되었습니다. ({chosenOffer.MissionTypeLabel} · AI: {aiResult.Model})" : $"미션이 생성되었습니다. ({chosenOffer.MissionTypeLabel})");

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                debug = _debugMode,
                simulated = simulateMapBuild,
                aiUsed = aiResult.UsedAi,
                aiProvider = aiResult.Provider,
                aiModel = aiResult.Model,
                aiNote = aiResult.Note,
                action = "next_created",
                missionId = nextId,
                missionTitle = spec.Title,
                missionType = spec.MissionType,
                difficultyTier = compiled.DifficultyTier,   // T052: the rule table tier the enemy was built for
                briefingEnemySides = _debugMode ? compiled.BriefingEnemySides : null,   // T121 tests: debug server only
                missionRole = chosenOffer.MissionRole,
                missionTypeLabel = chosenOffer.MissionTypeLabel,
                fileName = newFile,
                downloadUrl,
                scxSizeBytes,
                baseMap = nextBaseMap,
                baseMapReason,
                deployFolder,
                deployPath = Path.Combine(deployDir, newFile),
                deployWarning,
                mapsDirMissing = mapsDirExists == false,
                startClock = p1Clock,
                battleLabel = $"{chosenOffer.MissionTypeLabel} · {chosenOffer.ArchetypeLabel}",
                message = nextMsg,
                aiMode = aiResNext.Mode,
                aiSource = aiResNext.AiSource,   // T106
                aiSourceReason = aiResNext.AiSourceReason,   // T107
                serverAi = aiResNext.ServerAi,   // T163
                aiQuotaExceeded = aiResNext.QuotaExceeded,
                aiNotice = aiResNext.Notice,
                perf = new { totalMs = nextTotalMs, aiCompileMs = nextAiCompileMs, voiceMs = nextVoiceMs, scxBuildMs = nextScxBuildMs },
                worldState = world,
                choices,
                chronicle,
                turnPlan = world.CurrentTurnPlan,
                state = syncedState
            });
            return true;
        }

        return false;
    }
}
