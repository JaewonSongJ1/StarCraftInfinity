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

/// <summary>
/// Lightweight local HTTP server for the StarCraft Infinite Campaign Web Client.
/// Serves static files from client/ and exposes one-click REST endpoints:
///   GET  /api/state             -> campaign_state.json + LastReplay.rep info
///   POST /api/complete-mission  -> analyzes LastReplay.rep, updates hero XP/stats, generates & deploys next .scx
/// </summary>
public static class CampaignServer
{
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

    public class ServerSettings
    {
        public string InstallDir { get; set; } = GetDefaultInstallDir();
        public string MapsDir { get; set; } = GetDefaultMapsDir();
        public string ReplaysDir { get; set; } = GetDefaultReplaysDir();
        public string DeployFolderName { get; set; } = "TarosIV_Campaign";

        // The folders as paths on this PC: the stored values may hold environment variables such as
        // %USERPROFILE%\Documents\StarCraft\Maps (the screen's default), which Directory.Exists does not
        // expand (T018). Use these for every file operation; the stored values stay as the player typed them.
        [JsonIgnore] public string InstallPath => ExpandPath(InstallDir);
        [JsonIgnore] public string MapsPath => ExpandPath(MapsDir);
        [JsonIgnore] public string ReplaysPath => ExpandPath(ReplaysDir);

        // AI Mission Director Settings (stored locally in campaign/settings.json)
        public string AiProvider { get; set; } = "none";
        public string AiModel { get; set; } = "";
        public string AiApiKey { get; set; } = "";
        public string AiBaseUrl { get; set; } = "";
        public bool AiSendMapImage { get; set; } = true;
    }

    private static string? _appVersion;

    /// <summary>App version from client/version.js (single source shared with the client and PatchNote).</summary>
    private static string GetAppVersion(string workspaceRoot)
    {
        if (_appVersion != null) return _appVersion;
        string version = "0.0.0";
        try
        {
            string file = Path.Combine(workspaceRoot, "client", "version.js");
            if (File.Exists(file))
            {
                var m = System.Text.RegularExpressions.Regex.Match(File.ReadAllText(file), "SCI_VERSION\\s*=\\s*\"([^\"]+)\"");
                if (m.Success) version = m.Groups[1].Value;
            }
        }
        catch (IOException) { }
        _appVersion = version;
        return version;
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

    /// <summary>Expands environment variables (%USERPROFILE% and the like) in a configured folder.</summary>
    internal static string ExpandPath(string? dir) =>
        string.IsNullOrWhiteSpace(dir) ? "" : Environment.ExpandEnvironmentVariables(dir.Trim());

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
        AiBaseUrl = "",
        AiSendMapImage = true
    };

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
        if (IsOnlineCloudMode && OnlineMapPool.Files(workspaceRoot) is { Count: > 0 } onlineFiles)
            return (OnlineMapPool.CacheDir(workspaceRoot), onlineFiles, false);
        string officialDir = Path.Combine(workspaceRoot, "work", "base_maps", OfficialMapImporter.PoolFolderName);
        if (File.Exists(Path.Combine(officialDir, BaseMapCatalog.CatalogFileName)))
        {
            var official = Directory.GetFiles(officialDir, "*.scx", SearchOption.TopDirectoryOnly)
                .Select(Path.GetFileName).Cast<string>()
                .OrderBy(n => n, StringComparer.OrdinalIgnoreCase).ToList();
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
                var files = Directory.GetFiles(dir, "*.scx", SearchOption.TopDirectoryOnly)
                    .Select(Path.GetFileName)
                    .Where(n => !string.IsNullOrWhiteSpace(n))
                    .Cast<string>()
                    .OrderBy(n => n, StringComparer.OrdinalIgnoreCase)
                    .ToList();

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
    /// Picks the base map for a mission: from the feature catalog (base_maps/original/catalog.json) when
    /// there is one, otherwise the older tileset-only rule. Logs which map was chosen and why.
    /// </summary>
    private static (string File, string Reason) PickBaseMap(
        string? baseMapsDir, List<string> allBaseMaps, List<string>? usedMaps,
        ScenarioNodeDef? node, string? missionType, int seed, int missionNumber = 0, int? missionLimit = null)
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
                MissionLimit = missionLimit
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

    private static string ResolveRequestUserId(HttpRequest req) =>
        AuthSessionService.ResolveRequestUser(req).UserId;

    /// <summary>
    /// Mission file name: the mission's place in the campaign, the player's race and the mission type, e.g.
    /// EP01_Zerg_Assassination.scx, EP02_Terran_ResourceQuota.scx (T030). Each scenario has its own Maps
    /// folder (<see cref="ScenarioDeployFolder"/>), so the name needs no scenario mark any more.
    /// Files made before keep their names (EP01_M01_..., TAROS_IV_EP01_M01_...): downloads and resets look
    /// them up by the name stored with the mission and in the deploy record.
    /// </summary>
    internal static string MissionFileName(int episode, string race, string missionType) =>
        $"EP{Math.Clamp(episode, 1, 99):D2}_{PascalWord(race, "Terran")}_{PascalWord(missionType, "Mission")}.scx";

    /// <summary>"resource_quota" → "ResourceQuota"; letters and digits only.</summary>
    private static string PascalWord(string? text, string fallback)
    {
        var sb = new StringBuilder();
        foreach (string part in (text ?? "").Split(new[] { '_', '-', ' ' }, StringSplitOptions.RemoveEmptyEntries))
        {
            string clean = new string(part.Where(c => c is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or >= '0' and <= '9').ToArray());
            if (clean.Length > 0) sb.Append(char.ToUpperInvariant(clean[0])).Append(clean[1..].ToLowerInvariant());
        }
        return sb.Length == 0 ? fallback : sb.ToString();
    }

    /// <summary>
    /// Which mission of the campaign this is: one more than the victories so far, across race changes
    /// (a defeat is retried under the same number). At least <paramref name="atLeast"/>.
    /// </summary>
    internal static int EpisodeNumber(CampaignWorldState world, int atLeast = 1) =>
        Math.Max(atLeast, world.History.Count(h => h.Outcome.StartsWith("승리", StringComparison.Ordinal)) + 1);

    /// <summary>The Maps sub-folder every mission went to before T030, for all scenarios.</summary>
    internal const string LegacyDeployFolder = "TarosIV_Campaign";
    internal const string DeployFolderPrefix = "SCInfinity_";

    /// <summary>
    /// The scenario's Maps sub-folder (T030): the scenario's deployFolder when it has one, else
    /// "SCInfinity_" and its id in parts, each capitalised, Roman numerals in capitals:
    /// taros_iv → SCInfinity_TarosIV, earth_invasion → SCInfinity_EarthInvasion.
    /// The DeployFolderName setting is no longer used: with one folder for every scenario the new names
    /// (no scenario mark) would overwrite each other.
    /// </summary>
    internal static string ScenarioDeployFolder(ScenarioDefinition? sc, string scenarioId)
    {
        string? own = sc?.DeployFolder;
        if (!string.IsNullOrWhiteSpace(own))
        {
            string clean = new string(own.Trim().Where(c => !Path.GetInvalidFileNameChars().Contains(c)).ToArray()).Trim('.', ' ');
            if (clean.Length > 0) return clean;
        }
        var sb = new StringBuilder(DeployFolderPrefix);
        foreach (string part in (sc?.Id ?? scenarioId ?? "").Split(new[] { '_', '-', ' ' }, StringSplitOptions.RemoveEmptyEntries))
        {
            string clean = new string(part.Where(char.IsLetterOrDigit).ToArray());
            if (clean.Length == 0) continue;
            sb.Append(RomanNumeral.IsMatch(clean) ? clean.ToUpperInvariant()
                : char.ToUpperInvariant(clean[0]) + clean[1..].ToLowerInvariant());
        }
        return sb.Length == DeployFolderPrefix.Length ? DeployFolderPrefix + "Campaign" : sb.ToString();
    }

    private static readonly System.Text.RegularExpressions.Regex RomanNumeral =
        new("^(?=[ivxlcdm])m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase);

    private static bool IsOurDeployFolder(string folderName) =>
        folderName.StartsWith(DeployFolderPrefix, StringComparison.OrdinalIgnoreCase)
        || folderName.Equals(LegacyDeployFolder, StringComparison.OrdinalIgnoreCase);

    private static string BuildMissionDownloadUrl(string scenarioId, string fileName) =>
        $"/api/missions/download?scenarioId={Uri.EscapeDataString(StrategicMapEngine.SanitizeId(scenarioId))}&file={Uri.EscapeDataString(Path.GetFileName(fileName))}";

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

    /// <summary>
    /// Builds a mission .scx in a folder used by this request only (output/building/<random>/), keeps it in
    /// the player's store, then deletes the build folder. Two players making the same mission number, race
    /// and type at the same moment no longer write the same file in a shared output/ folder.
    /// </summary>
    private static (Dictionary<int, string> Corners, long Size) BuildAndStoreMission(
        string workspaceRoot, string userId, string scenarioId, MissionSpecBuilder.MissionSpec spec,
        string baseMapsDir, string? wavDir, string? deployDir, string fileName, IReadOnlyList<string>? recentMaps = null)
    {
        // A Storage pool map is downloaded the first time it is used. If that fails, the mission is built
        // on one of our original maps with the same tileset instead of failing (T022).
        if (OnlineMapPool.IsCacheDir(workspaceRoot, baseMapsDir) && !OnlineMapPool.EnsureMap(workspaceRoot, spec.BaseMap))
        {
            string originalDir = Path.Combine(workspaceRoot, "base_maps", "original");
            string? tileset = BaseMapCatalog.Load(baseMapsDir)?.Maps.FirstOrDefault(m => m.File == spec.BaseMap)?.Tileset;
            string stand = PickStandInOriginal(originalDir, tileset, recentMaps);
            Console.WriteLine($"[맵 풀] {spec.BaseMap}을 받지 못해 오리지널 맵 {stand}로 미션을 만듭니다.");
            spec.BaseMap = stand;
            baseMapsDir = originalDir;
        }
        // A base map StarCraft opens but our reader cannot (protected maps with bogus header or CHK section
        // sizes, such as Arcadia II 2.02) would end the request with a 500. Build on a stand-in instead.
        if (!CanReadBaseMap(Path.Combine(baseMapsDir, spec.BaseMap), out string? readError))
        {
            UnreadableMaps[spec.BaseMap] = readError ?? "";
            string originalDir = Path.Combine(workspaceRoot, "base_maps", "original");
            string? tileset = BaseMapCatalog.Load(baseMapsDir)?.Maps.FirstOrDefault(m => m.File == spec.BaseMap)?.Tileset;
            var avoid = (recentMaps ?? Array.Empty<string>()).Append(spec.BaseMap).ToList();
            string stand = PickStandInOriginal(originalDir, tileset, avoid);
            Console.WriteLine($"[맵 선택] 기본 맵 {spec.BaseMap}을 읽을 수 없어({readError}) 오리지널 맵 {stand}로 미션을 만듭니다.");
            spec.BaseMap = stand;
            baseMapsDir = originalDir;
        }
        string buildDir = Path.Combine(workspaceRoot, "output", "building", Guid.NewGuid().ToString("N"));
        try
        {
            var (builtPath, corners) = MissionSpecBuilder.BuildFromSpec(
                spec, baseMapsDir, buildDir, wavDir: wavDir, deployDir: null, randomizeCorners: true);
            // Copied and recorded in one step, so a reset of another account (which may remove the folder, T036)
            // never comes between them.
            if (deployDir != null)
                DeployedMissionLog.Deploy(workspaceRoot, userId, scenarioId, deployDir, builtPath);
            return (corners, MirrorMissionToScenarioStore(workspaceRoot, userId, scenarioId, builtPath, fileName));
        }
        finally
        {
            try { if (Directory.Exists(buildDir)) Directory.Delete(buildDir, recursive: true); }
            catch (Exception ex) { Console.WriteLine($"[미션 파일] 임시 폴더를 지우지 못했습니다 ({buildDir}): {ex.Message}"); }
        }
    }

    // Local mode: campaign/ folder. Online with Supabase: also the private "missions" Storage bucket.
    private static long MirrorMissionToScenarioStore(string workspaceRoot, string userId, string scenarioId, string builtScxPath, string fileName) =>
        StrategicMapEngine.GetStore(workspaceRoot).SaveMissionFile(userId, scenarioId, builtScxPath, fileName);

    private static byte[] ReadRequestBytesLimited(Stream stream, int maxBytes)
    {
        using var ms = new MemoryStream();
        byte[] buffer = new byte[65536];
        int read;
        int total = 0;
        while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
        {
            total += read;
            if (total > maxBytes)
                throw new InvalidDataException($"업로드 파일 크기가 허용 한도({maxBytes / (1024 * 1024)}MB)를 초과했습니다.");
            ms.Write(buffer, 0, read);
        }
        return ms.ToArray();
    }

    /// <summary>
    /// The StarCraft campaign folder inside Maps, created if needed. The Maps folder itself is never
    /// created: if it is missing, StarCraft is not installed there (or the setting is wrong), so the
    /// mission stays in output/ and the warning says why.
    /// </summary>
    private static string? TryEnsureDeployDir(ServerSettings s, string deployDir, out string? warning)
    {
        warning = null;
        if (!Directory.Exists(s.MapsPath))
        {
            warning = $"StarCraft Maps 폴더({s.MapsPath})가 없어 미션을 StarCraft에 복사하지 못했습니다 (화면에서 내려받기는 됩니다). 환경 설정에서 StarCraft의 Maps 폴더를 지정해 주세요.";
            Console.WriteLine($"[WARN] {warning}");
            return null;
        }
        try
        {
            Directory.CreateDirectory(deployDir);
            return deployDir;
        }
        catch (Exception ex)
        {
            warning = $"맵 배포 폴더({deployDir})에 접근할 수 없어 미션을 StarCraft에 복사하지 못했습니다 (화면에서 내려받기는 됩니다): {ex.Message}";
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
        Path.Combine(s.ReplaysPath, "LastReplay.rep");

    private static string GetDeployDir(ServerSettings s, string deployFolder) => Path.Combine(s.MapsPath, deployFolder);

    private static bool _debugMode;
    private static WebApplication? _app;

    public static bool IsOnlineCloudMode
    {
        get
        {
            string? explicitFlag = Environment.GetEnvironmentVariable("SCX_ONLINE_MODE");
            if (!string.IsNullOrWhiteSpace(explicitFlag))
                return string.Equals(explicitFlag.Trim(), "true", StringComparison.OrdinalIgnoreCase) || explicitFlag.Trim() == "1";

            if (!string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("K_SERVICE")) ||
                !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("RENDER")) ||
                !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("FLY_APP_NAME")) ||
                !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("RAILWAY_ENVIRONMENT")))
                return true;

            string bind = (Environment.GetEnvironmentVariable("SCX_BIND_HOST") ?? "localhost").Trim();
            return bind is "+" or "*" or "0.0.0.0";
        }
    }

    private static void DebugLog(string message)
    {
        if (_debugMode)
            Console.WriteLine($"[DEBUG {DateTime.Now:HH:mm:ss}] {message}");
    }

    // Readable values for debug/perf logs (instead of True/False).
    private static string AiLogLabel(bool usedAi, string? model) =>
        usedAi ? $"사용({(string.IsNullOrWhiteSpace(model) ? "모델 미상" : model)})" : "미사용(내장 템플릿)";

    private static string MapLogLabel(bool simulated) =>
        simulated ? "생략(베이스 맵 없음 · 디버그 모의 진행)" : "실제 .scx 생성";

    /// <summary>
    /// The last battle result shown on the battlefield panel, one file per account (T035): the local player keeps
    /// campaign/live_battlefield.json, other accounts have their own under campaign/users. Every read, write and delete
    /// goes through <see cref="LiveBattlefieldLock"/>, so two requests never open the file at once.
    /// </summary>
    internal static string LiveBattlefieldPath(string workspaceRoot, string userId) =>
        !IsOnlineCloudMode && userId == LocalFileCampaignStore.DefaultLocalUserId
            ? Path.Combine(workspaceRoot, "campaign", "live_battlefield.json")
            : Path.Combine(workspaceRoot, "campaign", "users", LocalFileCampaignStore.SanitizeUserId(userId), "live_battlefield.json");

    private static readonly object LiveBattlefieldLock = new();

    private static void WriteLiveBattlefield(string path, JsonObject snapshot)
    {
        lock (LiveBattlefieldLock)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllText(path, snapshot.ToJsonString(PrettyJson), Encoding.UTF8);
        }
    }

    private static JsonObject? ReadLiveBattlefield(string path)
    {
        lock (LiveBattlefieldLock)
        {
            if (!File.Exists(path)) return null;
            try { return JsonNode.Parse(File.ReadAllText(path, Encoding.UTF8))?.AsObject(); }
            catch { return null; }
        }
    }

    private static bool DeleteLiveBattlefield(string path)
    {
        lock (LiveBattlefieldLock)
        {
            if (!File.Exists(path)) return false;
            try { File.Delete(path); return true; } catch { return false; }
        }
    }

    private static string? QueryValue(HttpContext ctx, string key) =>
        ctx.Request.Query.TryGetValue(key, out var v) ? v.ToString() : null;

    public static void Run(string workspaceRoot, int port = 5050, bool debugMode = false)
    {
        _debugMode = debugMode;
        string webRoot = Path.Combine(workspaceRoot, "client");
        string statePath = Path.Combine(workspaceRoot, "campaign", "campaign_state.json");
        string settingsPath = Path.Combine(workspaceRoot, "campaign", "settings.json");
        string replaysDir = Path.Combine(workspaceRoot, "campaign", "replays");
        Directory.CreateDirectory(replaysDir);

        var settings = LoadSettings(settingsPath);

        if (AuthSessionService.IsSupabaseStoreEnabled)
        {
            StrategicMapEngine.SetCustomStore(
                new SupabaseCampaignStore(workspaceRoot, AuthSessionService.SupabaseUrl, AuthSessionService.SupabaseServiceRoleKey));
        }

        string bindHost = (Environment.GetEnvironmentVariable("SCX_BIND_HOST") ?? "localhost").Trim();
        if (string.IsNullOrWhiteSpace(bindHost)) bindHost = "localhost";
        bool bindAll = bindHost is "+" or "*" or "0.0.0.0";
        string url = $"http://{bindHost}:{port}/";

        // Kestrel (ASP.NET Core shared framework). Replaces System.Net.HttpListener, whose managed
        // Linux implementation crashes when a connection is already queued during Start()
        // (e.g. Cloud Run's startup TCP probe).
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { ContentRootPath = workspaceRoot });
        builder.Logging.ClearProviders();
        builder.Logging.AddSimpleConsole(o => o.SingleLine = true);
        builder.Logging.SetMinimumLevel(LogLevel.Warning);
        builder.WebHost.ConfigureKestrel(o =>
        {
            o.AddServerHeader = false;
            // HandleRequest uses synchronous stream I/O; each request already runs on its own thread-pool work item.
            o.AllowSynchronousIO = true;
            o.Limits.MaxRequestBodySize = 64L * 1024 * 1024;
            if (bindAll)
                o.ListenAnyIP(port);
            else if (IPAddress.TryParse(bindHost, out var ip))
                o.Listen(ip, port);
            else
                o.ListenLocalhost(port);
        });
        var app = builder.Build();
        _app = app;

        app.Run(ctx =>
        {
            try
            {
                HandleRequest(ctx, workspaceRoot, webRoot, statePath, settingsPath, replaysDir);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[ERR] {ex.Message}");
                if (!ctx.Response.HasStarted)
                {
                    try { WriteJson(ctx.Response, 500, new { ok = false, error = ex.Message }); } catch { }
                }
            }
            return Task.CompletedTask;
        });

        app.Start();

        Console.WriteLine($"StarCraft Infinity Server running at {url} (debug={_debugMode}, online={IsOnlineCloudMode}, storage={StrategicMapEngine.GetStore(workspaceRoot).ProviderName}, serverAi={AiRuntimePolicy.HasServerManagedAi()})");
        Console.WriteLine($"  Workspace: {workspaceRoot}");
        if (!IsOnlineCloudMode)
        {
            Console.WriteLine($"  Settings: {settingsPath}");
            Console.WriteLine($"  Replay watch: {GetLastReplayPath(settings)}");
            Console.WriteLine($"  Deploy dir: {Path.Combine(settings.MapsPath, DeployFolderPrefix + "<시나리오>")}");
        }
        Console.WriteLine("Press Ctrl+C to stop.");

        // Blocks until Ctrl+C / SIGTERM (Cloud Run shutdown) or /api/shutdown.
        app.WaitForShutdown();
    }

    private static void HandleRequest(
        HttpContext ctx,
        string workspaceRoot,
        string webRoot,
        string statePath,
        string settingsPath,
        string replaysDir)
    {
        string path = ctx.Request.Path.Value ?? "/";
        string method = ctx.Request.Method.ToUpperInvariant();

        if (method == "OPTIONS")
        {
            ctx.Response.StatusCode = 204;
            ctx.Response.Headers.Append("Access-Control-Allow-Origin", "*");
            ctx.Response.Headers.Append("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
            ctx.Response.Headers.Append("Access-Control-Allow-Headers", "Content-Type, Authorization, X-User-Id, X-Guest-Id, X-AI-Provider, X-AI-Model, X-AI-Key, X-AI-BaseUrl");
            return;
        }

        string userId = ResolveRequestUserId(ctx.Request);
        // Online there is no shared single-player save: every account and guest browser is separate.
        bool isLocalUser = !IsOnlineCloudMode && userId == LocalFileCampaignStore.DefaultLocalUserId;
        if (!isLocalUser)
        {
            // The legacy campaign_state.json belongs to the local single player only;
            // anyone else gets a private copy so nobody reads or overwrites another player's state.
            string legacyDir = Path.Combine(workspaceRoot, "campaign", "users", LocalFileCampaignStore.SanitizeUserId(userId));
            statePath = Path.Combine(legacyDir, "legacy_state.json");
        }

        // An online request with no guest id gets a throwaway identity; refuse to save anything under it.
        if (IsOnlineCloudMode && method == "POST" && path.StartsWith("/api/", StringComparison.Ordinal)
            && !path.StartsWith("/api/auth/", StringComparison.Ordinal)
            && userId.StartsWith(AuthSessionService.GuestUserPrefix + "anon-", StringComparison.Ordinal))
        {
            WriteJson(ctx.Response, 401, new { ok = false, error = "로그인하거나 게스트 식별자를 보내야 합니다. 페이지를 새로고침해 주세요." });
            return;
        }
        var settings = LoadSettings(settingsPath);
        string lastReplayPath = GetLastReplayPath(settings);
        // Local only: online the server cannot see the player's PC, so these stay null.
        bool? mapsDirExists = IsOnlineCloudMode ? null : Directory.Exists(settings.MapsPath);
        bool? installDirExists = IsOnlineCloudMode ? null : Directory.Exists(settings.InstallPath);

        // Cloud Run reserves paths ending in "z" (e.g. /healthz), so /health is the public alias.
        if (method == "GET" && (path == "/health" || path == "/healthz"))
        {
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                status = "healthy",
                version = GetAppVersion(workspaceRoot),
                onlineMode = IsOnlineCloudMode,
                storage = StrategicMapEngine.GetStore(workspaceRoot).ProviderName,
                serverManagedAi = AiRuntimePolicy.HasServerManagedAi()
            });
            return;
        }

        if (method == "GET" && path == "/api/auth/config")
        {
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                onlineMode = IsOnlineCloudMode,
                supabaseEnabled = AuthSessionService.IsSupabaseAuthEnabled,
                supabaseUrl = AuthSessionService.SupabaseUrl,
                supabaseAnonKey = AuthSessionService.SupabaseAnonKey,
                devAuthEnabled = AuthSessionService.IsDevAuthEnabled,
                storageProvider = StrategicMapEngine.GetStore(workspaceRoot).ProviderName
            });
            return;
        }

        if (method == "GET" && path == "/api/auth/me")
        {
            var authUser = AuthSessionService.ResolveRequestUser(ctx.Request);
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                authenticated = authUser.Authenticated,
                user = authUser,
                storageProvider = StrategicMapEngine.GetStore(workspaceRoot).ProviderName
            });
            return;
        }

        if (method == "POST" && path == "/api/auth/dev-login")
        {
            if (!AuthSessionService.IsDevAuthEnabled)
            {
                WriteJson(ctx.Response, 403, new { ok = false, error = "프로덕션 Supabase Auth 모드에서는 로컬 테스트 로그인을 사용할 수 없습니다." });
                return;
            }
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body) ? new JsonObject() : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());
            string? name = req["displayName"]?.GetValue<string>();
            string? email = req["email"]?.GetValue<string>();
            var (token, user) = AuthSessionService.CreateDevSession(name, email);
            WriteJson(ctx.Response, 200, new { ok = true, token, user });
            return;
        }

        if (method == "POST" && path == "/api/auth/logout")
        {
            string? authHdr = ctx.Request.Headers.Authorization.ToString();
            if (!string.IsNullOrWhiteSpace(authHdr) && authHdr.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
                AuthSessionService.RevokeDevToken(authHdr["Bearer ".Length..].Trim());
            WriteJson(ctx.Response, 200, new { ok = true });
            return;
        }

        if (method == "POST" && path == "/api/auth/sync-guest")
        {
            var authUser = AuthSessionService.ResolveRequestUser(ctx.Request);
            if (!authUser.Authenticated || authUser.UserId == LocalFileCampaignStore.DefaultLocalUserId)
            {
                WriteJson(ctx.Response, 401, new { ok = false, error = "로그인 후 게스트 진행 데이터를 동기화할 수 있습니다." });
                return;
            }
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body) ? new JsonObject() : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());
            bool overwrite = req["overwrite"]?.GetValue<bool>() ?? false;

            var migrated = new List<string>();
            var localStore = new LocalFileCampaignStore(workspaceRoot);
            foreach (var scDef in StrategicMapEngine.ListScenarioDefinitions(workspaceRoot))
            {
                var guestWorld = localStore.LoadWorldState(LocalFileCampaignStore.DefaultLocalUserId, scDef.Id);
                if (guestWorld == null) continue;
                var existingCloud = StrategicMapEngine.LoadWorldState(workspaceRoot, scDef.Id, authUser.UserId);
                if (existingCloud != null && !overwrite) continue;

                var guestChoices = localStore.LoadChoices(LocalFileCampaignStore.DefaultLocalUserId, scDef.Id);
                var guestChronicle = localStore.LoadChronicle(LocalFileCampaignStore.DefaultLocalUserId, scDef.Id);
                StrategicMapEngine.SaveWorldState(workspaceRoot, guestWorld, authUser.UserId);
                StrategicMapEngine.SaveChoices(workspaceRoot, guestChoices, authUser.UserId);
                StrategicMapEngine.SaveChronicle(workspaceRoot, guestChronicle, authUser.UserId);
                migrated.Add(scDef.Id);
            }
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                userId = authUser.UserId,
                migratedScenarios = migrated,
                message = migrated.Count > 0
                    ? $"게스트 진행 데이터 {migrated.Count}개 시나리오를 계정으로 동기화했습니다."
                    : "새로 동기화할 게스트 진행 데이터가 없습니다."
            });
            return;
        }

        if (method == "GET" && path == "/api/ai-quota")
        {
            var q = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, consumeQuota: false);
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                userId,
                mode = q.Mode,
                byokActive = q.ByokActive,
                quotaExceeded = q.QuotaExceeded,
                userDailyLimit = q.UserDailyLimit,
                userUsedToday = q.UserUsedToday,
                userRemainingToday = Math.Max(0, q.UserDailyLimit - q.UserUsedToday),
                globalDailyLimit = q.GlobalDailyLimit,
                globalUsedToday = q.GlobalUsedToday,
                globalRemainingToday = Math.Max(0, q.GlobalDailyLimit - q.GlobalUsedToday),
                notice = q.Notice
            });
            return;
        }

        if (method == "POST" && path == "/api/shutdown")
        {
            if (IsOnlineCloudMode)
            {
                WriteJson(ctx.Response, 403, new { ok = false, error = "온라인 클라우드 서버 모드에서는 원격 종료가 비활성화되어 있습니다." });
                return;
            }
            Console.WriteLine("Shutdown requested by client. Closing server...");
            WriteJson(ctx.Response, 200, new { ok = true, message = "StarCraft Infinity 서버를 종료합니다." });
            System.Threading.Tasks.Task.Run(async () =>
            {
                await System.Threading.Tasks.Task.Delay(250);
                try { _app?.Lifetime.StopApplication(); } catch { Environment.Exit(0); }
            });
            return;
        }

        if (method == "GET" && path == "/api/base-maps")
        {
            var (bmDir, bmFiles, isOrig) = FindBaseMaps(workspaceRoot, settings);
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                isOriginal = isOrig,
                baseMapsDir = bmDir ?? "",
                count = bmFiles.Count,
                maps = bmFiles
            });
            return;
        }

        if (method == "GET" && (path == "/api/missions/download" || path.StartsWith("/api/missions/", StringComparison.OrdinalIgnoreCase)))
        {
            string? dlScenarioId = QueryValue(ctx, "scenarioId");
            string? dlFile = QueryValue(ctx, "file");
            if (string.IsNullOrWhiteSpace(dlFile) && path.StartsWith("/api/missions/", StringComparison.OrdinalIgnoreCase))
            {
                var segs = path.Split('/', StringSplitOptions.RemoveEmptyEntries);
                // /api/missions/{scenarioId}/{fileName}
                if (segs.Length == 4)
                {
                    dlScenarioId = Uri.UnescapeDataString(segs[2]);
                    dlFile = Uri.UnescapeDataString(segs[3]);
                }
            }

            string safeFile = Path.GetFileName(dlFile ?? "");
            if (string.IsNullOrWhiteSpace(safeFile) || !safeFile.EndsWith(".scx", StringComparison.OrdinalIgnoreCase))
            {
                WriteJson(ctx.Response, 400, new { ok = false, error = "유효한 .scx 파일명을 지정해 주세요." });
                return;
            }

            string? resolvedScx = null;
            if (!string.IsNullOrWhiteSpace(dlScenarioId))
                resolvedScx = StrategicMapEngine.GetStore(workspaceRoot).ResolveMissionFilePath(userId, dlScenarioId, safeFile);
            if (resolvedScx == null && isLocalUser)
            {
                string outPath = Path.Combine(workspaceRoot, "output", safeFile);
                if (File.Exists(outPath)) resolvedScx = outPath;
            }

            if (resolvedScx == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"미션 파일(.scx)을 찾을 수 없습니다: {safeFile}" });
                return;
            }

            byte[] scxBytes = File.ReadAllBytes(resolvedScx);
            string sha256 = Convert.ToHexString(SHA256.HashData(scxBytes)).ToLowerInvariant();
            ctx.Response.StatusCode = 200;
            ctx.Response.ContentType = "application/octet-stream";
            ctx.Response.Headers.Append("Content-Disposition", $"attachment; filename=\"{safeFile}\"");
            ctx.Response.Headers.Append("X-Content-Sha256", sha256);
            ctx.Response.Headers.Append("Cache-Control", "no-store");
            ctx.Response.ContentLength = scxBytes.Length;
            ctx.Response.Body.Write(scxBytes, 0, scxBytes.Length);
            return;
        }

        if (method == "POST" && path == "/api/analyze-replay")
        {
            const int MaxRepBytes = 10 * 1024 * 1024;
            try
            {
                byte[] repBytes;
                string repName = QueryValue(ctx, "fileName") ?? "uploaded.rep";
                string ct = (ctx.Request.ContentType ?? "").ToLowerInvariant();

                if (ct.Contains("application/json"))
                {
                    using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
                    string body = reader.ReadToEnd();
                    var req = JsonNode.Parse(body)?.AsObject();
                    string? b64 = req?["replayBase64"]?.GetValue<string>();
                    if (!string.IsNullOrWhiteSpace(req?["fileName"]?.GetValue<string>()))
                        repName = Path.GetFileName(req!["fileName"]!.GetValue<string>());
                    if (string.IsNullOrWhiteSpace(b64))
                    {
                        WriteJson(ctx.Response, 400, new { ok = false, error = "replayBase64 필드가 비어 있습니다." });
                        return;
                    }
                    repBytes = Convert.FromBase64String(b64);
                    if (repBytes.Length > MaxRepBytes)
                    {
                        WriteJson(ctx.Response, 413, new { ok = false, error = "리플레이 파일은 최대 10MB까지만 업로드할 수 있습니다." });
                        return;
                    }
                }
                else
                {
                    repBytes = ReadRequestBytesLimited(ctx.Request.Body, MaxRepBytes);
                }

                var report = ReplayAnalyzer.AnalyzeBytes(repBytes, repName);
                WriteJson(ctx.Response, 200, new { ok = true, report });
            }
            catch (Exception ex)
            {
                WriteJson(ctx.Response, 400, new { ok = false, error = $"리플레이 분석 실패: {ex.Message}" });
            }
            return;
        }

        if (method == "GET" && path == "/api/settings")
        {
            var safeOut = IsOnlineCloudMode ? CreateDefaultSettings() : settings;
            WriteJson(ctx.Response, 200, new { ok = true, onlineMode = IsOnlineCloudMode, settings = safeOut, defaultSettings = CreateDefaultSettings(), mapsDirExists, installDirExists });
            return;
        }

        if (method == "POST" && path == "/api/settings")
        {
            if (IsOnlineCloudMode)
            {
                WriteJson(ctx.Response, 200, new
                {
                    ok = true,
                    localOnly = true,
                    message = "환경 설정이 이 브라우저에 저장되었습니다."
                });
                return;
            }
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var incoming = JsonSerializer.Deserialize<ServerSettings>(
                body,
                ReadJson) ?? CreateDefaultSettings();

            if (string.IsNullOrWhiteSpace(incoming.InstallDir)) incoming.InstallDir = GetDefaultInstallDir();
            if (string.IsNullOrWhiteSpace(incoming.MapsDir)) incoming.MapsDir = GetDefaultMapsDir();
            if (string.IsNullOrWhiteSpace(incoming.ReplaysDir)) incoming.ReplaysDir = GetDefaultReplaysDir();
            if (string.IsNullOrWhiteSpace(incoming.DeployFolderName)) incoming.DeployFolderName = "TarosIV_Campaign";

            // 클라이언트 설정 화면에서 AI 항목이 빠졌으므로, 요청에 AI 필드가 없으면 기존 서버 AI 설정을 유지한다.
            bool bodyHasAiFields = false;
            try
            {
                using var doc = JsonDocument.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body);
                if (doc.RootElement.ValueKind == JsonValueKind.Object)
                {
                    foreach (var prop in doc.RootElement.EnumerateObject())
                    {
                        if (prop.Name.StartsWith("ai", StringComparison.OrdinalIgnoreCase)) { bodyHasAiFields = true; break; }
                    }
                }
            }
            catch (JsonException) { }
            if (!bodyHasAiFields)
            {
                incoming.AiProvider = settings.AiProvider;
                incoming.AiModel = settings.AiModel;
                incoming.AiApiKey = settings.AiApiKey;
                incoming.AiBaseUrl = settings.AiBaseUrl;
                incoming.AiSendMapImage = settings.AiSendMapImage;
            }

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
                settings = AiRuntimePolicy.RedactForClient(incoming),
                defaultSettings = CreateDefaultSettings(),
                mapsDirExists = IsOnlineCloudMode ? (bool?)null : Directory.Exists(incoming.MapsPath),
                installDirExists = IsOnlineCloudMode ? (bool?)null : Directory.Exists(incoming.InstallPath),
                message = "서버 환경 설정이 저장되었습니다."
            });
            return;
        }

        if (IsOnlineCloudMode && method == "POST" && (path == "/api/test-ai" || path == "/api/list-ai-models"))
        {
            // Developer tools: online they would let anyone spend the server AI key or probe other keys.
            WriteJson(ctx.Response, 403, new { ok = false, error = "온라인 서버에서는 AI 연결 테스트를 사용할 수 없습니다." });
            return;
        }

        if (method == "POST" && path == "/api/test-ai")
        {
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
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
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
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
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var previewReq = string.IsNullOrWhiteSpace(body)
                ? new AiMissionDirector.MissionPreviewRequest()
                : (JsonSerializer.Deserialize<AiMissionDirector.MissionPreviewRequest>(body, ReadJson)
                    ?? new AiMissionDirector.MissionPreviewRequest());

            // Same player + same request (city, turn, situation) = the remembered AI answer, with no new AI call.
            string previewKey = PreviewCache.KeyFor(userId, previewReq);
            var res = PreviewCache.Get(previewKey);
            bool fromCache = res != null;
            string? previewNotice = null;
            if (res == null)
            {
                var aiResPrev = AiRuntimePolicy.ResolvePreview(ctx.Request, settings, userId);
                previewNotice = aiResPrev.Notice;
                res = AiMissionDirector.TryGenerateMissionPreview(workspaceRoot, aiResPrev.Settings, previewReq);
                PreviewCache.Put(previewKey, res);
            }
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                usedAi = res.UsedAi,
                provider = res.Provider,
                model = res.Model,
                archetypeLabel = res.ArchetypeLabel,
                overview = res.Overview,
                message = previewNotice ?? res.Note,
                cached = fromCache
            });
            return;
        }

        if (method == "GET" && path == "/api/scenarios")
        {
            bool includeFull = string.Equals(QueryValue(ctx, "full"), "true", StringComparison.OrdinalIgnoreCase);
            bool refresh = string.Equals(QueryValue(ctx, "refresh"), "true", StringComparison.OrdinalIgnoreCase);
            var defs = StrategicMapEngine.ListScenarioDefinitions(workspaceRoot, bypassCache: refresh);
            var list = defs.Select(sc =>
            {
                var ws = StrategicMapEngine.LoadWorldState(workspaceRoot, sc.Id, userId);
                return new
                {
                    id = sc.Id,
                    name = sc.Name,
                    kind = sc.Kind,
                    arc = sc.Arc,
                    description = sc.Description,
                    deployFolder = ScenarioDeployFolder(sc, sc.Id),
                    factionCount = sc.Factions.Count,
                    nodeCount = sc.Nodes.Count,
                    hasProgress = ws != null,
                    completed = ws?.EndingReached == true,
                    completedMissions = ws?.CompletedMissions ?? 0,
                    missionLimit = ws?.MissionLimit ?? "10",
                    playerRace = ws?.PlayerRace ?? "",
                    turnNumber = ws?.TurnNumber ?? 0,
                    definition = includeFull ? StrategicMapEngine.LoadRawScenarioJson(workspaceRoot, sc.Id) : null
                };
            }).ToList();

            WriteJson(ctx.Response, 200, new { ok = true, scenarios = list });
            return;
        }

        // A continent's map file for the screen (T048, P013): /api/scenarios/{scenarioId}/continents/{index}.
        // Only letters, digits, _ and - in the id and digits in the index (no path tricks); a file the server would
        // not use itself (missing, unreadable, broken map) is a 404, so the screen draws the same map the server uses.
        if (method == "GET" && path.StartsWith("/api/scenarios/", StringComparison.Ordinal) && path.Contains("/continents/", StringComparison.Ordinal))
        {
            var m = System.Text.RegularExpressions.Regex.Match(path, @"^/api/scenarios/([A-Za-z0-9_-]{1,64})/continents/([0-9]{1,3})$");
            if (!m.Success)
            {
                WriteJson(ctx.Response, 400, new { ok = false, error = "대륙 지도 주소가 올바르지 않습니다." });
                return;
            }
            string contScenario = StrategicMapEngine.SanitizeId(m.Groups[1].Value);
            int contIndex = int.Parse(m.Groups[2].Value, System.Globalization.CultureInfo.InvariantCulture);
            if (StrategicMapEngine.LoadScenario(workspaceRoot, contScenario) == null || StrategicMapEngine.LoadContinentMap(workspaceRoot, contScenario, contIndex) == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"대륙 지도가 없습니다: {contScenario} {contIndex}" });
                return;
            }
            byte[] contBytes = File.ReadAllBytes(StrategicMapEngine.ContinentFilePath(workspaceRoot, contScenario, contIndex));
            ctx.Response.StatusCode = 200;
            ctx.Response.ContentType = "application/json; charset=utf-8";
            ctx.Response.Headers.Append("Access-Control-Allow-Origin", "*");
            ctx.Response.ContentLength = contBytes.Length;
            ctx.Response.Body.Write(contBytes, 0, contBytes.Length);
            return;
        }

        if (method == "GET" && path == "/api/scenario-state")
        {
            string scenarioId = StrategicMapEngine.SanitizeId(QueryValue(ctx, "scenarioId") ?? "taros_iv");
            var sc = StrategicMapEngine.LoadScenario(workspaceRoot, scenarioId);
            if (sc == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"시나리오 정의를 찾을 수 없습니다: {scenarioId}" });
                return;
            }
            var world = StrategicMapEngine.LoadWorldState(workspaceRoot, scenarioId, userId);
            sc = StrategicMapEngine.ForWorld(workspaceRoot, sc, world); // the campaign's continent map (T048)
            var choices = StrategicMapEngine.LoadChoices(workspaceRoot, scenarioId, userId);
            var chronicle = StrategicMapEngine.LoadChronicle(workspaceRoot, scenarioId, userId);
            MapSituationReport? mapReport = null;
            if (world != null)
            {
                mapReport = MapTopologyAnalyzer.Analyze(sc, world);
                if (world.CurrentTurnPlan == null && !world.EndingReached)
                {
                    var aiResSt = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, consumeQuota: true);
                    world.CurrentTurnPlan = TurnDirector.GenerateTurnPlan(workspaceRoot, aiResSt.Settings, sc, world, choices, chronicle);
                    StrategicMapEngine.SaveWorldState(workspaceRoot, world, userId);
                }
            }
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                userId,
                scenarioId,
                deployFolder = ScenarioDeployFolder(sc, scenarioId),
                hasProgress = world != null,
                worldState = world,
                choices,
                chronicle,
                turnPlan = world?.CurrentTurnPlan,
                mapReport
            });
            return;
        }

        if (method == "POST" && path == "/api/generate-turn-plan")
        {
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body)
                ? new JsonObject()
                : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());

            string scenarioId = StrategicMapEngine.SanitizeId(req["scenarioId"]?.GetValue<string>() ?? "taros_iv");
            string? mapImageBase64 = req["mapImageBase64"]?.GetValue<string>();
            var sc = StrategicMapEngine.LoadScenario(workspaceRoot, scenarioId);
            var world = StrategicMapEngine.LoadWorldState(workspaceRoot, scenarioId, userId);
            if (sc == null || world == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = "진행 중인 시나리오 상태를 찾을 수 없습니다." });
                return;
            }
            sc = StrategicMapEngine.ForWorld(workspaceRoot, sc, world); // T048
            var choices = StrategicMapEngine.LoadChoices(workspaceRoot, scenarioId, userId);
            var chronicle = StrategicMapEngine.LoadChronicle(workspaceRoot, scenarioId, userId);
            var aiResTp = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, consumeQuota: true);
            var turnPlan = TurnDirector.GenerateTurnPlan(workspaceRoot, aiResTp.Settings, sc, world, choices, chronicle, mapImageBase64);
            world.CurrentTurnPlan = turnPlan;
            StrategicMapEngine.SaveWorldState(workspaceRoot, world, userId);

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                turnPlan,
                worldState = world,
                choices,
                chronicle,
                mapReport = MapTopologyAnalyzer.Analyze(sc, world)
            });
            return;
        }

        if (method == "GET" && path == "/api/state")
        {
            var aiInfo = AiRuntimePolicy.DescribeAvailability(settings);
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
                settings = AiRuntimePolicy.RedactForClient(settings),
                ai = new { available = aiInfo.Available, provider = aiInfo.Provider, sendMapImage = aiInfo.SendMapImage },
                defaultSettings = CreateDefaultSettings(),
                mapsDirExists,
                installDirExists,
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
                using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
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

            if (!string.IsNullOrWhiteSpace(targetScenarioId))
            {
                deleted += StrategicMapEngine.ResetScenarioState(workspaceRoot, targetScenarioId, userId);
            }
            else
            {
                foreach (var scDef in StrategicMapEngine.ListScenarioDefinitions(workspaceRoot))
                    deleted += StrategicMapEngine.ResetScenarioState(workspaceRoot, scDef.Id, userId);
            }

            // Local build, any account: delete only the mission files this account deployed for the
            // scenario being reset. Other scenarios share the deploy folder (T018).
            if (!IsOnlineCloudMode)
            {
                deleted += DeployedMissionLog.DeleteFor(workspaceRoot, userId,
                    string.IsNullOrWhiteSpace(targetScenarioId) ? null : targetScenarioId);
                // The scenario's own Maps folder goes too when only our mission files were in it (T036).
                var resetDefs = StrategicMapEngine.ListScenarioDefinitions(workspaceRoot)
                    .Where(d => string.IsNullOrWhiteSpace(targetScenarioId) || d.Id.Equals(targetScenarioId, StringComparison.OrdinalIgnoreCase))
                    .ToList();
                var resetFolders = resetDefs.Select(d => ScenarioDeployFolder(d, d.Id)).ToList();
                if (resetDefs.Count == 0 && !string.IsNullOrWhiteSpace(targetScenarioId)) resetFolders.Add(ScenarioDeployFolder(null, targetScenarioId));
                var resetSettings = LoadSettings(settingsPath);
                foreach (string folder in resetFolders.Distinct(StringComparer.OrdinalIgnoreCase))
                    deleted += DeployedMissionLog.RemoveScenarioFolder(workspaceRoot, GetDeployDir(resetSettings, folder));
            }

            if (shouldResetServerFiles && DeleteLiveBattlefield(LiveBattlefieldPath(workspaceRoot, userId))) deleted++;

            if (isLocalUser && shouldResetServerFiles)
            {
                DeletePattern(replaysDir, "*.rep");
                DeletePattern(replaysDir, "*.analysis.json");
                DeletePattern(Path.Combine(workspaceRoot, "campaign", "generated_specs"), "*.json");
                DeletePattern(Path.Combine(workspaceRoot, "output"), "*.scx");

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
                Directory.CreateDirectory(Path.GetDirectoryName(statePath)!);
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
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body)
                ? new JsonObject()
                : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());

            bool enableVoice = req["enableVoice"]?.GetValue<bool>() ?? false;
            var state = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();
            state["enableVoice"] = enableVoice;
            Directory.CreateDirectory(Path.GetDirectoryName(statePath)!);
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
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body)
                ? new JsonObject()
                : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());

            string scenarioId = StrategicMapEngine.SanitizeId(req["scenarioId"]?.GetValue<string>() ?? "taros_iv");
            string rawRace = req["race"]?.GetValue<string>() ?? "Zerg";
            string playerRace = NormalizeRace(rawRace);
            string missionLimitRaw = req["missionLimit"]?.ToString() ?? "10";
            int? missionLimit = int.TryParse(missionLimitRaw, out int ml) && ml > 0 ? ml : null;
            bool enableVoice = req["enableVoice"]?.GetValue<bool>() ?? false;
            string? mapImageBase64 = req["mapImageBase64"]?.GetValue<string>();

            var (baseMapsDir, allBaseMaps, _) = FindBaseMaps(workspaceRoot, settings);
            bool simulateMapBuild = allBaseMaps.Count == 0;
            if (simulateMapBuild && !_debugMode)
            {
                WriteJson(ctx.Response, 500, new { ok = false, error = MissingBaseMapsError });
                return;
            }

            var scDef = StrategicMapEngine.LoadScenario(workspaceRoot, scenarioId);
            if (scDef == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"시나리오 정본(scenario.json)을 찾을 수 없습니다: {scenarioId}" });
                return;
            }

            var swTotal = Stopwatch.StartNew();
            var aiResStart = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, consumeQuota: true);
            var effStartSettings = aiResStart.Settings;
            // Initialize per-scenario Single Source of Truth + generate Turn 1 Holistic TurnPlan
            var (world, choices, chronicle) = StrategicMapEngine.InitializeCampaign(workspaceRoot, scDef, playerRace, missionLimitRaw, enableVoice, userId);
            scDef = StrategicMapEngine.ForWorld(workspaceRoot, scDef, world); // T048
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
            }
            world.SelectedNodeId = chosenOffer.NodeId;
            foreach (var n in world.Nodes) n.Flashpoint = n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase);

            var startNodeDef = scDef.Nodes.FirstOrDefault(n => n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase));
            var (pickedBaseMap, baseMapReason) = simulateMapBuild
                ? ("(debug_mock_map).scx", "디버그 모의 (맵 없음)")
                : PickBaseMap(baseMapsDir, allBaseMaps, null, startNodeDef, chosenOffer.MissionType, Random.Shared.Next(1 << 20),
                    1, StrategicMapEngine.ParseNumericLimit(world.MissionLimit));
            string missionId = "EP01_M01";
            string fileName = MissionFileName(1, playerRace, chosenOffer.MissionType);
            string deployFolder = ScenarioDeployFolder(scDef, scenarioId);
            string deployDir = GetDeployDir(settings, deployFolder);

            swStep.Restart();
            var compiled = MissionSpecCompiler.Compile(
                workspaceRoot, effStartSettings, scDef, world, chosenOffer,
                missionId, fileName, pickedBaseMap,
                missionNum: 1, missionLimit: missionLimit);
            long aiCompileMs = swStep.ElapsedMilliseconds;
            var spec = compiled.Spec;
            var aiResult = compiled.AiCreative;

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
                var (okVoice, vDir, vMsg) = TryGenerateBriefingVoices(workspaceRoot, missionId, playerRace, spec, chosenOffer.EnemyRace1, chosenOffer.EnemyRace2, world.ActiveHero.Name, null);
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
            Console.WriteLine($"[성능] 캠페인 시작 ({scenarioId}) | 총 {totalMs}ms | 전황 분석 AI {turnDirectorMs}ms | 미션 브리핑 AI {aiCompileMs}ms | 음성 {voiceMs}ms | 맵 빌드 {scxBuildMs}ms | AI={AiLogLabel(turnPlan.UsedAi || aiResult.UsedAi, turnPlan.Model)}");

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
                Status = "ReadyToPlay"
            };
            var targetNodeRt = world.Nodes.FirstOrDefault(n => n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase));
            if (targetNodeRt != null) targetNodeRt.File = fileName;
            StrategicMapEngine.SaveWorldState(workspaceRoot, world, userId);

            // Sync legacy campaign_state.json for backwards compatibility (local single-user mode only)
            var state = isLocalUser ? SyncLegacyStateJson(statePath, world) : new JsonObject();

            DebugLog($"미션 시작: {missionId} | 시나리오={scenarioId} | 미션 유형={spec.MissionType} | 파일={fileName} | 시작 위치={p1Clock} | 종족={playerRace} | 난이도=Tier{compiled.DifficultyTier} | 전황 분석 AI={AiLogLabel(turnPlan.UsedAi, turnPlan.Model)} | 맵={MapLogLabel(simulateMapBuild)}{voiceNote}");
            string startMsg = simulateMapBuild
                ? (turnPlan.UsedAi || aiResult.UsedAi ? $"미션이 생성되었습니다. (AI: {turnPlan.Model} · 디버그 시뮬레이션)" : "미션이 생성되었습니다. (디버그 시뮬레이션 — 기본 맵 미설치)")
                : (turnPlan.UsedAi || aiResult.UsedAi ? $"미션이 생성되었습니다. (AI: {turnPlan.Model})" : "미션이 생성되었습니다.");

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                debug = _debugMode,
                simulated = simulateMapBuild,
                aiUsed = turnPlan.UsedAi || aiResult.UsedAi,
                aiProvider = turnPlan.UsedAi ? turnPlan.Provider : aiResult.Provider,
                aiModel = turnPlan.UsedAi ? turnPlan.Model : aiResult.Model,
                aiNote = aiResult.Note,
                missionId,
                missionTitle = spec.Title,
                missionType = spec.MissionType,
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
                aiQuotaExceeded = aiResStart.QuotaExceeded,
                aiNotice = aiResStart.Notice,
                perf = new { totalMs, turnDirectorMs, aiCompileMs, voiceMs, scxBuildMs },
                worldState = world,
                choices,
                chronicle,
                turnPlan,
                state
            });
            return;
        }

        if (method == "POST" && path == "/api/switch-race")
        {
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
                ?? "taros_iv");
            string newRace = NormalizeRace(req["race"]?.GetValue<string>() ?? "Terran");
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
                return;
            }

            var scDef = StrategicMapEngine.LoadScenario(workspaceRoot, scenarioId);
            if (scDef == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"시나리오 정본을 찾을 수 없습니다: {scenarioId}" });
                return;
            }

            var aiResSw = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, consumeQuota: true);
            var effSwSettings = aiResSw.Settings;
            var existingWorld = StrategicMapEngine.LoadWorldState(workspaceRoot, scenarioId, userId);
            string oldRace = existingWorld?.PlayerRace ?? NormalizeRace(legacyState["playerRace"]?.GetValue<string>() ?? "Terran");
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
                    world.CompletedMissions + 1, StrategicMapEngine.ParseNumericLimit(world.MissionLimit));
            if (!simulateMapBuild) RememberUsedMap(world.UsedMaps, pickedBaseMap);

            var compiled = MissionSpecCompiler.Compile(
                workspaceRoot, effSwSettings, scDef, world, chosenOffer,
                missionId, fileName, pickedBaseMap,
                missionNum: 1, missionLimit: missionLimit,
                previousBattleSummary: contextNote);
            var spec = compiled.Spec;
            var aiResult = compiled.AiCreative;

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
                var (okVoice, vDir, _) = TryGenerateBriefingVoices(workspaceRoot, missionId, newRace, spec, chosenOffer.EnemyRace1, chosenOffer.EnemyRace2, world.ActiveHero.Name, null);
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
                Status = "ReadyToPlay"
            };
            var tn = world.Nodes.FirstOrDefault(n => n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase));
            if (tn != null) tn.File = fileName;
            StrategicMapEngine.SaveWorldState(workspaceRoot, world, userId);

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
                aiProvider = turnPlan.UsedAi ? turnPlan.Provider : aiResult.Provider,
                aiModel = turnPlan.UsedAi ? turnPlan.Model : aiResult.Model,
                missionId,
                missionTitle = spec.Title,
                missionType = spec.MissionType,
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
            return;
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
                return;
            }

            var legacyState = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();
            string scenarioId = StrategicMapEngine.SanitizeId(
                reqBody?["scenarioId"]?.GetValue<string>()
                ?? QueryValue(ctx, "scenarioId")
                ?? legacyState["scenarioId"]?.GetValue<string>()
                ?? "taros_iv");

            var scDef = StrategicMapEngine.LoadScenario(workspaceRoot, scenarioId);
            var world = StrategicMapEngine.LoadWorldState(workspaceRoot, scenarioId, userId);
            if (scDef != null && world == null)
            {
                string fallbackRace = NormalizeRace(legacyState["playerRace"]?.GetValue<string>() ?? "Terran");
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
                    return;
                }

                if (repBytes.Length < 16 || repBytes.Length > 10 * 1024 * 1024)
                {
                    WriteJson(ctx.Response, 400, new { ok = false, error = "리플레이 파일 크기가 유효하지 않습니다 (최대 10MB)." });
                    return;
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
                    return;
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
                    return;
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
                    return;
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
                    message = $"리플레이({durationFormatted}, {apm} APM) 기록 완료. 승리 시에만 다음 미션이 생성됩니다.",
                    worldState = world,
                    state = legacyState
                });
                return;
            }

            if (scDef == null || world == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"시나리오 상태를 찾을 수 없습니다: {scenarioId}" });
                return;
            }

            // Update hero XP, level, stats & kills
            var (_, heroBaseDef, _, baseHpDef, baseArmorDef, baseDmgDef, _, _, _) =
                AiMissionDirector.GetScenarioHeroDefaults(scDef.Id, world.PlayerRace);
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
            var aiResComp = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, consumeQuota: !resolution.EndingReached);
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

            DebugLog($"미션 완료: {curId} | 시나리오={scDef.Id} | 턴={world.TurnNumber} | 점령=[{string.Join(", ", resolution.CapturedNodeNames)}] | 세력 간 교전={resolution.AiWarEvents.Count}건 | 다음 미션 후보={turnPlan?.MissionOffers.Count ?? 0}곳 | 전황 분석 AI={AiLogLabel(turnPlan?.UsedAi ?? false, turnPlan?.Model)}");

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
            return;
        }

        if (method == "POST" && path == "/api/generate-next-mission")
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

            var legacyState = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();

            string scenarioId = StrategicMapEngine.SanitizeId(
                reqBody?["scenarioId"]?.GetValue<string>()
                ?? QueryValue(ctx, "scenarioId")
                ?? legacyState["scenarioId"]?.GetValue<string>()
                ?? "taros_iv");

            string? reqNodeId = reqBody?["nodeId"]?.GetValue<string>() ?? QueryValue(ctx, "nodeId");
            string missionLimitRaw = reqBody?["missionLimit"]?.ToString() ?? QueryValue(ctx, "missionLimit") ?? "10";
            string? enableVoiceQs = reqBody?["enableVoice"] != null
                ? reqBody["enableVoice"]!.ToString()
                : QueryValue(ctx, "enableVoice");

            var scDef = StrategicMapEngine.LoadScenario(workspaceRoot, scenarioId);
            var world = StrategicMapEngine.LoadWorldState(workspaceRoot, scenarioId, userId);
            if (scDef == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"시나리오 정본을 찾을 수 없습니다: {scenarioId}" });
                return;
            }
            if (world == null)
            {
                string fallbackRace = NormalizeRace(legacyState["playerRace"]?.GetValue<string>() ?? "Terran");
                (world, _, _) = StrategicMapEngine.InitializeCampaign(workspaceRoot, scDef, fallbackRace, missionLimitRaw, legacyState["enableVoice"]?.GetValue<bool>() ?? false, userId);
            }
            scDef = StrategicMapEngine.ForWorld(workspaceRoot, scDef, world); // T048

            if (enableVoiceQs != null)
                world.EnableVoice = string.Equals(enableVoiceQs, "true", StringComparison.OrdinalIgnoreCase);

            var choices = StrategicMapEngine.LoadChoices(workspaceRoot, scDef.Id, userId);
            var chronicle = StrategicMapEngine.LoadChronicle(workspaceRoot, scDef.Id, userId);
            var aiResNext = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, consumeQuota: true);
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
                return;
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

            world.SelectedNodeId = chosenOffer.NodeId;
            foreach (var n in world.Nodes) n.Flashpoint = n.Id.Equals(chosenOffer.NodeId, StringComparison.OrdinalIgnoreCase);

            var (baseMapsDir, allBaseMaps, _) = FindBaseMaps(workspaceRoot, settings);
            bool simulateMapBuild = allBaseMaps.Count == 0;
            if (simulateMapBuild && !_debugMode)
            {
                WriteJson(ctx.Response, 500, new { ok = false, error = MissingBaseMapsError });
                return;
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
                    nextNum, missionLimit);
            if (!simulateMapBuild) RememberUsedMap(world.UsedMaps, nextBaseMap);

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
                previousBattleSummary: prevSummary);
            long nextAiCompileMs = swNextStep.ElapsedMilliseconds;
            var spec = compiled.Spec;
            var aiResult = compiled.AiCreative;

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
                var (okVoice, vDir, vMsg) = TryGenerateBriefingVoices(workspaceRoot, nextId, world.PlayerRace, spec, chosenOffer.EnemyRace1, chosenOffer.EnemyRace2, world.ActiveHero.Name, null);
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
            Console.WriteLine($"[성능] 다음 미션 생성 ({scDef.Id}/{nextId}) | 총 {nextTotalMs}ms | 미션 브리핑 AI {nextAiCompileMs}ms | 음성 {nextVoiceMs}ms | 맵 빌드 {nextScxBuildMs}ms | AI={AiLogLabel(aiResult.UsedAi, aiResult.Model)}");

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

            var syncedState = isLocalUser ? SyncLegacyStateJson(statePath, world) : new JsonObject();

            DebugLog($"다음 미션 생성: {nextId} | 시나리오={scDef.Id} | 미션 유형={spec.MissionType} | 파일={newFile} | 대상 도시={chosenOffer.NodeName} | 시작 위치={p1Clock} | 난이도=Tier{compiled.DifficultyTier} | 미션 브리핑 AI={AiLogLabel(aiResult.UsedAi, aiResult.Model)} | 맵={MapLogLabel(simulateMapBuild)}{voiceNote}");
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
                aiQuotaExceeded = aiResNext.QuotaExceeded,
                aiNotice = aiResNext.Notice,
                perf = new { totalMs = nextTotalMs, aiCompileMs = nextAiCompileMs, voiceMs = nextVoiceMs, scxBuildMs = nextScxBuildMs },
                worldState = world,
                choices,
                chronicle,
                turnPlan = world.CurrentTurnPlan,
                state = syncedState
            });
            return;
        }

        // Static file serving from client/
        string relPath = path == "/" ? "index.html" : path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
        string fullPath = Path.GetFullPath(Path.Combine(webRoot, relPath));
        if (!fullPath.StartsWith(Path.GetFullPath(webRoot), StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
        {
            ctx.Response.StatusCode = 404;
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
        ctx.Response.ContentLength = bytes.Length;
        ctx.Response.Body.Write(bytes, 0, bytes.Length);
    }

    private static JsonObject SyncLegacyStateJson(string statePath, CampaignWorldState world)
    {
        var state = File.Exists(statePath)
            ? (JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))?.AsObject() ?? new JsonObject())
            : new JsonObject();

        state["scenarioId"] = world.ScenarioId;
        state["playerRace"] = world.PlayerRace;
        state["enableVoice"] = world.EnableVoice;
        state["campaignPhase"] = world.CampaignPhase;
        state["activeHero"] = new JsonObject
        {
            ["id"] = world.ActiveHero.Id,
            ["name"] = world.ActiveHero.Name,
            ["title"] = world.ActiveHero.Title,
            ["race"] = world.ActiveHero.Race,
            ["status"] = world.ActiveHero.Status,
            ["level"] = world.ActiveHero.Level,
            ["xp"] = world.ActiveHero.Xp,
            ["nextXp"] = world.ActiveHero.NextXp,
            ["hp"] = world.ActiveHero.Hp,
            ["armor"] = world.ActiveHero.Armor,
            ["damage"] = world.ActiveHero.Damage,
            ["kills"] = world.ActiveHero.Kills
        };
        state["fallenHeroes"] = new JsonArray();
        int? numLim = StrategicMapEngine.ParseNumericLimit(world.MissionLimit);
        state["campaignProgress"] = new JsonObject
        {
            ["completed"] = world.CompletedMissions,
            ["limit"] = numLim.HasValue ? JsonValue.Create(numLim.Value) : JsonValue.Create("infinite"),
            ["endingReached"] = world.EndingReached,
            ["lastTerritoryEvent"] = world.LastTerritoryEvent
        };
        if (world.CurrentMission != null)
        {
            state["currentMission"] = new JsonObject
            {
                ["id"] = world.CurrentMission.Id,
                ["title"] = world.CurrentMission.Title,
                ["file"] = world.CurrentMission.File,
                ["specFile"] = world.CurrentMission.SpecFile,
                ["baseMap"] = world.CurrentMission.BaseMap,
                ["startClock"] = world.CurrentMission.StartClock,
                ["race"] = world.CurrentMission.Race,
                ["nodeId"] = world.CurrentMission.NodeId,
                ["nodeName"] = world.CurrentMission.NodeName,
                ["missionType"] = world.CurrentMission.MissionType,
                ["battleType"] = world.CurrentMission.BattleType,
                ["objectives"] = new JsonObject
                {
                    ["primary"] = world.CurrentMission.PrimaryObjective ?? "",
                    ["optional"] = world.CurrentMission.OptionalObjective ?? ""
                },
                ["generatedAtUtc"] = world.CurrentMission.GeneratedAtUtc,
                ["status"] = world.CurrentMission.Status
            };
        }
        var histArr = new JsonArray();
        foreach (var h in world.History)
        {
            histArr.Add(new JsonObject
            {
                ["missionId"] = h.MissionId,
                ["title"] = h.Title,
                ["replayFile"] = h.ReplayFile,
                ["duration"] = h.Duration,
                ["apm"] = h.Apm,
                ["outcome"] = h.Outcome
            });
        }
        state["history"] = histArr;
        var usedArr = new JsonArray();
        foreach (var u in world.UsedMaps) usedArr.Add(u);
        state["usedMaps"] = usedArr;
        state["version"] = (state["version"]?.GetValue<int>() ?? 4) + 1;

        Directory.CreateDirectory(Path.GetDirectoryName(statePath)!);
        File.WriteAllText(statePath, state.ToJsonString(PrettyJson), Encoding.UTF8);
        return state;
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

            var speakSteps = spec.Briefing.Steps.Where(s => s.Action == "speak" && !s.Continued).ToList();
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
                // Enemy leaders (T033) speak with their own race's voice.
                string preset = speakSteps[i].Speaker is "enemy" or "enemy1" or "enemy2"
                    ? (speakSteps[i].Race switch { "Terran" => "terran_radio", "Protoss" => "protoss_psi", _ => "zerg_queen" })
                    : speakSteps[i].Speaker == "adjutant" || (speakSteps[i].Speaker != "ally" && speakSteps[i].Slot == 0) ? cmdrPreset : heroPreset;
                string text = !string.IsNullOrWhiteSpace(speakSteps[i].VoiceText) ? speakSteps[i].VoiceText!
                    : i < lines.Count ? lines[i] : "Orders confirmed. Move out.";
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

    private static void WriteJson(HttpResponse res, int statusCode, object payload)
    {
        res.StatusCode = statusCode;
        res.ContentType = "application/json; charset=utf-8";
        res.Headers.Append("Access-Control-Allow-Origin", "*");
        byte[] bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload, PrettyJson));
        res.ContentLength = bytes.Length;
        res.Body.Write(bytes, 0, bytes.Length);
    }
}
