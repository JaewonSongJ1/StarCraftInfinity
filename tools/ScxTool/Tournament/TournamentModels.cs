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
    public string Type { get; set; } = "tournament";
    public string Name { get; set; } = "";
    public string Subtitle { get; set; } = "";
    public string Description { get; set; } = "";
    public string Author { get; set; } = "";
    public string Status { get; set; } = "";
    /// <summary>T147: one line for the scenario pick screen (null when none).</summary>
    public string? SelectNote { get; set; }
    public List<string> PlayableRaces { get; set; } = new();
    public TournamentInfo Tournament { get; set; } = new();
    public Dictionary<string, TournamentPlayer> Players { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public List<TournamentEntrant> Entrants { get; set; } = new();
    /// <summary>The real record (section 6), kept as JSON: the server overlays it for the bracket view.</summary>
    public JsonObject? Bracket { get; set; }
    public TournamentBroadcast Broadcast { get; set; } = new();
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
    public string EndingName { get; set; } = "";
    public TournamentPeriod Period { get; set; } = new();
    public string FinalVenue { get; set; } = "";
    public string RealChampion { get; set; } = "";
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
    /// <summary>T147: the map's traits, [{text, source}] (a string or a list of strings reads too), any day.</summary>
    public JsonNode? Traits { get; set; }
    /// <summary>T147: what the commentators may say of the map's balance, [{text, matchup, from}]: only on a match day from "from" on, between those races.</summary>
    public JsonNode? Edges { get; set; }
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
    public bool Seed { get; set; }
    public string? Ro16 { get; set; }
    public string? Handle { get; set; }
    /// <summary>T146 (planned): see <see cref="TournamentPlayer.GameId"/>.</summary>
    public string? GameId { get; set; }
    /// <summary>T147: the player's style for the analysts, {text, source} (a string or a list reads too), or null.</summary>
    public JsonNode? Style { get; set; }
    /// <summary>T147: a player left out of the scenario: the name is "기록 제외" everywhere; never in the briefing materials.</summary>
    public bool Excluded { get; set; }
}

public sealed class TournamentBroadcast
{
    public TournamentCaster Caster { get; set; } = new();
    public TournamentCaster Analyst { get; set; } = new();
    /// <summary>T147: a second analyst (the commentary of three); null with the older data of one analyst.</summary>
    public TournamentCaster? Analyst2 { get; set; }
    public List<string> Rules { get; set; } = new();

    /// <summary>The speaker ids this broadcast has: caster, analyst, and analyst2 when there is one.</summary>
    public IReadOnlyList<string> Speakers => Analyst2 != null && !string.IsNullOrWhiteSpace(Analyst2.Name)
        ? new[] { "caster", "analyst", "analyst2" } : new[] { "caster", "analyst" };

    /// <summary>
    /// T159: stock Terran units with a human face (no named hero): Marine, Ghost, Vulture, Goliath, Siege Tank, SCV,
    /// Wraith, Science Vessel, Dropship, Battlecruiser, Civilian, Firebat, Medic, Valkyrie.
    /// </summary>
    public static readonly IReadOnlySet<int> PortraitUnits = new HashSet<int> { 0, 1, 2, 3, 5, 7, 8, 9, 11, 12, 15, 32, 34, 58 };

    /// <summary>T159: each speaker's default portrait when the data gives none (three different faces): Civilian, Science Vessel, Battlecruiser.</summary>
    public static ushort DefaultPortrait(string who) => who switch { "analyst" => 9, "analyst2" => 12, _ => 15 };

    /// <summary>T159: the portrait unit of a speaker: the data's when it is one of <see cref="PortraitUnits"/>, else the default.</summary>
    public ushort PortraitOf(string who)
    {
        int? id = Of(who).PortraitUnitId;
        return id is int v && PortraitUnits.Contains(v) ? (ushort)v : DefaultPortrait(who);
    }

    /// <summary>The commentator of a line's who (caster when unknown).</summary>
    public TournamentCaster Of(string? who) => who switch
    {
        "analyst" => Analyst,
        "analyst2" when Analyst2 != null => Analyst2,
        _ => Caster
    };

    /// <summary>
    /// Text items of a data field (T147 traits, edges, style): a string, an object with "text", or a list of either.
    /// <paramref name="keep"/> picks the objects to keep (edges by day and races); empty for anything else.
    /// </summary>
    public static List<string> Texts(JsonNode? n, Func<JsonObject, bool>? keep = null) => n switch
    {
        JsonValue v when v.TryGetValue<string>(out var s) && !string.IsNullOrWhiteSpace(s) => new List<string> { s.Trim() },
        JsonObject o when (keep == null || keep(o)) && o["text"] is JsonValue tv && tv.TryGetValue<string>(out var t) && !string.IsNullOrWhiteSpace(t) => new List<string> { t.Trim() },
        JsonArray a => a.SelectMany(x => Texts(x, keep)).ToList(),
        _ => new List<string>()
    };
}

public sealed class TournamentCaster
{
    public string Name { get; set; } = "";
    public string Role { get; set; } = "";
    /// <summary>The line this commentator takes in the script (T147); the older data has a voice instead.</summary>
    public string Part { get; set; } = "";
    public string Voice { get; set; } = "";
    /// <summary>
    /// T159: the unit whose portrait stands for this commentator in the match's in-game briefing (broadcast.*.portraitUnitId).
    /// Only a stock unit with a human face, never a named hero, and never a picture of the real person.
    /// </summary>
    public int? PortraitUnitId { get; set; }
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
    public List<string> TalkingPoints { get; set; } = new();
    public List<TournamentLine> Script { get; set; } = new();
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
}

/// <summary>T158: so many units of a type (StarCraft unit id) the computer gets at its main at a game second.</summary>
public sealed class TournamentGift
{
    public int AtSeconds { get; set; }
    public int UnitId { get; set; }
    public int Count { get; set; } = 1;
    /// <summary>For people reading the data: what the unit is.</summary>
    public string? Note { get; set; }
}

public sealed class TournamentMatchHistory
{
    public string Kind { get; set; } = "real";
    public string Date { get; set; } = "";
    public string? Result { get; set; }
    public string? RealSeat { get; set; }
    public string? Note { get; set; }
}

public sealed class TournamentLine
{
    public string Who { get; set; } = "";
    public string Text { get; set; } = "";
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
    public TournamentBriefingResult Briefing { get; set; } = new();
}

public sealed class TournamentBriefingResult
{
    /// <summary>"ai" = the AI's lines after the check; "script" = the match's written script.</summary>
    public string Source { get; set; } = "script";
    public List<TournamentLine> Lines { get; set; } = new();
    public string Note { get; set; } = "";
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
