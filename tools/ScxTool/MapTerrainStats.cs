using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;

namespace ScxTool;

/// <summary>
/// T118 (second part): how much terrain a map has, in numbers: height levels and their shares, cliff and height
/// edges, ground nobody walks (water, space, cliff bodies), chokes, plateaus, open fields and doodads. The user's
/// call: a map with next to none of these ("flatlands") is out of place for a mission, whatever its resources.
/// Worked out from the terrain layers (&lt;map&gt;.layers, or computed when the tileset files are here).
/// </summary>
public static class MapTerrainStats
{
    public sealed class Stats
    {
        public string File { get; set; } = "";
        public int Width { get; set; }
        public int Height { get; set; }
        /// <summary>Walkable mini-tiles, percent of the map.</summary>
        public double WalkPct { get; set; }
        /// <summary>Of the walkable mini-tiles: percent on low, middle and high ground.</summary>
        public double LowPct { get; set; }
        public double MidPct { get; set; }
        public double HighPct { get; set; }
        /// <summary>Height levels with at least <see cref="LevelMinPct"/> of the walkable ground.</summary>
        public int Levels { get; set; }
        /// <summary>The largest height level's share of the walkable ground.</summary>
        public double TopLevelPct { get; set; }
        /// <summary>Tile edges (4 a tile, shared) where walkable meets not walkable, or one height meets another, per 100 tiles.</summary>
        public double EdgesPer100 { get; set; }
        /// <summary>Of those: edges between two heights of walkable ground (cliffs and ramps), per 100 tiles.</summary>
        public double HeightEdgesPer100 { get; set; }
        /// <summary>Walkable mini-tiles 4 tiles or more from anything not walkable (open field), percent of the walkable ground.</summary>
        public double OpenPct { get; set; }
        public int Chokes { get; set; }
        public int Plateaus { get; set; }
        /// <summary>The largest plateau's share of the walkable tiles.</summary>
        public double TopPlateauPct { get; set; }
        /// <summary>Doodads and sprites placed on the map (DD2 + THG2), per 100 tiles.</summary>
        public double DoodadsPer100 { get; set; }
        /// <summary>The terrain score: 0 (nothing but flat open ground) to 100; see <see cref="Score"/>.</summary>
        public double Score { get; set; }
    }

    /// <summary>A height level counts when it has this much of the walkable ground.</summary>
    public const double LevelMinPct = 5;
    /// <summary>Open field: this many mini-tiles (4 tiles) from anything not walkable.</summary>
    public const int OpenClearance = 16;

    public static Stats? Measure(string scxPath, string? tilesetDir)
    {
        var doc = ChkDocument.Parse(MpqArchive.Open(scxPath).ReadFile(@"staredit\scenario.chk"));
        var layers = TerrainLayers.LoadFor(scxPath) ?? TerrainLayers.Compute(scxPath, tilesetDir);
        if (layers == null) return null;
        return Measure(layers, doc, Path.GetFileName(scxPath));
    }

    public static Stats? Measure(TerrainLayers layers, ChkDocument? doc, string file = "")
    {
        var walk = layers.Bytes("walk8");
        var height = layers.Bytes("height");
        if (walk == null || height == null) return null;
        int w = layers.Width, h = layers.Height, mw = layers.MiniWidth, mh = layers.MiniHeight;
        var s = new Stats { File = file, Width = w, Height = h };

        long walkN = 0;
        var byLevel = new long[3];
        for (int i = 0; i < walk.Length; i++)
        {
            if (walk[i] == 0) continue;
            walkN++;
            byLevel[Math.Min(2, (int)height[i])]++;
        }
        s.WalkPct = 100.0 * walkN / walk.Length;
        if (walkN > 0)
        {
            s.LowPct = 100.0 * byLevel[0] / walkN;
            s.MidPct = 100.0 * byLevel[1] / walkN;
            s.HighPct = 100.0 * byLevel[2] / walkN;
        }
        var shares = new[] { s.LowPct, s.MidPct, s.HighPct };
        s.Levels = shares.Count(p => p >= LevelMinPct);
        s.TopLevelPct = shares.Max();

        // each tile as one kind: not walkable (most of its mini-tiles), or the height most of its walkable mini-tiles have
        var kind = new int[w * h];
        for (int ty = 0; ty < h; ty++)
            for (int tx = 0; tx < w; tx++)
            {
                int wn = 0;
                var lv = new int[3];
                for (int m = 0; m < 16; m++)
                {
                    int mi = (ty * 4 + m / 4) * mw + tx * 4 + m % 4;
                    if (walk[mi] == 0) continue;
                    wn++;
                    lv[Math.Min(2, (int)height[mi])]++;
                }
                kind[ty * w + tx] = wn < 8 ? -1 : Array.IndexOf(lv, lv.Max());
            }
        long edges = 0, heightEdges = 0;
        for (int ty = 0; ty < h; ty++)
            for (int tx = 0; tx < w; tx++)
            {
                int a = kind[ty * w + tx];
                void Pair(int b)
                {
                    if (a == b) return;
                    edges++;
                    if (a >= 0 && b >= 0) heightEdges++;
                }
                if (tx + 1 < w) Pair(kind[ty * w + tx + 1]);
                if (ty + 1 < h) Pair(kind[(ty + 1) * w + tx]);
            }
        s.EdgesPer100 = 100.0 * edges / (w * h);
        s.HeightEdgesPer100 = 100.0 * heightEdges / (w * h);

        // open field: walkable mini-tiles far from anything not walkable (the map edge does not count as a wall)
        // (ClearanceOf counts the map edge as a wall: the map is padded with walkable ground first)
        int pad = OpenClearance, pw = mw + 2 * pad, ph = mh + 2 * pad;
        var padded = new byte[pw * ph];
        for (int y = 0; y < ph; y++)
            for (int x = 0; x < pw; x++)
            {
                int ox = x - pad, oy = y - pad;
                padded[y * pw + x] = ox < 0 || oy < 0 || ox >= mw || oy >= mh ? (byte)1 : walk[oy * mw + ox];
            }
        var clear = TerrainLayers.ClearanceOf(padded, pw, ph);
        long open = 0;
        for (int y = 0; y < mh; y++)
            for (int x = 0; x < mw; x++)
                if (walk[y * mw + x] != 0 && clear[(y + pad) * pw + x + pad] >= OpenClearance) open++;
        s.OpenPct = walkN > 0 ? 100.0 * open / walkN : 0;

        s.Chokes = layers.Chokes.Count;
        var plateaus = layers.Plateaus;
        s.Plateaus = plateaus.Count;
        int walkTiles = kind.Count(k => k >= 0);
        s.TopPlateauPct = plateaus.Count > 0 && walkTiles > 0 ? Math.Min(100, 100.0 * plateaus.Max(p => p.Tiles) / walkTiles) : 100;

        if (doc != null)
        {
            int dd2 = (doc.GetSectionData("DD2 ")?.Length ?? 0) / 8, thg2 = (doc.GetSectionData("THG2")?.Length ?? 0) / 10;
            s.DoodadsPer100 = 100.0 * (dd2 + thg2) / (w * h);
        }
        s.Score = Score(s);
        return s;
    }

    /// <summary>
    /// The terrain score, 0-100: how far the map is from one flat open field. The mean of three parts, each 0-100:
    /// height levels (the ground not on the largest level, up to 50% → 100), edges (cliffs, shores and walls,
    /// up to 20 per 100 tiles → 100) and closed ground (100 − open field). Chokes are left out: on a flat map the
    /// mineral lines alone make some.
    /// </summary>
    public static double Score(Stats s)
    {
        double levels = Math.Min(100, (100 - s.TopLevelPct) * 2);
        double edges = Math.Min(100, s.EdgesPer100 * 5);
        double closed = Math.Clamp(100 - s.OpenPct, 0, 100);
        return Math.Round((levels + edges + closed) / 3, 1);
    }

    // ---- the verdict (T118): proposed values; maps leave the pool only by the user's list (UserLeftOut) ----

    /// <summary>Clearly next to no terrain: the terrain score below this.</summary>
    public const double ClearScore = 25;
    /// <summary>For the user to look at: the terrain score below this.</summary>
    public const double BorderScore = 45;

    public enum Level { Normal, Border, Clear }

    public static (Level Level, string Reason) Verdict(Stats s)
    {
        if (s.Score < ClearScore) return (Level.Clear, $"지형 점수 {s.Score:0.#} (기준 {ClearScore})");
        if (s.Score < BorderScore) return (Level.Border, $"지형 점수 {s.Score:0.#} (기준 {BorderScore})");
        return (Level.Normal, "");
    }

    /// <summary>
    /// Maps the user has taken out of the pool, by the list's file name (T118, 2026-12-24): the import leaves them
    /// out with this reason (OfficialMapImporter).
    /// </summary>
    public static readonly IReadOnlyDictionary<string, string> UserLeftOut = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
    {
        ["dotB_2010b2191e.scx"] = UserTerrainReason,
        ["aKa Recruitin map!_491c99fb7e.scx"] = UserTerrainReason,
        ["flatlands_9c87e3ff90.scx"] = UserTerrainReason,
        ["war of the tribes_66b4c979cb.scx"] = UserTerrainReason,
        ["Dragonball z-Update Version_66d84ff355.scx"] = UserTerrainReason,
    };

    public const string UserTerrainReason = "지형 요소 부족 (사용자 판단)";

    /// <summary>The reason a listed map is out by the user's call, or null.</summary>
    public static string? LeftOutByUser(string file) => UserLeftOut.TryGetValue(file, out var r) ? r : null;

    public const string CsvHeader = "file,width,height,walkPct,lowPct,midPct,highPct,levels,topLevelPct,edgesPer100,heightEdgesPer100,openPct,chokes,plateaus,topPlateauPct,doodadsPer100,score,verdict,reason";

    public static string CsvRow(Stats s)
    {
        static string F(double v) => v.ToString("0.##", CultureInfo.InvariantCulture);
        var v = Verdict(s);
        return string.Join(",", "\"" + s.File.Replace("\"", "") + "\"", s.Width, s.Height, F(s.WalkPct), F(s.LowPct), F(s.MidPct), F(s.HighPct), s.Levels, F(s.TopLevelPct),
            F(s.EdgesPer100), F(s.HeightEdgesPer100), F(s.OpenPct), s.Chokes, s.Plateaus, F(s.TopPlateauPct), F(s.DoodadsPer100), F(s.Score),
            v.Level.ToString().ToLowerInvariant(), "\"" + v.Reason + "\"");
    }

    /// <summary>
    /// A terrain minimap (T118): ground nobody walks dark blue, low ground dark green, middle ground olive, high ground
    /// sand, ramps orange; a dark line where one kind meets another (cliff edges and shores), chokes red, starts yellow.
    /// At most <paramref name="side"/> pixels on the longer side.
    /// </summary>
    public static byte[] RenderPng(TerrainLayers layers, ChkDocument? doc, int side = 256)
    {
        var walk = layers.Bytes("walk8")!;
        var height = layers.Bytes("height")!;
        var ramp = layers.Bytes("ramp");
        int mw = layers.MiniWidth, mh = layers.MiniHeight;
        double scale = (double)side / Math.Max(layers.Width, layers.Height);
        int w = Math.Max(1, (int)(layers.Width * scale)), h = Math.Max(1, (int)(layers.Height * scale));
        int KindAt(int x, int y)
        {
            int mx = Math.Min(mw - 1, (int)(x / scale * 4)), my = Math.Min(mh - 1, (int)(y / scale * 4));
            int i = my * mw + mx;
            if (walk[i] == 0) return -1;
            if (ramp != null && ramp[i] != 0) return 3;
            return Math.Min(2, (int)height[i]);
        }
        var kinds = new int[w * h];
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) kinds[y * w + x] = KindAt(x, y);
        byte[][] colors = { new byte[] { 24, 36, 70 }, new byte[] { 62, 104, 52 }, new byte[] { 140, 136, 70 }, new byte[] { 222, 204, 150 }, new byte[] { 230, 130, 50 } };
        var rgb = new byte[w * h * 3];
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                int k = kinds[y * w + x];
                bool edge = x + 1 < w && kinds[y * w + x + 1] != k && !(k == 3 || kinds[y * w + x + 1] == 3)
                         || y + 1 < h && kinds[(y + 1) * w + x] != k && !(k == 3 || kinds[(y + 1) * w + x] == 3);
                var c = colors[k + 1];
                int o = (y * w + x) * 3;
                if (edge) { rgb[o] = 10; rgb[o + 1] = 10; rgb[o + 2] = 10; }
                else { rgb[o] = c[0]; rgb[o + 1] = c[1]; rgb[o + 2] = c[2]; }
            }
        void Dot(double px, double py, double r, byte cr, byte cg, byte cb)
        {
            double cx = px / 32 * scale, cy = py / 32 * scale;
            for (int y = (int)(cy - r - 1); y <= (int)(cy + r + 1); y++)
                for (int x = (int)(cx - r - 1); x <= (int)(cx + r + 1); x++)
                {
                    if (x < 0 || y < 0 || x >= w || y >= h || (x - cx) * (x - cx) + (y - cy) * (y - cy) > r * r) continue;
                    int o = (y * w + x) * 3; rgb[o] = cr; rgb[o + 1] = cg; rgb[o + 2] = cb;
                }
        }
        foreach (var c in layers.Chokes) Dot(c.XPx, c.YPx, 2.2, 230, 30, 30);
        if (doc != null)
            foreach (var st in MissionSpecBuilder.PlayableStarts(ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>())))
                Dot(st.X, st.Y, Math.Max(2.5, scale * 1.5), 255, 230, 0);
        return TerrainLayersTool.Png(w, h, rgb);
    }

    /// <summary>
    /// ScxTool terrain-sheet &lt;dir&gt; &lt;names.txt&gt; &lt;out.html&gt; (T118): one page with the terrain minimap, name and figures
    /// of each listed map (one file name a line; "# title" lines start a group; "dir2/name.scx" reads another folder
    /// next to dir), the pictures inside the page and no script.
    /// </summary>
    public static int Sheet(string dir, string listPath, string outPath)
    {
        string? tiles = PlacementGrid.TilesetDir();
        static string H(string s) => System.Net.WebUtility.HtmlEncode(s);
        var sb = new StringBuilder("<!DOCTYPE html>\n<html lang=\"ko\"><head><meta charset=\"utf-8\"><title>T118 지형 요소 확인</title><style>"
            + "body{font-family:sans-serif;background:#222;color:#eee;margin:16px}h2{margin:24px 0 8px}.g{display:flex;flex-wrap:wrap;gap:12px}"
            + ".m{background:#333;padding:8px;width:256px;font-size:12px;line-height:1.4}.m img{display:block;image-rendering:pixelated;margin-bottom:4px}"
            + ".n{font-weight:bold;font-size:13px;word-break:break-all}.k{display:inline-block;width:10px;height:10px;margin:0 3px 0 8px;vertical-align:middle}</style></head><body>\n"
            + "<p><span class=\"k\" style=\"background:#182446\"></span>지나갈 수 없는 곳(물·공간·절벽)"
            + "<span class=\"k\" style=\"background:#3e6834\"></span>낮은 땅<span class=\"k\" style=\"background:#8c8846\"></span>중간 땅"
            + "<span class=\"k\" style=\"background:#decc96\"></span>높은 땅<span class=\"k\" style=\"background:#e68232\"></span>언덕길"
            + "<span class=\"k\" style=\"background:#0a0a0a\"></span>절벽·물가 경계<span class=\"k\" style=\"background:#e61e1e\"></span>길목"
            + "<span class=\"k\" style=\"background:#ffe600\"></span>시작 위치</p>\n"
            + "<p>지형 점수 0~100 = (높이 단계 + 경계 + 막힌 땅) / 3. 높이 단계: 가장 넓은 단계 밖의 땅 50% → 100. 경계(절벽·물가·벽): 100타일당 20 → 100. "
            + "막힌 땅: 100 − 트인 땅(지나갈 수 없는 곳에서 4타일 이상 떨어진 땅) 비율.</p>\n");
        bool open = false;
        int n = 0;
        foreach (string raw in System.IO.File.ReadAllLines(listPath, Encoding.UTF8))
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
            string path = Path.GetFullPath(Path.Combine(dir, line));
            var doc = ChkDocument.Parse(MpqArchive.Open(path).ReadFile(@"staredit\scenario.chk"));
            var layers = TerrainLayers.LoadFor(path) ?? TerrainLayers.Compute(path, tiles);
            if (layers == null) { Console.WriteLine($"[지형 확인] {line}: 지형 층이 없고 타일셋 파일도 없음"); continue; }
            var s = Measure(layers, doc, Path.GetFileName(path))!;
            var r = MapResourceStats.Measure(doc, s.File);
            string img = Convert.ToBase64String(RenderPng(layers, doc));
            string name = System.Text.RegularExpressions.Regex.Replace(Path.GetFileNameWithoutExtension(path), "_[0-9a-f]{10}$", "");
            sb.Append("<div class=\"m\"><img alt=\"\" src=\"data:image/png;base64,").Append(img).Append("\">")
              .Append("<div class=\"n\">").Append(H(name)).Append("</div>")
              .Append(H($"{s.Width}×{s.Height}, 시작 {r.Starts} · 지형 점수 {s.Score:0.#}")).Append("<br>")
              .Append(H($"높이 낮은 {s.LowPct:0}% · 중간 {s.MidPct:0}% · 높은 {s.HighPct:0}% ({s.Levels}단계)")).Append("<br>")
              .Append(H($"경계 {s.EdgesPer100:0.#}/100타일 (높이 {s.HeightEdgesPer100:0.#}) · 트인 땅 {s.OpenPct:0}%")).Append("<br>")
              .Append(H($"길목 {s.Chokes} · 고지 {s.Plateaus} (가장 큰 {s.TopPlateauPct:0}%) · 못 가는 곳 {100 - s.WalkPct:0}% · 장식 {s.DoodadsPer100:0.#}/100타일")).Append("<br>")
              .Append(H($"본진 배율 {r.MainRatio:0.00}"))
              .Append("</div>\n");
            n++;
        }
        if (open) sb.Append("</div>\n");
        sb.Append("</body></html>\n");
        System.IO.File.WriteAllText(outPath, sb.ToString(), new UTF8Encoding(false));
        Console.WriteLine($"[지형 확인] 맵 {n}개를 {outPath}에 모았습니다.");
        return 0;
    }

    /// <summary>ScxTool terrain-stats &lt;dir&gt; [out.csv]: one row per .scx in the folder (T118).</summary>
    public static int Run(string dir, string? csvPath)
    {
        string? tiles = PlacementGrid.TilesetDir();
        var sb = new StringBuilder(CsvHeader + "\n");
        int n = 0, failed = 0;
        foreach (string f in Directory.GetFiles(dir, "*.scx").OrderBy(f => f, StringComparer.OrdinalIgnoreCase))
        {
            try
            {
                var s = Measure(f, tiles);
                if (s == null) { failed++; Console.WriteLine($"[지형 통계] {Path.GetFileName(f)}: 지형 층이 없고 타일셋 파일도 없음"); continue; }
                sb.Append(CsvRow(s)).Append('\n');
                n++;
            }
            catch (Exception ex) { failed++; Console.WriteLine($"[지형 통계] {Path.GetFileName(f)} 읽지 못함: {ex.Message}"); }
        }
        if (csvPath != null) System.IO.File.WriteAllText(csvPath, sb.ToString(), new UTF8Encoding(true));
        else Console.Write(sb.ToString());
        Console.Error.WriteLine($"[지형 통계] 맵 {n}개, 실패 {failed}개");
        return failed == 0 ? 0 : 1;
    }
}
