using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace ScxTool;

/// <summary>
/// T139 (prototype): a 1:1 tournament match on a real map. Each side starts as in a melee game: its main building on
/// a start location of the map, four workers and 50 minerals, the map's resources untouched. The other start locations
/// stay empty. Destroying every building of the other side wins, losing all of one's own loses (annihilation).
///
/// The computer's strength comes only from stock means (no EUD):
///   - its AI script: Expansion Custom Level (the melee AI; T187: every level, the user's choice after T184's test maps).
///     Expansion Campaign Insane only for comparison (--ai=insane). The campaign Easy, Medium and Difficult scripts
///     expect a base that is already built and do not expand, so they do not fit a start from scratch;
///   - resources added each minute of game time (Set Resources, Add);
///   - attacks at set times: the stock script "Send All Units on Strategic Suicide Missions";
///   - T142: bases at set times. The campaign scripts hardly expand (the user found level 5 Terran far too slow), so from
///     level 2 a trigger builds a town hall and workers at its natural, later its third, and runs "Area Town" there.
/// Levels 6-8 are for the final's three sets: more income, a third and fourth base, and attacks that keep coming into the
/// late game rather than an earlier first attack, so the game does not end at once but stays hard later on.
/// A style shifts these: "rush" attacks early, "macro" keeps the melee AI (it expands more) and attacks later.
/// </summary>
public static class LadderMatch
{
    /// <param name="SquadFrom">T176: the first attack time that brings a mixed group: the level's first usual attack
    /// (a rush attack before it brings the computer's own units only), never before <see cref="SquadFirstSeconds"/>.</param>
    public sealed record Strength(int Level, string Script, uint OrePerMinute, uint GasPerMinute, IReadOnlyList<uint> AttackAt, IReadOnlyList<uint> ExpandAt, string Note, uint SquadFrom = SquadFirstSeconds);

    public const int MaxLevel = 8;

    /// <summary>
    /// T146: the two players' names, the computer's game id and whether the match decides the title. With the computer's
    /// name it ends with a gg: crushed, it types "gg" under its id (its name without one) and the announcer calls the
    /// win. Without (null or no name), the match ends as before, on destroying every building.
    /// </summary>
    public sealed record Players(string? AiName, string? AiId = null, string? HumanName = null, bool Final = false);

    /// <summary>
    /// T149: the AI script on an island map (the two starts not joined on the ground): the melee script. Its island
    /// program (aiscript.bin, taken when groundmap_jump finds no ground way) builds transports and air units and turns
    /// transports on (check_transports) for Terran and Protoss; Zerg goes to Mutalisks, Guardians and Devourers. The
    /// campaign insane scripts have no island program, and their ground units cannot reach the player.
    /// </summary>
    public static string IslandScript(string race) => (race switch { "Zerg" => "Z", "Protoss" => "P", _ => "T" }) + "MCx";

    /// <summary>
    /// T149, T158: on an island map the attack times bring air units made at the computer's main. T158: only for zerg,
    /// whose air units are its one way to the player (no drop: overlords without their speed upgrade, which no stock
    /// trigger gives, would take minutes to cross). Terran and protoss get no trigger-made fighting air units (the user
    /// found Wraiths flying in early too much): their drops come without escort, and the AI's own air units stay.
    /// Zerg: none before 12:00, then a few Mutalisks by level, from 15:00 Guardians on levels 6-8 and a Devourer on 7-8.
    /// </summary>
    public static List<MissionSpecBuilder.AirWaveSpec> AirWaves(Strength s, string race)
    {
        var waves = new List<MissionSpecBuilder.AirWaveSpec>();
        if (race != "Zerg") return waves;
        int muta = s.Level switch { <= 3 => 0, 4 => 3, 5 => 4, 6 => 4, 7 => 5, _ => 6 };
        int guardian = s.Level switch { <= 5 => 0, 6 => 1, _ => 2 };
        int devourer = s.Level >= 7 ? 1 : 0;
        if (muta == 0) return waves;
        foreach (uint at in s.AttackAt.Where(t => t >= ZergAirFirstSeconds))
        {
            waves.Add(new() { AtSeconds = at, UnitId = 43, Count = muta });
            if (at >= LateAttackSeconds && guardian > 0) waves.Add(new() { AtSeconds = at, UnitId = 44, Count = guardian });
            if (at >= LateAttackSeconds && devourer > 0) waves.Add(new() { AtSeconds = at, UnitId = 62, Count = devourer });
        }
        return waves;
    }

    /// <summary>T158: no zerg air wave before this second.</summary>
    public const uint ZergAirFirstSeconds = 720;
    /// <summary>T158: no ground-map attack group before this second (the all-out attack of that time only). T176: nor
    /// before the level's first usual attack (<see cref="Strength.SquadFrom"/>).</summary>
    public const uint SquadFirstSeconds = 420;
    /// <summary>T158: no island drop before this second.</summary>
    public const uint DropFirstSeconds = 540;
    /// <summary>T156: attacks from this second are late: the heavy units come along.</summary>
    public const uint LateAttackSeconds = 900;

    /// <summary>
    /// T156: the mixed group of a ground-map attack, by level: front (Marine, Zergling, Zealot), firepower (Siege Tank,
    /// Hydralisk, Dragoon), support (Medic; zerg Lurkers; protoss none), and from 15:00 a heavy unit (Goliath,
    /// Ultralisk, Archon). Levels 1-3 have no timed attacks, so none. T158: these are the size groups grow to.
    /// </summary>
    public static (int Front, int Fire, int Support, int Heavy) SquadSize(int level, string race) => race switch
    {
        "Zerg" => level switch { <= 3 => (0, 0, 0, 0), 4 => (8, 4, 0, 0), 5 => (10, 6, 0, 0), 6 => (12, 6, 2, 2), 7 => (14, 8, 2, 3), _ => (16, 10, 3, 4) },
        "Protoss" => level switch { <= 3 => (0, 0, 0, 0), 4 => (3, 3, 0, 0), 5 => (4, 4, 0, 0), 6 => (5, 5, 0, 1), 7 => (6, 6, 0, 2), _ => (8, 7, 0, 3) },
        _ => level switch { <= 3 => (0, 0, 0, 0), 4 => (6, 1, 2, 0), 5 => (8, 2, 2, 0), 6 => (10, 2, 3, 2), 7 => (12, 3, 3, 3), _ => (14, 4, 4, 4) },
    };

    /// <summary>T156: the unit ids of a race's front, firepower, support and heavy unit.</summary>
    public static (ushort Front, ushort Fire, ushort Support, ushort Heavy) SquadUnits(string race) => race switch
    {
        "Zerg" => (37, 38, 103, 39),
        "Protoss" => (65, 66, 0, 68),
        _ => (0, 5, 34, 3),
    };

    /// <summary>T158: the share of the full group the first, second and later groups bring.</summary>
    public static readonly double[] SquadGrowth = { 0.5, 0.75, 1 };

    /// <summary>T156, T158: the mixed group at each attack time on a ground map from 7:00: half the full size at first,
    /// then three quarters, then full.</summary>
    public static List<MissionSpecBuilder.SquadSpec> Squads(Strength s, string race)
    {
        var list = new List<MissionSpecBuilder.SquadSpec>();
        var (f, fi, su, he) = SquadSize(s.Level, race);
        var (uf, ufi, usu, uhe) = SquadUnits(race);
        if (f + fi + su == 0) return list;
        int i = 0;
        foreach (uint at in s.AttackAt.Where(t => t >= Math.Max(SquadFirstSeconds, s.SquadFrom)))
        {
            double k = SquadGrowth[Math.Min(i++, SquadGrowth.Length - 1)];
            var sq = new MissionSpecBuilder.SquadSpec { AtSeconds = at };
            void Add(ushort uid, int n) { int c = (int)Math.Ceiling(n * k); if (c > 0) sq.Units.Add(new() { UnitId = uid, Count = c }); }
            Add(uf, f);
            Add(ufi, fi);
            if (usu != 0) Add(usu, su);
            if (at >= LateAttackSeconds) Add(uhe, he);
            list.Add(sq);
        }
        return list;
    }

    /// <summary>T156, T158: the most transports of an island drop by level (Dropships, Shuttles), one more from 15:00 on
    /// levels 6-8. Zerg: none (its air waves are its attack).</summary>
    public static int DropTransportsMost(int level, uint at)
    {
        int n = level switch { <= 3 => 0, 4 => 2, 5 => 3, 6 => 3, 7 => 4, _ => 4 };
        if (n > 0 && at >= LateAttackSeconds && level >= 6) n++;
        return n;
    }

    /// <summary>
    /// T156, T158: the island drops at the attack times from 9:00, the first with 2 transports and each next one more up
    /// to the level's most; each transport a full load (8 slots). Terran: 6 Marines and 2 Medics, then a Siege Tank with
    /// 2 Marines and 2 Medics, in turn. Protoss: 4 Zealots, then 2 Dragoons; from 15:00 an Archon with 2 Zealots instead.
    /// </summary>
    public static List<MissionSpecBuilder.DropSpec> Drops(Strength s, string race)
    {
        var list = new List<MissionSpecBuilder.DropSpec>();
        if (race == "Zerg") return list;
        int k = 0;
        foreach (uint at in s.AttackAt.Where(t => t >= DropFirstSeconds))
        {
            int most = DropTransportsMost(s.Level, at);
            if (most == 0) continue;
            int n = Math.Min(most, 2 + k++);
            var d = new MissionSpecBuilder.DropSpec { AtSeconds = at, Transport = race == "Protoss" ? (ushort)69 : (ushort)11 };
            for (int i = 0; i < n; i++)
                d.Loads.Add(race == "Protoss"
                    ? (i % 2 == 0 ? new() { new() { UnitId = 65, Count = 4 } }
                       : at >= LateAttackSeconds ? new() { new() { UnitId = 68, Count = 1 }, new() { UnitId = 65, Count = 2 } }
                       : new() { new() { UnitId = 66, Count = 2 } })
                    : (i % 2 == 0 ? new() { new() { UnitId = 0, Count = 6 }, new() { UnitId = 34, Count = 2 } }
                       : new() { new() { UnitId = 5, Count = 1 }, new() { UnitId = 0, Count = 2 }, new() { UnitId = 34, Count = 2 } }));
            list.Add(d);
        }
        return list;
    }

    /// <summary>T158: seconds after transports are given that they drop.</summary>
    public const uint GiftDropDelaySeconds = 60;

    /// <summary>
    /// T156, T158: the drop with given transports (Dropships, Shuttles), a minute after they come: each brings a small
    /// load the player can hold, 3 Marines and a Medic, or 2 Zealots. The ground-map AI scripts never load transports,
    /// so without it the given transports would stay at home. Null without transports among the gifts.
    /// </summary>
    public static MissionSpecBuilder.DropSpec? GiftDrop(IReadOnlyList<MissionSpecBuilder.GiftSpec>? gifts)
    {
        foreach (var g in gifts ?? Array.Empty<MissionSpecBuilder.GiftSpec>())
        {
            if (g.UnitId is not (11 or 69) || g.Count <= 0) continue;
            var d = new MissionSpecBuilder.DropSpec { AtSeconds = g.AtSeconds + GiftDropDelaySeconds, Transport = g.UnitId, OwnTransports = true };
            for (int i = 0; i < Math.Min(g.Count, 4); i++)
                d.Loads.Add(g.UnitId == 69 ? new() { new() { UnitId = 65, Count = 2 } } : new() { new() { UnitId = 0, Count = 3 }, new() { UnitId = 34, Count = 1 } });
            return d;
        }
        return null;
    }

    /// <summary>T179, T187: defense buildings at a base come this many seconds apart.</summary>
    public const uint DefenseStepSeconds = 90;
    /// <summary>T179: a base's first defense comes this long after its base's time (zerg: its creep has spread).</summary>
    public const uint NaturalDefenseDelaySeconds = 150;
    /// <summary>T187: the main's first defense this long after the natural's (the bases first, as the user asked), or at
    /// <see cref="MainDefenseAloneSeconds"/> on a level without bases.</summary>
    public const uint MainDefenseAfterSeconds = 180, MainDefenseAloneSeconds = 420;
    /// <summary>T179: marines made with each bunker and sent in.</summary>
    public const int BunkerMarines = 4;

    /// <summary>
    /// T187: the defense the trigger adds to what the melee AI builds itself, by level: ground and air at the natural, at
    /// the second base (the third) and at the main. The bases come first (the user found the cannons at the main and none
    /// at the bases); ground defense is the most (zerg: sunken colonies, a few spore colonies). Each comes only while that
    /// base has fewer of its kind than planned up to it, so the AI's own count is made up, not added to.
    /// </summary>
    public static (int NatGround, int NatAir, int ThirdGround, int ThirdAir, int MainGround, int MainAir) DefenseCounts(int level) => level switch
    {
        <= 1 => (0, 0, 0, 0, 0, 0),
        2 => (1, 0, 0, 0, 1, 0),
        3 => (2, 0, 0, 0, 1, 1),
        4 or 5 => (2, 1, 1, 0, 1, 1),
        6 => (2, 1, 1, 1, 2, 1),
        7 => (3, 1, 2, 1, 2, 1),
        _ => (3, 2, 2, 1, 2, 2),
    };

    /// <summary>
    /// T179, T187: the computer's defense, as the user asked ("테란은 벙커와 터렛, 저그는 성큰 위주, 프로토스는 멀티에
    /// 캐논"): ground defense on the way out towards the player (bunker with marines, sunken colony, photon cannon), air
    /// defense by the mineral line (missile turret, spore colony, photon cannon). The natural's from 2:30 after its time,
    /// the third's likewise, the main's after them; one every 1:30 at each base, ground first. No siege tanks: the timed
    /// all-out attack would take them along.
    /// </summary>
    public static List<MissionSpecBuilder.DefenseSpec> Defenses(Strength s, string race)
    {
        var list = new List<MissionSpecBuilder.DefenseSpec>();
        var c = DefenseCounts(s.Level);
        var (ground, air) = race switch { "Zerg" => ((ushort)146, (ushort)144), "Protoss" => ((ushort)162, (ushort)162), _ => ((ushort)125, (ushort)124) };
        void Seq(string bas, uint first, int g, int a)
        {
            uint at = first;
            for (int i = 0; i < Math.Max(g, a); i++)
            {
                if (i < g) { list.Add(new() { AtSeconds = at, Base = bas, Spot = "front", UnitId = ground, Fill = ground == 125 ? BunkerMarines : 0, FillUnit = 0 }); at += DefenseStepSeconds; }
                if (i < a) { list.Add(new() { AtSeconds = at, Base = bas, Spot = "mineral", UnitId = air }); at += DefenseStepSeconds; }
            }
        }
        uint natural = s.ExpandAt.Count > 0 ? s.ExpandAt[0] + NaturalDefenseDelaySeconds : 0;
        if (natural > 0) Seq("natural", natural, c.NatGround, c.NatAir);
        if (s.ExpandAt.Count > 1) Seq("third", s.ExpandAt[1] + NaturalDefenseDelaySeconds, c.ThirdGround, c.ThirdAir);
        Seq("main", natural > 0 ? natural + MainDefenseAfterSeconds : MainDefenseAloneSeconds, c.MainGround, c.MainAir);
        return list;
    }

    /// <summary>
    /// T187: the early attack the insane AI made itself and the user found sharp (T184's map 2), as a group made at the
    /// computer's main and sent at the player on a ground map: the insane scripts' first attack (aiscript.bin TSUx 20
    /// Marines after four Barracks, ZSUx 20 Zerglings after a second Hatchery, PSUx 12 Zealots after three Gateways,
    /// each paid by give_money every 1500 frames) at about the time it came. The melee AI attacks first only after its
    /// first base and Siege Tanks. Smaller below the final, half in the round of 16.
    /// </summary>
    public static MissionSpecBuilder.SquadSpec? RushWave(Strength s, string race)
    {
        if (s.Level < 2) return null;
        var (at, uid, full) = race switch { "Zerg" => (RushWaveSeconds.Zerg, (ushort)37, 20), "Protoss" => (RushWaveSeconds.Protoss, (ushort)65, 10), _ => (RushWaveSeconds.Terran, (ushort)0, 16) };
        double k = s.Level switch { 2 => 0.5, 3 => 0.6, 4 or 5 => 0.75, _ => 1 };
        return new() { AtSeconds = at, Units = { new() { UnitId = uid, Count = (int)Math.Ceiling(full * k) } } };
    }

    /// <summary>T187: when the early attack comes by race (the insane AI's first attack reached the player about then).</summary>
    public static readonly (uint Zerg, uint Protoss, uint Terran) RushWaveSeconds = (270, 330, 360);

    /// <summary>T187: no drop of the game's course before this second (the user found early Wraiths and drops too strong).</summary>
    public const uint RaidEarliestSeconds = 480;
    /// <summary>T187: the first drop of the game's course without an earlier drop, and the last one's latest time.</summary>
    public const uint RaidFirstSeconds = 600, RaidLastSeconds = 2400;
    /// <summary>T187: a drop of the game's course is left out this near another drop.</summary>
    public const uint RaidGapSeconds = 90;
    /// <summary>T187: seconds added to each interval in turn, so the drops do not come like a clock.</summary>
    public static readonly int[] RaidJitter = { 0, 40, -30, 20, -20, 30 };

    /// <summary>T187: seconds between drops of the game's course by level, when the match data gives none: rare low.</summary>
    public static uint RaidEverySeconds(int level) => level switch { <= 1 => 0, 2 => 390, 3 => 330, 4 or 5 => 270, _ => 225 };

    /// <summary>
    /// T187: a terran computer's drops through the game, as the user asked ("드랍쉽을 틈틈이"): two Dropships with troops
    /// each time, the first after the data's drop (or at 10:00), never before 8:00, then every <paramref name="every"/>
    /// seconds (the match data's dropEverySeconds; by level without), the interval turned a little each time; none within
    /// 1:30 of another drop. Loads: 4 Marines and a Medic each in the round of 16 and 8; then 6 Marines and 2 Medics, and
    /// from the final a Siege Tank with 2 Marines and 2 Medics in the second. Zerg and protoss: none.
    /// </summary>
    public static List<MissionSpecBuilder.DropSpec> Raids(Strength s, string race, int? every, IReadOnlyList<MissionSpecBuilder.DropSpec> others)
    {
        var list = new List<MissionSpecBuilder.DropSpec>();
        if (race is "Zerg" or "Protoss") return list;
        uint step = every is > 0 ? (uint)Math.Max(120, every.Value) : RaidEverySeconds(s.Level);
        if (step == 0) return list;
        var before = others.Where(d => d.AtSeconds >= RaidEarliestSeconds).Select(d => d.AtSeconds).DefaultIfEmpty(0u).Min();
        uint at = before > 0 ? before + step : Math.Max(RaidFirstSeconds, RaidEarliestSeconds);
        for (int i = 0; at <= RaidLastSeconds; i++)
        {
            if (others.All(d => Math.Abs((int)d.AtSeconds - (int)at) >= RaidGapSeconds))
            {
                var d = new MissionSpecBuilder.DropSpec { AtSeconds = at, Transport = 11, Raid = true };
                for (int j = 0; j < 2; j++)
                    d.Loads.Add(s.Level <= 3 ? new() { new() { UnitId = 0, Count = 4 }, new() { UnitId = 34, Count = 1 } }
                        : j == 1 && s.Level >= 6 ? new() { new() { UnitId = 5, Count = 1 }, new() { UnitId = 0, Count = 2 }, new() { UnitId = 34, Count = 2 } }
                        : new() { new() { UnitId = 0, Count = 6 }, new() { UnitId = 34, Count = 2 } });
                list.Add(d);
            }
            at = (uint)Math.Max(RaidEarliestSeconds, (int)(at + step) + RaidJitter[i % RaidJitter.Length]);
        }
        return list;
    }

    /// <summary>T146: the gg ending of a match, or null without the computer's name.</summary>
    public static MissionSpecBuilder.GgEndingSpec? GgFor(Players? who)
    {
        if (string.IsNullOrWhiteSpace(who?.AiName)) return null;
        string loser = who.AiName!.Trim();
        // T158: the caster's line after the gg, as the user asked: "gg!!!! 홍진호 선수가 승리합니다!"
        string winner = string.IsNullOrWhiteSpace(who.HumanName) ? "플레이어가" : who.HumanName!.Trim() + " 선수가";
        return new MissionSpecBuilder.GgEndingSpec
        {
            Slot = 1,
            ChatName = string.IsNullOrWhiteSpace(who.AiId) ? loser : who.AiId!.Trim(),
            Announce = who.Final ? $"gg!!!! {winner} 감격적인 우승을 차지합니다!!!" : $"gg!!!! {winner} 승리합니다!",
        };
    }

    public static readonly string[] Styles = { "standard", "rush", "macro" };
    /// <summary>T179 (가), T187: what the melee script gets more at the start from level 2, and how late the trigger bases
    /// come after the level's times (it takes bases itself; a trigger base only when it has not that many).</summary>
    public const uint MeleeStartOre = 400, MeleeStartGas = 100, MeleeExpandLateSeconds = 120;

    /// <summary>The computer's settings for a level (1 easiest to 8; 6-8 the final) and a style, for a race. T187: the
    /// melee AI on every level (the user chose it after T184's test maps: its units are handled better); insane keeps the
    /// campaign insane script of before (for comparison only).</summary>
    public static Strength For(int level, string race, string? style = null, bool insane = false)
    {
        level = Math.Clamp(level, 1, MaxLevel);
        style = Styles.Contains(style ?? "") ? style! : "standard";
        string r = race switch { "Zerg" => "Z", "Protoss" => "P", _ => "T" };
        string melee = r + "MCx", insaneScript = r + "SUx";
        (string script, uint ore, uint gas, uint[] attacks, uint[] expands, string note) = level switch
        {
            1 => (melee, 0u, 0u, Array.Empty<uint>(), Array.Empty<uint>(), "기본 컴퓨터(밀리 AI)"),
            2 => (melee, 0u, 0u, Array.Empty<uint>(), new uint[] { 390 }, "밀리 AI + 앞마당"),
            3 => (melee, 100u, 40u, Array.Empty<uint>(), new uint[] { 330 }, "밀리 AI + 분당 자원 + 앞마당"),
            4 => (melee, 200u, 80u, new uint[] { 540, 840, 1140 }, new uint[] { 300, 720 }, "밀리 AI + 분당 자원 + 정한 시각 총공격 + 확장 2곳"),
            5 => (melee, 300u, 120u, new uint[] { 420, 660, 900, 1140, 1380 }, new uint[] { 270, 630 }, "밀리 AI + 많은 분당 자원 + 잦은 총공격 + 확장 2곳"),
            // the final: the first attack no earlier than level 5, but more income, more bases and attacks up to the 30s
            6 => (melee, 350u, 140u, new uint[] { 450, 720, 990, 1260, 1530, 1800 }, new uint[] { 240, 570, 960 },
                  "결승 1: 밀리 AI + 더 많은 분당 자원 + 후반까지 총공격 + 확장 3곳"),
            // T176: the user found the mixed groups of sets 2 and 3 too early and strong: every attack 2:30 later
            // (first group 7:30 -> 10:00, 7:00 -> 9:30); the bases stay
            7 => (melee, 400u, 160u, new uint[] { 600, 840, 1080, 1320, 1560, 1800, 2040 }, new uint[] { 240, 540, 900 },
                  "결승 2: 밀리 AI + 더 많은 분당 자원 + 후반까지 잦은 총공격 + 확장 3곳"),
            // T156: every 4 minutes rather than 3.5: each attack now brings a mixed group, so fewer and bigger
            _ => (melee, 450u, 200u, new uint[] { 570, 810, 1050, 1290, 1530, 1770, 2010, 2250 }, new uint[] { 210, 510, 840, 1200 },
                  "결승 3: 밀리 AI + 가장 많은 분당 자원 + 끝까지 잦은 총공격 + 확장 4곳"),
        };
        if (insane && level >= 2) { script = insaneScript; note = note.Replace("밀리 AI", "인세인 AI"); }
        // T179 (가), T187: the melee AI takes bases itself; the trigger's come later, only when it has not that many
        bool melee2 = script == melee && level >= 2;
        var ex = expands.Select(t => melee2 ? t + MeleeExpandLateSeconds : t).ToList();
        var at = attacks.ToList();
        // T176: the rush attacks added below bring no mixed group (the 7:00 rush attack would bring set 3's first group
        // back to 7:00)
        uint squadFrom = Math.Max(SquadFirstSeconds, attacks.Length == 0 ? 0u : attacks[0] + (style == "macro" ? 180u : 0u));
        if (style == "rush")
        {
            // early pressure: attacks at 4:30 and 7:00 before the usual ones; T156: not within 2:30 of another attack,
            // which made two small attacks in a row
            foreach (uint early in new uint[] { 270, 420 })
                if (at.All(t => Math.Abs((int)t - (int)early) >= RushGapSeconds)) at.Add(early);
            note += ", 초반 공격 성향";
        }
        else if (style == "macro")
        {
            // attacks come three minutes later (T187: every level has the melee AI, which expands on its own)
            at = at.Select(s => s + 180).ToList();
            note += ", 확장 위주 성향";
        }
        return new Strength(level, script, ore, gas, at.Distinct().OrderBy(s => s).ToList(), ex, note, squadFrom);
    }

    /// <summary>T156: a rush attack is left out within this many seconds of another attack.</summary>
    public const int RushGapSeconds = 150;

    /// <summary>The main building and worker of a race (unit ids), and whether it starts with an overlord.</summary>
    private static (ushort Hq, ushort Worker) StartUnits(string race) => MissionSpecBuilder.RaceTownUnits(race);

    public static MissionSpecBuilder.PlayerSpec Side(int slot, string type, string race, string corner, int color, int force)
    {
        var (hq, worker) = StartUnits(race);
        var p = new MissionSpecBuilder.PlayerSpec
        {
            Slot = slot, Type = type, Race = race, Corner = corner, Color = color, Force = force, StartOre = 50,
            Units = { new() { UnitId = hq }, new() { UnitId = worker, Count = 4 } }
        };
        if (race == "Zerg") p.Units.Add(new() { UnitId = 42 });   // the overlord a zerg melee start has
        return p;
    }

    /// <summary>A match spec: the human against one computer of the given level and style.</summary>
    /// <remarks>T158: gifts are units the computer gets at its main at a game second (the match data's strength.gifts);
    /// transports among them also make a drop a minute later. T162: objectives, when given, replace the usual ones (a
    /// tournament match names the match and the gg).</remarks>
    public static MissionSpecBuilder.MissionSpec Spec(string baseMap, string outputFile, string title,
        string humanRace, string humanCorner, string aiRace, string aiCorner, int level, string? style, Players? who = null,
        IReadOnlyList<MissionSpecBuilder.GiftSpec>? gifts = null, IReadOnlyList<string>? objectives = null,
        int? dropEverySeconds = null, bool insaneAi = false)
    {
        var gg = GgFor(who);
        var s = For(level, aiRace, style, insaneAi);
        var ai = Side(1, "Computer", aiRace, aiCorner, 1, 1);
        ai.AiScript = s.Script;
        if (s.Level >= 2 && s.Script.EndsWith("MCx", StringComparison.Ordinal))
        {
            // T179 (가), T187: the melee script with more to start with (the user's idea), which builds its defense itself
            ai.StartOre += MeleeStartOre;
            ai.StartGas += MeleeStartGas;
        }
        ai.BonusOrePerMinute = s.OrePerMinute;
        ai.BonusGasPerMinute = s.GasPerMinute;
        ai.AttackAtSeconds = s.AttackAt.ToList();
        ai.ExpandAtSeconds = s.ExpandAt.ToList();
        ai.IslandAiScript = IslandScript(aiRace);
        ai.IslandAirWaves = AirWaves(s, aiRace);
        ai.AttackSquads = Squads(s, aiRace);
        // T187: the insane AI's early attack (the melee AI's first comes late), before the level's groups
        if (!insaneAi && RushWave(s, aiRace) is { } rush) ai.AttackSquads.Insert(0, rush);
        ai.IslandDrops = Drops(s, aiRace);
        ai.Gifts = (gifts ?? Array.Empty<MissionSpecBuilder.GiftSpec>()).Where(g => g.AtSeconds > 0 && g.Count > 0).ToList();
        ai.OpeningDrop = GiftDrop(ai.Gifts);
        ai.Defenses = Defenses(s, aiRace);
        // T187: drops through the game (terran), after the opening drop; on an island map the builder leaves out those
        // near its island drops
        ai.Raids = Raids(s, aiRace, dropEverySeconds, ai.OpeningDrop is { } od ? new[] { od } : Array.Empty<MissionSpecBuilder.DropSpec>());
        return new MissionSpecBuilder.MissionSpec
        {
            MissionId = Path.GetFileNameWithoutExtension(outputFile),
            Title = title,
            Description = $"1:1 경기. 상대 세기 {s.Level}단계: {s.Note}",
            OutputFile = outputFile,
            MissionType = "annihilation",
            BaseMap = baseMap,
            StripResources = false,
            Objectives = objectives is { Count: > 0 } ? objectives.ToList()
                : gg == null
                ? new() { "상대의 건물을 모두 파괴하십시오.", "내 건물이 모두 파괴되면 패배합니다." }
                : new() { "상대를 무너뜨려 GG를 받아 내십시오. (상대의 건물을 모두 부숴도 승리합니다.)", "내 건물이 모두 파괴되면 패배합니다." },
            Forces = { new() { Name = "플레이어", Allied = true }, new() { Name = "상대" } },
            Players = { Side(0, "Human", humanRace, humanCorner, 0, 0), ai },
            TypeConfig = { VictoryDestroyOwners = { 1 }, GgEnding = gg }
        };
    }

    /// <summary>
    /// ScxTool build-ladder-match &lt;mapsDir&gt; &lt;baseMap&gt; &lt;outDir&gt; &lt;outFile&gt; &lt;humanRace&gt; &lt;humanCorner&gt;
    /// &lt;aiRace&gt; &lt;aiCorner&gt; &lt;level 1-8&gt; [style] [title] [--ai-name=..] [--ai-id=..] [--player-name=..] [--final]
    /// [--gifts=480:11x2]: builds a match and prints its path and the computer's settings. The name options give the gg
    /// ending (T146); --gifts units the computer gets at its main at a game second, second:unit id x count (T158).
    /// Corners are the map's start locations by corner (SW, NW, NE, SE), as the mission builder names them.
    /// </summary>
    /// <summary>T158: "--gifts=480:11x2,900:8x1" (game second : unit id x count) for the command line.</summary>
    public static List<MissionSpecBuilder.GiftSpec> ParseGifts(string? text)
    {
        var list = new List<MissionSpecBuilder.GiftSpec>();
        foreach (var part in (text ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            var tu = part.Split(':');
            if (tu.Length != 2 || !uint.TryParse(tu[0], out uint at)) continue;
            var xy = tu[1].Split('x');
            if (ushort.TryParse(xy[0], out ushort uid) && (xy.Length < 2 || int.TryParse(xy[1], out _)))
                list.Add(new() { AtSeconds = at, UnitId = uid, Count = xy.Length < 2 ? 1 : int.Parse(xy[1]) });
        }
        return list;
    }

    /// <summary>T184: how long a test map's clock runs (the last attack of level 8 is at 37:30).</summary>
    public const int TestClockMinutes = 45;

    public static int Command(string[] a)
    {
        if (a.Length < 10) { Console.WriteLine("usage: build-ladder-match <mapsDir> <baseMap> <outDir> <outFile> <humanRace> <humanCorner> <aiRace> <aiCorner> <level> [style] [title] [--ai-name=..] [--ai-id=..] [--player-name=..] [--final] [--gifts=480:11x2] [--drop-every=150] [--ai=insane] [--defense=none] [--clock=off]"); return 2; }
        int level = int.TryParse(a[9], out int l) ? l : 1;
        var opts = a.Skip(10).Where(x => x.StartsWith("--")).ToList();
        var rest = a.Skip(10).Where(x => !x.StartsWith("--")).ToList();
        string? Opt(string name) => opts.FirstOrDefault(o => o.StartsWith($"--{name}="))?[(name.Length + 3)..];
        string? style = rest.Count > 0 ? rest[0] : null;
        string title = rest.Count > 1 ? rest[1] : Path.GetFileNameWithoutExtension(a[4]);
        var who = new Players(Opt("ai-name"), Opt("ai-id"), Opt("player-name"), opts.Contains("--final"));
        var gifts = ParseGifts(Opt("gifts"));
        // T187: --ai=insane builds with the campaign insane script of before (for comparison); --drop-every=seconds the
        // interval of the terran drops through the game (the match data's dropEverySeconds)
        bool insane = Opt("ai") == "insane";
        int? dropEvery = int.TryParse(Opt("drop-every"), out int de) ? de : null;
        var spec = Spec(a[2], a[4], title, a[5], a[6], a[7], a[8], level, style, who, gifts, dropEverySeconds: dropEvery, insaneAi: insane);
        // T184: --defense=none: no defense made by trigger. A test map shows the game time at the top (the countdown timer
        // kept at the seconds gone) unless --clock=off
        if (Opt("defense") == "none") foreach (var p in spec.Players) p.Defenses.Clear();
        spec.TestClockMinutes = Opt("clock") == "off" ? 0 : TestClockMinutes;
        var saved = Console.Out;
        string path;
        var log = new StringWriter();
        try { Console.SetOut(log); (path, _) = MissionSpecBuilder.BuildFromSpec(spec, a[1], a[3], randomizeCorners: false); }
        finally { Console.SetOut(saved); }
        foreach (var line in log.ToString().Split('\n').Where(x => x.Contains("[확장]") || x.Contains("[섬]") || x.Contains("[드랍]") || x.Contains("[조합]") || x.Contains("[지원]") || x.Contains("[방어]") || x.Contains("[시계]"))) Console.WriteLine(line.Trim());
        var s = For(level, a[7], style, insane);
        static string Times(IReadOnlyList<uint> t) => t.Count == 0 ? "없음" : string.Join(" ", t.Select(x => $"{x / 60}:{x % 60:D2}"));
        Console.WriteLine(path);
        Console.WriteLine($"[1:1 경기] 상대 {a[7]} {s.Level}단계: {s.Script}, 분당 광물 {s.OrePerMinute} 가스 {s.GasPerMinute}, 총공격 {Times(s.AttackAt)}, 확장 {Times(s.ExpandAt)}");
        if (spec.TypeConfig.GgEnding is { } g) Console.WriteLine($"[1:1 경기] GG 승리: '{g.ChatName}: {g.Chat}' → '{g.Announce}'");
        var problems = MissionCheck.Problems(path, Path.Combine(a[1], a[2]));
        Console.WriteLine(problems.Count == 0 ? "[1:1 경기] 미션 점검 문제 없음" : "[1:1 경기] 미션 점검: " + string.Join("; ", problems));
        return problems.Count == 0 ? 0 : 1;
    }
}
