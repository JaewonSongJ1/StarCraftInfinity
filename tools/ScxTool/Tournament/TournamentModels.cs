using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace ScxTool;

// T144: the "tournament" scenario type (docs/TOURNAMENT_SCENARIO.md). A tournament is read into its own model, never
// into ScenarioDefinition: its "routes" are per-race match lists, not city links, and it has no map or factions.

public sealed class TournamentDefinition
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Subtitle { get; set; } = "";
    public string Description { get; set; } = "";
    public string Status { get; set; } = "";
    /// <summary>T170: the place in the scenario list, as a war campaign's "order".</summary>
    public int? Order { get; set; }
    /// <summary>T147: one line for the scenario pick screen (null when none).</summary>
    public string? SelectNote { get; set; }
    public List<string> PlayableRaces { get; set; } = new();
    public TournamentInfo Tournament { get; set; } = new();
    public Dictionary<string, TournamentPlayer> Players { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public List<TournamentEntrant> Entrants { get; set; } = new();
    /// <summary>The real record (section 6), kept as JSON: the server overlays it for the bracket view.</summary>
    public JsonObject? Bracket { get; set; }
    public Dictionary<string, TournamentRoute> Routes { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public TournamentArt? EndingArt { get; set; }

    /// <summary>The route of a race, or null when the race cannot be played.</summary>
    public TournamentRoute? RouteFor(string race) =>
        PlayableRaces.Any(r => r.Equals(race, StringComparison.OrdinalIgnoreCase)) && Routes.TryGetValue(race, out var r) ? r : null;

    public TournamentMapInfo? Map(string id) => Tournament.Maps.FirstOrDefault(m => m.Id.Equals(id ?? "", StringComparison.OrdinalIgnoreCase));

    public TournamentEntrant? Entrant(string name) => Entrants.FirstOrDefault(e => e.Name == name);
}

public sealed class TournamentInfo
{
    public string Name { get; set; } = "";
    /// <summary>T162: the short name the caster's line and the objectives say, e.g. "코카콜라 스타리그" (the full name when empty).</summary>
    public string ShortName { get; set; } = "";
    public string EndingName { get; set; } = "";
    public TournamentPeriod Period { get; set; } = new();
    public string FinalVenue { get; set; } = "";
    public string LoseRule { get; set; } = "retry";
    public List<TournamentStage> Stages { get; set; } = new();
    public List<TournamentMapInfo> Maps { get; set; } = new();
    public string? StyleNote { get; set; }

    public TournamentStage? Stage(string id) => Stages.FirstOrDefault(s => s.Id.Equals(id ?? "", StringComparison.OrdinalIgnoreCase));
}

public sealed class TournamentPeriod
{
    public string Start { get; set; } = "";
    public string End { get; set; } = "";
}

public sealed class TournamentStage
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Format { get; set; } = "";
    public int? Groups { get; set; }
    public int? Advance { get; set; }
    public int? BestOf { get; set; }
}

public sealed class TournamentMapInfo
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string? Version { get; set; }
    /// <summary>The map file in scenarios/&lt;id&gt;/maps/, filled once the maps are in the repository (null until then).</summary>
    public string? File { get; set; }
    /// <summary>T182: the starts a match may take (SW, NW, NE, SE); null: all four.</summary>
    public List<string>? Starts { get; set; }
    /// <summary>T182: start pairs never used (either way round), with the reason (e.g. no base on the computer's side).</summary>
    public List<TournamentExcludedStart> ExcludedStarts { get; set; } = new();
}

public sealed class TournamentExcludedStart
{
    public List<string> Pair { get; set; } = new();
    public string Note { get; set; } = "";
}

public sealed class TournamentPlayer
{
    public string Name { get; set; } = "";
    public string Race { get; set; } = "";
    public string? Handle { get; set; }
    public bool Seed { get; set; }
    /// <summary>T146 (planned): the in-game id the computer side types its gg with; null = use the name.</summary>
    public string? GameId { get; set; }
}

public sealed class TournamentEntrant
{
    public string Name { get; set; } = "";
    public string Race { get; set; } = "";
    /// <summary>T146 (planned): see <see cref="TournamentPlayer.GameId"/>.</summary>
    public string? GameId { get; set; }
    /// <summary>T147: a player left out of the scenario: the name is "기록 제외" everywhere.</summary>
    public bool Excluded { get; set; }
}

public sealed class TournamentRoute
{
    public string Player { get; set; } = "";
    public string History { get; set; } = "real";
    public string Story { get; set; } = "";
    public TournamentNotice Notice { get; set; } = new();
    public JsonObject? BracketEdits { get; set; }
    public List<TournamentMatch> Matches { get; set; } = new();
    public TournamentEnding Ending { get; set; } = new();
}

public sealed class TournamentNotice
{
    public string? Start { get; set; }
    public string? Ending { get; set; }
}

public sealed class TournamentEnding
{
    public string Text { get; set; } = "";
    public string? FinePrint { get; set; }
}

public sealed class TournamentArt
{
    public string? Note { get; set; }
    public string? File { get; set; }
}

public sealed class TournamentMatch
{
    public string Id { get; set; } = "";
    public string Stage { get; set; } = "";
    public string StageName { get; set; } = "";
    public int? Set { get; set; }
    public TournamentSide Opponent { get; set; } = new();
    public string Map { get; set; } = "";
    public TournamentStart Start { get; set; } = new();
    public TournamentStrength Strength { get; set; } = new();
    public string BracketRef { get; set; } = "";
    public TournamentMatchHistory History { get; set; } = new();
}

public sealed class TournamentSide
{
    public string Name { get; set; } = "";
    public string Race { get; set; } = "";
}

public sealed class TournamentStart
{
    public string Player { get; set; } = "SW";
    public string Opponent { get; set; } = "NE";
}

public sealed class TournamentStrength
{
    public int Tier { get; set; } = 1;
    public string? Style { get; set; }
    /// <summary>T158: units the computer gets at its main at a game second (e.g. two Dropships at 8:00); transports also
    /// make a drop a minute later. Replaces T156's startUnits: nothing is given at the start.</summary>
    public List<TournamentGift> Gifts { get; set; } = new();
    /// <summary>T187: seconds between a terran computer's drops through the game (the champion more often than the others, by the data);
    /// null: by level (LadderMatch.RaidEverySeconds).</summary>
    public int? DropEverySeconds { get; set; }
}

/// <summary>T158: so many units of a type (StarCraft unit id) the computer gets at its main at a game second.</summary>
public sealed class TournamentGift
{
    public int AtSeconds { get; set; }
    public int UnitId { get; set; }
    public int Count { get; set; } = 1;
}

public sealed class TournamentMatchHistory
{
    public string Kind { get; set; } = "real";
    public string Date { get; set; } = "";
    public string? RealSeat { get; set; }
    public string? Note { get; set; }
}

// ---- The saved progress (docs/TOURNAMENT_SCENARIO.md 13.7) ----

public sealed class TournamentState
{
    /// <summary>Marks the saved object, so a war-campaign read of the same row never takes it for a world state.</summary>
    public string StateType { get; set; } = TournamentRepository.StateType;
    public string ScenarioId { get; set; } = "";
    public string Race { get; set; } = "";
    public string Player { get; set; } = "";
    public string? CurrentMatchId { get; set; }
    public bool Champion { get; set; }
    public string? ChampionAtUtc { get; set; }
    public string StartedAtUtc { get; set; } = "";
    public string UpdatedAtUtc { get; set; } = "";
    public List<TournamentMatchRecord> Matches { get; set; } = new();
    public TournamentMissionRuntime? CurrentMission { get; set; }
    public List<TournamentHistoryEntry> History { get; set; } = new();

    public TournamentMatchRecord Record(string matchId)
    {
        var r = Matches.FirstOrDefault(m => m.MatchId == matchId);
        if (r == null) { r = new TournamentMatchRecord { MatchId = matchId }; Matches.Add(r); }
        return r;
    }

    public bool Won(string matchId) => Matches.Any(m => m.MatchId == matchId && m.Wins > 0);
}

public sealed class TournamentMatchRecord
{
    public string MatchId { get; set; } = "";
    public int Wins { get; set; }
    /// <summary>Losses reported before T186 (no longer counted: only a win is reported); kept so old progress reads.</summary>
    public int Losses { get; set; }
    public string? WonAtUtc { get; set; }
}

public sealed class TournamentMissionRuntime
{
    public string MatchId { get; set; } = "";
    public string FileName { get; set; } = "";
    public string DownloadUrl { get; set; } = "";
    public long ScxSizeBytes { get; set; }
    public string BaseMap { get; set; } = "";
    public bool Simulated { get; set; }
    public string? DeployPath { get; set; }
    public string? DeployWarning { get; set; }
    public int BuiltLevel { get; set; }
    public string GeneratedAtUtc { get; set; } = "";
    /// <summary>T182: the starts this file was made with (drawn each time a file is made); null in progress saved before.</summary>
    public string? PlayerStart { get; set; }
    public string? OpponentStart { get; set; }
    /// <summary>T192: the code the match file shows after the win; null none (the last match, a simulated build, matches
    /// made before). Never in an answer (see CurrentMissionRuntime.VictoryCode).</summary>
    public int? VictoryCode { get; set; }
    public bool NeedsVictoryCode => MissionSpecBuilder.IsVictoryCode(VictoryCode ?? 0);
    /// <summary>T196: see CurrentMissionRuntime.VictoryCodeCheck.</summary>
    public VictoryCodeCheck? VictoryCodeCheck { get; set; }
}

public sealed class TournamentHistoryEntry
{
    public string MatchId { get; set; } = "";
    public string Outcome { get; set; } = "";
    public string AtUtc { get; set; } = "";
    public string Duration { get; set; } = "";
    public double Apm { get; set; }
    public string Source { get; set; } = "";
}
