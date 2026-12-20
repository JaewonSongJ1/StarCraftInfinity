using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace ScxTool;

/// <summary>
/// Builds EP02_M03: "삼파전: 교차하는 위협 (Three-Way Standoff)"
/// Showcase of the 3-Race Blizzard-style Briefing & Voice Pipeline:
///   - Slot 0: Terran AI Female Adjutant (Unit 106, Command Center) — terran_adjutant (t1.wav)
///   - Slot 1: Zerg Cerebrate (Unit 152, Daggoth) — dual-layer zerg_cerebrate (z1.wav, z2.wav)
///   - Slot 2: Protoss Hero (Unit 77, Fenix Zealot) — Khala-echo protoss_hero (p1.wav)
/// Base map: (4)Polypoid 1.75.scx (Jungle tileset)
/// </summary>
public static class Ep02M03ThreeWayBuilder
{
    private const ushort UNIT_MARINE = 0;
    private const ushort UNIT_SIEGE_TANK = 5;
    private const ushort UNIT_SCV = 7;
    private const ushort UNIT_MEDIC = 34;

    private const ushort UNIT_ZERGLING = 37;
    private const ushort UNIT_HYDRALISK = 38;
    private const ushort UNIT_DRONE = 41;
    private const ushort UNIT_OVERLORD = 42;
    private const ushort UNIT_TORRASQUE = 48;
    private const ushort UNIT_LURKER = 103;

    private const ushort UNIT_PROBE = 64;
    private const ushort UNIT_ZEALOT = 65;
    private const ushort UNIT_DRAGOON = 66;
    private const ushort UNIT_FENIX_ZEALOT = 77;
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
    private const ushort UNIT_CEREBRATE_DAGGOTH = 152;

    private const ushort UNIT_NEXUS = 154;
    private const ushort UNIT_PYLON = 156;
    private const ushort UNIT_GATEWAY = 160;
    private const ushort UNIT_PHOTON_CANNON = 162;
    private const ushort UNIT_CYBERNETICS_CORE = 164;

    private const ushort UNIT_START_LOCATION = 214;
    private const ushort COND_ANY_UNIT = 229;
    private const ushort COND_BUILDINGS = 231;
    private const int WEAPON_KAISER_BLADES_TORRASQUE = 42;

    public static void Build(string baseMapPath, string wavDir, string outputMapPath)
    {
        var baseMpq = MpqArchive.Open(baseMapPath);
        byte[] rawChk = baseMpq.ReadFile(@"staredit\scenario.chk");
        var doc = ChkDocument.Parse(rawChk);

        var strx = StrxTable.Parse(doc.GetSectionData("STRx") ?? Array.Empty<byte>());
        int sMapName = strx.Add("타로스-IV EP02 M03: 삼파전 브리핑");
        int sMapDesc = strx.Add("3종족 음성 브리핑 테스트 (테란 AI 부관 / 저그 세레브레이트 / 프로토스 영웅)\r\n" +
                                "주 목표: 11시 테란 & 1시 프로토스 전멸");

        int sHeroName = strx.Add("파쇄자 보라크 Lv.2");

        int sForce1 = strx.Add("칼락스 군체");
        int sForce2 = strx.Add("강철 방주단");
        int sForce3 = strx.Add("오린 수호회");
        int sForce4 = strx.Add("Force 4");

        int sLocP1 = strx.Add("P1_Kalax_SW");
        int sLocP2 = strx.Add("P2_Terran_NW");
        int sLocP3 = strx.Add("P3_Protoss_NE");
        int sLocP4 = strx.Add("P4_Rescue_SE");

        int sWavBeep = strx.Add(@"sound\Misc\UTmWht00.WAV");
        int sWavAlert = strx.Add(@"sound\Misc\TRescue.wav");

        string wT1 = @"staredit\wav\t1.wav";
        string wP1 = @"staredit\wav\p1.wav";
        string wZ1 = @"staredit\wav\z1.wav";
        string wZ2 = @"staredit\wav\z2.wav";
        int sWavT1 = strx.Add(wT1);
        int sWavP1 = strx.Add(wP1);
        int sWavZ1 = strx.Add(wZ1);
        int sWavZ2 = strx.Add(wZ2);

        byte[] wavSec = (byte[])(doc.GetSectionData("WAV ") ?? new byte[2048]).Clone();
        void RegisterWav(int strId)
        {
            for (int i = 0; i < 512; i++)
            {
                uint cur = BitConverter.ToUInt32(wavSec, i * 4);
                if (cur == (uint)strId) return;
                if (cur == 0)
                {
                    BitConverter.GetBytes((uint)strId).CopyTo(wavSec, i * 4);
                    return;
                }
            }
        }
        RegisterWav(sWavT1);
        RegisterWav(sWavP1);
        RegisterWav(sWavZ1);
        RegisterWav(sWavZ2);
        doc.SetSectionData("WAV ", wavSec);

        string objectivesText =
            "[주 목표]\r\n" +
            "- 11시 강철 방주단 파괴\r\n" +
            "- 1시 오린 수호회 파괴\r\n" +
            "[보조 목표]\r\n" +
            "- 5시 선발대 회수 / 보라크 생존";
        int sObjectives = strx.Add(objectivesText);

        // 3-Race Standoff Subtitles synced with mastered English voices
        int sBriefT1 = strx.Add(
            "\x06테란 AI 부관: \x04\"경고. 타로스-IV 전역에서 미승인 저그 및 프로토스 신호 감지. " +
            "강철 방주단 함대는 전면 궤도 정화를 승인한다.\"");
        int sBriefP1 = strx.Add(
            "\x03프로토스 영웅: \x04\"침묵하라, 테란의 피조물아. 이 행성은 수호회의 것이다. " +
            "너희 기계 덩어리와 추악한 군체 모두 우리의 칼날 앞에 불탈 것이다!\"");
        int sBriefZ1 = strx.Add(
            "\x07저그 세레브레이트: \x04\"어리석은 벌레들... 너희의 쇳덩이와 공허한 자긍심 따위는 하이브 앞에 무의미하다. " +
            "곧 너희의 정수가 내 군체의 양식이 될 것이다.\"");
        int sBriefZ2 = strx.Add(
            "\x07저그 세레브레이트: \x04\"정신체여, 전투가 시작된다. 칼락스 군체를 이끌고 돌파하라. " +
            "테란 기지를 산산조각 내고, 프로토스의 입을 영원히 다물게 하라!\"");

        int sMsgStart = strx.Add("\x07저그 세레브레이트: \x04\"명령을 집행하라. 11시 테란과 1시 프로토스를 모두 포식하라!\"");
        int sMsgRescue = strx.Add("\x07저그 세레브레이트: \x04\"5시 선발대를 회수했다. 진격하라!\"");
        int sMsgHeroKia = strx.Add("\x06영웅 전사: \x04파쇄자 보라크가 쓰러졌습니다! (전투는 계속됩니다)");
        int sMsgVictory = strx.Add("\x07저그 세레브레이트: \x04\"훌륭하다... 타로스-IV는 이제 영원히 군체의 것이다!\"");
        int sMsgDefeat = strx.Add("\x06작전 실패: \x04칼락스 군체의 모든 구조물이 파괴되었습니다.");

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

        // 3 mutually hostile factions!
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

        // P1 Zerg (SW)
        AddUnit(UNIT_HIVE, 0, slSW.X, slSW.Y);
        AddUnit(UNIT_SPAWNING_POOL, 0, slSW.X + 192, slSW.Y - 48);
        AddUnit(UNIT_HYDRALISK_DEN, 0, slSW.X + 192, slSW.Y + 32);
        AddUnit(UNIT_QUEENS_NEST, 0, slSW.X + 192, slSW.Y + 112);
        AddUnit(UNIT_ULTRALISK_CAVERN, 0, slSW.X + 304, slSW.Y + 64);
        AddUnit(UNIT_SUNKEN_COLONY, 0, slSW.X + 288, slSW.Y - 96);
        for (int i = 0; i < 8; i++)
            AddUnit(UNIT_DRONE, 0, slSW.X - 88 + (i % 2) * 32, slSW.Y - 64 + (i / 2) * 36);
        AddUnit(UNIT_OVERLORD, 0, slSW.X + 64, slSW.Y - 96);
        AddUnit(UNIT_OVERLORD, 0, slSW.X + 128, slSW.Y - 64);
        AddUnit(UNIT_TORRASQUE, 0, slSW.X + 128, slSW.Y - 192);
        AddUnit(UNIT_LURKER, 0, slSW.X + 96, slSW.Y - 240);
        AddUnit(UNIT_LURKER, 0, slSW.X + 160, slSW.Y - 240);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_HYDRALISK, 0, slSW.X + 224 + (i % 3) * 32, slSW.Y - 224 + (i / 3) * 32);

        // P2 Terran (NW, TMCx)
        AddUnit(UNIT_COMMAND_CENTER, 1, slNW.X, slNW.Y);
        AddUnit(UNIT_BARRACKS, 1, slNW.X + 192, slNW.Y + 32);
        AddUnit(UNIT_SUPPLY_DEPOT, 1, slNW.X + 160, slNW.Y - 64);
        AddUnit(UNIT_FACTORY, 1, slNW.X + 144, slNW.Y + 144);
        AddUnit(UNIT_BUNKER, 1, slNW.X + 272, slNW.Y + 160);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_SCV, 1, slNW.X - 88 + (i % 2) * 32, slNW.Y - 48 + (i / 2) * 40);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_MARINE, 1, slNW.X + 288 + (i % 3) * 28, slNW.Y + 208 + (i / 3) * 28);
        AddUnit(UNIT_MEDIC, 1, slNW.X + 240, slNW.Y + 224);
        AddUnit(UNIT_SIEGE_TANK, 1, slNW.X + 208, slNW.Y + 256);

        // P3 Protoss (NE, PMCx)
        AddUnit(UNIT_NEXUS, 2, slNE.X, slNE.Y);
        AddUnit(UNIT_PYLON, 2, slNE.X - 160, slNE.Y + 32);
        AddUnit(UNIT_GATEWAY, 2, slNE.X - 256, slNE.Y + 32);
        AddUnit(UNIT_CYBERNETICS_CORE, 2, slNE.X - 256, slNE.Y + 128);
        AddUnit(UNIT_PHOTON_CANNON, 2, slNE.X - 256, slNE.Y + 224);
        AddUnit(UNIT_PHOTON_CANNON, 2, slNE.X - 176, slNE.Y + 224);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_PROBE, 2, slNE.X + 80 + (i % 2) * 32, slNE.Y - 48 + (i / 2) * 40);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_ZEALOT, 2, slNE.X - 288 + (i % 2) * 32, slNE.Y + 272 + (i / 2) * 32);
        AddUnit(UNIT_DRAGOON, 2, slNE.X - 208, slNE.Y + 288);
        AddUnit(UNIT_OBSERVER, 2, slNE.X - 160, slNE.Y + 272);

        // P4 Rescue Zerg (SE)
        AddUnit(UNIT_DRONE, 3, slSE.X - 96, slSE.Y - 32);
        AddUnit(UNIT_LURKER, 3, slSE.X - 128, slSE.Y - 96);
        AddUnit(UNIT_HYDRALISK, 3, slSE.X - 80, slSE.Y - 96);
        AddUnit(UNIT_OVERLORD, 3, slSE.X - 80, slSE.Y - 128);

        doc.SetSectionData("UNIT", ChkUnit.SerializeAll(units));

        // === 3-RACE STANDOFF BRIEFING ===
        var briefing = new ChkTrigger();
        briefing.Conditions.Add(TriggerCondition.BriefingCondition());
        briefing.Players[0] = 1;

        briefing.Actions.Add(TriggerAction.BriefingMissionObjectives((uint)sObjectives));
        briefing.Actions.Add(TriggerAction.BriefingWait(400));

        // 1. Terran AI Adjutant connects (9.68s)
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(0, UNIT_COMMAND_CENTER));
        briefing.Actions.Add(TriggerAction.BriefingWait(300));
        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavT1, 9980));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(0, 9680));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBriefT1, 9980));
        briefing.Actions.Add(TriggerAction.BriefingWait(10200));

        // 2. Protoss Hero interrupts & connects (13.01s)
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(2, UNIT_FENIX_ZEALOT));
        briefing.Actions.Add(TriggerAction.BriefingWait(300));
        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavP1, 13310));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(2, 13010));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBriefP1, 13310));
        briefing.Actions.Add(TriggerAction.BriefingWait(13500));

        // 3. Zerg Cerebrate enters & mocks both (11.49s)
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(1, UNIT_CEREBRATE_DAGGOTH));
        briefing.Actions.Add(TriggerAction.BriefingWait(300));
        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavZ1, 11790));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(1, 11490));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBriefZ1, 11790));
        briefing.Actions.Add(TriggerAction.BriefingWait(12000));

        // Cut off BOTH enemy transmissions before issuing private orders to the player!
        briefing.Actions.Add(TriggerAction.BriefingHidePortrait(0));
        briefing.Actions.Add(TriggerAction.BriefingWait(250));
        briefing.Actions.Add(TriggerAction.BriefingHidePortrait(2));
        briefing.Actions.Add(TriggerAction.BriefingWait(550));

        // 4. Zerg Cerebrate ALONE issues mission orders to YOU (12.81s)
        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavZ2, 13110));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(1, 12810));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBriefZ2, 13110));
        briefing.Actions.Add(TriggerAction.BriefingWait(13300));

        doc.SetSectionData("MBRF", ChkTrigger.SerializeAll(new[] { briefing }));

        // Triggers
        var triggers = new List<ChkTrigger>();

        var tInitP1 = new ChkTrigger();
        tInitP1.Conditions.Add(TriggerCondition.Always());
        tInitP1.Players[0] = 1;
        tInitP1.Actions.Add(TriggerAction.SetResources(0, 500, 0));
        tInitP1.Actions.Add(TriggerAction.SetResources(0, 250, 1));
        tInitP1.Actions.Add(TriggerAction.CenterView(1));
        tInitP1.Actions.Add(TriggerAction.SetMissionObjectives((uint)sObjectives));
        tInitP1.Actions.Add(TriggerAction.Wait(1200));
        tInitP1.Actions.Add(TriggerAction.PlayWav((uint)sWavBeep));
        tInitP1.Actions.Add(TriggerAction.DisplayText((uint)sMsgStart));
        triggers.Add(tInitP1);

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
        tInitP3.Actions.Add(TriggerAction.RunAiScriptAtLocation("PMCx", 3));
        triggers.Add(tInitP3);

        var tRescue = new ChkTrigger();
        tRescue.Conditions.Add(TriggerCondition.CommandAtMost(3, COND_ANY_UNIT, 0));
        tRescue.Players[0] = 1;
        tRescue.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tRescue.Actions.Add(TriggerAction.DisplayText((uint)sMsgRescue));
        triggers.Add(tRescue);

        var tHeroKia = new ChkTrigger();
        tHeroKia.Conditions.Add(TriggerCondition.CommandAtMost(0, UNIT_TORRASQUE, 0));
        tHeroKia.Players[0] = 1;
        tHeroKia.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tHeroKia.Actions.Add(TriggerAction.DisplayText((uint)sMsgHeroKia));
        triggers.Add(tHeroKia);

        var tVictory = new ChkTrigger();
        tVictory.Conditions.Add(TriggerCondition.CommandAtMost(1, COND_BUILDINGS, 0));
        tVictory.Conditions.Add(TriggerCondition.CommandAtMost(2, COND_BUILDINGS, 0));
        tVictory.Players[0] = 1;
        tVictory.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tVictory.Actions.Add(TriggerAction.DisplayText((uint)sMsgVictory));
        tVictory.Actions.Add(TriggerAction.Wait(3500));
        tVictory.Actions.Add(TriggerAction.Victory());
        triggers.Add(tVictory);

        var tDefeat = new ChkTrigger();
        tDefeat.Conditions.Add(TriggerCondition.CommandAtMost(0, COND_BUILDINGS, 0));
        tDefeat.Players[0] = 1;
        tDefeat.Actions.Add(TriggerAction.DisplayText((uint)sMsgDefeat));
        tDefeat.Actions.Add(TriggerAction.Wait(2000));
        tDefeat.Actions.Add(TriggerAction.Defeat());
        triggers.Add(tDefeat);

        doc.SetSectionData("TRIG", ChkTrigger.SerializeAll(triggers));
        doc.SetSectionData("STRx", strx.Serialize());

        byte[] finalChk = doc.Serialize();
        Directory.CreateDirectory(Path.GetDirectoryName(outputMapPath)!);

        MpqArchive.WriteArchive(outputMapPath, new Dictionary<string, byte[]>
        {
            [@"staredit\scenario.chk"] = finalChk,
            [wT1] = File.ReadAllBytes(Path.Combine(wavDir, "t1.wav")),
            [wP1] = File.ReadAllBytes(Path.Combine(wavDir, "p1.wav")),
            [wZ1] = File.ReadAllBytes(Path.Combine(wavDir, "z1.wav")),
            [wZ2] = File.ReadAllBytes(Path.Combine(wavDir, "z2.wav"))
        }, compressZlib: false);

        Console.WriteLine($"Successfully built EP02_M03 (3-Race Briefing Test): {outputMapPath}");
        Console.WriteLine($"  CHK size: {finalChk.Length} bytes, Archive size: {new FileInfo(outputMapPath).Length} bytes");
        Console.WriteLine($"  Units: {units.Count}, Triggers: {triggers.Count}, Briefing actions: {briefing.Actions.Count}, WAVs: 4");
    }
}
