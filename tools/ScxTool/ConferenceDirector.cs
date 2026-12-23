using System.Text;
using System.Text.RegularExpressions;

namespace ScxTool;

/// <summary>
/// The mission briefing as a video conference (T039). A script is a scene line and events in order: someone
/// joins (a portrait appears), speaks, announces an incoming call, or leaves (the portrait goes). The adjutant joins
/// first and calls the player by title, announces the call, then the others join. Enemies argue and leave first;
/// the plan and the mission goal come only after they are gone, and everyone leaves at the end. Up to four people
/// take part at once (the briefing's four portrait slots); the player is the silent fifth.
/// The server picks the meeting type and who takes part (T033's five patterns live on as meeting types), the AI
/// writes the script, and the server checks it against these rules: a script that breaks one is replaced by the
/// built-in script of the same meeting.
/// </summary>
public static class ConferenceDirector
{
    public static readonly string[] MeetingTypes = { "superior_order", "ally_proposal", "enemy_taunt", "intercepted", "three_way" };

    public const int MaxPresent = 4;
    /// <summary>Most lines (say and notice) an AI script may have, before long lines are split.</summary>
    public const int MaxSpeechEvents = 12;
    /// <summary>Longest briefing line, speaker name not counted (T033); longer lines become two.</summary>
    public const int MaxLineChars = BriefingDirector.MaxLineChars;
    /// <summary>StarCraft runs at most 64 actions in a trigger; the briefing is one trigger.</summary>
    public const int MaxBriefingActions = 64;
    /// <summary>Actions the builder puts before the first step: mission objectives and a short wait.</summary>
    public const int HeaderActions = 2;

    public const string SideAdjutant = "adjutant", SideAlly = "ally", SideEnemy = "enemy";

    public sealed class Member
    {
        public string Id { get; init; } = "";
        public string Name { get; init; } = "";
        public string Title { get; init; } = "";
        public string Side { get; init; } = SideAlly;
        public string FactionId { get; init; } = "";
        public string FactionName { get; init; } = "";
        public string Race { get; init; } = "Terran";
        public ushort Portrait { get; init; }
        public string SpeechStyle { get; init; } = "";
        public string Personality { get; init; } = "";
        public bool IsLeader { get; init; }
    }

    /// <summary>Everyone who could join this mission's conference.</summary>
    public sealed class Cast
    {
        public Member Adjutant { get; init; } = new();
        /// <summary>subordinate | superior | ai: how the adjutant stands toward the player.</summary>
        public string Relation { get; init; } = "subordinate";
        public string PlayerTitle { get; init; } = "사령관";
        public string PlayerAddress { get; init; } = "사령관님";
        public string HqScene { get; init; } = "";
        public List<Member> Allies { get; init; } = new();
        public List<Member> Enemies1 { get; init; } = new();
        public List<Member> Enemies2 { get; init; } = new();
    }

    public sealed class Plan
    {
        public string MeetingType { get; init; } = "enemy_taunt";
        public string MissionType { get; init; } = "annihilation";
        public Cast Cast { get; init; } = new();
        /// <summary>Who joins after the adjutant, in order.</summary>
        public List<Member> Guests { get; init; } = new();
        public string EnemyRelation { get; init; } = "hostile";
        public bool PlayerNoDiplomacy { get; init; }
        public string Scene { get; init; } = "";

        public IEnumerable<Member> Everyone => Guests.Prepend(Cast.Adjutant);
        public Member? Find(string? id) => Everyone.FirstOrDefault(m => m.Id.Equals(id ?? "", StringComparison.OrdinalIgnoreCase));
    }

    public sealed class Script
    {
        public string MeetingType { get; set; } = "";
        public string Scene { get; set; } = "";
        public List<Event> Events { get; set; } = new();
        /// <summary>"ai" or "builtin".</summary>
        public string Source { get; set; } = "builtin";
    }

    public sealed class Event
    {
        /// <summary>enter | say | notice | leave</summary>
        public string Type { get; set; } = "say";
        public string Who { get; set; } = "";
        public string? Ko { get; set; }
        public string? En { get; set; }
        /// <summary>The line gives the mission goal (allowed only once every enemy has left).</summary>
        public bool Objective { get; set; }
    }

    // ------------------------------------------------------------------
    // Cast
    // ------------------------------------------------------------------

    /// <summary>What the compiler knows when the scenario has no briefing cast for a side (older or custom scenarios).</summary>
    public sealed record Defaults(string CommanderLabel, ushort CommanderPortrait, string HeroName, ushort HeroPortrait);

    public static Cast BuildCast(ScenarioDefinition sc, string playerRace, ScenarioFactionDef pFac, ScenarioFactionDef e1Fac,
        ScenarioFactionDef? e2Fac, int missionNum, Defaults d, string? assassinationTarget, string e1Race, string? e2Race)
    {
        var bc = sc.BriefingCast;
        var adj = bc?.Adjutants.FirstOrDefault(kv => kv.Key.Equals(playerRace, StringComparison.OrdinalIgnoreCase)).Value;
        List<BriefingMemberDef> MembersOf(string factionId) =>
            bc?.FactionMembers.FirstOrDefault(kv => kv.Key.Equals(factionId, StringComparison.OrdinalIgnoreCase)).Value ?? new();

        string defaultTitle = playerRace switch { "Zerg" => "정신체", "Protoss" => "집정관", _ => "사령관" };
        var adjutant = adj != null
            ? Make(adj, SideAdjutant, pFac, playerRace)
            : new Member { Id = "hq", Name = d.CommanderLabel, Title = "부관", Side = SideAdjutant, FactionId = pFac.Id, FactionName = pFac.Name, Race = playerRace, Portrait = d.CommanderPortrait };

        var allies = MembersOf(pFac.Id).Where(m => !m.Id.Equals(adjutant.Id, StringComparison.OrdinalIgnoreCase))
            .Select(m => Make(m, SideAlly, pFac, playerRace)).ToList();
        if (allies.Count == 0)
            allies.Add(new Member { Id = "hero", Name = d.HeroName, Title = "야전 지휘관", Side = SideAlly, FactionId = pFac.Id, FactionName = pFac.Name, Race = playerRace, Portrait = d.HeroPortrait });

        List<Member> Enemies(ScenarioFactionDef fac, string race)
        {
            var list = MembersOf(fac.Id).Select(m => Make(m, SideEnemy, fac, race)).ToList();
            if (list.Count == 0)
                list.Add(new Member { Id = $"{fac.Id}_leader", Name = BriefingDirector.LeaderName(fac, missionNum), Title = $"{fac.Name} 지도자", Side = SideEnemy, FactionId = fac.Id, FactionName = fac.Name, Race = race, Portrait = BriefingDirector.EnemyPortrait(race), IsLeader = true });
            return Rotate(list, missionNum);
        }
        var e1 = Enemies(e1Fac, e1Race);
        if (!string.IsNullOrWhiteSpace(assassinationTarget))
        {
            // The target of an assassination speaks for its side.
            e1.Insert(0, new Member { Id = "target", Name = assassinationTarget!, Title = "표적", Side = SideEnemy, FactionId = e1Fac.Id, FactionName = e1Fac.Name, Race = e1Race, Portrait = BriefingDirector.EnemyPortrait(e1Race), Personality = "자신만만함" });
        }
        var e2 = e2Fac != null && !e2Fac.Id.Equals(e1Fac.Id, StringComparison.OrdinalIgnoreCase) ? Enemies(e2Fac, e2Race ?? e2Fac.Race) : new List<Member>();

        return new Cast
        {
            Adjutant = adjutant,
            Relation = adj?.Relation is "superior" or "ai" ? adj.Relation : "subordinate",
            PlayerTitle = !string.IsNullOrWhiteSpace(adj?.PlayerTitle) ? adj!.PlayerTitle : defaultTitle,
            PlayerAddress = !string.IsNullOrWhiteSpace(adj?.PlayerAddress) ? adj!.PlayerAddress : defaultTitle + "님",
            HqScene = !string.IsNullOrWhiteSpace(adj?.HqScene) ? adj!.HqScene : $"{pFac.Name} 지휘소",
            Allies = Rotate(allies, missionNum),
            Enemies1 = e1,
            Enemies2 = e2
        };
    }

    private static Member Make(BriefingMemberDef m, string side, ScenarioFactionDef fac, string race) => new()
    {
        Id = m.Id,
        Name = m.Name,
        Title = m.Title,
        Side = side,
        FactionId = fac.Id,
        FactionName = fac.Name,
        Race = race,
        Portrait = m.PortraitUnitId,
        SpeechStyle = m.SpeechStyle,
        Personality = m.Personality,
        IsLeader = m.IsLeader
    };

    /// <summary>Missions take turns through a side's members, so the same person is not always the one who calls.</summary>
    private static List<Member> Rotate(List<Member> list, int missionNum)
    {
        if (list.Count <= 1) return list;
        int k = Math.Abs(missionNum) % list.Count;
        return list.Skip(k).Concat(list.Take(k)).ToList();
    }

    // ------------------------------------------------------------------
    // Meeting type and plan
    // ------------------------------------------------------------------

    public static IReadOnlyList<string> UsableTypes(Cast cast) => MeetingTypes.Where(t => t switch
    {
        "superior_order" => cast.Allies.Count >= 1,
        "ally_proposal" => cast.Allies.Count >= 2,
        "three_way" => cast.Enemies1.Count >= 1 && cast.Enemies2.Count >= 1,
        _ => cast.Enemies1.Count >= 1
    }).ToList();

    /// <summary>
    /// Missions take turns through the meeting types this mission can hold, from a start fixed by scenario and race.
    /// A three-way battle always uses the three-way meeting when both enemy sides have someone to send.
    /// </summary>
    public static string PickType(string scenarioId, string race, int missionNum, string missionType, Cast cast)
    {
        var usable = UsableTypes(cast);
        if (missionType == "three_way_choice" && usable.Contains("three_way")) return "three_way";
        int seed = 0;
        foreach (char c in $"{scenarioId}|{race}") seed = unchecked(seed * 31 + c);
        return usable[(int)((uint)(seed + missionNum) % (uint)usable.Count)];
    }

    public static Plan MakePlan(string meetingType, string missionType, Cast cast, string enemyRelation, bool playerNoDiplomacy)
    {
        var usable = UsableTypes(cast);
        if (!usable.Contains(meetingType)) meetingType = usable.Contains("enemy_taunt") ? "enemy_taunt" : usable[0];
        var guests = meetingType switch
        {
            "superior_order" => new List<Member> { cast.Allies.FirstOrDefault(a => a.IsLeader) ?? cast.Allies[0] },
            // The one with the plan, then the one who decides (a leader when there is one).
            "ally_proposal" => ProposalPair(cast.Allies),
            "three_way" => new List<Member> { cast.Enemies1[0], cast.Enemies2[0] },
            _ => new List<Member> { cast.Enemies1[0] }
        };
        return new Plan
        {
            MeetingType = meetingType,
            MissionType = missionType,
            Cast = cast,
            Guests = guests,
            EnemyRelation = enemyRelation,
            PlayerNoDiplomacy = playerNoDiplomacy,
            Scene = cast.HqScene
        };
    }

    private static List<Member> ProposalPair(List<Member> allies)
    {
        var decider = allies.FirstOrDefault(a => a.IsLeader) ?? allies[1];
        var proposer = allies.First(a => a != decider);
        return new List<Member> { proposer, decider };
    }

    // ------------------------------------------------------------------
    // AI prompt
    // ------------------------------------------------------------------

    private static readonly Dictionary<string, string> TypeFlow = new()
    {
        ["superior_order"] = "ALLIED SUPERIOR'S ORDERS. The adjutant reports, then announces a call from {g1}. {g1} joins, explains the stakes and gives the order with the mission goal. Everyone leaves.",
        ["ally_proposal"] = "AN ALLY'S PROPOSAL. The adjutant announces a call from {g1} and {g2}. {g1} introduces themself and proposes the operation with a concrete reason; {g2} weighs it, agrees and gives the order with the mission goal. Everyone leaves.",
        ["enemy_taunt"] = "ENEMY TAUNT, THEN THE PLAN. The adjutant reports, then announces an incoming transmission from {g1} (enemy). {g1} joins and warns, mocks or threatens; the adjutant fires back; {g1} has the last insult and cuts the link (leaves). Only after {g1} has left, the adjutant tells the player the plan and the mission goal. Everyone leaves.",
        ["intercepted"] = "INTERCEPTED ENEMY CHANNEL. The adjutant announces they intercepted {g1}'s channel. {g1} joins (heard, not talking to the player) and gives orders to their own troops, revealing their intent. {g1}'s channel closes (leaves). Then the adjutant gives the player the plan and the mission goal. Everyone leaves.",
        ["three_way"] = "THREE-WAY QUARREL. The adjutant announces a call from {g1} and {g2} (two enemy sides). Both join; they quarrel with each other and with the adjutant (warnings, mockery, threats), then both cut the link (leave). Only then the adjutant gives the plan and the mission goal. Everyone leaves."
    };

    /// <summary>The prompt part for the conference: cast, meeting flow, mission rules and the script format.</summary>
    public static string PromptSection(Plan plan, BriefingDirector.Facts f, string chronicle)
    {
        var c = plan.Cast;
        var sb = new StringBuilder();
        sb.AppendLine(BriefingDirector.TypeInstruction(plan.MissionType, f));
        sb.AppendLine($"War chronicle so far: {chronicle}");
        sb.AppendLine();
        sb.AppendLine("The briefing is a VIDEO CONFERENCE. Write it as a script (fields \"scene\" and \"events\").");
        sb.AppendLine($"Scene: the conference is held at {plan.Scene}. \"scene\" is ONE Korean sentence (max {MaxLineChars} chars) setting the mood at that place, based on the war so far.");
        sb.AppendLine($"The player is the silent fifth participant, the {c.PlayerTitle} of {f.PlayerFaction}. The player never speaks.");
        sb.AppendLine("Participants (use exactly these ids in \"who\"):");
        sb.AppendLine($"  - \"{c.Adjutant.Id}\" = {c.Adjutant.Name} ({c.Adjutant.Title}), ADJUTANT, {RelationText(c.Relation)}. Calls the player \"{c.PlayerAddress}\". Style: {Or(c.Adjutant.SpeechStyle, "calm and professional")}.");
        foreach (var g in plan.Guests)
            sb.AppendLine($"  - \"{g.Id}\" = {g.Name} ({g.Title}, {g.FactionName}, {g.Race}), {(g.Side == SideEnemy ? "ENEMY" : "ALLY")}. {(g.Side == SideEnemy ? $"Personality: {Or(g.Personality, "hostile")}" : $"Style: {Or(g.SpeechStyle, "military")}")}.");
        var names = plan.Guests.Select((g, i) => (Key: "{g" + (i + 1) + "}", g.Name)).ToList();
        string flow = TypeFlow[plan.MeetingType];
        foreach (var (key, name) in names) flow = flow.Replace(key, name);
        sb.AppendLine($"Meeting type: {flow}");
        if (plan.MeetingType == "three_way")
            sb.AppendLine(plan.EnemyRelation == "allied"
                ? $"{plan.Guests[0].FactionName} and {plan.Guests[1].FactionName} are ALLIED this time: partners with distrust, both against {f.PlayerFaction}. They never deny or question that they fight together."
                : $"{plan.Guests[0].FactionName} and {plan.Guests[1].FactionName} are hostile to each other, and both threaten {f.PlayerFaction}.");
        if (plan.PlayerNoDiplomacy)
            sb.AppendLine($"{f.PlayerFaction} never negotiates: no offers of truce, deals or alliances.");
        sb.AppendLine("CONFERENCE RULES:");
        sb.AppendLine($"  1. Events in order. Types: \"enter\" (joins), \"say\" (a line), \"notice\" (the adjutant announces an incoming call), \"leave\" (leaves).");
        sb.AppendLine($"  2. First event: enter of \"{c.Adjutant.Id}\"; next the adjutant speaks to the player, starting with \"{c.PlayerAddress},\".");
        sb.AppendLine($"  3. Before any other participant enters, the adjutant gives a \"notice\": \"…로부터 화상 통신이 들어왔습니다. 연결하겠습니다.\" (or that an enemy channel was intercepted).");
        sb.AppendLine("  4. Nobody speaks before entering or after leaving. Whoever enters stays until their part is done and then leaves with a \"leave\" event.");
        sb.AppendLine("  5. Enemies leave BEFORE any concrete plan or mission goal is said. Never tell the goal while an enemy is present.");
        sb.AppendLine("  6. Mark the line(s) that tell the player the mission goal with \"objective\": true (only allies or the adjutant, only after every enemy has left). The last line of the script is such a line.");
        sb.AppendLine($"  7. After the last objective line: only \"leave\" events, the adjutant last. Everyone who entered leaves.");
        sb.AppendLine($"  8. At most {MaxSpeechEvents} say/notice events. Each Korean line max {MaxLineChars} chars, 1-2 sentences, natural spoken Korean; never write the speaker's name at the start of a line.");
        sb.AppendLine("  9. Each line has \"ko\" (Korean subtitle) and \"en\" (short English voice line, max 130 chars).");
        sb.AppendLine("  10. Never say where any base is: no clock directions, no compass words at all (북쪽, 동쪽, 남서쪽 ...), no coordinates.");
        sb.AppendLine("  11. Write correct standard Korean; no made-up or misspelled words. Every \"who\" is one of the ids above, never a role name such as \"adjutant\".");
        return sb.ToString();
    }

    private static string RelationText(string relation) => relation switch
    {
        "superior" => "the player's SUPERIOR (speaks down to the player, no honorifics)",
        "ai" => "an AI assistant (polite, precise)",
        _ => "the player's SUBORDINATE (polite honorifics)"
    };

    private static string Or(string? a, string b) => string.IsNullOrWhiteSpace(a) ? b : a!;

    /// <summary>The war so far, in Korean region names, for the script's scene and lines.</summary>
    public static string Chronicle(CampaignWorldState world)
    {
        var (summary, _) = BriefingDirector.WarSituation(world);
        var past = world.History.TakeLast(6).Select(h => $"{h.NodeName}: {h.Outcome}").ToList();
        return past.Count == 0 ? summary + "; this is the first battle." : $"{summary}. Battles in order: {string.Join(" → ", past)}";
    }

    // ------------------------------------------------------------------
    // Checking a script
    // ------------------------------------------------------------------

    // Any compass side ("북쪽 고원 끝", T035): a briefing never says where on the map anything is.
    /// <summary>
    /// Text for the AI prompt without compass sides ("동쪽 진입로" → "진입로"), T050: about 30 city descriptions have
    /// them, and an AI that copied one into a line had its whole script replaced by the built-in one.
    /// </summary>
    public static string WithoutPositions(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return "";
        string v = Regex.Replace(text, @"(북서|북동|남서|남동|[동서남북]{1,2})\s*(쪽|방향)(의)?\s*|\d{1,2}\s*시\s*방향(의)?\s*", "");
        return Regex.Replace(v, @"[ \t]{2,}", " ").Trim();
    }

    private static readonly Regex PositionWords = new(@"\{P\d+_CLOCK\}|\d{1,2}\s*시\s*방향|\(\s*\d{1,2}\s*시\s*\)|(북서|북동|남서|남동)\s*(쪽|방향)|[동서남북]{1,2}\s*쪽|[동서남북]{1,2}\s*방향|o'?clock|\b(north|south|east|west)(ern)?\b", RegexOptions.IgnoreCase);
    /// <summary>Survival, resource and rescue missions are not won by wiping the enemy out (T033).</summary>
    // Spaced forms too ("쓸어 버리", "전부 처치", T035).
    private static readonly Regex AssaultWords = new(@"섬멸|쓸어\s*버|전멸\s*시|궤멸\s*시|박살|초토화|모조리|(전부|모두|싹\s*다|싹)\s*(처치|파괴|없애|죽이|쓸어)|wipe\s*out|annihilate", RegexOptions.IgnoreCase);

    /// <summary>
    /// Tidies a script (trims lines, drops a speaker name the line starts with, drops lines after the last goal line
    /// that are not leaves) and lists what breaks the conference rules. An empty list: the script can be used.
    /// </summary>
    public static List<string> Check(Script s, Plan plan)
    {
        var problems = new List<string>();
        foreach (var e in s.Events)
        {
            e.Type = (e.Type ?? "").Trim().ToLowerInvariant();
            e.Who = (e.Who ?? "").Trim();
            // The AI sometimes writes the role for the adjutant's id (T035).
            if (plan.Find(e.Who) == null && e.Who.ToLowerInvariant() is "adjutant" or "부관" or "hq") e.Who = plan.Cast.Adjutant.Id;
            if (e.Ko != null) e.Ko = TidyLine(e.Ko, plan.Find(e.Who)?.Name);
            if (e.En != null) e.En = AiMissionDirector.CleanSingleLine(e.En, 160)?.Trim('"');
        }
        s.Scene = TidyLine(s.Scene ?? "", null);
        int lastGoal = s.Events.FindLastIndex(e => e.Objective && e.Type is "say" or "notice");
        if (lastGoal >= 0)
            s.Events = s.Events.Where((e, i) => i <= lastGoal || e.Type == "leave").ToList();

        if (string.IsNullOrWhiteSpace(s.Scene)) problems.Add("장면 설명 없음");
        if (PositionWords.IsMatch(s.Scene)) problems.Add("장면 설명에 위치 표현");
        if (s.Scene.Length > 2 * MaxLineChars) problems.Add($"장면 설명이 {s.Scene.Length}자 (최대 {2 * MaxLineChars}자)");
        if (s.Events.Count == 0) { problems.Add("사건 없음"); return problems; }
        var adj = plan.Cast.Adjutant;
        if (s.Events[0].Type != "enter" || !Same(s.Events[0].Who, adj.Id)) problems.Add("부관이 먼저 들어오지 않음");
        if (s.Events.Count < 2 || s.Events[1].Type is not ("say" or "notice") || !Same(s.Events[1].Who, adj.Id)) problems.Add("부관이 먼저 말하지 않음");
        else if (!(s.Events[1].Ko ?? "").StartsWith(plan.Cast.PlayerAddress, StringComparison.Ordinal)) problems.Add($"부관 첫 대사가 \"{plan.Cast.PlayerAddress}\"로 시작하지 않음");

        var present = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var entered = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var spoke = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        bool announced = false;
        int speech = 0, goals = 0;
        for (int i = 0; i < s.Events.Count; i++)
        {
            var e = s.Events[i];
            var who = plan.Find(e.Who);
            if (who == null) { problems.Add($"사건 {i + 1}: 모르는 인물 \"{e.Who}\""); continue; }
            switch (e.Type)
            {
                case "enter":
                    if (!present.Add(who.Id)) problems.Add($"사건 {i + 1}: {who.Name}이(가) 이미 들어와 있음");
                    if (entered.Contains(who.Id)) problems.Add($"사건 {i + 1}: {who.Name}이(가) 다시 들어옴");
                    entered.Add(who.Id);
                    if (who.Side != SideAdjutant && !announced) problems.Add($"사건 {i + 1}: 알림 없이 {who.Name}이(가) 들어옴");
                    if (present.Count > MaxPresent) problems.Add($"사건 {i + 1}: 동시에 {present.Count}명");
                    break;
                case "leave":
                    if (!present.Remove(who.Id)) problems.Add($"사건 {i + 1}: 없는 {who.Name}이(가) 나감");
                    if (who.Side == SideAdjutant && present.Count > 0) problems.Add($"사건 {i + 1}: 부관이 다른 인물보다 먼저 나감");
                    break;
                case "say":
                case "notice":
                    speech++;
                    spoke.Add(who.Id);
                    if (!present.Contains(who.Id)) problems.Add($"사건 {i + 1}: 들어오지 않은 {who.Name}이(가) 말함");
                    if (string.IsNullOrWhiteSpace(e.Ko)) problems.Add($"사건 {i + 1}: 빈 대사");
                    // A line longer than one briefing line is split in two; longer than two does not fit.
                    else if (e.Ko.Length > 2 * MaxLineChars) problems.Add($"사건 {i + 1}: 대사가 {e.Ko.Length}자 (최대 {2 * MaxLineChars}자)");
                    if (e.Type == "notice")
                    {
                        if (who.Side != SideAdjutant) problems.Add($"사건 {i + 1}: 부관이 아닌 인물의 알림");
                        announced = true;
                    }
                    if (PositionWords.IsMatch(e.Ko ?? "")) problems.Add($"사건 {i + 1}: 위치 표현");
                    if (e.Objective)
                    {
                        goals++;
                        if (who.Side == SideEnemy) problems.Add($"사건 {i + 1}: 적이 목표를 말함");
                        if (present.Any(id => plan.Find(id)?.Side == SideEnemy)) problems.Add($"사건 {i + 1}: 적이 있는데 목표를 말함");
                    }
                    if (who.Side != SideEnemy && plan.MissionType is "survival" or "resource_quota" or "ally_rescue_defense" && AssaultWords.IsMatch(e.Ko ?? ""))
                        problems.Add($"사건 {i + 1}: {plan.MissionType} 미션에 섬멸 지시");
                    break;
                default:
                    problems.Add($"사건 {i + 1}: 모르는 종류 \"{e.Type}\"");
                    break;
            }
        }
        if (present.Count > 0) problems.Add($"끝까지 남은 인물: {string.Join(", ", present)}");
        if (goals == 0) problems.Add("목표 대사 없음");
        if (lastGoal >= 0 && s.Events.Skip(lastGoal + 1).Any(e => e.Type != "leave")) problems.Add("목표 뒤에 대사가 있음");
        if (speech > MaxSpeechEvents) problems.Add($"대사 {speech}줄 (최대 {MaxSpeechEvents}줄)");
        foreach (var g in plan.Guests)
            if (!spoke.Contains(g.Id)) problems.Add($"{g.Name}이(가) 말하지 않음");
        if (problems.Count == 0 && ActionCount(ToSteps(s, plan)) > MaxBriefingActions)
            problems.Add($"브리핑 트리거 액션이 {MaxBriefingActions}개를 넘음");
        return problems;
    }

    private static bool Same(string? a, string? b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// A line as the briefing box shows it: one line, no colour or control codes the AI may have written (T035),
    /// no speaker name in front ("이름: …", "이름 : …"; the game adds the name), no quotes around it.
    /// </summary>
    private static string TidyLine(string line, string? speakerName)
    {
        string v = new string((line ?? "").Replace("\r", " ").Replace("\n", " ").Select(ch => ch < ' ' ? ' ' : ch).ToArray());
        v = Regex.Replace(v, @"<\s*\d{1,2}\s*>", "");   // colour codes typed out as <7>
        v = Regex.Replace(v, @"\s{2,}", " ").Trim();
        if (speakerName != null)
        {
            var m = Regex.Match(v, "^" + Regex.Escape(speakerName) + @"\s*[:：]\s*");
            if (m.Success) v = v[m.Length..].Trim();
        }
        return v.Trim('"', '“', '”').Trim();
    }

    // ------------------------------------------------------------------
    // Built-in scripts
    // ------------------------------------------------------------------

    /// <summary>The built-in script of the plan's meeting type, with lines that fit the mission type.</summary>
    public static Script Builtin(Plan plan, BriefingDirector.Facts f)
    {
        var c = plan.Cast;
        var a = c.Adjutant;
        var ev = new List<Event>();
        void Enter(Member m) => ev.Add(new Event { Type = "enter", Who = m.Id });
        void Leave(Member m) => ev.Add(new Event { Type = "leave", Who = m.Id });
        // An adjutant who is the player's superior speaks down to the player (T035), as the AI is told to.
        bool plainAdjutant = c.Relation == "superior";
        void Say(Member m, string ko, string en, bool goal = false, string type = "say") =>
            ev.Add(new Event { Type = type, Who = m.Id, Ko = plainAdjutant && m == a ? Plain(ko) : ko, En = en, Objective = goal });
        string L(string role) => BriefingDirector.KoLine(plan.MissionType, role, f, plan);
        string E(string role) => BriefingDirector.EnLine(plan.MissionType, role, f, plan.EnemyRelation);
        string addr = c.PlayerAddress, title = c.PlayerTitle;
        string Calls(IEnumerable<Member> ms) => string.Join(", ", ms.Select(m => m.Side == SideEnemy ? $"{m.FactionName}의 {m.Name}" : m.Name));

        Enter(a);
        switch (plan.MeetingType)
        {
            case "superior_order":
            {
                var g = plan.Guests[0];
                Say(a, $"{addr}, {L("situation")}", E("situation"));
                Say(a, $"{addr}, {AiMissionDirector.KoJosa(Calls(plan.Guests), "으로/로")}부터 화상 통신이 들어왔습니다. 연결하겠습니다.", "Incoming transmission. Connecting.", type: "notice");
                Enter(g);
                Say(g, $"{title}, {g.Name}입니다. {L("intel")}", E("intel"));
                Say(g, L("order"), E("order"), goal: true);
                Leave(g);
                break;
            }
            case "ally_proposal":
            {
                var (p, d) = (plan.Guests[0], plan.Guests[1]);
                Say(a, $"{addr}, {L("situation")}", E("situation"));
                Say(a, $"{addr}, {AiMissionDirector.KoJosa(Calls(plan.Guests), "으로/로")}부터 화상 통신이 들어왔습니다. 연결하겠습니다.", "Incoming transmission. Connecting.", type: "notice");
                Enter(p);
                Enter(d);
                Say(p, $"{title}, {p.Name}입니다. 이번 작전에 대해 드릴 말씀이 있습니다.", "I have a proposal for this operation.");
                Say(d, f.RecentSetback
                    ? $"상황이 좋지 않습니다. 그래서 {AiMissionDirector.KoJosa(p.Name, "이/가")} 낸 작전안을 함께 듣기로 했습니다."
                    : $"{AiMissionDirector.KoJosa(p.Name, "이/가")} 낸 작전안을 함께 듣기로 했습니다.",
                    f.RecentSetback ? "Things are grim. Let us hear the plan." : "Let us hear the plan.");
                Say(p, L("intel"), E("intel"));
                Say(d, $"좋습니다, 이 작전에 동의합니다. {L("order")}", E("order"), goal: true);
                Leave(p);
                Leave(d);
                break;
            }
            case "intercepted":
            {
                var g = plan.Guests[0];
                Say(a, $"{addr}, {L("situation")}", E("situation"));
                Say(a, $"{addr}, {g.FactionName}의 통신을 가로챘습니다. 연결하겠습니다.", "We intercepted their channel. Listen.", type: "notice");
                Enter(g);
                Say(g, L("internal"), E("internal"));
                Say(g, L("internal2"), E("internal2"));
                Leave(g);
                Say(a, $"{addr}, 들으셨습니까. {L("order")}", E("order"), goal: true);
                break;
            }
            case "three_way":
            {
                var (g1, g2) = (plan.Guests[0], plan.Guests[1]);
                Say(a, $"{addr}, {L("situation")}", E("situation"));
                Say(a, $"{addr}, {AiMissionDirector.KoJosa(Calls(plan.Guests), "으로/로")}부터 통신이 들어왔습니다. 연결하겠습니다.", "Two transmissions incoming. Connecting.", type: "notice");
                Enter(g1);
                Enter(g2);
                Say(g1, L("e1_to_e2"), E("e1_to_e2"));
                Say(g2, L("e2_reply"), E("e2_reply"));
                Say(g1, L("e1_turn"), E("e1_turn"));
                Say(a, L("retort"), E("retort"));
                Leave(g1);
                Leave(g2);
                Say(a, $"{addr}, {L("order")}", E("order"), goal: true);
                break;
            }
            default: // enemy_taunt
            {
                var g = plan.Guests[0];
                Say(a, $"{addr}, {L("situation")}", E("situation"));
                Say(a, $"{addr}, {AiMissionDirector.KoJosa(Calls(plan.Guests), "으로/로")}부터 통신이 들어왔습니다. 연결하겠습니다.", "Enemy transmission incoming. Connecting.", type: "notice");
                Enter(g);
                Say(g, L("taunt"), E("taunt"));
                Say(a, L("retort"), E("retort"));
                Say(g, L("taunt2"), E("taunt2"));
                Leave(g);
                Say(a, $"{addr}, {L("order")}", E("order"), goal: true);
                break;
            }
        }
        Leave(a);
        return new Script { MeetingType = plan.MeetingType, Scene = BuiltinScene(plan, f), Events = ev, Source = "builtin" };
    }

    // Adjectives among the built-in lines: "부족합니다" is "부족하다", not "부족한다".
    private static readonly string[] Adjectives = { "부족", "필요", "중요", "위험", "충분", "시급", "가능", "불가능", "급", "확실", "분명" };

    /// <summary>
    /// A polite built-in line in plain speech, for an adjutant who outranks the player (T035): "습니다" → "다",
    /// "합니다" → "한다" (adjectives "하다"), "입니다" → "이다", "하십시오" → "하라", "들으셨습니까" → "들었나".
    /// Only sentence ends change; names and the rest of the line stay.
    /// </summary>
    public static string Plain(string line)
    {
        string v = line.Replace("들으셨습니까", "들었나");
        v = Regex.Replace(v, @"(\S*?)([가-힣])(습니다|ㅂ니다|니다|십시오|시오)(?=[.!?,]|\s|$)", m =>
        {
            string head = m.Groups[1].Value, syl = m.Groups[2].Value, end = m.Groups[3].Value;
            char ch = syl[0];
            int code = ch - 0xAC00, jong = code % 28, baseSyl = ch - jong;
            if (end == "습니다") return head + syl + "다";                       // 있습니다 → 있다, 되었습니다 → 되었다
            if (end == "십시오") return head + syl + "라";                       // 제거하십시오 → 제거하라, 모으십시오 → 모으라
            if (end == "니다" && jong == 17)                                       // ㅂ니다
            {
                char stem = (char)baseSyl;                                        // 합 → 하, 됩 → 되, 입 → 이
                string word = head + stem;
                if (stem == '이') return head.Length > 0 && EndsInVowel(head) ? head + "다" : head + "이다";   // 기회입니다 → 기회다
                if (Adjectives.Any(adj => word.EndsWith(adj + "하") || word == adj + "하")) return word + "다";
                if (stem == '하' && head.EndsWith("못")) return head + "한다";
                return head + (char)(baseSyl + 4) + "다";                         // 합 → 한다, 노립 → 노린다
            }
            return m.Value;
        });
        return v;
    }

    private static bool EndsInVowel(string word)
    {
        char last = word.TrimEnd()[^1];
        if (last >= 0xAC00 && last <= 0xD7A3) return (last - 0xAC00) % 28 == 0;
        return !char.IsDigit(last) || "2459".Contains(last);   // 둘/넷/다섯/아홉 … are read with a vowel end
    }

    private static string BuiltinScene(Plan plan, BriefingDirector.Facts f) => f.RecentSetback
        ? $"{plan.Scene}. 잇따른 손실로 무거운 공기가 감돕니다."
        : $"{plan.Scene}. {f.Node} 출격을 앞두고 긴장감이 감돕니다.";

    // ------------------------------------------------------------------
    // Script to briefing steps
    // ------------------------------------------------------------------

    public const string EndLine = "화상 회의가 종료되었습니다.";

    /// <summary>
    /// The briefing steps of a script: the scene as a narration line, enter = show the portrait, leave = hide it,
    /// a line = the talking portrait of that slot with the subtitle (two steps when it is longer than a line), and
    /// a closing narration. The adjutant has slot 0; the others take the lowest free slot when they enter.
    /// </summary>
    public static List<MissionSpecBuilder.BriefingStep> ToSteps(Script s, Plan plan)
    {
        var steps = new List<MissionSpecBuilder.BriefingStep>();
        var slotOf = new Dictionary<string, uint>(StringComparer.OrdinalIgnoreCase);
        var used = new HashSet<uint>();
        foreach (string part in SplitLine(s.Scene))
            steps.Add(Narrate($"\x06{part}"));
        foreach (var e in s.Events)
        {
            var m = plan.Find(e.Who);
            if (m == null) continue;
            switch (e.Type)
            {
                case "enter":
                {
                    uint slot = m.Side == SideAdjutant ? 0u : Enumerable.Range(1, 3).Select(i => (uint)i).FirstOrDefault(i => !used.Contains(i), 3u);
                    if (m.Side == SideAdjutant && used.Contains(0)) slot = Enumerable.Range(1, 3).Select(i => (uint)i).First(i => !used.Contains(i));
                    used.Add(slot);
                    slotOf[m.Id] = slot;
                    steps.Add(new() { Action = "show", Slot = slot, UnitId = m.Portrait, Speaker = m.Side, Race = m.Race });
                    break;
                }
                case "leave":
                    if (slotOf.Remove(m.Id, out uint left))
                    {
                        used.Remove(left);
                        steps.Add(new() { Action = "hide", Slot = left, Speaker = m.Side });
                    }
                    break;
                default:
                {
                    if (!slotOf.TryGetValue(m.Id, out uint slot)) continue;
                    var parts = SplitLine(e.Ko ?? "");
                    for (int i = 0; i < parts.Count; i++)
                    {
                        steps.Add(new()
                        {
                            Action = "speak",
                            Slot = slot,
                            DurationMs = (uint)Math.Clamp(2600 + parts[i].Length * 40, 3200, 6000),
                            Subtitle = $"\x07{m.Name}: \x04{parts[i]}",
                            Speaker = m.Side,
                            Race = m.Race,
                            VoiceText = i == 0 && !string.IsNullOrWhiteSpace(e.En) ? e.En : null,
                            Continued = i > 0,
                            Objective = e.Objective
                        });
                    }
                    break;
                }
            }
        }
        steps.Add(Narrate($"\x06{EndLine}"));
        return steps;
    }

    private static MissionSpecBuilder.BriefingStep Narrate(string text) =>
        new() { Action = "narrate", Subtitle = text, DurationMs = (uint)Math.Clamp(2000 + text.Length * 30, 2500, 4500) };

    /// <summary>Actions the builder writes for the steps, the header included (a line with its sound counts four).</summary>
    public static int ActionCount(IEnumerable<MissionSpecBuilder.BriefingStep> steps) => HeaderActions + steps.Sum(st => st.Action switch
    {
        "show" or "hide" or "wait" => 1,
        "narrate" => 2,
        "speak" => st.Continued ? 3 : 4,
        _ => 0
    });

    /// <summary>A line as at most two briefing lines of <see cref="MaxLineChars"/>: split at a sentence end, else a space, near the middle.</summary>
    public static List<string> SplitLine(string line)
    {
        string v = (line ?? "").Trim();
        if (v.Length <= MaxLineChars) return new List<string> { v };
        int best = -1;
        double bestScore = double.MaxValue;
        for (int i = 1; i < v.Length - 1; i++)
        {
            bool sentence = ".!?。".Contains(v[i - 1]) && v[i] == ' ';
            bool space = v[i] == ' ';
            if (!space) continue;
            int left = i, right = v.Length - i - 1;
            if (left > MaxLineChars || right > MaxLineChars) continue;
            double score = Math.Abs(left - right) - (sentence ? 40 : 0);
            if (score < bestScore) { bestScore = score; best = i; }
        }
        if (best < 0) best = Math.Min(MaxLineChars, v.Length / 2);
        string a = v[..best].Trim(), b = v[best..].Trim();
        if (b.Length > MaxLineChars) b = b[..(MaxLineChars - 1)] + "…";
        return new List<string> { a, b };
    }
}
