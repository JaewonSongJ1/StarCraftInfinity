using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;

namespace ScxTool;

/// <summary>
/// What an enemy computer starts with and where it goes (T052), from a DifficultyRules plan. The compiler makes a
/// Deployment per enemy slot (only counts, unit types and kinds of places); the builder finds the places on the
/// map (main base, outposts at free expansions, defense clusters at the entrance, chokes, mineral line and
/// outposts, squads beside the clusters or out in the field) with the T029 terrain grid.
/// Counting: "buildings" are the non-defense structures (bases, outposts, production, tech, supply, pylons and
/// creep colonies that power or feed the clusters); "defense" are bunkers, turrets, sunken and spore colonies,
/// photon cannons; "army" are the combat units (no workers, overlords or heroes).
/// </summary>
public static class EnemyForces
{
    public sealed class Group
    {
        public ushort UnitId { get; set; }
        public int Count { get; set; }
    }

    public sealed class Outpost
    {
        public ushort Hq { get; set; }
        public List<ushort> Buildings { get; set; } = new();
        /// <summary>A second main base (rule "bases" above one): more buildings and its own workers.</summary>
        public bool Major { get; set; }
        public int Workers { get; set; }
    }

    public sealed class DefenseCluster
    {
        /// <summary>main_entrance | mineral_line | choke | outpost | target</summary>
        public string Site { get; set; } = "main_entrance";
        public int OutpostIndex { get; set; } = -1;
        public List<Group> Units { get; set; } = new();
        /// <summary>A pylon that powers protoss cannons (0 for the other races).</summary>
        public ushort Seed { get; set; }
    }

    public sealed class Squad
    {
        /// <summary>guard (beside defense cluster Index) | field (a choke or free expansion) | outpost (Index) | escort | route (commando, RouteAt 0..1 toward the target)</summary>
        public string Site { get; set; } = "guard";
        public int Index { get; set; } = -1;
        public double RouteAt { get; set; }
        public List<Group> Units { get; set; } = new();
        public int Size => Units.Sum(u => u.Count);
    }

    public sealed class Deployment
    {
        public string Layout { get; set; } = "spread_bases";
        public int Tier { get; set; }
        public bool MainBase { get; set; } = true;
        public ushort Hq { get; set; }
        public ushort Worker { get; set; }
        public int Workers { get; set; }
        public List<ushort> MainBuildings { get; set; } = new();
        public List<Outpost> Outposts { get; set; } = new();
        public List<DefenseCluster> DefenseClusters { get; set; } = new();
        public List<Squad> Squads { get; set; } = new();
        /// <summary>Assassination: the target hero, deep in the farthest base. Commando: the target buildings' type.</summary>
        public ushort TargetUnit { get; set; }
        public int TargetBuildings { get; set; }
        public int SafeRadiusTiles { get; set; } = 24;
        public int FarRadiusTiles { get; set; } = 48;
        /// <summary>placement.farShareMin: the share of the enemy that stands beyond the far radius (T109: the commando gauntlet keeps it).</summary>
        public double FarShareMin { get; set; } = 0.8;
        /// <summary>Units the builder found no spot for (counted while it places them).</summary>
        public int LeftOut { get; set; }
        /// <summary>Squads the builder found no spot for apart from the others and set down where it could.</summary>
        public int Crowded { get; set; }
        /// <summary>Squads of a base beyond the far radius that found no room there and stand nearer the player.</summary>
        public int FarLost { get; set; }
        public int GuardRadiusTiles { get; set; } = 8;
        /// <summary>No squad above this many (placement.squadLargestMax): the builder leaves out what would make one bigger.</summary>
        public int SquadMax { get; set; }
        /// <summary>Commando, protoss, with no cannon cluster's pylon to share: a pylon first, so its target buildings have power.</summary>
        public bool TargetPylon { get; set; }
        /// <summary>Pylons the builder put down for buildings that had no powered spot (each takes a main building's place).</summary>
        public int ExtraPylons { get; set; }
        /// <summary>T059, with terrain layers: defense clusters placed, those whose middle stands within 8 tiles of a choke on the way from the player to the main base, and field squads put by such a choke.</summary>
        public int Clusters { get; set; }
        public int ChokeClusters { get; set; }
        public int AmbushAtChoke { get; set; }
        /// <summary>T059: clusters meant for an entrance or a choke, and those given a choke on the way.</summary>
        public int ChokeWanted { get; set; }
        public int ChokeSites { get; set; }

        public int BuildingCount => (MainBase ? 1 : 0) + MainBuildings.Count + Outposts.Sum(o => 1 + o.Buildings.Count)
                                    + DefenseClusters.Count(c => c.Seed != 0) + TargetBuildings + (TargetPylon ? 1 : 0);
        public int DefenseCount => DefenseClusters.Sum(c => c.Units.Sum(u => u.Count));
        public int ArmyCount => Squads.Sum(s => s.Size);
    }

    public sealed class Wave
    {
        public int AtSec { get; set; }
        public int Owner { get; set; } = 1;
        public List<Group> Units { get; set; } = new();
        /// <summary>Which of the mission's wave directions it comes from (0-based).</summary>
        public int Direction { get; set; }
        public int Directions { get; set; } = 1;
        /// <summary>player | ally</summary>
        public string Target { get; set; } = "player";
    }

    // ---- race tables ----
    public static ushort HqOf(string race, int tier) => race switch
    {
        "Terran" => 106,
        "Protoss" => 154,
        _ => tier >= 4 ? (ushort)133 : tier >= 3 ? (ushort)132 : (ushort)131
    };
    public static ushort WorkerOf(string race) => race switch { "Terran" => 7, "Protoss" => 64, _ => 41 };
    public const ushort Pylon = 156;

    /// <summary>Main-base buildings in the order they are added (production and supply first, tech later).</summary>
    private static readonly Dictionary<string, ushort[]> BaseBuildings = new()
    {
        ["Terran"] = new ushort[] { 111, 109, 109, 113, 122, 112, 109, 111, 114, 123, 109, 116, 111, 113, 109, 114, 122, 109, 111, 123 },
        ["Zerg"] = new ushort[] { 142, 135, 139, 141, 131, 138, 139, 143, 140, 131, 136, 143, 139, 131, 143, 141, 143, 131, 143, 139 },
        ["Protoss"] = new ushort[] { Pylon, 160, 164, Pylon, 160, 166, Pylon, 163, 155, Pylon, 167, 159, Pylon, 165, 160, Pylon, 171, 169, Pylon, 170 }
    };
    private static ushort OutpostProduction(string race) => race switch { "Terran" => 111, "Protoss" => 160, _ => 139 };
    private static ushort CommandoTarget(string race) => race switch { "Terran" => 116, "Protoss" => 155, _ => 135 };
    private static readonly HashSet<ushort> DefenseIds = new() { 124, 125, 144, 146, 162 };
    public static bool IsDefense(ushort uid) => DefenseIds.Contains(uid);

    private static int[] Split(int total, double[] shares)
    {
        var parts = shares.Select(s => (int)Math.Floor(total * s)).ToArray();
        int left = total - parts.Sum();
        for (int i = 0; left > 0; i = (i + 1) % parts.Length, left--) parts[i]++;
        return parts;
    }

    private static ushort PickUnit(JsonObject? rules, string race, DifficultyRules.Plan plan, Random rng, int shift = 0)
    {
        double r = rng.NextDouble();
        int tier = r < plan.T1 ? 1 : r < plan.T1 + plan.T2 ? 2 : 3;
        tier = Math.Clamp(tier + shift, 1, 3);
        for (int t = tier; t >= 1; t--)
        {
            var list = DifficultyRules.TechUnits(rules, race, $"t{t}");
            if (list.Length > 0) return (ushort)list[rng.Next(list.Length)];
        }
        return race switch { "Terran" => 0, "Protoss" => 65, _ => 37 };
    }

    private static Squad MakeSquad(JsonObject? rules, string race, DifficultyRules.Plan plan, Random rng, int size, string site, int index = -1, int shift = 0)
    {
        var sq = new Squad { Site = site, Index = index };
        ushort main = PickUnit(rules, race, plan, rng, shift);
        // Marines and firebats go with a medic once the squad has four or more.
        if (race == "Terran" && main is 0 or 32 && size >= 4)
        {
            sq.Units.Add(new Group { UnitId = main, Count = size - 1 });
            sq.Units.Add(new Group { UnitId = 34, Count = 1 });
        }
        else sq.Units.Add(new Group { UnitId = main, Count = size });
        return sq;
    }

    /// <summary>Squad sizes that add up to the army: as even as can be, or growing toward the target (commando).</summary>
    private static List<int> SquadSizes(int army, int squads, double grow)
    {
        squads = Math.Max(1, Math.Min(squads, army));
        var weights = Enumerable.Range(0, squads).Select(i => squads == 1 ? 1.0 : 1.0 + (grow - 1.0) * i / (squads - 1)).ToArray();
        double sum = weights.Sum();
        var sizes = weights.Select(w => Math.Max(1, (int)Math.Floor(army * w / sum))).ToList();
        for (int i = sizes.Count - 1; sizes.Sum() < army; i = (i - 1 + sizes.Count) % sizes.Count) sizes[i]++;
        for (int i = 0; sizes.Sum() > army; i = (i + 1) % sizes.Count) if (sizes[i] > 1) sizes[i]--;
        return sizes;
    }

    /// <summary>
    /// The deployments of the mission's enemy slots (in order: the primary first), splitting the plan's totals by
    /// the faction split. targetUnit: the assassination target hero for the primary (0 for none).
    /// </summary>
    public static List<Deployment> Build(JsonObject? rules, DifficultyRules.Plan plan, IReadOnlyList<string> enemyRaces, Random rng, ushort targetUnit = 0)
    {
        int factions = Math.Max(1, enemyRaces.Count);
        var shares = factions == 1 ? new[] { 1.0 } : plan.FactionSplit.Take(factions).ToArray();
        if (shares.Length < factions) shares = Enumerable.Repeat(1.0 / factions, factions).ToArray();
        bool commando = plan.Layout == "route_gauntlet";

        int bases = commando ? 0 : Math.Max(factions, plan.Bases.Pick(rng));
        int outposts = commando ? 0 : plan.Outposts.Pick(rng);
        int buildings = plan.Buildings.Pick(rng);
        int defense = plan.Defense.Pick(rng);
        int clusters = plan.DefenseClusters.Pick(rng);
        int army = plan.Army.Pick(rng);
        int squads = plan.Squads.Pick(rng);
        if (commando) buildings = Math.Max(1, buildings);   // the target: commando is won by destroying the enemy's buildings

        var basesBy = factions == 1 ? new[] { bases } : Split(bases - factions, shares).Select(x => x + 1).ToArray();
        var outpostsBy = Split(outposts, shares);
        var buildingsBy = Split(buildings, shares);
        var defenseBy = Split(defense, shares);
        var clustersBy = Split(Math.Max(clusters, defense > 0 ? factions : 0), shares);
        var armyBy = Split(army, shares);
        var squadsBy = Split(Math.Max(squads, factions), shares);

        var result = new List<Deployment>();
        for (int f = 0; f < factions; f++)
        {
            string race = enemyRaces[f];
            var d = new Deployment
            {
                Layout = plan.Layout,
                Tier = plan.Tier,
                MainBase = !commando,
                Hq = HqOf(race, plan.Tier),
                Worker = WorkerOf(race),
                SafeRadiusTiles = plan.SafeRadiusTiles,
                FarRadiusTiles = plan.FarRadiusTiles,
                FarShareMin = plan.FarShareMin,
                GuardRadiusTiles = plan.GuardRadiusTiles,
                SquadMax = plan.SquadLargestMax
            };
            if (!commando) d.Workers = plan.WorkersPerBase.Pick(rng);

            // bases above the first become major outposts; then the outposts proper
            for (int b = 1; b < basesBy[f]; b++)
                d.Outposts.Add(new Outpost { Hq = HqOf(race, 1), Major = true, Workers = plan.WorkersPerBase.Pick(rng) });
            for (int o = 0; o < outpostsBy[f]; o++)
                d.Outposts.Add(new Outpost { Hq = HqOf(race, 1) });

            // defense clusters of 2-4 at the layout's places
            int def = defenseBy[f];
            int nClusters = def == 0 ? 0 : Math.Clamp(clustersBy[f], (int)Math.Ceiling(def / plan.ClusterSize.Max), Math.Max(1, def / Math.Max(1, (int)plan.ClusterSize.Min)));
            var sites = ClusterSites(plan, d.Outposts.Count, nClusters);
            var per = Split(def, Enumerable.Repeat(1.0 / Math.Max(1, nClusters), nClusters).ToArray());
            var defenseUnits = DifficultyRules.DefenseUnits(rules, race);
            ushort mainDef = (ushort)(defenseUnits.Length > 0 ? (race == "Terran" ? defenseUnits.Last() : defenseUnits[0]) : 125); // bunker / sunken / cannon
            ushort airDef = (ushort)(defenseUnits.Length > 1 ? (race == "Terran" ? defenseUnits[0] : defenseUnits[1]) : mainDef);
            for (int c = 0; c < nClusters; c++)
            {
                var (site, idx) = sites[c];
                var cl = new DefenseCluster { Site = site, OutpostIndex = idx, Seed = race == "Protoss" ? Pylon : (ushort)0 };
                int n = per[c];
                int air = n >= 3 && airDef != mainDef ? 1 : 0;
                cl.Units.Add(new Group { UnitId = mainDef, Count = n - air });
                if (air > 0) cl.Units.Add(new Group { UnitId = airDef, Count = air });
                d.DefenseClusters.Add(cl);
            }

            // buildings: what is left after the bases, outposts and cluster pylons goes into the main base
            if (commando)
            {
                d.TargetUnit = CommandoTarget(race);
                // the pylons under its cannons are buildings of the budget too (at least the one target building)
                // a pylon to power the target buildings: a cannon cluster's pylon when it has one (placed beside them)
                d.TargetPylon = MissionSpecBuilder.NeedsPower(d.TargetUnit) && !d.DefenseClusters.Any(c => c.Seed != 0);
                d.TargetBuildings = Math.Max(1, buildingsBy[f] - d.DefenseClusters.Count(c => c.Seed != 0) - (d.TargetPylon ? 1 : 0));
            }
            else
            {
                int fixedCount = 1 + d.Outposts.Count + d.DefenseClusters.Count(c => c.Seed != 0);
                int spare = Math.Max(0, buildingsBy[f] - fixedCount);
                // outposts: one production building each while it lasts (protoss: a pylon to power it, too); major bases two more
                foreach (var op in d.Outposts)
                {
                    int want = op.Major ? 2 : rng.Next(0, 2);
                    for (int k = 0; k < want && spare > 0; k++)
                    {
                        // protoss: the pylon first, the production building only with one more to spare (power)
                        if (race == "Protoss" && op.Buildings.Count == 0) { op.Buildings.Add(Pylon); spare--; if (spare == 0) break; }
                        op.Buildings.Add(OutpostProduction(race)); spare--;
                    }
                }
                var order = BaseBuildings[race];
                for (int k = 0; k < spare; k++) d.MainBuildings.Add(order[k % order.Length]);
            }

            // army: squads beside clusters (guarded share), the rest in the field; escort and route for their types
            int armyLeft = armyBy[f];
            if (f == 0 && targetUnit != 0)
            {
                d.TargetUnit = targetUnit;
                int escort = Math.Min(armyLeft, plan.EscortSquad.Pick(rng));
                if (escort > 0) { d.Squads.Add(MakeSquad(rules, race, plan, rng, escort, "escort", shift: 1)); armyLeft -= escort; }
            }
            int nSquads = Math.Max(1, squadsBy[f] - d.Squads.Count);
            // no squad above the largest the table allows (placement.squadLargestMax)
            if (plan.SquadLargestMax > 0) nSquads = Math.Max(nSquads, (armyLeft + plan.SquadLargestMax - 1) / plan.SquadLargestMax);
            if (armyLeft > 0)
            {
                var sizes = SquadSizes(armyLeft, nSquads, commando ? plan.DensityTowardTarget.Max : 1.0);
                int guarded = d.DefenseClusters.Count == 0 ? 0 : (int)Math.Round(sizes.Count * plan.GuardedShare);
                for (int s = 0; s < sizes.Count; s++)
                {
                    if (commando)
                        d.Squads.Add(Route(MakeSquad(rules, race, plan, rng, sizes[s], "route"), sizes.Count == 1 ? 0.9 : 0.3 + 0.65 * s / (sizes.Count - 1)));
                    else if (s < guarded)
                        d.Squads.Add(MakeSquad(rules, race, plan, rng, sizes[s], "guard", s % d.DefenseClusters.Count));
                    else if (d.Outposts.Count > 0 && s % 3 == 0)
                        d.Squads.Add(MakeSquad(rules, race, plan, rng, sizes[s], "outpost", s % d.Outposts.Count));
                    else
                        d.Squads.Add(MakeSquad(rules, race, plan, rng, sizes[s], "field"));
                }
            }
            result.Add(d);
        }
        return result;
    }

    private static Squad Route(Squad s, double at) { s.RouteAt = at; return s; }

    /// <summary>Where the clusters go, by layout: entrance first, then chokes, mineral line, outposts and the target.</summary>
    private static List<(string Site, int Index)> ClusterSites(DifficultyRules.Plan plan, int outposts, int count)
    {
        var order = new List<(string, int)>();
        switch (plan.Layout)
        {
            case "fortress_target":        // two rings: the base's outer entrance and around the target buildings
                for (int i = 0; order.Count < count; i++) order.Add(i % 2 == 0 ? ("main_entrance", -1) : ("target", -1));
                return order;
            case "deep_core_target":       // thick defense where the target is
                for (int i = 0; order.Count < count; i++) order.Add(i % 3 == 2 ? ("main_entrance", -1) : ("target", -1));
                return order;
            case "held_expansions":        // a cluster at every held expansion first
                for (int o = 0; o < outposts && order.Count < count; o++) order.Add(("outpost", o));
                break;
            case "route_gauntlet":         // only around the target
                while (order.Count < count) order.Add(("target", -1));
                return order;
        }
        var cycle = new List<(string, int)> { ("main_entrance", -1), ("choke", -1), ("mineral_line", -1) };
        for (int o = 0; o < outposts; o++) cycle.Add(("outpost", o));
        for (int i = 0; order.Count < count; i++) order.Add(cycle[i % cycle.Count]);
        return order;
    }

    /// <summary>The scripted waves (rule "waves"): from the first time, at the interval, until the end or 30 minutes.</summary>
    public static List<Wave> Waves(JsonObject? rules, DifficultyRules.Plan plan, IReadOnlyList<(int Slot, string Race)> enemies, uint missionSeconds, Random rng)
    {
        var waves = new List<Wave>();
        if (!plan.Waves.Enabled || enemies.Count == 0) return waves;
        int end = missionSeconds > 0 ? (int)missionSeconds - 30 : 1800;
        int surgeFrom = missionSeconds > 0 ? (int)(missionSeconds * 0.75) : int.MaxValue;
        int n = 0;
        for (int at = Math.Max(60, plan.Waves.FirstAtSec); at < end && n < 10; at += plan.Waves.IntervalSec, n++)
        {
            var (slot, race) = enemies[n % enemies.Count];
            int size = (int)Math.Round(plan.Waves.Size * (at >= surgeFrom ? plan.Waves.FinalSurge : 1.0));
            var w = new Wave { AtSec = at, Owner = slot, Direction = n % plan.Waves.Directions, Directions = plan.Waves.Directions, Target = plan.Waves.Target };
            ushort first = PickUnit(rules, race, plan, rng);
            int rest = size >= 6 ? size / 3 : 0;
            w.Units.Add(new Group { UnitId = first, Count = size - rest });
            if (rest > 0) w.Units.Add(new Group { UnitId = PickUnit(rules, race, plan, rng, 1), Count = rest });
            waves.Add(w);
        }
        return waves;
    }

    /// <summary>
    /// Applies the rule table to a finished spec (the server's missions and the pool check alike): the enemy
    /// computers get deployments in place of their fixed bases, the player's base gets the plan's start, and the
    /// waves go into TypeConfig. The tier and role are written down so checks can work the ranges out again.
    /// Returns the plan, or null without a rule table (the spec stays as it was).
    /// </summary>
    public static DifficultyRules.Plan? ApplyToSpec(MissionSpecBuilder.MissionSpec spec, JsonObject? rules, int tier, string? role, int mapTiles, ushort heroUid, Random rng)
    {
        var plan = DifficultyRules.Resolve(rules, tier, role, spec.MissionType, mapTiles, rng);
        if (plan == null) return null;
        var human = spec.Players.FirstOrDefault(p => p.Type == "Human");
        if (human == null) return null;
        var enemies = spec.Players.Where(p => p.Type == "Computer" && p.Force != human.Force).OrderBy(p => p.Slot).ToList();
        if (enemies.Count == 0) return null;

        if (plan.Player.Start == "base" && spec.MissionType != "commando")
            AdjustPlayerBase(human.Units, rules, plan, human.Race, heroUid, rng);

        ushort target = spec.MissionType == "assassination" ? spec.TypeConfig.TargetHeroUnitId : (ushort)0;
        var deployments = Build(rules, plan, enemies.Select(e => e.Race).ToList(), rng, target);
        for (int i = 0; i < enemies.Count; i++)
        {
            enemies[i].Units = new List<MissionSpecBuilder.UnitGroupSpec>();
            enemies[i].Deployment = deployments[i];
        }
        if (target != 0) spec.TypeConfig.TargetHeroOwner = enemies[0].Slot;
        spec.TypeConfig.Waves = Waves(rules, plan, enemies.Select(e => (e.Slot, e.Race)).ToList(), spec.TypeConfig.SurvivalSeconds, rng);
        if (plan.Waves.Target == "ally" && spec.TypeConfig.AllyProtectSlot < 0)
            foreach (var w in spec.TypeConfig.Waves) w.Target = "player";
        spec.TypeConfig.Tier = plan.Tier;
        spec.TypeConfig.MissionRole = plan.Role;
        return plan;
    }

    /// <summary>
    /// The player's start by the rule table: the base the generator always gave (buildings kept), with the plan's
    /// workers, basic army and defense.
    /// </summary>
    public static void AdjustPlayerBase(List<MissionSpecBuilder.UnitGroupSpec> units, JsonObject? rules, DifficultyRules.Plan plan, string race, ushort heroUid, Random rng)
    {
        ushort worker = WorkerOf(race);
        var workers = units.FirstOrDefault(u => u.UnitId == worker);
        if (workers != null) workers.Count = plan.Player.Workers;
        // the old army groups go; the plan's army is basic units, 60% of the first kind
        var armyGroups = units.Where(u => u.UnitId != worker && u.UnitId != heroUid && u.UnitId != 42 && !MissionSpecBuilder.Footprint(u.UnitId).IsBuilding).ToList();
        var anchor = armyGroups.FirstOrDefault() ?? new MissionSpecBuilder.UnitGroupSpec { Dx = 240, Dy = 224 };
        foreach (var g in armyGroups) units.Remove(g);
        var basic = DifficultyRules.TechUnits(rules, race, "t1");
        if (basic.Length == 0) basic = new[] { race == "Terran" ? 0 : race == "Protoss" ? 65 : 37 };
        int army = plan.Player.Army;
        int main = basic.Length == 1 ? army : (int)Math.Ceiling(army * 0.6);
        units.Add(new MissionSpecBuilder.UnitGroupSpec { UnitId = (ushort)basic[0], Count = main, Dx = anchor.Dx, Dy = anchor.Dy, SpacingX = 28, SpacingY = 28, PerRow = 3 });
        for (int i = 1, left = army - main; left > 0; i++)
        {
            int c = i == basic.Length - 1 ? left : Math.Max(1, left / (basic.Length - i));
            units.Add(new MissionSpecBuilder.UnitGroupSpec { UnitId = (ushort)basic[i % basic.Length], Count = c, Dx = anchor.Dx + 32 * i, Dy = anchor.Dy + 64, SpacingX = 28, SpacingY = 28, PerRow = 3 });
            left -= c;
        }
        // defense toward the base's front (protoss: a pylon to power the cannons)
        units.RemoveAll(u => IsDefense(u.UnitId));
        if (plan.Player.Defense > 0)
        {
            var defs = DifficultyRules.DefenseUnits(rules, race);
            ushort def = (ushort)(defs.Length == 0 ? 125 : race == "Terran" ? defs.Last() : defs[0]);
            if (race == "Protoss") units.Add(new MissionSpecBuilder.UnitGroupSpec { UnitId = Pylon, Count = 1, Dx = 320, Dy = 224 });
            units.Add(new MissionSpecBuilder.UnitGroupSpec { UnitId = def, Count = plan.Player.Defense, Dx = 288, Dy = 288, SpacingX = 80, SpacingY = 80, PerRow = 2 });
        }
    }
}
