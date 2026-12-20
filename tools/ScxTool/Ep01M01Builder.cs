using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;

namespace ScxTool;

/// <summary>
/// Builds EP01_M01: "황혼의 교두보 (Twilight Foothold)" — Mission 01 of the Taros-IV Infinite Campaign.
/// Base terrain: (4)Deja Vu SE 2.0.scx (Twilight tileset)
/// Three-way conflict:
/// - Player 1 (Human, Zerg "칼락스 군체", Purple) at 7 o'clock — Hero: 추적자 크라크 (Hunter Killer, ID 53)
/// - Player 2 (Computer, Terran "헬리온 개척단", Red) at 11 o'clock — AI: Terran Campaign Easy (TLOf)
/// - Player 3 (Computer, Protoss "오린 수호회", Blue) at 1 o'clock — AI: Protoss Campaign Easy (PLOf)
/// - Player 4 (Rescue Passive / Neutral Resource Outpost, Zerg "선발대 잔존 병력", Teal) at 5 o'clock
/// Choice/Branch design:
/// - Destroying EITHER Player 2 (Terran) OR Player 3 (Protoss) unlocks Victory immediately (or player can crush both!)
/// - Replay analysis tracks exact clear time, build order, and which sector(s) the player attacked/destroyed.
/// </summary>
public static class Ep01M01Builder
{
    // Verified StarCraft: Brood War Unit IDs (units.dat)
    private const ushort UNIT_MARINE = 0;
    private const ushort UNIT_VULTURE = 2;
    private const ushort UNIT_SIEGE_TANK = 5;
    private const ushort UNIT_SCV = 7;
    private const ushort UNIT_MEDIC = 34;

    private const ushort UNIT_ZERGLING = 37;
    private const ushort UNIT_HYDRALISK = 38;
    private const ushort UNIT_DRONE = 41;
    private const ushort UNIT_OVERLORD = 42;
    private const ushort UNIT_QUEEN = 45;
    private const ushort UNIT_HUNTER_KILLER = 53;

    private const ushort UNIT_PROBE = 64;
    private const ushort UNIT_ZEALOT = 65;
    private const ushort UNIT_DRAGOON = 66;

    private const ushort UNIT_COMMAND_CENTER = 106;
    private const ushort UNIT_SUPPLY_DEPOT = 109;
    private const ushort UNIT_BARRACKS = 111;
    private const ushort UNIT_FACTORY = 113;
    private const ushort UNIT_BUNKER = 125;

    private const ushort UNIT_HATCHERY = 131;
    private const ushort UNIT_HYDRALISK_DEN = 135;
    private const ushort UNIT_SPAWNING_POOL = 142;
    private const ushort UNIT_SUNKEN_COLONY = 146;

    private const ushort UNIT_NEXUS = 154;
    private const ushort UNIT_PYLON = 156;
    private const ushort UNIT_GATEWAY = 160;
    private const ushort UNIT_PHOTON_CANNON = 162;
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
        int sMapName = strx.Add("타로스-IV EP01 M01: 황혼의 교두보");
        int sMapDesc = strx.Add("타로스-IV 전선 — 무한 동적 캠페인 제1화\r\n" +
                                "진영: 칼락스 군체(저그) vs 헬리온 개척단(테란) vs 오린 수호회(프로토스)\r\n" +
                                "목표: 11시(테란) 또는 1시(프로토스) 기지 중 한 곳 이상 파괴\r\n" +
                                "클리어 후 리플레이(.rep)를 저장해 campaign/replays/에 넣어주세요!");

        int sForce1 = strx.Add("칼락스 군체");
        int sForce2 = strx.Add("헬리온 개척단");
        int sForce3 = strx.Add("오린 수호회");
        int sForce4 = strx.Add("Force 4");

        int sLocP1 = strx.Add("P1_Kalax_SW");
        int sLocP2 = strx.Add("P2_Helion_NW");
        int sLocP3 = strx.Add("P3_Orin_NE");
        int sLocP4 = strx.Add("P4_Brood_SE");
        int sLocCenter = strx.Add("Center_Vein");

        int sWavBeep = strx.Add(@"sound\Misc\UTmWht00.WAV");
        int sWavAlert = strx.Add(@"sound\Misc\TRescue.wav");

        string objectivesText =
            "[주 목표]\r\n" +
            "- 11시 테란 또는 1시 프로토스 파괴\r\n" +
            "[보조 목표]\r\n" +
            "- 5시 선발대 회수\r\n" +
            "- 추적자 크라크 생존";
        int sObjectives = strx.Add(objectivesText);

        // Briefing dialogue — Original Zerg Commanders: 여왕 비라쉬 (Queen, ID 45) & 추적자 크라크 (Hunter Killer, ID 53)
        int sBrief1 = strx.Add(
            "\x07여왕 비라쉬: \x04\"정신체시여, 타로스-IV 북부 분지에 군체가 무사히 강하했습니다. " +
            "하지만 이미 두 종족이 광맥을 둘러싸고 대치 중입니다.\"");
        int sBrief2 = strx.Add(
            "\x07추적자 크라크: \x04\"11시에는 탐욕스러운 테란 용병 '헬리온 개척단'이, " +
            "1시에는 오만한 프로토스 분파 '오린 수호회'가 진지를 세웠다. 크르르...\"");
        int sBrief3 = strx.Add(
            "\x07여왕 비라쉬: \x04\"둘 모두와 동시에 싸울 필요는 없습니다. 먼저 한 세력의 교두보를 무너뜨리면 " +
            "행성의 균형이 우리 쪽으로 기울 것입니다. 누구를 먼저 포식할지 결정하십시오.\"");
        int sBrief4 = strx.Add(
            "\x07추적자 크라크: \x04\"5시 방향에 흩어진 우리 선발대 신호도 잡힌다. " +
            "병력을 보내 회수하면 더 빠르게 적을 찢어발길 수 있을 것이다!\"");

        // In-game event lines
        int sMsgStart = strx.Add(
            "\x07여왕 비라쉬: \x04\"초기 해처리 확보 완료. 11시 테란과 1시 프로토스는 서로에게도 적대적입니다. " +
            "한 곳을 먼저 치거나, 양쪽 모두 쓸어버리십시오!\"");
        int sMsgRescue = strx.Add(
            "\x07추적자 크라크: \x04\"선발대를 회수했다. 군체가 더욱 강해졌다!\"");
        int sMsgWinTerran = strx.Add(
            "\x07여왕 비라쉬: \x04\"11시 헬리온 개척단이 완전히 붕괴했습니다! " +
            "리플레이(.rep)를 저장해 주시면 다음 전선으로 이어집니다!\"");
        int sMsgWinProtoss = strx.Add(
            "\x07여왕 비라쉬: \x04\"1시 오린 수호회 전초기지를 소멸시켰습니다! " +
            "리플레이(.rep)를 저장해 주시면 다음 전선으로 이어집니다!\"");
        int sMsgDefeatBase = strx.Add(
            "\x06작전 실패: \x04칼락스 군체의 모든 구조물이 파괴되었습니다.");
        int sMsgDefeatHero = strx.Add(
            "\x06영웅 전사: \x04추적자 크라크가 쓰러졌습니다! (전투는 계속됩니다 — 생존 보너스 상실)");

        // SPRP
        byte[] sprp = new byte[4];
        BitConverter.GetBytes((ushort)sMapName).CopyTo(sprp, 0);
        BitConverter.GetBytes((ushort)sMapDesc).CopyTo(sprp, 2);
        doc.SetSectionData("SPRP", sprp);

        // Players: P1=Human(Zerg), P2=Computer(Terran), P3=Computer(Protoss), P4=RescuePassive(Zerg)
        byte[] ownr = { 6, 5, 5, 3, 0, 0, 0, 0, 0, 0, 0, 0 };
        doc.SetSectionData("OWNR", ownr);
        doc.SetSectionData("IOWN", (byte[])ownr.Clone());

        // SIDE: 0=Zerg, 1=Terran, 2=Protoss, 4=Neutral, 7=Inactive
        byte[] side = { 0, 1, 2, 0, 7, 7, 7, 7, 7, 7, 7, 4 };
        doc.SetSectionData("SIDE", side);

        // COLR: 0=Red, 1=Blue, 2=Teal, 3=Purple, 4=Orange, 5=Brown, 6=White, 7=Yellow
        byte[] colr = { 3, 0, 1, 2, 4, 5, 6, 7 }; // P1 Purple Zerg, P2 Red Terran, P3 Blue Protoss, P4 Teal Zerg
        doc.SetSectionData("COLR", colr);

        // FORC: 3 separate hostile forces (so Terran & Protoss are also hostile to each other!)
        // P1(0)->F0, P2(1)->F1, P3(2)->F2, P4(3)->F0
        byte[] forc = new byte[20];
        forc[0] = 0; forc[1] = 1; forc[2] = 2; forc[3] = 0;
        forc[4] = 3; forc[5] = 3; forc[6] = 3; forc[7] = 3;
        BitConverter.GetBytes((ushort)sForce1).CopyTo(forc, 8);
        BitConverter.GetBytes((ushort)sForce2).CopyTo(forc, 10);
        BitConverter.GetBytes((ushort)sForce3).CopyTo(forc, 12);
        BitConverter.GetBytes((ushort)sForce4).CopyTo(forc, 14);
        forc[16] = 0x0E; // Force 1 (Kalax + Rescue): Allies + AlliedVictory + SharedVision, NO RandomStart
        forc[17] = 0x00; // Force 2 (Helion Terran): alone
        forc[18] = 0x00; // Force 3 (Orin Protoss): alone
        forc[19] = 0x00;
        doc.SetSectionData("FORC", forc);

        // Locations (MRGN) — keep slot 64 (Anywhere) untouched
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
        SetLoc(1, 0, 3456, 768, 4096, sLocP1);       // SW (7 o'clock)
        SetLoc(2, 0, 0, 800, 768, sLocP2);           // NW (11 o'clock)
        SetLoc(3, 3328, 0, 4096, 768, sLocP3);       // NE (1 o'clock)
        SetLoc(4, 3392, 3456, 4096, 4096, sLocP4);   // SE (5 o'clock)
        SetLoc(5, 1792, 1792, 2304, 2304, sLocCenter);
        doc.SetSectionData("MRGN", mrgn);

        // Units (UNIT) — keep minerals, geysers, critters; place Start Locations exactly on Deja Vu's 4 corners
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        var origStarts = units.Where(u => u.UnitId == UNIT_START_LOCATION).ToList();
        units.RemoveAll(u => u.UnitId == UNIT_START_LOCATION);

        // Identify corners geometrically from the base map's actual Start Locations!
        var slSW = origStarts.OrderBy(u => u.X - u.Y).First(); // min X, max Y (7 o'clock)
        var slNW = origStarts.OrderBy(u => u.X + u.Y).First(); // min X, min Y (11 o'clock)
        var slNE = origStarts.OrderByDescending(u => u.X - u.Y).First(); // max X, min Y (1 o'clock)
        var slSE = origStarts.OrderByDescending(u => u.X + u.Y).First(); // max X, max Y (5 o'clock)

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

        // Exact Start Locations
        AddUnit(UNIT_START_LOCATION, 0, slSW.X, slSW.Y);
        AddUnit(UNIT_START_LOCATION, 1, slNW.X, slNW.Y);
        AddUnit(UNIT_START_LOCATION, 2, slNE.X, slNE.Y);
        AddUnit(UNIT_START_LOCATION, 3, slSE.X, slSE.Y);

        // Helper offset relative to a Start Location (in pixels), aligned toward map center
        // Player 1 (SW, 7 o'clock) — Zerg "칼락스 군체" (pure flat 20/21 plateau: x=8..19 y=116..122, x=8..15 y=110..126)
        int p1x = slSW.X, p1y = slSW.Y;
        AddUnit(UNIT_HATCHERY, 0, p1x, p1y);
        AddUnit(UNIT_SPAWNING_POOL, 0, p1x + 160, p1y + 32);    // tile (14, 118.5)
        AddUnit(UNIT_HYDRALISK_DEN, 0, p1x + 160, p1y + 112);   // tile (14, 121.0)
        AddUnit(UNIT_SUNKEN_COLONY, 0, p1x + 256, p1y + 64);    // tile (17, 119.5) — pure flat!
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_DRONE, 0, p1x - 96 + (i % 2) * 32, p1y - 48 + (i / 2) * 40);
        AddUnit(UNIT_OVERLORD, 0, p1x + 64, p1y - 96);
        AddUnit(UNIT_OVERLORD, 0, p1x + 128, p1y - 64);
        // Hero: 추적자 크라크 (Hunter Killer) + initial swarm
        AddUnit(UNIT_HUNTER_KILLER, 0, p1x + 96, p1y - 160);
        for (int i = 0; i < 8; i++)
            AddUnit(UNIT_ZERGLING, 0, p1x + 32 + (i % 4) * 28, p1y - 224 + (i / 4) * 28);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_HYDRALISK, 0, p1x + 128 + (i % 2) * 32, p1y - 208 + (i / 2) * 32);

        // Player 2 (NW, 11 o'clock) — Terran "헬리온 개척단" (Easy AI: TLOf — pure flat 4/5)
        int p2x = slNW.X, p2y = slNW.Y;
        AddUnit(UNIT_COMMAND_CENTER, 1, p2x, p2y);
        AddUnit(UNIT_BARRACKS, 1, p2x + 192, p2y + 32);
        AddUnit(UNIT_SUPPLY_DEPOT, 1, p2x + 192, p2y - 64);
        AddUnit(UNIT_SUPPLY_DEPOT, 1, p2x + 288, p2y - 64);
        AddUnit(UNIT_FACTORY, 1, p2x + 128, p2y + 144);
        AddUnit(UNIT_BUNKER, 1, p2x + 256, p2y + 160);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_SCV, 1, p2x - 96 + (i % 2) * 32, p2y - 48 + (i / 2) * 40);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_MARINE, 1, p2x + 288 + (i % 3) * 28, p2y + 192 + (i / 3) * 28);
        AddUnit(UNIT_MEDIC, 1, p2x + 256, p2y + 224);
        AddUnit(UNIT_VULTURE, 1, p2x + 320, p2y + 256);
        AddUnit(UNIT_SIEGE_TANK, 1, p2x + 224, p2y + 256);

        // Player 3 (NE, 1 o'clock) — Protoss "오린 수호회" (Easy AI: PLOf — pure flat 4/5 at y=11..16)
        int p3x = slNE.X, p3y = slNE.Y;
        AddUnit(UNIT_NEXUS, 2, p3x, p3y);
        AddUnit(UNIT_PYLON, 2, p3x - 96, p3y + 112);            // tile (116, 12)
        AddUnit(UNIT_PYLON, 2, p3x - 96, p3y + 208);            // tile (116, 15)
        AddUnit(UNIT_GATEWAY, 2, p3x - 192, p3y + 112);         // tile (113, 12)
        AddUnit(UNIT_CYBERNETICS_CORE, 2, p3x - 192, p3y + 208);// tile (113, 15)
        AddUnit(UNIT_PHOTON_CANNON, 2, p3x - 288, p3y + 128);   // tile (110, 12.5)
        AddUnit(UNIT_PHOTON_CANNON, 2, p3x - 288, p3y + 208);   // tile (110, 15)
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_PROBE, 2, p3x + 80 + (i % 2) * 32, p3y - 48 + (i / 2) * 40);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_ZEALOT, 2, p3x - 256 + (i % 2) * 32, p3y + 256 + (i / 2) * 32);
        for (int i = 0; i < 2; i++)
            AddUnit(UNIT_DRAGOON, 2, p3x - 192 + i * 40, p3y + 288);

        // Player 4 (SE, 5 o'clock) — Stranded Zerg Vanguard (Rescue Passive!)
        int p4x = slSE.X, p4y = slSE.Y;
        AddUnit(UNIT_DRONE, 3, p4x - 96, p4y - 32);
        AddUnit(UNIT_DRONE, 3, p4x - 128, p4y - 32);
        for (int i = 0; i < 4; i++)
            AddUnit(UNIT_ZERGLING, 3, p4x - 144 + (i % 2) * 28, p4y - 96 + (i / 2) * 28);
        AddUnit(UNIT_HYDRALISK, 3, p4x - 80, p4y - 96);
        AddUnit(UNIT_HYDRALISK, 3, p4x - 48, p4y - 96);
        AddUnit(UNIT_OVERLORD, 3, p4x - 96, p4y - 128);

        // Center skirmish pack (small neutral/Terran vs Protoss scouts right in the contested center!)
        AddUnit(UNIT_MARINE, 1, 1984, 2016);
        AddUnit(UNIT_MARINE, 1, 2016, 2016);
        AddUnit(UNIT_ZEALOT, 2, 2112, 2048);
        AddUnit(UNIT_ZEALOT, 2, 2144, 2048);

        doc.SetSectionData("UNIT", ChkUnit.SerializeAll(units));

        // Briefing (MBRF) — 여왕 비라쉬 (Slot 1: Queen ID 45) & 추적자 크라크 (Slot 2: Hunter Killer ID 53)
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

        // 0. Init P1 (Zerg)
        var tInitP1 = new ChkTrigger();
        tInitP1.Conditions.Add(TriggerCondition.Always());
        tInitP1.Players[0] = 1;
        tInitP1.Actions.Add(TriggerAction.SetResources(0, 350, 0)); // 350 Minerals
        tInitP1.Actions.Add(TriggerAction.SetResources(0, 150, 1)); // 150 Gas
        tInitP1.Actions.Add(TriggerAction.CenterView(1));
        tInitP1.Actions.Add(TriggerAction.SetMissionObjectives((uint)sObjectives));
        tInitP1.Actions.Add(TriggerAction.Wait(1500));
        tInitP1.Actions.Add(TriggerAction.PlayWav((uint)sWavBeep));
        tInitP1.Actions.Add(TriggerAction.DisplayText((uint)sMsgStart));
        triggers.Add(tInitP1);

        // 1. Init P2 (Terran Helion Syndicate — Easy Campaign AI)
        var tInitP2 = new ChkTrigger();
        tInitP2.Conditions.Add(TriggerCondition.Always());
        tInitP2.Players[1] = 1;
        tInitP2.Actions.Add(TriggerAction.SetResources(1, 500, 0));
        tInitP2.Actions.Add(TriggerAction.SetResources(1, 250, 1));
        tInitP2.Actions.Add(TriggerAction.RunAiScriptAtLocation("TLOf", 2));
        triggers.Add(tInitP2);

        // 2. Init P3 (Protoss Orin Conclave — Easy Campaign AI)
        var tInitP3 = new ChkTrigger();
        tInitP3.Conditions.Add(TriggerCondition.Always());
        tInitP3.Players[2] = 1;
        tInitP3.Actions.Add(TriggerAction.SetResources(2, 500, 0));
        tInitP3.Actions.Add(TriggerAction.SetResources(2, 250, 1));
        tInitP3.Actions.Add(TriggerAction.RunAiScriptAtLocation("PLOf", 3));
        triggers.Add(tInitP3);

        // 3. Rescue bonus (5 o'clock stranded Zerg vanguard)
        var tRescue = new ChkTrigger();
        tRescue.Conditions.Add(TriggerCondition.CommandAtMost(3, COND_ANY_UNIT, 0));
        tRescue.Players[0] = 1;
        tRescue.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tRescue.Actions.Add(TriggerAction.DisplayText((uint)sMsgRescue));
        triggers.Add(tRescue);

        // 4. Victory Path A — Terran (11 o'clock) eliminated!
        var tWinTerran = new ChkTrigger();
        tWinTerran.Conditions.Add(TriggerCondition.CommandAtMost(1, COND_BUILDINGS, 0));
        tWinTerran.Players[0] = 1;
        tWinTerran.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tWinTerran.Actions.Add(TriggerAction.DisplayText((uint)sMsgWinTerran));
        tWinTerran.Actions.Add(TriggerAction.Wait(3500));
        tWinTerran.Actions.Add(TriggerAction.Victory());
        triggers.Add(tWinTerran);

        // 5. Victory Path B — Protoss (1 o'clock) eliminated!
        var tWinProtoss = new ChkTrigger();
        tWinProtoss.Conditions.Add(TriggerCondition.CommandAtMost(2, COND_BUILDINGS, 0));
        tWinProtoss.Players[0] = 1;
        tWinProtoss.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tWinProtoss.Actions.Add(TriggerAction.DisplayText((uint)sMsgWinProtoss));
        tWinProtoss.Actions.Add(TriggerAction.Wait(3500));
        tWinProtoss.Actions.Add(TriggerAction.Victory());
        triggers.Add(tWinProtoss);

        // 6. Defeat — All Zerg buildings destroyed
        var tDefeatBase = new ChkTrigger();
        tDefeatBase.Conditions.Add(TriggerCondition.CommandAtMost(0, COND_BUILDINGS, 0));
        tDefeatBase.Players[0] = 1;
        tDefeatBase.Actions.Add(TriggerAction.DisplayText((uint)sMsgDefeatBase));
        tDefeatBase.Actions.Add(TriggerAction.Wait(2000));
        tDefeatBase.Actions.Add(TriggerAction.Defeat());
        triggers.Add(tDefeatBase);

        // Hero KIA notification (non-fatal bonus hero rule)
        var tHeroKia = new ChkTrigger();
        tHeroKia.Conditions.Add(TriggerCondition.CommandAtMost(0, UNIT_HUNTER_KILLER, 0));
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

        Console.WriteLine($"Successfully built EP01_M01: {outputMapPath}");
        Console.WriteLine($"  Base map: {Path.GetFileName(baseMapPath)}");
        Console.WriteLine($"  StartLocs -> P1(SW)=({slSW.X},{slSW.Y}) P2(NW)=({slNW.X},{slNW.Y}) P3(NE)=({slNE.X},{slNE.Y}) P4(SE)=({slSE.X},{slSE.Y})");
        Console.WriteLine($"  CHK size: {finalChk.Length} bytes, Units: {units.Count}, Triggers: {triggers.Count}, Briefing actions: {briefing.Actions.Count}");
    }
}
