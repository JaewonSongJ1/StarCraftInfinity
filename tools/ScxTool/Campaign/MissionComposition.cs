using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;

namespace ScxTool;

/// <summary>
/// Who the player fights in each offered mission (T121, P019; rules from T120: the rule table's opponentMix and
/// docs/MISSION_TYPES.md section 5): another race 1:1 (vs_other), a turncoat faction of the player's race 1:1
/// (mirror), two enemy camps that also fight each other (ffa) or two camps allied against the player (coalition).
///
/// The same with or without AI (applied to every turn plan after its offers are made):
/// - Eliminated races never come back: map sides are factions that still hold a city; a turncoat side is of the
///   player's race or splits from a faction still alive (its splitFrom is on the map).
/// - Early (mission 1, or p &lt; 0.35): vs_other only.
/// - Middle: weighted (vs_other 65%, mirror 10%, ffa 15%, coalition 10% by default); the composition of the mission
///   just played is not picked again (vs_other aside). In an ffa a turncoat of the player's race takes the second
///   camp at ffaKinShare, else a second map faction.
/// - Late (the last 3 missions, climax, final_cleanup; infinite p ≥ 0.65): two camps or more (ffa 55%, coalition
///   45%). With one enemy race left: its main force and a turncoat of that same race, fighting each other too.
/// - Coalition: a turncoat of the player's race and a living faction from its alliesWith (the city's owner first);
///   with no such partner it becomes ffa.
/// - A city lost to a rebellion (<see cref="NodeRuntimeState.RebelTraitorId"/>) is taken back from that traitor.
/// - The mission type limits the compositions (missionTypeLimits); a late mission whose type cannot have two camps
///   becomes an annihilation.
/// Ally rescue missions and missions with an allied computer player keep their old form (Composition empty).
/// </summary>
public static class MissionComposition
{
    public const string VsOther = "vs_other";
    public const string Mirror = "mirror";
    public const string Ffa = "ffa";
    public const string Coalition = "coalition";
    private static readonly string[] All = { VsOther, Mirror, Ffa, Coalition };

    public enum Phase { Early, Middle, Late }

    /// <summary>
    /// Whether the .scx builds turncoat sides (T122). Until then a briefing that names turncoats would not match the
    /// map, so with false: no mirror or coalition, no turncoat in an ffa, no splinter when one race is left, no
    /// rebellion by turncoats, and late missions keep the old rules. Server-map sets it to true with T122. Only the
    /// test tool changes it at run time; the debug server's debugComposition shows turncoats either way.
    /// </summary>
    public static bool KinScxReady { get; set; } = true;   // T122: the .scx builds the composition's sides

    /// <summary>The rule table's opponentMix, with the T120 values as defaults.</summary>
    public sealed class Mix
    {
        public Dictionary<string, double> Middle { get; init; } = new() { [VsOther] = 0.65, [Mirror] = 0.10, [Ffa] = 0.15, [Coalition] = 0.10 };
        public Dictionary<string, double> Late { get; init; } = new() { [Ffa] = 0.55, [Coalition] = 0.45 };
        public double MiddleKinShare { get; init; } = 0.35;
        public double LateKinShare { get; init; } = 0.30;
        public Dictionary<string, HashSet<string>> TypeLimits { get; init; } = new(StringComparer.OrdinalIgnoreCase)
        {
            ["commando"] = new() { VsOther, Mirror },
            ["assassination"] = new() { VsOther, Mirror, Coalition },
            ["timed_raid"] = new() { VsOther, Mirror, Coalition },
            ["three_way_choice"] = new() { Ffa },
        };

        public HashSet<string> Allowed(string missionType) =>
            TypeLimits.TryGetValue(missionType ?? "", out var l) ? l : new HashSet<string>(All);

        public static Mix From(JsonObject? rules)
        {
            var d = new Mix();
            if (rules?["opponentMix"] is not JsonObject m) return d;
            Dictionary<string, double> Weights(JsonNode? n, Dictionary<string, double> fallback)
            {
                if (n is not JsonObject o) return fallback;
                var w = new Dictionary<string, double>();
                foreach (var kv in o)
                    if (All.Contains(kv.Key) && kv.Value is JsonValue v && v.TryGetValue<double>(out double x) && x > 0) w[kv.Key] = x;
                return w.Count > 0 ? w : fallback;
            }
            double Share(JsonNode? n, double fallback) => n is JsonValue v && v.TryGetValue<double>(out double x) ? Math.Clamp(x, 0, 1) : fallback;
            var limits = new Dictionary<string, HashSet<string>>(StringComparer.OrdinalIgnoreCase);
            if (m["missionTypeLimits"] is JsonObject lim)
            {
                foreach (var kv in lim)
                    if (kv.Value is JsonArray arr)
                        limits[kv.Key] = arr.Select(x => x?.GetValue<string>() ?? "").Where(All.Contains).ToHashSet();
            }
            return new Mix
            {
                Middle = Weights(m["phases"]?["mid"]?["weights"], d.Middle),
                Late = Weights(m["phases"]?["late"]?["weights"], d.Late),
                MiddleKinShare = Share(m["phases"]?["mid"]?["ffaKinShare"], d.MiddleKinShare),
                LateKinShare = Share(m["phases"]?["late"]?["ffaKinShare"], d.LateKinShare),
                TypeLimits = limits.Count > 0 ? limits : d.TypeLimits,
            };
        }
    }

    public static string RaceKo(string race) => race switch { "Zerg" => "저그", "Protoss" => "프로토스", _ => "테란" };

    public static TraitorFactionDef? TraitorById(ScenarioDefinition sc, string? id) =>
        string.IsNullOrWhiteSpace(id) ? null : sc.TraitorFactions.FirstOrDefault(t => t.Id.Equals(id, StringComparison.OrdinalIgnoreCase));

    private static int Rank(string? phase) => (phase ?? "").ToLowerInvariant() switch { "late" => 2, "mid" or "middle" => 1, _ => 0 };

    /// <summary>
    /// Turncoat factions of a race that may appear now: past their earliestPhase, and split from the player's faction
    /// or from a faction on the map (a faction that has not arrived yet, or is gone, has no turncoats in the war).
    /// </summary>
    public static List<TraitorFactionDef> TraitorsOf(ScenarioDefinition sc, CampaignWorldState world, string race, Phase phase)
    {
        return sc.TraitorFactions.Where(t =>
            t.Race.Equals(race, StringComparison.OrdinalIgnoreCase) &&
            Rank(t.EarliestPhase) <= (int)phase &&
            (string.IsNullOrWhiteSpace(t.SplitFrom) ||
             t.SplitFrom.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase) ||
             world.Nodes.Any(n => n.Owner.Equals(t.SplitFrom, StringComparison.OrdinalIgnoreCase)))).ToList();
    }

    /// <summary>A turncoat of the player's race for a rebellion (any phase), or null when the scenario has none.</summary>
    public static TraitorFactionDef? RebelOf(ScenarioDefinition sc, CampaignWorldState world, Random rng)
    {
        if (!KinScxReady) return null;
        var list = TraitorsOf(sc, world, world.PlayerRace, Phase.Late);
        return list.Count == 0 ? null : list[rng.Next(list.Count)];
    }

    /// <summary>Where the next mission stands in the campaign (the same count as the mission roles).</summary>
    public static Phase PhaseOf(CampaignWorldState world, string? missionRole = null)
    {
        int? limit = StrategicMapEngine.ParseNumericLimit(world.MissionLimit);
        if (missionRole is "final_cleanup" or "climax") return Phase.Late;
        if (!limit.HasValue)
        {
            // Infinite: each sector runs its own course; late from p >= 0.65.
            int size = StrategicMapEngine.InfiniteSectorSize;
            int n = world.CompletedMissions % size + 1;
            if (world.CompletedMissions == 0) return Phase.Early;
            double pi = (double)(n - 1) / Math.Max(1, size - 1);
            return pi >= 0.65 ? Phase.Late : pi < 0.35 ? Phase.Early : Phase.Middle;
        }
        int nextNum = world.CompletedMissions + 1;
        if (nextNum <= 1) return Phase.Early;
        if (limit.Value - nextNum + 1 <= 3) return Phase.Late;
        double p = Math.Clamp((nextNum - 2) / Math.Max(1.0, limit.Value - 3), 0.0, 1.0);
        return p < 0.35 ? Phase.Early : Phase.Middle;
    }

    /// <summary>Enemy factions still holding a city, the most cities first.</summary>
    public static List<ScenarioFactionDef> AliveEnemies(ScenarioDefinition sc, CampaignWorldState world) =>
        StrategicMapEngine.GetAliveEnemyFactionCounts(world)
            .Where(kv => kv.Value > 0)
            .OrderByDescending(kv => kv.Value).ThenBy(kv => kv.Key, StringComparer.OrdinalIgnoreCase)
            .Select(kv => sc.Factions.FirstOrDefault(f => f.Id.Equals(kv.Key, StringComparison.OrdinalIgnoreCase)))
            .Where(f => f != null)
            .Select(f => f!)
            .ToList();

    /// <summary>Sets the composition of every offer of the plan (see the class summary).</summary>
    public static void Apply(ScenarioDefinition sc, CampaignWorldState world, TurnPlan plan, JsonObject? rules = null)
    {
        if (plan.MissionOffers.Count == 0) return;
        var mix = Mix.From(rules);
        var alive = AliveEnemies(sc, world);
        for (int i = 0; i < plan.MissionOffers.Count; i++)
        {
            var offer = plan.MissionOffers[i];
            var rng = new Random(StableSeed(sc.Id, world.TurnNumber, world.CompletedMissions, world.PlayerRace, offer.NodeId, i));
            Decide(sc, world, offer, alive, mix, rng, forced: null);
        }
    }

    /// <summary>Debug server only (tests): the offer built with this composition, as far as the war allows it.</summary>
    public static void Force(ScenarioDefinition sc, CampaignWorldState world, MissionOffer offer, string composition, JsonObject? rules = null)
    {
        var rng = new Random(StableSeed(sc.Id, world.TurnNumber, world.CompletedMissions, offer.NodeId, composition));
        Decide(sc, world, offer, AliveEnemies(sc, world), Mix.From(rules), rng, forced: composition.Trim().ToLowerInvariant());
    }

    /// <summary>
    /// The offer's composition decided again when its mission type was changed after the plan was made (the first
    /// mission's rule) and the composition no longer fits that type. Nothing changes while offers keep their old form.
    /// </summary>
    public static void Refit(ScenarioDefinition sc, CampaignWorldState world, MissionOffer offer, JsonObject? rules = null)
    {
        if (string.IsNullOrWhiteSpace(offer.Composition) || Mix.From(rules).Allowed(offer.MissionType).Contains(offer.Composition)) return;
        Redecide(sc, world, offer, rules);
    }

    /// <summary>
    /// Debug server only (tests): the offer's composition decided again after its mission type was changed
    /// (debugMissionType), keeping that type even late.
    /// </summary>
    public static void Redecide(ScenarioDefinition sc, CampaignWorldState world, MissionOffer offer, JsonObject? rules = null)
    {
        var rng = new Random(StableSeed(sc.Id, world.TurnNumber, world.CompletedMissions, offer.NodeId, offer.MissionType));
        Decide(sc, world, offer, AliveEnemies(sc, world), Mix.From(rules), rng, forced: null, keepType: true);
    }

    private static string Pick(Dictionary<string, double> weights, IEnumerable<string> allowed, Random rng)
    {
        var w = weights.Where(kv => allowed.Contains(kv.Key) && kv.Value > 0).ToList();
        if (w.Count == 0) return VsOther;
        double r = rng.NextDouble() * w.Sum(kv => kv.Value);
        foreach (var kv in w)
        {
            if (r < kv.Value) return kv.Key;
            r -= kv.Value;
        }
        return w[^1].Key;
    }

    private static void Decide(ScenarioDefinition sc, CampaignWorldState world, MissionOffer offer, List<ScenarioFactionDef> alive,
        Mix mix, Random rng, string? forced, bool keepType = false)
    {
        // A historical enemy alliance (Three Kingdoms' Red Cliffs: Shu and Wu against Wei) keeps the offer as the turn
        // director made it: its label, overview and coalition stay as they are (T124: the scenario's history only;
        // an alliance label the AI wrote follows the composition below).
        bool historical = offer.HistoricalAlliance;
        // Until the map builds the sides of a composition (T122), offers keep their old form, so the briefing and the
        // map count the same enemies (the compiler's old path). Only the debug server's force goes ahead.
        if (forced == null && (!KinScxReady || historical)) return;
        // A composition decided before (the turn plan, then a debug force) leaves no sentence behind.
        if (Sentence(offer, OwnerName(sc, world, offer)) is { } old)
            offer.Overview = offer.Overview.Replace(" " + old, "").Replace(old, "").Trim();
        offer.Composition = "";
        offer.EnemySlots = new();
        offer.AlliedVision = false;
        // An allied computer player (ally rescue, a historical alliance) keeps the old form.
        if (offer.MissionType.Equals("ally_rescue_defense", StringComparison.OrdinalIgnoreCase) || !string.IsNullOrWhiteSpace(offer.AlliedCpuRace))
            return;
        var node = world.Nodes.FirstOrDefault(n => n.Id.Equals(offer.NodeId, StringComparison.OrdinalIgnoreCase));
        var owner = node == null ? null : alive.FirstOrDefault(f => f.Id.Equals(node.Owner, StringComparison.OrdinalIgnoreCase));
        if (node == null || owner == null) return;

        string pRace = world.PlayerRace;
        var phase = PhaseOf(world, offer.MissionRole);
        var others = alive.Where(f => !f.Id.Equals(owner.Id, StringComparison.OrdinalIgnoreCase)).ToList();
        // A second map camp: another race first, then any other living faction.
        var second = others.FirstOrDefault(f => !f.Race.Equals(owner.Race, StringComparison.OrdinalIgnoreCase) && !f.Race.Equals(pRace, StringComparison.OrdinalIgnoreCase))
            ?? others.FirstOrDefault();
        // A debug force shows the composition whatever the phase (earliestPhase aside).
        bool kinOk = KinScxReady || forced != null;
        var kin = kinOk ? TraitorsOf(sc, world, pRace, forced != null ? Phase.Late : phase) : new List<TraitorFactionDef>();
        var rebel = kinOk ? TraitorById(sc, node.RebelTraitorId) : null;

        // A late mission needs two camps: a type that cannot have them becomes an annihilation.
        if (KinScxReady && forced == null && !keepType && rebel == null && phase == Phase.Late && !mix.Allowed(offer.MissionType).Any(c => c is Ffa or Coalition))
        {
            offer.MissionType = "annihilation";
            offer.MissionTypeLabel = StrategicMapEngine.GetMissionTypeLabelKo(offer.MissionType);
            offer.SurvivalSeconds = TurnDirector.GetDefaultTimerSeconds(offer.MissionType, offer.MissionRole);
        }
        var allowed = mix.Allowed(offer.MissionType);
        // Before T122 only map factions: vs_other and an ffa of two map factions.
        if (!kinOk) allowed = allowed.Where(c => c is VsOther or Ffa).ToHashSet();

        string comp;
        if (forced != null) comp = All.Contains(forced) ? forced : VsOther;
        else if (rebel != null) comp = allowed.Contains(Coalition) ? Coalition : Mirror;
        else if (phase == Phase.Early) comp = allowed.Contains(VsOther) ? VsOther : Ffa;
        else if (phase == Phase.Late) comp = Pick(mix.Late, allowed, rng);
        else
        {
            // The composition of the mission just played is not picked twice in a row (vs_other aside).
            var last = world.LastMissionComposition;
            comp = Pick(mix.Middle, allowed.Where(c => c == VsOther || c != last), rng);
        }
        if (forced == null && !allowed.Contains(comp)) comp = allowed.Contains(VsOther) || allowed.Count == 0 ? VsOther : allowed.First();
        double kinShare = phase == Phase.Late ? mix.LateKinShare : mix.MiddleKinShare;

        EnemySlotDef? a = null, b = null;
        if (comp == Coalition)
        {
            if (rebel != null)
            {
                // A rebellion: the turncoats hold the city, its old neighbour backs them.
                a = MapSlot(owner, 1);
                b = TraitorSlot(rebel, 1);
            }
            else
            {
                // A turncoat of the player's race and a living partner from its alliesWith, the city's owner first.
                var pairs = kin.SelectMany(t => t.AlliesWith.Select(id => (t, f: alive.FirstOrDefault(f => f.Id.Equals(id, StringComparison.OrdinalIgnoreCase)))))
                    .Where(p => p.f != null).ToList();
                var withOwner = pairs.Where(p => p.f!.Id == owner.Id).ToList();
                var pick = withOwner.Count > 0 ? withOwner[rng.Next(withOwner.Count)] : pairs.Count > 0 ? pairs[rng.Next(pairs.Count)] : default;
                if (pick.t != null)
                {
                    a = MapSlot(pick.f!, 1);
                    b = TraitorSlot(pick.t, 1);
                }
                else comp = Ffa;    // no partner: three camps instead
            }
        }
        if (comp == Mirror)
        {
            var t = rebel ?? (kin.Count > 0 ? kin[rng.Next(kin.Count)] : null);
            if (t != null) a = TraitorSlot(t, 1);
            else comp = phase == Phase.Late ? Ffa : VsOther;
        }
        if (comp == Ffa)
        {
            a = MapSlot(owner, 1);
            var ownerSplinters = (kinOk ? TraitorsOf(sc, world, owner.Race, Phase.Late) : new List<TraitorFactionDef>()).Where(t => !t.Race.Equals(pRace, StringComparison.OrdinalIgnoreCase)).ToList();
            if (rebel != null) b = TraitorSlot(rebel, 2);
            else if (phase == Phase.Late && second == null && ownerSplinters.Count > 0)
                b = TraitorSlot(ownerSplinters[rng.Next(ownerSplinters.Count)], 2);   // one race left: its main force and a splinter
            else if (kin.Count > 0 && (second == null || rng.NextDouble() < kinShare))
                b = TraitorSlot(kin[rng.Next(kin.Count)], 2);
            else if (second != null) b = MapSlot(second, 2);
            else if (ownerSplinters.Count > 0) b = TraitorSlot(ownerSplinters[rng.Next(ownerSplinters.Count)], 2);
            if (b == null) { comp = VsOther; a = null; }
        }

        var slots = new List<EnemySlotDef> { a ?? MapSlot(owner, 1) };
        if (b != null && comp is Ffa or Coalition) slots.Add(b);
        if (slots.Count == 1 && comp is Ffa or Coalition) comp = VsOther;
        offer.Composition = comp;
        offer.EnemySlots = slots;
        offer.AlliedVision = comp == Coalition;
        // The older fields say the same, for anything that still reads them.
        offer.EnemyRace1 = slots[0].Race;
        offer.EnemyRace2 = slots.Count > 1 ? slots[1].Race : "";
        offer.EnemyAlliedCoalition = comp == Coalition;
        // T124: the alliance label says the composition: the two allied sides, or nothing (an AI label that spoke of
        // an alliance would otherwise contradict a three-sided or 1:1 mission).
        offer.AllianceLabel = comp == Coalition && slots.Count > 1 ? $"{slots[0].Name} · {slots[1].Name} 연합" : "";
        AddOverviewLine(offer, owner);
    }

    private static EnemySlotDef MapSlot(ScenarioFactionDef f, int team) =>
        new() { Race = f.Race, FactionId = f.Id, Name = f.Name, Team = team };

    private static EnemySlotDef TraitorSlot(TraitorFactionDef t, int team) =>
        new() { Race = t.Race, FactionId = t.SplitFrom, Name = t.Name, IsTraitor = true, TraitorId = t.Id, Team = team };

    private static void AddOverviewLine(MissionOffer offer, ScenarioFactionDef owner)
    {
        string? line = Sentence(offer, owner.Name);
        if (line == null || offer.Overview.Contains(line, StringComparison.Ordinal)) return;
        offer.Overview = string.IsNullOrWhiteSpace(offer.Overview) ? line : $"{offer.Overview.TrimEnd()} {line}";
    }

    /// <summary>The name of the faction that holds the offer's city, or null.</summary>
    public static string? OwnerName(ScenarioDefinition sc, CampaignWorldState world, MissionOffer offer)
    {
        var node = world.Nodes.FirstOrDefault(n => n.Id.Equals(offer.NodeId, StringComparison.OrdinalIgnoreCase));
        return node == null ? null : sc.Factions.FirstOrDefault(f => f.Id.Equals(node.Owner, StringComparison.OrdinalIgnoreCase))?.Name;
    }

    /// <summary>One Korean sentence on who fights whom (the offer card, the built-in briefing); null for a plain 1:1.</summary>
    public static string? Sentence(MissionOffer offer, string? ownerName = null)
    {
        var s = offer.EnemySlots;
        if (s.Count == 0) return null;
        string Who(EnemySlotDef x) => x.IsTraitor ? $"{RaceKo(x.Race)} 배신 세력 {x.Name}" : x.Name;
        string J(string w, string pair) => AiMissionDirector.KoJosa(w, pair);
        return offer.Composition switch
        {
            Mirror => $"{J(ownerName ?? "적", "이/가")} 등을 돌린 {J(Who(s[0]), "을/를")} 앞세웠습니다.",
            Coalition when s.Count > 1 => $"{J(Who(s[0]), "과/와")} {J(Who(s[1]), "이/가")} 손잡고 우리를 노립니다.",
            Ffa when s.Count > 1 => $"{J(Who(s[0]), "과/와")} {J(Who(s[1]), "은/는")} 서로도 싸우는 사이입니다.",
            _ => null
        };
    }

    /// <summary>
    /// The enemy faction of a slot as the briefing needs it: the map faction, or for a turncoat a faction made from
    /// its data (its leader comes through <see cref="WithTraitorCast"/>).
    /// </summary>
    public static ScenarioFactionDef FactionOf(ScenarioDefinition sc, EnemySlotDef slot)
    {
        if (!slot.IsTraitor)
            return sc.Factions.FirstOrDefault(f => f.Id.Equals(slot.FactionId, StringComparison.OrdinalIgnoreCase))
                ?? StrategicMapEngine.GetFactionForRace(sc, slot.Race);
        var t = TraitorById(sc, slot.TraitorId);
        return new ScenarioFactionDef
        {
            Id = string.IsNullOrWhiteSpace(slot.TraitorId) ? $"traitor_{slot.Race.ToLowerInvariant()}" : slot.TraitorId,
            Name = slot.Name,
            Race = slot.Race,
            Color = t?.Color ?? "#9ca3af",
            NoDiplomacy = true,
            Leader = t?.Leader?.Name ?? $"{slot.Name} 수괴",
            Doctrine = t?.Summary ?? "",
            FinalGoal = t?.Motive ?? "",
        };
    }

    /// <summary>
    /// A copy of the scenario whose briefing cast also has the leaders of the mission's turncoat sides, so a turncoat
    /// leader can take part in the conference. The scenario itself (shared, cached) is not changed.
    /// </summary>
    public static ScenarioDefinition WithTraitorCast(ScenarioDefinition sc, IEnumerable<EnemySlotDef> slots)
    {
        var leaders = slots.Where(x => x.IsTraitor).Select(x => TraitorById(sc, x.TraitorId)).Where(t => t?.Leader != null).ToList();
        if (leaders.Count == 0) return sc;
        var cast = new BriefingCastDef
        {
            Adjutants = sc.BriefingCast?.Adjutants ?? new(StringComparer.OrdinalIgnoreCase),
            FactionMembers = new(sc.BriefingCast?.FactionMembers ?? new(), StringComparer.OrdinalIgnoreCase),
        };
        foreach (var t in leaders) cast.FactionMembers[t!.Id] = new List<BriefingMemberDef> { t.Leader! };
        return sc.WithBriefingCast(cast);
    }

    /// <summary>
    /// The enemy sides for the AI briefing prompt (English instructions, Korean names), empty for a plain 1:1:
    /// who each side is (a turncoat with its kind, story and aim) and how they stand to each other.
    /// </summary>
    public static string LineupForPrompt(ScenarioDefinition sc, MissionOffer offer, string playerRace)
    {
        var s = offer.EnemySlots;
        if (string.IsNullOrWhiteSpace(offer.Composition) || offer.Composition == VsOther || s.Count == 0) return "";
        var lines = new List<string>();
        foreach (var x in s)
        {
            if (!x.IsTraitor) { lines.Add($"{x.Name} ({x.Race}, a faction of this war)"); continue; }
            var t = TraitorById(sc, x.TraitorId);
            string whose = x.Race.Equals(playerRace, StringComparison.OrdinalIgnoreCase)
                ? $"turncoats of the player's OWN race ({x.Race})"
                : $"a splinter of the {x.Race} that broke from its main force";
            string story = string.Join(" ", new[] { t?.SummaryEn, string.IsNullOrWhiteSpace(t?.Motive) ? null : $"Aim: {t!.Motive}", string.IsNullOrWhiteSpace(t?.Emblem) ? null : $"Emblem: {t!.Emblem}." }
                .Where(v => !string.IsNullOrWhiteSpace(v)));
            lines.Add($"{x.Name} ({whose}; {t?.Kind ?? "rebel"}{(t?.Leader == null ? "" : $"; led by {t.Leader.Name}")}{(story == "" ? "" : $": {story}")})");
        }
        string relation = offer.Composition switch
        {
            Mirror => "A MIRROR MATCH: the enemy is of the player's own race, turncoats. Say plainly who they are and why they turned (brainwashed, a cult or rebels, as given).",
            Coalition => "The two enemy sides have JOINED HANDS and attack the player together. Say they are allied; never say they fight each other."
                + (s.Where(x => x.IsTraitor).Select(x => TraitorById(sc, x.TraitorId)?.AllianceNote).FirstOrDefault(n => !string.IsNullOrWhiteSpace(n)) is { } note ? $" Why: {note}" : ""),
            _ => "THREE SIDES: the two enemies are hostile to each other as well. Say they also fight each other; never call them allies."
        };
        return $"ENEMY SIDES THIS MISSION: {string.Join("; ", lines)}. {relation} Name every enemy side at least once.";
    }

    private static int StableSeed(params object[] parts)
    {
        unchecked
        {
            int h = 17;
            foreach (var p in parts)
                foreach (char ch in p?.ToString() ?? "")
                    h = h * 31 + ch;
            return h;
        }
    }
}
