using System;
using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace ScxTool;

// ============================================================================
// 1. Canonical Scenario Definition (loaded from scenarios/{id}/scenario.json)
// ============================================================================

public sealed class ScenarioDefinition
{
    public string Id { get; set; } = "";
    /// <summary>Maps sub-folder for this scenario's missions; empty: "SCInfinity_" + the id (T030).</summary>
    public string? DeployFolder { get; set; }
    public string Kind { get; set; } = "generative";
    public string Author { get; set; } = "";
    public string Name { get; set; } = "";
    public string Subtitle { get; set; } = "";
    public string Arc { get; set; } = "";
    public string Description { get; set; } = "";
    public string SectorName { get; set; } = "";
    public string PlanetName { get; set; } = "";
    public List<string> Continents { get; set; } = new();
    public List<SectorPlanetDef> SectorPlanets { get; set; } = new();
    public List<object> MissionCountOptions { get; set; } = new();
    public string PlayerFactionId { get; set; } = "";
    public string? FinalBossFactionId { get; set; }
    public List<string> CompactFootholdFactions { get; set; } = new();
    public List<ScenarioFactionDef> Factions { get; set; } = new();
    public List<DiplomacyDefaultDef> DiplomacyDefaults { get; set; } = new();
    public Dictionary<string, RaceStorylineDef> RaceStorylines { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, InitialRaceLayoutDef> InitialLayoutsByRace { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    /// <summary>T133 (data T134): the rules for a new start layout each campaign; null or vary false = the owners as written.</summary>
    public StartLayoutDef? StartLayout { get; set; }
    public List<HistoricalEventDef> HistoricalEvents { get; set; } = new();
    public List<HistoricalBattleDef> HistoricalBattles { get; set; } = new();
    public Dictionary<string, string> TerritoryMap { get; set; } = new();
    public List<List<string>> Routes { get; set; } = new();
    public List<ScenarioNodeDef> Nodes { get; set; } = new();
    public List<string> Bonuses { get; set; } = new();
    /// <summary>Who takes part in the briefing conference (T038): an adjutant per race and members per faction.</summary>
    public BriefingCastDef? BriefingCast { get; set; }
    /// <summary>How the briefing meets (T055 data, T056): "video" (a video conference, the default) or "in_person" (people come to the camp; no calls, channels or links).</summary>
    public string BriefingMedium { get; set; } = "video";
    /// <summary>Which enemy factions may fight as allies (T055 data, T056); null = any. Two enemies not listed are hostile to each other.</summary>
    public EnemyAlliancesDef? EnemyAlliances { get; set; }
    /// <summary>Same-race hostile factions per race (T120 data, T121): turncoats who fight only in missions, never own a city.</summary>
    public List<TraitorFactionDef> TraitorFactions { get; set; } = new();
    /// <summary>"in_development": shown but no new campaign (T064 screen, T062 server); saved campaigns go on.</summary>
    public string Status { get; set; } = "";
    /// <summary>The words of this world for the briefing (T063 data, T062): use these, avoid those.</summary>
    public VocabularyDef? Vocabulary { get; set; }

    /// <summary>Where the scenario stands in the list (T067); null: after those with one.</summary>
    public int? Order { get; set; }
    public bool InDevelopment => string.Equals(Status, "in_development", StringComparison.OrdinalIgnoreCase);

    /// <summary>A copy with another briefing cast (T121: turncoat leaders); everything else is shared.</summary>
    public ScenarioDefinition WithBriefingCast(BriefingCastDef cast)
    {
        var copy = (ScenarioDefinition)MemberwiseClone();
        copy.BriefingCast = cast;
        return copy;
    }

    /// <summary>A copy with another continent's cities, routes and regions (T048); everything else is shared.</summary>
    public ScenarioDefinition WithMap(List<ScenarioNodeDef> nodes, List<List<string>> routes, Dictionary<string, string> territoryMap)
    {
        var copy = (ScenarioDefinition)MemberwiseClone();
        copy.Nodes = nodes;
        copy.Routes = routes;
        copy.TerritoryMap = territoryMap;
        return copy;
    }
}

/// <summary>scenarios/{id}/continents/NN.json: one continent's map (P013, T047 makes them, T048 reads them).</summary>
public sealed class ContinentMapDef
{
    public int Index { get; set; }
    public string PlanetId { get; set; } = "";
    public string PlanetName { get; set; } = "";
    public string ContinentName { get; set; } = "";
    public List<ScenarioNodeDef> Nodes { get; set; } = new();
    public List<List<string>> Routes { get; set; } = new();
    public Dictionary<string, string> TerritoryMap { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

/// <summary>"vocabulary": { "note", "use": [...], "avoid": [...] } (T063).</summary>
public sealed class VocabularyDef
{
    public string Note { get; set; } = "";
    public List<string> Use { get; set; } = new();
    public List<string> Avoid { get; set; } = new();
}

/// <summary>
/// factions[].playerCharacter (T063): who the player is when playing that faction. Present at every briefing, never
/// speaking; the goal is given to them by one of the address forms.
/// </summary>
public sealed class PlayerCharacterDef
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Title { get; set; } = "";
    public string Identity { get; set; } = "";
    public ushort PortraitUnitId { get; set; }
    public List<string> AddressForms { get; set; } = new();
    public string AddressNote { get; set; } = "";
}

/// <summary>"enemyAlliances": { "allowed": [["factionA", "factionB"], ...] } (T055).</summary>
public sealed class EnemyAlliancesDef
{
    public List<List<string>> Allowed { get; set; } = new();

    /// <summary>The two factions are a listed pair (either order).</summary>
    public bool Allows(string a, string b) => Allowed.Any(p => p.Count >= 2 &&
        ((p[0].Equals(a, StringComparison.OrdinalIgnoreCase) && p[1].Equals(b, StringComparison.OrdinalIgnoreCase)) ||
         (p[0].Equals(b, StringComparison.OrdinalIgnoreCase) && p[1].Equals(a, StringComparison.OrdinalIgnoreCase))));
}

/// <summary>Briefing conference cast from scenario.json (T038, read by T039).</summary>
public sealed class BriefingCastDef
{
    public Dictionary<string, BriefingAdjutantDef> Adjutants { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, List<BriefingMemberDef>> FactionMembers { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

public class BriefingMemberDef
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Title { get; set; } = "";
    public bool IsLeader { get; set; }
    public ushort PortraitUnitId { get; set; }
    public string SpeechStyle { get; set; } = "";
    public string Personality { get; set; } = "";
    /// <summary>Trait ids from scenarios/character_traits.json (T055), one or two.</summary>
    public List<string> Traits { get; set; } = new();
    /// <summary>[first, last] year the person was active for this faction (Three Kingdoms, T055); empty: always.</summary>
    public List<int> ActiveYears { get; set; } = new();
    /// <summary>"formal" (존댓말) | "informal" (반말), kept to the last line (T063); empty: the first trait's.</summary>
    public string SpeechRegister { get; set; } = "";
    /// <summary>When the register changes with whom they speak to ("아군일 때 정신체에게는 존댓말").</summary>
    public string RegisterNote { get; set; } = "";

    /// <summary>Active in that year, or no years given, or no year known (T056).</summary>
    public bool ActiveIn(int? year) => year == null || ActiveYears.Count == 0
        || (year >= ActiveYears[0] && year <= ActiveYears[ActiveYears.Count > 1 ? 1 : 0]);
}

public sealed class BriefingAdjutantDef : BriefingMemberDef
{
    public string FactionId { get; set; } = "";
    /// <summary>subordinate | superior | ai</summary>
    public string Relation { get; set; } = "subordinate";
    public string PlayerTitle { get; set; } = "";
    public string PlayerAddress { get; set; } = "";
    public string HqScene { get; set; } = "";
}

public sealed class SectorPlanetDef
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public List<string> Continents { get; set; } = new();
}

/// <summary>
/// traitorFactions[] (T120/T121): a hostile faction of one race that turned (brainwashed, a cult, rebels). It fights
/// in missions only: as the player's own race (a mirror match) or as a splinter of an enemy race.
/// </summary>
public sealed class TraitorFactionDef
{
    public string Id { get; set; } = "";
    public string Race { get; set; } = "Terran";
    public string Name { get; set; } = "";
    public string NameEn { get; set; } = "";
    /// <summary>brainwashed | cult | rebel</summary>
    public string Kind { get; set; } = "rebel";
    public string Summary { get; set; } = "";
    public string SummaryEn { get; set; } = "";
    public string Color { get; set; } = "#9ca3af";
    /// <summary>The map faction it broke from; it appears only once that faction is on the map (or is the player's).</summary>
    public string SplitFrom { get; set; } = "";
    public string Emblem { get; set; } = "";
    /// <summary>What it is after in this war (one sentence, briefing).</summary>
    public string Motive { get; set; } = "";
    /// <summary>Other-race map factions it may ally with in a coalition (2:1); empty: never in a coalition.</summary>
    public List<string> AlliesWith { get; set; } = new();
    public string AllianceNote { get; set; } = "";
    /// <summary>early | mid | late: the first phase it may appear in.</summary>
    public string EarliestPhase { get; set; } = "mid";
    /// <summary>Its leader for the briefing conference (the briefingCast.factionMembers form).</summary>
    public BriefingMemberDef? Leader { get; set; }
}

/// <summary>
/// One enemy side of a mission (T121), slot 1 first. Team: sides with the same team are allies, different teams
/// fight each other as well; the player is team 0. A traitor side has IsTraitor and TraitorId, a map faction FactionId.
/// </summary>
public sealed class EnemySlotDef
{
    public string Race { get; set; } = "Terran";
    public string FactionId { get; set; } = "";
    public string Name { get; set; } = "";
    public bool IsTraitor { get; set; }
    public string TraitorId { get; set; } = "";
    public int Team { get; set; } = 1;
}

public sealed class ScenarioFactionDef
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Race { get; set; } = "Terran";
    public string Color { get; set; } = "#3b82f6";
    public int Power { get; set; } = 30;
    public string Status { get; set; } = "";
    public string Leader { get; set; } = "";
    public bool Minor { get; set; }
    public bool Playable { get; set; }
    public bool NoDiplomacy { get; set; }
    public string Doctrine { get; set; } = "";
    public string FinalGoal { get; set; } = "";
    /// <summary>Who the player is on this side (T063); null: an unnamed commander.</summary>
    public PlayerCharacterDef? PlayerCharacter { get; set; }
    /// <summary>The hero unit the player takes into missions (T067); null: "{faction} 영웅".</summary>
    public FieldHeroDef? FieldHero { get; set; }
}

/// <summary>factions[].fieldHero (T067): the name and title of the side's hero unit in missions. The unit and its stats are by race.</summary>
public sealed class FieldHeroDef
{
    public string Name { get; set; } = "";
    public string Title { get; set; } = "";
}

public sealed class DiplomacyDefaultDef
{
    public string FactionA { get; set; } = "";
    public string FactionB { get; set; } = "";
    public int Trust { get; set; }
    public string Status { get; set; } = "Neutral";
    public string Note { get; set; } = "";
}

public sealed class RaceStorylineDef
{
    public string GoalShort { get; set; } = "";
    public string MissionDirective { get; set; } = "";
    public string VsTerranDirective { get; set; } = "";
    public string VsZergDirective { get; set; } = "";
    public string EndingTitle { get; set; } = "";
    public string EndingDesc { get; set; } = "";
}

/// <summary>scenario.json "startLayout" (T133, data T134; docs/SCENARIO_GUIDE.md ③ "시작 판도"). note/reason are for people.</summary>
public sealed class StartLayoutDef
{
    public bool Vary { get; set; }
    public Dictionary<string, StartFactionRuleDef> Factions { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, StartLayoutRaceDef> ByRace { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

public sealed class StartLayoutRaceDef
{
    public Dictionary<string, StartFactionRuleDef> Factions { get; set; } = new(StringComparer.OrdinalIgnoreCase);
}

/// <summary>One faction's start rule; a field left out takes the default (count = original ±1, contiguous).</summary>
public sealed class StartFactionRuleDef
{
    public List<int>? Count { get; set; }
    public bool? Fill { get; set; }
    public bool? Contiguous { get; set; }
    public string? RequireTag { get; set; }
    public List<string> MustHold { get; set; } = new();
}

public sealed class InitialRaceLayoutDef
{
    public Dictionary<string, string> NodeOwners { get; set; } = new();
    public string? FlashpointId { get; set; }
}

public sealed class HistoricalEventDef
{
    public string Id { get; set; } = "";
    public double MinProgress { get; set; }
    public int? Year { get; set; }
    public string Title { get; set; } = "";
    public List<FactionAbsorptionDef> Absorptions { get; set; } = new();
    public List<FactionArrivalDef> Arrivals { get; set; } = new();
}

public sealed class FactionAbsorptionDef
{
    public string From { get; set; } = "";
    public string To { get; set; } = "";
}

public sealed class FactionArrivalDef
{
    public string FactionId { get; set; } = "";
    public List<string> PreferredNodes { get; set; } = new();
    public int Count { get; set; } = 2;
}

public sealed class HistoricalBattleDef
{
    public string Id { get; set; } = "";
    public int Year { get; set; }
    public List<int> YearRange { get; set; } = new();
    public string Title { get; set; } = "";
    public List<string> NodeIds { get; set; } = new();
    public List<string> Factions { get; set; } = new();
    public HistoricalAllianceModeDef? AllianceMode { get; set; }
    public string Summary { get; set; } = "";
}

public sealed class HistoricalAllianceModeDef
{
    public List<string> SideA { get; set; } = new();
    public List<string> SideB { get; set; } = new();
    public string Label { get; set; } = "";
}

public sealed class ScenarioNodeDef
{
    public string Id { get; set; } = "";
    public string RegionId { get; set; } = "";
    public string Name { get; set; } = "";
    public double Lon { get; set; }
    public double Lat { get; set; }
    public string Owner { get; set; } = "";
    public bool Flashpoint { get; set; }
    public string Tileset { get; set; } = "Badlands";
    public string Mission { get; set; } = "";
    public string Strength { get; set; } = "보통";
    public string Brief { get; set; } = "";
    public bool IsIsland { get; set; }
    public List<string> StrategicTags { get; set; } = new();
}

// ============================================================================
// 2. Persistent Per-Scenario Server State (campaign/scenarios/{id}/)
// ============================================================================

public sealed class CampaignWorldState
{
    public int SchemaVersion { get; set; } = 2;
    public string ScenarioId { get; set; } = "";
    public string PlayerRace { get; set; } = "Terran";
    public string PlayerFactionId { get; set; } = "";
    public bool EnableVoice { get; set; }
    public string CampaignPhase { get; set; } = "ready_to_play"; // ready_to_play | needs_next_mission | ending
    public int TurnNumber { get; set; } = 1;
    public int CompletedMissions { get; set; }
    /// <summary>T121: the composition of the mission last built (vs_other, mirror, ffa, coalition or ""); the middle
    /// of the campaign does not pick a kin or two-camp composition twice in a row.</summary>
    public string LastMissionComposition { get; set; } = "";
    public string MissionLimit { get; set; } = "10"; // "5" | "10" | "15" | "20" | "infinite"
    public bool EndingReached { get; set; }
    public string LastTerritoryEvent { get; set; } = "init";
    public string? SelectedNodeId { get; set; }
    /// <summary>T133: the seed this campaign's start layout (and each next continent's) was drawn with; 0 = a fixed
    /// layout (no startLayout, or a campaign saved before T133).</summary>
    public int StartSeed { get; set; }
    /// <summary>T133: "varied" (drawn from the seed), "fallback" (the rules could not be met: the written layout),
    /// or "fixed" / "" (the written layout; "" in saves before T133).</summary>
    public string StartLayout { get; set; } = "";
    public int CurrentContinentIndex { get; set; }
    public string CurrentPlanetName { get; set; } = "";
    public string CurrentContinentName { get; set; } = "";
    public string UpdatedAtUtc { get; set; } = "";

    public HeroRuntimeState ActiveHero { get; set; } = new();
    public Dictionary<string, HeroRuntimeState> RaceHeroes { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    public List<NodeRuntimeState> Nodes { get; set; } = new();
    public Dictionary<string, string> TerritoryMap { get; set; } = new();
    public List<string> TriggeredEvents { get; set; } = new();
    public Dictionary<string, int> ArrivalGrace { get; set; } = new();
    public List<string> UsedMaps { get; set; } = new();

    public List<DiplomacyRelation> Diplomacy { get; set; } = new();
    public List<ActiveCampaignEffect> ActiveEffects { get; set; } = new();

    public CurrentMissionRuntime? CurrentMission { get; set; }
    public TurnPlan? CurrentTurnPlan { get; set; }
    public List<MissionHistoryEntry> History { get; set; } = new();
}

public sealed class HeroRuntimeState
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Title { get; set; } = "";
    public string Race { get; set; } = "Terran";
    public string Status { get; set; } = "Alive";
    public int Level { get; set; } = 1;
    public int Xp { get; set; }
    public int NextXp { get; set; } = 60;
    public uint Hp { get; set; } = 200;
    public byte Armor { get; set; } = 2;
    public ushort Damage { get; set; } = 18;
    public int Kills { get; set; }
}

public sealed class NodeRuntimeState
{
    public string Id { get; set; } = "";
    public string Owner { get; set; } = "";
    public bool Flashpoint { get; set; }
    public string? LossReason { get; set; }
    /// <summary>Lost to a rebellion of the player's own race (T121): the traitor faction that rose; the mission to take it back faces it.</summary>
    public string? RebelTraitorId { get; set; }
    public bool IsDeepStrike { get; set; }
    public string? DeepStrikeKind { get; set; }
    public string? File { get; set; }
}

public sealed class DiplomacyRelation
{
    public string FactionA { get; set; } = "";
    public string FactionB { get; set; } = "";
    public int Trust { get; set; } // -100 .. +100
    public string Status { get; set; } = "Neutral"; // Allied | Friendly | Neutral | Tense | Hostile | Betrayed
    public string LastNote { get; set; } = "";
    public int UpdatedTurn { get; set; }
}

public sealed class ActiveCampaignEffect
{
    public string Id { get; set; } = "";
    public string Label { get; set; } = "";
    public string Description { get; set; } = "";
    public int BonusStartOre { get; set; }
    public int BonusStartGas { get; set; }
    public bool ExtraRescueSquad { get; set; }
    public int RemainingTurns { get; set; } = 2; // -1 = permanent
    public int CreatedTurn { get; set; }
}

public sealed class CurrentMissionRuntime
{
    public string Id { get; set; } = "";
    public string Title { get; set; } = "";
    public string File { get; set; } = "";
    public string FileName { get; set; } = "";
    public string DownloadUrl { get; set; } = "";
    public long ScxSizeBytes { get; set; }
    public string SpecFile { get; set; } = "";
    public string BaseMap { get; set; } = "";
    public string StartClock { get; set; } = "";
    public string Race { get; set; } = "";
    public string NodeId { get; set; } = "";
    public string NodeName { get; set; } = "";
    public string MissionType { get; set; } = "annihilation";
    public string BattleType { get; set; } = "border_clash";
    public string? ChoiceTag { get; set; }
    public string? DiplomacyTargetFactionId { get; set; }
    public int DiplomacyDelta { get; set; }
    public string? EffectId { get; set; }
    public string? EffectPreview { get; set; }
    public string? PrimaryObjective { get; set; }
    public string? OptionalObjective { get; set; }
    public Dictionary<int, string> AssignedCorners { get; set; } = new();
    public Dictionary<int, string> SlotFactionIds { get; set; } = new();
    public string GeneratedAtUtc { get; set; } = "";
    public string Status { get; set; } = "ReadyToPlay";
    /// <summary>T192: the code the mission file shows after the win (1000-9999), which the result must bring; null none (the
    /// campaign's last mission, a simulated build, missions made before). Kept with the progress, never in an answer:
    /// CampaignServer's answers leave every property of this name out.</summary>
    public int? VictoryCode { get; set; }
    /// <summary>T192: whether the result of this mission must bring its victory code (for the screen).</summary>
    public bool NeedsVictoryCode => MissionSpecBuilder.IsVictoryCode(VictoryCode ?? 0);
    /// <summary>T196: what the page checks a typed code against before it asks the server (made with the mission, kept with
    /// it); null with no code or in missions made before. The server still checks the code itself.</summary>
    public VictoryCodeCheck? VictoryCodeCheck { get; set; }
}

public sealed class MissionHistoryEntry
{
    public string MissionId { get; set; } = "";
    public string Title { get; set; } = "";
    public string NodeId { get; set; } = "";
    public string NodeName { get; set; } = "";
    public string MissionType { get; set; } = "annihilation";
    public string ReplayFile { get; set; } = "";
    public string Duration { get; set; } = "";
    public double Apm { get; set; }
    public string Outcome { get; set; } = "";
}

// ============================================================================
// 3. Player Choice Ledger (campaign/scenarios/{id}/player_choices.json)
// ============================================================================

public sealed class PlayerChoiceLedger
{
    public string ScenarioId { get; set; } = "";
    public List<PlayerChoiceRecord> Choices { get; set; } = new();
}

public sealed class PlayerChoiceRecord
{
    public int Turn { get; set; }
    public string MissionId { get; set; } = "";
    public string ChosenNodeId { get; set; } = "";
    public string ChosenNodeName { get; set; } = "";
    public string MissionType { get; set; } = "annihilation";
    public List<string> Tags { get; set; } = new(); // RESCUED_ALLY, ABANDONED_ALLY, BETRAYED_ALLY, SEIZED_RESOURCE_HUB, CRUSHED_RIVAL_A, etc.
    public string Summary { get; set; } = "";
    public string? RejectedAlternative { get; set; }
    public string DiplomacyEffect { get; set; } = "";
    public string StrategicEffect { get; set; } = "";
    public string TimestampUtc { get; set; } = "";
}

// ============================================================================
// 4. War Chronicle (campaign/scenarios/{id}/war_chronicle.json)
// ============================================================================

public sealed class WarChronicle
{
    public string ScenarioId { get; set; } = "";
    public List<EraSummaryRecord> EraSummaries { get; set; } = new();
    public List<TurnChronicleRecord> RecentTurns { get; set; } = new();
}

public sealed class EraSummaryRecord
{
    public int FromTurn { get; set; }
    public int ToTurn { get; set; }
    public string Title { get; set; } = "";
    public string Summary { get; set; } = "";
}

public sealed class ChronicleFactionActivity
{
    public string Date { get; set; } = "";
    public string FactionName { get; set; } = "";
    public string Summary { get; set; } = "";
}

public sealed class TurnChronicleRecord
{
    public int Turn { get; set; }
    public int? HistoricalYear { get; set; }
    public string InGameDate { get; set; } = "";
    public string PlayerFactionId { get; set; } = "";
    public string MissionTitle { get; set; } = "";
    public string MissionTypeLabel { get; set; } = "";
    public string MissionDuration { get; set; } = "";
    public string PlayerActionSummary { get; set; } = "";
    public string BattleMetrics { get; set; } = "";
    public List<string> CapturedNodes { get; set; } = new();
    public List<string> AiWarEvents { get; set; } = new();
    public List<ChronicleFactionActivity> FactionActivities { get; set; } = new();
    public List<string> WorldEvents { get; set; } = new();
    public string? EliminatedFactionName { get; set; }
}

// ============================================================================
// 5. Turn Plan & Mission Offers (Output of TurnDirector)
// ============================================================================

public sealed class TurnPlan
{
    public int TurnNumber { get; set; }
    public int? HistoricalYear { get; set; }
    public bool UsedAi { get; set; }
    public string Provider { get; set; } = "fallback";
    public string Model { get; set; } = "";
    public bool UsedVision { get; set; }
    public string WorldSituationTitle { get; set; } = "";
    public string WorldSituationSummary { get; set; } = "";
    public string WorldSituationTheme { get; set; } = "neutral"; // zerg | terran | protoss | neutral
    public bool IsMajorEvent { get; set; }
    public List<string> DetectedPatterns { get; set; } = new();
    public List<MissionOffer> MissionOffers { get; set; } = new();
    public string GeneratedAtUtc { get; set; } = "";
}

public sealed class MissionOffer
{
    public string NodeId { get; set; } = "";
    public string NodeName { get; set; } = "";
    public string Title { get; set; } = "";
    public string MissionType { get; set; } = "annihilation"; // annihilation | ally_rescue_defense | timed_raid | survival | resource_quota | assassination | three_way_choice | commando
    public string MissionTypeLabel { get; set; } = "전면 섬멸전";
    public string ArchetypeId { get; set; } = "frontline_assault";
    public string ArchetypeLabel { get; set; } = "전선 돌파 공세";
    public string Tone { get; set; } = "emerald"; // emerald | info | warn | danger | muted
    public string Overview { get; set; } = "";
    public string ChoiceTag { get; set; } = "STANDARD_ADVANCE";
    public string? DiplomacyTargetFactionId { get; set; }
    public int DiplomacyDelta { get; set; }
    public string DiplomacyPreview { get; set; } = "";
    public string? EffectId { get; set; }
    public string EffectPreview { get; set; } = "";
    public string BattleType { get; set; } = "border_clash";
    public string MissionRole { get; set; } = "normal";
    public string EnemyRace1 { get; set; } = "";
    public string EnemyRace2 { get; set; } = "";
    public string AlliedCpuRace { get; set; } = "";
    public string AlliedPartnerFactionId { get; set; } = "";
    public string AlliedPartnerName { get; set; } = "";
    public bool EnemyAlliedCoalition { get; set; }
    /// <summary>
    /// Who the player fights (T121): vs_other (another race, 1:1) | mirror (own race, 1:1) | ffa (1:1:1) |
    /// coalition (2:1, the two enemies allied). Empty: an older offer, built as before from EnemyRace1/2.
    /// </summary>
    public string Composition { get; set; } = "";
    /// <summary>The enemy sides when Composition is set (T121), slot 1 first. EnemyRace1/2 and EnemyAlliedCoalition say the same.</summary>
    public List<EnemySlotDef> EnemySlots { get; set; } = new();
    /// <summary>Allied enemies share their vision (T121, coalition only).</summary>
    public bool AlliedVision { get; set; }
    public string AllianceLabel { get; set; } = "";
    /// <summary>
    /// T124: the enemy alliance of this offer is the scenario's history (Three Kingdoms' Red Cliffs), set by the turn
    /// director only; the opponent composition leaves such an offer as it is. A label the AI wrote is not history.
    /// </summary>
    public bool HistoricalAlliance { get; set; }
    public int? HistoricalYear { get; set; }
    public string HistoricalEventTitle { get; set; } = "";
    public string HistoricalEventSummary { get; set; } = "";
    public uint SurvivalSeconds { get; set; }
    public uint TargetOre { get; set; }
    public uint TargetGas { get; set; }
    /// <summary>resource_quota: "minerals", "gas" or "both" (T032); empty for other types and older offers.</summary>
    public string ResourceFocus { get; set; } = "";
    /// <summary>Debug server only (tests): the briefing pattern to use (T033). Never saved.</summary>
    [JsonIgnore] public string DebugBriefingPattern { get; set; } = "";
    public string TargetHeroLabel { get; set; } = "";
    public bool IsDeepStrike { get; set; }
}

// ============================================================================
// 6. Map Topology Analysis Report (Output of MapTopologyAnalyzer)
// ============================================================================

public sealed class MapSituationReport
{
    public string ScenarioId { get; set; } = "";
    public int TurnNumber { get; set; }
    public int? HistoricalYear { get; set; }
    public int TotalNodes { get; set; }
    public string PlayerFactionId { get; set; } = "";
    public string PlayerFactionName { get; set; } = "";
    public string PlayerRace { get; set; } = "";
    public int CompletedMissions { get; set; }
    public int? TargetLimit { get; set; }
    public int? RemainingMissions { get; set; }
    public List<FactionPowerMetrics> FactionMetrics { get; set; } = new();
    public List<SpatialPatternFinding> Patterns { get; set; } = new();
    public List<CandidateNodeBrief> Candidates { get; set; } = new();
    public List<string> EliminatedMajorFactions { get; set; } = new();
    public List<string> AliveEnemyFactions { get; set; } = new();
    public string ConciseSummary { get; set; } = "";
}

public sealed class FactionPowerMetrics
{
    public string FactionId { get; set; } = "";
    public string Name { get; set; } = "";
    public string Race { get; set; } = "";
    public int NodeCount { get; set; }
    public double SharePercent { get; set; }
    public string BalanceState { get; set; } = "BALANCED"; // DOMINANT | PARITY | WEAKENED | CRITICAL_LAST_STAND | ELIMINATED
    public bool IsPlayer { get; set; }
    public bool IsFinalBoss { get; set; }
    public bool IsIsolatedOnIsland { get; set; }
    public List<string> ControlledNodeNames { get; set; } = new();
}

public sealed class SpatialPatternFinding
{
    public string Code { get; set; } = ""; // VULNERABLE_THIRD_PARTY | ISLAND_LAST_STAND | POWER_PARITY | ENCIRCLED_POCKET | DEEP_STRIKE_CORRIDOR | THREE_WAY_FLASHPOINT | STRATEGIC_RESOURCE_CHOKE | FINAL_SHOWDOWN
    public string Headline { get; set; } = "";
    public string Detail { get; set; } = "";
    public string? PrimaryFactionId { get; set; }
    public string? SecondaryFactionId { get; set; }
    public string? TargetNodeId { get; set; }
}

public sealed class CandidateNodeBrief
{
    public string NodeId { get; set; } = "";
    public string Name { get; set; } = "";
    public string OwnerFactionId { get; set; } = "";
    public string OwnerFactionName { get; set; } = "";
    public string OwnerRace { get; set; } = "";
    public string Tileset { get; set; } = "";
    public string RegionLore { get; set; } = "";
    public bool IsIsland { get; set; }
    public bool IsDeepStrike { get; set; }
    public string? DeepStrikeKind { get; set; }
    public string? LossReason { get; set; }
    public string BattleType { get; set; } = "border_clash";
    public string MissionRole { get; set; } = "normal";
    public List<string> StrategicTags { get; set; } = new();
    public List<string> AdjacentFactions { get; set; } = new();
    public int OwnerTotalNodes { get; set; }
    public int DistanceToEnemyCapitalHops { get; set; }
    public string? MatchedHistoricalEventId { get; set; }
    public string? MatchedHistoricalEventTitle { get; set; }
    public string? MatchedHistoricalEventSummary { get; set; }
    public string? HistoricalAllianceLabel { get; set; }
    public string? HistoricalAlliedCpuRace { get; set; }
    public bool HistoricalEnemyAlliedCoalition { get; set; }
    public string? HistoricalEnemyRace1 { get; set; }
    public string? HistoricalEnemyRace2 { get; set; }
    public List<string> SuggestedMissionTypes { get; set; } = new();
}
