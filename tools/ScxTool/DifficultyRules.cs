using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json.Nodes;

namespace ScxTool;

/// <summary>
/// The enemy forces rule table (T052, from T051's analysis of the official campaigns):
/// scenarios/mission_difficulty_profiles.json. A plan is worked out in the file's order (howToRead.order):
/// tier → mission role → mission type (scales, deltas, overrides) → map size → rounding, then numbers are picked
/// inside the resulting ranges. Without the file the generator keeps its old fixed bases.
/// </summary>
public static class DifficultyRules
{
    public const string FileName = "mission_difficulty_profiles.json";

    public sealed class Range
    {
        public double Min { get; set; }
        public double Max { get; set; }
        public Range() { }
        public Range(double min, double max) { Min = min; Max = max; }
        public Range Times(double f) => new(Min * f, Max * f);
        public Range Plus(Range d) => new(Min + d.Min, Max + d.Max);
        public (int Min, int Max) Rounded => ((int)Math.Round(Min, MidpointRounding.AwayFromZero), (int)Math.Round(Math.Max(Min, Max), MidpointRounding.AwayFromZero));
        public int Pick(Random rng) { var (lo, hi) = Rounded; return hi <= lo ? lo : rng.Next(lo, hi + 1); }
        public override string ToString() { var (lo, hi) = Rounded; return lo == hi ? $"{lo}" : $"{lo}-{hi}"; }
    }

    public sealed class WavePlan
    {
        public bool Enabled { get; set; }
        public int FirstAtSec { get; set; }
        public int IntervalSec { get; set; }
        public int Size { get; set; }
        public int Directions { get; set; }
        public string Target { get; set; } = "player";
        public double FinalSurge { get; set; } = 1.0;
    }

    public sealed class PlayerPlan
    {
        public string Start { get; set; } = "base";
        public int Workers { get; set; }
        public int Army { get; set; }
        public int Defense { get; set; }
        public Range WorkersRange { get; set; } = new();
        public Range ArmyRange { get; set; } = new();
        public Range DefenseRange { get; set; } = new();
    }

    /// <summary>One mission's enemy (all enemy computers together), its waves and the player's start.</summary>
    public sealed class Plan
    {
        public int Tier { get; set; }
        public string Role { get; set; } = "normal";
        public string MissionType { get; set; } = "annihilation";
        public string Layout { get; set; } = "spread_bases";
        public double MapScale { get; set; } = 1.0;
        public Range Bases { get; set; } = new();
        public Range Outposts { get; set; } = new();
        public Range Buildings { get; set; } = new();
        public Range Defense { get; set; } = new();
        public Range DefenseClusters { get; set; } = new();
        public Range Army { get; set; } = new();
        public Range Squads { get; set; } = new();
        public Range WorkersPerBase { get; set; } = new();
        public Range EscortSquad { get; set; } = new(0, 0);
        public double GuardedShare { get; set; }
        public double T1 { get; set; } = 1;
        public double T2 { get; set; }
        public double T3 { get; set; }
        public int UpgradeLevel { get; set; }
        /// <summary>
        /// T119: the enemy's air units at most this share of its army, no air squad above AirSquadMax, and no more
        /// than StrongAirMax battlecruisers, carriers and guardians: an early mission has none (the player has
        /// nothing to shoot them down with yet). From the tier's enemy.airShareMax, airSquadMax and strongAirMax,
        /// else <see cref="AirDefaults"/>.
        /// </summary>
        public double AirShareMax { get; set; }
        public int AirSquadMax { get; set; }
        public int StrongAirMax { get; set; }
        public int DefenseRings { get; set; } = 1;
        public int EnemyFactions { get; set; }
        public double[] FactionSplit { get; set; } = { 0.6, 0.4 };
        public WavePlan Waves { get; set; } = new();
        public PlayerPlan Player { get; set; } = new();
        // placement rules
        public int SafeRadiusTiles { get; set; } = 24;
        public int FarRadiusTiles { get; set; } = 48;
        public double FarShareMin { get; set; } = 0.8;
        public Range SquadSize { get; set; } = new(3, 6);
        public int SquadLargestMax { get; set; } = 14;
        public Range ClusterSize { get; set; } = new(2, 4);
        /// <summary>
        /// T180 (enemy.baseDefense): the defense buildings every enemy main base keeps by its town hall (toward its way
        /// out and behind its mineral line) and at its natural (the base of its own nearest the main), out of the
        /// "defense" total; terran siege tanks (sieged, by the main's front) and the marines of each bunker there, out of
        /// the army. Not scaled: a side's total caps them.
        /// </summary>
        public Range BaseMain { get; set; } = new(0, 0);
        public Range BaseNatural { get; set; } = new(0, 0);
        public Range BaseTanks { get; set; } = new(0, 0);
        public int BunkerMarines { get; set; }
        public int GuardRadiusTiles { get; set; } = 8;
        public Range DensityTowardTarget { get; set; } = new(1, 1);
    }

    /// <summary>T119: air limits by tier when the table does not give them: none at tier 1, a few light ones at 2, strong ones from 3.</summary>
    public static (double Share, int Squad, int Strong) AirDefaults(int tier) => tier switch
    {
        <= 1 => (0.0, 0, 0),
        2 => (0.1, 2, 0),
        3 => (0.2, 3, 2),
        _ => (0.3, 4, 4)
    };

    private static readonly ConcurrentDictionary<string, (DateTime Time, long Length, JsonObject? Root)> Cache = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// The rule table: the workspace's scenarios folder, else the nearest one above the current folder or this
    /// program (the pool check and the tools run from the repository). Null when there is none.
    /// </summary>
    public static string? Locate(string? workspaceRoot = null)
    {
        var tries = new List<string>();
        if (!string.IsNullOrWhiteSpace(workspaceRoot)) tries.Add(Path.Combine(workspaceRoot, "scenarios", FileName));
        foreach (var start in new[] { Directory.GetCurrentDirectory(), AppContext.BaseDirectory })
            for (var d = new DirectoryInfo(start); d != null; d = d.Parent)
                tries.Add(Path.Combine(d.FullName, "scenarios", FileName));
        return tries.FirstOrDefault(File.Exists);
    }

    public static JsonObject? Load(string? workspaceRoot = null)
    {
        string? path = Locate(workspaceRoot);
        if (path == null) return null;
        var info = new FileInfo(path);
        string key = info.FullName;
        if (Cache.TryGetValue(key, out var hit) && hit.Time == info.LastWriteTimeUtc && hit.Length == info.Length) return hit.Root;
        JsonObject? root = null;
        try { root = JsonNode.Parse(File.ReadAllText(path, Encoding.UTF8))?.AsObject(); }
        catch (Exception ex) { Console.WriteLine($"[난이도 규칙] {path}을(를) 읽지 못해 기본 배치를 씁니다: {ex.Message}"); }
        Cache[key] = (info.LastWriteTimeUtc, info.Length, root);
        return root;
    }

    private static Range? R(JsonNode? n)
    {
        if (n is JsonArray a && a.Count == 2) return new Range(a[0]!.GetValue<double>(), a[1]!.GetValue<double>());
        if (n is JsonValue v && v.TryGetValue<double>(out double d)) return new Range(d, d);
        return null;
    }
    private static double D(JsonNode? n, double fallback) => n is JsonValue v && v.TryGetValue<double>(out double d) ? d : fallback;

    /// <summary>The tier the generator's difficulty gives (1-4), the offer's mission role and type, the map's tiles.</summary>
    public static Plan? Resolve(JsonObject? root, int tier, string? role, string missionType, int mapTiles, Random rng)
    {
        if (root?["tiers"] is not JsonObject tiers) return null;
        role = string.IsNullOrWhiteSpace(role) ? "normal" : role.Trim();
        var roleDef = root["roles"]?[role] as JsonObject;
        int t = Math.Clamp((int)D(roleDef?["tier"], tier), 1, 4);
        if (role == "climax") t = 4;
        if (tiers[t.ToString()] is not JsonObject tierDef) return null;
        var e = tierDef["enemy"] as JsonObject ?? new JsonObject();
        var plan = new Plan { Tier = t, Role = role, MissionType = missionType };

        plan.Bases = R(e["bases"]) ?? new(1, 1);
        plan.Outposts = R(e["outposts"]) ?? new(0, 0);
        plan.Buildings = R(e["buildings"]) ?? new(8, 12);
        plan.Defense = R(e["defense"]) ?? new(2, 3);
        plan.DefenseClusters = R(e["defenseClusters"]) ?? new(1, 1);
        if (e["baseDefense"] is JsonObject bd)
        {
            plan.BaseMain = R(bd["main"]) ?? new(0, 0);
            plan.BaseNatural = R(bd["natural"]) ?? new(0, 0);
            plan.BaseTanks = R(bd["tanks"]) ?? new(0, 0);
            plan.BunkerMarines = (int)D(bd["bunkerMarines"], 0);
        }
        plan.Army = R(e["army"]) ?? new(10, 16);
        plan.Squads = R(e["squads"]) ?? new(3, 4);
        plan.GuardedShare = D(e["guardedShare"], 0.3);
        plan.WorkersPerBase = R(e["workersPerBase"]) ?? new(4, 5);
        plan.T1 = D(e["techMix"]?["t1"], 1); plan.T2 = D(e["techMix"]?["t2"], 0); plan.T3 = D(e["techMix"]?["t3"], 0);
        plan.UpgradeLevel = (int)D(e["upgradeLevel"], 0);
        var air = AirDefaults(t);
        plan.AirShareMax = D(e["airShareMax"], air.Share);
        plan.AirSquadMax = (int)D(e["airSquadMax"], air.Squad);
        plan.StrongAirMax = (int)D(e["strongAirMax"], air.Strong);

        var p = tierDef["player"] as JsonObject ?? new JsonObject();
        plan.Player.Start = p["start"]?.GetValue<string>() ?? "base";
        plan.Player.WorkersRange = R(p["workers"]) ?? new(6, 6);
        plan.Player.ArmyRange = R(p["army"]) ?? new(4, 6);
        plan.Player.DefenseRange = R(p["defense"]) ?? new(0, 0);

        // Tier 1 has no waves; a mission type that has them borrows tier 2's timing and size.
        var w = tierDef["waves"] as JsonObject ?? new JsonObject();
        var w2 = tiers["2"]?["waves"] as JsonObject ?? w;
        bool tierWaves = w["enabled"]?.GetValue<bool>() ?? false;
        var waveSrc = tierWaves ? w : w2;
        double first = D(waveSrc["firstAtSec"], 480);
        var interval = R(waveSrc["intervalSec"]) ?? new(210, 270);
        var size = R(waveSrc["size"]) ?? new(4, 6);
        var dirs = R(waveSrc["directions"]) ?? new(1, 1);

        // placement
        var pl = root["placement"] as JsonObject ?? new JsonObject();
        plan.SafeRadiusTiles = (int)D(pl["safeRadiusTiles"], 24);
        plan.FarRadiusTiles = (int)D(pl["farRadiusTiles"], 48);
        plan.FarShareMin = D(pl["farShareMin"], 0.8);
        plan.SquadSize = R(pl["squadSize"]) ?? new(3, 6);
        plan.SquadLargestMax = (int)D(pl["squadLargestMax"], 14);
        plan.ClusterSize = R(pl["defenseClusterSize"]) ?? new(2, 4);
        plan.GuardRadiusTiles = (int)D(pl["guardedSquadRadiusTiles"], 8);
        if (pl["factionSplit"] is JsonArray fs && fs.Count == 2) plan.FactionSplit = new[] { fs[0]!.GetValue<double>(), fs[1]!.GetValue<double>() };

        // 2. role: scale the enemy, override outposts and the number of enemy factions
        if (roleDef != null)
        {
            double s = D(roleDef["enemyScale"], 1.0);
            plan.Buildings = plan.Buildings.Times(s); plan.Defense = plan.Defense.Times(s);
            plan.Army = plan.Army.Times(s); plan.Squads = plan.Squads.Times(s);
            if (R(roleDef["outposts"]) is { } ro) plan.Outposts = ro;
            plan.EnemyFactions = (int)D(roleDef["enemyFactions"], 0);
        }

        // 3. mission type
        var m = root["missionTypes"]?[missionType] as JsonObject ?? new JsonObject();
        plan.Layout = m["layout"]?.GetValue<string>() ?? "spread_bases";
        plan.Buildings = plan.Buildings.Times(D(m["buildingsScale"], 1));
        plan.Defense = plan.Defense.Times(D(m["defenseScale"], 1));
        plan.Army = plan.Army.Times(D(m["armyScale"], 1));
        plan.Squads = plan.Squads.Times(D(m["squadsScale"], 1));
        if (R(m["bases"]) is { } mb) plan.Bases = mb;
        if (R(m["outposts"]) is { } mo) plan.Outposts = mo;
        if (R(m["outpostsDelta"]) is { } od) plan.Outposts = plan.Outposts.Plus(od);
        if (m["outpostsMax"] != null) { double mx = D(m["outpostsMax"], 9); plan.Outposts = new(Math.Min(plan.Outposts.Min, mx), Math.Min(plan.Outposts.Max, mx)); }
        if (R(m["buildings"]) is { } mbl) plan.Buildings = mbl;
        if (R(m["defense"]) is { } mdf) plan.Defense = mdf;
        if (m["guardedShare"] != null) plan.GuardedShare = D(m["guardedShare"], plan.GuardedShare);
        if (m["defenseRings"] != null) plan.DefenseRings = (int)D(m["defenseRings"], 1);
        if (R(m["escortSquad"]) is { } es) plan.EscortSquad = es;
        if (R(m["densityTowardTarget"]) is { } dt) plan.DensityTowardTarget = dt;
        if (m["enemyFactions"] != null) plan.EnemyFactions = (int)D(m["enemyFactions"], 0);
        if (m["factionSplit"] is JsonArray mfs && mfs.Count == 2) plan.FactionSplit = new[] { mfs[0]!.GetValue<double>(), mfs[1]!.GetValue<double>() };
        if (m["techMixDelta"] is JsonObject tmd)
        {
            plan.T1 = Math.Max(0, plan.T1 + D(tmd["t1"], 0)); plan.T2 = Math.Max(0, plan.T2 + D(tmd["t2"], 0)); plan.T3 = Math.Max(0, plan.T3 + D(tmd["t3"], 0));
            double sum = plan.T1 + plan.T2 + plan.T3;
            if (sum > 0) { plan.T1 /= sum; plan.T2 /= sum; plan.T3 /= sum; }
        }

        // waves: tier values, then the type's switch, scales and caps
        var mw = m["waves"] as JsonObject;
        bool enabled = tierWaves;
        if (mw?["enabled"] is JsonValue ev)
        {
            if (ev.TryGetValue<bool>(out bool b)) enabled = b;
            else if (ev.TryGetValue<string>(out string? cond) && cond != null && cond.StartsWith("tier>=", StringComparison.Ordinal))
                enabled = int.TryParse(cond[6..], out int minTier) && t >= minTier;
        }
        size = size.Times(D(mw?["sizeScale"], 1));
        interval = interval.Times(D(mw?["intervalScale"], 1));
        if (mw?["firstAtSecMax"] != null) first = Math.Min(first, D(mw["firstAtSecMax"], first));
        if (m["pressureDirectionsByTier"]?[t.ToString()] is JsonNode pdt) dirs = new Range(D(pdt, 1), D(pdt, 1));
        plan.Waves = new WavePlan
        {
            Enabled = enabled,
            FirstAtSec = (int)first,
            IntervalSec = Math.Max(60, interval.Pick(rng)),
            Size = Math.Max(1, size.Pick(rng)),
            Directions = Math.Max(1, dirs.Pick(rng)),
            Target = mw?["target"]?.GetValue<string>() ?? "player",
            FinalSurge = D(mw?["finalMinutesSurge"], 1.0)
        };

        // the player's start
        if (m["player"] is JsonObject mp)
        {
            if (mp["start"] != null) plan.Player.Start = mp["start"]!.GetValue<string>();
            plan.Player.ArmyRange = plan.Player.ArmyRange.Times(D(mp["armyScale"], 1));
            if (R(mp["workersDelta"]) is { } wd) plan.Player.WorkersRange = plan.Player.WorkersRange.Plus(wd);
            if (R(mp["defense"]) is { } pdf) plan.Player.DefenseRange = pdf;
            if (R(mp["defenseDelta"]) is { } dd) plan.Player.DefenseRange = plan.Player.DefenseRange.Plus(dd);
        }

        // 4. map size
        var ms = root["mapScale"] as JsonObject;
        double reference = D(ms?["referenceTiles"], 16384);
        plan.MapScale = Math.Clamp(mapTiles / reference, D(ms?["min"], 0.75), D(ms?["max"], 1.5));
        plan.Buildings = plan.Buildings.Times(plan.MapScale);
        plan.Defense = plan.Defense.Times(plan.MapScale);
        plan.Army = plan.Army.Times(plan.MapScale);
        plan.Squads = plan.Squads.Times(plan.MapScale);

        plan.Player.Workers = plan.Player.WorkersRange.Pick(rng);
        plan.Player.Army = plan.Player.ArmyRange.Pick(rng);
        plan.Player.Defense = plan.Player.DefenseRange.Pick(rng);
        return plan;
    }

    /// <summary>
    /// T122: the mission's opponent composition (T121) on a resolved plan, by opponentMix.strength (T120): the enemy's
    /// buildings, defense, army and squads times enemyScale, its factionSplit between the enemy sides, the player's
    /// army times playerArmyScale and the first wave later by firstWaveDelayMinutes (2:1 coalition). Uses no random
    /// draws, so the briefing's plan and the battle's stay the same. Nothing for an empty or unknown composition.
    /// </summary>
    public static void ApplyComposition(JsonObject? root, Plan plan, string? composition)
    {
        if (string.IsNullOrWhiteSpace(composition)) return;
        if (root?["opponentMix"]?["strength"]?[composition.Trim()] is not JsonObject st) return;
        double s = D(st["enemyScale"], 1.0);
        if (Math.Abs(s - 1.0) > 1e-9)
        {
            plan.Buildings = plan.Buildings.Times(s); plan.Defense = plan.Defense.Times(s);
            plan.Army = plan.Army.Times(s); plan.Squads = plan.Squads.Times(s);
        }
        if (st["factionSplit"] is JsonArray fs && fs.Count == 2) plan.FactionSplit = new[] { fs[0]!.GetValue<double>(), fs[1]!.GetValue<double>() };
        double ps = D(st["playerArmyScale"], 1.0);
        if (Math.Abs(ps - 1.0) > 1e-9)
        {
            plan.Player.ArmyRange = plan.Player.ArmyRange.Times(ps);
            plan.Player.Army = (int)Math.Round(plan.Player.Army * ps, MidpointRounding.AwayFromZero);
        }
        plan.Waves.FirstAtSec += (int)Math.Round(D(st["firstWaveDelayMinutes"], 0) * 60);
    }

    /// <summary>
    /// The safe radius on a map (tiles): the rule's, or a fifth of the map's short side when that is smaller, at least 16
    /// (placement.safeRadiusNote).
    /// </summary>
    public static int SafeTiles(int ruleSafe, int shortSideTiles) => Math.Max(16, Math.Min(ruleSafe, (int)(shortSideTiles * 0.2)));

    /// <summary>
    /// The far radius on a map (tiles): the rule's 48 is for a 128-tile map; a smaller map has it in step
    /// (3/8 of the short side), and it stays at least 8 tiles past the safe radius.
    /// </summary>
    public static int FarTiles(int ruleFar, int ruleSafe, int shortSideTiles) =>
        Math.Max(SafeTiles(ruleSafe, shortSideTiles) + 8, Math.Min(ruleFar, (int)Math.Round(shortSideTiles * 0.375)));

    /// <summary>
    /// The far radius for a mission whose enemy main base stands this far from the player (tiles): on a map with
    /// the starts close together that base cannot be 48 tiles away, and its buildings spread about 12 tiles around
    /// its HQ, so the radius is at most 65% of that distance (never inside the safe radius plus 8).
    /// </summary>
    public static int FarTilesFor(int ruleFar, int ruleSafe, int shortSideTiles, double enemyStartTiles) =>
        enemyStartTiles <= 0 ? FarTiles(ruleFar, ruleSafe, shortSideTiles)
            : Math.Max(SafeTiles(ruleSafe, shortSideTiles) + 8, Math.Min(FarTiles(ruleFar, ruleSafe, shortSideTiles), (int)(enemyStartTiles * 0.65)));

    public static int[] TechUnits(JsonObject? root, string race, string tier) =>
        (root?["techTiers"]?[race]?[tier] as JsonArray)?.Select(x => x!.GetValue<int>()).ToArray() ?? Array.Empty<int>();

    public static int[] DefenseUnits(JsonObject? root, string race) =>
        (root?["defenseUnits"]?[race] as JsonArray)?.Select(x => x!.GetValue<int>()).ToArray() ?? Array.Empty<int>();
}
