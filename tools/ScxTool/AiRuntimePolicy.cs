using System;
using System.Collections.Concurrent;
using System.Linq;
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

    private static bool HasByokHeader(HttpRequest req)
    {
        string provider = AiMissionDirector.NormalizeProvider(req.Headers["X-AI-Provider"].ToString());
        return provider != "none" && (provider == "ollama" || !string.IsNullOrWhiteSpace(req.Headers["X-AI-Key"].ToString()));
    }

    /// <summary>
    /// The quality tier the page asks for (T102): X-AI-Quality (none | low | high), sent with or without the
    /// player's own key, so "none" online stops the server's AI too. Null when the header is missing or empty.
    /// </summary>
    private static string? HeaderQuality(HttpRequest req)
    {
        string raw = req.Headers["X-AI-Quality"].ToString().Trim();
        return raw.Length == 0 ? null : AiQuality.Normalize(raw);
    }

    /// <summary>Settings that call no AI (quality "none", or a used-up quota).</summary>
    private static CampaignServer.ServerSettings NoAi(CampaignServer.ServerSettings s)
    {
        var c = CloneSettings(s);
        c.AiProvider = "none";
        c.AiApiKey = "";
        return c;
    }

    private static int _loggedForwardShape;

    /// <summary>
    /// The address guest quotas are counted by. Online (behind Cloud Run) it comes from X-Forwarded-For,
    /// counted from the RIGHT: the caller can put anything at the front of that header, but each proxy we
    /// trust appends the address it saw. SCX_TRUSTED_PROXY_HOPS = how many trusted proxies append
    /// (default 1, Cloud Run alone; 2 with a Google load balancer in front). Locally the header is ignored.
    /// </summary>
    public static string GetClientIp(HttpRequest req)
    {
        string direct = req.HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown";
        if (!CampaignServer.IsOnlineCloudMode) return direct;

        string fwd = req.Headers["X-Forwarded-For"].ToString();
        if (string.IsNullOrWhiteSpace(fwd)) return direct;
        var parts = fwd.Split(',').Select(x => x.Trim()).Where(x => x.Length > 0).ToArray();
        int hops = GetEnvInt("SCX_TRUSTED_PROXY_HOPS", 1);
        if (System.Threading.Interlocked.Exchange(ref _loggedForwardShape, 1) == 0)
            Console.WriteLine($"[접속 IP] X-Forwarded-For 값 {parts.Length}개 중 오른쪽에서 {hops}번째를 접속 주소로 씁니다 (SCX_TRUSTED_PROXY_HOPS).");
        if (parts.Length < hops) return direct;
        string ip = parts[parts.Length - hops];
        return ip.Length <= 64 ? ip : direct;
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
        string? hdrQuality = HeaderQuality(req);
        // T102: quality "none" calls no AI and uses no quota, whoever would pay
        if (hdrQuality == AiQuality.None || (hdrQuality == null && !hasByokHeader && !HasServerManagedAi() && AiQuality.Of(localSettings) == AiQuality.None)
            || (hdrQuality == null && !hasByokHeader && HasServerManagedAi() && AiQuality.Normalize(Environment.GetEnvironmentVariable("SERVER_AI_QUALITY")) == AiQuality.None))
        {
            var noAi = NoAi(localSettings);
            noAi.AiQuality = AiQuality.None;   // T104: the log lines say the tier, not the saved one
            return new EffectiveAiResolution { Settings = noAi, Mode = "quality_none", UserDailyLimit = userLimit, GlobalDailyLimit = globalLimit };
        }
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
            // The player's own quality tier with their own key (T102); none sent = the saved one (high by default).
            if (hdrQuality != null) cloned.AiQuality = hdrQuality;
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

            return new EffectiveAiResolution
            {
                Settings = ServerManagedSettings(localSettings, hdrQuality),
                Mode = "server_managed",
                UserDailyLimit = userLimit,
                UserUsedToday = userUsed,
                GlobalDailyLimit = globalLimit,
                GlobalUsedToday = globalUsed
            };
        }

        // 3) Local desktop/self-hosted settings.json fallback (the page's tier over the saved one, T102)
        var local = CloneSettings(localSettings);
        if (hdrQuality != null) local.AiQuality = hdrQuality;
        return new EffectiveAiResolution
        {
            Settings = local,
            Mode = "local_settings",
            UserDailyLimit = userLimit,
            UserUsedToday = userUsed,
            GlobalDailyLimit = globalLimit,
            GlobalUsedToday = globalUsed
        };
    }

    private static CampaignServer.ServerSettings ServerManagedSettings(CampaignServer.ServerSettings localSettings, string? pageQuality = null)
    {
        string srvProvider = AiMissionDirector.NormalizeProvider(Environment.GetEnvironmentVariable("SERVER_AI_PROVIDER"));
        string srvModel = (Environment.GetEnvironmentVariable("SERVER_AI_MODEL") ?? "").Trim();
        var srvSettings = CloneSettings(localSettings);
        srvSettings.AiProvider = srvProvider;
        srvSettings.AiModel = string.IsNullOrWhiteSpace(srvModel) ? AiMissionDirector.GetDefaultModel(srvProvider) : srvModel;
        srvSettings.AiApiKey = (Environment.GetEnvironmentVariable("SERVER_AI_KEY") ?? "").Trim();
        srvSettings.AiBaseUrl = (Environment.GetEnvironmentVariable("SERVER_AI_BASE_URL") ?? "").Trim();
        // The quality tier of the server's own AI (T102): the page's, else SERVER_AI_QUALITY, else high. With Gemini
        // the tier table picks the models, so SERVER_AI_MODEL is not used then (only for another provider).
        srvSettings.AiQuality = pageQuality ?? AiQuality.Normalize(Environment.GetEnvironmentVariable("SERVER_AI_QUALITY"));
        return srvSettings;
    }

    // ---------------------------------------------------------------- region preview (T002)

    /// <summary>
    /// Times of each caller's previews in the last minute: a window that slides with each request (T035). The
    /// calendar-minute count before it let a caller make twice the limit across a minute boundary (and failed the
    /// limit test now and then when its requests crossed one).
    /// </summary>
    private static readonly ConcurrentDictionary<string, PreviewWindow> PreviewMinute = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// One caller's times. Retired is set, under its lock, when the clean-up takes it out of PreviewMinute: a request
    /// that picked it up just before then must not count into it, or that request would be lost (T035 review).
    /// </summary>
    private sealed class PreviewWindow
    {
        public readonly Queue<long> Times = new();
        public bool Retired;
    }

    /// <summary>
    /// Counts this request and says how many the caller made in the last 60 seconds, this one included.
    /// beforeLock is for the tests only: it runs between finding the caller's window and locking it.
    /// </summary>
    internal static int CountPreviewInLastMinute(string who, long nowTicks, Action? beforeLock = null)
    {
        int count;
        while (true)
        {
            var window = PreviewMinute.GetOrAdd(who, _ => new PreviewWindow());
            beforeLock?.Invoke();
            beforeLock = null;
            lock (window)
            {
                if (window.Retired) continue; // the clean-up took it out meanwhile: count into the caller's new one
                var times = window.Times;
                while (times.Count > 0 && nowTicks - times.Peek() >= TimeSpan.TicksPerMinute) times.Dequeue();
                times.Enqueue(nowTicks);
                count = times.Count;
                break;
            }
        }
        if (PreviewMinute.Count > 10000) PrunePreviewWindows(nowTicks); // drop callers quiet for a minute now and then
        return count;
    }

    /// <summary>Takes out the callers with no preview in the minute before nowTicks.</summary>
    internal static void PrunePreviewWindows(long nowTicks)
    {
        foreach (var kv in PreviewMinute)
            lock (kv.Value)
                if (!kv.Value.Retired && (kv.Value.Times.Count == 0 || nowTicks - kv.Value.Times.Last() >= TimeSpan.TicksPerMinute)
                    && PreviewMinute.TryRemove(kv))
                    kv.Value.Retired = true;
    }

    /// <summary>
    /// AI settings for one region preview. Previews have their own limits, separate from missions, and only
    /// when the server's own AI key pays (a player's own key and local settings are not limited):
    /// per day 300 per account / 100 per guest IP / 3000 in all, and 10 per minute per account or IP.
    /// Over a limit the preview falls back to the built-in template (Settings.AiProvider = "none").
    /// Allowed calls are counted here, before the AI is called.
    /// </summary>
    public static EffectiveAiResolution ResolvePreview(HttpRequest req, CampaignServer.ServerSettings localSettings, string userId)
    {
        // The player's own key, or local settings: no preview limit (and no need to read mission counts).
        if (HasByokHeader(req) || !HasServerManagedAi() || HeaderQuality(req) == AiQuality.None) return Resolve(req, localSettings, userId, consumeQuota: false);

        string safeUser = LocalFileCampaignStore.SanitizeUserId(userId);
        bool guest = AuthSessionService.IsGuestUserId(safeUser);
        string who = guest ? $"ip:{GetClientIp(req)}" : $"u:{safeUser}";
        string userKey = "preview:" + who, globalKey = "preview:" + GlobalUsageKey;
        int userLimit = guest ? GetEnvInt("SERVER_AI_PREVIEW_GUEST_DAILY_LIMIT", 100) : GetEnvInt("SERVER_AI_PREVIEW_USER_DAILY_LIMIT", 300);
        int globalLimit = GetEnvInt("SERVER_AI_PREVIEW_GLOBAL_DAILY_LIMIT", 3000);
        int perMinute = GetEnvInt("SERVER_AI_PREVIEW_PER_MINUTE", 10);
        string today = TodayUtcKey();

        string? blocked = null;
        if (CountPreviewInLastMinute(who, DateTime.UtcNow.Ticks) > perMinute) blocked = $"미리보기 요청이 너무 잦아 잠시 기본 문구로 보여 드립니다 (1분에 {perMinute}회).";

        if (blocked == null)
        {
            var used = Usage.Get(today, new[] { userKey, globalKey });
            if (used[userKey] >= userLimit) blocked = $"오늘의 AI 미리보기 한도({userLimit}회)를 다 써서 기본 문구로 보여 드립니다.";
            else if (used[globalKey] >= globalLimit) blocked = "오늘 서버의 AI 미리보기 예산을 다 써서 기본 문구로 보여 드립니다.";
        }

        if (blocked != null)
        {
            var fallback = CloneSettings(localSettings);
            fallback.AiProvider = "none";
            fallback.AiApiKey = "";
            return new EffectiveAiResolution { Settings = fallback, Mode = "server_quota_fallback", QuotaExceeded = true, Notice = blocked };
        }

        Usage.Increment(today, new[] { userKey, globalKey });
        // Counted apart from missions: a used-up mission quota does not stop previews.
        return new EffectiveAiResolution { Settings = ServerManagedSettings(localSettings, HeaderQuality(req)), Mode = "server_managed" };
    }

    /// <summary>
    /// What the client needs to know about AI without ever seeing a key:
    /// whether AI is available (server-managed env vars or local settings.json),
    /// which provider will answer, and whether map snapshots should be attached.
    /// </summary>
    public static (bool Available, string Provider, bool SendMapImage, string Quality) DescribeAvailability(CampaignServer.ServerSettings localSettings)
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
        // T102: the tier that answers when the page sends none: the saved one locally, SERVER_AI_QUALITY for the server's AI
        string quality = localReady ? AiQuality.Of(localSettings) : AiQuality.Normalize(Environment.GetEnvironmentVariable("SERVER_AI_QUALITY"));
        return (available, provider, vision, quality);
    }

    /// <summary>Copy of settings safe to send to a browser: the API key is never included.</summary>
    public static CampaignServer.ServerSettings RedactForClient(CampaignServer.ServerSettings s)
    {
        var c = CloneSettings(s);
        c.AiApiKey = "";
        c.AiQuality = AiQuality.Of(s);   // T102: the tier in force (an old file without it is high)
        return c;
    }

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
        AiSendMapImage = s.AiSendMapImage,
        AiQuality = s.AiQuality
    };
}
