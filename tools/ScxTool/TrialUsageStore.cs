using System;
using System.Collections.Concurrent;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;

namespace ScxTool;

/// <summary>
/// The lifetime count of trial missions per account (T106): missions the server's own AI made for a player who
/// brings no key of their own. A key such as "u:&lt;user&gt;". Never reset by the server.
/// </summary>
public interface ITrialStore
{
    /// <summary>How many trial missions the key has used (0 when none), or null when the store cannot be reached.</summary>
    int? Used(string key);

    /// <summary>
    /// Takes one trial mission if fewer than total are used, in one step, so two requests at once never take more
    /// than total. The new count, or null when all are used (or the store cannot be reached: then no trial is given).
    /// </summary>
    int? TryClaim(string key, int total, out bool unavailable);

    /// <summary>Gives one back (the AI did not make the mission after all). Never below 0.</summary>
    void Refund(string key);
}

/// <summary>Counts in this process: local mode without Supabase.</summary>
public sealed class MemoryTrialStore : ITrialStore
{
    private readonly ConcurrentDictionary<string, int> _used = new(StringComparer.OrdinalIgnoreCase);
    private readonly object _lock = new();

    public int? Used(string key) => Count(key);

    private int Count(string key) => _used.TryGetValue(key, out int v) ? v : 0;

    public int? TryClaim(string key, int total, out bool unavailable)
    {
        unavailable = false;
        lock (_lock)
        {
            int now = Count(key);
            if (now >= total) return null;
            _used[key] = now + 1;
            return now + 1;
        }
    }

    public void Refund(string key)
    {
        lock (_lock) _used[key] = Math.Max(0, Count(key) - 1);
    }

    public void Clear() => _used.Clear();
}

/// <summary>
/// Counts in the Supabase table public.trial_usage (docs/supabase_schema.sql), through the database functions
/// get_trial_usage, claim_trial and refund_trial: shared by every Cloud Run instance and kept across restarts.
/// When the database cannot be reached no trial is given (the mission is made without AI), so an outage never
/// hands out more trials than the database allows, and the count is unknown (null): then the server's AI is not used
/// at all, for missions, world-situation plans or previews (T106 review 2).
/// </summary>
public sealed class SupabaseTrialStore : ITrialStore
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(5) };

    private readonly string _url;
    private readonly string _key;
    private DateTime _lastErrorLogUtc = DateTime.MinValue;

    public SupabaseTrialStore(string supabaseUrl, string secretKey)
    {
        _url = supabaseUrl.Trim().TrimEnd('/');
        _key = secretKey.Trim();
    }

    private int Rpc(string function, JsonObject body)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, $"{_url}/rest/v1/rpc/{function}");
        req.Headers.Add("apikey", _key);
        if (!_key.StartsWith("sb_", StringComparison.OrdinalIgnoreCase))
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _key);
        req.Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json");
        using var res = Http.Send(req);
        res.EnsureSuccessStatusCode();
        // A function returning one integer answers with the bare number.
        var node = JsonNode.Parse(res.Content.ReadAsStringAsync().GetAwaiter().GetResult());
        return node?.GetValue<int>() ?? 0;
    }

    public int? Used(string key)
    {
        try { return Rpc("get_trial_usage", new JsonObject { ["p_key"] = key }); }
        catch (Exception ex) { LogError(ex); return null; }
    }

    public int? TryClaim(string key, int total, out bool unavailable)
    {
        unavailable = false;
        try
        {
            int n = Rpc("claim_trial", new JsonObject { ["p_key"] = key, ["p_total"] = total });
            return n < 0 ? null : n;
        }
        catch (Exception ex)
        {
            LogError(ex);
            unavailable = true;
            return null;
        }
    }

    public void Refund(string key)
    {
        try { Rpc("refund_trial", new JsonObject { ["p_key"] = key }); }
        catch (Exception ex) { LogError(ex); }
    }

    private void LogError(Exception ex)
    {
        if (DateTime.UtcNow - _lastErrorLogUtc < TimeSpan.FromMinutes(1)) return;
        _lastErrorLogUtc = DateTime.UtcNow;
        Console.WriteLine($"[체험] DB(trial_usage)에 접근하지 못해 체험 미션을 주지 않고 AI 없이 만듭니다. docs/supabase_schema.sql의 trial_usage 부분을 실행했는지 확인하세요: {ex.GetType().Name}");
    }
}
