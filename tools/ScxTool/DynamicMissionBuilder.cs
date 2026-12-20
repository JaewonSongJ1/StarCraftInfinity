using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace ScxTool;

/// <summary>
/// Data-driven infinite mission generator for the Taros-IV campaign.
/// Reads live campaign state + replay analysis, updates hero XP/level & faction power,
/// picks an unused base map, generates a fresh .scx with UNIx hero scaling + expanding AI + concise objectives,
/// and deploys it straight to StarCraft's Maps\TarosIV_Campaign\ folder.
/// </summary>
public static class DynamicMissionBuilder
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

    private const ushort UNIT_PROBE = 64;
    private const ushort UNIT_ZEALOT = 65;
    private const ushort UNIT_DRAGOON = 66;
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

    private const ushort UNIT_NEXUS = 154;
    private const ushort UNIT_PYLON = 156;
    private const ushort UNIT_GATEWAY = 160;
    private const ushort UNIT_PHOTON_CANNON = 162;
    private const ushort UNIT_CYBERNETICS_CORE = 164;

    private const ushort UNIT_START_LOCATION = 214;
    private const ushort COND_ANY_UNIT = 229;
    private const ushort COND_BUILDINGS = 231;
    private const int WEAPON_KAISER_BLADES_TORRASQUE = 42;

    public static string GenerateNextMission(
        string workspaceRoot,
        string deployDir,
        ReplayAnalyzer.ReplayReport rep,
        int missionNumber,
        string baseMapFileName,
        string enemyRace,
        string enemyFactionName,
        int heroLevel,
        uint heroHp,
        byte heroArmor,
        ushort heroDamage,
        string? playerCorner = null)
    {
        string baseMapPath = Path.Combine(workspaceRoot, "work", "base_maps", baseMapFileName);
        if (!File.Exists(baseMapPath))
            throw new FileNotFoundException($"Base map not found: {baseMapPath}");

        string missionId = $"EP02_M{missionNumber:D2}";
        string fileName = $"{missionId}_SectorAssault.scx";
        string outputMapPath = Path.Combine(workspaceRoot, "output", fileName);

        var baseMpq = MpqArchive.Open(baseMapPath);
        byte[] rawChk = baseMpq.ReadFile(@"staredit\scenario.chk");
        var doc = ChkDocument.Parse(rawChk);

        // Extract Start Locations geometrically from base map & randomize player/enemy/rescue corners
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        var origStarts = units.Where(u => u.UnitId == UNIT_START_LOCATION).ToList();
        units.RemoveAll(u => u.UnitId == UNIT_START_LOCATION);

        var cornerMap = new Dictionary<string, (int X, int Y)>
        {
            ["SW"] = origStarts.OrderBy(u => u.X - u.Y).Select(u => ((int)u.X, (int)u.Y)).First(),
            ["NW"] = origStarts.OrderBy(u => u.X + u.Y).Select(u => ((int)u.X, (int)u.Y)).First(),
            ["NE"] = origStarts.OrderByDescending(u => u.X - u.Y).Select(u => ((int)u.X, (int)u.Y)).First(),
            ["SE"] = origStarts.OrderByDescending(u => u.X + u.Y).Select(u => ((int)u.X, (int)u.Y)).First()
        };
        string[] allCorners = { "SW", "NW", "NE", "SE" };
        string p1Corner = !string.IsNullOrEmpty(playerCorner) && cornerMap.ContainsKey(playerCorner)
            ? playerCorner
            : allCorners[Random.Shared.Next(allCorners.Length)];
        var otherCorners = allCorners.Where(c => c != p1Corner).OrderBy(_ => Random.Shared.Next()).ToList();
        string e1Corner = otherCorners[0];
        string e2Corner = otherCorners[1];
        string rescueCorner = otherCorners[2];

        string p1Clock = MissionSpecBuilder.CornerToClockLabel(p1Corner);
        string e1Clock = MissionSpecBuilder.CornerToClockLabel(e1Corner);
        string e2Clock = MissionSpecBuilder.CornerToClockLabel(e2Corner);
        string rescueClock = MissionSpecBuilder.CornerToClockLabel(rescueCorner);

        var slP1 = cornerMap[p1Corner];
        var slE1 = cornerMap[e1Corner];
        var slE2 = cornerMap[e2Corner];
        var slRescue = cornerMap[rescueCorner];

        var strx = StrxTable.Parse(doc.GetSectionData("STRx") ?? Array.Empty<byte>());
        int sMapName = strx.Add($"타로스-IV {missionId}: 전선 돌파");
        int sMapDesc = strx.Add($"타로스-IV 무한 캠페인 — 자동 생성 미션 (시작 위치: {p1Clock})\r\n" +
                                $"영웅: 파쇄자 보라크 Lv.{heroLevel} (HP {heroHp} / 방어 {heroArmor} / 공격 {heroDamage})\r\n" +
                                $"적: {enemyFactionName} ({enemyRace} 확장형 AI × 2기지: {e1Clock}, {e2Clock})");

        int sHeroName = strx.Add($"파쇄자 보라크 Lv.{heroLevel}");

        int sForce1 = strx.Add("칼락스 군체");
        int sForce2 = strx.Add(enemyFactionName);
        int sForce3 = strx.Add("Force 3");
        int sForce4 = strx.Add("Force 4");

        int sLocP1 = strx.Add($"P1_Kalax_{p1Corner}");
        int sLocP2 = strx.Add($"P2_Enemy_{e1Corner}");
        int sLocP3 = strx.Add($"P3_Enemy_{e2Corner}");
        int sLocP4 = strx.Add($"P4_Rescue_{rescueCorner}");

        int sWavBeep = strx.Add(@"sound\Misc\UTmWht00.WAV");
        int sWavAlert = strx.Add(@"sound\Misc\TRescue.wav");

        string objectivesText =
            "[주 목표]\r\n" +
            $"- {e1Clock}·{e2Clock} {enemyFactionName} 파괴\r\n" +
            "[보조 목표]\r\n" +
            $"- {rescueClock} 지원 부대 회수\r\n" +
            $"- 보라크 Lv.{heroLevel} 교전+생존\r\n" +
            "- 60/140킬 각성 보너스";
        int sObjectives = strx.Add(objectivesText);

        int sBrief1 = strx.Add(
            $"\x07여왕 비라쉬: \x04\"직전 전투({rep.DurationFormatted}, {rep.Players.FirstOrDefault()?.Apm ?? 0} APM)의 승리를 기반으로 " +
            $"군체가 {p1Clock} 전선에 상륙했습니다.\"");
        int sBrief2 = strx.Add(
            $"\x07파쇄자 보라크: \x04\"내 외골격이 Lv.{heroLevel}로 진화했다! " +
            $"(HP {heroHp} / 방어 {heroArmor} / 공격 {heroDamage}) {enemyFactionName} 놈들을 모두 쓸어버리겠다.\"");
        int sBrief3 = strx.Add(
            $"\x07여왕 비라쉬: \x04\"{e1Clock}와 {e2Clock}의 {enemyFactionName} 기지 모두 확장형 AI로 움직입니다. " +
            $"{rescueClock} 지원군을 먼저 회수하는 것도 좋은 전략입니다.\"");

        int sMsgStart = strx.Add(
            $"\x07여왕 비라쉬: \x04\"{missionId} 작전 개시! ({p1Clock} 시작) 60킬·140킬 달성 시 자원 보너스가 지급됩니다.\"");
        int sMsgKill60 = strx.Add("\x07파쇄자 보라크: \x04\"60킬 달성! (미네랄 +300 / 가스 +150)\"");
        int sMsgKill140 = strx.Add("\x07파쇄자 보라크: \x04\"140킬 달성! (미네랄 +600 / 가스 +300)\"");
        int sMsgRescue = strx.Add($"\x07여왕 비라쉬: \x04\"{rescueClock} 지원 부대가 군체에 합류했습니다!\"");
        int sMsgHeroKia = strx.Add($"\x06영웅 전사: \x04파쇄자 보라크 Lv.{heroLevel}가 쓰러졌습니다! (전투는 계속됩니다)");
        int sMsgVictory = strx.Add($"\x07파쇄자 보라크: \x04\"{enemyFactionName} 격파 완료! 웹 클라이언트에서 다음 미션을 생성하십시오.\"");
        int sMsgDefeatBase = strx.Add("\x06작전 실패: \x04칼락스 군체의 모든 구조물이 파괴되었습니다.");

        // Apply UNIx Hero Stat Scaling
        doc.SetUnixHeroStats(
            unitId: UNIT_TORRASQUE,
            hp: heroHp,
            armor: heroArmor,
            nameStrId: sHeroName,
            weaponId: WEAPON_KAISER_BLADES_TORRASQUE,
            weaponDamage: heroDamage,
            weaponUpgradeBonus: (ushort)(3 + heroLevel));

        byte[] sprp = new byte[4];
        BitConverter.GetBytes((ushort)sMapName).CopyTo(sprp, 0);
        BitConverter.GetBytes((ushort)sMapDesc).CopyTo(sprp, 2);
        doc.SetSectionData("SPRP", sprp);

        byte enemySide = enemyRace == "Protoss" ? (byte)2 : enemyRace == "Zerg" ? (byte)0 : (byte)1;
        string enemyAi = enemyRace == "Protoss" ? "PMCx" : enemyRace == "Zerg" ? "ZMCx" : "TMCx";

        byte[] ownr = { 6, 5, 5, 3, 0, 0, 0, 0, 0, 0, 0, 0 };
        doc.SetSectionData("OWNR", ownr);
        doc.SetSectionData("IOWN", (byte[])ownr.Clone());

        byte[] side = { 0, enemySide, enemySide, 0, 7, 7, 7, 7, 7, 7, 7, 4 };
        doc.SetSectionData("SIDE", side);

        byte[] colr = { 3, 0, 7, 2, 4, 5, 6, 1 };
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
        void SetCornerLoc(int loc1Based, (int X, int Y) pos, int nameStrId)
        {
            SetLoc(
                loc1Based,
                (uint)Math.Clamp(pos.X - 384, 0, 4096),
                (uint)Math.Clamp(pos.Y - 384, 0, 4096),
                (uint)Math.Clamp(pos.X + 384, 0, 4096),
                (uint)Math.Clamp(pos.Y + 384, 0, 4096),
                nameStrId);
        }
        SetCornerLoc(1, slP1, sLocP1);
        SetCornerLoc(2, slE1, sLocP2);
        SetCornerLoc(3, slE2, sLocP3);
        SetCornerLoc(4, slRescue, sLocP4);
        doc.SetSectionData("MRGN", mrgn);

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

        AddUnit(UNIT_START_LOCATION, 0, slP1.X, slP1.Y);
        AddUnit(UNIT_START_LOCATION, 1, slE1.X, slE1.Y);
        AddUnit(UNIT_START_LOCATION, 2, slE2.X, slE2.Y);
        AddUnit(UNIT_START_LOCATION, 3, slRescue.X, slRescue.Y);

        // Player 1 (Zerg) oriented toward map center
        int p1x = slP1.X, p1y = slP1.Y;
        var (p1dx, p1dy) = MissionSpecBuilder.CornerDir(p1x, p1y);
        AddUnit(UNIT_HIVE, 0, p1x, p1y);
        AddUnit(UNIT_SPAWNING_POOL, 0, p1x + p1dx * 192, p1y + p1dy * 48);
        AddUnit(UNIT_HYDRALISK_DEN, 0, p1x + p1dx * 192, p1y - p1dy * 32);
        AddUnit(UNIT_QUEENS_NEST, 0, p1x + p1dx * 192, p1y - p1dy * 112);
        AddUnit(UNIT_ULTRALISK_CAVERN, 0, p1x + p1dx * 304, p1y - p1dy * 64);
        AddUnit(UNIT_SUNKEN_COLONY, 0, p1x + p1dx * 288, p1y + p1dy * 96);
        AddUnit(UNIT_SUNKEN_COLONY, 0, p1x + p1dx * 288, p1y + p1dy * 16);
        for (int i = 0; i < 8; i++)
            AddUnit(UNIT_DRONE, 0, p1x - p1dx * 88 + (i % 2) * 32, p1y + p1dy * 64 - (i / 2) * 36 * p1dy);
        AddUnit(UNIT_OVERLORD, 0, p1x + p1dx * 64, p1y + p1dy * 96);
        AddUnit(UNIT_OVERLORD, 0, p1x + p1dx * 128, p1y + p1dy * 64);
        AddUnit(UNIT_TORRASQUE, 0, p1x + p1dx * 128, p1y + p1dy * 192);
        AddUnit(UNIT_LURKER, 0, p1x + p1dx * 96, p1y + p1dy * 240);
        AddUnit(UNIT_LURKER, 0, p1x + p1dx * 160, p1y + p1dy * 240);
        for (int i = 0; i < 6; i++)
            AddUnit(UNIT_HYDRALISK, 0, p1x + p1dx * 224 + (i % 3) * 32 * p1dx, p1y + p1dy * 224 + (i / 3) * 32 * p1dy);

        // Enemy base helper
        void SpawnEnemyBase(byte owner, int bx, int by, int dirX, int dirY)
        {
            if (enemyRace == "Protoss")
            {
                AddUnit(UNIT_NEXUS, owner, bx, by);
                AddUnit(UNIT_PYLON, owner, bx + dirX * 160, by + dirY * 32);
                AddUnit(UNIT_GATEWAY, owner, bx + dirX * 224, by + dirY * 32);
                AddUnit(UNIT_CYBERNETICS_CORE, owner, bx + dirX * 224, by + dirY * 128);
                AddUnit(UNIT_PHOTON_CANNON, owner, bx + dirX * 256, by + dirY * 208);
                AddUnit(UNIT_PHOTON_CANNON, owner, bx + dirX * 176, by + dirY * 208);
                for (int i = 0; i < 6; i++)
                    AddUnit(UNIT_PROBE, owner, bx - dirX * 80 + (i % 2) * 32, by - dirY * 48 + (i / 2) * 40);
                for (int i = 0; i < 4 + missionNumber; i++)
                    AddUnit(UNIT_ZEALOT, owner, bx + dirX * 240 + (i % 3) * 28, by + dirY * 256 + (i / 3) * 28);
                AddUnit(UNIT_DRAGOON, owner, bx + dirX * 288, by + dirY * 288);
                AddUnit(UNIT_OBSERVER, owner, bx + dirX * 192, by + dirY * 288);
            }
            else
            {
                AddUnit(UNIT_COMMAND_CENTER, owner, bx, by);
                AddUnit(UNIT_BARRACKS, owner, bx + dirX * 192, by + dirY * 32);
                AddUnit(UNIT_SUPPLY_DEPOT, owner, bx + dirX * 160, by - dirY * 64);
                AddUnit(UNIT_FACTORY, owner, bx + dirX * 176, by + dirY * 144);
                AddUnit(UNIT_BUNKER, owner, bx + dirX * 272, by + dirY * 176);
                for (int i = 0; i < 6; i++)
                    AddUnit(UNIT_SCV, owner, bx - dirX * 80 + (i % 2) * 32, by - dirY * 48 + (i / 2) * 40);
                for (int i = 0; i < 5 + missionNumber; i++)
                    AddUnit(UNIT_MARINE, owner, bx + dirX * 256 + (i % 3) * 28, by + dirY * 224 + (i / 3) * 28);
                AddUnit(UNIT_MEDIC, owner, bx + dirX * 208, by + dirY * 240);
                AddUnit(UNIT_SIEGE_TANK, owner, bx + dirX * 240, by + dirY * 272);
                AddUnit(UNIT_VULTURE, owner, bx + dirX * 304, by + dirY * 256);
            }
        }

        var (e1dx, e1dy) = MissionSpecBuilder.CornerDir(slE1.X, slE1.Y);
        var (e2dx, e2dy) = MissionSpecBuilder.CornerDir(slE2.X, slE2.Y);
        SpawnEnemyBase(1, slE1.X, slE1.Y, e1dx, e1dy);
        SpawnEnemyBase(2, slE2.X, slE2.Y, e2dx, e2dy);

        // Player 4 (Rescue Zerg) oriented toward map center
        int p4x = slRescue.X, p4y = slRescue.Y;
        var (r4dx, r4dy) = MissionSpecBuilder.CornerDir(p4x, p4y);
        AddUnit(UNIT_DRONE, 3, p4x + r4dx * 96, p4y + r4dy * 32);
        AddUnit(UNIT_LURKER, 3, p4x + r4dx * 128, p4y + r4dy * 96);
        AddUnit(UNIT_HYDRALISK, 3, p4x + r4dx * 80, p4y + r4dy * 96);
        AddUnit(UNIT_HYDRALISK, 3, p4x + r4dx * 48, p4y + r4dy * 96);
        AddUnit(UNIT_OVERLORD, 3, p4x + r4dx * 80, p4y + r4dy * 128);

        doc.SetSectionData("UNIT", ChkUnit.SerializeAll(units));

        var briefing = new ChkTrigger();
        briefing.Conditions.Add(TriggerCondition.BriefingCondition());
        briefing.Players[0] = 1;
        briefing.Actions.Add(TriggerAction.BriefingMissionObjectives((uint)sObjectives));
        briefing.Actions.Add(TriggerAction.BriefingWait(500));
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(0, UNIT_QUEEN));
        briefing.Actions.Add(TriggerAction.BriefingShowPortrait(1, UNIT_TORRASQUE));
        briefing.Actions.Add(TriggerAction.BriefingWait(500));
        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(0, 4000));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief1, 4600));
        briefing.Actions.Add(TriggerAction.BriefingWait(4800));
        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(1, 4000));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief2, 4600));
        briefing.Actions.Add(TriggerAction.BriefingWait(4800));
        briefing.Actions.Add(TriggerAction.BriefingPlayWav((uint)sWavBeep));
        briefing.Actions.Add(TriggerAction.BriefingTalkingPortrait(0, 4000));
        briefing.Actions.Add(TriggerAction.BriefingTextMessage((uint)sBrief3, 4600));
        briefing.Actions.Add(TriggerAction.BriefingWait(4000));
        doc.SetSectionData("MBRF", ChkTrigger.SerializeAll(new[] { briefing }));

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

        uint aiOre = (uint)(600 + missionNumber * 100);
        uint aiGas = (uint)(300 + missionNumber * 50);

        var tInitP2 = new ChkTrigger();
        tInitP2.Conditions.Add(TriggerCondition.Always());
        tInitP2.Players[1] = 1;
        tInitP2.Actions.Add(TriggerAction.SetResources(1, aiOre, 0));
        tInitP2.Actions.Add(TriggerAction.SetResources(1, aiGas, 1));
        tInitP2.Actions.Add(TriggerAction.RunAiScriptAtLocation(enemyAi, 2));
        triggers.Add(tInitP2);

        var tInitP3 = new ChkTrigger();
        tInitP3.Conditions.Add(TriggerCondition.Always());
        tInitP3.Players[2] = 1;
        tInitP3.Actions.Add(TriggerAction.SetResources(2, aiOre, 0));
        tInitP3.Actions.Add(TriggerAction.SetResources(2, aiGas, 1));
        tInitP3.Actions.Add(TriggerAction.RunAiScriptAtLocation(enemyAi, 3));
        triggers.Add(tInitP3);

        var tKill60 = new ChkTrigger();
        tKill60.Conditions.Add(TriggerCondition.KillsAtLeast(0, COND_ANY_UNIT, 60));
        tKill60.Players[0] = 1;
        tKill60.Actions.Add(TriggerAction.SetResources(0, 300, 0, modifier: 8));
        tKill60.Actions.Add(TriggerAction.SetResources(0, 150, 1, modifier: 8));
        tKill60.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tKill60.Actions.Add(TriggerAction.DisplayText((uint)sMsgKill60));
        triggers.Add(tKill60);

        var tKill140 = new ChkTrigger();
        tKill140.Conditions.Add(TriggerCondition.KillsAtLeast(0, COND_ANY_UNIT, 140));
        tKill140.Players[0] = 1;
        tKill140.Actions.Add(TriggerAction.SetResources(0, 600, 0, modifier: 8));
        tKill140.Actions.Add(TriggerAction.SetResources(0, 300, 1, modifier: 8));
        tKill140.Actions.Add(TriggerAction.PlayWav((uint)sWavAlert));
        tKill140.Actions.Add(TriggerAction.DisplayText((uint)sMsgKill140));
        triggers.Add(tKill140);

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

        if (Directory.Exists(deployDir))
        {
            string dest = Path.Combine(deployDir, fileName);
            File.Copy(outputMapPath, dest, overwrite: true);
        }

        return fileName;
    }
}
