using System;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization.Metadata;

namespace ScxTool;

/// <summary>
/// Section 5: Supabase PostgREST implementation of ICampaignStore.
/// Stores authoritative campaign JSON (world_state, player_choices, war_chronicle) in PostgreSQL
/// while using local ephemeral directories for generated .scx / .rep scratch binaries.
/// Automatically activated when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY env vars are set.
/// </summary>
public sealed class SupabaseCampaignStore : ICampaignStore
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(15) };

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver()
    };

    private readonly string _supabaseUrl;
    private readonly string _serviceKey;
    private readonly LocalFileCampaignStore _scratchFiles;

    public SupabaseCampaignStore(string workspaceRoot, string supabaseUrl, string serviceRoleKey)
    {
        _supabaseUrl = supabaseUrl.Trim().TrimEnd('/');
        _serviceKey = serviceRoleKey.Trim();
        _scratchFiles = new LocalFileCampaignStore(workspaceRoot);
    }

    public string ProviderName => "supabase_postgres";

    public string GetScenarioDir(string userId, string scenarioId) => _scratchFiles.GetScenarioDir(userId, scenarioId);
    public string GetMissionsDir(string userId, string scenarioId) => _scratchFiles.GetMissionsDir(userId, scenarioId);
    public string GetReplaysDir(string userId, string scenarioId) => _scratchFiles.GetReplaysDir(userId, scenarioId);
    public string GetGeneratedSpecsDir(string userId, string scenarioId) => _scratchFiles.GetGeneratedSpecsDir(userId, scenarioId);
    public string? ResolveMissionFilePath(string userId, string scenarioId, string safeFileName) =>
        _scratchFiles.ResolveMissionFilePath(userId, scenarioId, safeFileName);

    private HttpRequestMessage CreateReq(HttpMethod method, string relativeUrl, string? jsonBody = null, bool upsert = false)
    {
        var req = new HttpRequestMessage(method, $"{_supabaseUrl}/rest/v1/{relativeUrl}");
        req.Headers.Add("apikey", _serviceKey);
        // New Supabase secret keys (sb_secret_...) are NOT JWTs and must only be sent via the apikey header.
        // Legacy service_role keys (eyJ...) require both apikey and Authorization: Bearer.
        if (!_serviceKey.StartsWith("sb_", StringComparison.OrdinalIgnoreCase))
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _serviceKey);
        if (upsert) req.Headers.Add("Prefer", "resolution=merge-duplicates,return=minimal");
        if (jsonBody != null) req.Content = new StringContent(jsonBody, Encoding.UTF8, "application/json");
        return req;
    }

    private JsonNode? FetchSingleJsonField(string table, string column, string userId, string scenarioId)
    {
        string uid = Uri.EscapeDataString(LocalFileCampaignStore.SanitizeUserId(userId));
        string scid = Uri.EscapeDataString(StrategicMapEngine.SanitizeId(scenarioId));
        using var req = CreateReq(HttpMethod.Get, $"{table}?user_id=eq.{uid}&scenario_id=eq.{scid}&select={column}&limit=1");
        using var res = Http.Send(req);
        if (!res.IsSuccessStatusCode) return null;
        string body = res.Content.ReadAsStringAsync().GetAwaiter().GetResult();
        var arr = JsonNode.Parse(body)?.AsArray();
        if (arr == null || arr.Count == 0) return null;
        return arr[0]?[column];
    }

    private void UpsertJsonRow(string table, string column, string userId, string scenarioId, object value)
    {
        var row = new JsonObject
        {
            ["user_id"] = LocalFileCampaignStore.SanitizeUserId(userId),
            ["scenario_id"] = StrategicMapEngine.SanitizeId(scenarioId),
            [column] = JsonSerializer.SerializeToNode(value, JsonOpts),
            ["updated_at"] = DateTime.UtcNow.ToString("o")
        };
        using var req = CreateReq(HttpMethod.Post, table, row.ToJsonString(), upsert: true);
        using var res = Http.Send(req);
        res.EnsureSuccessStatusCode();
    }

    private void DeleteRow(string table, string userId, string scenarioId)
    {
        string uid = Uri.EscapeDataString(LocalFileCampaignStore.SanitizeUserId(userId));
        string scid = Uri.EscapeDataString(StrategicMapEngine.SanitizeId(scenarioId));
        using var req = CreateReq(HttpMethod.Delete, $"{table}?user_id=eq.{uid}&scenario_id=eq.{scid}");
        using var res = Http.Send(req);
    }

    public CampaignWorldState? LoadWorldState(string userId, string scenarioId)
    {
        try
        {
            var node = FetchSingleJsonField("campaign_states", "world_state_json", userId, scenarioId);
            return node == null ? null : node.Deserialize<CampaignWorldState>(JsonOpts);
        }
        catch
        {
            return null;
        }
    }

    public void SaveWorldState(string userId, CampaignWorldState world)
    {
        world.UpdatedAtUtc = DateTime.UtcNow.ToString("o");
        UpsertJsonRow("campaign_states", "world_state_json", userId, world.ScenarioId, world);
    }

    public PlayerChoiceLedger LoadChoices(string userId, string scenarioId)
    {
        try
        {
            var node = FetchSingleJsonField("campaign_choices", "choices_json", userId, scenarioId);
            var parsed = node?.Deserialize<PlayerChoiceLedger>(JsonOpts);
            if (parsed != null) return parsed;
        }
        catch { }
        return new PlayerChoiceLedger { ScenarioId = StrategicMapEngine.SanitizeId(scenarioId) };
    }

    public void SaveChoices(string userId, PlayerChoiceLedger ledger) =>
        UpsertJsonRow("campaign_choices", "choices_json", userId, ledger.ScenarioId, ledger);

    public WarChronicle LoadChronicle(string userId, string scenarioId)
    {
        try
        {
            var node = FetchSingleJsonField("campaign_chronicles", "chronicle_json", userId, scenarioId);
            var parsed = node?.Deserialize<WarChronicle>(JsonOpts);
            if (parsed != null) return parsed;
        }
        catch { }
        return new WarChronicle { ScenarioId = StrategicMapEngine.SanitizeId(scenarioId) };
    }

    public void SaveChronicle(string userId, WarChronicle chronicle) =>
        UpsertJsonRow("campaign_chronicles", "chronicle_json", userId, chronicle.ScenarioId, chronicle);

    public int ResetScenario(string userId, string scenarioId)
    {
        try { DeleteRow("campaign_states", userId, scenarioId); } catch { }
        try { DeleteRow("campaign_choices", userId, scenarioId); } catch { }
        try { DeleteRow("campaign_chronicles", userId, scenarioId); } catch { }
        return _scratchFiles.ResetScenario(userId, scenarioId) + 3;
    }
}
