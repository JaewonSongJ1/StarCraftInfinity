using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace ScxTool;

// The legacy campaign_state.json the older client reads (T067: split from CampaignServer.cs).
public static partial class CampaignServer
{
    private static JsonObject SyncLegacyStateJson(string statePath, CampaignWorldState world)
    {
        var state = File.Exists(statePath)
            ? (JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))?.AsObject() ?? new JsonObject())
            : new JsonObject();

        state["scenarioId"] = world.ScenarioId;
        state["playerRace"] = world.PlayerRace;
        state["enableVoice"] = world.EnableVoice;
        state["campaignPhase"] = world.CampaignPhase;
        state["activeHero"] = new JsonObject
        {
            ["id"] = world.ActiveHero.Id,
            ["name"] = world.ActiveHero.Name,
            ["title"] = world.ActiveHero.Title,
            ["race"] = world.ActiveHero.Race,
            ["status"] = world.ActiveHero.Status,
            ["level"] = world.ActiveHero.Level,
            ["xp"] = world.ActiveHero.Xp,
            ["nextXp"] = world.ActiveHero.NextXp,
            ["hp"] = world.ActiveHero.Hp,
            ["armor"] = world.ActiveHero.Armor,
            ["damage"] = world.ActiveHero.Damage,
            ["kills"] = world.ActiveHero.Kills
        };
        state["fallenHeroes"] = new JsonArray();
        int? numLim = StrategicMapEngine.ParseNumericLimit(world.MissionLimit);
        state["campaignProgress"] = new JsonObject
        {
            ["completed"] = world.CompletedMissions,
            ["limit"] = numLim.HasValue ? JsonValue.Create(numLim.Value) : JsonValue.Create("infinite"),
            ["endingReached"] = world.EndingReached,
            ["lastTerritoryEvent"] = world.LastTerritoryEvent
        };
        if (world.CurrentMission != null)
        {
            state["currentMission"] = new JsonObject
            {
                ["id"] = world.CurrentMission.Id,
                ["title"] = world.CurrentMission.Title,
                ["file"] = world.CurrentMission.File,
                ["specFile"] = world.CurrentMission.SpecFile,
                ["baseMap"] = world.CurrentMission.BaseMap,
                ["startClock"] = world.CurrentMission.StartClock,
                ["race"] = world.CurrentMission.Race,
                ["nodeId"] = world.CurrentMission.NodeId,
                ["nodeName"] = world.CurrentMission.NodeName,
                ["missionType"] = world.CurrentMission.MissionType,
                ["battleType"] = world.CurrentMission.BattleType,
                ["objectives"] = new JsonObject
                {
                    ["primary"] = world.CurrentMission.PrimaryObjective ?? "",
                    ["optional"] = world.CurrentMission.OptionalObjective ?? ""
                },
                ["generatedAtUtc"] = world.CurrentMission.GeneratedAtUtc,
                ["status"] = world.CurrentMission.Status
            };
        }
        var histArr = new JsonArray();
        foreach (var h in world.History)
        {
            histArr.Add(new JsonObject
            {
                ["missionId"] = h.MissionId,
                ["title"] = h.Title,
                ["replayFile"] = h.ReplayFile,
                ["duration"] = h.Duration,
                ["apm"] = h.Apm,
                ["outcome"] = h.Outcome
            });
        }
        state["history"] = histArr;
        var usedArr = new JsonArray();
        foreach (var u in world.UsedMaps) usedArr.Add(u);
        state["usedMaps"] = usedArr;
        state["version"] = (state["version"]?.GetValue<int>() ?? 4) + 1;

        Directory.CreateDirectory(Path.GetDirectoryName(statePath)!);
        File.WriteAllText(statePath, state.ToJsonString(PrettyJson), Encoding.UTF8);
        return state;
    }

    private static string NormalizeRace(string raw) => raw.Trim().ToLowerInvariant() switch
    {
        "terran" => "Terran",
        "protoss" => "Protoss",
        _ => "Zerg"
    };
}
