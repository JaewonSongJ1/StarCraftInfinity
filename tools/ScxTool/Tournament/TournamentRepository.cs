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
/// T144: loading tournament scenarios and their saved progress (docs/TOURNAMENT_SCENARIO.md 13.1, 13.7).
/// - scenario.json is read by its "type" first: none or "war" is a war campaign (ScenarioDefinition), "tournament" is
///   read here, any other value is left out of every list.
/// - scenario.tournament.json (the draft) is read locally unless SCX_TOURNAMENT_PREVIEW=0 (T157), and never online.
/// </summary>
public static class TournamentRepository
{
    public const string TypeWar = "war";
    public const string TypeTournament = "tournament";
    public const string StateType = "tournament";
    public const string DraftFileName = "scenario.tournament.json";

    private static readonly JsonSerializerOptions ReadJson = new()
    {
        PropertyNameCaseInsensitive = true,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver()
    };

    private static readonly JsonSerializerOptions WriteJson = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver()
    };

    private static readonly ConcurrentDictionary<string, (DateTime Time, long Length, TournamentDefinition? Def)> Cache = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>The scenario type a scenario file's top says: "war" when it has none.</summary>
    public static string TypeOf(JsonNode? root)
    {
        string? t = root is JsonObject o && o["type"] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
        return string.IsNullOrWhiteSpace(t) ? TypeWar : t.Trim().ToLowerInvariant();
    }

    /// <summary>
    /// The tournament draft may be opened: locally by default, so the game started from StarCraftInfinity.exe (and a
    /// release built by scripts/build-release.ps1) lists it with no setting (T157); SCX_TOURNAMENT_PREVIEW=0 (or false)
    /// hides it. Never online, whatever the setting: it names real players, and showing it there is the user's call.
    /// </summary>
    public static bool PreviewEnabled
    {
        get
        {
            if (CampaignServer.IsOnlineCloudMode) return false;
            string v = (Environment.GetEnvironmentVariable("SCX_TOURNAMENT_PREVIEW") ?? "").Trim();
            return !(v == "0" || v.Equals("false", StringComparison.OrdinalIgnoreCase));
        }
    }

    public static bool IsTournamentState(JsonNode? node) =>
        node is JsonObject o && o["stateType"] is JsonValue v && v.TryGetValue<string>(out var s) && s == StateType;

    /// <summary>The tournament with that id, or null (no such tournament, not a tournament, or the draft while hidden).</summary>
    public static TournamentDefinition? Load(string workspaceRoot, string? scenarioId)
    {
        string id = StrategicMapEngine.SanitizeId(scenarioId);
        string dir = Path.Combine(workspaceRoot, "scenarios", id);
        var main = Read(Path.Combine(dir, "scenario.json"));
        if (main != null) return main;
        return PreviewEnabled ? Read(Path.Combine(dir, DraftFileName)) : null;
    }

    public static bool Exists(string workspaceRoot, string? scenarioId) => Load(workspaceRoot, scenarioId) != null;

    public static List<TournamentDefinition> List(string workspaceRoot)
    {
        string root = Path.Combine(workspaceRoot, "scenarios");
        if (!Directory.Exists(root)) return new();
        return Directory.GetDirectories(root).Select(Path.GetFileName)
            .Where(d => !string.IsNullOrWhiteSpace(d))
            .Select(d => Load(workspaceRoot, d))
            .Where(t => t != null).Select(t => t!)
            .OrderBy(t => t.Id, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    private static TournamentDefinition? Read(string path)
    {
        var info = new FileInfo(path);
        if (!info.Exists) return null;
        string key = Path.GetFullPath(path);
        if (Cache.TryGetValue(key, out var hit) && hit.Time == info.LastWriteTimeUtc && hit.Length == info.Length) return hit.Def;
        TournamentDefinition? def = null;
        try
        {
            var root = JsonNode.Parse(File.ReadAllText(path, Encoding.UTF8));
            if (TypeOf(root) == TypeTournament)
            {
                def = root.Deserialize<TournamentDefinition>(ReadJson);
                string? why = def == null ? "빈 파일" : Problem(def);
                if (why != null)
                {
                    Console.WriteLine($"[대회] {path}을(를) 쓰지 않습니다: {why}");
                    def = null;
                }
            }
        }
        catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException)
        {
            Console.WriteLine($"[대회] {path}을(를) 읽지 못했습니다: {ex.Message}");
        }
        Cache[key] = (info.LastWriteTimeUtc, info.Length, def);
        return def;
    }

    /// <summary>What makes a tournament unusable: no id, a playable race without a route or matches, a match on an unknown map.</summary>
    internal static string? Problem(TournamentDefinition def)
    {
        if (string.IsNullOrWhiteSpace(def.Id)) return "id 없음";
        if (def.PlayableRaces.Count == 0) return "고를 수 있는 종족 없음";
        foreach (string race in def.PlayableRaces)
        {
            if (!def.Routes.TryGetValue(race, out var route) || route.Matches.Count == 0) return $"{race}의 경기 목록 없음";
            var ids = new HashSet<string>();
            foreach (var m in route.Matches)
            {
                if (string.IsNullOrWhiteSpace(m.Id) || !ids.Add(m.Id)) return $"{race}의 경기 id {m.Id}이(가) 비었거나 두 번";
                if (def.Map(m.Map) == null) return $"{race} {m.Id}의 맵 {m.Map}이(가) 맵 목록에 없음";
                if (string.IsNullOrWhiteSpace(m.History.Date)) return $"{race} {m.Id}의 날짜 없음";
            }
        }
        return null;
    }

    // ---- Map files (13.1): scenarios/<id>/maps/, kept out of the general base map pool ----

    public static string MapsDir(string workspaceRoot, string scenarioId) =>
        Path.Combine(workspaceRoot, "scenarios", StrategicMapEngine.SanitizeId(scenarioId), "maps");

    /// <summary>
    /// The folder and file name of a match's map in the tournament's own maps folder, or null when it is not there:
    /// the map's "file", else "&lt;map id&gt;.scx" (T148: ragnarok.scx ...), else a file whose name holds the map id's
    /// words (as "(4)Neo Legacy Of Char 2.0.scx" holds neo_legacy_of_char).
    /// </summary>
    public static (string Dir, string File)? FindMap(string workspaceRoot, TournamentDefinition def, string mapId)
    {
        var map = def.Map(mapId);
        if (map == null) return null;
        foreach (string dir in new[] { MapsDir(workspaceRoot, def.Id) })
        {
            if (!Directory.Exists(dir)) continue;
            if (!string.IsNullOrWhiteSpace(map.File) && File.Exists(Path.Combine(dir, Path.GetFileName(map.File))))
                return (dir, Path.GetFileName(map.File));
            if (File.Exists(Path.Combine(dir, map.Id + ".scx"))) return (dir, map.Id + ".scx");
            string want = Squash(map.Id);
            var hit = Directory.GetFiles(dir, "*.sc?")
                .Select(Path.GetFileName).Where(f => f != null).Select(f => f!)
                .Where(f => f.EndsWith(".scx", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".scm", StringComparison.OrdinalIgnoreCase))
                .Where(f => Squash(Path.GetFileNameWithoutExtension(f)).Contains(want, StringComparison.Ordinal))
                .OrderBy(f => f, StringComparer.OrdinalIgnoreCase)
                .FirstOrDefault();
            if (hit != null) return (dir, hit);
        }
        return null;
    }

    private static string Squash(string s) => new string((s ?? "").Where(char.IsLetter).Select(char.ToLowerInvariant).ToArray());

    // ---- Saved progress ----

    public static TournamentState? LoadState(string workspaceRoot, string scenarioId, string userId)
    {
        string? json = StrategicMapEngine.GetStore(workspaceRoot).LoadTournamentJson(userId, scenarioId);
        if (string.IsNullOrWhiteSpace(json)) return null;
        try
        {
            var node = JsonNode.Parse(json);
            return IsTournamentState(node) ? node.Deserialize<TournamentState>(ReadJson) : null;
        }
        catch (JsonException) { return null; }
    }

    public static void SaveState(string workspaceRoot, TournamentState state, string userId)
    {
        state.StateType = StateType;
        state.UpdatedAtUtc = DateTime.UtcNow.ToString("o");
        StrategicMapEngine.GetStore(workspaceRoot).SaveTournamentJson(userId, state.ScenarioId, JsonSerializer.Serialize(state, WriteJson));
    }
}
