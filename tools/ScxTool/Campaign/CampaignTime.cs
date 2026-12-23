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

// Campaign years, historical battles and the in-game date (T067: split from StrategicMapEngine.cs).
public static partial class StrategicMapEngine
{
    /// <summary>
    /// The campaign year a mission plays in (T056): the year its offer was made in, else the year now. The one place
    /// that decides it for the briefing (who is active, the prompt's year); T060's scenario timeline goes in here.
    /// </summary>
    public static int? CampaignYearFor(ScenarioDefinition sc, CampaignWorldState world, MissionOffer? offer = null) =>
        offer?.HistoricalYear ?? GetCampaignYear(sc, world);

    public static int? GetCampaignYear(ScenarioDefinition sc, CampaignWorldState world)
    {
        if (!sc.Id.Equals("three_kingdoms", StringComparison.OrdinalIgnoreCase)) return null;
        int done = world.CompletedMissions;
        if (world.MissionLimit.Equals("infinite", StringComparison.OrdinalIgnoreCase))
            return 184 + (done % 18) * 3;
        int limit = Math.Max(1, ParseNumericLimit(world.MissionLimit) ?? 10);
        double p = Math.Min(1.0, (double)done / limit);
        (double P, int Y)[] anchors =
        {
            (0.00, 184), (0.18, 194), (0.36, 200), (0.52, 208),
            (0.68, 215), (0.80, 222), (0.92, 228), (1.00, 234)
        };
        for (int i = 0; i < anchors.Length - 1; i++)
        {
            if (p <= anchors[i + 1].P)
            {
                double ratio = anchors[i + 1].P > anchors[i].P ? (p - anchors[i].P) / (anchors[i + 1].P - anchors[i].P) : 0;
                return (int)Math.Round(anchors[i].Y + (anchors[i + 1].Y - anchors[i].Y) * ratio);
            }
        }
        return 234;
    }

    public static HistoricalBattleDef? MatchHistoricalBattle(ScenarioDefinition sc, NodeRuntimeState node, int? year, string playerFacId)
    {
        if (sc.HistoricalBattles.Count == 0 || !year.HasValue) return null;
        HistoricalBattleDef? best = null;
        int bestScore = -1;
        foreach (var ev in sc.HistoricalBattles)
        {
            if (!ev.NodeIds.Any(id => id.Equals(node.Id, StringComparison.OrdinalIgnoreCase))) continue;
            int minY = ev.YearRange.Count >= 1 ? ev.YearRange[0] : ev.Year - 4;
            int maxY = ev.YearRange.Count >= 2 ? ev.YearRange[1] : ev.Year + 4;
            if (year.Value < minY - 3 || year.Value > maxY + 4) continue;

            bool facMatchOwner = ev.Factions.Any(f => f.Equals(node.Owner, StringComparison.OrdinalIgnoreCase));
            bool facMatchPlayer = ev.Factions.Any(f => f.Equals(playerFacId, StringComparison.OrdinalIgnoreCase));
            if (!facMatchOwner && !facMatchPlayer) continue;

            int score = 10 - Math.Abs(year.Value - ev.Year);
            if (ev.NodeIds[0].Equals(node.Id, StringComparison.OrdinalIgnoreCase)) score += 6;
            if (facMatchOwner) score += 5;
            if (facMatchPlayer) score += 3;
            if (ev.AllianceMode != null) score += 4;
            if (score > bestScore)
            {
                bestScore = score;
                best = ev;
            }
        }
        return best;
    }

    public static string FormatInGameDate(ScenarioDefinition sc, CampaignWorldState world, int turnIndex, int dayOffset = 0)
    {
        int t = Math.Max(0, turnIndex);
        if (sc.Id.Equals("three_kingdoms", StringComparison.OrdinalIgnoreCase))
        {
            int yr = GetCampaignYear(sc, world) ?? (184 + t * 2);
            int seed = Math.Abs(t * 73 + dayOffset * 17 + 11);
            int month = 1 + (seed % 12);
            int day = 1 + ((seed / 3 + t * 5 + Math.Abs(dayOffset)) % 28);
            return $"서기 {yr}년 {month}월 {day}일";
        }
        if (sc.Id.Equals("earth_invasion", StringComparison.OrdinalIgnoreCase))
        {
            var dt = new DateTime(2050, 3, 14).AddDays(t * 17 + dayOffset);
            return $"서기 {dt.Year}년 {dt.Month}월 {dt.Day}일";
        }
        if (sc.Id.Equals("valkarion_sector", StringComparison.OrdinalIgnoreCase))
        {
            var dt = new DateTime(2542, 7, 19).AddDays(t * 21 + dayOffset);
            return $"성력 {dt.Year}년 {dt.Month}월 {dt.Day}일";
        }
        var tarosDt = new DateTime(2514, 4, 8).AddDays(t * 14 + dayOffset);
        return $"성력 {tarosDt.Year}년 {tarosDt.Month}월 {tarosDt.Day}일";
    }
}
