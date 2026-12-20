using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace ScxTool;

/// <summary>
/// Builds EP01_M03: "붉은 복수전 (Crimson Vengeance)" — Episode 1 Climax!
/// Reacts directly to EP01_M02 replay (02.rep):
/// - Hero 추적자 크라크 (Hunter Killer) is KIA! Replaced by new Hive vanguard hero: 파쇄자 보라크 (Torrasque, ID 48).
/// - Helion Syndicate (Terran) is shattered — only a small abandoned outpost with rescuable Marines/Tanks remains at 5 o'clock.
/// - Orin Conclave (Protoss) dominates both 11 o'clock (P2, Blue) and 1 o'clock (P3, Teal) as ONE allied empire.
/// - UPGRADED AI: BOTH Protoss bases run Brood War Expansion Melee AI ("PMCx"), so they actively EXPAND, tech up, and coordinate!
/// Base map: (4)Attitude SE 2.1.scx (Jungle tileset)
/// </summary>
public static class Ep01M03Builder
{
    private const ushort UNIT_MARINE = 0;
    private const ushort UNIT_SIEGE_TANK = 5;
    private const ushort UNIT_MEDIC = 34;

    private const ushort UNIT_ZERGLING = 37;
    private const ushort UNIT_HYDRALISK = 38;
    private const ushort UNIT_DRONE = 41;
    private const ushort UNIT_OVERLORD = 42;
    private const ushort UNIT_QUEEN = 45;
    private const ushort UNIT_TORRASQUE = 48; // Ultralisk Hero (800 HP, 4 armor!)
    private const ushort UNIT_LURKER = 103;

    private const ushort UNIT_PROBE = 64;
    private const ushort UNIT_ZEALOT = 65;
    private const ushort UNIT_DRAGOON = 66;
    private const ushort UNIT_OBSERVER = 84;

    private const ushort UNIT_BUNKER = 125;

    private const ushort UNIT_HIVE = 133;
    private const ushort UNIT_HYDRALISK_DEN = 135;
    private const ushort UNIT_QUEENS_NEST = 138;
    private const ushort UNIT_ULTRALISK_CAVERN = 140;
    private const ushort UNIT_SPAWNING_POOL = 142;
    private const ushort UNIT_SUNKEN_COLONY = 146;

    private const ushort UNIT_NEXUS = 154;
    private const ushort UNIT_PYLON = 156;
    private const ushort UNIT_GATEWAY = 160;
    private const ushort UNIT_PHOTON_CANNON = 162;
    private const ushort UNIT_FORGE = 166;
    private const ushort UNIT_CYBERNETICS_CORE = 164;

    private const ushort UNIT_START_LOCATION = 214;
    private const ushort COND_ANY_UNIT = 229;
    private const ushort COND_BUILDINGS = 231;

    public static void Build(string baseMapPath, string outputMapPath)
    {
        var baseMpq = MpqArchive.Open(baseMapPath);
        byte[] rawChk = baseMpq.ReadFile(@"staredit\scenario.chk");
        var doc = ChkDocument.Parse(rawChk);

        var strx = StrxTable.Parse(doc.GetSectionData("STRx") ?? Array.Empty<byte>());
        int sMapName = strx.Add("타로스-IV EP01 M03: 붉은 복수전");
        int sMapDesc = strx.Add("타로스-IV 전선 제3화 (제1장 클라이맥스)\r\n" +
                                "M02 결과 반영: 크라크 전사 / 토라스크 '보라크' 부임 / 헬리온 붕괴\r\n" +
                                "AI 업그레이드: 오린 수호회 2기지 확장형 AI(PMCx) 가동!");

        int sForce1 = strx.Add("칼락스 군체");
        int sForce2 = strx.Add("오린 수호회");
        int sForce3 = strx.Add("Force 3");
        int sForce4 = strx.Add("Force 4");

        int sLocP1 = strx.Add("P1_Kalax_SW");
        int sLocP2 = strx.Add("P2_Orin_NW");
        int sLocP3 = strx.Add("P3_Orin_NE");
        int sLocP4 = strx.Add("P4_Helion_SE");
        int sLocCenter = strx.Add("Center_Jungle");

        int sWavBeep = strx.Add(@"sound\Misc\UTmWht00.WAV");
        int sWavAlert = strx.Add(@"sound\Misc\TRescue.wav");

        // Concise Objectives — fits cleanly in the bottom-left Objectives box!
        string objectivesText =
            "[주 목표]\r\n" +
            "- 11시·1시 오린 수호회 파괴\r\n" +
            "[보조 목표]\r\n" +
            "- 5시 헬리온 생존자 회수\r\n" +
            "- 보라크 생존 (생존 시 강화)";
        int sObjectives = strx.Add(objectivesText);

        // Briefing dialogue — 여왕 비라쉬 (Queen ID 45) & 파쇄자 보라크 (Torrasque ID 48)!
        int sBrief1 = strx.Add(
            "\x07여왕 비라쉬: \x04\"정신체시여... 슬픈 소식입니다. 궤도 전투에서 선봉 대장 " +
            "'추적자 크라크'가 전사했습니다. 하지만 헬리온 개척단은 완전히 붕괴했습니다.\"");
        int sBrief2 = strx.Add(
            "\x07파쇄자 보라크: \x04\"크라크의 피는 헛되지 않을 것이다. 나는 하이브의 분노로 태어난 " +
            "'보라크'. 이제 내가 선봉에서 오린 수호회를 산산조각 내겠다!\"");
        int sBrief3 = strx.Add(
            "\x07여왕 비라쉬: \x04\"오린 수호회가 11시와 1시에 대규모 확장 기지를 구축했습니다. " +
            "이제 저들은 행성 전역으로 멀티를 넓히며 총공세를 준비 중입니다.\"");
        int sBrief4 = strx.Add(
            "\x07파쇄자 보라크: \x04\"5시 방향에 버려진 헬리온 생존자들도 포착됐다. " +
            "놈들의 시즈 탱크까지 끌어모아 크라크의 원수를 갚자!\"");

        // In-game messages
        int sMsgStart = strx.Add(
            "\x07여왕 비라쉬: \x04\"주의하십시오! 11시와 1시 프로토스는 이제 직접 확장을 시도하는 " +
            "강력한 군단입니다. 초중반 방어와 역공 타이밍이 중요합니다!\"");
        int sMsgRescue = strx.Add(
            "\x07헬리온 생존병: \x04\"어차피 망한 개척단이다... 살려만 주면 프로토스 놈들을 같이 날려주지!\"");
        int sMsgHalfClear = strx.Add(
            "\x07파쇄자 보라크: \x04\"한쪽 기지가 무너졌다! 남은 오린 수호회도 끝장내라!\"");
        int sMsgVictory = strx.Add(
            "\x07여왕 비라쉬: \x04\"해냈습니다! 오린 수호회의 주력이 무너지고 크라크의 원수를 갚았습니다. " +
            "제1장 타로스-IV 전선 승리!\"");
        int sMsgDefeatBase = strx.Add(
            "\x06작전 실패: \x04칼락스 군체의 모든 구조물이 파괴되었습니다.");
        int sMsgDefeatHero = strx.Add(
            "\x06영웅 전사: \x04파쇄자 보라크가 쓰러졌습니다! (전투는 계속됩니다 — 다음 미션 생존 보너스 상실)");

        byte[] sprp = new byte[4];
        BitConverter.GetBytes((ushort)sMapName).CopyTo(sprp, 0);
        BitConverter.GetBytes((ushort)sMapDesc).CopyTo(sprp, 2);
        doc.SetSectionData("SPRP", sprp);

        // Players: P1=Human(Zerg), P2=Computer(Protoss), P3=Computer(Protoss, Allied w/ P2!), P4=RescuePassive(Terran)
        byte[] ownr = { 6, 5, 5, 3, 0, 0, 0, 0, 0, 0, 0, 0 };
        doc.SetSectionData("OWNR", ownr);
        doc.SetSectionData("IOWN", (byte[])ownr.Clone());

        byte[] side = { 0, 2, 2, 1, 7, 7, 7, 7, 7, 7, 7, 4 };
        doc.SetSectionData("SIDE", side);

        byte[] colr = { 3, 1, 2, 0, 4, 5, 6, 7 }; // P1 Purple Zerg, P2 Blue Protoss, P3 Teal Protoss, P4 Red Terran
        doc.SetSectionData("COLR", colr);

        // FORC: P1+P4 -> Force 1 (Allied), P2+P3 -> Force 2 (Allied Orin Empire!)
        byte[] forc = new byte[20];
        forc[0] = 0; forc[1] = 1; forc[2] = 1; forc[3] = 0;
        forc[4] = 2; forc[5] = 2; forc[6] = 2; forc[7] = 2;
        BitConverter.GetBytes((ushort)sForce1).CopyTo(forc, 8);
        BitConverter.GetBytes((ushort)sForce2).CopyTo(forc, 10);
        BitConverter.GetBytes((ushort)sForce3).CopyTo(forc, 12);
        BitConverter.GetBytes((ushort)sForce4).CopyTo(forc, 14);
        forc[16] = 0x0E; // Force 1: Allies + AlliedVictory + SharedVision
        forc[17] = 0x0E; // Force 2: Allied Protoss Empire!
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
        SetLoc(1, 0, 3456, 768, 4096, sLocP1);
        SetLoc(2, 0, 0, 800, 768, sLocP2);
        SetLoc(3, 3328, 0, 4096, 768, sLocP3);
        SetLoc(4, 3392, 3456, 4096, 4096, sLocP4);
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

        // Player 1 (SW, 7 o'clock) — Hive Kalax Brood + NEW Hero 파쇄자 보라크 (Torrasque!)
        int p1x = slSW.X, p1y = slSW.Y;
        AddUnit(UNIT_HIVE, 0, p1x, p1y);
        AddUnit(UNIT_SPAWNING_POOL, 0, p1x + 192, p1y - 64);
        AddUnit(UNIT_HYDRALISK_DEN, 0, p1x + 192, p1y + 16);
        AddUnit(UNIT_QUEENS_NEST, 0, p1x + 192, p1y + 96);
        AddUnit(UNIT_ULTRALISK_CAVERN, 0, p1x + 304, p1y + 64);
        AddUnit(UNIT_SUNKEN_COLONY, 0, p1x + 288, p1y - 112);
        AddUnit(UNIT_SUNKEN_COLONY, 0, p1x + 288, p1y - 32);
        for (int i = 0; i < 8; i++)
            AddUnit(UNIT_DRONE, 0, p1x - 88 + (i % 2) * 32, p1y - 64 + (i / 2) * 36);
        AddUnit(UNIT_OVERLORD, 0, p1x + 64, p1y - 96);
        AddUnit(UNIT_OVERLORD, 0, p1x + 128, p1y - 64);
        AddUnit(UNIT_OVERLORD, 0, p1x + 224, p1y - 160);
        // Hero Torrasque + Hydra/Lurker vanguard
        AddUnit(UNIT_TORRASQUE, 0, p1x + 128, p1y - 192);
        AddUnit(UNIT_LURKER, 0, p1x + 96, p1y - 240);
        AddUnit(UNIT_LURKER, 0, p1x + 160, p1y - 240);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_HYDRALISK, 0, p1x + 224 + (i % 3) * 32, p1y - 224 + (i / 3) * 32);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_ZERGLING, 0, p1x + 32 + (i % 2) * 28, p1y - 176 + (i / 2) * 28);

        // Player 2 (NW, 11 o'clock) — Orin Conclave Vanguard Base (Expanding Melee AI: PMCx!)
        int p2x = slNW.X, p2y = slNW.Y;
        AddUnit(UNIT_NEXUS, 1, p2x, p2y);
        AddUnit(UNIT_PYLON, 1, p2x + 176, p2y - 32);
        AddUnit(UNIT_GATEWAY, 1, p2x + 176, p2y + 48);
        AddUnit(UNIT_FORGE, 1, p2x + 176, p2y + 144);
        AddUnit(UNIT_PHOTON_CANNON, 1, p2x + 272, p2y + 144);
        AddUnit(UNIT_PHOTON_CANNON, 1, p2x + 272, p2y + 208);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_PROBE, 1, p2x - 88 + (i % 2) * 32, p2y - 48 + (i / 2) * 40);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_ZEALOT, 1, p2x + 224 + (i % 2) * 32, p2y + 240 + (i / 2) * 32);
        AddUnit(UNIT_DRAGOON, 1, p2x + 304, p2y + 256);

        // Player 3 (NE, 1 o'clock) — Orin Conclave Main Base (Expanding Melee AI: PMCx!)
        int p3x = slNE.X, p3y = slNE.Y;
        AddUnit(UNIT_NEXUS, 2, p3x, p3y);
        AddUnit(UNIT_PYLON, 2, p3x - 160, p3y + 32);
        AddUnit(UNIT_GATEWAY, 2, p3x - 256, p3y + 32);
        AddUnit(UNIT_CYBERNETICS_CORE, 2, p3x - 256, p3y + 128);
        AddUnit(UNIT_PHOTON_CANNON, 2, p3x - 256, p3y + 224);
        AddUnit(UNIT_PHOTON_CANNON, 2, p3x - 176, p3y + 224);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_PROBE, 2, p3x + 80 + (i % 2) * 32, p3y - 48 + (i / 2) * 40);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_ZEALOT, 2, p3x - 288 + (i % 2) * 32, p3y + 272 + (i / 2) * 32);
        for (int i = 0; i < 2; i++)
            AddUnit(UNIT_DRAGOON, 2, p3x - 208 + i * 40, p3y + 288);
        AddUnit(UNIT_OBSERVER, 2, p3x - 160, p3y + 272);

        // Player 4 (SE, 5 o'clock) — Abandoned Helion Terran Survivors (Rescue Passive!)
        int p4x = slSE.X, p4y = slSE.Y;
        AddUnit(UNIT_BUNKER, 3, p4x - 96, p4y - 96);
        AddUnit(UNIT_SIEGE_TANK, 3, p4x - 160, p4y - 64);
        AddUnit(UNIT_SIEGE_TANK, 3, p4x - 160, p4y - 128);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_MARINE, 3, p4x - 96 + (i % 2) * 28, p4y - 32 + (i / 2) * 28);
        AddUnit(UNIT_MEDIC, 3, p4x - 32, p4y - 32);
        AddUnit(UNIT_MEDIC, 3, p4x - 32, p4y - 64);

        doc.SetSectionData("UNIT", ChkUnit.SerializeAll(units));

        // Briefing (MBRF) — 여왕 비라쉬 (Queen ID 45) & 파쇄자 보라크 (Torrasque ID 48)
        var briefing = new ChkTrigger();
        briefing.Conditions.Add(TriggerCondition.BriefingCondition());
        briefing.Players[0] = 1;

        briefing.Actions.Add(TriggerAction.BriefingMissionObjectives((uint)sObjectives));
        briefing.Actions.Add(TriggerAction.BriefingWait(600));
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(0, UNIT_QUEEN));
        briefing.Actions.Add(TriggerAction.BriefingWait(400));
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(1, UNIT_TORRASQUE));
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
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(0, 4600));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief3, 5200));
        briefing.Actions.Add(TriggerAction.BriefingWait(5400));

        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(1, 4200));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief4, 4800));
        briefing.Actions.Add(TriggerAction.BriefingWait(4200));

        doc.SetSectionData("MBRF", ChkTrigger.SerializeAll(new[] { briefing }));

        // Triggers (TRIG)
        var triggers = new List<ChkTrigger>();

        var tInitP1 = new ChkTrigger();
        tInitP1.Conditions.Add(TriggerCondition.Always());
        tInitP1.Players[0] = 1;
        tInitP1.Actions.Add(TriggerAction.SetResources(0, 500, 0));
        tInitP1.Actions.Add(TriggerAction.SetResources(0, 250, 1));
        tInitP1.Actions.Add(TriggerAction.CenterView(1));
        tInitP1.Actions.Add(TriggerAction.SetMissionObjectives((uint)sObjectives));
        tInitP1.Actions.Add(TriggerAction.Wait(1500));
        tInitP1.Actions.Add(TriggerAction.PlayWav((uint)sWavBeep));
        tInitP1.Actions.Add(TriggerAction.DisplayText((uint)sMsgStart));
        triggers.Add(tInitP1);

        // Player 2 (11 o'clock Protoss) — Brood War EXPANDING Melee AI ("PMCx")!
        var tInitP2 = new ChkTrigger();
        tInitP2.Conditions.Add(TriggerCondition.Always());
        tInitP2.Players[1] = 1;
        tInitP2.Actions.Add(TriggerAction.SetResources(1, 600, 0));
        tInitP2.Actions.Add(TriggerAction.SetResources(1, 300, 1));
        tInitP2.Actions.Add(TriggerAction.RunAiScriptAtLocation("PMCx", 2));
        triggers.Add(tInitP2);

        // Player 3 (1 o'clock Protoss) — Brood War EXPANDING Melee AI ("PMCx")!
        var tInitP3 = new ChkTrigger();
        tInitP3.Conditions.Add(TriggerCondition.Always());
        tInitP3.Players[2] = 1;
        tInitP3.Actions.Add(TriggerAction.SetResources(2, 600, 0));
        tInitP3.Actions.Add(TriggerAction.SetResources(2, 300, 1));
        tInitP3.Actions.Add(TriggerAction.RunAiScriptAtLocation("PMCx", 3));
        triggers.Add(tInitP3);

        // Rescue abandoned Helion Terran survivors
        var tRescue = new ChkTrigger();
        tRescue.Conditions.Add(TriggerCondition.CommandAtMost(3, COND_ANY_UNIT, 0));
        tRescue.Players[0] = 1;
        tRescue.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tRescue.Actions.Add(TriggerAction.DisplayText((uint)sMsgRescue));
        triggers.Add(tRescue);

        // Half-way milestone
        var tHalf1 = new ChkTrigger();
        tHalf1.Conditions.Add(TriggerCondition.CommandAtMost(1, COND_BUILDINGS, 0));
        tHalf1.Players[0] = 1;
        tHalf1.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tHalf1.Actions.Add(TriggerAction.DisplayText((uint)sMsgHalfClear));
        triggers.Add(tHalf1);

        // Victory — BOTH Protoss empires (P2 & P3) destroyed!
        var tVictory = new ChkTrigger();
        tVictory.Conditions.Add(TriggerCondition.CommandAtMost(1, COND_BUILDINGS, 0));
        tVictory.Conditions.Add(TriggerCondition.CommandAtMost(2, COND_BUILDINGS, 0));
        tVictory.Players[0] = 1;
        tVictory.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tVictory.Actions.Add(TriggerAction.DisplayText((uint)sMsgVictory));
        tVictory.Actions.Add(TriggerAction.Wait(3500));
        tVictory.Actions.Add(TriggerAction.Victory());
        triggers.Add(tVictory);

        // Defeat — All Zerg buildings destroyed
        var tDefeatBase = new ChkTrigger();
        tDefeatBase.Conditions.Add(TriggerCondition.CommandAtMost(0, COND_BUILDINGS, 0));
        tDefeatBase.Players[0] = 1;
        tDefeatBase.Actions.Add(TriggerAction.DisplayText((uint)sMsgDefeatBase));
        tDefeatBase.Actions.Add(TriggerAction.Wait(2000));
        tDefeatBase.Actions.Add(TriggerAction.Defeat());
        triggers.Add(tDefeatBase);

        // Hero KIA notification — does NOT fail the mission! (Loses hero survival bonus for next mission)
        var tHeroKia = new ChkTrigger();
        tHeroKia.Conditions.Add(TriggerCondition.CommandAtMost(0, UNIT_TORRASQUE, 0));
        tHeroKia.Players[0] = 1;
        tHeroKia.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tHeroKia.Actions.Add(TriggerAction.DisplayText((uint)sMsgDefeatHero));
        triggers.Add(tHeroKia);

        doc.SetSectionData("TRIG", ChkTrigger.SerializeAll(triggers));
        doc.SetSectionData("STRx", strx.Serialize());

        byte[] finalChk = doc.Serialize();
        Directory.CreateDirectory(Path.GetDirectoryName(outputMapPath)!);
        MpqArchive.WriteArchive(outputMapPath, new Dictionary<string, byte[]>
        {
            [@"staredit\scenario.chk"] = finalChk
        }, compressZlib: false);

        Console.WriteLine($"Successfully built EP01_M03: {outputMapPath}");
        Console.WriteLine($"  Base map: {Path.GetFileName(baseMapPath)}");
        Console.WriteLine($"  CHK size: {finalChk.Length} bytes, Units: {units.Count}, Triggers: {triggers.Count}, Briefing actions: {briefing.Actions.Count}");
    }
}
