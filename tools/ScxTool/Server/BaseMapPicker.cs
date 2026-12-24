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

// Finding and picking the base map of a mission, and the readability check of map files (T067: split from CampaignServer.cs).
public static partial class CampaignServer
{
    private static string? _lastBaseMapPool;

    /// <summary>
    /// The folder missions take their base map from. The official map pool (work/base_maps/official, made by
    /// "ScxTool import-official-maps", never committed, T021) comes first when it has maps and a catalog;
    /// otherwise our own original maps (base_maps/original), then the older fallbacks.
    /// </summary>
    private static (string? BaseMapsDir, List<string> MapFiles, bool IsOriginal) FindBaseMaps(string workspaceRoot, ServerSettings settings)
    {
        var found = FindBaseMapsCore(workspaceRoot, settings);
        string pool = found.BaseMapsDir ?? "(없음)";
        if (!string.Equals(pool, _lastBaseMapPool, StringComparison.OrdinalIgnoreCase))
        {
            _lastBaseMapPool = pool;
            string kind = found.BaseMapsDir == null ? "기본 맵 없음"
                : OnlineMapPool.IsCacheDir(workspaceRoot, found.BaseMapsDir) ? "Storage 공식 맵 풀"
                : found.BaseMapsDir.EndsWith(Path.Combine("base_maps", OfficialMapImporter.PoolFolderName), StringComparison.OrdinalIgnoreCase) ? "공식 맵 풀"
                : found.IsOriginal ? "오리지널 맵(예비)" : "기타 폴더";
            Console.WriteLine($"[맵 풀] {kind}: {pool} ({found.MapFiles.Count}개)");
        }
        return found;
    }

    private static (string? BaseMapsDir, List<string> MapFiles, bool IsOriginal) FindBaseMapsCore(string workspaceRoot, ServerSettings settings)
    {
        string originalDir = Path.Combine(workspaceRoot, "base_maps", "original");
        // Online: the pool in the private Storage bucket (T022); map files come down when first used.
        if (IsOnlineCloudMode && KeptByUser(OnlineMapPool.Files(workspaceRoot)) is { Count: > 0 } onlineFiles)
            return (OnlineMapPool.CacheDir(workspaceRoot), onlineFiles, false);
        string officialDir = Path.Combine(workspaceRoot, "work", "base_maps", OfficialMapImporter.PoolFolderName);
        if (File.Exists(Path.Combine(officialDir, BaseMapCatalog.CatalogFileName)))
        {
            var official = KeptByUser(Directory.GetFiles(officialDir, "*.scx", SearchOption.TopDirectoryOnly)
                .Select(Path.GetFileName).Cast<string>()
                .OrderBy(n => n, StringComparer.OrdinalIgnoreCase));
            if (official.Count > 0) return (officialDir, official, false);
        }
        string[] candidateDirs =
        {
            originalDir,
            Path.Combine(workspaceRoot, "base_maps"),
            Path.Combine(workspaceRoot, "work", "base_maps"),
            Path.Combine(settings.InstallPath, "Maps", "BroodWar"),
            Path.Combine(settings.InstallPath, "Maps"),
            settings.MapsPath
        };

        foreach (var dir in candidateDirs.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            if (string.IsNullOrWhiteSpace(dir) || !Directory.Exists(dir)) continue;
            try
            {
                var files = KeptByUser(Directory.GetFiles(dir, "*.scx", SearchOption.TopDirectoryOnly)
                    .Select(Path.GetFileName)
                    .Where(n => !string.IsNullOrWhiteSpace(n))
                    .Cast<string>()
                    .OrderBy(n => n, StringComparer.OrdinalIgnoreCase));

                if (files.Count == 0 && dir.StartsWith(settings.InstallPath, StringComparison.OrdinalIgnoreCase))
                {
                    files = Directory.GetFiles(dir, "*.scx", SearchOption.AllDirectories)
                        .Where(p => !IsOurDeployFolder(Path.GetFileName(Path.GetDirectoryName(p)) ?? ""))
                        .Select(p => Path.GetRelativePath(dir, p))
                        .OrderBy(n => n, StringComparer.OrdinalIgnoreCase)
                        .ToList();
                }

                if (files.Count > 0)
                {
                    var fourPlayer = files.Where(f => Path.GetFileName(f).StartsWith("(4)", StringComparison.OrdinalIgnoreCase)).ToList();
                    bool isOrig = string.Equals(Path.GetFullPath(dir), Path.GetFullPath(originalDir), StringComparison.OrdinalIgnoreCase);
                    // Our own pool keeps every map (3-player ones too; the catalog filters by start count).
                    // Other folders, such as an install's Maps folder, stay limited to "(4)" maps.
                    return (dir, isOrig || fourPlayer.Count == 0 ? files : fourPlayer, isOrig);
                }
            }
            catch { }
        }

        return (null, new List<string>(), false);
    }

    /// <summary>
    /// The maps of a pool without the ones the user left out (T118 list, MapTerrainStats.UserLeftOut): they stay
    /// out of every pick even when a pool imported before the list still has them (T130). Missions already built
    /// on them are files of their own and still open.
    /// </summary>
    internal static List<string> KeptByUser(IEnumerable<string>? files) =>
        (files ?? Enumerable.Empty<string>()).Where(f => MapTerrainStats.LeftOutByUser(Path.GetFileName(f)) == null).ToList();

    /// <summary>
    /// Picks the base map for a mission: from the feature catalog (base_maps/original/catalog.json) when
    /// there is one, otherwise the older tileset-only rule. Logs which map was chosen and why.
    /// </summary>
    private static (string File, string Reason) PickBaseMap(
        string? baseMapsDir, List<string> allBaseMaps, List<string>? usedMaps,
        ScenarioNodeDef? node, string? missionType, int seed, int missionNumber = 0, int? missionLimit = null, string missionRole = "normal")
    {
        // A map that failed to open in this process is not offered again until the server restarts (T026).
        if (!UnreadableMaps.IsEmpty)
        {
            var readable = allBaseMaps.Where(f => !UnreadableMaps.ContainsKey(f)).ToList();
            if (readable.Count > 0) allBaseMaps = readable;
        }
        var catalog = BaseMapCatalog.Load(baseMapsDir);
        if (catalog != null && allBaseMaps.Count > 0)
        {
            var picked = BaseMapCatalog.Pick(catalog, allBaseMaps, new BaseMapCatalog.PickRequest
            {
                Tileset = node?.Tileset,
                NodeTags = node?.StrategicTags ?? new List<string>(),
                NodeIsIsland = node?.IsIsland ?? false,
                MissionType = missionType,
                UsedMaps = usedMaps,
                MinPlayers = 3,
                Seed = seed,
                MissionNumber = missionNumber,
                MissionLimit = missionLimit,
                MissionRole = missionRole
            });
            if (picked != null)
            {
                Console.WriteLine($"맵 선택: {picked.File} (이유: {picked.Reason} | 도시={node?.Name ?? "?"}, 미션 유형={missionType ?? "?"})");
                return (picked.File, picked.Reason);
            }
        }
        string file = PickBaseMapForNode(allBaseMaps, usedMaps, node?.Tileset, seed);
        string reason = catalog == null ? "맵 목록 없음, 타일셋 기준 선택" : "맵 목록에 쓸 수 있는 맵이 없어 타일셋 기준 선택";
        Console.WriteLine($"맵 선택: {file} (이유: {reason})");
        return (file, reason);
    }

    /// <summary>
    /// Records a map as the most recent one: a map used again moves to the end, because the picker
    /// reads the last entry as "the map just played" and the last few as "recently used".
    /// </summary>
    private static void RememberUsedMap(List<string> usedMaps, string map)
    {
        usedMaps.RemoveAll(m => string.Equals(m, map, StringComparison.OrdinalIgnoreCase));
        usedMaps.Add(map);
    }

    private static string PickBaseMapForNode(List<string> allBaseMaps, List<string>? usedMaps, string? desiredTileset, int fallbackSeed)
    {
        if (allBaseMaps.Count == 0) return "(debug_mock_map).scx";
        if (!string.IsNullOrWhiteSpace(desiredTileset))
        {
            string norm = desiredTileset.Trim().ToLowerInvariant();
            string matchKey = norm switch
            {
                var s when s.Contains("twilight") => "twilight",
                var s when s.Contains("badlands") => "badlands",
                var s when s.Contains("ash") => "ashworld",
                var s when s.Contains("jungle") => "jungle",
                var s when s.Contains("desert") => "desert",
                var s when s.Contains("ice") || s.Contains("arctic") => "ice",
                _ => ""
            };
            if (!string.IsNullOrEmpty(matchKey))
            {
                var matched = allBaseMaps.FirstOrDefault(m => m.Contains(matchKey, StringComparison.OrdinalIgnoreCase));
                if (!string.IsNullOrEmpty(matched)) return matched;
            }
        }
        if (usedMaps != null)
        {
            var unused = allBaseMaps.FirstOrDefault(m => !usedMaps.Contains(m));
            if (!string.IsNullOrEmpty(unused)) return unused;
        }
        return allBaseMaps[Math.Abs(fallbackSeed) % allBaseMaps.Count];
    }

    /// <summary>
    /// After a build: when the picked map could not be downloaded from the Storage pool or could not be read
    /// (a protected map), and the mission was made on an original map instead, that map is the one to report, save and remember as used (T024).
    /// </summary>
    private static string ActualBaseMap(MissionSpecBuilder.MissionSpec spec, string picked, List<string>? usedMaps, ref string reason)
    {
        if (string.Equals(spec.BaseMap, picked, StringComparison.OrdinalIgnoreCase)) return picked;
        if (usedMaps != null)
        {
            usedMaps.RemoveAll(m => string.Equals(m, picked, StringComparison.OrdinalIgnoreCase));
            RememberUsedMap(usedMaps, spec.BaseMap);
        }
        reason = $"{picked}을 받지 못했거나 읽을 수 없어 같은 타일셋의 오리지널 맵으로 대체 (원래 이유: {reason})";
        return spec.BaseMap;
    }

    /// <summary>
    /// The original map to build on when a Storage pool map could not be downloaded: one with the same
    /// tileset (catalog first, then the file name), leaving out the last three maps used when another
    /// choice remains, so a run of failed downloads does not give the same map every time (T025).
    /// </summary>
    private static string PickStandInOriginal(string originalDir, string? tileset, IReadOnlyList<string>? recentMaps)
    {
        var originals = Directory.Exists(originalDir)
            ? Directory.GetFiles(originalDir, "*.scx").Select(Path.GetFileName).Cast<string>().OrderBy(n => n, StringComparer.OrdinalIgnoreCase).ToList()
            : new List<string>();
        if (originals.Count == 0) return "(debug_mock_map).scx";
        var catalog = BaseMapCatalog.Load(originalDir);
        string norm(string? t) => (t ?? "").Trim().ToLowerInvariant().Replace(" ", "").Replace("_", "");
        var sameTileset = string.IsNullOrWhiteSpace(tileset) ? new List<string>()
            : originals.Where(f => catalog?.Maps.FirstOrDefault(m => m.File == f) is { } e
                ? norm(e.Tileset) == norm(tileset)
                : f.Contains(norm(tileset), StringComparison.OrdinalIgnoreCase)).ToList();
        var pool = sameTileset.Count > 0 ? sameTileset : originals;
        // The used-map list also holds pool maps (and the one just picked, which could not be used),
        // so count only originals: otherwise a slot of the three goes to a map that cannot be chosen here.
        var recent = (recentMaps ?? Array.Empty<string>())
            .Where(m => originals.Contains(m, StringComparer.OrdinalIgnoreCase))
            .TakeLast(3).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var fresh = pool.Where(f => !recent.Contains(f)).ToList();
        var choices = fresh.Count > 0 ? fresh : pool;
        return choices[Random.Shared.Next(choices.Count)];
    }

    /// <summary>Base maps that could not be read in this process (file name, why); never picked again (T026).</summary>
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, string> UnreadableMaps = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>True when the map's archive and scenario.chk can be read; otherwise false and why.</summary>
    /// <summary>Base maps already read whole in this process, by path with the file's time and size (T035).</summary>
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, (DateTime, long)> ReadableMaps = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// Whether the base map opens. The builder reads the map again anyway, so a map read once is not read whole
    /// again for every mission (T035): only a changed file (other time or size) is read again.
    /// </summary>
    private static bool CanReadBaseMap(string path, out string? error)
    {
        try
        {
            var info = new FileInfo(path);
            var stamp = (info.LastWriteTimeUtc, info.Length);
            if (ReadableMaps.TryGetValue(path, out var known) && known == stamp) { error = null; return true; }
            ChkDocument.Parse(MpqArchive.Open(path).ReadFile(@"staredit\scenario.chk"));
            ReadableMaps[path] = stamp;
            error = null;
            return true;
        }
        catch (Exception ex)
        {
            error = ex.GetType().Name + ": " + ex.Message;
            return false;
        }
    }

    /// <summary>A base map's size in tiles (width x height) for the rule table's map scale (T052); 0 when unknown.</summary>
    internal static int BaseMapTiles(string? baseMapsDir, string? baseMap)
    {
        if (string.IsNullOrWhiteSpace(baseMapsDir) || string.IsNullOrWhiteSpace(baseMap)) return 0;
        try
        {
            var entry = BaseMapCatalog.Load(baseMapsDir)?.Maps.FirstOrDefault(m => string.Equals(m.File, baseMap, StringComparison.OrdinalIgnoreCase));
            if (entry != null && entry.Width > 0 && entry.Height > 0) return entry.Width * entry.Height;
            string path = Path.Combine(baseMapsDir, baseMap);
            if (!File.Exists(path)) return 0;
            var dim = ChkDocument.Parse(MpqArchive.Open(path).ReadFile(@"staredit\scenario.chk")).GetSectionData("DIM ");
            return dim != null && dim.Length >= 4 ? BitConverter.ToUInt16(dim, 0) * BitConverter.ToUInt16(dim, 2) : 0;
        }
        catch { return 0; }
    }
}
