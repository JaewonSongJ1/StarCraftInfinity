using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace ScxTool;

/// <summary>
/// T144: the pre-match briefing of a tournament match (docs/TOURNAMENT_SCENARIO.md 8, 13.8): a short talk of the
/// commentators (a caster and one or two analysts). The caster introduces the pairing and the map; the analysts say
/// how the map plays and the players' styles, from maps[].traits and entrants[].style when the data has them.
/// The commentators may be real people (the user, 2026-12-25), so a line only introduces the match: the check takes out
/// quotes, catchphrases, private life and judgments of people. The AI's lines are checked and asked for once more with
/// the problems listed; without the AI, or when they still fail, the match's written script goes in.
/// </summary>
public static class TournamentBriefing
{
    public const string SourceAi = "ai", SourceScript = "script";
    /// <summary>T159: a talk of 5~6 lines is asked for; 3~6 are taken, so the older three-line scripts still read.</summary>
    public const int MinLines = 3, MaxLines = 6, AskMinLines = 5, MaxChars = 100;
    public const int MaxOutputTokens = 4096;

    public sealed record Result(TournamentBriefingResult Briefing, bool UsedAi, string Provider, string Model, string Note, string? ErrorKind, bool Retried);

    /// <summary>What the commentators may know on the match day: no story, no history.note (13.8).</summary>
    public sealed record Materials(TournamentDefinition Def, TournamentRoute Route, TournamentMatch Match, IReadOnlyList<TournamentMatch> WonBefore, string PlayerRace);

    public static Materials For(TournamentDefinition def, TournamentRoute route, string race, TournamentMatch match, Func<string, bool> won) =>
        new(def, route, match, route.Matches.TakeWhile(m => m.Id != match.Id).Where(m => won(m.Id)).ToList(), race);

    public static TournamentBriefingResult Script(TournamentMatch match, string note) => new()
    {
        Source = SourceScript,
        Lines = match.Script.Select(l => new TournamentLine { Who = l.Who, Text = l.Text }).ToList(),
        Note = note
    };

    public static Result Generate(CampaignServer.ServerSettings settings, Materials m)
    {
        var route = AiQuality.For(settings, AiQuality.Use.Mission);
        if (!route.Calls)
            return new(Script(m.Match, "AI 미사용 (기본 대본)"), false, "none", "", "AI 미사용 (기본 대본)", null, false);
        if (route.Provider != "ollama" && string.IsNullOrWhiteSpace(settings.AiApiKey))
            return new(Script(m.Match, "API 키 미설정 (기본 대본)"), false, route.Provider, route.Model, "API 키 미설정 (기본 대본)", null, false);

        string user = UserPrompt(m);
        string prompt = user;
        bool retried = false;
        try
        {
            for (int attempt = 1; attempt <= 2; attempt++)
            {
                string raw = AiMissionDirector.CallProviderRawAsync(route.Provider, route.Model, settings.AiApiKey, settings.AiBaseUrl, SystemPrompt, prompt,
                    null, MaxOutputTokens, route.Thinking, attempt == 1 ? "tournament briefing" : "tournament briefing (retry)").GetAwaiter().GetResult();
                var lines = Parse(raw, out string? why);
                var problems = lines == null ? new List<string> { $"JSON을 읽지 못함({why})" } : Check(lines, m);
                if (problems.Count == 0)
                    return new(new TournamentBriefingResult { Source = SourceAi, Lines = lines!, Note = $"AI 생성 ({route.Provider}/{route.Model})" },
                        true, route.Provider, route.Model, $"AI 생성 완료 ({route.Provider}/{route.Model})", null, retried);
                if (attempt == 2)
                {
                    Console.WriteLine($"[대회 브리핑] AI 대본을 쓰지 않고 기본 대본을 씁니다(검사 탈락): {string.Join("; ", problems.Take(4))}");
                    string note = "AI 대본이 검사에 걸려 기본 대본 사용";
                    return new(Script(m.Match, note), true, route.Provider, route.Model, note, null, retried);
                }
                Console.WriteLine($"[대회 브리핑] AI 대본이 검사에 걸려 문제를 알려 주고 한 번 더 요청합니다: {string.Join("; ", problems.Take(4))}");
                prompt = user + AiMissionDirector.RetryNote(problems);
                retried = true;
            }
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[대회 브리핑] AI 실패({route.Provider}/{route.Model}) → 기본 대본: {ex.Message}");
            string note = $"AI 연결 실패({ex.Message}) — 기본 대본 사용";
            return new(Script(m.Match, note), false, route.Provider, route.Model, note, (ex as AiProviderException)?.Kind ?? AiProviderException.Other, retried);
        }
        return new(Script(m.Match, "기본 대본"), false, route.Provider, route.Model, "기본 대본", null, retried);
    }

    internal const string SystemPrompt =
        "You write the short pre-match introduction of a StarCraft tournament broadcast in Korean, spoken by its commentators on the match day before the game. " +
        "The commentators only introduce the match: the pairing, the map and how it plays, the players' styles as given. Only the commentators speak; no player " +
        "or anyone else has a line, and no one is quoted. Use only the facts given. Answer with JSON only: {\"lines\":[{\"who\":\"<speaker id>\",\"text\":\"...\"}]}.";

    internal static string UserPrompt(Materials m)
    {
        var def = m.Def; var match = m.Match; var bc = def.Broadcast;
        string mapName = def.Map(match.Map)?.Name ?? match.Map;
        var traits = TournamentBroadcast.Texts(def.Map(match.Map)?.Traits);
        var edges = UsableEdges(def, match, m.PlayerRace);
        var playerStyle = TournamentBroadcast.Texts(def.Entrant(m.Route.Player)?.Style);
        var oppStyle = TournamentBroadcast.Texts(def.Entrant(match.Opponent.Name)?.Style);
        var excluded = Excluded(def);
        var sb = new StringBuilder();
        sb.AppendLine("PRE-MATCH INTRODUCTION (Korean, polite speech)");
        sb.AppendLine($"Tournament: {def.Tournament.Name}");
        sb.AppendLine($"Match day: {match.History.Date}");
        sb.AppendLine($"Stage: {match.StageName}{(match.Set is int s ? $" {s}세트" : "")}");
        sb.AppendLine($"Player: {m.Route.Player} ({RaceKo(m.PlayerRace)})");
        sb.AppendLine($"Opponent: {match.Opponent.Name} ({RaceKo(match.Opponent.Race)})");
        sb.AppendLine($"Map: {mapName}");
        if (match.Stage == "final" && !string.IsNullOrWhiteSpace(def.Tournament.FinalVenue)) sb.AppendLine($"Venue: {def.Tournament.FinalVenue}");
        sb.AppendLine(traits.Count > 0 ? $"Map traits: {string.Join(" / ", traits)}" : "Map traits: (none given: say nothing about how the map plays)");
        sb.AppendLine(edges.Count > 0 ? $"Map balance for this pairing: {string.Join(" / ", edges)}" : "Map balance for this pairing: (none given: say nothing about which race the map favors)");
        sb.AppendLine(playerStyle.Count > 0 ? $"{m.Route.Player} style: {string.Join(" / ", playerStyle)}" : $"{m.Route.Player} style: (none given: say nothing about it)");
        sb.AppendLine(oppStyle.Count > 0 ? $"{match.Opponent.Name} style: {string.Join(" / ", oppStyle)}" : $"{match.Opponent.Name} style: (none given: say nothing about it)");
        sb.AppendLine("Talking points (facts the commentators may use; nothing else about real records):");
        // a player left out of the scenario is never in the materials (T147)
        foreach (string t in match.TalkingPoints.Where(t => !excluded.Any(x => t.Contains(x, StringComparison.Ordinal)))) sb.AppendLine($"- {t}");
        sb.AppendLine("Speakers (the who field). They talk with each other, each line taking up the one before:");
        sb.AppendLine($"- \"caster\": {bc.Caster.Name} {bc.Caster.Role}. {Part(bc.Caster, "Introduces the pairing and the map.")}");
        sb.AppendLine($"- \"analyst\": {bc.Analyst.Name} {bc.Analyst.Role}. {Part(bc.Analyst, bc.Speakers.Contains("analyst2") ? "The map's traits or balance, only as given above." : "The map's traits and the players' styles, only as given above.")}");
        if (bc.Speakers.Contains("analyst2"))
            sb.AppendLine($"- \"analyst2\": {bc.Analyst2!.Name} {bc.Analyst2.Role}. {Part(bc.Analyst2, "The players' styles, only as given above.")}");
        sb.AppendLine("Rules (keep every one):");
        foreach (string r in bc.Rules) sb.AppendLine($"- {r}");
        sb.AppendLine($"- 모두 {AskMinLines}~{MaxLines}줄의 대화(위 규칙과 줄 수가 다르면 이 줄을 따른다). 첫 줄은 캐스터가 대진과 맵을 소개한다. 중계진이 모두 한 번 이상 말하고, 한 사람이 두 번 말해도 되지만 두 줄을 이어 말하지 않는다.");
        sb.AppendLine($"- 앞사람의 말을 받아 이어 간다(\"엄재경 해설위원\"처럼 서로 불러도 된다). 한 줄은 한두 문장, {MaxChars}자 이하로 짧게. 같은 말을 되풀이하지 않는다.");
        sb.AppendLine($"- 상대 선수 이름({match.Opponent.Name})과 맵 이름({mapName})을 한 번은 말한다.");
        sb.AppendLine("- 경기 소개만 한다. 따옴표로 누군가의 말을 옮기지 않는다. 실제 방송 발언이나 유행어, 말버릇을 쓰지 않는다.");
        sb.AppendLine("- 남의 말이나 생각을 옮기지 않는다: \"~라고 말했다\", \"~다고 하는데\", \"~다며\", \"~다더군요\", \"~답니다\", \"~의 말처럼\", \"~에 따르면\", 각오, 다짐, 소감, 의지. 중계진이 아는 사실만 말한다.");
        sb.AppendLine("- 선수와 중계진의 개인사(가족, 나이, 학교, 군대 등)를 말하지 않는다. 사람을 평가하지 않는다(천재, 황제, 최고, 약하다 같은 말). 스타일은 위에 주어진 대로만 말한다.");
        sb.AppendLine("- 위에 나오지 않은 다른 사람의 이름이나 게임 아이디를 말하지 않는다. 오늘 경기와 그 뒤의 결과(누가 이기게 된다, 3:2, 우승했다 등)를 말하지 않는다.");
        sb.AppendLine("- 대사 앞에 \"이름:\"을 붙이지 않는다(말하는 사람은 who 칸이 정한다). 선수나 다른 사람의 대사를 넣지 않는다.");
        return sb.ToString();
    }

    private static string Part(TournamentCaster c, string fallback) => !string.IsNullOrWhiteSpace(c.Part) ? c.Part : fallback;

    private static List<string> Excluded(TournamentDefinition def) => def.Entrants.Where(e => e.Excluded && e.Name.Length > 0).Select(e => e.Name).Distinct().ToList();

    /// <summary>The map's edges this match may use: from its day on, between its two races (matchup letters in abc order, as "TvZ").</summary>
    internal static List<string> UsableEdges(TournamentDefinition def, TournamentMatch match, string playerRace)
    {
        string pair = string.Join("v", new[] { playerRace, match.Opponent.Race }.Select(r => string.IsNullOrEmpty(r) ? "?" : r[..1].ToUpperInvariant()).OrderBy(c => c, StringComparer.Ordinal));
        return TournamentBroadcast.Texts(def.Map(match.Map)?.Edges, o =>
        {
            string mu = o["matchup"] is JsonValue mv && mv.TryGetValue<string>(out var s) ? s : "";
            string from = o["from"] is JsonValue fv && fv.TryGetValue<string>(out var f) ? f : "";
            string norm = string.Join("v", mu.Split('v', 'V').Select(x => x.Trim().ToUpperInvariant()).OrderBy(c => c, StringComparer.Ordinal));
            return norm == pair && (from.Length == 0 || string.CompareOrdinal(from, match.History.Date) <= 0);
        });
    }

    private static string RaceKo(string race) => race switch { "Zerg" => "저그", "Protoss" => "프로토스", _ => "테란" };

    internal static List<TournamentLine>? Parse(string raw, out string? why)
    {
        why = null;
        try
        {
            string json = AiMissionDirector.ExtractJsonObject(raw ?? "");
            var root = JsonNode.Parse(json);
            if (root?["lines"] is not JsonArray arr) { why = "lines 없음"; return null; }
            var lines = new List<TournamentLine>();
            foreach (var n in arr)
            {
                string who = (n?["who"] as JsonValue)?.TryGetValue<string>(out var w) == true ? w.Trim().ToLowerInvariant() : "";
                string text = (n?["text"] as JsonValue)?.TryGetValue<string>(out var t) == true ? Regex.Replace(t, @"\s+", " ").Trim() : "";
                lines.Add(new TournamentLine { Who = who, Text = text });
            }
            return lines;
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or FormatException)
        {
            why = ex.Message;
            return null;
        }
    }

    // Someone's words or thoughts put in a line (T144 review 1: by the shape of reported speech, not a list of sayings):
    // quotes; "~다고/라고/냐고/자고" + say/tell/hear; the short forms "~다며", "~다더", "~답니다"; "말처럼", "~에 따르면";
    // "~겠다며" (someone's resolve); resolve, interviews. A plain line about a style ("~로 유명합니다") is not speech.
    private static readonly Regex Quote = new("[\"“”‘’「」『』]|(?<![가-힣])'[^']{2,}'", RegexOptions.Compiled);
    private static readonly Regex Speech = new(
        @"(다|라|냐|자)고\s*(하(?!더라도|기)|한(?=다|답|대|데|단|\s)|합|했|해(?!도|서)|말|전[하한했해합]|밝|들었|들어|얘기|이야기|외[치쳤]|묻|물었|강조|선언|예고|다짐|약속)" +
        @"|(다|(?<![바])라)(며|면서)(?![가-힣])|(?<![바])(다|라)(며|면서)\s|다더|(?<![자바모])라더|(?<![바자])(답|랍)니다|(?<![바자])(답|랍)시다" +
        @"|말(처럼|대로|마따나|을\s*빌리)|에\s*(따르면|의하면)|겠다(며|고|는|면서|더)" +
        @"|각오|다짐|소감|포부|인터뷰|출사표|심경|의지를\s*(보|밝|다지|드러|불태)|자신감을\s*(드러|내비|보)", RegexOptions.Compiled);
    // Who speaks is the who field: "anyone:" at the start of a line or of a sentence is a line put in someone's mouth,
    // whoever the name is (a commentator, a player, a game id or a name not in the data). "1:0" (a score) is not a name.
    private static readonly Regex NamePrefix = new(@"(^|[.!?…]\s*)[^\s:：\d][^\s:：]{0,15}\s*[:：]|^\s*\S{1,8}\s*\(\s*(캐스터|해설|선수)", RegexOptions.Compiled);
    // A score of today's or a later match; checked against the sets already played (13.8)
    private static readonly Regex Score = new(@"(?<![\d:：])(\d{1,2})\s*(?:[:：]|대)\s*(\d{1,2})(?![\d:：])", RegexOptions.Compiled);
    // "○○○ 선수": a person's full name before "선수" (a surname and two syllables), not a word such as "상대 선수"
    private static readonly Regex NamedPlayer = new(@"(?<![가-힣])([가-힣]{3})\s*선수(?!권)", RegexOptions.Compiled);
    private const string Surnames = "김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용예경봉사부가복태목형피두감호계";
    private static readonly Regex Modifier = new(@"[는은인한던운된할을적의급들랑]$", RegexOptions.Compiled);
    // A catchphrase, or a broadcast line said again (the commentators are real people).
    private static readonly Regex Catchphrase = new(@"유행어|명언|어록|말버릇|외쳤던|그\s*(유명한|멘트)|명대사|단골\s*멘트", RegexOptions.Compiled);
    // Private life of a person, as whole words ("잡아내는" is not "아내", "제대로" is not "제대").
    private static readonly Regex Private = new(@"(?<![가-힣])(가족|부모|어머니|아버지|형제|누나|동생|여자\s*친구|남자\s*친구|아내|남편|입대|제대(?!로)|나이|생일|건강|부상|병원|월급|연봉)|연애|결혼|군대|병역|학교|대학|고향|사생활|살\s*(차이|어린|많은)", RegexOptions.Compiled);
    // A judgment of a person (not of a map or a style).
    private static readonly Regex Judgment = new(@"천재|황제|괴물|신(이라|의\s*경지)|최강|최고의\s*선수|최악|약하|못하|부진|한계|실력이\s*(부족|모자|떨어)|무너지|거품|운이\s*좋|과대평가|이름값|레전드|전설", RegexOptions.Compiled);
    // A result that has not happened yet: the title, "이기게 됩니다", "결국 …이깁니다", "승리합니다" said as a fact (an "if" is fine).
    private static readonly Regex Outcome = new(
        @"우승(했|하였|을\s*차지했|컵을\s*들었|을\s*거머쥐었)|우승자(는|가)\s" +
        @"|(이기|승리하|패하|지|우승하|탈락하|진출하|올라가)게\s*(되|됩|될|됐|돼)" +
        @"|결국[^.!?]*(이기|이깁|이겨|이긴|승리|웃|우승|패|탈락|진출|올라)" +
        @"|(?<!면\s*(\S+\s*)?)(이깁니다|이겼습니다|승리합니다|승리했습니다|우승합니다|패배합니다|패합니다|탈락합니다)", RegexOptions.Compiled);

    /// <summary>What breaks the rules in AI lines; empty when they may be used.</summary>
    public static List<string> Check(List<TournamentLine> lines, Materials m)
    {
        var problems = new List<string>();
        var def = m.Def; var match = m.Match; var bc = def.Broadcast;
        var speakers = bc.Speakers;
        if (lines.Count < MinLines || lines.Count > MaxLines) problems.Add($"대사는 {MinLines}~{MaxLines}줄이어야 함(지금 {lines.Count}줄)");
        if (lines.Count > 0 && lines[0].Who != "caster") problems.Add("첫 줄은 캐스터가 대진과 맵을 소개해야 함");
        string mapName = def.Map(match.Map)?.Name ?? match.Map;
        // names the materials give: the player, the opponent, the commentators, anyone in the talking points or earlier matches
        var casterNames = new[] { bc.Caster.Name, bc.Analyst.Name, bc.Analyst2?.Name ?? "" }.Where(n => n.Length > 0).ToList();
        var excluded = Excluded(def);
        string known = string.Join("\n", match.TalkingPoints.Where(t => !excluded.Any(x => t.Contains(x, StringComparison.Ordinal)))
            .Append(m.Route.Player).Append(match.Opponent.Name).Concat(casterNames));
        var strangers = def.Entrants.Select(e => e.Name).Concat(def.Players.Values.Select(p => p.Name))
            .Where(n => n.Length >= 2 && !known.Contains(n, StringComparison.Ordinal)).Concat(excluded).Distinct().ToList();
        // the game ids of everyone but the two players (an id, or its longer parts such as "BoxeR" of "SlayerS_`BoxeR`")
        var ownIds = new[] { GameIdOf(def, m.Route.Player), GameIdOf(def, match.Opponent.Name) }.Where(s => s.Length > 0).ToList();
        var ownParts = ownIds.SelectMany(IdParts).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var otherIds = def.Entrants.SelectMany(e => new[] { e.GameId ?? "", e.Handle ?? "" }).Concat(def.Players.Values.Select(p => p.GameId ?? ""))
            .Where(s => s.Length >= 2 && !ownIds.Contains(s, StringComparer.OrdinalIgnoreCase)).Distinct().ToList();
        var otherParts = otherIds.SelectMany(IdParts).Where(p => !ownParts.Contains(p)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        int setsPlayed = match.Set is int setNo && setNo > 1 ? setNo - 1 : 0;
        for (int i = 0; i < lines.Count; i++)
        {
            var l = lines[i];
            string at = $"{i + 1}번째 줄";
            if (!speakers.Contains(l.Who)) problems.Add($"{at}: 말하는 사람은 {string.Join("·", speakers)}뿐인데 '{l.Who}'");
            if (string.IsNullOrWhiteSpace(l.Text)) { problems.Add($"{at}: 빈 대사"); continue; }
            if (l.Text.Length > MaxChars) problems.Add($"{at}: {MaxChars}자를 넘음({l.Text.Length}자)");
            if (Quote.IsMatch(l.Text)) problems.Add($"{at}: 따옴표로 말을 옮김");
            if (Speech.IsMatch(l.Text)) problems.Add($"{at}: 남의 말이나 생각을 옮김(\"~다고 하는데\", \"~다며\", \"~답니다\", \"말처럼\", 각오, 소감 등). 중계진이 본 사실만 말할 것");
            if (Catchphrase.IsMatch(l.Text)) problems.Add($"{at}: 유행어나 방송 발언을 씀");
            if (Private.IsMatch(l.Text)) problems.Add($"{at}: 개인사를 말함");
            if (Judgment.IsMatch(l.Text)) problems.Add($"{at}: 사람을 평가함");
            if (Outcome.IsMatch(l.Text)) problems.Add($"{at}: 아직 일어나지 않은 결과(이기게 된다, 우승했다 등)를 말함");
            foreach (System.Text.RegularExpressions.Match sc in Score.Matches(l.Text))
                if (int.Parse(sc.Groups[1].Value) + int.Parse(sc.Groups[2].Value) > setsPlayed)
                    problems.Add($"{at}: 아직 치르지 않은 경기의 점수({sc.Value.Trim()})를 말함");
            foreach (string s in strangers.Where(s => l.Text.Contains(s, StringComparison.Ordinal)))
                problems.Add($"{at}: 재료에 없는 선수 {s}을(를) 말함");
            foreach (System.Text.RegularExpressions.Match nm in NamedPlayer.Matches(l.Text))
            {
                string n = nm.Groups[1].Value;
                if (Surnames.Contains(n[0]) && !Modifier.IsMatch(n) && !known.Contains(n, StringComparison.Ordinal) && !strangers.Contains(n))
                    problems.Add($"{at}: 재료에 없는 사람 {n}을(를) 말함");
            }
            foreach (string id in otherIds.Where(id => l.Text.Contains(id, StringComparison.OrdinalIgnoreCase))
                         .Concat(otherParts.Where(p => Regex.IsMatch(l.Text, $@"(?<![A-Za-z0-9]){Regex.Escape(p)}(?![A-Za-z0-9])", RegexOptions.IgnoreCase))).Distinct())
                problems.Add($"{at}: 재료에 없는 선수의 게임 아이디 {id}을(를) 말함");
            if (NamePrefix.IsMatch(l.Text)) problems.Add($"{at}: 대사 앞에 \"이름:\"을 붙임(누구의 말인지는 who 칸이 정함. 다른 사람의 대사를 넣지 말 것)");
        }
        for (int i = 1; i < lines.Count; i++)
            if (lines[i].Who == lines[i - 1].Who) problems.Add($"{i + 1}번째 줄: 같은 사람이 두 줄을 이어 말함(한 사람이 한 줄씩)");
        if (lines.Count >= speakers.Count)
            foreach (string sp in speakers.Where(sp => !lines.Any(l => l.Who == sp))) problems.Add($"{sp}이(가) 한 줄도 말하지 않음");
        string all = string.Join("\n", lines.Select(l => l.Text));
        if (!all.Contains(match.Opponent.Name, StringComparison.Ordinal)) problems.Add($"상대 선수 {match.Opponent.Name}을(를) 말하지 않음");
        if (!all.Contains(mapName, StringComparison.Ordinal)) problems.Add($"맵 {mapName}을(를) 말하지 않음");
        return problems;
    }

    private static string GameIdOf(TournamentDefinition def, string name) =>
        def.Entrant(name)?.GameId ?? def.Players.Values.FirstOrDefault(p => p.Name == name)?.GameId ?? "";

    /// <summary>The parts of a game id a line may name alone: runs of 4+ letters or digits ("SlayerS", "BoxeR").</summary>
    private static IEnumerable<string> IdParts(string id) =>
        Regex.Matches(id, "[A-Za-z0-9]{4,}").Select(x => x.Value);

    public const string EndLine = "곧 경기가 시작됩니다.";

    /// <summary>
    /// T159: the lines as the mission's in-game briefing, as a war mission's conference (ConferenceDirector.ToSteps):
    /// the match as a narration line; each commentator's portrait appears in their own slot before their first line
    /// (caster 0, analyst 1, analyst2 2), a line is that slot's transmission (the portrait talks, the beep for no voice,
    /// "이름(역할): …", read for its length, split in two when long), all leave, and a closing narration.
    /// </summary>
    public static List<MissionSpecBuilder.BriefingStep> ToSteps(TournamentDefinition def, TournamentMatch match, TournamentBriefingResult b)
    {
        var bc = def.Broadcast;
        var steps = new List<MissionSpecBuilder.BriefingStep>();
        string head = $"{def.Tournament.Name} {match.StageName}{(match.Set is int s ? $" {s}세트" : "")}";
        steps.Add(Narrate($"\x06{head}"));
        // three different faces even when the data gives one unit twice
        var portrait = new Dictionary<string, ushort>();
        foreach (string sp in bc.Speakers)
        {
            ushort u = bc.PortraitOf(sp);
            if (portrait.ContainsValue(u))
                u = new[] { "caster", "analyst", "analyst2" }.Select(TournamentBroadcast.DefaultPortrait).Concat(TournamentBroadcast.PortraitUnits.Select(x => (ushort)x))
                    .First(x => !portrait.ContainsValue(x));
            portrait[sp] = u;
        }
        var shown = new List<uint>();
        foreach (var l in b.Lines)
        {
            string sp = bc.Speakers.Contains(l.Who) ? l.Who : "caster";
            uint slot = (uint)Math.Max(0, bc.Speakers.ToList().IndexOf(sp));
            var who = bc.Of(sp);
            if (!shown.Contains(slot))
            {
                shown.Add(slot);
                steps.Add(new() { Action = "show", Slot = slot, UnitId = portrait[sp], Speaker = sp });
            }
            var parts = ConferenceDirector.SplitLine(l.Text, ConferenceDirector.MaxLineChars);
            for (int i = 0; i < parts.Count; i++)
            {
                string sub = $"\x07{who.Name}({who.Role}): \x04{parts[i]}";
                steps.Add(new() { Action = "speak", Slot = slot, Subtitle = sub, DurationMs = BriefingTiming.ReadingMs(sub), Speaker = sp, Continued = i > 0 });
            }
        }
        foreach (uint slot in shown) steps.Add(new() { Action = "hide", Slot = slot });
        steps.Add(Narrate($"\x06{EndLine}"));
        return steps;
    }

    private static MissionSpecBuilder.BriefingStep Narrate(string text) =>
        new() { Action = "narrate", Subtitle = text, DurationMs = BriefingTiming.ReadingMs(text) };
}
