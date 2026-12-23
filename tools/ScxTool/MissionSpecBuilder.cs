using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace ScxTool;

/// <summary>
/// Unified data-driven MissionSpec.json -> .scx builder.
/// Replaces per-mission C# classes with one reusable engine supporting:
///   - annihilation, resource_quota, commando, assassination, survival, three_way_choice
///   - UNIx hero stat scaling & custom display names
///   - Player-first / Council briefing sequencing with ShowPortrait, HidePortrait, and optional embedded WAVs
/// </summary>
public static class MissionSpecBuilder
{
    public class MissionSpec
    {
        public string MissionId { get; set; } = "";
        public string Title { get; set; } = "";
        public string Description { get; set; } = "";
        public string OutputFile { get; set; } = "";
        public string MissionType { get; set; } = "annihilation"; // annihilation | ally_rescue_defense | timed_raid | resource_quota | commando | assassination | survival | three_way_choice
        public string BaseMap { get; set; } = "";
        public bool StripResources { get; set; }
        public List<string> Objectives { get; set; } = new();
        public List<ForceSpec> Forces { get; set; } = new();
        public List<PlayerSpec> Players { get; set; } = new();
        public List<HeroStatSpec> Heroes { get; set; } = new();
        public BriefingSpec Briefing { get; set; } = new();
        public TypeConfigSpec TypeConfig { get; set; } = new();
    }

    public class ForceSpec
    {
        public string Name { get; set; } = "";
        public bool Allied { get; set; }
    }

    public class PlayerSpec
    {
        public int Slot { get; set; }          // 0..7
        public string Type { get; set; } = "Computer"; // Human | Computer | RescuePassive
        public string Race { get; set; } = "Terran";   // Zerg | Terran | Protoss
        public int Color { get; set; }         // 0=Red,1=Blue,2=Teal,3=Purple,4=Orange,5=Brown,6=White,7=Yellow
        public int Force { get; set; }         // 0..3
        public string Corner { get; set; } = "SW";     // SW | NW | NE | SE | Center
        public string? AiScript { get; set; }          // TMCx | PMCx | ZMCx | TLOf | PLOf | ZLOf | PMED ...
        public uint StartOre { get; set; }
        public uint StartGas { get; set; }
        public List<UnitGroupSpec> Units { get; set; } = new();
    }

    public class UnitGroupSpec
    {
        public ushort UnitId { get; set; }
        public int Count { get; set; } = 1;
        public int Dx { get; set; }
        public int Dy { get; set; }
        public int SpacingX { get; set; } = 32;
        public int SpacingY { get; set; } = 32;
        public int PerRow { get; set; } = 3;
    }

    public class HeroStatSpec
    {
        public int UnitId { get; set; }
        public string DisplayName { get; set; } = "";
        public uint Hp { get; set; }
        public byte Armor { get; set; }
        public int WeaponId { get; set; } = -1;
        public ushort WeaponDamage { get; set; }
        public ushort WeaponUpgradeBonus { get; set; }
    }

    public class BriefingSpec
    {
        /// <summary>The conference's meeting type (T039; T033 patterns in specs saved before).</summary>
        public string OpeningPattern { get; set; } = "player_first";
        /// <summary>The conference script the steps were made from (T039), for checks and later reading.</summary>
        public ConferenceDirector.Script? Script { get; set; }
        public List<BriefingStep> Steps { get; set; } = new();
    }

    public class BriefingStep
    {
        public string Action { get; set; } = "speak"; // show | hide | speak | wait | narrate
        public uint Slot { get; set; }
        public ushort UnitId { get; set; }
        public uint DurationMs { get; set; } = 4500;
        public string? Subtitle { get; set; }
        public string? WavFile { get; set; }
        /// <summary>Who speaks (T033): hq | hero | enemy1 | enemy2, and that speaker's race, for the voice.</summary>
        public string? Speaker { get; set; }
        public string? Race { get; set; }
        /// <summary>English line for the voice (TTS); not written into the map.</summary>
        public string? VoiceText { get; set; }
        /// <summary>The second half of a line split in two (T039): no voice and no sound of its own.</summary>
        public bool Continued { get; set; }
        /// <summary>The line tells the mission goal (T039).</summary>
        public bool Objective { get; set; }
    }

    public class TypeConfigSpec
    {
        public uint TargetOre { get; set; } = 10000;
        public uint TargetGas { get; set; } = 5000;
        /// <summary>resource_quota: "minerals" (10,000), "gas" (5,000) or "both" (T032), for the briefing to explain.</summary>
        public string? ResourceFocus { get; set; }
        public uint SurvivalSeconds { get; set; } = 600;
        public int TargetHeroOwner { get; set; } = 1;
        public ushort TargetHeroUnitId { get; set; } = 12;
        public string? TargetLabel { get; set; }
        public int RescuePlayerSlot { get; set; } = -1;
        public int AllyProtectSlot { get; set; } = -1;
        public string? AllyProtectLabel { get; set; }
        public List<KillMilestoneSpec> KillMilestones { get; set; } = new();
        public List<int> VictoryDestroyOwners { get; set; } = new();
        public List<int> NonFatalHeroUnitIds { get; set; } = new();
    }

    public class KillMilestoneSpec
    {
        public uint Kills { get; set; }
        public uint BonusOre { get; set; }
        public uint BonusGas { get; set; }
        public string Message { get; set; } = "";
    }

    private const ushort UNIT_MINERAL_1 = 176;
    private const ushort UNIT_MINERAL_2 = 177;
    private const ushort UNIT_MINERAL_3 = 178;
    private const ushort UNIT_GEYSER = 188;
    private const ushort UNIT_START_LOCATION = 214;
    public const ushort UNIT_MAP_REVEALER = 101;
    /// <summary>Timed raid (T036): locations 6-7 hold the enemy bases to destroy; padding around their buildings.</summary>
    public const uint RaidZoneFirstLoc = 6;
    private const int RaidZoneMaxCount = 2, RaidZonePad = 192, RaidRevealerMax = 16;
    /// <summary>The location around the rescuable support squad (after the raid targets 6 and 7), T050.</summary>
    public const uint SupportSquadLoc = 8;
    private const int SupportSquadPad = 128;
    /// <summary>Seconds the timed raid keeps the enemy base in sight before the revealers go.</summary>
    public const uint RaidRevealSeconds = 20;
    /// <summary>Timed raid time limit (T036): never under 15 minutes.</summary>
    public const uint MinRaidSeconds = 900, MaxRaidSeconds = 1800;

    /// <summary>The countdown a mission sets: a timed raid between 15 and 30 minutes (T036), others as the spec says.</summary>
    public static uint TimerSeconds(MissionSpec spec) => spec.MissionType == "timed_raid"
        ? Math.Clamp(spec.TypeConfig.SurvivalSeconds, MinRaidSeconds, MaxRaidSeconds)
        : spec.TypeConfig.SurvivalSeconds;
    private const ushort COND_ANY_UNIT = 229;
    private const ushort COND_BUILDINGS = 231;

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

    // "{P1_CLOCK}" tokens of older specs, and clock or compass phrases such as "7시 방향의", "(11시)",
    // "5 o'clock" or "북서쪽 " that place a force on the map.
    private static readonly System.Text.RegularExpressions.Regex PositionToken = new(@"\{P\d+_CLOCK\}");
    private static readonly System.Text.RegularExpressions.Regex PositionPhrase = new(
        @"\(\s*(?:1[0-2]|[1-9])\s*시\s*\)|(?:1[0-2]|[1-9])\s*시\s*방향(?:의|에서|에|으로|쪽)?|\b(?:1[0-2]|[1-9])\s*o'?clock\b|(?:북서|북동|남서|남동)(?:쪽|방향)(?:의|에서|에|으로)?");

    /// <summary>
    /// A player-visible text without anything that says where a force starts on the map (T027): the
    /// player finds the enemy by scouting. Removes the phrases above and tidies the spaces they leave.
    /// </summary>
    public static string HidePositions(string text)
    {
        if (string.IsNullOrEmpty(text)) return text;
        string s = PositionPhrase.Replace(PositionToken.Replace(text, ""), "");
        var lines = s.Split('\n').Select(line =>
        {
            string cr = line.EndsWith('\r') ? "\r" : "";
            string body = System.Text.RegularExpressions.Regex.Replace(line.TrimEnd('\r'), @"[ \t]{2,}", " ");
            body = System.Text.RegularExpressions.Regex.Replace(body, @"^(\s*[-•]) +", "$1 ").TrimEnd();
            return body + cr;
        });
        return string.Join("\n", lines);
    }

    /// <summary>Removes position phrases from every text of the spec a player sees in game (T027).</summary>
    public static void HidePositions(MissionSpec spec)
    {
        spec.Title = HidePositions(spec.Title);
        spec.Description = HidePositions(spec.Description);
        for (int i = 0; i < spec.Objectives.Count; i++) spec.Objectives[i] = HidePositions(spec.Objectives[i]);
        foreach (var step in spec.Briefing.Steps) if (step.Subtitle != null) step.Subtitle = HidePositions(step.Subtitle);
        foreach (var f in spec.Forces) f.Name = HidePositions(f.Name);
        foreach (var h in spec.Heroes) h.DisplayName = HidePositions(h.DisplayName);
        foreach (var km in spec.TypeConfig.KillMilestones) km.Message = HidePositions(km.Message);
        if (spec.TypeConfig.TargetLabel != null) spec.TypeConfig.TargetLabel = HidePositions(spec.TypeConfig.TargetLabel);
        if (spec.TypeConfig.AllyProtectLabel != null) spec.TypeConfig.AllyProtectLabel = HidePositions(spec.TypeConfig.AllyProtectLabel);
    }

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

    /// <summary>
    /// Start locations a player can build from: at least 4 mineral fields (more than 64, so not walls)
    /// within 12 tiles. Some tournament maps, such as (2)Crossing Field II, put extra start locations for
    /// observers on empty ground; a force placed there had nothing to mine (T026). When fewer than two
    /// starts pass, all of them are used as before.
    /// </summary>
    /// <summary>
    /// Countdown triggers also wait this long into the game, so that a countdown the opening trigger has not
    /// started yet (it reads 0) can never end the mission at once (T032).
    /// </summary>
    public const uint CountdownGraceSeconds = 5;

    /// <summary>A unit of players 1-8 in a base map that is not a resource or a start location.</summary>
    public static bool IsMapMakersPlayerUnit(ChkUnit u) =>
        u.Owner < 8 && u.UnitId is not (UNIT_START_LOCATION or UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3 or UNIT_GEYSER);

    /// <summary>Half width, half height (pixels) and whether it is a building, as unit placement sees it.</summary>
    public static (int HalfW, int HalfH, bool IsBuilding) Footprint(ushort uid) => uid switch
    {
        106 or 131 or 132 or 133 or 154 => (72, 56, true),            // CC / Hatchery / Lair / Hive / Nexus
        111 or 113 or 114 or 160 or 167 or 166 => (60, 44, true),     // Barracks / Factory / Starport / Gateway / etc.
        109 or 125 or 135 or 138 or 140 or 142 or 146 or 156 or 162 or 164 => (48, 36, true), // Depot / Bunker / Pool / Pylon / Cannon / Core
        176 or 177 or 178 => (48, 32, true),                          // Mineral fields
        188 => (72, 48, true),                                        // Vespene geyser
        >= 106 and <= 201 => (48, 36, true),                          // other buildings and neutral structures
        _ => (20, 20, false)                                          // Ground/air units
    };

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

    public static string BuildFromFile(string specPath, string baseMapsDir, string outputDir, string? wavDir = null, string? deployDir = null, bool randomizeCorners = false)
    {
        string rawJson = File.ReadAllText(specPath);
        var spec = JsonSerializer.Deserialize<MissionSpec>(rawJson, new JsonSerializerOptions
        {
            PropertyNameCaseInsensitive = true
        }) ?? throw new InvalidDataException($"Failed to parse MissionSpec: {specPath}");

        var (outPath, _) = BuildFromSpec(spec, baseMapsDir, outputDir, wavDir, deployDir, randomizeCorners);
        return outPath;
    }

    public static (string OutputPath, Dictionary<int, string> AssignedCorners) BuildFromSpec(
        MissionSpec spec,
        string baseMapsDir,
        string outputDir,
        string? wavDir = null,
        string? deployDir = null,
        bool randomizeCorners = false)
    {
        HidePositions(spec);
        string baseMapPath = Path.Combine(baseMapsDir, spec.BaseMap);
        if (!File.Exists(baseMapPath))
            throw new FileNotFoundException($"Base map not found: {baseMapPath}");

        string outName = string.IsNullOrEmpty(spec.OutputFile) ? $"{spec.MissionId}.scx" : spec.OutputFile;
        string outputMapPath = Path.Combine(outputDir, outName);

        var baseMpq = MpqArchive.Open(baseMapPath);
        byte[] rawChk = baseMpq.ReadFile(@"staredit\scenario.chk");
        var doc = ChkDocument.Parse(rawChk);

        // Our strings (title, objectives, briefing, trigger text) go into STRx, which StarCraft reads only in
        // VER 206 maps. Many official maps are VER 205 with a legacy "STR " section only: StarCraft read STR
        // and the mission had no objectives, briefing or trigger text (T026). Start from the map's STR
        // strings, at the same indices, and mark the map VER 206 below.
        byte[]? baseStrx = doc.GetSectionData("STRx");
        var strx = baseStrx != null
            ? StrxTable.Parse(baseStrx)
            : StrxTable.FromLegacyStr(doc.GetSectionData("STR ") ?? Array.Empty<byte>());
        int sMapName = strx.Add(spec.Title);
        int sMapDesc = strx.Add(spec.Description);
        int sWavBeep = strx.Add(@"sound\Misc\UTmWht00.WAV");
        int sWavAlert = strx.Add(@"sound\Misc\TRescue.wav");

        string objectivesText = string.Join("\r\n", spec.Objectives);
        int sObjectives = strx.Add(objectivesText);

        // Apply UNIx Hero Stat Scaling
        foreach (var h in spec.Heroes)
        {
            int nameId = string.IsNullOrEmpty(h.DisplayName) ? 0 : strx.Add(h.DisplayName);
            doc.SetUnixHeroStats(h.UnitId, h.Hp, h.Armor, nameId, h.WeaponId, h.WeaponDamage, h.WeaponUpgradeBonus);
        }

        // SPRP
        byte[] sprp = new byte[4];
        BitConverter.GetBytes((ushort)sMapName).CopyTo(sprp, 0);
        BitConverter.GetBytes((ushort)sMapDesc).CopyTo(sprp, 2);
        doc.SetSectionData("SPRP", sprp);

        // OWNR / IOWN / SIDE / COLR
        byte[] ownr = new byte[12];
        byte[] side = { 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 4 };
        byte[] colr = { 0, 1, 2, 3, 4, 5, 6, 7 };
        byte[] forc = new byte[20];
        for (int i = 0; i < 8; i++) forc[i] = 3;

        foreach (var p in spec.Players)
        {
            ownr[p.Slot] = p.Type switch
            {
                "Human" => (byte)6,
                "RescuePassive" => (byte)3,
                _ => (byte)5
            };
            side[p.Slot] = p.Race switch
            {
                "Zerg" => (byte)0,
                "Terran" => (byte)1,
                "Protoss" => (byte)2,
                _ => (byte)1
            };
            colr[p.Slot] = (byte)p.Color;
            forc[p.Slot] = (byte)Math.Clamp(p.Force, 0, 3);
        }

        for (int f = 0; f < 4; f++)
        {
            string fname = f < spec.Forces.Count ? spec.Forces[f].Name : $"Force {f + 1}";
            int fStr = strx.Add(fname);
            BitConverter.GetBytes((ushort)fStr).CopyTo(forc, 8 + f * 2);
            bool allied = f < spec.Forces.Count && spec.Forces[f].Allied;
            forc[16 + f] = allied ? (byte)0x0E : (byte)0x00;
        }

        doc.SetSectionData("OWNR", ownr);
        doc.SetSectionData("IOWN", (byte[])ownr.Clone());
        doc.SetSectionData("SIDE", side);
        doc.SetSectionData("COLR", colr);
        doc.SetSectionData("FORC", forc);

        // Extract Start Locations geometrically from base map
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        // Only starts with minerals nearby take a force; observer spots on empty ground are left out (T026).
        var origStarts = PlayableStarts(units);
        // Read before resources are stripped: the free expansions stand in for missing corners and the centre.
        byte[]? dimForSpots = doc.GetSectionData("DIM ");
        var expansionSpots = ExpansionSpots(units,
            dimForSpots != null && dimForSpots.Length >= 4 ? BitConverter.ToUInt16(dimForSpots, 0) * 32 : 4096,
            dimForSpots != null && dimForSpots.Length >= 4 ? BitConverter.ToUInt16(dimForSpots, 2) * 32 : 4096);
        units.RemoveAll(u => u.UnitId == UNIT_START_LOCATION);
        // Units and buildings the map maker gave players 1-8 (UMS maps have turrets, heroes and the like) are
        // not part of our mission: only the spec's forces belong to players. Resources stay whoever owns them;
        // neutral critters, structures and doodads stay too (T030).
        units.RemoveAll(IsMapMakersPlayerUnit);
        // Base maps from before T023 marked resource amounts as not valid, so StarCraft gave every field 0.
        // Mark them valid; maps that already do (official maps) are left as they are.
        foreach (var u in units)
            if (u.UnitId is UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3 or UNIT_GEYSER
                && u.ResourceAmount > 0 && (u.ValidProps & 0x0010) == 0)
                u.ValidProps = (ushort)((u.ValidProps & ~0x0008) | ChkUnit.ValidResourceProps);
        if (spec.StripResources)
        {
            // Mineral walls (tiny amounts) are terrain, not income: they stay.
            units.RemoveAll(u => u.UnitId == UNIT_GEYSER
                                 || ((u.UnitId is UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3) && u.ResourceAmount > 64));
        }

        // Map size from DIM (tiles x 32 px); base maps come in 96, 128 and 192 tiles.
        byte[]? dimSec = doc.GetSectionData("DIM ");
        int mapPxW = dimSec != null && dimSec.Length >= 4 ? BitConverter.ToUInt16(dimSec, 0) * 32 : 4096;
        int mapPxH = dimSec != null && dimSec.Length >= 4 ? BitConverter.ToUInt16(dimSec, 2) * 32 : 4096;
        int midX = mapPxW / 2, midY = mapPxH / 2;

        var corners = MapStartsToCorners(
            origStarts.Select(u => ((int)u.X, (int)u.Y)).ToList(), mapPxW, mapPxH, out var standInCorners, expansionSpots);
        // The centre of a tournament map can be a cliff or empty space: use the free expansion nearest to it
        // (within a quarter of the map), otherwise the middle itself as before.
        var usedSpots = corners.Values.ToHashSet();
        var centreSpot = expansionSpots.Where(p => !usedSpots.Contains(p))
            .OrderBy(p => Math.Abs(p.X - midX) + Math.Abs(p.Y - midY)).Cast<(int X, int Y)?>().FirstOrDefault();
        corners["Center"] = centreSpot is { } cs && Math.Abs(cs.X - midX) + Math.Abs(cs.Y - midY) <= (mapPxW + mapPxH) / 4
            ? cs : (midX, midY);

        // Resolve player corners (supporting "Random" and randomizeCorners=true)
        var assignedCorners = new Dictionary<int, string>();
        var takenCorners = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        if (!randomizeCorners)
        {
            foreach (var p in spec.Players)
            {
                if (!string.Equals(p.Corner, "Random", StringComparison.OrdinalIgnoreCase) && corners.ContainsKey(p.Corner))
                {
                    assignedCorners[p.Slot] = p.Corner;
                    takenCorners.Add(p.Corner);
                }
            }
        }

        // Real start locations first; corners that only have a stand-in spot (3-player maps) go last,
        // and the players that need a base (human and computer) pick before the rescue squad.
        var availableCorners = CornerOrder
            .Where(c => !takenCorners.Contains(c))
            .OrderBy(c => standInCorners.Contains(c) ? 1 : 0)
            .ThenBy(_ => Random.Shared.Next())
            .ToList();

        int availIdx = 0;
        var randomizedSlots = new HashSet<int>();
        foreach (var p in spec.Players.OrderBy(p => p.Type == "RescuePassive" ? 1 : 0))
        {
            if (assignedCorners.ContainsKey(p.Slot)) continue;
            string picked = availIdx < availableCorners.Count
                ? availableCorners[availIdx++]
                : CornerOrder[Random.Shared.Next(CornerOrder.Length)];
            assignedCorners[p.Slot] = picked;
            randomizedSlots.Add(p.Slot);
        }

        // Objectives no longer say where each force starts: finding the enemy is part of the game (T027).
        // {P#_CLOCK} tokens of specs saved before that are removed in HidePositions above.

        // MRGN Locations (1=SW, 2=NW, 3=NE, 4=SE, 5=Center) computed from actual base map coordinates
        byte[] mrgn = (byte[])(doc.GetSectionData("MRGN") ?? new byte[5100]).Clone();
        void SetLoc(int loc1Based, uint left, uint top, uint right, uint bottom, string name)
        {
            int o = (loc1Based - 1) * 20;
            BitConverter.GetBytes(left).CopyTo(mrgn, o);
            BitConverter.GetBytes(top).CopyTo(mrgn, o + 4);
            BitConverter.GetBytes(right).CopyTo(mrgn, o + 8);
            BitConverter.GetBytes(bottom).CopyTo(mrgn, o + 12);
            BitConverter.GetBytes((ushort)strx.Add(name)).CopyTo(mrgn, o + 16);
            BitConverter.GetBytes((ushort)0x0000).CopyTo(mrgn, o + 18);
        }
        void SetCornerLoc(int loc1Based, string cornerKey, string name)
        {
            var (cx, cy) = corners[cornerKey];
            SetLoc(
                loc1Based,
                (uint)Math.Clamp(cx - 384, 0, mapPxW),
                (uint)Math.Clamp(cy - 384, 0, mapPxH),
                (uint)Math.Clamp(cx + 384, 0, mapPxW),
                (uint)Math.Clamp(cy + 384, 0, mapPxH),
                name);
        }
        SetCornerLoc(1, "SW", "Sector_SW");
        SetCornerLoc(2, "NW", "Sector_NW");
        SetCornerLoc(3, "NE", "Sector_NE");
        SetCornerLoc(4, "SE", "Sector_SE");
        SetLoc(5, (uint)(midX - 256), (uint)(midY - 256), (uint)(midX + 256), (uint)(midY + 256), "Sector_Center");
        doc.SetSectionData("MRGN", mrgn);

        uint CornerToLoc(string c) => c switch
        {
            "SW" => 1, "NW" => 2, "NE" => 3, "SE" => 4, "Center" => 5, _ => 1
        };

        // Place Start Locations & Units with collision-safe spiral search against minerals, geysers, and already-placed units/buildings
        var occupiedRects = new List<(int Left, int Top, int Right, int Bottom)>();
        // Terrain: units only where they can walk, buildings only where they can be built (T029).
        var placement = PlacementFor(doc, baseMapsDir, spec.BaseMap);
        var GetFootprint = Footprint;
        bool IsAreaClear(int cx, int cy, int hw, int hh, bool isBuilding)
        {
            int pad = isBuilding ? 12 : 4;
            int l = cx - hw - pad, r = cx + hw + pad, t = cy - hh - pad, b = cy + hh + pad;
            if (l < 96 || t < 96 || r > mapPxW - 96 || b > mapPxH - 96) return false;
            if (placement != null && !TerrainAllows(placement, cx, cy, hw, hh, isBuilding)) return false;
            foreach (var o in occupiedRects)
            {
                if (l < o.Right && r > o.Left && t < o.Bottom && b > o.Top) return false;
            }
            return true;
        }
        // Nearest clear spot to the wanted one; failing that, nearest to the player's start location; failing
        // that too, the wanted spot as before.
        (int X, int Y) FindClearSpot(int desiredX, int desiredY, ushort uid, (int X, int Y) fallback)
        {
            var (hw, hh, isB) = GetFootprint(uid);
            int sx = Math.Clamp(desiredX, 160, mapPxW - 160);
            int sy = Math.Clamp(desiredY, 160, mapPxH - 160);
            return SearchAround(sx, sy, hw, hh, isB, 18)
                ?? SearchAround(Math.Clamp(fallback.X, 160, mapPxW - 160), Math.Clamp(fallback.Y, 160, mapPxH - 160), hw, hh, isB, 40)
                ?? (sx, sy);
        }
        (int X, int Y)? SearchAround(int sx, int sy, int hw, int hh, bool isB, int rings)
        {
            if (IsAreaClear(sx, sy, hw, hh, isB)) return (sx, sy);
            int step = isB ? 32 : 24;
            for (int ring = 1; ring <= rings; ring++)
            {
                int rad = ring * step;
                for (int dy = -rad; dy <= rad; dy += step)
                {
                    for (int dx = -rad; dx <= rad; dx += step)
                    {
                        if (Math.Abs(dx) != rad && Math.Abs(dy) != rad) continue;
                        int cx = sx + dx;
                        int cy = sy + dy;
                        if (IsAreaClear(cx, cy, hw, hh, isB)) return (cx, cy);
                    }
                }
            }
            return null;
        }

        // Seed occupied rects with existing map minerals, geysers, and neutral structures
        foreach (var existing in units)
        {
            if (existing.UnitId == UNIT_START_LOCATION) continue;
            var (hw, hh, _) = GetFootprint(existing.UnitId);
            occupiedRects.Add((existing.X - hw, existing.Y - hh, existing.X + hw, existing.Y + hh));
        }

        uint nextSerial = (units.Count > 0 ? units.Max(u => u.Serial) : 1000u) + 1u;
        void AddUnit(ushort uid, byte owner, int x, int y, (int X, int Y) home, bool checkOverlap = true)
        {
            int px = Math.Clamp(x, 96, mapPxW - 96);
            int py = Math.Clamp(y, 96, mapPxH - 96);
            if (checkOverlap && uid != UNIT_START_LOCATION)
            {
                (px, py) = FindClearSpot(px, py, uid, home);
                var (hw, hh, _) = GetFootprint(uid);
                occupiedRects.Add((px - hw, py - hh, px + hw, py + hh));
            }
            units.Add(new ChkUnit
            {
                Serial = nextSerial++,
                X = (ushort)px,
                Y = (ushort)py,
                UnitId = uid,
                Owner = owner,
                HpPercent = 100,
                ShieldPercent = 100,
                EnergyPercent = 100
            });
        }

        foreach (var p in spec.Players)
        {
            string actualCorner = assignedCorners.GetValueOrDefault(p.Slot, "SW");
            var (bx, by) = corners.GetValueOrDefault(actualCorner, corners["SW"]);
            var (dirX, dirY) = CornerDir(bx, by, midX, midY);
            bool flipFromOrig = randomizedSlots.Contains(p.Slot) && actualCorner != "Center";
            AddUnit(UNIT_START_LOCATION, (byte)p.Slot, bx, by, (bx, by), checkOverlap: false);
            foreach (var ug in p.Units)
            {
                int dx = ug.Dx;
                int dy = ug.Dy;
                if (flipFromOrig && !string.Equals(p.Corner, "Random", StringComparison.OrdinalIgnoreCase) && corners.TryGetValue(p.Corner, out var origPos))
                {
                    var (odx, ody) = CornerDir(origPos.X, origPos.Y, midX, midY);
                    if (odx != dirX) dx = -dx;
                    if (ody != dirY) dy = -dy;
                }
                else if (flipFromOrig)
                {
                    // Assume spec authored relative to (dirX=+1, dirY=+1) when Corner="Random"
                    dx = Math.Abs(dx) * dirX;
                    dy = Math.Abs(dy) * dirY;
                }
                int perRow = Math.Max(1, ug.PerRow);
                for (int i = 0; i < ug.Count; i++)
                {
                    int ux = bx + dx + (i % perRow) * ug.SpacingX;
                    int uy = by + dy + (i / perRow) * ug.SpacingY;
                    AddUnit(ug.UnitId, (byte)p.Slot, ux, uy, (bx, by), checkOverlap: true);
                }
            }
        }

        // Timed raid (T036): the target is the enemy's main base, a location around the buildings placed for it,
        // and the player starts with that base in sight (map revealers of the player's own, removed after a while:
        // the explored base stays on the map). Buildings the AI puts up elsewhere later do not hold the victory back.
        var raidZones = new List<(int Owner, uint Loc)>();
        var raidHuman = spec.Players.FirstOrDefault(p => p.Type == "Human") ?? spec.Players.First();
        if (spec.MissionType == "timed_raid")
        {
            var raidOwners = spec.TypeConfig.VictoryDestroyOwners.Count > 0
                ? spec.TypeConfig.VictoryDestroyOwners
                : spec.Players.Where(p => p.Type == "Computer" && p.Force != raidHuman.Force).Select(p => p.Slot).ToList();
            uint loc = RaidZoneFirstLoc;
            foreach (int owner in raidOwners.Distinct().Take(RaidZoneMaxCount))
            {
                var bases = units.Where(u => u.Owner == owner && Footprint(u.UnitId).IsBuilding && u.UnitId is not (UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3 or UNIT_GEYSER)).ToList();
                if (bases.Count == 0) continue;
                int l = bases.Min(u => u.X - Footprint(u.UnitId).HalfW) - RaidZonePad;
                int t = bases.Min(u => u.Y - Footprint(u.UnitId).HalfH) - RaidZonePad;
                int r = bases.Max(u => u.X + Footprint(u.UnitId).HalfW) + RaidZonePad;
                int b = bases.Max(u => u.Y + Footprint(u.UnitId).HalfH) + RaidZonePad;
                SetLoc((int)loc, (uint)Math.Max(0, l), (uint)Math.Max(0, t), (uint)Math.Min(mapPxW, r), (uint)Math.Min(mapPxH, b), $"Raid_Target_P{owner + 1}");
                raidZones.Add((owner, loc));
                loc++;
                foreach (var bld in bases.Take(RaidRevealerMax))
                    AddUnit(UNIT_MAP_REVEALER, (byte)raidHuman.Slot, bld.X, bld.Y, (bld.X, bld.Y), checkOverlap: false);
            }
            doc.SetSectionData("MRGN", mrgn);
        }

        // The support squad's spot (T050): its "joined" message needs the player's own units there, not only the
        // squad's player left with no units. That player is also emptied when the squad is killed, and when the game
        // ends, so the message came up at every victory.
        uint supportLoc = 0;
        if (spec.TypeConfig.RescuePlayerSlot >= 0)
        {
            var squad = units.Where(u => u.Owner == spec.TypeConfig.RescuePlayerSlot && u.UnitId != UNIT_START_LOCATION).ToList();
            if (squad.Count > 0)
            {
                SetLoc((int)SupportSquadLoc,
                    (uint)Math.Max(0, squad.Min(u => u.X) - SupportSquadPad), (uint)Math.Max(0, squad.Min(u => u.Y) - SupportSquadPad),
                    (uint)Math.Min(mapPxW, squad.Max(u => u.X) + SupportSquadPad), (uint)Math.Min(mapPxH, squad.Max(u => u.Y) + SupportSquadPad),
                    "Support_Squad");
                doc.SetSectionData("MRGN", mrgn);
                supportLoc = SupportSquadLoc;
            }
        }
        doc.SetSectionData("UNIT", ChkUnit.SerializeAll(units));

        // Optional embedded WAVs + Briefing (MBRF)
        var mpqFiles = new Dictionary<string, byte[]>();
        byte[] wavSec = (byte[])(doc.GetSectionData("WAV ") ?? new byte[2048]).Clone();
        void RegisterWav(int strId)
        {
            for (int i = 0; i < 512; i++)
            {
                uint cur = BitConverter.ToUInt32(wavSec, i * 4);
                if (cur == (uint)strId) return;
                if (cur == 0)
                {
                    BitConverter.GetBytes((uint)strId).CopyTo(wavSec, i * 4);
                    return;
                }
            }
        }

        var briefing = new ChkTrigger();
        briefing.Conditions.Add(TriggerCondition.BriefingCondition());
        briefing.Players[0] = 1;
        briefing.Actions.Add(TriggerAction.BriefingMissionObjectives((uint)sObjectives));
        briefing.Actions.Add(TriggerAction.BriefingWait(400));

        foreach (var step in spec.Briefing.Steps)
        {
            switch (step.Action.ToLowerInvariant())
            {
                case "show":
                    briefing.Actions.Add(TriggerAction.BriefingShowPortrait(step.Slot, step.UnitId));
                    break;
                case "hide":
                    briefing.Actions.Add(TriggerAction.BriefingHidePortrait(step.Slot));
                    break;
                case "wait":
                    briefing.Actions.Add(TriggerAction.BriefingWait(step.DurationMs));
                    break;
                case "narrate":
                    // A line with no one speaking (T039): the scene, the end of the conference.
                    briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)strx.Add(step.Subtitle ?? ""), step.DurationMs + 300));
                    briefing.Actions.Add(TriggerAction.BriefingWait(step.DurationMs + 300));
                    break;
                case "speak":
                    int sLine = strx.Add(step.Subtitle ?? "");
                    if (step.Continued) { }
                    else if (!string.IsNullOrEmpty(step.WavFile) && !string.IsNullOrEmpty(wavDir))
                    {
                        string diskWav = Path.Combine(wavDir, step.WavFile);
                        if (File.Exists(diskWav))
                        {
                            string mpqWav = $@"staredit\wav\{step.WavFile}";
                            mpqFiles[mpqWav] = File.ReadAllBytes(diskWav);
                            int sW = strx.Add(mpqWav);
                            RegisterWav(sW);
                            briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sW, step.DurationMs));
                        }
                        else
                        {
                            briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
                        }
                    }
                    else
                    {
                        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
                    }
                    briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(step.Slot, step.DurationMs));
                    briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sLine, step.DurationMs + 300));
                    briefing.Actions.Add(TriggerAction.BriefingWait(step.DurationMs + 500));
                    break;
            }
        }
        doc.SetSectionData("WAV ", wavSec);
        doc.SetSectionData("MBRF", ChkTrigger.SerializeAll(new[] { briefing }));

        // Triggers (TRIG)
        var triggers = new List<ChkTrigger>();
        var human = spec.Players.FirstOrDefault(p => p.Type == "Human") ?? spec.Players.First();
        uint humanSlot = (uint)human.Slot;

        // Player init triggers
        foreach (var p in spec.Players)
        {
            string actualCorner = assignedCorners.GetValueOrDefault(p.Slot, "SW");
            var t = new ChkTrigger();
            t.Conditions.Add(TriggerCondition.Always());
            t.Players[p.Slot] = 1;
            if (p.StartOre > 0) t.Actions.Add(TriggerAction.SetResources((uint)p.Slot, p.StartOre, 0));
            if (p.StartGas > 0) t.Actions.Add(TriggerAction.SetResources((uint)p.Slot, p.StartGas, 1));
            if (!string.IsNullOrEmpty(p.AiScript))
                t.Actions.Add(TriggerAction.RunAiScriptAtLocation(p.AiScript, CornerToLoc(actualCorner)));
            if (p.Type == "Human")
            {
                t.Actions.Add(TriggerAction.CenterView(CornerToLoc(actualCorner)));
                t.Actions.Add(TriggerAction.SetMissionObjectives((uint)sObjectives));
                if (spec.MissionType is "survival" or "timed_raid" or "ally_rescue_defense")
                {
                    if (spec.TypeConfig.SurvivalSeconds > 0)
                        t.Actions.Add(TriggerAction.SetCountdownTimer(TimerSeconds(spec)));
                }
                if (spec.MissionType == "ally_rescue_defense" && spec.TypeConfig.AllyProtectSlot >= 0)
                {
                    var allyPlayer = spec.Players.FirstOrDefault(x => x.Slot == spec.TypeConfig.AllyProtectSlot);
                    if (allyPlayer != null)
                        t.Actions.Add(TriggerAction.MinimapPing(CornerToLoc(assignedCorners.GetValueOrDefault(allyPlayer.Slot, "NE"))));
                    t.Actions.Add(TriggerAction.DisplayText((uint)strx.Add($"\x07긴급 구원: \x04{spec.TypeConfig.AllyProtectLabel ?? "동맹 기지"}가 적의 공세를 받고 있습니다! 동맹 본진을 지켜내십시오!")));
                }
                // No minimap ping at the enemy: finding the enemy is part of the game (T027). The pings were
                // never shown before T032 (wrong action number), so this keeps what players saw.
                if (spec.MissionType == "timed_raid")
                {
                    t.Actions.Add(TriggerAction.DisplayText((uint)strx.Add("\x07신속 기습: \x04적 증원군이 복귀하기 전에 제한 시간 안에 적 본진의 건물을 모두 파괴하십시오!")));
                }
            }
            if (t.Actions.Count > 0) triggers.Add(t);
        }

        // Timed raid (T036): the enemy base was in sight at the start; the revealers go after a while.
        if (raidZones.Count > 0)
        {
            var tv = new ChkTrigger();
            tv.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(RaidRevealSeconds));
            tv.Players[humanSlot] = 1;
            tv.Actions.Add(TriggerAction.RemoveUnit(humanSlot, UNIT_MAP_REVEALER));
            triggers.Add(tv);
        }

        // Kill milestones
        foreach (var km in spec.TypeConfig.KillMilestones)
        {
            var tk = new ChkTrigger();
            tk.Conditions.Add(TriggerCondition.KillsAtLeast(humanSlot, COND_ANY_UNIT, km.Kills));
            tk.Players[humanSlot] = 1;
            if (km.BonusOre > 0) tk.Actions.Add(TriggerAction.SetResources(humanSlot, km.BonusOre, 0, modifier: 8));
            if (km.BonusGas > 0) tk.Actions.Add(TriggerAction.SetResources(humanSlot, km.BonusGas, 1, modifier: 8));
            tk.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
            tk.Actions.Add(TriggerAction.DisplayText((uint)strx.Add(km.Message)));
            triggers.Add(tk);
        }

        // Support squad joined: the squad's player has no units left AND the player's own units are at the squad's
        // spot (rescued units turn the player's there). Without the second, the squad killed or the game ending
        // (which empties the other players) showed it too, at every victory (T050).
        if (spec.TypeConfig.RescuePlayerSlot >= 0 && supportLoc > 0)
        {
            var tr = new ChkTrigger();
            tr.Conditions.Add(TriggerCondition.CommandAtMost((uint)spec.TypeConfig.RescuePlayerSlot, COND_ANY_UNIT, 0));
            tr.Conditions.Add(TriggerCondition.BringAtLeast(humanSlot, COND_ANY_UNIT, supportLoc, 1));
            tr.Players[humanSlot] = 1;
            tr.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
            tr.Actions.Add(TriggerAction.DisplayText((uint)strx.Add("\x07지원 보고: \x04아군 지원 부대가 합류했습니다!")));
            triggers.Add(tr);
        }

        // Non-fatal hero KIA notifications
        foreach (var hUid in spec.TypeConfig.NonFatalHeroUnitIds)
        {
            var th = new ChkTrigger();
            th.Conditions.Add(TriggerCondition.CommandAtMost(humanSlot, (ushort)hUid, 0));
            th.Players[humanSlot] = 1;
            th.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
            th.Actions.Add(TriggerAction.DisplayText((uint)strx.Add("\x07영웅 후송: \x04치명적인 피해를 입어 후방으로 후송되었습니다. (다음 미션에서 복귀)")));
            triggers.Add(th);
        }

        // Victory trigger based on MissionType!
        int sWinMsg = strx.Add($"\x07작전 성공: \x04{spec.Title} 완료!");
        switch (spec.MissionType)
        {
            case "resource_quota":
                var twr = new ChkTrigger();
                // Only the resources the mission asks for (T032: minerals, gas or both).
                if (spec.TypeConfig.TargetOre > 0 || spec.TypeConfig.TargetGas == 0)
                    twr.Conditions.Add(TriggerCondition.AccumulateAtLeast(humanSlot, 0, Math.Max(spec.TypeConfig.TargetOre, 1u)));
                if (spec.TypeConfig.TargetGas > 0)
                    twr.Conditions.Add(TriggerCondition.AccumulateAtLeast(humanSlot, 1, spec.TypeConfig.TargetGas));
                twr.Players[humanSlot] = 1;
                twr.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                twr.Actions.Add(TriggerAction.DisplayText((uint)sWinMsg));
                twr.Actions.Add(TriggerAction.Wait(3000));
                twr.Actions.Add(TriggerAction.Victory());
                triggers.Add(twr);
                break;

            case "survival":
                if (spec.TypeConfig.SurvivalSeconds >= 180)
                {
                    uint half = spec.TypeConfig.SurvivalSeconds / 2;
                    uint quarter = spec.TypeConfig.SurvivalSeconds / 4;
                    var enemyPrimary = spec.Players.FirstOrDefault(p => p.Type == "Computer" && p.Force != human.Force);
                    uint enemyLoc = enemyPrimary != null ? CornerToLoc(assignedCorners.GetValueOrDefault(enemyPrimary.Slot, "NW")) : 2u;
                    ushort waveUnit = enemyPrimary?.Race switch
                    {
                        "Terran" => (ushort)0,  // Marine
                        "Protoss" => (ushort)65, // Zealot
                        _ => (ushort)38          // Hydralisk
                    };

                    var wave1 = new ChkTrigger();
                    wave1.Conditions.Add(TriggerCondition.CountdownTimerAtMost(half));
                    wave1.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(CountdownGraceSeconds));
                    wave1.Players[humanSlot] = 1;
                    wave1.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                    wave1.Actions.Add(TriggerAction.DisplayText((uint)strx.Add("\x06전선 경보: \x04적 추가 공세 부대가 전장에 투입되었습니다! 방어선을 유지하십시오!")));
                    if (enemyPrimary != null)
                        wave1.Actions.Add(TriggerAction.CreateUnits((uint)enemyPrimary.Slot, waveUnit, 6, enemyLoc));
                    triggers.Add(wave1);

                    var wave2 = new ChkTrigger();
                    wave2.Conditions.Add(TriggerCondition.CountdownTimerAtMost(quarter));
                    wave2.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(CountdownGraceSeconds));
                    wave2.Players[humanSlot] = 1;
                    wave2.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                    wave2.Actions.Add(TriggerAction.DisplayText((uint)strx.Add("\x07최종 방어: \x04증원 도착이 임박했습니다! 마지막 적 공세를 버텨내십시오!")));
                    if (enemyPrimary != null)
                        wave2.Actions.Add(TriggerAction.CreateUnits((uint)enemyPrimary.Slot, waveUnit, 8, enemyLoc));
                    triggers.Add(wave2);
                }
                var tws = new ChkTrigger();
                tws.Conditions.Add(TriggerCondition.CountdownTimerAtMost(0));
                tws.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(CountdownGraceSeconds));
                tws.Players[humanSlot] = 1;
                tws.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                tws.Actions.Add(TriggerAction.DisplayText((uint)sWinMsg));
                tws.Actions.Add(TriggerAction.Wait(3000));
                tws.Actions.Add(TriggerAction.Victory());
                triggers.Add(tws);
                break;

            case "ally_rescue_defense":
                // Victory Option A: Destroy all aggressor enemy buildings while ally still stands
                var twAllyDestroy = new ChkTrigger();
                var aggTargets = spec.TypeConfig.VictoryDestroyOwners.Count > 0
                    ? spec.TypeConfig.VictoryDestroyOwners
                    : spec.Players.Where(p => p.Type == "Computer" && p.Force != human.Force).Select(p => p.Slot).ToList();
                foreach (var owner in aggTargets)
                    twAllyDestroy.Conditions.Add(TriggerCondition.CommandAtMost((uint)owner, COND_BUILDINGS, 0));
                twAllyDestroy.Players[humanSlot] = 1;
                twAllyDestroy.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                twAllyDestroy.Actions.Add(TriggerAction.DisplayText((uint)strx.Add($"\x07구원 성공: \x04{spec.TypeConfig.AllyProtectLabel ?? "동맹 세력"}을 구출하고 적 공세를 격파했습니다!")));
                twAllyDestroy.Actions.Add(TriggerAction.Wait(3000));
                twAllyDestroy.Actions.Add(TriggerAction.Victory());
                triggers.Add(twAllyDestroy);

                // Victory Option B: Survive countdown timer while ally remains alive
                if (spec.TypeConfig.SurvivalSeconds > 0)
                {
                    var twAllyHold = new ChkTrigger();
                    twAllyHold.Conditions.Add(TriggerCondition.CountdownTimerAtMost(0));
                    twAllyHold.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(CountdownGraceSeconds));
                    twAllyHold.Players[humanSlot] = 1;
                    twAllyHold.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                    twAllyHold.Actions.Add(TriggerAction.DisplayText((uint)strx.Add($"\x07구원 성공: \x04{spec.TypeConfig.AllyProtectLabel ?? "동맹 세력"}이 안전하게 방어선을 안정화했습니다!")));
                    twAllyHold.Actions.Add(TriggerAction.Wait(3000));
                    twAllyHold.Actions.Add(TriggerAction.Victory());
                    triggers.Add(twAllyHold);
                }

                // Defeat if protected ally loses all buildings
                if (spec.TypeConfig.AllyProtectSlot >= 0)
                {
                    var tdAlly = new ChkTrigger();
                    tdAlly.Conditions.Add(TriggerCondition.CommandAtMost((uint)spec.TypeConfig.AllyProtectSlot, COND_BUILDINGS, 0));
                    tdAlly.Players[humanSlot] = 1;
                    tdAlly.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                    tdAlly.Actions.Add(TriggerAction.DisplayText((uint)strx.Add($"\x06작전 실패: \x04{spec.TypeConfig.AllyProtectLabel ?? "동맹 기지"}가 함락되었습니다.")));
                    tdAlly.Actions.Add(TriggerAction.Wait(2500));
                    tdAlly.Actions.Add(TriggerAction.Defeat());
                    triggers.Add(tdAlly);
                }
                break;

            case "timed_raid":
                var twRaid = new ChkTrigger();
                var raidTargets = spec.TypeConfig.VictoryDestroyOwners.Count > 0
                    ? spec.TypeConfig.VictoryDestroyOwners
                    : spec.Players.Where(p => p.Type == "Computer" && p.Force != human.Force).Select(p => p.Slot).ToList();
                // Every building in the enemy base (T036); without a base location, every building it has.
                foreach (var owner in raidTargets)
                {
                    var zone = raidZones.FirstOrDefault(z => z.Owner == owner);
                    twRaid.Conditions.Add(zone.Loc > 0
                        ? TriggerCondition.BringAtMost((uint)owner, COND_BUILDINGS, zone.Loc, 0)
                        : TriggerCondition.CommandAtMost((uint)owner, COND_BUILDINGS, 0));
                }
                twRaid.Players[humanSlot] = 1;
                twRaid.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                twRaid.Actions.Add(TriggerAction.DisplayText((uint)sWinMsg));
                twRaid.Actions.Add(TriggerAction.Wait(3000));
                twRaid.Actions.Add(TriggerAction.Victory());
                triggers.Add(twRaid);

                // Defeat if countdown timer expires before raid target falls!
                if (spec.TypeConfig.SurvivalSeconds > 0)
                {
                    var tdTimeout = new ChkTrigger();
                    tdTimeout.Conditions.Add(TriggerCondition.CountdownTimerAtMost(0));
                    tdTimeout.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(CountdownGraceSeconds));
                    tdTimeout.Players[humanSlot] = 1;
                    tdTimeout.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                    tdTimeout.Actions.Add(TriggerAction.DisplayText((uint)strx.Add("\x06작전 실패: \x04제한 시간이 초과되어 적 본대 증원군이 도착했습니다.")));
                    tdTimeout.Actions.Add(TriggerAction.Wait(2500));
                    tdTimeout.Actions.Add(TriggerAction.Defeat());
                    triggers.Add(tdTimeout);
                }
                break;

            case "assassination":
                var twa = new ChkTrigger();
                twa.Conditions.Add(TriggerCondition.CommandAtMost((uint)spec.TypeConfig.TargetHeroOwner, spec.TypeConfig.TargetHeroUnitId, 0));
                twa.Players[humanSlot] = 1;
                twa.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                twa.Actions.Add(TriggerAction.DisplayText((uint)strx.Add($"\x07표적 제거: \x04{spec.TypeConfig.TargetLabel ?? "적 지휘관"} 처치 완료!")));
                twa.Actions.Add(TriggerAction.Wait(3500));
                twa.Actions.Add(TriggerAction.Victory());
                triggers.Add(twa);
                break;

            case "three_way_choice":
                foreach (var owner in spec.TypeConfig.VictoryDestroyOwners)
                {
                    var twc = new ChkTrigger();
                    twc.Conditions.Add(TriggerCondition.CommandAtMost((uint)owner, COND_BUILDINGS, 0));
                    twc.Players[humanSlot] = 1;
                    twc.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                    twc.Actions.Add(TriggerAction.DisplayText((uint)sWinMsg));
                    twc.Actions.Add(TriggerAction.Wait(3000));
                    twc.Actions.Add(TriggerAction.Victory());
                    triggers.Add(twc);
                }
                break;

            default: // annihilation, commando
                var tw = new ChkTrigger();
                var targets = spec.TypeConfig.VictoryDestroyOwners.Count > 0
                    ? spec.TypeConfig.VictoryDestroyOwners
                    : spec.Players.Where(p => p.Type == "Computer").Select(p => p.Slot).ToList();
                foreach (var owner in targets)
                    tw.Conditions.Add(TriggerCondition.CommandAtMost((uint)owner, COND_BUILDINGS, 0));
                tw.Players[humanSlot] = 1;
                tw.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                tw.Actions.Add(TriggerAction.DisplayText((uint)sWinMsg));
                tw.Actions.Add(TriggerAction.Wait(3000));
                tw.Actions.Add(TriggerAction.Victory());
                triggers.Add(tw);
                break;
        }

        // Defeat trigger
        var td = new ChkTrigger();
        td.Conditions.Add(TriggerCondition.CommandAtMost(humanSlot, spec.MissionType == "commando" ? COND_ANY_UNIT : COND_BUILDINGS, 0));
        td.Players[humanSlot] = 1;
        td.Actions.Add(TriggerAction.DisplayText((uint)strx.Add("\x06작전 실패: \x04아군 세력이 전멸했습니다.")));
        td.Actions.Add(TriggerAction.Wait(2000));
        td.Actions.Add(TriggerAction.Defeat());
        triggers.Add(td);

        doc.SetSectionData("TRIG", ChkTrigger.SerializeAll(triggers));
        doc.SetSectionData("STRx", strx.Serialize());
        // StarCraft: Remastered reads STRx only in a VER 206 map (T026).
        doc.SetSectionData("VER ", BitConverter.GetBytes((ushort)206));
        // Always write the standard VCOD, so a mission plays even when its base map was made by an
        // older generator with an invalid table (T017).
        doc.SetSectionData("VCOD", Vcod.Standard());

        byte[] finalChk = doc.Serialize();
        mpqFiles[@"staredit\scenario.chk"] = finalChk;

        Directory.CreateDirectory(outputDir);
        MpqArchive.WriteArchive(outputMapPath, mpqFiles, compressZlib: false);

        if (!string.IsNullOrEmpty(deployDir) && Directory.Exists(deployDir))
            File.Copy(outputMapPath, Path.Combine(deployDir, outName), overwrite: true);

        Console.WriteLine($"[맵 생성] {spec.MissionId}({spec.MissionType}) .scx 생성 완료 → {outputMapPath} ({new FileInfo(outputMapPath).Length:N0} bytes)");
        return (outputMapPath, assignedCorners);
    }
}
