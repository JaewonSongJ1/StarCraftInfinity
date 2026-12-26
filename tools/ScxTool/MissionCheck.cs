using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;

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
    private const byte BrPlayWav = 2, BrTextMessage = 3, BrObjectives = 4, BrTransmission = 8;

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

        problems.AddRange(BuildingCreateProblems(doc.GetSectionData("TRIG")));
        problems.AddRange(VictoryCodeProblems(doc, strings));

        var brief = ReadTriggers(doc.GetSectionData("MBRF"));
        var briefActions = brief.SelectMany(t => t).ToList();
        if (!briefActions.Any(a => a.Type == BrObjectives)) problems.Add("브리핑의 미션 목표 없음");
        foreach (var a in briefActions)
        {
            if (a.Type is BrTextMessage or BrObjectives or BrTransmission) CheckString($"브리핑 글({a.Type})", a.Text);
            if (a.Type is BrPlayWav or BrTransmission) CheckString("브리핑 소리", a.Wav);
        }

        problems.AddRange(BriefingProblems(doc, strings));
        problems.AddRange(StartProblems(doc));
        problems.AddRange(RaidProblems(doc));
        problems.AddRange(GridProblems(doc));
        problems.AddRange(SpotProblems(doc, strings));

        byte[]? sprp = doc.GetSectionData("SPRP");
        if (sprp == null || sprp.Length < 2) problems.Add("맵 이름(SPRP) 없음");
        else CheckString("맵 이름", BitConverter.ToUInt16(sprp, 0));

        var grid = PlacementGrid.Compute(doc, PlacementGrid.TilesetDir());
        // Units the map maker gave players 1-8 are removed when the mission is built (T030).
        // Same serial, type, spot and owner: a unit we place may stand where a removed one stood (a CC on its start).
        var mapOwn = new HashSet<(uint, ushort, ushort, ushort, byte)>();
        List<(int X, int Y)>? baseStarts = null;
        if (baseMapPath != null)
        {
            var baseDoc = ChkDocument.Parse(MpqArchive.Open(baseMapPath).ReadFile(@"staredit\scenario.chk"));
            problems.AddRange(StringNumberProblems(StrxTable.Effective(baseDoc), strings));
            var baseUnits = ChkUnit.ParseAll(baseDoc.GetSectionData("UNIT") ?? Array.Empty<byte>());
            foreach (var u in baseUnits.Where(MissionSpecBuilder.IsMapMakersPlayerUnit)) mapOwn.Add((u.Serial, u.UnitId, u.X, u.Y, u.Owner));
            int left = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>()).Count(u => mapOwn.Contains((u.Serial, u.UnitId, u.X, u.Y, u.Owner)));
            if (left > 0) problems.Add($"원본 맵의 플레이어 유닛이 {left}개 남음");
            baseStarts = MissionSpecBuilder.PlayableStarts(baseUnits).Select(u => ((int)u.X, (int)u.Y)).ToList();
        }
        problems.AddRange(StartMarkProblems(doc, baseStarts));
        // T058: with the base map's terrain layers v2, the placement check on the layers (overlaps, power, creep,
        // ground reached, mining paths, wave paths); without, the tile check as before
        byte[] dimP = doc.GetSectionData("DIM ") ?? new byte[] { 128, 0, 128, 0 };
        var layers = MissionLayers.For(baseMapPath, BitConverter.ToUInt16(dimP, 0), BitConverter.ToUInt16(dimP, 2));
        if (layers != null) problems.AddRange(layers.Problems(doc));
        else if (grid != null) problems.AddRange(PlacementProblems(doc, grid, MissionLayers.FromMission(doc)));
        return problems;
    }

    /// <summary>
    /// T199: the neutral player's start marks: none on a player's start, and with the base map's playable starts, one
    /// mark on each start no player stands on, exactly on it, and none elsewhere. A mission built before T199 has no marks and no rule.
    /// </summary>
    public static List<string> StartMarkProblems(ChkDocument doc, IReadOnlyList<(int X, int Y)>? baseStarts)
    {
        var problems = new List<string>();
        var starts = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>()).Where(u => u.UnitId == MissionSpecBuilder.UNIT_START_LOCATION).ToList();
        var marks = starts.Where(u => u.Owner == MissionSpecBuilder.NeutralPlayer).ToList();
        if (marks.Count == 0) return problems;
        var players = starts.Where(u => u.Owner < 8).ToList();
        foreach (var m in marks.Where(m => players.Any(p => MissionSpecBuilder.OnStart(p, (m.X, m.Y)))))
            problems.Add($"중립 시작 위치 표시({m.X},{m.Y})가 플레이어 시작 위치와 겹침");
        if (baseStarts == null) return problems;
        foreach (var s in baseStarts)
        {
            int n = marks.Count(m => m.X == s.X && m.Y == s.Y);
            if (n == 0 && !players.Any(p => MissionSpecBuilder.OnStart(p, s))) problems.Add($"원본 맵의 시작 위치({s.X},{s.Y})에 표시가 없음");
            else if (n > 1) problems.Add($"원본 맵의 시작 위치({s.X},{s.Y})에 중립 표시가 {n}개");
        }
        foreach (var m in marks.Where(m => !baseStarts.Any(s => m.X == s.X && m.Y == s.Y)))
            problems.Add($"중립 시작 위치 표시({m.X},{m.Y})가 원본 맵의 시작 위치에 있지 않음");
        return problems;
    }

    /// <summary>
    /// Buildings as the game places them (T085): every building of players 1-8 on the tile grid (its top-left corner on
    /// a 32px line; a pre-placed building off it had to be lifted and landed before it took an add-on), and the add-on
    /// spot of a command center, factory, starport or science facility (2x2 tiles right of it, along its bottom edge)
    /// with no other unit in it. Start locations and map revealers are not units in the game and do not count.
    /// </summary>
    public static List<string> GridProblems(ChkDocument doc)
    {
        var problems = new List<string>();
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        bool Counts(ChkUnit u) => u.UnitId != MissionSpecBuilder.UNIT_START_LOCATION && u.UnitId != MissionSpecBuilder.UNIT_MAP_REVEALER;
        int off = 0;
        foreach (var u in units.Where(u => u.Owner < 8 && Counts(u)))
        {
            var (hw, hh, isB) = MissionSpecBuilder.Footprint(u.UnitId);
            if (!isB) continue;
            if (!MissionLayers.Aligned(u.X, u.Y, hw, hh) && off++ < 10) problems.Add($"P{u.Owner + 1} 건물 {u.UnitId}이 ({u.X},{u.Y})에서 타일 격자 밖에 있음");
            if (!MissionLayers.HasAddon(u.UnitId)) continue;
            var (ax, ay) = MissionLayers.AddonTile(u.X, u.Y, hw, hh);
            int l = ax * 32, t = ay * 32, r = l + 64, b = t + 64;
            foreach (var q in units)
            {
                if (ReferenceEquals(q, u) || !Counts(q)) continue;
                var (qw, qh, _) = MissionSpecBuilder.Footprint(q.UnitId);
                if (q.X - qw < r && q.X + qw > l && q.Y - qh < b && q.Y + qh > t)
                    problems.Add($"P{u.Owner + 1} 건물 {u.UnitId}({u.X},{u.Y})의 애드온 자리에 P{q.Owner + 1} 유닛 {q.UnitId}({q.X},{q.Y})");
            }
        }
        if (off > 10) problems.Add($"타일 격자 밖 건물: 그 밖에 {off - 10}개");
        return problems;
    }

    /// <summary>
    /// The spots the triggers use stay clear of enemy buildings (T091): a wave starting point (Wave_n, its units
    /// appear there) and the support squad's spot (Support_Squad, the player brings units there to join it).
    /// Enemy: a computer not on the human's force.
    /// </summary>
    public static List<string> SpotProblems(ChkDocument doc, StrxTable strings)
    {
        var problems = new List<string>();
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        byte[] ownr = doc.GetSectionData("OWNR") ?? new byte[12];
        byte[] forc = doc.GetSectionData("FORC") ?? new byte[20];
        int human = Array.IndexOf(ownr, (byte)6);
        if (human < 0) return problems;
        byte[] m = doc.GetSectionData("MRGN") ?? Array.Empty<byte>();
        for (int i = 0; i + 20 <= m.Length; i += 20)
        {
            string name = strings.Get(BitConverter.ToUInt16(m, i + 16));
            if (!name.StartsWith("Wave_") && name != "Support_Squad") continue;
            int l = (int)BitConverter.ToUInt32(m, i), t = (int)BitConverter.ToUInt32(m, i + 4), r = (int)BitConverter.ToUInt32(m, i + 8), b = (int)BitConverter.ToUInt32(m, i + 12);
            if (r <= l || b <= t) continue;
            foreach (var u in units)
            {
                if (u.Owner >= 8 || ownr[u.Owner] != 5 || forc[u.Owner] == forc[human]) continue;
                var (hw, hh, isB) = MissionSpecBuilder.Footprint(u.UnitId);
                if (isB && u.X - hw < r && u.X + hw > l && u.Y - hh < b && u.Y + hh > t)
                    problems.Add($"{name} 자리에 P{u.Owner + 1} 건물 {u.UnitId}({u.X},{u.Y})");
            }
        }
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
    // T056: a line is one transmission, so up to about 60 fit in the briefing trigger.
    // T086: one speaker's turn is one line of up to ConferenceDirector.MaxLineChars, after "name: " (at most
    // BriefingSpeakerChars with the colon and space).
    public const int BriefingSpeakerChars = 32;
    public const int MaxBriefingLines = 62, MaxBriefingLineChars = ConferenceDirector.MaxLineChars + BriefingSpeakerChars;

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
                    case BrTransmission:
                        if (!shown.Contains(slot)) problems.Add($"브리핑: 화면에 없는 초상화 {slot}번이 말함");
                        if (BitConverter.ToUInt32(data, o + 8) == 0) problems.Add("브리핑: 소리 없는 대사");
                        goto case BrTextMessage;
                    case BrTextMessage:
                    {
                        lines++;
                        string text = strings.Get((int)BitConverter.ToUInt32(data, o + 4)) ?? "";
                        // T083: the briefing waits for a transmission's Time field, and for the Wait after a text line
                        uint held = type == BrTransmission ? BitConverter.ToUInt32(data, o + 12)
                            : i + 1 < 64 && data[o + 32 + 26] == 1 ? BitConverter.ToUInt32(data, o + 32 + 12) : 0;
                        uint need = BriefingTiming.ReadingMs(text);
                        if (held < need) problems.Add($"브리핑: 읽을 시간이 모자란 대사 {held}ms (최소 {need}ms)");
                        int visible = text.Count(c => c >= ' ');
                        if (visible > MaxBriefingLineChars) problems.Add($"브리핑: 대사가 {visible}자 (최대 {MaxBriefingLineChars}자)");
                        break;
                    }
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
    /// <param name="fine">The mission's own layers (T125), when the tileset files are here: a unit the tile grid calls
    /// off the ground but that stands on the walkable part of a cliff-edge tile, as the builder places by mini-tiles, is fine.</param>
    public static List<string> PlacementProblems(ChkDocument doc, PlacementGrid grid, MissionLayers? fine = null)
    {
        var problems = new List<string>();
        foreach (var u in ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>()))
        {
            // Resources are the map's (some maps give them to a player); we never place them.
            if (!MissionSpecBuilder.IsMapMakersPlayerUnit(u)) continue;   // players 1-8, not resources or start locations
            var (hw, hh, isB) = MissionSpecBuilder.Footprint(u.UnitId);
            if (!MissionSpecBuilder.TerrainAllows(grid, u.X, u.Y, hw, hh, isB) && !(!isB && fine != null && fine.UnitStands(u.X, u.Y, hw, hh)))
                problems.Add($"P{u.Owner + 1} 유닛 {u.UnitId}이 ({u.X},{u.Y})에서 {(isB ? "지을 수 없는" : "걸을 수 없는")} 곳에 있음");
        }
        return problems;
    }

    /// <summary>
    /// T184: a building made by trigger during the game (Create Unit of a building) must not repeat (Preserve Trigger: a
    /// failed Create Unit shows the game's error text each time) and must wait until its spot is empty: a condition "no
    /// unit (Any unit) of that player in that location" for every player the trigger checks there, at least one.
    /// </summary>
    /// <summary>T192: one trigger that wins: how it shows the victory code before its Victory.</summary>
    public sealed record WinTrigger(int Index, bool SetsWonFirst, bool GuardedByWon, int CodeLines, int CodeLinesWithBeep, bool CodesBeforeVictory, uint CodeGapMs, bool CountsInOrder = true);

    /// <summary>T192: the victory code a mission shows (0 none), its winning triggers, and what breaks the rules.</summary>
    public sealed record VictoryCodeReport(int Code, List<WinTrigger> Wins, List<string> Problems);

    /// <summary>The code's line: T196 "승리 코드 알림(2/5) : 1234" with its count, or the T192 line of maps made before it
    /// (still on the web), "다음 진행을 위한 승리 코드 : 1234", without one.</summary>
    private static readonly System.Text.RegularExpressions.Regex CodeLine = new(@"승리 코드 알림\((\d+)/(\d+)\) : (\d{4})|다음 진행을 위한 승리 코드 : (\d{4})");

    /// <summary>
    /// T192: the victory code as a player meets it: every trigger with Victory sets the won switch first and shows the code
    /// VictoryCodeTimes times before the Victory, each line right after a sound (or, in a mission with no code, none);
    /// one code in the map; the code nowhere else (no other trigger, briefing, objectives or map name and description); and
    /// every Defeat and every other trigger with a text only while the won switch is clear, so nothing comes after a win.
    /// </summary>
    public static VictoryCodeReport VictoryCodeOf(ChkDocument doc, StrxTable strings)
    {
        var problems = new List<string>();
        var wins = new List<WinTrigger>();
        var codes = new HashSet<int>();
        System.Text.RegularExpressions.Match Line(uint id) => CodeLine.Match(id == 0 ? "" : strings.Get((int)id) ?? "");
        int CodeIn(uint id)
        {
            var m = Line(id);
            return !m.Success ? 0 : int.Parse(m.Groups[3].Success ? m.Groups[3].Value : m.Groups[4].Value);
        }
        // T196: the n-th line (from 1) says n/VictoryCodeTimes; a T192 line has no count and passes
        bool CountIs(uint id, int n)
        {
            var m = Line(id);
            return !m.Groups[1].Success || (m.Groups[1].Value == n.ToString() && m.Groups[2].Value == MissionSpecBuilder.VictoryCodeTimes.ToString());
        }
        bool Mentions(uint id) => id != 0 && (strings.Get((int)id) ?? "").Contains("승리 코드", StringComparison.Ordinal);
        byte[] trig = doc.GetSectionData("TRIG") ?? Array.Empty<byte>();
        for (int t = 0, n = 0; t + 2400 <= trig.Length; t += 2400, n++)
        {
            bool guarded = false, opening = true;
            for (int c = 0; c < 16; c++)
            {
                int o = t + c * 20;
                if (trig[o + 15] == 11 && trig[o + 16] == MissionSpecBuilder.WonSwitch && trig[o + 14] == 3) guarded = true;
                if (trig[o + 15] != 0 && trig[o + 15] != 22) opening = false;   // Always only: runs at the start, before any win
            }
            var acts = new List<(byte Type, uint Text, uint Wav, uint Time, uint Group2, byte Number)>();
            for (int i = 0; i < 64; i++)
            {
                int o = t + 320 + i * 32;
                byte type = trig[o + 26];
                if (type == 0) continue;
                acts.Add((type, BitConverter.ToUInt32(trig, o + 4), BitConverter.ToUInt32(trig, o + 8), BitConverter.ToUInt32(trig, o + 12),
                    BitConverter.ToUInt32(trig, o + 20), trig[o + 27]));
            }
            int victory = acts.FindIndex(a => a.Type == ActVictory);
            int lines = 0, beeped = 0, after = 0;
            uint gap = 0;
            bool inOrder = true;
            for (int i = 0; i < acts.Count; i++)
            {
                if (acts[i].Type != ActDisplayText || CodeIn(acts[i].Text) == 0) continue;
                codes.Add(CodeIn(acts[i].Text));
                lines++;
                if (!CountIs(acts[i].Text, lines)) inOrder = false;
                if (i > 0 && acts[i - 1].Type == ActPlayWav) beeped++;
                if (victory < 0 || i > victory) after++;
                if (i + 1 < acts.Count && acts[i + 1].Type == 4) gap = gap == 0 ? acts[i + 1].Time : Math.Min(gap, acts[i + 1].Time);
            }
            if (victory < 0)
            {
                if (lines > 0) problems.Add($"트리거 {n + 1}: 이기지 않는 트리거에 승리 코드");
                bool risky = acts.Any(a => a.Type == 2) || acts.Any(a => a.Type == ActDisplayText);
                if (risky && !guarded && !opening) problems.Add($"트리거 {n + 1}: 패배나 글이 이긴 뒤에도 나올 수 있음 (승리 스위치 조건 없음)");
                continue;
            }
            bool setsFirst = acts.Count > 0 && acts[0].Type == 13 && acts[0].Group2 == MissionSpecBuilder.WonSwitch && acts[0].Number == 4;
            wins.Add(new WinTrigger(n, setsFirst, guarded, lines, beeped, after == 0, gap, inOrder));
            if (!setsFirst) problems.Add($"트리거 {n + 1}: 승리 트리거가 승리 스위치를 먼저 켜지 않음");
        }
        int code = codes.Count == 1 ? codes.First() : 0;
        if (codes.Count > 1) problems.Add($"승리 코드가 여러 개: {string.Join(", ", codes)}");
        foreach (var w in wins)
        {
            if (code == 0 ? w.CodeLines != 0 : w.CodeLines != MissionSpecBuilder.VictoryCodeTimes)
                problems.Add($"트리거 {w.Index + 1}: 승리 코드 {w.CodeLines}번 (맞는 수 {(code == 0 ? 0 : MissionSpecBuilder.VictoryCodeTimes)})");
            if (w.CodeLinesWithBeep != w.CodeLines) problems.Add($"트리거 {w.Index + 1}: 소리 없이 나오는 승리 코드 {w.CodeLines - w.CodeLinesWithBeep}번");
            if (!w.CodesBeforeVictory) problems.Add($"트리거 {w.Index + 1}: 승리 코드가 Victory 뒤에 있음");
            if (!w.CountsInOrder) problems.Add($"트리거 {w.Index + 1}: 승리 코드 알림의 순번이 1/{MissionSpecBuilder.VictoryCodeTimes}부터 차례대로가 아님");
        }
        foreach (var a in ReadTriggers(doc.GetSectionData("MBRF")).SelectMany(x => x))
            if (Mentions(a.Text)) problems.Add("브리핑에 승리 코드");
        byte[]? sprp = doc.GetSectionData("SPRP");
        if (sprp != null && sprp.Length >= 4 && (Mentions(BitConverter.ToUInt16(sprp, 0)) || Mentions(BitConverter.ToUInt16(sprp, 2))))
            problems.Add("맵 이름이나 설명에 승리 코드");
        for (int t = 0; t + 2400 <= trig.Length; t += 2400)
            for (int i = 0; i < 64; i++)
            {
                int o = t + 320 + i * 32;
                if (trig[o + 26] == ActSetObjectives && Mentions(BitConverter.ToUInt32(trig, o + 4))) problems.Add("임무 목표에 승리 코드");
            }
        return new VictoryCodeReport(code, wins, problems);
    }

    public static List<string> VictoryCodeProblems(ChkDocument doc, StrxTable strings) => VictoryCodeOf(doc, strings).Problems;

    public static List<string> BuildingCreateProblems(byte[]? trig)
    {
        var problems = new List<string>();
        if (trig == null) return problems;
        // (a building's spot gets one trigger that makes it: a failure with the spot empty would fail again)
        var made = new Dictionary<(ushort, uint), int>();
        for (int t = 0; t + 2400 <= trig.Length; t += 2400)
        {
            bool preserved = false;
            var creates = new List<(ushort Unit, uint Loc)>();
            for (int i = 0; i < 64; i++)
            {
                int o = t + 320 + i * 32;
                byte type = trig[o + 26];
                if (type == 3) preserved = true;
                ushort uid = BitConverter.ToUInt16(trig, o + 24);
                if (type == 44 && uid < 228 && MissionSpecBuilder.Footprint(uid).IsBuilding) creates.Add((uid, BitConverter.ToUInt32(trig, o)));
            }
            foreach (var (uid, loc) in creates)
            {
                made[(uid, loc)] = made.GetValueOrDefault((uid, loc)) + 1;
                if (preserved) problems.Add($"건물 {uid}을 만드는 트리거가 되풀이됨(로케이션 {loc}): 실패하면 게임 오류 문구가 계속 뜬다");
                bool empty = false;
                for (int i = 0; i < 16; i++)
                {
                    int o = t + i * 20;
                    if (trig[o + 15] == 3 && trig[o + 14] == 1 && BitConverter.ToUInt32(trig, o + 8) == 0
                        && BitConverter.ToUInt16(trig, o + 12) == 229 && BitConverter.ToUInt32(trig, o) == loc) empty = true;
                }
                if (!empty) problems.Add($"건물 {uid}을 그 자리가 비었는지 보지 않고 만듦(로케이션 {loc})");
            }
        }
        foreach (var ((uid, loc), n) in made)
            if (n > 1) problems.Add($"건물 {uid}을 한 자리에서 {n}번 만들려 함(로케이션 {loc}): 실패하면 오류 문구가 그만큼 뜬다");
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
                    11 => c.Comparison == 3,                                      // switch (all clear at the start; T192)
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
                // The main base only (T052): buildings within the raid radius of its main HQ (the HQ in the location
                // nearest that player's start; else the start itself); outposts are not the target.
                var ownStart = units.FirstOrDefault(u => u.Owner == c.Group && u.UnitId == MissionSpecBuilder.UNIT_START_LOCATION);
                var start = (ownStart == null ? null : units.Where(u => u.Owner == c.Group && HqIds.Contains(u.UnitId) && zone.Contains(u.X, u.Y))
                                .OrderBy(u => Math.Abs(u.X - ownStart.X) + Math.Abs(u.Y - ownStart.Y)).FirstOrDefault()) ?? ownStart;
                var mine = units.Where(u => u.Owner == c.Group && IsBuilding(u.UnitId)
                    && (start == null || Math.Abs(u.X - start.X) + Math.Abs(u.Y - start.Y) <= MissionSpecBuilder.RaidMainRadius)).ToList();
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

    /// <summary>What a mission's enemy computers start with, counted from the map (T052).</summary>
    public sealed class ForceCount
    {
        public int Buildings { get; set; }
        public int Defense { get; set; }
        public int Army { get; set; }
        public int Bases { get; set; }
        public int Workers { get; set; }
        public int Squads { get; set; }
        public int LargestSquad { get; set; }
        public double FarShare { get; set; }
        /// <summary>Patrol orders (T119).</summary>
        public int Patrols { get; set; }
        public int FarTiles { get; set; }
        public double NearestTiles { get; set; }
        public double NearestDefenseTiles { get; set; }
        /// <summary>By the ground path from the player's start (T058, with terrain layers v2; null without): the nearest enemy (tiles; 999 none reachable), and the share beyond the far radius.</summary>
        public double? NearestPathTiles { get; set; }
        public double? FarSharePath { get; set; }
        public int EnemyFactions { get; set; }
        public int PlayerArmy { get; set; }
        public int PlayerWorkers { get; set; }
        public int PlayerDefense { get; set; }
        public int Waves { get; set; }
        /// <summary>Enemy HQ buildings, every one (Bases counts the places: HQs within 12 tiles of each other are one base).</summary>
        public int Hqs { get; set; }
        /// <summary>The enemy computers' races, by slot (Zerg/Terran/Protoss).</summary>
        public string EnemyRaces { get; set; } = "";
        /// <summary>Enemy protoss buildings outside every power field of their owner's pylons (8 by 5 tiles).</summary>
        public int Unpowered { get; set; }
        /// <summary>The nearest wave starting point (its location's centre) to the player's start, in tiles (999 without waves).</summary>
        public double NearestWaveTiles { get; set; } = 999;
        /// <summary>Wave orders that are not attack (order 2).</summary>
        public int WaveOrdersNotAttack { get; set; }
        public override string ToString() =>
            $"건물 {Buildings} · 방어 {Defense} · 병력 {Army} (무리 {Squads}, 최대 {LargestSquad}) · 본부 {Bases} · {FarTiles}타일 밖 {FarShare:P0} · 가장 가까운 적 {NearestTiles:F0}타일";
    }

    private static readonly HashSet<ushort> HqIds = new() { 106, 131, 132, 133, 154 };

    /// <summary>
    /// The far radius capped by the nearest enemy main base (DifficultyRules.FarTilesFor), as the builder had it:
    /// the enemy HQ nearest that enemy's start, or the start itself when it has none.
    /// </summary>
    private static int EnemyStartFar(List<ChkUnit> units, byte[] ownr, byte[] forc, int shortSide, int farTiles)
    {
        int human = Array.IndexOf(ownr, (byte)6);
        var hs = units.FirstOrDefault(u => u.UnitId == MissionSpecBuilder.UNIT_START_LOCATION && u.Owner == human);
        if (hs == null) return farTiles;
        var es = units.Where(u => u.UnitId == MissionSpecBuilder.UNIT_START_LOCATION && u.Owner < 8 && ownr[u.Owner] == 5 && forc[u.Owner] != forc[human]).ToList();
        if (es.Count == 0) return farTiles;
        double Dist(ChkUnit a, ChkUnit b) => Math.Sqrt(Math.Pow(a.X - b.X, 2) + Math.Pow(a.Y - b.Y, 2));
        double d = es.Min(s => Dist(units.Where(u => u.Owner == s.Owner && HqIds.Contains(u.UnitId)).OrderBy(u => Dist(u, s)).FirstOrDefault() ?? s, hs)) / 32.0;
        return DifficultyRules.FarTilesFor(48, 24, shortSide, d) is int f && f < farTiles ? f : farTiles;
    }

    /// <summary>Counts the enemy forces of a built mission: the computers not on the human's force.</summary>
    public static ForceCount CountForces(string scxPath, JsonObject? rules, int farTiles = 0, bool enemyStartFar = true, MissionLayers? layers = null)
    {
        var doc = ChkDocument.Parse(MpqArchive.Open(scxPath).ReadFile(@"staredit\scenario.chk"));
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        byte[] dim = doc.GetSectionData("DIM ") ?? new byte[] { 128, 0, 128, 0 };
        int shortSide = Math.Min(BitConverter.ToUInt16(dim, 0), BitConverter.ToUInt16(dim, 2));
        if (farTiles <= 0) farTiles = DifficultyRules.FarTiles(48, 24, shortSide);
        byte[] ownr = doc.GetSectionData("OWNR") ?? new byte[12];
        byte[] side = doc.GetSectionData("SIDE") ?? new byte[12];
        byte[] forc = doc.GetSectionData("FORC") ?? new byte[20];
        if (enemyStartFar) farTiles = Math.Min(farTiles, EnemyStartFar(units, ownr, forc, shortSide, farTiles));
        int human = Array.IndexOf(ownr, (byte)6);
        var enemies = Enumerable.Range(0, 8).Where(s => ownr[s] == 5 && forc[s] != forc[Math.Max(0, human)]).ToHashSet();
        string RaceOf(int s) => side[s] switch { 0 => "Zerg", 2 => "Protoss", _ => "Terran" };
        var armyIds = new Dictionary<int, HashSet<int>>();
        foreach (int s in enemies.Append(Math.Max(0, human)))
            armyIds[s] = new[] { "t1", "t2", "t3" }.SelectMany(t => DifficultyRules.TechUnits(rules, RaceOf(s), t)).ToHashSet();
        // T180: a sieged tank (placed by an enemy main) is the siege tank of the tech tiers
        foreach (var ids in armyIds.Values) if (ids.Contains(5)) ids.Add(EnemyForces.SiegeTankSieged);
        var start = units.FirstOrDefault(u => u.UnitId == 214 && u.Owner == human);
        (int X, int Y) hp = start != null ? (start.X, start.Y) : (0, 0);
        double Tiles(ChkUnit u) => Math.Sqrt(Math.Pow(u.X - hp.X, 2) + Math.Pow(u.Y - hp.Y, 2)) / 32.0;

        var mine = units.Where(u => enemies.Contains(u.Owner) && u.UnitId != 214).ToList();
        var c = new ForceCount { EnemyFactions = enemies.Count, EnemyRaces = string.Join("/", enemies.OrderBy(s => s).Select(RaceOf)) };
        var army = new List<ChkUnit>();
        foreach (var u in mine)
        {
            if (MissionSpecBuilder.Footprint(u.UnitId).IsBuilding)
            {
                if (EnemyForces.IsDefense(u.UnitId)) c.Defense++; else c.Buildings++;
                if (HqIds.Contains(u.UnitId)) c.Hqs++;
                if (MissionSpecBuilder.NeedsPower(u.UnitId) && !mine.Any(q => q.Owner == u.Owner && q.UnitId == EnemyForces.Pylon
                        && MissionSpecBuilder.InPowerField(u.X, u.Y, q.X, q.Y, MissionSpecBuilder.PowerCheckRx, MissionSpecBuilder.PowerCheckRy)))
                    c.Unpowered++;
            }
            else if (u.UnitId is 7 or 41 or 64) c.Workers++;
            else if (armyIds[u.Owner].Contains(u.UnitId)) { c.Army++; army.Add(u); }
        }
        // bases: the places with an HQ (a zerg base has more hatcheries than one)
        var hqs = mine.Where(u => HqIds.Contains(u.UnitId)).ToList();
        var hqSeen = new HashSet<ChkUnit>();
        foreach (var h in hqs)
        {
            if (!hqSeen.Add(h)) continue;
            c.Bases++;
            var q = new Queue<ChkUnit>(new[] { h });
            while (q.Count > 0)
            {
                var x = q.Dequeue();
                foreach (var y in hqs.Where(y => y.Owner == x.Owner && !hqSeen.Contains(y) && Math.Abs(y.X - x.X) <= 12 * 32 && Math.Abs(y.Y - x.Y) <= 12 * 32))
                { hqSeen.Add(y); q.Enqueue(y); }
            }
        }
        var placed = mine.Where(u => u.UnitId is not (7 or 41 or 64)).ToList();
        c.FarShare = placed.Count == 0 ? 1 : placed.Count(u => Tiles(u) > farTiles) / (double)placed.Count;
        c.FarTiles = farTiles;
        c.NearestTiles = placed.Count == 0 ? 999 : placed.Min(Tiles);
        int startK = layers != null && start != null ? layers.StartIndexAt(start.X, start.Y) : -1;
        if (startK >= 0)
        {
            double PathOf(ChkUnit u) => Math.Min(999, layers!.PathTiles(startK, u.X, u.Y));
            c.NearestPathTiles = placed.Count == 0 ? 999 : placed.Min(PathOf);
            c.FarSharePath = placed.Count == 0 ? 1 : placed.Count(u => PathOf(u) > farTiles) / (double)placed.Count;
        }
        var defs = mine.Where(u => EnemyForces.IsDefense(u.UnitId)).ToList();
        c.NearestDefenseTiles = defs.Count == 0 ? 999 : defs.Min(Tiles);
        // squads: combat units of a slot linked within 6 tiles, three or more
        var seen = new HashSet<ChkUnit>();
        foreach (var u in army)
        {
            if (!seen.Add(u)) continue;
            var queue = new Queue<ChkUnit>(new[] { u });
            int size = 0;
            while (queue.Count > 0)
            {
                var x = queue.Dequeue(); size++;
                foreach (var y in army.Where(y => y.Owner == x.Owner && !seen.Contains(y) && Math.Abs(y.X - x.X) <= 192 && Math.Abs(y.Y - x.Y) <= 192))
                { seen.Add(y); queue.Enqueue(y); }
            }
            if (size >= 3) { c.Squads++; c.LargestSquad = Math.Max(c.LargestSquad, size); }
        }
        if (human >= 0)
            foreach (var u in units.Where(u => u.Owner == human))
            {
                if (EnemyForces.IsDefense(u.UnitId)) c.PlayerDefense++;
                else if (u.UnitId is 7 or 41 or 64) c.PlayerWorkers++;
                else if (armyIds[human].Contains(u.UnitId)) c.PlayerArmy++;
            }
        byte[] trig = doc.GetSectionData("TRIG") ?? Array.Empty<byte>();
        byte[] mrgn = doc.GetSectionData("MRGN") ?? Array.Empty<byte>();
        for (int t = 0; t + 2400 <= trig.Length; t += 2400)
        {
            bool wave = false;
            for (int k = 0; k < 64; k++)
            {
                int a = t + 320 + k * 32;
                if (trig[a + 26] != 46) continue;
                if (trig[a + 27] == 1) { c.Patrols++; continue; }   // a patrol order (T119), not a wave
                wave = true;
                if (trig[a + 27] != 2) c.WaveOrdersNotAttack++;
                // its starting point: the order's source location (1-based)
                int loc = (int)BitConverter.ToUInt32(trig, a);
                int o = (loc - 1) * 20;
                if (loc >= 1 && o + 16 <= mrgn.Length && start != null)
                {
                    double cx = (BitConverter.ToUInt32(mrgn, o) + BitConverter.ToUInt32(mrgn, o + 8)) / 2.0;
                    double cy = (BitConverter.ToUInt32(mrgn, o + 4) + BitConverter.ToUInt32(mrgn, o + 12)) / 2.0;
                    c.NearestWaveTiles = Math.Min(c.NearestWaveTiles, Math.Sqrt(Math.Pow(cx - hp.X, 2) + Math.Pow(cy - hp.Y, 2)) / 32.0);
                }
            }
            if (wave) c.Waves++;
        }
        return c;
    }

    /// <summary>
    /// The rule table's checks of a built mission (T052): enemy buildings, defense and army inside the plan's
    /// ranges, a base for every enemy faction, nothing of the enemy within the safe radius of the player's start,
    /// and at least the far share of it beyond the far radius.
    /// </summary>
    public static List<string> DeploymentProblems(string scxPath, DifficultyRules.Plan plan, JsonObject? rules, int mapShortSideTiles = 0, MissionLayers? layers = null)
    {
        if (mapShortSideTiles <= 0)
        {
            var d = ChkDocument.Parse(MpqArchive.Open(scxPath).ReadFile(@"staredit\scenario.chk")).GetSectionData("DIM ") ?? new byte[] { 128, 0, 128, 0 };
            mapShortSideTiles = Math.Min(BitConverter.ToUInt16(d, 0), BitConverter.ToUInt16(d, 2));
        }
        var p = new List<string>();
        var c = CountForces(scxPath, rules, DifficultyRules.FarTiles(plan.FarRadiusTiles, plan.SafeRadiusTiles, mapShortSideTiles), layers: layers);
        bool commando = plan.Layout == "route_gauntlet";
        void InRange(string what, int value, DifficultyRules.Range r, int minFloor = 0)
        {
            var (lo, hi) = r.Rounded;
            lo = Math.Max(lo, minFloor);
            if (value < lo || value > Math.Max(lo, hi)) p.Add($"배치 규모: {what} {value} (규칙 {lo}~{Math.Max(lo, hi)})");
        }
        InRange("건물", c.Buildings, plan.Buildings, commando ? 1 : 0);
        InRange("방어", c.Defense, plan.Defense);
        InRange("병력", c.Army, plan.Army);
        if (!commando && c.Bases < c.EnemyFactions) p.Add($"배치 규모: 적 세력 {c.EnemyFactions}에 본부 {c.Bases}");
        int safe = DifficultyRules.SafeTiles(plan.SafeRadiusTiles, mapShortSideTiles);
        if (c.NearestTiles < safe) p.Add($"배치: 플레이어 시작점 {c.NearestTiles:F0}타일 안에 적 (안전 반경 {safe})");
        // the safe radius by the ground path too (T058): a spot near on the ground and behind a cliff by air both count
        if (c.NearestPathTiles < safe) p.Add($"배치: 플레이어 시작점에서 지상 경로 {c.NearestPathTiles:F0}타일 안에 적 (안전 반경 {safe})");
        if (c.NearestDefenseTiles < safe + MissionSpecBuilder.DefenseExtraSafeTiles) p.Add($"배치: 플레이어 본진 곁 {c.NearestDefenseTiles:F0}타일에 적 방어 건물");
        // a squad is the combat units linked within 6 tiles (placement.squadLinkTiles)
        if (plan.SquadLargestMax > 0 && c.LargestSquad > plan.SquadLargestMax) p.Add($"배치: 한데 뭉친 적 병력 {c.LargestSquad}기 (최대 {plan.SquadLargestMax})");
        if (c.Unpowered > 0) p.Add($"배치: 파일런 전원 밖 프로토스 건물 {c.Unpowered}개");
        if (c.NearestWaveTiles < safe) p.Add($"배치: 웨이브 출발점이 플레이어 시작점 {c.NearestWaveTiles:F0}타일 안 (안전 반경 {safe})");
        if (c.WaveOrdersNotAttack > 0) p.Add($"배치: 공격이 아닌 웨이브 명령 {c.WaveOrdersNotAttack}개");
        if (c.FarShare < plan.FarShareMin) p.Add($"배치: {c.FarTiles}타일 밖 적 {c.FarShare:P0} (최소 {plan.FarShareMin:P0})");
        return p;
    }

    private static readonly (string Race, string Ai)[] PoolEnemyRaces = { ("Zerg", "ZMCx"), ("Terran", "TMCx"), ("Protoss", "PMCx") };

    /// <summary>How many enemy sides SCI_POOL_COMP's composition has (0: none).</summary>
    public static int PoolCompositionCamps(string? composition) => composition?.Trim().ToLowerInvariant() switch
    {
        "mirror" => 1,
        "ffa" or "coalition" => 2,
        _ => 0
    };

    /// <summary>
    /// T122: a sample mission's enemy sides for an opponent composition (T121), as the compiler makes them: mirror
    /// an enemy of the player's race; ffa a second enemy that is hostile to the first too (its own force); coalition
    /// a second enemy in the first one's force (allied, shared vision). Ally rescue keeps its allied computer and
    /// no composition, as in the campaign. Nothing for an empty or unknown composition.
    /// </summary>
    public static void PoolComposition(MissionSpecBuilder.MissionSpec spec, string? composition, int index)
    {
        composition = composition?.Trim().ToLowerInvariant();
        if (composition is not ("mirror" or "ffa" or "coalition") || spec.MissionType == "ally_rescue_defense") return;
        var human = spec.Players.First(p => p.Type == "Human");
        var e1 = spec.Players.First(p => p.Slot == 1);
        spec.Composition = composition;
        if (composition == "mirror")
        {
            e1.Race = human.Race;
            e1.AiScript = PoolEnemyRaces.First(r => r.Race == human.Race).Ai;
            return;
        }
        // the second side: another race than the first (the player's own every third mission, as ffaKinShare mixes in)
        var (race2, ai2) = index % 3 == 0 ? PoolEnemyRaces.First(r => r.Race == human.Race) : PoolEnemyRaces.First(r => r.Race != e1.Race && r.Race != human.Race);
        bool allied = composition == "coalition";
        // no support squad: it comes in the campaign's first two missions, which have one enemy side (T121 early phase)
        spec.Players.RemoveAll(p => p.Type == "RescuePassive");
        spec.TypeConfig.RescuePlayerSlot = -1;
        while (spec.Forces.Count < 3) spec.Forces.Add(new MissionSpecBuilder.ForceSpec { Name = $"Force {spec.Forces.Count + 1}" });
        spec.Forces[1].Allied = allied;
        if (!allied) spec.Forces[2] = new MissionSpecBuilder.ForceSpec { Name = "적 2" };
        spec.Players.Add(new MissionSpecBuilder.PlayerSpec
        {
            Slot = 2, Type = "Computer", Race = race2, Color = 7, Force = allied ? 1 : 2, Corner = "Random", AiScript = ai2,
            Units = { new() { UnitId = EnemyForces.HqOf(race2, 1) } }
        });
        spec.TypeConfig.VictoryDestroyOwners = new List<int> { 1, 2 };
    }

    /// <summary>"k/n" with 0 &lt;= k &lt; n: the part of the pool check to run (T136); null for the whole pool or anything else.</summary>
    public static (int Index, int Count)? PoolPart(string? value)
    {
        var m = System.Text.RegularExpressions.Regex.Match(value ?? "", @"^\s*(\d+)\s*/\s*(\d+)\s*$");
        if (!m.Success) return null;
        int k = int.Parse(m.Groups[1].Value), n = int.Parse(m.Groups[2].Value);
        return n > 0 && k < n ? (k, n) : null;
    }

    /// <summary>More "no room" notes than this share of the missions fail check-pool-missions all the same (T052).</summary>
    public const double NoteShareMax = 0.01;

    /// <summary>A range problem with the count below the range (what a full map gives), not above.</summary>
    private static bool ShortOfRange(string problem)
    {
        var m = System.Text.RegularExpressions.Regex.Match(problem, @" (\d+) \(규칙 (\d+)~");
        return m.Success && int.Parse(m.Groups[1].Value) < int.Parse(m.Groups[2].Value);
    }

    /// <summary>The share of a map's tiles that can be built on (1 without the tileset files: nothing is known).</summary>
    public static double BuildableShare(string mapPath)
    {
        try
        {
            var chk = ChkDocument.Parse(MpqArchive.Open(mapPath).ReadFile(@"staredit\scenario.chk"));
            var grid = PlacementGrid.Compute(chk, PlacementGrid.TilesetDir());
            return grid == null || grid.Width * grid.Height == 0 ? 1 : grid.Count(PlacementGrid.Build) / (double)(grid.Width * grid.Height);
        }
        catch { return 1; }
    }

    /// <summary>
    /// The longest conference there is (T056): four on screen (two enemies, an ally, the adjutant) and
    /// <paramref name="lines"/> numbered lines ("[n/N]"), every third one long enough to take two briefing lines.
    /// The enemies quarrel and leave, then the player's side settles the goal. The pool check builds it on every map,
    /// the briefing test reads its actions back, and a person plays it to see the lines come in order.
    /// </summary>
    public static (ConferenceDirector.Script Script, ConferenceDirector.Plan Plan) LongConference(int lines = ConferenceDirector.MaxSpeechEvents)
    {
        var p = new ScenarioFactionDef { Id = "check_player", Name = "점검 연합군", Race = "Terran" };
        var e1 = new ScenarioFactionDef { Id = "check_swarm", Name = "점검 군체", Race = "Zerg", Leader = "여왕 점검" };
        var e2 = new ScenarioFactionDef { Id = "check_fleet", Name = "점검 함대", Race = "Protoss", Leader = "집행관 점검" };
        var sc = new ScenarioDefinition { Id = "check", Name = "점검", Factions = { p, e1, e2 } };
        var cast = ConferenceDirector.BuildCast(sc, "Terran", p, e1, e2, 1,
            new ConferenceDirector.Defaults("사령부", 106, "점검 영웅 Lv.3", 0), null, "Zerg", "Protoss");
        var plan = ConferenceDirector.MakePlan("three_way", "three_way_choice", cast, "hostile", false);
        string a = cast.Adjutant.Id, g1 = plan.Guests[0].Id, g2 = plan.Guests[1].Id, ally = plan.Guests.Count > 2 ? plan.Guests[2].Id : a;
        var ev = new List<ConferenceDirector.Event>();
        void Enter(string who) => ev.Add(new() { Type = "enter", Who = who });
        void Leave(string who) => ev.Add(new() { Type = "leave", Who = who });
        int n = 0;
        void Say(string who, bool goal = false)
        {
            n++;
            string text = $"[{n}/{lines}] {n}번째 대사입니다.";
            if (n % 3 == 0) text += " 이 대사는 길어서 브리핑 두 줄로 나뉩니다. 앞줄이 끝나면 소리 없이 뒷줄이 이어서 나와야 순서가 맞습니다. 두 줄 모두 같은 초상화가 말하는지, 순서가 맞는지 확인해 주십시오.";
            ev.Add(new() { Type = n == 2 ? "notice" : "say", Who = who, Ko = text, En = $"Line {n}.", Objective = goal });
        }
        Enter(a); Say(a); Say(a);
        Enter(ally); Say(ally);
        Enter(g1); Enter(g2);
        int quarrel = lines - 8;   // the rest: the enemies quarrel, then the player's side plans
        string[] turn = { g1, g2, a, ally };
        for (int i = 0; n < 3 + quarrel; i++) Say(turn[i % turn.Length]);
        Leave(g1); Leave(g2);
        while (n < lines - 1) Say(n % 2 == 0 ? a : ally);
        Say(a, goal: true);
        Leave(ally); Leave(a);
        return (new ConferenceDirector.Script { MeetingType = "three_way", Scene = "점검 지휘소. 브리핑 순서 점검을 시작합니다.", Events = ev, Source = "builtin" }, plan);
    }

    /// <summary>
    /// ScxTool briefing-order-map &lt;poolDir&gt; &lt;baseMap&gt; &lt;outDir&gt; [lines]: a mission whose briefing is
    /// <see cref="LongConference"/>, for a person to play (T056). Prints the map's path and the number of briefing actions.
    /// </summary>
    public static int BriefingOrderMapCommand(string poolDir, string baseMap, string outDir, int lines)
    {
        var (script, plan) = LongConference(lines);
        var problems = ConferenceDirector.Check(script, plan);
        if (problems.Count > 0) { Console.WriteLine("[브리핑 순서 점검] 대본 문제: " + string.Join("; ", problems)); return 1; }
        var spec = BaseSampleSpec(baseMap, "annihilation", $"CHECK_briefing_order_{lines}.scx");
        spec.Title = $"브리핑 순서 점검 ({lines}줄)";
        spec.Briefing = new MissionSpecBuilder.BriefingSpec { OpeningPattern = "three_way", Script = script, Steps = ConferenceDirector.ToSteps(script, plan) };
        Directory.CreateDirectory(outDir);
        var saved = Console.Out;
        Console.SetOut(TextWriter.Null);
        string path;
        try { (path, _) = MissionSpecBuilder.BuildFromSpec(spec, poolDir, outDir, randomizeCorners: false); }
        finally { Console.SetOut(saved); }
        var mapProblems = Problems(path, Path.Combine(poolDir, baseMap));
        Console.WriteLine(path);
        Console.WriteLine($"[브리핑 순서 점검] 대사 {lines}줄, 브리핑 액션 {ConferenceDirector.ActionCount(spec.Briefing.Steps)}개, " +
            (mapProblems.Count == 0 ? "미션 점검 문제 없음" : "미션 점검: " + string.Join("; ", mapProblems)));
        return mapProblems.Count == 0 ? 0 : 1;
    }

    /// <summary>
    /// ScxTool briefing-script-map &lt;poolDir&gt; &lt;baseMap&gt; &lt;outDir&gt; &lt;script.txt&gt;: a mission whose briefing is a
    /// written-out script, such as one the AI wrote, for a person to play (T083: are the lines there long enough to
    /// read). The file is UTF-8, one entry a line, fields split by "|":
    ///   scene|text · member|id|name|adjutant/ally/enemy|race|portrait unit id · enter|id · leave|id ·
    ///   say|id|text · notice|id|text · goal|id|text
    /// The file name (without .txt) names the map.
    /// </summary>
    public static int BriefingScriptMapCommand(string poolDir, string baseMap, string outDir, string scriptFile)
    {
        string scene = "";
        ConferenceDirector.Member? adjutant = null;
        var guests = new List<ConferenceDirector.Member>();
        var ev = new List<ConferenceDirector.Event>();
        foreach (string raw in File.ReadAllLines(scriptFile, System.Text.Encoding.UTF8))
        {
            var f = raw.Split('|');
            if (f.Length < 2 || raw.TrimStart().StartsWith('#')) continue;
            switch (f[0].Trim())
            {
                case "scene": scene = f[1].Trim(); break;
                case "member":
                {
                    var m = new ConferenceDirector.Member { Id = f[1].Trim(), Name = f[2].Trim(), Side = f[3].Trim(), Race = f[4].Trim(), Portrait = ushort.Parse(f[5].Trim()) };
                    if (m.Side == ConferenceDirector.SideAdjutant) adjutant = m; else guests.Add(m);
                    break;
                }
                case "enter": case "leave": ev.Add(new() { Type = f[0].Trim(), Who = f[1].Trim() }); break;
                case "say": case "notice": case "goal":
                    ev.Add(new() { Type = f[0].Trim() == "goal" ? "say" : f[0].Trim(), Who = f[1].Trim(), Ko = f[2].Trim(), Objective = f[0].Trim() == "goal" });
                    break;
            }
        }
        if (adjutant == null) { Console.WriteLine("[브리핑 대본 맵] 부관(member|…|adjutant|…)이 없습니다."); return 1; }
        var plan = new ConferenceDirector.Plan { Cast = new ConferenceDirector.Cast { Adjutant = adjutant }, Guests = guests };
        var script = new ConferenceDirector.Script { Scene = scene, Events = ev, Source = "file" };
        var steps = ConferenceDirector.ToSteps(script, plan);
        int actions = ConferenceDirector.ActionCount(steps);
        if (actions > ConferenceDirector.MaxBriefingActions) { Console.WriteLine($"[브리핑 대본 맵] 브리핑 액션 {actions}개 (최대 {ConferenceDirector.MaxBriefingActions}개)"); return 1; }
        string name = Path.GetFileNameWithoutExtension(scriptFile);
        var spec = BaseSampleSpec(baseMap, "annihilation", $"CHECK_briefing_{name}.scx");
        spec.Title = $"브리핑 대본 점검 ({name})";
        spec.Briefing = new MissionSpecBuilder.BriefingSpec { OpeningPattern = "script", Script = script, Steps = steps };
        Directory.CreateDirectory(outDir);
        var saved = Console.Out;
        Console.SetOut(TextWriter.Null);
        string path;
        try { (path, _) = MissionSpecBuilder.BuildFromSpec(spec, poolDir, outDir, randomizeCorners: false); }
        finally { Console.SetOut(saved); }
        var mapProblems = Problems(path, Path.Combine(poolDir, baseMap));
        Console.WriteLine(path);
        Console.WriteLine($"[브리핑 대본 맵] 대사 {ev.Count(e => e.Type is "say" or "notice")}줄, 브리핑 액션 {actions}개, " +
            (mapProblems.Count == 0 ? "미션 점검 문제 없음" : "미션 점검: " + string.Join("; ", mapProblems)));
        return mapProblems.Count == 0 ? 0 : 1;
    }

    /// <summary>The steps of <see cref="LongConference"/> with the most lines a script may have.</summary>
    public static List<MissionSpecBuilder.BriefingStep> LongConferenceSteps()
    {
        var (script, plan) = LongConference();
        return ConferenceDirector.ToSteps(script, plan);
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
        // The biggest conference there is (three factions, four portraits, the most lines; T035, T056, T075).
        Briefing = { Steps = LongConferenceSteps() },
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
        var rules = DifficultyRules.Load();
        if (rules == null) Console.WriteLine("[미션 점검] 난이도 규칙표가 없어 적 배치 규모는 점검하지 않습니다.");
        var failedMaps = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);
        var notes = new List<string>();
        // SCI_POOL_COUNTS=file.csv: every mission's enemy and player counts, for the rule table's tuning (T052)
        string? countsPath = Environment.GetEnvironmentVariable("SCI_POOL_COUNTS");
        using var counts = string.IsNullOrEmpty(countsPath) ? null : new StreamWriter(countsPath, false, new System.Text.UTF8Encoding(true));
        counts?.WriteLine("tier,race,type,map,buildings,defense,army,bases,workers,squads,largestSquad,waves,playerArmy,playerWorkers,playerDefense,ruleBuildings,ruleDefense,ruleArmy,leftOut,crowded,farLost,buildMs,farTiles,nearestTiles,nearestPathTiles,farShare,farSharePath,clusters,chokeClusters,ambushAtChoke");
        // SCI_POOL_SEED=n: another set of random draws (each mission's seed plus n), to see a rule's spread (T109)
        int seedShift = int.TryParse(Environment.GetEnvironmentVariable("SCI_POOL_SEED"), out int ss) ? ss : 0;
        // SCI_POOL_TYPES=a,b (T180): only these mission types (commando too), in place of the checked five
        var poolTypes = Environment.GetEnvironmentVariable("SCI_POOL_TYPES") is { Length: > 0 } pt ? pt.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries) : CheckedTypes;
        // SCI_POOL_PART=k/n (T136): only the maps whose place in the list is k modulo n, each mission keeping its number
        // (tier, enemy race and seed) of a full run, so n parts side by side check exactly what one run does
        var part = PoolPart(Environment.GetEnvironmentVariable("SCI_POOL_PART"));
        int mapIndex = -1, builtHere = 0;
        long buildMsTotal = 0; int leftOutTotal = 0, crowdedTotal = 0, farLostTotal = 0, compSkipped = 0;
        int clustersTotal = 0, chokeClustersTotal = 0, ambushTotal = 0, chokeWantedTotal = 0, chokeSitesTotal = 0;
        var savedOut = Console.Out;
        try
        {
            foreach (string map in maps)
            {
                mapIndex++;
                if (part is { } pp && mapIndex % pp.Count != pp.Index) { built += poolTypes.Length; continue; }
                // SCI_POOL_ONLY=part of a file name: only those maps, each mission keeping its number (tier and seed) of a full run
                string? only = Environment.GetEnvironmentVariable("SCI_POOL_ONLY");
                if (!string.IsNullOrEmpty(only) && !map.Contains(only, StringComparison.OrdinalIgnoreCase)) { built += poolTypes.Length; continue; }
                // T122: two enemy sides are built only on maps with three starts or more, as the campaign picks its maps
                // (BaseMapCatalog MinPlayers 3); each mission keeps its number
                if (PoolCompositionCamps(Environment.GetEnvironmentVariable("SCI_POOL_COMP")) > 1
                    && catalog?.Maps.FirstOrDefault(m => string.Equals(m.File, map, StringComparison.OrdinalIgnoreCase)) is { StartLocations: > 0 and < 3 })
                { built += poolTypes.Length; compSkipped++; continue; }
                foreach (string type in poolTypes)
                {
                    string outName = $"CHECK_{type}_{built:D4}.scx";
                    List<string> problems;
                    Console.SetOut(TextWriter.Null); // the builder prints a line per mission
                    try
                    {
                        // Enemy forces by the rule table (T052), the tiers in turn over the maps and types.
                        var clock = System.Diagnostics.Stopwatch.StartNew();
                        var spec = SampleSpec(map, type, outName);
                        // SCI_POOL_CLOCK=1 (T180): test maps from the pool show the game time (not with a countdown of their own)
                        if (Environment.GetEnvironmentVariable("SCI_POOL_CLOCK") == "1" && type is not ("survival" or "timed_raid" or "ally_rescue_defense")) spec.TestClockMinutes = LadderMatch.TestClockMinutes;
                        // the enemy's race in turn, so the protoss (power) and terran paths are checked too
                        var (eRace, eAi) = PoolEnemyRaces[built % PoolEnemyRaces.Length];
                        foreach (var ep in spec.Players.Where(p => p.Slot == 1)) { ep.Race = eRace; ep.AiScript = eAi; }
                        // SCI_POOL_COMP=mirror|ffa|coalition (T122): the enemy sides of that opponent composition
                        PoolComposition(spec, Environment.GetEnvironmentVariable("SCI_POOL_COMP"), built);
                        var entry = catalog?.Maps.FirstOrDefault(m => string.Equals(m.File, map, StringComparison.OrdinalIgnoreCase));
                        int tiles = entry != null && entry.Width > 0 ? entry.Width * entry.Height : CampaignServer.BaseMapTiles(poolDir, map);
                        // tiers 3-4 come from the middle of the campaign on, when narrow maps are not picked (T052)
                        int tier = built % 4 + 1;
                        if (entry != null && entry.Width > 0 && BaseMapCatalog.ShortSide(entry) < BaseMapCatalog.MinShortSideFromMid) tier = Math.Min(tier, 2);
                        var plan = EnemyForces.ApplyToSpec(spec, rules, tier, null, tiles > 0 ? tiles : 16384, 0, new Random(built + seedShift));
                        var (path, _) = MissionSpecBuilder.BuildFromSpec(spec, poolDir, outDir, randomizeCorners: true, cornerRng: new Random(built + seedShift));
                        long buildMs = clock.ElapsedMilliseconds;
                        buildMsTotal += buildMs;
                        Console.SetOut(savedOut);
                        problems = Problems(path, Path.Combine(poolDir, map));
                        if (plan != null)
                        {
                            byte[] dimM = ChkDocument.Parse(MpqArchive.Open(path).ReadFile(@"staredit\scenario.chk")).GetSectionData("DIM ") ?? new byte[] { 128, 0, 128, 0 };
                            var layers = MissionLayers.For(Path.Combine(poolDir, map), BitConverter.ToUInt16(dimM, 0), BitConverter.ToUInt16(dimM, 2));
                            var deployProblems = DeploymentProblems(path, plan, rules, 0, layers);
                            int leftOut = spec.Players.Sum(p => p.Deployment?.LeftOut ?? 0);
                            int crowded = spec.Players.Sum(p => p.Deployment?.Crowded ?? 0);
                            int farLost = spec.Players.Sum(p => p.Deployment?.FarLost ?? 0);
                            leftOutTotal += leftOut; crowdedTotal += crowded; farLostTotal += farLost;
                            int clusters = spec.Players.Sum(p => p.Deployment?.Clusters ?? 0), chokeClusters = spec.Players.Sum(p => p.Deployment?.ChokeClusters ?? 0);
                            int ambush = spec.Players.Sum(p => p.Deployment?.AmbushAtChoke ?? 0);
                            clustersTotal += clusters; chokeClustersTotal += chokeClusters; ambushTotal += ambush;
                            chokeWantedTotal += spec.Players.Sum(p => p.Deployment?.ChokeWanted ?? 0);
                            chokeSitesTotal += spec.Players.Sum(p => p.Deployment?.ChokeSites ?? 0);
                            if (counts != null)
                            {
                                var c = CountForces(path, rules);
                                int shortSideM = Math.Min(BitConverter.ToUInt16(dimM, 0), BitConverter.ToUInt16(dimM, 2));
                                var cp = CountForces(path, rules, DifficultyRules.FarTiles(plan.FarRadiusTiles, plan.SafeRadiusTiles, shortSideM), layers: layers);
                                static string F(double? v) => v is not double d ? "" : d.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture);
                                static string R(DifficultyRules.Range r) => $"{r.Min:0}-{r.Max:0}";
                                counts.WriteLine(string.Join(",", tier, eRace, type, "\"" + map.Replace("\"", "") + "\"", c.Buildings, c.Defense, c.Army, c.Bases, c.Workers, c.Squads, c.LargestSquad, c.Waves,
                                    c.PlayerArmy, c.PlayerWorkers, c.PlayerDefense, R(plan.Buildings), R(plan.Defense), R(plan.Army), leftOut, crowded, farLost, buildMs,
                                    cp.FarTiles, F((double?)cp.NearestTiles), F(cp.NearestPathTiles), F((double?)cp.FarShare), F(cp.FarSharePath), clusters, chokeClusters, ambush));
                            }
                            // T180: never more enemy buildings than the deployments planned (a pylon put down for a building
                            // without power takes another building's place; the T052 test failed once on one too many)
                            int plannedB = spec.Players.Sum(p => p.Deployment?.BuildingCount ?? 0);
                            int builtB = CountForces(path, rules).Buildings;
                            if (builtB > plannedB) deployProblems.Add($"배치 규모: 건물 {builtB}, 계획 {plannedB}보다 많음");
                            // The map has no room left (the builder searched all of it): units it could not place, or
                            // squads it could not set apart (islands, small platforms), are a note, not a problem, when
                            // that is all that is wrong. Too many notes still fail the check (NoteShareMax).
                            bool roomOnly = deployProblems.Count > 0 && deployProblems.All(d =>
                                (leftOut > 0 && d.StartsWith("배치 규모:") && ShortOfRange(d)) || (farLost > 0 && d.Contains("타일 밖 적")));
                            // (a squad above placement.squadLargestMax is always a problem: the builder leaves out what does not fit)
                            if (roomOnly)
                            {
                                double share = BuildableShare(Path.Combine(poolDir, map));
                                notes.Add($"[미션 점검] 참고: {map} / {type}: 자리가 모자람 (짓는 땅 {share:P0}, 못 놓은 적 {leftOut}, 떨어뜨리지 못한 병력군 {crowded}, 멀리 두지 못한 병력군 {farLost}): {string.Join(", ", deployProblems)}");
                                deployProblems.Clear();
                            }
                            problems.AddRange(deployProblems);
                        }
                        if (type == "timed_raid" && !HasRaidVictory(path)) problems.Add("기습: 본진 건물 승리 조건(로케이션) 없음");
                        if (keepDir == null) File.Delete(path);
                    }
                    catch (Exception ex)
                    {
                        Console.SetOut(savedOut);
                        problems = new List<string> { "미션을 만들 수 없음: " + ex.GetType().Name + ": " + ex.Message };
                    }
                    built++;
                    builtHere++;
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
        foreach (string n in notes) Console.WriteLine(n);
        if (compSkipped > 0) Console.WriteLine($"[미션 점검] 적 두 진영(SCI_POOL_COMP): 시작 위치 3개 미만 맵 {compSkipped}개는 캠페인이 고르지 않아 뺐습니다.");
        // T058: what the placer gave up, and how long a mission took to build, for before/after comparisons
        // T059: defense clusters standing at a choke on the way from the player to the enemy's main base (terrain layers only)
        if (clustersTotal > 0)
            Console.WriteLine($"[미션 점검] 방어 묶음 {clustersTotal}개 중 길목(경로 위, 8타일 안) {chokeClustersTotal}개 ({chokeClustersTotal / (double)clustersTotal:P0}), 입구·길목 자리 묶음 {chokeWantedTotal}개 중 길목을 받은 것 {chokeSitesTotal}개, 길목 매복 병력군 {ambushTotal}개");
        Console.WriteLine($"[미션 점검] 못 놓은 적 {leftOutTotal}, 떨어뜨리지 못한 병력군 {crowdedTotal}, 멀리 두지 못한 병력군 {farLostTotal}, 참고 {notes.Count}, 미션 하나 평균 {(built > 0 ? buildMsTotal / (double)built : 0):F0}ms");
        bool tooManyNotes = built > 0 && notes.Count > built * NoteShareMax;
        if (tooManyNotes) Console.WriteLine($"[미션 점검] 자리 모자람 참고가 {notes.Count}개로 {NoteShareMax:P0}를 넘음: 배치기 고장일 수 있음");
        Console.WriteLine(PlacementGrid.TilesetDir() == null
            ? "[미션 점검] 타일셋 파일이 없어 지형 배치는 점검하지 않았습니다 (SCI_TILESET_DIR 또는 work/tilesets)."
            : "[미션 점검] 지형 배치 점검 포함");
        Console.WriteLine($"[미션 점검] 맵 {maps.Count}개 × 미션 {poolTypes.Length}종 = {built}개 중 문제 {failed}개 (맵 {failedMaps.Count}개)" + (string.IsNullOrEmpty(Environment.GetEnvironmentVariable("SCI_POOL_ONLY")) ? "" : " (SCI_POOL_ONLY: 일부 맵만)"));
        // one line a test adds up over the parts: missions built here, two-camp maps left out here, problems, notes,
        // and the whole run's mission count and note limit (the notes of all parts together must stay within it)
        if (part is { } p2) Console.WriteLine(System.FormattableString.Invariant($"[pool-part] {p2.Index}/{p2.Count} built={builtHere} compSkipped={compSkipped} types={poolTypes.Length} failed={failed} notes={notes.Count} total={built} noteMax={built * NoteShareMax:0.###}"));
        return failed == 0 && !tooManyNotes && maps.Count > 0 ? 0 : 1;
    }
}
