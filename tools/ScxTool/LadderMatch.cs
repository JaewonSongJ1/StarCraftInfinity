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
///   - its AI script: Expansion Custom Level (the melee AI) or Expansion Campaign Insane. The campaign Easy, Medium and
///     Difficult scripts expect a base that is already built and do not expand, so they do not fit a start from scratch;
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
    public sealed record Strength(int Level, string Script, uint OrePerMinute, uint GasPerMinute, IReadOnlyList<uint> AttackAt, IReadOnlyList<uint> ExpandAt, string Note);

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
    /// T149: on an island map the attack times bring air units made at the computer's main, so the level keeps its
    /// weight while ground units wait for transports: from level 4 a few of the race's first air unit (Wraith,
    /// Mutalisk, Scout) at each attack, more by level, and from 15:00 on levels 6-8 its heavy one (Battlecruiser,
    /// Guardian; Protoss more Scouts, as made Carriers would need their Interceptors).
    /// </summary>
    public static List<MissionSpecBuilder.AirWaveSpec> AirWaves(Strength s, string race)
    {
        var waves = new List<MissionSpecBuilder.AirWaveSpec>();
        int light = s.Level switch { <= 3 => 0, 4 => 2, 5 => 3, 6 => 3, 7 => 4, _ => 5 };
        int heavy = s.Level switch { <= 5 => 0, 8 => 2, _ => 1 };
        if (light == 0) return waves;
        var (l, h) = race switch { "Zerg" => ((ushort)43, (ushort)44), "Protoss" => ((ushort)70, (ushort)70), _ => ((ushort)8, (ushort)12) };
        foreach (uint at in s.AttackAt)
        {
            waves.Add(new() { AtSeconds = at, UnitId = l, Count = light });
            if (heavy > 0 && at >= 900)
            {
                if (h == l) waves[^1].Count += heavy * 2;
                else waves.Add(new() { AtSeconds = at, UnitId = h, Count = heavy });
            }
        }
        return waves;
    }

    /// <summary>T146: the gg ending of a match, or null without the computer's name.</summary>
    public static MissionSpecBuilder.GgEndingSpec? GgFor(Players? who)
    {
        if (string.IsNullOrWhiteSpace(who?.AiName)) return null;
        string winner = string.IsNullOrWhiteSpace(who.HumanName) ? "플레이어" : who.HumanName!.Trim(), loser = who.AiName!.Trim();
        return new MissionSpecBuilder.GgEndingSpec
        {
            Slot = 1,
            ChatName = string.IsNullOrWhiteSpace(who.AiId) ? loser : who.AiId!.Trim(),
            Announce = who.Final ? $"{loser} GG!!! {winner} 감격적인 우승을 차지합니다!!!" : $"{loser} GG!!! {winner} 승리합니다!",
        };
    }

    public static readonly string[] Styles = { "standard", "rush", "macro" };

    /// <summary>The computer's settings for a level (1 easiest to 8; 6-8 the final) and a style, for a race.</summary>
    public static Strength For(int level, string race, string? style = null)
    {
        level = Math.Clamp(level, 1, MaxLevel);
        style = Styles.Contains(style ?? "") ? style! : "standard";
        string r = race switch { "Zerg" => "Z", "Protoss" => "P", _ => "T" };
        string melee = r + "MCx", insane = r + "SUx";
        (string script, uint ore, uint gas, uint[] attacks, uint[] expands, string note) = level switch
        {
            1 => (melee, 0u, 0u, Array.Empty<uint>(), Array.Empty<uint>(), "기본 컴퓨터(밀리 AI)"),
            2 => (insane, 0u, 0u, Array.Empty<uint>(), new uint[] { 390 }, "캠페인 인세인 AI + 앞마당"),
            3 => (insane, 100u, 40u, Array.Empty<uint>(), new uint[] { 330 }, "인세인 AI + 분당 자원 + 앞마당"),
            4 => (insane, 200u, 80u, new uint[] { 540, 840, 1140 }, new uint[] { 300, 720 }, "인세인 AI + 분당 자원 + 정한 시각 총공격 + 확장 2곳"),
            5 => (insane, 300u, 120u, new uint[] { 420, 660, 900, 1140, 1380 }, new uint[] { 270, 630 }, "인세인 AI + 많은 분당 자원 + 잦은 총공격 + 확장 2곳"),
            // the final: the first attack no earlier than level 5, but more income, more bases and attacks up to the 30s
            6 => (insane, 350u, 140u, new uint[] { 450, 720, 990, 1260, 1530, 1800 }, new uint[] { 240, 570, 960 },
                  "결승 1: 인세인 AI + 더 많은 분당 자원 + 후반까지 총공격 + 확장 3곳"),
            7 => (insane, 400u, 160u, new uint[] { 450, 690, 930, 1170, 1410, 1650, 1890 }, new uint[] { 240, 540, 900 },
                  "결승 2: 인세인 AI + 더 많은 분당 자원 + 후반까지 잦은 총공격 + 확장 3곳"),
            _ => (insane, 450u, 200u, new uint[] { 420, 630, 840, 1050, 1260, 1470, 1680, 1890, 2100 }, new uint[] { 210, 510, 840, 1200 },
                  "결승 3: 인세인 AI + 가장 많은 분당 자원 + 끝까지 잦은 총공격 + 확장 4곳"),
        };
        var ex = expands.ToList();
        var at = attacks.ToList();
        if (style == "rush")
        {
            // early pressure: two attacks before the usual ones
            at.InsertRange(0, new uint[] { 270, 420 });
            note += ", 초반 공격 성향";
        }
        else if (style == "macro")
        {
            // the melee AI expands on its own; the bonus keeps the level, attacks come three minutes later
            script = melee;
            at = at.Select(s => s + 180).ToList();
            // the melee AI takes bases itself; a trigger base still comes when it has not (the trigger checks)
            note += ", 확장 위주 성향(밀리 AI)";
        }
        return new Strength(level, script, ore, gas, at.Distinct().OrderBy(s => s).ToList(), ex, note);
    }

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
    public static MissionSpecBuilder.MissionSpec Spec(string baseMap, string outputFile, string title,
        string humanRace, string humanCorner, string aiRace, string aiCorner, int level, string? style, Players? who = null)
    {
        var gg = GgFor(who);
        var s = For(level, aiRace, style);
        var ai = Side(1, "Computer", aiRace, aiCorner, 1, 1);
        ai.AiScript = s.Script;
        ai.BonusOrePerMinute = s.OrePerMinute;
        ai.BonusGasPerMinute = s.GasPerMinute;
        ai.AttackAtSeconds = s.AttackAt.ToList();
        ai.ExpandAtSeconds = s.ExpandAt.ToList();
        ai.IslandAiScript = IslandScript(aiRace);
        ai.IslandAirWaves = AirWaves(s, aiRace);
        return new MissionSpecBuilder.MissionSpec
        {
            MissionId = Path.GetFileNameWithoutExtension(outputFile),
            Title = title,
            Description = $"1:1 경기. 상대 세기 {s.Level}단계: {s.Note}",
            OutputFile = outputFile,
            MissionType = "annihilation",
            BaseMap = baseMap,
            StripResources = false,
            Objectives = gg == null
                ? new() { "상대의 건물을 모두 파괴하십시오.", "내 건물이 모두 파괴되면 패배합니다." }
                : new() { "상대를 무너뜨려 GG를 받아 내십시오. (상대의 건물을 모두 부숴도 승리합니다.)", "내 건물이 모두 파괴되면 패배합니다." },
            Forces = { new() { Name = "플레이어", Allied = true }, new() { Name = "상대" } },
            Players = { Side(0, "Human", humanRace, humanCorner, 0, 0), ai },
            TypeConfig = { VictoryDestroyOwners = { 1 }, GgEnding = gg }
        };
    }

    /// <summary>
    /// ScxTool build-ladder-match &lt;mapsDir&gt; &lt;baseMap&gt; &lt;outDir&gt; &lt;outFile&gt; &lt;humanRace&gt; &lt;humanCorner&gt;
    /// &lt;aiRace&gt; &lt;aiCorner&gt; &lt;level 1-8&gt; [style] [title] [--ai-name=..] [--ai-id=..] [--player-name=..] [--final]:
    /// builds a match and prints its path and the computer's settings. The options give the gg ending (T146).
    /// Corners are the map's start locations by corner (SW, NW, NE, SE), as the mission builder names them.
    /// </summary>
    public static int Command(string[] a)
    {
        if (a.Length < 10) { Console.WriteLine("usage: build-ladder-match <mapsDir> <baseMap> <outDir> <outFile> <humanRace> <humanCorner> <aiRace> <aiCorner> <level> [style] [title]"); return 2; }
        int level = int.TryParse(a[9], out int l) ? l : 1;
        var opts = a.Skip(10).Where(x => x.StartsWith("--")).ToList();
        var rest = a.Skip(10).Where(x => !x.StartsWith("--")).ToList();
        string? Opt(string name) => opts.FirstOrDefault(o => o.StartsWith($"--{name}="))?[(name.Length + 3)..];
        string? style = rest.Count > 0 ? rest[0] : null;
        string title = rest.Count > 1 ? rest[1] : Path.GetFileNameWithoutExtension(a[4]);
        var who = new Players(Opt("ai-name"), Opt("ai-id"), Opt("player-name"), opts.Contains("--final"));
        var spec = Spec(a[2], a[4], title, a[5], a[6], a[7], a[8], level, style, who);
        var saved = Console.Out;
        string path;
        var log = new StringWriter();
        try { Console.SetOut(log); (path, _) = MissionSpecBuilder.BuildFromSpec(spec, a[1], a[3], randomizeCorners: false); }
        finally { Console.SetOut(saved); }
        foreach (var line in log.ToString().Split('\n').Where(x => x.Contains("[확장]") || x.Contains("[섬]"))) Console.WriteLine(line.Trim());
        var s = For(level, a[7], style);
        static string Times(IReadOnlyList<uint> t) => t.Count == 0 ? "없음" : string.Join(" ", t.Select(x => $"{x / 60}:{x % 60:D2}"));
        Console.WriteLine(path);
        Console.WriteLine($"[1:1 경기] 상대 {a[7]} {s.Level}단계: {s.Script}, 분당 광물 {s.OrePerMinute} 가스 {s.GasPerMinute}, 총공격 {Times(s.AttackAt)}, 확장 {Times(s.ExpandAt)}");
        if (spec.TypeConfig.GgEnding is { } g) Console.WriteLine($"[1:1 경기] GG 승리: '{g.ChatName}: {g.Chat}' → '{g.Announce}'");
        var problems = MissionCheck.Problems(path, Path.Combine(a[1], a[2]));
        Console.WriteLine(problems.Count == 0 ? "[1:1 경기] 미션 점검 문제 없음" : "[1:1 경기] 미션 점검: " + string.Join("; ", problems));
        return problems.Count == 0 ? 0 : 1;
    }
}
