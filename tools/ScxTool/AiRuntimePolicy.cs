using System;
using System.Collections.Concurrent;
using System.Linq;
using System.Net;
using Microsoft.AspNetCore.Http;

namespace ScxTool;

/// <summary>
/// Section 4: Two-phase AI runtime resolver & daily safety rate limiter.
///   1) BYOK ephemeral request headers (X-AI-Provider, X-AI-Key, X-AI-Quality; T107: gemini/claude/openai/deepseek only,
///      no address or model from the page):
///      Never stored on disk/DB, never logged, bypasses server daily quota.
///   2) Server-managed default LLM (SERVER_AI_PROVIDER / SERVER_AI_MODEL / SERVER_AI_KEY env vars):
///      T106: online only for signed-in accounts, each with a few trial missions for life
///      (SERVER_AI_TRIAL_MISSIONS); after that missions are built in unless the player brings a key.
///      A daily cap on the missions it makes for everyone together keeps the server's cost bounded.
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
    /// <summary>Missions the server's own AI made today, all players together (T106): the daily cost cap counts these.</summary>
    private const string GlobalMissionKey = "mission:__global__";
    /// <summary>World-situation plans the server's AI made today outside a mission request, all players together (T106 review 1).</summary>
    private const string GlobalTurnPlanKey = "turnplan:__global__";

    private static readonly MemoryTrialStore MemoryTrials = new();
    private static readonly Lazy<ITrialStore> LazyTrials = new(() =>
        AuthSessionService.IsSupabaseStoreEnabled
            ? new SupabaseTrialStore(AuthSessionService.SupabaseUrl, AuthSessionService.SupabaseServiceRoleKey)
            : MemoryTrials);

    /// <summary>Lifetime trial counts (T106): the Supabase trial_usage table online, memory otherwise.</summary>
    public static ITrialStore Trials => LazyTrials.Value;

    /// <summary>Trial missions per account, for life (T106): SERVER_AI_TRIAL_MISSIONS, default 3.</summary>
    public static int TrialTotal => GetEnvInt("SERVER_AI_TRIAL_MISSIONS", 3);

    /// <summary>What a request may spend of the server's AI (T106).</summary>
    public enum Charge
    {
        /// <summary>Nothing: a question such as /api/state or /api/ai-quota.</summary>
        None,
        /// <summary>One mission (start-campaign, switch-race, generate-next-mission): one trial mission when the AI makes it.</summary>
        Mission,
        /// <summary>A world-situation plan outside a mission request: allowed while trial missions are left, not counted as one.</summary>
        TurnPlan
    }

    /// <summary>The trial count shown to the page (T106). Unknown when the count could not be read: then no server AI.</summary>
    public sealed record TrialInfo(int Total, int Used, int Remaining, bool Unknown = false);

    public sealed class EffectiveAiResolution
    {
        public CampaignServer.ServerSettings Settings { get; set; } = new();
        public string Mode { get; set; } = "local_settings"; // "byok_header" | "server_managed" | "server_quota_fallback" | "local_settings" | "quality_none" | "login_required" | "trial_used"
        public bool ByokActive { get; set; }
        public bool QuotaExceeded { get; set; }
        public int UserDailyLimit { get; set; }
        public int UserUsedToday { get; set; }
        public int GlobalDailyLimit { get; set; }
        public int GlobalUsedToday { get; set; }
        public string? Notice { get; set; }

        /// <summary>
        /// Who makes the mission (T106): "trial" (the server's AI, one of the account's trial missions), "byok" (the
        /// player's own key), "local" (this PC's settings.json), or "builtin…" (no AI): "builtin" (none set up),
        /// "builtin_trial_used", "builtin_login_required", "builtin_daily_limit", "builtin_quality_none",
        /// "builtin_unavailable" (the trial count could not be read), "builtin_ai_failed" (the AI was asked but its
        /// script was not used). On a question, what the next mission would be made with.
        /// </summary>
        public string AiSource { get; set; } = "builtin";

        /// <summary>The account's trial missions when the server's AI is set up and the caller is an account; else null.</summary>
        public TrialInfo? Trial { get; set; }

        /// <summary>Why the player's own key made no mission (T107): invalid_key | quota | model_missing | network | error; else null.</summary>
        public string? AiSourceReason { get; set; }

        internal TrialClaim? Claim { get; set; }

        /// <summary>
        /// Says whether the AI made the mission (T106): a trial mission taken for it is kept and counted in the
        /// day's mission total, or given back when the AI did not make it. Once per request; later calls do nothing.
        /// A request that ends without calling this gives the trial mission back (the claim is disposed with it).
        /// </summary>
        private bool KeepOnCommit { get; set; }

        /// <summary>
        /// The mission is saved (T106 review 3): a trial mission the AI made is kept now. Without this call the
        /// request gives it back when it ends.
        /// </summary>
        public void CommitMission()
        {
            if (Claim == null || Claim.Settled || !KeepOnCommit) return;
            Claim.Settle(true);
            if (Trial != null) Trial = TrialOf(Claim.Key);
        }

        public void FinishMission(bool aiMadeMission, string? errorKind = null)
        {
            // Given back now when the AI did not make it; kept only by CommitMission once the mission is saved, so an
            // error after the script (map build, saving) does not cost the player a trial (T106 review 3).
            if (Claim != null && !Claim.Settled)
            {
                if (aiMadeMission) KeepOnCommit = true;
                else
                {
                    Claim.Settle(false);
                    if (Trial != null) Trial = TrialOf(Claim.Key);
                }
            }
            // T107: the player's own key refused (wrong, out of credit, no such model): the page says which. No trial
            // mission stands in for it, so the player learns that the key needs looking at.
            if (!aiMadeMission && AiSource == "byok") AiSourceReason = string.IsNullOrEmpty(errorKind) ? AiProviderException.Other : errorKind;
            if (!aiMadeMission && AiSource == "byok" && errorKind is AiProviderException.InvalidKey or AiProviderException.Quota or AiProviderException.ModelNotFound)
                AiSource = "builtin_byok_" + errorKind;
            else if (!aiMadeMission && AiSource is "trial" or "byok" or "local") AiSource = "builtin_ai_failed";
        }
    }

    /// <summary>
    /// One trial mission taken before the AI is asked (T106), so two requests at once cannot both take the last
    /// one. Kept when the AI makes the mission, given back otherwise, also when the request fails on the way
    /// (it is registered for disposal with the response).
    /// </summary>
    internal sealed class TrialClaim : IDisposable
    {
        public string Key { get; }
        public bool Settled { get; private set; }

        public TrialClaim(string key) { Key = key; }

        public void Settle(bool keep)
        {
            if (Settled) return;
            Settled = true;
            if (keep)
            {
                Usage.Increment(TodayUtcKey(), new[] { GlobalMissionKey });
                Console.WriteLine($"[체험] {ShortKey(Key)} 체험 미션 {Trials.Used(Key)?.ToString() ?? "?"}/{TrialTotal}회 사용");
            }
            else
            {
                Trials.Refund(Key);
                Console.WriteLine($"[체험] {ShortKey(Key)} AI가 미션을 만들지 못해 체험 1회를 돌려줌");
            }
        }

        public void Dispose() => Settle(false);
    }

    /// <summary>A usage key short enough for the log: "u:" and the first 8 characters of the id.</summary>
    internal static string ShortKey(string key)
    {
        int colon = key.IndexOf(':');
        string kind = colon >= 0 ? key[..(colon + 1)] : "";
        string id = colon >= 0 ? key[(colon + 1)..] : key;
        return kind + (id.Length > 8 ? id[..8] + "…" : id);
    }

    private static TrialInfo TrialOf(string key)
    {
        int total = TrialTotal;
        int? read = Trials.Used(key);
        if (read == null) return new TrialInfo(total, 0, 0, Unknown: true);
        int used = Math.Min(read.Value, total);
        return new TrialInfo(total, used, Math.Max(0, total - used));
    }

    /// <summary>
    /// A signed-in account (T106): not a guest and, online, not the local single player. Online only accounts play
    /// (start-campaign, switch-race and generate-next-mission answer 401 login_required to anyone else).
    /// </summary>
    public static bool IsAccount(string userId)
    {
        string safe = LocalFileCampaignStore.SanitizeUserId(userId);
        if (AuthSessionService.IsGuestUserId(safe)) return false;
        return !CampaignServer.IsOnlineCloudMode || safe != LocalFileCampaignStore.DefaultLocalUserId;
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

    /// <summary>The providers a player may bring a key for (T107). Ollama is for this PC's own settings only.</summary>
    public static readonly string[] ByokProviders = { "gemini", "claude", "openai", "deepseek" };

    /// <summary>
    /// The player's own key from the request headers (T107): X-AI-Provider (one of <see cref="ByokProviders"/>) and
    /// X-AI-Key. Nothing else is taken from the page: X-AI-BaseUrl and X-AI-Model are not read, so a key goes only to
    /// its company's official address, with the model the tier table picks. Null when there is none.
    /// </summary>
    public static (string Provider, string Key)? ByokFrom(HttpRequest req)
    {
        string provider = AiMissionDirector.NormalizeProvider(req.Headers["X-AI-Provider"].ToString());
        string key = req.Headers["X-AI-Key"].ToString().Trim();
        if (!ByokProviders.Contains(provider) || key.Length == 0 || key.Length > 512) return null;
        return (provider, key);
    }

    private static bool HasByokHeader(HttpRequest req) => ByokFrom(req) != null;

    /// <summary>
    /// The quality tier the page asks for (T102): X-AI-Quality (none | high; T132: the old low reads as high), sent with or without the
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
        Charge charge = Charge.None)
    {
        string safeUser = LocalFileCampaignStore.SanitizeUserId(userId);
        string today = TodayUtcKey();
        // T106: the per-user daily cap now guards only world-situation plans outside a mission request (missions
        // are counted as trial missions); the all-player cap counts missions the server's AI made today.
        int userLimit = GetEnvInt("SERVER_AI_USER_DAILY_LIMIT", 25);
        int globalLimit = GetEnvInt("SERVER_AI_GLOBAL_DAILY_MISSION_LIMIT", 200);
        // T106 review 1: world-situation plans outside a mission, all players together, so the cost does not grow
        // with the number of accounts that still have a trial mission.
        int turnPlanGlobalLimit = GetEnvInt("SERVER_AI_GLOBAL_DAILY_TURNPLAN_LIMIT", 1500);
        // Guests can mint a new id just by clearing storage, so their quota follows the client IP instead.
        string userKey = AuthSessionService.IsGuestUserId(safeUser)
            ? $"ip:{GetClientIp(req)}"
            : $"u:{safeUser}";
        bool account = IsAccount(safeUser);
        bool serverAi = HasServerManagedAi();
        // The trial count is shown to accounts whenever the server's AI is set up, also while they use their own key.
        TrialInfo? trial = serverAi && account ? TrialOf(userKey) : null;

        // 1) Check ephemeral BYOK headers first (user's own key -> never stored, never logged, no server quota!)
        var byok = ByokFrom(req);
        string hdrProvider = byok?.Provider ?? "none";
        string hdrKey = byok?.Key ?? "";
        string? hdrVision = req.Headers["X-AI-Send-Map-Image"].ToString();

        bool hasByokHeader = byok != null;
        string? hdrQuality = HeaderQuality(req);
        // T102: quality "none" calls no AI and uses no quota, whoever would pay
        if (hdrQuality == AiQuality.None || (hdrQuality == null && !hasByokHeader && !serverAi && AiQuality.Of(localSettings) == AiQuality.None)
            || (hdrQuality == null && !hasByokHeader && serverAi && AiQuality.Normalize(Environment.GetEnvironmentVariable("SERVER_AI_QUALITY")) == AiQuality.None))
        {
            var noAi = NoAi(localSettings);
            noAi.AiQuality = AiQuality.None;   // T104: the log lines say the tier, not the saved one
            return new EffectiveAiResolution { Settings = noAi, Mode = "quality_none", AiSource = "builtin_quality_none", Trial = trial, UserDailyLimit = userLimit, GlobalDailyLimit = globalLimit };
        }
        if (hasByokHeader)
        {
            var cloned = CloneSettings(localSettings);
            cloned.AiProvider = hdrProvider;
            cloned.AiApiKey = hdrKey;
            cloned.AiModel = AiMissionDirector.GetDefaultModel(hdrProvider);   // the tier table picks the real models (T107)
            cloned.AiBaseUrl = "";                                              // official address only (T107)
            // The player's own quality tier with their own key (T102); none sent = the saved one (high by default).
            if (hdrQuality != null) cloned.AiQuality = hdrQuality;
            if (!string.IsNullOrWhiteSpace(hdrVision))
                cloned.AiSendMapImage = string.Equals(hdrVision, "true", StringComparison.OrdinalIgnoreCase);

            // The player's own key uses no trial mission and no server cap (T106).
            return new EffectiveAiResolution
            {
                Settings = cloned,
                Mode = "byok_header",
                ByokActive = true,
                AiSource = "byok",
                Trial = trial,
                UserDailyLimit = userLimit,
                GlobalDailyLimit = globalLimit
            };
        }

        // 2) Server-managed default LLM (when SERVER_AI_PROVIDER + SERVER_AI_KEY env vars are configured): trial
        //    missions for accounts (T106)
        if (serverAi)
        {
            var counts = Usage.Get(today, new[] { userKey, GlobalMissionKey, GlobalTurnPlanKey });
            int userUsed = counts[userKey];
            int globalUsed = counts[GlobalMissionKey];
            int turnPlansToday = counts[GlobalTurnPlanKey];
            EffectiveAiResolution Builtin(string mode, string source, string? notice) => new()
            {
                Settings = NoAi(localSettings),
                Mode = mode,
                AiSource = source,
                QuotaExceeded = source is "builtin_daily_limit",
                Trial = trial,
                UserDailyLimit = userLimit,
                UserUsedToday = userUsed,
                GlobalDailyLimit = globalLimit,
                GlobalUsedToday = globalUsed,
                Notice = notice
            };

            if (CampaignServer.IsOnlineCloudMode && !account)
                return Builtin("login_required", "builtin_login_required", "로그인하면 높은 성능 AI로 미션을 만들 수 있습니다.");
            if (trial is { Unknown: true })
                return Builtin("server_quota_fallback", "builtin_unavailable", "체험 횟수를 확인하지 못해 이번에는 낮은 성능 AI로 만듭니다. 체험 횟수는 줄지 않습니다.");
            if (trial != null && trial.Remaining <= 0)
                return Builtin("trial_used", "builtin_trial_used", $"높은 성능 AI 미션 체험 {trial.Total}회를 모두 써서 낮은 성능 AI로 만듭니다. 내 API 키를 연결하면 높은 성능 AI로 만들 수 있습니다.");
            if (globalUsed >= globalLimit)
                return Builtin("server_quota_fallback", "builtin_daily_limit", "오늘 서버의 AI 예산을 다 써서 낮은 성능 AI로 만듭니다. 체험 횟수는 줄지 않습니다.");
            if (charge == Charge.TurnPlan && userUsed >= userLimit)
                return Builtin("server_quota_fallback", "builtin_daily_limit", $"오늘의 서버 AI 전황 분석 한도({userLimit}회)에 도달해 기본 전황을 씁니다.");
            if (charge == Charge.TurnPlan && turnPlansToday >= turnPlanGlobalLimit)
                return Builtin("server_quota_fallback", "builtin_daily_limit", "오늘 서버의 AI 전황 분석 예산을 다 써서 기본 전황을 씁니다.");

            TrialClaim? claim = null;
            if (charge == Charge.Mission)
            {
                int? taken = Trials.TryClaim(userKey, TrialTotal, out bool unavailable);
                if (taken == null)
                {
                    trial = TrialOf(userKey);
                    return unavailable
                        ? Builtin("server_quota_fallback", "builtin_unavailable", "체험 횟수를 확인하지 못해 이번 미션은 낮은 성능 AI로 만듭니다. 체험 횟수는 줄지 않습니다.")
                        : Builtin("trial_used", "builtin_trial_used", $"높은 성능 AI 미션 체험 {TrialTotal}회를 모두 써서 낮은 성능 AI로 만듭니다. 내 API 키를 연결하면 높은 성능 AI로 만들 수 있습니다.");
                }
                claim = new TrialClaim(userKey);
                // Given back if the request ends without saying the AI made the mission (an error on the way).
                req.HttpContext.Response.RegisterForDispose(claim);
                trial = TrialOf(userKey);
            }
            else if (charge == Charge.TurnPlan)
            {
                // T111: the counts after this request's +1, in one step in the database, so many requests at once
                // cannot all pass the check above and go over the caps; one past a cap is turned away.
                var after = Usage.Increment(today, new[] { userKey, GlobalTurnPlanKey });
                userUsed = after[userKey];
                if (userUsed > userLimit)
                    return Builtin("server_quota_fallback", "builtin_daily_limit", $"오늘의 서버 AI 전황 분석 한도({userLimit}회)에 도달해 기본 전황을 씁니다.");
                if (after[GlobalTurnPlanKey] > turnPlanGlobalLimit)
                    return Builtin("server_quota_fallback", "builtin_daily_limit", "오늘 서버의 AI 전황 분석 예산을 다 써서 기본 전황을 씁니다.");
            }

            return new EffectiveAiResolution
            {
                Settings = ServerManagedSettings(localSettings, hdrQuality),
                Mode = "server_managed",
                AiSource = "trial",
                Trial = trial,
                Claim = claim,
                UserDailyLimit = userLimit,
                UserUsedToday = userUsed,
                GlobalDailyLimit = globalLimit,
                GlobalUsedToday = globalUsed
            };
        }

        // 3) Local desktop/self-hosted settings.json fallback (the page's tier over the saved one, T102): no limit
        var local = CloneSettings(localSettings);
        if (hdrQuality != null) local.AiQuality = hdrQuality;
        string localProvider = AiMissionDirector.NormalizeProvider(local.AiProvider);
        bool localReady = localProvider != "none" && (localProvider == "ollama" || !string.IsNullOrWhiteSpace(local.AiApiKey));
        return new EffectiveAiResolution
        {
            Settings = local,
            Mode = "local_settings",
            AiSource = localReady ? "local" : "builtin",
            UserDailyLimit = userLimit,
            GlobalDailyLimit = globalLimit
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
        if (HasByokHeader(req) || !HasServerManagedAi() || HeaderQuality(req) == AiQuality.None) return Resolve(req, localSettings, userId, Charge.None);

        // T106: the server's AI writes previews only for an account with trial missions left (not counted as one);
        // online guests, and accounts that used them all, get the built-in text.
        var asMission = Resolve(req, localSettings, userId, Charge.None);
        if (asMission.Mode != "server_managed") return asMission;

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
