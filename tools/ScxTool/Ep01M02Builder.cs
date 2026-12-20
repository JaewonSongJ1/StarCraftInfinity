using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace ScxTool;

/// <summary>
/// Builds EP01_M02: "궤도 정화령 (Orbital Purge)" — Mission 02 of Taros-IV Infinite Campaign.
/// Directly reacts to EP01_M01 replay (01.rep):
/// - Player crushed 11 o'clock Helion Syndicate (Terran) with Hydralisk + Lurker + Sunken defense and rescued 5 o'clock vanguard!
/// - Helion Syndicate is now weakened (small retreating remnant at 11 o'clock, optional bonus objective).
/// - Orin Conclave (Protoss) issued a full crusade (Medium AI: PMED) at 1 o'clock with stronger defense & counter-units!
/// - Kalax Brood unlocked Lurker veteran bonus: starts with Lair + Queen's Nest + 3 Lurkers + Hero Hunter Killer.
/// - Concise Objectives text (bug fix: fits cleanly inside the bottom-left StarCraft Objectives box!).
/// Base map: (4)Pole Star 1.1.scx (Space Platform tileset)
/// </summary>
public static class Ep01M02Builder
{
    private const ushort UNIT_MARINE = 0;
    private const ushort UNIT_SIEGE_TANK = 5;
    private const ushort UNIT_SCV = 7;
    private const ushort UNIT_MEDIC = 34;

    private const ushort UNIT_ZERGLING = 37;
    private const ushort UNIT_HYDRALISK = 38;
    private const ushort UNIT_DRONE = 41;
    private const ushort UNIT_OVERLORD = 42;
    private const ushort UNIT_QUEEN = 45;
    private const ushort UNIT_HUNTER_KILLER = 53;
    private const ushort UNIT_LURKER = 103;

    private const ushort UNIT_PROBE = 64;
    private const ushort UNIT_ZEALOT = 65;
    private const ushort UNIT_DRAGOON = 66;
    private const ushort UNIT_HIGH_TEMPLAR = 67;
    private const ushort UNIT_OBSERVER = 84;

    private const ushort UNIT_COMMAND_CENTER = 106;
    private const ushort UNIT_SUPPLY_DEPOT = 109;
    private const ushort UNIT_BARRACKS = 111;
    private const ushort UNIT_BUNKER = 125;

    private const ushort UNIT_LAIR = 132;
    private const ushort UNIT_HYDRALISK_DEN = 135;
    private const ushort UNIT_QUEENS_NEST = 138;
    private const ushort UNIT_SPAWNING_POOL = 142;
    private const ushort UNIT_SUNKEN_COLONY = 146;

    private const ushort UNIT_NEXUS = 154;
    private const ushort UNIT_PYLON = 156;
    private const ushort UNIT_GATEWAY = 160;
    private const ushort UNIT_PHOTON_CANNON = 162;
    private const ushort UNIT_CITADEL_OF_ADUN = 163;
    private const ushort UNIT_CYBERNETICS_CORE = 164;
    private const ushort UNIT_TEMPLAR_ARCHIVES = 165;
    private const ushort UNIT_OBSERVATORY = 159;

    private const ushort UNIT_START_LOCATION = 214;
    private const ushort COND_ANY_UNIT = 229;
    private const ushort COND_BUILDINGS = 231;

    public static void Build(string baseMapPath, string outputMapPath)
    {
        var baseMpq = MpqArchive.Open(baseMapPath);
        byte[] rawChk = baseMpq.ReadFile(@"staredit\scenario.chk");
        var doc = ChkDocument.Parse(rawChk);

        var strx = StrxTable.Parse(doc.GetSectionData("STRx") ?? Array.Empty<byte>());
        int sMapName = strx.Add("타로스-IV EP01 M02: 궤도 정화령");
        int sMapDesc = strx.Add("타로스-IV 전선 제2화\r\n" +
                                "M01 결과 반영: 헬리온 궤멸 / 러커·히드라 특화 보너스 해금\r\n" +
                                "주 목표: 1시 오린 수호회 파괴 (추적자 크라크 생존)");

        int sForce1 = strx.Add("칼락스 군체");
        int sForce2 = strx.Add("헬리온 잔당");
        int sForce3 = strx.Add("오린 수호회");
        int sForce4 = strx.Add("Force 4");

        int sLocP1 = strx.Add("P1_Kalax_SW");
        int sLocP2 = strx.Add("P2_Helion_NW");
        int sLocP3 = strx.Add("P3_Orin_NE");
        int sLocP4 = strx.Add("P4_Brood_SE");
        int sLocCenter = strx.Add("Center_Platform");

        int sWavBeep = strx.Add(@"sound\Misc\UTmWht00.WAV");
        int sWavAlert = strx.Add(@"sound\Misc\TRescue.wav");

        // Concise Objectives — fits cleanly inside the small bottom-left StarCraft Objectives window!
        string objectivesText =
            "[주 목표]\r\n" +
            "- 1시 오린 수호회 파괴\r\n" +
            "- 추적자 크라크 생존\r\n" +
            "[보조 목표]\r\n" +
            "- 11시 헬리온 잔당 소탕\r\n" +
            "- 5시 선발대 회수";
        int sObjectives = strx.Add(objectivesText);

        // Briefing dialogue — directly reflects 01.rep!
        int sBrief1 = strx.Add(
            "\x07여왕 비라쉬: \x04\"전투 보고입니다. 헬리온 개척단의 북부 교두보가 붕괴했습니다. " +
            "이제 타로스-IV 궤도에 남은 테란 세력은 한 줌의 잔당뿐입니다.\"");
        int sBrief2 = strx.Add(
            "\x07추적자 크라크: \x04\"우리의 러커와 성큰 방어선을 본 오린 수호회가 경악했다. " +
            "집행관 세라엘이 정식 토벌령을 내리고 관측선까지 동원했다!\"");
        int sBrief3 = strx.Add(
            "\x07여왕 비라쉬: \x04\"지난 전투에서 선발대를 모두 회수한 덕분에 레어와 퀸즈 네스트, " +
            "그리고 정예 러커 3기를 바로 확보했습니다. 하이브 테크를 서두르십시오.\"");
        int sBrief4 = strx.Add(
            "\x07추적자 크라크: \x04\"주 목표는 1시 오린 수호회 본진이다! " +
            "11시 헬리온 잔당까지 뿌리 뽑을지는 정신체의 선택이다. 크르르!\"");

        // In-game event messages
        int sMsgStart = strx.Add(
            "\x07여왕 비라쉬: \x04\"오린 수호회(1시)가 전면전을 준비 중입니다. " +
            "옵저버를 조심하며 병력을 모아 1시를 격파하십시오!\"");
        int sMsgRescue = strx.Add(
            "\x07추적자 크라크: \x04\"5시 선발대 회수 완료! 러커 부대가 합류했다.\"");
        int sMsgTerranBonus = strx.Add(
            "\x07여왕 비라쉬: \x04\"보조 목표 달성! 11시 헬리온 잔당을 완전히 소탕했습니다! (+자원 보너스)\"");
        int sMsgVictory = strx.Add(
            "\x07추적자 크라크: \x04\"오린 수호회의 궤도 기지가 무너졌다! 타로스-IV의 하늘은 우리 것이다!\"");
        int sMsgDefeatBase = strx.Add(
            "\x06작전 실패: \x04칼락스 군체의 모든 구조물이 파괴되었습니다.");
        int sMsgDefeatHero = strx.Add(
            "\x06작전 실패: \x04추적자 크라크가 전사했습니다!");

        byte[] sprp = new byte[4];
        BitConverter.GetBytes((ushort)sMapName).CopyTo(sprp, 0);
        BitConverter.GetBytes((ushort)sMapDesc).CopyTo(sprp, 2);
        doc.SetSectionData("SPRP", sprp);

        byte[] ownr = { 6, 5, 5, 3, 0, 0, 0, 0, 0, 0, 0, 0 };
        doc.SetSectionData("OWNR", ownr);
        doc.SetSectionData("IOWN", (byte[])ownr.Clone());

        byte[] side = { 0, 1, 2, 0, 7, 7, 7, 7, 7, 7, 7, 4 };
        doc.SetSectionData("SIDE", side);

        byte[] colr = { 3, 0, 1, 2, 4, 5, 6, 7 }; // P1 Purple Zerg, P2 Red Terran, P3 Blue Protoss, P4 Teal Zerg
        doc.SetSectionData("COLR", colr);

        byte[] forc = new byte[20];
        forc[0] = 0; forc[1] = 1; forc[2] = 2; forc[3] = 0;
        forc[4] = 3; forc[5] = 3; forc[6] = 3; forc[7] = 3;
        BitConverter.GetBytes((ushort)sForce1).CopyTo(forc, 8);
        BitConverter.GetBytes((ushort)sForce2).CopyTo(forc, 10);
        BitConverter.GetBytes((ushort)sForce3).CopyTo(forc, 12);
        BitConverter.GetBytes((ushort)sForce4).CopyTo(forc, 14);
        forc[16] = 0x0E;
        forc[17] = 0x00;
        forc[18] = 0x00;
        forc[19] = 0x00;
        doc.SetSectionData("FORC", forc);

        byte[] mrgn = (byte[])(doc.GetSectionData("MRGN") ?? new byte[5100]).Clone();
        void SetLoc(int loc1Based, uint left, uint top, uint right, uint bottom, int nameStrId)
        {
            int o = (loc1Based - 1) * 20;
            BitConverter.GetBytes(left).CopyTo(mrgn, o);
            BitConverter.GetBytes(top).CopyTo(mrgn, o + 4);
            BitConverter.GetBytes(right).CopyTo(mrgn, o + 8);
            BitConverter.GetBytes(bottom).CopyTo(mrgn, o + 12);
            BitConverter.GetBytes((ushort)nameStrId).CopyTo(mrgn, o + 16);
            BitConverter.GetBytes((ushort)0x0000).CopyTo(mrgn, o + 18);
        }
        SetLoc(1, 0, 3424, 768, 4096, sLocP1);
        SetLoc(2, 0, 0, 800, 768, sLocP2);
        SetLoc(3, 3328, 0, 4096, 768, sLocP3);
        SetLoc(4, 3392, 3424, 4096, 4096, sLocP4);
        SetLoc(5, 1792, 1792, 2304, 2304, sLocCenter);
        doc.SetSectionData("MRGN", mrgn);

        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        var origStarts = units.Where(u => u.UnitId == UNIT_START_LOCATION).ToList();
        units.RemoveAll(u => u.UnitId == UNIT_START_LOCATION);

        var slSW = origStarts.OrderBy(u => u.X - u.Y).First();
        var slNW = origStarts.OrderBy(u => u.X + u.Y).First();
        var slNE = origStarts.OrderByDescending(u => u.X - u.Y).First();
        var slSE = origStarts.OrderByDescending(u => u.X + u.Y).First();

        uint nextSerial = (units.Count > 0 ? units.Max(u => u.Serial) : 1000u) + 1u;
        void AddUnit(ushort unitId, byte owner, int x, int y)
        {
            units.Add(new ChkUnit
            {
                Serial = nextSerial++,
                X = (ushort)Math.Clamp(x, 64, 4032),
                Y = (ushort)Math.Clamp(y, 64, 4032),
                UnitId = unitId,
                Owner = owner,
                HpPercent = 100,
                ShieldPercent = 100,
                EnergyPercent = 100
            });
        }

        AddUnit(UNIT_START_LOCATION, 0, slSW.X, slSW.Y);
        AddUnit(UNIT_START_LOCATION, 1, slNW.X, slNW.Y);
        AddUnit(UNIT_START_LOCATION, 2, slNE.X, slNE.Y);
        AddUnit(UNIT_START_LOCATION, 3, slSE.X, slSE.Y);

        // Player 1 (SW, 7 o'clock) — Upgraded Kalax Brood! (Honors M01 playstyle!)
        int p1x = slSW.X, p1y = slSW.Y;
        AddUnit(UNIT_LAIR, 0, p1x, p1y);
        AddUnit(UNIT_SPAWNING_POOL, 0, p1x + 192, p1y - 48);
        AddUnit(UNIT_HYDRALISK_DEN, 0, p1x + 192, p1y + 32);
        AddUnit(UNIT_QUEENS_NEST, 0, p1x + 192, p1y + 112);
        AddUnit(UNIT_SUNKEN_COLONY, 0, p1x + 288, p1y - 96);
        AddUnit(UNIT_SUNKEN_COLONY, 0, p1x + 288, p1y - 16);
        for (int i = 0; i < 8; i++)
            AddUnit(UNIT_DRONE, 0, p1x - 88 + (i % 2) * 32, p1y - 64 + (i / 2) * 36);
        AddUnit(UNIT_OVERLORD, 0, p1x + 64, p1y - 96);
        AddUnit(UNIT_OVERLORD, 0, p1x + 128, p1y - 64);
        AddUnit(UNIT_OVERLORD, 0, p1x + 224, p1y - 160);
        // Hero 추적자 크라크 + 3 veteran Lurkers + 6 Hydralisks + 4 Zerglings!
        AddUnit(UNIT_HUNTER_KILLER, 0, p1x + 128, p1y - 176);
        for (int i = 0; i < 3; i++)
            AddUnit(UNIT_LURKER, 0, p1x + 96 + i * 36, p1y - 224);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_HYDRALISK, 0, p1x + 192 + (i % 3) * 32, p1y - 208 + (i / 3) * 32);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_ZERGLING, 0, p1x + 48 + (i % 2) * 28, p1y - 176 + (i / 2) * 28);

        // Player 2 (NW, 11 o'clock) — Weakened Helion Syndicate Remnant (Optional Bonus!)
        int p2x = slNW.X, p2y = slNW.Y;
        AddUnit(UNIT_COMMAND_CENTER, 1, p2x, p2y);
        AddUnit(UNIT_BARRACKS, 1, p2x + 176, p2y + 32);
        AddUnit(UNIT_SUPPLY_DEPOT, 1, p2x + 176, p2y - 64);
        AddUnit(UNIT_BUNKER, 1, p2x + 240, p2y + 128);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_SCV, 1, p2x - 88 + (i % 2) * 32, p2y - 40 + (i / 2) * 40);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_MARINE, 1, p2x + 224 + (i % 2) * 28, p2y + 192 + (i / 2) * 28);
        AddUnit(UNIT_MEDIC, 1, p2x + 288, p2y + 192);
        AddUnit(UNIT_SIEGE_TANK, 1, p2x + 192, p2y + 208);

        // Player 3 (NE, 1 o'clock) — Alerted Orin Conclave Crusade (Primary Target, Medium AI: PMED)
        int p3x = slNE.X, p3y = slNE.Y;
        AddUnit(UNIT_NEXUS, 2, p3x, p3y);
        AddUnit(UNIT_PYLON, 2, p3x - 160, p3y + 48);
        AddUnit(UNIT_PYLON, 2, p3x - 160, p3y + 144);
        AddUnit(UNIT_GATEWAY, 2, p3x - 256, p3y + 32);
        AddUnit(UNIT_GATEWAY, 2, p3x - 256, p3y + 128);
        AddUnit(UNIT_CYBERNETICS_CORE, 2, p3x - 160, p3y + 224);
        AddUnit(UNIT_OBSERVATORY, 2, p3x - 256, p3y + 224);
        AddUnit(UNIT_CITADEL_OF_ADUN, 2, p3x - 352, p3y + 128);
        AddUnit(UNIT_TEMPLAR_ARCHIVES, 2, p3x - 352, p3y + 208);
        AddUnit(UNIT_PHOTON_CANNON, 2, p3x - 288, p3y + 304);
        AddUnit(UNIT_PHOTON_CANNON, 2, p3x - 208, p3y + 304);
        AddUnit(UNIT_PHOTON_CANNON, 2, p3x - 128, p3y + 304);
        for (int i = 0; i < 8; i++)
            AddUnit(UNIT_PROBE, 2, p3x + 80 + (i % 2) * 32, p3y - 64 + (i / 2) * 36);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_ZEALOT, 2, p3x - 320 + (i % 3) * 32, p3y + 352 + (i / 3) * 32);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_DRAGOON, 2, p3x - 208 + (i % 2) * 40, p3y + 352 + (i / 2) * 40);
        AddUnit(UNIT_OBSERVER, 2, p3x - 256, p3y + 416);
        AddUnit(UNIT_HIGH_TEMPLAR, 2, p3x - 160, p3y + 416);

        // Player 4 (SE, 5 o'clock) — Rescuable Lurker Reinforcement Squad
        int p4x = slSE.X, p4y = slSE.Y;
        AddUnit(UNIT_DRONE, 3, p4x - 96, p4y - 32);
        AddUnit(UNIT_DRONE, 3, p4x - 128, p4y - 32);
        AddUnit(UNIT_LURKER, 3, p4x - 128, p4y - 96);
        AddUnit(UNIT_LURKER, 3, p4x - 80, p4y - 96);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_HYDRALISK, 3, p4x - 144 + (i % 2) * 32, p4y - 144 + (i / 2) * 32);
        AddUnit(UNIT_OVERLORD, 3, p4x - 64, p4y - 128);

        doc.SetSectionData("UNIT", ChkUnit.SerializeAll(units));

        // Briefing (MBRF)
        var briefing = new ChkTrigger();
        briefing.Conditions.Add(TriggerCondition.BriefingCondition());
        briefing.Players[0] = 1;

        briefing.Actions.Add(TriggerAction.BriefingMissionObjectives((uint)sObjectives));
        briefing.Actions.Add(TriggerAction.BriefingWait(600));
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(0, UNIT_QUEEN));
        briefing.Actions.Add(TriggerAction.BriefingWait(400));
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(1, UNIT_HUNTER_KILLER));
        briefing.Actions.Add(TriggerAction.BriefingWait(500));

        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(0, 4600));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief1, 5200));
        briefing.Actions.Add(TriggerAction.BriefingWait(5400));

        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(1, 4400));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief2, 5000));
        briefing.Actions.Add(TriggerAction.BriefingWait(5200));

        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(0, 4800));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief3, 5400));
        briefing.Actions.Add(TriggerAction.BriefingWait(5600));

        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(1, 4000));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief4, 4800));
        briefing.Actions.Add(TriggerAction.BriefingWait(4200));

        doc.SetSectionData("MBRF", ChkTrigger.SerializeAll(new[] { briefing }));

        // Triggers (TRIG)
        var triggers = new List<ChkTrigger>();

        var tInitP1 = new ChkTrigger();
        tInitP1.Conditions.Add(TriggerCondition.Always());
        tInitP1.Players[0] = 1;
        tInitP1.Actions.Add(TriggerAction.SetResources(0, 400, 0));
        tInitP1.Actions.Add(TriggerAction.SetResources(0, 200, 1));
        tInitP1.Actions.Add(TriggerAction.CenterView(1));
        tInitP1.Actions.Add(TriggerAction.SetMissionObjectives((uint)sObjectives));
        tInitP1.Actions.Add(TriggerAction.Wait(1500));
        tInitP1.Actions.Add(TriggerAction.PlayWav((uint)sWavBeep));
        tInitP1.Actions.Add(TriggerAction.DisplayText((uint)sMsgStart));
        triggers.Add(tInitP1);

        var tInitP2 = new ChkTrigger();
        tInitP2.Conditions.Add(TriggerCondition.Always());
        tInitP2.Players[1] = 1;
        tInitP2.Actions.Add(TriggerAction.SetResources(1, 300, 0));
        tInitP2.Actions.Add(TriggerAction.SetResources(1, 100, 1));
        tInitP2.Actions.Add(TriggerAction.RunAiScriptAtLocation("TLOf", 2));
        triggers.Add(tInitP2);

        var tInitP3 = new ChkTrigger();
        tInitP3.Conditions.Add(TriggerCondition.Always());
        tInitP3.Players[2] = 1;
        tInitP3.Actions.Add(TriggerAction.SetResources(2, 700, 0));
        tInitP3.Actions.Add(TriggerAction.SetResources(2, 400, 1));
        tInitP3.Actions.Add(TriggerAction.RunAiScriptAtLocation("PMED", 3));
        triggers.Add(tInitP3);

        var tRescue = new ChkTrigger();
        tRescue.Conditions.Add(TriggerCondition.CommandAtMost(3, COND_ANY_UNIT, 0));
        tRescue.Players[0] = 1;
        tRescue.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tRescue.Actions.Add(TriggerAction.DisplayText((uint)sMsgRescue));
        triggers.Add(tRescue);

        var tTerranBonus = new ChkTrigger();
        tTerranBonus.Conditions.Add(TriggerCondition.CommandAtMost(1, COND_BUILDINGS, 0));
        tTerranBonus.Players[0] = 1;
        tTerranBonus.Actions.Add(TriggerAction.SetResources(0, 400, 0, modifier: 8 /* Add */));
        tTerranBonus.Actions.Add(TriggerAction.SetResources(0, 200, 1, modifier: 8 /* Add */));
        tTerranBonus.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tTerranBonus.Actions.Add(TriggerAction.DisplayText((uint)sMsgTerranBonus));
        triggers.Add(tTerranBonus);

        var tVictory = new ChkTrigger();
        tVictory.Conditions.Add(TriggerCondition.CommandAtMost(2, COND_BUILDINGS, 0));
        tVictory.Players[0] = 1;
        tVictory.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tVictory.Actions.Add(TriggerAction.DisplayText((uint)sMsgVictory));
        tVictory.Actions.Add(TriggerAction.Wait(3500));
        tVictory.Actions.Add(TriggerAction.Victory());
        triggers.Add(tVictory);

        var tDefeatBase = new ChkTrigger();
        tDefeatBase.Conditions.Add(TriggerCondition.CommandAtMost(0, COND_BUILDINGS, 0));
        tDefeatBase.Players[0] = 1;
        tDefeatBase.Actions.Add(TriggerAction.DisplayText((uint)sMsgDefeatBase));
        tDefeatBase.Actions.Add(TriggerAction.Wait(2000));
        tDefeatBase.Actions.Add(TriggerAction.Defeat());
        triggers.Add(tDefeatBase);

        var tDefeatHero = new ChkTrigger();
        tDefeatHero.Conditions.Add(TriggerCondition.CommandAtMost(0, UNIT_HUNTER_KILLER, 0));
        tDefeatHero.Players[0] = 1;
        tDefeatHero.Actions.Add(TriggerAction.DisplayText((uint)sMsgDefeatHero));
        tDefeatHero.Actions.Add(TriggerAction.Wait(2000));
        tDefeatHero.Actions.Add(TriggerAction.Defeat());
        triggers.Add(tDefeatHero);

        doc.SetSectionData("TRIG", ChkTrigger.SerializeAll(triggers));
        doc.SetSectionData("STRx", strx.Serialize());

        byte[] finalChk = doc.Serialize();
        Directory.CreateDirectory(Path.GetDirectoryName(outputMapPath)!);
        MpqArchive.WriteArchive(outputMapPath, new Dictionary<string, byte[]>
        {
            [@"staredit\scenario.chk"] = finalChk
        }, compressZlib: false);

        Console.WriteLine($"Successfully built EP01_M02: {outputMapPath}");
        Console.WriteLine($"  Base map: {Path.GetFileName(baseMapPath)}");
        Console.WriteLine($"  CHK size: {finalChk.Length} bytes, Units: {units.Count}, Triggers: {triggers.Count}, Briefing actions: {briefing.Actions.Count}");
    }
}
