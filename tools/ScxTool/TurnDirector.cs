using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using System.Text.RegularExpressions;

namespace ScxTool;

/// <summary>
/// Holistic 1-Call-Per-Turn Organic AI Campaign Director.
/// Assembles the 5 Canonical Context Documents:
///   1. docs/GLOBAL_CAMPAIGN_RULES.md
///   2. scenarios/{id}/SCENARIO.md + scenario.json doctrines
///   3. campaign/scenarios/{id}/player_choices.json + diplomacy + activeEffects
///   4. campaign/scenarios/{id}/war_chronicle.json (eraSummaries + recentTurns)
///   5. MapTopologyAnalyzer MapSituationReport (+ optional 640x370 PNG map snapshot)
/// Generates a cohesive TurnPlan (worldSituation + branching missionOffers[]), validates & repairs
/// through DirectorGuardrails, and falls back seamlessly to FallbackTurnDirector offline.
/// </summary>
public static class TurnDirector
{
    private static readonly JsonSerializerOptions ReadJson = new()
    {
        PropertyNameCaseInsensitive = true,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver()
    };

    private static readonly HashSet<string> ValidMissionTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "annihilation",
        "ally_rescue_defense",
        "timed_raid",
        "survival",
        "resource_quota",
        "assassination",
        "three_way_choice",
        "commando"
    };

    private static readonly string[] ForbiddenCanonNames =
    {
        "레이너", "케리건", "제라툴", "피닉스", "태사다르", "알다리스", "멩스크", "아르타니스", "듀갈", "스투코프", "오버마인드",
        "Raynor", "Kerrigan", "Zeratul", "Fenix", "Tassadar", "Aldaris", "Mengsk", "Artanis", "DuGalle", "Stukov"
    };

    private sealed class LlmTurnPlanPayload
    {
        public string? WorldSituationTitle { get; set; }
        public string? WorldSituationSummary { get; set; }
        public string? WorldSituationTheme { get; set; }
        public bool IsMajorEvent { get; set; }
        public List<LlmMissionOfferPayload>? MissionOffers { get; set; }
    }

    private sealed class LlmMissionOfferPayload
    {
        public string? NodeId { get; set; }
        public string? Title { get; set; }
        public string? MissionType { get; set; }
        public string? ArchetypeLabel { get; set; }
        public string? Tone { get; set; }
        public string? Overview { get; set; }
        public string? ChoiceTag { get; set; }
        public string? DiplomacyTargetFactionId { get; set; }
        public int DiplomacyDelta { get; set; }
        public string? DiplomacyPreview { get; set; }
        public string? EffectPreview { get; set; }
        public string? AlliedCpuRace { get; set; }
        public string? AllianceLabel { get; set; }
        public string? TargetHeroLabel { get; set; }
    }

    private static readonly Dictionary<char, char> TitleBrackets = new()
    {
        ['('] = ')', ['['] = ']', ['{'] = '}', ['<'] = '>', ['「'] = '」', ['『'] = '』', ['《'] = '》', ['〈'] = '〉', ['【'] = '】', ['“'] = '”', ['‘'] = '’'
    };

    /// <summary>
    /// A world-situation title of at most maxLen characters (T052 item 8, from T053): a longer one is cut before a
    /// bracket that would be left open, else at the last space when there is one in its second half, and ends with "…".
    /// </summary>
    internal static string ClipTitle(string title, int maxLen)
    {
        string s = title.Trim();
        if (s.Length <= maxLen || maxLen < 2) return s;
        string cut = s[..(maxLen - 1)];
        var open = new Stack<(char Close, int At)>();
        for (int i = 0; i < cut.Length; i++)
        {
            if (TitleBrackets.TryGetValue(cut[i], out char close)) open.Push((close, i));
            else if (open.Count > 0 && cut[i] == open.Peek().Close) open.Pop();
        }
        string tail = "";
        var outer = open.Count > 0 ? open.MinBy(o => o.At) : default;
        if (open.Count > 0 && outer.At > 0) cut = cut[..outer.At];
        else
        {
            if (open.Count > 0)
            {
                // the whole title is in brackets: it keeps its closing bracket after the ellipsis, and a bracket
                // opened inside it is cut before
                tail = outer.Close.ToString();
                cut = cut[..^1];
                var inner = open.Where(o => o.At > 0 && o.At < cut.Length).Select(o => o.At).ToList();
                if (inner.Count > 0) cut = cut[..inner.Min()];
            }
            if (tail.Length == 0 || !open.Any(o => o.At > 0))
            {
                int space = cut.LastIndexOf(' ');
                if (space >= maxLen / 2) cut = cut[..space];
            }
        }
        cut = cut.TrimEnd(' ', ',', '·', ':', '-', '—', '/');
        return cut + "…" + tail;
    }

    public static TurnPlan GenerateTurnPlan(
        string workspaceRoot,
        CampaignServer.ServerSettings settings,
        ScenarioDefinition sc,
        CampaignWorldState world,
        PlayerChoiceLedger choices,
        WarChronicle chronicle,
        string? mapImageBase64Png = null,
        string? majorEventHint = null)
    {
        var plan = GenerateTurnPlanCore(workspaceRoot, settings, sc, world, choices, chronicle, mapImageBase64Png, majorEventHint);
        // T121: who each offer fights (vs_other, mirror, ffa, coalition), the same with or without AI.
        MissionComposition.Apply(sc, world, plan, DifficultyRules.Load(workspaceRoot));
        return plan;
    }

    private static TurnPlan GenerateTurnPlanCore(
        string workspaceRoot,
        CampaignServer.ServerSettings settings,
        ScenarioDefinition sc,
        CampaignWorldState world,
        PlayerChoiceLedger choices,
        WarChronicle chronicle,
        string? mapImageBase64Png = null,
        string? majorEventHint = null)
    {
        var report = MapTopologyAnalyzer.Analyze(sc, world);
        var fallback = GenerateFallbackPlan(sc, world, choices, chronicle, report, majorEventHint);

        // T102: the AI quality tier picks the model ("none" = the built-in plan)
        var route = AiQuality.For(settings, AiQuality.Use.TurnPlan);
        string provider = route.Provider, model = route.Model;
        if (!route.Calls || report.Candidates.Count == 0)
            return fallback;

        if (provider != "ollama" && string.IsNullOrWhiteSpace(settings.AiApiKey))
            return fallback;

        try
        {
            string? imageToSend = (settings.AiSendMapImage && provider != "ollama") ? mapImageBase64Png : null;
            string systemPrompt = BuildDirectorSystemPrompt();
            string userPrompt = BuildFiveDocumentContextPrompt(workspaceRoot, sc, world, choices, chronicle, report, majorEventHint, !string.IsNullOrWhiteSpace(imageToSend));

            string raw = AiMissionDirector.CallProviderRawAsync(
                provider, model, settings.AiApiKey, settings.AiBaseUrl,
                systemPrompt, userPrompt, imageToSend, maxOutputTokens: 2600,
                thinkingLevel: route.Thinking, purpose: "turn plan")
                .GetAwaiter().GetResult();

            string cleaned = AiMissionDirector.ExtractJsonObject(raw);
            var parsed = JsonSerializer.Deserialize<LlmTurnPlanPayload>(cleaned, ReadJson);
            if (parsed == null || string.IsNullOrWhiteSpace(parsed.WorldSituationSummary))
            {
                Console.WriteLine($"[AI 경고] 전황 분석 AI({provider}/{model})의 응답 형식이 잘못되어 내장 템플릿 사용");
                return fallback;
            }

            return ValidateAndRepair(sc, world, report, parsed, fallback, provider, model, !string.IsNullOrWhiteSpace(imageToSend));
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[AI 경고] 전황 분석 AI 실패({provider}/{model}) → 내장 템플릿 사용: {ex.Message}");
            return fallback;
        }
    }

    // ========================================================================
    // 5-Document Context Bundle Assembler
    // ========================================================================

    private static string BuildDirectorSystemPrompt() =>
        """
        You are the Organic Strategic Campaign Turn Director for StarCraft Infinity.
        At the start of each campaign turn, you read FIVE canonical intelligence documents (Global Rules, Scenario Doctrine, Player Choice & Diplomacy Ledger, War Chronicle, and Mathematical Map Topology Report + optional Map PNG) and perform ONE holistic strategic direction step:
          1) Synthesize a plausible, gripping turn-level strategic development ('worldSituation') directly caused by the current map geometry, faction power balance, diplomacy trust, and recent war history.
             Example: If Player (Terran) and Zerg are at parity while Protoss is isolated on 1 island city adjacent to Zerg, Zerg decides to wipe out weakened Protoss first -> giving the player meaningful branching choices across candidate cities (rescue Protoss with 'ally_rescue_defense' vs raid Zerg's exposed stronghold with 'timed_raid' vs strike Protoss!).
          2) Design a tailored, distinct MissionOffer for EVERY listed candidate city so each city represents a meaningful tactical/diplomatic choice.

        HARD RULES:
        1. Output ONLY a single valid JSON object with NO markdown fences or prose outside JSON.
        2. NEVER invent canon StarCraft characters (Raynor, Kerrigan, Zeratul, Fenix, Tassadar, Aldaris, Mengsk, Artanis, DuGalle, Stukov, Overmind).
        3. STRICT KOREAN SPEECH LEVEL (합쇼체 통일): EVERY sentence in 'worldSituationSummary' and each offer's 'overview' MUST end in polite formal Korean ('~합니다.', '~입니다.', '~하십시오.', '~바랍니다.'). NEVER mix plain endings ('~한다.', '~이다.', '~된다.').
        4. NEVER use mechanical parenthetical particles ('을(를)', '이(가)', '은(는)', '과(와)', '으로(로)').
        5. ONLY use nodeIds that appear verbatim in CANDIDATE CITIES. Produce one offer per candidate city.
        6. ONLY choose missionType from: ["annihilation", "ally_rescue_defense", "timed_raid", "survival", "resource_quota", "assassination", "three_way_choice", "commando"].
           - Use variety! Do NOT mark every city as 'annihilation' when tactical patterns (VULNERABLE_THIRD_PARTY, STRATEGIC_RESOURCE_CHOKE, DEEP_STRIKE_CORRIDOR, THREE_WAY_FLASHPOINT, ISLAND_LAST_STAND) justify richer mission types.
           - Use 'ally_rescue_defense' ONLY when a non-player third faction is alive and NOT marked Betrayed.
           - Use 'three_way_choice' ONLY when BattleType is 'three_way_junction' (3 distinct races colliding).
        7. NEVER mention unrelated historical events from other scenarios. Only mention a Historical Event if explicitly provided in the candidate metadata.
        8. NO NUMERIC OR MECHANICAL SPOILERS IN OVERVIEW: NEVER write numeric diplomacy deltas ('신뢰도 -6', '신뢰도 +30'), stat spoilers ('미네랄 +250'), or mechanical status blurbs ('적 방어선 붕괴 및 사기 저하') in 'overview', 'diplomacyPreview', or 'effectPreview'. Always set 'diplomacyPreview' and 'effectPreview' to empty string "". Focus 'overview' purely on immersive narrative & tactical mission goals.
        9. NO-DIPLOMACY PREDATOR FACTIONS: If the prompt states the player faction has NoDiplomacy=true (e.g. Earth Invasion Zerg), NEVER mention reputation, trust, alliances, or rescuing other factions — frame everything purely as ruthless independent extermination.
        10. NO MAP DIRECTIONS: never write compass directions or sides ('북부', '남쪽', '동서 방면', '정북 방향', 'northern') in 'worldSituationSummary', 'title' or 'overview'. A place name that has one in it is written as it is ('북부 여명 평원').
        11. JSON Schema:
        {
          "worldSituationTitle": "Short dramatic Korean headline (max 28 chars)",
          "worldSituationSummary": "2-3 crisp sentences in polite formal Korean explaining what the factions are doing this turn (110-220 chars)",
          "worldSituationTheme": "zerg | terran | protoss | neutral",
          "isMajorEvent": false,
          "missionOffers": [
            {
              "nodeId": "exact candidate nodeId",
              "title": "Korean mission title (max 32 chars)",
              "missionType": "one of the 8 valid types",
              "archetypeLabel": "Short Korean tactical label (4-14 chars)",
              "tone": "emerald | info | warn | danger",
              "overview": "2-3 crisp sentences in polite formal Korean detailing THIS city's tactical situation and objective WITHOUT numeric/mechanical spoilers (100-220 chars)",
              "choiceTag": "STANDARD_ADVANCE | RESCUE_ALLY | RAID_EXPOSED_CORE | BETRAY_ALLY | SEIZE_RESOURCE | DECAPITATE_COMMAND | THREE_WAY_GAMBIT | LAST_STAND_DEFENSE",
              "diplomacyTargetFactionId": "optional factionId affected internally (empty if player has NoDiplomacy)",
              "diplomacyDelta": 0,
              "diplomacyPreview": "",
              "effectPreview": "",
              "alliedCpuRace": "optional Terran|Zerg|Protoss ONLY if an allied AI partner fights with player, else ''",
              "allianceLabel": "optional coalition label or ''",
              "targetHeroLabel": "optional target boss title for assassination missions or ''"
            }
          ]
        }
        """;

    private static string BuildFiveDocumentContextPrompt(
        string workspaceRoot,
        ScenarioDefinition sc,
        CampaignWorldState world,
        PlayerChoiceLedger choices,
        WarChronicle chronicle,
        MapSituationReport report,
        string? majorEventHint,
        bool hasMapImage)
    {
        var sb = new StringBuilder();

        // DOC 1: Global Campaign Rules (compact excerpt)
        string globalRulesPath = Path.Combine(workspaceRoot, "docs", "GLOBAL_CAMPAIGN_RULES.md");
        if (File.Exists(globalRulesPath))
        {
            string rules = File.ReadAllText(globalRulesPath, Encoding.UTF8);
            sb.AppendLine("=== [DOC 1] GLOBAL CAMPAIGN RULES ===");
            sb.AppendLine(rules.Length > 1800 ? rules[..1800] : rules);
            sb.AppendLine();
        }

        // DOC 2: Scenario Doctrine & Lore
        sb.AppendLine($"=== [DOC 2] SCENARIO DOCTRINE: {sc.Name} ({sc.Id}) ===");
        sb.AppendLine($"Description: {sc.Description}");
        if (sc.RaceStorylines.TryGetValue(world.PlayerRace, out var sl))
        {
            sb.AppendLine($"Player Race Storyline Goal ({world.PlayerRace}): {sl.GoalShort}");
            if (!string.IsNullOrWhiteSpace(sl.MissionDirective))
                sb.AppendLine($"Directive: {sl.MissionDirective}");
            if (!string.IsNullOrWhiteSpace(sl.VsTerranDirective))
                sb.AppendLine($"Special Rule vs Terran: {sl.VsTerranDirective}");
        }
        sb.AppendLine("Factions & Doctrines:");
        foreach (var fac in sc.Factions.Where(f => !f.Minor || world.Nodes.Any(n => n.Owner == f.Id)))
        {
            sb.AppendLine($"- {fac.Id} ({fac.Name}, {fac.Race}): {fac.Doctrine} | FinalGoal: {fac.FinalGoal}");
        }
        // The scenario document by importance (factions, timeline, characters), never its author line (T056).
        string md = ScenarioLore.Load(workspaceRoot, StrategicMapEngine.SanitizeId(sc.Id), 4000);
        if (md.Length > 0)
        {
            sb.AppendLine("Scenario Lore Reference:");
            sb.AppendLine(md);
        }
        sb.AppendLine();

        // DOC 3: Player Choices, Diplomacy Matrix & Active Effects
        sb.AppendLine("=== [DOC 3] PLAYER CHOICES, DIPLOMACY & ACTIVE EFFECTS ===");
        bool playerNoDip = StrategicMapEngine.IsNoDiplomacyFaction(sc, world.PlayerFactionId);
        if (playerNoDip)
        {
            sb.AppendLine("PLAYER FACTION RULE (NoDiplomacy=true): This faction NEVER builds trust, NEVER forms alliances, and NEVER cares about other factions' reputation. Do NOT mention trust, diplomacy, or rescuing allies. Focus 100% on independent total annihilation.");
        }
        else
        {
            sb.AppendLine("Current Diplomacy Matrix (for internal narrative continuity only — DO NOT print numeric trust values in overview):");
            foreach (var d in world.Diplomacy)
            {
                if (StrategicMapEngine.IsNoDiplomacyFaction(sc, d.FactionA) || StrategicMapEngine.IsNoDiplomacyFaction(sc, d.FactionB))
                    continue;
                string nA = StrategicMapEngine.GetFaction(sc, d.FactionA).Name;
                string nB = StrategicMapEngine.GetFaction(sc, d.FactionB).Name;
                sb.AppendLine($"- {nA}({d.FactionA}) <-> {nB}({d.FactionB}): Status={d.Status} ({d.LastNote})");
            }
        }
        if (world.ActiveEffects.Count > 0)
        {
            sb.AppendLine("Active Campaign Effects:");
            foreach (var ef in world.ActiveEffects)
                sb.AppendLine($"- {ef.Label}: {ef.Description} (남은 {ef.RemainingTurns}턴)");
        }
        if (choices.Choices.Count > 0)
        {
            sb.AppendLine("Recent Player Choices (most recent last):");
            foreach (var ch in choices.Choices.TakeLast(6))
            {
                sb.Append($"- [턴 {ch.Turn}] {ch.Summary} (태그: {string.Join(",", ch.Tags)})");
                if (!string.IsNullOrWhiteSpace(ch.RejectedAlternative)) sb.Append($" | 포기한 선택: {ch.RejectedAlternative}");
                if (!string.IsNullOrWhiteSpace(ch.DiplomacyEffect)) sb.Append($" | 외교: {ch.DiplomacyEffect}");
                sb.AppendLine();
            }
        }
        else
        {
            sb.AppendLine("Recent Player Choices: (캠페인 초반, 누적 선택 없음)");
        }
        sb.AppendLine();

        // DOC 4: War Chronicle (2-tier memory)
        sb.AppendLine("=== [DOC 4] WAR CHRONICLE (HISTORY OF THE WAR) ===");
        if (chronicle.EraSummaries.Count > 0)
        {
            sb.AppendLine("Compressed Earlier Eras:");
            foreach (var era in chronicle.EraSummaries)
                sb.AppendLine($"- {era.Title}: {era.Summary}");
        }
        sb.AppendLine("Recent Turns:");
        foreach (var turn in chronicle.RecentTurns.TakeLast(5))
        {
            string yr = turn.HistoricalYear.HasValue ? $" ({turn.HistoricalYear.Value}년)" : "";
            sb.AppendLine($"- [턴 {turn.Turn}{yr}] {turn.PlayerActionSummary} [{turn.BattleMetrics}]");
            foreach (var w in turn.WorldEvents) sb.AppendLine($"    * 세계 사건: {w}");
            foreach (var aiw in turn.AiWarEvents) sb.AppendLine($"    * AI 세력 교전: {aiw}");
        }
        sb.AppendLine();

        // DOC 5: Map Topology Analysis Report (+ optional visual PNG note)
        sb.AppendLine("=== [DOC 5] CURRENT MAP TOPOLOGY ANALYSIS ===");
        sb.AppendLine(report.ConciseSummary);
        sb.AppendLine($"Progress: Completed={report.CompletedMissions}, Limit={(report.TargetLimit?.ToString() ?? "infinite")}, Remaining={(report.RemainingMissions?.ToString() ?? "infinite")}");
        if (!string.IsNullOrWhiteSpace(majorEventHint))
            sb.AppendLine($"MAJOR EVENT TRIGGERED THIS TURN (MUST highlight in worldSituation!): {majorEventHint}");
        if (report.EliminatedMajorFactions.Count > 0)
            sb.AppendLine($"Eliminated Major Factions: {string.Join(", ", report.EliminatedMajorFactions)} | Remaining Alive Enemies: {string.Join(", ", report.AliveEnemyFactions)}");
        if (hasMapImage)
            sb.AppendLine("VISUAL MAP SNAPSHOT ATTACHED: Refer to the attached strategic map PNG together with the exact graph facts below to judge fronts, sea/island isolation, flanks, and deep-strike corridors.");

        sb.AppendLine("Detected Spatial Strategic Patterns:");
        if (report.Patterns.Count == 0)
            sb.AppendLine("- (Standard frontline engagement)");
        else
            foreach (var p in report.Patterns)
                sb.AppendLine($"- [{p.Code}] {p.Headline}: {p.Detail}");

        sb.AppendLine();
        sb.AppendLine("CANDIDATE CITIES (Generate exactly one MissionOffer for EACH nodeId below):");
        foreach (var c in report.Candidates)
        {
            sb.AppendLine($"- nodeId='{c.NodeId}', name='{c.Name}', owner='{c.OwnerFactionName}'({c.OwnerFactionId}/{c.OwnerRace}, totalCities={c.OwnerTotalNodes}), tileset={c.Tileset}, isIsland={c.IsIsland}, battleType={c.BattleType}, role={c.MissionRole}, tags=[{string.Join(",", c.StrategicTags)}], adjacentFactions=[{string.Join(",", c.AdjacentFactions)}], suggestedTypes=[{string.Join(",", c.SuggestedMissionTypes)}]");
            if (!string.IsNullOrWhiteSpace(c.LossReason))
                sb.AppendLine($"    LossReason: {c.LossReason}");
            if (!string.IsNullOrWhiteSpace(c.MatchedHistoricalEventTitle))
                sb.AppendLine($"    HistoricalEvent: {c.MatchedHistoricalEventTitle} ({report.HistoricalYear}년) — {c.MatchedHistoricalEventSummary} | Alliance={c.HistoricalAllianceLabel}");
            sb.AppendLine($"    FixedRegionLore (context only, do not copy verbatim): {c.RegionLore}");
        }

        sb.AppendLine();
        sb.AppendLine("Generate the cohesive TurnPlan JSON now.");
        return sb.ToString();
    }

    // ========================================================================
    // DirectorGuardrails: Validate, Sanitize & Repair LLM Output
    // ========================================================================

    private static TurnPlan ValidateAndRepair(
        ScenarioDefinition sc,
        CampaignWorldState world,
        MapSituationReport report,
        LlmTurnPlanPayload llm,
        TurnPlan fallback,
        string provider,
        string model,
        bool usedVision)
    {
        // The AI's turn texts without map directions ("북부", "동서 방면"); a place name keeps its own ("북부 여명 평원", T090).
        var placeNames = MissionSpecCompiler.PlaceNames(sc).ToList();
        string NoPositions(string text) => PositionText.Remove(text, placeNames);
        var plan = new TurnPlan
        {
            TurnNumber = world.TurnNumber,
            HistoricalYear = report.HistoricalYear,
            UsedAi = true,
            Provider = provider,
            Model = model,
            UsedVision = usedVision,
            WorldSituationTitle = SanitizeKoreanText(AiMissionDirector.CleanSingleLine(llm.WorldSituationTitle, 400) is { } aiTitle ? ClipTitle(aiTitle, 38) : fallback.WorldSituationTitle),
            WorldSituationSummary = NoPositions(SanitizeKoreanText(AiMissionDirector.CleanSingleLine(llm.WorldSituationSummary, 280) ?? fallback.WorldSituationSummary)),
            WorldSituationTheme = NormalizeTheme(llm.WorldSituationTheme, fallback.WorldSituationTheme),
            IsMajorEvent = llm.IsMajorEvent || fallback.IsMajorEvent,
            DetectedPatterns = report.Patterns.Select(p => p.Code).Distinct().ToList(),
            GeneratedAtUtc = DateTime.UtcNow.ToString("o")
        };

        var candById = report.Candidates.ToDictionary(c => c.NodeId, StringComparer.OrdinalIgnoreCase);
        var fbById = fallback.MissionOffers.ToDictionary(o => o.NodeId, StringComparer.OrdinalIgnoreCase);
        var llmById = new Dictionary<string, LlmMissionOfferPayload>(StringComparer.OrdinalIgnoreCase);

        if (llm.MissionOffers != null)
        {
            foreach (var lo in llm.MissionOffers)
            {
                if (string.IsNullOrWhiteSpace(lo.NodeId) || !candById.ContainsKey(lo.NodeId)) continue;
                llmById[lo.NodeId] = lo;
            }
        }

        foreach (var cand in report.Candidates)
        {
            var fbOffer = fbById[cand.NodeId];
            if (!llmById.TryGetValue(cand.NodeId, out var lo) || string.IsNullOrWhiteSpace(lo.Overview))
            {
                plan.MissionOffers.Add(fbOffer);
                continue;
            }

            string mType = NormalizeAndGuardMissionType(sc, world, cand, lo.MissionType, fbOffer.MissionType);
            string tone = NormalizeTone(lo.Tone, fbOffer.Tone);

            // Guard allied CPU race (must differ from player race and primary enemy race unless rescuing)
            string alliedRace = NormalizeOptionalRace(lo.AlliedCpuRace);
            if (!string.IsNullOrWhiteSpace(alliedRace) && alliedRace.Equals(world.PlayerRace, StringComparison.OrdinalIgnoreCase))
                alliedRace = "";
            if (mType == "ally_rescue_defense" && string.IsNullOrWhiteSpace(alliedRace))
                alliedRace = !string.IsNullOrWhiteSpace(fbOffer.AlliedCpuRace) ? fbOffer.AlliedCpuRace : cand.OwnerRace;
            if (!string.IsNullOrWhiteSpace(fbOffer.AlliedCpuRace) && string.IsNullOrWhiteSpace(alliedRace) && !string.IsNullOrWhiteSpace(cand.HistoricalAlliedCpuRace))
                alliedRace = fbOffer.AlliedCpuRace;

            // Resolve enemy races cleanly for ally_rescue_defense vs normal
            string enemyRace1 = fbOffer.EnemyRace1;
            string enemyRace2 = fbOffer.EnemyRace2;
            string alliedPartnerName = fbOffer.AlliedPartnerName;
            string alliedPartnerFactionId = fbOffer.AlliedPartnerFactionId;
            if (!string.IsNullOrWhiteSpace(alliedRace))
            {
                var allyFac = StrategicMapEngine.GetFactionForRace(sc, alliedRace);
                alliedPartnerName = allyFac.Name;
                alliedPartnerFactionId = allyFac.Id;
                if (mType == "ally_rescue_defense" && enemyRace1.Equals(alliedRace, StringComparison.OrdinalIgnoreCase))
                {
                    // Pick the aggressor rival race (not player, not ally)
                    var aggressor = report.FactionMetrics.FirstOrDefault(m => !m.IsPlayer && m.NodeCount > 0 && !m.Race.Equals(alliedRace, StringComparison.OrdinalIgnoreCase));
                    enemyRace1 = aggressor?.Race ?? (new[] { "Zerg", "Terran", "Protoss" }.First(r => r != world.PlayerRace && r != alliedRace));
                }
            }

            string? dipTarget = !string.IsNullOrWhiteSpace(lo.DiplomacyTargetFactionId) &&
                                sc.Factions.Any(f => f.Id.Equals(lo.DiplomacyTargetFactionId, StringComparison.OrdinalIgnoreCase))
                ? lo.DiplomacyTargetFactionId
                : fbOffer.DiplomacyTargetFactionId;
            int dipDelta = Math.Clamp(lo.DiplomacyDelta != 0 ? lo.DiplomacyDelta : fbOffer.DiplomacyDelta, -45, 45);

            string aiFocus = mType != "resource_quota" ? ""
                : fbOffer.ResourceFocus is { Length: > 0 } ff ? ff : MissionSpecCompiler.PickResourceFocus();
            var offer = new MissionOffer
            {
                NodeId = cand.NodeId,
                NodeName = cand.Name,
                Title = NoPositions(SanitizeKoreanText(AiMissionDirector.CleanSingleLine(lo.Title, 38) ?? fbOffer.Title)),
                MissionType = mType,
                MissionTypeLabel = StrategicMapEngine.GetMissionTypeLabelKo(mType),
                ArchetypeId = fbOffer.ArchetypeId,
                ArchetypeLabel = SanitizeKoreanText(AiMissionDirector.CleanSingleLine(lo.ArchetypeLabel, 22) ?? fbOffer.ArchetypeLabel),
                Tone = tone,
                Overview = NoPositions(SanitizeKoreanText(AiMissionDirector.CleanSingleLine(lo.Overview, 310) ?? fbOffer.Overview)),
                ChoiceTag = string.IsNullOrWhiteSpace(lo.ChoiceTag) ? fbOffer.ChoiceTag : lo.ChoiceTag.Trim().ToUpperInvariant(),
                DiplomacyTargetFactionId = StrategicMapEngine.IsNoDiplomacyFaction(sc, world.PlayerFactionId) ? null : dipTarget,
                DiplomacyDelta = StrategicMapEngine.IsNoDiplomacyFaction(sc, world.PlayerFactionId) ? 0 : dipDelta,
                DiplomacyPreview = "",
                EffectId = fbOffer.EffectId,
                EffectPreview = "",
                BattleType = cand.BattleType,
                MissionRole = cand.MissionRole,
                EnemyRace1 = enemyRace1,
                EnemyRace2 = enemyRace2,
                AlliedCpuRace = alliedRace,
                AlliedPartnerFactionId = alliedPartnerFactionId,
                AlliedPartnerName = alliedPartnerName,
                EnemyAlliedCoalition = fbOffer.EnemyAlliedCoalition,
                AllianceLabel = SanitizeKoreanText(AiMissionDirector.CleanSingleLine(lo.AllianceLabel, 36) ?? fbOffer.AllianceLabel),
                HistoricalAlliance = fbOffer.HistoricalAlliance,
                HistoricalYear = report.HistoricalYear,
                HistoricalEventTitle = fbOffer.HistoricalEventTitle,
                HistoricalEventSummary = fbOffer.HistoricalEventSummary,
                SurvivalSeconds = GetDefaultTimerSeconds(mType, cand.MissionRole),
                ResourceFocus = aiFocus,
                TargetOre = mType == "resource_quota" ? MissionSpecCompiler.ResourceTargets(aiFocus).Ore : 0u,
                TargetGas = mType == "resource_quota" ? MissionSpecCompiler.ResourceTargets(aiFocus).Gas : 0u,
                TargetHeroLabel = SanitizeKoreanText(AiMissionDirector.CleanSingleLine(lo.TargetHeroLabel, 28) ?? fbOffer.TargetHeroLabel),
                IsDeepStrike = cand.IsDeepStrike
            };

            plan.MissionOffers.Add(offer);
        }

        EnforceMissionMix(sc, world, report, plan);
        return plan;
    }

    // ========================================================================
    // FallbackTurnDirector: Rich Deterministic TurnPlan (100% Same Schema!)
    // ========================================================================

    public static TurnPlan GenerateFallbackPlan(
        ScenarioDefinition sc,
        CampaignWorldState world,
        PlayerChoiceLedger choices,
        WarChronicle chronicle,
        MapSituationReport report,
        string? majorEventHint = null)
    {
        var playerFac = StrategicMapEngine.GetFaction(sc, world.PlayerFactionId);
        var vuln = report.Patterns.FirstOrDefault(p => p.Code == "VULNERABLE_THIRD_PARTY");
        var island = report.Patterns.FirstOrDefault(p => p.Code == "ISLAND_LAST_STAND");
        var parity = report.Patterns.FirstOrDefault(p => p.Code == "POWER_PARITY");
        var showdown = report.Patterns.FirstOrDefault(p => p.Code == "FINAL_SHOWDOWN");

        string sitTitle;
        string sitSummary;
        string sitTheme = world.PlayerRace.ToLowerInvariant();
        bool isMajor = false;

        if (!string.IsNullOrWhiteSpace(majorEventHint))
        {
            sitTitle = ClipTitle(majorEventHint, 34);
            sitSummary = $"{majorEventHint} 전선의 힘의 균형이 급격히 요동치고 있습니다. 새로운 세력 구도에 맞춰 이번 턴의 작전 목표를 신중하게 선택하십시오.";
            sitTheme = majorEventHint.Contains("프로토스") || majorEventHint.Contains("함대") ? "protoss" : sitTheme;
            isMajor = true;
        }
        else if (showdown != null)
        {
            sitTitle = "최종 결전의 서막";
            sitSummary = $"{showdown.Detail} {AiMissionDirector.KoJosa(playerFac.Name, "이/가")} 마지막 승부수를 던져 이 전쟁의 종지부를 찍을 순간이 다가왔습니다.";
            isMajor = report.RemainingMissions == 1;
        }
        else if (vuln != null && !string.IsNullOrWhiteSpace(vuln.PrimaryFactionId) && !string.IsNullOrWhiteSpace(vuln.SecondaryFactionId))
        {
            var aggFac = StrategicMapEngine.GetFaction(sc, vuln.PrimaryFactionId);
            var weakFac = StrategicMapEngine.GetFaction(sc, vuln.SecondaryFactionId);
            var targetDef = sc.Nodes.FirstOrDefault(n => n.Id == vuln.TargetNodeId);
            string targetName = targetDef?.Name ?? "외곽 거점";
            bool playerNoDip = StrategicMapEngine.IsNoDiplomacyFaction(sc, world.PlayerFactionId);
            var rel = StrategicMapEngine.GetOrCreateRelation(world, world.PlayerFactionId, weakFac.Id);

            sitTitle = $"{aggFac.Name}, {weakFac.Name} 선제 말살 공세 개시";
            if (playerNoDip)
            {
                sitSummary = $"{AiMissionDirector.KoJosa(aggFac.Name, "이/가")} 약화된 {weakFac.Name}의 {AiMissionDirector.KoJosa(targetName, "을/를")} 향해 주력을 투입했습니다. 두 세력이 서로 소모전을 벌이는 틈을 타 어느 쪽부터 짓밟아 흡수할지 결정하십시오.";
            }
            else if (rel.Status == "Betrayed" || rel.Trust <= -55)
            {
                sitSummary = $"{AiMissionDirector.KoJosa(aggFac.Name, "이/가")} 약화된 {weakFac.Name}의 {AiMissionDirector.KoJosa(targetName, "을/를")} 먼저 정리하려 주력을 이동시켰습니다. 과거의 불신으로 인해 {weakFac.Name}과의 협력은 어렵지만, 주력이 빠져나간 {aggFac.Name}의 본진을 기습할 절호의 기회입니다.";
            }
            else
            {
                sitSummary = $"{AiMissionDirector.KoJosa(aggFac.Name, "이/가")} 세력이 위축된 {weakFac.Name}의 {AiMissionDirector.KoJosa(targetName, "을/를")} 먼저 전멸시킨 뒤 아군과 결전을 벌이려 합니다. {AiMissionDirector.KoJosa(weakFac.Name, "을/를")} 구원해 우군으로 끌어들일지, 빈집이 된 {aggFac.Name}의 핵심 거점을 기습할지 결단하십시오.";
            }
            sitTheme = aggFac.Race.ToLowerInvariant();
            isMajor = false; // Popups are strictly reserved for new faction arrivals or full faction eliminations!
        }
        else if (island != null && !string.IsNullOrWhiteSpace(island.PrimaryFactionId))
        {
            var islFac = StrategicMapEngine.GetFaction(sc, island.PrimaryFactionId);
            sitTitle = $"{islFac.Name}의 외곽 섬 최후 항전";
            sitSummary = $"{island.Detail} 해상 보급과 방어선이 집중된 섬 요새를 돌파하거나 다른 전선에서 주도권을 확보하십시오.";
            sitTheme = islFac.Race.ToLowerInvariant();
        }
        else if (parity != null)
        {
            sitTitle = "팽팽한 대치와 전선 돌파의 기로";
            sitSummary = $"{parity.Detail} 자원 요충지 확보, 적 지휘부 타격, 혹은 접경 돌파 중 어느 전략을 택하느냐가 향후 전쟁의 향방을 가르게 됩니다.";
        }
        else if (chronicle.RecentTurns.LastOrDefault()?.AiWarEvents.Count > 0)
        {
            string lastAiWar = chronicle.RecentTurns.Last().AiWarEvents[0];
            sitTitle = "타 세력 전선 격변 보고";
            sitSummary = $"{lastAiWar} 적대 세력 간 충돌로 전선 배치가 재편되었습니다. 변화된 지형과 보급선을 활용해 유리한 공략 거점을 선택하십시오.";
        }
        else
        {
            string yrPrefix = report.HistoricalYear.HasValue ? $"서기 {report.HistoricalYear.Value}년, " : "";
            sitTitle = world.CompletedMissions == 0 ? $"{sc.Name} 개전 브리핑" : $"턴 {world.TurnNumber} 전선 전략 보고";
            sitSummary = $"{yrPrefix}{AiMissionDirector.KoJosa(playerFac.Name, "은/는")} {report.Candidates.Count}개 전선에서 다음 작전을 전개할 수 있습니다. 각 거점의 작전 유형과 예상 외교·자원 효과를 비교해 출격 목표를 결정하십시오.";
        }

        var plan = new TurnPlan
        {
            TurnNumber = world.TurnNumber,
            HistoricalYear = report.HistoricalYear,
            UsedAi = false,
            Provider = "fallback",
            Model = "rule-based-director",
            UsedVision = false,
            WorldSituationTitle = sitTitle,
            WorldSituationSummary = sitSummary,
            WorldSituationTheme = sitTheme,
            IsMajorEvent = isMajor,
            DetectedPatterns = report.Patterns.Select(p => p.Code).Distinct().ToList(),
            GeneratedAtUtc = DateTime.UtcNow.ToString("o")
        };

        var usedNonAnnihilation = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        // The type the player just won is not offered again right away, unless it is annihilation (T032).
        if (LastPlayedType(world) is { } lastType && !lastType.Equals("annihilation", StringComparison.OrdinalIgnoreCase))
            usedNonAnnihilation.Add(lastType);
        for (int i = 0; i < report.Candidates.Count; i++)
        {
            var cand = report.Candidates[i];
            var offer = BuildFallbackOfferForCandidate(sc, world, report, cand, vuln, usedNonAnnihilation, i);
            if (!offer.MissionType.Equals("annihilation", StringComparison.OrdinalIgnoreCase))
                usedNonAnnihilation.Add(offer.MissionType);
            plan.MissionOffers.Add(offer);
        }

        EnforceMissionMix(sc, world, report, plan);
        return plan;
    }

    /// <summary>The mission type of the last mission the player won, or null.</summary>
    internal static string? LastPlayedType(CampaignWorldState world) =>
        world.History.LastOrDefault(h => h.Outcome.StartsWith("승리", StringComparison.Ordinal))?.MissionType;

    // Which other types stay when there are too many: story-made choices first, assassination last.
    private static readonly string[] KeepOrder =
        { "ally_rescue_defense", "three_way_choice", "timed_raid", "resource_quota", "survival", "commando", "assassination" };

    /// <summary>
    /// Mission mix of one turn (T032), for AI and rule-based offers alike: annihilation is at least half of the
    /// offers (the others share at most offers/2, rounded down), and the type the player just won is not
    /// offered again unless it is annihilation. An offer over the limit becomes the rule-based annihilation
    /// offer for the same city.
    /// </summary>
    internal static void EnforceMissionMix(ScenarioDefinition sc, CampaignWorldState world, MapSituationReport report, TurnPlan plan)
    {
        string? last = LastPlayedType(world);
        if (string.Equals(last, "annihilation", StringComparison.OrdinalIgnoreCase)) last = null;
        int budget = plan.MissionOffers.Count / 2;
        var others = plan.MissionOffers
            .Select((o, i) => (Offer: o, Index: i))
            .Where(x => !x.Offer.MissionType.Equals("annihilation", StringComparison.OrdinalIgnoreCase))
            .OrderBy(x => Array.IndexOf(KeepOrder, x.Offer.MissionType) is int k && k >= 0 ? k : KeepOrder.Length)
            .ThenBy(x => x.Index)
            .ToList();
        int kept = 0;
        foreach (var (offer, index) in others)
        {
            bool repeat = last != null && offer.MissionType.Equals(last, StringComparison.OrdinalIgnoreCase);
            if (!repeat && kept < budget) { kept++; continue; }
            var cand = report.Candidates.FirstOrDefault(c => c.NodeId.Equals(offer.NodeId, StringComparison.OrdinalIgnoreCase));
            if (cand == null) continue;
            var noOthers = new HashSet<string>(ValidMissionTypes, StringComparer.OrdinalIgnoreCase);
            plan.MissionOffers[index] = BuildFallbackOfferForCandidate(sc, world, report, cand, null, noOthers, index);
        }
    }

    private static MissionOffer BuildFallbackOfferForCandidate(
        ScenarioDefinition sc,
        CampaignWorldState world,
        MapSituationReport report,
        CandidateNodeBrief cand,
        SpatialPatternFinding? vuln,
        HashSet<string> usedNonAnnihilation,
        int candIndex)
    {
        var playerFac = StrategicMapEngine.GetFaction(sc, world.PlayerFactionId);
        string yrTag = report.HistoricalYear.HasValue ? $"서기 {report.HistoricalYear.Value}년, " : "";

        // Determine missionType with rich variety across candidate cities
        string missionType = "annihilation";
        string archetypeId = "frontline_assault";
        string archetypeLabel = "전선 돌파 공세";
        string tone = "emerald";
        string choiceTag = "STANDARD_ADVANCE";
        string? dipTargetId = cand.OwnerFactionId;
        int dipDelta = -8;
        string alliedRace = cand.HistoricalAlliedCpuRace ?? "";
        string alliedPartnerId = "";
        string alliedPartnerName = "";
        bool enemyCoalition = cand.HistoricalEnemyAlliedCoalition;
        string allianceLabel = cand.HistoricalAllianceLabel ?? "";
        string enemyRace1 = !string.IsNullOrWhiteSpace(cand.HistoricalEnemyRace1) ? cand.HistoricalEnemyRace1! : cand.OwnerRace;
        string enemyRace2 = cand.HistoricalEnemyRace2 ?? "";
        string targetHeroLabel = $"{cand.OwnerFactionName} 지역 사령관";
        string overview;

        if (!string.IsNullOrWhiteSpace(alliedRace))
        {
            var af = StrategicMapEngine.GetFactionForRace(sc, alliedRace);
            alliedPartnerId = af.Id;
            alliedPartnerName = af.Name;
        }

        // Case 1: Vulnerable Third Party Rescue vs Betrayal!
        bool isVulnTarget = vuln != null
            && vuln.TargetNodeId != null
            && vuln.TargetNodeId.Equals(cand.NodeId, StringComparison.OrdinalIgnoreCase)
            && !string.IsNullOrWhiteSpace(vuln.PrimaryFactionId)
            && !string.IsNullOrWhiteSpace(vuln.SecondaryFactionId);

        bool playerNoDip = StrategicMapEngine.IsNoDiplomacyFaction(sc, world.PlayerFactionId);
        bool ownerNoDip = StrategicMapEngine.IsNoDiplomacyFaction(sc, cand.OwnerFactionId);
        var relWithOwner = (!playerNoDip && !ownerNoDip)
            ? StrategicMapEngine.GetOrCreateRelation(world, world.PlayerFactionId, cand.OwnerFactionId)
            : null;

        if (!playerNoDip && !ownerNoDip && relWithOwner != null
            && isVulnTarget && relWithOwner.Status != "Betrayed" && relWithOwner.Trust > -55
            && cand.MissionRole is not ("final_cleanup" or "climax" or "faction_elimination"))
        {
            var aggFac = StrategicMapEngine.GetFaction(sc, vuln!.PrimaryFactionId!);
            missionType = "ally_rescue_defense";
            archetypeId = "ally_rescue";
            archetypeLabel = $"{cand.OwnerFactionName} 구원전";
            tone = "info";
            choiceTag = "RESCUE_ALLY";
            dipTargetId = cand.OwnerFactionId;
            dipDelta = +30;
            alliedRace = cand.OwnerRace;
            alliedPartnerId = cand.OwnerFactionId;
            alliedPartnerName = cand.OwnerFactionName;
            enemyRace1 = aggFac.Race;
            enemyRace2 = "";
            allianceLabel = $"{playerFac.Name} · {cand.OwnerFactionName} 구원 연합";
            overview = $"{yrTag}{AiMissionDirector.KoJosa(aggFac.Name, "이/가")} 고립된 {cand.OwnerFactionName}의 {AiMissionDirector.KoJosa(cand.Name, "을/를")} 말살하기 위해 총공세를 개시했습니다. {cand.OwnerFactionName} 본진을 지켜내며 {aggFac.Name} 공격군을 격퇴하십시오.";
        }
        // Case 2: Exposed enemy core while enemy is distracted attacking vulnerable 3rd party -> timed_raid!
        else if (vuln != null && !string.IsNullOrWhiteSpace(vuln.PrimaryFactionId)
            && cand.OwnerFactionId.Equals(vuln.PrimaryFactionId, StringComparison.OrdinalIgnoreCase)
            && !usedNonAnnihilation.Contains("timed_raid")
            && cand.MissionRole != "final_cleanup")
        {
            missionType = "timed_raid";
            archetypeId = "exposed_raid";
            archetypeLabel = "빈집 신속 기습전";
            tone = "warn";
            choiceTag = "RAID_EXPOSED_CORE";
            dipTargetId = playerNoDip ? null : cand.OwnerFactionId;
            dipDelta = playerNoDip ? 0 : -12;
            overview = $"{yrTag}{cand.OwnerFactionName}의 주력이 다른 전선으로 이동해 {cand.Name}의 수비가 일시적으로 얇아졌습니다. 적 증원군이 돌아오기 전에 제한 시간 내 핵심 기지를 신속히 파괴하십시오.";
        }
        // Case 3: Matched historical battle (Three Kingdoms)
        else if (!string.IsNullOrWhiteSpace(cand.MatchedHistoricalEventTitle))
        {
            missionType = "annihilation";
            archetypeId = cand.MatchedHistoricalEventId ?? "historical_battle";
            archetypeLabel = !string.IsNullOrWhiteSpace(allianceLabel) ? allianceLabel : "역사적 대전";
            tone = !string.IsNullOrWhiteSpace(allianceLabel) ? "warn" : "danger";
            choiceTag = "HISTORICAL_CLASH";
            overview = $"{yrTag}{cand.MatchedHistoricalEventSummary}";
        }
        // Case 4: Final unification or faction elimination
        else if (cand.MissionRole is "final_cleanup" or "faction_elimination")
        {
            missionType = "annihilation";
            archetypeId = cand.MissionRole;
            archetypeLabel = cand.MissionRole == "final_cleanup" ? "최종 통일 결전" : "세력 종말전";
            tone = "danger";
            choiceTag = cand.MissionRole == "final_cleanup" ? "FINAL_VICTORY" : "ELIMINATE_FACTION";
            overview = cand.MissionRole == "final_cleanup"
                ? $"{yrTag}전 구역에 마지막으로 남은 적의 저항 거점입니다. {cand.OwnerFactionName}의 최후 방어선인 {AiMissionDirector.KoJosa(cand.Name, "을/를")} 무너뜨리면 이 전쟁의 완전한 승리가 확정됩니다."
                : $"{yrTag}{cand.OwnerFactionName}의 마지막 보루 {cand.Name}입니다. 이곳을 함락시키면 {AiMissionDirector.KoJosa(cand.OwnerFactionName, "은/는")} 전장에서 완전히 퇴장합니다.";
        }
        // Case 5: True 3-way junction -> three_way_choice!
        else if (cand.BattleType == "three_way_junction" && !usedNonAnnihilation.Contains("three_way_choice"))
        {
            var otherRace = new[] { "Terran", "Zerg", "Protoss" }.FirstOrDefault(r =>
                !r.Equals(world.PlayerRace, StringComparison.OrdinalIgnoreCase) &&
                !r.Equals(cand.OwnerRace, StringComparison.OrdinalIgnoreCase)) ?? "Protoss";
            var otherFac = StrategicMapEngine.GetFactionForRace(sc, otherRace);
            missionType = "three_way_choice";
            archetypeId = "three_way_choice";
            archetypeLabel = "3파전 선택 결전";
            tone = "warn";
            choiceTag = "THREE_WAY_GAMBIT";
            enemyRace2 = otherRace;
            overview = $"{yrTag}{cand.Name}에서 {AiMissionDirector.KoJosa(cand.OwnerFactionName, "과/와")} {AiMissionDirector.KoJosa(otherFac.Name, "이/가")} 동시에 대치하고 있습니다. 두 세력 중 한쪽의 기지를 먼저 무너뜨려 전장을 장악하십시오. 플레이어가 겨냥한 상대가 향후 외교 판도를 바꿉니다.";
        }
        // Case 6: Deep strike or enemy capital -> assassination!
        else if ((cand.IsDeepStrike || cand.StrategicTags.Contains("capital")) && !usedNonAnnihilation.Contains("assassination") && world.CompletedMissions >= 1)
        {
            missionType = "assassination";
            archetypeId = "decapitation_strike";
            archetypeLabel = "적 지휘관 암살전";
            tone = "danger";
            choiceTag = "DECAPITATE_COMMAND";
            overview = $"{yrTag}{cand.Name}에 주둔 중인 {cand.OwnerFactionName}의 핵심 야전 지휘관이 전선 전체를 통솔하고 있습니다. 정면 소모전을 피하고 표적 지휘관을 정밀 제거하여 적 방어망을 일거에 무너뜨리십시오.";
        }
        // Case 7: Resource hub -> resource_quota!
        else if (cand.StrategicTags.Contains("resource") && !usedNonAnnihilation.Contains("resource_quota") && world.CompletedMissions >= 1)
        {
            missionType = "resource_quota";
            archetypeId = "resource_harvest";
            archetypeLabel = "핵심 자원 확보전";
            tone = "info";
            choiceTag = "SEIZE_RESOURCE";
            overview = $"{yrTag}{AiMissionDirector.KoJosa(cand.Name, "은/는")} 장기전의 승패를 가를 막대한 군수 자원이 집중된 요충지입니다. {cand.OwnerFactionName}의 방해를 뚫고 목표 미네랄과 가스를 신속히 확보하여 후속 공세의 병참을 완성하십시오.";
        }
        // Case 8: Island / Defensive hold -> survival!
        else if ((cand.IsIsland || world.Nodes.Count(n => n.Owner == world.PlayerFactionId) <= 3) && !usedNonAnnihilation.Contains("survival") && world.CompletedMissions >= 1 && candIndex > 0)
        {
            missionType = "survival";
            archetypeId = "bastion_hold";
            archetypeLabel = "전진 거점 사수전";
            tone = "warn";
            choiceTag = "LAST_STAND_DEFENSE";
            overview = $"{yrTag}{cand.Name} 방면에서 {cand.OwnerFactionName}의 대규모 역공이 임박했습니다. 제한 시간 동안 전진 기지를 끝까지 사수해 적의 공세 예봉을 꺾어내십시오.";
        }
        // Case 9: Special Earth Invasion Protoss vs Terran lore justification
        else if (sc.Id.Equals("earth_invasion", StringComparison.OrdinalIgnoreCase)
            && world.PlayerRace.Equals("Protoss", StringComparison.OrdinalIgnoreCase)
            && cand.OwnerRace.Equals("Terran", StringComparison.OrdinalIgnoreCase))
        {
            missionType = "annihilation"; // T032: was every other offer an assassination
            archetypeId = "rogue_terran_pacification";
            archetypeLabel = "반란·강경 테란 제압";
            tone = "warn";
            choiceTag = "PACIFY_ROGUE_TERRAN";
            dipTargetId = cand.OwnerFactionId;
            dipDelta = -18;
            overview = $"{cand.Name}에 주둔한 반프로토스 강경파 및 반란 테란 세력이 정화 함대의 보급선을 포격하며 저그 박멸 작전을 정면으로 방해하고 있습니다. 저그 완전 박멸 후 온전한 지구를 인류에게 돌려주기 위해 부득이하게 강경 지휘부를 제압해야 합니다.";
        }
        else
        {
            // Standard frontline assault or Earth Invasion Terran-Protoss midgame coalition vs Zerg
            if (sc.Id.Equals("earth_invasion", StringComparison.OrdinalIgnoreCase)
                && world.PlayerRace.Equals("Terran", StringComparison.OrdinalIgnoreCase)
                && cand.OwnerRace.Equals("Zerg", StringComparison.OrdinalIgnoreCase)
                && world.Nodes.Any(n => n.Owner == "protoss_exped")
                && StrategicMapEngine.GetOrCreateRelation(world, "earth_un", "protoss_exped").Trust >= 0)
            {
                alliedRace = "Protoss";
                alliedPartnerId = "protoss_exped";
                alliedPartnerName = "황금 집행 함대";
                allianceLabel = "테란·프로토스 임시 연합 vs 저그";
                dipTargetId = "protoss_exped";
                dipDelta = +10;
            }

            overview = $"{yrTag}{AiMissionDirector.KoJosa(cand.OwnerFactionName, "이/가")} 수비 중인 핵심 접경 거점 {cand.Name}입니다. 적의 방어선을 돌파해 거점을 확보하고 인접 전선으로의 진격로를 열어주십시오.";
        }

        // Append eliminated faction awareness when applicable
        if (report.EliminatedMajorFactions.Count > 0 && report.AliveEnemyFactions.Count == 1 && sc.Id != "three_kingdoms")
        {
            string elimNames = string.Join("·", report.EliminatedMajorFactions);
            overview = $"{AiMissionDirector.KoJosa(elimNames, "은/는")} 전장에서 완전히 정리되었고, 이제 {report.AliveEnemyFactions[0]}만 남았습니다. {overview}";
        }

        string resourceFocus = missionType == "resource_quota" ? MissionSpecCompiler.PickResourceFocus() : "";

        string title = !string.IsNullOrWhiteSpace(cand.MatchedHistoricalEventTitle)
            ? $"{cand.MatchedHistoricalEventTitle}: {cand.Name}"
            : $"{cand.Name} {StrategicMapEngine.GetMissionTypeLabelKo(missionType)}";

        return new MissionOffer
        {
            NodeId = cand.NodeId,
            NodeName = cand.Name,
            Title = title,
            MissionType = missionType,
            MissionTypeLabel = StrategicMapEngine.GetMissionTypeLabelKo(missionType),
            ArchetypeId = archetypeId,
            ArchetypeLabel = archetypeLabel,
            Tone = tone,
            Overview = overview,
            ChoiceTag = choiceTag,
            DiplomacyTargetFactionId = playerNoDip ? null : dipTargetId,
            DiplomacyDelta = playerNoDip ? 0 : dipDelta,
            DiplomacyPreview = "",
            EffectId = (cand.StrategicTags.Contains("resource") || missionType is "assassination" or "resource_quota" or "survival") ? $"eff_{cand.NodeId}" : null,
            EffectPreview = "",
            BattleType = cand.BattleType,
            MissionRole = cand.MissionRole,
            EnemyRace1 = enemyRace1,
            EnemyRace2 = enemyRace2,
            AlliedCpuRace = alliedRace,
            AlliedPartnerFactionId = alliedPartnerId,
            AlliedPartnerName = alliedPartnerName,
            EnemyAlliedCoalition = enemyCoalition,
            AllianceLabel = allianceLabel,
            HistoricalAlliance = cand.HistoricalEnemyAlliedCoalition,
            HistoricalYear = report.HistoricalYear,
            HistoricalEventTitle = cand.MatchedHistoricalEventTitle ?? "",
            HistoricalEventSummary = cand.MatchedHistoricalEventSummary ?? "",
            SurvivalSeconds = GetDefaultTimerSeconds(missionType, cand.MissionRole),
            ResourceFocus = resourceFocus,
            TargetOre = missionType == "resource_quota" ? MissionSpecCompiler.ResourceTargets(resourceFocus).Ore : 0u,
            TargetGas = missionType == "resource_quota" ? MissionSpecCompiler.ResourceTargets(resourceFocus).Gas : 0u,
            TargetHeroLabel = targetHeroLabel,
            IsDeepStrike = cand.IsDeepStrike
        };
    }

    private static string NormalizeAndGuardMissionType(
        ScenarioDefinition sc,
        CampaignWorldState world,
        CandidateNodeBrief cand,
        string? proposed,
        string fallbackType)
    {
        string raw = (proposed ?? "").Trim().ToLowerInvariant();
        if (!ValidMissionTypes.Contains(raw)) return fallbackType;

        // Hard guardrails on mission type feasibility
        if (cand.MissionRole is "final_cleanup" or "faction_elimination" && raw is "resource_quota" or "survival" or "ally_rescue_defense")
            return "annihilation";

        if (raw == "three_way_choice" && cand.BattleType != "three_way_junction")
            return fallbackType;

        if (raw == "ally_rescue_defense")
        {
            if (StrategicMapEngine.IsNoDiplomacyFaction(sc, world.PlayerFactionId) || StrategicMapEngine.IsNoDiplomacyFaction(sc, cand.OwnerFactionId))
                return fallbackType;
            // Must have at least 2 alive enemy factions so one can be rescued and the other attacks!
            int aliveDistinctRivals = StrategicMapEngine.GetAliveEnemyFactionCounts(world).Count;
            var rel = StrategicMapEngine.GetOrCreateRelation(world, world.PlayerFactionId, cand.OwnerFactionId);
            if (aliveDistinctRivals < 2 || rel.Status == "Betrayed")
                return fallbackType;
        }

        return raw;
    }

    internal static uint GetDefaultTimerSeconds(string missionType, string missionRole) => missionType switch
    {
        // T032: 20 minutes; the climax holds for 25 (within 15-30).
        "survival" => missionRole == "climax" ? 1500u : MissionSpecCompiler.DefaultSurvivalSeconds,
        // T036: 18 minutes; the climax gives the least, 15 (never under 15).
        "timed_raid" => missionRole == "climax" ? MissionSpecBuilder.MinRaidSeconds : MissionSpecCompiler.DefaultRaidSeconds,
        "ally_rescue_defense" => 660u,
        _ => 0u
    };

    private static string NormalizeTheme(string? raw, string fallback) => (raw ?? "").Trim().ToLowerInvariant() switch
    {
        "zerg" => "zerg",
        "terran" => "terran",
        "protoss" => "protoss",
        "neutral" => "neutral",
        _ => fallback
    };

    private static string NormalizeTone(string? raw, string fallback) => (raw ?? "").Trim().ToLowerInvariant() switch
    {
        "emerald" => "emerald",
        "info" => "info",
        "warn" => "warn",
        "danger" => "danger",
        "muted" => "muted",
        _ => fallback
    };

    private static string NormalizeOptionalRace(string? raw) => (raw ?? "").Trim().ToLowerInvariant() switch
    {
        "terran" => "Terran",
        "zerg" => "Zerg",
        "protoss" => "Protoss",
        _ => ""
    };

    public static string SanitizeKoreanText(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return "";
        string s = text.Trim();

        // Remove any accidental canon character names
        foreach (var bad in ForbiddenCanonNames)
        {
            if (s.Contains(bad, StringComparison.OrdinalIgnoreCase))
                s = Regex.Replace(s, Regex.Escape(bad), "지휘관", RegexOptions.IgnoreCase);
        }

        // Fix accidental mechanical parenthetical particles if an LLM slips up
        s = s.Replace("을(를)", "을").Replace("이(가)", "이").Replace("은(는)", "은").Replace("과(와)", "과").Replace("으로(로)", "로");
        return s;
    }
}
