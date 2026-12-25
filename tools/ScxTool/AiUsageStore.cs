using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;

namespace ScxTool;

/// <summary>Daily AI call counters, keyed by UTC day and a usage key such as "u:&lt;user&gt;", "ip:&lt;addr&gt;" or "__global__".</summary>
public interface IAiUsageStore
{
    /// <summary>Today's count for each key (0 when unused).</summary>
    Dictionary<string, int> Get(string day, IReadOnlyList<string> keys);

    /// <summary>Adds one to each key and returns the new counts.</summary>
    Dictionary<string, int> Increment(string day, IReadOnlyList<string> keys);

    /// <summary>Like Get, but null when the counts cannot be read (T163: then the server's AI is not used).</summary>
    Dictionary<string, int>? TryGet(string day, IReadOnlyList<string> keys);

    /// <summary>Like Increment, but null when the counts cannot be written (no memory stand-in).</summary>
    Dictionary<string, int>? TryIncrement(string day, IReadOnlyList<string> keys);
}

/// <summary>Counters in this process only: local mode, and the fallback when the database cannot be reached.</summary>
public sealed class MemoryAiUsageStore : IAiUsageStore
{
    private readonly ConcurrentDictionary<string, int> _counts = new(StringComparer.OrdinalIgnoreCase);

    public Dictionary<string, int> Get(string day, IReadOnlyList<string> keys) =>
        keys.Distinct().ToDictionary(k => k, k => _counts.TryGetValue($"{day}|{k}", out int v) ? v : 0);

    public Dictionary<string, int> Increment(string day, IReadOnlyList<string> keys) =>
        keys.Distinct().ToDictionary(k => k, k => _counts.AddOrUpdate($"{day}|{k}", 1, (_, v) => v + 1));

    public Dictionary<string, int>? TryGet(string day, IReadOnlyList<string> keys) => Get(day, keys);

    public Dictionary<string, int>? TryIncrement(string day, IReadOnlyList<string> keys) => Increment(day, keys);

}

/// <summary>
/// Counters in the Supabase table public.ai_usage (docs/supabase_schema.sql), so they survive restarts and
/// are shared by every Cloud Run instance. Increments go through the database function increment_ai_usage,
/// which adds atomically. When the database fails, the memory counters take over for that call.
/// </summary>
public sealed class SupabaseAiUsageStore : IAiUsageStore
{
    private static readonly HttpClient Http = RequestTiming.Client(RequestTiming.SupabaseHandler, TimeSpan.FromSeconds(5));   // T181: one shared, timed pool

    private readonly string _url;
    private readonly string _key;
    private readonly MemoryAiUsageStore _fallback;
    private DateTime _lastErrorLogUtc = DateTime.MinValue;

    public SupabaseAiUsageStore(string supabaseUrl, string secretKey, MemoryAiUsageStore fallback)
    {
        _url = supabaseUrl.Trim().TrimEnd('/');
        _key = secretKey.Trim();
        _fallback = fallback;
    }

    private HttpRequestMessage Req(HttpMethod method, string relative, JsonNode? body = null)
    {
        var req = new HttpRequestMessage(method, $"{_url}/rest/v1/{relative}");
        req.Headers.Add("apikey", _key);
        if (!_key.StartsWith("sb_", StringComparison.OrdinalIgnoreCase))
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _key);
        if (body != null) req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        return req;
    }

    private static Dictionary<string, int> ReadCounts(HttpResponseMessage res, IReadOnlyList<string> keys)
    {
        res.EnsureSuccessStatusCode();
        var result = keys.Distinct().ToDictionary(k => k, _ => 0);
        var arr = JsonNode.Parse(res.Content.ReadAsStringAsync().GetAwaiter().GetResult())?.AsArray();
        foreach (var row in arr ?? new JsonArray())
        {
            string? k = row?["usage_key"]?.GetValue<string>();
            if (k != null && result.ContainsKey(k)) result[k] = row!["count"]?.GetValue<int>() ?? 0;
        }
        return result;
    }

    public Dictionary<string, int> Get(string day, IReadOnlyList<string> keys)
    {
        try
        {
            var body = new JsonObject { ["p_day"] = day, ["p_keys"] = new JsonArray(keys.Distinct().Select(k => (JsonNode)k).ToArray()) };
            using var req = Req(HttpMethod.Post, "rpc/get_ai_usage", body);
            using var res = Http.Send(req);
            return ReadCounts(res, keys);
        }
        catch (Exception ex)
        {
            LogFallback(ex);
            return _fallback.Get(day, keys);
        }
    }

    public Dictionary<string, int> Increment(string day, IReadOnlyList<string> keys)
    {
        try
        {
            var body = new JsonObject { ["p_day"] = day, ["p_keys"] = new JsonArray(keys.Distinct().Select(k => (JsonNode)k).ToArray()) };
            using var req = Req(HttpMethod.Post, "rpc/increment_ai_usage", body);
            using var res = Http.Send(req);
            return ReadCounts(res, keys);
        }
        catch (Exception ex)
        {
            LogFallback(ex);
            return _fallback.Increment(day, keys);
        }
    }

    public Dictionary<string, int>? TryGet(string day, IReadOnlyList<string> keys)
    {
        try { return Send("get_ai_usage", day, keys); }
        catch (Exception ex) { LogStrict(ex); return null; }
    }

    public Dictionary<string, int>? TryIncrement(string day, IReadOnlyList<string> keys)
    {
        try { return Send("increment_ai_usage", day, keys); }
        catch (Exception ex) { LogStrict(ex); return null; }
    }

    private Dictionary<string, int> Send(string function, string day, IReadOnlyList<string> keys)
    {
        var body = new JsonObject { ["p_day"] = day, ["p_keys"] = new JsonArray(keys.Distinct().Select(k => (JsonNode)k).ToArray()) };
        using var req = Req(HttpMethod.Post, "rpc/" + function, body);
        using var res = Http.Send(req);
        return ReadCounts(res, keys);
    }

    private DateTime _lastStrictLogUtc = DateTime.MinValue;

    private void LogStrict(Exception ex)
    {
        if (DateTime.UtcNow - _lastStrictLogUtc < TimeSpan.FromMinutes(1)) return;
        _lastStrictLogUtc = DateTime.UtcNow;
        Console.WriteLine($"[AI 사용량] DB(ai_usage)를 읽거나 쓰지 못해 서버 AI를 쓰지 않고 AI 없이 만듭니다. docs/supabase_schema.sql의 ai_usage 부분을 실행했는지 확인하세요: {ex.GetType().Name}");
    }

    private void LogFallback(Exception ex)
    {
        // At most once a minute, so an outage does not flood the log.
        if (DateTime.UtcNow - _lastErrorLogUtc < TimeSpan.FromMinutes(1)) return;
        _lastErrorLogUtc = DateTime.UtcNow;
        Console.WriteLine($"[AI 사용량] DB(ai_usage)에 접근하지 못해 이 서버의 메모리로 셉니다. docs/supabase_schema.sql의 ai_usage 부분을 실행했는지 확인하세요: {ex.Message}");
    }
}
