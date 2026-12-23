using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization.Metadata;

namespace ScxTool;

/// <summary>
/// Server-side Single Source of Truth for scenario definitions, strategic territory graph,
/// diplomacy matrix, player choices ledger, active campaign effects, and 2-tier war chronicle.
/// Persists per-scenario state under campaign/scenarios/{scenarioId}/.
/// </summary>
public static class StrategicMapEngine
{
    public const int InfiniteSectorSize = 20;

    private static readonly UTF8Encoding Utf8NoBom = new(false);

    private static readonly JsonSerializerOptions PrettyJson = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver()
    };

    private static readonly JsonSerializerOptions ReadJson = new()
    {
        PropertyNameCaseInsensitive = true,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver()
    };

    private static readonly ConcurrentDictionary<string, ScenarioDefinition> ScenarioCache = new(StringComparer.OrdinalIgnoreCase);
    private static readonly ConcurrentDictionary<string, ICampaignStore> StoreCache = new(StringComparer.OrdinalIgnoreCase);
    private static ICampaignStore? _overrideStore;

    public static void SetCustomStore(ICampaignStore? store) => _overrideStore = store;

    public static ICampaignStore GetStore(string workspaceRoot) =>
        _overrideStore ?? StoreCache.GetOrAdd(Path.GetFullPath(workspaceRoot), root => new LocalFileCampaignStore(root));

    /// <summary>The scenario a request without one means, and the first in the list (T067: one place for it).</summary>
    public const string DefaultScenarioId = "taros_iv";

    public static string SanitizeId(string? id)
    {
        string clean = new string((id ?? DefaultScenarioId).Where(c => char.IsLetterOrDigit(c) || c == '_' || c == '-').ToArray());
        return string.IsNullOrWhiteSpace(clean) ? DefaultScenarioId : clean.ToLowerInvariant();
    }

    public static string GetScenarioStateDir(string workspaceRoot, string scenarioId, string userId = LocalFileCampaignStore.DefaultLocalUserId) =>
        GetStore(workspaceRoot).GetScenarioDir(userId, scenarioId);

    public static string GetChoicesPath(string workspaceRoot, string scenarioId, string userId = LocalFileCampaignStore.DefaultLocalUserId) =>
        Path.Combine(GetScenarioStateDir(workspaceRoot, scenarioId, userId), "player_choices.json");

    public static string GetChroniclePath(string workspaceRoot, string scenarioId, string userId = LocalFileCampaignStore.DefaultLocalUserId) =>
        Path.Combine(GetScenarioStateDir(workspaceRoot, scenarioId, userId), "war_chronicle.json");

    public static ScenarioDefinition? LoadScenario(string workspaceRoot, string scenarioId, bool bypassCache = false)
    {
        string safeId = SanitizeId(scenarioId);
        string key = $"{Path.GetFullPath(workspaceRoot)}|{safeId}";
        if (!bypassCache && ScenarioCache.TryGetValue(key, out var cached))
            return cached;

        string jsonPath = Path.Combine(workspaceRoot, "scenarios", safeId, "scenario.json");
        if (!File.Exists(jsonPath))
            return null;

        var def = JsonSerializer.Deserialize<ScenarioDefinition>(File.ReadAllText(jsonPath, Encoding.UTF8), ReadJson);
        if (def != null)
            ScenarioCache[key] = def;
        return def;
    }

    // ---- Continent maps (T048, P013) ----
    // Each continent of a scenario may have its own map file: scenarios/{id}/continents/NN.json, NN being the
    // continent's place in ResolvePlanetContinentByIndex's order. Continent 00 is the scenario.json map itself.
    // A missing or broken file keeps the scenario.json map, so a campaign never stops for it.

    private static readonly ConcurrentDictionary<string, (DateTime Time, long Length, ContinentMapDef? Map)> ContinentCache = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>The continent count of the scenario's sector (0 when it has no list), the same order as ResolvePlanetContinentByIndex.</summary>
    public static int ContinentCount(ScenarioDefinition sc) =>
        sc.SectorPlanets.Count > 0 ? sc.SectorPlanets.Sum(p => Math.Max(1, p.Continents.Count)) : sc.Continents.Count;

    /// <summary>The file number of a campaign's continent number: endless campaigns go round the sector again.</summary>
    public static int ContinentFileIndex(ScenarioDefinition sc, int globalContinentIndex)
    {
        int count = ContinentCount(sc);
        return count > 0 ? Math.Abs(globalContinentIndex) % count : Math.Abs(globalContinentIndex);
    }

    public static string ContinentFilePath(string workspaceRoot, string scenarioId, int fileIndex) =>
        Path.Combine(workspaceRoot, "scenarios", SanitizeId(scenarioId), "continents", $"{fileIndex:00}.json");

    /// <summary>A continent's map file, or null when it is missing or does not hold a usable map.</summary>
    public static ContinentMapDef? LoadContinentMap(string workspaceRoot, string scenarioId, int fileIndex)
    {
        if (fileIndex < 0) return null;
        string path = ContinentFilePath(workspaceRoot, scenarioId, fileIndex);
        var info = new FileInfo(path);
        if (!info.Exists) return null;
        string key = Path.GetFullPath(path);
        if (ContinentCache.TryGetValue(key, out var hit) && hit.Time == info.LastWriteTimeUtc && hit.Length == info.Length)
            return hit.Map;

        ContinentMapDef? map = null;
        try
        {
            map = JsonSerializer.Deserialize<ContinentMapDef>(File.ReadAllText(path, Encoding.UTF8), ReadJson);
            string? why = map == null ? "빈 파일" : ContinentMapProblem(map);
            if (why != null)
            {
                Console.WriteLine($"[대륙 지도] {path}을(를) 쓰지 않고 기본 지도로 계속합니다: {why}");
                map = null;
            }
            else
            {
                map!.TerritoryMap = new Dictionary<string, string>(map.TerritoryMap, StringComparer.OrdinalIgnoreCase);
            }
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException)
        {
            Console.WriteLine($"[대륙 지도] {path}을(를) 읽지 못해 기본 지도로 계속합니다: {ex.Message}");
            map = null;
        }
        ContinentCache[key] = (info.LastWriteTimeUtc, info.Length, map);
        return map;
    }

    /// <summary>What makes a continent file unusable: no cities, a repeated or empty id, a route to no city, an owner-less city.</summary>
    internal static string? ContinentMapProblem(ContinentMapDef map)
    {
        if (map.Nodes == null || map.Nodes.Count == 0) return "도시 없음";
        var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var n in map.Nodes)
        {
            if (string.IsNullOrWhiteSpace(n.Id)) return "id 없는 도시";
            if (!ids.Add(n.Id)) return $"도시 id {n.Id}이(가) 두 번";
            if (string.IsNullOrWhiteSpace(n.Owner)) return $"도시 {n.Id}의 주인 없음";
        }
        foreach (var r in map.Routes ?? new())
            if (r == null || r.Count != 2 || !ids.Contains(r[0]) || !ids.Contains(r[1])) return $"보급로 {string.Join("-", r ?? new())}이(가) 없는 도시로 이어짐";
        if (map.TerritoryMap == null) return "영역 없음";
        return null;
    }

    /// <summary>The scenario with that continent's cities, routes and regions, or the scenario itself without a usable file.</summary>
    public static ScenarioDefinition ScenarioForContinent(string workspaceRoot, ScenarioDefinition sc, int globalContinentIndex)
    {
        var map = LoadContinentMap(workspaceRoot, sc.Id, ContinentFileIndex(sc, globalContinentIndex));
        return map == null ? sc : sc.WithMap(map.Nodes, map.Routes, map.TerritoryMap);
    }

    /// <summary>
    /// The scenario as a campaign sees it now: its continent's map. A campaign saved before T048 that has moved on
    /// still holds the first continent's cities; it keeps that map until its next continent (the cities decide).
    /// </summary>
    public static ScenarioDefinition ForWorld(string workspaceRoot, ScenarioDefinition sc, CampaignWorldState? world)
    {
        if (world == null) return sc;
        var map = ScenarioForContinent(workspaceRoot, sc, world.CurrentContinentIndex);
        if (ReferenceEquals(map, sc)) return sc;
        var ids = new HashSet<string>(map.Nodes.Select(n => n.Id), StringComparer.OrdinalIgnoreCase);
        return world.Nodes.Count > 0 && world.Nodes.All(n => ids.Contains(n.Id)) ? map : sc;
    }

    /// <summary>The cities of a map at their starting owners, for a campaign that starts on it or moves to it.</summary>
    private static List<NodeRuntimeState> StartingNodes(ScenarioDefinition map) =>
        map.Nodes.Select(n => new NodeRuntimeState { Id = n.Id, Owner = n.Owner, Flashpoint = n.Flashpoint }).ToList();

    public static List<ScenarioDefinition> ListScenarioDefinitions(string workspaceRoot, bool bypassCache = false)
    {
        var result = new List<ScenarioDefinition>();
        string scenariosRoot = Path.Combine(workspaceRoot, "scenarios");
        if (!Directory.Exists(scenariosRoot)) return result;

        foreach (var dirName in Directory.GetDirectories(scenariosRoot).Select(Path.GetFileName))
        {
            if (string.IsNullOrWhiteSpace(dirName)) continue;
            var sc = LoadScenario(workspaceRoot, dirName, bypassCache);
            if (sc != null) result.Add(sc);
        }
        // T067: the order is the data's (scenario.json "order"); without one, the default scenario first, then those
        // that can be played, drafts, and those in development, each by id.
        static int StatusRank(ScenarioDefinition s) => s.InDevelopment ? 2 : string.Equals(s.Status, "draft", StringComparison.OrdinalIgnoreCase) ? 1 : 0;
        return result
            .OrderBy(s => s.Order ?? int.MaxValue)
            .ThenBy(s => s.Id.Equals(DefaultScenarioId, StringComparison.OrdinalIgnoreCase) ? 0 : 1)
            .ThenBy(StatusRank)
            .ThenBy(s => s.Id, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    public static JsonNode? LoadRawScenarioJson(string workspaceRoot, string scenarioId)
    {
        string safeId = SanitizeId(scenarioId);
        string jsonPath = Path.Combine(workspaceRoot, "scenarios", safeId, "scenario.json");
        if (!File.Exists(jsonPath)) return null;
        return JsonNode.Parse(File.ReadAllText(jsonPath, Encoding.UTF8));
    }

    public static CampaignWorldState? LoadWorldState(string workspaceRoot, string scenarioId, string userId = LocalFileCampaignStore.DefaultLocalUserId) =>
        GetStore(workspaceRoot).LoadWorldState(userId, scenarioId);

    public static void SaveWorldState(string workspaceRoot, CampaignWorldState state, string userId = LocalFileCampaignStore.DefaultLocalUserId) =>
        GetStore(workspaceRoot).SaveWorldState(userId, state);

    public static PlayerChoiceLedger LoadChoices(string workspaceRoot, string scenarioId, string userId = LocalFileCampaignStore.DefaultLocalUserId) =>
        GetStore(workspaceRoot).LoadChoices(userId, scenarioId);

    public static void SaveChoices(string workspaceRoot, PlayerChoiceLedger ledger, string userId = LocalFileCampaignStore.DefaultLocalUserId) =>
        GetStore(workspaceRoot).SaveChoices(userId, ledger);

    public static WarChronicle LoadChronicle(string workspaceRoot, string scenarioId, string userId = LocalFileCampaignStore.DefaultLocalUserId) =>
        GetStore(workspaceRoot).LoadChronicle(userId, scenarioId);

    public static void SaveChronicle(string workspaceRoot, WarChronicle chronicle, string userId = LocalFileCampaignStore.DefaultLocalUserId) =>
        GetStore(workspaceRoot).SaveChronicle(userId, chronicle);

    public static int ResetScenarioState(string workspaceRoot, string scenarioId, string userId = LocalFileCampaignStore.DefaultLocalUserId) =>
        GetStore(workspaceRoot).ResetScenario(userId, scenarioId);

    public static ScenarioFactionDef GetFaction(ScenarioDefinition sc, string factionId) =>
        sc.Factions.FirstOrDefault(f => f.Id.Equals(factionId, StringComparison.OrdinalIgnoreCase))
        ?? new ScenarioFactionDef { Id = factionId, Name = factionId, Race = "Terran", Color = "#94a3b8" };

    public static bool IsNoDiplomacyFaction(ScenarioDefinition sc, string? factionId) =>
        !string.IsNullOrWhiteSpace(factionId) && GetFaction(sc, factionId).NoDiplomacy;

    public static (string PlanetName, string ContinentName) ResolvePlanetContinentByIndex(ScenarioDefinition sc, int globalContinentIndex)
    {
        if (sc.SectorPlanets.Count > 0)
        {
            var flat = new List<(string Planet, string Continent)>();
            foreach (var pl in sc.SectorPlanets)
            {
                if (pl.Continents.Count == 0)
                    flat.Add((pl.Name, "제1대륙"));
                else
                    foreach (var c in pl.Continents)
                        flat.Add((pl.Name, c));
            }
            if (flat.Count > 0)
            {
                var entry = flat[Math.Abs(globalContinentIndex) % flat.Count];
                return entry;
            }
        }
        if (sc.Continents.Count > 0)
        {
            string cont = sc.Continents[Math.Abs(globalContinentIndex) % sc.Continents.Count];
            return (string.IsNullOrWhiteSpace(sc.PlanetName) ? sc.Name : sc.PlanetName, cont);
        }
        return (sc.PlanetName, "");
    }

    public static ScenarioFactionDef GetFactionForRace(ScenarioDefinition sc, string race)
    {
        var playableMatch = sc.Factions.FirstOrDefault(f => f.Playable && f.Race.Equals(race, StringComparison.OrdinalIgnoreCase));
        if (playableMatch != null) return playableMatch;
        var majorMatch = sc.Factions.FirstOrDefault(f => !f.Minor && f.Race.Equals(race, StringComparison.OrdinalIgnoreCase));
        if (majorMatch != null) return majorMatch;
        return sc.Factions.FirstOrDefault(f => f.Race.Equals(race, StringComparison.OrdinalIgnoreCase))
               ?? sc.Factions.First();
    }

    public static (CampaignWorldState World, PlayerChoiceLedger Choices, WarChronicle Chronicle) InitializeCampaign(
        string workspaceRoot,
        ScenarioDefinition sc,
        string playerRace,
        string missionLimit,
        bool enableVoice,
        string userId = LocalFileCampaignStore.DefaultLocalUserId)
    {
        var pFac = GetFactionForRace(sc, playerRace);
        var (_, heroBase, heroTitle, hp, armor, dmg, _, _, _) = HeroDefaults.For(pFac, playerRace);

        var hero = new HeroRuntimeState
        {
            Id = $"{playerRace.ToLowerInvariant()}_hero",
            Name = heroBase,
            Title = heroTitle,
            Race = playerRace,
            Status = "Alive",
            Level = 1,
            Xp = 0,
            NextXp = 60,
            Hp = hp,
            Armor = armor,
            Damage = dmg,
            Kills = 0
        };

        // The first continent's map, read the same way as the next ones (T048): continent 00 is scenario.json's map.
        var startSc = sc;
        sc = ScenarioForContinent(workspaceRoot, sc, 0);
        var nodes = StartingNodes(sc);

        // Apply race-specific initial layout if configured (e.g. Earth Invasion)
        string? initialFlashpoint = null;
        if (sc.InitialLayoutsByRace.TryGetValue(playerRace, out var layout) && layout.NodeOwners.Count > 0)
        {
            foreach (var n in nodes)
            {
                if (layout.NodeOwners.TryGetValue(n.Id, out var owner))
                    n.Owner = owner;
                n.Flashpoint = !string.IsNullOrWhiteSpace(layout.FlashpointId) &&
                               n.Id.Equals(layout.FlashpointId, StringComparison.OrdinalIgnoreCase);
            }
            initialFlashpoint = layout.FlashpointId;
        }

        var (initPlanet, initContinent) = ResolvePlanetContinentByIndex(sc, 0);
        var world = new CampaignWorldState
        {
            SchemaVersion = 2,
            ScenarioId = sc.Id,
            PlayerRace = playerRace,
            PlayerFactionId = pFac.Id,
            EnableVoice = enableVoice,
            CampaignPhase = "ready_to_play",
            TurnNumber = 1,
            CompletedMissions = 0,
            MissionLimit = string.IsNullOrWhiteSpace(missionLimit) ? "10" : missionLimit,
            EndingReached = false,
            LastTerritoryEvent = "init",
            CurrentContinentIndex = 0,
            CurrentPlanetName = initPlanet,
            CurrentContinentName = initContinent,
            ActiveHero = hero,
            RaceHeroes = new Dictionary<string, HeroRuntimeState>(StringComparer.OrdinalIgnoreCase)
            {
                [playerRace] = CloneHero(hero)
            },
            Nodes = nodes,
            TerritoryMap = new Dictionary<string, string>(sc.TerritoryMap, StringComparer.OrdinalIgnoreCase),
            Diplomacy = BuildInitialDiplomacy(startSc)
        };

        RebuildTerritoryMapBasic(sc, world);

        // Ensure a valid initial target flashpoint on the border
        var border = GetBorderEnemies(sc, world);
        NodeRuntimeState? fp = !string.IsNullOrWhiteSpace(initialFlashpoint)
            ? world.Nodes.FirstOrDefault(n => n.Id.Equals(initialFlashpoint, StringComparison.OrdinalIgnoreCase) && n.Owner != world.PlayerFactionId)
            : null;
        fp ??= border.FirstOrDefault(n => n.Flashpoint) ?? border.FirstOrDefault();

        foreach (var n in world.Nodes) n.Flashpoint = fp != null && n.Id == fp.Id;
        world.SelectedNodeId = fp?.Id;

        var choices = new PlayerChoiceLedger { ScenarioId = sc.Id };
        var chronicle = new WarChronicle
        {
            ScenarioId = sc.Id,
            RecentTurns = new List<TurnChronicleRecord>
            {
                new()
                {
                    Turn = 0,
                    HistoricalYear = GetCampaignYear(sc, world),
                    InGameDate = FormatInGameDate(sc, world, 0),
                    PlayerFactionId = pFac.Id,
                    PlayerActionSummary = $"{AiMissionDirector.KoJosa(pFac.Name, "이/가")} {sc.Name} 전선의 지휘권을 인수하고 전면 작전에 돌입했습니다."
                }
            }
        };

        SaveWorldState(workspaceRoot, world, userId);
        SaveChoices(workspaceRoot, choices, userId);
        SaveChronicle(workspaceRoot, chronicle, userId);
        return (world, choices, chronicle);
    }

    public static (CampaignWorldState World, PlayerChoiceLedger Choices, WarChronicle Chronicle, string ContextNote) SwitchRace(
        string workspaceRoot,
        ScenarioDefinition sc,
        CampaignWorldState world,
        string newRace,
        string newLimit,
        bool enableVoice,
        string userId = LocalFileCampaignStore.DefaultLocalUserId)
    {
        string oldRace = world.PlayerRace;
        string oldFacName = GetFaction(sc, world.PlayerFactionId).Name;

        // Save old hero
        world.RaceHeroes[oldRace] = CloneHero(world.ActiveHero);

        var newFac = GetFactionForRace(sc, newRace);
        if (!world.RaceHeroes.TryGetValue(newRace, out var newHero))
        {
            var (_, heroBase, heroTitle, hp, armor, dmg, _, _, _) = HeroDefaults.For(newFac, newRace);
            newHero = new HeroRuntimeState
            {
                Id = $"{newRace.ToLowerInvariant()}_hero",
                Name = heroBase,
                Title = heroTitle,
                Race = newRace,
                Status = "Alive",
                Level = 1,
                Xp = 0,
                NextXp = 60,
                Hp = hp,
                Armor = armor,
                Damage = dmg,
                Kills = 0
            };
            world.RaceHeroes[newRace] = CloneHero(newHero);
        }

        world.PlayerRace = newRace;
        world.PlayerFactionId = newFac.Id;
        world.ActiveHero = CloneHero(newHero);
        world.CompletedMissions = 0;
        world.MissionLimit = string.IsNullOrWhiteSpace(newLimit) ? "10" : newLimit;
        world.EndingReached = false;
        world.EnableVoice = enableVoice;
        world.LastTerritoryEvent = "race_switched";
        world.TurnNumber++;

        var owned = world.Nodes.Where(n => n.Owner == newFac.Id).ToList();
        string contextNote;
        if (owned.Count == 0 && world.Nodes.Count > 0)
        {
            var lastStand = world.Nodes.Last();
            lastStand.Owner = newFac.Id;
            lastStand.LossReason = null;
            RebuildTerritoryMapBasic(sc, world);
            var defNode = sc.Nodes.FirstOrDefault(x => x.Id == lastStand.Id);
            contextNote = $"{newFac.Name}의 최후 잔당이 {defNode?.Name ?? lastStand.Id}에서 대역전 반격을 개시합니다.";
        }
        else
        {
            contextNote = $"현재 {newFac.Name} 보유 거점 {owned.Count}/{world.Nodes.Count}곳입니다. 기존 전선 판도를 이어받아 반격 작전을 개시합니다.";
        }

        var border = GetBorderEnemies(sc, world);
        var fp = border.FirstOrDefault();
        foreach (var n in world.Nodes) n.Flashpoint = fp != null && n.Id == fp.Id;
        world.SelectedNodeId = fp?.Id;

        var choices = LoadChoices(workspaceRoot, sc.Id, userId);
        var chronicle = LoadChronicle(workspaceRoot, sc.Id, userId);

        if (!oldRace.Equals(newRace, StringComparison.OrdinalIgnoreCase))
        {
            choices.Choices.Add(new PlayerChoiceRecord
            {
                Turn = world.TurnNumber,
                MissionId = $"SW{world.TurnNumber:D2}",
                ChosenNodeId = fp?.Id ?? "",
                ChosenNodeName = sc.Nodes.FirstOrDefault(x => x.Id == fp?.Id)?.Name ?? "",
                MissionType = "switch_race",
                Tags = new List<string> { "SWITCHED_FACTION" },
                Summary = $"{AiMissionDirector.KoJosa(oldFacName, "에서")} {AiMissionDirector.KoJosa(newFac.Name, "으로/로")} 지휘 세력을 전환했습니다.",
                TimestampUtc = DateTime.UtcNow.ToString("o")
            });
            chronicle.RecentTurns.Add(new TurnChronicleRecord
            {
                Turn = Math.Max(1, world.TurnNumber - 1),
                HistoricalYear = GetCampaignYear(sc, world),
                InGameDate = FormatInGameDate(sc, world, Math.Max(1, world.TurnNumber - 1), 2),
                PlayerFactionId = newFac.Id,
                PlayerActionSummary = $"지휘 시점이 {oldFacName}에서 {AiMissionDirector.KoJosa(newFac.Name, "으로/로")} 전환되었습니다.",
                WorldEvents = new List<string> { contextNote }
            });
            CompressChronicleIfNeeded(chronicle);
        }

        SaveWorldState(workspaceRoot, world, userId);
        SaveChoices(workspaceRoot, choices, userId);
        SaveChronicle(workspaceRoot, chronicle, userId);
        return (world, choices, chronicle, contextNote);
    }

    // ========================================================================
    // Graph Topology Helpers
    // ========================================================================

    public static Dictionary<string, HashSet<string>> BuildAdjacency(ScenarioDefinition sc)
    {
        var adj = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
        foreach (var n in sc.Nodes)
            adj[n.Id] = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var r in sc.Routes)
        {
            if (r.Count >= 2 && adj.ContainsKey(r[0]) && adj.ContainsKey(r[1]) && !r[0].Equals(r[1], StringComparison.OrdinalIgnoreCase))
            {
                adj[r[0]].Add(r[1]);
                adj[r[1]].Add(r[0]);
            }
        }

        // Guarantee connectivity for any isolated vertex
        foreach (var n in sc.Nodes)
        {
            if (adj[n.Id].Count > 0) continue;
            var nearest = sc.Nodes
                .Where(o => o.Id != n.Id)
                .OrderBy(o => Dist(n, o))
                .Take(2);
            foreach (var nb in nearest)
            {
                adj[n.Id].Add(nb.Id);
                adj[nb.Id].Add(n.Id);
            }
        }
        return adj;
    }

    public static double Dist(ScenarioNodeDef a, ScenarioNodeDef b) =>
        Math.Sqrt(Math.Pow(a.Lon - b.Lon, 2) + Math.Pow(a.Lat - b.Lat, 2));

    public static Dictionary<string, int> GetAliveEnemyFactionCounts(CampaignWorldState world)
    {
        var counts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        foreach (var n in world.Nodes)
        {
            if (!n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
                counts[n.Owner] = counts.GetValueOrDefault(n.Owner) + 1;
        }
        return counts;
    }

    public static List<NodeRuntimeState> GetBorderEnemies(ScenarioDefinition sc, CampaignWorldState world)
    {
        var adj = BuildAdjacency(sc);
        var byId = world.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);

        string? protectedBossId = !string.IsNullOrWhiteSpace(sc.FinalBossFactionId)
            && !sc.FinalBossFactionId.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)
            ? sc.FinalBossFactionId
            : null;
        var enemyCounts = GetAliveEnemyFactionCounts(world);
        int bossCount = protectedBossId != null ? enemyCounts.GetValueOrDefault(protectedBossId) : 0;
        bool otherEnemiesAlive = protectedBossId != null && enemyCounts.Any(kv => !kv.Key.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase) && kv.Value > 0);
        bool holdLastBoss = protectedBossId != null && bossCount == 1 && otherEnemiesAlive;

        List<NodeRuntimeState> FilterHeld(IEnumerable<NodeRuntimeState> src) =>
            holdLastBoss ? src.Where(n => !n.Owner.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase)).ToList() : src.ToList();

        var borders = FilterHeld(world.Nodes.Where(n =>
            !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
            adj.TryGetValue(n.Id, out var nbs) &&
            nbs.Any(nid => byId.TryGetValue(nid, out var nb) && nb.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
        ));

        if (borders.Count > 0) return borders;
        var fallback = FilterHeld(world.Nodes.Where(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)));
        return fallback.Count > 0
            ? fallback
            : world.Nodes.Where(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)).ToList();
    }

    public static List<NodeRuntimeState> GetInteriorEnemies(ScenarioDefinition sc, CampaignWorldState world)
    {
        var borderIds = GetBorderEnemies(sc, world).Select(n => n.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
        return world.Nodes
            .Where(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) && !borderIds.Contains(n.Id))
            .ToList();
    }

    public static List<NodeRuntimeState> GetSameFactionCascadeCandidates(ScenarioDefinition sc, CampaignWorldState world, NodeRuntimeState startNode, string targetFactionId)
    {
        var adj = BuildAdjacency(sc);
        var byId = world.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
        var defById = sc.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
        var startDef = defById[startNode.Id];

        var visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { startNode.Id };
        var queue = new Queue<NodeRuntimeState>();
        queue.Enqueue(startNode);
        var reachable = new List<NodeRuntimeState>();

        while (queue.Count > 0)
        {
            var cur = queue.Dequeue();
            if (!adj.TryGetValue(cur.Id, out var nbs)) continue;
            var sameNbs = nbs
                .Where(nid => !visited.Contains(nid) && byId.TryGetValue(nid, out var nb) && nb.Owner.Equals(targetFactionId, StringComparison.OrdinalIgnoreCase))
                .Select(nid => byId[nid])
                .OrderBy(nb => Dist(startDef, defById[nb.Id]))
                .ToList();
            foreach (var nb in sameNbs)
            {
                visited.Add(nb.Id);
                reachable.Add(nb);
                queue.Enqueue(nb);
            }
        }

        var remainingSame = world.Nodes
            .Where(n => n.Owner.Equals(targetFactionId, StringComparison.OrdinalIgnoreCase) && !visited.Contains(n.Id))
            .OrderBy(n => Dist(startDef, defById[n.Id]));
        reachable.AddRange(remainingSame);
        return reachable;
    }

    public static List<NodeRuntimeState> GetSelectableCandidates(ScenarioDefinition sc, CampaignWorldState world)
    {
        var border = GetBorderEnemies(sc, world);
        if (border.Count == 0) return new List<NodeRuntimeState>();

        // Sort so 1-city elimination targets & flashpoint surface cleanly, while keeping variety
        var enemyCounts = GetAliveEnemyFactionCounts(world);
        int? targetLimit = ParseNumericLimit(world.MissionLimit);
        int? remaining = targetLimit.HasValue ? Math.Max(0, targetLimit.Value - world.CompletedMissions) : null;

        string? protectedBossId = !string.IsNullOrWhiteSpace(sc.FinalBossFactionId)
            && !sc.FinalBossFactionId.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)
            ? sc.FinalBossFactionId
            : null;
        bool bossHasOtherRivals = protectedBossId != null
            && enemyCounts.GetValueOrDefault(protectedBossId) >= 1
            && enemyCounts.Any(kv => !kv.Key.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase) && kv.Value > 0);

        var pool = border.ToList();
        if (remaining == 1 && bossHasOtherRivals)
        {
            var nonBoss = pool.Where(n => !n.Owner.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase)).ToList();
            if (nonBoss.Count > 0) pool = nonBoss;
        }

        // Prioritize: (1) flashpoint/selected, (2) 1-city faction elimination, (3) faction diversity (so player gets choices across multiple enemies!)
        var ordered = new List<NodeRuntimeState>();
        var first = pool.FirstOrDefault(n => n.Id == world.SelectedNodeId || n.Flashpoint);
        if (first != null) ordered.Add(first);

        // Pick one representative per distinct alive enemy faction on the border first (crucial for branching choices!)
        foreach (var grp in pool.Where(n => !ordered.Any(o => o.Id == n.Id))
            .GroupBy(n => n.Owner, StringComparer.OrdinalIgnoreCase)
            .OrderBy(g => enemyCounts.GetValueOrDefault(g.Key, 99)))
        {
            ordered.Add(grp.First());
        }

        foreach (var n in pool)
        {
            if (!ordered.Any(o => o.Id == n.Id)) ordered.Add(n);
        }

        var deep = world.Nodes.FirstOrDefault(n => n.IsDeepStrike && !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
        int maxNormal = deep != null ? 3 : 4;
        var chosen = ordered.Take(maxNormal).ToList();
        if (deep != null && !chosen.Any(c => c.Id == deep.Id))
            chosen.Add(deep);

        return chosen;
    }

    public static string ClassifyMissionRole(ScenarioDefinition sc, CampaignWorldState world, NodeRuntimeState node)
    {
        if (node.IsDeepStrike) return "deep_strike";
        int? targetLimit = ParseNumericLimit(world.MissionLimit);
        int nextNum = targetLimit.HasValue ? world.CompletedMissions + 1 : (world.CompletedMissions % InfiniteSectorSize) + 1;
        int effLimit = targetLimit ?? InfiniteSectorSize;
        var enemyCounts = GetAliveEnemyFactionCounts(world);
        int defCount = enemyCounts.GetValueOrDefault(node.Owner);
        int totalEnemies = world.Nodes.Count(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));

        if (nextNum <= 1) return "warmup";
        if (totalEnemies <= 1 || nextNum >= effLimit) return "final_cleanup";
        if (defCount == 1) return "faction_elimination";
        if (nextNum == effLimit - 1) return "climax";
        return "normal";
    }

    /// <summary>
    /// The campaign year a mission plays in (T056): the year its offer was made in, else the year now. The one place
    /// that decides it for the briefing (who is active, the prompt's year); T060's scenario timeline goes in here.
    /// </summary>
    public static int? CampaignYearFor(ScenarioDefinition sc, CampaignWorldState world, MissionOffer? offer = null) =>
        offer?.HistoricalYear ?? GetCampaignYear(sc, world);

    public static int? GetCampaignYear(ScenarioDefinition sc, CampaignWorldState world)
    {
        if (!sc.Id.Equals("three_kingdoms", StringComparison.OrdinalIgnoreCase)) return null;
        int done = world.CompletedMissions;
        if (world.MissionLimit.Equals("infinite", StringComparison.OrdinalIgnoreCase))
            return 184 + (done % 18) * 3;
        int limit = Math.Max(1, ParseNumericLimit(world.MissionLimit) ?? 10);
        double p = Math.Min(1.0, (double)done / limit);
        (double P, int Y)[] anchors =
        {
            (0.00, 184), (0.18, 194), (0.36, 200), (0.52, 208),
            (0.68, 215), (0.80, 222), (0.92, 228), (1.00, 234)
        };
        for (int i = 0; i < anchors.Length - 1; i++)
        {
            if (p <= anchors[i + 1].P)
            {
                double ratio = anchors[i + 1].P > anchors[i].P ? (p - anchors[i].P) / (anchors[i + 1].P - anchors[i].P) : 0;
                return (int)Math.Round(anchors[i].Y + (anchors[i + 1].Y - anchors[i].Y) * ratio);
            }
        }
        return 234;
    }

    public static HistoricalBattleDef? MatchHistoricalBattle(ScenarioDefinition sc, NodeRuntimeState node, int? year, string playerFacId)
    {
        if (sc.HistoricalBattles.Count == 0 || !year.HasValue) return null;
        HistoricalBattleDef? best = null;
        int bestScore = -1;
        foreach (var ev in sc.HistoricalBattles)
        {
            if (!ev.NodeIds.Any(id => id.Equals(node.Id, StringComparison.OrdinalIgnoreCase))) continue;
            int minY = ev.YearRange.Count >= 1 ? ev.YearRange[0] : ev.Year - 4;
            int maxY = ev.YearRange.Count >= 2 ? ev.YearRange[1] : ev.Year + 4;
            if (year.Value < minY - 3 || year.Value > maxY + 4) continue;

            bool facMatchOwner = ev.Factions.Any(f => f.Equals(node.Owner, StringComparison.OrdinalIgnoreCase));
            bool facMatchPlayer = ev.Factions.Any(f => f.Equals(playerFacId, StringComparison.OrdinalIgnoreCase));
            if (!facMatchOwner && !facMatchPlayer) continue;

            int score = 10 - Math.Abs(year.Value - ev.Year);
            if (ev.NodeIds[0].Equals(node.Id, StringComparison.OrdinalIgnoreCase)) score += 6;
            if (facMatchOwner) score += 5;
            if (facMatchPlayer) score += 3;
            if (ev.AllianceMode != null) score += 4;
            if (score > bestScore)
            {
                bestScore = score;
                best = ev;
            }
        }
        return best;
    }

    public static void RebuildTerritoryMapBasic(ScenarioDefinition sc, CampaignWorldState world)
    {
        var defById = sc.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
        var regionCities = new Dictionary<string, List<NodeRuntimeState>>(StringComparer.OrdinalIgnoreCase);
        foreach (var n in world.Nodes)
        {
            string rid = defById.TryGetValue(n.Id, out var d) && !string.IsNullOrWhiteSpace(d.RegionId) ? d.RegionId : n.Id;
            if (!regionCities.TryGetValue(rid, out var list))
            {
                list = new List<NodeRuntimeState>();
                regionCities[rid] = list;
            }
            list.Add(n);
        }

        foreach (var kv in regionCities)
        {
            var grouped = kv.Value.GroupBy(c => c.Owner, StringComparer.OrdinalIgnoreCase)
                .OrderByDescending(g => g.Count())
                .ToList();
            if (grouped.Count > 1 && grouped[0].Count() == grouped[1].Count())
            {
                var nonPlayer = grouped.FirstOrDefault(g => !g.Key.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
                world.TerritoryMap[kv.Key] = nonPlayer?.Key ?? grouped[0].Key;
            }
            else
            {
                world.TerritoryMap[kv.Key] = grouped[0].Key;
            }
        }
    }

    // ========================================================================
    // Diplomacy & Active Effects Helpers
    // ========================================================================

    private static List<DiplomacyRelation> BuildInitialDiplomacy(ScenarioDefinition sc)
    {
        var list = new List<DiplomacyRelation>();
        foreach (var d in sc.DiplomacyDefaults)
        {
            if (IsNoDiplomacyFaction(sc, d.FactionA) || IsNoDiplomacyFaction(sc, d.FactionB))
                continue;
            var (a, b) = NormalizePair(d.FactionA, d.FactionB);
            list.Add(new DiplomacyRelation
            {
                FactionA = a,
                FactionB = b,
                Trust = Math.Clamp(d.Trust, -100, 100),
                Status = string.IsNullOrWhiteSpace(d.Status) ? TrustToStatus(d.Trust) : d.Status,
                LastNote = d.Note,
                UpdatedTurn = 0
            });
        }
        return list;
    }

    public static (string A, string B) NormalizePair(string f1, string f2) =>
        string.Compare(f1, f2, StringComparison.OrdinalIgnoreCase) <= 0 ? (f1, f2) : (f2, f1);

    public static DiplomacyRelation GetOrCreateRelation(CampaignWorldState world, string f1, string f2)
    {
        var (a, b) = NormalizePair(f1, f2);
        var rel = world.Diplomacy.FirstOrDefault(r =>
            r.FactionA.Equals(a, StringComparison.OrdinalIgnoreCase) &&
            r.FactionB.Equals(b, StringComparison.OrdinalIgnoreCase));
        if (rel == null)
        {
            rel = new DiplomacyRelation { FactionA = a, FactionB = b, Trust = -25, Status = "Tense", LastNote = "전선 접촉 시작" };
            world.Diplomacy.Add(rel);
        }
        return rel;
    }

    public static void AdjustDiplomacy(ScenarioDefinition sc, CampaignWorldState world, string f1, string f2, int delta, string note, bool markBetrayed = false)
    {
        if (string.IsNullOrWhiteSpace(f1) || string.IsNullOrWhiteSpace(f2) || f1.Equals(f2, StringComparison.OrdinalIgnoreCase))
            return;
        if (IsNoDiplomacyFaction(sc, f1) || IsNoDiplomacyFaction(sc, f2))
            return;
        var rel = GetOrCreateRelation(world, f1, f2);
        rel.Trust = Math.Clamp(rel.Trust + delta, -100, 100);
        rel.Status = markBetrayed ? "Betrayed" : TrustToStatus(rel.Trust);
        rel.LastNote = note;
        rel.UpdatedTurn = world.TurnNumber;
    }

    public static string TrustToStatus(int trust) => trust switch
    {
        >= 45 => "Allied",
        >= 15 => "Friendly",
        >= -15 => "Neutral",
        >= -45 => "Tense",
        _ => "Hostile"
    };

    public static (uint BonusOre, uint BonusGas, bool ExtraRescue) AggregateActiveEffectBonuses(CampaignWorldState world)
    {
        int ore = 0, gas = 0;
        bool rescue = false;
        foreach (var e in world.ActiveEffects)
        {
            ore += Math.Max(0, e.BonusStartOre);
            gas += Math.Max(0, e.BonusStartGas);
            if (e.ExtraRescueSquad) rescue = true;
        }
        return ((uint)Math.Min(ore, 1000), (uint)Math.Min(gas, 500), rescue);
    }

    // ========================================================================
    // Victory Resolution (Territory + Choices + Diplomacy + AI Wars + Chronicle)
    // ========================================================================

    public sealed class VictoryResolutionResult
    {
        public bool EndingReached { get; set; }
        public bool SectorCleared { get; set; }
        public List<string> CapturedNodeIds { get; set; } = new();
        public List<string> CapturedNodeNames { get; set; } = new();
        public string? EliminatedFactionId { get; set; }
        public string? EliminatedFactionName { get; set; }
        public string? EliminatedFactionRace { get; set; }
        public List<string> AiWarEvents { get; set; } = new();
        public List<string> WorldEvents { get; set; } = new();
        public string TerritoryEventType { get; set; } = "expansion";
        public string? NextSelectedNodeId { get; set; }
        public string? MajorEventTitle { get; set; }
        public string? MajorEventTheme { get; set; }
        public string Message { get; set; } = "";
    }

    public static VictoryResolutionResult ResolveVictory(
        string workspaceRoot,
        ScenarioDefinition sc,
        CampaignWorldState world,
        string durationFormatted,
        double apm,
        int enemyOrders,
        string? replayPrioritizedEnemyFactionId = null,
        Random? rng = null,
        string userId = LocalFileCampaignStore.DefaultLocalUserId)
    {
        rng ??= Random.Shared;
        var res = new VictoryResolutionResult();
        var choices = LoadChoices(workspaceRoot, sc.Id, userId);
        var chronicle = LoadChronicle(workspaceRoot, sc.Id, userId);
        var defById = sc.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);

        // Decrement existing temporary effects first
        foreach (var eff in world.ActiveEffects)
        {
            if (eff.RemainingTurns > 0) eff.RemainingTurns--;
        }
        world.ActiveEffects.RemoveAll(e => e.RemainingTurns == 0);

        world.CompletedMissions++;
        world.TurnNumber++;

        bool isInfinite = world.MissionLimit.Equals("infinite", StringComparison.OrdinalIgnoreCase);
        int? numLimit = isInfinite ? null : ParseNumericLimit(world.MissionLimit);
        int effLimit = numLimit ?? InfiniteSectorSize;
        int completedInSector = isInfinite
            ? (world.CompletedMissions % InfiniteSectorSize == 0 ? InfiniteSectorSize : world.CompletedMissions % InfiniteSectorSize)
            : world.CompletedMissions;

        bool isEnding = !isInfinite && numLimit.HasValue && world.CompletedMissions >= numLimit.Value;
        bool sectorJustCleared = isInfinite && world.CompletedMissions > 0 && (world.CompletedMissions % InfiniteSectorSize == 0);
        res.EndingReached = isEnding;
        res.SectorCleared = sectorJustCleared;

        // Locate fought node
        string? foughtNodeId = world.CurrentMission?.NodeId ?? world.SelectedNodeId;
        var fp = world.Nodes.FirstOrDefault(n => n.Id.Equals(foughtNodeId, StringComparison.OrdinalIgnoreCase) && !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
            ?? world.Nodes.FirstOrDefault(n => n.Flashpoint && !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
            ?? GetBorderEnemies(sc, world).FirstOrDefault();

        // 1. Apply Player Choice & Diplomacy Consequences BEFORE mutating territory
        ApplyPlayerChoiceConsequences(sc, world, choices, fp, replayPrioritizedEnemyFactionId);

        if (isEnding)
        {
            foreach (var n in world.Nodes)
            {
                n.Owner = world.PlayerFactionId;
                n.Flashpoint = false;
                n.LossReason = null;
                n.IsDeepStrike = false;
                n.DeepStrikeKind = null;
            }
            foreach (var k in world.TerritoryMap.Keys.ToList())
                world.TerritoryMap[k] = world.PlayerFactionId;
            world.EndingReached = true;
            world.CampaignPhase = "ending";
            world.SelectedNodeId = null;
            res.Message = "전 지역을 통일했습니다!";
            AppendChronicleTurn(sc, world, chronicle, fp, durationFormatted, apm, enemyOrders, res);
            // The account's own files (before T048 these went to the default local user's).
            SaveWorldState(workspaceRoot, world, userId);
            SaveChoices(workspaceRoot, choices, userId);
            SaveChronicle(workspaceRoot, chronicle, userId);
            return res;
        }

        if (sectorJustCleared)
        {
            int clearedSector = world.CompletedMissions / InfiniteSectorSize;
            string prevContLabel = !string.IsNullOrWhiteSpace(world.CurrentContinentName)
                ? $"{world.CurrentPlanetName} — {world.CurrentContinentName}"
                : $"전장 #{clearedSector}";
            world.CurrentContinentIndex++;
            var (nextPlanet, nextCont) = ResolvePlanetContinentByIndex(sc, world.CurrentContinentIndex);
            world.CurrentPlanetName = nextPlanet;
            world.CurrentContinentName = nextCont;
            string nextContLabel = !string.IsNullOrWhiteSpace(nextCont)
                ? $"{nextPlanet} — {nextCont}"
                : $"전장 #{clearedSector + 1}";

            // The next continent's own map (T048): its cities, routes and regions at their starting owners, while the
            // hero, diplomacy, choices and chronicle go on. Without a usable file, the scenario.json map again.
            var baseSc = LoadScenario(workspaceRoot, sc.Id) ?? sc;
            var nextSc = ScenarioForContinent(workspaceRoot, baseSc, world.CurrentContinentIndex);
            world.Nodes = StartingNodes(nextSc);
            world.TerritoryMap = new Dictionary<string, string>(nextSc.TerritoryMap, StringComparer.OrdinalIgnoreCase);
            world.TriggeredEvents.Clear();
            world.ArrivalGrace.Clear();
            RebuildTerritoryMapBasic(nextSc, world);
            // The first battle: an enemy city on the player's border (continents 1~57 name no flashpoint).
            var nextBorder = GetBorderEnemies(nextSc, world);
            var nextFirst = nextBorder.FirstOrDefault();
            if (nextFirst != null)
            {
                foreach (var n in world.Nodes) n.Flashpoint = n.Id == nextFirst.Id;
                world.SelectedNodeId = nextFirst.Id;
                res.NextSelectedNodeId = nextFirst.Id;
            }
            world.CampaignPhase = "needs_next_mission";
            res.WorldEvents.Add($"{prevContLabel} 정복 완료 — 다음 원정지 [{nextContLabel}] 상륙 개시!");
            res.Message = $"{prevContLabel}을(를) 완전히 정복했습니다! 이제 다음 대륙 [{nextContLabel}] 정복 원정을 개시합니다.".Replace("을(를)", "을");
            AppendChronicleTurn(sc, world, chronicle, fp, durationFormatted, apm, enemyOrders, res);
            SaveWorldState(workspaceRoot, world, userId);
            SaveChoices(workspaceRoot, choices, userId);
            SaveChronicle(workspaceRoot, chronicle, userId);
            return res;
        }

        // 2. Normal Turn Territory Resolution (Strict Monochromatic Graph Cascade)
        if (fp != null)
        {
            string defendingFactionId = fp.Owner;
            bool wasDeepStrike = fp.IsDeepStrike;
            bool wasAllyRescue = string.Equals(world.CurrentMission?.MissionType, "ally_rescue_defense", StringComparison.OrdinalIgnoreCase);

            foreach (var n in world.Nodes)
            {
                n.IsDeepStrike = false;
                n.DeepStrikeKind = null;
            }

            int remainingMissions = Math.Max(0, effLimit - completedInSector);
            int totalEnemiesBefore = world.Nodes.Count(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
            int defEnemiesBefore = world.Nodes.Count(n => n.Owner.Equals(defendingFactionId, StringComparison.OrdinalIgnoreCase));

            string? protectedBossId = !string.IsNullOrWhiteSpace(sc.FinalBossFactionId)
                && !sc.FinalBossFactionId.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)
                ? sc.FinalBossFactionId
                : null;
            bool otherNonBossAliveBefore = protectedBossId != null && world.Nodes.Any(n =>
                !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
                !n.Owner.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase));

            bool isHeldFinalBossCity = protectedBossId != null
                && defendingFactionId.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase)
                && defEnemiesBefore <= 1
                && otherNonBossAliveBefore;

            bool canCapturePrimary = totalEnemiesBefore > 1 && !isHeldFinalBossCity;
            bool primaryCaptured = false;

            // In ally_rescue_defense, rescuing an ally's city keeps it in the ally's hands and counter-captures an adjacent aggressor city!
            if (wasAllyRescue && !string.IsNullOrWhiteSpace(world.CurrentMission?.DiplomacyTargetFactionId))
            {
                string rescuedFacId = world.CurrentMission.DiplomacyTargetFactionId!;
                if (fp.Owner.Equals(rescuedFacId, StringComparison.OrdinalIgnoreCase))
                {
                    fp.LossReason = null;
                    res.WorldEvents.Add($"{GetFaction(sc, rescuedFacId).Name}의 {defById[fp.Id].Name} 거점을 성공적으로 구원했습니다!");
                    var adj = BuildAdjacency(sc);
                    var aggressorNode = world.Nodes.FirstOrDefault(n =>
                        adj[fp.Id].Contains(n.Id) &&
                        !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
                        !n.Owner.Equals(rescuedFacId, StringComparison.OrdinalIgnoreCase))
                        ?? world.Nodes.FirstOrDefault(n =>
                            !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
                            !n.Owner.Equals(rescuedFacId, StringComparison.OrdinalIgnoreCase));

                    if (aggressorNode != null && canCapturePrimary)
                    {
                        string aggFacId = aggressorNode.Owner;
                        int aggCount = world.Nodes.Count(x => x.Owner.Equals(aggFacId, StringComparison.OrdinalIgnoreCase));
                        bool aggIsHeldBoss = protectedBossId != null
                            && aggFacId.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase)
                            && aggCount <= 1;
                        if (!aggIsHeldBoss)
                        {
                            aggressorNode.Owner = world.PlayerFactionId;
                            aggressorNode.LossReason = null;
                            res.CapturedNodeIds.Add(aggressorNode.Id);
                            res.CapturedNodeNames.Add(defById[aggressorNode.Id].Name);
                            // Re-target cascade strictly to the aggressor faction, NEVER the rescued ally!
                            fp = aggressorNode;
                            defendingFactionId = aggFacId;
                            defEnemiesBefore = aggCount;
                            primaryCaptured = true;
                        }
                    }
                }
                else if (canCapturePrimary)
                {
                    fp.Owner = world.PlayerFactionId;
                    fp.LossReason = null;
                    res.CapturedNodeIds.Add(fp.Id);
                    res.CapturedNodeNames.Add(defById[fp.Id].Name);
                    primaryCaptured = true;
                }
            }
            else if (wasDeepStrike)
            {
                if (canCapturePrimary && rng.NextDouble() < 0.35)
                {
                    fp.Owner = world.PlayerFactionId;
                    fp.LossReason = null;
                    res.CapturedNodeIds.Add(fp.Id);
                    res.CapturedNodeNames.Add(defById[fp.Id].Name);
                    primaryCaptured = true;
                }
            }
            else if (canCapturePrimary)
            {
                fp.Owner = world.PlayerFactionId;
                fp.LossReason = null;
                res.CapturedNodeIds.Add(fp.Id);
                res.CapturedNodeNames.Add(defById[fp.Id].Name);
                primaryCaptured = true;
            }
            fp.Flashpoint = false;

            int defRemainingAfterPrimary = world.Nodes.Count(n => n.Owner.Equals(defendingFactionId, StringComparison.OrdinalIgnoreCase));
            if (primaryCaptured && defEnemiesBefore > 0 && defRemainingAfterPrimary == 0)
            {
                var elimFac = GetFaction(sc, defendingFactionId);
                res.EliminatedFactionId = defendingFactionId;
                res.EliminatedFactionName = elimFac.Name;
                res.EliminatedFactionRace = elimFac.Race;
            }

            // Monochromatic Same-Faction Cascade
            if (primaryCaptured && remainingMissions >= 1)
            {
                int totalEnemiesNow = world.Nodes.Count(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
                int minEnemiesToPreserve = Math.Max(1, Math.Min(totalEnemiesNow, remainingMissions));
                int maxSafeExtra = Math.Max(0, totalEnemiesNow - minEnemiesToPreserve);

                if (maxSafeExtra > 0)
                {
                    var sameFactionPool = GetSameFactionCascadeCandidates(sc, world, fp, defendingFactionId);
                    bool isPenultimate = remainingMissions == 1;
                    double p = effLimit <= 2 ? 1.0 : Math.Clamp((double)(completedInSector - 1) / Math.Max(1, effLimit - 2), 0.0, 1.0);
                    var aliveFactionsNow = GetAliveEnemyFactionCounts(world);

                    int desiredExtra = isPenultimate
                        ? maxSafeExtra
                        : (completedInSector <= 1 || p < 0.30)
                            ? 0
                            : p < 0.62
                                ? Math.Max(0, (int)Math.Round(maxSafeExtra * 0.32))
                                : Math.Max(1, (int)Math.Round(maxSafeExtra * 0.55));

                    int toFlip = Math.Min(desiredExtra, Math.Min(maxSafeExtra, sameFactionPool.Count));

                    if (world.ArrivalGrace.ContainsKey(defendingFactionId) && !isPenultimate && effLimit > 5 && remainingMissions >= 2)
                    {
                        if (sameFactionPool.Count >= 1) toFlip = 0;
                        world.ArrivalGrace.Remove(defendingFactionId);
                    }

                    bool otherNonBossAliveNow = protectedBossId != null && world.Nodes.Any(n =>
                        !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
                        !n.Owner.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase));

                    if (protectedBossId != null && defendingFactionId.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase)
                        && (otherNonBossAliveNow || remainingMissions >= 1) && sameFactionPool.Count >= 1 && toFlip >= sameFactionPool.Count)
                    {
                        toFlip = sameFactionPool.Count - 1;
                    }

                    if (!isPenultimate && remainingMissions >= 2 && sameFactionPool.Count >= 1 && toFlip >= sameFactionPool.Count)
                        toFlip = sameFactionPool.Count - 1;

                    if (isPenultimate && aliveFactionsNow.Count <= 1 && sameFactionPool.Count >= 1 && toFlip >= sameFactionPool.Count)
                        toFlip = sameFactionPool.Count - 1;

                    for (int i = 0; i < toFlip; i++)
                    {
                        var c = sameFactionPool[i];
                        c.Owner = world.PlayerFactionId;
                        c.Flashpoint = false;
                        c.LossReason = null;
                        res.CapturedNodeIds.Add(c.Id);
                        res.CapturedNodeNames.Add(defById[c.Id].Name);
                    }

                    if (res.EliminatedFactionId == null && world.Nodes.Count(n => n.Owner.Equals(defendingFactionId, StringComparison.OrdinalIgnoreCase)) == 0)
                    {
                        var elimFac = GetFaction(sc, defendingFactionId);
                        res.EliminatedFactionId = defendingFactionId;
                        res.EliminatedFactionName = elimFac.Name;
                        res.EliminatedFactionRace = elimFac.Race;
                    }
                }
            }

            // 3. Rare Counterattack / Rebellion (~5% total, disabled in final 2 turns)
            bool allowRandomEvents = isInfinite || remainingMissions >= 3;
            if (allowRandomEvents)
            {
                double roll = rng.NextDouble();
                string evType = roll < 0.03 ? "counterattack" : roll < 0.05 ? "rebellion" : "expansion";
                res.TerritoryEventType = evType;
                if (evType is "counterattack" or "rebellion")
                {
                    var adj = BuildAdjacency(sc);
                    var byId = world.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
                    var playerBorders = world.Nodes.Where(n =>
                        n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
                        !res.CapturedNodeIds.Contains(n.Id) &&
                        adj[n.Id].Any(nid => !byId[nid].Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))).ToList();
                    int playerTotal = world.Nodes.Count(n => n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
                    if (playerBorders.Count > 0 && playerTotal > 2)
                    {
                        var lost = playerBorders[rng.Next(playerBorders.Count)];
                        var adjEnemyFacs = adj[lost.Id]
                            .Select(nid => byId[nid].Owner)
                            .Where(o => !o.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
                            .Distinct(StringComparer.OrdinalIgnoreCase)
                            .ToList();
                        if (adjEnemyFacs.Count > 0)
                        {
                            string rivalId = adjEnemyFacs[rng.Next(adjEnemyFacs.Count)];
                            var rivalFac = GetFaction(sc, rivalId);
                            bool isSameRace = rivalFac.Race.Equals(world.PlayerRace, StringComparison.OrdinalIgnoreCase);
                            lost.Owner = rivalId;
                            lost.LossReason = isSameRace
                                ? $"{rivalFac.Name}의 반란이 일어나 상실했습니다. 다시 제압해야 합니다."
                                : $"{rivalFac.Name}의 기습으로 탈환당했습니다. 다시 확보해야 합니다.";
                            res.WorldEvents.Add($"{defById[lost.Id].Name}: {lost.LossReason}");
                        }
                    }
                }
            }

            // 4. Independent AI-vs-AI Border War (~20% chance when >= 2 rival factions alive, recorded in war_chronicle!)
            if (allowRandomEvents && rng.NextDouble() < 0.20)
            {
                var adj = BuildAdjacency(sc);
                var byId = world.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
                var rivalEdges = new List<(NodeRuntimeState U, NodeRuntimeState V)>();
                var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var u in world.Nodes)
                {
                    if (u.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)) continue;
                    foreach (var vid in adj[u.Id])
                    {
                        var v = byId[vid];
                        if (v.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) || v.Owner.Equals(u.Owner, StringComparison.OrdinalIgnoreCase))
                            continue;
                        string key = string.Compare(u.Id, v.Id, StringComparison.OrdinalIgnoreCase) < 0 ? $"{u.Id}|{v.Id}" : $"{v.Id}|{u.Id}";
                        if (seen.Add(key)) rivalEdges.Add((u, v));
                    }
                }

                if (rivalEdges.Count > 0)
                {
                    var (u, v) = rivalEdges[rng.Next(rivalEdges.Count)];
                    // Stronger faction slightly favored to press weaker rival
                    int uCnt = world.Nodes.Count(x => x.Owner.Equals(u.Owner, StringComparison.OrdinalIgnoreCase));
                    int vCnt = world.Nodes.Count(x => x.Owner.Equals(v.Owner, StringComparison.OrdinalIgnoreCase));
                    var (winner, loser) = (uCnt >= vCnt && rng.NextDouble() < 0.65) ? (u, v) : (v, u);

                    // Do not eliminate a 1-city rival or protected boss offscreen
                    int loserCount = world.Nodes.Count(x => x.Owner.Equals(loser.Owner, StringComparison.OrdinalIgnoreCase));
                    bool loserProtected = (protectedBossId != null && loser.Owner.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase) && loserCount <= 2)
                                          || world.ArrivalGrace.ContainsKey(loser.Owner);

                    if (loserCount > 1 && !loserProtected)
                    {
                        var winFac = GetFaction(sc, winner.Owner);
                        var loseFac = GetFaction(sc, loser.Owner);
                        string nodeTitle = defById[loser.Id].Name;
                        loser.Owner = winner.Owner;
                        loser.LossReason = $"최근 {AiMissionDirector.KoJosa(winFac.Name, "이/가")} {loseFac.Name}에게서 점령했습니다.";
                        string aiLog = $"{AiMissionDirector.KoJosa(winFac.Name, "이/가")} {loseFac.Name}의 {AiMissionDirector.KoJosa(nodeTitle, "을/를")} 침공해 점령했습니다.";
                        res.AiWarEvents.Add(aiLog);
                        AdjustDiplomacy(sc, world, winner.Owner, loseFac.Id, -12, $"{nodeTitle} 침공 교전");
                    }
                }
            }

            // 5. Historical Timeline Events (Absorptions & Arrivals like Protoss 1/3 Arrival)
            if (sc.HistoricalEvents.Count > 0 && effLimit > 0)
            {
                double prog = (double)completedInSector / effLimit;
                foreach (var ev in sc.HistoricalEvents)
                {
                    if (world.TriggeredEvents.Contains(ev.Id)) continue;
                    if (prog < ev.MinProgress) continue;

                    world.TriggeredEvents.Add(ev.Id);
                    bool changed = false;
                    foreach (var abs in ev.Absorptions)
                    {
                        if (abs.From.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)) continue;
                        foreach (var n in world.Nodes)
                        {
                            if (n.Owner.Equals(abs.From, StringComparison.OrdinalIgnoreCase))
                            {
                                n.Owner = abs.To;
                                changed = true;
                            }
                        }
                    }
                    foreach (var arr in ev.Arrivals)
                    {
                        if (string.IsNullOrWhiteSpace(arr.FactionId) || arr.FactionId.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
                            continue;
                        if (world.Nodes.Any(n => n.Owner.Equals(arr.FactionId, StringComparison.OrdinalIgnoreCase)))
                            continue;

                        int maxSpawn = Math.Max(1, arr.Count);
                        var spawned = new List<string>();
                        foreach (var prefId in arr.PreferredNodes)
                        {
                            if (spawned.Count >= maxSpawn) break;
                            var cand = world.Nodes.FirstOrDefault(n => n.Id.Equals(prefId, StringComparison.OrdinalIgnoreCase) && !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
                            if (cand != null)
                            {
                                cand.Owner = arr.FactionId;
                                cand.LossReason = null;
                                spawned.Add(cand.Id);
                            }
                        }
                        if (spawned.Count < maxSpawn)
                        {
                            foreach (var cand in world.Nodes.Where(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) && !spawned.Contains(n.Id)))
                            {
                                if (spawned.Count >= maxSpawn) break;
                                cand.Owner = arr.FactionId;
                                cand.LossReason = null;
                                spawned.Add(cand.Id);
                            }
                        }
                        if (spawned.Count > 0)
                        {
                            world.ArrivalGrace[arr.FactionId] = Math.Max(1, world.CompletedMissions);
                            changed = true;
                            res.MajorEventTitle = ev.Title;
                            res.MajorEventTheme = GetFaction(sc, arr.FactionId).Race.ToLowerInvariant();
                        }
                    }

                    if (changed)
                    {
                        string evMsg = ev.Year.HasValue ? $"[{ev.Year.Value}년] {ev.Title}" : $"⚡ {ev.Title}";
                        res.WorldEvents.Add(evMsg);
                    }
                }
            }

            // 6. Optional Deep-Strike Opportunity (~8% chance on interior enemy nodes)
            if (allowRandomEvents)
            {
                var interior = GetInteriorEnemies(sc, world);
                if (interior.Count > 0 && rng.NextDouble() < 0.08)
                {
                    var target = interior[rng.Next(interior.Count)];
                    target.IsDeepStrike = true;
                    target.DeepStrikeKind = rng.NextDouble() < 0.5 ? "특수 침투 · 암살/파괴" : "공수부대 · 상륙작전";
                }
            }
        }

        RebuildTerritoryMapBasic(sc, world);

        // Pick next default flashpoint
        var nextCandidates = GetSelectableCandidates(sc, world);
        var nextFp = nextCandidates.FirstOrDefault();
        foreach (var n in world.Nodes) n.Flashpoint = nextFp != null && n.Id == nextFp.Id;
        world.SelectedNodeId = nextFp?.Id;
        res.NextSelectedNodeId = nextFp?.Id;
        world.LastTerritoryEvent = res.TerritoryEventType;
        world.CampaignPhase = "needs_next_mission";

        AppendChronicleTurn(sc, world, chronicle, fp, durationFormatted, apm, enemyOrders, res);

        res.Message = res.WorldEvents.Count > 0
            ? $"{string.Join("\n", res.WorldEvents)}\n전장 상황이 업데이트되었습니다. 지도에 표시된 전장 중 다음 전장을 선택한 뒤 '다음 미션 생성' 버튼을 눌러주세요."
            : "전장 상황이 업데이트되었습니다. 지도에 표시된 전장 중 다음 전장을 선택한 뒤 '다음 미션 생성' 버튼을 눌러주세요.";

        SaveWorldState(workspaceRoot, world, userId);
        SaveChoices(workspaceRoot, choices, userId);
        SaveChronicle(workspaceRoot, chronicle, userId);
        return res;
    }

    private static void ApplyPlayerChoiceConsequences(
        ScenarioDefinition sc,
        CampaignWorldState world,
        PlayerChoiceLedger choices,
        NodeRuntimeState? foughtNode,
        string? replayPrioritizedEnemyFactionId)
    {
        var cm = world.CurrentMission;
        if (cm == null) return;

        var defNode = foughtNode != null ? sc.Nodes.FirstOrDefault(n => n.Id == foughtNode.Id) : null;
        string nodeName = defNode?.Name ?? cm.NodeName;
        var tags = new List<string>();
        if (!string.IsNullOrWhiteSpace(cm.ChoiceTag)) tags.Add(cm.ChoiceTag!);

        string dipSummary = "";
        string effSummary = "";
        string? rejectedAlt = null;

        // Check if an ally_rescue_defense offer was available this turn and the player skipped it!
        var skippedRescue = world.CurrentTurnPlan?.MissionOffers
            .FirstOrDefault(o =>
                o.MissionType.Equals("ally_rescue_defense", StringComparison.OrdinalIgnoreCase) &&
                !o.NodeId.Equals(cm.NodeId, StringComparison.OrdinalIgnoreCase));

        if (skippedRescue != null && !string.IsNullOrWhiteSpace(skippedRescue.DiplomacyTargetFactionId))
        {
            string abandonedId = skippedRescue.DiplomacyTargetFactionId!;
            string abandonedName = GetFaction(sc, abandonedId).Name;
            tags.Add("ABANDONED_ALLY");
            AdjustDiplomacy(sc, world, world.PlayerFactionId, abandonedId, -28, $"{world.TurnNumber}턴에 {skippedRescue.NodeName} 구원 요청을 외면함");
            rejectedAlt = $"{skippedRescue.NodeName} ({abandonedName} 구원전) 포기";
            dipSummary = $"{abandonedName} 신뢰도 -28 (구원 외면)";
        }

        // Apply direct diplomacy impact from the chosen offer (skip if either faction is noDiplomacy)
        if (!string.IsNullOrWhiteSpace(cm.DiplomacyTargetFactionId) && cm.DiplomacyDelta != 0
            && !IsNoDiplomacyFaction(sc, world.PlayerFactionId)
            && !IsNoDiplomacyFaction(sc, cm.DiplomacyTargetFactionId))
        {
            string targetId = cm.DiplomacyTargetFactionId!;
            string targetName = GetFaction(sc, targetId).Name;
            bool isBetray = cm.ChoiceTag?.Contains("BETRAY", StringComparison.OrdinalIgnoreCase) == true;
            string note = cm.MissionType == "ally_rescue_defense"
                ? $"{world.TurnNumber}턴 {nodeName}에서 동맹을 구원함"
                : isBetray
                    ? $"{world.TurnNumber}턴 {nodeName}에서 동맹 세력을 배신하고 공격함"
                    : $"{world.TurnNumber}턴 {nodeName} 교전 결과";
            AdjustDiplomacy(sc, world, world.PlayerFactionId, targetId, cm.DiplomacyDelta, note, markBetrayed: isBetray);
            string sign = cm.DiplomacyDelta > 0 ? "+" : "";
            string part = $"{targetName} 신뢰도 {sign}{cm.DiplomacyDelta}";
            dipSummary = string.IsNullOrWhiteSpace(dipSummary) ? part : $"{dipSummary} / {part}";
        }

        // Handle 3-way replay focus detection
        if (cm.MissionType.Equals("three_way_choice", StringComparison.OrdinalIgnoreCase)
            && !string.IsNullOrWhiteSpace(replayPrioritizedEnemyFactionId)
            && !IsNoDiplomacyFaction(sc, world.PlayerFactionId))
        {
            string crushedName = GetFaction(sc, replayPrioritizedEnemyFactionId).Name;
            tags.Add($"FOCUSED_{replayPrioritizedEnemyFactionId.ToUpperInvariant()}");
            AdjustDiplomacy(sc, world, world.PlayerFactionId, replayPrioritizedEnemyFactionId, -20, $"{nodeName} 3파전에서 집중 격파당함");
            var otherEnemy = cm.SlotFactionIds.Values.FirstOrDefault(fid =>
                !fid.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
                !fid.Equals(replayPrioritizedEnemyFactionId, StringComparison.OrdinalIgnoreCase));
            if (!string.IsNullOrWhiteSpace(otherEnemy) && !IsNoDiplomacyFaction(sc, otherEnemy))
            {
                string sparedName = GetFaction(sc, otherEnemy).Name;
                AdjustDiplomacy(sc, world, world.PlayerFactionId, otherEnemy, +12, $"{nodeName} 3파전에서 직접 충돌을 피함");
                dipSummary = $"{crushedName} 집중 격파 / {sparedName} 경계 완화";
            }
        }

        // Apply strategic active effects!
        if (cm.MissionType.Equals("resource_quota", StringComparison.OrdinalIgnoreCase) ||
            (defNode != null && defNode.StrategicTags.Contains("resource")))
        {
            tags.Add("SEIZED_RESOURCE_HUB");
            world.ActiveEffects.Add(new ActiveCampaignEffect
            {
                Id = $"res_{cm.NodeId}_{world.TurnNumber}",
                Label = $"{nodeName} 자원 보급선",
                Description = $"{nodeName} 자원 거점 확보 효과: 다음 2턴간 미네랄 +250, 가스 +120 추가 지급",
                BonusStartOre = 250,
                BonusStartGas = 120,
                RemainingTurns = 2,
                CreatedTurn = world.TurnNumber
            });
            effSummary = "다음 2턴 시작 자원 +250/+120";
        }
        else if (cm.MissionType.Equals("ally_rescue_defense", StringComparison.OrdinalIgnoreCase))
        {
            tags.Add("RESCUED_ALLY");
            world.ActiveEffects.Add(new ActiveCampaignEffect
            {
                Id = $"ally_sup_{world.TurnNumber}",
                Label = "동맹 지원 부대 합류",
                Description = $"{nodeName} 구원의 보답으로 다음 2턴간 아군 증원 부대와 보급 자원(+150)이 지원됩니다.",
                BonusStartOre = 150,
                BonusStartGas = 75,
                ExtraRescueSquad = true,
                RemainingTurns = 2,
                CreatedTurn = world.TurnNumber
            });
            effSummary = "다음 2턴 동맹 증원 부대 + 자원 지원";
        }
        else if (cm.MissionType.Equals("timed_raid", StringComparison.OrdinalIgnoreCase) ||
                 cm.MissionType.Equals("assassination", StringComparison.OrdinalIgnoreCase))
        {
            tags.Add("STRATEGIC_DECAPITATION");
            world.ActiveEffects.Add(new ActiveCampaignEffect
            {
                Id = $"raid_spoils_{world.TurnNumber}",
                Label = $"{nodeName} 기습 전리품",
                Description = $"신속 기습 성공으로 적 보급고를 노획했습니다. 다음 턴 시작 미네랄 +200 지급.",
                BonusStartOre = 200,
                BonusStartGas = 100,
                RemainingTurns = 1,
                CreatedTurn = world.TurnNumber
            });
            effSummary = "다음 1턴 노획 자원 +200/+100";
        }

        if (tags.Count > 0 || !string.IsNullOrWhiteSpace(dipSummary) || !string.IsNullOrWhiteSpace(effSummary))
        {
            choices.Choices.Add(new PlayerChoiceRecord
            {
                Turn = world.TurnNumber,
                MissionId = cm.Id,
                ChosenNodeId = cm.NodeId,
                ChosenNodeName = nodeName,
                MissionType = cm.MissionType,
                Tags = tags.Distinct(StringComparer.OrdinalIgnoreCase).ToList(),
                Summary = $"{nodeName}에서 '{GetMissionTypeLabelKo(cm.MissionType)}' 작전을 선택해 승리했습니다.",
                RejectedAlternative = rejectedAlt,
                DiplomacyEffect = dipSummary,
                StrategicEffect = effSummary,
                TimestampUtc = DateTime.UtcNow.ToString("o")
            });
        }
    }

    public static string FormatInGameDate(ScenarioDefinition sc, CampaignWorldState world, int turnIndex, int dayOffset = 0)
    {
        int t = Math.Max(0, turnIndex);
        if (sc.Id.Equals("three_kingdoms", StringComparison.OrdinalIgnoreCase))
        {
            int yr = GetCampaignYear(sc, world) ?? (184 + t * 2);
            int seed = Math.Abs(t * 73 + dayOffset * 17 + 11);
            int month = 1 + (seed % 12);
            int day = 1 + ((seed / 3 + t * 5 + Math.Abs(dayOffset)) % 28);
            return $"서기 {yr}년 {month}월 {day}일";
        }
        if (sc.Id.Equals("earth_invasion", StringComparison.OrdinalIgnoreCase))
        {
            var dt = new DateTime(2050, 3, 14).AddDays(t * 17 + dayOffset);
            return $"서기 {dt.Year}년 {dt.Month}월 {dt.Day}일";
        }
        if (sc.Id.Equals("valkarion_sector", StringComparison.OrdinalIgnoreCase))
        {
            var dt = new DateTime(2542, 7, 19).AddDays(t * 21 + dayOffset);
            return $"성력 {dt.Year}년 {dt.Month}월 {dt.Day}일";
        }
        var tarosDt = new DateTime(2514, 4, 8).AddDays(t * 14 + dayOffset);
        return $"성력 {tarosDt.Year}년 {tarosDt.Month}월 {tarosDt.Day}일";
    }

    private static List<ChronicleFactionActivity> BuildOtherFactionActivities(
        ScenarioDefinition sc,
        CampaignWorldState world,
        int concludedTurn,
        VictoryResolutionResult res)
    {
        var list = new List<ChronicleFactionActivity>();
        var defById = sc.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);

        // 1. Include actual AI-vs-AI war flips with dedicated in-game dates
        int offset = -4;
        foreach (var ev in res.AiWarEvents)
        {
            list.Add(new ChronicleFactionActivity
            {
                Date = FormatInGameDate(sc, world, concludedTurn, offset),
                FactionName = "타 세력 동향",
                Summary = ev
            });
            offset += 2;
        }

        // 2. If no AI-vs-AI capture occurred this turn, still record major strategic activity for other alive factions
        if (list.Count == 0)
        {
            var otherAliveFactions = sc.Factions
                .Where(f => !f.Minor && !f.Id.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
                .Where(f => world.Nodes.Any(n => n.Owner.Equals(f.Id, StringComparison.OrdinalIgnoreCase)))
                .ToList();

            int actOffset = -3;
            foreach (var fac in otherAliveFactions.Take(2))
            {
                var facNodes = world.Nodes.Where(n => n.Owner.Equals(fac.Id, StringComparison.OrdinalIgnoreCase)).ToList();
                var anchorRt = facNodes[Math.Abs(concludedTurn * 7 + fac.Id.GetHashCode()) % facNodes.Count];
                string anchorName = defById.TryGetValue(anchorRt.Id, out var d) ? d.Name : anchorRt.Id;

                string text = (concludedTurn % 3) switch
                {
                    0 => $"{AiMissionDirector.KoJosa(fac.Name, "이/가")} {anchorName} 일대에 주력 병력을 집결하며 인접 전선의 방어망을 재편했습니다.",
                    1 => $"{AiMissionDirector.KoJosa(fac.Name, "이/가")} {anchorName} 거점을 중심으로 보급선을 확장하고 전방 정찰대를 전개했습니다.",
                    _ => $"{AiMissionDirector.KoJosa(fac.Name, "이/가")} {anchorName} 요충지에 증원 병력을 배치하며 후속 공세를 준비하고 있습니다."
                };

                list.Add(new ChronicleFactionActivity
                {
                    Date = FormatInGameDate(sc, world, concludedTurn, actOffset),
                    FactionName = fac.Name,
                    Summary = text
                });
                actOffset += 3;
            }
        }

        return list;
    }

    private static void AppendChronicleTurn(
        ScenarioDefinition sc,
        CampaignWorldState world,
        WarChronicle chronicle,
        NodeRuntimeState? fp,
        string durationFormatted,
        double apm,
        int enemyOrders,
        VictoryResolutionResult res)
    {
        var defById = sc.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
        int concludedTurn = Math.Max(1, world.TurnNumber - 1);
        string pName = GetFaction(sc, world.PlayerFactionId).Name;
        string targetName = fp != null && defById.TryGetValue(fp.Id, out var d) ? d.Name : (world.CurrentMission?.NodeName ?? "전선 거점");
        string mTypeLabel = GetMissionTypeLabelKo(world.CurrentMission?.MissionType ?? "annihilation");
        string missionTitle = !string.IsNullOrWhiteSpace(world.CurrentMission?.Title)
            ? world.CurrentMission!.Title
            : $"{targetName} {mTypeLabel}";
        string speedTag = ParseDurationMinutes(durationFormatted) <= 8.5 ? "속전속결 압승" : "치열한 공방전 승리";

        string summary = res.EndingReached
            ? $"{AiMissionDirector.KoJosa(pName, "이/가")} {targetName} 최후 결전에서 승리하며 전쟁을 종결지었습니다."
            : $"{AiMissionDirector.KoJosa(pName, "이/가")} {targetName}에서 {AiMissionDirector.KoJosa(mTypeLabel, "을/를")} 수행해 {speedTag}했습니다.";

        if (res.CapturedNodeNames.Count > 1)
            summary += $" ({string.Join("·", res.CapturedNodeNames)} 확보)";
        if (!string.IsNullOrWhiteSpace(res.EliminatedFactionName))
            summary += $" {AiMissionDirector.KoJosa(res.EliminatedFactionName, "은/는")} 전장에서 완전히 퇴장했습니다.";

        chronicle.RecentTurns.Add(new TurnChronicleRecord
        {
            Turn = concludedTurn,
            HistoricalYear = GetCampaignYear(sc, world),
            InGameDate = FormatInGameDate(sc, world, concludedTurn),
            PlayerFactionId = world.PlayerFactionId,
            MissionTitle = missionTitle,
            MissionTypeLabel = mTypeLabel,
            MissionDuration = durationFormatted,
            PlayerActionSummary = summary,
            BattleMetrics = "",
            CapturedNodes = res.CapturedNodeNames.ToList(),
            AiWarEvents = res.AiWarEvents.ToList(),
            FactionActivities = BuildOtherFactionActivities(sc, world, concludedTurn, res),
            WorldEvents = res.WorldEvents.ToList(),
            EliminatedFactionName = res.EliminatedFactionName
        });

        CompressChronicleIfNeeded(chronicle);
    }

    public static void CompressChronicleIfNeeded(WarChronicle chronicle)
    {
        // Keep last 5 turns in full detail; compress older chunks of 5 turns into EraSummaries!
        while (chronicle.RecentTurns.Count > 6)
        {
            var chunk = chronicle.RecentTurns.Take(5).ToList();
            chronicle.RecentTurns.RemoveRange(0, 5);
            int fromT = chunk.First().Turn;
            int toT = chunk.Last().Turn;
            var capturedAll = chunk.SelectMany(c => c.CapturedNodes).Distinct().Take(6).ToList();
            var aiWars = chunk.SelectMany(c => c.AiWarEvents).Take(3).ToList();
            var worldEvs = chunk.SelectMany(c => c.WorldEvents).Take(3).ToList();
            var elims = chunk.Where(c => !string.IsNullOrWhiteSpace(c.EliminatedFactionName))
                .Select(c => c.EliminatedFactionName!).Distinct().ToList();

            var sb = new StringBuilder();
            if (capturedAll.Count > 0)
                sb.Append($"주요 확보 거점: {string.Join(", ", capturedAll)}. ");
            if (elims.Count > 0)
                sb.Append($"퇴장 세력: {string.Join(", ", elims)}. ");
            if (worldEvs.Count > 0)
                sb.Append($"주요 사건: {string.Join(" / ", worldEvs)}. ");
            if (aiWars.Count > 0)
                sb.Append($"타 세력 동향: {string.Join(" / ", aiWars)}.");
            if (sb.Length == 0)
                sb.Append(string.Join(" ", chunk.Select(c => c.PlayerActionSummary).Take(2)));

            chronicle.EraSummaries.Add(new EraSummaryRecord
            {
                FromTurn = fromT,
                ToTurn = toT,
                Title = $"제{chronicle.EraSummaries.Count + 1}기 전선 기록 (턴 {fromT}~{toT})",
                Summary = sb.ToString().Trim()
            });
        }
    }

    public static string GetMissionTypeLabelKo(string? missionType) => (missionType ?? "annihilation").Trim().ToLowerInvariant() switch
    {
        "ally_rescue_defense" => "동맹 구원전",
        "timed_raid" => "제한 시간 기습",
        "survival" => "거점 사수전",
        "resource_quota" => "자원 확보전",
        "assassination" => "지휘관 암살",
        "three_way_choice" => "3파전 선택전",
        "commando" => "특수 침투전",
        _ => "전면 섬멸전"
    };

    public static int? ParseNumericLimit(string? raw) =>
        int.TryParse(raw, out int v) && v > 0 ? v : null;

    private static double ParseDurationMinutes(string? formatted)
    {
        if (string.IsNullOrWhiteSpace(formatted)) return 10.0;
        var parts = formatted.Split(':');
        if (parts.Length == 2 && int.TryParse(parts[0], out int m) && int.TryParse(parts[1], out int s))
            return m + s / 60.0;
        return 10.0;
    }

    private static HeroRuntimeState CloneHero(HeroRuntimeState h) => new()
    {
        Id = h.Id,
        Name = h.Name,
        Title = h.Title,
        Race = h.Race,
        Status = h.Status,
        Level = h.Level,
        Xp = h.Xp,
        NextXp = h.NextXp,
        Hp = h.Hp,
        Armor = h.Armor,
        Damage = h.Damage,
        Kills = h.Kills
    };
}
