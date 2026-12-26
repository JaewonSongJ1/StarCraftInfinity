using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace ScxTool;

// The MissionSpec.json classes the builder reads (T067: split from MissionSpecBuilder.cs).
public static partial class MissionSpecBuilder
{
    public class MissionSpec
    {
        public string MissionId { get; set; } = "";
        public string Title { get; set; } = "";
        public string Description { get; set; } = "";
        /// <summary>T196: the map's name and description in the game's map list (SPRP), when they differ from the mission's
        /// title and description (which the web shows): a war mission's city and its brief, a tournament match's map and
        /// the match. Null: the title and description, as before. Kept as written (no HidePositions): they describe the
        /// place, not where a force starts.</summary>
        public string? MapName { get; set; }
        public string? MapDescription { get; set; }
        public string OutputFile { get; set; } = "";
        /// <summary>T184, test maps only: the countdown timer at the top shows the game time (minutes) for this long; 0 none.</summary>
        public int TestClockMinutes { get; set; }
        /// <summary>T192: the four-digit code (1000-9999) shown five times after the win, before the victory, for the web to
        /// take the result with; 0 none (a scenario's last mission or match, specs saved before). Never in a text the player
        /// sees before the win (briefing, objectives, map description).</summary>
        public int VictoryCode { get; set; }
        public string MissionType { get; set; } = "annihilation"; // annihilation | ally_rescue_defense | timed_raid | resource_quota | commando | assassination | survival | three_way_choice
        public string BaseMap { get; set; } = "";
        public bool StripResources { get; set; }
        public List<string> Objectives { get; set; } = new();
        public List<ForceSpec> Forces { get; set; } = new();
        public List<PlayerSpec> Players { get; set; } = new();
        public List<HeroStatSpec> Heroes { get; set; } = new();
        public BriefingSpec Briefing { get; set; } = new();
        public TypeConfigSpec TypeConfig { get; set; } = new();
        /// <summary>
        /// T122: who the player fights (T121 MissionOffer.Composition): vs_other | mirror | ffa | coalition, or empty
        /// (missions made the old way). The rule table's opponentMix.strength for it scales the enemy and the waves.
        /// </summary>
        public string? Composition { get; set; }
        /// <summary>
        /// T122: the composition whose opponentMix.strength applies; null: <see cref="Composition"/>'s, "" none (the
        /// campaign's early phase and first mission keep the old strength: the first missions stay easy).
        /// </summary>
        public string? CompositionStrength { get; set; }
    }

    public class ForceSpec
    {
        public string Name { get; set; } = "";
        public bool Allied { get; set; }
    }

    public class PlayerSpec
    {
        public int Slot { get; set; }          // 0..7
        public string Type { get; set; } = "Computer"; // Human | Computer | RescuePassive
        public string Race { get; set; } = "Terran";   // Zerg | Terran | Protoss
        public int Color { get; set; }         // 0=Red,1=Blue,2=Teal,3=Purple,4=Orange,5=Brown,6=White,7=Yellow
        public int Force { get; set; }         // 0..3
        public string Corner { get; set; } = "SW";     // SW | NW | NE | SE | Center
        public string? AiScript { get; set; }          // TMCx | PMCx | ZMCx | TLOf | PLOf | ZLOf | PMED ...
        public uint StartOre { get; set; }
        public uint StartGas { get; set; }
        /// <summary>T139: a computer's resources added each minute of game time (first 45 minutes); 0 none.</summary>
        public uint BonusOrePerMinute { get; set; }
        public uint BonusGasPerMinute { get; set; }
        /// <summary>T139: game seconds at which a computer sends all its units to attack (stock script "Suic").</summary>
        public List<uint> AttackAtSeconds { get; set; } = new();
        /// <summary>T142: game seconds at which a computer gets its next base (natural first): a town hall and workers at
        /// the expansion, and the stock "Area Town" script there. Skipped while the player has units there.</summary>
        public List<uint> ExpandAtSeconds { get; set; } = new();
        /// <summary>T142: workers each such base gets once its town hall stands (the one that built it besides).</summary>
        public int ExpandWorkers { get; set; } = 6;
        /// <summary>T179, T187: defense buildings made at the computer's bases at set times while the player sees nothing
        /// there, each once (a destroyed one does not come back), and only while the base has fewer of that kind than
        /// planned up to it (the computer's own count).</summary>
        public List<DefenseSpec> Defenses { get; set; } = new();
        /// <summary>T149: when this computer's start and the player's are not joined on the ground (an island map), this AI
        /// script runs instead (the melee scripts have an island program: transports and air units), and the air waves come.</summary>
        public string? IslandAiScript { get; set; }
        /// <summary>T149: on an island map, air units made at the computer's main at set times and sent at the player's start.</summary>
        public List<AirWaveSpec> IslandAirWaves { get; set; } = new();
        /// <summary>T156: on an island map, transports flown to the edge of the player's main at the attack times; the
        /// troops appear there as each transport arrives (a transport shot down brings none), with the air wave of the same
        /// time as escort, which waits at the spot and attacks with them.</summary>
        public List<DropSpec> IslandDrops { get; set; } = new();
        /// <summary>T156, T158: a drop with transports given to the computer (on any map), as the AI scripts of ground
        /// maps never use transports; null none.</summary>
        public DropSpec? OpeningDrop { get; set; }
        /// <summary>T187: drops through the game (terran: two Dropships with troops made at the main), on any map.</summary>
        public List<DropSpec> Raids { get; set; } = new();
        /// <summary>T158: units the computer gets at its main at a game second, while its main stands (e.g. two Dropships
        /// at 8:00); not at the start, so nothing flies in early.</summary>
        public List<GiftSpec> Gifts { get; set; } = new();
        public List<UnitGroupSpec> Units { get; set; } = new();
        /// <summary>An enemy computer's forces by the rule table (T052), placed on the map by the builder; null: Units only.</summary>
        public EnemyForces.Deployment? Deployment { get; set; }
    }

    public class UnitGroupSpec
    {
        public ushort UnitId { get; set; }
        public int Count { get; set; } = 1;
        public int Dx { get; set; }
        public int Dy { get; set; }
        public int SpacingX { get; set; } = 32;
        public int SpacingY { get; set; } = 32;
        public int PerRow { get; set; } = 3;
    }

    public class HeroStatSpec
    {
        public int UnitId { get; set; }
        public string DisplayName { get; set; } = "";
        public uint Hp { get; set; }
        public byte Armor { get; set; }
        public int WeaponId { get; set; } = -1;
        public ushort WeaponDamage { get; set; }
        public ushort WeaponUpgradeBonus { get; set; }
    }

    public class BriefingSpec
    {
        /// <summary>The conference's meeting type (T039; T033 patterns in specs saved before).</summary>
        public string OpeningPattern { get; set; } = "player_first";
        /// <summary>The conference script the steps were made from (T039), for checks and later reading.</summary>
        public ConferenceDirector.Script? Script { get; set; }
        public List<BriefingStep> Steps { get; set; } = new();
        /// <summary>Why the AI's script was not used (T062 record), empty when it was.</summary>
        public List<string> RejectedFor { get; set; } = new();
        /// <summary>Line endings and register slips of the script played (T062 record, never a reason to drop it).</summary>
        public List<string> StyleNotes { get; set; } = new();
    }

    public class BriefingStep
    {
        public string Action { get; set; } = "speak"; // show | hide | speak | wait | narrate
        public uint Slot { get; set; }
        public ushort UnitId { get; set; }
        public uint DurationMs { get; set; } = 4500;
        public string? Subtitle { get; set; }
        public string? WavFile { get; set; }
        /// <summary>Who speaks (T033): hq | hero | enemy1 | enemy2, and that speaker's race, for the voice.</summary>
        public string? Speaker { get; set; }
        public string? Race { get; set; }
        /// <summary>English line for the voice (TTS); not written into the map.</summary>
        public string? VoiceText { get; set; }
        /// <summary>The second half of a line split in two (T039): no voice and no sound of its own.</summary>
        public bool Continued { get; set; }
        /// <summary>The line tells the mission goal (T039).</summary>
        public bool Objective { get; set; }
    }

    /// <summary>T149: an air wave: so many units of a type at a game second.</summary>
    public class AirWaveSpec
    {
        public uint AtSeconds { get; set; }
        public ushort UnitId { get; set; }
        public int Count { get; set; }
    }

    /// <summary>T156: so many units of one type.</summary>
    public class WaveUnit
    {
        public ushort UnitId { get; set; }
        public int Count { get; set; }
    }

    /// <summary>T158: so many units of a type given at a game second.</summary>
    /// <summary>T179: one defense building or unit of a computer's base.</summary>
    public class DefenseSpec
    {
        public uint AtSeconds { get; set; }
        /// <summary>"main", "natural" (the first trigger base's spot) or "third" (the second's; T187); the last two only
        /// once a town hall stands there.</summary>
        public string Base { get; set; } = "main";
        /// <summary>"front" (the way out towards the player) or "mineral" (by the mineral line).</summary>
        public string Spot { get; set; } = "front";
        public ushort UnitId { get; set; }
        /// <summary>Units made with it and sent into it (marines into a bunker); 0 none.</summary>
        public int Fill { get; set; }
        public ushort FillUnit { get; set; }
    }

    public class GiftSpec
    {
        public uint AtSeconds { get; set; }
        public ushort UnitId { get; set; }
        public int Count { get; set; } = 1;
    }

    /// <summary>T156: a drop at a game second: one load per transport (its count is the number of loads). With
    /// OwnTransports, the computer's transports already on the map fly (none made).</summary>
    public class DropSpec
    {
        public uint AtSeconds { get; set; }
        public ushort Transport { get; set; } = 11;
        public List<List<WaveUnit>> Loads { get; set; } = new();
        public bool OwnTransports { get; set; }
        /// <summary>T187: a drop of the game's course (made transports): only while fewer than
        /// MissionSpecBuilder.DropshipCap transports fly, while the computer still has workers, and it lands at the spots
        /// in an order turned by one each time, so it does not come to the same place.</summary>
        public bool Raid { get; set; }
    }

    /// <summary>T146: who concedes and what the screen shows: a chat-like line in the loser's colour, then the announcer's line.</summary>
    public class GgEndingSpec
    {
        public int Slot { get; set; } = 1;
        /// <summary>The name the chat line shows (the player's game id, or the name).</summary>
        public string ChatName { get; set; } = "";
        public string Chat { get; set; } = "gg";
        /// <summary>The announcer's line after it, e.g. "임요환 GG!!! 홍진호 승리합니다!".</summary>
        public string Announce { get; set; } = "";
    }

    public class TypeConfigSpec
    {
        public uint TargetOre { get; set; } = 10000;
        public uint TargetGas { get; set; } = 5000;
        /// <summary>resource_quota: "minerals" (10,000), "gas" (5,000) or "both" (T032), for the briefing to explain.</summary>
        public string? ResourceFocus { get; set; }
        public uint SurvivalSeconds { get; set; } = 600;
        public int TargetHeroOwner { get; set; } = 1;
        public ushort TargetHeroUnitId { get; set; } = 12;
        public string? TargetLabel { get; set; }
        public int RescuePlayerSlot { get; set; } = -1;
        public int AllyProtectSlot { get; set; } = -1;
        public string? AllyProtectLabel { get; set; }
        public List<KillMilestoneSpec> KillMilestones { get; set; } = new();
        public List<int> VictoryDestroyOwners { get; set; } = new();
        /// <summary>T146: the computer types "gg" and the player wins once it is crushed (annihilation with one computer); null: as before.</summary>
        public GgEndingSpec? GgEnding { get; set; }
        public List<int> NonFatalHeroUnitIds { get; set; } = new();
        /// <summary>Scripted enemy waves by the rule table (T052).</summary>
        public List<EnemyForces.Wave> Waves { get; set; } = new();
        /// <summary>The difficulty tier and mission role the forces were made for (T052), for the checks.</summary>
        public int Tier { get; set; }
        public string? MissionRole { get; set; }
        /// <summary>T122: each enemy computer's waves come from its own side of the map (two enemy sides).</summary>
        public bool WavesFromOwners { get; set; }
    }

    public class KillMilestoneSpec
    {
        public uint Kills { get; set; }
        public uint BonusOre { get; set; }
        public uint BonusGas { get; set; }
        public string Message { get; set; } = "";
    }
}
