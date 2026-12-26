using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace ScxTool;

/// <summary>
/// Compiles a TurnDirector MissionOffer + CampaignWorldState into a complete, playable
/// pure-native StarCraft: Brood War MissionSpec across all 8 mission types:
///   annihilation, ally_rescue_defense, timed_raid, survival,
///   resource_quota, assassination, three_way_choice, commando.
/// Also applies active campaign effects and infers 3-way replay focus from SectorCombatActivity.
/// </summary>
public static class MissionSpecCompiler
{
    public sealed record CompiledMissionResult(
        MissionSpecBuilder.MissionSpec Spec,
        Dictionary<int, string> SlotFactionIds,
        AiMissionDirector.AiGenerationResult AiCreative,
        string PrimaryObjectiveSummary,
        string OptionalObjectiveSummary,
        int DifficultyTier,
        // T121: the enemy sides the briefing talks about (debug server answer and tests: the same count as the map's)
        IReadOnlyList<string>? BriefingEnemySides = null);

    public sealed record DifficultyProfile(
        int Tier,
        string Label,
        int EnemyCount,
        int EnemyBaseTier,
        int PlayerBaseTier,
        uint AiStartOre,
        uint AiStartGas,
        uint PlayerStartOre,
        uint PlayerStartGas);

    /// <summary>Survival holds 20 minutes by default (T032).</summary>
    public const uint DefaultSurvivalSeconds = 1200;
    /// <summary>Timed raid time limit when the offer has none (T036: 18 minutes; never under 15).</summary>
    public const uint DefaultRaidSeconds = 1080;
    public const uint ResourceQuotaMinerals = 10000;
    public const uint ResourceQuotaGas = 5000;
    public static readonly string[] ResourceFocuses = { "minerals", "gas", "both" };

    /// <summary>The allied support squad comes in missions 1-2 of the campaign (across race changes), or with an effect that grants it.</summary>
    public const int SupportSquadMissions = 2;
    public static bool HasSupportSquad(CampaignWorldState world, bool effectGrantsIt) =>
        effectGrantsIt || CampaignServer.EpisodeNumber(world) <= SupportSquadMissions;

    public static string PickResourceFocus() => ResourceFocuses[Random.Shared.Next(ResourceFocuses.Length)];

    public static string? NormalizeResourceFocus(string? focus) =>
        ResourceFocuses.FirstOrDefault(f => string.Equals(f, focus?.Trim(), StringComparison.OrdinalIgnoreCase));

    /// <summary>Minerals and gas to gather for a resource quota mission of this focus.</summary>
    public static (uint Ore, uint Gas) ResourceTargets(string? focus) => NormalizeResourceFocus(focus) switch
    {
        "gas" => (0u, ResourceQuotaGas),
        "both" => (ResourceQuotaMinerals, ResourceQuotaGas),
        _ => (ResourceQuotaMinerals, 0u)
    };

    public static DifficultyProfile ComputeDifficultyProfile(int missionNum, int? missionLimit, string missionRole = "normal")
    {
        if (missionNum <= 1)
            return new DifficultyProfile(1, "입문 (손풀기)", 1, 1, 1, 300, 150, 500, 200);

        // T122: the last mission (final_cleanup) has two enemy sides at least (T120 opponentMix: late phase, minCamps 2)
        if (missionRole is "faction_elimination" or "final_cleanup" ||
            (missionLimit.HasValue && missionNum >= missionLimit.Value))
            return new DifficultyProfile(2, "보통 (잔당 소탕)", missionRole == "faction_elimination" ? 1 : 2, 2, 3, 520, 260, 800, 400);

        if (missionRole == "climax" || (missionLimit.HasValue && missionNum == missionLimit.Value - 1))
            return new DifficultyProfile(4, "극한 (최종 결전)", 2, 3, 3, 1150, 580, 750, 350);

        double denom = missionLimit.HasValue ? Math.Max(1.0, missionLimit.Value - 3) : 14.0;
        double p = Math.Clamp((double)(missionNum - 2) / denom, 0.0, 1.0);

        if (p < 0.35)
            return new DifficultyProfile(2, "보통 (초반 균형)", 1, 2, 1, (uint)(500 + p * 350), (uint)(250 + p * 175), 550, 250);
        if (p < 0.65)
            return new DifficultyProfile(3, "어려움 (전선 격화)", 2, 2, 2, (uint)(650 + p * 350), (uint)(325 + p * 175), 650, 300);
        return new DifficultyProfile(4, "극한 (결전)", 2, 3, 3, (uint)(950 + (p - 0.65) * 650), (uint)(480 + (p - 0.65) * 320), 750, 350);
    }

    public static CompiledMissionResult Compile(
        string workspaceRoot,
        CampaignServer.ServerSettings settings,
        ScenarioDefinition sc,
        CampaignWorldState world,
        MissionOffer offer,
        string missionId,
        string outputFileName,
        string baseMap,
        int missionNum,
        int? missionLimit,
        string previousBattleSummary = "",
        int mapTiles = 0)
    {
        string pRace = NormalizeRace(world.PlayerRace);
        var pFac = StrategicMapEngine.GetFaction(sc, world.PlayerFactionId);
        string cmdrLabel = HeroDefaults.CommanderLabel(sc, pFac, pRace);

        var (heroUid, heroBaseDefault, _, baseHeroHp, baseHeroArmor, baseHeroDmg, heroWep, cmdrPortrait, heroPortrait) =
            HeroDefaults.For(pFac, pRace);
        int heroLevel = Math.Max(1, world.ActiveHero.Level);
        uint heroHp = world.ActiveHero.Hp > 0 ? world.ActiveHero.Hp : (uint)(baseHeroHp + (heroLevel - 1) * 150);
        byte heroArmor = world.ActiveHero.Armor > 0 ? world.ActiveHero.Armor : (byte)(baseHeroArmor + (heroLevel - 1));
        ushort heroDmg = world.ActiveHero.Damage > 0 ? world.ActiveHero.Damage : (ushort)(baseHeroDmg + (heroLevel - 1) * 12);
        string heroBaseName = !string.IsNullOrWhiteSpace(world.ActiveHero.Name) ? world.ActiveHero.Name : heroBaseDefault;
        string scaledHeroName = $"{heroBaseName} Lv.{heroLevel}";

        var diff = ComputeDifficultyProfile(missionNum, missionLimit, offer.MissionRole);
        var (bonusOre, bonusGas, extraRescue) = StrategicMapEngine.AggregateActiveEffectBonuses(world);

        string mType = string.IsNullOrWhiteSpace(offer.MissionType) ? "annihilation" : offer.MissionType.Trim().ToLowerInvariant();
        string[] allRaces = { "Terran", "Zerg", "Protoss" };
        var rivalRaces = allRaces.Where(r => !r.Equals(pRace, StringComparison.OrdinalIgnoreCase)).ToList();

        string e1Race = !string.IsNullOrWhiteSpace(offer.EnemyRace1) && !offer.EnemyRace1.Equals(pRace, StringComparison.OrdinalIgnoreCase)
            ? NormalizeRace(offer.EnemyRace1)
            : rivalRaces[missionNum % rivalRaces.Count];
        string e2Race = !string.IsNullOrWhiteSpace(offer.EnemyRace2) && !offer.EnemyRace2.Equals(pRace, StringComparison.OrdinalIgnoreCase) && !offer.EnemyRace2.Equals(e1Race, StringComparison.OrdinalIgnoreCase)
            ? NormalizeRace(offer.EnemyRace2)
            : (rivalRaces.FirstOrDefault(r => r != e1Race) ?? e1Race);

        bool isAllyRescue = mType == "ally_rescue_defense";
        bool hasAlliedPartner = (isAllyRescue || !string.IsNullOrWhiteSpace(offer.AlliedCpuRace))
            && !string.IsNullOrWhiteSpace(offer.AlliedCpuRace)
            && !NormalizeRace(offer.AlliedCpuRace).Equals(pRace, StringComparison.OrdinalIgnoreCase);

        string alliedRace = hasAlliedPartner ? NormalizeRace(offer.AlliedCpuRace) : "";
        if (hasAlliedPartner && e1Race.Equals(alliedRace, StringComparison.OrdinalIgnoreCase))
        {
            e1Race = rivalRaces.FirstOrDefault(r => !r.Equals(alliedRace, StringComparison.OrdinalIgnoreCase)) ?? rivalRaces[0];
        }

        // T122: an offer with an opponent composition (T121) has its enemy sides in EnemySlots: a race like the
        // player's (mirror), a turncoat faction, and allied (same Team) or not. Missions with an allied computer
        // keep the old way (T121 gives them no composition).
        var compSlots = offer.EnemySlots ?? new List<EnemySlotDef>();
        bool hasComposition = !string.IsNullOrWhiteSpace(offer.Composition) && compSlots.Count > 0 && !hasAlliedPartner;
        if (hasComposition)
        {
            e1Race = NormalizeRace(compSlots[0].Race);
            if (compSlots.Count > 1) e2Race = NormalizeRace(compSlots[1].Race);
        }
        var e1Fac = hasComposition ? MissionComposition.FactionOf(sc, compSlots[0]) : StrategicMapEngine.GetFactionForRace(sc, e1Race);
        var e2Fac = hasComposition && compSlots.Count > 1 ? MissionComposition.FactionOf(sc, compSlots[1]) : StrategicMapEngine.GetFactionForRace(sc, e2Race);
        var allyFac = hasAlliedPartner ? StrategicMapEngine.GetFactionForRace(sc, alliedRace) : null;
        // Enemies fight as one side only when the scenario lets those two ally (T056: in the Three Kingdoms only the
        // pairs history knows); a pair not listed meets as enemies of each other as well. With a composition the
        // slots' Team says it (T121 checked the pair when it picked them).
        bool enemyCoalition = hasComposition
            ? compSlots.Count > 1 && compSlots[1].Team == compSlots[0].Team
            : offer.EnemyAlliedCoalition && (sc.EnemyAlliances == null || sc.EnemyAlliances.Allows(e1Fac.Id, e2Fac.Id));
        if (!hasComposition && offer.EnemyAlliedCoalition && !enemyCoalition)
            Console.WriteLine($"[동맹] {e1Fac.Name}·{e2Fac.Name}은(는) 이 시나리오에서 동맹이 될 수 없어 서로 적으로 둡니다.");
        string allyDisplayName = !string.IsNullOrWhiteSpace(offer.AlliedPartnerName) ? offer.AlliedPartnerName : (allyFac?.Name ?? "동맹군");

        bool isThreeWay = mType == "three_way_choice";
        bool useTwoEnemies = hasComposition ? compSlots.Count > 1 : !hasAlliedPartner && (isThreeWay || offer.EnemyAlliedCoalition || offer.BattleType == "three_way_junction" || (offer.BattleType != "interior_cleanup" && mType != "assassination" && mType != "timed_raid" && diff.EnemyCount >= 2));

        int enemyBaseTier = offer.BattleType == "interior_cleanup"
            ? 1
            : (mType == "timed_raid" ? Math.Max(1, diff.EnemyBaseTier - 1) : (hasAlliedPartner ? Math.Min(4, diff.EnemyBaseTier + 1) : diff.EnemyBaseTier));

        var players = new List<MissionSpecBuilder.PlayerSpec>();
        var slotFactionIds = new Dictionary<int, string>
        {
            [0] = world.PlayerFactionId,
            [1] = e1Fac.Id
        };

        // Slot 0: Human Player
        var playerUnits = mType == "commando"
            ? BuildCommandoSquad(pRace, heroUid)
            : BuildBaseUnits(pRace, isPlayer: true, heroUid, missionNum: diff.PlayerBaseTier);

        players.Add(new MissionSpecBuilder.PlayerSpec
        {
            Slot = 0,
            Type = "Human",
            Race = pRace,
            Color = 3,
            Force = 0,
            Corner = "Random",
            StartOre = mType == "commando" ? 0u : (diff.PlayerStartOre + bonusOre),
            StartGas = mType == "commando" ? 0u : (diff.PlayerStartGas + bonusGas),
            Units = playerUnits
        });

        // Colors (T122): a turncoat faction in the in-game color nearest its scenario color; none the same as the
        // player's (purple), the support squad's (teal), the ally's (orange) or the other enemy's.
        var takenColors = new HashSet<int> { 3, 2, 4 };
        int e1Color = SlotColor(e1Fac, hasComposition && compSlots[0].IsTraitor, 0, takenColors);
        takenColors.Add(e1Color);
        int e2Color = SlotColor(e2Fac, hasComposition && compSlots.Count > 1 && compSlots[1].IsTraitor, 7, takenColors);

        // Slot 1: Primary Enemy AI
        var e1Units = BuildBaseUnits(e1Race, isPlayer: false, 0, missionNum: enemyBaseTier);
        var heroes = new List<MissionSpecBuilder.HeroStatSpec>
        {
            new()
            {
                UnitId = heroUid,
                DisplayName = scaledHeroName,
                Hp = heroHp,
                Armor = heroArmor,
                WeaponId = heroWep,
                WeaponDamage = heroDmg,
                WeaponUpgradeBonus = (ushort)(3 + heroLevel)
            }
        };

        ushort targetBossUid = 0;
        string targetBossName = !string.IsNullOrWhiteSpace(offer.TargetHeroLabel) ? offer.TargetHeroLabel : $"{e1Fac.Name} 야전 지휘관";
        if (mType == "assassination")
        {
            var (bossUid, bossWep, bossHp, bossArmor, bossDmg) = GetEnemyBossDefaults(e1Race, diff.Tier);
            targetBossUid = bossUid;
            e1Units.Add(new MissionSpecBuilder.UnitGroupSpec { UnitId = bossUid, Count = 1, Dx = 160, Dy = 160 });
            heroes.Add(new MissionSpecBuilder.HeroStatSpec
            {
                UnitId = bossUid,
                DisplayName = targetBossName,
                Hp = bossHp,
                Armor = bossArmor,
                WeaponId = bossWep,
                WeaponDamage = bossDmg,
                WeaponUpgradeBonus = 3
            });
        }

        players.Add(new MissionSpecBuilder.PlayerSpec
        {
            Slot = 1,
            Type = "Computer",
            Race = e1Race,
            Color = e1Color,
            Force = 1,
            Corner = "Random",
            AiScript = GetAiScript(e1Race),
            StartOre = diff.AiStartOre,
            StartGas = diff.AiStartGas,
            Units = e1Units
        });

        var victoryOwners = new List<int> { 1 };

        // Slot 2: Allied Partner (for ally_rescue_defense or historical coalition) OR Second Enemy
        int allyProtectSlot = -1;
        if (hasAlliedPartner && allyFac != null)
        {
            allyProtectSlot = isAllyRescue ? 2 : -1;
            slotFactionIds[2] = allyFac.Id;
            players.Add(new MissionSpecBuilder.PlayerSpec
            {
                Slot = 2,
                Type = "Computer",
                Race = alliedRace,
                Color = 4,
                Force = 0,
                Corner = "Random",
                AiScript = GetAiScript(alliedRace),
                StartOre = diff.PlayerStartOre,
                StartGas = diff.PlayerStartGas,
                Units = BuildBaseUnits(alliedRace, isPlayer: false, 0, missionNum: Math.Max(1, diff.PlayerBaseTier))
            });
        }
        else if (useTwoEnemies)
        {
            slotFactionIds[2] = e2Fac.Id;
            players.Add(new MissionSpecBuilder.PlayerSpec
            {
                Slot = 2,
                Type = "Computer",
                Race = e2Race,
                Color = e2Color,
                Force = enemyCoalition ? 1 : 2,
                Corner = "Random",
                AiScript = GetAiScript(e2Race),
                StartOre = diff.AiStartOre,
                StartGas = diff.AiStartGas,
                Units = BuildBaseUnits(e2Race, isPlayer: false, 0, missionNum: enemyBaseTier)
            });
            victoryOwners.Add(2);
        }

        // Slot 3: RescuePassive allied support squad, only in the first two missions of the campaign or when
        // an active effect grants reinforcements (T032: later on players do not need it).
        bool supportSquad = HasSupportSquad(world, extraRescue);
        if (supportSquad) players.Add(new MissionSpecBuilder.PlayerSpec
        {
            Slot = 3,
            Type = "RescuePassive",
            Race = pRace,
            Color = 2,
            Force = 0,
            Corner = "Random",
            Units = BuildRescueUnits(pRace, extraRescue)
        });

        // Build Crisp Objectives (<= 6 lines per GLOBAL_CAMPAIGN_RULES!)
        uint timerSec = offer.SurvivalSeconds > 0 ? offer.SurvivalSeconds : (mType == "survival" ? DefaultSurvivalSeconds : mType == "timed_raid" ? DefaultRaidSeconds : mType == "ally_rescue_defense" ? 660u : 0u);
        // Survival holds 15-30 minutes (T032); offers saved before with 8-10 minutes get the default.
        if (mType == "survival" && (timerSec < 900u || timerSec > 1800u)) timerSec = DefaultSurvivalSeconds;
        // Timed raid gives at least 15 minutes (T036), whatever the difficulty or an offer saved before says.
        if (mType == "timed_raid") timerSec = Math.Clamp(timerSec, MissionSpecBuilder.MinRaidSeconds, MissionSpecBuilder.MaxRaidSeconds);
        // Resource quota (T032): 10,000 minerals, 5,000 gas, or both. Offers saved before (3,500/1,500) count as both.
        string resourceFocus = NormalizeResourceFocus(offer.ResourceFocus)
            ?? (offer.TargetOre > 0 && offer.TargetGas > 0 ? "both" : offer.TargetGas > 0 ? "gas" : "minerals");
        var (targetOre, targetGas) = ResourceTargets(resourceFocus);

        var objectives = new List<string> { "[주 목표]" };
        string primarySummary;
        switch (mType)
        {
            case "ally_rescue_defense":
                objectives.Add($"- {allyDisplayName} 기지 방어 ({timerSec / 60}분 사수)");
                objectives.Add($"- 또는 {e1Fac.Name} 격파");
                primarySummary = $"{allyDisplayName} 방어 또는 {e1Fac.Name} 격파";
                break;
            case "timed_raid":
                // (T122: a 2:1 coalition's raid is on both main bases: every enemy computer is a raid target)
                string raided = useTwoEnemies ? $"{e1Fac.Name} · {e2Fac.Name}" : e1Fac.Name;
                objectives.Add($"- {timerSec / 60}분 안에 {raided} 본진 건물 모두 파괴");
                primarySummary = $"{timerSec / 60}분 내 {raided} 기습 파괴";
                break;
            case "survival":
                objectives.Add($"- {timerSec / 60}분 동안 아군 거점 사수");
                primarySummary = $"{timerSec / 60}분 거점 사수 ({offer.NodeName})";
                break;
            case "resource_quota":
                string want = resourceFocus switch
                {
                    "gas" => $"가스 {targetGas:N0}",
                    "both" => $"미네랄 {targetOre:N0} · 가스 {targetGas:N0}",
                    _ => $"미네랄 {targetOre:N0}"
                };
                objectives.Add($"- {want} 확보");
                primarySummary = $"{want} 확보";
                break;
            case "assassination":
                objectives.Add($"- 적 표적 [{targetBossName}] 제거");
                primarySummary = $"표적 [{targetBossName}] 제거";
                break;
            case "three_way_choice":
                objectives.Add($"- {e1Fac.Name} 또는 {e2Fac.Name} 격파");
                primarySummary = $"{e1Fac.Name} 또는 {e2Fac.Name} 선택 격파";
                break;
            case "commando":
                objectives.Add($"- 정예 부대로 {e1Fac.Name} 기지 파괴");
                primarySummary = $"특수 침투로 {e1Fac.Name} 파괴";
                break;
            default:
                objectives.Add(offer.BattleType == "interior_cleanup"
                    ? $"- {e1Fac.Name} 잔당 소탕"
                    : $"- {e1Fac.Name} 파괴");
                if (useTwoEnemies) objectives.Add($"- {e2Fac.Name} 파괴");
                else if (hasAlliedPartner) objectives.Add($"- 동맹 {allyDisplayName}과 합동 작전");
                primarySummary = useTwoEnemies ? $"{e1Fac.Name} · {e2Fac.Name} 격파" : $"{e1Fac.Name} 격파 ({offer.NodeName})";
                break;
        }
        objectives.Add("[보조 목표]");
        objectives.Add($"- {scaledHeroName} 생존");
        string optionalSummary = $"{scaledHeroName} 생존";

        // The enemy forces' rule plan is resolved once here for the briefing and again in ApplyToSpec with the same
        // seed, so the waves the characters talk about are the waves of the battle (T056).
        int forcesSeed = Random.Shared.Next();
        var forcesRules = DifficultyRules.Load(workspaceRoot);
        var forcesPlan = DifficultyRules.Resolve(forcesRules, diff.Tier, offer.MissionRole, mType, mapTiles > 0 ? mapTiles : 16384, new Random(forcesSeed));
        string? composition = hasComposition ? offer.Composition.Trim().ToLowerInvariant() : null;
        // the composition's strength (opponentMix.strength) from the middle phase on: the early phase and the first
        // mission keep the old strength, as easy as they were (lead 2026-12-24: a first-mission ffa was already two
        // enemies at a three-way junction)
        string? strength = composition != null && (missionNum <= 1 || MissionComposition.PhaseOf(world, offer.MissionRole) == MissionComposition.Phase.Early) ? "" : composition;
        if (forcesPlan != null) DifficultyRules.ApplyComposition(forcesRules, forcesPlan, strength);
        var defNode = sc.Nodes.FirstOrDefault(n => n.Id.Equals(offer.NodeId, StringComparison.OrdinalIgnoreCase));
        // T121/T122: with a composition the briefing names the enemy sides of EnemySlots (a turncoat faction too) and
        // their relation by Team; the .scx sides above are built from the same slots (e1Fac/e2Fac, enemyCoalition).
        var bE1Fac = e1Fac;
        var bE2Fac = e2Fac;
        string bE1Race = e1Race;
        string bE2Race = hasComposition && compSlots.Count < 2 ? "" : e2Race;
        bool bCoalition = enemyCoalition;
        bool bTwoSides = hasComposition ? compSlots.Count > 1 : useTwoEnemies && !e2Fac.Id.Equals(e1Fac.Id, StringComparison.OrdinalIgnoreCase);
        var briefingStory = BuildStory(sc, world, offer, defNode, pRace, pFac, bE1Fac, bTwoSides ? bE2Fac : null,
            bE1Race, mType, previousBattleSummary, forcesPlan, timerSec, supportSquad, hasAlliedPartner ? allyDisplayName : null,
            mType == "assassination" ? targetBossName : null, mType == "resource_quota" ? ((int)targetOre, (int)targetGas) : (0, 0));

        // Briefing (T039): a video conference. The server picks the meeting type and who takes part, the AI writes the
        // script, and a script that breaks the conference rules gives way to the built-in one.
        bool twoEnemySides = bTwoSides;
        var conferenceCast = ConferenceDirector.BuildCast(hasComposition ? MissionComposition.WithTraitorCast(sc, compSlots) : sc, pRace, pFac, bE1Fac, twoEnemySides ? bE2Fac : null, missionNum,
            new ConferenceDirector.Defaults(cmdrLabel, cmdrPortrait, scaledHeroName, heroPortrait),
            mType == "assassination" ? targetBossName : null, bE1Race, twoEnemySides ? bE2Race : null, CharacterTraits.Load(workspaceRoot),
            StrategicMapEngine.CampaignYearFor(sc, world, offer));
        string meetingType = ConferenceDirector.PickType(sc.Id, pRace, missionNum, mType, conferenceCast);
        if (ConferenceDirector.UsableTypes(conferenceCast).Contains(offer.DebugBriefingPattern)) meetingType = offer.DebugBriefingPattern;
        var briefingPlan = ConferenceDirector.MakePlan(meetingType, mType, conferenceCast,
            twoEnemySides ? BriefingDirector.EnemyRelation(world, bE1Fac, bE2Fac, bCoalition, hasComposition ? null : sc.EnemyAlliances) : "hostile",
            pFac.NoDiplomacy, briefingStory, PlaceNames(sc));
        if (hasComposition)
        {
            briefingPlan.Composition = offer.Composition;
            briefingPlan.MustName = compSlots.Where(x => x.IsTraitor).Select(x => x.Name).ToList();
            briefingPlan.EnemySides = compSlots.Select(x => x.Name).ToList();
        }
        var (warSummary, setback) = BriefingDirector.WarSituation(world);
        var briefingFacts = new BriefingDirector.Facts
        {
            Node = offer.NodeName,
            PlayerFaction = pFac.Name,
            Enemy1 = bE1Fac.Name,
            Enemy2 = bE2Fac.Name,
            Ally = allyDisplayName,
            Target = targetBossName,
            Minutes = timerSec / 60,
            ResourceFocus = resourceFocus,
            RecentSetback = setback,
            WarSituation = warSummary,
            Lineup = hasComposition ? MissionComposition.LineupForPrompt(sc, offer, pRace) : "",
            LineupKo = hasComposition ? MissionComposition.Sentence(offer, MissionComposition.OwnerName(sc, world, offer)) ?? "" : ""
        };

        // Generate in-game briefing dialogue (reuses AiMissionDirector with TurnOffer's narrative!)
        var aiResult = AiMissionDirector.TryGenerateCreative(workspaceRoot, settings, new AiMissionDirector.MissionPromptContext
        {
            ScenarioId = sc.Id,
            ScenarioName = sc.Name,
            MissionId = missionId,
            MissionNumber = missionNum,
            MissionLimitLabel = world.MissionLimit,
            PlayerRace = pRace,
            PlayerFactionName = pFac.Name,
            CommanderLabel = cmdrLabel,
            HeroName = scaledHeroName,
            StoryDirective = sc.RaceStorylines.TryGetValue(pRace, out var storyline) ? storyline.MissionDirective : "",
            VsDirective = storyline == null ? "" : bE1Race switch { "Terran" => storyline.VsTerranDirective, "Zerg" => storyline.VsZergDirective, _ => "" },
            HeroLevel = heroLevel,
            Enemy1Race = bE1Race,
            Enemy1FactionName = bE1Fac.Name,
            Enemy2Race = bE2Race,
            Enemy2FactionName = bE2Fac.Name,
            UseTwoEnemies = hasComposition ? bTwoSides : useTwoEnemies,
            NodeName = offer.NodeName,
            BattleType = offer.BattleType,
            BattleLabel = $"{offer.MissionTypeLabel} · {offer.ArchetypeLabel}",
            MissionArchetype = offer.MissionType,
            MissionArchetypeLabel = offer.ArchetypeLabel,
            RegionLore = defNode?.Brief ?? "",
            MissionOverview = offer.Overview,
            HistoricalYear = offer.HistoricalYear,
            HistoricalEventTitle = offer.HistoricalEventTitle,
            HistoricalEventSummary = offer.HistoricalEventSummary,
            AllianceLabel = offer.AllianceLabel,
            AlliedPartnerFactionName = allyDisplayName,
            DifficultyLabel = diff.Label,
            DifficultyTier = diff.Tier,
            PreviousBattleSummary = previousBattleSummary,
            PlaceNames = briefingPlan.PlaceNames,
            BriefingSection = ConferenceDirector.PromptSection(briefingPlan, briefingFacts, ConferenceDirector.Chronicle(world)),
            // The same mending and check as below, so a script that still fails is asked for once more (T105).
            ScriptCheck = creative => creative.ToScript(briefingPlan.MeetingType) is { } s
                ? ConferenceDirector.RepairAndCheck(s, briefingPlan, out _)
                : new List<string> { "AI 대본 없음" }
        });
        var ai = aiResult.Creative;

        // The AI's script, mended where the fix is safe (T105), when it keeps every conference rule; else the built-in
        // script of the same meeting.
        var briefingScript = ai?.ToScript(briefingPlan.MeetingType);
        var scriptFixes = new List<string>();
        var scriptProblems = briefingScript == null ? new List<string> { "AI 대본 없음" } : ConferenceDirector.RepairAndCheck(briefingScript, briefingPlan, out scriptFixes);
        if (scriptProblems.Count > 0)
        {
            if (briefingScript != null)
            {
                Console.WriteLine($"[브리핑] AI 대본을 쓰지 않고 기본 대본을 씁니다(검사 탈락): {string.Join("; ", scriptProblems.Take(4))}");
                aiResult = aiResult with { ScriptOutcome = "fallback" };
            }
            briefingScript = ConferenceDirector.Builtin(briefingPlan, briefingFacts);
        }
        else if (scriptFixes.Count > 0)
        {
            Console.WriteLine($"[브리핑] 대본 고침: {string.Join("; ", scriptFixes)}");
            aiResult = aiResult with { ScriptOutcome = "fixed" };
        }

        // A title that says where on the map something is gives way to the offer's title (T056), as a line would.
        if (ai != null && ConferenceDirector.HasPosition(ai.Title, briefingPlan.PlaceNames))
        {
            Console.WriteLine($"[브리핑] AI 제목에 위치 표현이 있어 제안 제목을 씁니다: {ai.Title}");
            ai.Title = null;
        }
        string missionTitle = !string.IsNullOrWhiteSpace(ai?.Title)
            ? ai.Title!
            : (!string.IsNullOrWhiteSpace(offer.Title) ? offer.Title : $"{sc.Name} {missionId}: {offer.NodeName} ({offer.MissionTypeLabel})");

        string effectNote = (bonusOre > 0 || extraRescue)
            ? $"\r\n활성 효과: 시작 자원 +{bonusOre}/+{bonusGas}{(extraRescue ? " · 동맹 증원 부대" : "")}"
            : "";
        string missionDesc = !string.IsNullOrWhiteSpace(ai?.Description)
            ? $"{ai.Description}\r\n유형: {offer.MissionTypeLabel} · 난이도: {diff.Label} (Tier {diff.Tier}) · 영웅: {scaledHeroName}{effectNote}"
            : $"{offer.Overview}\r\n유형: {offer.MissionTypeLabel} · 난이도: {diff.Label} (Tier {diff.Tier}) · 영웅: {scaledHeroName}{effectNote}";

        var spec = new MissionSpecBuilder.MissionSpec
        {
            MissionId = missionId,
            Title = missionTitle,
            Description = missionDesc,
            // T196: the game's map list shows the city and its brief (no type, difficulty, hero or effects); the mission's
            // own description when the scenario has no brief for it
            MapName = string.IsNullOrWhiteSpace(offer.NodeName) ? null : offer.NodeName.Trim(),
            MapDescription = string.IsNullOrWhiteSpace(defNode?.Brief) || string.IsNullOrWhiteSpace(offer.NodeName) ? null : defNode.Brief.Trim(),
            OutputFile = outputFileName,
            MissionType = mType,
            BaseMap = baseMap,
            Objectives = objectives,
            Forces = new List<MissionSpecBuilder.ForceSpec>
            {
                new() { Name = hasAlliedPartner ? $"{pFac.Name} · {allyDisplayName}" : pFac.Name, Allied = true },
                new() { Name = enemyCoalition ? $"{e1Fac.Name} · {e2Fac.Name}" : e1Fac.Name, Allied = enemyCoalition },
                new() { Name = (useTwoEnemies && !enemyCoalition) ? e2Fac.Name : "Force 3", Allied = false },
                new() { Name = "Force 4", Allied = false }
            },
            Players = players,
            Heroes = heroes,
            Briefing = new MissionSpecBuilder.BriefingSpec
            {
                OpeningPattern = briefingPlan.MeetingType,
                Script = briefingScript,
                Steps = ConferenceDirector.ToSteps(briefingScript, briefingPlan),
                RejectedFor = ai == null ? new List<string>() : scriptProblems,
                StyleNotes = ConferenceDirector.StyleNotes(briefingScript, briefingPlan)
            },
            Composition = composition,
            CompositionStrength = strength,
            TypeConfig = new MissionSpecBuilder.TypeConfigSpec
            {
                RescuePlayerSlot = supportSquad ? 3 : -1,
                AllyProtectSlot = allyProtectSlot,
                AllyProtectLabel = allyDisplayName,
                SurvivalSeconds = timerSec,
                TargetOre = targetOre,
                TargetGas = targetGas,
                ResourceFocus = mType == "resource_quota" ? resourceFocus : null,
                TargetHeroOwner = 1,
                TargetHeroUnitId = targetBossUid,
                TargetLabel = targetBossName,
                VictoryDestroyOwners = victoryOwners,
                NonFatalHeroUnitIds = new List<int> { heroUid },
                KillMilestones = new List<MissionSpecBuilder.KillMilestoneSpec>()
            }
        };

        // Enemy forces, waves and the player's start by the rule table (T052); without the table, the fixed bases above.
        EnemyForces.ApplyToSpec(spec, forcesRules, diff.Tier, offer.MissionRole, mapTiles > 0 ? mapTiles : 16384, heroUid, new Random(forcesSeed));

        return new CompiledMissionResult(spec, slotFactionIds, aiResult, primarySummary, optionalSummary, diff.Tier,
            twoEnemySides ? new[] { bE1Fac.Name, bE2Fac.Name } : new[] { bE1Fac.Name });
    }

    /// <summary>Names a briefing line may say as they are (T056): the scenario's places, regions and factions.</summary>
    public static IEnumerable<string> PlaceNames(ScenarioDefinition sc) =>
        sc.Nodes.Select(n => n.Name).Concat(sc.Factions.Select(f => f.Name)).Where(n => !string.IsNullOrWhiteSpace(n));

    /// <summary>
    /// The story material of a mission for the briefing (T056): why this place (its description and value), why now
    /// (the last battle, the race's storyline, the historical event), what each side wants, what winning or losing
    /// changes on the strategic map, and the battle's own facts (waves, timer, reinforcements, target).
    /// </summary>
    public static ConferenceDirector.Story BuildStory(ScenarioDefinition sc, CampaignWorldState world, MissionOffer offer, ScenarioNodeDef? node,
        string pRace, ScenarioFactionDef pFac, ScenarioFactionDef e1Fac, ScenarioFactionDef? e2Fac, string e1Race, string mType,
        string previousBattle, DifficultyRules.Plan? forces, uint timerSec, bool supportSquad, string? ally, string? target, (int Ore, int Gas) quota)
    {
        static string Join(params string?[] parts) => string.Join(" ", parts.Where(p => !string.IsNullOrWhiteSpace(p)).Select(p => p!.Trim().TrimEnd('.') + "."));
        string tags = node?.StrategicTags.Count > 0 ? $"Strategic value: {string.Join(", ", node.StrategicTags)}" : "";
        string whyHere = Join(node?.Brief, tags, string.IsNullOrWhiteSpace(offer.Overview) ? null : $"Operation: {offer.Overview}");

        sc.RaceStorylines.TryGetValue(pRace, out var rs);
        string vs = rs == null ? "" : e1Race switch { "Terran" => rs.VsTerranDirective, "Zerg" => rs.VsZergDirective, _ => "" };
        string history = string.IsNullOrWhiteSpace(offer.HistoricalEventTitle) ? "" : $"{offer.HistoricalEventTitle}: {offer.HistoricalEventSummary}";
        string whyNow = Join(string.IsNullOrWhiteSpace(previousBattle) ? "This is the first battle of the war" : $"Last battle: {previousBattle}",
            rs?.MissionDirective, history);

        string playerAim = Join(rs?.GoalShort, pFac.FinalGoal, vs);
        string enemyAim = Join(string.IsNullOrWhiteSpace(e1Fac.FinalGoal) && string.IsNullOrWhiteSpace(e1Fac.Doctrine) ? "" : $"{e1Fac.Name}: {Join(e1Fac.FinalGoal, e1Fac.Doctrine)}",
            e2Fac == null || (string.IsNullOrWhiteSpace(e2Fac.FinalGoal) && string.IsNullOrWhiteSpace(e2Fac.Doctrine)) ? "" : $"{e2Fac.Name}: {Join(e2Fac.FinalGoal, e2Fac.Doctrine)}");

        // What the place opens up or exposes: its neighbours on the strategic map by who holds them.
        string Owner(string id) => world.Nodes.FirstOrDefault(n => n.Id.Equals(id, StringComparison.OrdinalIgnoreCase))?.Owner ?? "";
        string NameOf(string id) => sc.Nodes.FirstOrDefault(n => n.Id.Equals(id, StringComparison.OrdinalIgnoreCase))?.Name ?? id;
        var neighbours = sc.Routes.Where(r => r.Count == 2 && r.Any(id => id.Equals(offer.NodeId, StringComparison.OrdinalIgnoreCase)))
            .Select(r => r.First(id => !id.Equals(offer.NodeId, StringComparison.OrdinalIgnoreCase))).Distinct().ToList();
        var ours = neighbours.Where(id => Owner(id).Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)).Select(NameOf).Take(3).ToList();
        var theirs = neighbours.Where(id => !Owner(id).Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase)).Select(NameOf).Take(3).ToList();
        int held = world.Nodes.Count(n => n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
        string ifWin = Join($"{pFac.Name} takes {offer.NodeName} ({held + 1} of {world.Nodes.Count} regions held)",
            theirs.Count > 0 ? $"the way opens to {string.Join(", ", theirs)}" : "", rs?.GoalShort is { Length: > 0 } g ? $"a step toward: {g}" : "");
        string ifLose = Join($"{e1Fac.Name} keeps {offer.NodeName}",
            ours.Count > 0 ? $"{string.Join(", ", ours)} of {pFac.Name} lie open to the enemy" : "",
            mType is "survival" or "ally_rescue_defense" ? "the defenders are lost" : "");

        var facts = new List<string>();
        if (forces?.Waves is { Enabled: true } w)
        {
            string aim = w.Target switch { "ally" => "the allied base", "objective" => "the objective", _ => "the player's base" };
            facts.Add($"Enemy attack waves come about {Math.Max(1, w.FirstAtSec / 60)} min after the start and every {Math.Max(1, w.IntervalSec / 60)} min after, from {w.Directions} direction(s), aimed at {aim}");
            if (w.FinalSurge > 1.0) facts.Add("the last wave is the heaviest");
        }
        if (timerSec > 0) facts.Add(mType == "timed_raid" ? $"only {timerSec / 60} minutes to finish" : $"hold for {timerSec / 60} minutes");
        if (supportSquad) facts.Add("a small allied support squad arrives during the battle");
        if (!string.IsNullOrWhiteSpace(ally)) facts.Add($"{ally} fights on the player's side");
        if (!string.IsNullOrWhiteSpace(target)) facts.Add($"the enemy commander {target} leads them in person");
        if (quota.Ore > 0) facts.Add(quota.Gas > 0 ? $"gather {quota.Ore} minerals and {quota.Gas} gas" : $"gather {quota.Ore} minerals");

        return new ConferenceDirector.Story
        {
            WhyHere = whyHere,
            WhyNow = whyNow,
            PlayerAim = playerAim,
            EnemyAim = enemyAim,
            IfWin = ifWin,
            IfLose = ifLose,
            BattleFacts = Join(facts.ToArray())
        };
    }

    /// <summary>
    /// Infers which rival faction the player focused on during a three_way_choice mission
    /// by matching ReplayAnalyzer's SectorCombatActivity quadrants against enemy slots' AssignedCorners.
    /// </summary>
    public static string? DetectThreeWayTargetFromReplay(CurrentMissionRuntime? cm, ReplayAnalyzer.ReplayReport? rep)
    {
        if (cm == null || rep == null || rep.SectorCombatActivity.Count == 0) return null;
        if (!cm.MissionType.Equals("three_way_choice", StringComparison.OrdinalIgnoreCase)) return null;

        string? bestFactionId = null;
        int bestScore = -1;
        foreach (var kv in cm.SlotFactionIds)
        {
            if (kv.Key == 0) continue; // skip player
            if (!cm.AssignedCorners.TryGetValue(kv.Key, out var corner)) continue;
            var matched = rep.SectorCombatActivity.FirstOrDefault(s =>
                s.Sector.Contains($"({corner})", StringComparison.OrdinalIgnoreCase));
            int score = matched != null ? (matched.AttackOrTargetOrders * 2 + matched.RightClicksOrOrders) : 0;
            if (score > bestScore)
            {
                bestScore = score;
                bestFactionId = kv.Value;
            }
        }
        return bestScore > 0 ? bestFactionId : null;
    }

    /// <summary>StarCraft's eight player colors (red, blue, teal, purple, orange, brown, white, yellow) as RGB.</summary>
    private static readonly (int R, int G, int B)[] GameColors =
        { (244, 4, 4), (12, 72, 204), (44, 180, 148), (136, 64, 156), (248, 140, 20), (112, 48, 20), (204, 224, 208), (252, 252, 56) };

    /// <summary>
    /// An enemy slot's in-game color (T122): a turncoat faction's the one nearest its scenario color (#rrggbb), a
    /// map faction the slot's old color; either way not one already taken (then the nearest free one).
    /// </summary>
    public static int SlotColor(ScenarioFactionDef fac, bool byFactionColor, int fallback, ISet<int> taken)
    {
        (int R, int G, int B)? want = null;
        string hex = (fac.Color ?? "").Trim().TrimStart('#');
        if (byFactionColor && hex.Length == 6 && int.TryParse(hex, System.Globalization.NumberStyles.HexNumber, null, out int rgb))
            want = ((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255);
        if (want == null && !taken.Contains(fallback)) return fallback;
        var w = want ?? GameColors[Math.Clamp(fallback, 0, 7)];
        return Enumerable.Range(0, 8).Where(c => !taken.Contains(c))
            .OrderBy(c => Math.Pow(GameColors[c].R - w.R, 2) + Math.Pow(GameColors[c].G - w.G, 2) + Math.Pow(GameColors[c].B - w.B, 2))
            .ThenBy(c => c).DefaultIfEmpty(fallback).First();
    }

    private static (ushort BossUid, int WeaponId, uint Hp, byte Armor, ushort Damage) GetEnemyBossDefaults(string race, int tier) => race switch
    {
        // All strictly distinct from player hero UnitIds (20, 53, 78) so UNIx edits never collide!
        "Terran" => (10, 34, (uint)(450 + tier * 120), (byte)(2 + tier), (ushort)(26 + tier * 6)), // Ghost hero
        "Protoss" => (77, 65, (uint)(520 + tier * 140), (byte)(3 + tier), (ushort)(32 + tier * 6)), // Zealot hero
        _ => (48, 54, (uint)(680 + tier * 160), (byte)(3 + tier), (ushort)(36 + tier * 7))          // Ultralisk hero
    };

    /// <summary>A race name as the game writes it: Terran, Protoss, else Zerg (also the server's, for old saves and requests).</summary>
    internal static string NormalizeRace(string raw) => raw.Trim().ToLowerInvariant() switch
    {
        "terran" => "Terran",
        "protoss" => "Protoss",
        _ => "Zerg"
    };

    private static string GetAiScript(string race) => race switch
    {
        "Terran" => "TMCx",
        "Protoss" => "PMCx",
        _ => "ZMCx"
    };

    private static List<MissionSpecBuilder.UnitGroupSpec> BuildCommandoSquad(string race, ushort heroUid)
    {
        var list = race switch
        {
            "Terran" => new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 0, Count = 10, Dx = 64, Dy = 64, SpacingX = 28, SpacingY = 28, PerRow = 5 }, // Marines
                new() { UnitId = 34, Count = 4, Dx = 64, Dy = 128, SpacingX = 28, PerRow = 4 },               // Medics
                new() { UnitId = 5, Count = 3, Dx = 64, Dy = 176, SpacingX = 48, PerRow = 3 },                // Siege Tanks
                new() { UnitId = 32, Count = 4, Dx = 192, Dy = 128, SpacingX = 28, PerRow = 2 }               // Firebats
            },
            "Protoss" => new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 65, Count = 8, Dx = 64, Dy = 64, SpacingX = 32, SpacingY = 32, PerRow = 4 }, // Zealots
                new() { UnitId = 66, Count = 6, Dx = 64, Dy = 144, SpacingX = 36, SpacingY = 36, PerRow = 3 },// Dragoons
                new() { UnitId = 67, Count = 2, Dx = 192, Dy = 144, SpacingX = 36, PerRow = 2 },              // High Templars
                new() { UnitId = 84, Count = 2, Dx = 160, Dy = 96, SpacingX = 36, PerRow = 2 }                // Observers
            },
            _ => new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 38, Count = 12, Dx = 64, Dy = 64, SpacingX = 32, SpacingY = 32, PerRow = 4 },// Hydralisks
                new() { UnitId = 37, Count = 12, Dx = 192, Dy = 64, SpacingX = 24, SpacingY = 24, PerRow = 4 },// Zerglings
                new() { UnitId = 103, Count = 3, Dx = 96, Dy = 176, SpacingX = 48, PerRow = 3 },              // Lurkers
                new() { UnitId = 42, Count = 2, Dx = 64, Dy = 176, SpacingX = 48, PerRow = 2 }                // Overlords
            }
        };
        if (heroUid > 0)
            list.Add(new MissionSpecBuilder.UnitGroupSpec { UnitId = heroUid, Count = 1, Dx = 0, Dy = 0 });
        return list;
    }

    public static List<MissionSpecBuilder.UnitGroupSpec> BuildBaseUnits(string race, bool isPlayer, ushort heroUid, int missionNum)
    {
        if (race == "Terran")
        {
            if (missionNum <= 1)
            {
                var m1 = new List<MissionSpecBuilder.UnitGroupSpec>
                {
                    new() { UnitId = 106, Count = 1, Dx = 0, Dy = 0 },
                    new() { UnitId = 111, Count = 1, Dx = 192, Dy = 32 },
                    new() { UnitId = 109, Count = 2, Dx = 160, Dy = 96, SpacingX = 96, PerRow = 2 },
                    new() { UnitId = 7, Count = isPlayer ? 6 : 5, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 },
                    new() { UnitId = 0, Count = 4, Dx = 240, Dy = 208, SpacingX = 28, SpacingY = 28, PerRow = 2 },
                    new() { UnitId = 34, Count = isPlayer ? 1 : 0, Dx = 208, Dy = 224 }
                };
                if (isPlayer && heroUid > 0) m1.Add(new() { UnitId = heroUid, Count = 1, Dx = 160, Dy = 208 });
                return m1;
            }
            if (missionNum == 2)
            {
                var m2 = new List<MissionSpecBuilder.UnitGroupSpec>
                {
                    new() { UnitId = 106, Count = 1, Dx = 0, Dy = 0 },
                    new() { UnitId = 111, Count = 1, Dx = 192, Dy = 32 },
                    new() { UnitId = 109, Count = 3, Dx = 144, Dy = 96, SpacingX = 96, PerRow = 3 },
                    new() { UnitId = 125, Count = 1, Dx = 272, Dy = 176 },
                    new() { UnitId = 7, Count = isPlayer ? 7 : 6, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 },
                    new() { UnitId = 0, Count = isPlayer ? 5 : 6, Dx = 240, Dy = 224, SpacingX = 28, SpacingY = 28, PerRow = 3 },
                    new() { UnitId = 34, Count = 1, Dx = 208, Dy = 240 }
                };
                if (isPlayer && heroUid > 0) m2.Add(new() { UnitId = heroUid, Count = 1, Dx = 160, Dy = 224 });
                return m2;
            }
            var list = new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 106, Count = 1, Dx = 0, Dy = 0 },
                new() { UnitId = 111, Count = 1, Dx = 192, Dy = 32 },
                new() { UnitId = 109, Count = 3, Dx = 144, Dy = 96, SpacingX = 96, PerRow = 3 },
                new() { UnitId = 113, Count = 1, Dx = 176, Dy = 160 },
                new() { UnitId = 125, Count = 1, Dx = 288, Dy = 176 },
                new() { UnitId = 7, Count = isPlayer ? 8 : 6, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 },
                new() { UnitId = 0, Count = isPlayer ? 6 : 5 + missionNum, Dx = 256, Dy = 224, SpacingX = 28, SpacingY = 28, PerRow = 3 },
                new() { UnitId = 34, Count = isPlayer ? 2 : 1, Dx = 208, Dy = 240, SpacingX = 28, PerRow = 2 },
                new() { UnitId = 5, Count = 1, Dx = 240, Dy = 272 },
                new() { UnitId = 2, Count = 1, Dx = 304, Dy = 256 }
            };
            if (isPlayer && heroUid > 0) list.Add(new() { UnitId = heroUid, Count = 1, Dx = 160, Dy = 224 });
            return list;
        }
        if (race == "Protoss")
        {
            if (missionNum <= 1)
            {
                var m1 = new List<MissionSpecBuilder.UnitGroupSpec>
                {
                    new() { UnitId = 154, Count = 1, Dx = 0, Dy = 0 },
                    new() { UnitId = 156, Count = 2, Dx = 144, Dy = 32, SpacingX = 80, PerRow = 2 },
                    new() { UnitId = 160, Count = 1, Dx = 224, Dy = 96 },
                    new() { UnitId = 64, Count = isPlayer ? 6 : 5, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 },
                    new() { UnitId = 65, Count = 3, Dx = 240, Dy = 224, SpacingX = 28, SpacingY = 28, PerRow = 3 }
                };
                if (isPlayer && heroUid > 0) m1.Add(new() { UnitId = heroUid, Count = 1, Dx = 160, Dy = 208 });
                return m1;
            }
            if (missionNum == 2)
            {
                var m2 = new List<MissionSpecBuilder.UnitGroupSpec>
                {
                    new() { UnitId = 154, Count = 1, Dx = 0, Dy = 0 },
                    new() { UnitId = 156, Count = 3, Dx = 144, Dy = 32, SpacingX = 80, PerRow = 3 },
                    new() { UnitId = 160, Count = 1, Dx = 224, Dy = 96 },
                    new() { UnitId = 164, Count = 1, Dx = 224, Dy = 176 },
                    new() { UnitId = 64, Count = isPlayer ? 7 : 6, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 },
                    new() { UnitId = 65, Count = 4, Dx = 240, Dy = 240, SpacingX = 28, SpacingY = 28, PerRow = 2 },
                    new() { UnitId = 66, Count = 1, Dx = 288, Dy = 272 }
                };
                if (isPlayer && heroUid > 0) m2.Add(new() { UnitId = heroUid, Count = 1, Dx = 160, Dy = 224 });
                return m2;
            }
            var list = new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 154, Count = 1, Dx = 0, Dy = 0 },
                new() { UnitId = 156, Count = 4, Dx = 144, Dy = 32, SpacingX = 64, PerRow = 2 },
                new() { UnitId = 160, Count = 1, Dx = 240, Dy = 32 },
                new() { UnitId = 164, Count = 1, Dx = 240, Dy = 128 },
                new() { UnitId = 162, Count = 2, Dx = 176, Dy = 208, SpacingX = 80, PerRow = 2 },
                new() { UnitId = 64, Count = isPlayer ? 8 : 6, Dx = 48, Dy = 48, SpacingX = 32, SpacingY = 32, PerRow = 3 },
                new() { UnitId = 65, Count = isPlayer ? 6 : 4 + missionNum, Dx = 240, Dy = 256, SpacingX = 28, SpacingY = 28, PerRow = 3 },
                new() { UnitId = 66, Count = isPlayer ? 3 : 1, Dx = 288, Dy = 288, SpacingX = 32, PerRow = 3 },
                new() { UnitId = 84, Count = 1, Dx = 192, Dy = 288 }
            };
            if (isPlayer && heroUid > 0) list.Add(new() { UnitId = heroUid, Count = 1, Dx = 160, Dy = 224 });
            return list;
        }
        // Zerg
        if (missionNum <= 1)
        {
            var m1 = new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 131, Count = 1, Dx = 0, Dy = 0 },
                new() { UnitId = 142, Count = 1, Dx = 192, Dy = 48 },
                new() { UnitId = 41, Count = isPlayer ? 6 : 5, Dx = 48, Dy = 64, SpacingX = 32, SpacingY = 32, PerRow = 2 },
                new() { UnitId = 42, Count = 3, Dx = 96, Dy = 96, SpacingX = 56, PerRow = 3 },
                new() { UnitId = 37, Count = 4, Dx = 208, Dy = 192, SpacingX = 24, SpacingY = 24, PerRow = 2 }
            };
            if (isPlayer && heroUid > 0) m1.Add(new() { UnitId = heroUid, Count = 1, Dx = 128, Dy = 192 });
            return m1;
        }
        if (missionNum == 2)
        {
            var m2 = new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 132, Count = 1, Dx = 0, Dy = 0 },
                new() { UnitId = 142, Count = 1, Dx = 192, Dy = 48 },
                new() { UnitId = 135, Count = 1, Dx = 192, Dy = 128 },
                new() { UnitId = 41, Count = isPlayer ? 7 : 6, Dx = 48, Dy = 64, SpacingX = 32, SpacingY = 32, PerRow = 2 },
                new() { UnitId = 42, Count = 4, Dx = 96, Dy = 96, SpacingX = 48, PerRow = 2 },
                new() { UnitId = 38, Count = isPlayer ? 4 : 5, Dx = 224, Dy = 224, SpacingX = 32, SpacingY = 32, PerRow = 2 }
            };
            if (isPlayer && heroUid > 0) m2.Add(new() { UnitId = heroUid, Count = 1, Dx = 128, Dy = 192 });
            return m2;
        }
        var zlist = new List<MissionSpecBuilder.UnitGroupSpec>
        {
            new() { UnitId = 133, Count = 1, Dx = 0, Dy = 0 },
            new() { UnitId = 142, Count = 1, Dx = 192, Dy = 48 },
            new() { UnitId = 135, Count = 1, Dx = 192, Dy = 128 },
            new() { UnitId = 138, Count = 1, Dx = 192, Dy = 208 },
            new() { UnitId = 140, Count = 1, Dx = 304, Dy = 128 },
            new() { UnitId = 146, Count = 2, Dx = 288, Dy = 32, SpacingX = 0, SpacingY = 80, PerRow = 1 },
            new() { UnitId = 41, Count = isPlayer ? 8 : 6, Dx = 48, Dy = 64, SpacingX = 32, SpacingY = 32, PerRow = 2 },
            new() { UnitId = 42, Count = 4, Dx = 96, Dy = 96, SpacingX = 48, PerRow = 2 },
            new() { UnitId = 103, Count = 2, Dx = 96, Dy = 240, SpacingX = 64, PerRow = 2 },
            new() { UnitId = 38, Count = isPlayer ? 6 : 4 + missionNum, Dx = 224, Dy = 224, SpacingX = 32, SpacingY = 32, PerRow = 3 }
        };
        if (isPlayer && heroUid > 0) zlist.Add(new() { UnitId = heroUid, Count = 1, Dx = 128, Dy = 192 });
        return zlist;
    }

    public static List<MissionSpecBuilder.UnitGroupSpec> BuildRescueUnits(string race, bool extraBonusSquad = false)
    {
        int bonus = extraBonusSquad ? 2 : 0;
        return race switch
        {
            "Terran" => new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 7, Count = 1, Dx = 96, Dy = 32 },
                new() { UnitId = 0, Count = 3 + bonus, Dx = 64, Dy = 96, SpacingX = 28, PerRow = 3 },
                new() { UnitId = 34, Count = 1 + (extraBonusSquad ? 1 : 0), Dx = 128, Dy = 96 },
                new() { UnitId = 5, Count = 1 + (extraBonusSquad ? 1 : 0), Dx = 96, Dy = 128 }
            },
            "Protoss" => new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 64, Count = 1, Dx = 96, Dy = 32 },
                new() { UnitId = 65, Count = 2 + bonus, Dx = 64, Dy = 96, SpacingX = 28, PerRow = 2 },
                new() { UnitId = 66, Count = 2 + (extraBonusSquad ? 1 : 0), Dx = 128, Dy = 96, SpacingX = 32, PerRow = 2 }
            },
            _ => new List<MissionSpecBuilder.UnitGroupSpec>
            {
                new() { UnitId = 41, Count = 1, Dx = 96, Dy = 32 },
                new() { UnitId = 103, Count = 1 + (extraBonusSquad ? 1 : 0), Dx = 128, Dy = 96 },
                new() { UnitId = 38, Count = 2 + bonus, Dx = 64, Dy = 96, SpacingX = 32, PerRow = 2 },
                new() { UnitId = 42, Count = 1, Dx = 80, Dy = 128 }
            }
        };
    }
}
