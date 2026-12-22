using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace ScxTool;

/// <summary>
/// Rule-based variety for the original base-map pool: map size, start layout, resources and
/// mineral-wall chokes. Every map is built from code (no copyrighted map data), terrain stays flat
/// (cliffs, ramps and water need a tile auto-tiler: plan P011), and every start location must reach
/// every other one over the ground, which <see cref="CheckGroundPaths"/> enforces at build time.
/// </summary>
public static class VariedBaseMaps
{
    private static readonly (ushort Era, string Name, string Word)[] Tilesets =
    {
        (0, "Badlands", "Ridge"),
        (3, "Ashworld", "Caldera"),
        (4, "Jungle",   "Canopy"),
        (5, "Desert",   "Dunes"),
        (6, "Ice",      "Glacier"),
        (7, "Twilight", "Dusk")
    };

    private static readonly string[] Layouts = { "corners", "pinwheel", "triangle", "sides", "close" };
    private static readonly int[] Sizes = { 96, 128, 192 };
    private static readonly string[] ResourceProfiles = { "scarce", "standard", "rich" };
    private static readonly string[] ObstacleProfiles = { "none", "choke", "fortress" };

    /// <summary>Five maps per tileset (30 in all), each tileset getting every layout once and a rotating mix of size, resources and walls.</summary>
    public static IEnumerable<OriginalBaseMapGenerator.BaseMapPreset> BuildPresets()
    {
        for (int k = 0; k < Tilesets.Length; k++)
        {
            var ts = Tilesets[k];
            for (int j = 0; j < Layouts.Length; j++)
            {
                string layout = Layouts[(j + k) % Layouts.Length];
                int size = Sizes[(j + 2 * k) % Sizes.Length];
                string res = ResourceProfiles[(j + k) % ResourceProfiles.Length];
                string obs = ObstacleProfiles[(j + k / 2) % ObstacleProfiles.Length];
                if (layout == "close" && size == 96) size = 128; // a 96-tile map with starts pulled in leaves no room between bases

                int players = layout == "triangle" ? 3 : 4;
                string layoutWord = char.ToUpperInvariant(layout[0]) + layout[1..];
                string file = $"({players})Original_{ts.Name}_{layoutWord}{size}.scx";
                string title = $"StarCraft Infinity Original: {ts.Name} {ts.Word} {layoutWord} {size}";
                string desc = $"100% Original {players}-player map ({size}x{size}, {layout} starts, {res} resources, {(obs == "none" ? "open ground" : obs + " mineral walls")}).";
                int seed = 1000 + k * 100 + j;
                yield return new OriginalBaseMapGenerator.BaseMapPreset(file, ts.Era, ts.Name, title, desc, seed, size, layout, res, obs);
            }
        }
    }

    /// <summary>Start positions in tiles, in slot order.</summary>
    public static List<(double X, double Y)> StartTiles(string layout, int s)
    {
        double inset = s <= 96 ? 11 : s <= 128 ? 13 : 16;
        return layout switch
        {
            "pinwheel" => new() { (inset, 0.64 * s), (0.36 * s, inset), (s - inset, 0.36 * s), (0.64 * s, s - inset) },
            "triangle" => new() { (inset, 0.30 * s), (s - inset, 0.30 * s), (0.42 * s, s - inset) },
            "sides" => new() { (inset, 0.75 * s), (inset, 0.25 * s), (s - inset, 0.25 * s), (s - inset, 0.75 * s) },
            "close" => new() { (0.24 * s, 0.76 * s), (0.24 * s, 0.24 * s), (0.76 * s, 0.24 * s), (0.76 * s, 0.76 * s) },
            _ => new() { (inset, s - inset), (inset, inset), (s - inset, inset), (s - inset, s - inset) }
        };
    }

    private sealed class Builder
    {
        public readonly int S;
        public readonly List<ChkUnit> Units = new();
        public readonly bool[,] Solid;     // tiles covered by resources and walls
        public readonly bool[,] Reserved;  // base areas walls must stay out of
        private readonly bool[,] _resource; // tiles covered by income resources (walls keep a tile away)
        private uint _serial = 1;
        private int _mineralCycle;

        public Builder(int size)
        {
            S = size;
            Solid = new bool[size, size];
            Reserved = new bool[size, size];
            _resource = new bool[size, size];
        }

        public double C => S / 2.0;

        public void AddStart(double tx, double ty, byte slot)
        {
            Units.Add(new ChkUnit { Serial = _serial++, X = Px(tx), Y = Px(ty), UnitId = OriginalBaseMapGenerator.UnitStartLocation, Owner = slot });
            Reserve(tx, ty, 9);
        }

        /// <summary>A base: a mineral line on the side away from the map center, plus a geyser on the flank facing the center.</summary>
        public void AddBase(double tx, double ty, int minerals, uint amount, uint gas, double reserveRadius)
        {
            double ox = tx - C, oy = ty - C;
            if (Math.Abs(ox) < 0.5 && Math.Abs(oy) < 0.5) oy = 1; // the center base faces south
            int sx = ox >= 0 ? 1 : -1, sy = oy >= 0 ? 1 : -1;
            int px = Px(tx), py = Px(ty);
            bool horizontal = Math.Abs(ox) >= Math.Abs(oy);
            int half = minerals / 2;
            for (int i = 0; i < minerals; i++)
            {
                int k = i - half;
                if (horizontal)
                    AddResource(NextMineralId(), px + sx * (224 + Math.Abs(k) * 8), py + k * 48, amount);
                else
                    AddResource(NextMineralId(), px + k * 64, py + sy * (192 + Math.Abs(k) * 6), amount);
            }
            if (gas > 0)
            {
                if (horizontal) AddResource(OriginalBaseMapGenerator.UnitGeyser, px, py - sy * 256, gas);
                else AddResource(OriginalBaseMapGenerator.UnitGeyser, px - sx * 320, py, gas);
            }
            Reserve(tx, ty, reserveRadius);
        }

        /// <summary>One mineral wall piece (2x1 tiles) whose left tile is (tx, ty); skipped where it would touch a base or a resource.</summary>
        public bool TryAddWall(int tx, int ty)
        {
            if (tx < 1 || ty < 1 || tx + 2 >= S || ty + 1 >= S) return false;
            for (int x = tx - 1; x <= tx + 2; x++)
                for (int y = ty - 1; y <= ty + 1; y++)
                    if (_resource[x, y] || Reserved[x, y]) return false;
            if (Solid[tx, ty] || Solid[tx + 1, ty]) return false;
            AddResource(NextMineralId(), tx * 32 + 32, ty * 32 + 16, OriginalBaseMapGenerator.WallMineralAmount, wall: true);
            return true;
        }

        private ushort NextMineralId() => (_mineralCycle++ % 3) switch
        {
            0 => OriginalBaseMapGenerator.UnitMineral1,
            1 => OriginalBaseMapGenerator.UnitMineral2,
            _ => OriginalBaseMapGenerator.UnitMineral3
        };

        private void AddResource(ushort id, int x, int y, uint amount, bool wall = false)
        {
            x = Math.Clamp(x, 96, S * 32 - 96);
            y = Math.Clamp(y, 96, S * 32 - 96);
            Units.Add(new ChkUnit
            {
                Serial = _serial++,
                X = (ushort)x,
                Y = (ushort)y,
                UnitId = id,
                Owner = 11,
                ValidProps = ChkUnit.ValidResourceProps,
                ValidSpecialProps = ChkUnit.ValidResourceSpecialProps,
                ResourceAmount = amount
            });
            var (hw, hh) = id == OriginalBaseMapGenerator.UnitGeyser ? (64, 32) : (32, 16);
            for (int tx = (x - hw) / 32; tx <= (x + hw - 1) / 32; tx++)
                for (int ty = (y - hh) / 32; ty <= (y + hh - 1) / 32; ty++)
                    if (tx >= 0 && ty >= 0 && tx < S && ty < S) { Solid[tx, ty] = true; if (!wall) _resource[tx, ty] = true; }
        }

        private void Reserve(double cx, double cy, double radius)
        {
            for (int x = 0; x < S; x++)
                for (int y = 0; y < S; y++)
                    if ((x + 0.5 - cx) * (x + 0.5 - cx) + (y + 0.5 - cy) * (y + 0.5 - cy) <= radius * radius)
                        Reserved[x, y] = true;
        }

        public static ushort Px(double tiles) => (ushort)Math.Round(tiles * 32);
    }

    public static List<ChkUnit> BuildUnits(OriginalBaseMapGenerator.BaseMapPreset p)
    {
        int s = p.Size;
        var b = new Builder(s);
        double c = b.C;
        var starts = StartTiles(p.Layout, s);

        var (mainCount, mainAmount, mainGas, natCount, natAmount, edgeBases, centerBase) = p.Resources switch
        {
            "scarce" => (8, 1000u, 3000u, 5, 800u, false, false),
            "rich" => (9, 2500u, 5000u, 8, 1500u, true, true),
            _ => (9, 1500u, 5000u, 7, 1500u, false, true)
        };

        for (int i = 0; i < starts.Count; i++)
        {
            var (sx, sy) = starts[i];
            b.AddStart(sx, sy, (byte)i);
            b.AddBase(sx, sy, mainCount, mainAmount, mainGas, 9);
        }

        // Natural: toward the center from each main, far enough that its minerals read as a separate base.
        foreach (var (sx, sy) in starts)
        {
            double dx = c - sx, dy = c - sy, len = Math.Sqrt(dx * dx + dy * dy);
            double dist = Math.Clamp(0.4 * len, 20, 28);
            b.AddBase(sx + dx / len * dist, sy + dy / len * dist, natCount, natAmount, natAmount >= 1000 ? 5000u : 3000u, 7);
        }

        if (edgeBases)
        {
            // Between each pair of neighboring starts (by angle around the center), pushed toward the edge.
            var ring = starts.OrderBy(t => Math.Atan2(t.Y - c, t.X - c)).ToList();
            for (int i = 0; i < ring.Count; i++)
            {
                var a = ring[i];
                var d = ring[(i + 1) % ring.Count];
                double mx = (a.X + d.X) / 2, my = (a.Y + d.Y) / 2;
                double ox = mx - c, oy = my - c, len = Math.Max(1, Math.Sqrt(ox * ox + oy * oy));
                mx = Math.Clamp(mx + ox / len * 6, 12, s - 12);
                my = Math.Clamp(my + oy / len * 6, 12, s - 12);
                b.AddBase(mx, my, 7, 1500, 5000, 7);
            }
        }

        if (centerBase)
            b.AddBase(c, c, 8, 2000, 5000, 7);

        if (p.Obstacles == "choke")
        {
            // A square ring of mineral walls around the middle with a 6-tile gap in each side.
            int r = (int)Math.Round(0.2 * s), lo = (int)c - r, hi = (int)c + r;
            for (int x = lo; x <= hi; x += 2)
            {
                if (Math.Abs(x + 1 - c) < 3) continue;
                b.TryAddWall(x, lo);
                b.TryAddWall(x, hi);
            }
            for (int y = lo; y <= hi; y++)
            {
                if (Math.Abs(y + 0.5 - c) < 3) continue;
                b.TryAddWall(lo - 1, y);
                b.TryAddWall(hi - 1, y);
            }
        }
        else if (p.Obstacles == "fortress")
        {
            // An L of walls on each main's center-facing sides; the corner between them stays open.
            const int d = 12;
            foreach (var (sxD, syD) in starts)
            {
                int sx = (int)sxD, sy = (int)syD;
                int gx = c - sxD >= 0 ? 1 : -1, gy = c - syD >= 0 ? 1 : -1;
                for (int k = -6; k <= 6; k++)
                    b.TryAddWall(sx + gx * d - 1, sy + gy * k);
                for (int k = -6; k <= 6; k += 2)
                    b.TryAddWall(sx + gx * k - 1, sy + gy * d);
            }
        }

        CheckGroundPaths(b.Solid, s, starts, p.FileName);
        return b.Units;
    }

    /// <summary>
    /// Text picture of a base map, one character per 2x2 tiles: S start, m minerals, g geyser, # mineral wall,
    /// . open ground. For checking layouts without StarCraft (`ScxTool preview-base-map file.scx`).
    /// </summary>
    public static string Render(string scxPath)
    {
        var doc = ChkDocument.Parse(MpqArchive.Open(scxPath).ReadFile(@"staredit\scenario.chk"));
        byte[]? dim = doc.GetSectionData("DIM ");
        int w = dim != null ? BitConverter.ToUInt16(dim, 0) : 128, h = dim != null ? BitConverter.ToUInt16(dim, 2) : 128;
        var grid = new char[h / 2, w / 2];
        for (int y = 0; y < h / 2; y++)
            for (int x = 0; x < w / 2; x++) grid[y, x] = '.';
        int Rank(char c) => c switch { 'S' => 4, 'g' => 3, 'm' => 2, '#' => 1, _ => 0 };
        foreach (var u in ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>()))
        {
            char ch = u.UnitId switch
            {
                OriginalBaseMapGenerator.UnitStartLocation => 'S',
                OriginalBaseMapGenerator.UnitGeyser => 'g',
                OriginalBaseMapGenerator.UnitMineral1 or OriginalBaseMapGenerator.UnitMineral2 or OriginalBaseMapGenerator.UnitMineral3
                    => u.ResourceAmount <= 64 ? '#' : 'm',
                _ => '?'
            };
            int gx = Math.Clamp(u.X / 64, 0, w / 2 - 1), gy = Math.Clamp(u.Y / 64, 0, h / 2 - 1);
            if (Rank(ch) >= Rank(grid[gy, gx])) grid[gy, gx] = ch;
        }
        var sb = new System.Text.StringBuilder();
        sb.AppendLine($"{Path.GetFileName(scxPath)} ({w}x{h}, 1 char = 2x2 tiles)");
        for (int y = 0; y < h / 2; y++)
        {
            for (int x = 0; x < w / 2; x++) sb.Append(grid[y, x]);
            sb.AppendLine();
        }
        return sb.ToString();
    }

    /// <summary>
    /// Every start must reach every other start over the ground. Solid tiles are grown by one tile and
    /// the search moves only up, down, left and right, so a path found here is at least three tiles wide.
    /// </summary>
    public static void CheckGroundPaths(bool[,] solid, int s, List<(double X, double Y)> starts, string label)
    {
        var blocked = new bool[s, s];
        for (int x = 0; x < s; x++)
            for (int y = 0; y < s; y++)
            {
                if (!solid[x, y]) continue;
                for (int ax = Math.Max(0, x - 1); ax <= Math.Min(s - 1, x + 1); ax++)
                    for (int ay = Math.Max(0, y - 1); ay <= Math.Min(s - 1, y + 1); ay++)
                        blocked[ax, ay] = true;
            }

        var (fx, fy) = ((int)starts[0].X, (int)starts[0].Y);
        var seen = new bool[s, s];
        var queue = new Queue<(int, int)>();
        blocked[fx, fy] = false;
        seen[fx, fy] = true;
        queue.Enqueue((fx, fy));
        while (queue.Count > 0)
        {
            var (x, y) = queue.Dequeue();
            foreach (var (nx, ny) in new[] { (x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1) })
            {
                if (nx < 0 || ny < 0 || nx >= s || ny >= s || seen[nx, ny] || blocked[nx, ny]) continue;
                seen[nx, ny] = true;
                queue.Enqueue((nx, ny));
            }
        }
        for (int i = 1; i < starts.Count; i++)
        {
            if (!seen[(int)starts[i].X, (int)starts[i].Y])
                throw new InvalidOperationException($"{label}: start {i} cannot be reached over the ground from start 0");
        }
    }
}
