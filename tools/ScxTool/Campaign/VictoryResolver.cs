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

// What a battle's result and the player's choices change on the strategic map (T067: split from StrategicMapEngine.cs).
public static partial class StrategicMapEngine
{
    // ========================================================================
    // Victory Resolution (Territory + Choices + Diplomacy + AI Wars + Chronicle)
    // ========================================================================

    public sealed class VictoryResolutionResult
    {
        public bool EndingReached { get; set; }
        public bool SectorCleared { get; set; }
        public List<string> CapturedNodeIds { get; set; } = new();
        public List<string> CapturedNodeNames { get; set; } = new();
        public string? EliminatedFactionId { get; set; }
        public string? EliminatedFactionName { get; set; }
        public string? EliminatedFactionRace { get; set; }
        public List<string> AiWarEvents { get; set; } = new();
        public List<string> WorldEvents { get; set; } = new();
        public string TerritoryEventType { get; set; } = "expansion";
        public string? NextSelectedNodeId { get; set; }
        public string? MajorEventTitle { get; set; }
        public string? MajorEventTheme { get; set; }
        public string Message { get; set; } = "";
    }

    public static VictoryResolutionResult ResolveVictory(
        string workspaceRoot,
        ScenarioDefinition sc,
        CampaignWorldState world,
        string durationFormatted,
        double apm,
        int enemyOrders,
        string? replayPrioritizedEnemyFactionId = null,
        Random? rng = null,
        string userId = LocalFileCampaignStore.DefaultLocalUserId)
    {
        rng ??= Random.Shared;
        var res = new VictoryResolutionResult();
        var choices = LoadChoices(workspaceRoot, sc.Id, userId);
        var chronicle = LoadChronicle(workspaceRoot, sc.Id, userId);
        var defById = sc.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);

        // Decrement existing temporary effects first
        foreach (var eff in world.ActiveEffects)
        {
            if (eff.RemainingTurns > 0) eff.RemainingTurns--;
        }
        world.ActiveEffects.RemoveAll(e => e.RemainingTurns == 0);

        world.CompletedMissions++;
        world.TurnNumber++;

        bool isInfinite = world.MissionLimit.Equals("infinite", StringComparison.OrdinalIgnoreCase);
        int? numLimit = isInfinite ? null : ParseNumericLimit(world.MissionLimit);
        int effLimit = numLimit ?? InfiniteSectorSize;
        int completedInSector = isInfinite
            ? (world.CompletedMissions % InfiniteSectorSize == 0 ? InfiniteSectorSize : world.CompletedMissions % InfiniteSectorSize)
            : world.CompletedMissions;

        bool isEnding = !isInfinite && numLimit.HasValue && world.CompletedMissions >= numLimit.Value;
        bool sectorJustCleared = isInfinite && world.CompletedMissions > 0 && (world.CompletedMissions % InfiniteSectorSize == 0);
        res.EndingReached = isEnding;
        res.SectorCleared = sectorJustCleared;

        // Locate fought node
        string? foughtNodeId = world.CurrentMission?.NodeId ?? world.SelectedNodeId;
        var fp = world.Nodes.FirstOrDefault(n => n.Id.Equals(foughtNodeId, StringComparison.OrdinalIgnoreCase) && !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
            ?? world.Nodes.FirstOrDefault(n => n.Flashpoint && !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
            ?? GetBorderEnemies(sc, world).FirstOrDefault();

        // 1. Apply Player Choice & Diplomacy Consequences BEFORE mutating territory
        ApplyPlayerChoiceConsequences(sc, world, choices, fp, replayPrioritizedEnemyFactionId);

        if (isEnding)
        {
            foreach (var n in world.Nodes)
            {
                n.Owner = world.PlayerFactionId;
                n.Flashpoint = false;
                n.LossReason = null; n.RebelTraitorId = null;
                n.IsDeepStrike = false;
                n.DeepStrikeKind = null;
            }
            foreach (var k in world.TerritoryMap.Keys.ToList())
                world.TerritoryMap[k] = world.PlayerFactionId;
            world.EndingReached = true;
            world.CampaignPhase = "ending";
            world.SelectedNodeId = null;
            res.Message = "전 지역을 통일했습니다!";
            AppendChronicleTurn(sc, world, chronicle, fp, durationFormatted, apm, enemyOrders, res);
            // The account's own files (before T048 these went to the default local user's).
            SaveWorldState(workspaceRoot, world, userId);
            SaveChoices(workspaceRoot, choices, userId);
            SaveChronicle(workspaceRoot, chronicle, userId);
            return res;
        }

        if (sectorJustCleared)
        {
            int clearedSector = world.CompletedMissions / InfiniteSectorSize;
            string prevContLabel = !string.IsNullOrWhiteSpace(world.CurrentContinentName)
                ? $"{world.CurrentPlanetName} — {world.CurrentContinentName}"
                : $"전장 #{clearedSector}";
            world.CurrentContinentIndex++;
            var (nextPlanet, nextCont) = ResolvePlanetContinentByIndex(sc, world.CurrentContinentIndex);
            world.CurrentPlanetName = nextPlanet;
            world.CurrentContinentName = nextCont;
            string nextContLabel = !string.IsNullOrWhiteSpace(nextCont)
                ? $"{nextPlanet} — {nextCont}"
                : $"전장 #{clearedSector + 1}";

            // The next continent's own map (T048): its cities, routes and regions at their starting owners, while the
            // hero, diplomacy, choices and chronicle go on. Without a usable file, the scenario.json map again.
            var baseSc = LoadScenario(workspaceRoot, sc.Id) ?? sc;
            var nextSc = ScenarioForContinent(workspaceRoot, baseSc, world.CurrentContinentIndex);
            // T133: a campaign that drew its start draws each continent too (its seed and the continent's index);
            // one saved before T133 (seed 0) gets the continent's written owners as before.
            var (nextNodes, nextKind, nextFirstId) = PlanStart(baseSc, nextSc, world.PlayerRace, world.PlayerFactionId,
                world.StartSeed > 0 ? ContinentSeed(world.StartSeed, world.CurrentContinentIndex) : 0, firstContinent: false);
            world.Nodes = nextNodes;
            if (world.StartSeed > 0) world.StartLayout = nextKind;
            world.TerritoryMap = new Dictionary<string, string>(nextSc.TerritoryMap, StringComparer.OrdinalIgnoreCase);
            world.TriggeredEvents.Clear();
            world.ArrivalGrace.Clear();
            RebuildTerritoryMapBasic(nextSc, world);
            // The first battle: an enemy city on the player's border (continents 1~57 name no flashpoint).
            if (nextFirstId != null)
            {
                world.SelectedNodeId = nextFirstId;
                res.NextSelectedNodeId = nextFirstId;
            }
            world.CampaignPhase = "needs_next_mission";
            res.WorldEvents.Add($"{prevContLabel} 정복 완료 — 다음 원정지 [{nextContLabel}] 상륙 개시!");
            if (nextKind == "varied") res.WorldEvents.Add(StartLayoutSummary(nextSc, world));
            res.Message = $"{prevContLabel}을(를) 완전히 정복했습니다! 이제 다음 대륙 [{nextContLabel}] 정복 원정을 개시합니다.".Replace("을(를)", "을");
            AppendChronicleTurn(sc, world, chronicle, fp, durationFormatted, apm, enemyOrders, res);
            SaveWorldState(workspaceRoot, world, userId);
            SaveChoices(workspaceRoot, choices, userId);
            SaveChronicle(workspaceRoot, chronicle, userId);
            return res;
        }

        // 2. Normal Turn Territory Resolution (Strict Monochromatic Graph Cascade)
        if (fp != null)
        {
            string defendingFactionId = fp.Owner;
            bool wasDeepStrike = fp.IsDeepStrike;
            bool wasAllyRescue = string.Equals(world.CurrentMission?.MissionType, "ally_rescue_defense", StringComparison.OrdinalIgnoreCase);

            foreach (var n in world.Nodes)
            {
                n.IsDeepStrike = false;
                n.DeepStrikeKind = null;
            }

            int remainingMissions = Math.Max(0, effLimit - completedInSector);
            int totalEnemiesBefore = world.Nodes.Count(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
            int defEnemiesBefore = world.Nodes.Count(n => n.Owner.Equals(defendingFactionId, StringComparison.OrdinalIgnoreCase));

            string? protectedBossId = !string.IsNullOrWhiteSpace(sc.FinalBossFactionId)
                && !sc.FinalBossFactionId.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)
                ? sc.FinalBossFactionId
                : null;
            bool otherNonBossAliveBefore = protectedBossId != null && world.Nodes.Any(n =>
                !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
                !n.Owner.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase));

            bool isHeldFinalBossCity = protectedBossId != null
                && defendingFactionId.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase)
                && defEnemiesBefore <= 1
                && otherNonBossAliveBefore;

            bool canCapturePrimary = totalEnemiesBefore > 1 && !isHeldFinalBossCity;
            bool primaryCaptured = false;

            // In ally_rescue_defense, rescuing an ally's city keeps it in the ally's hands and counter-captures an adjacent aggressor city!
            if (wasAllyRescue && !string.IsNullOrWhiteSpace(world.CurrentMission?.DiplomacyTargetFactionId))
            {
                string rescuedFacId = world.CurrentMission.DiplomacyTargetFactionId!;
                if (fp.Owner.Equals(rescuedFacId, StringComparison.OrdinalIgnoreCase))
                {
                    fp.LossReason = null; fp.RebelTraitorId = null;
                    res.WorldEvents.Add($"{GetFaction(sc, rescuedFacId).Name}의 {defById[fp.Id].Name} 거점을 성공적으로 구원했습니다!");
                    var adj = BuildAdjacency(sc);
                    var aggressorNode = world.Nodes.FirstOrDefault(n =>
                        adj[fp.Id].Contains(n.Id) &&
                        !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
                        !n.Owner.Equals(rescuedFacId, StringComparison.OrdinalIgnoreCase))
                        ?? world.Nodes.FirstOrDefault(n =>
                            !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
                            !n.Owner.Equals(rescuedFacId, StringComparison.OrdinalIgnoreCase));

                    if (aggressorNode != null && canCapturePrimary)
                    {
                        string aggFacId = aggressorNode.Owner;
                        int aggCount = world.Nodes.Count(x => x.Owner.Equals(aggFacId, StringComparison.OrdinalIgnoreCase));
                        bool aggIsHeldBoss = protectedBossId != null
                            && aggFacId.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase)
                            && aggCount <= 1;
                        if (!aggIsHeldBoss)
                        {
                            aggressorNode.Owner = world.PlayerFactionId;
                            aggressorNode.LossReason = null; aggressorNode.RebelTraitorId = null;
                            res.CapturedNodeIds.Add(aggressorNode.Id);
                            res.CapturedNodeNames.Add(defById[aggressorNode.Id].Name);
                            // Re-target cascade strictly to the aggressor faction, NEVER the rescued ally!
                            fp = aggressorNode;
                            defendingFactionId = aggFacId;
                            defEnemiesBefore = aggCount;
                            primaryCaptured = true;
                        }
                    }
                }
                else if (canCapturePrimary)
                {
                    fp.Owner = world.PlayerFactionId;
                    fp.LossReason = null; fp.RebelTraitorId = null;
                    res.CapturedNodeIds.Add(fp.Id);
                    res.CapturedNodeNames.Add(defById[fp.Id].Name);
                    primaryCaptured = true;
                }
            }
            else if (wasDeepStrike)
            {
                if (canCapturePrimary && rng.NextDouble() < 0.35)
                {
                    fp.Owner = world.PlayerFactionId;
                    fp.LossReason = null; fp.RebelTraitorId = null;
                    res.CapturedNodeIds.Add(fp.Id);
                    res.CapturedNodeNames.Add(defById[fp.Id].Name);
                    primaryCaptured = true;
                }
            }
            else if (canCapturePrimary)
            {
                fp.Owner = world.PlayerFactionId;
                fp.LossReason = null; fp.RebelTraitorId = null;
                res.CapturedNodeIds.Add(fp.Id);
                res.CapturedNodeNames.Add(defById[fp.Id].Name);
                primaryCaptured = true;
            }
            fp.Flashpoint = false;

            int defRemainingAfterPrimary = world.Nodes.Count(n => n.Owner.Equals(defendingFactionId, StringComparison.OrdinalIgnoreCase));
            if (primaryCaptured && defEnemiesBefore > 0 && defRemainingAfterPrimary == 0)
            {
                var elimFac = GetFaction(sc, defendingFactionId);
                res.EliminatedFactionId = defendingFactionId;
                res.EliminatedFactionName = elimFac.Name;
                res.EliminatedFactionRace = elimFac.Race;
            }

            // Monochromatic Same-Faction Cascade
            if (primaryCaptured && remainingMissions >= 1)
            {
                int totalEnemiesNow = world.Nodes.Count(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
                int minEnemiesToPreserve = Math.Max(1, Math.Min(totalEnemiesNow, remainingMissions));
                int maxSafeExtra = Math.Max(0, totalEnemiesNow - minEnemiesToPreserve);

                if (maxSafeExtra > 0)
                {
                    var sameFactionPool = GetSameFactionCascadeCandidates(sc, world, fp, defendingFactionId);
                    bool isPenultimate = remainingMissions == 1;
                    double p = effLimit <= 2 ? 1.0 : Math.Clamp((double)(completedInSector - 1) / Math.Max(1, effLimit - 2), 0.0, 1.0);
                    var aliveFactionsNow = GetAliveEnemyFactionCounts(world);

                    int desiredExtra = isPenultimate
                        ? maxSafeExtra
                        : (completedInSector <= 1 || p < 0.30)
                            ? 0
                            : p < 0.62
                                ? Math.Max(0, (int)Math.Round(maxSafeExtra * 0.32))
                                : Math.Max(1, (int)Math.Round(maxSafeExtra * 0.55));

                    int toFlip = Math.Min(desiredExtra, Math.Min(maxSafeExtra, sameFactionPool.Count));

                    if (world.ArrivalGrace.ContainsKey(defendingFactionId) && !isPenultimate && effLimit > 5 && remainingMissions >= 2)
                    {
                        if (sameFactionPool.Count >= 1) toFlip = 0;
                        world.ArrivalGrace.Remove(defendingFactionId);
                    }

                    bool otherNonBossAliveNow = protectedBossId != null && world.Nodes.Any(n =>
                        !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
                        !n.Owner.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase));

                    if (protectedBossId != null && defendingFactionId.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase)
                        && (otherNonBossAliveNow || remainingMissions >= 1) && sameFactionPool.Count >= 1 && toFlip >= sameFactionPool.Count)
                    {
                        toFlip = sameFactionPool.Count - 1;
                    }

                    if (!isPenultimate && remainingMissions >= 2 && sameFactionPool.Count >= 1 && toFlip >= sameFactionPool.Count)
                        toFlip = sameFactionPool.Count - 1;

                    if (isPenultimate && aliveFactionsNow.Count <= 1 && sameFactionPool.Count >= 1 && toFlip >= sameFactionPool.Count)
                        toFlip = sameFactionPool.Count - 1;

                    for (int i = 0; i < toFlip; i++)
                    {
                        var c = sameFactionPool[i];
                        c.Owner = world.PlayerFactionId;
                        c.Flashpoint = false;
                        c.LossReason = null; c.RebelTraitorId = null;
                        res.CapturedNodeIds.Add(c.Id);
                        res.CapturedNodeNames.Add(defById[c.Id].Name);
                    }

                    if (res.EliminatedFactionId == null && world.Nodes.Count(n => n.Owner.Equals(defendingFactionId, StringComparison.OrdinalIgnoreCase)) == 0)
                    {
                        var elimFac = GetFaction(sc, defendingFactionId);
                        res.EliminatedFactionId = defendingFactionId;
                        res.EliminatedFactionName = elimFac.Name;
                        res.EliminatedFactionRace = elimFac.Race;
                    }
                }
            }

            // 3. Rare Counterattack / Rebellion (~5% total, disabled in final 2 turns)
            bool allowRandomEvents = isInfinite || remainingMissions >= 3;
            if (allowRandomEvents)
            {
                double roll = rng.NextDouble();
                string evType = roll < 0.03 ? "counterattack" : roll < 0.05 ? "rebellion" : "expansion";
                res.TerritoryEventType = evType;
                if (evType is "counterattack" or "rebellion")
                {
                    var adj = BuildAdjacency(sc);
                    var byId = world.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
                    var playerBorders = world.Nodes.Where(n =>
                        n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
                        !res.CapturedNodeIds.Contains(n.Id) &&
                        adj[n.Id].Any(nid => !byId[nid].Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))).ToList();
                    int playerTotal = world.Nodes.Count(n => n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
                    if (playerBorders.Count > 0 && playerTotal > 2)
                    {
                        var lost = playerBorders[rng.Next(playerBorders.Count)];
                        var adjEnemyFacs = adj[lost.Id]
                            .Select(nid => byId[nid].Owner)
                            .Where(o => !o.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
                            .Distinct(StringComparer.OrdinalIgnoreCase)
                            .ToList();
                        if (adjEnemyFacs.Count > 0)
                        {
                            string rivalId = adjEnemyFacs[rng.Next(adjEnemyFacs.Count)];
                            var rivalFac = GetFaction(sc, rivalId);
                            bool isSameRace = rivalFac.Race.Equals(world.PlayerRace, StringComparison.OrdinalIgnoreCase);
                            lost.Owner = rivalId;
                            // T121: a rebellion is raised by a turncoat faction of the player's race, backed by the
                            // neighbouring enemy; retaking the city is fought against that traitor.
                            var rebel = evType == "rebellion" && !isSameRace ? MissionComposition.RebelOf(sc, world, rng) : null;
                            lost.RebelTraitorId = rebel?.Id;
                            lost.LossReason = rebel != null
                                ? $"{rebel.Name}의 반란이 일어나 상실했습니다 ({rivalFac.Name}이(가) 뒤를 봐줍니다). 다시 제압해야 합니다."
                                : isSameRace
                                ? $"{rivalFac.Name}의 반란이 일어나 상실했습니다. 다시 제압해야 합니다."
                                : $"{rivalFac.Name}의 기습으로 탈환당했습니다. 다시 확보해야 합니다.";
                            res.WorldEvents.Add($"{defById[lost.Id].Name}: {lost.LossReason}");
                        }
                    }
                }
            }

            // 4. Independent AI-vs-AI Border War (~20% chance when >= 2 rival factions alive, recorded in war_chronicle!)
            if (allowRandomEvents && rng.NextDouble() < 0.20)
            {
                var adj = BuildAdjacency(sc);
                var byId = world.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
                var rivalEdges = new List<(NodeRuntimeState U, NodeRuntimeState V)>();
                var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var u in world.Nodes)
                {
                    if (u.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)) continue;
                    foreach (var vid in adj[u.Id])
                    {
                        var v = byId[vid];
                        if (v.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) || v.Owner.Equals(u.Owner, StringComparison.OrdinalIgnoreCase))
                            continue;
                        string key = string.Compare(u.Id, v.Id, StringComparison.OrdinalIgnoreCase) < 0 ? $"{u.Id}|{v.Id}" : $"{v.Id}|{u.Id}";
                        if (seen.Add(key)) rivalEdges.Add((u, v));
                    }
                }

                if (rivalEdges.Count > 0)
                {
                    var (u, v) = rivalEdges[rng.Next(rivalEdges.Count)];
                    // Stronger faction slightly favored to press weaker rival
                    int uCnt = world.Nodes.Count(x => x.Owner.Equals(u.Owner, StringComparison.OrdinalIgnoreCase));
                    int vCnt = world.Nodes.Count(x => x.Owner.Equals(v.Owner, StringComparison.OrdinalIgnoreCase));
                    var (winner, loser) = (uCnt >= vCnt && rng.NextDouble() < 0.65) ? (u, v) : (v, u);

                    // Do not eliminate a 1-city rival or protected boss offscreen
                    int loserCount = world.Nodes.Count(x => x.Owner.Equals(loser.Owner, StringComparison.OrdinalIgnoreCase));
                    bool loserProtected = (protectedBossId != null && loser.Owner.Equals(protectedBossId, StringComparison.OrdinalIgnoreCase) && loserCount <= 2)
                                          || world.ArrivalGrace.ContainsKey(loser.Owner);

                    if (loserCount > 1 && !loserProtected)
                    {
                        var winFac = GetFaction(sc, winner.Owner);
                        var loseFac = GetFaction(sc, loser.Owner);
                        string nodeTitle = defById[loser.Id].Name;
                        loser.Owner = winner.Owner; loser.RebelTraitorId = null;
                        loser.LossReason = $"최근 {AiMissionDirector.KoJosa(winFac.Name, "이/가")} {loseFac.Name}에게서 점령했습니다.";
                        string aiLog = $"{AiMissionDirector.KoJosa(winFac.Name, "이/가")} {loseFac.Name}의 {AiMissionDirector.KoJosa(nodeTitle, "을/를")} 침공해 점령했습니다.";
                        res.AiWarEvents.Add(aiLog);
                        AdjustDiplomacy(sc, world, winner.Owner, loseFac.Id, -12, $"{nodeTitle} 침공 교전");
                    }
                }
            }

            // 5. Historical Timeline Events (Absorptions & Arrivals like Protoss 1/3 Arrival)
            if (sc.HistoricalEvents.Count > 0 && effLimit > 0)
            {
                double prog = (double)completedInSector / effLimit;
                foreach (var ev in sc.HistoricalEvents)
                {
                    if (world.TriggeredEvents.Contains(ev.Id)) continue;
                    if (prog < ev.MinProgress) continue;

                    world.TriggeredEvents.Add(ev.Id);
                    bool changed = false;
                    foreach (var abs in ev.Absorptions)
                    {
                        if (abs.From.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)) continue;
                        foreach (var n in world.Nodes)
                        {
                            if (n.Owner.Equals(abs.From, StringComparison.OrdinalIgnoreCase))
                            {
                                n.Owner = abs.To; n.RebelTraitorId = null;
                                changed = true;
                            }
                        }
                    }
                    foreach (var arr in ev.Arrivals)
                    {
                        if (string.IsNullOrWhiteSpace(arr.FactionId) || arr.FactionId.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
                            continue;
                        if (world.Nodes.Any(n => n.Owner.Equals(arr.FactionId, StringComparison.OrdinalIgnoreCase)))
                            continue;

                        int maxSpawn = Math.Max(1, arr.Count);
                        var spawned = new List<string>();
                        foreach (var prefId in ArrivalOrder(world, ev.Id, arr))   // T133: shuffled by the seed when the layout was drawn
                        {
                            if (spawned.Count >= maxSpawn) break;
                            var cand = world.Nodes.FirstOrDefault(n => n.Id.Equals(prefId, StringComparison.OrdinalIgnoreCase) && !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
                            if (cand != null)
                            {
                                cand.Owner = arr.FactionId;
                                cand.LossReason = null; cand.RebelTraitorId = null;
                                spawned.Add(cand.Id);
                            }
                        }
                        if (spawned.Count < maxSpawn)
                        {
                            foreach (var cand in world.Nodes.Where(n => !n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) && !spawned.Contains(n.Id)))
                            {
                                if (spawned.Count >= maxSpawn) break;
                                cand.Owner = arr.FactionId;
                                cand.LossReason = null; cand.RebelTraitorId = null;
                                spawned.Add(cand.Id);
                            }
                        }
                        if (spawned.Count > 0)
                        {
                            world.ArrivalGrace[arr.FactionId] = Math.Max(1, world.CompletedMissions);
                            changed = true;
                            res.MajorEventTitle = ev.Title;
                            res.MajorEventTheme = GetFaction(sc, arr.FactionId).Race.ToLowerInvariant();
                        }
                    }

                    if (changed)
                    {
                        string evMsg = ev.Year.HasValue ? $"[{ev.Year.Value}년] {ev.Title}" : $"⚡ {ev.Title}";
                        res.WorldEvents.Add(evMsg);
                    }
                }
            }

            // 6. Optional Deep-Strike Opportunity (~8% chance on interior enemy nodes)
            if (allowRandomEvents)
            {
                var interior = GetInteriorEnemies(sc, world);
                if (interior.Count > 0 && rng.NextDouble() < 0.08)
                {
                    var target = interior[rng.Next(interior.Count)];
                    target.IsDeepStrike = true;
                    target.DeepStrikeKind = rng.NextDouble() < 0.5 ? "특수 침투 · 암살/파괴" : "공수부대 · 상륙작전";
                }
            }
        }

        RebuildTerritoryMapBasic(sc, world);

        // Pick next default flashpoint
        var nextCandidates = GetSelectableCandidates(sc, world);
        var nextFp = nextCandidates.FirstOrDefault();
        foreach (var n in world.Nodes) n.Flashpoint = nextFp != null && n.Id == nextFp.Id;
        world.SelectedNodeId = nextFp?.Id;
        res.NextSelectedNodeId = nextFp?.Id;
        world.LastTerritoryEvent = res.TerritoryEventType;
        world.CampaignPhase = "needs_next_mission";

        AppendChronicleTurn(sc, world, chronicle, fp, durationFormatted, apm, enemyOrders, res);

        res.Message = res.WorldEvents.Count > 0
            ? $"{string.Join("\n", res.WorldEvents)}\n전장 상황이 업데이트되었습니다. 지도에 표시된 전장 중 다음 전장을 선택한 뒤 '다음 미션 생성' 버튼을 눌러주세요."
            : "전장 상황이 업데이트되었습니다. 지도에 표시된 전장 중 다음 전장을 선택한 뒤 '다음 미션 생성' 버튼을 눌러주세요.";

        SaveWorldState(workspaceRoot, world, userId);
        SaveChoices(workspaceRoot, choices, userId);
        SaveChronicle(workspaceRoot, chronicle, userId);
        return res;
    }

    private static void ApplyPlayerChoiceConsequences(
        ScenarioDefinition sc,
        CampaignWorldState world,
        PlayerChoiceLedger choices,
        NodeRuntimeState? foughtNode,
        string? replayPrioritizedEnemyFactionId)
    {
        var cm = world.CurrentMission;
        if (cm == null) return;

        var defNode = foughtNode != null ? sc.Nodes.FirstOrDefault(n => n.Id == foughtNode.Id) : null;
        string nodeName = defNode?.Name ?? cm.NodeName;
        var tags = new List<string>();
        if (!string.IsNullOrWhiteSpace(cm.ChoiceTag)) tags.Add(cm.ChoiceTag!);

        string dipSummary = "";
        string effSummary = "";
        string? rejectedAlt = null;

        // Check if an ally_rescue_defense offer was available this turn and the player skipped it!
        var skippedRescue = world.CurrentTurnPlan?.MissionOffers
            .FirstOrDefault(o =>
                o.MissionType.Equals("ally_rescue_defense", StringComparison.OrdinalIgnoreCase) &&
                !o.NodeId.Equals(cm.NodeId, StringComparison.OrdinalIgnoreCase));

        if (skippedRescue != null && !string.IsNullOrWhiteSpace(skippedRescue.DiplomacyTargetFactionId))
        {
            string abandonedId = skippedRescue.DiplomacyTargetFactionId!;
            string abandonedName = GetFaction(sc, abandonedId).Name;
            tags.Add("ABANDONED_ALLY");
            AdjustDiplomacy(sc, world, world.PlayerFactionId, abandonedId, -28, $"{world.TurnNumber}턴에 {skippedRescue.NodeName} 구원 요청을 외면함");
            rejectedAlt = $"{skippedRescue.NodeName} ({abandonedName} 구원전) 포기";
            dipSummary = $"{abandonedName} 신뢰도 -28 (구원 외면)";
        }

        // Apply direct diplomacy impact from the chosen offer (skip if either faction is noDiplomacy)
        if (!string.IsNullOrWhiteSpace(cm.DiplomacyTargetFactionId) && cm.DiplomacyDelta != 0
            && !IsNoDiplomacyFaction(sc, world.PlayerFactionId)
            && !IsNoDiplomacyFaction(sc, cm.DiplomacyTargetFactionId))
        {
            string targetId = cm.DiplomacyTargetFactionId!;
            string targetName = GetFaction(sc, targetId).Name;
            bool isBetray = cm.ChoiceTag?.Contains("BETRAY", StringComparison.OrdinalIgnoreCase) == true;
            string note = cm.MissionType == "ally_rescue_defense"
                ? $"{world.TurnNumber}턴 {nodeName}에서 동맹을 구원함"
                : isBetray
                    ? $"{world.TurnNumber}턴 {nodeName}에서 동맹 세력을 배신하고 공격함"
                    : $"{world.TurnNumber}턴 {nodeName} 교전 결과";
            AdjustDiplomacy(sc, world, world.PlayerFactionId, targetId, cm.DiplomacyDelta, note, markBetrayed: isBetray);
            string sign = cm.DiplomacyDelta > 0 ? "+" : "";
            string part = $"{targetName} 신뢰도 {sign}{cm.DiplomacyDelta}";
            dipSummary = string.IsNullOrWhiteSpace(dipSummary) ? part : $"{dipSummary} / {part}";
        }

        // Handle 3-way replay focus detection
        if (cm.MissionType.Equals("three_way_choice", StringComparison.OrdinalIgnoreCase)
            && !string.IsNullOrWhiteSpace(replayPrioritizedEnemyFactionId)
            && !IsNoDiplomacyFaction(sc, world.PlayerFactionId))
        {
            // T124: a side may be a turncoat faction (T121/T122), which exists only in the mission: it is named, but it
            // has no relations and leaves no choice tag; diplomacy changes only between map factions.
            string focusId = replayPrioritizedEnemyFactionId;
            string crushedName = SideName(sc, focusId);
            bool focusOnMap = IsMapFaction(sc, focusId);
            if (focusOnMap)
            {
                tags.Add($"FOCUSED_{focusId.ToUpperInvariant()}");
                AdjustDiplomacy(sc, world, world.PlayerFactionId, focusId, -20, $"{nodeName} 3파전에서 집중 격파당함");
            }
            var otherEnemy = cm.SlotFactionIds.Values.FirstOrDefault(fid =>
                !fid.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) &&
                !fid.Equals(focusId, StringComparison.OrdinalIgnoreCase));
            if (!string.IsNullOrWhiteSpace(otherEnemy) && IsMapFaction(sc, otherEnemy) && !IsNoDiplomacyFaction(sc, otherEnemy))
            {
                string sparedName = SideName(sc, otherEnemy);
                AdjustDiplomacy(sc, world, world.PlayerFactionId, otherEnemy, +12, $"{nodeName} 3파전에서 직접 충돌을 피함");
                dipSummary = $"{crushedName} 집중 격파 / {sparedName} 경계 완화";
            }
            else if (!focusOnMap)
                dipSummary = string.IsNullOrWhiteSpace(dipSummary) ? $"{crushedName} 집중 격파" : $"{dipSummary} / {crushedName} 집중 격파";
        }

        // Apply strategic active effects!
        if (cm.MissionType.Equals("resource_quota", StringComparison.OrdinalIgnoreCase) ||
            (defNode != null && defNode.StrategicTags.Contains("resource")))
        {
            tags.Add("SEIZED_RESOURCE_HUB");
            world.ActiveEffects.Add(new ActiveCampaignEffect
            {
                Id = $"res_{cm.NodeId}_{world.TurnNumber}",
                Label = $"{nodeName} 자원 보급선",
                Description = $"{nodeName} 자원 거점 확보 효과: 다음 2턴간 미네랄 +250, 가스 +120 추가 지급",
                BonusStartOre = 250,
                BonusStartGas = 120,
                RemainingTurns = 2,
                CreatedTurn = world.TurnNumber
            });
            effSummary = "다음 2턴 시작 자원 +250/+120";
        }
        else if (cm.MissionType.Equals("ally_rescue_defense", StringComparison.OrdinalIgnoreCase))
        {
            tags.Add("RESCUED_ALLY");
            world.ActiveEffects.Add(new ActiveCampaignEffect
            {
                Id = $"ally_sup_{world.TurnNumber}",
                Label = "동맹 지원 부대 합류",
                Description = $"{nodeName} 구원의 보답으로 다음 2턴간 아군 증원 부대와 보급 자원(+150)이 지원됩니다.",
                BonusStartOre = 150,
                BonusStartGas = 75,
                ExtraRescueSquad = true,
                RemainingTurns = 2,
                CreatedTurn = world.TurnNumber
            });
            effSummary = "다음 2턴 동맹 증원 부대 + 자원 지원";
        }
        else if (cm.MissionType.Equals("timed_raid", StringComparison.OrdinalIgnoreCase) ||
                 cm.MissionType.Equals("assassination", StringComparison.OrdinalIgnoreCase))
        {
            tags.Add("STRATEGIC_DECAPITATION");
            world.ActiveEffects.Add(new ActiveCampaignEffect
            {
                Id = $"raid_spoils_{world.TurnNumber}",
                Label = $"{nodeName} 기습 전리품",
                Description = $"신속 기습 성공으로 적 보급고를 노획했습니다. 다음 턴 시작 미네랄 +200 지급.",
                BonusStartOre = 200,
                BonusStartGas = 100,
                RemainingTurns = 1,
                CreatedTurn = world.TurnNumber
            });
            effSummary = "다음 1턴 노획 자원 +200/+100";
        }

        if (tags.Count > 0 || !string.IsNullOrWhiteSpace(dipSummary) || !string.IsNullOrWhiteSpace(effSummary))
        {
            choices.Choices.Add(new PlayerChoiceRecord
            {
                Turn = world.TurnNumber,
                MissionId = cm.Id,
                ChosenNodeId = cm.NodeId,
                ChosenNodeName = nodeName,
                MissionType = cm.MissionType,
                Tags = tags.Distinct(StringComparer.OrdinalIgnoreCase).ToList(),
                Summary = $"{nodeName}에서 '{GetMissionTypeLabelKo(cm.MissionType)}' 작전을 선택해 승리했습니다.",
                RejectedAlternative = rejectedAlt,
                DiplomacyEffect = dipSummary,
                StrategicEffect = effSummary,
                TimestampUtc = DateTime.UtcNow.ToString("o")
            });
        }
    }
}
