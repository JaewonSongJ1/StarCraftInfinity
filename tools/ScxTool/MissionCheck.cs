using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace ScxTool;

/// <summary>
/// Reads a built mission the way StarCraft does and says what a player would miss (T026): a victory
/// trigger, the opening briefing (mission objectives and lines) and every text or sound name the triggers
/// and the briefing point to, looked up in the string table StarCraft reads for the map's VER
/// (STRx for VER 206, else the legacy STR). A mission on a VER 205 base map once kept its strings in a
/// STRx StarCraft never read: the file had triggers, but no objectives, briefing or messages in game.
/// </summary>
public static class MissionCheck
{
    // TRIG action types that carry a string id, and which field.
    private const byte ActVictory = 1, ActPlayWav = 8, ActDisplayText = 9, ActSetObjectives = 12;
    // MBRF (briefing) action types.
    private const byte BrPlayWav = 2, BrTextMessage = 3, BrObjectives = 4;

    private sealed record Action(byte Type, uint Text, uint Wav);

    private static List<List<Action>> ReadTriggers(byte[]? data)
    {
        var all = new List<List<Action>>();
        if (data == null) return all;
        for (int t = 0; t + 2400 <= data.Length; t += 2400)
        {
            var actions = new List<Action>();
            for (int i = 0; i < 64; i++)
            {
                int o = t + 320 + i * 32;
                byte type = data[o + 26];
                if (type == 0) continue;
                actions.Add(new Action(type, BitConverter.ToUInt32(data, o + 4), BitConverter.ToUInt32(data, o + 8)));
            }
            all.Add(actions);
        }
        return all;
    }

    /// <summary>Problems a player would see in the mission at <paramref name="scxPath"/>; empty when none.</summary>
    public static List<string> Problems(string scxPath)
    {
        var problems = new List<string>();
        ChkDocument doc;
        try { doc = ChkDocument.Parse(MpqArchive.Open(scxPath).ReadFile(@"staredit\scenario.chk")); }
        catch (Exception ex) { return new List<string> { "미션 파일을 읽을 수 없음: " + ex.Message }; }

        var strings = StrxTable.Effective(doc);
        byte[]? ver = doc.GetSectionData("VER ");
        string verText = ver != null && ver.Length >= 2 ? BitConverter.ToUInt16(ver, 0).ToString() : "?";

        void CheckString(string where, uint id)
        {
            if (id == 0) problems.Add($"{where}: 문자열 번호 0");
            else if (string.IsNullOrEmpty(strings.Get((int)id))) problems.Add($"{where}: 문자열 {id}이 비어 있음 (VER {verText}에서 읽는 표 기준)");
        }

        var trig = ReadTriggers(doc.GetSectionData("TRIG"));
        if (!trig.Any(t => t.Any(a => a.Type == ActVictory))) problems.Add("승리 트리거 없음");
        foreach (var a in trig.SelectMany(t => t))
        {
            if (a.Type is ActDisplayText or ActSetObjectives) CheckString($"트리거 글({a.Type})", a.Text);
            if (a.Type == ActPlayWav) CheckString("트리거 소리", a.Wav);
        }

        var brief = ReadTriggers(doc.GetSectionData("MBRF"));
        var briefActions = brief.SelectMany(t => t).ToList();
        if (!briefActions.Any(a => a.Type == BrObjectives)) problems.Add("브리핑의 미션 목표 없음");
        foreach (var a in briefActions)
        {
            if (a.Type is BrTextMessage or BrObjectives) CheckString($"브리핑 글({a.Type})", a.Text);
            if (a.Type == BrPlayWav) CheckString("브리핑 소리", a.Wav);
        }

        byte[]? sprp = doc.GetSectionData("SPRP");
        if (sprp == null || sprp.Length < 2) problems.Add("맵 이름(SPRP) 없음");
        else CheckString("맵 이름", BitConverter.ToUInt16(sprp, 0));
        return problems;
    }

    /// <summary>The mission types the pool check builds on every map.</summary>
    public static readonly string[] CheckedTypes = { "annihilation", "resource_quota", "survival", "timed_raid" };

    /// <summary>A three-player mission (human, computer, rescue) with briefing lines, for checks.</summary>
    public static MissionSpecBuilder.MissionSpec SampleSpec(string baseMap, string missionType, string outputFile) => new()
    {
        MissionId = "CHECK",
        Title = "점검 미션",
        Description = "공식 맵 점검",
        OutputFile = outputFile,
        MissionType = missionType,
        BaseMap = baseMap,
        StripResources = true,
        Objectives = { "적 기지를 모두 파괴하십시오." },
        Briefing =
        {
            Steps =
            {
                new() { Action = "show", Slot = 0, UnitId = 0 },
                new() { Action = "speak", Slot = 0, Subtitle = "작전을 시작합니다.", DurationMs = 2000 },
                new() { Action = "hide", Slot = 0 }
            }
        },
        Forces = { new() { Name = "아군", Allied = true }, new() { Name = "적" }, new() { Name = "구조 대상" } },
        Players =
        {
            new() { Slot = 0, Type = "Human", Race = "Terran", Force = 0, Corner = "Random", Units = { new() { UnitId = 106 }, new() { UnitId = 0, Count = 6 } } },
            new() { Slot = 1, Type = "Computer", Race = "Zerg", Force = 1, Corner = "Random", AiScript = "ZMCx", Units = { new() { UnitId = 131 }, new() { UnitId = 37, Count = 6 } } },
            new() { Slot = 3, Type = "RescuePassive", Race = "Terran", Force = 0, Corner = "Random", Units = { new() { UnitId = 0, Count = 3 } } }
        },
        TypeConfig = { VictoryDestroyOwners = { 1 }, SurvivalSeconds = 300 }
    };

    /// <summary>
    /// "ScxTool check-pool-missions <poolDir> [keepDir]": builds every mission type above on every
    /// catalogued map and checks each file. Prints one line per failing mission and a summary; returns 0
    /// only when nothing is missing. With keepDir the built missions are kept there.
    /// </summary>
    public static int CheckPoolCommand(string poolDir, string? keepDir)
    {
        var catalog = BaseMapCatalog.Load(poolDir);
        var maps = catalog?.Maps.Select(m => m.File).Where(f => File.Exists(Path.Combine(poolDir, f))).ToList()
                   ?? Directory.GetFiles(poolDir, "*.scx").Select(Path.GetFileName).Cast<string>().ToList();
        string outDir = keepDir ?? Path.Combine(Path.GetTempPath(), "sci-pool-check-" + Guid.NewGuid().ToString("N"));
        int built = 0, failed = 0;
        var failedMaps = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);
        var savedOut = Console.Out;
        try
        {
            foreach (string map in maps)
            {
                foreach (string type in CheckedTypes)
                {
                    string outName = $"CHECK_{type}_{built:D4}.scx";
                    List<string> problems;
                    Console.SetOut(TextWriter.Null); // the builder prints a line per mission
                    try
                    {
                        var (path, _) = MissionSpecBuilder.BuildFromSpec(SampleSpec(map, type, outName), poolDir, outDir, randomizeCorners: true);
                        Console.SetOut(savedOut);
                        problems = Problems(path);
                        if (keepDir == null) File.Delete(path);
                    }
                    catch (Exception ex)
                    {
                        Console.SetOut(savedOut);
                        problems = new List<string> { "미션을 만들 수 없음: " + ex.GetType().Name + ": " + ex.Message };
                    }
                    built++;
                    if (problems.Count == 0) continue;
                    failed++;
                    failedMaps.Add(map);
                    Console.WriteLine($"[미션 점검] {map} / {type}: {string.Join("; ", problems.Distinct().Take(5))}");
                }
            }
        }
        finally
        {
            Console.SetOut(savedOut);
            if (keepDir == null) try { Directory.Delete(outDir, recursive: true); } catch { /* temp */ }
        }
        Console.WriteLine($"[미션 점검] 맵 {maps.Count}개 × 미션 {CheckedTypes.Length}종 = {built}개 중 문제 {failed}개 (맵 {failedMaps.Count}개)");
        return failed == 0 && maps.Count > 0 ? 0 : 1;
    }
}
