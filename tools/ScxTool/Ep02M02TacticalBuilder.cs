using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace ScxTool;

/// <summary>
/// Builds EP02_M02: "그림자 침투전 (Shadow Infiltration)" — Tactical No-Build / Fixed-Squad Commando Mission!
/// Features:
/// - Real embedded TTS WAV audio inside the .scx MPQ (staredit\wav\b1.wav..b3.wav), registered in WAV + STRx!
/// - Zero macro / zero Drones / zero Hatchery / minerals stripped for pure tactical combat!
/// - UNIx Hero: 파쇄자 보라크 Lv.2 (950 HP, Armor 5, DMG 62 +4/upg)
/// - 4-Stage Location/Destruction Progression:
///     1. 5 o'clock Checkpoint Alpha -> ambush Zerg reinforcement spawn
///     2. Center Relay -> rescue Protoss exiles (Zealots/Dragoons/Reaver/Observer)
///     3. 11 o'clock Outpost -> destroy buildings -> heavy Ultralisk/Hydra drop-in
///     4. 1 o'clock Citadel -> destroy Iron Ark Command Center (guarded by Battlecruiser + Tanks + Bunkers!)
/// Base map: (4)OctagonSE2.0.scx (Jungle tileset)
/// </summary>
public static class Ep02M02TacticalBuilder
{
    private const ushort UNIT_MARINE = 0;
    private const ushort UNIT_VULTURE = 2;
    private const ushort UNIT_GOLIATH = 3;
    private const ushort UNIT_SIEGE_TANK = 5;
    private const ushort UNIT_BATTLECRUISER = 12;
    private const ushort UNIT_FIREBAT = 32;
    private const ushort UNIT_MEDIC = 34;

    private const ushort UNIT_ZERGLING = 37;
    private const ushort UNIT_HYDRALISK = 38;
    private const ushort UNIT_ULTRALISK = 39;
    private const ushort UNIT_OVERLORD = 42;
    private const ushort UNIT_MUTALISK = 43;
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
    private const ushort UNIT_MISSILE_TURRET = 124;
    private const ushort UNIT_BUNKER = 125;

    private const ushort UNIT_MINERAL_1 = 176;
    private const ushort UNIT_MINERAL_2 = 177;
    private const ushort UNIT_MINERAL_3 = 178;
    private const ushort UNIT_GEYSER = 188;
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
        int sMapName = strx.Add("타로스-IV EP02 M02: 그림자 침투전");
        int sMapDesc = strx.Add("전술 침투 미션 (자원 채취 없음 · 고정 정예 부대 운용)\r\n" +
                                "임베디드 AI 음성 브리핑(.wav) 테스트 탑재\r\n" +
                                "목표: 1시 강철 방주단 사령부 파괴");

        int sHeroName = strx.Add("파쇄자 보라크 Lv.2");

        int sForce1 = strx.Add("칼락스 특공대");
        int sForce2 = strx.Add("강철 방주단");
        int sForce3 = strx.Add("Force 3");
        int sForce4 = strx.Add("Force 4");

        int sLocP1 = strx.Add("P1_Drop_SW");
        int sLocAlpha = strx.Add("Checkpoint_Alpha_SE");
        int sLocCenter = strx.Add("Center_Relay");
        int sLocNW = strx.Add("Outpost_NW");
        int sLocNE = strx.Add("Citadel_NE");

        int sWavBeep = strx.Add(@"sound\Misc\UTmWht00.WAV");
        int sWavAlert = strx.Add(@"sound\Misc\TRescue.wav");

        // Embedded custom TTS WAV paths inside MPQ!
        string w1 = @"staredit\wav\b1.wav";
        string w2 = @"staredit\wav\b2.wav";
        string w3 = @"staredit\wav\b3.wav";
        int sWav1 = strx.Add(w1);
        int sWav2 = strx.Add(w2);
        int sWav3 = strx.Add(w3);

        // Register all WAV string IDs into the CHK "WAV " section (512 * u32 = 2048 bytes)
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
        RegisterWav(sWav1);
        RegisterWav(sWav2);
        RegisterWav(sWav3);
        doc.SetSectionData("WAV ", wavSec);

        // Ultra-concise Objectives
        string objectivesText =
            "[주 목표]\r\n" +
            "- 1시 강철 사령부 파괴\r\n" +
            "[전술 경로]\r\n" +
            "1. 5시 초소 → 증원 합류\r\n" +
            "2. 중앙 중계기 → 돌파\r\n" +
            "3. 11시 보급소 파괴";
        int sObjectives = strx.Add(objectivesText);

        // Briefing subtitles synced word-for-word with distinct Korean Zerg TTS voices!
        int sBrief1 = strx.Add(
            "\x07여왕 비라쉬 [여성형 저그]: \x04\"정신체시여, 이번은 기지도 드론도 없는 은밀 강습 작전입니다. " +
            "오직 보라크와 정예 특공대뿐입니다.\"");
        int sBrief2 = strx.Add(
            "\x07파쇄자 보라크 [거대 남성형 저그]: \x04\"크르르... 5시 초소를 짓밟고 매복 증원군을 깨우겠다. " +
            "중앙 중계기까지 밀어붙여라!\"");
        int sBrief3 = strx.Add(
            "\x07척후장 타르크 [사냥꾼 남성형 저그]: \x04\"정찰 완료. 11시 보급소를 무너뜨리면 " +
            "1시 강철 방주단 사령부가 노출된다. 군체를 위하여!\"");

        // In-game tactical messages
        int sMsgStart = strx.Add(
            "\x07여왕 비라쉬: \x04\"미니맵 핑(5시 초소)으로 이동해 첫 교두보를 확보하십시오!\"");
        int sMsgAlpha = strx.Add(
            "\x07파쇄자 보라크: \x04\"5시 초소 확보! 매복해 있던 저글링 6 · 히드라 3이 합류했다! 이제 중앙 중계기로!\"");
        int sMsgCenter = strx.Add(
            "\x07오린 망명자: \x04\"중앙 중계기가 열렸다! 우리 정예 부대도 함께 1시 사령부를 치겠다!\"");
        int sMsgNW = strx.Add(
            "\x07여왕 비라쉬: \x04\"11시 보급소 파괴! 궤도 투하 증원군(울트라리스크 1 · 히드라 4)이 도착했습니다!\"");
        int sMsgHeroKia = strx.Add(
            "\x06영웅 전사: \x04파쇄자 보라크가 쓰러졌습니다! (남은 특공대로 임무를 완수하십시오)");
        int sMsgVictory = strx.Add(
            "\x07여왕 비라쉬: \x04\"강철 방주단 사령부 완전 파괴! 완벽한 전술 침투였습니다!\"");
        int sMsgDefeat = strx.Add(
            "\x06작전 실패: \x04특공대가 전멸했습니다.");

        // Apply UNIx Hero Stat Scaling (Borak Lv.2)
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

        // Players: P1=Human(Zerg Commando), P2=Computer(Terran Defenders — no expansion AI!), P3=Protoss Exile Allies (Rescue)
        byte[] ownr = { 6, 5, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0 };
        doc.SetSectionData("OWNR", ownr);
        doc.SetSectionData("IOWN", (byte[])ownr.Clone());

        byte[] side = { 0, 1, 2, 7, 7, 7, 7, 7, 7, 7, 7, 4 };
        doc.SetSectionData("SIDE", side);

        byte[] colr = { 3, 0, 1, 2, 4, 5, 6, 7 }; // P1 Purple Zerg, P2 Red Terran, P3 Blue Protoss Exiles
        doc.SetSectionData("COLR", colr);

        byte[] forc = new byte[20];
        forc[0] = 0; forc[1] = 1; forc[2] = 0; forc[3] = 2;
        forc[4] = 2; forc[5] = 2; forc[6] = 2; forc[7] = 2;
        BitConverter.GetBytes((ushort)sForce1).CopyTo(forc, 8);
        BitConverter.GetBytes((ushort)sForce2).CopyTo(forc, 10);
        BitConverter.GetBytes((ushort)sForce3).CopyTo(forc, 12);
        BitConverter.GetBytes((ushort)sForce4).CopyTo(forc, 14);
        forc[16] = 0x0E;
        forc[17] = 0x00;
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
        SetLoc(1, 0, 3456, 768, 4096, sLocP1);          // SW Drop Zone
        SetLoc(2, 3456, 3456, 4096, 4096, sLocAlpha);    // SE Checkpoint Alpha
        SetLoc(3, 1792, 1792, 2304, 2304, sLocCenter);   // Center Relay
        SetLoc(4, 0, 0, 800, 768, sLocNW);               // NW Supply Outpost
        SetLoc(5, 3264, 0, 4096, 768, sLocNE);           // NE Boss Citadel
        doc.SetSectionData("MRGN", mrgn);

        // Strip minerals & geysers for pure tactical no-build mission!
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        var origStarts = units.Where(u => u.UnitId == UNIT_START_LOCATION).ToList();
        units.RemoveAll(u => u.UnitId is UNIT_START_LOCATION or UNIT_MINERAL_1 or UNIT_MINERAL_2 or UNIT_MINERAL_3 or UNIT_GEYSER);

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
        AddUnit(UNIT_START_LOCATION, 1, slNE.X, slNE.Y);
        AddUnit(UNIT_START_LOCATION, 2, 2048, 2048);

        // === PLAYER 1 (SW 7 o'clock — Elite No-Build Strike Team!) ===
        AddUnit(UNIT_TORRASQUE, 0, slSW.X + 64, slSW.Y - 64); // Hero Borak Lv.2!
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_HYDRALISK, 0, slSW.X + (i % 3) * 36, slSW.Y - 128 + (i / 3) * 36);
        for (int i = 0; i < 8; i++)
            AddUnit(UNIT_ZERGLING, 0, slSW.X + 128 + (i % 4) * 26, slSW.Y - 80 + (i / 4) * 26);
        AddUnit(UNIT_LURKER, 0, slSW.X + 128, slSW.Y - 160);
        AddUnit(UNIT_LURKER, 0, slSW.X + 176, slSW.Y - 160);
        AddUnit(UNIT_MUTALISK, 0, slSW.X + 32, slSW.Y - 208);
        AddUnit(UNIT_MUTALISK, 0, slSW.X + 80, slSW.Y - 208);
        AddUnit(UNIT_OVERLORD, 0, slSW.X - 32, slSW.Y - 160);
        AddUnit(UNIT_OVERLORD, 0, slSW.X + 160, slSW.Y - 208);

        // === STAGE 1: 5 o'clock Checkpoint Alpha (light patrol) ===
        AddUnit(UNIT_BUNKER, 1, slSE.X - 160, slSE.Y - 64);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_MARINE, 1, slSE.X - 224 + (i % 2) * 32, slSE.Y - 112 + (i / 2) * 32);
        AddUnit(UNIT_FIREBAT, 1, slSE.X - 192, slSE.Y - 144);
        AddUnit(UNIT_MEDIC, 1, slSE.X - 144, slSE.Y - 144);
        AddUnit(UNIT_VULTURE, 1, slSE.X - 96, slSE.Y - 128);

        // === STAGE 2: Center Relay (guards + captive Protoss Exiles!) ===
        AddUnit(UNIT_SIEGE_TANK, 1, 1920, 1984);
        AddUnit(UNIT_GOLIATH, 1, 1920, 2048);
        AddUnit(UNIT_MARINE, 1, 1984, 1920);
        AddUnit(UNIT_MARINE, 1, 2016, 1920);
        AddUnit(UNIT_MISSILE_TURRET, 1, 2080, 1984);

        // Captive Protoss Exile Allies (P3 Rescue Passive, just slightly southeast of center guards!)
        AddUnit(UNIT_ZEALOT, 2, 2144, 2144);
        AddUnit(UNIT_ZEALOT, 2, 2176, 2144);
        AddUnit(UNIT_DRAGOON, 2, 2112, 2192);
        AddUnit(UNIT_DRAGOON, 2, 2160, 2192);
        AddUnit(UNIT_REAVER, 2, 2208, 2192);
        AddUnit(UNIT_OBSERVER, 2, 2144, 2112);

        // === STAGE 3: 11 o'clock Supply Outpost (destroy buildings -> big drop-in!) ===
        AddUnit(UNIT_SUPPLY_DEPOT, 1, slNW.X + 96, slNW.Y + 64);
        AddUnit(UNIT_SUPPLY_DEPOT, 1, slNW.X + 192, slNW.Y + 64);
        AddUnit(UNIT_BARRACKS, 1, slNW.X + 144, slNW.Y + 160);
        AddUnit(UNIT_BUNKER, 1, slNW.X + 272, slNW.Y + 192);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_MARINE, 1, slNW.X + 240 + (i % 2) * 32, slNW.Y + 256 + (i / 2) * 32);
        AddUnit(UNIT_MEDIC, 1, slNW.X + 304, slNW.Y + 256);
        AddUnit(UNIT_VULTURE, 1, slNW.X + 304, slNW.Y + 288);

        // === STAGE 4: 1 o'clock Boss Citadel (Iron Ark Command Center!) ===
        AddUnit(UNIT_COMMAND_CENTER, 1, slNE.X, slNE.Y);
        AddUnit(UNIT_BUNKER, 1, slNE.X - 256, slNE.Y + 160);
        AddUnit(UNIT_BUNKER, 1, slNE.X - 160, slNE.Y + 240);
        AddUnit(UNIT_MISSILE_TURRET, 1, slNE.X - 192, slNE.Y + 96);
        AddUnit(UNIT_MISSILE_TURRET, 1, slNE.X - 96, slNE.Y + 192);
        AddUnit(UNIT_SIEGE_TANK, 1, slNE.X - 224, slNE.Y + 64);
        AddUnit(UNIT_SIEGE_TANK, 1, slNE.X - 64, slNE.Y + 256);
        AddUnit(UNIT_GOLIATH, 1, slNE.X - 192, slNE.Y + 192);
        AddUnit(UNIT_GOLIATH, 1, slNE.X - 144, slNE.Y + 192);
        AddUnit(UNIT_BATTLECRUISER, 1, slNE.X - 160, slNE.Y + 128); // Boss flagship!
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_MARINE, 1, slNE.X - 304 + (i % 2) * 32, slNE.Y + 208 + (i / 2) * 32);

        doc.SetSectionData("UNIT", ChkUnit.SerializeAll(units));

        // === BRIEFING WITH REAL EMBEDDED TTS WAV AUDIO ===
        var briefing = new ChkTrigger();
        briefing.Conditions.Add(TriggerCondition.BriefingCondition());
        briefing.Players[0] = 1;

        briefing.Actions.Add(TriggerAction.BriefingMissionObjectives((uint)sObjectives));
        briefing.Actions.Add(TriggerAction.BriefingWait(400));
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(0, UNIT_QUEEN));     // Slot 1: 여왕 비라쉬 (여성형)
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(1, UNIT_TORRASQUE)); // Slot 2: 파쇄자 보라크 (거대 남성형)
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(2, 53));             // Slot 3: 척후장 타르크 (사냥꾼 남성형)
        briefing.Actions.Add(TriggerAction.BriefingWait(500));

        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWav1, 9570));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(0, 9270));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief1, 9570));
        briefing.Actions.Add(TriggerAction.BriefingWait(9800));

        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWav2, 7440));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(1, 7140));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief2, 7440));
        briefing.Actions.Add(TriggerAction.BriefingWait(7700));

        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWav3, 8790));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(2, 8490));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief3, 8790));
        briefing.Actions.Add(TriggerAction.BriefingWait(9000));

        doc.SetSectionData("MBRF", ChkTrigger.SerializeAll(new[] { briefing }));

        // === TACTICAL TRIGGERS ===
        var triggers = new List<ChkTrigger>();

        // 0. Opening
        var tInit = new ChkTrigger();
        tInit.Conditions.Add(TriggerCondition.Always());
        tInit.Players[0] = 1;
        tInit.Actions.Add(TriggerAction.CenterView(1));
        tInit.Actions.Add(TriggerAction.SetMissionObjectives((uint)sObjectives));
        tInit.Actions.Add(TriggerAction.Wait(1200));
        tInit.Actions.Add(TriggerAction.PlayWav((uint)sWavBeep));
        tInit.Actions.Add(TriggerAction.MinimapPing(2)); // Ping 5 o'clock Alpha!
        tInit.Actions.Add(TriggerAction.DisplayText((uint)sMsgStart));
        triggers.Add(tInit);

        // 1. Stage 1: Reaching 5 o'clock Alpha spawns Zerg ambush reinforcements!
        var tAlpha = new ChkTrigger();
        tAlpha.Conditions.Add(TriggerCondition.BringAtLeast(0, COND_ANY_UNIT, 2, 1));
        tAlpha.Players[0] = 1;
        tAlpha.Actions.Add(TriggerAction.CreateUnits(0, UNIT_ZERGLING, 6, 2));
        tAlpha.Actions.Add(TriggerAction.CreateUnits(0, UNIT_HYDRALISK, 3, 2));
        tAlpha.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tAlpha.Actions.Add(TriggerAction.MinimapPing(3)); // Ping Center Relay!
        tAlpha.Actions.Add(TriggerAction.DisplayText((uint)sMsgAlpha));
        triggers.Add(tAlpha);

        // 2. Stage 2: Rescuing Center Relay Protoss Exiles!
        var tCenter = new ChkTrigger();
        tCenter.Conditions.Add(TriggerCondition.CommandAtMost(2, COND_ANY_UNIT, 0));
        tCenter.Players[0] = 1;
        tCenter.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tCenter.Actions.Add(TriggerAction.MinimapPing(4)); // Ping NW Supply Outpost!
        tCenter.Actions.Add(TriggerAction.DisplayText((uint)sMsgCenter));
        triggers.Add(tCenter);

        // 3. Stage 3: Destroying 11 o'clock Outpost drops in Ultralisk + 4 Hydralisks!
        var tNW = new ChkTrigger();
        tNW.Conditions.Add(new TriggerCondition { Location = 4, Group = 1, Amount = 0, UnitType = COND_BUILDINGS, Comparison = 1, ConditionType = 3 /* BringAtMost == 0 */ });
        tNW.Players[0] = 1;
        tNW.Actions.Add(TriggerAction.CreateUnits(0, UNIT_ULTRALISK, 1, 4));
        tNW.Actions.Add(TriggerAction.CreateUnits(0, UNIT_HYDRALISK, 4, 4));
        tNW.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tNW.Actions.Add(TriggerAction.MinimapPing(5)); // Ping final NE Citadel!
        tNW.Actions.Add(TriggerAction.DisplayText((uint)sMsgNW));
        triggers.Add(tNW);

        // 4. Non-fatal Hero KIA notice
        var tHeroKia = new ChkTrigger();
        tHeroKia.Conditions.Add(TriggerCondition.CommandAtMost(0, UNIT_TORRASQUE, 0));
        tHeroKia.Players[0] = 1;
        tHeroKia.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tHeroKia.Actions.Add(TriggerAction.DisplayText((uint)sMsgHeroKia));
        triggers.Add(tHeroKia);

        // 5. Victory — Destroy the 1 o'clock Iron Ark Command Center!
        var tVictory = new ChkTrigger();
        tVictory.Conditions.Add(TriggerCondition.CommandAtMost(1, UNIT_COMMAND_CENTER, 0));
        tVictory.Players[0] = 1;
        tVictory.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tVictory.Actions.Add(TriggerAction.DisplayText((uint)sMsgVictory));
        tVictory.Actions.Add(TriggerAction.Wait(3500));
        tVictory.Actions.Add(TriggerAction.Victory());
        triggers.Add(tVictory);

        // 6. Defeat — Entire commando squad wiped out
        var tDefeat = new ChkTrigger();
        tDefeat.Conditions.Add(TriggerCondition.CommandAtMost(0, COND_ANY_UNIT, 0));
        tDefeat.Players[0] = 1;
        tDefeat.Actions.Add(TriggerAction.DisplayText((uint)sMsgDefeat));
        tDefeat.Actions.Add(TriggerAction.Wait(2000));
        tDefeat.Actions.Add(TriggerAction.Defeat());
        triggers.Add(tDefeat);

        doc.SetSectionData("TRIG", ChkTrigger.SerializeAll(triggers));
        doc.SetSectionData("STRx", strx.Serialize());

        byte[] finalChk = doc.Serialize();
        Directory.CreateDirectory(Path.GetDirectoryName(outputMapPath)!);

        var mpqFiles = new Dictionary<string, byte[]>
        {
            [@"staredit\scenario.chk"] = finalChk,
            [w1] = File.ReadAllBytes(Path.Combine(wavDir, "b1.wav")),
            [w2] = File.ReadAllBytes(Path.Combine(wavDir, "b2.wav")),
            [w3] = File.ReadAllBytes(Path.Combine(wavDir, "b3.wav"))
        };
        MpqArchive.WriteArchive(outputMapPath, mpqFiles, compressZlib: false);

        Console.WriteLine($"Successfully built EP02_M02 (Tactical + Embedded TTS WAV): {outputMapPath}");
        Console.WriteLine($"  CHK size: {finalChk.Length} bytes, Archive size: {new FileInfo(outputMapPath).Length} bytes");
        Console.WriteLine($"  Units: {units.Count}, Triggers: {triggers.Count}, Briefing actions: {briefing.Actions.Count}, WAVs: 3");
    }
}
