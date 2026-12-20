using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace ScxTool;

/// <summary>
/// Builds EP02_M01: "강철의 반격 (Iron Counterstrike)" — Episode 2 Opener!
/// Features:
/// - Real UNIx Hero Stat Scaling: 파쇄자 보라크 Lv.2 (950 HP, Armor 5, Kaiser Blades DMG 62 +4/upg, custom unit name!)
/// - Non-fatal Hero Rule: if Borak dies, mission continues (just loses next-mission XP bonus!)
/// - In-game Kills Milestones (50 kills / 120 kills -> resource surges + battle cry!)
/// - 2x Expanding Terran Melee AI ("TMCx") at 11 o'clock & 1 o'clock ("강철 방주단")
/// - Reluctant Protoss Exiles (Rescue Passive) at 5 o'clock
/// Base map: (4)Metropolis1.1.scx (Badlands tileset)
/// </summary>
public static class Ep02M01Builder
{
    private const ushort UNIT_MARINE = 0;
    private const ushort UNIT_VULTURE = 2;
    private const ushort UNIT_SIEGE_TANK = 5;
    private const ushort UNIT_SCV = 7;
    private const ushort UNIT_FIREBAT = 32;
    private const ushort UNIT_MEDIC = 34;

    private const ushort UNIT_ZERGLING = 37;
    private const ushort UNIT_HYDRALISK = 38;
    private const ushort UNIT_DRONE = 41;
    private const ushort UNIT_OVERLORD = 42;
    private const ushort UNIT_QUEEN = 45;
    private const ushort UNIT_TORRASQUE = 48;
    private const ushort UNIT_LURKER = 103;

    private const ushort UNIT_ZEALOT = 65;
    private const ushort UNIT_DRAGOON = 66;
    private const ushort UNIT_REAVER = 83;
    private const ushort UNIT_OBSERVER = 84;

    private const ushort UNIT_COMMAND_CENTER = 106;
    private const ushort UNIT_SUPPLY_DEPOT = 109;
    private const ushort UNIT_BARRACKS = 111;
    private const ushort UNIT_FACTORY = 113;
    private const ushort UNIT_BUNKER = 125;

    private const ushort UNIT_HIVE = 133;
    private const ushort UNIT_HYDRALISK_DEN = 135;
    private const ushort UNIT_QUEENS_NEST = 138;
    private const ushort UNIT_ULTRALISK_CAVERN = 140;
    private const ushort UNIT_SPAWNING_POOL = 142;
    private const ushort UNIT_SUNKEN_COLONY = 146;

    private const ushort UNIT_START_LOCATION = 214;
    private const ushort COND_ANY_UNIT = 229;
    private const ushort COND_BUILDINGS = 231;

    private const int WEAPON_KAISER_BLADES_TORRASQUE = 42;

    public static void Build(string baseMapPath, string outputMapPath)
    {
        var baseMpq = MpqArchive.Open(baseMapPath);
        byte[] rawChk = baseMpq.ReadFile(@"staredit\scenario.chk");
        var doc = ChkDocument.Parse(rawChk);

        var strx = StrxTable.Parse(doc.GetSectionData("STRx") ?? Array.Empty<byte>());
        int sMapName = strx.Add("타로스-IV EP02 M01: 강철의 반격");
        int sMapDesc = strx.Add("타로스-IV 전선 제2장 1화\r\n" +
                                "영웅 승급: 파쇄자 보라크 Lv.2 (HP 950 / 방어 5 / 공격 62)\r\n" +
                                "적: 강철 방주단 2기지 확장형 AI (TMCx)");

        int sHeroName = strx.Add("파쇄자 보라크 Lv.2");

        int sForce1 = strx.Add("칼락스 군체");
        int sForce2 = strx.Add("강철 방주단");
        int sForce3 = strx.Add("Force 3");
        int sForce4 = strx.Add("Force 4");

        int sLocP1 = strx.Add("P1_Kalax_SW");
        int sLocP2 = strx.Add("P2_IronArk_NW");
        int sLocP3 = strx.Add("P3_IronArk_NE");
        int sLocP4 = strx.Add("P4_OrinExile_SE");
        int sLocCenter = strx.Add("Center_Wasteland");

        int sWavBeep = strx.Add(@"sound\Misc\UTmWht00.WAV");
        int sWavAlert = strx.Add(@"sound\Misc\TRescue.wav");

        // Concise Objectives — fits cleanly in the bottom-left Objectives box!
        string objectivesText =
            "[주 목표]\r\n" +
            "- 11시·1시 강철 방주단 파괴\r\n" +
            "[보조 목표]\r\n" +
            "- 5시 오린 망명 부대 회수\r\n" +
            "- 보라크 전선 교전+생존\r\n" +
            "- 50/120킬 각성 보너스";
        int sObjectives = strx.Add(objectivesText);

        // Briefing dialogue — 여왕 비라쉬 & 승급한 파쇄자 보라크 Lv.2!
        int sBrief1 = strx.Add(
            "\x07여왕 비라쉬: \x04\"오린 수호회를 무너뜨린 지 얼마 지나지 않았지만, " +
            "새 테란 함대 '강철 방주단'이 행성 황무지에 강하했습니다. 대제독 엘리나 크로스의 본대입니다.\"");
        int sBrief2 = strx.Add(
            "\x07파쇄자 보라크: \x04\"제1장의 피로 내 외골격은 더욱 단단해졌다! " +
            "(Lv.2 승급: 체력 950 / 방어력 5 / 공격력 62) 저 테란 놈들에게 진짜 공포를 보여주지.\"");
        int sBrief3 = strx.Add(
            "\x07여왕 비라쉬: \x04\"강철 방주단은 11시와 1시 두 기지에서 동시에 멀티를 펼치고 있습니다. " +
            "기지 구석에 숨기만 하면 보라크는 성장하지 못합니다. 반드시 전선에 투입하십시오.\"");
        int sBrief4 = strx.Add(
            "\x07파쇄자 보라크: \x04\"5시 방향에 살아남은 오린 프로토스 망명 부대가 있다. " +
            "적의 적은 동지라지... 저들을 흡수해 강철 방주단을 갈아버리자!\"");

        // In-game messages
        int sMsgStart = strx.Add(
            "\x07여왕 비라쉬: \x04\"적 50킬·120킬 달성 시 군체 각성 보너스가 발동합니다! " +
            "보라크와 함께 전선을 돌파하십시오!\"");
        int sMsgKill50 = strx.Add(
            "\x07파쇄자 보라크: \x04\"적 50킬 달성! 피의 기운이 끓어오른다! (미네랄 +250 / 가스 +150)\"");
        int sMsgKill120 = strx.Add(
            "\x07파쇄자 보라크: \x04\"적 120킬 달성! 군체가 폭주한다! (미네랄 +500 / 가스 +300)\"");
        int sMsgRescue = strx.Add(
            "\x07오린 망명자: \x04\"치욕스럽지만... 테란 함대를 막으려면 너희 괴물들과 손잡을 수밖에 없군!\"");
        int sMsgHeroKia = strx.Add(
            "\x06영웅 전사: \x04파쇄자 보라크가 쓰러졌습니다! (전투는 계속됩니다 — 다음 미션 승급 보너스 상실)");
        int sMsgHalf = strx.Add(
            "\x07여왕 비라쉬: \x04\"한쪽 테란 기지를 무너뜨렸습니다! 남은 방주단도 섬멸하십시오!\"");
        int sMsgVictory = strx.Add(
            "\x07파쇄자 보라크: \x04\"강철 방주단이 무너졌다! 타로스-IV의 황무지는 이제 칼락스 군체의 것이다!\"");
        int sMsgDefeatBase = strx.Add(
            "\x06작전 실패: \x04칼락스 군체의 모든 구조물이 파괴되었습니다.");

        // Apply REAL UNIx Hero Stat Scaling for Torrasque (Lv.2: HP 950, Armor 5, DMG 62, +4/upg)
        doc.SetUnixHeroStats(
            unitId: UNIT_TORRASQUE,
            hp: 950,
            armor: 5,
            nameStrId: sHeroName,
            weaponId: WEAPON_KAISER_BLADES_TORRASQUE,
            weaponDamage: 62,
            weaponUpgradeBonus: 4);

        byte[] sprp = new byte[4];
        BitConverter.GetBytes((ushort)sMapName).CopyTo(sprp, 0);
        BitConverter.GetBytes((ushort)sMapDesc).CopyTo(sprp, 2);
        doc.SetSectionData("SPRP", sprp);

        byte[] ownr = { 6, 5, 5, 3, 0, 0, 0, 0, 0, 0, 0, 0 };
        doc.SetSectionData("OWNR", ownr);
        doc.SetSectionData("IOWN", (byte[])ownr.Clone());

        byte[] side = { 0, 1, 1, 2, 7, 7, 7, 7, 7, 7, 7, 4 };
        doc.SetSectionData("SIDE", side);

        byte[] colr = { 3, 0, 7, 1, 4, 5, 6, 2 }; // P1 Purple Zerg, P2 Red Terran, P3 Yellow Terran, P4 Blue Protoss
        doc.SetSectionData("COLR", colr);

        byte[] forc = new byte[20];
        forc[0] = 0; forc[1] = 1; forc[2] = 1; forc[3] = 0;
        forc[4] = 2; forc[5] = 2; forc[6] = 2; forc[7] = 2;
        BitConverter.GetBytes((ushort)sForce1).CopyTo(forc, 8);
        BitConverter.GetBytes((ushort)sForce2).CopyTo(forc, 10);
        BitConverter.GetBytes((ushort)sForce3).CopyTo(forc, 12);
        BitConverter.GetBytes((ushort)sForce4).CopyTo(forc, 14);
        forc[16] = 0x0E;
        forc[17] = 0x0E;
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

        // Player 1 (SW, 7 o'clock) — Kalax Brood + Hero 파쇄자 보라크 Lv.2!
        int p1x = slSW.X, p1y = slSW.Y;
        AddUnit(UNIT_HIVE, 0, p1x, p1y);
        AddUnit(UNIT_SPAWNING_POOL, 0, p1x + 192, p1y - 48);
        AddUnit(UNIT_HYDRALISK_DEN, 0, p1x + 192, p1y + 32);
        AddUnit(UNIT_QUEENS_NEST, 0, p1x + 192, p1y + 112);
        AddUnit(UNIT_ULTRALISK_CAVERN, 0, p1x + 304, p1y + 64);
        AddUnit(UNIT_SUNKEN_COLONY, 0, p1x + 288, p1y - 96);
        AddUnit(UNIT_SUNKEN_COLONY, 0, p1x + 288, p1y - 16);
        for (int i = 0; i < 8; i++)
            AddUnit(UNIT_DRONE, 0, p1x - 88 + (i % 2) * 32, p1y - 64 + (i / 2) * 36);
        AddUnit(UNIT_OVERLORD, 0, p1x + 64, p1y - 96);
        AddUnit(UNIT_OVERLORD, 0, p1x + 128, p1y - 64);
        AddUnit(UNIT_OVERLORD, 0, p1x + 224, p1y - 160);
        // Hero Borak Lv.2 + veteran Hydra/Lurker vanguard!
        AddUnit(UNIT_TORRASQUE, 0, p1x + 128, p1y - 192);
        AddUnit(UNIT_LURKER, 0, p1x + 96, p1y - 240);
        AddUnit(UNIT_LURKER, 0, p1x + 160, p1y - 240);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_HYDRALISK, 0, p1x + 224 + (i % 3) * 32, p1y - 224 + (i / 3) * 32);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_ZERGLING, 0, p1x + 32 + (i % 2) * 28, p1y - 176 + (i / 2) * 28);

        // Player 2 (NW, 11 o'clock) — Iron Ark Forward Base (Expanding Terran AI: TMCx)
        int p2x = slNW.X, p2y = slNW.Y;
        AddUnit(UNIT_COMMAND_CENTER, 1, p2x, p2y);
        AddUnit(UNIT_BARRACKS, 1, p2x + 192, p2y + 32);
        AddUnit(UNIT_SUPPLY_DEPOT, 1, p2x + 192, p2y - 64);
        AddUnit(UNIT_FACTORY, 1, p2x + 144, p2y + 144);
        AddUnit(UNIT_BUNKER, 1, p2x + 272, p2y + 160);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_SCV, 1, p2x - 88 + (i % 2) * 32, p2y - 48 + (i / 2) * 40);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_MARINE, 1, p2x + 288 + (i % 3) * 28, p2y + 208 + (i / 3) * 28);
        AddUnit(UNIT_MEDIC, 1, p2x + 240, p2y + 224);
        AddUnit(UNIT_FIREBAT, 1, p2x + 240, p2y + 256);
        AddUnit(UNIT_VULTURE, 1, p2x + 320, p2y + 240);
        AddUnit(UNIT_SIEGE_TANK, 1, p2x + 192, p2y + 256);

        // Player 3 (NE, 1 o'clock) — Iron Ark Command Base (Expanding Terran AI: TMCx)
        int p3x = slNE.X, p3y = slNE.Y;
        AddUnit(UNIT_COMMAND_CENTER, 2, p3x, p3y);
        AddUnit(UNIT_BARRACKS, 2, p3x - 224, p3y + 32);
        AddUnit(UNIT_SUPPLY_DEPOT, 2, p3x - 160, p3y - 64);
        AddUnit(UNIT_FACTORY, 2, p3x - 224, p3y + 144);
        AddUnit(UNIT_BUNKER, 2, p3x - 288, p3y + 192);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_SCV, 2, p3x + 80 + (i % 2) * 32, p3y - 48 + (i / 2) * 40);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_MARINE, 2, p3x - 320 + (i % 3) * 28, p3y + 240 + (i / 3) * 28);
        AddUnit(UNIT_MEDIC, 2, p3x - 224, p3y + 256);
        AddUnit(UNIT_SIEGE_TANK, 2, p3x - 288, p3y + 272);
        AddUnit(UNIT_SIEGE_TANK, 2, p3x - 224, p3y + 288);

        // Player 4 (SE, 5 o'clock) — Reluctant Orin Protoss Exiles (Rescue Passive!)
        int p4x = slSE.X, p4y = slSE.Y;
        AddUnit(UNIT_ZEALOT, 3, p4x - 128, p4y - 96);
        AddUnit(UNIT_ZEALOT, 3, p4x - 96, p4y - 96);
        AddUnit(UNIT_DRAGOON, 3, p4x - 144, p4y - 48);
        AddUnit(UNIT_DRAGOON, 3, p4x - 96, p4y - 48);
        AddUnit(UNIT_REAVER, 3, p4x - 64, p4y - 128);
        AddUnit(UNIT_OBSERVER, 3, p4x - 128, p4y - 144);

        doc.SetSectionData("UNIT", ChkUnit.SerializeAll(units));

        // Briefing (MBRF)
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
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(1, 4600));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief2, 5200));
        briefing.Actions.Add(TriggerAction.BriefingWait(5400));

        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(0, 4800));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief3, 5400));
        briefing.Actions.Add(TriggerAction.BriefingWait(5600));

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

        // Expanding Terran Melee AI ("TMCx") x 2!
        var tInitP2 = new ChkTrigger();
        tInitP2.Conditions.Add(TriggerCondition.Always());
        tInitP2.Players[1] = 1;
        tInitP2.Actions.Add(TriggerAction.SetResources(1, 600, 0));
        tInitP2.Actions.Add(TriggerAction.SetResources(1, 300, 1));
        tInitP2.Actions.Add(TriggerAction.RunAiScriptAtLocation("TMCx", 2));
        triggers.Add(tInitP2);

        var tInitP3 = new ChkTrigger();
        tInitP3.Conditions.Add(TriggerCondition.Always());
        tInitP3.Players[2] = 1;
        tInitP3.Actions.Add(TriggerAction.SetResources(2, 600, 0));
        tInitP3.Actions.Add(TriggerAction.SetResources(2, 300, 1));
        tInitP3.Actions.Add(TriggerAction.RunAiScriptAtLocation("TMCx", 3));
        triggers.Add(tInitP3);

        // In-game Kill Milestones (50 kills / 120 kills)
        var tKill50 = new ChkTrigger();
        tKill50.Conditions.Add(TriggerCondition.KillsAtLeast(0, COND_ANY_UNIT, 50));
        tKill50.Players[0] = 1;
        tKill50.Actions.Add(TriggerAction.SetResources(0, 250, 0, modifier: 8 /* Add */));
        tKill50.Actions.Add(TriggerAction.SetResources(0, 150, 1, modifier: 8 /* Add */));
        tKill50.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tKill50.Actions.Add(TriggerAction.DisplayText((uint)sMsgKill50));
        triggers.Add(tKill50);

        var tKill120 = new ChkTrigger();
        tKill120.Conditions.Add(TriggerCondition.KillsAtLeast(0, COND_ANY_UNIT, 120));
        tKill120.Players[0] = 1;
        tKill120.Actions.Add(TriggerAction.SetResources(0, 500, 0, modifier: 8 /* Add */));
        tKill120.Actions.Add(TriggerAction.SetResources(0, 300, 1, modifier: 8 /* Add */));
        tKill120.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tKill120.Actions.Add(TriggerAction.DisplayText((uint)sMsgKill120));
        triggers.Add(tKill120);

        // Rescue Protoss Exiles
        var tRescue = new ChkTrigger();
        tRescue.Conditions.Add(TriggerCondition.CommandAtMost(3, COND_ANY_UNIT, 0));
        tRescue.Players[0] = 1;
        tRescue.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tRescue.Actions.Add(TriggerAction.DisplayText((uint)sMsgRescue));
        triggers.Add(tRescue);

        // Half-way milestone
        var tHalf = new ChkTrigger();
        tHalf.Conditions.Add(TriggerCondition.CommandAtMost(1, COND_BUILDINGS, 0));
        tHalf.Players[0] = 1;
        tHalf.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tHalf.Actions.Add(TriggerAction.DisplayText((uint)sMsgHalf));
        triggers.Add(tHalf);

        // Non-fatal Hero KIA notice
        var tHeroKia = new ChkTrigger();
        tHeroKia.Conditions.Add(TriggerCondition.CommandAtMost(0, UNIT_TORRASQUE, 0));
        tHeroKia.Players[0] = 1;
        tHeroKia.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tHeroKia.Actions.Add(TriggerAction.DisplayText((uint)sMsgHeroKia));
        triggers.Add(tHeroKia);

        // Victory — BOTH Iron Ark Terran bases destroyed!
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

        doc.SetSectionData("TRIG", ChkTrigger.SerializeAll(triggers));
        doc.SetSectionData("STRx", strx.Serialize());

        byte[] finalChk = doc.Serialize();
        Directory.CreateDirectory(Path.GetDirectoryName(outputMapPath)!);
        MpqArchive.WriteArchive(outputMapPath, new Dictionary<string, byte[]>
        {
            [@"staredit\scenario.chk"] = finalChk
        }, compressZlib: false);

        Console.WriteLine($"Successfully built EP02_M01: {outputMapPath}");
        Console.WriteLine($"  Base map: {Path.GetFileName(baseMapPath)}");
        Console.WriteLine($"  Hero UNIx: Torrasque Lv.2 (HP=950, Armor=5, Weapon#42 DMG=62 +4/upg)");
        Console.WriteLine($"  CHK size: {finalChk.Length} bytes, Units: {units.Count}, Triggers: {triggers.Count}, Briefing actions: {briefing.Actions.Count}");
    }
}
