using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization.Metadata;

namespace ScxTool;

// The territory graph: adjacency, borders, interior, cascades, selectable targets, mission roles (T067: split from StrategicMapEngine.cs).
public static partial class StrategicMapEngine
{
    // ========================================================================
    // Graph Topology Helpers
    // ========================================================================

    public static Dictionary<string, HashSet<string>> BuildAdjacency(ScenarioDefinition sc)
    {
        var adj = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
        foreach (var n in sc.Nodes)
            adj[n.Id] = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var r in sc.Routes)
        {
            if (r.Count >= 2 && adj.ContainsKey(r[0]) && adj.ContainsKey(r[1]) && !r[0].Equals(r[1], StringComparison.OrdinalIgnoreCase))
            {
                adj[r[0]].Add(r[1]);
                adj[r[1]].Add(r[0]);
            }
        }

        // Guarantee connectivity for any isolated vertex
        foreach (var n in sc.Nodes)
        {
            if (adj[n.Id].Count > 0) continue;
            var nearest = sc.Nodes
                .Where(o => o.Id != n.Id)
                .OrderBy(o => Dist(n, o))
                .Take(2);
            foreach (var nb in nearest)
            {
                adj[n.Id].Add(nb.Id);
                adj[nb.Id].Add(n.Id);
            }
        }
        return adj;
    }

    public static double Dist(ScenarioNodeDef a, ScenarioNodeDef b) =>
        Math.Sqrt(Math.Pow(a.Lon - b.Lon, 2) + Math.Pow(a.Lat - b.Lat, 2));

    public static Dictionary<string, int> GetAliveEnemyFactionCounts(CampaignWorldState world)
    {
        var counts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        foreach (var n in world.Nodes)
        {
            if (!n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
                counts[n.Owner] = counts.GetValueOrDefault(n.Owner) + 1;
        }
        return counts;
    }

    public static List<NodeRuntimeState> GetBorderEnemies(ScenarioDefinition sc, CampaignWorldState world)
    {
        var adj = BuildAdjacency(sc);
        var byId = world.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);

        string? protectedBossId = !string.IsNullOrWhiteSpace(sc.FinalBossFactionId)
            && !sc.FinalBossFactionId.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)
            ? sc.FinalBossFactionId
            : null;
        var enemyCounts = GetAliveEnemyFactionCounts(world);
        int bossCount = protectedBossId != null ? enemyCounts.GetValueOrDefault(protectedBossId) : 0;
        bool otherEnemiesAlive = protectedBossId != null && enemyCounts.Any(kv => !kv.Key.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase) && kv.Value > 0);
        bool holdLastBoss = protectedBossId != null && bossCount == 1 && otherEnemiesAlive;

        List<NodeRuntimeState> FilterHeld(IEnumerable<NodeRuntimeState> src) =>
            holdLastBoss ? src.Where(n => !n.Owner.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase)).ToList() : src.ToList();

        var borders = FilterHeld(world.Nodes.Where(n =>
            !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
            adj.TryGetValue(n.Id, out var nbs) &&
            nbs.Any(nid => byId.TryGetValue(nid, out var nb) && nb.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
        ));

        if (borders.Count > 0) return borders;
        var fallback = FilterHeld(world.Nodes.Where(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)));
        return fallback.Count > 0
            ? fallback
            : world.Nodes.Where(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)).ToList();
    }

    public static List<NodeRuntimeState> GetInteriorEnemies(ScenarioDefinition sc, CampaignWorldState world)
    {
        var borderIds = GetBorderEnemies(sc, world).Select(n => n.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
        return world.Nodes
            .Where(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) && !borderIds.Contains(n.Id))
            .ToList();
    }

    public static List<NodeRuntimeState> GetSameFactionCascadeCandidates(ScenarioDefinition sc, CampaignWorldState world, NodeRuntimeState startNode, string targetFactionId)
    {
        var adj = BuildAdjacency(sc);
        var byId = world.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
        var defById = sc.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
        var startDef = defById[startNode.Id];

        var visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { startNode.Id };
        var queue = new Queue<NodeRuntimeState>();
        queue.Enqueue(startNode);
        var reachable = new List<NodeRuntimeState>();

        while (queue.Count > 0)
        {
            var cur = queue.Dequeue();
            if (!adj.TryGetValue(cur.Id, out var nbs)) continue;
            var sameNbs = nbs
                .Where(nid => !visited.Contains(nid) && byId.TryGetValue(nid, out var nb) && nb.Owner.Equals(targetFactionId, StringComparison.OrdinalIgnoreCase))
                .Select(nid => byId[nid])
                .OrderBy(nb => Dist(startDef, defById[nb.Id]))
                .ToList();
            foreach (var nb in sameNbs)
            {
                visited.Add(nb.Id);
                reachable.Add(nb);
                queue.Enqueue(nb);
            }
        }

        var remainingSame = world.Nodes
            .Where(n => n.Owner.Equals(targetFactionId, StringComparison.OrdinalIgnoreCase) && !visited.Contains(n.Id))
            .OrderBy(n => Dist(startDef, defById[n.Id]));
        reachable.AddRange(remainingSame);
        return reachable;
    }

    public static List<NodeRuntimeState> GetSelectableCandidates(ScenarioDefinition sc, CampaignWorldState world)
    {
        var border = GetBorderEnemies(sc, world);
        if (border.Count == 0) return new List<NodeRuntimeState>();

        // Sort so 1-city elimination targets & flashpoint surface cleanly, while keeping variety
        var enemyCounts = GetAliveEnemyFactionCounts(world);
        int? targetLimit = ParseNumericLimit(world.MissionLimit);
        int? remaining = targetLimit.HasValue ? Math.Max(0, targetLimit.Value - world.CompletedMissions) : null;

        string? protectedBossId = !string.IsNullOrWhiteSpace(sc.FinalBossFactionId)
            && !sc.FinalBossFactionId.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)
            ? sc.FinalBossFactionId
            : null;
        bool bossHasOtherRivals = protectedBossId != null
            && enemyCounts.GetValueOrDefault(protectedBossId) >= 1
            && enemyCounts.Any(kv => !kv.Key.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase) && kv.Value > 0);

        var pool = border.ToList();
        if (remaining == 1 && bossHasOtherRivals)
        {
            var nonBoss = pool.Where(n => !n.Owner.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase)).ToList();
            if (nonBoss.Count > 0) pool = nonBoss;
        }

        // Prioritize: (1) flashpoint/selected, (2) 1-city faction elimination, (3) faction diversity (so player gets choices across multiple enemies!)
        var ordered = new List<NodeRuntimeState>();
        var first = pool.FirstOrDefault(n => n.Id == world.SelectedNodeId || n.Flashpoint);
        if (first != null) ordered.Add(first);

        // Pick one representative per distinct alive enemy faction on the border first (crucial for branching choices!)
        foreach (var grp in pool.Where(n => !ordered.Any(o => o.Id == n.Id))
            .GroupBy(n => n.Owner, StringComparer.OrdinalIgnoreCase)
            .OrderBy(g => enemyCounts.GetValueOrDefault(g.Key, 99)))
        {
            ordered.Add(grp.First());
        }

        foreach (var n in pool)
        {
            if (!ordered.Any(o => o.Id == n.Id)) ordered.Add(n);
        }

        var deep = world.Nodes.FirstOrDefault(n => n.IsDeepStrike && !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
        int maxNormal = deep != null ? 3 : 4;
        var chosen = ordered.Take(maxNormal).ToList();
        if (deep != null && !chosen.Any(c => c.Id == deep.Id))
            chosen.Add(deep);

        return chosen;
    }

    public static string ClassifyMissionRole(ScenarioDefinition sc, CampaignWorldState world, NodeRuntimeState node)
    {
        if (node.IsDeepStrike) return "deep_strike";
        int? targetLimit = ParseNumericLimit(world.MissionLimit);
        int nextNum = targetLimit.HasValue ? world.CompletedMissions + 1 : (world.CompletedMissions % InfiniteSectorSize) + 1;
        int effLimit = targetLimit ?? InfiniteSectorSize;
        var enemyCounts = GetAliveEnemyFactionCounts(world);
        int defCount = enemyCounts.GetValueOrDefault(node.Owner);
        int totalEnemies = world.Nodes.Count(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));

        if (nextNum <= 1) return "warmup";
        if (totalEnemies <= 1 || nextNum >= effLimit) return "final_cleanup";
        if (defCount == 1) return "faction_elimination";
        if (nextNum == effLimit - 1) return "climax";
        return "normal";
    }

    public static void RebuildTerritoryMapBasic(ScenarioDefinition sc, CampaignWorldState world)
    {
        var defById = sc.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
        var regionCities = new Dictionary<string, List<NodeRuntimeState>>(StringComparer.OrdinalIgnoreCase);
        foreach (var n in world.Nodes)
        {
            string rid = defById.TryGetValue(n.Id, out var d) && !string.IsNullOrWhiteSpace(d.RegionId) ? d.RegionId : n.Id;
            if (!regionCities.TryGetValue(rid, out var list))
            {
                list = new List<NodeRuntimeState>();
                regionCities[rid] = list;
            }
            list.Add(n);
        }

        foreach (var kv in regionCities)
        {
            var grouped = kv.Value.GroupBy(c => c.Owner, StringComparer.OrdinalIgnoreCase)
                .OrderByDescending(g => g.Count())
                .ToList();
            if (grouped.Count > 1 && grouped[0].Count() == grouped[1].Count())
            {
                var nonPlayer = grouped.FirstOrDefault(g => !g.Key.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
                world.TerritoryMap[kv.Key] = nonPlayer?.Key ?? grouped[0].Key;
            }
            else
            {
                world.TerritoryMap[kv.Key] = grouped[0].Key;
            }
        }
    }
}
