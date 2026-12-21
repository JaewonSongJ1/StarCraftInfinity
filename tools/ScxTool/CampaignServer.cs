using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization.Metadata;

namespace ScxTool;

/// <summary>
/// Lightweight local HTTP server for the StarCraft Infinite Campaign Web Client.
/// Serves static files from client/ and exposes one-click REST endpoints:
///   GET  /api/state             -> campaign_state.json + LastReplay.rep info
///   POST /api/complete-mission  -> analyzes LastReplay.rep, updates hero XP/stats, generates & deploys next .scx
/// </summary>
public static class CampaignServer
{
    private static readonly JsonSerializerOptions PrettyJson = new()
    {
        WriteIndented = true,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver()
    };

    private static readonly JsonSerializerOptions ReadJson = new()
    {
        PropertyNameCaseInsensitive = true,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver()
    };

    public class ServerSettings
    {
        public string InstallDir { get; set; } = GetDefaultInstallDir();
        public string MapsDir { get; set; } = GetDefaultMapsDir();
        public string ReplaysDir { get; set; } = GetDefaultReplaysDir();
        public string DeployFolderName { get; set; } = "TarosIV_Campaign";

        // AI Mission Director Settings (stored locally in campaign/settings.json)
        public string AiProvider { get; set; } = "none";
        public string AiModel { get; set; } = "";
        public string AiApiKey { get; set; } = "";
        public string AiBaseUrl { get; set; } = "";
    }

    private static string GetDefaultInstallDir()
    {
        string[] candidates =
        {
            @"C:\Program Files (x86)\StarCraft",
            @"C:\Program Files\StarCraft"
        };
        foreach (var dir in candidates)
        {
            if (Directory.Exists(dir)) return dir;
        }
        return candidates[0];
    }

    private static string GetDefaultMapsDir() =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "StarCraft", "Maps");

    private static string GetDefaultReplaysDir() =>
        Path.Combine(GetDefaultMapsDir(), "Replays");

    private static ServerSettings CreateDefaultSettings() => new()
    {
        InstallDir = GetDefaultInstallDir(),
        MapsDir = GetDefaultMapsDir(),
        ReplaysDir = GetDefaultReplaysDir(),
        DeployFolderName = "TarosIV_Campaign",
        AiProvider = "none",
        AiModel = "",
        AiApiKey = "",
        AiBaseUrl = ""
    };

    private static (string? BaseMapsDir, List<string> MapFiles) FindBaseMaps(string workspaceRoot, ServerSettings settings)
    {
        string deployName = string.IsNullOrWhiteSpace(settings.DeployFolderName) ? "TarosIV_Campaign" : settings.DeployFolderName;
        string[] candidateDirs =
        {
            Path.Combine(workspaceRoot, "base_maps"),
            Path.Combine(workspaceRoot, "work", "base_maps"),
            Path.Combine(settings.InstallDir, "Maps", "BroodWar"),
            Path.Combine(settings.InstallDir, "Maps"),
            settings.MapsDir
        };

        foreach (var dir in candidateDirs.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) continue;
            try
            {
                var files = Directory.GetFiles(dir, "*.scx", SearchOption.TopDirectoryOnly)
                    .Select(Path.GetFileName)
                    .Where(n => !string.IsNullOrWhiteSpace(n))
                    .Cast<string>()
                    .OrderBy(n => n, StringComparer.OrdinalIgnoreCase)
                    .ToList();

                if (files.Count == 0 && dir.StartsWith(settings.InstallDir, StringComparison.OrdinalIgnoreCase))
                {
                    files = Directory.GetFiles(dir, "*.scx", SearchOption.AllDirectories)
                        .Where(p => !p.Contains(Path.DirectorySeparatorChar + deployName + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                        .Select(p => Path.GetRelativePath(dir, p))
                        .OrderBy(n => n, StringComparer.OrdinalIgnoreCase)
                        .ToList();
                }

                if (files.Count > 0)
                {
                    var fourPlayer = files.Where(f => Path.GetFileName(f).StartsWith("(4)", StringComparison.OrdinalIgnoreCase)).ToList();
                    return (dir, fourPlayer.Count > 0 ? fourPlayer : files);
                }
            }
            catch { }
        }

        return (null, new List<string>());
    }

    private static string? TryEnsureDeployDir(string deployDir, out string? warning)
    {
        warning = null;
        try
        {
            Directory.CreateDirectory(deployDir);
            return deployDir;
        }
        catch (Exception ex)
        {
            warning = $"맵 배포 폴더({deployDir})에 접근할 수 없어 output 폴더에만 저장했습니다: {ex.Message}";
            Console.WriteLine($"[WARN] {warning}");
            return null;
        }
    }

    private static Dictionary<int, string> CreateSimulatedCorners(IEnumerable<MissionSpecBuilder.PlayerSpec> players)
    {
        string[] corners = { "SW", "NW", "NE", "SE" };
        for (int i = corners.Length - 1; i > 0; i--)
        {
            int j = Random.Shared.Next(i + 1);
            (corners[i], corners[j]) = (corners[j], corners[i]);
        }
        var result = new Dictionary<int, string>();
        int idx = 0;
        foreach (var p in players)
        {
            result[p.Slot] = corners[idx % corners.Length];
            idx++;
        }
        return result;
    }

    private const string MissingBaseMapsError =
        "기본 맵(.scx)을 찾을 수 없습니다. base_maps 또는 work\\base_maps 폴더에 4인용 스타크래프트 공식 맵(.scx)을 넣거나, 환경 설정에서 StarCraft 설치 경로를 확인해 주세요. (스타크래프트 없이 클라이언트만 디버깅하려면 -debug=true 모드로 실행하세요.)";

    private static ServerSettings LoadSettings(string settingsPath)
    {
        try
        {
            if (File.Exists(settingsPath))
            {
                var parsed = JsonSerializer.Deserialize<ServerSettings>(
                    File.ReadAllText(settingsPath, Encoding.UTF8),
                    ReadJson);
                if (parsed != null) return parsed;
            }
        }
        catch { }
        return new ServerSettings();
    }

    private static void SaveSettings(string settingsPath, ServerSettings settings)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(settingsPath)!);
        File.WriteAllText(
            settingsPath,
            JsonSerializer.Serialize(settings, PrettyJson),
            Encoding.UTF8);
    }

    private static string GetLastReplayPath(ServerSettings s) =>
        Path.Combine(s.ReplaysDir, "LastReplay.rep");

    private static string GetDeployDir(ServerSettings s) =>
        Path.Combine(s.MapsDir, string.IsNullOrWhiteSpace(s.DeployFolderName) ? "TarosIV_Campaign" : s.DeployFolderName);

    private static bool _debugMode;
    private static HttpListener? _activeListener;

    private static void DebugLog(string message)
    {
        if (_debugMode)
            Console.WriteLine($"[DEBUG {DateTime.Now:HH:mm:ss}] {message}");
    }

    public static void Run(string workspaceRoot, int port = 5050, bool debugMode = false)
    {
        _debugMode = debugMode;
        string webRoot = Path.Combine(workspaceRoot, "client");
        string statePath = Path.Combine(workspaceRoot, "campaign", "campaign_state.json");
        string settingsPath = Path.Combine(workspaceRoot, "campaign", "settings.json");
        string replaysDir = Path.Combine(workspaceRoot, "campaign", "replays");
        Directory.CreateDirectory(replaysDir);

        var settings = LoadSettings(settingsPath);

        string url = $"http://localhost:{port}/";
        var listener = new HttpListener();
        _activeListener = listener;
        listener.Prefixes.Add(url);
        listener.Start();

        Console.WriteLine($"StarCraft Infinity Server running at {url} (debug={_debugMode})");
        Console.WriteLine($"  Workspace: {workspaceRoot}");
        Console.WriteLine($"  Settings: {settingsPath}");
        Console.WriteLine($"  Replay watch: {GetLastReplayPath(settings)}");
        Console.WriteLine($"  Deploy dir: {GetDeployDir(settings)}");
        Console.WriteLine("Press Ctrl+C to stop.");

        while (true)
        {
            HttpListenerContext ctx;
            try
            {
                ctx = listener.GetContext();
            }
            catch
            {
                break;
            }

            try
            {
                HandleRequest(ctx, workspaceRoot, webRoot, statePath, settingsPath, replaysDir);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[ERR] {ex.Message}");
                WriteJson(ctx.Response, 500, new { ok = false, error = ex.Message });
            }
        }
    }

    private static void HandleRequest(
        HttpListenerContext ctx,
        string workspaceRoot,
        string webRoot,
        string statePath,
        string settingsPath,
        string replaysDir)
    {
        string path = ctx.Request.Url?.AbsolutePath ?? "/";
        string method = ctx.Request.HttpMethod.ToUpperInvariant();
        var settings = LoadSettings(settingsPath);
        string lastReplayPath = GetLastReplayPath(settings);
        string deployDir = GetDeployDir(settings);

        if (method == "POST" && path == "/api/shutdown")
        {
            Console.WriteLine("Shutdown requested by client. Closing server...");
            WriteJson(ctx.Response, 200, new { ok = true, message = "StarCraft Infinity 서버를 종료합니다." });
            System.Threading.Tasks.Task.Run(async () =>
            {
                await System.Threading.Tasks.Task.Delay(250);
                try { _activeListener?.Stop(); } catch { }
                Environment.Exit(0);
            });
            return;
        }

        if (method == "GET" && path == "/api/settings")
        {
            WriteJson(ctx.Response, 200, new { ok = true, settings, defaultSettings = CreateDefaultSettings() });
            return;
        }

        if (method == "POST" && path == "/api/settings")
        {
            using var reader = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var incoming = JsonSerializer.Deserialize<ServerSettings>(
                body,
                ReadJson) ?? CreateDefaultSettings();

            if (string.IsNullOrWhiteSpace(incoming.InstallDir)) incoming.InstallDir = GetDefaultInstallDir();
            if (string.IsNullOrWhiteSpace(incoming.MapsDir)) incoming.MapsDir = GetDefaultMapsDir();
            if (string.IsNullOrWhiteSpace(incoming.ReplaysDir)) incoming.ReplaysDir = GetDefaultReplaysDir();
            if (string.IsNullOrWhiteSpace(incoming.DeployFolderName)) incoming.DeployFolderName = "TarosIV_Campaign";

            incoming.AiProvider = AiMissionDirector.NormalizeProvider(incoming.AiProvider);
            incoming.AiModel = (incoming.AiModel ?? "").Trim();
            incoming.AiApiKey = (incoming.AiApiKey ?? "").Trim();
            incoming.AiBaseUrl = (incoming.AiBaseUrl ?? "").Trim();
            if (incoming.AiProvider != "none" && string.IsNullOrWhiteSpace(incoming.AiModel))
                incoming.AiModel = AiMissionDirector.GetDefaultModel(incoming.AiProvider);

            SaveSettings(settingsPath, incoming);
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                settings = incoming,
                defaultSettings = CreateDefaultSettings(),
                message = "서버 환경 설정이 저장되었습니다."
            });
            return;
        }

        if (method == "POST" && path == "/api/test-ai")
        {
            using var reader = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var probe = string.IsNullOrWhiteSpace(body)
                ? settings
                : (JsonSerializer.Deserialize<ServerSettings>(body, ReadJson) ?? settings);

            var testRes = AiMissionDirector.TestConnection(probe);
            WriteJson(ctx.Response, testRes.Ok ? 200 : 400, new
            {
                ok = testRes.Ok,
                provider = testRes.Provider,
                model = testRes.Model,
                latencyMs = testRes.LatencyMs,
                message = testRes.Message
            });
            return;
        }

        if (method == "POST" && path == "/api/list-ai-models")
        {
            using var reader = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var probe = string.IsNullOrWhiteSpace(body)
                ? settings
                : (JsonSerializer.Deserialize<ServerSettings>(body, ReadJson) ?? settings);

            var listRes = AiMissionDirector.ListModels(probe);
            WriteJson(ctx.Response, listRes.Ok ? 200 : 400, new
            {
                ok = listRes.Ok,
                provider = listRes.Provider,
                models = listRes.Models,
                message = listRes.Message
            });
            return;
        }

        if (method == "POST" && path == "/api/preview-mission")
        {
            using var reader = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var previewReq = string.IsNullOrWhiteSpace(body)
                ? new AiMissionDirector.MissionPreviewRequest()
                : (JsonSerializer.Deserialize<AiMissionDirector.MissionPreviewRequest>(body, ReadJson)
                    ?? new AiMissionDirector.MissionPreviewRequest());

            var res = AiMissionDirector.TryGenerateMissionPreview(workspaceRoot, settings, previewReq);
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                usedAi = res.UsedAi,
                provider = res.Provider,
                model = res.Model,
                archetypeLabel = res.ArchetypeLabel,
                overview = res.Overview,
                message = res.Note
            });
            return;
        }

        if (method == "GET" && path == "/api/state")
        {
            var stateJson = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))
                : new JsonObject();

            var repInfo = File.Exists(lastReplayPath)
                ? new FileInfo(lastReplayPath)
                : null;

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                debug = _debugMode,
                settings,
                defaultSettings = CreateDefaultSettings(),
                state = stateJson,
                lastReplay = repInfo == null ? null : new
                {
                    exists = true,
                    path = lastReplayPath,
                    size = repInfo.Length,
                    lastWrite = repInfo.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss")
                }
            });
            return;
        }

        if (method == "POST" && path == "/api/reset-campaign")
        {
            string? targetScenarioId = null;
            try
            {
                using var reader = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
                string raw = reader.ReadToEnd();
                if (!string.IsNullOrWhiteSpace(raw))
                {
                    var obj = JsonNode.Parse(raw)?.AsObject();
                    targetScenarioId = obj?["scenarioId"]?.GetValue<string>();
                }
            }
            catch { }

            var state = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();
            string activeServerScenario = state["scenarioId"]?.GetValue<string>() ?? "";
            bool shouldResetServerFiles = string.IsNullOrWhiteSpace(targetScenarioId)
                || string.IsNullOrWhiteSpace(activeServerScenario)
                || string.Equals(targetScenarioId, activeServerScenario, StringComparison.OrdinalIgnoreCase);

            int deleted = 0;
            void DeletePattern(string dir, string pattern)
            {
                if (!Directory.Exists(dir)) return;
                foreach (var f in Directory.GetFiles(dir, pattern))
                {
                    try { File.Delete(f); deleted++; } catch { }
                }
            }

            if (shouldResetServerFiles)
            {
                DeletePattern(deployDir, "*.scx");
                DeletePattern(replaysDir, "*.rep");
                DeletePattern(replaysDir, "*.analysis.json");
                DeletePattern(Path.Combine(workspaceRoot, "campaign", "generated_specs"), "*.json");
                DeletePattern(Path.Combine(workspaceRoot, "output"), "*.scx");
                string liveBfPathReset = Path.Combine(workspaceRoot, "campaign", "live_battlefield.json");
                if (File.Exists(liveBfPathReset)) { try { File.Delete(liveBfPathReset); deleted++; } catch { } }

                state["history"] = new JsonArray();
                state["usedMaps"] = new JsonArray();
                state["campaignPhase"] = "ready_to_play";
                state.Remove("activeHero");
                state.Remove("raceHeroes");
                state["fallenHeroes"] = new JsonArray();
                state["campaignProgress"] = new JsonObject
                {
                    ["completed"] = 0,
                    ["limit"] = "10",
                    ["endingReached"] = false,
                    ["lastTerritoryEvent"] = "reset"
                };
                state.Remove("currentMission");
                File.WriteAllText(statePath, state.ToJsonString(PrettyJson), Encoding.UTF8);
            }

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                deletedCount = deleted,
                scenarioId = targetScenarioId ?? activeServerScenario,
                message = "시나리오 진행 데이터가 깨끗하게 초기화되었습니다."
            });
            return;
        }

        if (method == "POST" && path == "/api/scenario-settings")
        {
            using var reader = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body)
                ? new JsonObject()
                : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());

            bool enableVoice = req["enableVoice"]?.GetValue<bool>() ?? false;
            var state = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();
            state["enableVoice"] = enableVoice;
            File.WriteAllText(statePath, state.ToJsonString(PrettyJson), Encoding.UTF8);

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                enableVoice,
                message = enableVoice ? "미션 브리핑 음성 생성이 켜졌습니다." : "미션 브리핑 음성 생성이 꺼졌습니다."
            });
            return;
        }

        if (method == "POST" && path == "/api/start-campaign")
        {
            using var reader = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body)
                ? new JsonObject()
                : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());

            string scenarioId = req["scenarioId"]?.GetValue<string>() ?? "taros_iv";
            string rawRace = req["race"]?.GetValue<string>() ?? "Zerg";
            string playerRace = NormalizeRace(rawRace);
            string missionLimitRaw = req["missionLimit"]?.ToString() ?? "10";
            int? missionLimit = int.TryParse(missionLimitRaw, out int ml) && ml > 0 ? ml : null;
            bool enableVoice = req["enableVoice"]?.GetValue<bool>() ?? false;

            var (baseMapsDir, allBaseMaps) = FindBaseMaps(workspaceRoot, settings);
            bool simulateMapBuild = allBaseMaps.Count == 0;
            if (simulateMapBuild && !_debugMode)
            {
                WriteJson(ctx.Response, 500, new { ok = false, error = MissingBaseMapsError });
                return;
            }

            string pickedBaseMap = simulateMapBuild
                ? "(debug_mock_map).scx"
                : allBaseMaps[Random.Shared.Next(allBaseMaps.Count)];
            string[] allRaces = { "Terran", "Zerg", "Protoss" };
            var enemies = allRaces.Where(r => r != playerRace).ToList();
            string e1Race = enemies[0];
            string e2Race = enemies[1];

            string missionId = "EP01_M01";
            string fileName = $"{missionId}_{playerRace}_Landing.scx";
            int heroLevel = 1;
            var (heroUid, heroBaseName, heroRoleTitle, heroHp, heroArmor, heroDmg, heroWep, cmdrPortrait, heroPortrait) =
                AiMissionDirector.GetScenarioHeroDefaults(scenarioId, playerRace);
            string heroName = $"{heroBaseName} Lv.{heroLevel}";

            string scenarioName = AiMissionDirector.GetScenarioDisplayName(scenarioId);
            string pFactionName = AiMissionDirector.GetScenarioFactionName(scenarioId, playerRace);
            string cmdrLabel = AiMissionDirector.GetScenarioCommanderLabel(scenarioId, playerRace);
            string e1Name = AiMissionDirector.GetScenarioFactionName(scenarioId, e1Race);
            string e2Name = AiMissionDirector.GetScenarioFactionName(scenarioId, e2Race);
            var diff = ComputeDifficultyProfile(missionNum: 1, missionLimit: missionLimit);

            var players = new List<MissionSpecBuilder.PlayerSpec>
            {
                new()
                {
                    Slot = 0, Type = "Human", Race = playerRace, Color = 3, Force = 0, Corner = "Random",
                    StartOre = diff.PlayerStartOre, StartGas = diff.PlayerStartGas,
                    Units = BuildBaseUnits(playerRace, isPlayer: true, heroUid, missionNum: diff.PlayerBaseTier)
                },
                new()
                {
                    Slot = 1, Type = "Computer", Race = e1Race, Color = 0, Force = 1, Corner = "Random",
                    AiScript = GetAiScript(e1Race), StartOre = diff.AiStartOre, StartGas = diff.AiStartGas,
                    Units = BuildBaseUnits(e1Race, isPlayer: false, 0, missionNum: diff.EnemyBaseTier)
                }
            };
            var victoryOwners = new List<int> { 1 };
            var objectives = new List<string>
            {
                "[주 목표]",
                $"- {{P1_CLOCK}} {e1Name} 파괴"
            };
            if (diff.EnemyCount >= 2)
            {
                players.Add(new()
                {
                    Slot = 2, Type = "Computer", Race = e2Race, Color = 1, Force = 1, Corner = "Random",
                    AiScript = GetAiScript(e2Race), StartOre = diff.AiStartOre, StartGas = diff.AiStartGas,
                    Units = BuildBaseUnits(e2Race, isPlayer: false, 0, missionNum: diff.EnemyBaseTier)
                });
                victoryOwners.Add(2);
                objectives.Add($"- {{P2_CLOCK}} {e2Name} 파괴");
            }
            players.Add(new()
            {
                Slot = 3, Type = "RescuePassive", Race = playerRace, Color = 2, Force = 0, Corner = "Random",
                Units = BuildRescueUnits(playerRace)
            });
            objectives.Add("[보조 목표]");
            objectives.Add($"- {heroName} 생존");

            string enemySummary = diff.EnemyCount >= 2
                ? $"{e1Name}({e1Race}) · {e2Name}({e2Race})"
                : $"{e1Name}({e1Race})";

            var aiResult = AiMissionDirector.TryGenerateCreative(workspaceRoot, settings, new AiMissionDirector.MissionPromptContext
            {
                ScenarioId = scenarioId,
                ScenarioName = scenarioName,
                MissionId = missionId,
                MissionNumber = 1,
                MissionLimitLabel = missionLimitRaw,
                PlayerRace = playerRace,
                PlayerFactionName = pFactionName,
                CommanderLabel = cmdrLabel,
                HeroName = heroName,
                HeroLevel = heroLevel,
                Enemy1Race = e1Race,
                Enemy1FactionName = e1Name,
                Enemy2Race = e2Race,
                Enemy2FactionName = e2Name,
                UseTwoEnemies = diff.EnemyCount >= 2,
                NodeName = "초기 상륙 거점",
                BattleType = "border_clash",
                BattleLabel = "개전 교두보 확보",
                DifficultyLabel = diff.Label,
                DifficultyTier = diff.Tier
            });
            var ai = aiResult.Creative;

            string spk0 = ai?.BriefingSpeaker0 ?? cmdrLabel;
            string spk1 = ai?.BriefingSpeaker1 ?? heroName;
            string line0 = ai?.BriefingLinesKo?.ElementAtOrDefault(0) is { Length: > 0 } l0
                ? $"\x07{spk0}: \x04\"{l0}\""
                : $"\x07{cmdrLabel}: \x04\"{pFactionName} 선발대가 {scenarioName} 첫 전선에 진입했습니다.\"";
            string line1 = ai?.BriefingLinesKo?.ElementAtOrDefault(1) is { Length: > 0 } l1
                ? $"\x07{spk1}: \x04\"{l1}\""
                : (diff.EnemyCount >= 2
                    ? $"\x07{heroName}: \x04\"전방의 {e1Name}, {e2Name} 기지를 격파하여 교두보를 확보하겠다!\""
                    : $"\x07{heroName}: \x04\"전방의 {e1Name} 전초기지를 격파하여 교두보를 확보하겠다!\"");
            string line2 = ai?.BriefingLinesKo?.ElementAtOrDefault(2) is { Length: > 0 } l2
                ? $"\x07{spk0}: \x04\"{l2}\""
                : $"\x07{cmdrLabel}: \x04\"작전을 개시하십시오.\"";

            string missionTitle = !string.IsNullOrWhiteSpace(ai?.Title)
                ? ai.Title!
                : $"{scenarioName} {missionId}: 첫 교두보 ({playerRace})";
            string missionDesc = !string.IsNullOrWhiteSpace(ai?.Description)
                ? $"{ai.Description}\r\n난이도: {diff.Label} (Tier {diff.Tier}) · 영웅: {heroName}"
                : $"{scenarioName} 시작 미션 ({playerRace}) · 난이도: {diff.Label} (Tier {diff.Tier})\r\n영웅: {heroName} (HP {heroHp} / 방어 {heroArmor} / 공격 {heroDmg})\r\n적: {enemySummary}";

            var spec = new MissionSpecBuilder.MissionSpec
            {
                MissionId = missionId,
                Title = missionTitle,
                Description = missionDesc,
                OutputFile = fileName,
                MissionType = "annihilation",
                BaseMap = pickedBaseMap,
                Objectives = objectives,
                Forces = new List<MissionSpecBuilder.ForceSpec>
                {
                    new() { Name = pFactionName, Allied = true },
                    new() { Name = "적대 세력", Allied = false },
                    new() { Name = "Force 3", Allied = false },
                    new() { Name = "Force 4", Allied = false }
                },
                Players = players,
                Heroes = new List<MissionSpecBuilder.HeroStatSpec>
                {
                    new()
                    {
                        UnitId = heroUid,
                        DisplayName = heroName,
                        Hp = heroHp,
                        Armor = heroArmor,
                        WeaponId = heroWep,
                        WeaponDamage = heroDmg,
                        WeaponUpgradeBonus = 3
                    }
                },
                Briefing = new MissionSpecBuilder.BriefingSpec
                {
                    OpeningPattern = "player_first",
                    Steps = new List<MissionSpecBuilder.BriefingStep>
                    {
                        new() { Action = "show", Slot = 0, UnitId = cmdrPortrait },
                        new() { Action = "show", Slot = 1, UnitId = heroPortrait },
                        new() { Action = "speak", Slot = 0, DurationMs = 3800, Subtitle = line0 },
                        new() { Action = "speak", Slot = 1, DurationMs = 3800, Subtitle = line1 },
                        new() { Action = "hide", Slot = 1 },
                        new() { Action = "speak", Slot = 0, DurationMs = 3200, Subtitle = line2 }
                    }
                },
                TypeConfig = new MissionSpecBuilder.TypeConfigSpec
                {
                    RescuePlayerSlot = 3,
                    VictoryDestroyOwners = victoryOwners,
                    NonFatalHeroUnitIds = new List<int> { heroUid },
                    KillMilestones = new List<MissionSpecBuilder.KillMilestoneSpec>()
                }
            };

            string genSpecDir = Path.Combine(workspaceRoot, "campaign", "generated_specs");
            Directory.CreateDirectory(genSpecDir);
            string genSpecPath = Path.Combine(genSpecDir, $"{missionId}_{playerRace}.json");
            File.WriteAllText(genSpecPath, JsonSerializer.Serialize(spec, PrettyJson), Encoding.UTF8);

            string? wavDir = null;
            string voiceNote = "";
            if (enableVoice && !simulateMapBuild)
            {
                var (okVoice, vDir, vMsg) = TryGenerateBriefingVoices(workspaceRoot, missionId, playerRace, spec, e1Name, e2Name, heroName, ai?.BriefingLinesEn);
                if (okVoice) wavDir = vDir;
                else voiceNote = $" ({vMsg})";
            }

            Dictionary<int, string> assignedCorners;
            string? deployWarning = null;
            if (simulateMapBuild)
            {
                assignedCorners = CreateSimulatedCorners(spec.Players);
                DebugLog($"[DEBUG SIM] Skipped .scx build for {missionId} (no base_maps found)");
            }
            else
            {
                string? safeDeployDir = TryEnsureDeployDir(deployDir, out deployWarning);
                (_, assignedCorners) = MissionSpecBuilder.BuildFromSpec(
                    spec,
                    baseMapsDir!,
                    Path.Combine(workspaceRoot, "output"),
                    wavDir: wavDir,
                    deployDir: safeDeployDir,
                    randomizeCorners: true);
            }

            string p1Clock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(0, "SW"));
            string e1Clock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(1, "NW"));
            string e2Clock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(2, "NE"));
            string deployFolder = string.IsNullOrWhiteSpace(settings.DeployFolderName) ? "TarosIV_Campaign" : settings.DeployFolderName;

            var state = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();

            state["scenarioId"] = scenarioId;
            state["playerRace"] = playerRace;
            state["enableVoice"] = enableVoice;
            state["campaignPhase"] = "ready_to_play";
            state["activeHero"] = new JsonObject
            {
                ["id"] = playerRace.ToLowerInvariant() + "_hero",
                ["name"] = heroBaseName,
                ["title"] = heroRoleTitle,
                ["race"] = playerRace,
                ["status"] = "Alive",
                ["level"] = heroLevel,
                ["xp"] = 0,
                ["nextXp"] = 60,
                ["hp"] = heroHp,
                ["armor"] = heroArmor,
                ["damage"] = heroDmg,
                ["kills"] = 0
            };
            state["fallenHeroes"] = new JsonArray();
            state["campaignProgress"] = new JsonObject
            {
                ["completed"] = 0,
                ["limit"] = missionLimit.HasValue ? JsonValue.Create(missionLimit.Value) : JsonValue.Create("infinite"),
                ["endingReached"] = false,
                ["lastTerritoryEvent"] = "init"
            };
            state["currentMission"] = new JsonObject
            {
                ["id"] = missionId,
                ["title"] = spec.Title,
                ["file"] = $"output/{fileName}",
                ["specFile"] = $"campaign/generated_specs/{missionId}_{playerRace}.json",
                ["baseMap"] = pickedBaseMap,
                ["startClock"] = p1Clock,
                ["race"] = playerRace,
                ["type"] = "Annihilation",
                ["objectives"] = new JsonObject
                {
                    ["primary"] = $"{e1Clock} {e1Name} / {e2Clock} {e2Name} 파괴",
                    ["optional"] = $"{heroName} 생존"
                },
                ["generatedAtUtc"] = DateTime.UtcNow.ToString("o"),
                ["status"] = "ReadyToPlay"
            };
            state["usedMaps"] = new JsonArray { pickedBaseMap };
            File.WriteAllText(statePath, state.ToJsonString(PrettyJson), Encoding.UTF8);

            DebugLog($"Mission started: {missionId} | scenario={scenarioId} | file={fileName} | start={p1Clock} | race={playerRace} | diff=Tier{diff.Tier}({diff.Label}) | enemies={diff.EnemyCount} | ai={aiResult.UsedAi}({aiResult.Provider}/{aiResult.Model}) | simulated={simulateMapBuild} | voice={enableVoice}{voiceNote}");
            string startMsg = simulateMapBuild
                ? (aiResult.UsedAi ? $"미션이 생성되었습니다. (AI: {aiResult.Model} · 디버그 시뮬레이션)" : "미션이 생성되었습니다. (디버그 시뮬레이션 — 기본 맵 미설치)")
                : (aiResult.UsedAi ? $"미션이 생성되었습니다. (AI: {aiResult.Model})" : "미션이 생성되었습니다.");
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                debug = _debugMode,
                simulated = simulateMapBuild,
                aiUsed = aiResult.UsedAi,
                aiProvider = aiResult.Provider,
                aiModel = aiResult.Model,
                aiNote = aiResult.Note,
                missionId,
                missionTitle,
                fileName,
                deployFolder,
                deployPath = Path.Combine(deployDir, fileName),
                deployWarning,
                startClock = p1Clock,
                race = playerRace,
                enableVoice,
                missionLimit = missionLimitRaw,
                message = startMsg,
                state
            });
            return;
        }

        if (method == "POST" && path == "/api/switch-race")
        {
            using var reader = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body)
                ? new JsonObject()
                : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());

            var state = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();

            string scenarioId = req["scenarioId"]?.GetValue<string>()
                ?? state["scenarioId"]?.GetValue<string>()
                ?? "taros_iv";
            string oldRace = NormalizeRace(state["playerRace"]?.GetValue<string>() ?? "Terran");
            string newRace = NormalizeRace(req["race"]?.GetValue<string>() ?? oldRace);
            string missionLimitRaw = req["missionLimit"]?.ToString() ?? "10";
            int? missionLimit = int.TryParse(missionLimitRaw, out int ml) && ml > 0 ? ml : null;
            string nodeName = req["nodeName"]?.GetValue<string>() ?? "핵심 전선 거점";
            string battleType = req["battleType"]?.GetValue<string>() ?? "border_clash";
            string? enemyRace1Req = req["enemyRace1"]?.GetValue<string>();
            string? enemyRace2Req = req["enemyRace2"]?.GetValue<string>();
            string missionArchetype = req["missionArchetype"]?.GetValue<string>() ?? "";
            string missionArchetypeLabel = req["missionArchetypeLabel"]?.GetValue<string>() ?? "";
            string regionLore = req["regionLore"]?.GetValue<string>() ?? "";
            string missionOverview = req["missionOverview"]?.GetValue<string>() ?? "";
            string contextNote = req["contextNote"]?.GetValue<string>() ?? "";
            bool enableVoice = req["enableVoice"]?.GetValue<bool>()
                ?? (state["enableVoice"]?.GetValue<bool>() ?? false);

            var (baseMapsDir, allBaseMaps) = FindBaseMaps(workspaceRoot, settings);
            bool simulateMapBuild = allBaseMaps.Count == 0;
            if (simulateMapBuild && !_debugMode)
            {
                WriteJson(ctx.Response, 500, new { ok = false, error = MissingBaseMapsError });
                return;
            }

            // Preserve previous race's hero progress and load/init the newly chosen race's hero
            var raceHeroes = state["raceHeroes"]?.AsObject() ?? new JsonObject();
            if (state["activeHero"] is JsonObject prevHeroObj)
            {
                raceHeroes[oldRace] = JsonNode.Parse(prevHeroObj.ToJsonString());
            }

            var (heroUid, heroBaseDefault, heroRoleTitle, baseHeroHp, baseHeroArmor, baseHeroDmg, heroWep, cmdrPortrait, heroPortrait) =
                AiMissionDirector.GetScenarioHeroDefaults(scenarioId, newRace);

            JsonObject newHeroObj;
            if (raceHeroes[newRace] is JsonObject savedHero)
            {
                newHeroObj = JsonNode.Parse(savedHero.ToJsonString())!.AsObject();
            }
            else
            {
                newHeroObj = new JsonObject
                {
                    ["id"] = newRace.ToLowerInvariant() + "_hero",
                    ["name"] = heroBaseDefault,
                    ["title"] = heroRoleTitle,
                    ["race"] = newRace,
                    ["status"] = "Alive",
                    ["level"] = 1,
                    ["xp"] = 0,
                    ["nextXp"] = 60,
                    ["hp"] = baseHeroHp,
                    ["armor"] = baseHeroArmor,
                    ["damage"] = baseHeroDmg,
                    ["kills"] = 0
                };
            }
            raceHeroes[newRace] = JsonNode.Parse(newHeroObj.ToJsonString());
            state["raceHeroes"] = raceHeroes;

            int heroLevel = newHeroObj["level"]?.GetValue<int>() ?? 1;
            uint heroHp = newHeroObj["hp"]?.GetValue<uint>() ?? baseHeroHp;
            byte heroArmor = newHeroObj["armor"]?.GetValue<byte>() ?? baseHeroArmor;
            ushort heroDmg = newHeroObj["damage"]?.GetValue<ushort>() ?? baseHeroDmg;
            string heroBaseName = newHeroObj["name"]?.GetValue<string>() ?? heroBaseDefault;
            string heroName = $"{heroBaseName} Lv.{heroLevel}";

            string scenarioName = AiMissionDirector.GetScenarioDisplayName(scenarioId);
            string oldFactionName = AiMissionDirector.GetScenarioFactionName(scenarioId, oldRace);
            string pFactionName = AiMissionDirector.GetScenarioFactionName(scenarioId, newRace);
            string cmdrLabel = AiMissionDirector.GetScenarioCommanderLabel(scenarioId, newRace);

            string[] allRaces = { "Terran", "Zerg", "Protoss" };
            var rivals = allRaces.Where(r => r != newRace).ToList();
            string e1Race = !string.IsNullOrWhiteSpace(enemyRace1Req) && NormalizeRace(enemyRace1Req) != newRace
                ? NormalizeRace(enemyRace1Req)
                : (oldRace != newRace ? oldRace : rivals[0]);
            string e2Race = !string.IsNullOrWhiteSpace(enemyRace2Req) && NormalizeRace(enemyRace2Req) != newRace && NormalizeRace(enemyRace2Req) != e1Race
                ? NormalizeRace(enemyRace2Req)
                : (rivals.FirstOrDefault(r => r != e1Race) ?? e1Race);

            string e1Name = AiMissionDirector.GetScenarioFactionName(scenarioId, e1Race);
            string e2Name = AiMissionDirector.GetScenarioFactionName(scenarioId, e2Race);

            var diff = ComputeDifficultyProfile(missionNum: 1, missionLimit: missionLimit);
            bool useTwoEnemies = battleType == "three_way_junction" || diff.EnemyCount >= 2;
            string battleLabel = battleType switch
            {
                "interior_cleanup" => "세력권 내부 탈환전",
                "three_way_junction" => "3종족 교차 결전",
                _ => oldRace != newRace ? "전선 역습·탈환전" : "접경 지역 공방전"
            };

            int switchIndex = (state["history"]?.AsArray().Count ?? 0) + 1;
            string missionId = $"SW{switchIndex:D2}_M01";
            string fileName = $"{missionId}_{newRace}_Counterattack.scx";

            var usedMaps = state["usedMaps"]?.AsArray().Select(x => x!.GetValue<string>()).ToList() ?? new List<string>();
            string pickedBaseMap = simulateMapBuild
                ? "(debug_mock_map).scx"
                : (allBaseMaps.FirstOrDefault(m => !usedMaps.Contains(m))
                    ?? allBaseMaps[Random.Shared.Next(allBaseMaps.Count)]);
            if (!simulateMapBuild)
            {
                if (state["usedMaps"] is not JsonArray umArr)
                {
                    umArr = new JsonArray();
                    state["usedMaps"] = umArr;
                }
                if (!usedMaps.Contains(pickedBaseMap)) umArr.Add(pickedBaseMap);
            }

            var players = new List<MissionSpecBuilder.PlayerSpec>
            {
                new()
                {
                    Slot = 0, Type = "Human", Race = newRace, Color = 3, Force = 0, Corner = "Random",
                    StartOre = diff.PlayerStartOre, StartGas = diff.PlayerStartGas,
                    Units = BuildBaseUnits(newRace, isPlayer: true, heroUid, missionNum: diff.PlayerBaseTier)
                },
                new()
                {
                    Slot = 1, Type = "Computer", Race = e1Race, Color = 0, Force = 1, Corner = "Random",
                    AiScript = GetAiScript(e1Race), StartOre = diff.AiStartOre, StartGas = diff.AiStartGas,
                    Units = BuildBaseUnits(e1Race, isPlayer: false, 0, missionNum: diff.EnemyBaseTier)
                }
            };
            var victoryOwners = new List<int> { 1 };
            var objectives = new List<string>
            {
                "[주 목표]",
                $"- {{P1_CLOCK}} {e1Name} 격파 ({nodeName})"
            };
            if (useTwoEnemies)
            {
                players.Add(new()
                {
                    Slot = 2, Type = "Computer", Race = e2Race, Color = 1, Force = 1, Corner = "Random",
                    AiScript = GetAiScript(e2Race), StartOre = diff.AiStartOre, StartGas = diff.AiStartGas,
                    Units = BuildBaseUnits(e2Race, isPlayer: false, 0, missionNum: diff.EnemyBaseTier)
                });
                victoryOwners.Add(2);
                objectives.Add($"- {{P2_CLOCK}} {e2Name} 격파");
            }
            players.Add(new()
            {
                Slot = 3, Type = "RescuePassive", Race = newRace, Color = 2, Force = 0, Corner = "Random",
                Units = BuildRescueUnits(newRace)
            });
            objectives.Add("[보조 목표]");
            objectives.Add($"- {heroName} 생존");

            string switchSummary = oldRace != newRace
                ? $"Faction Perspective Switch: The player switched from {oldFactionName} ({oldRace}) to {pFactionName} ({newRace}) mid-war to launch a counteroffensive at '{nodeName}' against {e1Name}. {contextNote}"
                : $"Campaign Continuation: The player reaffirmed command of {pFactionName} ({newRace}) with a fresh mission target at '{nodeName}'. {contextNote}";

            var aiResult = AiMissionDirector.TryGenerateCreative(workspaceRoot, settings, new AiMissionDirector.MissionPromptContext
            {
                ScenarioId = scenarioId,
                ScenarioName = scenarioName,
                MissionId = missionId,
                MissionNumber = 1,
                MissionLimitLabel = missionLimitRaw,
                PlayerRace = newRace,
                PlayerFactionName = pFactionName,
                CommanderLabel = cmdrLabel,
                HeroName = heroName,
                HeroLevel = heroLevel,
                Enemy1Race = e1Race,
                Enemy1FactionName = e1Name,
                Enemy2Race = e2Race,
                Enemy2FactionName = e2Name,
                UseTwoEnemies = useTwoEnemies,
                NodeName = nodeName,
                BattleType = battleType,
                BattleLabel = !string.IsNullOrWhiteSpace(missionArchetypeLabel) ? missionArchetypeLabel : battleLabel,
                MissionArchetype = missionArchetype,
                MissionArchetypeLabel = missionArchetypeLabel,
                RegionLore = regionLore,
                MissionOverview = missionOverview,
                DifficultyLabel = diff.Label,
                DifficultyTier = diff.Tier,
                PreviousBattleSummary = switchSummary
            });
            var ai = aiResult.Creative;

            string effectiveLabel = !string.IsNullOrWhiteSpace(missionArchetypeLabel) ? missionArchetypeLabel : battleLabel;
            string spk0 = ai?.BriefingSpeaker0 ?? cmdrLabel;
            string spk1 = ai?.BriefingSpeaker1 ?? heroName;
            string fallbackSwLine0 = !string.IsNullOrWhiteSpace(missionOverview)
                ? (missionOverview.Length > 92 ? missionOverview[..90] + "…" : missionOverview)
                : (oldRace != newRace
                    ? $"전황이 급변했습니다. 이제 {pFactionName} 지휘부가 {nodeName} 반격 작전을 개시합니다."
                    : $"{pFactionName}가 {nodeName} 전선으로 새 작전을 전개합니다.");
            string line0 = ai?.BriefingLinesKo?.ElementAtOrDefault(0) is { Length: > 0 } sl0
                ? $"\x07{spk0}: \x04\"{sl0}\""
                : $"\x07{cmdrLabel}: \x04\"{fallbackSwLine0}\"";
            string line1 = ai?.BriefingLinesKo?.ElementAtOrDefault(1) is { Length: > 0 } sl1
                ? $"\x07{spk1}: \x04\"{sl1}\""
                : $"\x07{heroName}: \x04\"{nodeName}의 {e1Name} 세력을 몰아내고 판도를 뒤집겠다!\"";
            string line2 = ai?.BriefingLinesKo?.ElementAtOrDefault(2) is { Length: > 0 } sl2
                ? $"\x07{spk0}: \x04\"{sl2}\""
                : $"\x07{cmdrLabel}: \x04\"전 부대 출격하십시오.\"";

            string missionTitle = !string.IsNullOrWhiteSpace(ai?.Title)
                ? ai.Title!
                : $"{scenarioName} {missionId}: {nodeName} ({effectiveLabel})";
            string missionDesc = !string.IsNullOrWhiteSpace(ai?.Description)
                ? $"{ai.Description}\r\n난이도: {diff.Label} (Tier {diff.Tier}) · 영웅: {heroName}"
                : (!string.IsNullOrWhiteSpace(missionOverview)
                    ? $"{missionOverview}\r\n영웅: {heroName} (HP {heroHp} / 방어 {heroArmor} / 공격 {heroDmg})"
                    : $"{scenarioName} {effectiveLabel} ({pFactionName}) · 지역: {nodeName}\r\n영웅: {heroName} (HP {heroHp} / 방어 {heroArmor} / 공격 {heroDmg})");

            var spec = new MissionSpecBuilder.MissionSpec
            {
                MissionId = missionId,
                Title = missionTitle,
                Description = missionDesc,
                OutputFile = fileName,
                MissionType = "annihilation",
                BaseMap = pickedBaseMap,
                Objectives = objectives,
                Forces = new List<MissionSpecBuilder.ForceSpec>
                {
                    new() { Name = pFactionName, Allied = true },
                    new() { Name = e1Name, Allied = false },
                    new() { Name = useTwoEnemies ? e2Name : "Force 3", Allied = false },
                    new() { Name = "Force 4", Allied = false }
                },
                Players = players,
                Heroes = new List<MissionSpecBuilder.HeroStatSpec>
                {
                    new()
                    {
                        UnitId = heroUid,
                        DisplayName = heroName,
                        Hp = heroHp,
                        Armor = heroArmor,
                        WeaponId = heroWep,
                        WeaponDamage = heroDmg,
                        WeaponUpgradeBonus = (ushort)(2 + heroLevel)
                    }
                },
                Briefing = new MissionSpecBuilder.BriefingSpec
                {
                    OpeningPattern = "player_first",
                    Steps = new List<MissionSpecBuilder.BriefingStep>
                    {
                        new() { Action = "show", Slot = 0, UnitId = cmdrPortrait },
                        new() { Action = "show", Slot = 1, UnitId = heroPortrait },
                        new() { Action = "speak", Slot = 0, DurationMs = 3800, Subtitle = line0 },
                        new() { Action = "speak", Slot = 1, DurationMs = 3800, Subtitle = line1 },
                        new() { Action = "hide", Slot = 1 },
                        new() { Action = "speak", Slot = 0, DurationMs = 3200, Subtitle = line2 }
                    }
                },
                TypeConfig = new MissionSpecBuilder.TypeConfigSpec
                {
                    RescuePlayerSlot = 3,
                    VictoryDestroyOwners = victoryOwners,
                    NonFatalHeroUnitIds = new List<int> { heroUid },
                    KillMilestones = new List<MissionSpecBuilder.KillMilestoneSpec>()
                }
            };

            string genSpecDir = Path.Combine(workspaceRoot, "campaign", "generated_specs");
            Directory.CreateDirectory(genSpecDir);
            string genSpecPath = Path.Combine(genSpecDir, $"{missionId}_{newRace}.json");
            File.WriteAllText(genSpecPath, JsonSerializer.Serialize(spec, PrettyJson), Encoding.UTF8);

            string? wavDir = null;
            if (enableVoice && !simulateMapBuild)
            {
                var (okVoice, vDir, _) = TryGenerateBriefingVoices(workspaceRoot, missionId, newRace, spec, e1Name, useTwoEnemies ? e2Name : e1Name, heroName, ai?.BriefingLinesEn);
                if (okVoice) wavDir = vDir;
            }

            Dictionary<int, string> assignedCorners;
            string? deployWarning = null;
            if (simulateMapBuild)
            {
                assignedCorners = CreateSimulatedCorners(spec.Players);
                DebugLog($"[DEBUG SIM] Skipped .scx build for race-switch {missionId} (no base_maps found)");
            }
            else
            {
                string? safeDeployDir = TryEnsureDeployDir(deployDir, out deployWarning);
                (_, assignedCorners) = MissionSpecBuilder.BuildFromSpec(
                    spec, baseMapsDir!, Path.Combine(workspaceRoot, "output"),
                    wavDir: wavDir, deployDir: safeDeployDir, randomizeCorners: true);
            }

            string p1Clock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(0, "SW"));
            string e1Clock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(1, "NW"));
            string deployFolder = string.IsNullOrWhiteSpace(settings.DeployFolderName) ? "TarosIV_Campaign" : settings.DeployFolderName;

            state["scenarioId"] = scenarioId;
            state["playerRace"] = newRace;
            state["enableVoice"] = enableVoice;
            state["campaignPhase"] = "ready_to_play";
            state["activeHero"] = newHeroObj;
            state["campaignProgress"] = new JsonObject
            {
                ["completed"] = 0,
                ["limit"] = missionLimit.HasValue ? JsonValue.Create(missionLimit.Value) : JsonValue.Create("infinite"),
                ["endingReached"] = false,
                ["lastTerritoryEvent"] = "race_switched"
            };
            state["currentMission"] = new JsonObject
            {
                ["id"] = missionId,
                ["title"] = missionTitle,
                ["file"] = $"output/{fileName}",
                ["specFile"] = $"campaign/generated_specs/{missionId}_{newRace}.json",
                ["baseMap"] = pickedBaseMap,
                ["startClock"] = p1Clock,
                ["race"] = newRace,
                ["nodeName"] = nodeName,
                ["battleType"] = battleType,
                ["objectives"] = new JsonObject
                {
                    ["primary"] = $"{e1Clock} {e1Name} 격파 ({nodeName})",
                    ["optional"] = $"{heroName} 생존"
                },
                ["generatedAtUtc"] = DateTime.UtcNow.ToString("o"),
                ["status"] = "ReadyToPlay"
            };
            state["version"] = (state["version"]?.GetValue<int>() ?? 4) + 1;
            File.WriteAllText(statePath, state.ToJsonString(PrettyJson), Encoding.UTF8);

            DebugLog($"Race switched: {oldRace} -> {newRace} | mission={missionId} | node={nodeName} | file={fileName} | ai={aiResult.UsedAi} | simulated={simulateMapBuild}");
            string msg = oldRace != newRace
                ? $"{pFactionName}({newRace})로 전환되어 새 미션이 생성되었습니다."
                : $"{pFactionName}({newRace}) 새 미션이 생성되었습니다.";
            if (aiResult.UsedAi) msg += $" (AI: {aiResult.Model})";
            else if (simulateMapBuild) msg += " (디버그 시뮬레이션)";

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                debug = _debugMode,
                simulated = simulateMapBuild,
                aiUsed = aiResult.UsedAi,
                aiProvider = aiResult.Provider,
                aiModel = aiResult.Model,
                missionId,
                missionTitle,
                fileName,
                deployFolder,
                deployWarning,
                startClock = p1Clock,
                race = newRace,
                missionLimit = missionLimitRaw,
                message = msg,
                state
            });
            return;
        }

        if (method == "POST" && path == "/api/debug-simulate-win")
        {
            if (!_debugMode)
            {
                WriteJson(ctx.Response, 403, new { ok = false, error = "디버깅 모드(-debug=True)에서만 사용할 수 있습니다." });
                return;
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

            string liveBfPathDbg = Path.Combine(workspaceRoot, "campaign", "live_battlefield.json");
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
            File.WriteAllText(liveBfPathDbg, liveSnapshotDbg.ToJsonString(PrettyJson), Encoding.UTF8);
            DebugLog($"[DEBUG WIN] Wrote pending live_battlefield.json for {curId} (duration={durationFormatted}, apm={apm}, orders={enemyOrders})");

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                debug = true,
                message = "승리 결과가 기록되었습니다. 이제 '전장 상황 업데이트' 버튼을 눌러주세요."
            });
            return;
        }

        if (method == "POST" && path == "/api/complete-mission")
        {
            string outcome = ctx.Request.QueryString["outcome"] ?? "victory";
            string mode = ctx.Request.QueryString["mode"] ?? "full"; // "analyze" (step 1) or "full" (legacy)
            bool debugWin = string.Equals(ctx.Request.QueryString["debugWin"], "true", StringComparison.OrdinalIgnoreCase);
            string missionLimitRaw = ctx.Request.QueryString["missionLimit"] ?? "infinite";
            int? missionLimit = int.TryParse(missionLimitRaw, out int ml) && ml > 0 ? ml : null;
            string? enableVoiceQs = ctx.Request.QueryString["enableVoice"];

            if (debugWin && !_debugMode)
            {
                WriteJson(ctx.Response, 403, new { ok = false, error = "디버깅 모드(-debug=True)에서만 사용할 수 있습니다." });
                return;
            }

            var state = JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject();
            var curMission = state["currentMission"]?.AsObject() ?? new JsonObject();
            var existingReps = Directory.GetFiles(replaysDir, "*.rep").Length;
            int repNum = existingReps + 1;
            string curId = curMission["id"]?.GetValue<string>() ?? $"EP02_M{repNum:D2}";
            string curTitle = curMission["title"]?.GetValue<string>() ?? curId;

            int enemyOrders;
            double apm;
            string durationFormatted;
            string replaySourceLabel;
            string savedRepRel;

            string liveBfPath = Path.Combine(workspaceRoot, "campaign", "live_battlefield.json");
            bool usedPendingDebugSnapshot = false;
            if (!debugWin && _debugMode && File.Exists(liveBfPath))
            {
                try
                {
                    var pendingSnap = JsonNode.Parse(File.ReadAllText(liveBfPath, Encoding.UTF8))?.AsObject();
                    if (pendingSnap?["pendingUpdate"]?.GetValue<bool>() == true)
                    {
                        enemyOrders = pendingSnap["enemyOrders"]?.GetValue<int>() ?? 120;
                        apm = pendingSnap["apm"]?.GetValue<double>() ?? 135;
                        durationFormatted = pendingSnap["duration"]?.GetValue<string>() ?? "10:00";
                        replaySourceLabel = "debug_simulated";
                        savedRepRel = "(debug simulated)";
                        usedPendingDebugSnapshot = true;
                        DebugLog($"Consumed pending debug live_battlefield.json for {curId}");
                    }
                    else
                    {
                        enemyOrders = 0; apm = 0; durationFormatted = "00:00"; replaySourceLabel = "replay"; savedRepRel = "";
                    }
                }
                catch { enemyOrders = 0; apm = 0; durationFormatted = "00:00"; replaySourceLabel = "replay"; savedRepRel = ""; }
            }
            else
            {
                enemyOrders = 0; apm = 0; durationFormatted = "00:00"; replaySourceLabel = "replay"; savedRepRel = "";
            }

            if (debugWin)
            {
                // Debug simulated win: bypass LastReplay.rep check & timestamp guard
                enemyOrders = Random.Shared.Next(80, 185);
                apm = Math.Round(115 + Random.Shared.NextDouble() * 55, 1);
                durationFormatted = $"{Random.Shared.Next(7, 15):D2}:{Random.Shared.Next(0, 60):D2}";
                replaySourceLabel = "debug_simulated";
                savedRepRel = "(debug simulated)";
                DebugLog($"Simulated win applied for {curId}: duration={durationFormatted}, apm={apm}, orders={enemyOrders}");
            }
            else if (!usedPendingDebugSnapshot)
            {
                if (!File.Exists(lastReplayPath))
                {
                    WriteJson(ctx.Response, 404, new
                    {
                        ok = false,
                        error = $"리플레이 파일을 찾을 수 없습니다: {lastReplayPath}"
                    });
                    return;
                }

                // Guard against stale LastReplay.rep created before the current mission was generated
                DateTime replayWriteUtc = File.GetLastWriteTimeUtc(lastReplayPath);
                DateTime? missionGenUtc = null;
                string? genAtStr = curMission["generatedAtUtc"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(genAtStr) &&
                    DateTime.TryParse(genAtStr, null, System.Globalization.DateTimeStyles.RoundtripKind, out DateTime parsedGen))
                {
                    missionGenUtc = parsedGen.ToUniversalTime();
                }
                else
                {
                    string? curRelFile = curMission["file"]?.GetValue<string>();
                    if (!string.IsNullOrWhiteSpace(curRelFile))
                    {
                        string absScx = Path.Combine(workspaceRoot, curRelFile.Replace('/', Path.DirectorySeparatorChar));
                        if (File.Exists(absScx))
                            missionGenUtc = File.GetLastWriteTimeUtc(absScx);
                    }
                }

                if (missionGenUtc.HasValue && replayWriteUtc < missionGenUtc.Value)
                {
                    WriteJson(ctx.Response, 409, new
                    {
                        ok = false,
                        notPlayed = true,
                        error = "아직 게임을 플레이하지 않았습니다. 게임을 플레이한 뒤 '전장 상황 업데이트' 버튼을 눌러주세요."
                    });
                    return;
                }

                string savedRepPath = Path.Combine(replaysDir, $"{repNum:D2}.rep");
                File.Copy(lastReplayPath, savedRepPath, overwrite: true);

                var rep = ReplayAnalyzer.Analyze(savedRepPath);
                string analysisPath = Path.Combine(replaysDir, $"{repNum:D2}.analysis.json");
                File.WriteAllText(analysisPath, JsonSerializer.Serialize(rep, PrettyJson), Encoding.UTF8);

                enemyOrders = rep.SectorCombatActivity.Sum(s => s.AttackOrTargetOrders);
                apm = rep.Players.FirstOrDefault()?.Apm ?? 0;
                durationFormatted = rep.DurationFormatted;
                replaySourceLabel = "replay";
                savedRepRel = $"campaign/replays/{repNum:D2}.rep";
                DebugLog($"Replay analyzed for {curId}: duration={durationFormatted}, apm={apm}, orders={enemyOrders}");
            }

            // Write real-time battlefield snapshot (unified bridge for both real replays and debug simulations)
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
            File.WriteAllText(liveBfPath, liveSnapshot.ToJsonString(PrettyJson), Encoding.UTF8);

            if (outcome == "defeat")
            {
                var hist = state["history"]!.AsArray();
                hist.Add(new JsonObject
                {
                    ["missionId"] = curId,
                    ["title"] = curTitle,
                    ["replayFile"] = savedRepRel,
                    ["duration"] = durationFormatted,
                    ["apm"] = apm,
                    ["outcome"] = "패배 (재도전 대기)"
                });
                File.WriteAllText(statePath, state.ToJsonString(PrettyJson), Encoding.UTF8);

                WriteJson(ctx.Response, 200, new
                {
                    ok = true,
                    action = "retry",
                    message = $"리플레이({durationFormatted}, {apm} APM) 기록 완료. 승리 시에만 다음 미션이 생성됩니다.",
                    state
                });
                return;
            }

            // Victory -> update active hero XP, level, stats & kills (1 active hero matching playerRace)
            string playerRace = NormalizeRace(state["playerRace"]?.GetValue<string>() ?? "Terran");
            var (heroUidDefault, heroNameDefault, baseHpDef, baseArmorDef, baseDmgDef, _, _, _) = GetRaceHeroDefaults(playerRace, 1);
            var activeHero = state["activeHero"]?.AsObject();
            if (activeHero == null || !string.Equals(activeHero["race"]?.GetValue<string>(), playerRace, StringComparison.OrdinalIgnoreCase))
            {
                activeHero = new JsonObject
                {
                    ["id"] = playerRace.ToLowerInvariant() + "_hero",
                    ["name"] = heroNameDefault.Replace(" Lv.1", ""),
                    ["title"] = playerRace switch { "Terran" => "마린 영웅", "Protoss" => "드라군 영웅", _ => "히드라리스크 영웅" },
                    ["race"] = playerRace,
                    ["status"] = "Alive",
                    ["level"] = 1,
                    ["xp"] = 0,
                    ["nextXp"] = 60,
                    ["hp"] = baseHpDef,
                    ["armor"] = baseArmorDef,
                    ["damage"] = baseDmgDef,
                    ["kills"] = 0
                };
            }

            int heroLevel = activeHero["level"]?.GetValue<int>() ?? 1;
            int heroXp = activeHero["xp"]?.GetValue<int>() ?? 0;
            int heroKills = activeHero["kills"]?.GetValue<int>() ?? 0;
            int gainedXp = 40 + (enemyOrders >= 5 ? enemyOrders : 0);
            int gainedKills = Math.Max(1, enemyOrders / 3); // Approximate combat kills from replay orders
            heroXp += gainedXp;
            heroKills += gainedKills;

            int newLevel = 1 + (heroXp / 60);
            bool leveledUp = newLevel > heroLevel;
            if (leveledUp) heroLevel = newLevel;

            uint heroHp = (uint)(baseHpDef + (heroLevel - 1) * 150);
            byte heroArmor = (byte)(baseArmorDef + (heroLevel - 1));
            ushort heroDamage = (ushort)(baseDmgDef + (heroLevel - 1) * 12);
            string heroBaseName = activeHero["name"]?.GetValue<string>() ?? heroNameDefault.Replace(" Lv.1", "");

            activeHero["level"] = heroLevel;
            activeHero["xp"] = heroXp;
            activeHero["nextXp"] = heroLevel * 60;
            activeHero["hp"] = heroHp;
            activeHero["armor"] = heroArmor;
            activeHero["damage"] = heroDamage;
            activeHero["kills"] = heroKills;
            state["activeHero"] = activeHero;

            // Keep legacy kalax_brood field synced only if playing Zerg
            if (playerRace == "Zerg")
            {
                var commanders = state["factions"]?["kalax_brood"]?["commanders"]?.AsArray();
                var borak = commanders?.FirstOrDefault(c => c?["name"]?.GetValue<string>() == "파쇄자 보라크")?.AsObject();
                if (borak != null)
                {
                    borak["level"] = heroLevel;
                    borak["combatXp"] = heroXp;
                }
            }

            // If mode == "analyze", stop after updating battlefield state & wait for user to click "다음 미션 생성"
            if (string.Equals(mode, "analyze", StringComparison.OrdinalIgnoreCase))
            {
                var histA = state["history"]!.AsArray();
                histA.Add(new JsonObject
                {
                    ["missionId"] = curId,
                    ["title"] = curTitle,
                    ["replayFile"] = savedRepRel,
                    ["duration"] = durationFormatted,
                    ["apm"] = apm,
                    ["outcome"] = $"승리! 공격 명령 {enemyOrders}회 · {heroBaseName} +{gainedXp} XP{(leveledUp ? $" (Lv.{heroLevel} 승급!)" : "")}"
                });

                double rollA = Random.Shared.NextDouble();
                string territoryEventA = rollA < 0.03 ? "counterattack" : rollA < 0.05 ? "rebellion" : "expansion";

                var prevProgA = state["campaignProgress"]?.AsObject();
                int completedA = (prevProgA?["completed"]?.GetValue<int>() ?? 0) + 1;
                bool endingA = missionLimit.HasValue && completedA >= missionLimit.Value;
                state["campaignProgress"] = new JsonObject
                {
                    ["completed"] = completedA,
                    ["limit"] = missionLimit.HasValue ? JsonValue.Create(missionLimit.Value) : JsonValue.Create("infinite"),
                    ["endingReached"] = endingA,
                    ["lastTerritoryEvent"] = territoryEventA
                };
                state["campaignPhase"] = endingA ? "ending" : "needs_next_mission";
                state["version"] = (state["version"]?.GetValue<int>() ?? 4) + 1;

                File.WriteAllText(statePath, state.ToJsonString(PrettyJson), Encoding.UTF8);

                WriteJson(ctx.Response, 200, new
                {
                    ok = true,
                    debug = _debugMode,
                    action = endingA ? "conquest_complete" : "battlefield_updated",
                    territoryEvent = territoryEventA,
                    completedMissions = completedA,
                    missionLimit = missionLimitRaw,
                    endingReached = endingA,
                    heroLevel,
                    gainedXp,
                    gainedKills,
                    duration = durationFormatted,
                    apm,
                    source = replaySourceLabel,
                    message = "전장 상황이 업데이트되었습니다. 다음 전장을 선택한 뒤 '다음 미션 생성' 버튼을 눌러주세요.",
                    state
                });
                return;
            }

            // Pick next base map & alternate enemy faction
            var (baseMapsDir, allBaseMaps) = FindBaseMaps(workspaceRoot, settings);
            bool simulateMapBuild = allBaseMaps.Count == 0;
            if (simulateMapBuild && !_debugMode)
            {
                WriteJson(ctx.Response, 500, new { ok = false, error = MissingBaseMapsError });
                return;
            }
            var usedMaps = state["usedMaps"]?.AsArray().Select(x => x!.GetValue<string>()).ToList() ?? new List<string>();
            string nextBaseMap = simulateMapBuild
                ? "(debug_mock_map).scx"
                : (allBaseMaps.FirstOrDefault(m => !usedMaps.Contains(m))
                    ?? allBaseMaps[repNum % Math.Max(1, allBaseMaps.Count)]);

            if (!simulateMapBuild && state["usedMaps"] is JsonArray usedArr && !usedMaps.Contains(nextBaseMap))
                usedArr.Add(nextBaseMap);

            string nextPlayerRace = NormalizeRace(state["playerRace"]?.GetValue<string>() ?? "Zerg");
            string[] allRaces = { "Terran", "Zerg", "Protoss" };
            var rivalRaces = allRaces.Where(r => r != nextPlayerRace).ToList();

            int nextNum = repNum + 1;
            if (nextNum < 2) nextNum = 2;
            string nextId = $"EP02_M{nextNum:D2}";
            string enemyRace = rivalRaces[nextNum % rivalRaces.Count];
            string enemyName = GetRaceFactionName(enemyRace);
            string enemyAi = GetAiScript(enemyRace);
            string pFactionName = GetRaceFactionName(nextPlayerRace);
            string newFile = $"{nextId}_{nextPlayerRace}_SectorAssault.scx";

            var (heroUid, _, baseHeroHp, baseHeroArmor, baseHeroDmg, heroWep, cmdrPortrait, heroPortrait) = GetRaceHeroDefaults(nextPlayerRace, heroLevel);
            uint scaledHp = (uint)(baseHeroHp + (heroLevel - 1) * 150);
            byte scaledArmor = (byte)(baseHeroArmor + (heroLevel - 1));
            ushort scaledDmg = (ushort)(baseHeroDmg + (heroLevel - 1) * 12);
            string scaledHeroName = nextPlayerRace switch
            {
                "Terran" => $"사령관 마르쿠스 반 Lv.{heroLevel}",
                "Protoss" => $"집행관 세라엘 Lv.{heroLevel}",
                _ => $"파쇄자 보라크 Lv.{heroLevel}"
            };

            // Determine selected mission limit (10 / 20 / infinite) for progressive difficulty leveling
            int? curMissionLimit = null;
            var limNode = state["campaignProgress"]?["limit"];
            if (limNode != null && limNode.GetValueKind() == JsonValueKind.Number)
                curMissionLimit = limNode.GetValue<int>();
            var nextDiff = ComputeDifficultyProfile(missionNum: nextNum, missionLimit: curMissionLimit);

            var enemyUnits = BuildBaseUnits(enemyRace, isPlayer: false, 0, missionNum: nextDiff.EnemyBaseTier);
            var nextPlayers = new List<MissionSpecBuilder.PlayerSpec>
            {
                new()
                {
                    Slot = 0, Type = "Human", Race = playerRace, Color = 3, Force = 0, Corner = "Random",
                    StartOre = nextDiff.PlayerStartOre, StartGas = nextDiff.PlayerStartGas,
                    Units = BuildBaseUnits(playerRace, isPlayer: true, heroUid, missionNum: nextDiff.PlayerBaseTier)
                },
                new() { Slot = 1, Type = "Computer", Race = enemyRace, Color = 0, Force = 1, Corner = "Random", AiScript = enemyAi, StartOre = nextDiff.AiStartOre, StartGas = nextDiff.AiStartGas, Units = enemyUnits }
            };
            var nextVictoryOwners = new List<int> { 1 };
            var nextObjectives = new List<string> { "[주 목표]" };
            if (nextDiff.EnemyCount >= 2)
            {
                nextPlayers.Add(new() { Slot = 2, Type = "Computer", Race = enemyRace, Color = 7, Force = 1, Corner = "Random", AiScript = enemyAi, StartOre = nextDiff.AiStartOre, StartGas = nextDiff.AiStartGas, Units = enemyUnits });
                nextVictoryOwners.Add(2);
                nextObjectives.Add($"- {{P1_CLOCK}}·{{P2_CLOCK}} {enemyName} 파괴");
            }
            else
            {
                nextObjectives.Add($"- {{P1_CLOCK}} {enemyName} 파괴");
            }
            nextPlayers.Add(new()
            {
                Slot = 3, Type = "RescuePassive", Race = playerRace, Color = 2, Force = 0, Corner = "Random",
                Units = BuildRescueUnits(playerRace)
            });
            nextObjectives.Add("[보조 목표]");
            nextObjectives.Add("- {P3_CLOCK} 지원 부대 회수");
            nextObjectives.Add($"- {scaledHeroName} 교전+생존");

            string nextBriefingGoal = nextDiff.EnemyCount >= 2
                ? $"\x07사령부: \x04\"확장형 AI 적 기지 2곳을 모두 격파하십시오.\""
                : $"\x07사령부: \x04\"적 전초기지 1곳을 격파하십시오.\"";

            var spec = new MissionSpecBuilder.MissionSpec
            {
                MissionId = nextId,
                Title = $"타로스-IV {nextId}: 전선 돌파 ({playerRace})",
                Description = $"타로스-IV 무한 캠페인 — 자동 생성 미션 (MissionSpec)\r\n종족: {playerRace} · 난이도: {nextDiff.Label} (Tier {nextDiff.Tier})\r\n영웅: {scaledHeroName} (HP {scaledHp} / 방어 {scaledArmor} / 공격 {scaledDmg})\r\n적: {enemyName} ({enemyRace} 확장형 AI × {nextDiff.EnemyCount}기지)",
                OutputFile = newFile,
                MissionType = "annihilation",
                BaseMap = nextBaseMap,
                Objectives = nextObjectives,
                Forces = new List<MissionSpecBuilder.ForceSpec>
                {
                    new() { Name = pFactionName, Allied = true },
                    new() { Name = enemyName, Allied = true },
                    new() { Name = "Force 3", Allied = false },
                    new() { Name = "Force 4", Allied = false }
                },
                Players = nextPlayers,
                Heroes = new List<MissionSpecBuilder.HeroStatSpec>
                {
                    new() { UnitId = heroUid, DisplayName = scaledHeroName, Hp = scaledHp, Armor = scaledArmor, WeaponId = heroWep, WeaponDamage = scaledDmg, WeaponUpgradeBonus = (ushort)(3 + heroLevel) }
                },
                Briefing = new MissionSpecBuilder.BriefingSpec
                {
                    OpeningPattern = "player_first",
                    Steps = new List<MissionSpecBuilder.BriefingStep>
                    {
                        new() { Action = "show", Slot = 0, UnitId = cmdrPortrait },
                        new() { Action = "show", Slot = 1, UnitId = heroPortrait },
                        new() { Action = "speak", Slot = 0, DurationMs = 4000, Subtitle = $"\x07사령부: \x04\"직전 전투({durationFormatted}, {apm} APM)의 승리를 기반으로 {pFactionName}가 새 전선에 상륙했습니다.\"" },
                        new() { Action = "speak", Slot = 1, DurationMs = 4000, Subtitle = $"\x07{scaledHeroName}: \x04\"{enemyName} 놈들을 모두 쓸어버리겠다.\"" },
                        new() { Action = "hide", Slot = 1 },
                        new() { Action = "speak", Slot = 0, DurationMs = 3500, Subtitle = nextBriefingGoal }
                    }
                },
                TypeConfig = new MissionSpecBuilder.TypeConfigSpec
                {
                    RescuePlayerSlot = 3,
                    VictoryDestroyOwners = nextVictoryOwners,
                    NonFatalHeroUnitIds = new List<int> { heroUid },
                    KillMilestones = new List<MissionSpecBuilder.KillMilestoneSpec>()
                }
            };

            string genSpecDir = Path.Combine(workspaceRoot, "campaign", "generated_specs");
            Directory.CreateDirectory(genSpecDir);
            string genSpecPath = Path.Combine(genSpecDir, $"{nextId}.json");
            File.WriteAllText(genSpecPath, JsonSerializer.Serialize(spec, PrettyJson), Encoding.UTF8);

            bool enableVoice = enableVoiceQs != null
                ? string.Equals(enableVoiceQs, "true", StringComparison.OrdinalIgnoreCase)
                : (state["enableVoice"]?.GetValue<bool>() ?? false);
            state["enableVoice"] = enableVoice;

            string? wavDir = null;
            string voiceNote = "";
            if (enableVoice && !simulateMapBuild)
            {
                var (okVoice, vDir, vMsg) = TryGenerateBriefingVoices(workspaceRoot, nextId, playerRace, spec, enemyName, enemyName, scaledHeroName);
                if (okVoice) wavDir = vDir;
                else voiceNote = $" ({vMsg})";
            }

            Dictionary<int, string> assignedCorners;
            if (simulateMapBuild)
            {
                assignedCorners = CreateSimulatedCorners(spec.Players);
                DebugLog($"[DEBUG SIM] Skipped .scx build for {nextId} (no base_maps found)");
            }
            else
            {
                string? safeDeployDir = TryEnsureDeployDir(deployDir, out _);
                (_, assignedCorners) = MissionSpecBuilder.BuildFromSpec(
                    spec,
                    baseMapsDir!,
                    Path.Combine(workspaceRoot, "output"),
                    wavDir: wavDir,
                    deployDir: safeDeployDir,
                    randomizeCorners: true);
            }

            string p1Clock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(0, "SW"));
            string e1Clock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(1, "NW"));
            string e2Clock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(2, "NE"));
            string rClock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(3, "SE"));

            // Record history
            var history = state["history"]!.AsArray();
            history.Add(new JsonObject
            {
                ["missionId"] = curId,
                ["title"] = curTitle,
                ["replayFile"] = savedRepRel,
                ["duration"] = durationFormatted,
                ["apm"] = apm,
                ["outcome"] = $"승리! 공격 명령 {enemyOrders}회 · 보라크 +{gainedXp} XP{(leveledUp ? $" (Lv.{heroLevel} 승급!)" : "")}"
            });

            // Roll dynamic push-pull territory event (winning doesn't always purely expand!)
            double roll = Random.Shared.NextDouble();
            string territoryEvent = roll < 0.03 ? "counterattack" : roll < 0.05 ? "rebellion" : "expansion";

            // Track campaign progress vs selected mission limit (10 / 20 / infinite)
            var prevProg = state["campaignProgress"]?.AsObject();
            int completedMissions = (prevProg?["completed"]?.GetValue<int>() ?? 0) + 1;
            bool endingReached = missionLimit.HasValue && completedMissions >= missionLimit.Value;
            state["campaignProgress"] = new JsonObject
            {
                ["completed"] = completedMissions,
                ["limit"] = missionLimit.HasValue ? JsonValue.Create(missionLimit.Value) : JsonValue.Create("infinite"),
                ["endingReached"] = endingReached,
                ["lastTerritoryEvent"] = territoryEvent
            };

            // Update power & current mission
            int powerDelta = territoryEvent == "expansion" ? 5 : 1;
            int kalaxPower = Math.Min(100, (state["factions"]!["kalax_brood"]!["power"]?.GetValue<int>() ?? 65) + powerDelta);
            state["factions"]!["kalax_brood"]!["power"] = kalaxPower;

            state["currentMission"] = new JsonObject
            {
                ["id"] = nextId,
                ["title"] = $"미션 ({nextId}): 전선 돌파",
                ["file"] = $"output/{newFile}",
                ["specFile"] = $"campaign/generated_specs/{nextId}.json",
                ["baseMap"] = nextBaseMap,
                ["startClock"] = p1Clock,
                ["tileset"] = "Dynamic",
                ["sector"] = $"타로스-IV 전선 {nextId}",
                ["type"] = "Expanding AI Sector Assault",
                ["objectives"] = new JsonObject
                {
                    ["primary"] = $"{e1Clock}·{e2Clock} {enemyName} 파괴",
                    ["optional"] = $"{rClock} 지원 부대 회수 / 보라크 Lv.{heroLevel} 생존"
                },
                ["status"] = "ReadyToPlay"
            };
            state["version"] = (state["version"]?.GetValue<int>() ?? 4) + 1;

            File.WriteAllText(statePath, state.ToJsonString(PrettyJson), Encoding.UTF8);

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                action = endingReached ? "conquest_complete" : "next_created",
                fileName = newFile,
                deployFolder = string.IsNullOrWhiteSpace(settings.DeployFolderName) ? "TarosIV_Campaign" : settings.DeployFolderName,
                specFile = genSpecPath,
                deployPath = Path.Combine(deployDir, newFile),
                startClock = p1Clock,
                territoryEvent,
                completedMissions,
                missionLimit = missionLimitRaw,
                endingReached,
                heroLevel,
                gainedXp,
                leveledUp,
                duration = durationFormatted,
                apm,
                enemyOrders,
                message = $"다음 미션 생성 완료: {newFile} (시작: {p1Clock}, 보라크 +{gainedXp} XP{(leveledUp ? $" → Lv.{heroLevel} 승급!" : "")}){voiceNote}",
                state
            });
            return;
        }

        if (method == "POST" && path == "/api/generate-next-mission")
        {
            JsonObject? reqBody = null;
            try
            {
                using var reader = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
                string rawBody = reader.ReadToEnd();
                if (!string.IsNullOrWhiteSpace(rawBody))
                    reqBody = JsonNode.Parse(rawBody)?.AsObject();
            }
            catch { }

            string missionLimitRaw = reqBody?["missionLimit"]?.ToString() ?? ctx.Request.QueryString["missionLimit"] ?? "infinite";
            int? missionLimit = int.TryParse(missionLimitRaw, out int ml) && ml > 0 ? ml : null;
            string? enableVoiceQs = reqBody?["enableVoice"] != null
                ? reqBody["enableVoice"]!.ToString()
                : ctx.Request.QueryString["enableVoice"];
            string nodeName = reqBody?["nodeName"]?.GetValue<string>() ?? ctx.Request.QueryString["nodeName"] ?? "전선 지역";
            string battleType = reqBody?["battleType"]?.GetValue<string>() ?? ctx.Request.QueryString["battleType"] ?? "border_clash"; // interior_cleanup | border_clash | three_way_junction
            string missionRole = reqBody?["missionRole"]?.GetValue<string>() ?? ctx.Request.QueryString["missionRole"] ?? "normal"; // normal | faction_elimination | final_cleanup | climax | deep_strike
            string? enemyRace1Qs = reqBody?["enemyRace1"]?.GetValue<string>() ?? ctx.Request.QueryString["enemyRace1"];
            string? enemyRace2Qs = reqBody?["enemyRace2"]?.GetValue<string>() ?? ctx.Request.QueryString["enemyRace2"];
            string missionArchetype = reqBody?["missionArchetype"]?.GetValue<string>() ?? "";
            string missionArchetypeLabel = reqBody?["missionArchetypeLabel"]?.GetValue<string>() ?? "";
            string regionLore = reqBody?["regionLore"]?.GetValue<string>() ?? "";
            string missionOverview = reqBody?["missionOverview"]?.GetValue<string>() ?? "";
            int? historicalYear = reqBody?["historicalYear"] != null && int.TryParse(reqBody["historicalYear"]!.ToString(), out int hy) ? hy : null;
            string historicalEventTitle = reqBody?["historicalEventTitle"]?.GetValue<string>() ?? "";
            string historicalEventSummary = reqBody?["historicalEventSummary"]?.GetValue<string>() ?? "";
            string allianceLabel = reqBody?["allianceLabel"]?.GetValue<string>() ?? "";
            string alliedCpuRaceReq = reqBody?["alliedCpuRace"]?.GetValue<string>() ?? "";
            bool enemyAlliedCoalition = reqBody?["enemyAlliedCoalition"]?.GetValue<bool>() ?? false;
            string eliminatedFactionsSummary = reqBody?["eliminatedFactionsSummary"]?.GetValue<string>() ?? "";
            string remainingEnemiesSummary = reqBody?["remainingEnemiesSummary"]?.GetValue<string>() ?? "";

            var state = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();

            string scenarioId = state["scenarioId"]?.GetValue<string>() ?? "taros_iv";
            string scenarioName = AiMissionDirector.GetScenarioDisplayName(scenarioId);
            string pRace = NormalizeRace(state["playerRace"]?.GetValue<string>() ?? "Terran");
            string pFactionName = AiMissionDirector.GetScenarioFactionName(scenarioId, pRace);
            string cmdrLabel = AiMissionDirector.GetScenarioCommanderLabel(scenarioId, pRace);
            var prevProg = state["campaignProgress"]?.AsObject();
            int completed = prevProg?["completed"]?.GetValue<int>() ?? 0;
            int nextNum = Math.Max(2, completed + 1);
            string nextId = $"EP02_M{nextNum:D2}";

            var diff = ComputeDifficultyProfile(missionNum: nextNum, missionLimit: missionLimit, missionRole: missionRole);
            string[] allRaces = { "Terran", "Zerg", "Protoss" };
            var rivals = allRaces.Where(r => r != pRace).ToList();

            string e1Race = !string.IsNullOrWhiteSpace(enemyRace1Qs) && enemyRace1Qs != pRace
                ? NormalizeRace(enemyRace1Qs)
                : rivals[nextNum % rivals.Count];
            string e2Race = !string.IsNullOrWhiteSpace(enemyRace2Qs) && enemyRace2Qs != pRace && enemyRace2Qs != e1Race
                ? NormalizeRace(enemyRace2Qs)
                : (rivals.FirstOrDefault(r => r != e1Race) ?? e1Race);

            bool hasAlliedPartner = !string.IsNullOrWhiteSpace(alliedCpuRaceReq)
                && !string.Equals(NormalizeRace(alliedCpuRaceReq), pRace, StringComparison.OrdinalIgnoreCase)
                && !string.Equals(NormalizeRace(alliedCpuRaceReq), e1Race, StringComparison.OrdinalIgnoreCase);
            string alliedPartnerRace = hasAlliedPartner ? NormalizeRace(alliedCpuRaceReq) : "";
            string alliedPartnerName = hasAlliedPartner ? AiMissionDirector.GetScenarioFactionName(scenarioId, alliedPartnerRace) : "";

            bool useTwoEnemies = !hasAlliedPartner && (enemyAlliedCoalition || battleType == "three_way_junction" || (battleType != "interior_cleanup" && diff.EnemyCount >= 2));
            int enemyBaseTier = battleType == "interior_cleanup"
                ? 1
                : (hasAlliedPartner ? Math.Min(4, diff.EnemyBaseTier + 1) : diff.EnemyBaseTier);

            string e1Name = AiMissionDirector.GetScenarioFactionName(scenarioId, e1Race);
            string e2Name = AiMissionDirector.GetScenarioFactionName(scenarioId, e2Race);
            string battleLabel = !string.IsNullOrWhiteSpace(historicalEventTitle)
                ? historicalEventTitle
                : battleType switch
                {
                    "interior_cleanup" => "세력권 내부 잔당 소탕",
                    "three_way_junction" => "3종족 교차 결전",
                    _ => "접경 지역 공방전"
                };

            var activeHero = state["activeHero"]?.AsObject();
            int heroLevel = activeHero?["level"]?.GetValue<int>() ?? 1;
            var (heroUid, heroBaseDefault, _, baseHeroHp, baseHeroArmor, baseHeroDmg, heroWep, cmdrPortrait, heroPortrait) =
                AiMissionDirector.GetScenarioHeroDefaults(scenarioId, pRace);
            uint scaledHp = (uint)(activeHero?["hp"]?.GetValue<uint>() ?? (baseHeroHp + (heroLevel - 1) * 150));
            byte scaledArmor = (byte)(activeHero?["armor"]?.GetValue<byte>() ?? (baseHeroArmor + (heroLevel - 1)));
            ushort scaledDmg = (ushort)(activeHero?["damage"]?.GetValue<ushort>() ?? (baseHeroDmg + (heroLevel - 1) * 12));
            string scaledHeroName = (activeHero?["name"]?.GetValue<string>() ?? heroBaseDefault) + $" Lv.{heroLevel}";

            var (baseMapsDir, allBaseMaps) = FindBaseMaps(workspaceRoot, settings);
            bool simulateMapBuild = allBaseMaps.Count == 0;
            if (simulateMapBuild && !_debugMode)
            {
                WriteJson(ctx.Response, 500, new { ok = false, error = MissingBaseMapsError });
                return;
            }
            var usedMaps = state["usedMaps"]?.AsArray().Select(x => x!.GetValue<string>()).ToList() ?? new List<string>();
            string nextBaseMap = simulateMapBuild
                ? "(debug_mock_map).scx"
                : (allBaseMaps.FirstOrDefault(m => !usedMaps.Contains(m))
                    ?? allBaseMaps[nextNum % Math.Max(1, allBaseMaps.Count)]);
            if (!simulateMapBuild && state["usedMaps"] is JsonArray um && !usedMaps.Contains(nextBaseMap)) um.Add(nextBaseMap);

            var players = new List<MissionSpecBuilder.PlayerSpec>
            {
                new()
                {
                    Slot = 0, Type = "Human", Race = pRace, Color = 3, Force = 0, Corner = "Random",
                    StartOre = diff.PlayerStartOre, StartGas = diff.PlayerStartGas,
                    Units = BuildBaseUnits(pRace, isPlayer: true, heroUid, missionNum: diff.PlayerBaseTier)
                },
                new()
                {
                    Slot = 1, Type = "Computer", Race = e1Race, Color = 0, Force = 1, Corner = "Random",
                    AiScript = GetAiScript(e1Race), StartOre = diff.AiStartOre, StartGas = diff.AiStartGas,
                    Units = BuildBaseUnits(e1Race, isPlayer: false, 0, missionNum: enemyBaseTier)
                }
            };
            var victoryOwners = new List<int> { 1 };
            var objectives = new List<string>
            {
                "[주 목표]",
                battleType == "interior_cleanup"
                    ? $"- {{P1_CLOCK}} {e1Name} 잔당 소탕"
                    : $"- {{P1_CLOCK}} {e1Name} 파괴"
            };
            if (hasAlliedPartner)
            {
                players.Add(new()
                {
                    Slot = 2, Type = "Computer", Race = alliedPartnerRace, Color = 4, Force = 0, Corner = "Random",
                    AiScript = GetAiScript(alliedPartnerRace), StartOre = diff.PlayerStartOre, StartGas = diff.PlayerStartGas,
                    Units = BuildBaseUnits(alliedPartnerRace, isPlayer: false, 0, missionNum: Math.Max(1, diff.PlayerBaseTier))
                });
                objectives.Add($"- 동맹 {alliedPartnerName}과 합동 작전 ({allianceLabel})");
            }
            else if (useTwoEnemies)
            {
                players.Add(new()
                {
                    Slot = 2, Type = "Computer", Race = e2Race, Color = 7, Force = enemyAlliedCoalition ? 1 : 2, Corner = "Random",
                    AiScript = GetAiScript(e2Race), StartOre = diff.AiStartOre, StartGas = diff.AiStartGas,
                    Units = BuildBaseUnits(e2Race, isPlayer: false, 0, missionNum: enemyBaseTier)
                });
                victoryOwners.Add(2);
                objectives.Add($"- {{P2_CLOCK}} {e2Name} 파괴");
            }
            players.Add(new()
            {
                Slot = 3, Type = "RescuePassive", Race = pRace, Color = 2, Force = 0, Corner = "Random",
                Units = BuildRescueUnits(pRace)
            });
            objectives.Add("[보조 목표]");
            objectives.Add($"- {scaledHeroName} 생존");

            string prevSummary = "";
            if (state["history"] is JsonArray histArr && histArr.Count > 0)
            {
                var lastHist = histArr[histArr.Count - 1]?.AsObject();
                if (lastHist != null)
                {
                    prevSummary = $"Last mission '{lastHist["title"]?.GetValue<string>() ?? ""}' ({lastHist["duration"]?.GetValue<string>() ?? ""}, {lastHist["apm"]?.ToString() ?? ""} APM): {lastHist["outcome"]?.GetValue<string>() ?? "victory"}. Territory event: {prevProg?["lastTerritoryEvent"]?.GetValue<string>() ?? "expansion"}.";
                }
            }

            var aiResult = AiMissionDirector.TryGenerateCreative(workspaceRoot, settings, new AiMissionDirector.MissionPromptContext
            {
                ScenarioId = scenarioId,
                ScenarioName = scenarioName,
                MissionId = nextId,
                MissionNumber = nextNum,
                MissionLimitLabel = missionLimitRaw,
                PlayerRace = pRace,
                PlayerFactionName = pFactionName,
                CommanderLabel = cmdrLabel,
                HeroName = scaledHeroName,
                HeroLevel = heroLevel,
                Enemy1Race = e1Race,
                Enemy1FactionName = e1Name,
                Enemy2Race = e2Race,
                Enemy2FactionName = e2Name,
                UseTwoEnemies = useTwoEnemies,
                NodeName = nodeName,
                BattleType = battleType,
                BattleLabel = !string.IsNullOrWhiteSpace(missionArchetypeLabel) ? missionArchetypeLabel : battleLabel,
                MissionArchetype = missionArchetype,
                MissionArchetypeLabel = missionArchetypeLabel,
                RegionLore = regionLore,
                MissionOverview = missionOverview,
                HistoricalYear = historicalYear,
                HistoricalEventTitle = historicalEventTitle,
                HistoricalEventSummary = historicalEventSummary,
                AllianceLabel = allianceLabel,
                AlliedPartnerFactionName = alliedPartnerName,
                EliminatedFactionsSummary = eliminatedFactionsSummary,
                RemainingEnemiesSummary = remainingEnemiesSummary,
                DifficultyLabel = diff.Label,
                DifficultyTier = diff.Tier,
                PreviousBattleSummary = prevSummary
            });
            var ai = aiResult.Creative;

            string effectiveLabel = !string.IsNullOrWhiteSpace(historicalEventTitle)
                ? (historicalYear.HasValue ? $"{historicalEventTitle} ({historicalYear.Value}년)" : historicalEventTitle)
                : (!string.IsNullOrWhiteSpace(missionArchetypeLabel) ? missionArchetypeLabel : battleLabel);
            string spk0 = ai?.BriefingSpeaker0 ?? cmdrLabel;
            string spk1 = ai?.BriefingSpeaker1 ?? scaledHeroName;
            string defaultHeroLine = missionArchetype switch
            {
                "recapture" => $"\x07{scaledHeroName}: \x04\"빼앗긴 {AiMissionDirector.KoJosa(nodeName, "을/를")} 반드시 되찾고 {e1Name}에게 대가를 치르게 하겠다!\"",
                "desperate_counter" => $"\x07{scaledHeroName}: \x04\"물러설 곳은 없다. {AiMissionDirector.KoJosa(nodeName, "을/를")} 돌파해 전세를 뒤집겠다!\"",
                "faction_elimination" => $"\x07{scaledHeroName}: \x04\"{AiMissionDirector.KoJosa(nodeName, "을/를")} 끝으로 {e1Name}의 숨통을 완전히 끊어놓겠다!\"",
                "final_cleanup" => $"\x07{scaledHeroName}: \x04\"마지막 거점 {nodeName}만 남았다. 오늘 이 전쟁을 끝낸다!\"",
                "deep_strike" => $"\x07{scaledHeroName}: \x04\"적 심장부 {nodeName}에 침투한다. 적 방어망을 안쪽에서 무너뜨리자!\"",
                _ => !string.IsNullOrWhiteSpace(historicalEventTitle)
                    ? $"\x07{scaledHeroName}: \x04\"{historicalEventTitle}의 승패가 이곳 {nodeName}에 달렸다. 전군 돌격하라!\""
                    : battleType switch
                    {
                        "interior_cleanup" => $"\x07{scaledHeroName}: \x04\"{nodeName} 내부에 침투한 {e1Name} 잔당을 즉시 소탕하겠다!\"",
                        "three_way_junction" => $"\x07{scaledHeroName}: \x04\"{nodeName}에서 {AiMissionDirector.KoJosa(e1Name, "과/와")} {AiMissionDirector.KoJosa(e2Name, "이/가")} 동시에 움직인다. 돌파하자!\"",
                        _ => $"\x07{scaledHeroName}: \x04\"{nodeName} 접경 전선에서 {e1Name}의 공세를 꺾겠다!\""
                    }
            };
            string fallbackLine0Text = !string.IsNullOrWhiteSpace(missionOverview)
                ? (missionOverview.Length > 92 ? missionOverview[..90] + "…" : missionOverview)
                : $"{nodeName}에서 {effectiveLabel} 상황이 확인되었습니다.";
            string nextLine0 = ai?.BriefingLinesKo?.ElementAtOrDefault(0) is { Length: > 0 } nl0
                ? $"\x07{spk0}: \x04\"{nl0}\""
                : $"\x07{cmdrLabel}: \x04\"{fallbackLine0Text}\"";
            string nextLine1 = ai?.BriefingLinesKo?.ElementAtOrDefault(1) is { Length: > 0 } nl1
                ? $"\x07{spk1}: \x04\"{nl1}\""
                : defaultHeroLine;
            string nextLine2 = ai?.BriefingLinesKo?.ElementAtOrDefault(2) is { Length: > 0 } nl2
                ? $"\x07{spk0}: \x04\"{nl2}\""
                : $"\x07{cmdrLabel}: \x04\"작전을 개시하십시오.\"";

            string nextTitle = !string.IsNullOrWhiteSpace(ai?.Title)
                ? ai.Title!
                : (!string.IsNullOrWhiteSpace(historicalEventTitle)
                    ? $"{scenarioName} {nextId}: {effectiveLabel}"
                    : $"{scenarioName} {nextId}: {nodeName} ({effectiveLabel})");
            string nextDesc = !string.IsNullOrWhiteSpace(ai?.Description)
                ? $"{ai.Description}\r\n난이도: {diff.Label} (Tier {diff.Tier}) · 영웅: {scaledHeroName}"
                : (!string.IsNullOrWhiteSpace(missionOverview)
                    ? $"{missionOverview}\r\n난이도: {diff.Label} (Tier {diff.Tier}) · 영웅: {scaledHeroName}"
                    : $"지역: {nodeName} ({effectiveLabel}) · 난이도: {diff.Label} (Tier {diff.Tier})\r\n영웅: {scaledHeroName} (HP {scaledHp} / 방어 {scaledArmor} / 공격 {scaledDmg})");

            string newFile = $"{nextId}_{pRace}_{battleType}.scx";
            var spec = new MissionSpecBuilder.MissionSpec
            {
                MissionId = nextId,
                Title = nextTitle,
                Description = nextDesc,
                OutputFile = newFile,
                MissionType = "annihilation",
                BaseMap = nextBaseMap,
                Objectives = objectives,
                Forces = new List<MissionSpecBuilder.ForceSpec>
                {
                    new() { Name = hasAlliedPartner ? $"{pFactionName} · {alliedPartnerName} 연합" : pFactionName, Allied = true },
                    new() { Name = enemyAlliedCoalition ? $"{e1Name} · {e2Name} 연합" : e1Name, Allied = enemyAlliedCoalition },
                    new() { Name = (useTwoEnemies && !enemyAlliedCoalition) ? e2Name : "Force 3", Allied = false },
                    new() { Name = "Force 4", Allied = false }
                },
                Players = players,
                Heroes = new List<MissionSpecBuilder.HeroStatSpec>
                {
                    new() { UnitId = heroUid, DisplayName = scaledHeroName, Hp = scaledHp, Armor = scaledArmor, WeaponId = heroWep, WeaponDamage = scaledDmg, WeaponUpgradeBonus = (ushort)(3 + heroLevel) }
                },
                Briefing = new MissionSpecBuilder.BriefingSpec
                {
                    OpeningPattern = "player_first",
                    Steps = new List<MissionSpecBuilder.BriefingStep>
                    {
                        new() { Action = "show", Slot = 0, UnitId = cmdrPortrait },
                        new() { Action = "show", Slot = 1, UnitId = heroPortrait },
                        new() { Action = "speak", Slot = 0, DurationMs = 3800, Subtitle = nextLine0 },
                        new() { Action = "speak", Slot = 1, DurationMs = 3800, Subtitle = nextLine1 },
                        new() { Action = "hide", Slot = 1 },
                        new() { Action = "speak", Slot = 0, DurationMs = 3200, Subtitle = nextLine2 }
                    }
                },
                TypeConfig = new MissionSpecBuilder.TypeConfigSpec
                {
                    RescuePlayerSlot = 3,
                    VictoryDestroyOwners = victoryOwners,
                    NonFatalHeroUnitIds = new List<int> { heroUid },
                    KillMilestones = new List<MissionSpecBuilder.KillMilestoneSpec>()
                }
            };

            string genSpecDir = Path.Combine(workspaceRoot, "campaign", "generated_specs");
            Directory.CreateDirectory(genSpecDir);
            string genSpecPath = Path.Combine(genSpecDir, $"{nextId}_{pRace}.json");
            File.WriteAllText(genSpecPath, JsonSerializer.Serialize(spec, PrettyJson), Encoding.UTF8);

            bool enableVoice = enableVoiceQs != null
                ? string.Equals(enableVoiceQs, "true", StringComparison.OrdinalIgnoreCase)
                : (state["enableVoice"]?.GetValue<bool>() ?? false);
            state["enableVoice"] = enableVoice;

            string? wavDir = null;
            string voiceNote = "";
            if (enableVoice && !simulateMapBuild)
            {
                var (okVoice, vDir, vMsg) = TryGenerateBriefingVoices(workspaceRoot, nextId, pRace, spec, e1Name, useTwoEnemies ? e2Name : e1Name, scaledHeroName, ai?.BriefingLinesEn);
                if (okVoice) wavDir = vDir;
                else voiceNote = $" ({vMsg})";
            }

            Dictionary<int, string> assignedCorners;
            string? deployWarning = null;
            if (simulateMapBuild)
            {
                assignedCorners = CreateSimulatedCorners(spec.Players);
                DebugLog($"[DEBUG SIM] Skipped .scx build for {nextId} (no base_maps found)");
            }
            else
            {
                string? safeDeployDir = TryEnsureDeployDir(deployDir, out deployWarning);
                (_, assignedCorners) = MissionSpecBuilder.BuildFromSpec(
                    spec, baseMapsDir!, Path.Combine(workspaceRoot, "output"),
                    wavDir: wavDir, deployDir: safeDeployDir, randomizeCorners: true);
            }

            string p1Clock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(0, "SW"));
            string e1Clock = MissionSpecBuilder.CornerToClockLabel(assignedCorners.GetValueOrDefault(1, "NW"));

            state["campaignPhase"] = "ready_to_play";
            state["currentMission"] = new JsonObject
            {
                ["id"] = nextId,
                ["title"] = spec.Title,
                ["file"] = $"output/{newFile}",
                ["specFile"] = $"campaign/generated_specs/{nextId}_{pRace}.json",
                ["baseMap"] = nextBaseMap,
                ["startClock"] = p1Clock,
                ["battleType"] = battleType,
                ["nodeName"] = nodeName,
                ["objectives"] = new JsonObject
                {
                    ["primary"] = battleType == "interior_cleanup" ? $"{e1Clock} {e1Name} 잔당 소탕" : $"{e1Clock} {e1Name} 파괴",
                    ["optional"] = $"{scaledHeroName} 생존"
                },
                ["generatedAtUtc"] = DateTime.UtcNow.ToString("o"),
                ["status"] = "ReadyToPlay"
            };
            state["version"] = (state["version"]?.GetValue<int>() ?? 4) + 1;
            File.WriteAllText(statePath, state.ToJsonString(PrettyJson), Encoding.UTF8);

            DebugLog($"Next mission generated: {nextId} | scenario={scenarioId} | file={newFile} | node={nodeName} | battle={battleType}({battleLabel}) | start={p1Clock} | diff=Tier{diff.Tier} | ai={aiResult.UsedAi}({aiResult.Provider}/{aiResult.Model}) | simulated={simulateMapBuild}{voiceNote}");
            string nextMsg = simulateMapBuild
                ? (aiResult.UsedAi ? $"미션이 생성되었습니다. (AI: {aiResult.Model} · 디버그 시뮬레이션)" : "미션이 생성되었습니다. (디버그 시뮬레이션 — 기본 맵 미설치)")
                : (aiResult.UsedAi ? $"미션이 생성되었습니다. (AI: {aiResult.Model})" : "미션이 생성되었습니다.");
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
                missionTitle = nextTitle,
                fileName = newFile,
                deployFolder = string.IsNullOrWhiteSpace(settings.DeployFolderName) ? "TarosIV_Campaign" : settings.DeployFolderName,
                deployWarning,
                startClock = p1Clock,
                battleLabel,
                message = nextMsg,
                state
            });
            return;
        }

        // Static file serving from client/
        string relPath = path == "/" ? "index.html" : path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
        string fullPath = Path.GetFullPath(Path.Combine(webRoot, relPath));
        if (!fullPath.StartsWith(Path.GetFullPath(webRoot), StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
        {
            ctx.Response.StatusCode = 404;
            ctx.Response.Close();
            return;
        }

        string ext = Path.GetExtension(fullPath).ToLowerInvariant();
        ctx.Response.ContentType = ext switch
        {
            ".html" => "text/html; charset=utf-8",
            ".css" => "text/css; charset=utf-8",
            ".js" => "application/javascript; charset=utf-8",
            ".json" => "application/json; charset=utf-8",
            ".svg" => "image/svg+xml",
            ".png" => "image/png",
            ".jpg" or ".jpeg" => "image/jpeg",
            ".webp" => "image/webp",
            ".ico" => "image/x-icon",
            ".mp3" => "audio/mpeg",
            ".ogg" => "audio/ogg",
            ".wav" => "audio/wav",
            _ => "application/octet-stream"
        };
        byte[] bytes = File.ReadAllBytes(fullPath);
        ctx.Response.ContentLength64 = bytes.Length;
        ctx.Response.OutputStream.Write(bytes, 0, bytes.Length);
        ctx.Response.Close();
    }

    private static string NormalizeRace(string raw) => raw.Trim().ToLowerInvariant() switch
    {
        "terran" => "Terran",
        "protoss" => "Protoss",
        _ => "Zerg"
    };

    private sealed record DifficultyProfile(
        int Tier,
        string Label,
        double Progress,
        int EnemyCount,
        int EnemyBaseTier,
        int PlayerBaseTier,
        uint AiStartOre,
        uint AiStartGas,
        uint PlayerStartOre,
        uint PlayerStartGas);

    private static DifficultyProfile ComputeDifficultyProfile(int missionNum, int? missionLimit, string missionRole = "normal")
    {
        // General graph-campaign difficulty curve (all scenarios):
        // - M1: 입문 (손풀기)
        // - Per-faction 1-city elimination OR final 1-city cleanup: 보통 (잔당 소탕, 1 enemy base)
        // - Early (p < 0.35): 보통 (팽팽한 균형)
        // - Mid (0.35 <= p < 0.65): 어려움 (전선 격화)
        // - Climax right up to penultimate mission (M_{L-1}): 극한 (최고 난이도 결전!)
        // - Final mission (M_L): 보통 (최후의 잔당 소탕 — 딱 1미션!)
        if (missionNum <= 1)
            return new DifficultyProfile(1, "입문 (손풀기)", 0.0, 1, 1, 1, 300, 150, 500, 200);

        if (missionRole == "faction_elimination" || missionRole == "final_cleanup" ||
            (missionLimit.HasValue && missionNum >= missionLimit.Value))
            return new DifficultyProfile(2, "보통 (잔당 소탕)", 1.0, 1, 2, 3, 520, 260, 800, 400);

        if (missionRole == "climax" || (missionLimit.HasValue && missionNum == missionLimit.Value - 1))
            return new DifficultyProfile(4, "극한 (최종 결전)", 0.9, 2, 3, 3, 1150, 580, 750, 350);

        double denom = missionLimit.HasValue ? Math.Max(1.0, missionLimit.Value - 3) : 14.0;
        double p = Math.Clamp((double)(missionNum - 2) / denom, 0.0, 1.0);

        if (p < 0.35)
            return new DifficultyProfile(2, "보통 (초반 균형)", p, 1, 2, 1, (uint)(500 + p * 350), (uint)(250 + p * 175), 550, 250);
        if (p < 0.65)
            return new DifficultyProfile(3, "어려움 (전선 격화)", p, 2, 2, 2, (uint)(650 + p * 350), (uint)(325 + p * 175), 650, 300);
        return new DifficultyProfile(4, "극한 (결전)", p, 2, 3, 3, (uint)(950 + (p - 0.65) * 650), (uint)(480 + (p - 0.65) * 320), 750, 350);
    }

    private static string GetAiScript(string race) => race switch
    {
        "Terran" => "TMCx",
        "Protoss" => "PMCx",
        _ => "ZMCx"
    };

    private static string GetRaceFactionName(string race) => race switch
    {
        "Terran" => "헬리온 개척단",
        "Protoss" => "오린 수호회",
        _ => "칼락스 군체"
    };

    private static (ushort HeroUid, string HeroName, uint Hp, byte Armor, ushort Damage, int WeaponId, ushort CmdrPortrait, ushort HeroPortrait) GetRaceHeroDefaults(string race, int level) => race switch
    {
        // Dedicated hero UnitIds/WeaponIds prevent buffing regular units, while portraits strictly use generic non-canon unit IDs.
        "Terran" => (20, $"사령관 마르쿠스 반 Lv.{level}", 200u, (byte)2, 18, 1, 106, 0),    // Unit: Marine hero(20), Wep(1), Cmdr: Adjutant(106), Portrait: Marine(0)
        "Protoss" => (78, $"집행관 세라엘 Lv.{level}", 260u, (byte)3, 28, 67, 67, 66),     // Unit: Dragoon hero(78), Wep(67), Cmdr: High Templar(67), Portrait: Dragoon(66)
        _ => (53, $"파쇄자 보라크 Lv.{level}", 220u, (byte)2, 22, 39, 45, 38)              // Unit: Hydralisk hero(53), Wep(39), Cmdr: Queen(45), Portrait: Hydralisk(38)
    };

    private static List<MissionSpecBuilder.UnitGroupSpec> BuildBaseUnits(string race, bool isPlayer, ushort heroUid, int missionNum)
    {
        if (race == "Terran")
        {
            if (missionNum <= 1)
            {
                // M01 Forward Outpost: Command Center(10) + 2 Supply Depots(16) = 26 supply. Used = 6 + 4 + 1 + 1 = 12.
                var m1 = new List<MissionSpecBuilder.UnitGroupSpec>
                {
                    new() { UnitId = 106, Count = 1, Dx = 0, Dy = 0 },                                                  // Command Center
                    new() { UnitId = 111, Count = 1, Dx = 192, Dy = 32 },                                               // Barracks
                    new() { UnitId = 109, Count = 2, Dx = 160, Dy = 96, SpacingX = 96, PerRow = 2 },                    // Supply Depots (x2)
                    new() { UnitId = 7, Count = isPlayer ? 6 : 5, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 }, // SCVs
                    new() { UnitId = 0, Count = isPlayer ? 4 : 4, Dx = 240, Dy = 208, SpacingX = 28, SpacingY = 28, PerRow = 2 }, // Marines
                    new() { UnitId = 34, Count = isPlayer ? 1 : 0, Dx = 208, Dy = 224 }                                 // Medic
                };
                if (isPlayer && heroUid > 0) m1.Add(new() { UnitId = heroUid, Count = 1, Dx = 160, Dy = 208 });
                return m1;
            }
            if (missionNum == 2)
            {
                // M02: CC(10) + 3 Depots(24) = 34 supply. Used = 7 + 5 + 1 + 1 = 14.
                var m2 = new List<MissionSpecBuilder.UnitGroupSpec>
                {
                    new() { UnitId = 106, Count = 1, Dx = 0, Dy = 0 },                                                  // Command Center
                    new() { UnitId = 111, Count = 1, Dx = 192, Dy = 32 },                                               // Barracks
                    new() { UnitId = 109, Count = 3, Dx = 144, Dy = 96, SpacingX = 96, PerRow = 3 },                    // Supply Depots (x3)
                    new() { UnitId = 125, Count = 1, Dx = 272, Dy = 176 },                                              // Bunker
                    new() { UnitId = 7, Count = isPlayer ? 7 : 6, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 }, // SCVs
                    new() { UnitId = 0, Count = isPlayer ? 5 : 6, Dx = 240, Dy = 224, SpacingX = 28, SpacingY = 28, PerRow = 3 }, // Marines
                    new() { UnitId = 34, Count = 1, Dx = 208, Dy = 240 }                                                // Medic
                };
                if (isPlayer && heroUid > 0) m2.Add(new() { UnitId = heroUid, Count = 1, Dx = 160, Dy = 224 });
                return m2;
            }
            // M03+: CC(10) + 3 Depots(24) = 34 supply. Used = 8 + 6 + 2 + 2 + 2 + 1 = 21.
            var list = new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 106, Count = 1, Dx = 0, Dy = 0 },                                                      // Command Center
                new() { UnitId = 111, Count = 1, Dx = 192, Dy = 32 },                                                   // Barracks
                new() { UnitId = 109, Count = 3, Dx = 144, Dy = 96, SpacingX = 96, PerRow = 3 },                        // Supply Depots (x3)
                new() { UnitId = 113, Count = 1, Dx = 176, Dy = 160 },                                                  // Factory
                new() { UnitId = 125, Count = 1, Dx = 288, Dy = 176 },                                                  // Bunker
                new() { UnitId = 7, Count = isPlayer ? 8 : 6, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 }, // SCVs
                new() { UnitId = 0, Count = isPlayer ? 6 : 5 + missionNum, Dx = 256, Dy = 224, SpacingX = 28, SpacingY = 28, PerRow = 3 }, // Marines
                new() { UnitId = 34, Count = isPlayer ? 2 : 1, Dx = 208, Dy = 240, SpacingX = 28, PerRow = 2 },         // Medics
                new() { UnitId = 5, Count = 1, Dx = 240, Dy = 272 },                                                    // Siege Tank
                new() { UnitId = 2, Count = 1, Dx = 304, Dy = 256 }                                                     // Vulture
            };
            if (isPlayer && heroUid > 0) list.Add(new() { UnitId = heroUid, Count = 1, Dx = 160, Dy = 224 });
            return list;
        }
        if (race == "Protoss")
        {
            if (missionNum <= 1)
            {
                // M01: Nexus(9) + 2 Pylons(16) = 25 supply. Used = 6 + 6 + 2 = 14.
                var m1 = new List<MissionSpecBuilder.UnitGroupSpec>
                {
                    new() { UnitId = 154, Count = 1, Dx = 0, Dy = 0 },                                                  // Nexus
                    new() { UnitId = 156, Count = 2, Dx = 144, Dy = 32, SpacingX = 80, PerRow = 2 },                    // Pylons (x2)
                    new() { UnitId = 160, Count = 1, Dx = 224, Dy = 96 },                                               // Gateway
                    new() { UnitId = 64, Count = isPlayer ? 6 : 5, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 }, // Probes
                    new() { UnitId = 65, Count = isPlayer ? 3 : 3, Dx = 240, Dy = 224, SpacingX = 28, SpacingY = 28, PerRow = 3 }  // Zealots
                };
                if (isPlayer && heroUid > 0) m1.Add(new() { UnitId = heroUid, Count = 1, Dx = 160, Dy = 208 });
                return m1;
            }
            if (missionNum == 2)
            {
                // M02: Nexus(9) + 3 Pylons(24) = 33 supply. Used = 7 + 8 + 2 + 2 = 19.
                var m2 = new List<MissionSpecBuilder.UnitGroupSpec>
                {
                    new() { UnitId = 154, Count = 1, Dx = 0, Dy = 0 },                                                  // Nexus
                    new() { UnitId = 156, Count = 3, Dx = 144, Dy = 32, SpacingX = 80, PerRow = 3 },                    // Pylons (x3)
                    new() { UnitId = 160, Count = 1, Dx = 224, Dy = 96 },                                               // Gateway
                    new() { UnitId = 164, Count = 1, Dx = 224, Dy = 176 },                                              // Cybernetics Core
                    new() { UnitId = 64, Count = isPlayer ? 7 : 6, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 }, // Probes
                    new() { UnitId = 65, Count = isPlayer ? 4 : 4, Dx = 240, Dy = 240, SpacingX = 28, SpacingY = 28, PerRow = 2 }, // Zealots
                    new() { UnitId = 66, Count = 1, Dx = 288, Dy = 272 }                                                // Dragoon
                };
                if (isPlayer && heroUid > 0) m2.Add(new() { UnitId = heroUid, Count = 1, Dx = 160, Dy = 224 });
                return m2;
            }
            // M03+: Nexus(9) + 4 Pylons(32) = 41 supply. Used = 8 + 12 + 6 + 1 + 2 = 29.
            var list = new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 154, Count = 1, Dx = 0, Dy = 0 },                                                      // Nexus
                new() { UnitId = 156, Count = 4, Dx = 144, Dy = 32, SpacingX = 64, PerRow = 2 },                        // Pylons (x4)
                new() { UnitId = 160, Count = 1, Dx = 240, Dy = 32 },                                                   // Gateway
                new() { UnitId = 164, Count = 1, Dx = 240, Dy = 128 },                                                  // Cybernetics Core
                new() { UnitId = 162, Count = 2, Dx = 176, Dy = 208, SpacingX = 80, PerRow = 2 },                       // Photon Cannons
                new() { UnitId = 64, Count = isPlayer ? 8 : 6, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 }, // Probes
                new() { UnitId = 65, Count = isPlayer ? 6 : 4 + missionNum, Dx = 240, Dy = 256, SpacingX = 28, SpacingY = 28, PerRow = 3 }, // Zealots
                new() { UnitId = 66, Count = isPlayer ? 3 : 1, Dx = 288, Dy = 288, SpacingX = 32, PerRow = 3 },         // Dragoons
                new() { UnitId = 84, Count = 1, Dx = 192, Dy = 288 }                                                    // Observer
            };
            if (isPlayer && heroUid > 0) list.Add(new() { UnitId = heroUid, Count = 1, Dx = 160, Dy = 224 });
            return list;
        }
        // Zerg
        if (missionNum <= 1)
        {
            // M01: Hatchery(1) + 3 Overlords(24) = 25 supply. Used = 6 + 2 + 4 = 12.
            var m1 = new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 131, Count = 1, Dx = 0, Dy = 0 },                                                      // Hatchery
                new() { UnitId = 142, Count = 1, Dx = 192, Dy = 48 },                                                   // Spawning Pool
                new() { UnitId = 41, Count = isPlayer ? 6 : 5, Dx = 48, Dy = 64, SpacingX = 32, SpacingY = 32, PerRow = 2 }, // Drones
                new() { UnitId = 42, Count = 3, Dx = 96, Dy = 96, SpacingX = 56, PerRow = 3 },                          // Overlords (x3)
                new() { UnitId = 37, Count = isPlayer ? 4 : 4, Dx = 208, Dy = 192, SpacingX = 24, SpacingY = 24, PerRow = 2 } // Zerglings
            };
            if (isPlayer && heroUid > 0) m1.Add(new() { UnitId = heroUid, Count = 1, Dx = 128, Dy = 192 });
            return m1;
        }
        if (missionNum == 2)
        {
            // M02: Lair(1) + 4 Overlords(32) = 33 supply. Used = 7 + 4 + 4 = 15.
            var m2 = new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 132, Count = 1, Dx = 0, Dy = 0 },                                                      // Lair
                new() { UnitId = 142, Count = 1, Dx = 192, Dy = 48 },                                                   // Spawning Pool
                new() { UnitId = 135, Count = 1, Dx = 192, Dy = 128 },                                                  // Hydralisk Den
                new() { UnitId = 41, Count = isPlayer ? 7 : 6, Dx = 48, Dy = 64, SpacingX = 32, SpacingY = 32, PerRow = 2 }, // Drones
                new() { UnitId = 42, Count = 4, Dx = 96, Dy = 96, SpacingX = 48, PerRow = 2 },                          // Overlords (x4)
                new() { UnitId = 38, Count = isPlayer ? 4 : 5, Dx = 224, Dy = 224, SpacingX = 32, SpacingY = 32, PerRow = 2 } // Hydralisks
            };
            if (isPlayer && heroUid > 0) m2.Add(new() { UnitId = heroUid, Count = 1, Dx = 128, Dy = 192 });
            return m2;
        }
        // M03+: Hive(1) + 4 Overlords(32) = 33 supply. Used = 8 + 4 + 6 + 4 = 22.
        var zlist = new List<MissionSpecBuilder.UnitGroupSpec>
        {
            new() { UnitId = 133, Count = 1, Dx = 0, Dy = 0 },                                                          // Hive
            new() { UnitId = 142, Count = 1, Dx = 192, Dy = 48 },                                                       // Spawning Pool
            new() { UnitId = 135, Count = 1, Dx = 192, Dy = 128 },                                                      // Hydralisk Den
            new() { UnitId = 138, Count = 1, Dx = 192, Dy = 208 },                                                      // Queen's Nest
            new() { UnitId = 140, Count = 1, Dx = 304, Dy = 128 },                                                      // Ultralisk Cavern
            new() { UnitId = 146, Count = 2, Dx = 288, Dy = 32, SpacingX = 0, SpacingY = 80, PerRow = 1 },              // Sunken Colonies
            new() { UnitId = 41, Count = isPlayer ? 8 : 6, Dx = 48, Dy = 64, SpacingX = 32, SpacingY = 32, PerRow = 2 }, // Drones
            new() { UnitId = 42, Count = 4, Dx = 96, Dy = 96, SpacingX = 48, PerRow = 2 },                              // Overlords (x4)
            new() { UnitId = 103, Count = 2, Dx = 96, Dy = 240, SpacingX = 64, PerRow = 2 },                            // Lurkers
            new() { UnitId = 38, Count = isPlayer ? 6 : 4 + missionNum, Dx = 224, Dy = 224, SpacingX = 32, SpacingY = 32, PerRow = 3 } // Hydralisks
        };
        if (isPlayer && heroUid > 0) zlist.Add(new() { UnitId = heroUid, Count = 1, Dx = 128, Dy = 192 });
        return zlist;
    }

    private static List<MissionSpecBuilder.UnitGroupSpec> BuildRescueUnits(string race) => race switch
    {
        "Terran" => new List<MissionSpecBuilder.UnitGroupSpec>
        {
            new() { UnitId = 7, Count = 1, Dx = 96, Dy = 32 },
            new() { UnitId = 0, Count = 3, Dx = 64, Dy = 96, SpacingX = 28, PerRow = 3 },
            new() { UnitId = 34, Count = 1, Dx = 128, Dy = 96 },
            new() { UnitId = 5, Count = 1, Dx = 96, Dy = 128 }
        },
        "Protoss" => new List<MissionSpecBuilder.UnitGroupSpec>
        {
            new() { UnitId = 64, Count = 1, Dx = 96, Dy = 32 },
            new() { UnitId = 65, Count = 2, Dx = 64, Dy = 96, SpacingX = 28, PerRow = 2 },
            new() { UnitId = 66, Count = 2, Dx = 128, Dy = 96, SpacingX = 32, PerRow = 2 }
        },
        _ => new List<MissionSpecBuilder.UnitGroupSpec>
        {
            new() { UnitId = 41, Count = 1, Dx = 96, Dy = 32 },
            new() { UnitId = 103, Count = 1, Dx = 128, Dy = 96 },
            new() { UnitId = 38, Count = 2, Dx = 64, Dy = 96, SpacingX = 32, PerRow = 2 },
            new() { UnitId = 42, Count = 1, Dx = 80, Dy = 128 }
        }
    };

    private static (bool Ok, string? WavDir, string Message) TryGenerateBriefingVoices(
        string workspaceRoot,
        string missionId,
        string playerRace,
        MissionSpecBuilder.MissionSpec spec,
        string enemy1Name,
        string enemy2Name,
        string heroName,
        List<string>? customEnglishLines = null)
    {
        try
        {
            string scriptPy = Path.Combine(workspaceRoot, "tools", "voice", "generate_voice.py");
            if (!File.Exists(scriptPy))
                return (false, null, "음성 스크립트 없음");

            string venvPython = Path.Combine(workspaceRoot, ".venv", "Scripts", "python.exe");
            string pythonExe = File.Exists(venvPython) ? venvPython : "python";

            string wavDir = Path.Combine(workspaceRoot, "work", "wav", missionId);
            Directory.CreateDirectory(wavDir);

            string cmdrPreset = playerRace switch
            {
                "Terran" => "terran_adjutant",
                "Protoss" => "protoss_psi",
                _ => "zerg_queen"
            };
            string heroPreset = playerRace switch
            {
                "Terran" => "terran_radio",
                "Protoss" => "protoss_hero",
                _ => "zerg_brute"
            };

            var speakSteps = spec.Briefing.Steps.Where(s => s.Action == "speak").ToList();
            if (speakSteps.Count == 0)
                return (false, null, "음성 대사 없음");

            var defaultLines = new List<string>
            {
                $"Command online. {playerRace} vanguard has arrived on the front line.",
                "Enemy forces detected ahead. Ready to breach their perimeter and claim this sector.",
                "Orders confirmed. Move out and secure victory."
            };
            var lines = (customEnglishLines != null && customEnglishLines.Count >= speakSteps.Count && customEnglishLines.All(l => !string.IsNullOrWhiteSpace(l)))
                ? customEnglishLines
                : defaultLines;

            var batch = new JsonArray();
            for (int i = 0; i < speakSteps.Count; i++)
            {
                string fileName = $"{missionId.ToLowerInvariant()}_b{i + 1}.wav";
                string preset = speakSteps[i].Slot == 0 ? cmdrPreset : heroPreset;
                string text = i < lines.Count ? lines[i] : "Advance and eliminate all hostile structures.";
                speakSteps[i].WavFile = fileName;
                batch.Add(new JsonObject
                {
                    ["file"] = fileName,
                    ["preset"] = preset,
                    ["text"] = text
                });
            }

            string batchPath = Path.Combine(wavDir, "script.json");
            File.WriteAllText(batchPath, batch.ToJsonString(PrettyJson), new UTF8Encoding(false));

            var psi = new ProcessStartInfo
            {
                FileName = pythonExe,
                Arguments = $"\"{scriptPy}\" --batch \"{batchPath}\" --out-dir \"{wavDir}\"",
                WorkingDirectory = workspaceRoot,
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true
            };

            using var proc = Process.Start(psi);
            if (proc == null) return (false, null, "음성 프로세스 시작 실패");
            string stderr = proc.StandardError.ReadToEnd();
            if (!proc.WaitForExit(90000))
            {
                try { proc.Kill(); } catch { }
                return (false, null, "음성 생성 시간 초과");
            }
            if (proc.ExitCode != 0)
            {
                Console.WriteLine($"[VOICE ERR] ExitCode={proc.ExitCode}\n{stderr}");
                return (false, null, "음성 생성 실패 - 텍스트만 적용");
            }

            string durPath = Path.Combine(wavDir, "durations.json");
            if (File.Exists(durPath))
            {
                var durs = JsonNode.Parse(File.ReadAllText(durPath, Encoding.UTF8))?.AsArray();
                if (durs != null)
                {
                    foreach (var d in durs)
                    {
                        string? f = d?["file"]?.GetValue<string>();
                        uint ms = (uint)(d?["durationMs"]?.GetValue<int>() ?? 4000);
                        var match = speakSteps.FirstOrDefault(s => s.WavFile == f);
                        if (match != null) match.DurationMs = ms;
                    }
                }
            }
            return (true, wavDir, "OK");
        }
        catch
        {
            return (false, null, "음성 생성 생략 - 텍스트만 적용");
        }
    }

    private static void WriteJson(HttpListenerResponse res, int statusCode, object payload)
    {
        res.StatusCode = statusCode;
        res.ContentType = "application/json; charset=utf-8";
        res.Headers.Add("Access-Control-Allow-Origin", "*");
        byte[] bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload, PrettyJson));
        res.ContentLength64 = bytes.Length;
        res.OutputStream.Write(bytes, 0, bytes.Length);
        res.Close();
    }
}
