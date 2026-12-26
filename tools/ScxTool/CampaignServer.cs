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
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace ScxTool;

/// <summary>
/// Lightweight local HTTP server for the StarCraft Infinite Campaign Web Client.
/// Serves static files from client/ and exposes one-click REST endpoints:
///   GET  /api/state             -> campaign_state.json + LastReplay.rep info
///   POST /api/complete-mission  -> analyzes LastReplay.rep, updates hero XP/stats, generates & deploys next .scx
/// </summary>
public static partial class CampaignServer
{
    private static readonly UTF8Encoding Utf8NoBom = new(false);

    private static readonly JsonSerializerOptions PrettyJson = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver()
    };

    private static readonly JsonSerializerOptions ReadJson = new()
    {
        PropertyNameCaseInsensitive = true,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver()
    };

    /// <summary>T192: every JSON answer (<see cref="WriteJson"/>): as <see cref="PrettyJson"/>, with no property named
    /// victoryCode in any object, so the code kept with the progress never leaves the server, wherever a whole state goes.</summary>
    private static readonly JsonSerializerOptions ResponseJson = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver { Modifiers = { HideVictoryCode } }
    };

    private static void HideVictoryCode(JsonTypeInfo info)
    {
        if (info.Kind != JsonTypeInfoKind.Object) return;
        for (int i = info.Properties.Count - 1; i >= 0; i--)
            if (string.Equals(info.Properties[i].Name, "victoryCode", StringComparison.OrdinalIgnoreCase)) info.Properties.RemoveAt(i);
    }

    public class ServerSettings
    {
        public string InstallDir { get; set; } = GetDefaultInstallDir();
        public string MapsDir { get; set; } = GetDefaultMapsDir();
        public string ReplaysDir { get; set; } = GetDefaultReplaysDir();
        public string DeployFolderName { get; set; } = "TarosIV_Campaign";

        // The folders as paths on this PC: the stored values may hold environment variables such as
        // %USERPROFILE%\Documents\StarCraft\Maps (the screen's default), which Directory.Exists does not
        // expand (T018). Use these for every file operation; the stored values stay as the player typed them.
        [JsonIgnore] public string InstallPath => ExpandPath(InstallDir);
        [JsonIgnore] public string MapsPath => ExpandPath(MapsDir);
        [JsonIgnore] public string ReplaysPath => ExpandPath(ReplaysDir);

        // AI Mission Director Settings (stored locally in campaign/settings.json)
        public string AiProvider { get; set; } = "none";
        public string AiModel { get; set; } = "";
        public string AiApiKey { get; set; } = "";
        public string AiBaseUrl { get; set; } = "";
        public bool AiSendMapImage { get; set; } = true;
        /// <summary>The AI quality tier (T102; T163): none | low | high; empty or unknown = low. See AiQuality.
        /// The old aiThinkingLevel (T062) of an old settings file is not read and goes when the file is saved (T167).</summary>
        public string AiQuality { get; set; } = "";
    }

    private static string ResolveRequestUserId(HttpRequest req) =>
        AuthSessionService.ResolveRequestUser(req).UserId;

    private static bool _debugMode;
    private static WebApplication? _app;

    /// <summary>Requests being answered now, apart from /health and /api/shutdown (T155): a launcher-asked shutdown waits for these so a mission being saved is not cut off.</summary>
    private static int _activeRequests;

    /// <summary>How long Ctrl+C or closing the console waits for open requests before the local server ends (T155). A mission being made can take minutes; the user asked to stop. Online keeps the .NET default (30 s).</summary>
    private static readonly TimeSpan ConsoleStopWait = TimeSpan.FromSeconds(3);

    /// <summary>How long a launcher-asked /api/shutdown waits for open requests to finish (T155).</summary>
    private static readonly TimeSpan ShutdownRequestWait = TimeSpan.FromMinutes(5);

    /// <summary>Exit code when the port is taken (T155). The launcher reads it.</summary>
    public const int ExitPortInUse = 3;

    /// <summary>Exit code for any other start failure (T155).</summary>
    public const int ExitStartFailed = 4;

    public static bool IsOnlineCloudMode
    {
        get
        {
            string? explicitFlag = Environment.GetEnvironmentVariable("SCX_ONLINE_MODE");
            if (!string.IsNullOrWhiteSpace(explicitFlag))
                return string.Equals(explicitFlag.Trim(), "true", StringComparison.OrdinalIgnoreCase) || explicitFlag.Trim() == "1";

            if (!string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("K_SERVICE")) ||
                !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("RENDER")) ||
                !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("FLY_APP_NAME")) ||
                !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("RAILWAY_ENVIRONMENT")))
                return true;

            string bind = (Environment.GetEnvironmentVariable("SCX_BIND_HOST") ?? "localhost").Trim();
            return bind is "+" or "*" or "0.0.0.0";
        }
    }

    private static void DebugLog(string message)
    {
        if (_debugMode)
            Console.WriteLine($"[DEBUG {DateTime.Now:HH:mm:ss}] {message}");
    }

    private static string? QueryValue(HttpContext ctx, string key) =>
        ctx.Request.Query.TryGetValue(key, out var v) ? v.ToString() : null;

    private static readonly bool TimeRequests =
        IsOnlineCloudMode || Environment.GetEnvironmentVariable("SCX_REQUEST_TIMING") == "1";

    /// <summary>
    /// T181 review: thread-pool threads the server may start at once, without .NET's slow injection (about one new
    /// thread every half second past the minimum). The minimum is the CPU count by default, 1 on Cloud Run's one vCPU;
    /// every request blocks a thread on its synchronous Supabase calls, and the calls it sends together (Task.Run, then
    /// wait) each block one more, so with one thread they went out one after another. 64 covers 16 requests that each
    /// send 3 calls at once. Only raised, never lowered. A thread is made only when work needs it and costs its used
    /// stack (tens of KB; the 1.5 MB stack is reserved address space, not memory), so 64 idle-able threads stay a few MB
    /// in the instance's 512 MiB.
    /// </summary>
    internal const int MinWorkerThreads = 64;

    private static void RaiseMinThreads()
    {
        System.Threading.ThreadPool.GetMinThreads(out int worker, out int io);
        if (worker < MinWorkerThreads) System.Threading.ThreadPool.SetMinThreads(MinWorkerThreads, io);
    }

    public static void Run(string workspaceRoot, int port = 5050, bool debugMode = false)
    {
        _debugMode = debugMode;
        RaiseMinThreads();
        string webRoot = Path.Combine(workspaceRoot, "client");
        string statePath = Path.Combine(workspaceRoot, "campaign", "campaign_state.json");
        string settingsPath = Path.Combine(workspaceRoot, "campaign", "settings.json");
        string replaysDir = Path.Combine(workspaceRoot, "campaign", "replays");
        Directory.CreateDirectory(replaysDir);

        var settings = LoadSettings(settingsPath);

        if (AuthSessionService.IsSupabaseStoreEnabled)
        {
            StrategicMapEngine.SetCustomStore(
                new SupabaseCampaignStore(workspaceRoot, AuthSessionService.SupabaseUrl, AuthSessionService.SupabaseServiceRoleKey));
            RequestTiming.WarmUp(AuthSessionService.SupabaseUrl);   // T181
        }

        string bindHost = (Environment.GetEnvironmentVariable("SCX_BIND_HOST") ?? "localhost").Trim();
        if (string.IsNullOrWhiteSpace(bindHost)) bindHost = "localhost";
        bool bindAll = bindHost is "+" or "*" or "0.0.0.0";
        string url = $"http://{bindHost}:{port}/";

        // Kestrel (ASP.NET Core shared framework). Replaces System.Net.HttpListener, whose managed
        // Linux implementation crashes when a connection is already queued during Start()
        // (e.g. Cloud Run's startup TCP probe).
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { ContentRootPath = workspaceRoot });
        builder.Logging.ClearProviders();
        builder.Logging.AddSimpleConsole(o => o.SingleLine = true);
        builder.Logging.SetMinimumLevel(LogLevel.Warning);
        // Local only: online (Cloud Run) keeps .NET's 30 s so a web update does not cut a mission request sooner.
        if (!IsOnlineCloudMode)
            builder.Services.Configure<HostOptions>(o => o.ShutdownTimeout = ConsoleStopWait);
        builder.WebHost.ConfigureKestrel(o =>
        {
            o.AddServerHeader = false;
            // HandleRequest uses synchronous stream I/O; each request already runs on its own thread-pool work item.
            o.AllowSynchronousIO = true;
            o.Limits.MaxRequestBodySize = 64L * 1024 * 1024;
            if (bindAll)
                o.ListenAnyIP(port);
            else if (IPAddress.TryParse(bindHost, out var ip))
                o.Listen(ip, port);
            else
                o.ListenLocalhost(port);
        });
        var app = builder.Build();
        _app = app;

        app.Run(ctx =>
        {
            string reqPath = ctx.Request.Path.Value ?? "/";
            bool counted = reqPath is not ("/health" or "/api/shutdown");
            if (counted) System.Threading.Interlocked.Increment(ref _activeRequests);
            // T181: API requests get one timing line (Supabase and AI calls) online, or locally with SCX_REQUEST_TIMING=1;
            // static files and /health do not
            var timing = counted && TimeRequests && reqPath.StartsWith("/api/", StringComparison.Ordinal) ? RequestTiming.Begin() : null;
            try
            {
                HandleRequest(ctx, workspaceRoot, webRoot, statePath, settingsPath, replaysDir);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[ERR] {ex.Message}");
                if (!ctx.Response.HasStarted)
                {
                    try { WriteJson(ctx.Response, 500, new { ok = false, error = ex.Message }); } catch { }
                }
            }
            finally
            {
                if (timing != null)
                {
                    Console.WriteLine(timing.Line(ctx.Request.Method, reqPath, ctx.Response.StatusCode));
                    RequestTiming.End();
                }
                if (counted) System.Threading.Interlocked.Decrement(ref _activeRequests);
            }
            return Task.CompletedTask;
        });

        try
        {
            app.Start();
        }
        catch (Exception ex)
        {
            // T155: a second server on a taken port used to die with an unhandled exception and no word.
            bool inUse = IsAddressInUse(ex);
            string reason = inUse
                ? $"포트 {port}을(를) 이미 다른 프로그램이 쓰고 있어 서버를 켤 수 없습니다."
                : $"서버를 켤 수 없습니다: {ex.GetBaseException().Message}";
            Console.WriteLine(reason);
            WriteStartError(reason);
            Environment.Exit(inUse ? ExitPortInUse : ExitStartFailed);
        }

        Console.WriteLine($"StarCraft Infinity Server running at {url} (debug={_debugMode}, online={IsOnlineCloudMode}, storage={StrategicMapEngine.GetStore(workspaceRoot).ProviderName}, serverAi={AiRuntimePolicy.HasServerManagedAi()})");
        Console.WriteLine($"  Workspace: {workspaceRoot}");
        if (!IsOnlineCloudMode)
        {
            Console.WriteLine($"  Settings: {settingsPath}");
            Console.WriteLine($"  Replay watch: {GetLastReplayPath(settings)}");
            Console.WriteLine($"  Deploy dir: {Path.Combine(settings.MapsPath, DeployFolderPrefix + "<시나리오>")}");
        }
        Console.WriteLine("Press Ctrl+C to stop.");

        // Blocks until Ctrl+C / SIGTERM (Cloud Run shutdown) or /api/shutdown.
        app.WaitForShutdown();
    }

    /// <summary>What every endpoint handler gets from HandleRequest: the request, the folders, the user and the settings (T067).</summary>
    private sealed record RequestScope(HttpContext Ctx, string WorkspaceRoot, string WebRoot, string StatePath, string SettingsPath, string ReplaysDir,
        string Path, string Method, string UserId, bool IsLocalUser, ServerSettings Settings, string LastReplayPath, bool? MapsDirExists, bool? InstallDirExists);

    private static void HandleRequest(
        HttpContext ctx,
        string workspaceRoot,
        string webRoot,
        string statePath,
        string settingsPath,
        string replaysDir)
    {
        string path = ctx.Request.Path.Value ?? "/";
        string method = ctx.Request.Method.ToUpperInvariant();

        // T111: no other site may show the page in a frame (a meta CSP cannot say this), on every answer.
        ctx.Response.Headers["Content-Security-Policy"] = SecurityPolicyHeader();
        ctx.Response.Headers["X-Frame-Options"] = "DENY";
        bool corsAllowed = AllowCors(ctx);
        // T113: refuse other websites before anything runs (DNS rebinding, cross-site POST, form bodies)
        string? refused = RefuseForeignRequest(ctx, path, method);
        if (refused != null)
        {
            Console.WriteLine($"[보안] 다른 사이트의 요청을 막음: {method} {path} ({refused})");
            WriteJson(ctx.Response, refused == "content_type" ? 415 : 403, new { ok = false, error = refused == "content_type" ? "JSON(application/json) 요청만 받습니다." : "다른 사이트에서 온 요청은 받지 않습니다.", reason = refused });
            return;
        }

        if (method == "OPTIONS")
        {
            ctx.Response.StatusCode = 204;
            if (corsAllowed)
            {
                ctx.Response.Headers.Append("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
                ctx.Response.Headers.Append("Access-Control-Allow-Headers", "Content-Type, Authorization, X-User-Id, X-Guest-Id, X-AI-Provider, X-AI-Key, X-AI-Quality");
            }
            return;
        }

        string userId = ResolveRequestUserId(ctx.Request);
        // T114: a login token that could not be checked (Supabase not reached) is not a guest. The API says so with
        // 503, so the page keeps the session and the key and tries again; /api/auth/config needs no login.
        if (AuthSessionService.IsAuthUnavailable(ctx.Request) && path.StartsWith("/api/", StringComparison.Ordinal) && path != "/api/auth/config")
        {
            WriteJson(ctx.Response, 503, new { ok = false, error = "auth_unavailable", message = "로그인 서버에 잠시 닿지 못했습니다. 잠시 뒤 다시 시도해 주세요." });
            return;
        }
        // Online there is no shared single-player save: every account and guest browser is separate.
        bool isLocalUser = !IsOnlineCloudMode && userId == LocalFileCampaignStore.DefaultLocalUserId;
        if (!isLocalUser)
        {
            // The legacy campaign_state.json belongs to the local single player only;
            // anyone else gets a private copy so nobody reads or overwrites another player's state.
            string legacyDir = Path.Combine(workspaceRoot, "campaign", "users", LocalFileCampaignStore.SanitizeUserId(userId));
            statePath = Path.Combine(legacyDir, "legacy_state.json");
        }

        // An online request with no guest id gets a throwaway identity; refuse to save anything under it.
        if (IsOnlineCloudMode && method == "POST" && path.StartsWith("/api/", StringComparison.Ordinal)
            && !path.StartsWith("/api/auth/", StringComparison.Ordinal)
            && userId.StartsWith(AuthSessionService.GuestUserPrefix + "anon-", StringComparison.Ordinal))
        {
            WriteJson(ctx.Response, 401, new { ok = false, error = "로그인하거나 게스트 식별자를 보내야 합니다. 페이지를 새로고침해 주세요." });
            return;
        }
        var settings = LoadSettings(settingsPath);
        string lastReplayPath = GetLastReplayPath(settings);
        // Local only: online the server cannot see the player's PC, so these stay null.
        bool? mapsDirExists = IsOnlineCloudMode ? null : Directory.Exists(settings.MapsPath);
        bool? installDirExists = IsOnlineCloudMode ? null : Directory.Exists(settings.InstallPath);

        var scope = new RequestScope(ctx, workspaceRoot, webRoot, statePath, settingsPath, replaysDir, path, method, userId, isLocalUser,
            settings, lastReplayPath, mapsDirExists, installDirExists);
        // T194: a request that makes a mission or moves the progress runs alone for its user, from before it reads the
        // progress to its end (success, error, exception or a closed connection: the finally gives the turn back). One more
        // of the same user's meanwhile is answered 409 at once, with nothing read, spent or changed; other users never wait.
        bool oneAtATime = method == "POST" && OneAtATimePaths.Contains(path);
        if (oneAtATime && !TryBeginUserRequest(userId))
        {
            WriteJson(ctx.Response, 409, RequestInProgressAnswer());
            return;
        }
        try
        {
            // T194 tests, debug server only: hold the turn a while (?debugHoldMs=, at most 10 s), or fail inside it
            if (oneAtATime && _debugMode)
            {
                if (int.TryParse(QueryValue(ctx, "debugHoldMs"), out int holdMs) && holdMs > 0) System.Threading.Thread.Sleep(Math.Min(holdMs, 10000));
                if (QueryValue(ctx, "debugFail") == "true") throw new InvalidOperationException("T194 시험: 요청 처리 중 예외");
            }
            if (HandleMiscRoutes(scope) || HandleAuthRoutes(scope) || HandleScenarioRoutes(scope)
                || HandleCampaignStartRoutes(scope) || HandleCampaignProgressRoutes(scope) || HandleTournamentRoutes(scope))
                return;
        }
        finally
        {
            if (oneAtATime) EndUserRequest(userId);
        }

        // Static file serving from client/
        string relPath = path == "/" ? "index.html" : path.TrimStart('/').Replace('/', Path.DirectorySeparatorChar);
        string fullPath = Path.GetFullPath(Path.Combine(webRoot, relPath));
        if (!fullPath.StartsWith(Path.GetFullPath(webRoot), StringComparison.OrdinalIgnoreCase) || !File.Exists(fullPath))
        {
            ctx.Response.StatusCode = 404;
            return;
        }

        string ext = Path.GetExtension(fullPath).ToLowerInvariant();
        ctx.Response.ContentType = ext switch
        {
            ".html" => "text/html; charset=utf-8",
            ".css" => "text/css; charset=utf-8",
            ".js" => "application/javascript; charset=utf-8",
            ".json" => "application/json; charset=utf-8",
            ".svg" => "image/svg+xml",
            ".png" => "image/png",
            ".jpg" or ".jpeg" => "image/jpeg",
            ".webp" => "image/webp",
            ".ico" => "image/x-icon",
            ".mp3" => "audio/mpeg",
            ".ogg" => "audio/ogg",
            ".wav" => "audio/wav",
            _ => "application/octet-stream"
        };
        // T074: the page and its code are checked with the server on every load, so a page cached before a web
        // update never asks for a script that is gone (client/app.js after the T066 split). Pictures and sounds as before.
        if (ext is ".html" or ".js" or ".css" or ".json") ctx.Response.Headers.Append("Cache-Control", "no-cache");
        byte[] bytes = File.ReadAllBytes(fullPath);
        ctx.Response.ContentLength = bytes.Length;
        ctx.Response.Body.Write(bytes, 0, bytes.Length);
    }

    /// <summary>
    /// CORS (T111). The page always calls its own server (the same origin), which needs no CORS at all. Online no
    /// other site is allowed: the API carries login tokens and the player's own AI key. Locally only pages on this
    /// PC (localhost, 127.0.0.1) are, so a website open in the browser cannot read or drive the local server.
    /// Adds the allow-origin header (the caller's origin, never "*") when allowed; true then.
    /// </summary>
    internal static bool AllowCors(HttpContext ctx)
    {
        string origin = ctx.Request.Headers.Origin.ToString();
        if (IsOnlineCloudMode || string.IsNullOrEmpty(origin)) return false;
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https")
            || !(u.Host == "localhost" || u.Host == "127.0.0.1" || u.Host == "[::1]"))
            return false;
        ctx.Response.Headers["Access-Control-Allow-Origin"] = origin;
        ctx.Response.Headers.Append("Vary", "Origin");
        return true;
    }

    /// <summary>
    /// The Content-Security-Policy header of every answer (T111, T114): no framing, and the page may connect only to
    /// this server and our own Supabase project (SUPABASE_URL), not to any *.supabase.co. A browser applies this
    /// header and the page's meta policy both, so the narrower one wins. Without SUPABASE_URL (local): only this server.
    /// </summary>
    internal static string SecurityPolicyHeader()
    {
        string connect = "'self'";
        if (Uri.TryCreate(AuthSessionService.SupabaseUrl, UriKind.Absolute, out var su) && su.Scheme is "https" or "http" && su.Host.Length > 0)
            connect += " " + su.GetLeftPart(UriPartial.Authority);
        return $"frame-ancestors 'none'; connect-src {connect}";
    }

    private static bool IsThisPcHost(string host) => host is "localhost" or "127.0.0.1" or "[::1]" or "::1";

    /// <summary>
    /// Why a request from another website is refused (T113), or null to go on.
    /// - "host": locally, a Host that is not this PC (DNS rebinding: an attacker's name pointing at 127.0.0.1).
    ///   SCX_ALLOWED_HOSTS (comma list) adds names, and a specific SCX_BIND_HOST is allowed. Online: no Host limit.
    /// - "origin": a request that changes something (not GET/HEAD/OPTIONS) whose Origin is not this PC (locally)
    ///   or not this server's own host (online). Browsers send Origin on every such request.
    /// - "cross_site": no Origin but Sec-Fetch-Site: cross-site.
    /// - "content_type": a body on such a request to the API that is not application/json, so a plain HTML form
    ///   or text/plain post never runs even from a browser that sends neither header (T167: no exception left,
    ///   since /api/analyze-replay and its raw upload are gone).
    /// </summary>
    internal static string? RefuseForeignRequest(HttpContext ctx, string path, string method)
    {
        var req = ctx.Request;
        if (!IsOnlineCloudMode)
        {
            string host = req.Host.Host ?? "";
            string bind = (Environment.GetEnvironmentVariable("SCX_BIND_HOST") ?? "").Trim();
            var extra = (Environment.GetEnvironmentVariable("SCX_ALLOWED_HOSTS") ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            bool hostOk = IsThisPcHost(host) || (bind.Length > 0 && string.Equals(host, bind, StringComparison.OrdinalIgnoreCase))
                || extra.Any(h => string.Equals(h, host, StringComparison.OrdinalIgnoreCase));
            if (!hostOk) return "host";
        }
        // T114: some local GETs save or call the AI with the local key (GET /api/scenario-state), so another site's
        // <img> or link must not reach them either: the browser marks those Sec-Fetch-Site: cross-site.
        if (!IsOnlineCloudMode && path.StartsWith("/api/", StringComparison.Ordinal)
            && string.Equals(req.Headers["Sec-Fetch-Site"].ToString(), "cross-site", StringComparison.OrdinalIgnoreCase))
            return "cross_site";
        if (method is "GET" or "HEAD" or "OPTIONS") return null;

        string origin = req.Headers.Origin.ToString();
        if (origin.Length > 0)
        {
            if (!Uri.TryCreate(origin, UriKind.Absolute, out var o) || o.Scheme is not ("http" or "https")) return "origin";
            bool ok = IsOnlineCloudMode
                ? string.Equals(o.Authority, req.Host.Value, StringComparison.OrdinalIgnoreCase)   // the server's own address
                : IsThisPcHost(o.Host);
            if (!ok) return "origin";
        }
        else if (string.Equals(req.Headers["Sec-Fetch-Site"].ToString(), "cross-site", StringComparison.OrdinalIgnoreCase))
            return "cross_site";

        bool hasBody = (req.ContentLength ?? 0) > 0 || req.Headers.ContainsKey("Transfer-Encoding");
        if (hasBody && path.StartsWith("/api/", StringComparison.Ordinal))
        {
            string ct = (req.ContentType ?? "").Split(';')[0].Trim();
            if (!string.Equals(ct, "application/json", StringComparison.OrdinalIgnoreCase)) return "content_type";
        }
        return null;
    }

    private static void WriteJson(HttpResponse res, int statusCode, object payload)
    {
        res.StatusCode = statusCode;
        res.ContentType = "application/json; charset=utf-8";
        byte[] bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload, ResponseJson));
        res.ContentLength = bytes.Length;
        res.Body.Write(bytes, 0, bytes.Length);
    }

    /// <summary>True when Kestrel failed to start because the port is taken (T155).</summary>
    private static bool IsAddressInUse(Exception ex)
    {
        for (Exception? e = ex; e != null; e = e.InnerException)
        {
            if (e.GetType().Name == "AddressInUseException") return true;
            if (e is System.Net.Sockets.SocketException se && se.SocketErrorCode == System.Net.Sockets.SocketError.AddressAlreadyInUse) return true;
            if (e.Message.Contains("address already in use", StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    /// <summary>Writes the start failure to the file the launcher named in SCX_START_ERROR_FILE, so it can show the reason (T155).</summary>
    private static void WriteStartError(string reason)
    {
        string file = (Environment.GetEnvironmentVariable("SCX_START_ERROR_FILE") ?? "").Trim();
        if (file.Length == 0) return;
        try { File.WriteAllText(file, reason, Utf8NoBom); } catch { }
    }

    /// <summary>Waits until no request other than the shutdown itself is open, or the wait runs out (T155).</summary>
    private static void WaitForOpenRequests(TimeSpan most)
    {
        var sw = Stopwatch.StartNew();
        while (System.Threading.Volatile.Read(ref _activeRequests) > 0 && sw.Elapsed < most)
            System.Threading.Thread.Sleep(200);
    }
}
