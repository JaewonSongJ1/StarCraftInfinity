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
public static partial class MissionSpecBuilder
{
    private const ushort UNIT_MINERAL_1 = 176;
    private const ushort UNIT_MINERAL_2 = 177;
    private const ushort UNIT_MINERAL_3 = 178;
    private const ushort UNIT_GEYSER = 188;
    internal const ushort UNIT_START_LOCATION = 214;

    /// <summary>The countdown a mission sets: a timed raid between 15 and 30 minutes (T036), others as the spec says.</summary>
    public static uint TimerSeconds(MissionSpec spec) => spec.MissionType == "timed_raid"
        ? Math.Clamp(spec.TypeConfig.SurvivalSeconds, MinRaidSeconds, MaxRaidSeconds)
        : spec.TypeConfig.SurvivalSeconds;
    private const ushort COND_ANY_UNIT = 229;
    private const ushort COND_MEN = 230;
    /// <summary>T139: minutes of game time a computer's bonus resources come in (one trigger a minute).</summary>
    public const uint BonusMinutes = 45;
    private const byte ModifierAdd = 8;
    /// <summary>T139: the stock AI script "Send All Units on Strategic Suicide Missions".</summary>
    public const string AiScriptAllOut = "Suic";
    private const ushort COND_BUILDINGS = 231;
    /// <summary>T142: locations of a computer's trigger-made bases, two each (the town hall's box, the area watched round it).</summary>
    public const uint ExpandFirstLoc = 33;
    /// <summary>T180: a side's base this near its main (tiles) is its natural, which keeps a defense of its own.</summary>
    public const int NaturalMaxTiles = 45;
    /// <summary>T142: a base comes only this long after its time; later the moment has passed (the player holds the way, say).</summary>
    public const uint ExpandWindowSeconds = 300;
    /// <summary>T156: drop spots in the player's main a drop may land at (one is chosen when it leaves).</summary>
    public const int DropSpotCount = 3;
    /// <summary>T187: the most transports the computer may have once a drop of the game's course leaves (its two included):
    /// it leaves only while the computer has at most this many less two.</summary>
    public const int DropshipCap = 6;
    /// <summary>T187 review: a defense's centre keeps at least this far outside another defense's empty-spot box (an edge
    /// may count as inside).</summary>
    public const int BoxMarginPx = 16;
    /// <summary>T156: half the side of the box transports must be in for their load to appear, and of the box the player
    /// must have nothing in when they leave.</summary>
    public const int DropLandPx = 3 * 32, DropWatchPx = 6 * 32;
    /// <summary>T156: seconds a drop may still land after its window to leave closed (the flight across the map).</summary>
    public const uint DropFlightSeconds = 240;
    /// <summary>T156: the first switch of the drops (0-based; one per drop and spot), after the gg ending's.</summary>
    public const byte DropSwitchFirst = 202;
    /// <summary>The location "Anywhere".</summary>
    private const uint LocAnywhere = 64;
    /// <summary>T142: the area round a base the player must have no unit in, and the computer no building, for it to come.</summary>
    public const int ExpandWatchPx = 10 * 32;
    /// <summary>T179: switches of trigger bases (two each: made by the trigger, its workers given) and of defense
    /// buildings (one each: it stood once, so a destroyed one does not come back), counted up from here to below the gg's.</summary>
    public const byte BaseSwitchFirst = 100, BaseSwitchLast = 199;
    /// <summary>T179: seconds after its time that a defense building may still come (retried while its spot is taken).</summary>
    public const uint DefenseWindowSeconds = 600;
    // T179: the computer's own units are sent off a base's or a defense's spot only at its time and a minute later, once
    // each (not on every retry: they would keep leaving a spot that never takes a building, workers too)
    private static readonly uint[] NudgeSeconds = { 0, 60 };
    // T184: a building is made only when its spot is empty (no unit of any player, no critter), by one trigger that is not
    // preserved: it runs once, at the first moment of its window the spot is empty. A failed Create Unit shows the game's
    // error text, and a failure with the spot empty (what conditions cannot see) would fail again, so it is never repeated.
    // The spot is cleared (critters removed, the computer's units sent home) this many times, once in each part of the window.
    public const int ClearTries = 3;
    /// <summary>T179: the critters (Rhynadon, Bengalaas, Scantid, Kakaru, Ragnasaur, Ursadon) a trigger building's spot is
    /// cleared of before it is made: one in the way kept the base of the T176 test from coming.</summary>
    public static readonly ushort[] Critters = { 89, 90, 93, 94, 95, 96 };
    /// <summary>T179: the stock script "Enter Closest Bunker" (enter_bunker), for marines made with a bunker.</summary>
    public const string AiScriptEnterBunker = "EnBk";
    /// <summary>T146: switches of the gg ending (0-based; the builder uses no others): the loser once had a base; gg typed.</summary>
    public const byte GgBuiltSwitch = 200, GgSwitch = 201;
    /// <summary>T146: "a base" (the built switch): this many workers and buildings at once, which no start has.</summary>
    public const uint GgBuiltWorkers = 12, GgBuiltBuildings = 5;
    /// <summary>T146: crushed: at most this many workers, and so few fighting units (Men for terran and protoss, workers
    /// included; for zerg each fighting unit, as Men would count its larvae, eggs and overlords); not before this second.</summary>
    public const uint GgMaxWorkers = 2, GgMaxMen = 6, GgEarliestSeconds = 300;
    /// <summary>T146: zerg fighting units (unit id, at most): zergling, hydralisk, ultralisk, mutalisk, guardian, queen,
    /// defiler, scourge, lurker, devourer, and eggs that may hatch more.</summary>
    public static readonly (ushort Uid, uint Max)[] GgZergArmy =
        { (37, 4), (38, 2), (39, 1), (43, 2), (44, 1), (45, 1), (46, 1), (47, 2), (103, 1), (62, 1), (36, 3) };
    /// <summary>T156: zerg fighting units for the later gg rules (at most, times the rule's factor), fewer than above so
    /// a rule keeps within a trigger's 16 conditions: zergling, hydralisk, ultralisk, mutalisk, guardian, lurker, defiler, scourge.</summary>
    public static readonly (ushort Uid, uint Max)[] GgZergFighters =
        { (37, 4), (38, 2), (39, 1), (43, 2), (44, 1), (103, 1), (46, 1), (47, 2) };
    /// <summary>T156: gg rules after a fallen main. Men (workers included, terran and protoss) at most: with no town hall
    /// or no production building; with the main fallen (its other bases' workers count too). Buildings left at the main.</summary>
    public const uint GgNoHallMen = 16, GgMainFallenMen = 24, GgMainLeftBuildings = 2;
    /// <summary>T156: a race's town halls (zerg: hatchery, lair, hive).</summary>
    public static ushort[] GgTownHalls(string race) => race switch { "Zerg" => new ushort[] { 131, 132, 133 }, "Protoss" => new ushort[] { 154 }, _ => new ushort[] { 106 } };
    /// <summary>T156: a race's army buildings (terran barracks, factory, starport; protoss gateway, robotics facility, stargate).</summary>
    public static ushort[] GgProduction(string race) => race switch { "Protoss" => new ushort[] { 160, 155, 167 }, _ => new ushort[] { 111, 113, 114 } };
    /// <summary>T146, T158: milliseconds after the gg line (three seconds with nothing else) and after the caster's line (time to
    /// read it) before the victory. A trigger Wait counts real milliseconds, not game time, so these hold at Fastest too.</summary>
    public const uint GgChatMs = 3000, GgAnnounceMs = 5000;
    /// <summary>T158: the game's own short beep played with the gg (sfxdata.tbl #23, 0.18 s at about 1.2 kHz), called by
    /// its path in the game data; nothing is put in the map.</summary>
    public const string GgChatWav = @"sound\Misc\Transmission.wav";
    /// <summary>T192: set by the trigger that wins, as its first action: from then on no trigger but that one runs (no
    /// defeat, time-out, wave, drop or warning over the code), and the win is never taken back. 0-based; below the bases'.</summary>
    public const byte WonSwitch = 99;
    /// <summary>T192: the victory code is shown this many times, each with the gg's beep, this far apart (real milliseconds,
    /// time to read and write it down), after this pause from the win's own line.</summary>
    public const int VictoryCodeTimes = 5;
    public const uint VictoryCodeGapMs = 2000, VictoryCodeLeadMs = 2000;
    /// <summary>T192: a victory code is four digits, 1000-9999.</summary>
    public static bool IsVictoryCode(int code) => code is >= 1000 and <= 9999;
    /// <summary>T196: the n-th of the VictoryCodeTimes showings of the code (from 1), as the map writes it: the count and the
    /// code (green), and under it what to do with it (white), so the player sees it ends.</summary>
    public static string VictoryCodeText(int code, int n) =>
        $"\x07승리 코드 알림({n}/{VictoryCodeTimes}) : {code}\r\n\x04승리 코드를 기록해두거나 기억하세요.";
    /// <summary>Text colour codes of the player colours (red, blue, teal, purple, orange, brown, white, yellow).</summary>
    private static readonly byte[] PlayerTextColors = { 0x08, 0x0E, 0x0F, 0x10, 0x11, 0x15, 0x16, 0x17 };

    /// <summary>
    /// A player-visible text without anything that says where a force starts on the map (T027): the
    /// player finds the enemy by scouting. Removes clock positions and "…쪽/…방향" sides (<see cref="PositionText"/>) and tidies the spaces they leave.
    /// </summary>
    public static string HidePositions(string text)
    {
        if (string.IsNullOrEmpty(text)) return text;
        string s = PositionText.RemoveMarked(text);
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
        bool randomizeCorners = false,
        Random? cornerRng = null)   // the corners' shuffle (check-pool-missions seeds it so its results repeat)
    {
        var rng = cornerRng ?? Random.Shared;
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
        int sMapName = strx.Add(string.IsNullOrWhiteSpace(spec.MapName) ? spec.Title : spec.MapName);
        int sMapDesc = strx.Add(string.IsNullOrWhiteSpace(spec.MapDescription) ? spec.Description : spec.MapDescription);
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
        var randomizedSlots = new HashSet<int>();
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
            .ThenBy(_ => rng.Next())
            .ToList();

        int availIdx = 0;
        foreach (var p in spec.Players.OrderBy(p => p.Type == "RescuePassive" ? 1 : 0))
        {
            if (assignedCorners.ContainsKey(p.Slot)) continue;
            string picked = availIdx < availableCorners.Count
                ? availableCorners[availIdx++]
                : CornerOrder[rng.Next(CornerOrder.Length)];
            assignedCorners[p.Slot] = picked;
            randomizedSlots.Add(p.Slot);
        }

        // T052: an enemy deployed by the rule table starts as far from the player as the map allows
        // (placement.farShareMin): it takes the farthest free corner, or the corner of an allied computer or of the
        // rescue squad (they then start nearer the player), when that is farther.
        var humanForCorners = spec.Players.FirstOrDefault(p => p.Type == "Human");
        if (humanForCorners != null)
        {
            var hc = corners.GetValueOrDefault(assignedCorners.GetValueOrDefault(humanForCorners.Slot, "SW"), corners["SW"]);
            double D(string c) { var a = corners.GetValueOrDefault(c, corners["SW"]); return Math.Sqrt((double)(a.X - hc.X) * (a.X - hc.X) + (double)(a.Y - hc.Y) * (a.Y - hc.Y)); }
            foreach (var p in spec.Players.Where(p => p.Deployment != null && p.Force != humanForCorners.Force)
                         .OrderByDescending(p => p.Deployment!.MainBase))
            {
                string cur = assignedCorners.GetValueOrDefault(p.Slot, "SW");
                var used = assignedCorners.Values.ToHashSet(StringComparer.OrdinalIgnoreCase);
                var options = corners.Keys.Where(c => !used.Contains(c)).Select(c => (Corner: c, Ally: (PlayerSpec?)null))
                    .Concat(spec.Players.Where(a => a.Deployment == null && assignedCorners.ContainsKey(a.Slot)
                            && ((a.Type == "Computer" && a.Force == humanForCorners.Force) || a.Type == "RescuePassive"))
                        .Select(a => (Corner: assignedCorners[a.Slot], Ally: (PlayerSpec?)a)))
                    .OrderByDescending(o => D(o.Corner)).ToList();
                // T125: from a real start it leaves for a stand-in spot or the centre only when no real start is far
                // enough (its far radius plus a base's spread), so the real starts are used first wherever they serve.
                bool IsReal(string c) => !standInCorners.Contains(c) && c != "Center";
                if (IsReal(cur))
                {
                    var realOptions = options.Where(o => o.Ally != null || IsReal(o.Corner)).ToList();
                    double farEnoughPx = (DifficultyRules.FarTiles(p.Deployment!.FarRadiusTiles, p.Deployment.SafeRadiusTiles,
                        Math.Min(mapPxW, mapPxH) / 32) + 12) * 32.0;
                    if (Math.Max(D(cur), realOptions.Count > 0 ? D(realOptions[0].Corner) : 0) >= farEnoughPx) options = realOptions;
                }
                if (options.Count == 0 || D(options[0].Corner) <= D(cur)) continue;
                var best = options[0];
                if (best.Ally != null) assignedCorners[best.Ally.Slot] = cur;
                assignedCorners[p.Slot] = best.Corner;
            }
            // T122: of two enemy sides the larger (the first slot: factionSplit 0.55-0.6) takes the farther start, so
            // the far share holds; the second side, the smaller, stands nearer
            var twoSides = spec.Players.Where(p => p.Deployment is { MainBase: true } && p.Force != humanForCorners.Force).OrderBy(p => p.Slot).ToList();
            if (twoSides.Count == 2 && assignedCorners.TryGetValue(twoSides[0].Slot, out var c0) && assignedCorners.TryGetValue(twoSides[1].Slot, out var c1) && D(c0) < D(c1))
                (assignedCorners[twoSides[0].Slot], assignedCorners[twoSides[1].Slot]) = (c1, c0);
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
        // T058: with the base map's terrain layers v2, placing is layer lookups (MissionLayers); without, as before
        var layers = MissionLayers.For(Path.Combine(baseMapsDir, spec.BaseMap), mapPxW / 32, mapPxH / 32, placing: true);
        ushort placingUid = 0;   // what is being placed while IsAreaClear runs (a town hall, an add-on's spot, an air unit)
        int regionNeed = 0;      // the ground piece a ground unit or building has to stand on, while set
        int humanStartK = -1;    // the player's start among the layers' start distances (ground path lengths)
        // T059: chokes, high ground and plateaus for the enemy's defense, ambushes and outposts (SCI_T59=0: not, for comparisons)
        bool terrainPlan = layers != null && Environment.GetEnvironmentVariable("SCI_T59") != "0";
        var GetFootprint = Footprint;
        // T052: while an enemy deployment is placed, nothing of it within the safe radius of the player's start,
        // and no building between a base and its minerals.
        (int X, int Y, int R)? enemySafe = null;
        int safeExtra = 0;   // more, while enemy defense is placed
        (int X, int Y, int R)? farFloor = null;   // nothing nearer the player than this, while set
        var buildBlocks = new List<(int Left, int Top, int Right, int Bottom)>();
        Func<int, int, bool>? spotOk = null;   // one more condition on the spot, while set (power, the squad cap)
        bool IsAreaClear(int cx, int cy, int hw, int hh, bool isBuilding)
        {
            int pad = isBuilding ? 12 : 4;
            int l = cx - hw - pad, r = cx + hw + pad, t = cy - hh - pad, b = cy + hh + pad;
            if (l < 96 || t < 96 || r > mapPxW - 96 || b > mapPxH - 96) return false;
            if (enemySafe is { } es && (long)(cx - es.X) * (cx - es.X) + (long)(cy - es.Y) * (cy - es.Y) < (long)(es.R + safeExtra) * (es.R + safeExtra)) return false;
            if (farFloor is { } ff && (long)(cx - ff.X) * (cx - ff.X) + (long)(cy - ff.Y) * (cy - ff.Y) < (long)ff.R * ff.R) return false;
            // the same radii by the ground path from the player's start too (T058): the stricter of the two holds
            if (layers != null && humanStartK >= 0 && (enemySafe != null || farFloor != null))
            {
                double path = layers.PathTiles(humanStartK, cx, cy) * 32;
                if (enemySafe is { } ps && path < ps.R + safeExtra) return false;
                if (farFloor is { } pf && path < pf.R) return false;
            }
            if (spotOk != null && !spotOk(cx, cy)) return false;
            if (isBuilding)
                foreach (var o in buildBlocks)
                    if (l < o.Right && r > o.Left && t < o.Bottom && b > o.Top) return false;
            if (layers != null)
            {
                // a building: on the tile grid, its tiles buildable, off resources and mining paths, free with a gap,
                // its add-on's spot too; a unit: its middle on ground, its box free; both on the ground piece wanted
                if (isBuilding ? !layers.BuildingFits(placingUid, cx, cy, hw, hh)
                               : !layers.UnitStands(cx, cy, hw, hh) || !layers.Free(cx - hw, cy - hh, cx + hw, cy + hh)) return false;
                return regionNeed == 0 || MissionLayers.IsAir(placingUid) || layers.RegionAt(cx, cy) == regionNeed;
            }
            if (placement != null && !TerrainAllows(placement, cx, cy, hw, hh, isBuilding)) return false;
            foreach (var o in occupiedRects)
            {
                if (l < o.Right && r > o.Left && t < o.Bottom && b > o.Top) return false;
            }
            // a terran building's add-on spot free and buildable too (T085), as BuildingFits checks on the layers
            if (isBuilding && MissionLayers.HasAddon(placingUid))
            {
                var (ax, ay) = MissionLayers.AddonTile(cx, cy, hw, hh);
                int al = ax * 32, at = ay * 32;
                if (placement != null && !TerrainAllows(placement, al + 32, at + 32, 32, 32, true)) return false;
                foreach (var o in occupiedRects)
                    if (al < o.Right && al + 64 > o.Left && at < o.Bottom && at + 64 > o.Top) return false;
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
                ?? (isB ? MissionLayers.Align(sx, sy, hw, hh) : (sx, sy));
        }
        (int X, int Y)? SearchAround(int sx, int sy, int hw, int hh, bool isB, int rings)
        {
            // buildings on the tile grid (the step keeps them there), with or without layers (T085: a pre-placed terran
            // building off the grid took no add-on until it was lifted and landed; the maps without layers had 91% of
            // their buildings off it)
            if (isB) (sx, sy) = MissionLayers.Align(sx, sy, hw, hh);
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

        // T085: a terran building's add-on spot (2x2 tiles right of it, along its bottom edge) is kept free of every
        // unit placed after it, units too: a unit standing there kept the add-on from being built
        void KeepAddonFree(ushort uid, int cx, int cy, int hw, int hh)
        {
            if (!MissionLayers.HasAddon(uid)) return;
            var (ax, ay) = MissionLayers.AddonTile(cx, cy, hw, hh);
            occupiedRects.Add((ax * 32, ay * 32, ax * 32 + 64, ay * 32 + 64));
            layers?.Occupy(ax * 32, ay * 32, ax * 32 + 64, ay * 32 + 64);
        }

        // Seed occupied rects with existing map minerals, geysers, and neutral structures
        foreach (var existing in units)
        {
            if (existing.UnitId == UNIT_START_LOCATION) continue;
            var (hw, hh, isB) = GetFootprint(existing.UnitId);
            occupiedRects.Add((existing.X - hw, existing.Y - hh, existing.X + hw, existing.Y + hh));
            // the layers: every unit of the map stands in the way, critters too (a building over a critter hides it),
            // as the rects without layers do; map revealers do not
            if (existing.UnitId != UNIT_MAP_REVEALER) layers?.Occupy(existing.X - hw, existing.Y - hh, existing.X + hw, existing.Y + hh);
        }

        uint nextSerial = (units.Count > 0 ? units.Max(u => u.Serial) : 1000u) + 1u;
        (int X, int Y) AddUnit(ushort uid, byte owner, int x, int y, (int X, int Y) home, bool checkOverlap = true)
        {
            int px = Math.Clamp(x, 96, mapPxW - 96);
            int py = Math.Clamp(y, 96, mapPxH - 96);
            // a building on the tile grid even where it is put as asked (T085)
            if (uid != UNIT_START_LOCATION && GetFootprint(uid) is { IsBuilding: true } gf) (px, py) = MissionLayers.Align(px, py, gf.HalfW, gf.HalfH);
            bool noRoom = false;
            if (checkOverlap && uid != UNIT_START_LOCATION)
            {
                // on the ground its home stands on (T058)
                (ushort su, int sr) = (placingUid, regionNeed);
                placingUid = uid;
                regionNeed = RegionFor(owner, home);
                var savedOk = spotOk;
                try
                {
                    // a protoss building in its owner's power, when the owner has some (T058); with no such spot, where it
                    // can stand as before. Zerg buildings need no creep: the game spreads creep under pre-placed ones (T084)
                    if (layers != null && NeedsPower(uid) && layers.HasField(MissionLayers.FieldPower, owner))
                        spotOk = (cx, cy) => layers.InField(MissionLayers.FieldPower, owner, cx, cy);
                    var (fw, fh, fb) = GetFootprint(uid);
                    var spot = FindClearSpot(px, py, uid, home);
                    if (spotOk != savedOk && !IsAreaClear(spot.X, spot.Y, fw, fh, fb))
                    {
                        spotOk = savedOk;
                        spot = FindClearSpot(px, py, uid, home);
                        // a protoss building with no powered spot: the nearest spot with room for a pylon of its own beside it
                        if (layers != null && NeedsPower(uid) && PylonFor(spot, fw, fh) == null)
                        {
                            var w0 = MissionLayers.Align(Math.Clamp(px, 160, mapPxW - 160), Math.Clamp(py, 160, mapPxH - 160), fw, fh);
                            int tried = 0;
                            for (int ring = 0; ring <= 24 && tried < 300; ring++)
                            {
                                (int X, int Y)? found = null;
                                for (int dy = -ring; dy <= ring && found == null && tried < 300; dy++)
                                    for (int dx = -ring; dx <= ring && found == null && tried < 300; dx++)
                                    {
                                        if (Math.Max(Math.Abs(dx), Math.Abs(dy)) != ring) continue;
                                        (int X, int Y) c = (w0.X + dx * 32, w0.Y + dy * 32);
                                        if (!IsAreaClear(c.X, c.Y, fw, fh, true)) continue;
                                        tried++;
                                        if (PylonFor(c, fw, fh) != null) found = c;
                                    }
                                if (found is { } f) { spot = f; break; }
                            }
                        }
                    }
                    (px, py) = spot;
                    // T122: a defense building (bunker, cannon, sunken, spore, turret) with no spot it can stand on
                    // anywhere near is left out, not put where nothing can be built (a small main base whose ground
                    // is taken by the base and the ways kept open, with three players on the map)
                    noRoom = EnemyForces.IsDefense(uid) && !IsAreaClear(px, py, fw, fh, fb);
                }
                finally { (placingUid, regionNeed) = (su, sr); spotOk = savedOk; }
                if (noRoom) return (px, py);
                var (hw, hh, isB) = GetFootprint(uid);
                occupiedRects.Add((px - hw, py - hh, px + hw, py + hh));
                layers?.Occupy(px - hw, py - hh, px + hw, py + hh);
                if (isB) layers?.Placed(uid, owner, px, py, hw, hh);
                KeepAddonFree(uid, px, py, hw, hh);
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
            // a protoss building the spec put where no pylon of its owner powers it: a pylon of its own beside it (T058)
            if (checkOverlap && layers != null && NeedsPower(uid) && !layers.InField(MissionLayers.FieldPower, owner, px, py)
                && PylonFor((px, py), 0, 0) is { } pp)
                AddUnit(EnemyForces.Pylon, owner, pp.X, pp.Y, home);
            return (px, py);

            // a pylon spot powering a building at b, with the building's footprint (hw by hh, 0 when it is down already) kept free meanwhile
            (int X, int Y)? PylonFor((int X, int Y) b, int bhw, int bhh)
            {
                var (so, su, sr) = (spotOk, placingUid, regionNeed);
                if (bhw > 0) layers!.Occupy(b.X - bhw, b.Y - bhh, b.X + bhw, b.Y + bhh);
                try
                {
                    regionNeed = RegionFor(owner, home);   // as AddUnit will search for it
                    // (inside the 160px a spot search keeps from the map edge, so the spot found is the one it gets)
                    spotOk = (cx, cy) => InPowerField(b.X, b.Y, cx, cy, PowerBuildRx, PowerBuildRy) && cx >= 160 && cy >= 160 && cx <= mapPxW - 160 && cy <= mapPxH - 160;
                    placingUid = EnemyForces.Pylon;
                    var (pw, ph, _) = GetFootprint(EnemyForces.Pylon);
                    return SearchAround(b.X, b.Y, pw, ph, true, 8);
                }
                finally
                {
                    (spotOk, placingUid, regionNeed) = (so, su, sr);
                    if (bhw > 0) layers!.Occupy(b.X - bhw, b.Y - bhh, b.X + bhw, b.Y + bhh, -1);
                }
            }
        }

        // The ground pieces (T058): a player's ground units and buildings stand on the ground its start stands on, when
        // that start is the human's own or joined to it on the ground; on an island map (a start the player cannot
        // walk to) there is no such rule, air and drops being the way there.
        var humanEarly = spec.Players.FirstOrDefault(p => p.Type == "Human");
        int humanRegion = 0;
        if (layers != null && humanEarly != null)
        {
            var hc = corners.GetValueOrDefault(assignedCorners.GetValueOrDefault(humanEarly.Slot, "SW"), corners["SW"]);
            humanRegion = layers.RegionAt(hc.X, hc.Y);
        }
        int RegionFor(int owner, (int X, int Y) start)
        {
            if (layers == null || humanRegion == 0) return 0;
            int r = layers.RegionAt(start.X, start.Y);
            return r != 0 && (r == humanRegion || (humanEarly != null && owner == humanEarly.Slot)) ? r : 0;
        }
        // T091: the ground way from the player's start to every other start on its ground stays open, at least the
        // way itself and a tile each side of it (no building there: a building, enemy or not, closed the way to a base
        // in 1.5% of the missions); a base's own spot (BaseWaySkipTiles round its start) is left to it.
        if (layers != null && humanEarly != null && humanRegion != 0 && Environment.GetEnvironmentVariable("SCI_T91") != "0")
        {
            var hc = corners.GetValueOrDefault(assignedCorners.GetValueOrDefault(humanEarly.Slot, "SW"), corners["SW"]);
            foreach (var p in spec.Players.Where(p => p.Slot != humanEarly.Slot))
            {
                var pc = corners.GetValueOrDefault(assignedCorners.GetValueOrDefault(p.Slot, "SW"), corners["SW"]);
                if (pc == hc || layers.RegionAt(pc.X, pc.Y) != humanRegion) continue;
                foreach (var (tx, ty) in layers.WayTiles(hc.X, hc.Y, pc.X, pc.Y, 1, BaseWaySkipTiles)) layers.Reserve(tx, ty, 1, 1);
            }
        }
        foreach (var p in spec.Players)
        {
            string actualCorner = assignedCorners.GetValueOrDefault(p.Slot, "SW");
            var (bx, by) = corners.GetValueOrDefault(actualCorner, corners["SW"]);
            var (dirX, dirY) = CornerDir(bx, by, midX, midY);
            bool flipFromOrig = randomizedSlots.Contains(p.Slot) && actualCorner != "Center";
            AddUnit(UNIT_START_LOCATION, (byte)p.Slot, bx, by, (bx, by), checkOverlap: false);
            if (p.Deployment != null) continue; // placed below, once every start and the player's base are down (T052)
            // pylons first, so the buildings they power have their field (T058)
            foreach (var ug in p.Units.OrderBy(u => u.UnitId == EnemyForces.Pylon ? 0 : 1))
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
        // T091: no building of what comes next next to a hero (a tile round it) or in the support squad's spot (the
        // player brings units there to join it; the same box as its location below)
        if (layers != null && Environment.GetEnvironmentVariable("SCI_T91") != "0")
        {
            var heroIds = spec.Heroes.Select(h => h.UnitId).ToHashSet();
            foreach (var u in units.Where(u => u.Owner < 8 && heroIds.Contains(u.UnitId)))
            {
                var (hw, hh, _) = GetFootprint(u.UnitId);
                int tx = (u.X - hw) / 32 - 1, ty = (u.Y - hh) / 32 - 1;
                layers.Reserve(tx, ty, (u.X + hw - 1) / 32 + 2 - tx, (u.Y + hh - 1) / 32 + 2 - ty);
            }
            if (spec.TypeConfig.RescuePlayerSlot >= 0 && units.Where(u => u.Owner == spec.TypeConfig.RescuePlayerSlot && u.UnitId != UNIT_START_LOCATION).ToList() is { Count: > 0 } sq)
            {
                int l = Math.Max(0, sq.Min(u => u.X) - SupportSquadPad) / 32, t = Math.Max(0, sq.Min(u => u.Y) - SupportSquadPad) / 32;
                int r = (sq.Max(u => u.X) + SupportSquadPad) / 32, b = (sq.Max(u => u.Y) + SupportSquadPad) / 32;
                layers.Reserve(l, t, r - l + 1, b - t + 1);
            }
        }

        // ---- Enemy deployments by the rule table (T052) ----
        var humanP = spec.Players.FirstOrDefault(p => p.Type == "Human");
        // the player's start as it stands on the map (its corner kept inside the map edge), as MissionCheck measures from it
        var humanStart = humanP != null ? units.LastOrDefault(u => u.UnitId == UNIT_START_LOCATION && u.Owner == humanP.Slot) : null;
        (int X, int Y) humanPos = humanStart != null ? (humanStart.X, humanStart.Y)
            : humanP != null ? corners.GetValueOrDefault(assignedCorners.GetValueOrDefault(humanP.Slot, "SW"), corners["SW"]) : (midX, midY);
        humanStartK = layers?.StartIndexAt(humanPos.X, humanPos.Y) ?? -1;
        double Dist((int X, int Y) a, (int X, int Y) b) => Math.Sqrt((double)(a.X - b.X) * (a.X - b.X) + (double)(a.Y - b.Y) * (a.Y - b.Y));
        (int X, int Y) Toward((int X, int Y) from, (int X, int Y) to, double px)
        {
            double len = Dist(from, to);
            if (len < 1) return from;
            return ((int)(from.X + (to.X - from.X) / len * px), (int)(from.Y + (to.Y - from.Y) / len * px));
        }
        var mineralSpots = units.Where(u => u.UnitId is UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3 && u.ResourceAmount > 64).Select(u => ((int)u.X, (int)u.Y)).ToList();
        (int X, int Y)? MineralCentre((int X, int Y) hq)
        {
            var near = mineralSpots.Where(m => Dist(m, hq) <= 12 * 32).ToList();
            return near.Count == 0 ? null : ((int)near.Average(m => m.Item1), (int)near.Average(m => m.Item2));
        }
        void BlockMineralLine((int X, int Y) hq)
        {
            if (MineralCentre(hq) is not { } c) return;
            buildBlocks.Add((Math.Min(hq.X, c.X) - 48, Math.Min(hq.Y, c.Y) - 48, Math.Max(hq.X, c.X) + 48, Math.Max(hq.Y, c.Y) + 48));
        }
        var cornerPositions = assignedCorners.Values.Select(c => corners.GetValueOrDefault(c, corners["SW"])).ToList();
        var takenSpots = new HashSet<(int X, int Y)>();
        var squadAnchors = new List<(int X, int Y)>();   // where each enemy squad stands (T052)
        int shortSide = Math.Min(mapPxW, mapPxH) / 32;
        // power: every pylon by its owner, so a protoss building goes only where it is powered (T052)
        var pylonsOf = new Dictionary<byte, List<(int X, int Y)>>();
        foreach (var u in units.Where(u => u.UnitId == EnemyForces.Pylon))
        {
            if (!pylonsOf.TryGetValue(u.Owner, out var l)) pylonsOf[u.Owner] = l = new();
            l.Add((u.X, u.Y));
        }
        bool Powered(byte own, int x, int y) => pylonsOf.TryGetValue(own, out var l) && l.Any(q => InPowerField(x, y, q.X, q.Y, PowerBuildRx, PowerBuildRy));
        // the squad cap: combat units of an owner link within 6 tiles on each axis (as MissionCheck counts squads);
        // a unit goes only where the group it joins stays within placement.squadLargestMax (T052)
        var armyPts = new List<(byte Own, int X, int Y)>();
        var armyParent = new List<int>();
        var armySize = new List<int>();
        int Root(int i) { while (armyParent[i] != i) { armyParent[i] = armyParent[armyParent[i]]; i = armyParent[i]; } return i; }
        IEnumerable<int> ArmyLinked(byte own, int x, int y)
        {
            for (int i = 0; i < armyPts.Count; i++)
                if (armyPts[i].Own == own && Math.Abs(armyPts[i].X - x) <= SquadLinkPx && Math.Abs(armyPts[i].Y - y) <= SquadLinkPx) yield return i;
        }
        int JoinedSize(byte own, int x, int y) => 1 + ArmyLinked(own, x, y).Select(Root).Distinct().Sum(r => armySize[r]);
        void AddArmy(byte own, int x, int y)
        {
            int me = armyPts.Count;
            var linked = ArmyLinked(own, x, y).Select(Root).Distinct().ToList();
            armyPts.Add((own, x, y)); armyParent.Add(me); armySize.Add(1);
            foreach (int r in linked) { armyParent[r] = me; armySize[me] += armySize[r]; }
        }
        // T119: patrols (owner, unit, start, the expansion or choke they patrol to), given their locations and orders below
        var patrols = new List<(int Owner, ushort Uid, (int X, int Y) From, (int X, int Y) To)>();
        foreach (var p in spec.Players.Where(p => p.Deployment != null))
        {
            var dep = p.Deployment!;
            dep.BunkerBoxes.Clear();
            byte owner = (byte)p.Slot;
            var basePos = corners.GetValueOrDefault(assignedCorners.GetValueOrDefault(p.Slot, "SW"), corners["SW"]);
            int safeTiles = DifficultyRules.SafeTiles(dep.SafeRadiusTiles, shortSide);
            enemySafe = humanP != null ? (humanPos.X, humanPos.Y, safeTiles * 32) : null;
            // its ground units and buildings on the ground its start stands on (T058): the player's ground too, when the
            // two are joined; an island map keeps each on its own (air and drops are the rule there)
            regionNeed = RegionFor(owner, basePos);
            int far = DifficultyRules.FarTilesFor(dep.FarRadiusTiles, dep.SafeRadiusTiles, shortSide, Dist(basePos, humanPos) / 32.0) * 32;
            var centre = (midX, midY);
            var bases = new List<(int X, int Y)>();
            // Each unit of the deployment on a spot it may stand on: near the wanted spot, else near one of its bases,
            // else anywhere far from the player (nearest its own base first); with no such spot it is left out.
            (int X, int Y) Put(ushort uid, byte own, int x, int y, (int X, int Y) home)
            {
                var (hw, hh, isB) = GetFootprint(uid);
                bool power = NeedsPower(uid);
                bool army = !isB && uid != dep.Worker && dep.SquadMax > 0;
                var saved = spotOk;
                var savedUid = placingUid;
                placingUid = uid;
                // power from the layers when there are some (T058); no creep rule for zerg buildings (T084: the game
                // spreads creep under pre-placed zerg buildings, far from any hatchery too, and they do not decay)
                if (power) spotOk = layers != null ? (cx, cy) => layers.InField(MissionLayers.FieldPower, own, cx, cy) : (cx, cy) => Powered(own, cx, cy);
                else if (army) spotOk = (cx, cy) => JoinedSize(own, cx, cy) <= dep.SquadMax;
                try { return PutWhere(uid, own, x, y, home, hw, hh, isB, power, army); }
                finally { spotOk = saved; placingUid = savedUid; }
            }
            (int X, int Y) Clamp((int X, int Y) q) => (Math.Clamp(q.X, 160, mapPxW - 160), Math.Clamp(q.Y, 160, mapPxH - 160));
            // near the wanted spot, else near one of its bases; beyond the far radius first when its home is
            (int X, int Y)? Near((int X, int Y) w, (int X, int Y) home, int hw, int hh, bool isB)
            {
                bool keepFar = Dist(home, humanPos) >= far;
                (int X, int Y)? spot = null;
                foreach (bool floor in keepFar ? new[] { true, false } : new[] { false })
                {
                    farFloor = floor ? (humanPos.X, humanPos.Y, far) : null;
                    spot = SearchAround(w.X, w.Y, hw, hh, isB, 18);
                    foreach (var b in bases.Append(home).Append(basePos).OrderBy(b => Dist(b, w)))
                    {
                        if (spot != null) break;
                        var c = Clamp(b);
                        spot = SearchAround(c.X, c.Y, hw, hh, isB, 24);
                    }
                    if (spot != null) break;
                }
                farFloor = null;
                return spot;
            }
            // anywhere on the map, beyond the far radius first, nearest its home
            (int X, int Y)? Anywhere((int X, int Y) home, int hw, int hh, bool isB)
            {
                var cands = new List<(int X, int Y)>();
                for (int cy = 160; cy < mapPxH - 160; cy += 32)
                    for (int cx = 160; cx < mapPxW - 160; cx += 32)
                        cands.Add((cx, cy));
                foreach (var c in cands.OrderBy(q => Dist(q, humanPos) >= far ? 0 : 1).ThenBy(q => Dist(q, home)))
                {
                    var q = isB ? MissionLayers.Align(c.X, c.Y, hw, hh) : c;
                    if (IsAreaClear(q.X, q.Y, hw, hh, isB)) return q;
                }
                return null;
            }
            int placedBuildings = 0;
            int seedsDone = 0;   // T180: the cluster pylons placed so far (the rest are still to come out of the plan's buildings)
            bool mainPhase = false;   // while the main base's buildings are placed (the last of the buildings)   // non-defense buildings so far, against the plan's count (dep.BuildingCount)
            void Commit(ushort uid, byte own, (int X, int Y) s, int hw, int hh, bool army)
            {
                if (GetFootprint(uid).IsBuilding && !EnemyForces.IsDefense(uid)) placedBuildings++;
                occupiedRects.Add((s.X - hw, s.Y - hh, s.X + hw, s.Y + hh));
                layers?.Occupy(s.X - hw, s.Y - hh, s.X + hw, s.Y + hh);
                if (GetFootprint(uid).IsBuilding) layers?.Placed(uid, own, s.X, s.Y, hw, hh);
                KeepAddonFree(uid, s.X, s.Y, hw, hh);
                units.Add(new ChkUnit { Serial = nextSerial++, X = (ushort)s.X, Y = (ushort)s.Y, UnitId = uid, Owner = own, HpPercent = 100, ShieldPercent = 100, EnergyPercent = 100 });
                if (uid == EnemyForces.Pylon)
                {
                    if (!pylonsOf.TryGetValue(own, out var pl)) pylonsOf[own] = pl = new();
                    pl.Add(s);
                }
                if (army) AddArmy(own, s.X, s.Y);
            }
            // a building with no powered spot near: a spot for it as if it had power, and a pylon of its own beside
            // it (the main base gives one of its last buildings up for that pylon: ExtraPylons)
            (int X, int Y)? WithOwnPylon(byte own, (int X, int Y) w, (int X, int Y) home, int hw, int hh, bool anywhere = false)
            {
                var saved = spotOk;
                var (pw, ph, _) = GetFootprint(EnemyForces.Pylon);
                // a pylon spot powering a building at b (b kept free for the building meanwhile)
                (int X, int Y)? PylonBeside((int X, int Y) b)
                {
                    occupiedRects.Add((b.X - hw, b.Y - hh, b.X + hw, b.Y + hh));
                    layers?.Occupy(b.X - hw, b.Y - hh, b.X + hw, b.Y + hh);
                    spotOk = (cx, cy) => InPowerField(b.X, b.Y, cx, cy, PowerBuildRx, PowerBuildRy);
                    var bu = placingUid;
                    placingUid = EnemyForces.Pylon;
                    var ps = SearchAround(b.X, b.Y, pw, ph, true, 8);
                    placingUid = bu;
                    spotOk = null;
                    occupiedRects.RemoveAt(occupiedRects.Count - 1);
                    layers?.Occupy(b.X - hw, b.Y - hh, b.X + hw, b.Y + hh, -1);
                    return ps;
                }
                try
                {
                    spotOk = null;
                    var tries = new List<(int X, int Y)>();
                    if (!anywhere) { if (Near(w, home, hw, hh, true) is { } nb) tries.Add(nb); }
                    else
                    {
                        // the whole map (beyond the far radius first, nearest its home): the first spots with room for both
                        for (int cy = 160; cy < mapPxH - 160; cy += 32)
                            for (int cx = 160; cx < mapPxW - 160; cx += 32)
                                tries.Add((cx, cy));
                        tries = tries.OrderBy(q => Dist(q, humanPos) >= far ? 0 : 1).ThenBy(q => Dist(q, home)).ToList();
                    }
                    int checkedSpots = 0;
                    foreach (var t in tries)
                    {
                        var b = MissionLayers.Align(t.X, t.Y, hw, hh);
                        if (anywhere && !IsAreaClear(b.X, b.Y, hw, hh, true)) continue;
                        if (++checkedSpots > 400) break;
                        if (PylonBeside(b) is not { } pp) continue;
                        Commit(EnemyForces.Pylon, own, pp, pw, ph, false);
                        dep.ExtraPylons++;
                        return b;
                    }
                    return null;
                }
                finally { spotOk = saved; }
            }
            (int X, int Y) PutWhere(ushort uid, byte own, int x, int y, (int X, int Y) home, int hw, int hh, bool isB, bool power, bool army)
            {
                var w = Clamp((x, y));
                // the far share (placement.farShareMin): a unit of a base beyond the far radius stays beyond it when
                // there is room there; only then nearer
                if (Dist(home, humanPos) >= far && Dist(w, humanPos) < far + 64) w = Clamp(Toward(humanPos, w, far + 64));
                var spot = Near(w, home, hw, hh, isB);
                if (spot == null && power && mainPhase && placedBuildings + 2 > dep.BuildingCount)
                {
                    // the last main building, with no room for a pylon of its own as well: a pylon in its place
                    var saved = spotOk;
                    spotOk = null;
                    try { return Put(EnemyForces.Pylon, own, w.X, w.Y, home); }
                    finally { spotOk = saved; }
                }
                // T180 (the T052 test's odd failure): a cannon with no powered spot near gets a pylon of its own, which a
                // main base pays for with one of its last buildings; a side without one (commando) whose buildings are all
                // spoken for leaves that cannon out, else it went one building over the plan
                if (spot == null && power && EnemyForces.IsDefense(uid) && !dep.MainBase
                    && placedBuildings + dep.DefenseClusters.Count(c => c.Seed != 0) - seedsDone >= dep.BuildingCount)
                { dep.UnpoweredLeftOut++; return home; }
                if (spot == null && power) spot = WithOwnPylon(own, w, home, hw, hh);
                spot ??= Anywhere(home, hw, hh, isB);
                if (spot == null && power) spot = WithOwnPylon(own, w, home, hw, hh, anywhere: true);
                if (spot is not { } s) { dep.LeftOut++; return home; }
                Commit(uid, own, s, hw, hh, army);
                return s;
            }
            void Grid(ushort uid, int count, (int X, int Y) at, int spacing)
            {
                for (int i = 0; i < count; i++)
                    Put(uid, owner, at.X + (i % 3 - 1) * spacing, at.Y + (i / 3) * spacing, at);
            }

            // main base
            if (dep.MainBase)
            {
                bases.Add(Put(dep.Hq, owner, basePos.X, basePos.Y, basePos));
                // the mineral line from where the HQ really stands (T056): blocked before it, the block covered the HQ's
                // own spot and could push it off, and a moved HQ left its real mineral line open
                BlockMineralLine(bases[^1]);
                // the far radius from where the main HQ stands (it can stand off its start)
                far = DifficultyRules.FarTilesFor(dep.FarRadiusTiles, dep.SafeRadiusTiles, shortSide, Dist(bases[0], humanPos) / 32.0) * 32;
            }
            // outposts at free expansions: away from every start, outside the safe radius, far from the player first
            // (8 tiles beyond the far radius, so its defense and squads are too: with none free there, the outpost
            // stands by the main base)
            // T059: expansions on a plateau with room for the outpost's buildings first (twice their tiles, for the gaps),
            // when they lie 14 tiles beyond the far radius (nearer, the outpost's defense and squads crowd the far share)
            int outpostNeed = dep.Outposts.Count == 0 ? 0
                : 2 * dep.Outposts.Max(o => 12 + o.Buildings.Sum(b => BuildingTiles(b) is { } t ? t.W * t.H : 0));
            bool OutpostFits((int X, int Y) s) => terrainPlan && Dist(s, humanPos) >= far + 14 * 32
                && layers!.Plateau(layers.PlateauAt(s.X, s.Y)) is { } pl && pl.BuildableTiles >= outpostNeed;
            var free = expansionSpots.Where(s => !takenSpots.Contains(s) && cornerPositions.All(c => Dist(c, s) > 12 * 32) && Dist(s, humanPos) >= far + 8 * 32)
                .OrderBy(s => OutpostFits(s) ? 0 : 1).ThenBy(s => Dist(s, basePos)).ToList();
            foreach (var op in dep.Outposts)
            {
                (int X, int Y) spot;
                if (free.Count > 0) { spot = free[0]; free.RemoveAt(0); takenSpots.Add(spot); }
                else spot = basePos;
                var hq = Put(op.Hq, owner, spot.X, spot.Y, spot);
                bases.Add(hq);
                BlockMineralLine(hq);
                (int X, int Y)? opPylon = null;
                for (int k = 0; k < op.Buildings.Count; k++)
                {
                    var want = opPylon is { } pp && op.Buildings[k] != EnemyForces.Pylon ? Toward(pp, centre, 3 * 32) : Toward(hq, centre, (5 + 2 * k) * 32);
                    var at = Put(op.Buildings[k], owner, want.X, want.Y, hq);
                    if (op.Buildings[k] == EnemyForces.Pylon) opPylon = at;
                }
                if (op.Workers > 0 && MineralCentre(hq) is { } mc) Grid(dep.Worker, op.Workers, Toward(hq, mc, 3 * 32), 32);
            }
            // the target: the assassination target deep in the base farthest from the player; commando target buildings at the enemy's spot
            (int X, int Y) targetPos = bases.Count > 0 ? bases.OrderByDescending(b => Dist(b, humanPos)).First() : basePos;
            (int X, int Y)? targetPower = null;
            if (dep.TargetBuildings > 0 && dep.TargetPylon) targetPower = Put(EnemyForces.Pylon, owner, basePos.X - 96, basePos.Y, basePos);
            // commando, protoss: the first cannon cluster's pylon stands by the target buildings first, powering both
            var seedAt = new Dictionary<EnemyForces.DefenseCluster, (int X, int Y)>();
            if (dep.TargetBuildings > 0 && !dep.TargetPylon && NeedsPower(dep.TargetUnit) && dep.DefenseClusters.FirstOrDefault(c => c.Seed != 0) is { } shared)
            {
                safeExtra = DefenseExtraSafeTiles * 32;   // its cannons stand by it
                var sp = Toward(basePos, humanPos, 2 * 32);
                var sharedAt = Put(shared.Seed, owner, sp.X, sp.Y, basePos);
                seedsDone++;
                seedAt[shared] = sharedAt;
                targetPower = sharedAt;
                safeExtra = 0;
            }
            if (dep.TargetBuildings > 0)
                for (int k = 0; k < dep.TargetBuildings; k++)
                {
                    // T180: wanted round the pylon where it really stands (it keeps the defense's extra tiles from the
                    // player and may stand off its wanted spot), so they have its power. A protoss side without a main base
                    // cannot pay for a pylon of their own (ExtraPylons): one would take the last target building's place
                    // (one at least stays). Its cannons: PutWhere.
                    int seedsLeft = dep.DefenseClusters.Count(c => c.Seed != 0 && !seedAt.ContainsKey(c));
                    if (k > 0 && placedBuildings + seedsLeft >= dep.BuildingCount) break;
                    var tw = targetPower is { } tp ? (tp.X + ((k % 2) * 2 - 1) * 96, tp.Y + (k / 2) * 96) : (basePos.X + k * 128, basePos.Y);
                    Put(dep.TargetUnit, owner, tw.Item1, tw.Item2, basePos);
                }
            else if (dep.TargetUnit != 0)
            {
                var deep = Toward(targetPos, humanPos, -3 * 32);
                targetPos = Put(dep.TargetUnit, owner, deep.X, deep.Y, targetPos);
            }
            // defense clusters
            var clusterAt = new List<(int X, int Y)>();
            var mainHq = bases.Count > 0 ? bases[0] : basePos;
            // T059: the chokes on the ground way from the player to this main base, nearest to the base first
            int[]? fromHuman = null, fromMain = null;
            var wayChokes = new List<(TerrainLayers.Choke Choke, int FromA, int FromB)>();
            var usedChokes = new HashSet<int>();
            var chokeUses = new Dictionary<int, int>();
            if (layers != null && humanP != null)
            {
                fromHuman = layers.DistanceFrom(humanPos.X, humanPos.Y);
                fromMain = layers.DistanceFrom(mainHq.X, mainHq.Y);
                wayChokes = layers.ChokesOnWay(fromHuman, fromMain, mainHq.X, mainHq.Y);
            }
            // a defense cluster's spot at a choke on the way, on its high side: the main base's entrance (within 30
            // tiles of it on the ground) or a choke further out (beyond the far radius first); never within the safe
            // radius and the defense's extra tiles; zerg too, as their buildings need no creep (T084)
            (int X, int Y)? ChokeSite(string site)
            {
                if (!terrainPlan || fromMain == null) return null;
                int minFromPlayer = (safeTiles + DefenseExtraSafeTiles + 3) * 32;
                // a choke takes two clusters at most, the second further back on its high side
                var cands = wayChokes.Where(w => !usedChokes.Contains(w.Choke.Id) && w.FromA >= minFromPlayer).ToList();
                // a choke further out keeps its guards beyond the far radius (straight, as the far share is counted), as
                // the spot without layers did, when the main base is far enough for that
                int farFloorPx = Math.Max(far + 160, safeTiles * 32 + 256);
                bool keepFar = Dist(mainHq, humanPos) > farFloorPx + 14 * 32;
                var pick = site == "main_entrance"
                    ? cands.Where(w => w.FromB <= 36 * 32).OrderBy(w => w.FromB)
                    : cands.Where(w => w.FromB > 10 * 32 && w.FromB <= 60 * 32).OrderBy(w => w.FromB);
                foreach (var w in pick)
                {
                    int uses = chokeUses.GetValueOrDefault(w.Choke.Id);
                    var s = layers!.HighSide(w.Choke, fromMain, uses == 0 ? 3 : 7);
                    if (site == "choke" && keepFar && Dist(s, humanPos) < farFloorPx) continue;
                    if (Dist(s, humanPos) < minFromPlayer) continue;
                    chokeUses[w.Choke.Id] = uses + 1;
                    if (uses + 1 >= 2) usedChokes.Add(w.Choke.Id);
                    return s;
                }
                return null;
            }
            (int X, int Y) MainFront()
            {
                (int X, int Y) way = humanPos;
                if (wayChokes.FirstOrDefault(w => w.FromB <= 36 * 32) is { Choke: not null } wc) way = (wc.Choke.XPx, wc.Choke.YPx);
                return Toward(mainHq, way, (int)Math.Min(7 * 32, Dist(mainHq, way) * 0.6));
            }
            (int X, int Y)? Natural() => bases.Skip(dep.MainBase ? 1 : 0).Where(b => Dist(b, mainHq) <= NaturalMaxTiles * 32)
                .OrderBy(b => Dist(b, mainHq)).Select(b => ((int X, int Y)?)b).FirstOrDefault();
            foreach (var cl in dep.DefenseClusters)
            {
                bool zerg = p.Race == "Zerg";
                var atChoke = cl.Site is "main_entrance" or "choke" ? ChokeSite(cl.Site) : null;
                if (layers != null && cl.Site is "main_entrance" or "choke") { dep.ChokeWanted++; if (atChoke != null) dep.ChokeSites++; }
                (int X, int Y) site = atChoke ?? cl.Site switch
                {
                    // T180: the main's own: by its town hall toward its way out (the nearest choke on the way, else the
                    // player), behind its mineral line; the natural: the side's own base nearest its main
                    "main_front" => MainFront(),
                    "main_mineral" when MineralCentre(mainHq) is { } mc => Toward(mc, mainHq, -2 * 32),
                    "main_mineral" => Toward(mainHq, humanPos, -5 * 32),
                    "natural" when Natural() is { } nat => Toward(nat, humanPos, 4 * 32),
                    "natural" => Toward(mainHq, humanPos, 10 * 32),
                    "mineral_line" when MineralCentre(mainHq) is { } mc => Toward(mc, mainHq, -2 * 32),
                    "choke" when !zerg && Dist(mainHq, humanPos) > Math.Max(far + 160, safeTiles * 32 + 256) + 14 * 32
                        => Toward(humanPos, mainHq, Math.Max(far + 160, safeTiles * 32 + 256)),   // its guards beyond the far radius too
                    "choke" when !zerg => Toward(mainHq, humanPos, 14 * 32),
                    "outpost" when cl.OutpostIndex >= 0 && cl.OutpostIndex + (dep.MainBase ? 1 : 0) < bases.Count
                        => Toward(bases[cl.OutpostIndex + (dep.MainBase ? 1 : 0)], humanPos, 6 * 32),
                    "target" => Toward(targetPos, humanPos, 4 * 32),
                    _ => Toward(mainHq, humanPos, (zerg ? 7 : 10) * 32)
                };
                safeExtra = DefenseExtraSafeTiles * 32;   // the pylon too, so the cannons can stand by it
                if (seedAt.TryGetValue(cl, out var placedSeed)) site = placedSeed;
                else if (cl.Seed != 0) { site = Put(cl.Seed, owner, site.X, site.Y, site); seedsDone++; }
                clusterAt.Add(site);
                int n = 0;
                var placedDefense = new List<(int X, int Y)>();
                foreach (var g in cl.Units)
                    for (int i = 0; i < g.Count; i++, n++)
                        placedDefense.Add(Put(g.UnitId, owner, site.X + ((n % 2) * 2 - 1) * 64, site.Y + (n / 2 - 1) * 64, site));
                safeExtra = 0;
                // T180: its tanks a little behind it (toward the town hall), its bunkers' marines beside them; the
                // marines go in at the start with the stock "Enter Closest Bunker" run over the box round them
                var placedGuards = new List<(int X, int Y)>();
                foreach (var g in cl.Guards)
                {
                    var gAt = g.UnitId == EnemyForces.Marine && placedDefense.Count > 0 ? placedDefense[0] : Toward(site, mainHq, 3 * 32);
                    for (int i = 0; i < g.Count; i++)
                        placedGuards.Add(Put(g.UnitId, owner, gAt.X + (i % 3 - 1) * 32, gAt.Y + (i / 3 + 1) * 48, gAt));
                }
                if (cl.Guards.Any(g => g.UnitId == EnemyForces.Marine) && placedDefense.Count > 0)
                {
                    var box = placedDefense.Concat(placedGuards).ToList();
                    dep.BunkerBoxes.Add((box.Min(q => q.X) - 64, box.Min(q => q.Y) - 64, box.Max(q => q.X) + 64, box.Max(q => q.Y) + 64));
                }
                // (for the comparison: a cluster whose middle stands within 8 tiles of a choke on the way, however it got there)
                if (wayChokes.Count > 0 || layers != null)
                {
                    dep.Clusters++;
                    if (placedDefense.Count > 0)
                    {
                        var mid = ((int)placedDefense.Average(q => q.X), (int)placedDefense.Average(q => q.Y));
                        if (wayChokes.Any(w => Dist(mid, (w.Choke.XPx, w.Choke.YPx)) <= 8 * 32)) dep.ChokeClusters++;
                    }
                }
            }
            // main base buildings in a fan toward the map centre, after the defense so it has its spots on a cramped map (protoss buildings beside the last pylon)
            if (dep.MainBase)
            {
                var hq = bases[0];
                double a0 = Math.Atan2(centre.Item2 - hq.Y, centre.Item1 - hq.X);
                (int X, int Y)? lastPylon = null;
                // a pylon put down for a building without power (ExtraPylons) takes the place of one of the last
                // main buildings: no more buildings than the plan has
                mainPhase = true;
                for (int k = 0; k < dep.MainBuildings.Count && placedBuildings < dep.BuildingCount; k++)
                {
                    ushort uid = dep.MainBuildings[k];
                    double ang = a0 + ((k % 7) - 3) * 0.45;
                    double rad = (6 + (k / 7) * 3) * 32;
                    (int X, int Y) want = lastPylon is { } lp && uid != EnemyForces.Pylon
                        ? (lp.X + (int)(Math.Cos(ang) * 96), lp.Y + (int)(Math.Sin(ang) * 96))
                        : (hq.X + (int)(Math.Cos(ang) * rad), hq.Y + (int)(Math.Sin(ang) * rad));
                    var at = Put(uid, owner, want.X, want.Y, hq);
                    if (uid == EnemyForces.Pylon) lastPylon = at;
                }
                if (dep.Workers > 0) Grid(dep.Worker, dep.Workers, MineralCentre(hq) is { } mc ? Toward(hq, mc, 3 * 32) : Toward(hq, centre, 2 * 32), 32);
            }
            // squads
            var fieldSpots = expansionSpots.Where(s => !takenSpots.Contains(s) && cornerPositions.All(c => Dist(c, s) > 12 * 32) && Dist(s, humanPos) >= far)
                .OrderBy(s => Dist(s, basePos)).ToList();
            int fieldN = 0, expN = 0, patrolN = 0;
            // Squads at one spot (clusters of the same site, an outpost) stand round it, apart, so they do not run
            // together into one big group (placement.squadLargestMax): toward the player, then 120 degrees either side.
            var atSpot = new Dictionary<(int, int), int>();
            // Every squad at least SquadApartTiles from the others (across the enemy factions too): near its wanted
            // spot, guards within the guard radius of their cluster, beyond the far radius when its home is; failing
            // that anywhere near, failing that where it was wanted.
            (int X, int Y) Apart((int X, int Y) want, (int X, int Y) home, int maxFromHome, List<ushort> squadUnits, int sp)
            {
                // the whole squad fits there as it is laid out below (three a row, sp apart)
                bool Fits((int X, int Y) q)
                {
                    for (int n = 0; n < squadUnits.Count; n++)
                    {
                        var (hw, hh, _) = GetFootprint(squadUnits[n]);
                        if (!IsAreaClear(q.X + (n % 3 - 1) * sp, q.Y + (n / 3) * sp, hw, hh, false)) return false;
                    }
                    return true;
                }
                bool keepFar = Dist(home, humanPos) >= far;
                int minFromPlayer = safeTiles * 32 + 64;
                placingUid = 0;   // a ground squad
                // passes, the far share first: 0 all; 1 beyond the far radius, fitting; 5 the same a little closer
                // together (SquadNearTiles); 2 in the guard radius, fitting; 3 fitting; 4 apart only
                foreach (int pass in new[] { 0, 1, 5, 2, 3, 4 })
                {
                    for (int ring = 0; ring <= (pass == 0 ? 16 : 40); ring++)
                    {
                        int rad = ring * 64, steps = Math.Max(1, ring * 6);
                        for (int k = 0; k < steps; k++)
                        {
                            double a = 2 * Math.PI * k / steps;
                            var q = (X: want.X + (int)(Math.Cos(a) * rad), Y: want.Y + (int)(Math.Sin(a) * rad));
                            // (the units are kept 160 px off the map edge, the squad's rows reach 64 px out)
                            if (q.X < 224 || q.Y < 224 || q.X > mapPxW - 224 || q.Y > mapPxH - 224) continue;
                            if (Dist(q, humanPos) < minFromPlayer) continue;
                            if (pass is <= 1 or 5 && keepFar && Dist(q, humanPos) < far + 128) continue;
                            if (pass is 0 or 2 && maxFromHome > 0 && Dist(q, home) > maxFromHome) continue;
                            // apart on both axes: units link by x and y each within 6 tiles
                            int apart = (pass == 5 ? SquadNearTiles : SquadApartTiles) * 32;
                            if (squadAnchors.Any(o => Math.Max(Math.Abs(o.X - q.X), Math.Abs(o.Y - q.Y)) < apart)) continue;
                            if (layers != null ? !layers.UnitStands(q.X, q.Y, 16, 16) || (regionNeed != 0 && layers.RegionAt(q.X, q.Y) != regionNeed)
                                               : placement != null && !TerrainAllows(placement, q.X, q.Y, 16, 16, false)) continue;
                            if (pass != 4 && !Fits(q)) continue;
                            if (pass == 4) dep.Crowded++;
                            if (keepFar && Dist(q, humanPos) < far) dep.FarLost++;
                            return q;
                        }
                    }
                }
                dep.Crowded++;
                return want;
            }
            (int X, int Y) Round((int X, int Y) spot, int radiusTiles)
            {
                var key = (spot.X / 128, spot.Y / 128);
                int k = atSpot.GetValueOrDefault(key);
                atSpot[key] = k + 1;
                double[] turns = { 0, 120, -120, 60, -60, 180 };
                double a = Math.Atan2(humanPos.Y - spot.Y, humanPos.X - spot.X) + turns[k % turns.Length] * Math.PI / 180;
                return (spot.X + (int)(Math.Cos(a) * radiusTiles * 32), spot.Y + (int)(Math.Sin(a) * radiusTiles * 32));
            }
            // T109: the commando gauntlet starts at 30% of the way to the target, often inside the far radius; only as many
            // of its units stand there as the far share (placement.farShareMin) allows, the later squads start beyond it
            bool gauntlet = dep.Layout == "route_gauntlet";
            int enemyUnits = dep.BuildingCount + dep.DefenseCount + dep.Squads.Sum(s => s.Units.Sum(g => g.Count));
            int nearBudget = gauntlet ? (int)Math.Floor(enemyUnits * (1 - dep.FarShareMin) + 1e-9) : int.MaxValue;
            int nearUsed = 0;
            foreach (var sq in dep.Squads)
            {
                bool byBase = false;
                (int X, int Y)? guarding = null;   // the expansion a squad guards: beyond the far radius as that is (T119)
                (int X, int Y) at = sq.Site switch
                {
                    "guard" when sq.Index >= 0 && sq.Index < clusterAt.Count => Round(clusterAt[sq.Index], Math.Max(3, Math.Min(7, dep.GuardRadiusTiles - 1))),
                    "outpost" when sq.Index >= 0 && sq.Index + (dep.MainBase ? 1 : 0) < bases.Count => Round(bases[sq.Index + (dep.MainBase ? 1 : 0)], 5),
                    "escort" => Toward(targetPos, humanPos, 2 * 32),
                    "route" => Toward(humanPos, targetPos, Math.Max(safeTiles * 32 + 64, Dist(humanPos, targetPos) * sq.RouteAt)),
                    // T119: by its base, facing the way the player comes
                    "patrol" => Round(Toward(mainHq, humanPos, 6 * 32), 2),
                    // T119: a reason to stand there: a choke on the way out, a free expansion it guards, the front of its base
                    _ => Ambush() ?? (expN < fieldSpots.Count ? ExpansionGuard() : dep.MainBase ? BaseFront() : Fan(fieldN))
                };
                (int X, int Y) BaseFront() { byBase = true; return Round(Toward(mainHq, humanPos, 10 * 32), 4); }
                (int X, int Y) ExpansionGuard() { guarding = fieldSpots[expN++]; return Round(guarding.Value, 5); }
                if (sq.Site == "field") fieldN++;
                // a squad by its base belongs to the base: beyond the far radius when the base is (T119)
                if (sq.Site == "patrol") byBase = true;
                int squadSize = sq.Units.Sum(g => g.Count);
                if (gauntlet && sq.Site == "route" && Dist(at, humanPos) < far + RouteFarMarginPx && nearUsed + squadSize > nearBudget
                    && Dist(humanPos, targetPos) > far + RouteFarMarginPx)
                    at = Toward(humanPos, targetPos, far + RouteFarMarginPx);
                var home = sq.Site switch
                {
                    "guard" when sq.Index >= 0 && sq.Index < clusterAt.Count => clusterAt[sq.Index],
                    "outpost" when sq.Index >= 0 && sq.Index + (dep.MainBase ? 1 : 0) < bases.Count => bases[sq.Index + (dep.MainBase ? 1 : 0)],
                    "escort" => targetPos,
                    _ when byBase => mainHq,
                    _ when guarding is { } gs => gs,
                    _ => at
                };
                // the squad's spacing: its largest unit's footprint, so its own units do not push each other apart
                int sp = sq.Units.Count == 0 ? 28 : sq.Units.Max(g => { var (fw, fh, _) = GetFootprint(g.UnitId); return 2 * Math.Max(fw, fh) + 10; });
                at = Apart(at, home, sq.Site is "guard" or "outpost" ? dep.GuardRadiusTiles * 32 : sq.Site == "escort" ? 4 * 32 : 0,
                    sq.Units.SelectMany(g => Enumerable.Repeat(g.UnitId, g.Count)).ToList(), sp);
                squadAnchors.Add(at);
                // T059: a squad in the field waits by a choke on the way no cluster holds, on its high side, beyond the
                // far radius and out of the main base (12 tiles)
                (int X, int Y)? Ambush()
                {
                    if (!terrainPlan || fromMain == null) return null;
                    // (beyond the far radius straight, as the far share is counted, with the squad's own rows)
                    foreach (var w in wayChokes.Where(w => !usedChokes.Contains(w.Choke.Id) && !chokeUses.ContainsKey(w.Choke.Id) && w.FromB >= 12 * 32).OrderBy(w => w.FromB))
                    {
                        var s = layers!.HighSide(w.Choke, fromMain, 5);
                        if (Dist(s, humanPos) < far + 6 * 32) continue;
                        usedChokes.Add(w.Choke.Id);
                        dep.AmbushAtChoke++;
                        return s;
                    }
                    return null;
                }
                (int X, int Y) Fan(int n)
                {
                    // on the way from the player to the main base, each at its own distance and angle
                    double r = Math.Max(far + 64, Dist(humanPos, mainHq) * (0.55 + 0.1 * (n % 3)));
                    double a = Math.Atan2(mainHq.Y - humanPos.Y, mainHq.X - humanPos.X) + ((n % 5) - 2) * 0.22;
                    return (humanPos.X + (int)(Math.Cos(a) * r), humanPos.Y + (int)(Math.Sin(a) * r));
                }
                int n = 0;
                foreach (var g in sq.Units)
                    for (int i = 0; i < g.Count; i++, n++)
                    {
                        var put = Put(g.UnitId, owner, at.X + (n % 3 - 1) * sp, at.Y + (n / 3) * sp, at);
                        if (gauntlet && Dist(put, humanPos) < far) nearUsed++;
                    }
                // T119: the patrol's other end: an expansion of its own or a free one, else a choke on the way out
                if (sq.Site == "patrol" && sq.Units.Count > 0 && patrols.Count < PatrolMaxCount)
                {
                    var ends = bases.Skip(1).Concat(fieldSpots).Concat(wayChokes.Where(w => Dist((w.Choke.XPx, w.Choke.YPx), humanPos) >= far).Select(w => (w.Choke.XPx, w.Choke.YPx)))
                        .Where(e => Dist(e, at) >= PatrolMinTiles * 32).ToList();
                    if (ends.Count > 0) patrols.Add((owner, sq.Units[0].UnitId, at, ends[patrolN++ % ends.Count]));
                }
            }
            enemySafe = null;
            regionNeed = 0;
            buildBlocks.Clear();
        }

        // Wave starting points (T052): the corners nobody on the player's side holds, farthest from the player first,
        // a few tiles in from the corner so the units do not appear inside a base.
        // T119: each patrol's two ends as locations (a small box round its units, the other end)
        var patrolLocs = new List<(int Owner, ushort Uid, uint From, uint To)>();
        for (int k = 0; k < patrols.Count; k++)
        {
            var (po, pu, pf, pt) = patrols[k];
            uint lf = PatrolFirstLoc + (uint)(2 * k), lt = lf + 1;
            SetLoc((int)lf, (uint)Math.Max(0, pf.X - PatrolBoxPx), (uint)Math.Max(0, pf.Y - PatrolBoxPx), (uint)Math.Min(mapPxW, pf.X + PatrolBoxPx), (uint)Math.Min(mapPxH, pf.Y + PatrolBoxPx), $"Patrol_{k + 1}");
            SetLoc((int)lt, (uint)Math.Max(0, pt.X - 64), (uint)Math.Max(0, pt.Y - 64), (uint)Math.Min(mapPxW, pt.X + 64), (uint)Math.Min(mapPxH, pt.Y + 64), $"Patrol_{k + 1}_End");
            patrolLocs.Add((po, pu, lf, lt));
        }
        if (patrolLocs.Count > 0) doc.SetSectionData("MRGN", mrgn);
        var waveLocs = new List<uint>();
        if (spec.TypeConfig.Waves.Count > 0)
        {
            // the whole starting point outside the player's safe radius: a corner nobody holds can lie beside the
            // player (a long map, or a map whose start spots stand close together)
            int waveMin = spec.Players.Where(p => p.Deployment != null).Select(p => DifficultyRules.SafeTiles(p.Deployment!.SafeRadiusTiles, shortSide))
                .DefaultIfEmpty(DifficultyRules.SafeTiles(24, shortSide)).Max() * 32 + 128;
            (int X, int Y) InMap((int X, int Y) q) => (Math.Clamp(q.X, 160, mapPxW - 160), Math.Clamp(q.Y, 160, mapPxH - 160));
            var friendly = spec.Players.Where(p => humanP != null && p.Force == humanP.Force).Select(p => assignedCorners.GetValueOrDefault(p.Slot, "")).ToHashSet();
            var gates = CornerOrder.Where(c => !friendly.Contains(c) && corners.ContainsKey(c))
                .Select(c => corners[c]).Where(c => Dist(c, humanPos) >= waveMin + 8 * 32).OrderByDescending(c => Dist(c, humanPos)).ToList();
            // none: the enemy's own corners, else the far side of the map
            if (gates.Count == 0)
                gates = spec.Players.Where(p => humanP != null && p.Force != humanP.Force).Select(p => corners.GetValueOrDefault(assignedCorners.GetValueOrDefault(p.Slot, ""), (-1, -1)))
                    .Where(c => c.Item1 >= 0).OrderByDescending(c => Dist(c, humanPos)).ToList();
            if (gates.Count == 0) gates.Add(InMap(Toward(humanPos, (midX, midY), Math.Max(mapPxW, mapPxH))));
            // T122: two enemy sides: direction j is the j-th enemy's own corner (by slot), so each side attacks from its base
            var ownSlots = new List<int>();
            if (spec.TypeConfig.WavesFromOwners && humanP != null)
            {
                var ownPlayers = spec.Players.Where(p => p.Type == "Computer" && p.Force != humanP.Force).OrderBy(p => p.Slot)
                    .Where(p => corners.ContainsKey(assignedCorners.GetValueOrDefault(p.Slot, ""))).ToList();
                ownSlots = ownPlayers.Select(p => p.Slot).ToList();
                var own = ownPlayers.Select(p => corners[assignedCorners[p.Slot]]).ToList();
                if (own.Count > 0) gates = own.Concat(gates.Where(g => !own.Contains(g))).ToList();
            }
            List<(int X, int Y)> HqsOf(int owner) => units.Where(u => u.Owner == owner && u.UnitId is 106 or 131 or 132 or 133 or 154).Select(u => ((int)u.X, (int)u.Y)).ToList();
            int dirs = Math.Clamp(spec.TypeConfig.Waves.Max(w => w.Directions), 1, 4);
            for (int j = 0; j < dirs; j++)
            {
                var g = Toward(gates[j % gates.Count], (midX, midY), 8 * 32 + (j / gates.Count) * 6 * 32);
                if (Dist(g, humanPos) < waveMin)
                {
                    var pushed = InMap(Toward(humanPos, g, waveMin + 32));
                    g = Dist(pushed, humanPos) >= waveMin ? pushed : InMap(gates[0]);
                }
                // a ground path from there to the player's start (T058): else the nearest spot on the player's ground
                if (layers != null && layers.RegionAt(humanPos.X, humanPos.Y) is int hr && hr != 0 && layers.RegionAt(g.X, g.Y) != hr
                    && layers.NearestIn(hr, g.X, g.Y, Math.Max(mapPxW, mapPxH) / 32, (x, y) => Dist((x, y), humanPos) >= waveMin && x >= 160 && y >= 160 && x <= mapPxW - 160 && y <= mapPxH - 160) is { } onGround)
                    g = onGround;
                // clear of buildings (T091): a wave starting point inside a base had its units appear among the
                // buildings; the nearest spot on the same ground with none in its location, else where it was
                bool NoBuilding(int x, int y) => !units.Any(u => u.Owner < 8 && u.UnitId != UNIT_START_LOCATION && GetFootprint(u.UnitId) is var f && f.IsBuilding
                    && u.X - f.HalfW < x + 96 && u.X + f.HalfW > x - 96 && u.Y - f.HalfH < y + 96 && u.Y + f.HalfH > y - 96);
                // (without layers: the nearest walkable spot a tile at a time, within WaveClearTiles)
                bool WaveSpot(int x, int y) => NoBuilding(x, y) && Dist((x, y), humanPos) >= waveMin
                    && x >= 160 && y >= 160 && x <= mapPxW - 160 && y <= mapPxH - 160;
                if (Environment.GetEnvironmentVariable("SCI_T91") != "0" && !NoBuilding(g.X, g.Y))
                {
                    if (layers != null && layers.RegionAt(g.X, g.Y) is int gr && gr != 0 && layers.NearestIn(gr, g.X, g.Y, 32, WaveSpot) is { } clear) g = clear;
                    else
                    {
                        // (with layers too when the same ground has no room: an island built over, its waves come by air)
                        var g0 = g;
                        for (int r = 1; r <= WaveClearTiles && g == g0; r++)
                            for (int dy = -r; dy <= r && g == g0; dy++)
                                for (int dx = -r; dx <= r && g == g0; dx++)
                                {
                                    if (Math.Max(Math.Abs(dx), Math.Abs(dy)) != r) continue;
                                    int x = g0.X + dx * 32, y = g0.Y + dy * 32;
                                    if (WaveSpot(x, y) && (layers != null ? layers.UnitStands(x, y, 16, 16) : placement == null || TerrainAllows(placement, x, y, 16, 16, false))) g = (x, y);
                                }
                    }
                }
                // T125: a side's own starting point stays on its side: on real maps (start spots close together, or the
                // player between them) the steps above could leave it nearer the other side's base. Then the nearest
                // clear spot nearer its own HQs than the other side's, from just outside its main toward the player.
                if (j < ownSlots.Count && HqsOf(ownSlots[j]) is { Count: > 0 } mine
                    && ownSlots.Where(s => s != ownSlots[j]).SelectMany(HqsOf).ToList() is { Count: > 0 } theirs)
                {
                    bool OwnSide(int x, int y) => mine.Min(h => Dist(h, (x, y))) < theirs.Min(h => Dist(h, (x, y)));
                    if (!OwnSide(g.X, g.Y))
                    {
                        var main = mine.OrderBy(h => Dist(h, humanPos)).First();
                        var from = Toward(main, humanPos, 6 * 32);
                        bool Fits(int x, int y) => WaveSpot(x, y) && OwnSide(x, y);
                        // on the player's ground first; a side whose base is off it (an island) starts on its own ground
                        if (layers != null)
                        {
                            int reach = Math.Max(mapPxW, mapPxH) / 32;
                            foreach (var reg in new[] { layers.RegionAt(humanPos.X, humanPos.Y), layers.RegionAt(main.X, main.Y) }.Where(r => r != 0).Distinct())
                                if (layers.NearestIn(reg, from.X, from.Y, reach, Fits) is { } ownSpot) { g = ownSpot; break; }
                        }
                        else
                        {
                            var g0 = g;
                            for (int r = 0; r <= Math.Max(mapPxW, mapPxH) / 32 && g == g0; r++)
                                for (int dy = -r; dy <= r && g == g0; dy++)
                                    for (int dx = -r; dx <= r && g == g0; dx++)
                                    {
                                        if (Math.Max(Math.Abs(dx), Math.Abs(dy)) != r) continue;
                                        int x = from.X + dx * 32, y = from.Y + dy * 32;
                                        if (Fits(x, y) && (placement == null || TerrainAllows(placement, x, y, 16, 16, false))) g = (x, y);
                                    }
                        }
                    }
                }
                uint loc = WaveFirstLoc + (uint)j;
                SetLoc((int)loc, (uint)Math.Clamp(g.X - 96, 0, mapPxW), (uint)Math.Clamp(g.Y - 96, 0, mapPxH),
                    (uint)Math.Clamp(g.X + 96, 0, mapPxW), (uint)Math.Clamp(g.Y + 96, 0, mapPxH), $"Wave_{j + 1}");
                waveLocs.Add(loc);
            }
            doc.SetSectionData("MRGN", mrgn);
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
                // The main base only (T052: outposts elsewhere on the map are not the raid's target).
                // around its main HQ (T052): its HQ nearest its start (placed by the rule table, it can stand off the
                // start when that is no ground to build on), else the start itself; check-mission finds it the same way
                var cornerAt = corners.GetValueOrDefault(assignedCorners.GetValueOrDefault(owner, "SW"), corners["SW"]);
                var mainHq = units.Where(u => u.Owner == owner && u.UnitId is 106 or 131 or 132 or 133 or 154)
                    .OrderBy(u => Math.Abs(u.X - cornerAt.X) + Math.Abs(u.Y - cornerAt.Y)).FirstOrDefault();
                var ownerStart = mainHq != null ? (mainHq.X, mainHq.Y) : cornerAt;
                var bases = units.Where(u => u.Owner == owner && Footprint(u.UnitId).IsBuilding && u.UnitId is not (UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3 or UNIT_GEYSER)
                                             && Math.Abs(u.X - ownerStart.X) + Math.Abs(u.Y - ownerStart.Y) <= RaidMainRadius).ToList();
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
        // T199: the base map's starts no player stands on keep a start location of the neutral player, so the map list
        // shows them all. Only written to the file: no placement, roll, location or trigger, here or below, sees them.
        // SCI_T199=0 leaves them out (the tests compare the two).
        var startMarks = Environment.GetEnvironmentVariable("SCI_T199") == "0" ? new List<ChkUnit>()
            : StartMarks(origStarts.Select(u => ((int)u.X, (int)u.Y)), units);
        doc.SetSectionData("UNIT", ChkUnit.SerializeAll(units.Concat(startMarks).ToList()));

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

        int sWavSilence = 0;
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
                {
                    // A line with no one speaking (T039): the scene, the end of the conference. The wait gives the time
                    // to read it (T083).
                    uint ms = Math.Max(step.DurationMs, BriefingTiming.ReadingMs(step.Subtitle));
                    briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)strx.Add(step.Subtitle ?? ""), ms));
                    briefing.Actions.Add(TriggerAction.BriefingWait(ms));
                    break;
                }
                case "speak":
                {
                    // One transmission a line (T056): the voice when there is one, else the beep; the second half
                    // of a split line plays a short silence so it does not beep again.
                    int sLine = strx.Add(step.Subtitle ?? "");
                    int sWav = sWavBeep;
                    uint wavMs = BeepMs;
                    if (step.Continued)
                    {
                        if (sWavSilence == 0)
                        {
                            mpqFiles[SilenceMpqPath] = SilenceWav();
                            sWavSilence = strx.Add(SilenceMpqPath);
                            RegisterWav(sWavSilence);
                        }
                        sWav = sWavSilence;
                        wavMs = SilenceMs;
                    }
                    else if (!string.IsNullOrEmpty(step.WavFile) && !string.IsNullOrEmpty(wavDir) && File.Exists(Path.Combine(wavDir, step.WavFile)))
                    {
                        string mpqWav = $@"staredit\wav\{step.WavFile}";
                        byte[] bytes = File.ReadAllBytes(Path.Combine(wavDir, step.WavFile));
                        mpqFiles[mpqWav] = bytes;
                        sWav = strx.Add(mpqWav);
                        RegisterWav(sWav);
                        wavMs = WavMs(bytes) ?? step.DurationMs;
                    }
                    // the line lasts for its voice and the time to read it, whichever is longer (T083)
                    uint lineMs = Math.Max(Math.Max(step.DurationMs, BriefingTiming.ReadingMs(step.Subtitle)), wavMs + 300);
                    briefing.Actions.Add(TriggerAction.BriefingTransmission((uint)sLine, step.Slot, (uint)sWav, lineMs));
                    break;
                }
            }
        }
        doc.SetSectionData("WAV ", wavSec);
        doc.SetSectionData("MBRF", ChkTrigger.SerializeAll(new[] { briefing }));

        // Triggers (TRIG)
        var triggers = new List<ChkTrigger>();
        var human = spec.Players.FirstOrDefault(p => p.Type == "Human") ?? spec.Players.First();
        uint humanSlot = (uint)human.Slot;

        uint expandLoc = ExpandFirstLoc;   // T142: the next free location for a trigger-made base
        byte baseSwitch = BaseSwitchFirst; // T179: the next free switch for a trigger base or a defense building
        byte dropSwitch = DropSwitchFirst; // T156: the next free switch for a drop

        // Player init triggers
        foreach (var p in spec.Players)
        {
            string actualCorner = assignedCorners.GetValueOrDefault(p.Slot, "SW");
            var t = new ChkTrigger();
            t.Conditions.Add(TriggerCondition.Always());
            t.Players[p.Slot] = 1;
            if (p.StartOre > 0) t.Actions.Add(TriggerAction.SetResources((uint)p.Slot, p.StartOre, 0));
            if (p.StartGas > 0) t.Actions.Add(TriggerAction.SetResources((uint)p.Slot, p.StartGas, 1));
            // T149: no ground way between this computer's start and the player's (Neo Hall of Valhalla 2.0: the mains are
            // closed by cliffs): the island script, and air waves at the attack times
            bool island = p.Type == "Computer" && layers != null && humanStartK >= 0 && p.Slot != human.Slot
                          && corners.TryGetValue(actualCorner, out var islandPos) && double.IsInfinity(layers.PathTiles(humanStartK, islandPos.X, islandPos.Y));
            string? aiScript = island && !string.IsNullOrEmpty(p.IslandAiScript) ? p.IslandAiScript : p.AiScript;
            if (island) Console.WriteLine($"  [섬] P{p.Slot + 1}: 플레이어와 지상으로 이어지지 않음 → AI {aiScript}, 공중 공격 {p.IslandAirWaves.Count}번");
            if (!string.IsNullOrEmpty(aiScript))
                t.Actions.Add(TriggerAction.RunAiScriptAtLocation(aiScript, CornerToLoc(actualCorner)));
            // T180: the marines placed by a base's bunkers go in at the start (the stock "Enter Closest Bunker" over the
            // box round them): nothing is made in the game
            if (p.Deployment != null)
                foreach (var (bl, bt, br, bb) in p.Deployment.BunkerBoxes)
                {
                    if (expandLoc > 63) break;   // location 64 is Anywhere
                    uint bloc = expandLoc++;
                    SetLoc((int)bloc, (uint)Math.Max(0, bl), (uint)Math.Max(0, bt), (uint)Math.Min(mapPxW, br), (uint)Math.Min(mapPxH, bb), $"Bunker_{p.Slot}_{bloc}");
                    t.Actions.Add(TriggerAction.RunAiScriptAtLocation(AiScriptEnterBunker, bloc));
                    doc.SetSectionData("MRGN", mrgn);
                }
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

            // T139: a computer's strength beyond its AI script, with stock triggers only (no EUD): resources added
            // each minute of game time, and timed attacks ("Send All Units on Strategic Suicide Missions")
            if (p.Type == "Computer" && (p.BonusOrePerMinute > 0 || p.BonusGasPerMinute > 0))
                for (uint minute = 1; minute <= BonusMinutes; minute++)
                {
                    var tb = new ChkTrigger();
                    tb.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(minute * 60));
                    tb.Players[p.Slot] = 1;
                    if (p.BonusOrePerMinute > 0) tb.Actions.Add(TriggerAction.SetResources((uint)p.Slot, p.BonusOrePerMinute, 0, ModifierAdd));
                    if (p.BonusGasPerMinute > 0) tb.Actions.Add(TriggerAction.SetResources((uint)p.Slot, p.BonusGasPerMinute, 1, ModifierAdd));
                    triggers.Add(tb);
                }
            if (p.Type == "Computer")
                foreach (uint at in p.AttackAtSeconds.Where(s => s > 0).Distinct().OrderBy(s => s))
                {
                    var ta = new ChkTrigger();
                    ta.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(at));
                    ta.Players[p.Slot] = 1;
                    ta.Actions.Add(TriggerAction.RunAiScript(AiScriptAllOut));   // action 15, as real maps run it
                    triggers.Add(ta);
                }
            // T156: the drops (island attacks, the opening drop) and where they land; their air waves go with them below
            var drops = new List<DropSpec>();
            if (p.Type == "Computer" && p.Slot != human.Slot)
            {
                if (island) drops.AddRange(p.IslandDrops.Where(d => d.AtSeconds > 0 && d.Loads.Count > 0));
                if (p.OpeningDrop is { AtSeconds: > 0 } od && od.Loads.Count > 0) drops.Add(od);
                // T187: the drops of the game's course; on an island map none near its island drops
                var known = drops.ToList();
                drops.AddRange(p.Raids.Where(d => d.AtSeconds > 0 && d.Loads.Count > 0
                    && known.All(x => Math.Abs((int)x.AtSeconds - (int)d.AtSeconds) >= LadderMatch.RaidGapSeconds)));
            }
            var dropSpots = drops.Count > 0 ? DropSpots(units, layers, humanPos, corners[actualCorner], DropSpotCount) : new();
            // T187: the player's natural too, so the drops do not all come to the main
            if (drops.Any(d => d.Raid) && dropSpots.Count > 0 && NaturalDropSpot(units, layers, humanPos, corners[actualCorner]) is { } natSpot)
                dropSpots.Add(natSpot);
            var escortTimes = island && dropSpots.Count > 0 ? drops.Where(d => !d.OwnTransports).Select(d => d.AtSeconds).ToHashSet() : new HashSet<uint>();
            // T149: air waves on an island map, made at the computer's main while the player has nothing there (nothing
            // appears in front of the player) and sent at the player's start; only while its main stands, before a gg.
            // T156: a wave at the time of a drop flies with the transports instead (below).
            if (island)
                foreach (var w in p.IslandAirWaves.Where(w => w.AtSeconds > 0 && w.Count > 0 && !escortTimes.Contains(w.AtSeconds)))
                {
                    uint home = CornerToLoc(actualCorner), target = CornerToLoc(assignedCorners.GetValueOrDefault(human.Slot, "SW"));
                    var tw2 = new ChkTrigger();
                    tw2.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(w.AtSeconds));
                    tw2.Conditions.Add(TriggerCondition.ElapsedTimeAtMost(w.AtSeconds + ExpandWindowSeconds));
                    tw2.Conditions.Add(TriggerCondition.BringAtLeast((uint)p.Slot, COND_BUILDINGS, home, 1));
                    tw2.Conditions.Add(TriggerCondition.BringAtMost(humanSlot, COND_ANY_UNIT, home, 0));
                    if (spec.TypeConfig.GgEnding != null) tw2.Conditions.Add(TriggerCondition.SwitchIs(GgSwitch, false));
                    tw2.Players[p.Slot] = 1;
                    tw2.Actions.Add(TriggerAction.CreateUnits((uint)p.Slot, w.UnitId, (byte)Math.Clamp(w.Count, 1, 12), home));
                    tw2.Actions.Add(TriggerAction.Order((uint)p.Slot, w.UnitId, home, target, 2));
                    triggers.Add(tw2);
                }
            // T142: the computer's next bases at set times: the stock "Area Town" script run at the expansion (action 16, as
            // the campaign maps run ZARx). Only while its main still stands, the player has no unit round the spot (nothing
            // appears in front of the player) and it has not built there itself; within a window after the time. A melee
            // computer that already has that many town halls (its own expansions) gets none. T187: a worker and the hall's
            // price with the script, which builds the hall itself; the workers once it stands. No hall made by trigger.
            // T187: the trigger bases (natural first): their spot, the hall's box and the area watched round it
            var expansionBases = new List<((int X, int Y) Pos, uint Hall, uint Watch)>();
            // T184: a spot is empty when no player of the mission has a unit or building in it and no critter of the map
            // (the kinds the map has) is there; resources (neutral) do not count, the spots keep off them at build time
            var crittersHere = Critters.Where(c => units.Any(u => u.UnitId == c)).ToArray();
            void EmptyAt(ChkTrigger t, uint at)
            {
                foreach (var q in spec.Players) t.Conditions.Add(TriggerCondition.BringAtMost((uint)q.Slot, COND_ANY_UNIT, at, 0));
                // (a trigger holds 16 conditions: past them the critter kinds are left to the clearing before each try)
                foreach (ushort c in crittersHere) { if (t.Conditions.Count >= 16) break; t.Conditions.Add(TriggerCondition.BringAtMost(11, c, at, 0)); }
            }
            if (p.Type == "Computer" && p.ExpandAtSeconds.Count > 0)
            {
                var times = p.ExpandAtSeconds.Where(s => s > 0).Distinct().OrderBy(s => s).ToList();
                var aiPos = corners[actualCorner];
                var spots = TownHallSpots(units, layers, aiPos, humanPos, times.Count);
                var (hq, worker) = RaceTownUnits(p.Race);
                // a computer that builds its own bases (the melee script) gets none when it already holds that many town halls;
                // the others build no hall of their own before the made one, but may make more hatcheries in their main
                bool selfExpands = (p.AiScript ?? "").EndsWith("MCx", StringComparison.Ordinal);
                for (int k = 0; k < spots.Count; k++)
                {
                    if (expandLoc + 1 > 63 || baseSwitch + 1 > BaseSwitchLast) break;   // location 64 is Anywhere
                    var (sx, sy) = spots[k];
                    uint hall = expandLoc++, watch = expandLoc++;
                    byte made = baseSwitch++, staffed = baseSwitch++;
                    expansionBases.Add(((sx, sy), hall, watch));
                    // T184: the town hall's 4x3 tiles and 2 tiles round them (a unit or building there would make the hall fail)
                    SetLoc((int)hall, (uint)Math.Max(0, sx - 128), (uint)Math.Max(0, sy - 112), (uint)Math.Min(mapPxW, sx + 128), (uint)Math.Min(mapPxH, sy + 112), $"Expand_{p.Slot}_{k + 1}");
                    SetLoc((int)watch, (uint)Math.Max(0, sx - ExpandWatchPx), (uint)Math.Max(0, sy - ExpandWatchPx),
                        (uint)Math.Min(mapPxW, sx + ExpandWatchPx), (uint)Math.Min(mapPxH, sy + ExpandWatchPx), $"Expand_{p.Slot}_{k + 1}_Area");
                    void Common(ChkTrigger t, uint from, uint span = ExpandWindowSeconds)
                    {
                        t.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(from));
                        t.Conditions.Add(TriggerCondition.ElapsedTimeAtMost(from + span));
                        t.Conditions.Add(TriggerCondition.BringAtLeast((uint)p.Slot, COND_BUILDINGS, CornerToLoc(actualCorner), 1));
                        t.Conditions.Add(TriggerCondition.BringAtMost(humanSlot, COND_ANY_UNIT, watch, 0));
                        t.Conditions.Add(TriggerCondition.BringAtMost((uint)p.Slot, COND_BUILDINGS, watch, 0));
                        // T146: a crushed computer (hardly a worker left) gets no new base, and none comes after the gg
                        t.Conditions.Add(TriggerCondition.CommandAtLeast((uint)p.Slot, worker, GgMaxWorkers + 1));
                        // T179: (melee) not when it already holds this many town halls (for zerg its hatcheries; a lair main not counted)
                        if (selfExpands) t.Conditions.Add(TriggerCondition.CommandAtMost((uint)p.Slot, hq, (uint)(k + 1)));
                        if (spec.TypeConfig.GgEnding != null) t.Conditions.Add(TriggerCondition.SwitchIs(GgSwitch, false));
                        t.Players[p.Slot] = 1;
                    }
                    // T184: the spot cleared once in each part of the window (critters removed, the computer's units sent home)
                    uint part = ExpandWindowSeconds / ClearTries;
                    for (int i = 0; i < ClearTries; i++)
                    {
                        var tn = new ChkTrigger();
                        Common(tn, times[k] + (uint)i * part, part);
                        tn.Conditions.Add(TriggerCondition.SwitchIs(made, false));
                        foreach (ushort c in Critters) tn.Actions.Add(TriggerAction.RemoveUnitAt(11, c, hall));
                        tn.Actions.Add(TriggerAction.Order((uint)p.Slot, COND_MEN, hall, CornerToLoc(actualCorner), 0));
                        triggers.Add(tn);
                    }
                    // T187: a worker, the hall's price and the stock Area Town script at the spot, once, at the first moment of
                    // the window that nothing stands in the hall's box: the town builds its own hall (TARx: build 1, Command
                    // Center). A hall made by trigger and the script run after it brought a second hall: the new town does not
                    // count the made one and builds its own beside it (T184's maps, all three ways; zerg too)
                    var tw = new ChkTrigger();
                    Common(tw, times[k]);
                    tw.Conditions.Add(TriggerCondition.SwitchIs(made, false));
                    EmptyAt(tw, hall);
                    tw.Actions.Add(TriggerAction.SetSwitch(made));
                    tw.Actions.Add(TriggerAction.CreateUnits((uint)p.Slot, worker, 1, hall));
                    tw.Actions.Add(TriggerAction.SetResources((uint)p.Slot, TownHallPrice(p.Race), 0, ModifierAdd));
                    tw.Actions.Add(TriggerAction.RunAiScriptAtLocation(AreaTownScript(p.Race), hall));
                    triggers.Add(tw);
                    // the hall stands (built, near its spot): its workers, once
                    var ts = new ChkTrigger();
                    ts.Conditions.Add(TriggerCondition.SwitchIs(made, true));
                    ts.Conditions.Add(TriggerCondition.SwitchIs(staffed, false));
                    ts.Conditions.Add(TriggerCondition.BringAtLeast((uint)p.Slot, hq, watch, 1));
                    ts.Conditions.Add(TriggerCondition.BringAtMost(humanSlot, COND_ANY_UNIT, watch, 0));
                    if (spec.TypeConfig.GgEnding != null) ts.Conditions.Add(TriggerCondition.SwitchIs(GgSwitch, false));
                    ts.Players[p.Slot] = 1;
                    ts.Actions.Add(TriggerAction.SetSwitch(staffed));
                    ts.Actions.Add(TriggerAction.CreateUnits((uint)p.Slot, worker, (byte)Math.Clamp(p.ExpandWorkers, 1, 12), hall));
                    triggers.Add(ts);
                }
                if (expandLoc > ExpandFirstLoc) doc.SetSectionData("MRGN", mrgn);
                if (spots.Count < times.Count)
                    Console.WriteLine($"  [확장] P{p.Slot + 1}: 확장 자리 {spots.Count}/{times.Count}곳 (지형 레이어가 없거나 자리가 모자람)");
            }

            // T179, T187: defense buildings at the computer's bases (natural, third, main), at their times, while the player
            // has nothing round that base (nothing appears in front of the player), its main stands and (natural, third) a
            // town hall stands there. T187: each only while the base has fewer of its kind than planned up to it, so what the
            // melee AI built itself counts. T184: made once, by one trigger, the first moment its spot is empty (critters
            // removed and the computer's units sent home three times in the window); a switch keeps a destroyed one from
            // coming back. Protoss: a pylon first in each place, the cannons round it. Bunkers get their marines, sent in
            // with the stock "Enter Closest Bunker". Zerg on an island map: spore colonies in front after the first sunken.
            if (p.Type == "Computer" && p.Slot != human.Slot && p.Defenses.Count > 0)
            {
                bool zerg = p.Race == "Zerg", protoss = p.Race == "Protoss";
                var (hq, _) = RaceTownUnits(p.Race);
                var bases = new List<(string Name, (int X, int Y) Pos, uint Hall, uint Watch)> { ("main", corners[actualCorner], 0, CornerToLoc(actualCorner)) };
                if (expansionBases.Count > 0) bases.Add(("natural", expansionBases[0].Pos, expansionBases[0].Watch, expansionBases[0].Watch));
                if (expansionBases.Count > 1) bases.Add(("third", expansionBases[1].Pos, expansionBases[1].Watch, expansionBases[1].Watch));
                var report = new List<string>();
                var named = new Dictionary<string, string> { ["main"] = "본진", ["natural"] = "앞마당", ["third"] = "두 번째 멀티" };
                // T187 review: each defense's empty-spot box (its footprint and 2 tiles round it, kept centred on the building at
                // the map's edge) holds no centre of another defense of this computer, nor on its edge, either way round: a
                // pylon in its cannon's box kept the cannon from ever coming
                var boxes = new List<(int X, int Y, int Hw, int Hh)>();
                (int Hw, int Hh) BoxOf(int cx, int cy, ushort uid)
                {
                    var (w, h) = DefenseFootprint(uid);
                    return (Math.Min(w * 16 + 64, Math.Min(cx, mapPxW - cx)), Math.Min(h * 16 + 64, Math.Min(cy, mapPxH - cy)));
                }
                bool Apart(int cx, int cy, ushort uid)
                {
                    var (hw, hh) = BoxOf(cx, cy, uid);
                    return boxes.All(o => (Math.Abs(cx - o.X) >= hw + BoxMarginPx || Math.Abs(cy - o.Y) >= hh + BoxMarginPx)
                                       && (Math.Abs(cx - o.X) >= o.Hw + BoxMarginPx || Math.Abs(cy - o.Y) >= o.Hh + BoxMarginPx));
                }
                // the bases first: their spots are taken before the main's (the locations run out at the main)
                foreach (var b in bases.OrderBy(b => b.Name == "main" ? 1 : 0))
                {
                    var list = p.Defenses.Where(d => d.Base == b.Name && d.UnitId != 0).OrderBy(d => d.AtSeconds).ToList();
                    if (list.Count == 0) continue;
                    var (front, mineral) = DefenseSpots(units, layers, b.Pos, humanPos, zerg, 24);
                    var used = new HashSet<(int, int)>();
                    var taken = new List<(int Tx, int Ty, int W, int H)>();
                    var pylonAt = new Dictionary<string, (int Tx, int Ty)>();
                    var nth = new Dictionary<ushort, int>();
                    int placed = 0, groundSeen = 0;
                    var way = layers?.WayTiles(b.Pos.X, b.Pos.Y, humanPos.X, humanPos.Y, 1, 0) ?? new HashSet<(int Tx, int Ty)>();
                    int htx = (b.Pos.X - 64) >> 5, hty = (b.Pos.Y - 48) >> 5;
                    (int X, int Y) Centre((int Tx, int Ty) tl, ushort uid) { var (w, h) = DefenseFootprint(uid); return w == 1 ? (tl.Tx * 32 + 48, tl.Ty * 32 + 32) : (tl.Tx * 32 + w * 16, tl.Ty * 32 + h * 16); }
                    static int Gap(int ax, int ay, int aw, int ah, int bx, int by, int bw, int bh) =>
                        Math.Max(Math.Max(bx - (ax + aw), ax - (bx + bw)), Math.Max(by - (ay + ah), ay - (by + bh))) + 1;
                    bool Clear((int Tx, int Ty) tl, ushort uid)
                    {
                        var (w, h) = DefenseFootprint(uid);
                        var (cx, cy) = Centre(tl, uid);
                        return taken.All(t => Gap(tl.Tx, tl.Ty, w, h, t.Tx, t.Ty, t.W, t.H) >= 2) && Apart(cx, cy, uid);
                    }
                    (int Tx, int Ty)? Take(List<(int Tx, int Ty)> pool, ushort uid)
                    {
                        foreach (var tl in pool)
                            if (!used.Contains(tl) && Clear(tl, uid)) return tl;
                        return null;
                    }
                    // T187: a cannon in its pylon's power (its middle within 6 tiles across and 4 up and down of the pylon's),
                    // its box clear of the pylon and the others (Apart), on buildable ground of the pylon's region, off the way out, 3 tiles off the
                    // town hall; nearest the pylon first
                    (int Tx, int Ty)? ByPylon((int Tx, int Ty) py)
                    {
                        if (layers == null) return null;
                        var pc = Centre(py, 156);
                        int pr = layers.RegionAt(pc.X, pc.Y);
                        var c = new List<((int Tx, int Ty) Tl, int Score)>();
                        for (int ty = py.Ty - 6; ty <= py.Ty + 6; ty++)
                            for (int tx = py.Tx - 8; tx <= py.Tx + 8; tx++)
                            {
                                var cc = Centre((tx, ty), 162);
                                if (Math.Abs(cc.X - pc.X) > 6 * 32 || Math.Abs(cc.Y - pc.Y) > 4 * 32) continue;
                                if (tx < 0 || ty < 0 || !layers.TerrainFits(tx, ty, 2, 2, townHall: false)) continue;
                                // on the pylon's ground, not on a cliff beside it that nothing walks to
                                if (pr != 0 && layers.RegionAt(cc.X, cc.Y) != pr) continue;
                                if (Gap(tx, ty, 2, 2, htx, hty, 4, 3) < 3) continue;
                                bool onWay = false;
                                for (int y = ty; y < ty + 2; y++) for (int x = tx; x < tx + 2; x++) onWay |= way.Contains((x, y));
                                if (onWay || !Clear((tx, ty), 162)) continue;
                                c.Add(((tx, ty), Math.Abs(cc.X - pc.X) + Math.Abs(cc.Y - pc.Y)));
                            }
                        return c.OrderBy(x => x.Score).ThenBy(x => x.Tl.Ty).ThenBy(x => x.Tl.Tx).Select(x => ((int Tx, int Ty)?)x.Tl).FirstOrDefault();
                    }
                    bool Emit(DefenseSpec d, (int Tx, int Ty) tl, int below)
                    {
                        if (expandLoc > 63 || baseSwitch > BaseSwitchLast) return false;
                        var (cx, cy) = Centre(tl, d.UnitId);
                        var (w, h) = DefenseFootprint(d.UnitId);
                        uint loc = expandLoc++;
                        // the footprint and 2 tiles round it (made units, critters), cut on both sides alike at the map's edge so
                        // its middle stays the building's (the game makes it at the location's middle)
                        var (hw, hh) = BoxOf(cx, cy, d.UnitId);
                        SetLoc((int)loc, (uint)(cx - hw), (uint)(cy - hh), (uint)(cx + hw), (uint)(cy + hh), $"Defense_{p.Slot}_{loc}");
                        used.Add(tl);
                        taken.Add((tl.Tx, tl.Ty, w, h));
                        boxes.Add((cx, cy, hw, hh));
                        void When(ChkTrigger t, uint after = 0, uint span = DefenseWindowSeconds)
                        {
                            t.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(d.AtSeconds + after));
                            t.Conditions.Add(TriggerCondition.ElapsedTimeAtMost(d.AtSeconds + after + span));
                            t.Conditions.Add(TriggerCondition.BringAtLeast((uint)p.Slot, COND_BUILDINGS, CornerToLoc(actualCorner), 1));
                            if (b.Hall != 0) t.Conditions.Add(TriggerCondition.BringAtLeast((uint)p.Slot, hq, b.Hall, 1));
                            t.Conditions.Add(TriggerCondition.BringAtMost(humanSlot, COND_ANY_UNIT, b.Watch, 0));
                            // T187: the base has fewer of this kind than planned up to this one (its own count made up)
                            if (below > 0) t.Conditions.Add(TriggerCondition.BringAtMost((uint)p.Slot, d.UnitId, b.Watch, (uint)(below - 1)));
                            if (spec.TypeConfig.GgEnding != null) t.Conditions.Add(TriggerCondition.SwitchIs(GgSwitch, false));
                            t.Players[p.Slot] = 1;
                        }
                        byte stood = baseSwitch++;
                        uint part = DefenseWindowSeconds / ClearTries;
                        for (int i = 0; i < ClearTries; i++)
                        {
                            var tn = new ChkTrigger();
                            When(tn, (uint)i * part, part);
                            tn.Conditions.Add(TriggerCondition.SwitchIs(stood, false));
                            tn.Conditions.Add(TriggerCondition.BringAtMost((uint)p.Slot, d.UnitId, loc, 0));
                            foreach (ushort c in Critters) tn.Actions.Add(TriggerAction.RemoveUnitAt(11, c, loc));
                            tn.Actions.Add(TriggerAction.Order((uint)p.Slot, COND_MEN, loc, CornerToLoc(actualCorner), 0));
                            triggers.Add(tn);
                        }
                        var tm = new ChkTrigger();
                        When(tm);
                        tm.Conditions.Add(TriggerCondition.SwitchIs(stood, false));
                        EmptyAt(tm, loc);
                        tm.Actions.Add(TriggerAction.CreateUnits((uint)p.Slot, d.UnitId, 1, loc));
                        triggers.Add(tm);
                        var ts = new ChkTrigger();
                        ts.Conditions.Add(TriggerCondition.BringAtLeast((uint)p.Slot, d.UnitId, loc, 1));
                        ts.Conditions.Add(TriggerCondition.SwitchIs(stood, false));
                        ts.Players[p.Slot] = 1;
                        ts.Actions.Add(TriggerAction.SetSwitch(stood));
                        if (d.Fill > 0)   // FillUnit 0 is the marine
                        {
                            ts.Actions.Add(TriggerAction.CreateUnits((uint)p.Slot, d.FillUnit, (byte)Math.Clamp(d.Fill, 1, 12), loc));
                            ts.Actions.Add(TriggerAction.RunAiScriptAtLocation(AiScriptEnterBunker, loc));
                        }
                        triggers.Add(ts);
                        return true;
                    }
                    bool full = false;
                    foreach (var d0 in list)
                    {
                        var d = d0;
                        if (d.Spot == "front" && d.UnitId == 146 && island && groundSeen++ > 0)
                            d = new DefenseSpec { AtSeconds = d0.AtSeconds, Base = d0.Base, Spot = d0.Spot, UnitId = 144 };
                        var pool = d.Spot == "mineral" ? mineral : front;
                        (int Tx, int Ty)? tl;
                        if (protoss && d.UnitId == 162)
                        {
                            // by the minerals a spot of the list in its power (off the mining paths), else one near it
                            (int Tx, int Ty)? CannonBy((int Tx, int Ty) py)
                            {
                                var pc = Centre(py, 156);
                                return (d.Spot == "mineral" ? pool.Where(t => !used.Contains(t) && Clear(t, 162)).Cast<(int Tx, int Ty)?>().FirstOrDefault(t => { var c = Centre(t!.Value, 162); return Math.Abs(c.X - pc.X) <= 6 * 32 && Math.Abs(c.Y - pc.Y) <= 4 * 32; }) : null) ?? ByPylon(py);
                            }
                            if (!pylonAt.TryGetValue(d.Spot, out var pyl))
                            {
                                // the first spot of the list where a cannon still fits beside the pylon (by the map's edge one may not)
                                (int Tx, int Ty)? pt = null;
                                foreach (var cand in pool)
                                {
                                    if (used.Contains(cand) || !Clear(cand, 156)) continue;
                                    var cc = Centre(cand, 156);
                                    var cb = BoxOf(cc.X, cc.Y, 156);
                                    used.Add(cand); taken.Add((cand.Tx, cand.Ty, 2, 2)); boxes.Add((cc.X, cc.Y, cb.Hw, cb.Hh));
                                    bool fits = CannonBy(cand) != null;
                                    used.Remove(cand); taken.RemoveAt(taken.Count - 1); boxes.RemoveAt(boxes.Count - 1);
                                    if (fits) { pt = cand; break; }
                                }
                                if (pt is not { } ptv) continue;
                                if (!Emit(new DefenseSpec { AtSeconds = d.AtSeconds, Base = d.Base, Spot = d.Spot, UnitId = 156 }, ptv, 0)) { full = true; break; }
                                pylonAt[d.Spot] = pyl = ptv;
                            }
                            tl = CannonBy(pyl);
                        }
                        else tl = Take(pool, d.UnitId) ?? (d.Spot == "front" && d.UnitId is 124 or 144 or 146 ? Take(mineral, d.UnitId) : null);
                        if (tl is not { } spot) continue;
                        int n = nth[d.UnitId] = nth.GetValueOrDefault(d.UnitId) + 1;
                        if (!Emit(d, spot, n)) { full = true; break; }
                        placed++;
                    }
                    report.Add($"{named[b.Name]} {placed}/{list.Count}{(full ? " (지역이 모자람)" : "")}");
                }
                foreach (var nm in new[] { "natural", "third" })
                    if (bases.All(b => b.Name != nm) && p.Defenses.Any(d => d.Base == nm))
                        report.Add($"{named[nm]} 0/{p.Defenses.Count(x => x.Base == nm)} (확장 자리 없음)");
                doc.SetSectionData("MRGN", mrgn);
                Console.WriteLine($"  [방어] P{p.Slot + 1}: {string.Join(", ", report)}");
            }

            uint homeLoc = CornerToLoc(actualCorner), humanLoc = CornerToLoc(assignedCorners.GetValueOrDefault(human.Slot, "SW"));
            // T158: units given at a game second at the computer's main (two Dropships at 8:00), as the bases: only while
            // its main stands, the player has nothing there (nothing appears in front of the player), before a gg
            if (p.Type == "Computer" && p.Slot != human.Slot)
                foreach (var g in p.Gifts.Where(g => g.AtSeconds > 0 && g.Count > 0))
                {
                    var tg = new ChkTrigger();
                    tg.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(g.AtSeconds));
                    tg.Conditions.Add(TriggerCondition.ElapsedTimeAtMost(g.AtSeconds + ExpandWindowSeconds));
                    tg.Conditions.Add(TriggerCondition.BringAtLeast((uint)p.Slot, COND_BUILDINGS, homeLoc, 1));
                    tg.Conditions.Add(TriggerCondition.BringAtMost(humanSlot, COND_ANY_UNIT, homeLoc, 0));
                    if (spec.TypeConfig.GgEnding != null) tg.Conditions.Add(TriggerCondition.SwitchIs(GgSwitch, false));
                    tg.Players[p.Slot] = 1;
                    tg.Actions.Add(TriggerAction.CreateUnits((uint)p.Slot, g.UnitId, (byte)Math.Clamp(g.Count, 1, 12), homeLoc));
                    triggers.Add(tg);
                    Console.WriteLine($"  [지원] P{p.Slot + 1}: {g.AtSeconds / 60}:{g.AtSeconds % 60:D2}에 유닛 {g.UnitId} {g.Count}기");
                }
            // T156: drops. Transports fly to a spot at the edge of the player's main where the player has nothing (chosen
            // when they leave), and each one that arrives brings its load there: the k-th trigger of a spot fires once k
            // transports are in, so one shot down brings nothing. The load attacks the player's start, with the escort
            // (the air wave of that time, which waits at the spot); the transports fly home once all are in, or when the
            // next drop leaves. A switch per drop and spot keeps a drop to the one spot it flew to.
            if (drops.Count > 0)
            {
                var land = new List<uint>();
                var watch = new List<uint>();
                foreach (var (sx, sy) in dropSpots)
                {
                    if (expandLoc + 1 > 63) break;   // location 64 is Anywhere
                    uint l = expandLoc++, wl = expandLoc++;
                    int n = land.Count + 1;
                    SetLoc((int)l, (uint)Math.Max(0, sx - DropLandPx), (uint)Math.Max(0, sy - DropLandPx),
                        (uint)Math.Min(mapPxW, sx + DropLandPx), (uint)Math.Min(mapPxH, sy + DropLandPx), $"Drop_{p.Slot}_{n}");
                    SetLoc((int)wl, (uint)Math.Max(0, sx - DropWatchPx), (uint)Math.Max(0, sy - DropWatchPx),
                        (uint)Math.Min(mapPxW, sx + DropWatchPx), (uint)Math.Min(mapPxH, sy + DropWatchPx), $"Drop_{p.Slot}_{n}_Area");
                    land.Add(l);
                    watch.Add(wl);
                }
                if (land.Count > 0) doc.SetSectionData("MRGN", mrgn);
                int made = 0, raids = 0;
                var dropWorker = RaceTownUnits(p.Race).Worker;
                foreach (var d in drops.OrderBy(d => d.AtSeconds))
                {
                    if (land.Count == 0 || dropSwitch + land.Count > 255) break;
                    // the player's natural only for the drops of the game's course
                    int spotsFor = d.Raid ? land.Count : Math.Min(land.Count, DropSpotCount);
                    if (dropSwitch + spotsFor > 255) break;
                    var sw = Enumerable.Range(0, land.Count).Select(i => i < spotsFor ? dropSwitch++ : (byte)0).ToList();
                    var escorts = d.OwnTransports ? new List<AirWaveSpec>() : p.IslandAirWaves.Where(w => w.AtSeconds == d.AtSeconds && w.Count > 0).ToList();
                    int count = Math.Clamp(d.Loads.Count, 1, 12);
                    // T187: a drop of the game's course tries the spots from the next one each time (the first free one is taken)
                    int shift = d.Raid ? raids++ : 0;
                    foreach (int j in Enumerable.Range(0, spotsFor).Select(i => (i + shift) % spotsFor))
                    {
                        var ts = new ChkTrigger();
                        ts.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(d.AtSeconds));
                        ts.Conditions.Add(TriggerCondition.ElapsedTimeAtMost(d.AtSeconds + ExpandWindowSeconds));
                        foreach (byte s in sw.Take(spotsFor)) ts.Conditions.Add(TriggerCondition.SwitchIs(s, false));
                        ts.Conditions.Add(TriggerCondition.BringAtMost(humanSlot, COND_ANY_UNIT, watch[j], 0));
                        if (d.OwnTransports)
                            ts.Conditions.Add(TriggerCondition.CommandAtLeast((uint)p.Slot, d.Transport, 1));
                        else
                        {
                            ts.Conditions.Add(TriggerCondition.BringAtLeast((uint)p.Slot, COND_BUILDINGS, homeLoc, 1));
                            ts.Conditions.Add(TriggerCondition.BringAtMost(humanSlot, COND_ANY_UNIT, homeLoc, 0));
                        }
                        if (d.Raid)
                        {
                            // T187: not past the most transports flying at once, nor once the computer is crushed
                            ts.Conditions.Add(TriggerCondition.CommandAtMost((uint)p.Slot, d.Transport, (uint)Math.Max(0, DropshipCap - count)));
                            ts.Conditions.Add(TriggerCondition.CommandAtLeast((uint)p.Slot, dropWorker, GgMaxWorkers + 1));
                        }
                        if (spec.TypeConfig.GgEnding != null) ts.Conditions.Add(TriggerCondition.SwitchIs(GgSwitch, false));
                        ts.Players[p.Slot] = 1;
                        ts.Actions.Add(TriggerAction.SetSwitch(sw[j]));
                        foreach (uint other in land) ts.Actions.Add(TriggerAction.Order((uint)p.Slot, d.Transport, other, homeLoc, 0));
                        if (d.OwnTransports)
                            ts.Actions.Add(TriggerAction.Order((uint)p.Slot, d.Transport, LocAnywhere, land[j], 0));
                        else
                        {
                            ts.Actions.Add(TriggerAction.CreateUnits((uint)p.Slot, d.Transport, (byte)count, homeLoc));
                            ts.Actions.Add(TriggerAction.Order((uint)p.Slot, d.Transport, homeLoc, land[j], 0));
                        }
                        foreach (var e in escorts)
                        {
                            ts.Actions.Add(TriggerAction.CreateUnits((uint)p.Slot, e.UnitId, (byte)Math.Clamp(e.Count, 1, 12), homeLoc));
                            ts.Actions.Add(TriggerAction.Order((uint)p.Slot, e.UnitId, homeLoc, land[j], 0));
                        }
                        triggers.Add(ts);

                        for (int k = 1; k <= count; k++)
                        {
                            var load = d.Loads[k - 1].Where(u => u.Count > 0).ToList();
                            var tl = new ChkTrigger();
                            tl.Conditions.Add(TriggerCondition.SwitchIs(sw[j], true));
                            tl.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(d.AtSeconds));
                            tl.Conditions.Add(TriggerCondition.ElapsedTimeAtMost(d.AtSeconds + ExpandWindowSeconds + DropFlightSeconds));
                            tl.Conditions.Add(TriggerCondition.BringAtLeast((uint)p.Slot, d.Transport, land[j], (uint)k));
                            if (spec.TypeConfig.GgEnding != null) tl.Conditions.Add(TriggerCondition.SwitchIs(GgSwitch, false));
                            tl.Players[p.Slot] = 1;
                            foreach (var u in load)
                                tl.Actions.Add(TriggerAction.CreateUnits((uint)p.Slot, u.UnitId, (byte)Math.Clamp(u.Count, 1, 12), land[j]));
                            foreach (ushort uid in load.Select(u => u.UnitId).Distinct())
                                tl.Actions.Add(TriggerAction.Order((uint)p.Slot, uid, land[j], humanLoc, 2));
                            if (k == 1)
                                foreach (ushort uid in escorts.Select(e => e.UnitId).Distinct())
                                    tl.Actions.Add(TriggerAction.Order((uint)p.Slot, uid, land[j], humanLoc, 2));
                            if (k == count) tl.Actions.Add(TriggerAction.Order((uint)p.Slot, d.Transport, land[j], homeLoc, 0));
                            triggers.Add(tl);
                        }
                    }
                    made++;
                }
                Console.WriteLine(land.Count == 0
                    ? $"  [드랍] P{p.Slot + 1}: 드랍 {drops.Count}번을 넣지 못함 (플레이어 본진에 내릴 자리를 찾지 못함)"
                    : $"  [드랍] P{p.Slot + 1}: 드랍 {made}번(게임 내내 {Math.Min(raids, made)}번), 내릴 자리 {land.Count}곳{(made < drops.Count ? $", 스위치가 모자라 {drops.Count - made}번 뺌" : "")}");
            }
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

        // T119: the patrols set off at the start (a patrol order goes back and forth on its own)
        foreach (var (po, pu, lf, lt) in patrolLocs)
        {
            var tp = new ChkTrigger();
            tp.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(1));
            tp.Players[humanSlot] = 1;
            tp.Actions.Add(TriggerAction.Order((uint)po, pu, lf, lt, OrderPatrol));
            triggers.Add(tp);
        }

        // Scripted waves (T052): at their time, created at their starting point and sent to attack the player's
        // start (or the ally's base it must protect).
        if (waveLocs.Count > 0)
        {
            uint playerLoc = CornerToLoc(assignedCorners.GetValueOrDefault(human.Slot, "SW"));
            uint allyLoc = spec.TypeConfig.AllyProtectSlot >= 0 ? CornerToLoc(assignedCorners.GetValueOrDefault(spec.TypeConfig.AllyProtectSlot, "SW")) : playerLoc;
            int sWave = strx.Add("\x06적 공세: \x04적 부대가 접근하고 있습니다!");
            foreach (var w in spec.TypeConfig.Waves)
            {
                uint from = waveLocs[Math.Clamp(w.Direction, 0, waveLocs.Count - 1)];
                uint to = w.Target == "ally" ? allyLoc : playerLoc;
                var tw = new ChkTrigger();
                tw.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast((uint)w.AtSec));
                tw.Players[humanSlot] = 1;
                tw.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                tw.Actions.Add(TriggerAction.DisplayText((uint)sWave));
                foreach (var g in w.Units.Where(g => g.Count > 0))
                    tw.Actions.Add(TriggerAction.CreateUnits((uint)w.Owner, g.UnitId, (byte)Math.Min(255, g.Count), from));
                foreach (var g in w.Units.Where(g => g.Count > 0))
                    tw.Actions.Add(TriggerAction.Order((uint)w.Owner, g.UnitId, from, to, 2));
                triggers.Add(tw);
            }
        }

        // Victory trigger based on MissionType!
        int sWinMsg = strx.Add($"\x07작전 성공: \x04{spec.Title} 완료!");
        // T192: every way to win goes through Won: the won switch first (no defeat after it), the timer stopped, the win's
        // own lines and wait, then the victory code five times with the gg's beep (none in a last mission), then Victory.
        int victoryCode = IsVictoryCode(spec.VictoryCode) ? spec.VictoryCode : 0;
        int[] sCodes = victoryCode > 0 ? Enumerable.Range(1, VictoryCodeTimes).Select(n => strx.Add(VictoryCodeText(victoryCode, n))).ToArray() : Array.Empty<int>();
        int sWavCode = victoryCode > 0 ? strx.Add(GgChatWav) : 0;
        var winTriggers = new HashSet<ChkTrigger>();
        bool countdown = spec.MissionType is "survival" or "timed_raid" or "ally_rescue_defense" && spec.TypeConfig.SurvivalSeconds > 0;
        void Won(ChkTrigger t, uint waitMs, bool fullWait = false)
        {
            if (t.Conditions.Count < 16) t.Conditions.Add(TriggerCondition.SwitchIs(WonSwitch, false));
            t.Actions.Insert(0, TriggerAction.SetSwitch(WonSwitch));
            if (countdown) t.Actions.Insert(1, TriggerAction.PauseTimer());   // the mission's countdown stops at the win
            if (victoryCode > 0)
            {
                t.Actions.Add(TriggerAction.Wait(fullWait ? waitMs : Math.Min(waitMs, VictoryCodeLeadMs)));
                for (int i = 0; i < VictoryCodeTimes; i++)
                {
                    t.Actions.Add(TriggerAction.PlayWav((uint)sWavCode));
                    t.Actions.Add(TriggerAction.DisplayText((uint)sCodes[i]));
                    t.Actions.Add(TriggerAction.Wait(VictoryCodeGapMs));
                }
            }
            else t.Actions.Add(TriggerAction.Wait(waitMs));
            t.Actions.Add(TriggerAction.Victory());
            winTriggers.Add(t);
            triggers.Add(t);
        }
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
                Won(twr, 3000);
                break;

            case "survival":
                // The rule table's waves (T052) take the place of the two fixed waves below.
                if (spec.TypeConfig.SurvivalSeconds >= 180 && spec.TypeConfig.Waves.Count == 0)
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
                Won(tws, 3000);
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
                Won(twAllyDestroy, 3000);

                // Victory Option B: Survive countdown timer while ally remains alive
                if (spec.TypeConfig.SurvivalSeconds > 0)
                {
                    var twAllyHold = new ChkTrigger();
                    twAllyHold.Conditions.Add(TriggerCondition.CountdownTimerAtMost(0));
                    twAllyHold.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(CountdownGraceSeconds));
                    twAllyHold.Players[humanSlot] = 1;
                    twAllyHold.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                    twAllyHold.Actions.Add(TriggerAction.DisplayText((uint)strx.Add($"\x07구원 성공: \x04{spec.TypeConfig.AllyProtectLabel ?? "동맹 세력"}이 안전하게 방어선을 안정화했습니다!")));
                    Won(twAllyHold, 3000);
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
                Won(twRaid, 3000);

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
                Won(twa, 3500);
                break;

            case "three_way_choice":
                foreach (var owner in spec.TypeConfig.VictoryDestroyOwners)
                {
                    var twc = new ChkTrigger();
                    twc.Conditions.Add(TriggerCondition.CommandAtMost((uint)owner, COND_BUILDINGS, 0));
                    twc.Players[humanSlot] = 1;
                    twc.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
                    twc.Actions.Add(TriggerAction.DisplayText((uint)sWinMsg));
                    Won(twc, 3000);
                }
                break;

            case "annihilation" when spec.TypeConfig.GgEnding is { } gg
                         && spec.Players.FirstOrDefault(p => p.Slot == gg.Slot && p.Type == "Computer") is { } loser:
                // T146: the loser types "gg" once it is crushed, or when its last building falls, and the player wins.
                // Crushed: it once had a base (the built switch), and now has hardly a worker or a fighting unit left.
                // Not at the start (4 workers, 1 building), not after an all-out attack (its workers stay), not when one
                // base of several falls (the others' workers). Its buildings elsewhere do not hold the victory back.
                {
                    var (_, ggWorker) = RaceTownUnits(loser.Race);
                    uint ls = (uint)loser.Slot;
                    var tb = new ChkTrigger();
                    tb.Conditions.Add(TriggerCondition.CommandAtLeast(ls, ggWorker, GgBuiltWorkers));
                    tb.Conditions.Add(TriggerCondition.CommandAtLeast(ls, COND_BUILDINGS, GgBuiltBuildings));
                    tb.Players[humanSlot] = 1;
                    tb.Actions.Add(TriggerAction.SetSwitch(GgBuiltSwitch));
                    triggers.Add(tb);

                    byte color = PlayerTextColors[Math.Clamp(loser.Color, 0, 7)];
                    int sChat = strx.Add($"{(char)color}{gg.ChatName}: {gg.Chat}");
                    int sAnnounce = strx.Add($"{gg.Announce}");
                    int sWavChat = strx.Add(GgChatWav);
                    // T158: the chat beep with the gg, then three seconds of nothing, the caster's line, time to read it,
                    // and the victory (no alarm sound: it does not suit the caster's line)
                    void Concede(ChkTrigger t)
                    {
                        t.Players[humanSlot] = 1;
                        t.Actions.Add(TriggerAction.SetSwitch(GgSwitch));
                        t.Actions.Add(TriggerAction.PlayWav((uint)sWavChat));
                        t.Actions.Add(TriggerAction.DisplayText((uint)sChat));
                        t.Actions.Add(TriggerAction.Wait(GgChatMs));
                        t.Actions.Add(TriggerAction.DisplayText((uint)sAnnounce));
                        Won(t, GgAnnounceMs, fullWait: true);
                    }
                    var tc = new ChkTrigger();
                    tc.Conditions.Add(TriggerCondition.SwitchIs(GgBuiltSwitch, true));
                    tc.Conditions.Add(TriggerCondition.SwitchIs(GgSwitch, false));
                    tc.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(GgEarliestSeconds));
                    tc.Conditions.Add(TriggerCondition.CommandAtMost(ls, ggWorker, GgMaxWorkers));
                    if (loser.Race == "Zerg")
                        foreach (var (uid, max) in GgZergArmy) tc.Conditions.Add(TriggerCondition.CommandAtMost(ls, uid, max));
                    else
                        tc.Conditions.Add(TriggerCondition.CommandAtMost(ls, COND_MEN, GgMaxMen));
                    Concede(tc);
                    var ta = new ChkTrigger();
                    ta.Conditions.Add(TriggerCondition.CommandAtMost(ls, COND_BUILDINGS, 0));
                    ta.Conditions.Add(TriggerCondition.SwitchIs(GgSwitch, false));
                    Concede(ta);

                    // T156: it also concedes once its main has fallen and it has too little to turn the game, before its
                    // last gas building goes: the bonus resources kept making workers and units, so the rule above came late.
                    // Each also needs the built switch and 5:00, so no gg in an early fight; all its buildings standing
                    // after an all-out attack, or one base of several lost, meets none of them.
                    uint home = CornerToLoc(assignedCorners.GetValueOrDefault(loser.Slot, "NE"));
                    void Broken(ChkTrigger t, uint men, uint zergTimes)
                    {
                        t.Conditions.Add(TriggerCondition.SwitchIs(GgBuiltSwitch, true));
                        t.Conditions.Add(TriggerCondition.SwitchIs(GgSwitch, false));
                        t.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(GgEarliestSeconds));
                        if (loser.Race == "Zerg")
                            foreach (var (uid, max) in GgZergFighters) t.Conditions.Add(TriggerCondition.CommandAtMost(ls, uid, max * zergTimes));
                        else
                            t.Conditions.Add(TriggerCondition.CommandAtMost(ls, COND_MEN, men));
                        Concede(t);
                    }
                    // no town hall anywhere (a lifted command center still counts)
                    var th = new ChkTrigger();
                    foreach (ushort hall in GgTownHalls(loser.Race)) th.Conditions.Add(TriggerCondition.CommandAtMost(ls, hall, 0));
                    Broken(th, GgNoHallMen, 2);
                    // the main fallen: no town hall at its start and hardly a building there (a gas building), whatever
                    // stands at its other bases
                    var tm = new ChkTrigger();
                    tm.Conditions.Add(TriggerCondition.BringAtMost(ls, COND_BUILDINGS, home, GgMainLeftBuildings));
                    foreach (ushort hall in GgTownHalls(loser.Race)) tm.Conditions.Add(TriggerCondition.BringAtMost(ls, hall, home, 0));
                    Broken(tm, GgMainFallenMen, 2);
                    // nothing left to make an army with (zerg makes its army at its town halls: the first rule)
                    if (loser.Race != "Zerg")
                    {
                        var tp = new ChkTrigger();
                        foreach (ushort prod in GgProduction(loser.Race)) tp.Conditions.Add(TriggerCondition.CommandAtMost(ls, prod, 0));
                        Broken(tp, GgNoHallMen, 1);
                    }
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
                Won(tw, 3000);
                break;
        }

        // Defeat trigger
        var td = new ChkTrigger();
        td.Conditions.Add(TriggerCondition.CommandAtMost(humanSlot, spec.MissionType == "commando" ? COND_ANY_UNIT : COND_BUILDINGS, 0));
        if (spec.TypeConfig.GgEnding != null) td.Conditions.Add(TriggerCondition.SwitchIs(GgSwitch, false));   // T146: no defeat after gg
        td.Players[humanSlot] = 1;
        td.Actions.Add(TriggerAction.DisplayText((uint)strx.Add("\x06작전 실패: \x04아군 세력이 전멸했습니다.")));
        td.Actions.Add(TriggerAction.Wait(2000));
        td.Actions.Add(TriggerAction.Defeat());
        triggers.Add(td);

        // T192: once won, nothing else runs: no defeat or time-out, no wave, drop, base or warning over the code (a trigger
        // already holding 16 conditions only makes a building, and only while its spot is empty). The opening triggers
        // (Always only) run at the start, before any win, and keep their one condition.
        foreach (var t in triggers)
            if (!winTriggers.Contains(t) && t.Conditions.Count < 16 && !t.Conditions.All(c => c.ConditionType == 22))
                t.Conditions.Add(TriggerCondition.SwitchIs(WonSwitch, false));

        // T184: a test map's clock. StarCraft has no count-up timer: the countdown timer (top of the screen, m:ss) is paused
        // (Pause Timer) and set to the game second by a trigger that fires once for every second second (triggers run about
        // every two game seconds; one per second made a 7 MB file), so it shows the time the triggers count (Elapsed Time)
        // in steps of two. It changes nothing in
        // the game (no condition reads the countdown in these maps). The player's triggers.
        if (spec.TestClockMinutes > 0 && spec.Players.FirstOrDefault(p => p.Type == "Human") is { } clockOwner)
        {
            for (uint sec = 2; sec <= (uint)spec.TestClockMinutes * 60; sec += 2)
            {
                var tc = new ChkTrigger();
                tc.Conditions.Add(TriggerCondition.ElapsedTimeAtLeast(sec));
                if (sec == 2) tc.Actions.Add(TriggerAction.PauseTimer());
                tc.Actions.Add(TriggerAction.SetCountdownTimer(sec));
                tc.Players[clockOwner.Slot] = 1;
                triggers.Add(tc);
            }
            Console.WriteLine($"  [시계] 시험 맵: 화면 위 타이머에 경과 시간 ({spec.TestClockMinutes}분까지)");
        }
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
