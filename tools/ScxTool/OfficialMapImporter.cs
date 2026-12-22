using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace ScxTool;

/// <summary>
/// Builds the official map pool (T021): tournament maps published by mappers, which the player keeps in
/// zip files. They are never committed; the pool lives in work/base_maps/official (Git-ignored) locally and
/// in a private Supabase bucket online (T022).
///
/// A map is kept only when a mission can be built on it:
///   - a Brood War map (.scx with VER 205/206). .scm (original StarCraft) maps are left out: the missions
///     use Brood War units and settings.
///   - the archive and scenario.chk open (protected maps that our reader cannot parse are left out)
///   - 64 to 256 tiles on each side
///   - at least 2 start locations, and start locations plus free expansions of at least 4, so every
///     mission corner (SW, NW, NE, SE) lands on a real base
///   - a test mission (human, computer and rescue players) builds on it without an error
/// Maps with the same terrain (tileset, size and tiles), such as the observer "(Ob)" copy of a map, are
/// kept once; the copy without "(Ob)" wins.
/// </summary>
public static class OfficialMapImporter
{
    public const string PoolFolderName = "official";

    public sealed class Report
    {
        public int Scanned { get; set; }
        public int Imported { get; set; }
        public long ImportedBytes { get; set; }
        public Dictionary<string, int> RejectedByReason { get; set; } = new();
        public List<string> Rejected { get; set; } = new();
        public Dictionary<string, string> SourceOf { get; set; } = new();
    }

    private sealed record Candidate(string Source, string BaseName, byte[] Bytes, string TerrainKey, int Starts, string Title);

    static OfficialMapImporter()
    {
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
    }

    public static Report Import(IEnumerable<string> zipPaths, string outDir)
    {
        var report = new Report();
        var byTerrain = new Dictionary<string, Candidate>();
        string scratch = Path.Combine(Path.GetTempPath(), "sci-official-import-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(scratch);

        void Reject(string source, string reason)
        {
            report.RejectedByReason[reason] = report.RejectedByReason.GetValueOrDefault(reason) + 1;
            report.Rejected.Add($"{source} — {reason}");
        }

        try
        {
            foreach (string zipPath in zipPaths)
            {
                using var zip = ZipFile.OpenRead(zipPath);
                foreach (var entry in zip.Entries)
                {
                    string ext = Path.GetExtension(entry.Name).ToLowerInvariant();
                    if (ext != ".scx" && ext != ".scm") continue;
                    report.Scanned++;
                    string source = Path.GetFileName(zipPath) + "/" + entry.FullName;
                    if (ext == ".scm") { Reject(source, "오리지널 스타크래프트 맵(.scm)"); continue; }

                    byte[] bytes;
                    using (var ms = new MemoryStream())
                    {
                        using var es = entry.Open();
                        es.CopyTo(ms);
                        bytes = ms.ToArray();
                    }

                    string baseName = Path.GetFileNameWithoutExtension(entry.Name);
                    var (cand, reason) = Evaluate(source, baseName, bytes, scratch);
                    if (cand == null) { Reject(source, reason!); continue; }

                    if (byTerrain.TryGetValue(cand.TerrainKey, out var kept))
                    {
                        if (VariantRank(cand.BaseName) < VariantRank(kept.BaseName))
                        {
                            byTerrain[cand.TerrainKey] = cand;
                            Reject(kept.Source, "같은 지형의 맵이 이미 있음");
                        }
                        else
                        {
                            Reject(source, "같은 지형의 맵이 이미 있음");
                        }
                        continue;
                    }
                    byTerrain[cand.TerrainKey] = cand;
                }
            }

            Directory.CreateDirectory(outDir);
            foreach (var old in Directory.GetFiles(outDir, "*.scx")) File.Delete(old);

            var titles = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var c in byTerrain.Values.OrderBy(c => c.Source, StringComparer.Ordinal))
            {
                string name = $"({c.Starts}){AsciiName(c.BaseName)}_{c.TerrainKey[..6]}.scx";
                File.WriteAllBytes(Path.Combine(outDir, name), c.Bytes);
                titles[name] = string.IsNullOrWhiteSpace(c.Title) ? c.BaseName : c.Title;
                report.SourceOf[name] = c.Source;
                report.Imported++;
                report.ImportedBytes += c.Bytes.Length;
            }

            BaseMapCatalog.Write(outDir, titles, quiet: true);
            File.WriteAllText(Path.Combine(outDir, "import_report.json"),
                JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }),
                new UTF8Encoding(false));
            return report;
        }
        finally
        {
            try { Directory.Delete(scratch, recursive: true); } catch { /* temp folder, best effort */ }
        }
    }

    // Among maps with the same terrain the plain release wins over its variants: "(Ob)" observer copies and
    // other suffixes in brackets such as "(Tr)" or "(n)".
    private static int VariantRank(string name)
    {
        string rest = System.Text.RegularExpressions.Regex.Replace(name, @"^\(\d+\)", "");
        if (rest.Contains("(ob)", StringComparison.OrdinalIgnoreCase)) return 2;
        return rest.Contains('(') ? 1 : 0;
    }

    /// <summary>The player count a tournament map's file name declares, "(4)Python" → 4; null when it has none.</summary>
    public static int? DeclaredPlayers(string name)
    {
        var m = System.Text.RegularExpressions.Regex.Match(name, @"^\((\d)\)");
        return m.Success ? int.Parse(m.Groups[1].Value) : null;
    }

    /// <summary>File name part that is safe on every disk and in Storage object keys: ASCII letters, digits, '.', '-'.</summary>
    public static string AsciiName(string name)
    {
        var sb = new StringBuilder();
        // Drop the source's leading "(2)" player count; ours is put in front of the whole name.
        foreach (char ch in System.Text.RegularExpressions.Regex.Replace(name, @"^\(\d+\)", ""))
        {
            bool ok = ch is >= 'A' and <= 'Z' or >= 'a' and <= 'z' or >= '0' and <= '9' or '.' or '-';
            if (ok) sb.Append(ch);
            else if (sb.Length > 0 && sb[^1] != '_') sb.Append('_');
        }
        string s = sb.ToString().Trim('_', '.');
        if (s.Length > 40) s = s[..40].TrimEnd('_', '.');
        return s.Length == 0 ? "map" : s;
    }

    /// <summary>Checks one map. Returns the candidate, or null and the reason it cannot be used.</summary>
    private static (Candidate? Candidate, string? Reason) Evaluate(string source, string baseName, byte[] bytes, string scratchDir)
    {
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
            return (null, "열 수 없음 (깨졌거나 보호된 맵)");
        }

        try
        {
            byte[]? ver = doc.GetSectionData("VER ");
            ushort v = ver != null && ver.Length >= 2 ? BitConverter.ToUInt16(ver, 0) : (ushort)0;
            if (v != 205 && v != 206) return (null, $"Brood War 맵 정보가 아님 (VER {v})");

            byte[]? dim = doc.GetSectionData("DIM ");
            byte[]? era = doc.GetSectionData("ERA ");
            byte[]? mtxm = doc.GetSectionData("MTXM");
            if (dim == null || dim.Length < 4 || era == null || era.Length < 2 || mtxm == null)
                return (null, "필수 섹션 없음 (DIM/ERA/MTXM)");
            int w = BitConverter.ToUInt16(dim, 0), h = BitConverter.ToUInt16(dim, 2);
            if (w < 64 || h < 64 || w > 256 || h > 256) return (null, "맵 크기가 64~256 타일 밖");

            var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
            int starts = units.Count(u => u.UnitId == 214 && u.Owner < 8);
            if (starts < 2) return (null, "시작 위치가 2개 미만");
            // Extra start locations beyond the declared player count are observer or referee spots, often
            // walled off; a mission corner on one of them would strand that player.
            if (DeclaredPlayers(baseName) is int declared && declared != starts)
                return (null, "시작 위치 수가 맵 이름의 인원과 다름 (관전자 자리로 보임)");
            int spots = MissionSpecBuilder.ExpansionSpots(units, w * 32, h * 32).Count;
            if (starts + spots < 4) return (null, "시작 위치와 확장 기지를 합쳐 4곳 미만");

            string? buildError = TryTestBuild(tmp, scratchDir);
            if (buildError != null) return (null, "시험 미션을 만들 수 없음: " + buildError);

            using var sha = SHA256.Create();
            byte[] key = new byte[6 + mtxm.Length];
            BitConverter.GetBytes((ushort)(BitConverter.ToUInt16(era, 0) & 7)).CopyTo(key, 0);
            dim.AsSpan(0, 4).CopyTo(key.AsSpan(2));
            mtxm.CopyTo(key, 6);
            string terrainKey = Convert.ToHexString(sha.ComputeHash(key)).ToLowerInvariant();

            return (new Candidate(source, baseName, bytes, terrainKey, starts, ReadTitle(doc)), null);
        }
        finally
        {
            TryDelete(tmp);
        }
    }

    private static void TryDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { /* temp file */ }
    }

    /// <summary>Builds a small three-player mission on the map; returns null when it worked, else the error.</summary>
    private static string? TryTestBuild(string mapPath, string scratchDir)
    {
        string outDir = Path.Combine(scratchDir, "build-" + Guid.NewGuid().ToString("N"));
        try
        {
            var spec = new MissionSpecBuilder.MissionSpec
            {
                MissionId = "TEST",
                Title = "test",
                Description = "test",
                OutputFile = "test.scx",
                MissionType = "annihilation",
                BaseMap = Path.GetFileName(mapPath),
                StripResources = true,
                Objectives = { "test" },
                Forces = { new() { Name = "A", Allied = true }, new() { Name = "B" }, new() { Name = "C" } },
                Players =
                {
                    new() { Slot = 0, Type = "Human", Race = "Terran", Force = 0, Corner = "Random", Units = { new() { UnitId = 106 }, new() { UnitId = 0, Count = 6 } } },
                    new() { Slot = 1, Type = "Computer", Race = "Zerg", Force = 1, Corner = "Random", AiScript = "ZMCx", Units = { new() { UnitId = 131 }, new() { UnitId = 37, Count = 6 } } },
                    new() { Slot = 3, Type = "RescuePassive", Race = "Terran", Force = 0, Corner = "Random", Units = { new() { UnitId = 0, Count = 3 } } }
                },
                TypeConfig = { VictoryDestroyOwners = { 1 } }
            };
            var (outPath, corners) = MissionSpecBuilder.BuildFromSpec(spec, Path.GetDirectoryName(mapPath)!, outDir, randomizeCorners: true);
            var check = ChkDocument.Parse(MpqArchive.Open(outPath).ReadFile(@"staredit\scenario.chk"));
            if (check.GetSectionData("TRIG") == null) return "트리거 섹션 없음";
            return corners.Count == 3 ? null : "플레이어 위치를 정하지 못함";
        }
        catch (Exception ex)
        {
            return ex.GetType().Name + ": " + ex.Message;
        }
        finally
        {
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
