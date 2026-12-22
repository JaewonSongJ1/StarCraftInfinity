using System;
using System.Collections.Concurrent;
using System.Net;
using Microsoft.AspNetCore.Http;

namespace ScxTool;

/// <summary>
/// Section 4: Two-phase AI runtime resolver & daily safety rate limiter.
///   1) BYOK ephemeral request headers (X-AI-Provider, X-AI-Model, X-AI-Key, X-AI-BaseUrl):
///      Never stored on disk/DB, never logged, bypasses server daily quota.
///   2) Server-managed default LLM (SERVER_AI_PROVIDER / SERVER_AI_MODEL / SERVER_AI_KEY env vars):
///      Provides frictionless zero-setup AI for early users, strictly protected by per-user
///      and global daily call caps so hobby/indie server costs cannot spiral.
///   3) Local campaign/settings.json fallback for local desktop/self-hosted mode.
/// </summary>
public static class AiRuntimePolicy
{
    private static readonly MemoryAiUsageStore MemoryUsage = new();
    private static readonly Lazy<IAiUsageStore> LazyUsage = new(() =>
        AuthSessionService.IsSupabaseStoreEnabled
            ? new SupabaseAiUsageStore(AuthSessionService.SupabaseUrl, AuthSessionService.SupabaseServiceRoleKey, MemoryUsage)
            : MemoryUsage);

    /// <summary>Where daily counts live: the Supabase ai_usage table online, memory otherwise.</summary>
    public static IAiUsageStore Usage => LazyUsage.Value;

    private const string GlobalUsageKey = "__global__";

    public sealed class EffectiveAiResolution
    {
        public CampaignServer.ServerSettings Settings { get; set; } = new();
        public string Mode { get; set; } = "local_settings"; // "byok_header" | "server_managed" | "server_quota_fallback" | "local_settings"
        public bool ByokActive { get; set; }
        public bool QuotaExceeded { get; set; }
        public int UserDailyLimit { get; set; }
        public int UserUsedToday { get; set; }
        public int GlobalDailyLimit { get; set; }
        public int GlobalUsedToday { get; set; }
        public string? Notice { get; set; }
    }

    private static string TodayUtcKey() => DateTime.UtcNow.ToString("yyyy-MM-dd");

    public static int GetEnvInt(string name, int fallback)
    {
        string? raw = Environment.GetEnvironmentVariable(name);
        return int.TryParse(raw, out int v) && v > 0 ? v : fallback;
    }

    public static bool HasServerManagedAi()
    {
        string provider = AiMissionDirector.NormalizeProvider(Environment.GetEnvironmentVariable("SERVER_AI_PROVIDER"));
        string key = (Environment.GetEnvironmentVariable("SERVER_AI_KEY") ?? "").Trim();
        return provider != "none" && (provider == "ollama" || !string.IsNullOrWhiteSpace(key));
    }

    private static string GetClientIp(HttpRequest req)
    {
        // Cloud Run puts the real client first in X-Forwarded-For.
        string fwd = req.Headers["X-Forwarded-For"].ToString();
        if (!string.IsNullOrWhiteSpace(fwd))
        {
            string first = fwd.Split(',')[0].Trim();
            if (first.Length > 0 && first.Length <= 64) return first;
        }
        return req.HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown";
    }

    public static EffectiveAiResolution Resolve(
        HttpRequest req,
        CampaignServer.ServerSettings localSettings,
        string userId,
        bool consumeQuota = false)
    {
        string safeUser = LocalFileCampaignStore.SanitizeUserId(userId);
        string today = TodayUtcKey();
        int userLimit = GetEnvInt("SERVER_AI_USER_DAILY_LIMIT", 25);
        int globalLimit = GetEnvInt("SERVER_AI_GLOBAL_DAILY_LIMIT", 500);
        // Guests can mint a new id just by clearing storage, so their quota follows the client IP instead.
        string userKey = AuthSessionService.IsGuestUserId(safeUser)
            ? $"ip:{GetClientIp(req)}"
            : $"u:{safeUser}";
        string globalKey = GlobalUsageKey;

        // 1) Check ephemeral BYOK headers first (user's own key -> never stored, never logged, no server quota!)
        string hdrProvider = AiMissionDirector.NormalizeProvider(req.Headers["X-AI-Provider"].ToString());
        string hdrKey = req.Headers["X-AI-Key"].ToString().Trim();
        string hdrModel = req.Headers["X-AI-Model"].ToString().Trim();
        string hdrBaseUrl = req.Headers["X-AI-BaseUrl"].ToString().Trim();
        string? hdrVision = req.Headers["X-AI-Send-Map-Image"].ToString();

        bool hasByokHeader = hdrProvider != "none" && (hdrProvider == "ollama" || !string.IsNullOrWhiteSpace(hdrKey));
        var counts = Usage.Get(today, new[] { userKey, globalKey });
        int userUsed = counts[userKey];
        int globalUsed = counts[globalKey];
        if (hasByokHeader)
        {
            var cloned = CloneSettings(localSettings);
            cloned.AiProvider = hdrProvider;
            cloned.AiApiKey = hdrKey;
            cloned.AiModel = string.IsNullOrWhiteSpace(hdrModel) ? AiMissionDirector.GetDefaultModel(hdrProvider) : hdrModel;
            cloned.AiBaseUrl = hdrBaseUrl;
            if (!string.IsNullOrWhiteSpace(hdrVision))
                cloned.AiSendMapImage = string.Equals(hdrVision, "true", StringComparison.OrdinalIgnoreCase);

            return new EffectiveAiResolution
            {
                Settings = cloned,
                Mode = "byok_header",
                ByokActive = true,
                UserDailyLimit = userLimit,
                UserUsedToday = userUsed,
                GlobalDailyLimit = globalLimit,
                GlobalUsedToday = globalUsed
            };
        }

        // 2) Server-managed default LLM (when SERVER_AI_PROVIDER + SERVER_AI_KEY env vars are configured)
        if (HasServerManagedAi())
        {
            if (userUsed >= userLimit || globalUsed >= globalLimit)
            {
                var fallbackSettings = CloneSettings(localSettings);
                fallbackSettings.AiProvider = "none";
                fallbackSettings.AiApiKey = "";
                return new EffectiveAiResolution
                {
                    Settings = fallbackSettings,
                    Mode = "server_quota_fallback",
                    QuotaExceeded = true,
                    UserDailyLimit = userLimit,
                    UserUsedToday = userUsed,
                    GlobalDailyLimit = globalLimit,
                    GlobalUsedToday = globalUsed,
                    Notice = userUsed >= userLimit
                        ? $"오늘의 무료 서버 AI 한도({userLimit}회)에 도달해 내장 템플릿으로 전환되었습니다. 내일 다시 서버 AI를 이용할 수 있습니다."
                        : "서버 일일 AI 예산 한도에 도달해 내장 템플릿으로 자동 전환되었습니다."
                };
            }

            if (consumeQuota)
            {
                var after = Usage.Increment(today, new[] { userKey, globalKey });
                userUsed = after[userKey];
                globalUsed = after[globalKey];
            }

            string srvProvider = AiMissionDirector.NormalizeProvider(Environment.GetEnvironmentVariable("SERVER_AI_PROVIDER"));
            string srvModel = (Environment.GetEnvironmentVariable("SERVER_AI_MODEL") ?? "").Trim();
            var srvSettings = CloneSettings(localSettings);
            srvSettings.AiProvider = srvProvider;
            srvSettings.AiModel = string.IsNullOrWhiteSpace(srvModel) ? AiMissionDirector.GetDefaultModel(srvProvider) : srvModel;
            srvSettings.AiApiKey = (Environment.GetEnvironmentVariable("SERVER_AI_KEY") ?? "").Trim();
            srvSettings.AiBaseUrl = (Environment.GetEnvironmentVariable("SERVER_AI_BASE_URL") ?? "").Trim();

            return new EffectiveAiResolution
            {
                Settings = srvSettings,
                Mode = "server_managed",
                UserDailyLimit = userLimit,
                UserUsedToday = userUsed,
                GlobalDailyLimit = globalLimit,
                GlobalUsedToday = globalUsed
            };
        }

        // 3) Local desktop/self-hosted settings.json fallback
        return new EffectiveAiResolution
        {
            Settings = CloneSettings(localSettings),
            Mode = "local_settings",
            UserDailyLimit = userLimit,
            UserUsedToday = userUsed,
            GlobalDailyLimit = globalLimit,
            GlobalUsedToday = globalUsed
        };
    }

    /// <summary>
    /// What the client needs to know about AI without ever seeing a key:
    /// whether AI is available (server-managed env vars or local settings.json),
    /// which provider will answer, and whether map snapshots should be attached.
    /// </summary>
    public static (bool Available, string Provider, bool SendMapImage) DescribeAvailability(CampaignServer.ServerSettings localSettings)
    {
        string provider = AiMissionDirector.NormalizeProvider(localSettings.AiProvider);
        bool localReady = provider != "none" && (provider == "ollama" || !string.IsNullOrWhiteSpace(localSettings.AiApiKey));
        if (!localReady)
        {
            provider = HasServerManagedAi()
                ? AiMissionDirector.NormalizeProvider(Environment.GetEnvironmentVariable("SERVER_AI_PROVIDER"))
                : "none";
        }
        bool available = provider != "none";
        bool vision = available && provider != "ollama" && localSettings.AiSendMapImage;
        return (available, provider, vision);
    }

    /// <summary>Copy of settings safe to send to a browser: the API key is never included.</summary>
    public static CampaignServer.ServerSettings RedactForClient(CampaignServer.ServerSettings s)
    {
        var c = CloneSettings(s);
        c.AiApiKey = "";
        return c;
    }

    public static void ResetQuotaCountersForTest() => MemoryUsage.Clear();

    private static CampaignServer.ServerSettings CloneSettings(CampaignServer.ServerSettings s) => new()
    {
        InstallDir = s.InstallDir,
        MapsDir = s.MapsDir,
        ReplaysDir = s.ReplaysDir,
        DeployFolderName = s.DeployFolderName,
        AiProvider = s.AiProvider,
        AiModel = s.AiModel,
        AiApiKey = s.AiApiKey,
        AiBaseUrl = s.AiBaseUrl,
        AiSendMapImage = s.AiSendMapImage
    };
}
