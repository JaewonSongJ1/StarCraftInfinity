using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace ScxTool;

/// <summary>
/// Builds the official map pool (T021): tournament maps published by mappers, which the player keeps in
/// zip files. They are never committed; the pool lives in work/base_maps/official (Git-ignored) locally and
/// in a private Supabase bucket online (T022).
///
/// Which maps go in is decided by a list, not here: StarCraftInfinity-MapGenerator's
/// data/official_maps_distinct.json (one entry per distinct map, with its zip, entry, SHA-256, tier and
/// suggested mission types). A listed map is still left out, with the reason in import_report.json, when
///   - its zip or zip entry is missing, or the bytes' SHA-256 differs from the list
///   - it is an original StarCraft map (.scm): the missions use Brood War units and settings
///   - its file name is not safe on disk
///   - the archive or scenario.chk does not open (protected maps that our reader cannot parse)
///   - it is not a Brood War map: VER 205/206, or TYPE "RAWB" with an older VER (T098: Circuit Breakers 1.0
///     says VER 59 but is a Brood War map; a mission is written as VER 206 anyway)
///   - a test mission (human, computer and rescue players) does not build on it
/// Maps that are not in the list never go in. The zips are only read.
/// </summary>
public static class OfficialMapImporter
{
    public const string PoolFolderName = "official";
    public const string ReportFileName = "import_report.json";

    public sealed class Report
    {
        /// <summary>Per list, in the order given: how many maps it lists and how many came in from it.</summary>
        public List<ListCount> Lists { get; set; } = new();
        public int Listed { get; set; }
        public int Imported { get; set; }
        public long ImportedBytes { get; set; }
        public Dictionary<string, int> ImportedByTier { get; set; } = new();
        public Dictionary<string, int> RejectedByReason { get; set; } = new();
        public List<string> Rejected { get; set; } = new();
        public Dictionary<string, string> SourceOf { get; set; } = new();
    }

    public sealed class ListCount
    {
        public string List { get; set; } = "";
        public int Listed { get; set; }
        public int Imported { get; set; }
    }

    static OfficialMapImporter()
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
    }

    /// <summary>"cp949" → code page 949; other names as .NET knows them. UTF-8 when absent.</summary>
    private static Encoding ZipNameEncoding(string? name)
    {
        if (string.IsNullOrWhiteSpace(name)) return new UTF8Encoding(false);
        string n = name.Trim().ToLowerInvariant();
        if (n.StartsWith("cp") && int.TryParse(n[2..], out int cp)) return Encoding.GetEncoding(cp);
        return Encoding.GetEncoding(n);
    }

    private static string? Str(JsonNode? n, string key) => n?[key] is JsonValue v && v.TryGetValue(out string? s) ? s : null;
    private static int? Int(JsonNode? n, string key) => n?[key] is JsonValue v && v.TryGetValue(out int i) ? i : null;
    private static bool? Bool(JsonNode? n, string key) => n?[key] is JsonValue v && v.TryGetValue(out bool b) ? b : null;

    /// <summary>
    /// Imports the maps of one or more lists (official_maps_distinct.json, community_maps_distinct.json, ...)
    /// into <paramref name="outDir"/> as one pool, replacing the maps of the last import there, and writes
    /// one catalog.json (with each list's tier, suggested missions, start locations and origin) and
    /// import_report.json. A map whose SHA-256 or file name an earlier list (or earlier in the same list)
    /// already brought is left out: the first one stays (T028).
    /// </summary>
    public static Report ImportFromLists(IReadOnlyList<string> listPaths, string outDir)
    {
        var report = new Report();
        void Reject(string source, string reason)
        {
            report.RejectedByReason[reason] = report.RejectedByReason.GetValueOrDefault(reason) + 1;
            report.Rejected.Add($"{source} — {reason}");
        }

        string scratch = Path.Combine(Path.GetTempPath(), "sci-official-import-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(scratch);
        var zips = new Dictionary<string, ZipArchive?>(StringComparer.OrdinalIgnoreCase);
        var accepted = new List<(string File, byte[] Bytes, JsonNode Item, string Source, string Title, string Sha)>();
        try
        {
          foreach (string rawListPath in listPaths)
          {
            string listPath = Path.GetFullPath(rawListPath);
            var root = JsonNode.Parse(File.ReadAllText(listPath, Encoding.UTF8))
                       ?? throw new InvalidDataException("empty map list: " + listPath);
            string archiveRoot = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(listPath)!, Str(root, "archiveRoot") ?? "."));
            int indexBase = Int(root, "entryIndexBase") ?? 0;
            Encoding nameEncoding = ZipNameEncoding(Str(root, "zipLegacyEncoding"));
            var maps = root["maps"] as JsonArray ?? throw new InvalidDataException($"the map list {listPath} has no \"maps\" array");
            var count = new ListCount { List = listPath, Listed = maps.Count };
            report.Lists.Add(count);
            report.Listed += maps.Count;
            int acceptedBefore = accepted.Count;

            foreach (var item in maps)
            {
                if (item == null) continue;
                string file = Str(item, "file") ?? "";
                var src = item["source"];
                string archive = Str(src, "archive") ?? "";
                string entryName = Str(src, "entryName") ?? "";
                string source = $"{archive}/{entryName}";

                string zipPath = Path.GetFullPath(Path.Combine(archiveRoot, archive));
                if (!zips.TryGetValue(zipPath, out var zip))
                {
                    try { zip = File.Exists(zipPath) ? ZipFile.Open(zipPath, ZipArchiveMode.Read, nameEncoding) : null; }
                    catch { zip = null; }
                    zips[zipPath] = zip;
                }
                if (zip == null) { Reject(source, "zip 파일이 없거나 열리지 않음"); continue; }
                if (accepted.Any(a => string.Equals(a.File, file, StringComparison.OrdinalIgnoreCase)))
                { Reject(source, "앞 목록에 같은 파일 이름의 맵이 있음"); continue; }

                string Norm(string s) => s.Replace('\\', '/');
                int idx = (Int(src, "entryIndex") ?? -1) - indexBase;
                var entry = idx >= 0 && idx < zip.Entries.Count && Norm(zip.Entries[idx].FullName) == Norm(entryName)
                    ? zip.Entries[idx]
                    : zip.Entries.FirstOrDefault(e => Norm(e.FullName) == Norm(entryName));
                if (entry == null) { Reject(source, "zip 안에서 맵을 찾지 못함"); continue; }

                byte[] bytes;
                using (var ms = new MemoryStream())
                {
                    using (var es = entry.Open()) es.CopyTo(ms);
                    bytes = ms.ToArray();
                }
                string sha = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
                if (!string.Equals(sha, Str(item, "sha256"), StringComparison.OrdinalIgnoreCase)) { Reject(source, "SHA-256이 목록과 다름"); continue; }
                if (accepted.Any(a => a.Sha == sha)) { Reject(source, "앞 목록에 같은 맵(SHA-256)이 있음"); continue; }

                if (string.Equals(Str(item, "format"), "scm", StringComparison.OrdinalIgnoreCase)
                    || entryName.EndsWith(".scm", StringComparison.OrdinalIgnoreCase))
                { Reject(source, "오리지널 스타크래프트 맵(.scm)"); continue; }
                if (!OnlineMapPool.IsSafeMapName(file))
                { Reject(source, "파일 이름을 쓸 수 없음 (빈 이름, 금지 문자)"); continue; }
                if (MapTerrainStats.LeftOutByUser(file) is { } userReason) { Reject(source, userReason); continue; }   // T118

                string? reason = Evaluate(bytes, scratch, out string mapTitle);
                if (reason != null) { Reject(source, reason); continue; }
                accepted.Add((file, bytes, item, source, mapTitle, sha));
            }
            count.Imported = accepted.Count - acceptedBefore;
          }

            Directory.CreateDirectory(outDir);
            // Replace only the maps of the last import (its catalog): any other .scx in the folder stays and
            // is left out of the new catalog (T026).
            var previous = BaseMapCatalog.Load(outDir)?.Maps.Select(m => m.File).Where(OnlineMapPool.IsSafeMapName).ToList()
                           ?? new List<string>();
            foreach (var old in previous)
            {
                string oldPath = Path.Combine(outDir, old);
                if (File.Exists(oldPath)) File.Delete(oldPath);
                string oldLayers = Path.Combine(outDir, TerrainLayers.FileFor(old));   // T057
                if (File.Exists(oldLayers)) File.Delete(oldLayers);
            }
            var strays = Directory.GetFiles(outDir, "*.scx").Select(Path.GetFileName).Cast<string>()
                .Where(f => !accepted.Any(a => string.Equals(a.File, f, StringComparison.OrdinalIgnoreCase))).ToList();
            if (strays.Count > 0)
                Console.WriteLine($"[공식 맵] 지난 목록에 없던 .scx {strays.Count}개는 지우지 않고 새 목록에서 뺍니다: {string.Join(", ", strays.Take(5))}");
            foreach (var a in accepted)
            {
                File.WriteAllBytes(Path.Combine(outDir, a.File), a.Bytes);
                report.SourceOf[a.File] = a.Source;
                report.Imported++;
                report.ImportedBytes += a.Bytes.Length;
                string tier = Str(a.Item, "tier") ?? "unranked";
                report.ImportedByTier[tier] = report.ImportedByTier.GetValueOrDefault(tier) + 1;
            }

            var catalog = BaseMapCatalog.Build(outDir, accepted.Select(a => a.File));
            var byFile = accepted.ToDictionary(a => a.File, StringComparer.OrdinalIgnoreCase);
            foreach (var m in catalog.Maps)
            {
                if (!byFile.TryGetValue(m.File, out var a)) continue;
                ApplyListInfo(m, a.Item, a.Source, a.Title);
            }
            catalog.GeneratedBy = "ScxTool import-official-maps (" + string.Join(", ", listPaths.Select(Path.GetFileName)) + ")";
            BaseMapCatalog.Save(outDir, catalog);
            File.WriteAllText(Path.Combine(outDir, ReportFileName),
                JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }),
                new UTF8Encoding(false));
            return report;
        }
        finally
        {
            foreach (var z in zips.Values) z?.Dispose();
            try { Directory.Delete(scratch, recursive: true); } catch { /* temp folder, best effort */ }
        }
    }

    /// <summary>Copies what the list knows and our reader does not into the catalog entry.</summary>
    private static void ApplyListInfo(BaseMapCatalog.Entry m, JsonNode item, string source, string mapTitle)
    {
        string? listTitle = Str(item, "title");
        if (string.IsNullOrWhiteSpace(m.Title)) m.Title = !string.IsNullOrWhiteSpace(listTitle) ? listTitle! : mapTitle;
        m.ListTitle = listTitle;
        m.Tier = Str(item, "tier") ?? "unranked";
        m.SuggestedMissions = (item["suggestedMissions"] as JsonArray)?.Select(x => x?.GetValue<string>() ?? "").Where(s => s.Length > 0).ToList()
                              ?? new List<string>();
        // Start spots and their count come from the map (BaseMapCatalog.Analyze), not from the list (T029).
        m.FourCorners = Bool(item, "fourCorners");
        m.AllGroundConnected = Bool(item, "allGroundConnected");
        m.EqualMainResources = Bool(item, "equalMainResources");
        m.Sha256 = Str(item, "sha256");
        m.Source = source;
        m.Origin = Str(item["source"], "origin");
        m.OriginPath = Str(item["source"], "originPath");
    }

    /// <summary>Checks one listed map. Returns null when a mission can be built on it, else the reason.</summary>
    private static string? Evaluate(byte[] bytes, string scratchDir, out string title)
    {
        title = "";
        ChkDocument doc;
        string tmp = Path.Combine(scratchDir, Guid.NewGuid().ToString("N") + ".scx");
        try
        {
            File.WriteAllBytes(tmp, bytes);
            doc = ChkDocument.Parse(MpqArchive.Open(tmp).ReadFile(@"staredit\scenario.chk"));
        }
        catch
        {
            TryDelete(tmp);
            return "열 수 없음 (깨졌거나 보호된 맵)";
        }

        try
        {
            byte[]? ver = doc.GetSectionData("VER ");
            ushort v = ver != null && ver.Length >= 2 ? BitConverter.ToUInt16(ver, 0) : (ushort)0;
            if (v != 205 && v != 206 && !BroodWarType(doc)) return $"Brood War 맵 정보가 아님 (VER {v})";
            title = ReadTitle(doc);
            string? rich = RichResources(doc);
            if (rich != null) return rich;
            string? buildError = TryTestBuild(tmp, scratchDir);
            return buildError == null ? null : "시험 미션을 만들 수 없음: " + buildError;
        }
        finally
        {
            TryDelete(tmp);
        }
    }

    /// <summary>TYPE "RAWB": the map says it is a Brood War map, whatever its VER (T098).</summary>
    private static bool BroodWarType(ChkDocument doc)
    {
        byte[]? type = doc.GetSectionData("TYPE");
        return type != null && type.Length >= 4 && Encoding.ASCII.GetString(type, 0, 4) == "RAWB";
    }

    /// <summary>Mineral fields above this hold more than any official map's (189 of 190 are at most 1,600).</summary>
    public const int MaxAverageMinerals = 3000;
    /// <summary>Gas per geyser at the start bases above this is a high-resource map.</summary>
    public const int MaxAverageStartGas = 10000;

    /// <summary>
    /// "무한·고자원 맵" when the mineral fields hold more than <see cref="MaxAverageMinerals"/> on average
    /// (mineral walls of 64 or less left out) or the geysers at the playable starts more than
    /// <see cref="MaxAverageStartGas"/>: a scenario mission on endless resources looks out of place (T030).
    /// </summary>
    internal static string? RichResources(ChkDocument doc)
    {
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        var minerals = units.Where(u => u.UnitId is 176 or 177 or 178 && u.ResourceAmount > 64).ToList();
        if (minerals.Count > 0)
        {
            double avg = minerals.Average(m => (double)m.ResourceAmount);
            if (avg > MaxAverageMinerals) return $"무한·고자원 맵 (미네랄 덩이당 평균 {MaxAverageMinerals:N0} 초과)";
        }
        var starts = MissionSpecBuilder.PlayableStarts(units);
        var gas = units.Where(u => u.UnitId == 188
                                   && starts.Any(st => Math.Sqrt(Math.Pow(u.X - st.X, 2) + Math.Pow(u.Y - st.Y, 2)) <= 12 * 32)).ToList();
        if (gas.Count > 0)
        {
            double avg = gas.Average(g => (double)g.ResourceAmount);
            if (avg > MaxAverageStartGas) return $"무한·고자원 맵 (시작 위치 가스 평균 {MaxAverageStartGas:N0} 초과)";
        }
        // Mains far richer than the standard (T118): only once the user has confirmed the list.
        if (MapResourceStats.LeaveOutClear && MapResourceStats.Verdict(MapResourceStats.Measure(doc)) is { Level: MapResourceStats.Level.Clear } v)
            return "무한·고자원 맵 (" + v.Reason + ")";
        // Normal fields, but far too many of them (T037).
        byte[]? dim = doc.GetSectionData("DIM ");
        int w = dim != null && dim.Length >= 4 ? BitConverter.ToUInt16(dim, 0) : 0, h = dim != null && dim.Length >= 4 ? BitConverter.ToUInt16(dim, 2) : 0;
        double startFields = starts.Count > 0
            ? starts.Average(st => minerals.Count(m => Math.Sqrt(Math.Pow(m.X - st.X, 2) + Math.Pow(m.Y - st.Y, 2)) <= 12 * 32))
            : 0;
        return BaseMapCatalog.DenseResources(startFields, minerals.Count, w, h);
    }

    private static void TryDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { /* temp file */ }
    }

    /// <summary>
    /// Builds the pool check's mission of every checked type on the map (random corners each time) and checks
    /// it as check-mission does, terrain included when the tileset files are here (T029): a map with no room
    /// for a base and its squads near its starts is left out. Returns null when all went well, else the error.
    /// </summary>
    private static string? TryTestBuild(string mapPath, string scratchDir)
    {
        string outDir = Path.Combine(scratchDir, "build-" + Guid.NewGuid().ToString("N"));
        var savedOut = Console.Out;
        try
        {
            foreach (string type in MissionCheck.CheckedTypes)
            {
                var spec = MissionCheck.SampleSpec(Path.GetFileName(mapPath), type, $"test_{type}.scx");
                Console.SetOut(TextWriter.Null); // the builder prints a line per mission
                var (outPath, corners) = MissionSpecBuilder.BuildFromSpec(spec, Path.GetDirectoryName(mapPath)!, outDir, randomizeCorners: true);
                Console.SetOut(savedOut);
                if (corners.Count != spec.Players.Count) return "플레이어 위치를 정하지 못함";
                var problems = MissionCheck.Problems(outPath, mapPath);
                if (problems.Count > 0) return $"{type}: " + string.Join("; ", problems.Distinct().Take(3));
            }
            return null;
        }
        catch (Exception ex)
        {
            return ex.GetType().Name + ": " + ex.Message;
        }
        finally
        {
            Console.SetOut(savedOut);
            try { if (Directory.Exists(outDir)) Directory.Delete(outDir, recursive: true); } catch { /* temp */ }
        }
    }

    /// <summary>Map title from STRx (UTF-8) or STR (Korean maps use CP949), for the catalog only.</summary>
    private static string ReadTitle(ChkDocument doc)
    {
        try
        {
            byte[]? sprp = doc.GetSectionData("SPRP");
            if (sprp == null || sprp.Length < 2) return "";
            int id = BitConverter.ToUInt16(sprp, 0);
            byte[]? strx = doc.GetSectionData("STRx");
            if (strx != null) return Clean(StrxTable.Parse(strx).Get(id));
            byte[]? str = doc.GetSectionData("STR ");
            if (str == null || str.Length < 2 || id < 1) return "";
            int count = BitConverter.ToUInt16(str, 0);
            if (id > count || 2 + id * 2 > str.Length) return "";
            int off = BitConverter.ToUInt16(str, id * 2);
            if (off >= str.Length) return "";
            int end = Array.IndexOf(str, (byte)0, off);
            if (end < 0) end = str.Length;
            byte[] raw = str[off..end];
            string text;
            try { text = new UTF8Encoding(false, true).GetString(raw); }
            catch (DecoderFallbackException) { text = Encoding.GetEncoding(949).GetString(raw); }
            return Clean(text);
        }
        catch
        {
            return "";
        }
    }

    // Map titles carry colour codes (bytes below 0x20); drop them.
    private static string Clean(string s) => new string(s.Where(c => c >= ' ').ToArray()).Trim();
}
