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

// Endpoints: /health, /api/ai-quota, shutdown, base-maps, mission downloads, analyze-replay, settings, test-ai, list-ai-models, preview-mission (T067: split from HandleRequest).
public static partial class CampaignServer
{
    /// <summary>/health, /api/ai-quota, shutdown, base-maps, mission downloads, analyze-replay, settings, test-ai, list-ai-models, preview-mission. True when the request was one of them and is answered.</summary>
    private static bool HandleMiscRoutes(RequestScope r)
    {
        var (ctx, workspaceRoot, webRoot, statePath, settingsPath, replaysDir, path, method, userId, isLocalUser, settings, lastReplayPath, mapsDirExists, installDirExists) = r;

        // Cloud Run reserves paths ending in "z" (e.g. /healthz), so /health is the public alias.
        if (method == "GET" && (path == "/health" || path == "/healthz"))
        {
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                status = "healthy",
                version = GetAppVersion(workspaceRoot),
                onlineMode = IsOnlineCloudMode,
                storage = StrategicMapEngine.GetStore(workspaceRoot).ProviderName,
                serverManagedAi = AiRuntimePolicy.HasServerManagedAi(),
                app = "StarCraftInfinity",
                activeRequests = System.Threading.Volatile.Read(ref _activeRequests)
            });
            return true;
        }

        if (method == "GET" && path == "/api/ai-quota")
        {
            var q = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, AiRuntimePolicy.Charge.None);
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                userId,
                mode = q.Mode,
                byokActive = q.ByokActive,
                quotaExceeded = q.QuotaExceeded,
                userDailyLimit = q.UserDailyLimit,
                userUsedToday = q.UserUsedToday,
                userRemainingToday = Math.Max(0, q.UserDailyLimit - q.UserUsedToday),
                globalDailyLimit = q.GlobalDailyLimit,
                globalUsedToday = q.GlobalUsedToday,
                globalRemainingToday = Math.Max(0, q.GlobalDailyLimit - q.GlobalUsedToday),
                trial = q.Trial,
                aiSource = q.AiSource,
                notice = q.Notice
            });
            return true;
        }

        // T107: checks a player's own key (X-AI-Provider, X-AI-Key, X-AI-Quality headers) with one very small call.
        // Answers result ok | invalid_key | quota | model_missing | network | error (never the key), and
        // missing_key / too_many. At most SERVER_AI_KEY_CHECK_PER_MINUTE (5) a minute per account or address, so the
        // server is no tool for trying keys.
        if (method == "POST" && path == "/api/ai/check-key")
        {
            // T111: online only accounts may check a key, so the server is no free key tester for anyone.
            if (IsOnlineCloudMode && !AiRuntimePolicy.IsAccount(userId))
            {
                WriteJson(ctx.Response, 401, new { ok = false, error = "login_required", result = "login_required", message = "로그인하면 키를 확인할 수 있습니다." });
                return true;
            }
            var byok = AiRuntimePolicy.ByokFrom(ctx.Request);
            if (byok == null)
            {
                WriteJson(ctx.Response, 400, new { ok = false, result = "missing_key", message = "제공자(gemini, claude, openai, deepseek)와 키를 보내 주세요." });
                return true;
            }
            string who = "keycheck:" + (AiRuntimePolicy.IsAccount(userId) ? "u:" + LocalFileCampaignStore.SanitizeUserId(userId) : "ip:" + AiRuntimePolicy.GetClientIp(ctx.Request));
            int perMinute = AiRuntimePolicy.GetEnvInt("SERVER_AI_KEY_CHECK_PER_MINUTE", 5);
            if (AiRuntimePolicy.CountPreviewInLastMinute(who, DateTime.UtcNow.Ticks) > perMinute)
            {
                WriteJson(ctx.Response, 429, new { ok = false, result = "too_many", message = $"연결 확인은 1분에 {perMinute}번까지입니다. 잠시 뒤 다시 눌러 주세요." });
                return true;
            }
            string quality = AiQuality.Normalize(ctx.Request.Headers["X-AI-Quality"].ToString());
            var check = AiMissionDirector.CheckKey(byok.Value.Provider, byok.Value.Key, quality);
            WriteJson(ctx.Response, 200, new { ok = check.Result == "ok", result = check.Result, provider = check.Provider, model = check.Model, ms = check.Ms, message = check.Message });
            return true;
        }

        if (method == "POST" && path == "/api/shutdown")
        {
            if (IsOnlineCloudMode)
            {
                WriteJson(ctx.Response, 403, new { ok = false, error = "온라인 클라우드 서버 모드에서는 원격 종료가 비활성화되어 있습니다." });
                return true;
            }
            Console.WriteLine("Shutdown requested by client. Closing server...");
            WriteJson(ctx.Response, 200, new { ok = true, message = "StarCraft Infinity 서버를 종료합니다." });
            System.Threading.Tasks.Task.Run(async () =>
            {
                await System.Threading.Tasks.Task.Delay(250);
                // T155: a mission being made or saved finishes first, so its files are whole.
                WaitForOpenRequests(ShutdownRequestWait);
                try { _app?.Lifetime.StopApplication(); } catch { Environment.Exit(0); }
            });
            return true;
        }

        if (method == "GET" && path == "/api/base-maps")
        {
            var (bmDir, bmFiles, isOrig) = FindBaseMaps(workspaceRoot, settings);
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                isOriginal = isOrig,
                baseMapsDir = bmDir ?? "",
                count = bmFiles.Count,
                maps = bmFiles
            });
            return true;
        }

        if (method == "GET" && (path == "/api/missions/download" || path.StartsWith("/api/missions/", StringComparison.OrdinalIgnoreCase)))
        {
            string? dlScenarioId = QueryValue(ctx, "scenarioId");
            string? dlFile = QueryValue(ctx, "file");
            if (string.IsNullOrWhiteSpace(dlFile) && path.StartsWith("/api/missions/", StringComparison.OrdinalIgnoreCase))
            {
                var segs = path.Split('/', StringSplitOptions.RemoveEmptyEntries);
                // /api/missions/{scenarioId}/{fileName}
                if (segs.Length == 4)
                {
                    dlScenarioId = Uri.UnescapeDataString(segs[2]);
                    dlFile = Uri.UnescapeDataString(segs[3]);
                }
            }

            string safeFile = Path.GetFileName(dlFile ?? "");
            if (string.IsNullOrWhiteSpace(safeFile) || !safeFile.EndsWith(".scx", StringComparison.OrdinalIgnoreCase))
            {
                WriteJson(ctx.Response, 400, new { ok = false, error = "유효한 .scx 파일명을 지정해 주세요." });
                return true;
            }

            string? resolvedScx = null;
            if (!string.IsNullOrWhiteSpace(dlScenarioId))
                resolvedScx = StrategicMapEngine.GetStore(workspaceRoot).ResolveMissionFilePath(userId, dlScenarioId, safeFile);
            if (resolvedScx == null && isLocalUser)
            {
                string outPath = Path.Combine(workspaceRoot, "output", safeFile);
                if (File.Exists(outPath)) resolvedScx = outPath;
            }

            if (resolvedScx == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, error = $"미션 파일(.scx)을 찾을 수 없습니다: {safeFile}" });
                return true;
            }

            byte[] scxBytes = File.ReadAllBytes(resolvedScx);
            string sha256 = Convert.ToHexString(SHA256.HashData(scxBytes)).ToLowerInvariant();
            ctx.Response.StatusCode = 200;
            ctx.Response.ContentType = "application/octet-stream";
            ctx.Response.Headers.Append("Content-Disposition", $"attachment; filename=\"{safeFile}\"");
            ctx.Response.Headers.Append("X-Content-Sha256", sha256);
            ctx.Response.Headers.Append("Cache-Control", "no-store");
            ctx.Response.ContentLength = scxBytes.Length;
            ctx.Response.Body.Write(scxBytes, 0, scxBytes.Length);
            return true;
        }

        if (method == "POST" && path == "/api/analyze-replay")
        {
            const int MaxRepBytes = 10 * 1024 * 1024;
            try
            {
                byte[] repBytes;
                string repName = QueryValue(ctx, "fileName") ?? "uploaded.rep";
                string ct = (ctx.Request.ContentType ?? "").ToLowerInvariant();

                if (ct.Contains("application/json"))
                {
                    using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
                    string body = reader.ReadToEnd();
                    var req = JsonNode.Parse(body)?.AsObject();
                    string? b64 = req?["replayBase64"]?.GetValue<string>();
                    if (!string.IsNullOrWhiteSpace(req?["fileName"]?.GetValue<string>()))
                        repName = Path.GetFileName(req!["fileName"]!.GetValue<string>());
                    if (string.IsNullOrWhiteSpace(b64))
                    {
                        WriteJson(ctx.Response, 400, new { ok = false, error = "replayBase64 필드가 비어 있습니다." });
                        return true;
                    }
                    repBytes = Convert.FromBase64String(b64);
                    if (repBytes.Length > MaxRepBytes)
                    {
                        WriteJson(ctx.Response, 413, new { ok = false, error = "리플레이 파일은 최대 10MB까지만 업로드할 수 있습니다." });
                        return true;
                    }
                }
                else
                {
                    repBytes = ReadRequestBytesLimited(ctx.Request.Body, MaxRepBytes);
                }

                var report = ReplayAnalyzer.AnalyzeBytes(repBytes, repName);
                WriteJson(ctx.Response, 200, new { ok = true, report });
            }
            catch (Exception ex)
            {
                WriteJson(ctx.Response, 400, new { ok = false, error = $"리플레이 분석 실패: {ex.Message}" });
            }
            return true;
        }

        if (method == "GET" && path == "/api/settings")
        {
            // T077: the saved key never goes back to the page (as in /api/state and the POST answer); aiKeySaved says whether there is one.
            var safeOut = IsOnlineCloudMode ? CreateDefaultSettings() : AiRuntimePolicy.RedactForClient(settings);
            bool keySaved = !IsOnlineCloudMode && !string.IsNullOrWhiteSpace(settings.AiApiKey);
            WriteJson(ctx.Response, 200, new { ok = true, onlineMode = IsOnlineCloudMode, settings = safeOut, aiKeySaved = keySaved, defaultSettings = CreateDefaultSettings(), mapsDirExists, installDirExists });
            return true;
        }

        if (method == "POST" && path == "/api/settings")
        {
            if (IsOnlineCloudMode)
            {
                WriteJson(ctx.Response, 200, new
                {
                    ok = true,
                    localOnly = true,
                    message = "환경 설정이 이 브라우저에 저장되었습니다."
                });
                return true;
            }
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            // T077: a field changes only when the body has it; every other field keeps its saved value. Before, one
            // "ai…" field (then aiThinkingLevel alone) replaced the whole AI block and wiped the saved API key, and a body
            // without the folders reset them. The key is cleared only on purpose: "aiApiKey": "" (or null).
            var incoming = MergeSettings(settings, body);
            if (incoming == null)
            {
                WriteJson(ctx.Response, 400, new { ok = false, error = "설정 본문이 JSON 객체가 아닙니다." });
                return true;
            }

            if (string.IsNullOrWhiteSpace(incoming.InstallDir)) incoming.InstallDir = GetDefaultInstallDir();
            if (string.IsNullOrWhiteSpace(incoming.MapsDir)) incoming.MapsDir = GetDefaultMapsDir();
            if (string.IsNullOrWhiteSpace(incoming.ReplaysDir)) incoming.ReplaysDir = GetDefaultReplaysDir();
            if (string.IsNullOrWhiteSpace(incoming.DeployFolderName)) incoming.DeployFolderName = "TarosIV_Campaign";

            // T102: the quality tier is stored as none | low | high; the old thinking level is dropped from the file.
            incoming.AiQuality = AiQuality.Normalize(incoming.AiQuality);
            incoming.AiThinkingLevel = null;

            incoming.AiProvider = AiMissionDirector.NormalizeProvider(incoming.AiProvider);
            incoming.AiModel = (incoming.AiModel ?? "").Trim();
            incoming.AiApiKey = (incoming.AiApiKey ?? "").Trim();
            incoming.AiBaseUrl = (incoming.AiBaseUrl ?? "").Trim();
            if (incoming.AiProvider != "none" && string.IsNullOrWhiteSpace(incoming.AiModel))
                incoming.AiModel = AiMissionDirector.GetDefaultModel(incoming.AiProvider);

            SaveSettings(settingsPath, incoming);
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                settings = AiRuntimePolicy.RedactForClient(incoming),
                aiKeySaved = !string.IsNullOrWhiteSpace(incoming.AiApiKey),
                defaultSettings = CreateDefaultSettings(),
                mapsDirExists = IsOnlineCloudMode ? (bool?)null : Directory.Exists(incoming.MapsPath),
                installDirExists = IsOnlineCloudMode ? (bool?)null : Directory.Exists(incoming.InstallPath),
                message = "서버 환경 설정이 저장되었습니다."
            });
            return true;
        }

        if (IsOnlineCloudMode && method == "POST" && (path == "/api/test-ai" || path == "/api/list-ai-models"))
        {
            // Developer tools: online they would let anyone spend the server AI key or probe other keys.
            WriteJson(ctx.Response, 403, new { ok = false, error = "온라인 서버에서는 AI 연결 테스트를 사용할 수 없습니다." });
            return true;
        }

        if (method == "POST" && path == "/api/test-ai")
        {
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var probe = string.IsNullOrWhiteSpace(body)
                ? settings
                : (JsonSerializer.Deserialize<ServerSettings>(body, ReadJson) ?? settings);

            var testRes = AiMissionDirector.TestConnection(probe);
            WriteJson(ctx.Response, testRes.Ok ? 200 : 400, new
            {
                ok = testRes.Ok,
                provider = testRes.Provider,
                model = testRes.Model,
                latencyMs = testRes.LatencyMs,
                message = testRes.Message
            });
            return true;
        }

        if (method == "POST" && path == "/api/list-ai-models")
        {
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var probe = string.IsNullOrWhiteSpace(body)
                ? settings
                : (JsonSerializer.Deserialize<ServerSettings>(body, ReadJson) ?? settings);

            var listRes = AiMissionDirector.ListModels(probe);
            WriteJson(ctx.Response, listRes.Ok ? 200 : 400, new
            {
                ok = listRes.Ok,
                provider = listRes.Provider,
                models = listRes.Models,
                message = listRes.Message
            });
            return true;
        }

        if (method == "POST" && path == "/api/preview-mission")
        {
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string body = reader.ReadToEnd();
            var previewReq = string.IsNullOrWhiteSpace(body)
                ? new AiMissionDirector.MissionPreviewRequest()
                : (JsonSerializer.Deserialize<AiMissionDirector.MissionPreviewRequest>(body, ReadJson)
                    ?? new AiMissionDirector.MissionPreviewRequest());

            // Same player + same request (city, turn, situation) = the remembered AI answer, with no new AI call.
            string previewKey = PreviewCache.KeyFor(userId, previewReq);
            var res = PreviewCache.Get(previewKey);
            bool fromCache = res != null;
            string? previewNotice = null;
            if (res == null)
            {
                var aiResPrev = AiRuntimePolicy.ResolvePreview(ctx.Request, settings, userId);
                previewNotice = aiResPrev.Notice;
                res = AiMissionDirector.TryGenerateMissionPreview(workspaceRoot, aiResPrev.Settings, previewReq);
                PreviewCache.Put(previewKey, res);
            }
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                usedAi = res.UsedAi,
                provider = res.Provider,
                model = res.Model,
                archetypeLabel = res.ArchetypeLabel,
                overview = res.Overview,
                message = previewNotice ?? res.Note,
                cached = fromCache
            });
            return true;
        }

        return false;
    }

    /// <summary>
    /// The saved settings with the body's fields laid over them (T077): a field missing from the body keeps its saved
    /// value; names match without regard to case, unknown names are ignored. Null when the body is not a JSON object.
    /// </summary>
    internal static ServerSettings? MergeSettings(ServerSettings saved, string body)
    {
        JsonObject? patch;
        try { patch = JsonNode.Parse(string.IsNullOrWhiteSpace(body) ? "{}" : body) as JsonObject; }
        catch (JsonException) { return null; }
        if (patch == null) return null;
        var merged = JsonSerializer.SerializeToNode(saved, ReadJson)!.AsObject();
        foreach (var (name, value) in patch.ToList())
        {
            string? key = merged.Select(p => p.Key).FirstOrDefault(k => string.Equals(k, name, StringComparison.OrdinalIgnoreCase));
            if (key != null) merged[key] = value?.DeepClone();
        }
        try { return merged.Deserialize<ServerSettings>(ReadJson); }
        catch (JsonException) { return null; }
    }
}
