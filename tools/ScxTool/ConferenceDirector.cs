using System.Text;
using System.Text.RegularExpressions;

namespace ScxTool;

/// <summary>
/// The mission briefing as a conference (T039; T056). A script is a scene line and events in order: someone joins
/// (a portrait appears), speaks, makes an announcement, or leaves (the portrait goes). Up to four people take part at
/// once (the briefing's four portrait slots); the player is the silent fifth.
/// The server picks the meeting type, who takes part and the story material (why here, why now, what is at stake,
/// each character's traits); the AI writes the conversation. Since T056 the server no longer fixes the order of the
/// conversation, only what must hold: nobody speaks before joining or after leaving, at most four at once, no
/// position on the map, no goal while an enemy listens, the last line gives the goal. A script that breaks one is
/// replaced by the built-in script of the same meeting.
/// A scenario meets by video (SF) or in person ("in_person", history: people come to the camp; no calls at all).
/// </summary>
public static class ConferenceDirector
{
    public static readonly string[] MeetingTypes = { "superior_order", "ally_proposal", "enemy_taunt", "intercepted", "three_way" };

    public const int MaxPresent = 4;
    /// <summary>Places a script should name at most (T092: unknown place names lost players new to the world).</summary>
    public const int MaxPlaceNames = 2;
    /// <summary>
    /// Most lines (say and notice) a script may have, counted after a speaker's lines in a row are joined
    /// (<see cref="JoinSameSpeaker"/>): one line is one transmission (T056: 30; T075: 20; T086: 12, still too long in the game).
    /// </summary>
    public const int MaxSpeechEvents = 12;
    /// <summary>Lines the AI is asked for: a conversation, not a line each (T056: 20 to 28; T075: 14 to 18; T086: 60% of that, 8 to 11).</summary>
    public const int WantSpeechMin = 8, WantSpeechMax = 11;
    /// <summary>
    /// Korean characters of all lines together the AI is asked for (T086). The T075 scripts had about 800; with fewer
    /// lines the AI wrote longer ones and kept about 750, so the budget asks for 60% of 800 outright.
    /// </summary>
    public const int WantTotalCharsMin = 400, WantTotalCharsMax = 550;
    /// <summary>
    /// Longest spoken line, speaker name not counted (T086). The transmission box scrolls, so one speaker's turn stays in
    /// one line of several sentences. 250 characters take 20 seconds to read at the T083 pace (2.5 s + 70 ms a
    /// character, <see cref="BriefingTiming.MaxMs"/>): about 2.6 lines of the box without scrolling (95 each,
    /// <see cref="BriefingDirector.MaxLineChars"/>). A longer line is split in two transmissions.
    /// </summary>
    public const int MaxLineChars = 250;
    /// <summary>Longest scene line: a narration line the box shows without scrolling (T033).</summary>
    public const int SceneLineChars = BriefingDirector.MaxLineChars;
    /// <summary>StarCraft runs at most 64 actions in a trigger; the briefing is one trigger.</summary>
    public const int MaxBriefingActions = 64;
    /// <summary>Actions the builder puts before the first step: mission objectives and a short wait.</summary>
    public const int HeaderActions = 2;

    public const string SideAdjutant = "adjutant", SideAlly = "ally", SideEnemy = "enemy";
    public const string MediumVideo = "video", MediumInPerson = "in_person";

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
        /// <summary>formal (존댓말) | informal (반말) | empty, kept to the last line (T063 data, T062).</summary>
        public string SpeechRegister { get; init; } = "";
        public string RegisterNote { get; init; } = "";
        /// <summary>The member's traits from scenarios/character_traits.json (T056), empty without them.</summary>
        public List<CharacterTraits.Trait> Traits { get; init; } = new();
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
        /// <summary>video | in_person (the scenario's briefingMedium, T056).</summary>
        public string Medium { get; init; } = MediumVideo;
        public List<Member> Allies { get; init; } = new();
        public List<Member> Enemies1 { get; init; } = new();
        public List<Member> Enemies2 { get; init; } = new();
        /// <summary>Who the player is (T063 data, T062): present, never speaking; null for an unnamed commander.</summary>
        public PlayerCharacterDef? Player { get; init; }
        /// <summary>The scenario's words of its world (T063 data, T062).</summary>
        public VocabularyDef? Vocabulary { get; init; }
    }

    /// <summary>
    /// What the mission is about, for the AI to weave into the conversation (T056): why this place, why now, what each
    /// side wants, what changes when the player wins or loses, and the battle's own facts (waves, reinforcements,
    /// target) for an intercepted order to match. Empty parts are left out of the prompt.
    /// </summary>
    public sealed class Story
    {
        public string WhyHere { get; init; } = "";
        public string WhyNow { get; init; } = "";
        public string PlayerAim { get; init; } = "";
        public string EnemyAim { get; init; } = "";
        public string IfWin { get; init; } = "";
        public string IfLose { get; init; } = "";
        public string BattleFacts { get; init; } = "";
    }

    public sealed class Plan
    {
        public string MeetingType { get; init; } = "enemy_taunt";
        public string MissionType { get; init; } = "annihilation";
        public Cast Cast { get; init; } = new();
        /// <summary>Who may join besides the adjutant, in the order they usually come.</summary>
        public List<Member> Guests { get; init; } = new();
        /// <summary>Guests the AI may leave out (an ally who joins the talk after the enemy, T056).</summary>
        public HashSet<string> Optional { get; init; } = new(StringComparer.OrdinalIgnoreCase);
        public string EnemyRelation { get; init; } = "hostile";
        public bool PlayerNoDiplomacy { get; init; }
        public string Scene { get; init; } = "";
        public Story Story { get; init; } = new();
        /// <summary>Place and faction names a line may say as they are, compass word inside them or not ("남부 정제소", T056).</summary>
        public List<string> PlaceNames { get; init; } = new();
        /// <summary>T121: mirror | ffa | coalition, or "" (a plain 1:1 or the old two-enemy form).</summary>
        public string Composition { get; set; } = "";
        /// <summary>T121: enemy sides the script must name at least once (turncoat factions).</summary>
        public List<string> MustName { get; set; } = new();
        /// <summary>T121: the names of the enemy sides, slot order.</summary>
        public List<string> EnemySides { get; set; } = new();

        public string Medium => Cast.Medium;
        public bool InPerson => Cast.Medium == MediumInPerson;
        public IEnumerable<Member> Everyone => Guests.Prepend(Cast.Adjutant);
        public Member? Find(string? id) => Everyone.FirstOrDefault(m => m.Id.Equals(id ?? "", StringComparison.OrdinalIgnoreCase));

        /// <summary>
        /// Someone in the meeting who holds the player's title too (T090: a superior cerebrate "정신체 오르쿠스" in the
        /// meeting of the player cerebrate 넥사르). The player keeps the bare title and this one is called by name
        /// (T093). Null when nobody does.
        /// </summary>
        public Member? TitleTwin => string.IsNullOrWhiteSpace(Cast.Player?.Name) || string.IsNullOrWhiteSpace(Cast.PlayerTitle) ? null
            : Everyone.FirstOrDefault(m => (m.Title + " " + m.Name).Contains(Cast.PlayerTitle, StringComparison.Ordinal));

        /// <summary>
        /// The ways a line could name the player (T093: the player is called only by the fixed title): the full name,
        /// each word of two or more letters ("바스크"), and the family name with the title ("서 사령관" for 서진혁).
        /// </summary>
        public List<string> PlayerNameMarks()
        {
            var p = Cast.Player;
            if (p == null || string.IsNullOrWhiteSpace(p.Name)) return new();
            string name = p.Name.Trim();
            var marks = name.Split(' ', StringSplitOptions.RemoveEmptyEntries).Where(x => x.Length >= 2).Append(name).ToList();
            // a one-word Korean name of 3 or 4 letters starts with a one-letter family name
            if (!name.Contains(' ') && name.Length is 3 or 4 && !string.IsNullOrWhiteSpace(Cast.PlayerTitle))
                marks.Add($"{name[0]} {Cast.PlayerTitle}");
            return marks.Distinct().ToList();
        }

        /// <summary>
        /// The first white line of the briefing (T092): only who and where, "발카리온 성간 함대, 기함 함교". The meeting
        /// place loses the faction's name in front ("칼락스 군체의 메인 하이브" → "메인 하이브").
        /// </summary>
        public string SceneLine
        {
            get
            {
                string faction = Cast.Adjutant.FactionName.Trim(), place = (Scene ?? "").Trim();
                if (faction.Length > 0 && place.StartsWith(faction))
                {
                    place = place[faction.Length..].Trim();
                    if (place.StartsWith("의 ")) place = place[2..].Trim();
                }
                if (place.Length == 0) return faction;
                return faction.Length == 0 ? place : $"{faction}, {place}";
            }
        }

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

    /// <summary>A faction name without its bracketed part ("조조군 (위)" → "조조군").</summary>
    public static string ShortName(string name) => Regex.Replace(name ?? "", @"\s*[\(\[（].*?[\)\]）]\s*", " ").Trim();

    public static string MediumOf(ScenarioDefinition sc) =>
        string.Equals((sc.BriefingMedium ?? "").Trim(), MediumInPerson, StringComparison.OrdinalIgnoreCase) ? MediumInPerson : MediumVideo;

    public static Cast BuildCast(ScenarioDefinition sc, string playerRace, ScenarioFactionDef pFac, ScenarioFactionDef e1Fac,
        ScenarioFactionDef? e2Fac, int missionNum, Defaults d, string? assassinationTarget, string e1Race, string? e2Race,
        IReadOnlyDictionary<string, CharacterTraits.Trait>? traits = null, int? year = null)
    {
        var bc = sc.BriefingCast;
        traits ??= new Dictionary<string, CharacterTraits.Trait>();
        // Only people active in the campaign year take part (T056: no 손견 and 주유 at one meeting).
        List<BriefingMemberDef> MembersOf(string factionId) =>
            (bc?.FactionMembers.FirstOrDefault(kv => kv.Key.Equals(factionId, StringComparison.OrdinalIgnoreCase)).Value ?? new())
            .Where(m => m.ActiveIn(year)).ToList();
        var adj = bc?.Adjutants.FirstOrDefault(kv => kv.Key.Equals(playerRace, StringComparison.OrdinalIgnoreCase)).Value;
        if (adj != null && !adj.ActiveIn(year))
        {
            // An adjutant not yet (or no longer) active gives way to someone of the player's side who is, with the
            // adjutant's place toward the player (title, address, scene) kept.
            var stand = MembersOf(pFac.Id).FirstOrDefault(m => !m.IsLeader) ?? MembersOf(pFac.Id).FirstOrDefault();
            // Nobody of the player's side is active that year: an unnamed aide of the faction, as an enemy side with
            // nobody active sends an unnamed envoy (T056 review: no 조조 as adjutant after his death).
            adj = stand == null ? new BriefingAdjutantDef
            {
                Id = $"{pFac.Id}_aide", Name = $"{ShortName(pFac.Name)} 참모", Title = "참모", FactionId = pFac.Id, PortraitUnitId = adj.PortraitUnitId,
                SpeechStyle = "간결하고 사무적인 존댓말", Personality = "차분하고 신중함", Relation = "subordinate", SpeechRegister = "formal",
                PlayerTitle = adj.PlayerTitle, PlayerAddress = adj.Relation == "superior" ? adj.PlayerTitle : adj.PlayerAddress, HqScene = adj.HqScene
            } : new BriefingAdjutantDef
            {
                Id = stand.Id, Name = stand.Name, Title = stand.Title, FactionId = pFac.Id, PortraitUnitId = stand.PortraitUnitId,
                SpeechStyle = stand.SpeechStyle, Personality = stand.Personality, Traits = stand.Traits, ActiveYears = stand.ActiveYears,
                SpeechRegister = stand.SpeechRegister, RegisterNote = stand.RegisterNote,
                Relation = stand.IsLeader ? "superior" : adj.Relation, PlayerTitle = adj.PlayerTitle,
                PlayerAddress = stand.IsLeader ? adj.PlayerTitle : adj.PlayerAddress, HqScene = adj.HqScene
            };
        }

        string defaultTitle = playerRace switch { "Zerg" => "정신체", "Protoss" => "집정관", _ => "사령관" };
        var adjutant = adj != null
            ? Make(adj, SideAdjutant, pFac, playerRace, traits)
            : new Member { Id = "hq", Name = d.CommanderLabel, Title = "부관", Side = SideAdjutant, FactionId = pFac.Id, FactionName = pFac.Name, Race = playerRace, Portrait = d.CommanderPortrait };

        var allies = MembersOf(pFac.Id).Where(m => !m.Id.Equals(adjutant.Id, StringComparison.OrdinalIgnoreCase))
            .Select(m => Make(m, SideAlly, pFac, playerRace, traits)).ToList();
        if (allies.Count == 0)
            allies.Add(new Member { Id = "hero", Name = d.HeroName, Title = "야전 지휘관", Side = SideAlly, FactionId = pFac.Id, FactionName = pFac.Name, Race = playerRace, Portrait = d.HeroPortrait });

        List<Member> Enemies(ScenarioFactionDef fac, string race)
        {
            var list = MembersOf(fac.Id).Select(m => Make(m, SideEnemy, fac, race, traits)).ToList();
            // A side whose listed people are all out of the campaign year sends an unnamed envoy (T056), not its leader by name.
            bool listed = bc?.FactionMembers.Any(kv => kv.Key.Equals(fac.Id, StringComparison.OrdinalIgnoreCase) && kv.Value.Count > 0) == true;
            if (list.Count == 0 && listed)
                list.Add(new Member { Id = $"{fac.Id}_envoy", Name = $"{fac.Name} 사자", Title = "사자", Side = SideEnemy, FactionId = fac.Id, FactionName = fac.Name, Race = race, Portrait = BriefingDirector.EnemyPortrait(race), Personality = "거만하고 위협적임" });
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
            Medium = MediumOf(sc),
            Player = pFac.PlayerCharacter,
            Vocabulary = sc.Vocabulary,
            Allies = Rotate(allies, missionNum),
            Enemies1 = e1,
            Enemies2 = e2
        };
    }

    private static Member Make(BriefingMemberDef m, string side, ScenarioFactionDef fac, string race, IReadOnlyDictionary<string, CharacterTraits.Trait> traits) => new()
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
        IsLeader = m.IsLeader,
        Traits = CharacterTraits.Resolve(m.Traits, traits),
        // The person's own register, else the first trait's that has one (T063).
        SpeechRegister = !string.IsNullOrWhiteSpace(m.SpeechRegister) ? m.SpeechRegister.Trim().ToLowerInvariant()
            : CharacterTraits.Resolve(m.Traits, traits).Select(t => t.SpeechRegister).FirstOrDefault(r => !string.IsNullOrWhiteSpace(r))?.Trim().ToLowerInvariant() ?? "",
        RegisterNote = m.RegisterNote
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

    public static Plan MakePlan(string meetingType, string missionType, Cast cast, string enemyRelation, bool playerNoDiplomacy,
        Story? story = null, IEnumerable<string>? placeNames = null)
    {
        var usable = UsableTypes(cast);
        if (!usable.Contains(meetingType)) meetingType = usable.Contains("enemy_taunt") ? "enemy_taunt" : usable[0];
        var optional = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var guests = meetingType switch
        {
            // The superior, and (when there is one) an ally whose traits clash with the superior's, to argue with.
            "superior_order" => WithSecondAlly(new List<Member> { cast.Allies.FirstOrDefault(a => a.IsLeader) ?? cast.Allies[0] }, cast, optional),
            // The one with the plan, then the one who decides (a leader when there is one); a clashing pair first.
            "ally_proposal" => ProposalPair(cast.Allies),
            "three_way" => WithSecondAlly(new List<Member> { cast.Enemies1[0], cast.Enemies2[0] }, cast, optional),
            // An enemy, and an ally who can answer the taunt or plan against the overheard orders.
            _ => WithSecondAlly(new List<Member> { cast.Enemies1[0] }, cast, optional)
        };
        return new Plan
        {
            MeetingType = meetingType,
            MissionType = missionType,
            Cast = cast,
            Guests = guests,
            Optional = optional,
            EnemyRelation = enemyRelation,
            PlayerNoDiplomacy = playerNoDiplomacy,
            Scene = cast.HqScene,
            Story = story ?? new Story(),
            PlaceNames = (placeNames ?? Enumerable.Empty<string>()).Where(n => !string.IsNullOrWhiteSpace(n)).Distinct().OrderByDescending(n => n.Length).ToList()
        };
    }

    /// <summary>One more ally the AI may bring in (optional): the one whose traits clash with someone already there, else the first.</summary>
    private static List<Member> WithSecondAlly(List<Member> guests, Cast cast, HashSet<string> optional)
    {
        var free = cast.Allies.Where(a => !guests.Contains(a)).ToList();
        if (free.Count == 0 || guests.Count + 1 >= MaxPresent) return guests;
        var pick = free.FirstOrDefault(a => guests.Any(g => CharacterTraits.Clash(a.Traits, g.Traits)) || CharacterTraits.Clash(a.Traits, cast.Adjutant.Traits)) ?? free[0];
        optional.Add(pick.Id);
        return guests.Append(pick).ToList();
    }

    private static List<Member> ProposalPair(List<Member> allies)
    {
        var decider = allies.FirstOrDefault(a => a.IsLeader) ?? allies[1];
        var others = allies.Where(a => a != decider).ToList();
        var proposer = others.FirstOrDefault(a => CharacterTraits.Clash(a.Traits, decider.Traits)) ?? others[0];
        return new List<Member> { proposer, decider };
    }

    // ------------------------------------------------------------------
    // AI prompt
    // ------------------------------------------------------------------

    /// <summary>What each meeting is for (T056): its purpose, not an order of lines to follow.</summary>
    private static string Purpose(Plan plan, BriefingDirector.Facts f)
    {
        var g = plan.Guests.Where(m => !plan.Optional.Contains(m.Id)).ToList();
        string N(int i) => i < g.Count ? g[i].Name : "";
        string player = f.PlayerFaction;
        return plan.MeetingType switch
        {
            "superior_order" =>
                $"{N(0)}, a superior on the player's side, comes to give this mission. The player must come away knowing why it matters to {player} now and what {N(0)} expects. Others may question it, worry or push back before the order stands. No enemy takes part in this meeting: the enemy is only talked about.",
            "ally_proposal" =>
                $"{N(0)} brings a plan and {N(1)} has to decide. Their views clash (see their personalities): {N(0)} argues for it, {N(1)} tests it with real objections, and the plan that survives the argument is the mission. No enemy takes part in this meeting: the enemy is only talked about.",
            "intercepted" => plan.InPerson
                ? $"The player's side has the words of {N(0)} giving orders to their own troops: what a spy overheard in the enemy camp, or the letter taken from a captured messenger. {N(0)}'s lines are those words. They carry CONCRETE intelligence: what {N(0)}'s troops will do, when (at dawn, when the beacon fire is lit, at the drum) and against what (for example \"증원이 도착하면 정제소를 친다\", \"보급로를 끊어라\") — never where on the map. Make it match the battle facts above. Then the player's side weighs what they learned and builds the counter-plan from it; the goal follows from that plan."
                : $"The player's side overhears {N(0)} giving orders to their own troops on an enemy channel; {N(0)} does not talk to the player. The orders carry CONCRETE intelligence: what {N(0)}'s troops will do, when or on what signal, and against what (for example \"증원이 도착하면 정제소를 친다\", \"보급선을 끊어라\") — never where on the map. Make it match the battle facts above. After the channel closes, the player's side weighs what they heard and builds the counter-plan from it; the goal follows from that plan.",
            "three_way" =>
                $"{N(0)} and {N(1)}, two enemy sides, face the player's side. It is a real quarrel: each one answers the other's last words with mockery or threats, two or three rounds each, in their own voices (\"두고 보자\", \"죽여 주마\" and the like, but their own words). Both leave; then the player's side settles its plan.",
            _ =>
                $"{N(0)}, the enemy, confronts the player's side to taunt them. It becomes a real exchange: {N(0)} mocks or threatens, the adjutant or an ally hits back by turning {N(0)}'s own words around, and {N(0)} answers that again — two or three rounds back and forth. {N(0)} leaves; then the player's side works out the plan."
        };
    }

    /// <summary>
    /// How long each part of the meeting runs (T056): flash-lite wrote 9 to 13 lines when only the total was asked,
    /// so each meeting says how many lines its parts take.
    /// </summary>
    private static string Shape(Plan plan)
    {
        var g = plan.Guests.Where(m => !plan.Optional.Contains(m.Id)).ToList();
        string N(int i) => i < g.Count ? g[i].Name : "";
        return plan.MeetingType switch
        {
            // T086: about 60% of the T075 shapes, a line being one turn of speech.
            "superior_order" => $"about 6 lines of real discussion with {N(0)} (questions, doubts, pushback) before the order stands, then the goal.",
            "ally_proposal" => $"{N(0)}'s plan and {N(1)}'s objections take about 6 lines of back and forth before the decision.",
            "intercepted" => $"{N(0)}'s words are ONE long line of several sentences (they talk on without being answered); nobody of the player's side speaks while {N(0)} is present (they only listen). After that, about 5 lines of the player's side planning the counter-move.",
            "three_way" => $"{N(0)} and {N(1)} each speak 2 times before they leave; after they leave, about 4 lines of the player's side settling the plan.",
            _ => $"{N(0)} speaks 2 or 3 times and each is answered by the player's side; after {N(0)} leaves, about 4 lines of the player's side working out the plan."
        };
    }

    /// <summary>The prompt part for the conference: the story, the characters, the meeting's purpose and the rules that hold.</summary>
    public static string PromptSection(Plan plan, BriefingDirector.Facts f, string chronicle)
    {
        var c = plan.Cast;
        var st = plan.Story;
        var sb = new StringBuilder();
        sb.AppendLine(BriefingDirector.TypeInstruction(plan.MissionType, f));
        sb.AppendLine($"War chronicle so far: {chronicle}");
        if (!string.IsNullOrWhiteSpace(f.Lineup)) sb.AppendLine(f.Lineup);   // T121: mirror, three sides or a coalition
        sb.AppendLine();

        sb.AppendLine("STORY OF THIS MISSION (the conversation must carry it: why this battle is fought here and now and what is at stake. Let it come out in what the characters argue about, order, fear or joke about; never read it out as a list):");
        void Line(string label, string text) { if (!string.IsNullOrWhiteSpace(text)) sb.AppendLine($"  - {label}: {WithoutPositions(text, plan.PlaceNames)}"); }
        Line("Why here", st.WhyHere);
        Line("Why now", st.WhyNow);
        Line($"What {f.PlayerFaction} wants", st.PlayerAim);
        Line("What the enemy wants", st.EnemyAim);
        Line("If the player wins", st.IfWin);
        Line("If the player loses", st.IfLose);
        Line("Battle facts the characters know", st.BattleFacts);
        sb.AppendLine();

        string medium = plan.InPerson
            ? $"The briefing is a MEETING IN PERSON at {plan.Scene}: people come to the camp and talk face to face. This is an age without radios or screens."
            : $"The briefing is a VIDEO CONFERENCE held at {plan.Scene}.";
        sb.AppendLine(medium + " Write it as a script (fields \"scene\" and \"events\").");
        // T092: the first white line is only who and where; the server writes it.
        sb.AppendLine($"\"scene\" is just \"{plan.SceneLine}\" (who and where; no mood sentence). The server writes it as it is.");
        if (c.Player != null && !string.IsNullOrWhiteSpace(c.Player.Name))
        {
            // T062: the player is a person of this world, always present and never speaking.
            // T093: the player is called only by the fixed title of this scenario ("사령관님", "정신체님"); a name would
            // be a stranger to the one playing. The name is not given to the AI at all.
            sb.AppendLine($"THE PLAYER is the {Or(c.Player.Title, c.PlayerTitle)} of {f.PlayerFaction}{(string.IsNullOrWhiteSpace(c.Player.Identity) ? "" : $": {c.Player.Identity}")}. The player is present at the whole meeting and is spoken to, but NEVER speaks (no events for the player).");
            sb.AppendLine($"Characters address the player ONLY by the title \"{c.PlayerAddress}\" ({Or(c.Player.AddressNote, "those who speak politely add 님")}); never by any name, never a name with the title. The goal line names the player this way, like \"{c.PlayerAddress}, …\".");
            if (plan.TitleTwin is { } twin)
            {
                // T093: two of one title in the meeting; the player keeps the title, the other one is called by name
                // (the name without the title: "정신체 오르쿠스" is called "오르쿠스님")
                string bare = twin.Name.Replace(c.PlayerTitle, "").Trim();
                if (bare.Length == 0) bare = twin.Name;
                sb.AppendLine($"{twin.Name} ({twin.Title}) holds the player's title \"{c.PlayerTitle}\" too: the player is still just \"{c.PlayerAddress}\", and {bare} is called by name (\"{bare}\", politely \"{bare}님\"), never by the bare title, so nobody mixes the two up.");
            }
        }
        else
            sb.AppendLine($"The player is the silent participant, the {c.PlayerTitle} of {f.PlayerFaction}. The player never speaks; characters address the player as \"{c.PlayerAddress}\" when they do.");
        sb.AppendLine("CHARACTERS (use exactly these ids in \"who\"):");
        sb.AppendLine($"  - {Describe(c.Adjutant, c)}");
        foreach (var g in plan.Guests) sb.AppendLine($"  - {Describe(g, c)}{(plan.Optional.Contains(g.Id) ? " May be left out." : "")}");
        sb.AppendLine("Give every character a voice of their own from their personality, and let their roles meet: someone decides, someone objects, someone is wrong and is corrected, someone lightens the mood.");
        // T092 (user, T086 samples): a player new to this world should follow every line.
        sb.AppendLine($"PLAIN WORDS: a player who does not know this world must follow every line. Name at most {MaxPlaceNames} places, the mission's own place first; no other planets, sectors, star clusters, networks or invented terms. Call other sides mostly by their race (테란, 저그, 프로토스) or a short name, the full faction name at most once: \"프로토스 통신을 감청하는 데 성공했습니다\" rather than a network's name. Say the story in everyday words.");
        // T062 (P015 second review): a conversation, feelings in the punctuation, a register kept, the world's own words.
        sb.AppendLine("A REAL CONVERSATION: every line reacts to the line just before it — answers it, pushes back, mocks it, agrees and adds, or asks back. Nobody makes a speech past the others; nobody drops one line and vanishes. A question (?) is answered by someone else in the next line or two.");
        sb.AppendLine("FEELINGS IN THE PUNCTUATION: anger, alarm, surprise, triumph end with \"!\"; questions, doubt, disbelief end with \"?\"; a calm report ends with \".\". Never a long run of lines that all end with a period; most scripts have several \"!\" and \"?\".");
        sb.AppendLine("REGISTER: each character speaks 존댓말 (formal) or 반말 (informal) as listed above, from their first line to their last; a formal character never slips into \"…한다\", an informal one never into \"…합니다\" (unless their note says whom they speak politely to).");
        if (c.Vocabulary != null && (c.Vocabulary.Use.Count > 0 || c.Vocabulary.Avoid.Count > 0))
        {
            if (c.Vocabulary.Use.Count > 0) sb.AppendLine($"WORDS OF THIS WORLD (use them where they fit): {string.Join(", ", c.Vocabulary.Use)}.");
            if (c.Vocabulary.Avoid.Count > 0) sb.AppendLine($"WORDS THAT DO NOT BELONG HERE (never use them): {string.Join(", ", c.Vocabulary.Avoid)}.");
        }
        if (!plan.InPerson)
            sb.AppendLine("This is a science-fiction war: units, bases, fleets, sensors, supply lines. No sword-age phrases (목을 베다, 군막, 장수, 성채, 봉화, 창칼, 진을 치다) and no fantasy words.");
        sb.AppendLine();
        sb.AppendLine($"PURPOSE OF THIS MEETING: {Purpose(plan, f)}");
        sb.AppendLine($"LENGTH: {Shape(plan)}");
        if (plan.MeetingType == "three_way")
            sb.AppendLine(plan.EnemyRelation == "allied"
                ? $"{plan.Guests[0].FactionName} and {plan.Guests[1].FactionName} are ALLIED this time: partners who distrust each other, both against {f.PlayerFaction}. They never deny or question that they fight together."
                : $"{plan.Guests[0].FactionName} and {plan.Guests[1].FactionName} are hostile to each other as well, and both threaten {f.PlayerFaction}. They never speak as allies.");
        if (plan.PlayerNoDiplomacy)
            sb.AppendLine($"{f.PlayerFaction} never negotiates: no offers of truce, deals or alliances.");
        sb.AppendLine("YOU DECIDE how the conversation goes. These are only EXAMPLES, not an order to follow:");
        sb.AppendLine(plan.InPerson
            ? $"  - the adjutant may open, or a visitor may already be speaking; an arrival may be announced (\"…께서 직접 찾아오셨습니다\") or someone may simply walk in."
            : $"  - the adjutant may open (\"{c.PlayerAddress}, …\") and announce a call (\"…로부터 화상 통신이 들어왔습니다\"), or a call may cut in unannounced, or the talk may start mid-argument.");
        sb.AppendLine("  - characters may interrupt, disagree, joke, hesitate or lose their temper; the mood follows the war so far.");
        sb.AppendLine("RULES THAT HOLD:");
        sb.AppendLine("  1. Events in order. Types: \"enter\" (joins), \"say\" (a line), \"notice\" (an announcement), \"leave\" (leaves). Nobody speaks before entering or after leaving. Everyone who entered has left at the end. Only the characters listed above take part; anyone else (a target, another commander) is only talked about. An arrival is announced by someone already present; the one arriving speaks only after their \"enter\".");
        sb.AppendLine($"  2. At most {MaxPresent} characters present at the same time.");
        sb.AppendLine("  3. Never say where anything is on the map — not in the title, the scene or any line: no compass words at all (북쪽, 동쪽, 남서쪽, 북부, 남부, 동방 ...), no clock directions, no coordinates. A place name given above may be said as it is.");
        sb.AppendLine("  4. While an enemy is present, never tell the mission goal or the plan.");
        sb.AppendLine("  5. The last spoken line gives the mission goal, said by the adjutant or an ally, marked \"objective\": true. After it only \"leave\" events.");
        sb.AppendLine($"  6. Write AT LEAST {WantSpeechMin} and at most {WantSpeechMax} say/notice events (never more than {MaxSpeechEvents}); count them before you answer: five or six lines are too few, more than {WantSpeechMax} too long. ALL LINES TOGETHER are {WantTotalCharsMin} to {WantTotalCharsMax} Korean characters: most lines one or two short sentences (about 30 to 60 characters); only a character who talks on writes a longer line. Fewer lines must not mean longer lines. Keep it tight: leave out a run of enemy threats, repeated agreement and background said twice; keep the reactions, the feelings and each speaker's register. ONE LINE IS ONE TURN: when a character keeps talking, write it as one \"say\" with several sentences (at most {MaxLineChars} chars; the briefing box scrolls), never two \"say\" events in a row by the same character; an announcement (\"notice\") and the goal line stay lines of their own. Never write the speaker's name inside a line. Each line has \"ko\" and \"en\" (short English voice line, max 200 chars).");
        sb.AppendLine("  7. Correct standard Korean spelling and grammar; no made-up words. Every \"who\" is one of the ids above. Write times, distances, counts and odds in Arabic digits (\"6분 뒤\", \"3분 간격\", \"18분\", \"5,000\"), never as Korean number words (\"여섯 분\", \"세 분\", \"육 분\", \"삼 분\": the voice reads \"세 분\" as three people).");
        if (plan.InPerson)
            sb.AppendLine("  8. No words of calls or devices anywhere: never 통신, 연결, 채널, 화상, 교신, 무전, 송신, 수신, 신호, 회선. People come in person, messengers ride, spies report.");
        return sb.ToString();
    }

    private static string Describe(Member m, Cast c)
    {
        string side = m.Side switch
        {
            SideAdjutant => $"ADJUTANT, {RelationText(c.Relation)}",
            SideEnemy => "ENEMY",
            _ => "ALLY"
        };
        var sb = new StringBuilder($"\"{m.Id}\" = {m.Name} ({m.Title}, {m.FactionName}, {m.Race}), {side}.");
        if (m.Traits.Count > 0)
        {
            sb.Append($" Personality: {string.Join(" / ", m.Traits.Select(t => t.Personality).Where(p => !string.IsNullOrWhiteSpace(p)))}.");
            sb.Append($" Speech: {string.Join(" / ", m.Traits.Select(t => t.SpeechStyle).Where(p => !string.IsNullOrWhiteSpace(p)))}.");
            var roles = m.Traits.Select(t => t.ConversationRole).Where(p => !string.IsNullOrWhiteSpace(p)).ToList();
            if (roles.Count > 0) sb.Append($" In a conversation: {string.Join(" / ", roles)}.");
            if (!string.IsNullOrWhiteSpace(m.SpeechStyle)) sb.Append($" Also: {m.SpeechStyle}.");
        }
        else
        {
            if (!string.IsNullOrWhiteSpace(m.Personality)) sb.Append($" Personality: {m.Personality}.");
            sb.Append($" Speech: {Or(m.SpeechStyle, m.Side == SideEnemy ? "hostile" : "military")}.");
        }
        // T062: the register kept to the last line (T063 data).
        if (m.SpeechRegister == "formal") sb.Append(" Register: 존댓말 (formal) throughout.");
        else if (m.SpeechRegister == "informal") sb.Append(" Register: 반말 (informal) throughout.");
        if (!string.IsNullOrWhiteSpace(m.RegisterNote)) sb.Append($" Register note: {m.RegisterNote}.");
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

    /// <summary>Text for the AI prompt without positions on the map (see <see cref="PositionText.Remove"/>).</summary>
    public static string WithoutPositions(string? text, IEnumerable<string>? placeNames = null) => PositionText.Remove(text, placeNames);

    /// <summary>The text says where something is on the map, place names given aside (see <see cref="PositionText.Has"/>).</summary>
    public static bool HasPosition(string? text, IEnumerable<string>? placeNames = null) => PositionText.Has(text, placeNames);

    private static readonly Regex CallWords = new(@"통신|연결|채널|화상|교신|무전|송신|수신|신호|회선|접속|송출|홀로그램|스크린");

    public static bool HasCallWords(string? text) => !string.IsNullOrWhiteSpace(text) && CallWords.IsMatch(text);

    /// <summary>Survival, resource and rescue missions are not won by wiping the enemy out (T033).</summary>
    // Spaced forms too ("쓸어 버리", "전부 처치", T035). "쓸어" stops before "버…" so the tail is "버려…" (T073).
    private static readonly Regex AssaultWords = new(@"섬멸|쓸어(?=\s*버)|전멸\s*시|궤멸\s*시|박살|초토화|(모조리|전부|모두|싹\s*다|싹)\s*(처치|파괴|없애|죽이|쓸어|부수|부숴|짓밟)|wipe\s*out|annihilate", RegexOptions.IgnoreCase);
    // An order ends like one (T062): "…하십시오", "…하라", "…합시다", "…하세요". "모조리 짓밟아 주마!" is a feeling, not the goal.
    private static readonly Regex OrderEnding = new(@"(십시오|시오|하라|해라|거라|어라|아라|세요|합시다|읍시다|하자|해야\s*합니다|해야\s*한다|입니다\s*목표|목표입니다)\s*[.!?…~]*$");

    /// <summary>A wipe-out order (T062): an assault word in the goal line, or in a sentence that ends as an order.</summary>
    public static bool IsAssaultOrder(string? text, bool objective)
    {
        if (string.IsNullOrWhiteSpace(text) || !AssaultWords.IsMatch(text)) return false;
        if (objective) return true;
        return Regex.Split(text, @"(?<=[.!?…])\s+").Any(s =>
            AssaultWords.Matches(s).Any(m => !Negated(s, m.Index + m.Length))
            && (OrderEnding.IsMatch(s.Trim()) || AssaultVerbEnds(s)));
    }

    // T070: the assault verb itself ends the sentence as a plain order or a resolve: "쓸어버려!", "섬멸해!", "전멸시켜!",
    // "박살 내 버리자!", "섬멸한다.", "섬멸합니다.", "섬멸할 것입니다." (missed since T062). The tail after the assault
    // word is short (one verb), so "박살 내기엔 시간이 부족해" is not one.
    private static readonly Regex AssaultTail = new(
        @"^\s?[가-힣]{0,3}(\s[가-힣]{1,4}){0,2}?\s?(버려|버려라|버리자|버린다|버립니다|버리겠다|버리겠습니다|해|해라|하자|한다|합니다|하겠다|하겠습니다|할\s*것이다|할\s*것입니다|할\s*거다|할\s*겁니다|켜|켜라|키자|킨다|킵니다|키겠다|키겠습니다|킬\s*것이다|킬\s*것입니다|내|내라|내자|낸다|냅니다|내겠다|내겠습니다|낼\s*것이다|낼\s*것입니다)$");
    // Not orders: a feeling ("짓밟아 주마", "…주겠습니다"), what someone means to do ("섬멸하려 한다"), the enemy's aim
    // ("우리를 섬멸할 것이다"), a question.
    private static readonly Regex NotAnOrder = new(@"주마|주겠|주지|줄\s*테|주리라|려\s*(고\s*)?(한다|합니다|해|든다)|우리를|우릴|아군을|우리\s*기지를|본진을");

    private static bool AssaultVerbEnds(string sentence)
    {
        string t = sentence.Trim();
        if (t.EndsWith('?') || NotAnOrder.IsMatch(t)) return false;
        string body = t.TrimEnd('.', '!', '?', '…', '~', ' ');
        var last = AssaultWords.Matches(body).LastOrDefault();
        if (last == null || Negated(body, last.Index + last.Length)) return false;
        string tail = body[(last.Index + last.Length)..];
        if (tail.Length > 10 || !AssaultTail.IsMatch(tail)) return false;
        // "칼락스 군체가 마을을 섬멸한다.": someone else is the subject of a statement, so it tells, not orders (T073).
        return !(Declarative.IsMatch(tail) && OtherSubject(body[..last.Index]));
    }

    private static readonly Regex Declarative = new(@"(버린다|버립니다|버리겠다|버리겠습니다|한다|합니다|하겠다|하겠습니다|할\s*것이다|할\s*것입니다|할\s*거다|할\s*겁니다|킨다|킵니다|키겠다|키겠습니다|킬\s*것이다|킬\s*것입니다|낸다|냅니다|내겠다|내겠습니다|낼\s*것이다|낼\s*것입니다)$");
    // A word marked as the subject (이/가), not an adverb such as "남김없이", "같이", and not "-다가".
    private static readonly Regex SubjectWord = new(@"(?<![가-힣])([가-힣]+?)(이|가)(?=\s)");
    private static readonly Regex NotSubject = new(@"^([가-힣]*없|같|깊|높|많|굳|일찍|낱낱|샅샅|겹겹|곳곳|[가-힣]*다)$");
    // We, you, the commander: "우리 함대가 적을 섬멸한다" is still a resolve.
    private static readonly Regex OwnSide = new(@"우리|아군|아측|본대|우군|^(나|내|저|제|너|네|너희|자네|그대|귀관|당신|여러분|사령관님?|각하)$");

    private static bool OtherSubject(string before)
    {
        foreach (Match m in SubjectWord.Matches(before))
        {
            string word = m.Groups[1].Value;
            if (NotSubject.IsMatch(word)) continue;
            string prev = before[..m.Index].TrimEnd();
            string prevWord = prev.Length == 0 ? "" : prev[(prev.LastIndexOf(' ') + 1)..];
            if (OwnSide.IsMatch(word) || OwnSide.IsMatch(prevWord)) return false;
            return true;
        }
        return false;
    }

    // "전멸시킬 필요는 없다", "섬멸하지 말고", "박살 내지 않아도": the assault word is denied, not ordered (T062 samples).
    private static readonly Regex Denial = new(@"^[^,.!?]{0,8}?(필요\s*(는|가)?\s*없|지\s*(않|말|마)|말고|마라|없다)");
    private static bool Negated(string s, int after) => Denial.IsMatch(s[after..]);

    /// <summary>
    /// Tidies a script (trims lines, drops a speaker name the line starts with, drops lines after the last goal line
    /// that are not leaves) and lists what breaks the conference rules. An empty list: the script can be used.
    /// The rules (T056): nobody speaks before joining or after leaving, everyone has left at the end, at most four at
    /// once, no position on the map (scene and lines; the title is checked by the compiler), no goal while an enemy is
    /// present and never from an enemy, the last line is a goal line, the mission type's victory (no wipe-out order for
    /// a survival), required guests speak, the briefing fits one trigger; in person, no words of calls.
    /// </summary>
    // Sentence endings (T062): polite (…니다, …요, …십시오) and plain (…다, …냐, …라, …자, …군, …지, …나).
    private static readonly Regex FormalEnding = new(@"(십시오|시오|요|죠)\s*[.!?…~]*$");
    private static readonly Regex NidaEnding = new(@"([가-힣])니(다|까)\s*[.!?…~]*$");

    /// <summary>Polite: …요, …죠, …십시오, or …ㅂ니다 / …ㅂ니까 (습니다, 합니까); "…테니까" is plain.</summary>
    private static bool IsFormal(string sentence)
    {
        if (FormalEnding.IsMatch(sentence)) return true;
        var m = NidaEnding.Match(sentence);
        return m.Success && (m.Groups[1].Value[0] - 0xAC00) % 28 == 17;
    }
    private static readonly Regex PlainEnding = new(@"([^니]다|냐|느냐|라|자|군|구나|지|나|가|까|어|아|해|마)\s*[.!?…~]*$");

    /// <summary>
    /// What the script does with feelings and registers (T062), for the record only (never a reason to drop it):
    /// how its lines end (. ! ?), and lines where a formal character speaks plainly or an informal one politely.
    /// Characters whose register changes by whom they speak to (a register note) are not judged.
    /// </summary>
    public static List<string> StyleNotes(Script s, Plan plan)
    {
        var notes = new List<string>();
        var lines = s.Events.Where(e => e.Type is "say" && !string.IsNullOrWhiteSpace(e.Ko)).ToList();
        int dot = 0, bang = 0, ask = 0, other = 0;
        foreach (var e in lines)
        {
            char last = e.Ko!.TrimEnd().LastOrDefault();
            if (last == '!') bang++; else if (last == '?') ask++; else if (last == '.') dot++; else other++;
        }
        notes.Add($"줄 끝: 마침표 {dot} · 느낌표 {bang} · 물음표 {ask}{(other > 0 ? $" · 그 밖 {other}" : "")} (대사 {lines.Count}줄)");
        // T086: the length of the whole script, for the record (the AI is asked for WantTotalChars).
        int total = s.Events.Where(e => e.Type is "say" or "notice").Sum(e => (e.Ko ?? "").Trim().Length);
        notes.Add($"분량: 대사와 알림 {s.Events.Count(e => e.Type is "say" or "notice")}줄, {total}자 (요청 {WantSpeechMin}~{WantSpeechMax}줄, {WantTotalCharsMin}~{WantTotalCharsMax}자)");
        // T092: the scenario's own names (places and factions) the lines say; many of them lose a player new to the world.
        string all = string.Join(" ", s.Events.Where(e => e.Type is "say" or "notice").Select(e => e.Ko ?? ""));
        var names = plan.PlaceNames.Where(n => n.Length >= 2).Distinct().OrderByDescending(n => n.Length)
            .Aggregate((Left: all, Found: new List<string>()), (acc, n) => acc.Left.Contains(n) ? (acc.Left.Replace(n, " "), acc.Found.Append(n).ToList()) : acc).Found;
        if (names.Count > 0)
            notes.Add($"고유명사: 시나리오 지명·세력 이름 {names.Count}개 ({string.Join(", ", names)}){(names.Count > MaxPlaceNames + 1 ? " — 많음" : "")}");
        // T093: the player is called only by the title; a line with the player's name is a warning (never blocked).
        var marks = plan.PlayerNameMarks();
        int named = s.Events.Count(e => e.Type is "say" or "notice" && marks.Any(m => (e.Ko ?? "").Contains(m)));
        if (named > 0)
            notes.Add($"호칭: 플레이어 이름이 대사에 나옴 ({named}줄) — 직함으로만 부를 것");
        foreach (var e in lines)
        {
            var who = plan.Find(e.Who);
            if (who == null || string.IsNullOrWhiteSpace(who.SpeechRegister) || !string.IsNullOrWhiteSpace(who.RegisterNote)) continue;
            // an interjection ("아!", "흠.", "네?") has no register (T086 sample: "아!" was noted as 반말)
            foreach (var sentence in Regex.Split(e.Ko!.Trim(), @"(?<=[.!?…])\s+").Select(x => x.Trim()).Where(x => x.TrimEnd('.', '!', '?', '…', '~').Length > 2))
            {
                bool formal = IsFormal(sentence), plain = !formal && PlainEnding.IsMatch(sentence);
                if (who.SpeechRegister == "formal" && plain) notes.Add($"말투: 존댓말 인물 {who.Name}이(가) 반말 — \"{sentence}\"");
                else if (who.SpeechRegister == "informal" && formal) notes.Add($"말투: 반말 인물 {who.Name}이(가) 존댓말 — \"{sentence}\"");
            }
        }
        return notes;
    }

    /// <summary>
    /// Mends what can be mended without changing what anyone says (T105: one line by someone who never entered threw
    /// away a whole AI script). A member of the meeting who speaks while not present enters just before that line; a
    /// second "enter" of someone present and a "leave" of someone not present are dropped; whoever is still present
    /// after the last line leaves at the end. Everything else is left for Check. Returns what was mended, for the log.
    /// </summary>
    public static List<string> Repair(Script s, Plan plan)
    {
        var fixes = new List<string>();
        var present = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var events = new List<Event>();
        foreach (var e in s.Events)
        {
            string type = (e.Type ?? "").Trim().ToLowerInvariant();
            string id = (e.Who ?? "").Trim();
            if (plan.Find(id) == null && id.ToLowerInvariant() is "adjutant" or "부관" or "hq") id = plan.Cast.Adjutant.Id;
            var who = plan.Find(id);
            if (who == null) { events.Add(e); continue; }   // an unknown name stays for Check
            switch (type)
            {
                case "enter":
                    if (!present.Add(who.Id)) { fixes.Add($"이미 들어와 있는 {who.Name}의 들어옴을 뺌"); continue; }
                    break;
                case "leave":
                    if (!present.Remove(who.Id)) { fixes.Add($"없는 {who.Name}의 나감을 뺌"); continue; }
                    break;
                case "say":
                case "notice":
                    if (present.Add(who.Id))
                    {
                        events.Add(new Event { Type = "enter", Who = who.Id });
                        fixes.Add($"들어오지 않은 {who.Name}이(가) 말하기 전에 들어옴을 넣음");
                    }
                    break;
            }
            events.Add(e);
        }
        if (present.Count > 0)
        {
            foreach (var id in present.ToList()) events.Add(new Event { Type = "leave", Who = id });
            fixes.Add($"끝까지 남은 {string.Join(", ", present.Select(id => plan.Find(id)?.Name ?? id))}의 나감을 넣음");
        }
        s.Events = events;
        return fixes;
    }

    /// <summary>Repair, then Check (T105): the problems that are left, and what was mended.</summary>
    public static List<string> RepairAndCheck(Script s, Plan plan, out List<string> fixes)
    {
        fixes = Repair(s, plan);
        return Check(s, plan);
    }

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
            if (e.En != null) e.En = AiMissionDirector.CleanSingleLine(e.En, 260)?.Trim('"');
        }
        // the first white line is only who and where (T092), whatever the AI wrote there
        s.Scene = plan.SceneLine;
        int lastGoal = s.Events.FindLastIndex(e => e.Objective && e.Type is "say" or "notice");
        if (lastGoal >= 0)
            s.Events = s.Events.Where((e, i) => i <= lastGoal || e.Type == "leave").ToList();
        // One speaker's lines in a row become one transmission (T086) before the lines are counted.
        s.Events = JoinSameSpeaker(s.Events);

        if (string.IsNullOrWhiteSpace(s.Scene)) problems.Add("장면 설명 없음");
        if (HasPosition(s.Scene, plan.PlaceNames)) problems.Add("장면 설명에 위치 표현");
        if (plan.InPerson && HasCallWords(s.Scene)) problems.Add("대면 회의의 장면 설명에 통신 말");
        if (s.Scene.Length > 2 * SceneLineChars) problems.Add($"장면 설명이 {s.Scene.Length}자 (최대 {2 * SceneLineChars}자)");
        if (s.Events.Count == 0) { problems.Add("사건 없음"); return problems; }

        var present = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var spoke = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        int speech = 0, goals = 0;
        int lastSpeech = s.Events.FindLastIndex(e => e.Type is "say" or "notice");
        for (int i = 0; i < s.Events.Count; i++)
        {
            var e = s.Events[i];
            var who = plan.Find(e.Who);
            if (who == null) { problems.Add($"사건 {i + 1}: 모르는 인물 \"{e.Who}\""); continue; }
            switch (e.Type)
            {
                case "enter":
                    if (!present.Add(who.Id)) problems.Add($"사건 {i + 1}: {who.Name}이(가) 이미 들어와 있음");
                    if (present.Count > MaxPresent) problems.Add($"사건 {i + 1}: 동시에 {present.Count}명");
                    break;
                case "leave":
                    if (!present.Remove(who.Id)) problems.Add($"사건 {i + 1}: 없는 {who.Name}이(가) 나감");
                    break;
                case "say":
                case "notice":
                    speech++;
                    spoke.Add(who.Id);
                    if (!present.Contains(who.Id)) problems.Add($"사건 {i + 1}: 들어오지 않은 {who.Name}이(가) 말함");
                    if (string.IsNullOrWhiteSpace(e.Ko)) problems.Add($"사건 {i + 1}: 빈 대사");
                    // One turn is one transmission of at most MaxLineChars (T086); the box scrolls.
                    else if (e.Ko.Length > MaxLineChars) problems.Add($"사건 {i + 1}: 대사가 {e.Ko.Length}자 (최대 {MaxLineChars}자)");
                    if (HasPosition(e.Ko, plan.PlaceNames)) problems.Add($"사건 {i + 1}: 위치 표현");
                    if (KoreanNumbers.HasWordTime(e.Ko ?? "")) problems.Add($"사건 {i + 1}: 시간을 한글 수사로 씀");
                    if (plan.InPerson && HasCallWords(e.Ko)) problems.Add($"사건 {i + 1}: 대면 회의에 통신 말");
                    if (e.Objective)
                    {
                        goals++;
                        if (who.Side == SideEnemy) problems.Add($"사건 {i + 1}: 적이 목표를 말함");
                        if (present.Any(id => plan.Find(id)?.Side == SideEnemy)) problems.Add($"사건 {i + 1}: 적이 있는데 목표를 말함");
                    }
                    // An intercepted enemy is only listened to (T056): the player's side does not answer while it is there.
                    if (plan.MeetingType == "intercepted" && who.Side != SideEnemy && present.Any(id => plan.Find(id)?.Side == SideEnemy))
                        problems.Add($"사건 {i + 1}: 감청 중에 {who.Name}이(가) 말함");
                    if (who.Side != SideEnemy && plan.MissionType is "survival" or "resource_quota" or "ally_rescue_defense" && IsAssaultOrder(e.Ko, e.Objective))
                        problems.Add($"사건 {i + 1}: {plan.MissionType} 미션에 섬멸 지시");
                    break;
                default:
                    problems.Add($"사건 {i + 1}: 모르는 종류 \"{e.Type}\"");
                    break;
            }
        }
        if (present.Count > 0) problems.Add($"끝까지 남은 인물: {string.Join(", ", present)}");
        if (goals == 0) problems.Add("목표 대사 없음");
        else if (lastSpeech >= 0 && !s.Events[lastSpeech].Objective) problems.Add("마지막 대사가 목표가 아님");
        if (lastGoal >= 0 && s.Events.Skip(lastGoal + 1).Any(e => e.Type != "leave")) problems.Add("목표 뒤에 대사가 있음");
        if (speech > MaxSpeechEvents) problems.Add($"대사 {speech}줄 (최대 {MaxSpeechEvents}줄)");
        foreach (var g in plan.Guests.Where(g => !plan.Optional.Contains(g.Id)))
            if (!spoke.Contains(g.Id)) problems.Add($"{g.Name}이(가) 말하지 않음");
        problems.AddRange(LineupProblems(s, plan));
        if (problems.Count == 0 && ActionCount(ToSteps(s, plan)) > MaxBriefingActions)
            problems.Add($"브리핑 트리거 액션이 {MaxBriefingActions}개를 넘음");
        return problems;
    }

    /// <summary>
    /// T121: a turncoat side of the mission is named at least once; in a coalition no line has the two enemies fight
    /// each other, and in three sides no line calls them allies.
    /// </summary>
    public static List<string> LineupProblems(Script s, Plan plan)
    {
        var problems = new List<string>();
        var lines = s.Events.Where(e => e.Type is "say" or "notice").Select(e => e.Ko ?? "").ToList();
        foreach (var name in plan.MustName.Where(n => !string.IsNullOrWhiteSpace(n)))
            if (!lines.Any(l => l.Contains(name, StringComparison.Ordinal))) problems.Add($"적 세력 {name}을(를) 말하지 않음");
        if (plan.Composition == "coalition" && lines.Any(l => l.Contains("서로", StringComparison.Ordinal) && CoalitionBreak.Any(w => l.Contains(w, StringComparison.Ordinal))))
            problems.Add("손잡은 두 적이 서로 싸운다고 말함");
        if (plan.Composition == "ffa" && plan.EnemySides.Count >= 2 && lines.Any(l => FfaBreak.Any(w => l.Contains(w, StringComparison.Ordinal))
                && plan.EnemySides.Take(2).All(n => l.Contains(n, StringComparison.Ordinal))))
            problems.Add("서로 싸우는 두 적을 동맹이라고 말함");
        return problems;
    }

    private static readonly string[] CoalitionBreak = { "싸우", "싸움", "적대", "견제", "물어뜯" };
    private static readonly string[] FfaBreak = { "손잡", "손을 잡", "동맹", "연합" };

    private static bool Same(string? a, string? b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// The events with each run of "say" lines by one speaker joined into one line of several sentences (T086: the
    /// transmission box scrolls, and a speaker cut into short lines read badly in the game). An announcement
    /// ("notice") and the goal line stay lines of their own, and a join stops before the line would pass
    /// <see cref="MaxLineChars"/>. The events given are not changed.
    /// </summary>
    public static List<Event> JoinSameSpeaker(IEnumerable<Event> events)
    {
        var joined = new List<Event>();
        foreach (var e in events)
        {
            var last = joined.Count > 0 ? joined[^1] : null;
            if (last != null && Same(last.Type, "say") && Same(e.Type, "say") && !last.Objective && !e.Objective
                && Same(last.Who, e.Who) && !string.IsNullOrWhiteSpace(last.Ko) && !string.IsNullOrWhiteSpace(e.Ko)
                && last.Ko!.Trim().Length + 1 + e.Ko!.Trim().Length <= MaxLineChars)
            {
                joined[^1] = new Event
                {
                    Type = last.Type,
                    Who = last.Who,
                    Ko = last.Ko.Trim() + " " + e.Ko.Trim(),
                    En = string.Join(" ", new[] { last.En, e.En }.Where(x => !string.IsNullOrWhiteSpace(x)).Select(x => x!.Trim())) is { Length: > 0 } en ? en : null
                };
            }
            else joined.Add(e);
        }
        return joined;
    }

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
        // times in digits (T082): "여섯 분 뒤" read as "six persons later"
        return KoreanNumbers.Digits(v.Trim('"', '“', '”').Trim(), out _);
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
        // Each speaker keeps their register (T070): 존댓말 people say the plain template lines politely, 반말 people
        // the polite ones plainly; without a register, a superior adjutant speaks plainly and the rest as written.
        string InRegister(Member m, string ko) => m.SpeechRegister switch
        {
            "formal" => Polite(ko),
            "informal" => Plain(ko),
            _ => plainAdjutant && m == a ? Plain(ko) : ko
        };
        void Say(Member m, string ko, string en, bool goal = false, string type = "say") =>
            ev.Add(new Event { Type = type, Who = m.Id, Ko = InRegister(m, ko), En = en, Objective = goal });
        string L(string role) => BriefingDirector.KoLine(plan.MissionType, role, f, plan);
        string E(string role) => BriefingDirector.EnLine(plan.MissionType, role, f, plan.EnemyRelation);
        // the player is called only by the scenario's fixed title (T093)
        string title = plan.Cast.PlayerTitle, addr = plan.Cast.PlayerAddress, goalAddr = addr;
        var required = plan.Guests.Where(g => !plan.Optional.Contains(g.Id)).ToList();
        string Calls(IEnumerable<Member> ms) => string.Join(", ", ms.Select(m => m.Side == SideEnemy ? $"{m.FactionName}의 {m.Name}" : m.Name));
        // The announcement of who joins: a call by video, a visit in person (T056).
        string Arrival(IEnumerable<Member> ms, bool enemy) => plan.InPerson
            ? $"{addr}, {AiMissionDirector.KoJosa(Calls(ms), "이/가")} 직접 찾아왔습니다. 들라 하겠습니다."
            : $"{addr}, {AiMissionDirector.KoJosa(Calls(ms), "으로/로")}부터 {(enemy ? "" : "화상 ")}통신이 들어왔습니다. 연결하겠습니다.";

        Enter(a);
        switch (plan.MeetingType)
        {
            case "superior_order":
            {
                var g = required[0];
                Say(a, $"{addr}, {L("situation")}", E("situation"));
                Say(a, Arrival(new[] { g }, false), plan.InPerson ? "A visitor has come in person." : "Incoming transmission. Connecting.", type: "notice");
                Enter(g);
                Say(g, $"{title}, {g.Name}입니다. {L("intel")}", E("intel"));
                Say(g, L("order"), E("order"), goal: true);
                Leave(g);
                break;
            }
            case "ally_proposal":
            {
                var (p, d) = (required[0], required[1]);
                Say(a, $"{addr}, {L("situation")}", E("situation"));
                Say(a, Arrival(required, false), plan.InPerson ? "Visitors have come in person." : "Incoming transmission. Connecting.", type: "notice");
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
                var g = required[0];
                Say(a, $"{addr}, {L("situation")}", E("situation"));
                Say(a, plan.InPerson
                        ? $"{addr}, 첩자가 {g.FactionName}의 진중에서 엿들은 말을 전해 왔습니다."
                        : $"{addr}, {g.FactionName}의 통신을 가로챘습니다. 연결하겠습니다.",
                    plan.InPerson ? "Our spy brought back what he overheard." : "We intercepted their channel. Listen.", type: "notice");
                Enter(g);
                Say(g, L("internal"), E("internal"));
                Say(g, L("internal2"), E("internal2"));
                Leave(g);
                Say(a, $"{goalAddr}, 들으셨습니까. {L("order")}", E("order"), goal: true);
                break;
            }
            case "three_way":
            {
                var (g1, g2) = (required[0], required[1]);
                Say(a, $"{addr}, {L("situation")}", E("situation"));
                Say(a, Arrival(required, true), plan.InPerson ? "Envoys of both sides have come." : "Two transmissions incoming. Connecting.", type: "notice");
                Enter(g1);
                Enter(g2);
                Say(g1, L("e1_to_e2"), E("e1_to_e2"));
                Say(g2, L("e2_reply"), E("e2_reply"));
                Say(g1, L("e1_turn"), E("e1_turn"));
                Say(a, L("retort"), E("retort"));
                Leave(g1);
                Leave(g2);
                Say(a, $"{goalAddr}, {L("order")}", E("order"), goal: true);
                break;
            }
            default: // enemy_taunt
            {
                var g = required[0];
                Say(a, $"{addr}, {L("situation")}", E("situation"));
                Say(a, plan.InPerson
                        ? $"{addr}, {AiMissionDirector.KoJosa(Calls(new[] { g }), "이/가")} 보낸 사자가 와 있습니다. 들라 하겠습니다."
                        : Arrival(new[] { g }, true),
                    plan.InPerson ? "An enemy envoy has come." : "Enemy transmission incoming. Connecting.", type: "notice");
                Enter(g);
                Say(g, L("taunt"), E("taunt"));
                Say(a, L("retort"), E("retort"));
                Say(g, L("taunt2"), E("taunt2"));
                Leave(g);
                Say(a, $"{goalAddr}, {L("order")}", E("order"), goal: true);
                break;
            }
        }
        // T121: who the enemy sides are (a turncoat of the player's race, three sides, a coalition): the adjutant's
        // first line says it too, so the script keeps its number of lines and trigger actions.
        if (!string.IsNullOrWhiteSpace(f.LineupKo) && ev.FirstOrDefault(e => e.Type == "say" && e.Who == a.Id) is { } first)
            first.Ko = $"{first.Ko} {InRegister(a, f.LineupKo)}";
        Leave(a);
        return new Script { MeetingType = plan.MeetingType, Scene = plan.SceneLine, Events = ev, Source = "builtin" };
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

    /// <summary>
    /// A plain built-in line in polite speech, for a character who speaks 존댓말 (T070): "돌파한다" → "돌파합니다",
    /// "남기지 않겠다" → "남기지 않겠습니다", "우리 것이다" → "우리 것입니다", "와 봐라" → "와 봐요", "내주지 마라" →
    /// "내주지 마세요", "결판을 내자" → "결판을 내시죠", "몰아내 주마" → "몰아내 주겠습니다", "끝난 줄 아나?" →
    /// "끝난 줄 압니까?", "무엇을 하겠다는 거냐" → "…겁니까", "어리석군" → "어리석군요", "노린다고?" → "노린다고요?".
    /// Only sentence ends change; polite ends stay as they are.
    /// </summary>
    public static string Polite(string line)
    {
        static char WithJong(char syl, int jong) => (char)(syl - (syl - 0xAC00) % 28 + jong);
        static int Jong(char syl) => syl >= 0xAC00 && syl <= 0xD7A3 ? (syl - 0xAC00) % 28 : -1;
        return Regex.Replace(line, @"([가-힣])(다|라|자|마|나|냐|군|고|데)(?=\s*[.!?…,]*\s*$|\s*[.!?…]+\s)", m =>
        {
            char syl = m.Groups[1].Value[0];
            char before = m.Index > 0 ? line[m.Index - 1] : ' ';
            bool question = line[(m.Index + m.Length)..].TrimStart().StartsWith('?');
            string end = m.Groups[2].Value;
            int jong = Jong(syl);
            switch (end)
            {
                case "다":
                    if (syl == '니') return m.Value;                                  // …니다 is polite already
                    if (syl == '는') return "습니다";                                 // 않는다 → 않습니다
                    if (jong == 4) return WithJong(syl, 17) + "니다";                 // 한다 → 합니다, 낸다 → 냅니다
                    // No final consonant: a noun with 이다 dropped ("작은 부대다" → "부대입니다", "거기까지다"), except
                    // 이다 itself and adjective stems ("크다" → "큽니다", "아니다" → "아닙니다").
                    // T073: …하다 ("필요하다" → "필요합니다", but "부하다" → "부하입니다"), …르다 ("다르다" → "다릅니다"),
                    // …리다 after ㄹ or in "느리다" and the like ("밀리다" → "밀립니다", "자리다" → "자리입니다").
                    if (jong == 0 && (syl == '이' || "크쁘프니르".Contains(syl) || (syl == '하' && !"부지".Contains(before))
                        || (syl == '리' && (Jong(before) == 8 || "느흐어드버그가내부".Contains(before)))))
                        return WithJong(syl, 17) + "니다";
                    if (jong == 0) return syl + "입니다";
                    return syl + "습니다";                                            // 겠다 → 겠습니다, 었다 → 었습니다
                case "라":
                    if (jong != 0 || syl == '이') return m.Value;
                    return syl == '마' ? "마세요" : syl + "요";                       // 봐라 → 봐요, 마라 → 마세요
                case "자":
                    return jong == 0 ? syl + "시죠" : syl + "으시죠";                // 내자 → 내시죠 ("냅시다" is not 존댓말)
                case "마":
                    return syl == '주' ? "주겠습니다" : m.Value;                      // 주마 → 주겠습니다
                case "나":
                case "냐":
                    if (syl == '니') return m.Value;
                    if (end == "나" && !question) return m.Value;                     // "둘 중 하나." is no question (T073)
                    return jong == 0 ? WithJong(syl, 17) + "니까" : syl + "습니까";  // 아나 → 압니까, 같나 → 같습니까
                case "군":
                    // "어리석군" → "어리석군요"; "아군.", "적군", "원군" are nouns (T073).
                    return "아적대우본합란원해공육장규병맹국왕귀".Contains(syl) ? m.Value : syl + "군요";
                case "고":
                    return syl == '다' ? "다고요" : m.Value;                          // 노린다고? → 노린다고요?
                default: // 데
                    return syl == '텐' ? "텐데요" : m.Value;                          // 바쁠 텐데 → 바쁠 텐데요
            }
        });
    }

    private static bool EndsInVowel(string word)
    {
        char last = word.TrimEnd()[^1];
        if (last >= 0xAC00 && last <= 0xD7A3) return (last - 0xAC00) % 28 == 0;
        return !char.IsDigit(last) || "2459".Contains(last);   // 둘/넷/다섯/아홉 … are read with a vowel end
    }

    // ------------------------------------------------------------------
    // Script to briefing steps
    // ------------------------------------------------------------------

    public const string EndLine = "화상 회의가 종료되었습니다.";
    public const string EndLineInPerson = "회의를 마쳤습니다.";

    /// <summary>The closing narration: the call ends by video, the meeting ends in person (T056).</summary>
    public static string EndLineOf(Plan plan) => plan.InPerson ? EndLineInPerson : EndLine;

    /// <summary>
    /// The briefing steps of a script: the scene as a narration line, enter = show the portrait, leave = hide it,
    /// a line = the talking portrait of that slot with the subtitle (one speaker's lines in a row joined into one,
    /// T086; two steps when it is longer than <see cref="MaxLineChars"/>), and a closing narration. The adjutant has slot 0; the others take the lowest free slot when they enter.
    /// </summary>
    public static List<MissionSpecBuilder.BriefingStep> ToSteps(Script s, Plan plan)
    {
        var steps = new List<MissionSpecBuilder.BriefingStep>();
        var slotOf = new Dictionary<string, uint>(StringComparer.OrdinalIgnoreCase);
        var used = new HashSet<uint>();
        foreach (string part in SplitLine(s.Scene, SceneLineChars))
            steps.Add(Narrate($"\x06{part}"));
        foreach (var e in JoinSameSpeaker(s.Events))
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
                    var parts = SplitLine(e.Ko ?? "", MaxLineChars);
                    for (int i = 0; i < parts.Count; i++)
                    {
                        steps.Add(new()
                        {
                            Action = "speak",
                            Slot = slot,
                            DurationMs = BriefingTiming.ReadingMs(parts[i]),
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
        steps.Add(Narrate($"\x06{EndLineOf(plan)}"));
        return steps;
    }

    private static MissionSpecBuilder.BriefingStep Narrate(string text) =>
        new() { Action = "narrate", Subtitle = text, DurationMs = BriefingTiming.ReadingMs(text) };

    /// <summary>Actions the builder writes for the steps, the header included: a line is one transmission action (T056).</summary>
    public static int ActionCount(IEnumerable<MissionSpecBuilder.BriefingStep> steps) => HeaderActions + steps.Sum(st => st.Action switch
    {
        "show" or "hide" or "wait" => 1,
        "narrate" => 2,
        "speak" => 1,
        _ => 0
    });

    /// <summary>
    /// A line as at most two lines of <paramref name="max"/> characters: split at a sentence end, else a space, near
    /// the middle. The scene is split at <see cref="SceneLineChars"/>, a spoken line at <see cref="MaxLineChars"/> (T086).
    /// </summary>
    public static List<string> SplitLine(string line, int max)
    {
        string v = (line ?? "").Trim();
        if (v.Length <= max) return new List<string> { v };
        int best = -1;
        double bestScore = double.MaxValue;
        for (int i = 1; i < v.Length - 1; i++)
        {
            bool sentence = ".!?。".Contains(v[i - 1]) && v[i] == ' ';
            bool space = v[i] == ' ';
            if (!space) continue;
            int left = i, right = v.Length - i - 1;
            if (left > max || right > max) continue;
            double score = Math.Abs(left - right) - (sentence ? 40 : 0);
            if (score < bestScore) { bestScore = score; best = i; }
        }
        if (best < 0) best = Math.Min(max, v.Length / 2);
        string a = v[..best].Trim(), b = v[best..].Trim();
        if (b.Length > max) b = b[..(max - 1)] + "…";
        return new List<string> { a, b };
    }
}
