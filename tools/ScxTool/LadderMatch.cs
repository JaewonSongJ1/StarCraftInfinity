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
///   - attacks at set times: the stock script "Send All Units on Strategic Suicide Missions".
/// A style shifts these: "rush" attacks early, "macro" keeps the melee AI (it expands more) and attacks later.
/// </summary>
public static class LadderMatch
{
    public sealed record Strength(int Level, string Script, uint OrePerMinute, uint GasPerMinute, IReadOnlyList<uint> AttackAt, string Note);

    public static readonly string[] Styles = { "standard", "rush", "macro" };

    /// <summary>The computer's settings for a level (1 easiest to 5) and a style, for a race.</summary>
    public static Strength For(int level, string race, string? style = null)
    {
        level = Math.Clamp(level, 1, 5);
        style = Styles.Contains(style ?? "") ? style! : "standard";
        string r = race switch { "Zerg" => "Z", "Protoss" => "P", _ => "T" };
        string melee = r + "MCx", insane = r + "SUx";
        (string script, uint ore, uint gas, uint[] attacks, string note) = level switch
        {
            1 => (melee, 0u, 0u, Array.Empty<uint>(), "기본 컴퓨터(밀리 AI)"),
            2 => (insane, 0u, 0u, Array.Empty<uint>(), "캠페인 인세인 AI"),
            3 => (insane, 100u, 40u, Array.Empty<uint>(), "인세인 AI + 분당 자원"),
            4 => (insane, 200u, 80u, new uint[] { 540, 840, 1140 }, "인세인 AI + 분당 자원 + 정한 시각 총공격"),
            _ => (insane, 300u, 120u, new uint[] { 420, 660, 900, 1140, 1380 }, "인세인 AI + 많은 분당 자원 + 잦은 총공격"),
        };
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
            note += ", 확장 위주 성향(밀리 AI)";
        }
        return new Strength(level, script, ore, gas, at.Distinct().OrderBy(s => s).ToList(), note);
    }

    /// <summary>The main building and worker of a race (unit ids), and whether it starts with an overlord.</summary>
    private static (ushort Hq, ushort Worker) StartUnits(string race) => race switch
    {
        "Zerg" => (131, 41),
        "Protoss" => (154, 64),
        _ => (106, 7),
    };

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
        string humanRace, string humanCorner, string aiRace, string aiCorner, int level, string? style)
    {
        var s = For(level, aiRace, style);
        var ai = Side(1, "Computer", aiRace, aiCorner, 1, 1);
        ai.AiScript = s.Script;
        ai.BonusOrePerMinute = s.OrePerMinute;
        ai.BonusGasPerMinute = s.GasPerMinute;
        ai.AttackAtSeconds = s.AttackAt.ToList();
        return new MissionSpecBuilder.MissionSpec
        {
            MissionId = Path.GetFileNameWithoutExtension(outputFile),
            Title = title,
            Description = $"1:1 경기. 상대 세기 {s.Level}단계: {s.Note}",
            OutputFile = outputFile,
            MissionType = "annihilation",
            BaseMap = baseMap,
            StripResources = false,
            Objectives = { "상대의 건물을 모두 파괴하십시오.", "내 건물이 모두 파괴되면 패배합니다." },
            Forces = { new() { Name = "플레이어", Allied = true }, new() { Name = "상대" } },
            Players = { Side(0, "Human", humanRace, humanCorner, 0, 0), ai },
            TypeConfig = { VictoryDestroyOwners = { 1 } }
        };
    }

    /// <summary>
    /// ScxTool build-ladder-match &lt;mapsDir&gt; &lt;baseMap&gt; &lt;outDir&gt; &lt;outFile&gt; &lt;humanRace&gt; &lt;humanCorner&gt;
    /// &lt;aiRace&gt; &lt;aiCorner&gt; &lt;level 1-5&gt; [style] [title]: builds a match and prints its path and the computer's settings.
    /// Corners are the map's start locations by corner (SW, NW, NE, SE), as the mission builder names them.
    /// </summary>
    public static int Command(string[] a)
    {
        if (a.Length < 10) { Console.WriteLine("usage: build-ladder-match <mapsDir> <baseMap> <outDir> <outFile> <humanRace> <humanCorner> <aiRace> <aiCorner> <level> [style] [title]"); return 2; }
        int level = int.TryParse(a[9], out int l) ? l : 1;
        string? style = a.Length > 10 ? a[10] : null;
        string title = a.Length > 11 ? a[11] : Path.GetFileNameWithoutExtension(a[4]);
        var spec = Spec(a[2], a[4], title, a[5], a[6], a[7], a[8], level, style);
        var saved = Console.Out;
        Console.SetOut(TextWriter.Null);
        string path;
        try { (path, _) = MissionSpecBuilder.BuildFromSpec(spec, a[1], a[3], randomizeCorners: false); }
        finally { Console.SetOut(saved); }
        var s = For(level, a[7], style);
        Console.WriteLine(path);
        Console.WriteLine($"[1:1 경기] 상대 {a[7]} {s.Level}단계: {s.Script}, 분당 광물 {s.OrePerMinute} 가스 {s.GasPerMinute}, 총공격 {(s.AttackAt.Count == 0 ? "없음" : string.Join(" ", s.AttackAt.Select(x => $"{x / 60}:{x % 60:D2}")))}");
        var problems = MissionCheck.Problems(path, Path.Combine(a[1], a[2]));
        Console.WriteLine(problems.Count == 0 ? "[1:1 경기] 미션 점검 문제 없음" : "[1:1 경기] 미션 점검: " + string.Join("; ", problems));
        return problems.Count == 0 ? 0 : 1;
    }
}
