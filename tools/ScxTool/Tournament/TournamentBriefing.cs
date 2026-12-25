using System.Collections.Generic;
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

    private static string MapName(TournamentDefinition def, TournamentMatch match) => def.Map(match.Map)?.Name ?? match.Map;

    /// <summary>"캐스터: 코카콜라 스타리그 16강 A조 5경기, 임요환 선수와 김신덕 선수의 경기를 네오 레가시 오브 차에서 지금부터 시작하겠습니다!"</summary>
    public static string CasterLine(TournamentDefinition def, TournamentRoute route, TournamentMatch match) =>
        $"캐스터: {MatchName(def, match)}, {route.Player} 선수와 {match.Opponent.Name} 선수의 경기를 {MapName(def, match)}에서 지금부터 시작하겠습니다!";

    /// <summary>The mission objectives, in the briefing and in the game: the match, then the way to win.</summary>
    public static List<string> Objectives(TournamentDefinition def, TournamentRoute route, TournamentMatch match) => new()
    {
        $"{MatchName(def, match)} {route.Player}(당신) vs {match.Opponent.Name}",
        "상대에게 GG를 받아내고 승리하세요."
    };

    /// <summary>
    /// T170: how long the caster's line stays on the briefing screen: 30 seconds, longer than the 20-second cap
    /// (BriefingTiming.MaxMs) other briefings keep, since the player leaves it with "시작" anyway. The briefing Wait and
    /// text time count real milliseconds, not game time.
    /// </summary>
    public const uint CasterLineMs = 30000;

    /// <summary>The in-game briefing: the caster's line alone, as a narration (no portrait), shown for CasterLineMs.</summary>
    public static List<MissionSpecBuilder.BriefingStep> ToSteps(TournamentDefinition def, TournamentRoute route, TournamentMatch match)
    {
        string line = CasterLine(def, route, match);
        int colon = line.IndexOf(':');
        string text = $"\x07{line[..(colon + 1)]}\x04{line[(colon + 1)..]}";
        return new() { new() { Action = "narrate", Subtitle = text, DurationMs = CasterLineMs } };
    }
}
