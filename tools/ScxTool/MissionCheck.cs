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
    /// <param name="baseMapPath">The base map the mission was built on: its units of players 1-8 must not be left in the mission (T030).</param>
    public static List<string> Problems(string scxPath, string? baseMapPath = null)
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

        problems.AddRange(BriefingProblems(doc, strings));
        problems.AddRange(StartProblems(doc));
        problems.AddRange(RaidProblems(doc));

        byte[]? sprp = doc.GetSectionData("SPRP");
        if (sprp == null || sprp.Length < 2) problems.Add("맵 이름(SPRP) 없음");
        else CheckString("맵 이름", BitConverter.ToUInt16(sprp, 0));

        var grid = PlacementGrid.Compute(doc, PlacementGrid.TilesetDir());
        // Units the map maker gave players 1-8 are removed when the mission is built (T030).
        // Same serial, type, spot and owner: a unit we place may stand where a removed one stood (a CC on its start).
        var mapOwn = new HashSet<(uint, ushort, ushort, ushort, byte)>();
        if (baseMapPath != null)
        {
            var baseDoc = ChkDocument.Parse(MpqArchive.Open(baseMapPath).ReadFile(@"staredit\scenario.chk"));
            problems.AddRange(StringNumberProblems(StrxTable.Effective(baseDoc), strings));
            var baseUnits = ChkUnit.ParseAll(baseDoc.GetSectionData("UNIT") ?? Array.Empty<byte>());
            foreach (var u in baseUnits.Where(MissionSpecBuilder.IsMapMakersPlayerUnit)) mapOwn.Add((u.Serial, u.UnitId, u.X, u.Y, u.Owner));
            int left = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>()).Count(u => mapOwn.Contains((u.Serial, u.UnitId, u.X, u.Y, u.Owner)));
            if (left > 0) problems.Add($"원본 맵의 플레이어 유닛이 {left}개 남음");
        }
        if (grid != null) problems.AddRange(PlacementProblems(doc, grid));
        return problems;
    }

    /// <summary>
    /// The map's own strings keep their numbers in the mission (T026, checked over the pool since T035): unit,
    /// location and force names point at them by number, so a shifted string would show the wrong name.
    /// The builder only adds strings after them.
    /// </summary>
    public static List<string> StringNumberProblems(StrxTable baseStrings, StrxTable missionStrings)
    {
        var moved = new List<int>();
        for (int i = 1; i <= baseStrings.Count; i++)
        {
            string b = baseStrings.Get(i);
            if (b.Length > 0 && missionStrings.Get(i) != b) moved.Add(i);
        }
        return moved.Count == 0 ? new List<string>()
            : new List<string> { $"원본 맵 문자열 {moved.Count}개의 번호가 바뀜 (예: {string.Join(", ", moved.Take(5))}번)" };
    }

    /// <summary>
    /// Most briefing text lines a mission shows (a conference: scene, up to twelve spoken lines each split in at most two,
    /// the closing line; T039), and the most characters of one (speaker name included, T033).
    /// </summary>
    public const int MaxBriefingLines = 28, MaxBriefingLineChars = 130;

    /// <summary>
    /// The briefing as StarCraft plays it (T033, T039): a talking portrait must be on screen (shown and not hidden since),
    /// a slot is not shown twice without being hidden, every portrait has left when the briefing ends,
    /// not too many lines, none longer than the briefing box holds.
    /// </summary>
    private static List<string> BriefingProblems(ChkDocument doc, StrxTable strings)
    {
        var problems = new List<string>();
        byte[]? data = doc.GetSectionData("MBRF");
        if (data == null) return problems;
        var shown = new HashSet<uint>();
        int lines = 0;
        for (int t = 0; t + 2400 <= data.Length; t += 2400)
        {
            for (int i = 0; i < 64; i++)
            {
                int o = t + 320 + i * 32;
                byte type = data[o + 26];
                uint slot = BitConverter.ToUInt32(data, o + 16);
                switch (type)
                {
                    case 5:
                        if (!shown.Add(slot)) problems.Add($"브리핑: 초상화 {slot}번 자리에 이미 다른 초상화가 있음");
                        break;
                    case 6:
                        if (!shown.Remove(slot)) problems.Add($"브리핑: 화면에 없는 초상화 {slot}번을 내림");
                        break;
                    case 7:
                        if (!shown.Contains(slot)) problems.Add($"브리핑: 화면에 없는 초상화 {slot}번이 말함");
                        break;
                    case BrTextMessage:
                        lines++;
                        string text = strings.Get((int)BitConverter.ToUInt32(data, o + 4)) ?? "";
                        int visible = text.Count(c => c >= ' ');
                        if (visible > MaxBriefingLineChars) problems.Add($"브리핑: 대사가 {visible}자 (최대 {MaxBriefingLineChars}자)");
                        break;
                }
            }
        }
        if (lines > MaxBriefingLines) problems.Add($"브리핑: 대사가 {lines}줄 (최대 {MaxBriefingLines}줄)");
        if (shown.Count > 0) problems.Add($"브리핑: 끝날 때 초상화 {string.Join(", ", shown.OrderBy(x => x))}번이 화면에 남음");
        return problems;
    }

    /// <summary>
    /// Units of players 1-8 standing where they cannot (T029): a unit whose middle is not on walkable tiles,
    /// a building not wholly on buildable tiles. Map-owned neutral units are the map's own and not checked.
    /// </summary>
    public static List<string> PlacementProblems(ChkDocument doc, PlacementGrid grid)
    {
        var problems = new List<string>();
        foreach (var u in ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>()))
        {
            // Resources are the map's (some maps give them to a player); we never place them.
            if (!MissionSpecBuilder.IsMapMakersPlayerUnit(u)) continue;   // players 1-8, not resources or start locations
            var (hw, hh, isB) = MissionSpecBuilder.Footprint(u.UnitId);
            if (!MissionSpecBuilder.TerrainAllows(grid, u.X, u.Y, hw, hh, isB))
                problems.Add($"P{u.Owner + 1} 유닛 {u.UnitId}이 ({u.X},{u.Y})에서 {(isB ? "지을 수 없는" : "걸을 수 없는")} 곳에 있음");
        }
        return problems;
    }

    // ---- the mission a few seconds in, before the player has done anything (T032) ----

    /// <summary>Seconds into the game the start check looks at.</summary>
    public const uint StartCheckSeconds = 10;

    private sealed record Cond(byte Type, byte Comparison, uint Group, uint Amount, ushort Unit, byte Resource, uint Location);
    private sealed record Act(byte Type, uint Time, uint First, uint Second, ushort Unit, byte Number);
    private sealed record Trig(List<Cond> Conds, List<Act> Acts, bool[] Players);

    private static List<Trig> ReadFullTriggers(byte[]? data)
    {
        var all = new List<Trig>();
        if (data == null) return all;
        for (int t = 0; t + 2400 <= data.Length; t += 2400)
        {
            var conds = new List<Cond>();
            for (int i = 0; i < 16; i++)
            {
                int o = t + i * 20;
                byte type = data[o + 15];
                if (type == 0) continue;
                conds.Add(new Cond(type, data[o + 14], BitConverter.ToUInt32(data, o + 4), BitConverter.ToUInt32(data, o + 8),
                    BitConverter.ToUInt16(data, o + 12), data[o + 16], BitConverter.ToUInt32(data, o)));
            }
            var acts = new List<Act>();
            for (int i = 0; i < 64; i++)
            {
                int o = t + 320 + i * 32;
                byte type = data[o + 26];
                if (type == 0) continue;
                acts.Add(new Act(type, BitConverter.ToUInt32(data, o + 12), BitConverter.ToUInt32(data, o + 16),
                    BitConverter.ToUInt32(data, o + 20), BitConverter.ToUInt16(data, o + 24), data[o + 27]));
            }
            var players = new bool[28];
            for (int p = 0; p < 28; p++) players[p] = data[t + 2372 + p] != 0;
            all.Add(new Trig(conds, acts, players));
        }
        return all;
    }

    /// <summary>
    /// Victory or defeat triggers that already hold <see cref="StartCheckSeconds"/> seconds in, before the
    /// player did anything: a survival mission whose countdown never started won at once (T032).
    /// Conditions it cannot judge without playing (bring, kills, …) count as not met.
    /// </summary>
    public static List<string> StartProblems(ChkDocument doc)
    {
        var problems = new List<string>();
        var trigs = ReadFullTriggers(doc.GetSectionData("TRIG"));
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());

        // What the opening (Always-only) triggers set: the countdown and each player's resources.
        uint? countdown = null;
        var ore = new uint[8];
        var gas = new uint[8];
        foreach (var t in trigs.Where(t => t.Conds.All(c => c.Type == 22)))
            foreach (var a in t.Acts)
            {
                if (a.Type == 14 && a.Number == 7) countdown = a.Time;
                if (a.Type == 26 && a.Number == 7 && a.First < 8)
                {
                    if (a.Unit is 0 or 2) ore[a.First] = a.Second;
                    if (a.Unit is 1 or 2) gas[a.First] = a.Second;
                }
            }
        long timerNow = countdown.HasValue ? Math.Max(0, (long)countdown.Value - StartCheckSeconds) : 0;

        static bool Compare(long value, byte comparison, long amount) => comparison switch
        {
            0 => value >= amount,
            1 => value <= amount,
            10 => value == amount,
            _ => false
        };
        var locations = Locations(doc);
        long Count(uint player, ushort unit, uint location = 0) => units.Count(u => u.Owner == player && IsOfType(u.UnitId, unit)
            && (location == 0 || (locations.TryGetValue(location, out var r) && r.Contains(u.X, u.Y))));

        for (int i = 0; i < trigs.Count; i++)
        {
            var t = trigs[i];
            bool victory = t.Acts.Any(a => a.Type == 1), defeat = t.Acts.Any(a => a.Type == 2);
            if (!victory && !defeat) continue;
            int owner = Array.FindIndex(t.Players, p => p);
            bool AllMet() => t.Conds.Count > 0 && t.Conds.All(c =>
            {
                uint player = c.Group == 13 && owner is >= 0 and < 8 ? (uint)owner : c.Group;
                return c.Type switch
                {
                    22 => true,                                                    // always
                    12 => Compare(StartCheckSeconds, c.Comparison, c.Amount),      // elapsed time
                    1 => Compare(timerNow, c.Comparison, c.Amount),               // countdown timer
                    2 => player < 8 && Compare(Count(player, c.Unit), c.Comparison, c.Amount), // command
                    3 => player < 8 && Compare(Count(player, c.Unit, c.Location), c.Comparison, c.Amount), // bring
                    4 => player < 8 && Compare(c.Resource switch                   // accumulate
                    {
                        0 => ore[player],
                        1 => gas[player],
                        _ => (long)ore[player] + gas[player]
                    }, c.Comparison, c.Amount),
                    _ => false
                };
            });
            if (AllMet())
                problems.Add($"트리거 {i + 1}: 시작 {StartCheckSeconds}초 만에 {(victory ? "승리" : "패배")} 조건이 이미 참"
                             + (countdown.HasValue ? "" : " (카운트다운 설정 없음)"));
        }
        return problems;
    }

    private static bool IsBuilding(ushort id) => id is >= 106 and <= 201 and not (176 or 177 or 178 or 188);
    private static bool IsOfType(ushort id, ushort group) => group switch
    {
        229 => true,                 // any unit
        230 => !IsBuilding(id),      // men
        231 => IsBuilding(id),       // buildings
        _ => id == group
    };

    private readonly record struct Rect(uint Left, uint Top, uint Right, uint Bottom)
    {
        public bool Contains(int x, int y) => x >= Left && x <= Right && y >= Top && y <= Bottom;
    }

    /// <summary>MRGN locations by 1-based number; empty ones left out.</summary>
    private static Dictionary<uint, Rect> Locations(ChkDocument doc)
    {
        var all = new Dictionary<uint, Rect>();
        byte[]? m = doc.GetSectionData("MRGN");
        if (m == null) return all;
        for (int i = 0; i + 20 <= m.Length; i += 20)
        {
            var r = new Rect(BitConverter.ToUInt32(m, i), BitConverter.ToUInt32(m, i + 4), BitConverter.ToUInt32(m, i + 8), BitConverter.ToUInt32(m, i + 12));
            if (r.Right > r.Left && r.Bottom > r.Top) all[(uint)(i / 20 + 1)] = r;
        }
        return all;
    }

    /// <summary>
    /// A timed raid (T036): its victory is "no buildings left in the enemy base" (bring at most 0 at a location).
    /// Every building that player starts with must be in that location (else it is not the base the objectives
    /// name), the player must start with the base in sight (a map revealer of theirs there), and when time
    /// running out loses, the limit is at least 15 minutes.
    /// </summary>
    public static List<string> RaidProblems(ChkDocument doc)
    {
        var problems = new List<string>();
        var trigs = ReadFullTriggers(doc.GetSectionData("TRIG"));
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        var locations = Locations(doc);
        int human = -1;
        foreach (var t in trigs.Where(t => t.Acts.Any(a => a.Type == 1)))
        {
            foreach (var c in t.Conds.Where(c => c.Type == 3 && c.Comparison == 1 && c.Amount == 0 && c.Unit == 231))
            {
                human = Array.FindIndex(t.Players, p => p);
                if (!locations.TryGetValue(c.Location, out var zone)) { problems.Add($"기습 목표 로케이션 {c.Location}이 비어 있음"); continue; }
                var mine = units.Where(u => u.Owner == c.Group && IsBuilding(u.UnitId)).ToList();
                if (mine.Count == 0) problems.Add($"기습 목표 P{c.Group + 1}의 건물이 없음 (시작하자마자 승리)");
                int outside = mine.Count(u => !zone.Contains(u.X, u.Y));
                if (outside > 0) problems.Add($"기습 목표 P{c.Group + 1}의 건물 {outside}개가 본진 로케이션 밖에 있음");
                if (!units.Any(u => u.Owner == human && u.UnitId == MissionSpecBuilder.UNIT_MAP_REVEALER && zone.Contains(u.X, u.Y)))
                    problems.Add($"기습 목표 P{c.Group + 1}의 본진을 비추는 맵 리빌러가 없음");
            }
        }
        if (human < 0) return problems;
        uint? countdown = trigs.Where(t => t.Conds.All(c => c.Type == 22)).SelectMany(t => t.Acts)
            .Where(a => a.Type == 14 && a.Number == 7).Select(a => (uint?)a.Time).FirstOrDefault();
        bool timeLoses = trigs.Any(t => t.Acts.Any(a => a.Type == 2) && t.Conds.Any(c => c.Type == 1));
        if (!timeLoses) problems.Add("기습: 시간이 다 되면 지는 트리거 없음");
        else if (countdown is null or < MissionSpecBuilder.MinRaidSeconds)
            problems.Add($"기습: 제한 시간 {countdown ?? 0}초 (최소 {MissionSpecBuilder.MinRaidSeconds}초)");
        return problems;
    }

    /// <summary>Whether the mission is won by clearing the buildings of a location (a timed raid, T036).</summary>
    public static bool HasRaidVictory(string scxPath)
    {
        var doc = ChkDocument.Parse(MpqArchive.Open(scxPath).ReadFile(@"staredit\scenario.chk"));
        return ReadFullTriggers(doc.GetSectionData("TRIG")).Any(t => t.Acts.Any(a => a.Type == 1)
            && t.Conds.Any(c => c.Type == 3 && c.Comparison == 1 && c.Amount == 0 && c.Unit == 231));
    }

    /// <summary>The mission types the pool check builds on every map.</summary>
    public static readonly string[] CheckedTypes = { "annihilation", "resource_quota", "survival", "timed_raid", "ally_rescue_defense" };

    /// <summary>
    /// A three-player mission (human, computer, rescue) with briefing lines, for checks. A rescue mission (T035) also
    /// has the allied computer base to defend in slot 2, as the compiler builds it.
    /// </summary>
    public static MissionSpecBuilder.MissionSpec SampleSpec(string baseMap, string missionType, string outputFile)
    {
        var spec = BaseSampleSpec(baseMap, missionType, outputFile);
        if (missionType == "ally_rescue_defense")
        {
            spec.Players.Add(new() { Slot = 2, Type = "Computer", Race = "Protoss", Color = 4, Force = 0, Corner = "Random", AiScript = "PMCx", Units =
            {
                new() { UnitId = 154 }, new() { UnitId = 64, Count = 4 },
                new() { UnitId = 156, Dx = 224, Dy = 0 }, new() { UnitId = 160, Dx = 0, Dy = 224 },
                new() { UnitId = 65, Count = 4, Dx = 160, Dy = 160 }
            } });
            spec.TypeConfig.AllyProtectSlot = 2;
            spec.TypeConfig.AllyProtectLabel = "동맹 기지";
        }
        return spec;
    }

    /// <summary>The built-in three-way conference for a scenario without a briefing cast, as briefing steps.</summary>
    public static List<MissionSpecBuilder.BriefingStep> SampleConferenceSteps()
    {
        var p = new ScenarioFactionDef { Id = "check_player", Name = "점검 연합군", Race = "Terran" };
        var e1 = new ScenarioFactionDef { Id = "check_swarm", Name = "점검 군체", Race = "Zerg", Leader = "여왕 점검" };
        var e2 = new ScenarioFactionDef { Id = "check_fleet", Name = "점검 함대", Race = "Protoss", Leader = "집행관 점검" };
        var sc = new ScenarioDefinition { Id = "check", Name = "점검", Factions = { p, e1, e2 } };
        var cast = ConferenceDirector.BuildCast(sc, "Terran", p, e1, e2, 1,
            new ConferenceDirector.Defaults("사령부", 106, "점검 영웅 Lv.3", 0), null, "Zerg", "Protoss");
        var plan = ConferenceDirector.MakePlan("three_way", "three_way_choice", cast, "hostile", false);
        var facts = new BriefingDirector.Facts { Node = "점검 고원", PlayerFaction = p.Name, Enemy1 = e1.Name, Enemy2 = e2.Name, Ally = p.Name, Minutes = 11 };
        return ConferenceDirector.ToSteps(ConferenceDirector.Builtin(plan, facts), plan);
    }

    private static MissionSpecBuilder.MissionSpec BaseSampleSpec(string baseMap, string missionType, string outputFile) => new()
    {
        MissionId = "CHECK",
        Title = "점검 미션",
        Description = "공식 맵 점검",
        OutputFile = outputFile,
        MissionType = missionType,
        BaseMap = baseMap,
        StripResources = false,   // the real path keeps the map's resources, which also take room (T029)
        Objectives = { "적 기지를 모두 파괴하십시오." },
        // The biggest conference there is (three factions, four portraits; T035), as the compiler makes it.
        Briefing = { Steps = SampleConferenceSteps() },
        Forces = { new() { Name = "아군", Allied = true }, new() { Name = "적" }, new() { Name = "구조 대상" } },
        Players =
        {
            // A base with buildings and squads around it, as generated missions have, so the terrain is put to the test.
            new() { Slot = 0, Type = "Human", Race = "Terran", Force = 0, Corner = "Random", Units =
            {
                new() { UnitId = 106 }, new() { UnitId = 7, Count = 6 },
                new() { UnitId = 111, Dx = 224, Dy = 0 }, new() { UnitId = 109, Dx = 0, Dy = 224 }, new() { UnitId = 125, Dx = 288, Dy = 288 },
                new() { UnitId = 0, Count = 12, Dx = 160, Dy = 160, PerRow = 4, SpacingX = 32, SpacingY = 32 },
                new() { UnitId = 2, Count = 3, Dx = 384, Dy = 192 },
                new() { UnitId = 1, Count = 2, Dx = 1024, Dy = 1024 }   // an outpost far out: when there is no room there, near the start
            } },
            new() { Slot = 1, Type = "Computer", Race = "Zerg", Force = 1, Corner = "Random", AiScript = "ZMCx", Units =
            {
                new() { UnitId = 131 }, new() { UnitId = 41, Count = 6 },
                new() { UnitId = 142, Dx = 224, Dy = 0 }, new() { UnitId = 146, Dx = 288, Dy = 288 },
                new() { UnitId = 37, Count = 12, Dx = 160, Dy = 160, PerRow = 4, SpacingX = 32, SpacingY = 32 },
                new() { UnitId = 38, Count = 4, Dx = 384, Dy = 192 }
            } },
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
                        problems = Problems(path, Path.Combine(poolDir, map));
                        if (type == "timed_raid" && !HasRaidVictory(path)) problems.Add("기습: 본진 건물 승리 조건(로케이션) 없음");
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
        Console.WriteLine(PlacementGrid.TilesetDir() == null
            ? "[미션 점검] 타일셋 파일이 없어 지형 배치는 점검하지 않았습니다 (SCI_TILESET_DIR 또는 work/tilesets)."
            : "[미션 점검] 지형 배치 점검 포함");
        Console.WriteLine($"[미션 점검] 맵 {maps.Count}개 × 미션 {CheckedTypes.Length}종 = {built}개 중 문제 {failed}개 (맵 {failedMaps.Count}개)");
        return failed == 0 && maps.Count > 0 ? 0 : 1;
    }
}
