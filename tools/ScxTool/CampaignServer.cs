using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace ScxTool;

/// <summary>
/// Lightweight local HTTP server for the StarCraft Infinite Campaign Web Client.
/// Serves static files from web/ and exposes one-click REST endpoints:
///   GET  /api/state             -> campaign_state.json + LastReplay.rep info
///   POST /api/complete-mission  -> analyzes LastReplay.rep, updates hero XP/stats, generates & deploys next .scx
/// </summary>
public static class CampaignServer
{
    public class ServerSettings
    {
        public string InstallDir { get; set; } = @"C:\Program Files (x86)\StarCraft";
        public string MapsDir { get; set; } = @"C:\Program Files (x86)\StarCraft\Maps";
        public string ReplaysDir { get; set; } = @"C:\Users\ds185\Documents\StarCraft\Maps\Replays";
        public string DeployFolderName { get; set; } = "TarosIV_Campaign";
    }

    private static ServerSettings LoadSettings(string settingsPath)
    {
        try
        {
            if (File.Exists(settingsPath))
            {
                var parsed = JsonSerializer.Deserialize<ServerSettings>(
                    File.ReadAllText(settingsPath, Encoding.UTF8),
                    new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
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
            JsonSerializer.Serialize(settings, new JsonSerializerOptions { WriteIndented = true }),
            Encoding.UTF8);
    }

    private static string GetLastReplayPath(ServerSettings s) =>
        Path.Combine(s.ReplaysDir, "LastReplay.rep");

    private static string GetDeployDir(ServerSettings s) =>
        Path.Combine(s.MapsDir, string.IsNullOrWhiteSpace(s.DeployFolderName) ? "TarosIV_Campaign" : s.DeployFolderName);

    public static void Run(string workspaceRoot, int port = 5050)
    {
        string webRoot = Path.Combine(workspaceRoot, "web");
        string statePath = Path.Combine(workspaceRoot, "campaign", "campaign_state.json");
        string settingsPath = Path.Combine(workspaceRoot, "campaign", "settings.json");
        string replaysDir = Path.Combine(workspaceRoot, "campaign", "replays");
        Directory.CreateDirectory(replaysDir);

        var settings = LoadSettings(settingsPath);

        string url = $"http://localhost:{port}/";
        var listener = new HttpListener();
        listener.Prefixes.Add(url);
        listener.Start();

        Console.WriteLine($"StarCraft Infinity Server running at {url}");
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

        if (method == "GET" && path == "/api/settings")
        {
            WriteJson(ctx.Response, 200, new { ok = true, settings });
            return;
        }

        if (method == "POST" && path == "/api/settings")
        {
            using var reader = new StreamReader(ctx.Request.InputStream, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var incoming = JsonSerializer.Deserialize<ServerSettings>(
                body,
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true }) ?? new ServerSettings();

            if (string.IsNullOrWhiteSpace(incoming.InstallDir)) incoming.InstallDir = @"C:\Program Files (x86)\StarCraft";
            if (string.IsNullOrWhiteSpace(incoming.MapsDir)) incoming.MapsDir = Path.Combine(incoming.InstallDir, "Maps");
            if (string.IsNullOrWhiteSpace(incoming.ReplaysDir)) incoming.ReplaysDir = @"C:\Users\ds185\Documents\StarCraft\Maps\Replays";
            if (string.IsNullOrWhiteSpace(incoming.DeployFolderName)) incoming.DeployFolderName = "TarosIV_Campaign";

            SaveSettings(settingsPath, incoming);
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                settings = incoming,
                message = "서버 환경 설정이 저장되었습니다."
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
                settings,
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

        if (method == "POST" && path == "/api/complete-mission")
        {
            string outcome = ctx.Request.QueryString["outcome"] ?? "victory";
            string missionLimitRaw = ctx.Request.QueryString["missionLimit"] ?? "infinite";
            int? missionLimit = int.TryParse(missionLimitRaw, out int ml) && ml > 0 ? ml : null;
            if (!File.Exists(lastReplayPath))
            {
                WriteJson(ctx.Response, 404, new
                {
                    ok = false,
                    error = $"리플레이 파일을 찾을 수 없습니다: {lastReplayPath}"
                });
                return;
            }

            var existingReps = Directory.GetFiles(replaysDir, "*.rep").Length;
            int repNum = existingReps + 1;
            string savedRepPath = Path.Combine(replaysDir, $"{repNum:D2}.rep");
            File.Copy(lastReplayPath, savedRepPath, overwrite: true);

            var rep = ReplayAnalyzer.Analyze(savedRepPath);
            string analysisPath = Path.Combine(replaysDir, $"{repNum:D2}.analysis.json");
            File.WriteAllText(analysisPath, JsonSerializer.Serialize(rep, new JsonSerializerOptions { WriteIndented = true }), Encoding.UTF8);

            // Compute anti-AFK combat XP (supports randomized start locations by summing all non-trivial combat orders)
            int enemyOrders = rep.SectorCombatActivity.Sum(s => s.AttackOrTargetOrders);

            double apm = rep.Players.FirstOrDefault()?.Apm ?? 0;

            var state = JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject();
            var curMission = state["currentMission"]!.AsObject();
            string curId = curMission["id"]?.GetValue<string>() ?? $"EP02_M{repNum:D2}";
            string curTitle = curMission["title"]?.GetValue<string>() ?? curId;

            if (outcome == "defeat")
            {
                var hist = state["history"]!.AsArray();
                hist.Add(new JsonObject
                {
                    ["missionId"] = curId,
                    ["title"] = curTitle,
                    ["replayFile"] = $"campaign/replays/{repNum:D2}.rep",
                    ["duration"] = rep.DurationFormatted,
                    ["apm"] = apm,
                    ["outcome"] = "패배 (재도전 대기)"
                });
                File.WriteAllText(statePath, state.ToJsonString(new JsonSerializerOptions { WriteIndented = true }), Encoding.UTF8);

                WriteJson(ctx.Response, 200, new
                {
                    ok = true,
                    action = "retry",
                    message = $"리플레이({rep.DurationFormatted}, {apm} APM) 기록 완료. 승리 시에만 다음 미션이 생성됩니다.",
                    state
                });
                return;
            }

            // Victory -> update hero XP & level (anti-AFK: requires enemy sector orders!)
            var commanders = state["factions"]!["kalax_brood"]!["commanders"]!.AsArray();
            var borak = commanders.FirstOrDefault(c => c?["name"]?.GetValue<string>() == "파쇄자 보라크")?.AsObject();
            int heroLevel = borak?["level"]?.GetValue<int>() ?? 2;
            int heroXp = borak?["combatXp"]?.GetValue<int>() ?? 133;
            int gainedXp = enemyOrders >= 15 ? enemyOrders : 0; // Anti-AFK gate
            heroXp += gainedXp;

            int newLevel = 1 + (heroXp / 120);
            bool leveledUp = newLevel > heroLevel;
            if (leveledUp) heroLevel = newLevel;

            uint heroHp = (uint)(800 + (heroLevel - 1) * 150);
            byte heroArmor = (byte)(4 + (heroLevel - 1));
            ushort heroDamage = (ushort)(50 + (heroLevel - 1) * 12);

            if (borak != null)
            {
                borak["level"] = heroLevel;
                borak["combatXp"] = heroXp;
                borak["unixStats"] = new JsonObject
                {
                    ["displayName"] = $"파쇄자 보라크 Lv.{heroLevel}",
                    ["hp"] = heroHp,
                    ["armor"] = heroArmor,
                    ["weaponId"] = 42,
                    ["weaponDamage"] = heroDamage,
                    ["weaponUpgradeBonus"] = 3 + heroLevel
                };
            }

            // Pick next base map & alternate enemy faction
            var baseMapsDir = Path.Combine(workspaceRoot, "work", "base_maps");
            var allBaseMaps = Directory.GetFiles(baseMapsDir, "*.scx").Select(Path.GetFileName).Where(n => n != null).Cast<string>().ToList();
            var usedMaps = state["usedMaps"]!.AsArray().Select(x => x!.GetValue<string>()).ToList();
            string nextBaseMap = allBaseMaps.FirstOrDefault(m => !usedMaps.Contains(m))
                ?? allBaseMaps[repNum % Math.Max(1, allBaseMaps.Count)];

            if (!usedMaps.Contains(nextBaseMap))
                state["usedMaps"]!.AsArray().Add(nextBaseMap);

            int nextNum = repNum + 1;
            if (nextNum < 2) nextNum = 2;
            string nextId = $"EP02_M{nextNum:D2}";
            string enemyRace = (nextNum % 2 == 0) ? "Protoss" : "Terran";
            string enemyName = enemyRace == "Protoss" ? "오린 잔당 함대" : "강철 방주단";
            string enemyAi = enemyRace == "Protoss" ? "PMCx" : "TMCx";
            string newFile = $"{nextId}_SectorAssault.scx";

            uint aiOre = (uint)(600 + nextNum * 100);
            uint aiGas = (uint)(300 + nextNum * 50);

            var enemyUnits = enemyRace == "Protoss"
                ? new List<MissionSpecBuilder.UnitGroupSpec>
                {
                    new() { UnitId = 154, Count = 1, Dx = 0, Dy = 0 },                                  // Nexus
                    new() { UnitId = 156, Count = 1, Dx = 160, Dy = 32 },                               // Pylon
                    new() { UnitId = 160, Count = 1, Dx = 224, Dy = 32 },                               // Gateway
                    new() { UnitId = 164, Count = 1, Dx = 224, Dy = 128 },                              // Cybernetics Core
                    new() { UnitId = 162, Count = 2, Dx = 176, Dy = 208, SpacingX = 80, PerRow = 2 },   // Photon Cannons
                    new() { UnitId = 64, Count = 6, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 }, // Probes
                    new() { UnitId = 65, Count = 4 + nextNum, Dx = 240, Dy = 256, SpacingX = 28, SpacingY = 28, PerRow = 3 }, // Zealots
                    new() { UnitId = 66, Count = 1, Dx = 288, Dy = 288 },                               // Dragoon
                    new() { UnitId = 84, Count = 1, Dx = 192, Dy = 288 }                                // Observer
                }
                : new List<MissionSpecBuilder.UnitGroupSpec>
                {
                    new() { UnitId = 106, Count = 1, Dx = 0, Dy = 0 },                                  // Command Center
                    new() { UnitId = 111, Count = 1, Dx = 192, Dy = 32 },                               // Barracks
                    new() { UnitId = 109, Count = 1, Dx = 160, Dy = 64 },                               // Supply Depot
                    new() { UnitId = 113, Count = 1, Dx = 176, Dy = 144 },                              // Factory
                    new() { UnitId = 125, Count = 1, Dx = 272, Dy = 176 },                              // Bunker
                    new() { UnitId = 7, Count = 6, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 }, // SCVs
                    new() { UnitId = 0, Count = 5 + nextNum, Dx = 256, Dy = 224, SpacingX = 28, SpacingY = 28, PerRow = 3 }, // Marines
                    new() { UnitId = 34, Count = 1, Dx = 208, Dy = 240 },                               // Medic
                    new() { UnitId = 5, Count = 1, Dx = 240, Dy = 272 },                                // Siege Tank
                    new() { UnitId = 2, Count = 1, Dx = 304, Dy = 256 }                                 // Vulture
                };

            var spec = new MissionSpecBuilder.MissionSpec
            {
                MissionId = nextId,
                Title = $"타로스-IV {nextId}: 전선 돌파",
                Description = $"타로스-IV 무한 캠페인 — 자동 생성 미션 (MissionSpec)\r\n영웅: 파쇄자 보라크 Lv.{heroLevel} (HP {heroHp} / 방어 {heroArmor} / 공격 {heroDamage})\r\n적: {enemyName} ({enemyRace} 확장형 AI × 2기지)",
                OutputFile = newFile,
                MissionType = "annihilation",
                BaseMap = nextBaseMap,
                Objectives = new List<string>
                {
                    "[주 목표]",
                    $"- {{P1_CLOCK}}·{{P2_CLOCK}} {enemyName} 파괴",
                    "[보조 목표]",
                    "- {P3_CLOCK} 지원 부대 회수",
                    $"- 보라크 Lv.{heroLevel} 교전+생존"
                },
                Forces = new List<MissionSpecBuilder.ForceSpec>
                {
                    new() { Name = "칼락스 군체", Allied = true },
                    new() { Name = enemyName, Allied = true },
                    new() { Name = "Force 3", Allied = false },
                    new() { Name = "Force 4", Allied = false }
                },
                Players = new List<MissionSpecBuilder.PlayerSpec>
                {
                    new()
                    {
                        Slot = 0, Type = "Human", Race = "Zerg", Color = 3, Force = 0, Corner = "Random",
                        StartOre = 500, StartGas = 250,
                        Units = new List<MissionSpecBuilder.UnitGroupSpec>
                        {
                            new() { UnitId = 133, Count = 1, Dx = 0, Dy = 0 },     // Hive
                            new() { UnitId = 142, Count = 1, Dx = 192, Dy = 48 },  // Spawning Pool
                            new() { UnitId = 135, Count = 1, Dx = 192, Dy = 128 }, // Hydralisk Den
                            new() { UnitId = 138, Count = 1, Dx = 192, Dy = 208 }, // Queen's Nest
                            new() { UnitId = 140, Count = 1, Dx = 304, Dy = 128 }, // Ultralisk Cavern
                            new() { UnitId = 146, Count = 2, Dx = 288, Dy = 32, SpacingX = 0, SpacingY = 80, PerRow = 1 }, // Sunken Colonies
                            new() { UnitId = 41, Count = 8, Dx = 48, Dy = 64, SpacingX = 32, SpacingY = 32, PerRow = 2 },  // Drones
                            new() { UnitId = 42, Count = 2, Dx = 96, Dy = 96, SpacingX = 64, PerRow = 2 },                 // Overlords
                            new() { UnitId = 48, Count = 1, Dx = 128, Dy = 192 },  // Torrasque (Hero)
                            new() { UnitId = 103, Count = 2, Dx = 96, Dy = 240, SpacingX = 64, PerRow = 2 },               // Lurkers
                            new() { UnitId = 38, Count = 6, Dx = 224, Dy = 224, SpacingX = 32, SpacingY = 32, PerRow = 3 } // Hydralisks
                        }
                    },
                    new() { Slot = 1, Type = "Computer", Race = enemyRace, Color = 0, Force = 1, Corner = "Random", AiScript = enemyAi, StartOre = aiOre, StartGas = aiGas, Units = enemyUnits },
                    new() { Slot = 2, Type = "Computer", Race = enemyRace, Color = 7, Force = 1, Corner = "Random", AiScript = enemyAi, StartOre = aiOre, StartGas = aiGas, Units = enemyUnits },
                    new()
                    {
                        Slot = 3, Type = "RescuePassive", Race = "Zerg", Color = 2, Force = 0, Corner = "Random",
                        Units = new List<MissionSpecBuilder.UnitGroupSpec>
                        {
                            new() { UnitId = 41, Count = 1, Dx = 96, Dy = 32 },
                            new() { UnitId = 103, Count = 1, Dx = 128, Dy = 96 },
                            new() { UnitId = 38, Count = 2, Dx = 64, Dy = 96, SpacingX = 32, PerRow = 2 },
                            new() { UnitId = 42, Count = 1, Dx = 80, Dy = 128 }
                        }
                    }
                },
                Heroes = new List<MissionSpecBuilder.HeroStatSpec>
                {
                    new() { UnitId = 48, DisplayName = $"파쇄자 보라크 Lv.{heroLevel}", Hp = heroHp, Armor = heroArmor, WeaponId = 42, WeaponDamage = heroDamage, WeaponUpgradeBonus = (ushort)(3 + heroLevel) }
                },
                Briefing = new MissionSpecBuilder.BriefingSpec
                {
                    OpeningPattern = "player_first",
                    Steps = new List<MissionSpecBuilder.BriefingStep>
                    {
                        new() { Action = "show", Slot = 0, UnitId = 45 },
                        new() { Action = "show", Slot = 1, UnitId = 48 },
                        new() { Action = "speak", Slot = 0, DurationMs = 4000, Subtitle = $"\x07여왕 비라쉬: \x04\"직전 전투({rep.DurationFormatted}, {apm} APM)의 승리를 기반으로 새 전선에 상륙했습니다.\"" },
                        new() { Action = "speak", Slot = 1, DurationMs = 4000, Subtitle = $"\x07파쇄자 보라크: \x04\"내 외골격이 Lv.{heroLevel}로 진화했다! {enemyName} 놈들을 모두 쓸어버리겠다.\"" },
                        new() { Action = "hide", Slot = 1 },
                        new() { Action = "speak", Slot = 0, DurationMs = 3500, Subtitle = $"\x07여왕 비라쉬: \x04\"확장형 AI 적 기지 2곳을 모두 격파하십시오.\"" }
                    }
                },
                TypeConfig = new MissionSpecBuilder.TypeConfigSpec
                {
                    RescuePlayerSlot = 3,
                    VictoryDestroyOwners = new List<int> { 1, 2 },
                    NonFatalHeroUnitIds = new List<int> { 48 },
                    KillMilestones = new List<MissionSpecBuilder.KillMilestoneSpec>
                    {
                        new() { Kills = 60, BonusOre = 300, BonusGas = 150, Message = "\x07파쇄자 보라크: \x04\"60킬 달성! (미네랄 +300 / 가스 +150)\"" },
                        new() { Kills = 140, BonusOre = 600, BonusGas = 300, Message = "\x07파쇄자 보라크: \x04\"140킬 달성! (미네랄 +600 / 가스 +300)\"" }
                    }
                }
            };

            string genSpecDir = Path.Combine(workspaceRoot, "campaign", "generated_specs");
            Directory.CreateDirectory(genSpecDir);
            string genSpecPath = Path.Combine(genSpecDir, $"{nextId}.json");
            File.WriteAllText(genSpecPath, JsonSerializer.Serialize(spec, new JsonSerializerOptions { WriteIndented = true }), Encoding.UTF8);

            Directory.CreateDirectory(deployDir);
            var (_, assignedCorners) = MissionSpecBuilder.BuildFromSpec(
                spec,
                baseMapsDir,
                Path.Combine(workspaceRoot, "output"),
                wavDir: null,
                deployDir: deployDir,
                randomizeCorners: true);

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
                ["replayFile"] = $"campaign/replays/{repNum:D2}.rep",
                ["duration"] = rep.DurationFormatted,
                ["apm"] = apm,
                ["outcome"] = $"승리! 공격 명령 {enemyOrders}회 · 보라크 +{gainedXp} XP{(leveledUp ? $" (Lv.{heroLevel} 승급!)" : "")}"
            });

            // Roll dynamic push-pull territory event (winning doesn't always purely expand!)
            double roll = Random.Shared.NextDouble();
            string territoryEvent = roll < 0.28 ? "counterattack" : roll < 0.45 ? "rebellion" : "expansion";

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

            File.WriteAllText(statePath, state.ToJsonString(new JsonSerializerOptions { WriteIndented = true }), Encoding.UTF8);

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                action = endingReached ? "conquest_complete" : "next_created",
                fileName = newFile,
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
                duration = rep.DurationFormatted,
                apm,
                enemyOrders,
                message = $"다음 미션 생성 완료: {newFile} (시작: {p1Clock}, 보라크 +{gainedXp} XP{(leveledUp ? $" → Lv.{heroLevel} 승급!" : "")})",
                state
            });
            return;
        }

        // Static file serving from web/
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
            ".ico" => "image/x-icon",
            _ => "application/octet-stream"
        };
        byte[] bytes = File.ReadAllBytes(fullPath);
        ctx.Response.ContentLength64 = bytes.Length;
        ctx.Response.OutputStream.Write(bytes, 0, bytes.Length);
        ctx.Response.Close();
    }

    private static void WriteJson(HttpListenerResponse res, int statusCode, object payload)
    {
        res.StatusCode = statusCode;
        res.ContentType = "application/json; charset=utf-8";
        res.Headers.Add("Access-Control-Allow-Origin", "*");
        byte[] bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload, new JsonSerializerOptions { WriteIndented = true }));
        res.ContentLength64 = bytes.Length;
        res.OutputStream.Write(bytes, 0, bytes.Length);
        res.Close();
    }
}
