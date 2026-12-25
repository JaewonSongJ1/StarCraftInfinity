using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

namespace ScxTool;

/// <summary>
/// T181: how long a request waited on Supabase (database, functions, Storage, login check) and on the AI, written as
/// one line per API request. Each outgoing call is counted with its kind and time; calls that overlap are told apart
/// from calls one after another by the time at least one call was open ("기다림") against the sum of all calls ("합").
/// No address, key, account or body is written: only the kind, the counts and the milliseconds.
/// </summary>
public sealed class RequestTiming
{
    private static readonly AsyncLocal<RequestTiming?> CurrentSlot = new();

    /// <summary>The timing of the request this code runs for (flows into tasks the request starts), or null.</summary>
    public static RequestTiming? Current => CurrentSlot.Value;

    private readonly Stopwatch _clock = Stopwatch.StartNew();
    private readonly object _gate = new();
    private readonly Dictionary<string, (int Count, long Ms)> _byKind = new(StringComparer.Ordinal);
    private readonly List<(string Name, long Ms)> _steps = new();
    private int _open;
    private int _maxOpen;
    private long _openSinceMs;
    private long _waitMs;

    public static RequestTiming Begin()
    {
        var t = new RequestTiming();
        CurrentSlot.Value = t;
        return t;
    }

    public static void End() => CurrentSlot.Value = null;

    /// <summary>Calls of one kind so far (tests read the log line; code may read this).</summary>
    public int CountOf(string kind) { lock (_gate) return _byKind.TryGetValue(kind, out var v) ? v.Count : 0; }

    internal void CallStarted()
    {
        lock (_gate)
        {
            if (_open == 0) _openSinceMs = _clock.ElapsedMilliseconds;
            _open++;
            if (_open > _maxOpen) _maxOpen = _open;
        }
    }

    internal void CallEnded(string kind, long ms)
    {
        lock (_gate)
        {
            _open--;
            if (_open == 0) _waitMs += _clock.ElapsedMilliseconds - _openSinceMs;
            var (c, sum) = _byKind.TryGetValue(kind, out var v) ? v : (0, 0L);
            _byKind[kind] = (c + 1, sum + ms);
        }
    }

    /// <summary>A named step's time, added to the line (e.g. "맵 빌드").</summary>
    public static void Step(string name, long ms)
    {
        var t = Current;
        if (t == null) return;
        lock (t._gate) t._steps.Add((name, ms));
    }

    private static readonly string[] KindOrder = { "인증", "DB", "함수", "Storage", "AI" };

    /// <summary>"[시간] POST /api/start-campaign 200 | 총 2310ms | 외부 기다림 1650ms (합 1900ms, 동시 최대 2) | DB 6번 1300ms | …"</summary>
    public string Line(string method, string path, int status)
    {
        lock (_gate)
        {
            var parts = new List<string> { $"[시간] {method} {path} {status}", $"총 {_clock.ElapsedMilliseconds}ms" };
            int calls = _byKind.Values.Sum(v => v.Count);
            if (calls > 0)
            {
                long sum = _byKind.Values.Sum(v => v.Ms);
                parts.Add($"외부 {calls}번 기다림 {_waitMs}ms (합 {sum}ms, 동시 최대 {_maxOpen})");
                foreach (string k in KindOrder.Concat(_byKind.Keys.Except(KindOrder)))
                    if (_byKind.TryGetValue(k, out var v)) parts.Add($"{k} {v.Count}번 {v.Ms}ms");
            }
            foreach (var (name, ms) in _steps) parts.Add($"{name} {ms}ms");
            return string.Join(" | ", parts);
        }
    }

    /// <summary>
    /// One connection pool for every Supabase client (database, functions, Storage, login): connections stay open
    /// between requests and are shared, so a request does not pay a new TLS handshake to the far database for each
    /// client. HTTP/2 where the server offers it (several calls at once on one connection); HTTP/1.1 otherwise.
    /// </summary>
    public static readonly HttpMessageHandler SupabaseHandler = new TimedHandler(null, new SocketsHttpHandler
    {
        PooledConnectionIdleTimeout = TimeSpan.FromMinutes(5),
        PooledConnectionLifetime = TimeSpan.FromMinutes(15),
        MaxConnectionsPerServer = 32,
        EnableMultipleHttp2Connections = true,
        // an HTTP/2 connection is kept open between a player's actions with a ping every 30 s
        KeepAlivePingDelay = TimeSpan.FromSeconds(30),
        KeepAlivePingTimeout = TimeSpan.FromSeconds(15),
        KeepAlivePingPolicy = HttpKeepAlivePingPolicy.Always,
    }, http2: true);

    /// <summary>
    /// Opens the shared connection to Supabase while the server starts, so the first player's request does not pay
    /// the TLS handshake to the far region. An address-only request without the key (answered 401); its answer is not read.
    /// </summary>
    public static void WarmUp(string supabaseUrl)
    {
        if (string.IsNullOrWhiteSpace(supabaseUrl)) return;
        Task.Run(async () =>
        {
            try
            {
                using var client = Client(SupabaseHandler, TimeSpan.FromSeconds(10));
                using var res = await client.GetAsync(supabaseUrl.TrimEnd('/') + "/rest/v1/").ConfigureAwait(false);
            }
            catch { /* the first request opens it then */ }
        });
    }

    /// <summary>The AI providers' pool, timed as "AI".</summary>
    public static readonly HttpMessageHandler AiHandler = new TimedHandler("AI", new SocketsHttpHandler
    {
        PooledConnectionIdleTimeout = TimeSpan.FromMinutes(5),
        PooledConnectionLifetime = TimeSpan.FromMinutes(15),
    }, http2: false);

    /// <summary>A client on a shared pool; the pool is not closed with the client.</summary>
    public static HttpClient Client(HttpMessageHandler handler, TimeSpan timeout) =>
        new(handler, disposeHandler: false) { Timeout = timeout };

    private sealed class TimedHandler : DelegatingHandler
    {
        private readonly string? _kind;
        private readonly bool _http2;

        public TimedHandler(string? kind, HttpMessageHandler inner, bool http2) : base(inner)
        {
            _kind = kind;
            _http2 = http2;
        }

        private static string KindOf(HttpRequestMessage req)
        {
            string p = req.RequestUri?.AbsolutePath ?? "";
            if (p.StartsWith("/rest/v1/rpc/", StringComparison.Ordinal)) return "함수";
            if (p.StartsWith("/rest/v1/", StringComparison.Ordinal)) return "DB";
            if (p.StartsWith("/storage/v1/", StringComparison.Ordinal)) return "Storage";
            if (p.StartsWith("/auth/v1/", StringComparison.Ordinal)) return "인증";
            return "기타";
        }

        private void Prepare(HttpRequestMessage req)
        {
            if (_http2 && req.RequestUri?.Scheme == Uri.UriSchemeHttps)
            {
                req.Version = System.Net.HttpVersion.Version20;
                req.VersionPolicy = HttpVersionPolicy.RequestVersionOrLower;
            }
        }

        protected override HttpResponseMessage Send(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Prepare(request);
            var t = Current;
            if (t == null) return base.Send(request, cancellationToken);
            var sw = Stopwatch.StartNew();
            t.CallStarted();
            try
            {
                var res = base.Send(request, cancellationToken);
                res.Content.LoadIntoBufferAsync().GetAwaiter().GetResult();   // the body's download counts too
                return res;
            }
            finally { t.CallEnded(_kind ?? KindOf(request), sw.ElapsedMilliseconds); }
        }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Prepare(request);
            var t = Current;
            if (t == null) return await base.SendAsync(request, cancellationToken).ConfigureAwait(false);
            var sw = Stopwatch.StartNew();
            t.CallStarted();
            try
            {
                var res = await base.SendAsync(request, cancellationToken).ConfigureAwait(false);
                await res.Content.LoadIntoBufferAsync().ConfigureAwait(false);
                return res;
            }
            finally { t.CallEnded(_kind ?? KindOf(request), sw.ElapsedMilliseconds); }
        }
    }
}

/// <summary>T181: independent calls to the far database run at once; the first failure is thrown as itself.</summary>
public static class ParallelIo
{
    public static void All(params Action[] work)
    {
        var tasks = work.Select(w => Task.Run(w)).ToArray();
        try { Task.WaitAll(tasks); }
        catch (AggregateException)
        {
            var first = tasks.First(t => t.IsFaulted).Exception!.InnerException!;
            System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(first).Throw();
        }
    }
}
