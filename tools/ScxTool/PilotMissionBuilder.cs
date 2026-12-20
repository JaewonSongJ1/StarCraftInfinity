using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace ScxTool;

/// <summary>
/// Builds Pilot Test Mission 01 on top of official (4)Polypoid 1.75.scx:
/// - Player 1 (Human, Terran, Blue) at 7 o'clock with base, initial strike force, and Hero Jim Raynor (Marine)
/// - Player 2 (Computer, Zerg Vanguard, Red) at 11 o'clock with Zerg Campaign Easy AI (ZLOf)
/// - Player 3 (Computer, Zerg Main Hive, Purple) at 1 o'clock with Zerg Campaign Medium AI (ZMED)
/// - Player 4 (Rescue Passive, Terran, Yellow) at 5 o'clock with stranded reinforcement squad
/// - Full Mission Briefing (MBRF) featuring Jim Raynor & Sarah Kerrigan dialogue + objectives
/// - Complete In-Game Triggers (TRIG): resources, AI activation, mid-mission event, victory/defeat conditions
/// </summary>
public static class PilotMissionBuilder
{
    // Verified StarCraft: Brood War Unit IDs (units.dat)
    private const ushort UNIT_MARINE = 0;
    private const ushort UNIT_VULTURE = 2;
    private const ushort UNIT_SIEGE_TANK = 5;
    private const ushort UNIT_SCV = 7;
    private const ushort UNIT_SARAH_KERRIGAN = 16;
    private const ushort UNIT_JIM_RAYNOR_MARINE = 20;
    private const ushort UNIT_FIREBAT = 32;
    private const ushort UNIT_MEDIC = 34;
    private const ushort UNIT_ZERGLING = 37;
    private const ushort UNIT_HYDRALISK = 38;
    private const ushort UNIT_DRONE = 41;
    private const ushort UNIT_OVERLORD = 42;
    private const ushort UNIT_MUTALISK = 43;
    private const ushort UNIT_COMMAND_CENTER = 106;
    private const ushort UNIT_SUPPLY_DEPOT = 109;
    private const ushort UNIT_BARRACKS = 111;
    private const ushort UNIT_BUNKER = 125;
    private const ushort UNIT_HATCHERY = 131;
    private const ushort UNIT_LAIR = 132;
    private const ushort UNIT_HYDRALISK_DEN = 135;
    private const ushort UNIT_SPIRE = 141;
    private const ushort UNIT_SPAWNING_POOL = 142;
    private const ushort UNIT_SPORE_COLONY = 144;
    private const ushort UNIT_SUNKEN_COLONY = 146;
    private const ushort UNIT_START_LOCATION = 214;

    private const ushort COND_ANY_UNIT = 229;
    private const ushort COND_BUILDINGS = 231;

    public static void Build(string baseMapPath, string outputMapPath)
    {
        var baseMpq = MpqArchive.Open(baseMapPath);
        byte[] rawChk = baseMpq.ReadFile(@"staredit\scenario.chk");
        var doc = ChkDocument.Parse(rawChk);

        // 1. Parse and update STRx (UTF-8 strings)
        var strx = StrxTable.Parse(doc.GetSectionData("STRx") ?? Array.Empty<byte>());
        int sMapName = strx.Add("테스트 미션 01: 폴리포이드 탈환");
        int sMapDesc = strx.Add("StarCraft 커스텀 캠페인 파일럿 테스트 미션\r\n" +
                                "베이스 지형: (4)Polypoid 1.75\r\n" +
                                "목표: 11시·1시 저그 군단 섬멸 (짐 레이너 생존 필수)");

        int sForce1 = strx.Add("연합군 사령부");
        int sForce2 = strx.Add("저그 군단");
        int sForce3 = strx.Add("Force 3");
        int sForce4 = strx.Add("Force 4");

        int sLocP1 = strx.Add("P1_Base_7");
        int sLocP2 = strx.Add("P2_Zerg_11");
        int sLocP3 = strx.Add("P3_Zerg_1");
        int sLocP4 = strx.Add("P4_Rescue_5");
        int sLocCenter = strx.Add("Center_Zone");

        // Built-in StarCraft sound paths (guaranteed present in SC1 / Remastered)
        int sWavBeep = strx.Add(@"sound\Misc\UTmWht00.WAV");
        int sWavRescue = strx.Add(@"sound\Misc\TRescue.wav");

        // Mission objectives (both Briefing and In-Game)
        string objectivesText =
            "■ 주 목표\r\n" +
            "- 11시와 1시의 저그 군단 건물을 모두 파괴하십시오.\r\n" +
            "- 짐 레이너는 반드시 생존해야 합니다.\r\n" +
            "■ 보조 목표\r\n" +
            "- 5시 방향에 고립된 아군 지원 부대를 찾아 구조하십시오.";
        int sObjectives = strx.Add(objectivesText);

        // Briefing dialogue lines (4 crisp lines between Jim Raynor & Sarah Kerrigan)
        int sBrief1 = strx.Add(
            "\x07짐 레이너: \x04\"지휘관, 폴리포이드 전초기지에 도착했다. " +
            "11시와 1시 방향에서 대규모 저그 생체 신호가 잡히고 있어.\"");
        int sBrief2 = strx.Add(
            "\x07사라 케리건: \x04\"11시 쪽은 전위 부대야. 먼저 그쪽을 밀어내고 확장을 확보한 뒤, " +
            "1시 저그 주력 기지를 공략하는 게 좋겠어.\"");
        int sBrief3 = strx.Add(
            "\x07짐 레이너: \x04\"그리고 5시 구역에서 아군 조난 신호가 포착됐다. " +
            "여유가 되면 수색해서 지원군을 합류시켜.\"");
        int sBrief4 = strx.Add(
            "\x07사라 케리건: \x04\"준비됐으면 바로 작전을 개시하자. 행운을 빌어, 지휘관!\"");

        // In-game event messages
        int sMsgStart = strx.Add(
            "\x07짐 레이너: \x04\"기지 방어를 정비하고 병력을 모아 11시 저그 전초기지부터 밀어버리자!\"");
        int sMsgP2Clear = strx.Add(
            "\x07사라 케리건: \x04\"11시 저그 전위대를 완전히 정리했어! 이제 1시 본진만 남았다.\"");
        int sMsgRescue = strx.Add(
            "\x07고립 부대 해병: \x04\"살았습니다, 사령관님! 지금부터 지휘관님의 지휘에 따르겠습니다!\"");
        int sMsgVictory = strx.Add(
            "\x07짐 레이너: \x04\"해냈군! 폴리포이드 구역의 저그를 모두 소탕했다. 훌륭한 지휘였어!\"");
        int sMsgDefeatBase = strx.Add(
            "\x06작전 실패: \x04아군 기지가 모두 파괴되었습니다.");
        int sMsgDefeatRaynor = strx.Add(
            "\x06작전 실패: \x04짐 레이너가 전사했습니다!");

        // 2. Scenario Properties (SPRP)
        byte[] sprp = new byte[4];
        BitConverter.GetBytes((ushort)sMapName).CopyTo(sprp, 0);
        BitConverter.GetBytes((ushort)sMapDesc).CopyTo(sprp, 2);
        doc.SetSectionData("SPRP", sprp);

        // 3. Players: OWNR, IOWN, SIDE, COLR
        // P1=Human(6), P2=Computer(5), P3=Computer(5), P4=RescuePassive(3), P5..P12=Inactive(0)
        byte[] ownr = { 6, 5, 5, 3, 0, 0, 0, 0, 0, 0, 0, 0 };
        doc.SetSectionData("OWNR", ownr);
        doc.SetSectionData("IOWN", (byte[])ownr.Clone());

        // SIDE: 0=Zerg, 1=Terran, 2=Protoss, 4=Neutral, 7=Inactive
        byte[] side = { 1, 0, 0, 1, 7, 7, 7, 7, 7, 7, 7, 4 };
        doc.SetSectionData("SIDE", side);

        // COLR: 0=Red, 1=Blue, 2=Teal, 3=Purple, 4=Orange, 5=Brown, 6=White, 7=Yellow
        byte[] colr = { 1, 0, 3, 7, 4, 5, 6, 2 };
        doc.SetSectionData("COLR", colr);

        // 4. Forces (FORC - 20 bytes)
        // P1(0)->F0, P2(1)->F1, P3(2)->F1, P4(3)->F0, P5..P8->F2
        // Force flags: 0x0E = Allies(2) | AlliedVictory(4) | SharedVision(8) — RandomStart(1) MUST be OFF!
        byte[] forc = new byte[20];
        forc[0] = 0; forc[1] = 1; forc[2] = 1; forc[3] = 0;
        forc[4] = 2; forc[5] = 2; forc[6] = 2; forc[7] = 2;
        BitConverter.GetBytes((ushort)sForce1).CopyTo(forc, 8);
        BitConverter.GetBytes((ushort)sForce2).CopyTo(forc, 10);
        BitConverter.GetBytes((ushort)sForce3).CopyTo(forc, 12);
        BitConverter.GetBytes((ushort)sForce4).CopyTo(forc, 14);
        forc[16] = 0x0E; // Force 1: Allies + AlliedVictory + SharedVision, NO Random Start
        forc[17] = 0x0E; // Force 2: Allies + AlliedVictory + SharedVision, NO Random Start
        forc[18] = 0x00;
        forc[19] = 0x00;
        doc.SetSectionData("FORC", forc);

        // 5. Locations (MRGN - 255 slots * 20 bytes = 5100 bytes; keep slot 64 = Anywhere!)
        byte[] mrgn = (byte[])(doc.GetSectionData("MRGN") ?? new byte[5100]).Clone();
        void SetLoc(int loc1Based, uint left, uint top, uint right, uint bottom, int nameStrId)
        {
            int o = (loc1Based - 1) * 20;
            BitConverter.GetBytes(left).CopyTo(mrgn, o);
            BitConverter.GetBytes(top).CopyTo(mrgn, o + 4);
            BitConverter.GetBytes(right).CopyTo(mrgn, o + 8);
            BitConverter.GetBytes(bottom).CopyTo(mrgn, o + 12);
            BitConverter.GetBytes((ushort)nameStrId).CopyTo(mrgn, o + 16);
            BitConverter.GetBytes((ushort)0x0000).CopyTo(mrgn, o + 18); // all elevations enabled
        }
        SetLoc(1, 0, 3456, 768, 4096, sLocP1);       // 7 o'clock Main (P1)
        SetLoc(2, 0, 0, 800, 704, sLocP2);           // 11 o'clock Main (P2 Zerg AI town)
        SetLoc(3, 3328, 0, 4096, 768, sLocP3);       // 1 o'clock Main (P3 Zerg AI town)
        SetLoc(4, 3520, 3520, 4032, 4032, sLocP4);   // 5 o'clock Rescue Zone (P4)
        SetLoc(5, 1792, 1792, 2304, 2304, sLocCenter); // Center
        doc.SetSectionData("MRGN", mrgn);

        // 6. Units (UNIT) — keep all minerals, geysers, critters; reassign Start Locations; place bases & armies!
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        // Remove original Start Locations so we assign them cleanly to P1=7, P2=11, P3=1, P4=5
        units.RemoveAll(u => u.UnitId == UNIT_START_LOCATION);

        uint nextSerial = (units.Count > 0 ? units.Max(u => u.Serial) : 1000u) + 1u;

        void AddUnit(ushort unitId, byte owner, int x, int y)
        {
            units.Add(new ChkUnit
            {
                Serial = nextSerial++,
                X = (ushort)x,
                Y = (ushort)y,
                UnitId = unitId,
                Owner = owner,
                HpPercent = 100,
                ShieldPercent = 100,
                EnergyPercent = 100,
                ValidSpecialProps = 0,
                ValidProps = 0
            });
        }

        // Helper for tile-aligned buildings:
        // 4x3 (CC, Barracks, Hatchery, Lair): center X = tileX * 32, Y = tileY * 32 + 16
        // 3x2 (Supply Depot, Bunker, Pool, HydraDen): center X = tileX * 32 + 16, Y = tileY * 32
        // 2x2 (Sunken, Spore, Spire): center X = tileX * 32, Y = tileY * 32
        void AddBuilding4x3(ushort unitId, byte owner, int tileX, int tileY)
            => AddUnit(unitId, owner, tileX * 32, tileY * 32 + 16);
        void AddBuilding3x2(ushort unitId, byte owner, int tileX, int tileY)
            => AddUnit(unitId, owner, tileX * 32 + 16, tileY * 32);
        void AddBuilding2x2(ushort unitId, byte owner, int tileX, int tileY)
            => AddUnit(unitId, owner, tileX * 32, tileY * 32);

        // --- Start Locations (Exact original Polypoid coordinates!) ---
        AddUnit(UNIT_START_LOCATION, 0, 288, 3760);  // P1: 7 o'clock
        AddUnit(UNIT_START_LOCATION, 1, 288, 272);   // P2: 11 o'clock
        AddUnit(UNIT_START_LOCATION, 2, 3808, 336);  // P3: 1 o'clock
        AddUnit(UNIT_START_LOCATION, 3, 3808, 3760); // P4: 5 o'clock

        // === PLAYER 1 (7 o'clock — Human Terran, Blue) ===
        AddUnit(UNIT_COMMAND_CENTER, 0, 288, 3760);      // Exact StartLoc (tile 9.0, 117.5)
        AddBuilding4x3(UNIT_BARRACKS, 0, 19, 118);       // (608, 3792) — 100% pure 4/5 plateau (x=17..20, y=117..119)
        AddBuilding3x2(UNIT_SUPPLY_DEPOT, 0, 16, 123);   // (528, 3936) — 100% pure 4/5 (x=15..17, y=122..123)
        AddBuilding3x2(UNIT_SUPPLY_DEPOT, 0, 19, 123);   // (624, 3936) — 100% pure 4/5 (x=18..20, y=122..123)

        // 6 SCVs cleanly between Command Center (left edge x=224) and minerals (x<=192)
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_SCV, 0, 168 + (i % 2) * 32, 3712 + (i / 2) * 44);

        // Hero Jim Raynor (Marine) + initial Terran strike squad (pure 4/5 open ground north of Barracks)
        AddUnit(UNIT_JIM_RAYNOR_MARINE, 0, 560, 3664);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_MARINE, 0, 512 + (i % 3) * 32, 3616 + (i / 3) * 32);
        AddUnit(UNIT_MEDIC, 0, 528, 3680);
        AddUnit(UNIT_MEDIC, 0, 592, 3680);
        AddUnit(UNIT_FIREBAT, 0, 624, 3632);
        AddUnit(UNIT_FIREBAT, 0, 624, 3664);
        AddUnit(UNIT_VULTURE, 0, 640, 3712);

        // === PLAYER 2 (11 o'clock — Enemy Zerg Vanguard, Red, Easy AI) ===
        AddUnit(UNIT_HATCHERY, 1, 288, 272);             // Exact StartLoc (tile 9.0, 8.5)
        AddBuilding3x2(UNIT_SPAWNING_POOL, 1, 14, 7);    // (464, 224) — 100% pure 18/19 (x=13..15, y=6..7)
        AddBuilding3x2(UNIT_HYDRALISK_DEN, 1, 13, 9);    // (432, 288) — 100% pure 18/19 (x=12..14, y=8..9)
        AddBuilding2x2(UNIT_SUNKEN_COLONY, 1, 18, 13);   // (576, 416) — 100% pure 4/5 (x=17..18, y=12..13)
        AddBuilding2x2(UNIT_SUNKEN_COLONY, 1, 18, 15);   // (576, 480) — 100% pure 4/5 (x=17..18, y=14..15)

        // 6 Drones cleanly between Hatchery (left edge x=224) and minerals (x<=192) + 3 Overlords
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_DRONE, 1, 168 + (i % 2) * 32, 224 + (i / 2) * 44);
        AddUnit(UNIT_OVERLORD, 1, 256, 176);
        AddUnit(UNIT_OVERLORD, 1, 352, 224);
        AddUnit(UNIT_OVERLORD, 1, 416, 352);

        // Guarding army at 11 o'clock entrance
        for (int i = 0; i < 8; i++)
            AddUnit(UNIT_ZERGLING, 1, 448 + (i % 4) * 28, 448 + (i / 4) * 28);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_HYDRALISK, 1, 448 + i * 32, 512);

        // Small Zerg vanguard scouting pack near map center (64, 64) = (2048, 2048)
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_ZERGLING, 1, 1984 + i * 36, 2016);
        AddUnit(UNIT_HYDRALISK, 1, 2016, 2080);
        AddUnit(UNIT_HYDRALISK, 1, 2080, 2080);

        // === PLAYER 3 (1 o'clock — Enemy Zerg Main Hive, Purple, Medium AI) ===
        AddUnit(UNIT_LAIR, 2, 3808, 336);                // Exact StartLoc (tile 119.0, 10.5)
        AddBuilding4x3(UNIT_HATCHERY, 2, 114, 15);       // (3648, 496) — 100% pure 18/19 flat plateau
        AddBuilding3x2(UNIT_SPAWNING_POOL, 2, 113, 8);   // (3632, 256)
        AddBuilding3x2(UNIT_HYDRALISK_DEN, 2, 113, 11);  // (3632, 352)
        AddBuilding2x2(UNIT_SPIRE, 2, 115, 6);           // (3680, 192)
        AddBuilding2x2(UNIT_SUNKEN_COLONY, 2, 110, 11);  // (3520, 352)
        AddBuilding2x2(UNIT_SUNKEN_COLONY, 2, 110, 14);  // (3520, 448)
        AddBuilding2x2(UNIT_SUNKEN_COLONY, 2, 110, 17);  // (3520, 544)
        AddBuilding2x2(UNIT_SPORE_COLONY, 2, 113, 18);   // (3616, 576)

        // 7 Drones + 4 Overlords
        for (int i = 0; i < 7; i++)
            AddUnit(UNIT_DRONE, 2, 3896 + (i % 2) * 28, 256 + (i / 2) * 40);
        AddUnit(UNIT_OVERLORD, 2, 3712, 208);
        AddUnit(UNIT_OVERLORD, 2, 3840, 224);
        AddUnit(UNIT_OVERLORD, 2, 3616, 416);
        AddUnit(UNIT_OVERLORD, 2, 3776, 480);

        // Main Hive defense army
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_ZERGLING, 2, 3456 + (i % 3) * 32, 384 + (i / 3) * 32);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_HYDRALISK, 2, 3456 + (i % 3) * 36, 480 + (i / 3) * 36);
        for (int i = 0; i < 3; i++)
            AddUnit(UNIT_MUTALISK, 2, 3648 + i * 48, 288);

        // === PLAYER 4 (5 o'clock — Rescue Passive Stranded Terran Squad, Yellow) ===
        AddBuilding3x2(UNIT_BUNKER, 3, 117, 118);        // (3760, 3776) — 100% pure 4/5 (x=116..118, y=117..118)
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_MARINE, 3, 3728 + (i % 2) * 32, 3824 + (i / 2) * 32);
        AddUnit(UNIT_MEDIC, 3, 3792, 3824);
        AddUnit(UNIT_MEDIC, 3, 3792, 3856);
        AddUnit(UNIT_SIEGE_TANK, 3, 3680, 3824);

        doc.SetSectionData("UNIT", ChkUnit.SerializeAll(units));

        // 7. Mission Briefing (MBRF) — Terran Briefing Room with Jim Raynor (Slot 1) & Sarah Kerrigan (Slot 2)
        var briefing = new ChkTrigger();
        briefing.Conditions.Add(TriggerCondition.BriefingCondition()); // Condition 13 required for MBRF!
        briefing.Players[0] = 1; // Player 1

        // Sequence:
        briefing.Actions.Add(TriggerAction.BriefingMissionObjectives((uint)sObjectives));
        briefing.Actions.Add(TriggerAction.BriefingWait(600));
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(0, UNIT_JIM_RAYNOR_MARINE)); // Slot 1: Jim Raynor
        briefing.Actions.Add(TriggerAction.BriefingWait(400));
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(1, UNIT_SARAH_KERRIGAN));    // Slot 2: Sarah Kerrigan
        briefing.Actions.Add(TriggerAction.BriefingWait(500));

        // Line 1: Raynor
        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(0, 4200));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief1, 5000));
        briefing.Actions.Add(TriggerAction.BriefingWait(5200));

        // Line 2: Kerrigan
        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(1, 4500));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief2, 5200));
        briefing.Actions.Add(TriggerAction.BriefingWait(5400));

        // Line 3: Raynor
        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(0, 4000));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief3, 4800));
        briefing.Actions.Add(TriggerAction.BriefingWait(5000));

        // Line 4: Kerrigan
        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(1, 3200));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief4, 4500));
        briefing.Actions.Add(TriggerAction.BriefingWait(4000));

        doc.SetSectionData("MBRF", ChkTrigger.SerializeAll(new[] { briefing }));

        // 8. In-Game Triggers (TRIG)
        var triggers = new List<ChkTrigger>();

        // Trigger 1: Player 1 Mission Initialization (Resources, Camera, Objectives, Opening Message)
        var tInitP1 = new ChkTrigger();
        tInitP1.Conditions.Add(TriggerCondition.Always());
        tInitP1.Players[0] = 1; // Player 1
        tInitP1.Actions.Add(TriggerAction.SetResources(0, 300, 0)); // 300 Minerals
        tInitP1.Actions.Add(TriggerAction.SetResources(0, 100, 1)); // 100 Gas
        tInitP1.Actions.Add(TriggerAction.CenterView(1));           // Center on 7 o'clock base
        tInitP1.Actions.Add(TriggerAction.SetMissionObjectives((uint)sObjectives));
        tInitP1.Actions.Add(TriggerAction.Wait(1500));
        tInitP1.Actions.Add(TriggerAction.PlayWav((uint)sWavBeep));
        tInitP1.Actions.Add(TriggerAction.DisplayText((uint)sMsgStart));
        triggers.Add(tInitP1);

        // Trigger 2: Player 2 AI Startup (11 o'clock Zerg Vanguard — Zerg Campaign Easy)
        var tInitP2 = new ChkTrigger();
        tInitP2.Conditions.Add(TriggerCondition.Always());
        tInitP2.Players[1] = 1; // Player 2
        tInitP2.Actions.Add(TriggerAction.SetResources(1, 500, 0));
        tInitP2.Actions.Add(TriggerAction.SetResources(1, 250, 1));
        tInitP2.Actions.Add(TriggerAction.RunAiScriptAtLocation("ZLOf", 2)); // Zerg Campaign Easy at Loc 2
        triggers.Add(tInitP2);

        // Trigger 3: Player 3 AI Startup (1 o'clock Zerg Main Hive — Zerg Campaign Medium)
        var tInitP3 = new ChkTrigger();
        tInitP3.Conditions.Add(TriggerCondition.Always());
        tInitP3.Players[2] = 1; // Player 3
        tInitP3.Actions.Add(TriggerAction.SetResources(2, 600, 0));
        tInitP3.Actions.Add(TriggerAction.SetResources(2, 350, 1));
        tInitP3.Actions.Add(TriggerAction.RunAiScriptAtLocation("ZMED", 3)); // Zerg Campaign Medium at Loc 3
        triggers.Add(tInitP3);

        // Trigger 4: Mid-mission milestone — 11 o'clock Zerg Vanguard eliminated!
        var tP2Clear = new ChkTrigger();
        tP2Clear.Conditions.Add(TriggerCondition.CommandAtMost(1, COND_BUILDINGS, 0)); // Player 2 buildings == 0
        tP2Clear.Players[0] = 1;
        tP2Clear.Actions.Add(TriggerAction.PlayWav((uint)sWavRescue));
        tP2Clear.Actions.Add(TriggerAction.DisplayText((uint)sMsgP2Clear));
        triggers.Add(tP2Clear);

        // Trigger 5: Optional Bonus — Stranded 5 o'clock Terran Squad rescued!
        var tRescue = new ChkTrigger();
        tRescue.Conditions.Add(TriggerCondition.CommandAtMost(3, COND_ANY_UNIT, 0)); // Player 4 units == 0 (all rescued)
        tRescue.Players[0] = 1;
        tRescue.Actions.Add(TriggerAction.PlayWav((uint)sWavRescue));
        tRescue.Actions.Add(TriggerAction.DisplayText((uint)sMsgRescue));
        triggers.Add(tRescue);

        // Trigger 6: Victory — Both Zerg bases (P2 and P3) have 0 buildings left!
        var tVictory = new ChkTrigger();
        tVictory.Conditions.Add(TriggerCondition.CommandAtMost(1, COND_BUILDINGS, 0));
        tVictory.Conditions.Add(TriggerCondition.CommandAtMost(2, COND_BUILDINGS, 0));
        tVictory.Players[0] = 1;
        tVictory.Actions.Add(TriggerAction.PlayWav((uint)sWavRescue));
        tVictory.Actions.Add(TriggerAction.DisplayText((uint)sMsgVictory));
        tVictory.Actions.Add(TriggerAction.Wait(3000));
        tVictory.Actions.Add(TriggerAction.Victory());
        triggers.Add(tVictory);

        // Trigger 7: Defeat 1 — Player 1 loses all buildings
        var tDefeatBase = new ChkTrigger();
        tDefeatBase.Conditions.Add(TriggerCondition.CommandAtMost(0, COND_BUILDINGS, 0));
        tDefeatBase.Players[0] = 1;
        tDefeatBase.Actions.Add(TriggerAction.DisplayText((uint)sMsgDefeatBase));
        tDefeatBase.Actions.Add(TriggerAction.Wait(2000));
        tDefeatBase.Actions.Add(TriggerAction.Defeat());
        triggers.Add(tDefeatBase);

        // Trigger 8: Defeat 2 — Hero Jim Raynor (Marine) dies!
        var tDefeatRaynor = new ChkTrigger();
        tDefeatRaynor.Conditions.Add(TriggerCondition.CommandAtMost(0, UNIT_JIM_RAYNOR_MARINE, 0));
        tDefeatRaynor.Players[0] = 1;
        tDefeatRaynor.Actions.Add(TriggerAction.DisplayText((uint)sMsgDefeatRaynor));
        tDefeatRaynor.Actions.Add(TriggerAction.Wait(2000));
        tDefeatRaynor.Actions.Add(TriggerAction.Defeat());
        triggers.Add(tDefeatRaynor);

        doc.SetSectionData("TRIG", ChkTrigger.SerializeAll(triggers));

        // 9. Save updated STRx last (after all strings were added!)
        doc.SetSectionData("STRx", strx.Serialize());

        // 10. Pack into clean StarCraft .scx MPQ archive (uncompressed for 100% compatibility!)
        byte[] finalChk = doc.Serialize();
        Directory.CreateDirectory(Path.GetDirectoryName(outputMapPath)!);
        var files = new Dictionary<string, byte[]>
        {
            [@"staredit\scenario.chk"] = finalChk
        };
        MpqArchive.WriteArchive(outputMapPath, files, compressZlib: false);

        Console.WriteLine($"Successfully built: {outputMapPath}");
        Console.WriteLine($"  CHK size: {finalChk.Length} bytes");
        Console.WriteLine($"  Units: {units.Count}, Triggers: {triggers.Count}, Briefing actions: {briefing.Actions.Count}");
    }
}
