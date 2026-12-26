using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace ScxTool;

/// <summary>
/// T162: the pre-match briefing of a tournament match (docs/TOURNAMENT_SCENARIO.md 13.8): one line of the caster and the
/// two objectives, made from the match data alone. No AI is called and no commentator is named. The briefing and the
/// objectives use the same match name: the tournament's short name, the stage, and the game or set number.
/// </summary>
public static class TournamentBriefing
{
    /// <summary>
    /// The match's name without the tournament: "16강 A조 5경기" (a group game, its number from the bracketRef
    /// "ro16.A.g5"), "4강 A조" (a series played once: its group letter from "semi.A.s2"), "결승 1세트" (a set).
    /// </summary>
    public static string StageLabel(TournamentMatch match)
    {
        string name = match.StageName.Trim();
        if (match.Set is int set) return $"{name} {set}세트";
        string[] parts = (match.BracketRef ?? "").Split('.');
        if (parts.Length >= 2 && Regex.IsMatch(parts[1], "^[A-Z]$") && !name.Contains('조')) name += $" {parts[1]}조";
        if (parts.Length >= 3 && Regex.Match(parts[2], @"^g(\d+)$") is { Success: true } g) name += $" {int.Parse(g.Groups[1].Value)}경기";
        return name;
    }

    /// <summary>"코카콜라 스타리그 16강 A조 5경기": the short name from the data (the full name when it has none).</summary>
    public static string MatchName(TournamentDefinition def, TournamentMatch match)
    {
        string tour = string.IsNullOrWhiteSpace(def.Tournament.ShortName) ? def.Tournament.Name : def.Tournament.ShortName;
        return $"{tour.Trim()} {StageLabel(match)}";
    }

    public static string MapName(TournamentDefinition def, TournamentMatch match) => def.Map(match.Map)?.Name ?? match.Map;

    /// <summary>T196: "(T)", "(P)", "(Z)" after a player's name; "" for a race the data does not name.</summary>
    public static string RaceMark(string? race) => (race ?? "").Trim().ToLowerInvariant() switch
    {
        "terran" or "t" => "(T)",
        "protoss" or "p" => "(P)",
        "zerg" or "z" => "(Z)",
        _ => ""
    };

    /// <summary>T196: the route's player's race, from the data's players.</summary>
    public static string PlayerRace(TournamentDefinition def, TournamentRoute route) =>
        def.Players.Values.FirstOrDefault(p => p.Name == route.Player)?.Race
        ?? def.Players.FirstOrDefault(p => p.Value.Name == route.Player).Key ?? "";

    /// <summary>
    /// "캐스터: 코카콜라 스타리그 16강 A조 5경기, 임요환 선수와 김신덕 선수의 경기를 네오 레가시 오브 차에서 지금부터 시작하겠습니다!"
    /// T196: <paramref name="races"/> puts the races after the names, "임요환(T) 선수와 김신덕(Z) 선수", as the game's
    /// briefing shows it. The web's copy of the line (the tournament view) has none: the page puts its own.
    /// </summary>
    public static string CasterLine(TournamentDefinition def, TournamentRoute route, TournamentMatch match, bool races = false) =>
        $"캐스터: {MatchName(def, match)}, {route.Player}{(races ? RaceMark(PlayerRace(def, route)) : "")} 선수와 {match.Opponent.Name}{(races ? RaceMark(match.Opponent.Race) : "")} 선수의 경기를 {MapName(def, match)}에서 지금부터 시작하겠습니다!";

    /// <summary>The mission objectives, in the briefing and in the game: the match, then the way to win. T196: with
    /// <paramref name="races"/>, "임요환(T)(당신) vs 김신덕(Z)" (the game's copy).</summary>
    public static List<string> Objectives(TournamentDefinition def, TournamentRoute route, TournamentMatch match, bool races = false) => new()
    {
        $"{MatchName(def, match)} {route.Player}{(races ? RaceMark(PlayerRace(def, route)) : "")}(당신) vs {match.Opponent.Name}{(races ? RaceMark(match.Opponent.Race) : "")}",
        "상대에게 GG를 받아내고 승리하세요."
    };

    /// <summary>
    /// T196: the match's two sides with their races, in the bracket's order (the cell that seats the match, after the
    /// route's edits): "조정현(T) vs 홍진호(Z)". The player first when the bracket does not seat either name.
    /// </summary>
    public static string Pairing(TournamentDefinition def, TournamentRoute route, TournamentMatch match)
    {
        string me = $"{route.Player}{RaceMark(PlayerRace(def, route))}", them = $"{match.Opponent.Name}{RaceMark(match.Opponent.Race)}";
        return TournamentBracket.OpponentSeatedFirst(def, route, match) ? $"{them} vs {me}" : $"{me} vs {them}";
    }

    /// <summary>T196: the map list's description of a match (SPRP): the match's name, then the pairing, on two lines.</summary>
    public static string MapDescription(TournamentDefinition def, TournamentRoute route, TournamentMatch match) =>
        $"{MatchName(def, match)}\r\n{Pairing(def, route, match)}";

    /// <summary>
    /// T170: how long the caster's line stays on the briefing screen: 30 seconds, longer than the 20-second cap
    /// (BriefingTiming.MaxMs) other briefings keep, since the player leaves it with "시작" anyway. The briefing Wait and
    /// text time count real milliseconds, not game time.
    /// </summary>
    public const uint CasterLineMs = 30000;

    /// <summary>The in-game briefing: the caster's line alone, as a narration (no portrait), shown for CasterLineMs.</summary>
    public static List<MissionSpecBuilder.BriefingStep> ToSteps(TournamentDefinition def, TournamentRoute route, TournamentMatch match)
    {
        string line = CasterLine(def, route, match, races: true);
        int colon = line.IndexOf(':');
        string text = $"\x07{line[..(colon + 1)]}\x04{line[(colon + 1)..]}";
        return new() { new() { Action = "narrate", Subtitle = text, DurationMs = CasterLineMs } };
    }
}
