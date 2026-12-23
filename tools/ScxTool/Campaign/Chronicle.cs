using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization.Metadata;

namespace ScxTool;

// The war chronicle: other factions' activities, turns, compression (T067: split from StrategicMapEngine.cs).
public static partial class StrategicMapEngine
{
    private static List<ChronicleFactionActivity> BuildOtherFactionActivities(
        ScenarioDefinition sc,
        CampaignWorldState world,
        int concludedTurn,
        VictoryResolutionResult res)
    {
        var list = new List<ChronicleFactionActivity>();
        var defById = sc.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);

        // 1. Include actual AI-vs-AI war flips with dedicated in-game dates
        int offset = -4;
        foreach (var ev in res.AiWarEvents)
        {
            list.Add(new ChronicleFactionActivity
            {
                Date = FormatInGameDate(sc, world, concludedTurn, offset),
                FactionName = "타 세력 동향",
                Summary = ev
            });
            offset += 2;
        }

        // 2. If no AI-vs-AI capture occurred this turn, still record major strategic activity for other alive factions
        if (list.Count == 0)
        {
            var otherAliveFactions = sc.Factions
                .Where(f => !f.Minor && !f.Id.Equals(world.PlayerFactionId, StringComparison.OrdinalIgnoreCase))
                .Where(f => world.Nodes.Any(n => n.Owner.Equals(f.Id, StringComparison.OrdinalIgnoreCase)))
                .ToList();

            int actOffset = -3;
            foreach (var fac in otherAliveFactions.Take(2))
            {
                var facNodes = world.Nodes.Where(n => n.Owner.Equals(fac.Id, StringComparison.OrdinalIgnoreCase)).ToList();
                var anchorRt = facNodes[Math.Abs(concludedTurn * 7 + fac.Id.GetHashCode()) % facNodes.Count];
                string anchorName = defById.TryGetValue(anchorRt.Id, out var d) ? d.Name : anchorRt.Id;

                string text = (concludedTurn % 3) switch
                {
                    0 => $"{AiMissionDirector.KoJosa(fac.Name, "이/가")} {anchorName} 일대에 주력 병력을 집결하며 인접 전선의 방어망을 재편했습니다.",
                    1 => $"{AiMissionDirector.KoJosa(fac.Name, "이/가")} {anchorName} 거점을 중심으로 보급선을 확장하고 전방 정찰대를 전개했습니다.",
                    _ => $"{AiMissionDirector.KoJosa(fac.Name, "이/가")} {anchorName} 요충지에 증원 병력을 배치하며 후속 공세를 준비하고 있습니다."
                };

                list.Add(new ChronicleFactionActivity
                {
                    Date = FormatInGameDate(sc, world, concludedTurn, actOffset),
                    FactionName = fac.Name,
                    Summary = text
                });
                actOffset += 3;
            }
        }

        return list;
    }

    private static void AppendChronicleTurn(
        ScenarioDefinition sc,
        CampaignWorldState world,
        WarChronicle chronicle,
        NodeRuntimeState? fp,
        string durationFormatted,
        double apm,
        int enemyOrders,
        VictoryResolutionResult res)
    {
        var defById = sc.Nodes.ToDictionary(n => n.Id, StringComparer.OrdinalIgnoreCase);
        int concludedTurn = Math.Max(1, world.TurnNumber - 1);
        string pName = GetFaction(sc, world.PlayerFactionId).Name;
        string targetName = fp != null && defById.TryGetValue(fp.Id, out var d) ? d.Name : (world.CurrentMission?.NodeName ?? "전선 거점");
        string mTypeLabel = GetMissionTypeLabelKo(world.CurrentMission?.MissionType ?? "annihilation");
        string missionTitle = !string.IsNullOrWhiteSpace(world.CurrentMission?.Title)
            ? world.CurrentMission!.Title
            : $"{targetName} {mTypeLabel}";
        string speedTag = ParseDurationMinutes(durationFormatted) <= 8.5 ? "속전속결 압승" : "치열한 공방전 승리";

        string summary = res.EndingReached
            ? $"{AiMissionDirector.KoJosa(pName, "이/가")} {targetName} 최후 결전에서 승리하며 전쟁을 종결지었습니다."
            : $"{AiMissionDirector.KoJosa(pName, "이/가")} {targetName}에서 {AiMissionDirector.KoJosa(mTypeLabel, "을/를")} 수행해 {speedTag}했습니다.";

        if (res.CapturedNodeNames.Count > 1)
            summary += $" ({string.Join("·", res.CapturedNodeNames)} 확보)";
        if (!string.IsNullOrWhiteSpace(res.EliminatedFactionName))
            summary += $" {AiMissionDirector.KoJosa(res.EliminatedFactionName, "은/는")} 전장에서 완전히 퇴장했습니다.";

        chronicle.RecentTurns.Add(new TurnChronicleRecord
        {
            Turn = concludedTurn,
            HistoricalYear = GetCampaignYear(sc, world),
            InGameDate = FormatInGameDate(sc, world, concludedTurn),
            PlayerFactionId = world.PlayerFactionId,
            MissionTitle = missionTitle,
            MissionTypeLabel = mTypeLabel,
            MissionDuration = durationFormatted,
            PlayerActionSummary = summary,
            BattleMetrics = "",
            CapturedNodes = res.CapturedNodeNames.ToList(),
            AiWarEvents = res.AiWarEvents.ToList(),
            FactionActivities = BuildOtherFactionActivities(sc, world, concludedTurn, res),
            WorldEvents = res.WorldEvents.ToList(),
            EliminatedFactionName = res.EliminatedFactionName
        });

        CompressChronicleIfNeeded(chronicle);
    }

    public static void CompressChronicleIfNeeded(WarChronicle chronicle)
    {
        // Keep last 5 turns in full detail; compress older chunks of 5 turns into EraSummaries!
        while (chronicle.RecentTurns.Count > 6)
        {
            var chunk = chronicle.RecentTurns.Take(5).ToList();
            chronicle.RecentTurns.RemoveRange(0, 5);
            int fromT = chunk.First().Turn;
            int toT = chunk.Last().Turn;
            var capturedAll = chunk.SelectMany(c => c.CapturedNodes).Distinct().Take(6).ToList();
            var aiWars = chunk.SelectMany(c => c.AiWarEvents).Take(3).ToList();
            var worldEvs = chunk.SelectMany(c => c.WorldEvents).Take(3).ToList();
            var elims = chunk.Where(c => !string.IsNullOrWhiteSpace(c.EliminatedFactionName))
                .Select(c => c.EliminatedFactionName!).Distinct().ToList();

            var sb = new StringBuilder();
            if (capturedAll.Count > 0)
                sb.Append($"주요 확보 거점: {string.Join(", ", capturedAll)}. ");
            if (elims.Count > 0)
                sb.Append($"퇴장 세력: {string.Join(", ", elims)}. ");
            if (worldEvs.Count > 0)
                sb.Append($"주요 사건: {string.Join(" / ", worldEvs)}. ");
            if (aiWars.Count > 0)
                sb.Append($"타 세력 동향: {string.Join(" / ", aiWars)}.");
            if (sb.Length == 0)
                sb.Append(string.Join(" ", chunk.Select(c => c.PlayerActionSummary).Take(2)));

            chronicle.EraSummaries.Add(new EraSummaryRecord
            {
                FromTurn = fromT,
                ToTurn = toT,
                Title = $"제{chronicle.EraSummaries.Count + 1}기 전선 기록 (턴 {fromT}~{toT})",
                Summary = sb.ToString().Trim()
            });
        }
    }
}
