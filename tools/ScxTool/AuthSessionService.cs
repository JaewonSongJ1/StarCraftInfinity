using System;
using System.Collections.Concurrent;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;

namespace ScxTool;

/// <summary>
/// Section 5: Verifies user identity from Bearer JWT (Supabase Auth Google OAuth)
/// or local development test tokens (when Supabase env vars are not configured).
/// Zero external NuGet dependencies — uses standard HttpClient with short-lived token cache.
/// </summary>
public static class AuthSessionService
{
    public sealed class AuthUser
    {
        public bool Authenticated { get; set; }
        public string UserId { get; set; } = LocalFileCampaignStore.DefaultLocalUserId;
        public string DisplayName { get; set; } = "게스트";
        public string Email { get; set; } = "";
        public string AvatarUrl { get; set; } = "";
        public string Provider { get; set; } = "local"; // "google" | "dev" | "local"
    }

    /// <summary>A token Supabase accepted: trusted without asking until ExpiresUtc; during an outage until GraceUntilUtc
    /// (null: no grace, the token's expiry is unknown). CheckedUtc orders eviction (T116).</summary>
    private sealed record CachedToken(AuthUser User, DateTime ExpiresUtc, DateTime? GraceUntilUtc, DateTime CheckedUtc);

    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(8) };
    private static readonly ConcurrentDictionary<string, CachedToken> TokenCache = new(StringComparer.Ordinal);
    private static readonly ConcurrentDictionary<string, AuthUser> DevSessions = new(StringComparer.Ordinal);
    private static readonly ConcurrentDictionary<string, byte> RevokedDevTokens = new(StringComparer.Ordinal);

    public static string SupabaseUrl => (Environment.GetEnvironmentVariable("SUPABASE_URL") ?? "").Trim().TrimEnd('/');
    public static string SupabaseAnonKey =>
        (Environment.GetEnvironmentVariable("SUPABASE_PUBLISHABLE_KEY")
         ?? Environment.GetEnvironmentVariable("SUPABASE_ANON_KEY")
         ?? "").Trim();
    public static string SupabaseServiceRoleKey =>
        (Environment.GetEnvironmentVariable("SUPABASE_SECRET_KEY")
         ?? Environment.GetEnvironmentVariable("SUPABASE_SERVICE_ROLE_KEY")
         ?? "").Trim();

    public static bool IsSupabaseAuthEnabled =>
        !string.IsNullOrWhiteSpace(SupabaseUrl) && !string.IsNullOrWhiteSpace(SupabaseAnonKey);

    public static bool IsSupabaseStoreEnabled =>
        !string.IsNullOrWhiteSpace(SupabaseUrl) && !string.IsNullOrWhiteSpace(SupabaseServiceRoleKey);

    public static bool IsDevAuthEnabled => !IsSupabaseAuthEnabled;

    public static (string Token, AuthUser User) CreateDevSession(string? displayName, string? email = null)
    {
        string cleanName = string.IsNullOrWhiteSpace(displayName) ? "Commander" : displayName.Trim();
        if (cleanName.Length > 32) cleanName = cleanName[..32];

        // Deterministic userId per nickname so logging back in with the same test name restores the same cloud save!
        string seed = cleanName.ToLowerInvariant();
        string hash8 = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("sc_inf_dev:" + seed)))[..12].ToLowerInvariant();
        string uid = $"dev_{hash8}";
        string token = $"devtok_{hash8}_{Guid.NewGuid():N}";

        var user = new AuthUser
        {
            Authenticated = true,
            UserId = uid,
            DisplayName = cleanName,
            Email = string.IsNullOrWhiteSpace(email) ? $"{uid}@local.test" : email.Trim(),
            AvatarUrl = "",
            Provider = "dev"
        };
        DevSessions[token] = user;
        return (token, user);
    }

    public static void RevokeDevToken(string? token)
    {
        if (string.IsNullOrWhiteSpace(token)) return;
        string clean = token.Trim();
        DevSessions.TryRemove(clean, out _);
        RevokedDevTokens[clean] = 1;
    }

    public const string GuestUserPrefix = "guest-";

    public static bool IsGuestUserId(string? userId) =>
        !string.IsNullOrEmpty(userId) && userId.StartsWith(GuestUserPrefix, StringComparison.Ordinal);

    private static bool IsValidGuestId(string id)
    {
        if (id.Length != 32) return false;
        foreach (char c in id)
            if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
        return true;
    }

    /// <summary>HttpContext.Items key: the login could not be checked (Supabase not reached) on this request (T114).</summary>
    public const string AuthUnavailableItem = "sci.authUnavailable";

    /// <summary>True when this request carried a login token that could not be checked: Supabase did not answer,
    /// answered 5xx or 429, or took too long (T114). Such a request is not a guest: the API answers 503.</summary>
    public static bool IsAuthUnavailable(HttpRequest req) => req.HttpContext.Items.ContainsKey(AuthUnavailableItem);

    private const string ResolvedUserItem = "sci.authUser";

    /// <summary>The request's user, worked out once per request (T114: an outage then costs one Supabase call, not two).</summary>
    public static AuthUser ResolveRequestUser(HttpRequest req)
    {
        if (req.HttpContext.Items.TryGetValue(ResolvedUserItem, out var known) && known is AuthUser k) return k;
        var user = ResolveRequestUserUncached(req);
        req.HttpContext.Items[ResolvedUserItem] = user;
        return user;
    }

    private static AuthUser ResolveRequestUserUncached(HttpRequest req)
    {
        string? authHeader = req.Headers.Authorization.ToString();
        if (!string.IsNullOrWhiteSpace(authHeader) && authHeader.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
        {
            string token = authHeader["Bearer ".Length..].Trim();
            if (!string.IsNullOrEmpty(token))
            {
                var verified = VerifyBearerToken(token, out bool unavailable);
                if (verified != null) return verified;
                if (unavailable) req.HttpContext.Items[AuthUnavailableItem] = true;
            }
        }

        bool online = CampaignServer.IsOnlineCloudMode;

        // X-User-Id is an unverified test-harness header: honoured only in local mode.
        // Online it would let anyone impersonate any account, so it is ignored there.
        if (!online)
        {
            string? xuid = req.Headers["X-User-Id"].ToString();
            if (!string.IsNullOrWhiteSpace(xuid))
            {
                string safe = LocalFileCampaignStore.SanitizeUserId(xuid);
                return new AuthUser
                {
                    Authenticated = safe != LocalFileCampaignStore.DefaultLocalUserId,
                    UserId = safe,
                    DisplayName = safe,
                    Provider = "header"
                };
            }
        }
        else
        {
            // Online guests: each browser sends its own random id, so guests never share one save.
            string gid = req.Headers["X-Guest-Id"].ToString().Trim().ToLowerInvariant();
            if (IsValidGuestId(gid))
            {
                return new AuthUser
                {
                    Authenticated = false,
                    UserId = GuestUserPrefix + gid,
                    DisplayName = "게스트",
                    Provider = "guest"
                };
            }
            // No usable identity online: a throwaway id so nothing lands in the shared "local" save.
            return new AuthUser
            {
                Authenticated = false,
                UserId = GuestUserPrefix + "anon-" + Guid.NewGuid().ToString("N"),
                DisplayName = "게스트",
                Provider = "guest"
            };
        }

        return new AuthUser
        {
            Authenticated = false,
            UserId = LocalFileCampaignStore.DefaultLocalUserId,
            DisplayName = "게스트",
            Provider = "local"
        };
    }

    public static AuthUser? VerifyBearerToken(string token) => VerifyBearerToken(token, out _);

    /// <summary>
    /// The account a token belongs to, or null. unavailable says why null (T114): true when Supabase could not
    /// be asked or did not decide (no answer, 5xx, 429, time-out): then the player is not logged out, only told
    /// to try again. False when the token is refused (4xx, or an answer without a user).
    /// During an outage a token checked in the last 35 minutes still counts as its account, never past its exp (T116).
    /// </summary>
    public static AuthUser? VerifyBearerToken(string token, out bool unavailable)
    {
        unavailable = false;
        // 1) Local dev session token (only when Supabase Auth is not configured)
        if (IsDevAuthEnabled && token.StartsWith("devtok_", StringComparison.Ordinal))
        {
            if (RevokedDevTokens.ContainsKey(token))
                return null;
            if (DevSessions.TryGetValue(token, out var devUser))
                return devUser;
            // Reconstruct deterministic dev user across server restarts if token prefix matches
            var parts = token.Split('_');
            if (parts.Length >= 3 && parts[1].Length >= 8)
            {
                string uid = LocalFileCampaignStore.SanitizeUserId($"dev_{parts[1]}");
                return new AuthUser
                {
                    Authenticated = true,
                    UserId = uid,
                    DisplayName = uid,
                    Email = $"{uid}@local.test",
                    Provider = "dev"
                };
            }
            return null;
        }

        // 2) Real Supabase Auth JWT verification via GET /auth/v1/user (cached 5 minutes)
        if (!IsSupabaseAuthEnabled) return null;

        string cacheKey = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));
        if (TokenCache.TryGetValue(cacheKey, out var cached) && cached.ExpiresUtc > DateTime.UtcNow)
            return cached.User;
        // A token Supabase accepted shortly before stays its account through a short outage.
        // T116: never past the token's own expiry (exp), and not at all when that is unknown.
        AuthUser? grace = cached is { GraceUntilUtc: { } until } && until > DateTime.UtcNow ? cached.User : null;

        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, $"{SupabaseUrl}/auth/v1/user");
            req.Headers.Add("apikey", SupabaseAnonKey);
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

            using var res = Http.Send(req);
            int status = (int)res.StatusCode;
            if (status >= 500 || status == 429)
            {
                if (grace != null) return grace;
                unavailable = true;
                LogUnavailable();
                return null;
            }
            if (!res.IsSuccessStatusCode)
            {
                TokenCache.TryRemove(cacheKey, out _);   // refused: no grace for it any more
                return null;
            }

            string json = res.Content.ReadAsStringAsync().GetAwaiter().GetResult();
            var obj = JsonNode.Parse(json)?.AsObject();
            string? id = obj?["id"]?.GetValue<string>();
            if (string.IsNullOrWhiteSpace(id)) return null;

            var meta = obj?["user_metadata"]?.AsObject();
            string email = obj?["email"]?.GetValue<string>() ?? "";
            string name = meta?["full_name"]?.GetValue<string>()
                ?? meta?["name"]?.GetValue<string>()
                ?? (email.Contains('@') ? email.Split('@')[0] : "Commander");
            string avatar = meta?["avatar_url"]?.GetValue<string>()
                ?? meta?["picture"]?.GetValue<string>()
                ?? "";

            var user = new AuthUser
            {
                Authenticated = true,
                UserId = LocalFileCampaignStore.SanitizeUserId(id),
                DisplayName = name,
                Email = email,
                AvatarUrl = avatar,
                Provider = "google"
            };
            // T116: neither the cache nor the outage grace outlives the token's exp.
            DateTime now = DateTime.UtcNow;
            DateTime? exp = JwtExpiryUtc(token);
            DateTime cacheUntil = now.AddSeconds(TokenCacheSeconds);
            if (exp != null && exp.Value < cacheUntil) cacheUntil = exp.Value;
            DateTime? graceUntil = exp == null ? null : (exp.Value < now + OutageGraceTotal ? exp.Value : now + OutageGraceTotal);
            TokenCache[cacheKey] = new CachedToken(user, cacheUntil, graceUntil, now);
            SweepTokenCache(now);
            return user;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or OperationCanceledException or System.Net.Sockets.SocketException or IOException)
        {
            if (grace != null) return grace;
            unavailable = true;
            LogUnavailable();
            return null;
        }
        catch
        {
            return null;   // an answer that is not a user: refused
        }
    }

    /// <summary>How long after its last check a token still counts during a Supabase outage (T114).</summary>
    private static readonly TimeSpan OutageGraceTotal = TimeSpan.FromMinutes(35);   // T116: from the last check

    /// <summary>
    /// The exp claim of a JWT (seconds since 1970), read without checking the signature: used only to end the
    /// cache and the outage grace early, never to accept a token (Supabase decides that). Null when unreadable.
    /// </summary>
    internal static DateTime? JwtExpiryUtc(string token)
    {
        try
        {
            var parts = token.Split('.');
            if (parts.Length != 3) return null;
            string p = parts[1].Replace('-', '+').Replace('_', '/');
            p = p.PadRight(p.Length + (4 - p.Length % 4) % 4, '=');
            var payload = JsonNode.Parse(Encoding.UTF8.GetString(Convert.FromBase64String(p)))?.AsObject();
            var expNode = payload?["exp"];
            if (expNode == null) return null;
            double exp = expNode.GetValue<double>();
            if (double.IsNaN(exp) || exp <= 0 || exp > 32503680000) return null;   // before 3000-01-01
            return DateTime.UnixEpoch.AddSeconds(exp);
        }
        catch
        {
            return null;
        }
    }

    private static DateTime _lastSweepUtc = DateTime.MinValue;
    private static readonly object SweepLock = new();

    /// <summary>The most tokens kept: 5000, SCX_AUTH_CACHE_MAX for tests (T116).</summary>
    private static int TokenCacheMax => int.TryParse(Environment.GetEnvironmentVariable("SCX_AUTH_CACHE_MAX"), out int v) && v > 0 ? v : 5000;

    /// <summary>
    /// Drops tokens past both their cache time and their grace (T116), at most once a minute or whenever the cache
    /// is over its cap; then, if still over the cap, the ones checked longest ago.
    /// </summary>
    private static void SweepTokenCache(DateTime now)
    {
        int max = TokenCacheMax;
        if (TokenCache.Count <= max && now - _lastSweepUtc < TimeSpan.FromMinutes(1)) return;
        lock (SweepLock)
        {
            _lastSweepUtc = now;
            foreach (var kv in TokenCache)
            {
                var c = kv.Value;
                DateTime keepUntil = c.GraceUntilUtc is { } g && g > c.ExpiresUtc ? g : c.ExpiresUtc;
                if (keepUntil <= now) TokenCache.TryRemove(kv.Key, out _);
            }
            int over = TokenCache.Count - max;
            if (over > 0)
                foreach (var kv in TokenCache.OrderBy(kv => kv.Value.CheckedUtc).Take(over).ToList())
                    TokenCache.TryRemove(kv.Key, out _);
        }
    }

    /// <summary>How long a checked token is trusted without asking again: 5 minutes; SCX_AUTH_CACHE_SECONDS for tests.</summary>
    private static int TokenCacheSeconds => int.TryParse(Environment.GetEnvironmentVariable("SCX_AUTH_CACHE_SECONDS"), out int v) && v > 0 ? v : 300;
    private static DateTime _lastUnavailableLogUtc = DateTime.MinValue;

    private static void LogUnavailable()
    {
        if (DateTime.UtcNow - _lastUnavailableLogUtc < TimeSpan.FromMinutes(1)) return;
        _lastUnavailableLogUtc = DateTime.UtcNow;
        Console.WriteLine("[로그인] Supabase Auth에 닿지 못해 로그인을 확인하지 못했습니다. 손님으로 바꾸지 않고 503으로 답합니다.");
    }
}
