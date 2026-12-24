using System;
using System.Collections.Generic;
using System.Linq;

namespace ScxTool;

/// <summary>
/// The mission's own layers over a base map's terrain layers v2 (T058), in memory while a mission is placed or checked:
/// - occupied: per mini-tile (8px), how many placed things stand on it (buildings by their tile footprint, units and
///   the map's resources and neutral buildings by their box);
/// - power: per owner, the mini-tiles a building's centre may stand on to be powered, an ellipse round each pylon
///   (no creep field since T084: the game spreads creep under pre-placed zerg buildings);
/// - reserved: tiles no building may take (a terran add-on's spot, a mineral line).
/// With the terrain's ground, clearance, build, reserve, region and start distances, placing becomes layer lookups:
/// a building fits where its tiles are buildable, not reserved and free; a unit where its middle is ground and free.
/// Maps without v2 layers get null from <see cref="For"/>, and the placer and the check work as before.
/// </summary>
public sealed class MissionLayers
{
    public int Width { get; }
    public int Height { get; }
    public int MiniWidth => Width * 4;
    public int MiniHeight => Height * 4;

    private readonly byte[] _ground, _clear, _build, _terrainReserve;
    private readonly int[] _region;   // 4-connected ground pieces per mini-tile, numbered from 1
    private readonly ushort[] _occupied;
    private readonly byte[] _reserved;
    private readonly List<ushort[]> _startDist = new();
    private readonly List<(int X, int Y)> _starts = new();
    private readonly Dictionary<(int Kind, byte Owner), byte[]> _fields = new();
    // summed-area tables of the tiles a building may never take: 0 any building, 1 a town hall
    private readonly int[][] _badSum = new int[2][];
    // T059: chokes and plateaus of the map, and the plateau of each tile
    private readonly List<TerrainLayers.Choke> _chokes = new();
    private readonly List<TerrainLayers.Plateau> _plateaus = new();
    private readonly ushort[]? _plateauTiles;

    public const int FieldPower = 0;

    /// <summary>Building to building gap (pixels) the placer keeps, so units can walk out between them.</summary>
    public const int BuildingGapPx = 16;
    /// <summary>A base is reached on the ground when a unit gets this near its start (T091; 10 tiles, as the T059 review measured).</summary>
    public const int BasePathNearPx = 320;

    private MissionLayers(TerrainLayers t)
    {
        Width = t.Width; Height = t.Height;
        _ground = t.Ground()!;
        _clear = t.Clearance()!;
        _build = t.Bytes("build")!;
        _terrainReserve = t.Bytes("reserve")!;
        _occupied = new ushort[MiniWidth * MiniHeight];
        _reserved = new byte[Width * Height];
        for (int k = 0; t.UShorts($"startDist.{k}") is { } d; k++) _startDist.Add(d);
        foreach (var s in t.Summary?.Starts ?? new()) _starts.Add((s.XPx, s.YPx));
        _region = Regions(_ground, MiniWidth, MiniHeight);
        _chokes = t.Chokes;
        _plateaus = t.Plateaus;
        _plateauTiles = t.UShorts("plateau");
        for (int hq = 0; hq < 2; hq++)
        {
            var sum = new int[(Width + 1) * (Height + 1)];
            for (int y = 0; y < Height; y++)
                for (int x = 0; x < Width; x++)
                {
                    int i = y * Width + x;
                    byte r = _terrainReserve[i];
                    // bit 1 under a resource, bit 2 a mining path (a town hall ends one, so it may stand there), bit 4 within 3 tiles of a resource (no town hall)
                    bool bad = _build[i] == 0 || (r & 1) != 0 || (hq == 0 ? (r & 2) != 0 : (r & 4) != 0);
                    sum[(y + 1) * (Width + 1) + x + 1] = (bad ? 1 : 0) + sum[y * (Width + 1) + x + 1] + sum[(y + 1) * (Width + 1) + x] - sum[y * (Width + 1) + x];
                }
            _badSum[hq] = sum;
        }
    }

    /// <summary>
    /// The mission layers of a base map: its terrain layers v2 when they are next to it, made from this very file and
    /// of the map's size; else null. SCI_LAYERS=0 turns them off (to compare with the placer and check before T058);
    /// SCI_LAYERS=check keeps them for the check only (the placer before T058 under the new check).
    /// </summary>
    public static MissionLayers? For(string? baseMapPath, int width, int height, bool placing = false)
    {
        string? mode = Environment.GetEnvironmentVariable("SCI_LAYERS");
        if (string.IsNullOrEmpty(baseMapPath) || mode == "0" || (placing && mode == "check")) return null;
        var t = TerrainLayers.LoadFor(baseMapPath);
        if (t == null || t.Width != width || t.Height != height || t.Ground() == null || t.Bytes("build") == null) return null;
        return new MissionLayers(t);
    }

    /// <summary>
    /// The layers worked out from a mission file itself, when its base map is not given but the tileset files are here
    /// (T125). Used only to look again at a unit the tile check (v1) calls off the ground: v1 blocks a whole tile when
    /// part of it is cliff, and so flagged units the builder rightly put on the walkable part of a cliff-edge tile.
    /// </summary>
    public static MissionLayers? FromMission(ChkDocument doc)
    {
        if (Environment.GetEnvironmentVariable("SCI_LAYERS") == "0") return null;
        var t = TerrainLayers.Compute(doc, new byte[32], PlacementGrid.TilesetDir());
        if (t == null || t.Ground() == null || t.Bytes("build") == null) return null;
        return new MissionLayers(t);
    }

    private static int[] Regions(byte[] ground, int mw, int mh)
    {
        var label = new int[mw * mh];
        var stack = new Stack<int>();
        int id = 0;
        for (int s = 0; s < label.Length; s++)
        {
            if (ground[s] == 0 || label[s] != 0) continue;
            label[s] = ++id;
            stack.Push(s);
            while (stack.Count > 0)
            {
                int i = stack.Pop(), x = i % mw;
                if (x > 0 && ground[i - 1] != 0 && label[i - 1] == 0) { label[i - 1] = id; stack.Push(i - 1); }
                if (x < mw - 1 && ground[i + 1] != 0 && label[i + 1] == 0) { label[i + 1] = id; stack.Push(i + 1); }
                if (i >= mw && ground[i - mw] != 0 && label[i - mw] == 0) { label[i - mw] = id; stack.Push(i - mw); }
                if (i + mw < label.Length && ground[i + mw] != 0 && label[i + mw] == 0) { label[i + mw] = id; stack.Push(i + mw); }
            }
        }
        return label;
    }

    // ------------------------------------------------------------------ footprints

    /// <summary>Whether a building's centre lies on the tile grid as the game puts it (its footprint starts on a tile edge).</summary>
    public static bool Aligned(int cx, int cy, int hw, int hh) => ((cx - hw) & 31) == 0 && ((cy - hh) & 31) == 0;

    /// <summary>The nearest centre on the tile grid for a building of half size hw by hh.</summary>
    public static (int X, int Y) Align(int cx, int cy, int hw, int hh) =>
        ((int)Math.Round((cx - hw) / 32.0) * 32 + hw, (int)Math.Round((cy - hh) / 32.0) * 32 + hh);

    /// <summary>Terran buildings with an add-on beside them (command center, factory, starport, science facility).</summary>
    public static bool HasAddon(ushort uid) => uid is 106 or 113 or 114 or 116;

    /// <summary>The add-on's 2x2 tiles: right of the building, along its bottom edge.</summary>
    public static (int Tx, int Ty) AddonTile(int cx, int cy, int hw, int hh) => ((cx + hw) >> 5, ((cy + hh) >> 5) - 2);

    /// <summary>Air units: they need no ground path (the region rule leaves them out).</summary>
    public static bool IsAir(ushort uid) => uid is 8 or 9 or 11 or 12 or 21 or 22 or 27 or 28 or 29 or 42 or 43 or 44 or 45 or 47 or 55 or 56 or 57 or 58
        or 60 or 62 or 69 or 70 or 71 or 72 or 73 or 80 or 84 or 86 or 87 or 88 or 98 or 102;

    // No creep field (T084): the game spreads creep under every pre-placed zerg building, far from any hatchery too,
    // and the buildings do not decay (the user checked T058_test/T058_creep_check.scx in the game), so zerg buildings
    // have no creep rule in placing or in the check.

    // ------------------------------------------------------------------ terrain lookups

    private bool InMini(int mx, int my) => mx >= 0 && my >= 0 && mx < MiniWidth && my < MiniHeight;

    /// <summary>Every tile of a w by h footprint from (tx, ty) is buildable, off resources and their mining paths (a town hall: not within 3 tiles of a resource).</summary>
    public bool TerrainFits(int tx, int ty, int w, int h, bool townHall)
    {
        if (tx < 0 || ty < 0 || tx + w > Width || ty + h > Height) return false;
        var s = _badSum[townHall ? 1 : 0];
        int W1 = Width + 1;
        return s[(ty + h) * W1 + tx + w] - s[ty * W1 + tx + w] - s[(ty + h) * W1 + tx] + s[ty * W1 + tx] == 0;
    }

    /// <summary>The tiles of a footprint that are not buildable, on a resource, a mining path, or a town hall near a resource; by kind.</summary>
    public (int Unbuildable, int Resource, int MiningPath, int NearResource) TerrainFaults(int tx, int ty, int w, int h, bool townHall)
    {
        int ub = 0, res = 0, path = 0, near = 0;
        for (int y = ty; y < ty + h; y++)
            for (int x = tx; x < tx + w; x++)
            {
                if (x < 0 || y < 0 || x >= Width || y >= Height) { ub++; continue; }
                int i = y * Width + x;
                byte r = _terrainReserve[i];
                if (_build[i] == 0) ub++;
                else if ((r & 1) != 0) res++;
                else if (!townHall && (r & 2) != 0) path++;
                else if (townHall && (r & 4) != 0) near++;
            }
        return (ub, res, path, near);
    }

    /// <summary>The middle of a unit (its footprint halved, as before T058) is all ground mini-tiles: partly walkable tiles count.</summary>
    public bool UnitStands(int cx, int cy, int hw, int hh)
    {
        int mx = cx >> 3, my = cy >> 3;
        if (!InMini(mx, my)) return false;
        // clearance says it at once when the ground round the middle is wide enough
        int need = Math.Max(hw, hh) / 2 / 8 + 2;
        if (_clear[my * MiniWidth + mx] >= need) return true;
        for (int y = (cy - hh / 2) >> 3; y <= (cy + hh / 2) >> 3; y++)
            for (int x = (cx - hw / 2) >> 3; x <= (cx + hw / 2) >> 3; x++)
                if (!InMini(x, y) || _ground[y * MiniWidth + x] == 0) return false;
        return true;
    }

    /// <summary>The ground piece under a spot (the nearest one within a tile when the spot itself is not ground); 0 none.</summary>
    public int RegionAt(int px, int py)
    {
        int mx = px >> 3, my = py >> 3;
        for (int r = 0; r <= 4; r++)
            for (int dy = -r; dy <= r; dy++)
                for (int dx = -r; dx <= r; dx++)
                {
                    if (Math.Max(Math.Abs(dx), Math.Abs(dy)) != r) continue;
                    int x = mx + dx, y = my + dy;
                    if (InMini(x, y) && _region[y * MiniWidth + x] != 0) return _region[y * MiniWidth + x];
                }
        return 0;
    }

    /// <summary>The map start (index of the startDist layers) at a spot, within two tiles; -1 none.</summary>
    public int StartIndexAt(int px, int py)
    {
        for (int k = 0; k < _starts.Count && k < _startDist.Count; k++)
            if (Math.Abs(_starts[k].X - px) <= 64 && Math.Abs(_starts[k].Y - py) <= 64) return k;
        return -1;
    }

    /// <summary>Ground path length in tiles from map start k to a spot; +infinity when it cannot be reached on the ground.</summary>
    public double PathTiles(int k, int px, int py)
    {
        if (k < 0 || k >= _startDist.Count) return double.NaN;
        int tx = Math.Clamp(px >> 5, 0, Width - 1), ty = Math.Clamp(py >> 5, 0, Height - 1);
        ushort v = _startDist[k][ty * Width + tx];
        return v == 65535 ? double.PositiveInfinity : v / 4.0;
    }

    /// <summary>The nearest spot to (px, py) on ground of the given piece where a unit stands, searched outward a tile at a time; null none.</summary>
    public (int X, int Y)? NearestIn(int region, int px, int py, int maxTiles, Func<int, int, bool>? also = null)
    {
        for (int r = 0; r <= maxTiles; r++)
            for (int dy = -r; dy <= r; dy++)
                for (int dx = -r; dx <= r; dx++)
                {
                    if (Math.Max(Math.Abs(dx), Math.Abs(dy)) != r) continue;
                    int x = px + dx * 32, y = py + dy * 32;
                    if (x < 0 || y < 0 || x >= Width * 32 || y >= Height * 32) continue;
                    if (RegionAt(x, y) != region || !UnitStands(x, y, 20, 20)) continue;
                    if (also != null && !also(x, y)) continue;
                    return (x, y);
                }
        return null;
    }

    // ------------------------------------------------------------------ chokes and plateaus (T059)

    public IReadOnlyList<TerrainLayers.Choke> Chokes => _chokes;
    public IReadOnlyList<TerrainLayers.Plateau> Plateaus => _plateaus;

    /// <summary>The plateau under a spot (0 none).</summary>
    public int PlateauAt(int px, int py)
    {
        if (_plateauTiles == null) return 0;
        int tx = px >> 5, ty = py >> 5;
        return tx < 0 || ty < 0 || tx >= Width || ty >= Height ? 0 : _plateauTiles[ty * Width + tx];
    }

    public TerrainLayers.Plateau? Plateau(int id) => id >= 1 && id <= _plateaus.Count ? _plateaus[id - 1] : null;

    /// <summary>
    /// Ground path lengths (pixels) from a spot to every tile: 8 directions over the ground mini-tiles, a diagonal step
    /// only past two open sides, 8 straight and 11 diagonal, as the startDist layers; a tile keeps its nearest mini-tile.
    /// int.MaxValue where the ground does not lead.
    /// </summary>
    public int[] DistanceFrom(int px, int py)
    {
        int mw = MiniWidth, mh = MiniHeight;
        var d = new int[mw * mh];
        Array.Fill(d, int.MaxValue);
        // the nearest ground mini-tile to the spot
        int start = -1;
        for (int r = 0; r <= 16 && start < 0; r++)
            for (int dy = -r; dy <= r && start < 0; dy++)
                for (int dx = -r; dx <= r && start < 0; dx++)
                {
                    int x = (px >> 3) + dx, y = (py >> 3) + dy;
                    if (InMini(x, y) && _ground[y * mw + x] != 0) start = y * mw + x;
                }
        var tiles = new int[Width * Height];
        Array.Fill(tiles, int.MaxValue);
        if (start < 0) return tiles;
        // Dial's buckets: costs 8 and 11 fit in 12 buckets round
        var buckets = new List<int>[12];
        for (int i = 0; i < 12; i++) buckets[i] = new List<int>();
        d[start] = 0;
        buckets[0].Add(start);
        int pending = 1;
        for (int cost = 0; pending > 0; cost++)
        {
            var list = buckets[cost % 12];
            for (int k = 0; k < list.Count; k++)
            {
                int i = list[k];
                if (d[i] != cost) { pending--; continue; }
                pending--;
                int x = i % mw, y = i / mw;
                for (int dy = -1; dy <= 1; dy++)
                    for (int dx = -1; dx <= 1; dx++)
                    {
                        if (dx == 0 && dy == 0) continue;
                        int nx = x + dx, ny = y + dy;
                        if (!InMini(nx, ny) || _ground[ny * mw + nx] == 0) continue;
                        if (dx != 0 && dy != 0 && (_ground[y * mw + nx] == 0 || _ground[ny * mw + x] == 0)) continue;
                        int nc = cost + (dx != 0 && dy != 0 ? 11 : 8), ni = ny * mw + nx;
                        if (nc >= d[ni]) continue;
                        d[ni] = nc;
                        buckets[nc % 12].Add(ni);
                        pending++;
                    }
            }
            list.Clear();
        }
        for (int i = 0; i < d.Length; i++)
        {
            if (d[i] == int.MaxValue) continue;
            int t = (i / mw >> 2) * Width + (i % mw >> 2);
            if (d[i] < tiles[t]) tiles[t] = d[i];
        }
        return tiles;
    }

    /// <summary>A 16px unit (2x2 mini-tiles from top-left i) stands on ground there and nothing in blocked covers it.</summary>
    private bool Fits2(int i, bool[]? blocked)
    {
        int mw = MiniWidth, x = i % mw;
        if (x >= mw - 1 || i + mw + 1 >= _ground.Length) return false;
        if (_ground[i] == 0 || _ground[i + 1] == 0 || _ground[i + mw] == 0 || _ground[i + mw + 1] == 0) return false;
        return blocked == null || !(blocked[i] || blocked[i + 1] || blocked[i + mw] || blocked[i + mw + 1]);
    }

    /// <summary>The nearest mini-tile to a spot where a 16px unit fits, within r mini-tiles; -1 none.</summary>
    private int NearestFit(int px, int py, bool[]? blocked, int r = 24)
    {
        for (int d = 0; d <= r; d++)
            for (int dy = -d; dy <= d; dy++)
                for (int dx = -d; dx <= d; dx++)
                {
                    if (Math.Max(Math.Abs(dx), Math.Abs(dy)) != d) continue;
                    int x = (px >> 3) + dx, y = (py >> 3) + dy;
                    if (InMini(x, y) && Fits2(y * MiniWidth + x, blocked)) return y * MiniWidth + x;
                }
        return -1;
    }

    /// <summary>
    /// Mini-tiles a 16px unit reaches from a spot (4 directions over 2x2 blocks of ground mini-tiles none of which is
    /// in blocked), T091: the base path check. Null when no such block is near the spot.
    /// </summary>
    public bool[]? Reach(int px, int py, bool[]? blocked)
    {
        int s = NearestFit(px, py, blocked);
        if (s < 0) return null;
        int mw = MiniWidth;
        var seen = new bool[_ground.Length];
        var q = new Queue<int>();
        seen[s] = true; q.Enqueue(s);
        while (q.Count > 0)
        {
            int i = q.Dequeue(), x = i % mw;
            for (int n = 0; n < 4; n++)
            {
                int j = n switch { 0 => x > 0 ? i - 1 : -1, 1 => i + 1, 2 => i - mw, _ => i + mw };
                if (j >= 0 && j < seen.Length && !seen[j] && Fits2(j, blocked)) { seen[j] = true; q.Enqueue(j); }
            }
        }
        return seen;
    }

    /// <summary>Whether reach holds a mini-tile within r pixels (on each axis) of a spot.</summary>
    public bool ReachesNear(bool[] reach, int px, int py, int r)
    {
        int mw = MiniWidth;
        for (int y = Math.Max(0, (py - r) >> 3); y <= Math.Min(MiniHeight - 1, (py + r) >> 3); y++)
            for (int x = Math.Max(0, (px - r) >> 3); x <= Math.Min(mw - 1, (px + r) >> 3); x++)
                if (reach[y * mw + x]) return true;
        return false;
    }

    /// <summary>
    /// The tiles on the shortest ground way a 16px unit takes from a to b (T091), each with its ring of r tiles,
    /// leaving out those within skip tiles of a or b (a base's own spot); empty when there is no such way.
    /// </summary>
    public HashSet<(int Tx, int Ty)> WayTiles(int ax, int ay, int bx, int by, int r, int skip)
    {
        var tiles = new HashSet<(int, int)>();
        int s = NearestFit(ax, ay, null), g = NearestFit(bx, by, null);
        if (s < 0 || g < 0) return tiles;
        int mw = MiniWidth;
        var from = new int[_ground.Length];
        Array.Fill(from, -2);
        var q = new Queue<int>();
        from[s] = -1; q.Enqueue(s);
        while (q.Count > 0 && from[g] == -2)
        {
            int i = q.Dequeue(), x = i % mw;
            for (int n = 0; n < 4; n++)
            {
                int j = n switch { 0 => x > 0 ? i - 1 : -1, 1 => i + 1, 2 => i - mw, _ => i + mw };
                if (j >= 0 && j < from.Length && from[j] == -2 && Fits2(j, null)) { from[j] = i; q.Enqueue(j); }
            }
        }
        if (from[g] == -2) return tiles;
        int atx = ax >> 5, aty = ay >> 5, btx = bx >> 5, bty = by >> 5;
        for (int i = g; i >= 0; i = from[i])
        {
            int tx = (i % mw) >> 2, ty = (i / mw) >> 2;
            for (int dy = -r; dy <= r; dy++)
                for (int dx = -r; dx <= r; dx++)
                {
                    int x = tx + dx, y = ty + dy;
                    if (x < 0 || y < 0 || x >= Width || y >= Height) continue;
                    if (Math.Max(Math.Abs(x - atx), Math.Abs(y - aty)) <= skip || Math.Max(Math.Abs(x - btx), Math.Abs(y - bty)) <= skip) continue;
                    tiles.Add((x, y));
                }
        }
        return tiles;
    }

    /// <summary>A distance table's value at a spot (pixels; int.MaxValue unreachable).</summary>
    public int At(int[] dist, int px, int py) => dist[Math.Clamp(py >> 5, 0, Height - 1) * Width + Math.Clamp(px >> 5, 0, Width - 1)];

    /// <summary>
    /// A distance table's value at a spot or, when its tile is unreachable (a choke's middle on a cliff edge or a
    /// doodad), the least within r tiles of it plus the straight way there (pixels; int.MaxValue unreachable).
    /// </summary>
    public int AtNear(int[] dist, int px, int py, int r = 2)
    {
        int tx = Math.Clamp(px >> 5, 0, Width - 1), ty = Math.Clamp(py >> 5, 0, Height - 1), best = dist[ty * Width + tx];
        if (best != int.MaxValue) return best;
        for (int y = Math.Max(0, ty - r); y <= Math.Min(Height - 1, ty + r); y++)
            for (int x = Math.Max(0, tx - r); x <= Math.Min(Width - 1, tx + r); x++)
            {
                int d = dist[y * Width + x];
                if (d == int.MaxValue) continue;
                int dx = x - tx, dy = y - ty;
                best = Math.Min(best, d + (int)Math.Round(Math.Sqrt(dx * dx + dy * dy) * 32));
            }
        return best;
    }

    /// <summary>
    /// The chokes on the ground way from a to b (T059): those whose way round them is at most a tenth (and 8 tiles)
    /// longer than the shortest way, with their distances from a and from b (pixels), nearest to b first.
    /// </summary>
    public List<(TerrainLayers.Choke Choke, int FromA, int FromB)> ChokesOnWay(int[] fromA, int[] fromB, int bx, int by)
    {
        var list = new List<(TerrainLayers.Choke, int, int)>();
        int whole = AtNear(fromA, bx, by);
        if (whole == int.MaxValue) return list;
        foreach (var c in _chokes)
        {
            int a = AtNear(fromA, c.XPx, c.YPx), b = AtNear(fromB, c.XPx, c.YPx);
            if (a == int.MaxValue || b == int.MaxValue) continue;
            if ((long)a + b <= whole + Math.Max(whole / 10, 8 * 32)) list.Add((c, a, b));
        }
        return list.OrderBy(t => t.Item3).ToList();
    }

    /// <summary>
    /// A spot by a choke on its high side (T059): toward the centre of the highest plateau beside it (of two as high,
    /// the one nearer b on the ground), tiles tiles from the choke; the choke itself when it has no plateau beside it.
    /// </summary>
    public (int X, int Y) HighSide(TerrainLayers.Choke c, int[] fromB, int tiles)
    {
        var side = c.Plateaus.Select(Plateau).Where(p => p != null).Cast<TerrainLayers.Plateau>()
            .OrderByDescending(p => p.Height).ThenBy(p => (long)At(fromB, p.CenterXPx, p.CenterYPx)).FirstOrDefault();
        if (side == null) return (c.XPx, c.YPx);
        double dx = side.CenterXPx - c.XPx, dy = side.CenterYPx - c.YPx, len = Math.Sqrt(dx * dx + dy * dy);
        if (len < 1) return (c.XPx, c.YPx);
        double step = Math.Min(len, tiles * 32);
        return ((int)(c.XPx + dx / len * step), (int)(c.YPx + dy / len * step));
    }

    // ------------------------------------------------------------------ the mission layers

    private void Rect(int l, int t, int r, int b, Action<int> each)
    {
        int x0 = Math.Max(0, l >> 3), y0 = Math.Max(0, t >> 3);
        int x1 = Math.Min(MiniWidth - 1, (r - 1) >> 3), y1 = Math.Min(MiniHeight - 1, (b - 1) >> 3);
        for (int y = y0; y <= y1; y++)
            for (int x = x0; x <= x1; x++) each(y * MiniWidth + x);
    }

    /// <summary>Puts a footprint (pixels, right and bottom exclusive) on the occupied layer, or takes it off (delta -1).</summary>
    public void Occupy(int l, int t, int r, int b, int delta = 1) =>
        Rect(l, t, r, b, i => _occupied[i] = (ushort)Math.Max(0, _occupied[i] + delta));

    /// <summary>Nothing on the occupied layer within the footprint grown by pad pixels.</summary>
    public bool Free(int l, int t, int r, int b, int pad = 0)
    {
        bool free = true;
        Rect(l - pad, t - pad, r + pad, b + pad, i => { if (_occupied[i] != 0) free = false; });
        return free;
    }

    /// <summary>Tiles no building may take from now on (an add-on's spot, a mineral line).</summary>
    public void Reserve(int tx, int ty, int w, int h)
    {
        for (int y = Math.Max(0, ty); y < Math.Min(Height, ty + h); y++)
            for (int x = Math.Max(0, tx); x < Math.Min(Width, tx + w); x++) _reserved[y * Width + x] = 1;
    }

    public bool Unreserved(int tx, int ty, int w, int h)
    {
        for (int y = Math.Max(0, ty); y < Math.Min(Height, ty + h); y++)
            for (int x = Math.Max(0, tx); x < Math.Min(Width, tx + w); x++)
                if (_reserved[y * Width + x] != 0) return false;
        return true;
    }

    /// <summary>Adds a field (power or creep) of an owner: the mini-tiles whose middle is inside the ellipse rx by ry round (px, py).</summary>
    public void AddField(int kind, byte owner, int px, int py, int rx, int ry)
    {
        if (!_fields.TryGetValue((kind, owner), out var f)) _fields[(kind, owner)] = f = new byte[MiniWidth * MiniHeight];
        Rect(px - rx, py - ry, px + rx + 1, py + ry + 1, i =>
        {
            int x = (i % MiniWidth) * 8 + 4, y = (i / MiniWidth) * 8 + 4;
            if (MissionSpecBuilder.InPowerField(x, y, px, py, rx, ry)) f[i] = 1;
        });
    }

    public bool HasField(int kind, byte owner) => _fields.ContainsKey((kind, owner));

    /// <summary>A building's centre on an owner's field.</summary>
    public bool InField(int kind, byte owner, int cx, int cy)
    {
        int mx = cx >> 3, my = cy >> 3;
        return InMini(mx, my) && _fields.TryGetValue((kind, owner), out var f) && f[my * MiniWidth + mx] != 0;
    }

    /// <summary>
    /// Whether a building of uid fits at (cx, cy): on the tile grid, its tiles buildable and off resources and mining
    /// paths, nothing within <see cref="BuildingGapPx"/> of it, no reserved tile; a terran add-on's spot buildable and free too.
    /// </summary>
    public bool BuildingFits(ushort uid, int cx, int cy, int hw, int hh)
    {
        if (!Aligned(cx, cy, hw, hh)) return false;
        int tx = (cx - hw) >> 5, ty = (cy - hh) >> 5, w = hw * 2 / 32, h = hh * 2 / 32;
        bool hq = uid is 106 or 131 or 132 or 133 or 154;
        if (!TerrainFits(tx, ty, w, h, hq) || !Unreserved(tx, ty, w, h)) return false;
        if (!Free(cx - hw, cy - hh, cx + hw, cy + hh, BuildingGapPx)) return false;
        if (HasAddon(uid))
        {
            var (ax, ay) = AddonTile(cx, cy, hw, hh);
            if (!TerrainFits(ax, ay, 2, 2, false) || !Unreserved(ax, ay, 2, 2) || !Free(ax * 32, ay * 32, ax * 32 + 64, ay * 32 + 64)) return false;
        }
        return true;
    }

    /// <summary>After a building is placed: its add-on's spot is kept free of other buildings, and a pylon's power field is added.</summary>
    public void Placed(ushort uid, byte owner, int cx, int cy, int hw, int hh)
    {
        if (HasAddon(uid)) { var (ax, ay) = AddonTile(cx, cy, hw, hh); Reserve(ax, ay, 2, 2); }
        if (uid == EnemyForces.Pylon) AddField(FieldPower, owner, cx, cy, MissionSpecBuilder.PowerBuildRx, MissionSpecBuilder.PowerBuildRy);
    }

    // ------------------------------------------------------------------ the check

    /// <summary>
    /// The placement check on the layers (T058): every unit of players 1-8 we placed against the terrain, the others
    /// and the rules: overlaps (two footprints on one mini-tile, against the map's resources, neutral buildings
    /// and critters too), unbuildable or unwalkable spots, a building on a mining path or a town hall within 3 tiles of a resource,
    /// protoss buildings out of power (no creep check since T084), ground units and buildings on ground their owner's
    /// start cannot reach, and wave starting points with no ground path to the player's start.
    /// </summary>
    public List<string> Problems(ChkDocument doc)
    {
        var problems = new List<string>();
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        bool Placed(ChkUnit u) => MissionSpecBuilder.IsMapMakersPlayerUnit(u) && u.UnitId != MissionSpecBuilder.UNIT_MAP_REVEALER;
        bool Resource(ChkUnit u) => u.UnitId is 176 or 177 or 178 or 188;

        // overlaps
        var who = new int[MiniWidth * MiniHeight];
        var pairs = new HashSet<(int, int)>();
        for (int k = 0; k < units.Count; k++)
        {
            var u = units[k];
            var (hw, hh, isB) = MissionSpecBuilder.Footprint(u.UnitId);
            // (the map's neutral units: resources, buildings and critters, not start locations or map revealers)
            if (!Placed(u) && !Resource(u) && !(u.Owner >= 8 && u.UnitId != MissionSpecBuilder.UNIT_START_LOCATION
                && u.UnitId != MissionSpecBuilder.UNIT_MAP_REVEALER)) continue;
            int me = k + 1;
            Rect(u.X - hw, u.Y - hh, u.X + hw, u.Y + hh, i =>
            {
                int o = who[i];
                if (o != 0 && o != me && (Placed(units[o - 1]) || Placed(u))) pairs.Add((Math.Min(o, me), Math.Max(o, me)));
                who[i] = me;
            });
        }
        foreach (var (a, b) in pairs.Take(20))
        {
            var ua = units[a - 1]; var ub = units[b - 1];
            problems.Add($"겹침: P{ua.Owner + 1} 유닛 {ua.UnitId}({ua.X},{ua.Y})과 P{ub.Owner + 1} 유닛 {ub.UnitId}({ub.X},{ub.Y})");
        }
        if (pairs.Count > 20) problems.Add($"겹침: 그 밖에 {pairs.Count - 20}쌍");

        // fields of each owner as they stand in the file (the check's wider ellipses)
        var power = new MissionLayers(this, copyFields: false);
        foreach (var u in units.Where(Placed))
        {
            if (u.UnitId == EnemyForces.Pylon) power.AddField(FieldPower, u.Owner, u.X, u.Y, MissionSpecBuilder.PowerCheckRx, MissionSpecBuilder.PowerCheckRy);
        }

        var startOf = units.Where(u => u.UnitId == MissionSpecBuilder.UNIT_START_LOCATION && u.Owner < 8).GroupBy(u => u.Owner).ToDictionary(g => g.Key, g => g.Last());
        byte[] ownr = doc.GetSectionData("OWNR") ?? new byte[12];
        int human = Array.IndexOf(ownr, (byte)6);
        int humanRegion = human >= 0 && startOf.TryGetValue((byte)human, out var hst) ? RegionAt(hst.X, hst.Y) : 0;
        // the ground a player's start stands on, when it is the human's own or joined to it (an island start: no rule)
        int HomeRegion(byte owner)
        {
            if (humanRegion == 0 || !startOf.TryGetValue(owner, out var st)) return 0;
            int r = RegionAt(st.X, st.Y);
            return r != 0 && (r == humanRegion || owner == human) ? r : 0;
        }
        foreach (var u in units.Where(Placed))
        {
            var (hw, hh, isB) = MissionSpecBuilder.Footprint(u.UnitId);
            if (isB)
            {
                bool hq = u.UnitId is 106 or 131 or 132 or 133 or 154;
                int tx = (u.X - hw) >> 5, ty = (u.Y - hh) >> 5;
                var (ub, res, path, near) = TerrainFaults(tx, ty, ((u.X + hw - 1) >> 5) - tx + 1, ((u.Y + hh - 1) >> 5) - ty + 1, hq);
                if (ub > 0 || res > 0) problems.Add($"P{u.Owner + 1} 유닛 {u.UnitId}이 ({u.X},{u.Y})에서 지을 수 없는 곳에 있음");
                if (path > 0) problems.Add($"P{u.Owner + 1} 건물 {u.UnitId}이 ({u.X},{u.Y})에서 자원 통로를 막음");
                if (near > 0) problems.Add($"P{u.Owner + 1} 본부 {u.UnitId}이 ({u.X},{u.Y})에서 자원 3타일 안에 있음");
                if (MissionSpecBuilder.NeedsPower(u.UnitId) && !power.InField(FieldPower, u.Owner, u.X, u.Y))
                    problems.Add($"P{u.Owner + 1} 건물 {u.UnitId}이 ({u.X},{u.Y})에서 파일런 전원 밖에 있음");
                // no creep check (T084): the game spreads creep under pre-placed zerg buildings, even with no
                // hatchery near, and they do not decay (checked in the game with T058_test/T058_creep_check.scx)
            }
            else if (!UnitStands(u.X, u.Y, hw, hh))
                problems.Add($"P{u.Owner + 1} 유닛 {u.UnitId}이 ({u.X},{u.Y})에서 걸을 수 없는 곳에 있음");
            // ground the owner's start reaches
            if (!IsAir(u.UnitId) && HomeRegion(u.Owner) is int home && home != 0)
            {
                if (RegionAt(u.X, u.Y) != home)
                    problems.Add($"P{u.Owner + 1} 유닛 {u.UnitId}이 ({u.X},{u.Y})에서 시작점과 지상으로 이어지지 않은 곳에 있음");
            }
        }

        // wave starting points: a ground path to the human's start, when another start is joined to it on the ground
        // (on an island map the waves come by air or drop)
        bool joined = startOf.Any(s => s.Key != human && humanRegion != 0 && RegionAt(s.Value.X, s.Value.Y) == humanRegion);
        if (human >= 0 && joined && startOf.TryGetValue((byte)human, out var hs))
        {
            int hr = humanRegion;
            byte[] mrgn = doc.GetSectionData("MRGN") ?? Array.Empty<byte>();
            // the waves' starting points: the source location of every Order action (46), as CountForces reads them
            byte[] trig = doc.GetSectionData("TRIG") ?? Array.Empty<byte>();
            var waveLocs = new SortedSet<int>();
            for (int t = 0; t + 2400 <= trig.Length; t += 2400)
                for (int k = 0; k < 64; k++)
                    // (a patrol order, T119, is not a wave)
                    if (trig[t + 320 + k * 32 + 26] == 46 && trig[t + 320 + k * 32 + 27] != 1) waveLocs.Add((int)BitConverter.ToUInt32(trig, t + 320 + k * 32));
            foreach (int loc in waveLocs)
            {
                int o = (loc - 1) * 20;
                if (loc < 1 || o + 20 > mrgn.Length) continue;
                int cx = (int)((BitConverter.ToUInt32(mrgn, o) + BitConverter.ToUInt32(mrgn, o + 8)) / 2);
                int cy = (int)((BitConverter.ToUInt32(mrgn, o + 4) + BitConverter.ToUInt32(mrgn, o + 12)) / 2);
                if (hr != 0 && RegionAt(cx, cy) != hr)
                    problems.Add($"웨이브 출발점(로케이션 {loc}, {cx},{cy})에서 플레이어 시작점으로 가는 지상 길 없음");
            }

            // the way to every other start on the player's ground (T091): a 16px unit still walks from the player's
            // start to within BasePathNearPx of it past the buildings of players 1-8 (their whole tiles), when it
            // does past the map's own neutral buildings alone
            var neutral = new bool[MiniWidth * MiniHeight];
            var all = new bool[MiniWidth * MiniHeight];
            foreach (var u in units)
            {
                if (u.UnitId == MissionSpecBuilder.UNIT_START_LOCATION || u.UnitId == MissionSpecBuilder.UNIT_MAP_REVEALER) continue;
                var (hw, hh, isB) = MissionSpecBuilder.Footprint(u.UnitId);
                if (!isB) continue;
                bool ours = u.Owner < 8;
                Rect(u.X - hw, u.Y - hh, u.X + hw, u.Y + hh, i => { all[i] = true; if (!ours) neutral[i] = true; });
            }
            var open = Reach(hs.X, hs.Y, neutral);
            var now = Reach(hs.X, hs.Y, all);
            foreach (var (owner, st) in startOf)
            {
                if (owner == human || RegionAt(st.X, st.Y) != hr || open == null || !ReachesNear(open, st.X, st.Y, BasePathNearPx)) continue;
                if (now == null || !ReachesNear(now, st.X, st.Y, BasePathNearPx))
                    problems.Add($"P{owner + 1} 본진({st.X},{st.Y})으로 가는 지상 길이 건물로 막힘");
            }
        }
        return problems;
    }

    /// <summary>A copy over the same terrain with empty mission layers (the check builds its own).</summary>
    private MissionLayers(MissionLayers t, bool copyFields)
    {
        Width = t.Width; Height = t.Height;
        _ground = t._ground; _clear = t._clear; _build = t._build; _terrainReserve = t._terrainReserve; _region = t._region;
        _startDist = t._startDist; _starts = t._starts; _badSum = t._badSum;
        _chokes = t._chokes; _plateaus = t._plateaus; _plateauTiles = t._plateauTiles;
        _occupied = new ushort[MiniWidth * MiniHeight];
        _reserved = new byte[Width * Height];
        if (copyFields) foreach (var kv in t._fields) _fields[kv.Key] = (byte[])kv.Value.Clone();
    }
}
