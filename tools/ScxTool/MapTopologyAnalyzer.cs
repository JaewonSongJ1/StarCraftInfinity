using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;

namespace ScxTool;

/// <summary>
/// Deterministic mathematical & graph-theoretic spatial analyzer for the strategic map.
/// Produces an objective MapSituationReport (balance parity, island last stands,
/// vulnerable third parties, deep-strike corridors, 3-way flashpoints, and resource chokes)
/// fed into both the AI Turn Director and the offline FallbackTurnDirector.
/// </summary>
public static class MapTopologyAnalyzer
{
    public static MapSituationReport Analyze(ScenarioDefinition sc, CampaignWorldState world)
    {
        var adj = StrategicMapEngine.BuildAdjacency(sc);
        var defById = sc.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
        var rtById = world.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
        int totalNodes = Math.Max(1, world.Nodes.Count);
        int? targetLimit = StrategicMapEngine.ParseNumericLimit(world.MissionLimit);
        int? remainingMissions = targetLimit.HasValue ? Math.Max(0, targetLimit.Value - world.CompletedMissions) : null;
        int? campaignYear = StrategicMapEngine.GetCampaignYear(sc, world);
        var playerFac = StrategicMapEngine.GetFaction(sc, world.PlayerFactionId);

        var report = new MapSituationReport
        {
            ScenarioId = sc.Id,
            TurnNumber = world.TurnNumber,
            HistoricalYear = campaignYear,
            TotalNodes = totalNodes,
            PlayerFactionId = world.PlayerFactionId,
            PlayerFactionName = playerFac.Name,
            PlayerRace = world.PlayerRace,
            CompletedMissions = world.CompletedMissions,
            TargetLimit = targetLimit,
            RemainingMissions = remainingMissions
        };

        // 1. Compute Faction Power Metrics
        var facGroups = world.Nodes
            .GroupBy(n => n.Owner, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.ToList(), StringComparer.OrdinalIgnoreCase);

        int maxCount = facGroups.Values.Select(l => l.Count).DefaultIfEmpty(0).Max();

        foreach (var fac in sc.Factions)
        {
            var owned = facGroups.GetValueOrDefault(fac.Id) ?? new List<NodeRuntimeState>();
            if (fac.Minor && owned.Count == 0) continue;

            // Don't mark pre-arrival Protoss as "eliminated" in Earth Invasion
            bool notArrivedYet = sc.Id.Equals("earth_invasion", StringComparison.OrdinalIgnoreCase)
                && fac.Id.Equals("protoss_exped", StringComparison.OrdinalIgnoreCase)
                && owned.Count == 0
                && !world.TriggeredEvents.Contains("earth_protoss_arrival")
                && !world.PlayerFactionId.Equals("protoss_exped", StringComparison.OrdinalIgnoreCase);
            if (notArrivedYet) continue;

            double share = Math.Round((owned.Count * 100.0) / totalNodes, 1);
            bool isIslandOnly = owned.Count > 0 && owned.All(n => defById.TryGetValue(n.Id, out var d) && d.IsIsland);

            string balance;
            if (owned.Count == 0)
            {
                balance = "ELIMINATED";
                if (!fac.Id.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
                    report.EliminatedMajorFactions.Add(fac.Name);
            }
            else if (owned.Count == 1)
            {
                balance = "CRITICAL_LAST_STAND";
            }
            else if (share >= 48.0)
            {
                balance = "DOMINANT";
            }
            else if (maxCount > 0 && Math.Abs(owned.Count - maxCount) <= Math.Max(1, (int)Math.Ceiling(totalNodes * 0.12)) && share >= 25.0)
            {
                balance = "PARITY";
            }
            else if (share <= 22.0)
            {
                balance = "WEAKENED";
            }
            else
            {
                balance = "BALANCED";
            }

            if (owned.Count > 0 && !fac.Id.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
                report.AliveEnemyFactions.Add(fac.Name);

            report.FactionMetrics.Add(new FactionPowerMetrics
            {
                FactionId = fac.Id,
                Name = fac.Name,
                Race = fac.Race,
                NodeCount = owned.Count,
                SharePercent = share,
                BalanceState = balance,
                IsPlayer = fac.Id.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase),
                IsFinalBoss = !string.IsNullOrWhiteSpace(sc.FinalBossFactionId) && fac.Id.Equals(sc.FinalBossFactionId, StringComparison.OrdinalIgnoreCase),
                IsIsolatedOnIsland = isIslandOnly,
                ControlledNodeNames = owned.Select(n => defById.TryGetValue(n.Id, out var d) ? d.Name : n.Id).ToList()
            });
        }

        var playerMetric = report.FactionMetrics.FirstOrDefault(m => m.IsPlayer);
        var aliveEnemies = report.FactionMetrics.Where(m => !m.IsPlayer && m.NodeCount > 0).OrderByDescending(m => m.NodeCount).ToList();

        // 2. Detect High-Level Strategic Spatial Patterns
        // 2a. FINAL_SHOWDOWN
        int totalEnemyNodes = world.Nodes.Count(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
        if ((remainingMissions.HasValue && remainingMissions.Value <= 2) || totalEnemyNodes <= 2)
        {
            report.Patterns.Add(new SpatialPatternFinding
            {
                Code = "FINAL_SHOWDOWN",
                Headline = "최종 결전 임박",
                Detail = $"남은 적 거점이 {totalEnemyNodes}곳뿐이며 전쟁이 최종 국면에 접어들었습니다.",
                PrimaryFactionId = aliveEnemies.FirstOrDefault()?.FactionId
            });
        }

        // 2b. ISLAND_LAST_STAND
        foreach (var em in aliveEnemies.Where(e => e.IsIsolatedOnIsland && e.NodeCount <= 2))
        {
            var islandNode = world.Nodes.FirstOrDefault(n => n.Owner.Equals(em.FactionId, StringComparison.OrdinalIgnoreCase));
            report.Patterns.Add(new SpatialPatternFinding
            {
                Code = "ISLAND_LAST_STAND",
                Headline = $"{em.Name}의 섬 거점 최후 항전",
                Detail = $"{AiMissionDirector.KoJosa(em.Name, "이/가")} 외딴 섬 거점({string.Join("·", em.ControlledNodeNames)})에 고립된 채 최후 방어선을 구축하고 있습니다.",
                PrimaryFactionId = em.FactionId,
                TargetNodeId = islandNode?.Id
            });
        }

        // 2c. POWER_PARITY & VULNERABLE_THIRD_PARTY (the exact user scenario: Terran & Zerg near parity, Protoss weakened & adjacent to Zerg!)
        if (playerMetric != null && aliveEnemies.Count >= 1)
        {
            var topRival = aliveEnemies[0];
            bool nearParity = Math.Abs(playerMetric.SharePercent - topRival.SharePercent) <= 18.0 && topRival.NodeCount >= 2;
            if (nearParity)
            {
                report.Patterns.Add(new SpatialPatternFinding
                {
                    Code = "POWER_PARITY",
                    Headline = $"{playerMetric.Name} vs {topRival.Name} 팽팽한 대치",
                    Detail = $"{playerMetric.Name}({playerMetric.NodeCount}곳, {playerMetric.SharePercent}%)과 {topRival.Name}({topRival.NodeCount}곳, {topRival.SharePercent}%)의 세력이 엇비슷해 균형을 깰 전략적 승부수가 필요한 국면입니다.",
                    PrimaryFactionId = topRival.FactionId
                });
            }

            if (aliveEnemies.Count >= 2)
            {
                var weakThird = aliveEnemies.Last();
                bool thirdIsVulnerable = weakThird.NodeCount <= 2 || weakThird.SharePercent <= 25.0;
                if (thirdIsVulnerable && topRival.NodeCount >= weakThird.NodeCount + 1)
                {
                    // Check if topRival is adjacent to any weakThird node
                    var weakNodes = world.Nodes.Where(n => n.Owner.Equals(weakThird.FactionId, StringComparison.OrdinalIgnoreCase)).ToList();
                    var threatenedNode = weakNodes.FirstOrDefault(wn =>
                        adj[wn.Id].Any(nid => rtById[nid].Owner.Equals(topRival.FactionId, StringComparison.OrdinalIgnoreCase)))
                        ?? weakNodes.FirstOrDefault();

                    if (threatenedNode != null)
                    {
                        string tName = defById[threatenedNode.Id].Name;
                        var dipPlayerThird = StrategicMapEngine.GetOrCreateRelation(world, world.PlayerFactionId, weakThird.FactionId);
                        report.Patterns.Add(new SpatialPatternFinding
                        {
                            Code = "VULNERABLE_THIRD_PARTY",
                            Headline = $"{topRival.Name}의 약소 세력({weakThird.Name}) 선제 말살 기도",
                            Detail = $"{AiMissionDirector.KoJosa(weakThird.Name, "이/가")} {weakThird.NodeCount}곳({string.Join("·", weakThird.ControlledNodeNames)})으로 크게 위축된 상태입니다. {AiMissionDirector.KoJosa(topRival.Name, "이/가")} {tName}의 {AiMissionDirector.KoJosa(weakThird.Name, "을/를")} 먼저 전멸시킨 뒤 아군과 결전을 벌이려 공세를 준비 중입니다. (현재 아군-{weakThird.Name} 외교: {dipPlayerThird.Status}, 신뢰도 {dipPlayerThird.Trust})",
                            PrimaryFactionId = topRival.FactionId,
                            SecondaryFactionId = weakThird.FactionId,
                            TargetNodeId = threatenedNode.Id
                        });
                    }
                }
            }
        }

        // 3. Build Per-Candidate Tactical Metadata
        var candidates = StrategicMapEngine.GetSelectableCandidates(sc, world);
        // If VULNERABLE_THIRD_PARTY exists and its threatenedNode is not in candidates yet, surface it if player can reach or intervene (not during final 2 missions)
        var vulnPattern = report.Patterns.FirstOrDefault(p => p.Code == "VULNERABLE_THIRD_PARTY");
        if (vulnPattern?.TargetNodeId != null
            && (!remainingMissions.HasValue || remainingMissions.Value >= 2)
            && !candidates.Any(c => c.Id.Equals(vulnPattern.TargetNodeId, StringComparison.OrdinalIgnoreCase))
            && rtById.TryGetValue(vulnPattern.TargetNodeId, out var vulnRt)
            && !vulnRt.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
        {
            if (candidates.Count >= 4) candidates.RemoveAt(candidates.Count - 1);
            candidates.Add(vulnRt);
        }

        var enemyCounts = StrategicMapEngine.GetAliveEnemyFactionCounts(world);
        foreach (var cand in candidates)
        {
            var def = defById[cand.Id];
            var ownerFac = StrategicMapEngine.GetFaction(sc, cand.Owner);
            var nbs = adj[cand.Id].Select(id => rtById[id]).ToList();
            var adjFacNames = nbs.Select(n => StrategicMapEngine.GetFaction(sc, n.Owner).Name).Distinct().ToList();

            bool hasPlayerNb = nbs.Any(n => n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
            bool hasSameOwnerNb = nbs.Any(n => n.Owner.Equals(cand.Owner, StringComparison.OrdinalIgnoreCase));
            var otherRaces = nbs
                .Where(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) && !n.Owner.Equals(cand.Owner, StringComparison.OrdinalIgnoreCase))
                .Select(n => StrategicMapEngine.GetFaction(sc, n.Owner).Race)
                .Where(r => !r.Equals(world.PlayerRace, StringComparison.OrdinalIgnoreCase) && !r.Equals(ownerFac.Race, StringComparison.OrdinalIgnoreCase))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();

            string battleType = hasPlayerNb && !hasSameOwnerNb && otherRaces.Count == 0
                ? "interior_cleanup"
                : (hasPlayerNb && otherRaces.Count >= 1 ? "three_way_junction" : "border_clash");

            string missionRole = StrategicMapEngine.ClassifyMissionRole(sc, world, cand);
            int hopsToCapital = ComputeMinHopsToEnemyCapital(sc, world, adj, cand.Id, cand.Owner);

            if (battleType == "interior_cleanup")
            {
                report.Patterns.Add(new SpatialPatternFinding
                {
                    Code = "ENCIRCLED_POCKET",
                    Headline = $"{def.Name} 고립 포위 거점",
                    Detail = $"{ownerFac.Name}의 {AiMissionDirector.KoJosa(def.Name, "이/가")} 아군 영토 안에 완전히 고립되었습니다.",
                    PrimaryFactionId = cand.Owner,
                    TargetNodeId = cand.Id
                });
            }
            if (battleType == "three_way_junction")
            {
                report.Patterns.Add(new SpatialPatternFinding
                {
                    Code = "THREE_WAY_FLASHPOINT",
                    Headline = $"{def.Name} 3세력 충돌 교차점",
                    Detail = $"{def.Name}에서 아군, {ownerFac.Name}, 그리고 제3세력({string.Join("·", otherRaces)})이 정면으로 맞물립니다.",
                    PrimaryFactionId = cand.Owner,
                    TargetNodeId = cand.Id
                });
            }
            if (cand.IsDeepStrike || hopsToCapital <= 1)
            {
                report.Patterns.Add(new SpatialPatternFinding
                {
                    Code = "DEEP_STRIKE_CORRIDOR",
                    Headline = $"{def.Name} 적 종심 타격로",
                    Detail = $"{AiMissionDirector.KoJosa(def.Name, "은/는")} {ownerFac.Name} 핵심 심장부로 직접 찌르고 들어가는 종심 기동 거점입니다.",
                    PrimaryFactionId = cand.Owner,
                    TargetNodeId = cand.Id
                });
            }
            if (def.StrategicTags.Contains("resource"))
            {
                report.Patterns.Add(new SpatialPatternFinding
                {
                    Code = "STRATEGIC_RESOURCE_CHOKE",
                    Headline = $"{def.Name} 핵심 자원 요충지",
                    Detail = $"{AiMissionDirector.KoJosa(def.Name, "은/는")} 풍부한 군수 자원이 밀집해 확보 시 후속 작전에 강력한 보급 이점을 제공합니다.",
                    PrimaryFactionId = cand.Owner,
                    TargetNodeId = cand.Id
                });
            }

            var histMatch = StrategicMapEngine.MatchHistoricalBattle(sc, cand, campaignYear, world.PlayerFactionId);
            string? histAllianceLabel = null;
            string? histAlliedRace = null;
            bool histEnemyCoalition = false;
            string? histE1 = null;
            string? histE2 = null;

            if (histMatch?.AllianceMode != null)
            {
                var sideA = histMatch.AllianceMode.SideA;
                var sideB = histMatch.AllianceMode.SideB;
                bool inA = sideA.Any(x => x.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
                bool inB = sideB.Any(x => x.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
                if (inA && sideB.Count >= 2)
                {
                    histAllianceLabel = histMatch.AllianceMode.Label;
                    histEnemyCoalition = true;
                    histE1 = StrategicMapEngine.GetFaction(sc, sideB[0]).Race;
                    histE2 = StrategicMapEngine.GetFaction(sc, sideB[1]).Race;
                }
                else if (inB && sideA.Count >= 1)
                {
                    histAllianceLabel = histMatch.AllianceMode.Label;
                    string? partnerId = sideB.FirstOrDefault(x => !x.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
                    if (!string.IsNullOrWhiteSpace(partnerId))
                        histAlliedRace = StrategicMapEngine.GetFaction(sc, partnerId).Race;
                    histE1 = StrategicMapEngine.GetFaction(sc, sideA[0]).Race;
                }
            }

            var suggestedTypes = SuggestMissionTypes(sc, world, def, cand, ownerFac, battleType, missionRole, vulnPattern);

            report.Candidates.Add(new CandidateNodeBrief
            {
                NodeId = cand.Id,
                Name = def.Name,
                OwnerFactionId = cand.Owner,
                OwnerFactionName = ownerFac.Name,
                OwnerRace = ownerFac.Race,
                Tileset = def.Tileset,
                RegionLore = def.Brief,
                IsIsland = def.IsIsland,
                IsDeepStrike = cand.IsDeepStrike,
                DeepStrikeKind = cand.DeepStrikeKind,
                LossReason = cand.LossReason,
                BattleType = battleType,
                MissionRole = missionRole,
                StrategicTags = def.StrategicTags.ToList(),
                AdjacentFactions = adjFacNames,
                OwnerTotalNodes = enemyCounts.GetValueOrDefault(cand.Owner),
                DistanceToEnemyCapitalHops = hopsToCapital,
                MatchedHistoricalEventId = histMatch?.Id,
                MatchedHistoricalEventTitle = histMatch?.Title,
                MatchedHistoricalEventSummary = histMatch?.Summary,
                HistoricalAllianceLabel = histAllianceLabel,
                HistoricalAlliedCpuRace = histAlliedRace,
                HistoricalEnemyAlliedCoalition = histEnemyCoalition,
                HistoricalEnemyRace1 = histE1,
                HistoricalEnemyRace2 = histE2,
                SuggestedMissionTypes = suggestedTypes
            });
        }

        // Deduplicate patterns by (Code, TargetNodeId)
        report.Patterns = report.Patterns
            .GroupBy(p => $"{p.Code}|{p.TargetNodeId}")
            .Select(g => g.First())
            .Take(8)
            .ToList();

        // Build concise human/LLM summary
        var sb = new StringBuilder();
        sb.Append($"턴 {world.TurnNumber}");
        if (campaignYear.HasValue) sb.Append($" (서기 {campaignYear.Value}년)");
        sb.Append(" | 세력 현황: ");
        sb.Append(string.Join(", ", report.FactionMetrics.Where(m => m.NodeCount > 0)
            .Select(m => $"{m.Name}({m.Race}) {m.NodeCount}곳/{m.SharePercent}%[{m.BalanceState}]")));
        if (report.Patterns.Count > 0)
        {
            sb.Append(" | 감지된 전략 형세: ");
            sb.Append(string.Join("; ", report.Patterns.Take(4).Select(p => $"{p.Code}({p.Headline})")));
        }
        report.ConciseSummary = sb.ToString();
        return report;
    }

    private static int ComputeMinHopsToEnemyCapital(
        ScenarioDefinition sc,
        CampaignWorldState world,
        Dictionary<string, HashSet<string>> adj,
        string startNodeId,
        string ownerFactionId)
    {
        var capitalIds = sc.Nodes
            .Where(n => n.StrategicTags.Contains("capital"))
            .Select(n => n.Id)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        var ownedCapitals = world.Nodes
            .Where(n => n.Owner.Equals(ownerFactionId, StringComparison.OrdinalIgnoreCase) && capitalIds.Contains(n.Id))
            .Select(n => n.Id)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        if (ownedCapitals.Count == 0) return 3;
        if (ownedCapitals.Contains(startNodeId)) return 0;

        var visited = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { startNodeId };
        var q = new Queue<(string Id, int Dist)>();
        q.Enqueue((startNodeId, 0));

        while (q.Count > 0)
        {
            var (cur, d) = q.Dequeue();
            if (d >= 4) continue;
            if (!adj.TryGetValue(cur, out var nbs)) continue;
            foreach (var nb in nbs)
            {
                if (!visited.Add(nb)) continue;
                if (ownedCapitals.Contains(nb)) return d + 1;
                q.Enqueue((nb, d + 1));
            }
        }
        return 4;
    }

    private static List<string> SuggestMissionTypes(
        ScenarioDefinition sc,
        CampaignWorldState world,
        ScenarioNodeDef def,
        NodeRuntimeState cand,
        ScenarioFactionDef ownerFac,
        string battleType,
        string missionRole,
        SpatialPatternFinding? vulnPattern)
    {
        var list = new List<string>();

        // 1. Vulnerable 3rd party rescue opportunity (NEVER for noDiplomacy predator factions like Earth Invasion Zerg!)
        bool playerNoDip = StrategicMapEngine.IsNoDiplomacyFaction(sc, world.PlayerFactionId);
        if (!playerNoDip
            && vulnPattern != null
            && vulnPattern.TargetNodeId != null
            && vulnPattern.TargetNodeId.Equals(cand.Id, StringComparison.OrdinalIgnoreCase)
            && !string.IsNullOrWhiteSpace(vulnPattern.SecondaryFactionId)
            && !StrategicMapEngine.IsNoDiplomacyFaction(sc, vulnPattern.SecondaryFactionId))
        {
            var rel = StrategicMapEngine.GetOrCreateRelation(world, world.PlayerFactionId, vulnPattern.SecondaryFactionId);
            bool canRescue = rel.Status != "Betrayed" && rel.Trust > -55;
            if (canRescue) list.Add("ally_rescue_defense");
            list.Add("annihilation"); // Or betray/finish them off!
        }

        // 2. If enemy is preoccupied attacking the vulnerable 3rd party, enemy's own cities are prime timed_raid targets!
        if (vulnPattern != null
            && !string.IsNullOrWhiteSpace(vulnPattern.PrimaryFactionId)
            && cand.Owner.Equals(vulnPattern.PrimaryFactionId, StringComparison.OrdinalIgnoreCase))
        {
            list.Add("timed_raid");
        }

        if (missionRole is "final_cleanup" or "faction_elimination" or "climax")
            list.Add("annihilation");

        if (battleType == "three_way_junction")
            list.Add("three_way_choice");

        if (cand.IsDeepStrike)
        {
            list.Add("assassination");
            list.Add("timed_raid");
        }

        if (def.StrategicTags.Contains("resource"))
            list.Add("resource_quota");

        if (def.StrategicTags.Contains("capital") || !string.IsNullOrWhiteSpace(cand.LossReason))
            list.Add("assassination");

        if (def.IsIsland || world.Nodes.Count(n => n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)) <= 3)
            list.Add("survival");

        if (battleType == "interior_cleanup")
            list.Add("timed_raid");

        list.Add("annihilation");
        return list.Distinct(StringComparer.OrdinalIgnoreCase).Take(4).ToList();
    }
}
