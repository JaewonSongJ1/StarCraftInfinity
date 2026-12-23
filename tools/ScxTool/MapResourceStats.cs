using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;

namespace ScxTool;

/// <summary>
/// T118: how rich a map's start bases are, in numbers, to tell maps built near endless (a main far beyond
/// 8 fields × 1,500 and 1-2 geysers × 5,000) from normal ones without looking at every minimap.
/// </summary>
public static class MapResourceStats
{
    /// <summary>A normal main base: 8 mineral fields of 1,500.</summary>
    public const int StandardMainMinerals = 12000;
    /// <summary>A normal main base: one geyser of 5,000.</summary>
    public const int StandardMainGas = 5000;
    /// <summary>The main base's reach from its start location, as the catalog counts it (12 tiles).</summary>
    public const int MainRadiusPx = 12 * 32;
    private const uint WallMineralMax = 64;

    public sealed class Stats
    {
        public string File { get; set; } = "";
        public int Width { get; set; }
        public int Height { get; set; }
        public int Starts { get; set; }
        /// <summary>Per start (average over the starts): mineral fields, minerals and gas within the main radius.</summary>
        public double MainFields { get; set; }
        public double MainMinerals { get; set; }
        public double MainGeysers { get; set; }
        public double MainGas { get; set; }
        /// <summary>The richest start's minerals and gas (a map can favour one start).</summary>
        public long MaxStartMinerals { get; set; }
        public long MaxStartGas { get; set; }
        /// <summary>Mineral fields within the main radii: largest and median amount.</summary>
        public int MainFieldMax { get; set; }
        public int MainFieldMedian { get; set; }
        public int MineralFields { get; set; }
        public long TotalMinerals { get; set; }
        public long TotalGas { get; set; }
        public double MineralsPerStart { get; set; }
        /// <summary>The main's minerals and gas against the standard 12,000 and 5,000, as one figure: (minerals/12,000 + gas/5,000) / 2.</summary>
        public double MainRatio { get; set; }
    }

    // ---- the verdict (T118): proposed values, not applied to the pool until the user confirms the list ----

    /// <summary>Clearly near-endless: the main's minerals and gas together this many times the standard.</summary>
    public const double ClearMainRatio = 2.5;
    /// <summary>Clearly near-endless: one start's main minerals this many times the standard 12,000.</summary>
    public const double ClearStartMineralsTimes = 3.0;
    /// <summary>Clearly near-endless: one mineral field of this much or more in a main.</summary>
    public const int ClearFieldMinerals = 5000;
    /// <summary>For the user to look at: the main's minerals and gas together this many times the standard.</summary>
    public const double BorderMainRatio = 1.6;
    /// <summary>For the user to look at: the main's minerals this many times the standard.</summary>
    public const double BorderMainMineralsTimes = 1.75;
    /// <summary>For the user to look at: the main's gas this many times the standard 5,000.</summary>
    public const double BorderMainGasTimes = 3.0;
    /// <summary>
    /// Off until the user has confirmed which maps go (T118): when on, the import leaves out the clear ones
    /// (OfficialMapImporter.RichResources). The verdict is in resource-stats either way.
    /// </summary>
    public const bool LeaveOutClear = false;

    public enum Level { Normal, Border, Clear }

    /// <summary>The verdict on a map's mains and why (Korean, for the report), or Normal and "".</summary>
    public static (Level Level, string Reason) Verdict(Stats s)
    {
        if (s.MainRatio >= ClearMainRatio) return (Level.Clear, $"본진 배율 {s.MainRatio:0.00} (기준 {ClearMainRatio})");
        if (s.MaxStartMinerals >= StandardMainMinerals * ClearStartMineralsTimes)
            return (Level.Clear, $"한 시작 위치 본진 미네랄 {s.MaxStartMinerals:N0} (기준 {StandardMainMinerals * ClearStartMineralsTimes:N0})");
        if (s.MainFieldMax >= ClearFieldMinerals) return (Level.Clear, $"본진 미네랄 덩어리 {s.MainFieldMax:N0} (기준 {ClearFieldMinerals:N0})");
        if (s.MainRatio >= BorderMainRatio) return (Level.Border, $"본진 배율 {s.MainRatio:0.00} (기준 {BorderMainRatio})");
        if (s.MainMinerals >= StandardMainMinerals * BorderMainMineralsTimes)
            return (Level.Border, $"본진 미네랄 {s.MainMinerals:N0} (기준 {StandardMainMinerals * BorderMainMineralsTimes:N0})");
        if (s.MainGas >= StandardMainGas * BorderMainGasTimes)
            return (Level.Border, $"본진 가스 {s.MainGas:N0} (기준 {StandardMainGas * BorderMainGasTimes:N0})");
        return (Level.Normal, "");
    }

    public static Stats Measure(ChkDocument doc, string file = "")
    {
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        byte[]? dim = doc.GetSectionData("DIM ");
        var s = new Stats { File = file };
        if (dim != null && dim.Length >= 4) { s.Width = BitConverter.ToUInt16(dim, 0); s.Height = BitConverter.ToUInt16(dim, 2); }
        var starts = MissionSpecBuilder.PlayableStarts(units);
        var minerals = units.Where(u => u.UnitId is 176 or 177 or 178 && u.ResourceAmount > WallMineralMax).ToList();
        var geysers = units.Where(u => u.UnitId == 188).ToList();
        s.Starts = starts.Count;
        s.MineralFields = minerals.Count;
        s.TotalMinerals = minerals.Sum(m => (long)m.ResourceAmount);
        s.TotalGas = geysers.Sum(g => (long)g.ResourceAmount);
        s.MineralsPerStart = starts.Count > 0 ? (double)s.TotalMinerals / starts.Count : s.TotalMinerals;
        bool Near(ChkUnit u, ChkUnit st) => (u.X - st.X) * (double)(u.X - st.X) + (u.Y - st.Y) * (double)(u.Y - st.Y) <= (double)MainRadiusPx * MainRadiusPx;
        if (starts.Count > 0)
        {
            var perStart = starts.Select(st => (
                Fields: minerals.Where(m => Near(m, st)).ToList(),
                Geysers: geysers.Where(g => Near(g, st)).ToList())).ToList();
            s.MainFields = perStart.Average(p => p.Fields.Count);
            s.MainMinerals = perStart.Average(p => p.Fields.Sum(m => (double)m.ResourceAmount));
            s.MainGeysers = perStart.Average(p => p.Geysers.Count);
            s.MainGas = perStart.Average(p => p.Geysers.Sum(g => (double)g.ResourceAmount));
            s.MaxStartMinerals = perStart.Max(p => p.Fields.Sum(m => (long)m.ResourceAmount));
            s.MaxStartGas = perStart.Max(p => p.Geysers.Sum(g => (long)g.ResourceAmount));
            var amounts = perStart.SelectMany(p => p.Fields).Distinct().Select(m => (int)m.ResourceAmount).OrderBy(a => a).ToList();
            if (amounts.Count > 0) { s.MainFieldMax = amounts[^1]; s.MainFieldMedian = amounts[amounts.Count / 2]; }
        }
        s.MainRatio = (s.MainMinerals / StandardMainMinerals + s.MainGas / StandardMainGas) / 2;
        return s;
    }

    public static Stats Measure(string scxPath) =>
        Measure(ChkDocument.Parse(MpqArchive.Open(scxPath).ReadFile(@"staredit\scenario.chk")), Path.GetFileName(scxPath));

    public const string CsvHeader = "file,width,height,starts,mainFields,mainMinerals,mainGeysers,mainGas,maxStartMinerals,maxStartGas,mainFieldMax,mainFieldMedian,mineralFields,totalMinerals,totalGas,mineralsPerStart,mainRatio,verdict,reason";

    public static string CsvRow(Stats s)
    {
        static string F(double v) => v.ToString("0.##", CultureInfo.InvariantCulture);
        return string.Join(",", "\"" + s.File.Replace("\"", "") + "\"", s.Width, s.Height, s.Starts, F(s.MainFields), F(s.MainMinerals), F(s.MainGeysers), F(s.MainGas),
            s.MaxStartMinerals, s.MaxStartGas, s.MainFieldMax, s.MainFieldMedian, s.MineralFields, s.TotalMinerals, s.TotalGas, F(s.MineralsPerStart), F(s.MainRatio),
            Verdict(s).Level.ToString().ToLowerInvariant(), "\"" + Verdict(s).Reason.Replace("\"", "") + "\"");
    }

    /// <summary>
    /// A small resource minimap of a map (T118): ground light, cliffs and water dark (from the terrain layers when the
    /// map has them), mineral fields cyan and bigger with more minerals, geysers green, starts yellow with the
    /// main radius drawn round them. At most <paramref name="side"/> pixels on the longer side.
    /// </summary>
    public static byte[] RenderPng(string scxPath, int side = 256) => RenderPng(scxPath, side, null, false);

    /// <summary>
    /// The same minimap with the terrain of <paramref name="terrainFrom"/> (a mission's base map: the mission itself has
    /// no layers file), and with <paramref name="drawUnits"/> the players' units on it (T119): the enemy's ground units red,
    /// its air units magenta, its buildings dark red, the player's side blue.
    /// </summary>
    public static byte[] RenderPng(string scxPath, int side, string? terrainFrom, bool drawUnits)
    {
        var doc = ChkDocument.Parse(MpqArchive.Open(scxPath).ReadFile(@"staredit\scenario.chk"));
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        byte[] dim = doc.GetSectionData("DIM ") ?? new byte[] { 128, 0, 128, 0 };
        int tw = BitConverter.ToUInt16(dim, 0), th = BitConverter.ToUInt16(dim, 2);
        double scale = (double)side / Math.Max(tw, th);
        int w = Math.Max(1, (int)(tw * scale)), h = Math.Max(1, (int)(th * scale));
        var rgb = new byte[w * h * 3];
        var layers = TerrainLayers.LoadFor(terrainFrom ?? scxPath);
        var walk = layers?.Get("walk8")?.Data;
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                bool ground = true;
                if (walk != null && layers != null)
                {
                    int mx = Math.Min(layers.MiniWidth - 1, (int)(x / scale * 4)), my = Math.Min(layers.MiniHeight - 1, (int)(y / scale * 4));
                    ground = walk[my * layers.MiniWidth + mx] != 0;
                }
                byte g = ground ? (byte)150 : (byte)40;
                int o = (y * w + x) * 3; rgb[o] = g; rgb[o + 1] = g; rgb[o + 2] = g;
            }
        void Dot(double px, double py, double r, byte cr, byte cg, byte cb, bool ring = false)
        {
            double cx = px / 32 * scale, cy = py / 32 * scale;
            for (int y = (int)(cy - r - 1); y <= (int)(cy + r + 1); y++)
                for (int x = (int)(cx - r - 1); x <= (int)(cx + r + 1); x++)
                {
                    if (x < 0 || y < 0 || x >= w || y >= h) continue;
                    double d = Math.Sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
                    if (ring ? Math.Abs(d - r) > 0.6 : d > r) continue;
                    int o = (y * w + x) * 3; rgb[o] = cr; rgb[o + 1] = cg; rgb[o + 2] = cb;
                }
        }
        foreach (var st in MissionSpecBuilder.PlayableStarts(units)) Dot(st.X, st.Y, MainRadiusPx / 32.0 * scale, 255, 220, 0, ring: true);
        foreach (var m in units.Where(u => u.UnitId is 176 or 177 or 178 && u.ResourceAmount > WallMineralMax))
            Dot(m.X, m.Y, Math.Clamp(0.6 + Math.Sqrt(m.ResourceAmount / 1500.0) * 0.9 * scale / 2, 1.2, 8), 0, 230, 255);
        foreach (var g in units.Where(u => u.UnitId == 188)) Dot(g.X, g.Y, Math.Clamp(1.2 * scale, 1.5, 4) * Math.Sqrt(Math.Max(1, g.ResourceAmount) / 5000.0), 40, 255, 60);
        foreach (var st in MissionSpecBuilder.PlayableStarts(units)) Dot(st.X, st.Y, Math.Max(1.5, scale), 255, 220, 0);
        if (drawUnits)
        {
            byte[] ownr = doc.GetSectionData("OWNR") ?? new byte[12];
            byte[] forc = doc.GetSectionData("FORC") ?? new byte[20];
            int human = Array.IndexOf(ownr, (byte)6);
            foreach (var u in units.Where(u => u.Owner < 8 && u.UnitId != 214 && u.UnitId is not (176 or 177 or 178 or 188)))
            {
                bool friend = human >= 0 && forc[u.Owner] == forc[human] || ownr[u.Owner] == 6;
                bool building = MissionSpecBuilder.Footprint(u.UnitId).IsBuilding;
                if (friend) Dot(u.X, u.Y, building ? 1.8 : 1.2, 60, 120, 255);
                else if (building) Dot(u.X, u.Y, 1.8, 140, 0, 0);
                else if (EnemyForces.AirUnits.Contains(u.UnitId)) Dot(u.X, u.Y, 1.6, 255, 0, 255);
                else Dot(u.X, u.Y, 1.2, 255, 40, 40);
            }
        }
        return TerrainLayersTool.Png(w, h, rgb);
    }

    /// <summary>
    /// ScxTool resource-sheet &lt;dir&gt; &lt;names.txt&gt; &lt;out.html&gt; (T118): one page with the resource minimap, name and
    /// figures of each listed map (one file name a line; "# title" lines start a group), the pictures inside the page.
    /// </summary>
    public static int Sheet(string dir, string listPath, string outPath)
    {
        bool missions = false;
        static string H(string s) => System.Net.WebUtility.HtmlEncode(s);
        var sb = new StringBuilder("<!DOCTYPE html>\n<html lang=\"ko\"><head><meta charset=\"utf-8\"><title>T118 본진 자원 확인</title><style>"
            + "body{font-family:sans-serif;background:#222;color:#eee;margin:16px}h2{margin:24px 0 8px}.g{display:flex;flex-wrap:wrap;gap:12px}"
            + ".m{background:#333;padding:8px;width:256px;font-size:12px;line-height:1.4}.m img{display:block;image-rendering:pixelated;margin-bottom:4px}"
            + ".n{font-weight:bold;font-size:13px;word-break:break-all}</style></head><body>\n"
            + "<p>청록 점: 미네랄 덩어리(클수록 양이 많음) · 초록: 가스 · 노란 원: 본진 반경 12타일 · 표준 본진 = 미네랄 12,000(1,500×8) + 가스 5,000</p>\n");
        bool open = false;
        int n = 0;
        foreach (string raw in File.ReadAllLines(listPath, Encoding.UTF8))
        {
            string line = raw.Trim();
            if (line.Length == 0) continue;
            if (line.StartsWith('#'))
            {
                if (open) sb.Append("</div>\n");
                sb.Append("<h2>").Append(H(line.TrimStart('#').Trim())).Append("</h2><div class=\"g\">\n");
                open = true;
                continue;
            }
            if (!open) { sb.Append("<div class=\"g\">\n"); open = true; }
            // "mission.scx|base map.scx": a built mission with its units, on its base map's terrain (T119)
            string? terrain = null;
            if (line.Contains('|')) { var parts = line.Split('|', 2); line = parts[0].Trim(); terrain = Path.Combine(dir, parts[1].Trim()); missions = true; }
            string path = Path.Combine(dir, line);
            var s = Measure(path);
            string img = Convert.ToBase64String(RenderPng(path, 256, terrain, terrain != null));
            if (terrain != null)
            {
                var c = MissionCheck.CountForces(path, DifficultyRules.Load());
                var all = ChkUnit.ParseAll(ChkDocument.Parse(MpqArchive.Open(path).ReadFile(@"staredit\scenario.chk")).GetSectionData("UNIT") ?? Array.Empty<byte>());
                sb.Append("<div class=\"m\"><img alt=\"\" src=\"data:image/png;base64,").Append(img).Append("\">")
                  .Append("<div class=\"n\">").Append(H(line)).Append("</div>")
                  .Append(H(System.Text.RegularExpressions.Regex.Replace(Path.GetFileNameWithoutExtension(terrain), "_[0-9a-f]{10}$", ""))).Append("<br>")
                  .Append(H($"적 병력 {c.Army} · 병력군 {c.Squads} (가장 큰 {c.LargestSquad}) · 순찰 {c.Patrols} · 방어 {c.Defense} · 건물 {c.Buildings}"))
                  .Append("</div>\n");
                n++;
                continue;
            }
            sb.Append("<div class=\"m\"><img alt=\"\" src=\"data:image/png;base64,").Append(img).Append("\">")
              .Append("<div class=\"n\">").Append(H(System.Text.RegularExpressions.Regex.Replace(Path.GetFileNameWithoutExtension(line), "_[0-9a-f]{10}$", ""))).Append("</div>")
              .Append(H($"{s.Width}×{s.Height}, 시작 {s.Starts} · 본진 배율 {s.MainRatio:0.00}")).Append("<br>")
              .Append(H($"본진 미네랄 {s.MainMinerals:N0} ({s.MainFields:0.#}덩어리, 최대 {s.MaxStartMinerals:N0}) · 덩어리 최대 {s.MainFieldMax:N0}")).Append("<br>")
              .Append(H($"본진 가스 {s.MainGas:N0} ({s.MainGeysers:0.#}개) · 시작 위치당 미네랄 {s.MineralsPerStart:N0}"))
              .Append("</div>\n");
            n++;
        }
        if (open) sb.Append("</div>\n");
        if (missions) sb.Replace("<p>청록 점", "<p>빨강: 적 지상 병력 · 자홍: 적 공중 병력 · 어두운 빨강: 적 건물 · 파랑: 플레이어 쪽 · 청록 점");
        sb.Append("</body></html>\n");
        File.WriteAllText(outPath, sb.ToString(), new UTF8Encoding(false));
        Console.WriteLine($"[자원 확인] 맵 {n}개를 {outPath}에 모았습니다.");
        return 0;
    }

    /// <summary>ScxTool resource-stats &lt;dir&gt; [out.csv]: one row per .scx in the folder (T118).</summary>
    public static int Run(string dir, string? csvPath)
    {
        var sb = new StringBuilder(CsvHeader + "\n");
        int n = 0, failed = 0;
        foreach (string f in Directory.GetFiles(dir, "*.scx").OrderBy(f => f, StringComparer.OrdinalIgnoreCase))
        {
            try { sb.Append(CsvRow(Measure(f))).Append('\n'); n++; }
            catch (Exception ex) { failed++; Console.WriteLine($"[자원 통계] {Path.GetFileName(f)} 읽지 못함: {ex.Message}"); }
        }
        if (csvPath != null) File.WriteAllText(csvPath, sb.ToString(), new UTF8Encoding(true));
        else Console.Write(sb.ToString());
        Console.Error.WriteLine($"[자원 통계] 맵 {n}개, 실패 {failed}개");
        return failed == 0 ? 0 : 1;
    }
}
