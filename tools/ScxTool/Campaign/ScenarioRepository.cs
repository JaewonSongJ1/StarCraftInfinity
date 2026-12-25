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

// Scenario and state files: the store, paths, loading scenarios and continent maps, faction lookups (T067: split from StrategicMapEngine.cs).
public static partial class StrategicMapEngine
{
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

        // T144: the type first. A tournament (or a type this server does not know) is not a war campaign: it is never
        // read as ScenarioDefinition (its "routes" have another form) and stays out of the war lists.
        var root = JsonNode.Parse(File.ReadAllText(jsonPath, Encoding.UTF8));
        if (TournamentRepository.TypeOf(root) != TournamentRepository.TypeWar)
            return null;
        var def = root.Deserialize<ScenarioDefinition>(ReadJson);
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
        return OrderScenarios(result, s => s.Id, s => s.Order, s => s.Status).ToList();
    }

    /// <summary>
    /// The order of the scenario list, war campaigns and tournaments together (T067, T170): those in development
    /// ("in_development", not yet public) always last; then the data's "order"; without one, the default scenario
    /// first, then those that can be played, then drafts; then by id. scripts/build-client-scenarios.cjs sorts the same.
    /// </summary>
    public static IOrderedEnumerable<T> OrderScenarios<T>(IEnumerable<T> items, Func<T, string> id, Func<T, int?> order, Func<T, string?> status)
    {
        static int StatusRank(string? st) =>
            string.Equals(st, "in_development", StringComparison.OrdinalIgnoreCase) ? 2 : string.Equals(st, "draft", StringComparison.OrdinalIgnoreCase) ? 1 : 0;
        return items
            .OrderBy(s => StatusRank(status(s)) == 2 ? 1 : 0)
            .ThenBy(s => order(s) ?? int.MaxValue)
            .ThenBy(s => id(s).Equals(DefaultScenarioId, StringComparison.OrdinalIgnoreCase) ? 0 : 1)
            .ThenBy(s => StatusRank(status(s)))
            .ThenBy(s => id(s), StringComparer.OrdinalIgnoreCase);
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

    /// <summary>T124: one of the scenario's map factions (not a mission-only turncoat side, not an unknown id).</summary>
    public static bool IsMapFaction(ScenarioDefinition sc, string? factionId) =>
        !string.IsNullOrWhiteSpace(factionId) && sc.Factions.Any(f => f.Id.Equals(factionId, StringComparison.OrdinalIgnoreCase));

    /// <summary>T124: the display name of a mission side: a map faction's, or a turncoat side's from traitorFactions.</summary>
    public static string SideName(ScenarioDefinition sc, string factionId) =>
        MissionComposition.TraitorById(sc, factionId)?.Name ?? GetFaction(sc, factionId).Name;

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
}
