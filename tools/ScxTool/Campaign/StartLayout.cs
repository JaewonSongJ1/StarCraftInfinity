using System;
using System.Collections.Generic;
using System.Linq;

namespace ScxTool;

// T133: a new start layout each campaign, drawn from a seed under the scenario's startLayout rules (data T134,
// docs/SCENARIO_GUIDE.md ③ "시작 판도"). The same seed always gives the same layout and the same first battle.
public static partial class StrategicMapEngine
{
    /// <summary>Whether this scenario draws its start layout (startLayout.vary); three_kingdoms has none: fixed.</summary>
    public static bool VariesStart(ScenarioDefinition sc) => sc.StartLayout?.Vary == true;

    /// <summary>The seed of a continent's layout: the campaign's seed for the first, a seed derived from it for the next.</summary>
    public static int ContinentSeed(int seed, int continentIndex)
    {
        if (continentIndex <= 0) return seed;
        // T137: in long arithmetic, so no value overflows (Math.Abs(int.MinValue) would throw); 1..int.MaxValue-1.
        long v = ((long)seed * 31 + (long)continentIndex * 7919) % (int.MaxValue - 1);
        if (v < 0) v += int.MaxValue - 1;
        return (int)v + 1;
    }

    /// <summary>A new campaign's seed: 1..int.MaxValue-1 (0 means a fixed layout in the saved world).</summary>
    public static int NewStartSeed() => Random.Shared.Next(1, int.MaxValue);

    /// <summary>A string hash that is the same in every process (string.GetHashCode is not).</summary>
    public static int StableHash(string s)
    {
        unchecked
        {
            uint h = 2166136261;
            foreach (char c in s) { h ^= c; h *= 16777619; }
            return (int)(h & 0x7FFFFFFF);
        }
    }

    /// <summary>One faction's rule after defaults: how many cities, whether its land must hang together, what it must hold.</summary>
    private sealed record StartRule(string FactionId, int Min, int Max, bool Fill, bool Contiguous, string? RequireTag, List<string> MustHold);

    private static List<StartRule> ResolveStartRules(ScenarioDefinition map, StartLayoutDef rules, string playerRace, string playerFactionId)
    {
        var orig = map.Nodes.GroupBy(n => n.Owner, StringComparer.OrdinalIgnoreCase).ToDictionary(g => g.Key, g => g.Count(), StringComparer.OrdinalIgnoreCase);
        rules.ByRace.TryGetValue(playerRace, out var raceRules);
        var ids = new List<string>();
        void AddId(string id)
        {
            if (string.IsNullOrWhiteSpace(id) || ids.Contains(id, StringComparer.OrdinalIgnoreCase)) return;
            if (!orig.ContainsKey(id) && !map.Factions.Any(f => f.Id.Equals(id, StringComparison.OrdinalIgnoreCase))) return;
            ids.Add(id);
        }
        foreach (var n in map.Nodes) AddId(n.Owner);
        foreach (var id in rules.Factions.Keys) AddId(id);
        if (raceRules != null) foreach (var id in raceRules.Factions.Keys) AddId(id);
        AddId(playerFactionId);

        int total = map.Nodes.Count;
        var list = new List<StartRule>();
        foreach (var id in ids)
        {
            StartFactionRuleDef? r = null;
            if (raceRules != null && raceRules.Factions.TryGetValue(id, out var rr)) r = rr;
            else if (rules.Factions.TryGetValue(id, out var fr)) r = fr;
            int o = orig.GetValueOrDefault(id);
            bool player = id.Equals(playerFactionId, StringComparison.OrdinalIgnoreCase);
            bool fill = r?.Fill == true;
            int min, max;
            if (r?.Count is { Count: >= 2 } c) { min = Math.Max(0, c[0]); max = Math.Max(min, c[1]); }
            else if (fill) { min = 0; max = total; }
            else { min = Math.Max(0, o - 1); max = o + 1; }
            if (player) { min = Math.Max(1, min); max = Math.Max(min, max); }
            list.Add(new StartRule(id, min, Math.Min(max, total), fill, r?.Contiguous ?? true,
                string.IsNullOrWhiteSpace(r?.RequireTag) ? null : r!.RequireTag!.Trim(),
                (r?.MustHold ?? new()).Where(x => map.Nodes.Any(n => n.Id.Equals(x, StringComparison.OrdinalIgnoreCase))).ToList()));
        }
        // One fill faction: the first marked, else the largest of the written layout (an enemy before the player on a tie).
        var fills = list.Where(x => x.Fill).ToList();
        if (fills.Count != 1)
        {
            var pick = (fills.Count > 1 ? fills : list.Where(x => x.Max > 0))
                .OrderByDescending(x => orig.GetValueOrDefault(x.FactionId))
                .ThenBy(x => x.FactionId.Equals(playerFactionId, StringComparison.OrdinalIgnoreCase) ? 1 : 0)
                .FirstOrDefault();
            list = list.Select(x => x with { Fill = pick != null && x.FactionId == pick.FactionId }).ToList();
        }
        return list;
    }

    /// <summary>
    /// The owner of each city of this map under the rules, drawn from the seed; null when no draw meets them (the
    /// caller then keeps the written layout). Every faction gets a city count in its range, its land hangs together
    /// where it must (routes, as the war graph reads them), holds its tag and its mustHold cities; the player has at
    /// least one city and an enemy city next to it.
    /// </summary>
    public static Dictionary<string, string>? PlanStartOwners(ScenarioDefinition map, StartLayoutDef rules, string playerRace, string playerFactionId, int seed)
    {
        var rulesList = ResolveStartRules(map, rules, playerRace, playerFactionId);
        var fill = rulesList.FirstOrDefault(r => r.Fill);
        if (fill == null) return null;
        var adj = BuildAdjacency(map);
        var nodeIds = map.Nodes.Select(n => n.Id).ToList();
        var tags = map.Nodes.ToDictionary(n => n.Id, n => n.StrategicTags ?? new List<string>(), StringComparer.OrdinalIgnoreCase);
        var rng = new Random(seed);
        int total = nodeIds.Count;

        for (int attempt = 0; attempt < 600; attempt++)
        {
            var others = rulesList.Where(r => !r.Fill && r.Max > 0).ToList();
            var target = others.ToDictionary(r => r.FactionId, r => rng.Next(r.Min, r.Max + 1), StringComparer.OrdinalIgnoreCase);
            int rest = total - target.Values.Sum();
            if (rest < fill.Min || rest > fill.Max) continue;

            var owner = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var held = others.ToDictionary(r => r.FactionId, _ => new List<string>(), StringComparer.OrdinalIgnoreCase);
            bool ok = true;
            // Seeds: mustHold first, then a tagged city, then any free city; factions with such needs go first.
            var order = others.OrderBy(r => r.MustHold.Count > 0 ? 0 : r.RequireTag != null ? 1 : 2).ThenBy(_ => rng.Next()).ToList();
            foreach (var r in order)
            {
                if (target[r.FactionId] == 0) continue;
                foreach (var m in r.MustHold)
                {
                    if (owner.ContainsKey(m)) { ok = false; break; }
                    owner[m] = r.FactionId; held[r.FactionId].Add(m);
                }
                if (!ok) break;
                if (held[r.FactionId].Count > 0) continue;
                var free = nodeIds.Where(id => !owner.ContainsKey(id)).ToList();
                var pool = r.RequireTag != null ? free.Where(id => tags[id].Contains(r.RequireTag, StringComparer.OrdinalIgnoreCase)).ToList() : free;
                if (pool.Count == 0) { ok = false; break; }
                string s = pool[rng.Next(pool.Count)];
                owner[s] = r.FactionId; held[r.FactionId].Add(s);
            }
            if (!ok) continue;

            // Growth, one city at a time in turn: a contiguous faction takes a free neighbour of its land.
            bool progress = true;
            while (progress && others.Any(r => held[r.FactionId].Count < target[r.FactionId]))
            {
                progress = false;
                foreach (var r in others.OrderBy(_ => rng.Next()))
                {
                    if (held[r.FactionId].Count >= target[r.FactionId]) continue;
                    var cand = r.Contiguous
                        ? held[r.FactionId].SelectMany(id => adj[id]).Where(id => !owner.ContainsKey(id)).Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(id => nodeIds.IndexOf(id)).ToList()
                        : nodeIds.Where(id => !owner.ContainsKey(id)).ToList();
                    if (cand.Count == 0) continue;
                    string pick = cand[rng.Next(cand.Count)];
                    owner[pick] = r.FactionId; held[r.FactionId].Add(pick);
                    progress = true;
                }
            }
            if (others.Any(r => held[r.FactionId].Count != target[r.FactionId])) continue;
            foreach (var id in nodeIds) if (!owner.ContainsKey(id)) owner[id] = fill.FactionId;

            if (StartLayoutProblem(map, rulesList, owner, playerFactionId, adj) == null) return owner;
        }
        return null;
    }

    /// <summary>What breaks the rules in this layout, or null (also used by the tests through the CLI).</summary>
    private static string? StartLayoutProblem(ScenarioDefinition map, List<StartRule> rules, Dictionary<string, string> owner, string playerFactionId, Dictionary<string, HashSet<string>> adj)
    {
        foreach (var r in rules)
        {
            var mine = owner.Where(kv => kv.Value.Equals(r.FactionId, StringComparison.OrdinalIgnoreCase)).Select(kv => kv.Key).ToList();
            if (mine.Count < r.Min || mine.Count > r.Max) return $"{r.FactionId} {mine.Count}곳 (허용 {r.Min}~{r.Max})";
            if (r.Contiguous && mine.Count > 1)
            {
                var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { mine[0] };
                var queue = new Queue<string>(seen);
                var set = new HashSet<string>(mine, StringComparer.OrdinalIgnoreCase);
                while (queue.Count > 0)
                    foreach (var nb in adj[queue.Dequeue()])
                        if (set.Contains(nb) && seen.Add(nb)) queue.Enqueue(nb);
                if (seen.Count != mine.Count) return $"{r.FactionId} 땅이 끊김";
            }
            if (r.RequireTag != null && mine.Count > 0 && !mine.Any(id => map.Nodes.First(n => n.Id.Equals(id, StringComparison.OrdinalIgnoreCase)).StrategicTags.Contains(r.RequireTag, StringComparer.OrdinalIgnoreCase)))
                return $"{r.FactionId}에 {r.RequireTag} 없음";
            if (r.MustHold.Any(m => !owner.TryGetValue(m, out var o) || !o.Equals(r.FactionId, StringComparison.OrdinalIgnoreCase)))
                return $"{r.FactionId} mustHold 못 가짐";
        }
        var player = owner.Where(kv => kv.Value.Equals(playerFactionId, StringComparison.OrdinalIgnoreCase)).Select(kv => kv.Key).ToList();
        if (player.Count == 0) return "플레이어 거점 없음";
        if (!player.Any(id => adj[id].Any(nb => !owner[nb].Equals(playerFactionId, StringComparison.OrdinalIgnoreCase)))) return "국경 적 없음";
        return null;
    }

    /// <summary>
    /// A campaign's start on one map (T133): the cities with their owners, the first battle, and how the layout came
    /// about. startSc carries the rules (scenario.json), map the cities of the continent. With startLayout.vary the
    /// layout and the first battle (an enemy city on the player's border) come from the seed; without it, or when no
    /// draw meets the rules, the written layout (initialLayoutsByRace for the first continent, else the owners).
    /// </summary>
    public static (List<NodeRuntimeState> Nodes, string Kind, string? FirstBattleId) PlanStart(
        ScenarioDefinition startSc, ScenarioDefinition map, string playerRace, string playerFactionId, int seed, bool firstContinent)
    {
        var nodes = StartingNodes(map);
        string kind = "fixed";
        string? writtenFlashpoint = null;
        if (VariesStart(startSc) && seed > 0)
        {
            var owners = PlanStartOwners(map, startSc.StartLayout!, playerRace, playerFactionId, seed);
            if (owners != null)
            {
                foreach (var n in nodes) { n.Owner = owners[n.Id]; n.Flashpoint = false; }
                kind = "varied";
            }
            else
            {
                kind = "fallback";
                Console.WriteLine($"[시작 판도] {startSc.Id}/{playerRace}: 규칙에 맞는 판도를 찾지 못해 적힌 판도로 시작합니다 (시드 {seed}).");
            }
        }
        if (kind != "varied" && firstContinent
            && startSc.InitialLayoutsByRace.TryGetValue(playerRace, out var layout) && layout.NodeOwners.Count > 0)
        {
            foreach (var n in nodes)
            {
                if (layout.NodeOwners.TryGetValue(n.Id, out var o)) n.Owner = o;
                n.Flashpoint = !string.IsNullOrWhiteSpace(layout.FlashpointId) && n.Id.Equals(layout.FlashpointId, StringComparison.OrdinalIgnoreCase);
            }
            writtenFlashpoint = layout.FlashpointId;
        }

        var probe = new CampaignWorldState { PlayerFactionId = playerFactionId, Nodes = nodes };
        var border = GetBorderEnemies(map, probe);
        NodeRuntimeState? fp;
        if (kind == "varied")
        {
            // T137: an island city only when the border has nothing else (an island's first mission needs a transport).
            var island = map.Nodes.Where(n => n.IsIsland).Select(n => n.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
            var land = border.Where(n => !island.Contains(n.Id)).ToList();
            var pool = land.Count > 0 ? land : border;
            fp = pool.Count == 0 ? null : pool[new Random(unchecked(seed ^ 0x5bd1e995) & 0x7FFFFFFF).Next(pool.Count)];
        }
        else
        {
            fp = !string.IsNullOrWhiteSpace(writtenFlashpoint)
                ? nodes.FirstOrDefault(n => n.Id.Equals(writtenFlashpoint, StringComparison.OrdinalIgnoreCase) && n.Owner != playerFactionId)
                : null;
            fp ??= border.FirstOrDefault(n => n.Flashpoint) ?? border.FirstOrDefault();
        }
        foreach (var n in nodes) n.Flashpoint = fp != null && n.Id == fp.Id;
        return (nodes, kind, fp?.Id);
    }

    /// <summary>The start layout in one line for the chronicle (T133): who holds how many cities, the player's by name.</summary>
    public static string StartLayoutSummary(ScenarioDefinition sc, CampaignWorldState world)
    {
        var defById = sc.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
        var parts = world.Nodes.GroupBy(n => n.Owner, StringComparer.OrdinalIgnoreCase)
            .OrderByDescending(g => g.Key.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
            .ThenByDescending(g => g.Count())
            .Select(g =>
            {
                string name = GetFaction(sc, g.Key).Name;
                if (!g.Key.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)) return $"{name} {g.Count()}곳";
                var names = g.Select(n => defById.TryGetValue(n.Id, out var d) ? d.Name : n.Id).Take(6);
                return $"{name} {g.Count()}곳({string.Join("·", names)})";
            });
        return $"개전 판도: {string.Join(", ", parts)}";
    }

    /// <summary>T133: an arrival's preferred cities, shuffled by the campaign's seed when its layout was drawn.</summary>
    public static List<string> ArrivalOrder(CampaignWorldState world, string eventId, FactionArrivalDef arr)
    {
        if (world.StartSeed <= 0 || world.StartLayout != "varied") return arr.PreferredNodes;
        var rng = new Random(unchecked(world.StartSeed ^ StableHash(eventId + "|" + arr.FactionId)) & 0x7FFFFFFF);
        return arr.PreferredNodes.OrderBy(_ => rng.Next()).ToList();
    }
}
