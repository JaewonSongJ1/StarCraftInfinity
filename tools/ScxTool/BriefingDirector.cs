using System.Text;

namespace ScxTool;

/// <summary>
/// Mission briefings (T033): who speaks, in which pattern, and what the built-in lines say for each mission type.
/// The server picks one of several patterns per mission (HQ and hero, intelligence report, enemy taunt, intercepted
/// enemy talk, three factions talking across each other). The AI writes the lines for that pattern; when it fails,
/// the lines below are used. Either way the lines fit the mission type (a survival briefing never orders an assault).
/// </summary>
public static class BriefingDirector
{
    public const int MinLines = 3, MaxLines = 6;
    /// <summary>Korean line length the briefing box shows without overflowing (speaker name not counted).</summary>
    public const int MaxLineChars = 95;

    // Briefing portrait slots: 0 HQ, 1 hero, 2 first enemy, 3 second enemy.
    public const uint SlotHq = 0, SlotHero = 1, SlotEnemy1 = 2, SlotEnemy2 = 3;

    public static readonly string[] Patterns = { "hq_hero", "intel_order", "enemy_taunt", "intercepted", "three_way" };

    // Each pattern: the speaker and the part of the story of each line.
    private static readonly Dictionary<string, (string Speaker, string Role)[]> Shapes = new()
    {
        ["hq_hero"] = new[] { ("hq", "situation"), ("hero", "resolve"), ("hq", "order") },
        ["intel_order"] = new[] { ("hq", "situation"), ("hq", "intel"), ("hero", "resolve"), ("hq", "order") },
        ["enemy_taunt"] = new[] { ("enemy1", "taunt"), ("hero", "retort"), ("enemy1", "taunt2"), ("hq", "order") },
        ["intercepted"] = new[] { ("hq", "intercept"), ("enemy1", "internal"), ("enemy1", "internal2"), ("hero", "resolve"), ("hq", "order") },
        ["three_way"] = new[] { ("hq", "situation"), ("enemy1", "e1_to_e2"), ("enemy2", "e2_reply"), ("enemy1", "e1_turn"), ("hero", "retort"), ("hq", "order") },
    };

    public sealed record Speaker(string Key, string Name, string Race, ushort Portrait, uint Slot);

    public sealed class Plan
    {
        public string Pattern { get; init; } = "hq_hero";
        public string MissionType { get; init; } = "annihilation";
        public List<(string Speaker, string Role)> Lines { get; init; } = new();
        public Dictionary<string, Speaker> Cast { get; init; } = new();
        /// <summary>"allied" or "hostile": how the two enemy factions stand toward each other (three_way pattern).</summary>
        public string EnemyRelation { get; init; } = "hostile";
        public bool PlayerNoDiplomacy { get; init; }
    }

    /// <summary>What the built-in lines and the AI prompt fill in.</summary>
    public sealed class Facts
    {
        public string Node { get; init; } = "";
        public string PlayerFaction { get; init; } = "";
        public string Enemy1 { get; init; } = "";
        public string Enemy2 { get; init; } = "";
        public string Ally { get; init; } = "";
        public string Target { get; init; } = "";
        public uint Minutes { get; init; }
        public string ResourceFocus { get; init; } = "";   // minerals | gas | both
        public bool RecentSetback { get; init; }
        public string WarSituation { get; init; } = "";    // for the AI prompt
    }

    public static ushort EnemyPortrait(string race) => race switch
    {
        "Terran" => 1,     // Ghost
        "Protoss" => 61,   // Dark Templar
        _ => 45            // Queen
    };

    /// <summary>The faction's leader from scenario.json ("여왕 비라쉬 / 추적자 크라크" names two; missions take turns).</summary>
    public static string LeaderName(ScenarioFactionDef fac, int missionNum)
    {
        var names = (fac.Leader ?? "").Split('/', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        return names.Length > 0 ? names[Math.Abs(missionNum) % names.Length] : $"{fac.Name} 지휘관";
    }

    /// <summary>
    /// Picks the pattern: missions take turns through the patterns this mission can use (three_way needs two enemy
    /// factions in the mission), starting from a place fixed by the scenario and race, so each campaign varies.
    /// </summary>
    public static string PickPattern(string scenarioId, string race, int missionNum, bool twoEnemies)
    {
        var usable = Patterns.Where(p => twoEnemies || p != "three_way").ToArray();
        int seed = 0;
        foreach (char c in $"{scenarioId}|{race}") seed = unchecked(seed * 31 + c);
        return usable[(int)((uint)(seed + missionNum) % (uint)usable.Length)];
    }

    public static Plan MakePlan(string pattern, string missionType, Dictionary<string, Speaker> cast, string enemyRelation, bool playerNoDiplomacy)
    {
        if (!Shapes.ContainsKey(pattern) || (pattern == "three_way" && !cast.ContainsKey("enemy2"))) pattern = "hq_hero";
        return new Plan
        {
            Pattern = pattern,
            MissionType = missionType,
            Lines = Shapes[pattern].ToList(),
            Cast = cast,
            EnemyRelation = enemyRelation,
            PlayerNoDiplomacy = playerNoDiplomacy
        };
    }

    /// <summary>
    /// "allied" when the two enemies fight together this mission or are friendly; "hostile" otherwise. A faction that
    /// never negotiates (NoDiplomacy) is always hostile to the others.
    /// </summary>
    public static string EnemyRelation(CampaignWorldState world, ScenarioFactionDef e1, ScenarioFactionDef e2, bool coalition)
    {
        if (coalition) return "allied";
        if (e1.NoDiplomacy || e2.NoDiplomacy) return "hostile";
        var (a, b) = StrategicMapEngine.NormalizePair(e1.Id, e2.Id);
        var rel = world.Diplomacy.FirstOrDefault(r => r.FactionA.Equals(a, StringComparison.OrdinalIgnoreCase) && r.FactionB.Equals(b, StringComparison.OrdinalIgnoreCase));
        return rel != null && (rel.Status is "Allied" or "Friendly") ? "allied" : "hostile";
    }

    /// <summary>The last missions and the ground the player holds, for a briefing that fits the war so far.</summary>
    public static (string Summary, bool Setback) WarSituation(CampaignWorldState world)
    {
        var recent = world.History.TakeLast(3).ToList();
        int held = world.Nodes.Count(n => n.Owner.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase));
        int lost = world.Nodes.Count(n => !string.IsNullOrWhiteSpace(n.LossReason));
        bool lastLost = recent.Count > 0 && !recent[^1].Outcome.StartsWith("승리", StringComparison.Ordinal);
        var sb = new StringBuilder();
        sb.Append($"Player holds {held} of {world.Nodes.Count} sectors");
        if (lost > 0) sb.Append($", {lost} sectors were lost to the enemy");
        if (recent.Count > 0)
            sb.Append("; recent battles: " + string.Join(", ", recent.Select(h => $"{h.NodeName} ({h.MissionType}, {h.Outcome})")));
        return (sb.ToString(), lastLost || lost > 0);
    }

    // ------------------------------------------------------------------
    // AI prompt
    // ------------------------------------------------------------------

    /// <summary>What the mission is won by and what its briefing must and must not say, for the AI.</summary>
    public static string TypeInstruction(string missionType, Facts f) => missionType switch
    {
        "survival" =>
            $"Mission type: SURVIVAL. Victory = hold out for {f.Minutes} minutes until reinforcements arrive. Build dread: the player's base at {f.Node} is surrounded and cut off, supply lines are severed, reinforcements are delayed, waves of {f.Enemy1} are coming. The core order is \"hold for {f.Minutes} minutes\". NEVER order the player to annihilate, wipe out, crush or destroy the enemy or its base.",
        "resource_quota" =>
            $"Mission type: RESOURCE QUOTA. Victory = gather {ResourceGoalEn(f.ResourceFocus)}. Explain WHY the faction needs {ResourceNeedEn(f.ResourceFocus)} now, based on the war so far ({f.WarSituation}). {ResourceReasonHintEn(f.ResourceFocus)} The enemy {f.Enemy1} will raid the harvesters. NEVER order the player to annihilate or destroy the enemy base; the goal is the resources.",
        "ally_rescue_defense" =>
            $"Mission type: ALLY RESCUE. Victory = keep the allied base of {f.Ally} standing for {f.Minutes} minutes while {f.Enemy1} besieges it. Urgency: the ally is about to fall. NEVER order the player to annihilate the enemy; the goal is to protect the ally.",
        "timed_raid" =>
            $"Mission type: TIMED RAID. Victory = destroy every building of the {f.Enemy1} main base within {f.Minutes} minutes, before enemy reinforcements arrive. The base is in sight when the mission starts, so the player knows where it is (never say a direction or clock position). Stress speed and the ticking clock.",
        "assassination" =>
            $"Mission type: ASSASSINATION. Victory = kill the enemy commander {f.Target}. The briefing is about finding and killing that one target, not wiping out every base. {f.Target} may speak as the enemy.",
        "three_way_choice" =>
            $"Mission type: THREE-WAY BATTLE. {f.Enemy1} and {f.Enemy2} are fighting each other at {f.Node}; victory = destroy one of the two. The player exploits their clash.",
        "commando" =>
            $"Mission type: COMMANDO. A small elite squad with no base and no reinforcements strikes deep into {f.Enemy1} territory. Stress stealth and every unit counting.",
        _ =>
            $"Mission type: ANNIHILATION. Victory = destroy every {f.Enemy1} building at {f.Node}. A head-on assault."
    };

    private static string ResourceGoalEn(string focus) => focus switch
    {
        "gas" => "5,000 vespene gas",
        "both" => "10,000 minerals AND 5,000 vespene gas",
        _ => "10,000 minerals"
    };

    private static string ResourceNeedEn(string focus) => focus switch
    {
        "gas" => "vespene gas",
        "both" => "both minerals and vespene gas",
        _ => "minerals"
    };

    private static string ResourceReasonHintEn(string focus) => focus switch
    {
        "gas" => "Reasons gas runs short: advanced units, research, psionic or biological upgrades stalled.",
        "both" => "Both are vital: minerals to rebuild the army and defenses, gas for technology and advanced units.",
        _ => "Reasons minerals are needed: rebuilding lost troops and defenses, expanding the front, more production."
    };

    private static readonly Dictionary<string, string> RoleHints = new()
    {
        ["situation"] = "the situation report",
        ["intel"] = "an intelligence detail about the enemy or the stakes",
        ["order"] = "the short launch order stating the victory condition",
        ["resolve"] = "the hero's resolve",
        ["retort"] = "the hero answers the enemy defiantly",
        ["taunt"] = "the enemy leader taunts the player directly over an open channel",
        ["taunt2"] = "the enemy leader taunts again, about the mission's goal",
        ["intercept"] = "HQ reports it intercepted enemy communications",
        ["internal"] = "intercepted: the enemy leader gives orders to its own troops (not to the player)",
        ["internal2"] = "intercepted: more of the enemy's own orders, revealing its plan",
        ["e1_to_e2"] = "the first enemy leader speaks to the second enemy faction",
        ["e2_reply"] = "the second enemy leader answers the first",
        ["e1_turn"] = "the first enemy leader turns to threaten the player",
    };

    /// <summary>The prompt part that fixes the pattern: who says each line and what about.</summary>
    public static string PromptSection(Plan plan, Facts f)
    {
        var sb = new StringBuilder();
        sb.AppendLine(TypeInstruction(plan.MissionType, f));
        sb.AppendLine($"Briefing pattern: {plan.Pattern}. Write EXACTLY {plan.Lines.Count} briefing lines, in this order:");
        for (int i = 0; i < plan.Lines.Count; i++)
        {
            var (spk, role) = plan.Lines[i];
            var s = plan.Cast[spk];
            sb.AppendLine($"  {i + 1}. speaker \"{spk}\" = {s.Name} ({SideLabel(spk)}, {s.Race}): {RoleHints[role]}");
        }
        if (plan.Pattern == "three_way")
        {
            sb.AppendLine(plan.EnemyRelation == "allied"
                ? $"{f.Enemy1} and {f.Enemy2} are allied in this battle: their exchange is between partners (plans, demands, distrust), both against {f.PlayerFaction}."
                : $"{f.Enemy1} and {f.Enemy2} are hostile to each other: their exchange is a threat or a quarrel, and both still threaten {f.PlayerFaction}.");
        }
        if (plan.PlayerNoDiplomacy)
            sb.AppendLine($"{f.PlayerFaction} never negotiates: no offers of truce, deals or alliances in any line.");
        sb.AppendLine("Enemy speakers talk in their own voice and never reveal where any base is.");
        return sb.ToString();
    }

    private static string SideLabel(string key) => key switch
    {
        "hq" => "player's HQ",
        "hero" => "player's hero",
        "enemy1" => "enemy leader",
        _ => "second enemy leader"
    };

    // ------------------------------------------------------------------
    // Built-in lines
    // ------------------------------------------------------------------

    // {node} {pf} {e1} {e2} {e1l} {e2l} {ally} {target} {min} {res} {need}; "{x:이/가}" adds the right particle.
    private static readonly Dictionary<string, Dictionary<string, string>> KoLines = new()
    {
        ["annihilation"] = new()
        {
            ["situation"] = "{node}의 {e1} 기지가 우리 전선을 가로막고 있습니다.",
            ["intel"] = "적은 기지를 단단히 굳혔습니다. 정면 돌파 말고는 길이 없습니다.",
            ["order"] = "{node}의 적 건물을 모두 무너뜨리십시오. 작전을 개시합니다.",
            ["resolve"] = "{e1:의} 방어선을 정면으로 돌파한다!",
            ["retort"] = "큰소리는 거기까지다. 너희 기지는 하나도 남기지 않겠다.",
            ["taunt"] = "{node}에 발을 들이면 살아서 돌아가지 못한다.",
            ["taunt2"] = "우리 방어선은 한 번도 뚫린 적이 없다. 와 봐라.",
            ["internal"] = "방어선을 굳혀라. {pf:이/가} 정면으로 밀고 온다.",
            ["internal2"] = "모든 병력을 기지 앞에 세워라. 한 발짝도 내주지 마라.",
            ["e1_turn"] = "{pf}, 이 땅에서 너희를 몰아내 주마.",
        },
        ["survival"] = new()
        {
            ["situation"] = "{node} 기지가 {e1}에게 포위되었습니다. 원군은 {min}분 뒤에야 도착합니다.",
            ["intel"] = "보급로가 끊겼고 적은 파상공세를 준비하고 있습니다. 물러설 곳이 없습니다.",
            ["order"] = "{min}분 동안 기지를 지켜 내십시오. 원군이 올 때까지 버텨야 합니다.",
            ["resolve"] = "고립됐어도 무너지지 않는다. {min}분, 이 자리에서 버텨 낸다!",
            ["retort"] = "포위했다고 끝난 줄 아나? 원군이 올 때까지 한 걸음도 물러서지 않는다.",
            ["taunt"] = "{node}에 갇힌 자들은 들어라. 너희는 고립되었다. 원군은 오지 않는다.",
            ["taunt2"] = "{min}분? 그 전에 너희 방어선은 무너진다.",
            ["internal"] = "포위망을 좁혀라. {pf:의} 보급로는 이미 끊었다.",
            ["internal2"] = "쉬지 말고 몰아쳐라. 놈들의 원군이 오기 전에 끝내야 한다.",
            ["e1_turn"] = "{pf}, 이 포위망에서 빠져나갈 길은 없다.",
        },
        ["resource_quota"] = new()
        {
            ["situation"] = "{need}",
            ["intel"] = "{node}에 쓸 만한 자원 지대가 남아 있습니다. {e1:도} 노리고 있습니다.",
            ["order"] = "목표는 {res}입니다. 적의 방해를 막아 내며 자원을 모으십시오.",
            ["resolve"] = "자원만 있으면 전선은 다시 세울 수 있다. 채취 기지를 지켜 내겠다.",
            ["retort"] = "자원은 우리가 가져간다. 너희 방해 따위로는 막을 수 없다.",
            ["taunt"] = "{node}의 자원은 우리 것이다. 한 줌도 가져가지 못할 것이다.",
            ["taunt2"] = "채취하는 일꾼부터 끊어 주마. 굶주린 군대는 오래 버티지 못한다.",
            ["internal"] = "{pf:의} 채취 기지를 노려라. 놈들은 자원이 바닥났다.",
            ["internal2"] = "일꾼부터 끊어라. 자원이 끊기면 놈들도 끝이다.",
            ["e1_turn"] = "{pf}, 자원 없는 군대는 껍데기일 뿐이다.",
        },
        ["ally_rescue_defense"] = new()
        {
            ["situation"] = "{ally:이/가} {node}에서 {e1}에게 포위되었습니다. 오래 버티지 못합니다.",
            ["intel"] = "{ally} 기지가 무너지면 이 전선 전체가 흔들립니다.",
            ["order"] = "{min}분 동안 {ally} 기지를 지켜 내십시오. 동맹을 잃어서는 안 됩니다.",
            ["resolve"] = "{ally:을/를} 이대로 두지 않겠다. 포위망을 뚫고 들어간다!",
            ["retort"] = "동맹을 버리는 일은 없다. 너희 포위망부터 끊어 주마.",
            ["taunt"] = "{ally} 기지는 곧 무너진다. 구하러 오면 너희도 같은 꼴이 된다.",
            ["taunt2"] = "늦었다. 포위는 이미 끝났다.",
            ["internal"] = "{ally} 기지를 계속 조여라. 구원군이 오기 전에 끝내야 한다.",
            ["internal2"] = "구원군이 보이면 길목에서 막아라.",
            ["e1_turn"] = "{pf}, 동맹을 구하러 왔나? 어리석군.",
        },
        ["timed_raid"] = new()
        {
            ["situation"] = "{node}의 {e1} 기지가 증원을 기다리고 있습니다. 시간이 없습니다.",
            ["intel"] = "{min}분 안에 적 증원이 도착합니다. 그 전에 끝내야 합니다.",
            ["order"] = "{min}분 안에 적 본진의 건물을 모두 무너뜨리십시오. 늦으면 작전은 실패입니다.",
            ["resolve"] = "증원이 오기 전에 끝낸다. 빠르게 치고 빠진다!",
            ["retort"] = "증원이 오기 전에 너희 기지는 이미 없을 것이다.",
            ["taunt"] = "증원이 곧 도착한다. 그때까지 버티면 너희는 끝이다.",
            ["taunt2"] = "서둘러 봐라. 시간은 우리 편이다.",
            ["internal"] = "증원이 올 때까지 기지를 지켜라. 조금만 버티면 된다.",
            ["internal2"] = "방어 병력을 입구로 모아라. 시간을 끌어라.",
            ["e1_turn"] = "{pf}, 시간 안에 끝낼 수 있을 것 같나?",
        },
        ["assassination"] = new()
        {
            ["situation"] = "{e1} 지휘관 {target:이/가} {node} 전선을 직접 지휘하고 있습니다.",
            ["intel"] = "{target:이/가} 쓰러지면 {e1:의} 지휘 체계가 무너집니다.",
            ["order"] = "{target:을/를} 찾아 제거하십시오. 그것이 이번 작전의 전부입니다.",
            ["resolve"] = "{target:만} 쓰러뜨리면 이 전선은 끝난다. 반드시 찾아낸다.",
            ["retort"] = "숨어 있어도 소용없다. 반드시 찾아내 끝장을 보겠다.",
            ["taunt"] = "나를 노린다고? 내 진영 깊숙이 들어올 배짱이 있다면 와 봐라.",
            ["taunt2"] = "내 호위대를 뚫을 수 있을 것 같나?",
            ["internal"] = "호위대를 두 겹으로 세워라. {pf:의} 자객이 나를 노린다.",
            ["internal2"] = "지휘소를 비우지 마라. 내가 있는 한 전선은 무너지지 않는다.",
            ["e1_turn"] = "{pf}, 내 목을 원한다면 직접 와라.",
        },
        ["three_way_choice"] = new()
        {
            ["situation"] = "{node}에서 {e1:과/와} {e2:이/가} 맞붙었습니다. 우리는 그 틈을 노립니다.",
            ["intel"] = "어느 쪽을 먼저 칠지는 현장 판단에 맡기겠습니다.",
            ["order"] = "두 세력 중 한쪽을 무너뜨리십시오. 다른 쪽이 지친 지금이 기회입니다.",
            ["resolve"] = "둘이 싸우는 동안 한쪽을 먼저 무너뜨린다.",
            ["retort"] = "너희끼리 싸우느라 바쁠 텐데. 그 틈은 우리가 가져간다.",
            ["taunt"] = "{pf:까지} 끼어들겠다고? 좋다. 이 자리에서 결판을 내자.",
            ["taunt2"] = "누가 먼저 쓰러질지 두고 보자.",
            ["internal"] = "{e2:부터} 막아라. {pf:은/는} 나중이다.",
            ["internal2"] = "두 방향을 모두 경계해라. 틈을 보이면 끝이다.",
            ["e1_turn"] = "{pf}, 너희도 함께 묻어 주마.",
        },
        ["commando"] = new()
        {
            ["situation"] = "{node}의 {e1} 진영 깊숙이 소수 정예를 투입합니다. 기지 지원은 없습니다.",
            ["intel"] = "증원도 보급도 없습니다. 가진 병력이 전부입니다.",
            ["order"] = "소수 정예로 적 건물을 모두 무너뜨리십시오. 병력을 아껴야 합니다.",
            ["resolve"] = "적은 병력이라도 충분하다. 조용히 들어가 끝낸다.",
            ["retort"] = "몇 명 안 된다고 얕보지 마라. 너희 진영 한가운데서 만나자.",
            ["taunt"] = "고작 그 병력으로 {node}에 들어오겠다고? 웃기는군.",
            ["taunt2"] = "한 놈도 살려 보내지 않겠다.",
            ["internal"] = "침입자가 있다. 순찰을 두 배로 늘려라.",
            ["internal2"] = "작은 부대다. 찾는 대로 포위해서 끝내라.",
            ["e1_turn"] = "{pf}, 그 소수로 무엇을 하겠다는 거냐.",
        },
    };

    private static readonly Dictionary<string, string> KoCommon = new()
    {
        ["intercept"] = "{e1:의} 통신을 가로챘습니다. 들어 보십시오.",
        ["e1_to_e2_allied"] = "{e2l}, 약속대로 측면을 맡아라. 이번에 {pf:을/를} 끝낸다.",
        ["e2_reply_allied"] = "걱정 마라. 측면은 우리가 묶어 두겠다. 대신 약속은 지켜라.",
        ["e1_to_e2_hostile"] = "{e2}, 이 땅에서 물러나라. 너희 차례는 그다음이다.",
        ["e2_reply_hostile"] = "웃기지 마라. {e1:부터} 이 땅에서 몰아내 주겠다.",
    };

    // English voice lines (TTS): short, by role; the mission goal is in the situation and order lines.
    private static string EnLine(string missionType, string role, Facts f, string relation) => role switch
    {
        "situation" => missionType switch
        {
            "survival" => $"Our base is surrounded. Reinforcements are {f.Minutes} minutes out.",
            "resource_quota" => $"We are running short of {ResourceNeedEn(f.ResourceFocus)}. The war depends on it.",
            "ally_rescue_defense" => "Our ally is besieged and cannot hold much longer.",
            "timed_raid" => "Enemy reinforcements are on the way. We have little time.",
            "assassination" => "The enemy commander leads this front in person.",
            "three_way_choice" => "Two enemy forces are fighting each other. We strike in the gap.",
            "commando" => "A small strike team goes in alone. No base, no support.",
            _ => "An enemy base blocks our advance."
        },
        "intel" => "Intelligence confirms the enemy is preparing.",
        "order" => missionType switch
        {
            "survival" => $"Hold the base for {f.Minutes} minutes.",
            "resource_quota" => $"Gather {ResourceGoalEn(f.ResourceFocus)}.",
            "ally_rescue_defense" => $"Keep our ally standing for {f.Minutes} minutes.",
            "timed_raid" => $"Destroy every building of their main base within {f.Minutes} minutes.",
            "assassination" => "Find the enemy commander and take them down.",
            "three_way_choice" => "Break one of the two forces.",
            _ => "Destroy every enemy structure. Move out."
        },
        "resolve" => "Understood. We will not fail.",
        "retort" => "Big words. We will see who is left standing.",
        "taunt" => "You should not have come here.",
        "taunt2" => "You will break long before you reach your goal.",
        "intercept" => "We intercepted enemy transmissions. Listen.",
        "internal" => "Tighten the lines. They are coming.",
        "internal2" => "No retreat. Hold them here.",
        "e1_to_e2" => relation == "allied" ? "Hold the flank as agreed." : "Leave this world. You are next.",
        "e2_reply" => relation == "allied" ? "The flank is ours. Keep your word." : "Not before we drive you out first.",
        "e1_turn" => "And you. Your end comes today.",
        _ => "Move out."
    };

    public static string ResourceNeedKo(string focus, bool setback) => (focus, setback) switch
    {
        ("gas", true) => "지난 전투로 연구 시설이 멈췄습니다. 다시 돌리려면 베스핀 가스가 필요합니다.",
        ("gas", false) => "고급 병력과 기술 연구에 쓸 베스핀 가스가 바닥났습니다.",
        ("both", true) => "패전으로 병력도 기술도 잃었습니다. 미네랄과 가스가 모두 절실합니다.",
        ("both", false) => "다음 공세에는 병력을 늘릴 미네랄과 연구에 쓸 가스가 모두 필요합니다.",
        (_, true) => "지난 전투에서 잃은 병력과 방어선을 다시 세우려면 미네랄이 절실합니다.",
        _ => "전선을 넓히려면 병력을 더 뽑아야 합니다. 지금 미네랄로는 부족합니다."
    };

    public static string ResourceGoalKo(string focus) => focus switch
    {
        "gas" => "가스 5,000",
        "both" => "미네랄 10,000과 가스 5,000",
        _ => "미네랄 10,000"
    };

    /// <summary>The built-in Korean and English lines for the plan.</summary>
    public static List<(string Speaker, string Ko, string En)> FallbackLines(Plan plan, Facts f)
    {
        var table = KoLines.TryGetValue(plan.MissionType, out var t) ? t : KoLines["annihilation"];
        var vars = new Dictionary<string, string>
        {
            ["node"] = f.Node,
            ["pf"] = f.PlayerFaction,
            ["e1"] = f.Enemy1,
            ["e2"] = f.Enemy2,
            ["e1l"] = plan.Cast.TryGetValue("enemy1", out var s1) ? s1.Name : f.Enemy1,
            ["e2l"] = plan.Cast.TryGetValue("enemy2", out var s2) ? s2.Name : f.Enemy2,
            ["ally"] = f.Ally,
            ["target"] = f.Target,
            ["min"] = f.Minutes.ToString(),
            ["res"] = ResourceGoalKo(f.ResourceFocus),
            ["need"] = ResourceNeedKo(f.ResourceFocus, f.RecentSetback),
        };
        var lines = new List<(string, string, string)>();
        foreach (var (spk, role) in plan.Lines)
        {
            string key = role is "e1_to_e2" or "e2_reply" ? $"{role}_{plan.EnemyRelation}" : role;
            string template = table.TryGetValue(role, out var x) ? x
                : KoCommon.TryGetValue(key, out var y) ? y
                : KoLines["annihilation"].TryGetValue(role, out var z) ? z : "작전을 개시합니다.";
            lines.Add((spk, Fill(template, vars), EnLine(plan.MissionType, role, f, plan.EnemyRelation)));
        }
        return lines;
    }

    private static string Fill(string template, Dictionary<string, string> vars)
    {
        var sb = new StringBuilder();
        for (int i = 0; i < template.Length; i++)
        {
            if (template[i] != '{') { sb.Append(template[i]); continue; }
            int end = template.IndexOf('}', i);
            string inner = template[(i + 1)..end];
            int colon = inner.IndexOf(':');
            string name = colon < 0 ? inner : inner[..colon];
            string value = vars.TryGetValue(name, out var v) ? v : "";
            if (colon < 0) sb.Append(value);
            else
            {
                string particle = inner[(colon + 1)..];
                sb.Append(particle.Contains('/') ? AiMissionDirector.KoJosa(value, particle) : value + particle);
            }
            i = end;
        }
        return sb.ToString();
    }

    /// <summary>Briefing steps: a portrait appears before its first line; enemies and the hero leave after their last
    /// line when others still speak. Lines longer than the box allows are cut.</summary>
    public static List<MissionSpecBuilder.BriefingStep> BuildSteps(Plan plan, IReadOnlyList<(string Speaker, string Ko, string En)> lines)
    {
        var steps = new List<MissionSpecBuilder.BriefingStep>();
        var shown = new HashSet<uint>();
        for (int i = 0; i < lines.Count; i++)
        {
            var s = plan.Cast[lines[i].Speaker];
            if (shown.Add(s.Slot)) steps.Add(new() { Action = "show", Slot = s.Slot, UnitId = s.Portrait });
            string ko = Clip(lines[i].Ko);
            steps.Add(new()
            {
                Action = "speak",
                Slot = s.Slot,
                DurationMs = (uint)Math.Clamp(2600 + ko.Length * 40, 3200, 5600),
                Subtitle = $"\x07{s.Name}: \x04\"{ko}\"",
                Speaker = s.Key,
                Race = s.Race,
                VoiceText = string.IsNullOrWhiteSpace(lines[i].En) ? null : lines[i].En
            });
            bool speaksAgain = lines.Skip(i + 1).Any(l => l.Speaker == lines[i].Speaker);
            if (!speaksAgain && s.Key != "hq" && i < lines.Count - 1)
            {
                steps.Add(new() { Action = "hide", Slot = s.Slot });
                shown.Remove(s.Slot);
            }
        }
        return steps;
    }

    private static string Clip(string line)
    {
        string v = (line ?? "").Replace("\r", " ").Replace("\n", " ").Trim().Trim('"');
        return v.Length > MaxLineChars ? v[..(MaxLineChars - 1)] + "…" : v;
    }
}
