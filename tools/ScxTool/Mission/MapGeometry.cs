using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace ScxTool;

// Map geometry: power fields, corners and starts, footprints, terrain, expansions (T067: split from MissionSpecBuilder.cs).
public static partial class MissionSpecBuilder
{
    /// <summary>Protoss buildings that work only in a pylon's power field (all but the nexus, pylon and assimilator).</summary>
    public static bool NeedsPower(ushort uid) => uid is 155 or 159 or 160 or 162 or 163 or 164 or 165 or 166 or 167 or 169 or 170 or 171 or 172;

    /// <summary>
    /// A building's centre within a pylon's power field: an ellipse rx by ry pixels round the pylon's centre. The game's
    /// field is about 8 by 5 tiles each way; the builder keeps inside 7 by 4 (T052), the check counts by 8 by 5.
    /// </summary>
    public static bool InPowerField(int bx, int by, int px, int py, double rx, double ry)
    {
        double dx = (bx - px) / rx, dy = (by - py) / ry;
        return dx * dx + dy * dy <= 1.0;
    }
    public const int PowerBuildRx = 7 * 32, PowerBuildRy = 4 * 32;
    public const int PowerCheckRx = 8 * 32, PowerCheckRy = 5 * 32;
    public const ushort UNIT_MAP_REVEALER = 101;
    /// <summary>Timed raid (T036): locations 6-7 hold the enemy bases to destroy; padding around their buildings.</summary>
    public const uint RaidZoneFirstLoc = 6;
    private const int RaidZoneMaxCount = 2, RaidZonePad = 192, RaidRevealerMax = 16;
    /// <summary>Timed raid (T052): the main base's buildings are those this far (pixels, x + y) from its start.</summary>
    /// <summary>A timed raid's target is the enemy's main base: its buildings within this (x + y) of its start (T052).</summary>
    public const int RaidMainRadius = 28 * 32;
    /// <summary>Enemy defense buildings stay this many tiles past the safe radius from the player's start (T052).</summary>
    public const int DefenseExtraSafeTiles = 8;
    /// <summary>Enemy squads stand this far apart on x or y, so two never link into one group (link 6 tiles a side, T052).</summary>
    public const int SquadApartTiles = 11;
    /// <summary>Combat units within this many pixels on each axis are one squad (placement.squadLinkTiles 6; MissionCheck).</summary>
    public const int SquadLinkPx = 6 * 32;
    /// <summary>Closer, before a squad gives up standing beyond the far radius: still past the link and a squad's width.</summary>
    public const int SquadNearTiles = 9;
    /// <summary>Locations of the wave starting points (T052), after the support squad's 8.</summary>
    public const uint WaveFirstLoc = 9;
    /// <summary>The location around the rescuable support squad (after the raid targets 6 and 7), T050.</summary>
    public const uint SupportSquadLoc = 8;
    private const int SupportSquadPad = 128;
    /// <summary>The ground way between two starts is kept open (T091) past this many tiles from each start (its base's own spot).</summary>
    private const int BaseWaySkipTiles = 4;
    /// <summary>Without terrain layers a wave starting point among buildings moves at most this many tiles to a clear spot (T091).</summary>
    private const int WaveClearTiles = 32;
    /// <summary>Locations of the patrols' two ends (T119), two each, after the wave starting points (9-12).</summary>
    public const uint PatrolFirstLoc = 17;
    private const int PatrolMaxCount = 8, PatrolBoxPx = 64, PatrolMinTiles = 12;
    /// <summary>The Order action's patrol (0 move, 1 patrol, 2 attack).</summary>
    private const byte OrderPatrol = 1;
    /// <summary>A commando squad moved out of the far radius starts this far beyond it, its rows included (T109).</summary>
    private const int RouteFarMarginPx = 192;
    /// <summary>Seconds the timed raid keeps the enemy base in sight before the revealers go.</summary>
    public const uint RaidRevealSeconds = 20;
    /// <summary>Timed raid time limit (T036): never under 15 minutes.</summary>
    public const uint MinRaidSeconds = 900, MaxRaidSeconds = 1800;

    private static readonly string[] CornerOrder = { "SW", "NW", "NE", "SE" };

    public static string CornerToClockLabel(string corner) => corner switch
    {
        "SW" => "7시",
        "NW" => "11시",
        "NE" => "1시",
        "SE" => "5시",
        "Center" => "중앙",
        _ => corner
    };

    /// <summary>Direction from a start toward the map middle; unit offsets in a spec point this way.</summary>
    public static (int DirX, int DirY) CornerDir(int x, int y, int midX = 2048, int midY = 2048) =>
        (x < midX ? 1 : -1, y < midY ? 1 : -1);

    /// <summary>
    /// Maps a base map's start locations to the four corner keys (SW, NW, NE, SE) one to one, choosing the
    /// assignment closest to the real corners. Works for any map size and for 3 to 8 starts. Corners left
    /// without a start (2- and 3-player maps) get a stand-in spot near that corner and are listed in <paramref name="standIns"/>.
    /// The stand-in is the free expansion closest to that corner when <paramref name="expansionSpots"/> has one
    /// (a real base on any map, T021), otherwise a point inset from the corner (fine on our open original maps,
    /// but on a tournament map it can fall on a cliff or in space).
    /// </summary>
    public static Dictionary<string, (int X, int Y)> MapStartsToCorners(
        IReadOnlyList<(int X, int Y)> starts, int mapPxW, int mapPxH, out HashSet<string> standIns,
        IReadOnlyList<(int X, int Y)>? expansionSpots = null)
    {
        var ideal = new Dictionary<string, (int X, int Y)>
        {
            ["SW"] = (0, mapPxH), ["NW"] = (0, 0), ["NE"] = (mapPxW, 0), ["SE"] = (mapPxW, mapPxH)
        };
        double D((int X, int Y) a, (int X, int Y) b) => Math.Sqrt(Math.Pow(a.X - b.X, 2) + Math.Pow(a.Y - b.Y, 2));

        // Try every way to give distinct starts to the corners (at most 8P4 = 1680 for 8 starts).
        int n = Math.Min(starts.Count, 8);
        int slots = Math.Min(n, 4);
        int[]? best = null;
        string[]? bestSet = null;
        double bestCost = double.MaxValue;
        var cornerSets = slots == 4
            ? new List<string[]> { CornerOrder }
            : Combinations(CornerOrder, slots).ToList();
        foreach (var cornerSet in cornerSets)
        {
            foreach (var perm in Permutations(Enumerable.Range(0, n).ToArray(), slots))
            {
                double cost = 0;
                for (int i = 0; i < slots; i++) cost += D(starts[perm[i]], ideal[cornerSet[i]]);
                if (cost < bestCost)
                {
                    bestCost = cost;
                    best = perm;
                    bestSet = cornerSet;
                }
            }
        }

        var result = new Dictionary<string, (int X, int Y)>();
        if (best != null)
            for (int i = 0; i < slots; i++) result[bestSet![i]] = starts[best[i]];

        standIns = new HashSet<string>();
        int insetX = Math.Max(384, mapPxW * 3 / 25), insetY = Math.Max(384, mapPxH * 3 / 25);
        var freeSpots = (expansionSpots ?? Array.Empty<(int X, int Y)>()).ToList();
        foreach (var key in CornerOrder)
        {
            if (result.ContainsKey(key)) continue;
            var (ix, iy) = ideal[key];
            (int X, int Y) inset = (ix == 0 ? insetX : mapPxW - insetX, iy == 0 ? insetY : mapPxH - insetY);
            if (freeSpots.Count > 0)
            {
                var spot = freeSpots.OrderBy(p => D(p, inset)).First();
                freeSpots.Remove(spot);
                result[key] = spot;
            }
            else
            {
                result[key] = inset;
            }
            standIns.Add(key);
        }
        return result;
    }

    /// <summary>A unit of players 1-8 in a base map that is not a resource or a start location.</summary>
    public static bool IsMapMakersPlayerUnit(ChkUnit u) =>
        u.Owner < 8 && u.UnitId is not (UNIT_START_LOCATION or UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3 or UNIT_GEYSER);

    /// <summary>
    /// A building's size in tiles, as the game places it: the one table of building sizes (T058; the T052 review
    /// found the engineering bay and science facility listed as 3x2, the forge as 4x3). Null for a unit.
    /// </summary>
    public static (int W, int H)? BuildingTiles(ushort uid) => uid switch
    {
        // 4x3: command center, barracks, factory, starport, science facility, engineering bay, infested CC,
        // hatchery, lair, hive, nexus, gateway, stargate
        106 or 111 or 113 or 114 or 116 or 122 or 130 or 131 or 132 or 133 or 154 or 160 or 167 => (4, 3),
        // 3x2: supply depot, academy, armory, bunker, hydralisk den, queen's nest, evolution chamber, ultralisk cavern,
        // spawning pool, robotics facility, observatory, citadel, cybernetics core, templar archives, forge,
        // fleet beacon, arbiter tribunal, robotics support bay
        109 or 112 or 123 or 125 or 135 or 138 or 139 or 140 or 142 or 155 or 159 or 163 or 164 or 165 or 166 or 169 or 170 or 171 => (3, 2),
        // 2x2: comsat, nuclear silo, control tower, covert ops, physics lab, machine shop, missile turret, nydus canal,
        // greater spire, spire, creep colony, spore colony, sunken colony, pylon, photon cannon, shield battery
        107 or 108 or 115 or 117 or 118 or 120 or 124 or 134 or 137 or 141 or 143 or 144 or 146 or 156 or 162 or 172 => (2, 2),
        // 4x2: refinery, defiler mound, extractor, assimilator, vespene geyser
        110 or 136 or 149 or 157 or 188 => (4, 2),
        // 2x1: mineral fields
        176 or 177 or 178 => (2, 1),
        // other buildings and neutral structures
        >= 106 and <= 201 => (3, 2),
        _ => null
    };

    /// <summary>Half width, half height (pixels) and whether it is a building, as unit placement sees it: a building by its tiles (<see cref="BuildingTiles"/>), a unit 40 by 40.</summary>
    public static (int HalfW, int HalfH, bool IsBuilding) Footprint(ushort uid) =>
        BuildingTiles(uid) is { } t ? (t.W * 16, t.H * 16, true) : (20, 20, false);

    /// <summary>
    /// Whether the terrain under a unit (walkable) or building (buildable) allows it. Units are checked on the
    /// middle of their footprint, as a unit stands on its centre; buildings on their whole footprint.
    /// </summary>
    public static bool TerrainAllows(PlacementGrid grid, int cx, int cy, int hw, int hh, bool isBuilding) =>
        isBuilding
            ? grid.AreaHas(cx - hw, cy - hh, cx + hw, cy + hh, PlacementGrid.Build)
            : grid.AreaHas(cx - hw / 2, cy - hh / 2, cx + hw / 2, cy + hh / 2, PlacementGrid.Walk);

    /// <summary>
    /// The base map's placement grid: from the pool's catalog (the server has no tileset files), else computed
    /// from the tileset files when they are here. Null when neither: then only units and the map edge count.
    /// </summary>
    public static PlacementGrid? PlacementFor(ChkDocument doc, string baseMapsDir, string baseMap)
    {
        byte[]? dim = doc.GetSectionData("DIM ");
        int w = dim != null && dim.Length >= 4 ? BitConverter.ToUInt16(dim, 0) : 0;
        int h = dim != null && dim.Length >= 4 ? BitConverter.ToUInt16(dim, 2) : 0;
        string? stored = null;
        try { stored = BaseMapCatalog.Load(baseMapsDir)?.Maps.FirstOrDefault(m => string.Equals(m.File, baseMap, StringComparison.OrdinalIgnoreCase))?.Placement; }
        catch { /* a broken catalog only loses the grid */ }
        var grid = PlacementGrid.Decode(stored);
        if (grid != null && grid.Width == w && grid.Height == h) return grid;
        return PlacementGrid.Compute(doc, PlacementGrid.TilesetDir());
    }

    public static List<ChkUnit> PlayableStarts(IEnumerable<ChkUnit> units)
    {
        var list = units.ToList();
        var starts = list.Where(u => u.UnitId == UNIT_START_LOCATION && u.Owner < 8).ToList();
        var minerals = list.Where(u => u.UnitId is UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3 && u.ResourceAmount > 64).ToList();
        var playable = starts.Where(s => minerals.Count(m => Math.Sqrt(Math.Pow(m.X - s.X, 2) + Math.Pow(m.Y - s.Y, 2)) <= 12 * 32) >= 4).ToList();
        return playable.Count >= 2 ? playable : starts;
    }

    /// <summary>The neutral player (player 12), who owns the start marks of T199.</summary>
    public const byte NeutralPlayer = 11;
    /// <summary>How far (px, each axis) a player's start may stand from a base map's start and still take it (a start near the
    /// map's edge is moved in up to 96px). Starts of one map can stand as close as 128px (iCCup HBR).</summary>
    public const int StartMarkNearPx = 96;

    public static bool OnStart(ChkUnit u, (int X, int Y) spot) => Math.Abs(u.X - spot.X) <= StartMarkNearPx && Math.Abs(u.Y - spot.Y) <= StartMarkNearPx;

    /// <summary>
    /// T199: the base map's playable starts no player of the mission stands on, each a start location owned by the
    /// neutral player, so the game's map list shows every start the map has (as T198_3_Neutral did). The players' slots
    /// are not used, so maps with more starts than players take them too. Serials follow the highest one.
    /// </summary>
    public static List<ChkUnit> StartMarks(IEnumerable<(int X, int Y)> baseStarts, IReadOnlyCollection<ChkUnit> units)
    {
        var playerStarts = units.Where(u => u.UnitId == UNIT_START_LOCATION && u.Owner < 8).ToList();
        uint serial = (units.Count > 0 ? units.Max(u => u.Serial) : 1000u) + 1u;
        var marks = new List<ChkUnit>();
        foreach (var spot in baseStarts)
        {
            if (playerStarts.Any(s => OnStart(s, spot)) || marks.Any(m => m.X == spot.X && m.Y == spot.Y)) continue;
            marks.Add(new ChkUnit
            {
                Serial = serial++, X = (ushort)spot.X, Y = (ushort)spot.Y, UnitId = UNIT_START_LOCATION, Owner = NeutralPlayer,
                HpPercent = 100, ShieldPercent = 100, EnergyPercent = 100
            });
        }
        return marks;
    }

    /// <summary>
    /// Where a base could stand at each expansion of a map: mineral fields (more than 64, so not mineral
    /// walls) grouped within 10 tiles, leaving out the groups at a start location's main base. The spot is
    /// the group's middle moved 5 tiles toward the map centre, off the mineral line.
    /// </summary>
    public static List<(int X, int Y)> ExpansionSpots(IEnumerable<ChkUnit> units, int mapPxW, int mapPxH)
    {
        var list = units.ToList();
        var starts = list.Where(u => u.UnitId == UNIT_START_LOCATION).Select(u => ((int)u.X, (int)u.Y)).ToList();
        var minerals = list.Where(u => u.UnitId is UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3 && u.ResourceAmount > 64)
            .Select(u => ((int)u.X, (int)u.Y)).ToList();
        double D((int X, int Y) a, (int X, int Y) b) => Math.Sqrt(Math.Pow(a.X - b.X, 2) + Math.Pow(a.Y - b.Y, 2));

        var groups = new List<(double X, double Y, int N)>();
        foreach (var m in minerals)
        {
            int idx = groups.FindIndex(g => D(((int)g.X, (int)g.Y), m) <= 10 * 32);
            if (idx < 0) { groups.Add((m.Item1, m.Item2, 1)); continue; }
            var g = groups[idx];
            groups[idx] = ((g.X * g.N + m.Item1) / (g.N + 1), (g.Y * g.N + m.Item2) / (g.N + 1), g.N + 1);
        }

        var spots = new List<(int X, int Y)>();
        int midX = mapPxW / 2, midY = mapPxH / 2;
        foreach (var g in groups.Where(g => g.N >= 4))
        {
            var c = ((int)g.X, (int)g.Y);
            if (starts.Any(s => D(s, c) <= 12 * 32)) continue;
            double len = D(c, (midX, midY));
            int x = len < 1 ? c.Item1 : (int)(c.Item1 + (midX - c.Item1) / len * 160);
            int y = len < 1 ? c.Item2 : (int)(c.Item2 + (midY - c.Item2) / len * 160);
            spots.Add((Math.Clamp(x, 64, mapPxW - 64), Math.Clamp(y, 64, mapPxH - 64)));
        }
        return spots;
    }

    /// <summary>
    /// T156: where drops land in the player's main: ground a unit stands on, 7 to 15 tiles from the player's start by
    /// ground path (its main, past the town hall and short of the far side), on the plateau of its start when the layers
    /// know it (not its ramp or the natural below), at least 4 tiles off every resource (not in
    /// the mineral line, where made units would stand oddly). The side facing the computer first, as transports come
    /// from there; each next spot at least 8 tiles from those taken. Needs the terrain layers and the player's start among
    /// their starts; without, none.
    /// </summary>
    public static List<(int X, int Y)> DropSpots(IEnumerable<ChkUnit> units, MissionLayers? layers, (int X, int Y) human, (int X, int Y) ai, int count)
    {
        var spots = new List<(int X, int Y)>();
        if (layers == null || count <= 0) return spots;
        int k = layers.StartIndexAt(human.X, human.Y);
        if (k < 0) return spots;
        var resources = units.Where(u => u.UnitId is UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3 or UNIT_GEYSER)
            .Select(u => ((int)u.X, (int)u.Y)).ToList();
        double D((int X, int Y) a, (int X, int Y) b) => Math.Sqrt(Math.Pow(a.X - b.X, 2) + Math.Pow(a.Y - b.Y, 2));
        var found = new List<(int X, int Y)>();
        for (int ty = 0; ty < layers.Height; ty++)
            for (int tx = 0; tx < layers.Width; tx++)
            {
                var p = (X: tx * 32 + 16, Y: ty * 32 + 16);
                double path = layers.PathTiles(k, p.X, p.Y);
                if (double.IsNaN(path) || path < 7 || path > 15) continue;
                if (!layers.UnitStands(p.X, p.Y, 32, 32)) continue;
                if (resources.Any(r => D(r, p) < 4 * 32)) continue;
                found.Add(p);
            }
        // on the plateau of the player's start when the layers know it (the main, not its ramp or the natural below)
        int plateau = layers.PlateauAt(human.X, human.Y);
        if (plateau != 0 && found.Any(p => layers.PlateauAt(p.X, p.Y) == plateau))
            found = found.Where(p => layers.PlateauAt(p.X, p.Y) == plateau).ToList();
        foreach (var p in found.OrderBy(p => D(p, ai)).ThenBy(p => p.Y).ThenBy(p => p.X))
        {
            if (spots.Count >= count) break;
            if (spots.All(s => D(s, p) >= 8 * 32)) spots.Add(p);
        }
        return spots;
    }

    /// <summary>
    /// T187: a drop spot at the player's natural (its first expansion as TownHallSpots finds it for the player): ground a
    /// unit stands on 5 to 9 tiles from the town hall's spot, at least 4 tiles off every resource, on the hall's own
    /// ground, the side away from the computer first (behind the natural). Null without one.
    /// </summary>
    public static (int X, int Y)? NaturalDropSpot(IEnumerable<ChkUnit> units, MissionLayers? layers, (int X, int Y) human, (int X, int Y) ai)
    {
        if (layers == null) return null;
        var list = units.ToList();
        var nat = TownHallSpots(list, layers, human, ai, 1);
        if (nat.Count == 0) return null;
        var hall = nat[0];
        var resources = list.Where(u => u.UnitId is UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3 or UNIT_GEYSER)
            .Select(u => ((int)u.X, (int)u.Y)).ToList();
        double D((int X, int Y) a, (int X, int Y) b) => Math.Sqrt(Math.Pow(a.X - b.X, 2) + Math.Pow(a.Y - b.Y, 2));
        int region = layers.RegionAt(hall.X, hall.Y);
        (int X, int Y)? best = null;
        double bestScore = double.MinValue;
        for (int ty = (hall.Y >> 5) - 9; ty <= (hall.Y >> 5) + 9; ty++)
            for (int tx = (hall.X >> 5) - 9; tx <= (hall.X >> 5) + 9; tx++)
            {
                if (tx < 0 || ty < 0 || tx >= layers.Width || ty >= layers.Height) continue;
                var p = (X: tx * 32 + 16, Y: ty * 32 + 16);
                double d = D(p, hall);
                if (d < 5 * 32 || d > 9 * 32) continue;
                if (!layers.UnitStands(p.X, p.Y, 32, 32)) continue;
                if (region != 0 && layers.RegionAt(p.X, p.Y) != region) continue;
                if (resources.Any(r => D(r, p) < 4 * 32)) continue;
                double score = D(p, ai);
                if (score > bestScore) { bestScore = score; best = p; }
            }
        return best;
    }

    /// <summary>
    /// T142: where a computer's next bases stand, nearest first by ground path from its start: the middle of a town hall
    /// (4 by 3 tiles) at each expansion (a group of 4 or more mineral fields over 64, not at a start). The spot is the one
    /// the game allows (buildable, 3 tiles off every resource) closest to the group's fields and geyser, as a player would
    /// put it. Only expansions clearly nearer to the computer than to the player on the ground, so it never expands at
    /// the player's door, and only those the player can walk to. One with a geyser counts as 25 tiles nearer than one
    /// without. When the layers do not join the two starts on the ground (Neo Hall of Valhalla 2.0: they miss the ramps
    /// out of the mains) the ground ways are unknown, and the straight way counts. Needs the terrain layers; without
    /// them, none.
    /// </summary>
    public static List<(int X, int Y)> TownHallSpots(IEnumerable<ChkUnit> units, MissionLayers? layers, (int X, int Y) from, (int X, int Y) avoid, int count)
    {
        var spots = new List<(int X, int Y)>();
        if (layers == null || count <= 0) return spots;
        var list = units.ToList();
        var fields = list.Where(u => u.UnitId is UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3 && u.ResourceAmount > 64)
            .Select(u => ((int)u.X, (int)u.Y)).ToList();
        var geysers = list.Where(u => u.UnitId == UNIT_GEYSER).Select(u => ((int)u.X, (int)u.Y)).ToList();
        double D((int X, int Y) a, (int X, int Y) b) => Math.Sqrt(Math.Pow(a.X - b.X, 2) + Math.Pow(a.Y - b.Y, 2));

        var groups = new List<List<(int X, int Y)>>();
        foreach (var m in fields)
        {
            var g = groups.FirstOrDefault(g => g.Any(o => D(o, m) <= 4 * 32));
            if (g == null) groups.Add(new() { m }); else g.Add(m);
        }
        // fields of one base that the 4-tile link split (a line each side of the town hall) are one group
        for (bool merged = true; merged;)
        {
            merged = false;
            for (int i = 0; i < groups.Count && !merged; i++)
                for (int j = i + 1; j < groups.Count && !merged; j++)
                    if (D(Mid(groups[i]), Mid(groups[j])) <= 12 * 32) { groups[i].AddRange(groups[j]); groups.RemoveAt(j); merged = true; }
        }
        static (int X, int Y) Mid(List<(int X, int Y)> g) => ((int)g.Average(p => p.X), (int)g.Average(p => p.Y));

        int fromK = layers.StartIndexAt(from.X, from.Y), avoidK = layers.StartIndexAt(avoid.X, avoid.Y);
        int[]? fromDist = fromK < 0 ? layers.DistanceFrom(from.X, from.Y) : null;
        int[]? avoidDist = avoidK < 0 ? layers.DistanceFrom(avoid.X, avoid.Y) : null;
        double PathFrom((int X, int Y) p) => fromK >= 0 ? layers.PathTiles(fromK, p.X, p.Y) : Steps(layers.AtNear(fromDist!, p.X, p.Y));
        double PathAvoid((int X, int Y) p) => avoidK >= 0 ? layers.PathTiles(avoidK, p.X, p.Y) : Steps(layers.AtNear(avoidDist!, p.X, p.Y));
        static double Steps(int d) => d == int.MaxValue ? double.PositiveInfinity : d / 32.0;
        // the starts not joined on the layers: the straight way
        bool walled = double.IsInfinity(PathFrom(avoid));

        var found = new List<((int X, int Y) Spot, double Path)>();
        foreach (var g in groups.Where(g => g.Count >= 4))
        {
            var mid = Mid(g);
            if (D(mid, from) <= 12 * 32 || D(mid, avoid) <= 12 * 32) continue;    // a start's own minerals
            var gas = geysers.Where(q => D(q, mid) <= 12 * 32).OrderBy(q => D(q, mid)).Cast<(int X, int Y)?>().FirstOrDefault();
            (int X, int Y)? best = null;
            double bestScore = double.MaxValue;
            int mtx = mid.X >> 5, mty = mid.Y >> 5;
            for (int ty = mty - 10; ty <= mty + 10; ty++)
                for (int tx = mtx - 10; tx <= mtx + 10; tx++)
                {
                    if (!layers.TerrainFits(tx, ty, 4, 3, townHall: true)) continue;
                    var c = (tx * 32 + 64, ty * 32 + 48);
                    if (g.Any(f => D(f, c) > 10 * 32)) continue;
                    double score = g.Sum(f => D(f, c)) + (gas is { } q ? 2 * D(q, c) : 0);
                    if (score < bestScore) { bestScore = score; best = c; }
                }
            if (best is not { } spot) continue;
            double pf, pa;
            if (!walled) { pf = PathFrom(spot); pa = PathAvoid(spot); }
            else { pf = D(spot, from) / 32; pa = D(spot, avoid) / 32; }
            if (double.IsInfinity(pf) || double.IsNaN(pf) || double.IsInfinity(pa) || !(pf < pa * 0.9)) continue;
            found.Add((spot, pf + (gas == null ? 25 : 0)));
        }
        foreach (var f in found.OrderBy(f => f.Path))
            if (spots.Count < count && spots.All(s => D(s, f.Spot) > 10 * 32)) spots.Add(f.Spot);
        return spots;
    }

    /// <summary>
    /// T179: where a computer base's defense buildings stand, as top-left tiles: in front, on the ground way out towards
    /// the player, 4 to 10 tiles from the town hall by ground (on the hall's plateau when the layers know it, so the main's
    /// guard stands at the top of its ramp), beside the way and never on it (a 5-tile ring round the way, its middle 3 tiles
    /// left free), room for a 3x2 bunker; and by the mineral line, a 2x2 spot 1-4 tiles off the base's fields, off their
    /// mining paths. Every spot keeps 2 tiles off the town hall and a tile off the others; for zerg all within
    /// <see cref="ZergCreepTiles"/> of the hall (its creep), in front from 3 tiles. Each list nearest the place it guards first. Needs the terrain layers; without, none.
    /// </summary>
    public static (List<(int Tx, int Ty)> Front, List<(int Tx, int Ty)> Mineral) DefenseSpots(IEnumerable<ChkUnit> units,
        MissionLayers? layers, (int X, int Y) hall, (int X, int Y) toward, bool zerg, int count)
    {
        var front = new List<(int Tx, int Ty)>();
        var mineral = new List<(int Tx, int Ty)>();
        if (layers == null || count <= 0) return (front, mineral);
        double D((double X, double Y) a, (double X, double Y) b) => Math.Sqrt(Math.Pow(a.X - b.X, 2) + Math.Pow(a.Y - b.Y, 2));
        var fields = units.Where(u => u.UnitId is UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3 && D((u.X, u.Y), hall) <= 10 * 32)
            .Select(u => ((double)u.X, (double)u.Y)).ToList();
        int htx = (hall.X - 64) >> 5, hty = (hall.Y - 48) >> 5;   // the town hall's 4x3 tiles
        // a footprint's gap to a rectangle of tiles (0 when they touch or overlap)
        static int Gap(int ax, int ay, int aw, int ah, int bx, int by, int bw, int bh) =>
            Math.Max(Math.Max(bx - (ax + aw), ax - (bx + bw)), Math.Max(by - (ay + ah), ay - (by + bh))) + 1;
        int[] fromHall = layers.DistanceFrom(hall.X, hall.Y), fromToward = layers.DistanceFrom(toward.X, toward.Y);
        int hallTo = layers.AtNear(fromToward, hall.X, hall.Y);
        var way = layers.WayTiles(hall.X, hall.Y, toward.X, toward.Y, 1, 0);
        var near = layers.WayTiles(hall.X, hall.Y, toward.X, toward.Y, 5, 0);
        int plateau = layers.PlateauAt(hall.X, hall.Y);
        // T182: on the hall's own ground (a corner behind the minerals can be cut off: seen on Neo Legacy of Char's SE)
        int region = layers.RegionAt(hall.X, hall.Y);
        bool OwnGround(double x, double y) => region == 0 || layers.RegionAt((int)x, (int)y) == region;
        var taken = new List<(int Tx, int Ty, int W, int H)>();
        bool Free(int tx, int ty, int w, int h) => Gap(tx, ty, w, h, htx, hty, 4, 3) >= 3 && taken.All(t => Gap(tx, ty, w, h, t.Tx, t.Ty, t.W, t.H) >= 2);

        // in front: the gate is the way's tile 7 tiles out by ground; spots nearest it
        var cands = new List<((int Tx, int Ty) Tl, double Score)>();
        bool joined = hallTo != int.MaxValue && way.Count > 0;
        if (!joined)
        {
            // no ground way to the player (an island map): the side facing the player, the gate 6 tiles out straight
            double len = Math.Max(1, D(hall, toward));
            var gate = (hall.X + (toward.X - hall.X) / len * 6 * 32, hall.Y + (toward.Y - hall.Y) / len * 6 * 32);
            for (int ty = hty - 12; ty <= hty + 12; ty++)
                for (int tx = htx - 12; tx <= htx + 12; tx++)
                {
                    if (!layers.TerrainFits(tx, ty, 3, 2, townHall: false)) continue;
                    var c = (X: tx * 32 + 48, Y: ty * 32 + 32);
                    int dh = layers.AtNear(fromHall, c.X, c.Y);
                    if (dh == int.MaxValue || dh < (zerg ? 3 : 4) * 32 || dh > 10 * 32) continue;
                    if (D(c, toward) > len - 2 * 32) continue;
                    if (zerg && D(c, hall) > ZergCreepTiles * 32) continue;
                    if (plateau != 0 && layers.PlateauAt(c.X, c.Y) != plateau) continue;
                    if (!OwnGround(c.X, c.Y)) continue;
                    cands.Add(((tx, ty), D(c, gate)));
                }
        }
        else
        {
            var gate = way.Select(t => (t.Tx, t.Ty, Out: layers.At(fromHall, t.Tx * 32 + 16, t.Ty * 32 + 16)))
                .Where(t => t.Out != int.MaxValue).OrderBy(t => Math.Abs(t.Out / 32.0 - 7)).Select(t => ((double)t.Tx * 32 + 16, (double)t.Ty * 32 + 16)).FirstOrDefault();
            for (int ty = hty - 12; ty <= hty + 12; ty++)
                for (int tx = htx - 12; tx <= htx + 12; tx++)
                {
                    if (!layers.TerrainFits(tx, ty, 3, 2, townHall: false)) continue;
                    bool onWay = false, byWay = false;
                    for (int y = ty; y < ty + 2; y++) for (int x = tx; x < tx + 3; x++) { onWay |= way.Contains((x, y)); byWay |= near.Contains((x, y)); }
                    if (onWay || !byWay) continue;
                    var c = (X: tx * 32 + 48, Y: ty * 32 + 32);
                    int dh = layers.AtNear(fromHall, c.X, c.Y), dt = layers.AtNear(fromToward, c.X, c.Y);
                    if (dh == int.MaxValue || dt == int.MaxValue || dh < (zerg ? 3 : 4) * 32 || dh > 10 * 32) continue;
                    if (dt > hallTo - dh / 3) continue;   // the player's side of the hall
                    if (zerg && D(c, hall) > ZergCreepTiles * 32) continue;
                    if (plateau != 0 && layers.PlateauAt(c.X, c.Y) != plateau) continue;
                    if (!OwnGround(c.X, c.Y)) continue;
                    cands.Add(((tx, ty), D(c, gate)));
                }
        }
        foreach (var (tl, _) in cands.OrderBy(c => c.Score).ThenBy(c => c.Tl.Ty).ThenBy(c => c.Tl.Tx))
        {
            if (front.Count >= count) break;
            if (!Free(tl.Tx, tl.Ty, 3, 2)) continue;
            front.Add(tl); taken.Add((tl.Tx, tl.Ty, 3, 2));
        }

        // by the mineral line: nearest the fields' middle
        if (fields.Count > 0)
        {
            var mid = (fields.Average(f => f.Item1), fields.Average(f => f.Item2));
            var mc = new List<((int Tx, int Ty) Tl, double Score)>();
            for (int ty = hty - 10; ty <= hty + 10; ty++)
                for (int tx = htx - 10; tx <= htx + 10; tx++)
                {
                    if (!layers.TerrainFits(tx, ty, 2, 2, townHall: false)) continue;
                    var c = ((double)tx * 32 + 32, (double)ty * 32 + 32);
                    double off = fields.Min(f => D(f, c));
                    if (off < 1 * 32 || off > 4 * 32) continue;
                    if (zerg && D(c, hall) > ZergCreepTiles * 32) continue;
                    if (layers.AtNear(fromHall, (int)c.Item1, (int)c.Item2) == int.MaxValue) continue;
                    if (plateau != 0 && layers.PlateauAt((int)c.Item1, (int)c.Item2) != plateau) continue;
                    if (!OwnGround(c.Item1, c.Item2)) continue;
                    mc.Add(((tx, ty), D(c, mid)));
                }
            foreach (var (tl, _) in mc.OrderBy(c => c.Score).ThenBy(c => c.Tl.Ty).ThenBy(c => c.Tl.Tx))
            {
                if (mineral.Count >= count) break;
                if (!Free(tl.Tx, tl.Ty, 2, 2)) continue;
                mineral.Add(tl); taken.Add((tl.Tx, tl.Ty, 2, 2));
            }
        }
        return (front, mineral);
    }

    /// <summary>T179: how far from a hatchery's middle a colony may stand (its creep: a made hatchery spreads it to
    /// about 8 tiles within a couple of minutes, a placed one has it from the start).</summary>
    public const int ZergCreepTiles = 8;

    /// <summary>T179: a defense building's footprint in tiles (bunker 3x2, the others 2x2); units 1x1.</summary>
    public static (int W, int H) DefenseFootprint(ushort uid) => uid switch { 125 => (3, 2), 124 or 144 or 146 or 156 or 162 => (2, 2), _ => (1, 1) };

    /// <summary>T142: a race's town hall and worker (unit ids) for a trigger-made base.</summary>
    public static (ushort Hq, ushort Worker) RaceTownUnits(string? race) => race switch
    {
        "Zerg" => (131, 41),
        "Protoss" => (154, 64),
        _ => (106, 7),
    };

    /// <summary>T179: a town hall's mineral price (given with the worker that builds it in "worker" mode).</summary>
    public static uint TownHallPrice(string? race) => race == "Zerg" ? 300u : 400u;

    /// <summary>T142: the stock "Expansion ... Campaign Area Town" script of a race (the campaign maps run ZARx at a location).</summary>
    public static string AreaTownScript(string? race) => race switch { "Zerg" => "ZARx", "Protoss" => "PARx", _ => "TARx" };

    private static IEnumerable<string[]> Combinations(string[] items, int k)
    {
        if (k == 0) { yield return Array.Empty<string>(); yield break; }
        for (int i = 0; i <= items.Length - k; i++)
            foreach (var rest in Combinations(items[(i + 1)..], k - 1))
                yield return new[] { items[i] }.Concat(rest).ToArray();
    }

    private static IEnumerable<int[]> Permutations(int[] items, int k)
    {
        if (k == 0) { yield return Array.Empty<int>(); yield break; }
        for (int i = 0; i < items.Length; i++)
        {
            var rest = items.Where((_, j) => j != i).ToArray();
            foreach (var tail in Permutations(rest, k - 1))
                yield return new[] { items[i] }.Concat(tail).ToArray();
        }
    }
}
