using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using Microsoft.AspNetCore.Http;

namespace ScxTool;

/// <summary>
/// Section 4: who pays for an AI call, and the server's daily limits (T163: three tiers none / low / high).
///   none: no AI call (built-in logic).
///   low:  the light model for every call, no thinkingConfig. When the server's own AI is set up (SERVER_AI_PROVIDER /
///         SERVER_AI_KEY), its key pays: signed-in accounts only, SERVER_AI_USER_DAILY_MISSIONS (10) missions a day per
///         account (a Korean-time day), and SERVER_AI_DAILY_BUDGET_KRW for every call of the day, all accounts together.
///         Also with the player's own key connected: low uses the server's share. Without the server's AI, the player's
///         own key (headers) or this PC's settings.json key, with the light model.
///   high: the tier table as before (heavy model for the mission), only with the player's own key: the request headers
///         X-AI-Provider / X-AI-Key (never stored, never logged, no server limit), or locally the settings.json key.
///         Online without a key, high reads as low.
/// The server's key never goes out with the heavy model or thinking, whatever the page sends (AiMissionDirector checks
/// every call with <see cref="ServerCallRoute"/> and <see cref="SpendServerCall"/>).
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

    /// <summary>Missions the server's AI may make for one account a day (T163): SERVER_AI_USER_DAILY_MISSIONS, default 10.</summary>
    public static int DailyMissions => GetEnvInt("SERVER_AI_USER_DAILY_MISSIONS", 10);

    /// <summary>World-situation plans the server's AI may write for one account a day (T163): SERVER_AI_USER_DAILY_TURNPLANS, default 30.</summary>
    public static int DailyTurnPlans => GetEnvInt("SERVER_AI_USER_DAILY_TURNPLANS", 30);

    /// <summary>What a request may spend of the server's AI.</summary>
    public enum Charge
    {
        /// <summary>Nothing: a question such as /api/state (says what the next mission would be made with).</summary>
        None,
        /// <summary>One mission (start-campaign, switch-race, generate-next-mission, a tournament match): one of the day's missions when the AI makes it.</summary>
        Mission,
        /// <summary>A world-situation plan outside a mission request: counted against the account's daily plans.</summary>
        TurnPlan,
        /// <summary>A region preview: counted by <see cref="ResolvePreview"/>.</summary>
        Preview
    }

    /// <summary>
    /// The server's AI as the page sees it (T163, /api/state ai.serverAi and each mission answer's serverAi).
    /// Available: the server's AI is set up and the caller is a signed-in account. UsedToday/Remaining: the day's
    /// missions (a Korean-time day). BudgetExhausted: the server's money for the day is spent. Unknown: the counts
    /// could not be read (then no server AI).
    /// </summary>
    public sealed record ServerAiInfo(bool Available, int DailyLimit, int UsedToday, int Remaining, bool BudgetExhausted, bool Unknown);

    /// <summary>No server AI for this caller: not set up, or not a signed-in account.</summary>
    private static ServerAiInfo Off => new(false, DailyMissions, 0, 0, false, false);

    public sealed class EffectiveAiResolution
    {
        public CampaignServer.ServerSettings Settings { get; set; } = new();
        public string Mode { get; set; } = "local_settings"; // "byok_header" | "server_managed" | "server_quota_fallback" | "local_settings" | "quality_none" | "login_required"
        public bool ByokActive { get; set; }
        public bool QuotaExceeded { get; set; }
        public string? Notice { get; set; }

        /// <summary>
        /// Who makes the mission (T163): "server" (the server's AI, low), "byok" (the player's own key), "local" (this
        /// PC's settings.json), or no AI: "builtin" (none set up), "builtin_quality_none", "builtin_login_required",
        /// "builtin_daily_limit" (the account's missions for the day), "builtin_budget" (the server's money for the
        /// day), "builtin_unavailable" (the counts could not be read), "builtin_ai_failed" (the AI was asked but its
        /// script was not used), "builtin_byok_…" (the player's key refused, T107). On a question, what the next
        /// mission would be made with.
        /// </summary>
        public string AiSource { get; set; } = "builtin";

        /// <summary>The server's AI for this account (T163); Available false when it is not set up or the caller is no account.</summary>
        public ServerAiInfo ServerAi { get; set; } = Off;

        /// <summary>Why the player's own key made no mission (T107): invalid_key | quota | model_missing | network | error; else null.</summary>
        public string? AiSourceReason { get; set; }

        internal DailyClaim? Claim { get; set; }

        private bool KeepOnCommit { get; set; }

        /// <summary>
        /// The mission is saved: one of the day's missions taken for it is kept now. Without this call the request
        /// gives it back when it ends.
        /// </summary>
        public void CommitMission()
        {
            if (Claim == null || Claim.Settled || !KeepOnCommit) return;
            Claim.Settle(true);
            ServerAi = Claim.InfoIfKept;   // T181: from the claim's own counts, no second read
        }

        public void FinishMission(bool aiMadeMission, string? errorKind = null)
        {
            // Given back now when the AI did not make it; kept only by CommitMission once the mission is saved, so an
            // error after the script (map build, saving) does not cost the player one of the day's missions.
            if (Claim != null && !Claim.Settled)
            {
                if (aiMadeMission) KeepOnCommit = true;
                else
                {
                    Claim.Settle(false);
                    ServerAi = InfoOf(Claim.UserKey);
                }
            }
            // T107: the player's own key refused (wrong, out of credit, no such model): the page says which.
            if (!aiMadeMission && AiSource == "byok") AiSourceReason = string.IsNullOrEmpty(errorKind) ? AiProviderException.Other : errorKind;
            if (!aiMadeMission && AiSource == "byok" && errorKind is AiProviderException.InvalidKey or AiProviderException.Quota or AiProviderException.ModelNotFound)
                AiSource = "builtin_byok_" + errorKind;
            else if (!aiMadeMission && AiSource == "server" && errorKind == AiProviderException.ServerBudget)
            {
                AiSource = "builtin_budget";
                QuotaExceeded = true;
                Notice = BudgetNotice;
            }
            else if (!aiMadeMission && AiSource == "server" && errorKind == AiProviderException.ServerUnavailable)
            {
                AiSource = "builtin_unavailable";
                Notice = UnavailableNotice;
            }
            else if (!aiMadeMission && AiSource is "server" or "byok" or "local") AiSource = "builtin_ai_failed";
        }
    }

    private const string BudgetNotice = "오늘 서버가 AI에 쓸 수 있는 금액을 다 써서 이번 미션은 AI 없이 만듭니다. 한국 시간 0시에 다시 열립니다.";
    private const string UnavailableNotice = "AI 사용 횟수를 확인하지 못해 이번 미션은 AI 없이 만듭니다. 횟수는 줄지 않습니다.";
    private static string DailyLimitNotice(int limit) =>
        $"오늘 AI로 만들 수 있는 미션 {limit}개를 모두 써서 이번 미션은 AI 없이 만듭니다. 한국 시간 0시에 다시 채워집니다. 내 API 키를 연결하고 AI 높음을 고르면 횟수 제한 없이 만들 수 있습니다.";

    /// <summary>
    /// One of the day's missions, taken before the AI is asked (T163), so requests at once never make more than the
    /// limit. Kept when the AI makes the mission, given back otherwise, also when the request fails on the way (it is
    /// registered for disposal with the response). ai_usage has only "add one", so giving back adds one to a second
    /// key: used = taken - given back.
    /// </summary>
    internal sealed class DailyClaim : IDisposable
    {
        public string UserKey { get; }
        public bool Settled { get; private set; }

        /// <summary>
        /// T181: the account's missions as the claim found them (taken after its +1, given back as read before it), so
        /// the answer after a kept mission needs no second read. It may count a give-back that came meanwhile as
        /// still used: the page's number, never the limit (the limit is decided by the claim itself).
        /// </summary>
        public ServerAiInfo InfoIfKept { get; }

        public DailyClaim(string userKey, ServerAiInfo infoIfKept) { UserKey = userKey; InfoIfKept = infoIfKept; }

        public void Settle(bool keep)
        {
            if (Settled) return;
            Settled = true;
            if (keep)
            {
                Console.WriteLine($"[서버 AI] {ShortKey(UserKey)} 오늘 AI 미션 {InfoIfKept.UsedToday}/{DailyMissions}개");
            }
            else
            {
                GiveBack(UserKey);
                Console.WriteLine($"[서버 AI] {ShortKey(UserKey)} AI가 미션을 만들지 못해 오늘 횟수 1개를 돌려줌");
            }
        }

        public void Dispose() => Settle(false);
    }

    private static string MissionKey(string userKey) => "mission:" + userKey;
    private static string MissionBackKey(string userKey) => "mission_back:" + userKey;
    private static string TurnPlanKey(string userKey) => "turnplan:" + userKey;

    private static void GiveBack(string userKey) => Usage.TryIncrement(TodayKey(), new[] { MissionBackKey(userKey) });

    /// <summary>
    /// Takes one of the account's missions for today, or says why not. The given-back count must be read BEFORE the +1
    /// (T181: the caller passes the one its <see cref="ReadInfo"/> read, which comes before): every give-back it sees
    /// belongs to an earlier claim, so taken - given back can only overstate the missions in use, and no number of
    /// requests at once gets past the limit. A claim over the limit is given back at once. Taken is the count after the +1.
    /// </summary>
    private static (string? Why, int Taken) TryClaimMission(string userKey, int backReadBefore)
    {
        var taken = Usage.TryIncrement(TodayKey(), new[] { MissionKey(userKey) });
        if (taken == null) return ("unavailable", 0);
        if (taken[MissionKey(userKey)] - backReadBefore > DailyMissions)
        {
            GiveBack(userKey);
            return ("limit", taken[MissionKey(userKey)]);
        }
        return (null, taken[MissionKey(userKey)]);
    }

    /// <summary>The account's missions today and whether the server's money for the day is spent; Unknown when unreadable.</summary>
    internal static ServerAiInfo InfoOf(string userKey) => ReadInfo(userKey).Info;

    /// <summary>InfoOf with the given-back count it read (T181: a mission claim uses that count; -1 when unreadable).</summary>
    private static (ServerAiInfo Info, int Back) ReadInfo(string userKey)
    {
        int limit = DailyMissions;
        var keys = new List<string> { MissionKey(userKey), MissionBackKey(userKey) };
        keys.AddRange(ServerAiBudget.Keys);
        var counts = Usage.TryGet(TodayKey(), keys);
        if (counts == null) return (new ServerAiInfo(true, limit, 0, 0, false, Unknown: true), -1);
        RememberBudget(TodayKey(), counts);
        int used = Math.Clamp(counts[MissionKey(userKey)] - counts[MissionBackKey(userKey)], 0, limit);
        bool spent = ServerAiBudget.Exhausted(counts);
        return (new ServerAiInfo(true, limit, used, limit - used, spent, Unknown: false), counts[MissionBackKey(userKey)]);
    }

    /// <summary>A usage key short enough for the log: "u:" and the first 8 characters of the id.</summary>
    internal static string ShortKey(string key)
    {
        int colon = key.IndexOf(':');
        string kind = colon >= 0 ? key[..(colon + 1)] : "";
        string id = colon >= 0 ? key[(colon + 1)..] : key;
        return kind + (id.Length > 8 ? id[..8] + "…" : id);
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

    /// <summary>The day the counts belong to (T163): the date in Korea (UTC+9), so a new day starts at 0:00 Korean time.</summary>
    internal static string DayKeyOf(DateTime utc) => utc.ToUniversalTime().AddHours(9).ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);

    internal static string TodayKey() => DayKeyOf(DateTime.UtcNow);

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

    /// <summary>
    /// Whether a call goes out on the server's own AI (T163): its provider with its key (Ollama: its address). Checked
    /// for every call, whatever the settings say, so the server's key always gets the light model and the budget.
    /// </summary>
    public static bool IsServerPaid(string provider, string apiKey, string? baseUrl)
    {
        if (!HasServerManagedAi()) return false;
        string srvProvider = AiMissionDirector.NormalizeProvider(Environment.GetEnvironmentVariable("SERVER_AI_PROVIDER"));
        if (AiMissionDirector.NormalizeProvider(provider) != srvProvider) return false;
        string srvKey = (Environment.GetEnvironmentVariable("SERVER_AI_KEY") ?? "").Trim();
        if ((apiKey ?? "").Trim() != srvKey) return false;
        if (srvProvider != "ollama") return true;
        return (baseUrl ?? "").Trim() == (Environment.GetEnvironmentVariable("SERVER_AI_BASE_URL") ?? "").Trim();
    }

    /// <summary>The model and thinking a call on the server's key goes out with (T163): always the low tier's, the light model without thinking.</summary>
    public static AiQuality.Route ServerCallRoute(string provider, string model) =>
        AiQuality.For(new CampaignServer.ServerSettings { AiProvider = provider, AiModel = model, AiQuality = AiQuality.Low }, AiQuality.Use.Mission);

    /// <summary>
    /// Counts one call on the server's key into the day's spending before it goes out (T163), retries included, and
    /// throws when the day's budget would be passed (<see cref="AiProviderException.ServerBudget"/>) or the counts
    /// cannot be read or written (<see cref="AiProviderException.ServerUnavailable"/>): then the AI is not called.
    /// </summary>
    public static void SpendServerCall(string purpose)
    {
        string kind = ServerAiBudget.KindOf(purpose);
        string today = TodayKey();
        // T181: the read and this call's +1 go out at once (one round trip, not two). The decision is made on the count
        // after the +1, as before: calls of the same kind at once each see the others' +1; another kind's at the same
        // moment may pass by one call's price at most. A call turned away keeps its +1 (counted, never called), so the
        // day's spending can only be overstated. Resolve has already turned the AI away once the day's money is spent.
        // Before either, the counts this server saw last (never more than the real ones, see KnownBudgetCounts) turn a
        // call away uncounted when even they say it would not fit, as the old read-first check did. Without them (the
        // server's first call of the day), the read comes first, as before.
        Dictionary<string, int>? counts;
        Dictionary<string, int>? after;
        var known = KnownBudget(today);
        if (known != null)
        {
            if (ServerAiBudget.SpentKrw(known) + ServerAiBudget.PriceKrw(kind) > ServerAiBudget.BudgetKrw)
                throw new AiProviderException(AiProviderException.ServerBudget, 0, "서버 AI 하루 예산을 다 써서 부르지 않음");
            var readTask = System.Threading.Tasks.Task.Run(() => Usage.TryGet(today, ServerAiBudget.Keys));
            after = Usage.TryIncrement(today, new[] { ServerAiBudget.Key(kind) });
            counts = readTask.GetAwaiter().GetResult();
            if (counts == null) throw new AiProviderException(AiProviderException.ServerUnavailable, 0, "서버 AI 사용량을 읽지 못해 부르지 않음");
        }
        else
        {
            counts = Usage.TryGet(today, ServerAiBudget.Keys);
            if (counts == null) throw new AiProviderException(AiProviderException.ServerUnavailable, 0, "서버 AI 사용량을 읽지 못해 부르지 않음");
            RememberBudget(today, counts);
            if (ServerAiBudget.SpentKrw(counts) + ServerAiBudget.PriceKrw(kind) > ServerAiBudget.BudgetKrw)
                throw new AiProviderException(AiProviderException.ServerBudget, 0, "서버 AI 하루 예산을 다 써서 부르지 않음");
            after = Usage.TryIncrement(today, new[] { ServerAiBudget.Key(kind) });
        }
        if (after == null) throw new AiProviderException(AiProviderException.ServerUnavailable, 0, "서버 AI 사용량을 기록하지 못해 부르지 않음");
        counts[ServerAiBudget.Key(kind)] = Math.Max(counts[ServerAiBudget.Key(kind)], after[ServerAiBudget.Key(kind)]);
        RememberBudget(today, counts);
        if (ServerAiBudget.SpentKrw(counts) > ServerAiBudget.BudgetKrw)
            throw new AiProviderException(AiProviderException.ServerBudget, 0, "서버 AI 하루 예산을 다 써서 부르지 않음");
    }

    /// <summary>
    /// T181: the day's budget counts this server read or wrote last. Counts only grow in a day, so these are never more
    /// than the real ones (another server's spending since makes them lower, which only lets a call reach the real check).
    /// </summary>
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, int> KnownBudgetCounts = new(StringComparer.Ordinal);

    private static void RememberBudget(string day, IReadOnlyDictionary<string, int> counts)
    {
        foreach (string k in ServerAiBudget.Keys)
            if (counts.TryGetValue(k, out int v))
                KnownBudgetCounts[$"{day}|{k}"] = v;
    }

    private static Dictionary<string, int>? KnownBudget(string day)
    {
        var d = new Dictionary<string, int>(StringComparer.Ordinal);
        foreach (string k in ServerAiBudget.Keys)
        {
            if (!KnownBudgetCounts.TryGetValue($"{day}|{k}", out int v)) return null;
            d[k] = v;
        }
        return d;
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

    /// <summary>The quality tier the page asks for (X-AI-Quality: none | low | high). Null when the header is missing or empty.</summary>
    private static string? HeaderQuality(HttpRequest req)
    {
        string raw = req.Headers["X-AI-Quality"].ToString().Trim();
        return raw.Length == 0 ? null : AiQuality.Normalize(raw);
    }

    /// <summary>Settings that call no AI.</summary>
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

    private static bool LocalReady(CampaignServer.ServerSettings s)
    {
        string p = AiMissionDirector.NormalizeProvider(s.AiProvider);
        return p != "none" && (p == "ollama" || !string.IsNullOrWhiteSpace(s.AiApiKey));
    }

    public static EffectiveAiResolution Resolve(
        HttpRequest req,
        CampaignServer.ServerSettings localSettings,
        string userId,
        Charge charge = Charge.None)
    {
        string safeUser = LocalFileCampaignStore.SanitizeUserId(userId);
        string userKey = $"u:{safeUser}";
        bool account = IsAccount(safeUser);
        bool online = CampaignServer.IsOnlineCloudMode;
        bool serverAi = HasServerManagedAi();
        // Read for accounts whenever the server's AI is set up, also while they use their own key.
        var (info, backRead) = serverAi && account ? ReadInfo(userKey) : (Off, -1);

        var byok = ByokFrom(req);
        string? hdrVision = req.Headers["X-AI-Send-Map-Image"].ToString();
        // The page's tier, else the saved one (low by default).
        string tier = HeaderQuality(req) ?? AiQuality.Of(localSettings);

        if (tier == AiQuality.None)
        {
            var noAi = NoAi(localSettings);
            noAi.AiQuality = AiQuality.None;   // T104: the log lines say the tier, not the saved one
            return new EffectiveAiResolution { Settings = noAi, Mode = "quality_none", AiSource = "builtin_quality_none", ServerAi = info };
        }

        EffectiveAiResolution Byok(string asTier)
        {
            var cloned = CloneSettings(localSettings);
            cloned.AiProvider = byok!.Value.Provider;
            cloned.AiApiKey = byok.Value.Key;
            cloned.AiModel = AiMissionDirector.GetDefaultModel(byok.Value.Provider);   // the tier table picks the real models (T107)
            cloned.AiBaseUrl = "";                                                      // official address only (T107)
            cloned.AiQuality = asTier;
            if (!string.IsNullOrWhiteSpace(hdrVision))
                cloned.AiSendMapImage = string.Equals(hdrVision, "true", StringComparison.OrdinalIgnoreCase);
            return new EffectiveAiResolution { Settings = cloned, Mode = "byok_header", ByokActive = true, AiSource = "byok", ServerAi = info };
        }

        EffectiveAiResolution Local(string asTier)
        {
            var local = CloneSettings(localSettings);
            local.AiQuality = asTier;
            return new EffectiveAiResolution { Settings = local, Mode = "local_settings", AiSource = LocalReady(local) ? "local" : "builtin", ServerAi = info };
        }

        // high: only with the player's own key (the headers, or this PC's settings.json locally); no server limit.
        if (tier == AiQuality.High && byok != null) return Byok(AiQuality.High);
        if (tier == AiQuality.High && !online && LocalReady(localSettings)) return Local(AiQuality.High);

        // low (or high without a key): the server's AI when it is set up.
        if (serverAi)
        {
            EffectiveAiResolution Builtin(string mode, string source, string? notice) => new()
            {
                Settings = NoAi(localSettings),
                Mode = mode,
                AiSource = source,
                QuotaExceeded = source is "builtin_daily_limit" or "builtin_budget",
                ServerAi = info,
                Notice = notice
            };

            if (!account)
                return Builtin("login_required", "builtin_login_required", "로그인하면 서버가 제공하는 AI(낮음)로 미션을 만들 수 있습니다.");
            if (info.Unknown)
                return Builtin("server_quota_fallback", "builtin_unavailable", UnavailableNotice);
            if (info.BudgetExhausted)
                return Builtin("server_quota_fallback", "builtin_budget", BudgetNotice);
            if (charge is Charge.None or Charge.Mission && info.Remaining <= 0)
                return Builtin("server_quota_fallback", "builtin_daily_limit", DailyLimitNotice(info.DailyLimit));

            DailyClaim? claim = null;
            if (charge == Charge.Mission)
            {
                var (why, taken) = TryClaimMission(userKey, backRead);
                if (why != null)
                {
                    info = InfoOf(userKey);
                    return why == "limit"
                        ? Builtin("server_quota_fallback", "builtin_daily_limit", DailyLimitNotice(DailyMissions))
                        : Builtin("server_quota_fallback", "builtin_unavailable", UnavailableNotice);
                }
                // T181: the counts after the claim from its own numbers (no second read); BudgetExhausted as read above
                int usedNow = Math.Clamp(taken - backRead, 0, info.DailyLimit);
                info = info with { UsedToday = usedNow, Remaining = info.DailyLimit - usedNow };
                claim = new DailyClaim(userKey, info);
                // Given back if the request ends without saying the AI made the mission (an error on the way).
                req.HttpContext.Response.RegisterForDispose(claim);
            }
            else if (charge == Charge.TurnPlan)
            {
                // The count after this request's +1, in one step in the database, so many requests at once cannot all
                // pass; one past the limit is turned away (T111).
                var after = Usage.TryIncrement(TodayKey(), new[] { TurnPlanKey(userKey) });
                if (after == null) return Builtin("server_quota_fallback", "builtin_unavailable", UnavailableNotice);
                if (after[TurnPlanKey(userKey)] > DailyTurnPlans)
                    return Builtin("server_quota_fallback", "builtin_daily_limit", $"오늘의 서버 AI 전황 분석 한도({DailyTurnPlans}회)에 도달해 기본 전황을 씁니다.");
            }

            return new EffectiveAiResolution
            {
                Settings = ServerManagedSettings(localSettings),
                Mode = "server_managed",
                AiSource = "server",
                ServerAi = info,
                Claim = claim
            };
        }

        // No server AI (this PC, or a server without its own key): the player's own key, else settings.json, at the tier asked.
        if (byok != null) return Byok(AiQuality.Low);
        return Local(online ? AiQuality.Low : tier);
    }

    /// <summary>The server's own AI: always the low tier (T163), whatever the page asks.</summary>
    private static CampaignServer.ServerSettings ServerManagedSettings(CampaignServer.ServerSettings localSettings)
    {
        string srvProvider = AiMissionDirector.NormalizeProvider(Environment.GetEnvironmentVariable("SERVER_AI_PROVIDER"));
        string srvModel = (Environment.GetEnvironmentVariable("SERVER_AI_MODEL") ?? "").Trim();
        var srvSettings = CloneSettings(localSettings);
        srvSettings.AiProvider = srvProvider;
        srvSettings.AiModel = string.IsNullOrWhiteSpace(srvModel) ? AiMissionDirector.GetDefaultModel(srvProvider) : srvModel;
        srvSettings.AiApiKey = (Environment.GetEnvironmentVariable("SERVER_AI_KEY") ?? "").Trim();
        srvSettings.AiBaseUrl = (Environment.GetEnvironmentVariable("SERVER_AI_BASE_URL") ?? "").Trim();
        srvSettings.AiQuality = AiQuality.Low;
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
    /// AI settings for one region preview. When the server's own AI pays (the player's own key and local settings are
    /// not limited), previews have their own limits, apart from the day's missions (T163): SERVER_AI_PREVIEW_USER_DAILY_LIMIT
    /// (60) a day and SERVER_AI_PREVIEW_PER_MINUTE (10) a minute per account, and the server's daily budget for every call.
    /// Over a limit the preview falls back to the built-in template (Settings.AiProvider = "none").
    /// Allowed previews are counted here, before the AI is called.
    /// </summary>
    public static EffectiveAiResolution ResolvePreview(HttpRequest req, CampaignServer.ServerSettings localSettings, string userId)
    {
        var res = Resolve(req, localSettings, userId, Charge.Preview);
        if (res.Mode != "server_managed") return res;

        string who = $"u:{LocalFileCampaignStore.SanitizeUserId(userId)}";   // server_managed: always an account
        string userKey = "preview:" + who;
        int userLimit = GetEnvInt("SERVER_AI_PREVIEW_USER_DAILY_LIMIT", 60);
        int perMinute = GetEnvInt("SERVER_AI_PREVIEW_PER_MINUTE", 10);
        string today = TodayKey();

        string? blocked = null;
        if (CountPreviewInLastMinute(who, DateTime.UtcNow.Ticks) > perMinute) blocked = $"미리보기 요청이 너무 잦아 잠시 기본 문구로 보여 드립니다 (1분에 {perMinute}회).";

        string limitNote = $"오늘의 AI 미리보기 한도({userLimit}회)를 다 써서 기본 문구로 보여 드립니다.";
        if (blocked == null)
        {
            var used = Usage.TryGet(today, new[] { userKey });
            if (used == null) blocked = "AI 사용 횟수를 확인하지 못해 기본 문구로 보여 드립니다.";
            else if (used[userKey] >= userLimit) blocked = limitNote;
        }
        if (blocked == null)
        {
            var after = Usage.TryIncrement(today, new[] { userKey });
            if (after == null) blocked = "AI 사용 횟수를 확인하지 못해 기본 문구로 보여 드립니다.";
            else if (after[userKey] > userLimit) blocked = limitNote;
        }

        if (blocked != null)
            return new EffectiveAiResolution { Settings = NoAi(localSettings), Mode = "server_quota_fallback", QuotaExceeded = true, Notice = blocked, ServerAi = res.ServerAi };
        return res;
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
        // The tier that answers when the page sends none: the saved one locally, low for the server's AI (T163)
        string quality = localReady ? AiQuality.Of(localSettings) : AiQuality.Low;
        return (available, provider, vision, quality);
    }

    /// <summary>Copy of settings safe to send to a browser: the API key is never included.</summary>
    public static CampaignServer.ServerSettings RedactForClient(CampaignServer.ServerSettings s)
    {
        var c = CloneSettings(s);
        c.AiApiKey = "";
        c.AiQuality = AiQuality.Of(s);   // T102: the tier in force (an old file without it is low, T163)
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
