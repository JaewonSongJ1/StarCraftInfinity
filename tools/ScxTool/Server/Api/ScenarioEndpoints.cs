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

// Endpoints: /api/scenarios, continents, scenario-state, generate-turn-plan, state, reset-campaign, scenario-settings (T067: split from HandleRequest).
public static partial class CampaignServer
{
    /// <summary>/api/scenarios, continents, scenario-state, generate-turn-plan, state, reset-campaign, scenario-settings. True when the request was one of them and is answered.</summary>
    private static bool HandleScenarioRoutes(RequestScope r)
    {
        var (ctx, workspaceRoot, webRoot, statePath, settingsPath, replaysDir, path, method, userId, isLocalUser, settings, lastReplayPath, mapsDirExists, installDirExists) = r;

        if (method == "GET" && path == "/api/scenarios")
        {
            bool includeFull = string.Equals(QueryValue(ctx, "full"), "true", StringComparison.OrdinalIgnoreCase);
            bool refresh = string.Equals(QueryValue(ctx, "refresh"), "true", StringComparison.OrdinalIgnoreCase);
            var defs = StrategicMapEngine.ListScenarioDefinitions(workspaceRoot, bypassCache: refresh);
            var list = defs.Select(sc =>
            {
                var ws = StrategicMapEngine.LoadWorldState(workspaceRoot, sc.Id, userId);
                return (object)new
                {
                    id = sc.Id,
                    name = sc.Name,
                    type = TournamentRepository.TypeWar,   // T144
                    kind = sc.Kind,
                    arc = sc.Arc,
                    description = sc.Description,
                    deployFolder = ScenarioDeployFolder(sc, sc.Id),
                    factionCount = sc.Factions.Count,
                    nodeCount = sc.Nodes.Count,
                    inDevelopment = sc.InDevelopment,   // T062: no new campaign (status "in_development", as the screen reads it)
                    hasProgress = ws != null,
                    completed = ws?.EndingReached == true,
                    completedMissions = ws?.CompletedMissions ?? 0,
                    missionLimit = ws?.MissionLimit ?? "10",
                    playerRace = ws?.PlayerRace ?? "",
                    turnNumber = ws?.TurnNumber ?? 0,
                    definition = includeFull ? StrategicMapEngine.LoadRawScenarioJson(workspaceRoot, sc.Id) : null
                };
            }).ToList();
            // T144: tournaments this server reads (the hidden draft only while previewing, never online), after the war campaigns
            list.AddRange(TournamentListEntries(workspaceRoot, userId));

            WriteJson(ctx.Response, 200, new { ok = true, scenarios = list });
            return true;
        }

        // A continent's map file for the screen (T048, P013): /api/scenarios/{scenarioId}/continents/{index}.
        // Only letters, digits, _ and - in the id and digits in the index (no path tricks); a file the server would
        // not use itself (missing, unreadable, broken map) is a 404, so the screen draws the same map the server uses.
        if (method == "GET" && path.StartsWith("/api/scenarios/", StringComparison.Ordinal) && path.Contains("/continents/", StringComparison.Ordinal))
        {
            var m = System.Text.RegularExpressions.Regex.Match(path, @"^/api/scenarios/([A-Za-z0-9_-]{1,64})/continents/([0-9]{1,3})$");
            if (!m.Success)
            {
                WriteJson(ctx.Response, 400, new { ok = false, error = "대륙 지도 주소가 올바르지 않습니다." });
                return true;
            }
            string contScenario = StrategicMapEngine.SanitizeId(m.Groups[1].Value);
            int contIndex = int.Parse(m.Groups[2].Value, System.Globalization.CultureInfo.InvariantCulture);
            if (StrategicMapEngine.LoadScenario(workspaceRoot, contScenario) == null || StrategicMapEngine.LoadContinentMap(workspaceRoot, contScenario, contIndex) == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"대륙 지도가 없습니다: {contScenario} {contIndex}" });
                return true;
            }
            byte[] contBytes = File.ReadAllBytes(StrategicMapEngine.ContinentFilePath(workspaceRoot, contScenario, contIndex));
            ctx.Response.StatusCode = 200;
            ctx.Response.ContentType = "application/json; charset=utf-8";
            ctx.Response.ContentLength = contBytes.Length;
            ctx.Response.Body.Write(contBytes, 0, contBytes.Length);
            return true;
        }

        if (method == "GET" && path == "/api/scenario-state")
        {
            string scenarioId = StrategicMapEngine.SanitizeId(QueryValue(ctx, "scenarioId") ?? StrategicMapEngine.DefaultScenarioId);
            var sc = StrategicMapEngine.LoadScenario(workspaceRoot, scenarioId);
            if (sc == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"시나리오 정의를 찾을 수 없습니다: {scenarioId}" });
                return true;
            }
            var world = StrategicMapEngine.LoadWorldState(workspaceRoot, scenarioId, userId);
            sc = StrategicMapEngine.ForWorld(workspaceRoot, sc, world); // the campaign's continent map (T048)
            var choices = StrategicMapEngine.LoadChoices(workspaceRoot, scenarioId, userId);
            var chronicle = StrategicMapEngine.LoadChronicle(workspaceRoot, scenarioId, userId);
            MapSituationReport? mapReport = null;
            if (world != null)
            {
                mapReport = MapTopologyAnalyzer.Analyze(sc, world);
                if (world.CurrentTurnPlan == null && !world.EndingReached)
                {
                    var aiResSt = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, AiRuntimePolicy.Charge.TurnPlan);
                    world.CurrentTurnPlan = TurnDirector.GenerateTurnPlan(workspaceRoot, aiResSt.Settings, sc, world, choices, chronicle);
                    StrategicMapEngine.SaveWorldState(workspaceRoot, world, userId);
                }
            }
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                userId,
                scenarioId,
                deployFolder = ScenarioDeployFolder(sc, scenarioId),
                hasProgress = world != null,
                worldState = world,
                choices,
                chronicle,
                turnPlan = world?.CurrentTurnPlan,
                mapReport
            });
            return true;
        }

        if (method == "POST" && path == "/api/generate-turn-plan")
        {
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body)
                ? new JsonObject()
                : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());

            string scenarioId = StrategicMapEngine.SanitizeId(req["scenarioId"]?.GetValue<string>() ?? StrategicMapEngine.DefaultScenarioId);
            string? mapImageBase64 = req["mapImageBase64"]?.GetValue<string>();
            var sc = StrategicMapEngine.LoadScenario(workspaceRoot, scenarioId);
            var world = StrategicMapEngine.LoadWorldState(workspaceRoot, scenarioId, userId);
            if (sc == null || world == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = "진행 중인 시나리오 상태를 찾을 수 없습니다." });
                return true;
            }
            sc = StrategicMapEngine.ForWorld(workspaceRoot, sc, world); // T048
            var choices = StrategicMapEngine.LoadChoices(workspaceRoot, scenarioId, userId);
            var chronicle = StrategicMapEngine.LoadChronicle(workspaceRoot, scenarioId, userId);
            var aiResTp = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, AiRuntimePolicy.Charge.TurnPlan);
            var turnPlan = TurnDirector.GenerateTurnPlan(workspaceRoot, aiResTp.Settings, sc, world, choices, chronicle, mapImageBase64);
            world.CurrentTurnPlan = turnPlan;
            StrategicMapEngine.SaveWorldState(workspaceRoot, world, userId);

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                turnPlan,
                worldState = world,
                choices,
                chronicle,
                mapReport = MapTopologyAnalyzer.Analyze(sc, world)
            });
            return true;
        }

        if (method == "GET" && path == "/api/state")
        {
            var aiInfo = AiRuntimePolicy.DescribeAvailability(settings);
            // T163: the account's missions for the day and what the next mission would be made with (asks, spends nothing)
            var aiNext = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, AiRuntimePolicy.Charge.None);
            var stateJson = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))
                : new JsonObject();

            var repInfo = File.Exists(lastReplayPath)
                ? new FileInfo(lastReplayPath)
                : null;

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                debug = _debugMode,
                settings = AiRuntimePolicy.RedactForClient(settings),
                ai = new { available = aiInfo.Available, provider = aiInfo.Provider, sendMapImage = aiInfo.SendMapImage, aiQuality = aiInfo.Quality, serverAi = aiNext.ServerAi },   // T163
                aiSource = aiNext.AiSource,
                loginRequired = IsOnlineCloudMode && !AiRuntimePolicy.IsAccount(userId),
                defaultSettings = CreateDefaultSettings(),
                mapsDirExists,
                installDirExists,
                state = stateJson,
                lastReplay = repInfo == null ? null : new
                {
                    exists = true,
                    path = lastReplayPath,
                    size = repInfo.Length,
                    lastWrite = repInfo.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss")
                }
            });
            return true;
        }

        if (method == "POST" && path == "/api/reset-campaign")
        {
            string? targetScenarioId = null;
            try
            {
                using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
                string raw = reader.ReadToEnd();
                if (!string.IsNullOrWhiteSpace(raw))
                {
                    var obj = JsonNode.Parse(raw)?.AsObject();
                    targetScenarioId = obj?["scenarioId"]?.GetValue<string>();
                }
            }
            catch { }

            var state = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();
            string activeServerScenario = state["scenarioId"]?.GetValue<string>() ?? "";
            bool shouldResetServerFiles = string.IsNullOrWhiteSpace(targetScenarioId)
                || string.IsNullOrWhiteSpace(activeServerScenario)
                || string.Equals(targetScenarioId, activeServerScenario, StringComparison.OrdinalIgnoreCase);

            int deleted = 0;
            void DeletePattern(string dir, string pattern)
            {
                if (!Directory.Exists(dir)) return;
                foreach (var f in Directory.GetFiles(dir, pattern))
                {
                    try { File.Delete(f); deleted++; } catch { }
                }
            }

            if (!string.IsNullOrWhiteSpace(targetScenarioId))
            {
                deleted += StrategicMapEngine.ResetScenarioState(workspaceRoot, targetScenarioId, userId);
            }
            else
            {
                foreach (var scDef in StrategicMapEngine.ListScenarioDefinitions(workspaceRoot))
                    deleted += StrategicMapEngine.ResetScenarioState(workspaceRoot, scDef.Id, userId);
            }

            // Local build, any account: delete only the mission files this account deployed for the
            // scenario being reset. Other scenarios share the deploy folder (T018).
            if (!IsOnlineCloudMode)
            {
                deleted += DeployedMissionLog.DeleteFor(workspaceRoot, userId,
                    string.IsNullOrWhiteSpace(targetScenarioId) ? null : targetScenarioId);
                // The scenario's own Maps folder goes too when only our mission files were in it (T036).
                var resetDefs = StrategicMapEngine.ListScenarioDefinitions(workspaceRoot)
                    .Where(d => string.IsNullOrWhiteSpace(targetScenarioId) || d.Id.Equals(targetScenarioId, StringComparison.OrdinalIgnoreCase))
                    .ToList();
                var resetFolders = resetDefs.Select(d => ScenarioDeployFolder(d, d.Id)).ToList();
                if (resetDefs.Count == 0 && !string.IsNullOrWhiteSpace(targetScenarioId)) resetFolders.Add(ScenarioDeployFolder(null, targetScenarioId));
                var resetSettings = LoadSettings(settingsPath);
                foreach (string folder in resetFolders.Distinct(StringComparer.OrdinalIgnoreCase))
                    deleted += DeployedMissionLog.RemoveScenarioFolder(workspaceRoot, GetDeployDir(resetSettings, folder));
            }

            if (shouldResetServerFiles && DeleteLiveBattlefield(LiveBattlefieldPath(workspaceRoot, userId))) deleted++;

            if (isLocalUser && shouldResetServerFiles)
            {
                DeletePattern(replaysDir, "*.rep");
                DeletePattern(replaysDir, "*.analysis.json");
                DeletePattern(Path.Combine(workspaceRoot, "campaign", "generated_specs"), "*.json");
                DeletePattern(Path.Combine(workspaceRoot, "output"), "*.scx");

                state["history"] = new JsonArray();
                state["usedMaps"] = new JsonArray();
                state["campaignPhase"] = "ready_to_play";
                state.Remove("activeHero");
                state.Remove("raceHeroes");
                state["fallenHeroes"] = new JsonArray();
                state["campaignProgress"] = new JsonObject
                {
                    ["completed"] = 0,
                    ["limit"] = "10",
                    ["endingReached"] = false,
                    ["lastTerritoryEvent"] = "reset"
                };
                state.Remove("currentMission");
                Directory.CreateDirectory(Path.GetDirectoryName(statePath)!);
                File.WriteAllText(statePath, state.ToJsonString(PrettyJson), Encoding.UTF8);
            }

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                deletedCount = deleted,
                scenarioId = targetScenarioId ?? activeServerScenario,
                message = "시나리오 진행 데이터가 깨끗하게 초기화되었습니다."
            });
            return true;
        }

        if (method == "POST" && path == "/api/scenario-settings")
        {
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var req = string.IsNullOrWhiteSpace(body)
                ? new JsonObject()
                : (JsonNode.Parse(body)?.AsObject() ?? new JsonObject());

            bool enableVoice = req["enableVoice"]?.GetValue<bool>() ?? false;
            var state = File.Exists(statePath)
                ? JsonNode.Parse(File.ReadAllText(statePath, Encoding.UTF8))!.AsObject()
                : new JsonObject();
            state["enableVoice"] = enableVoice;
            Directory.CreateDirectory(Path.GetDirectoryName(statePath)!);
            File.WriteAllText(statePath, state.ToJsonString(PrettyJson), Encoding.UTF8);

            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                enableVoice,
                message = enableVoice ? "미션 브리핑 음성 생성이 켜졌습니다." : "미션 브리핑 음성 생성이 꺼졌습니다."
            });
            return true;
        }

        return false;
    }
}
