using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization.Metadata;
using System.Threading;
using System.Threading.Tasks;

namespace ScxTool;

/// <summary>
/// Section 5: Supabase PostgREST implementation of ICampaignStore.
/// Stores authoritative campaign JSON (world_state, player_choices, war_chronicle) in PostgreSQL
/// while using local ephemeral directories for generated .scx / .rep scratch binaries.
/// Automatically activated when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY env vars are set.
/// </summary>
public sealed class SupabaseCampaignStore : ICampaignStore
{
    private static readonly HttpClient Http = RequestTiming.Client(RequestTiming.SupabaseHandler, TimeSpan.FromSeconds(15));   // T181: one shared, timed pool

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
        _storage = new SupabaseStorage(_supabaseUrl, _serviceKey);
    }

    private readonly SupabaseStorage _storage;

    public string ProviderName => "supabase_postgres";

    public string GetScenarioDir(string userId, string scenarioId) => _scratchFiles.GetScenarioDir(userId, scenarioId);
    public string GetMissionsDir(string userId, string scenarioId) => _scratchFiles.GetMissionsDir(userId, scenarioId);
    public string GetReplaysDir(string userId, string scenarioId) => _scratchFiles.GetReplaysDir(userId, scenarioId);
    public string GetGeneratedSpecsDir(string userId, string scenarioId) => _scratchFiles.GetGeneratedSpecsDir(userId, scenarioId);
    /// <summary>Private Storage bucket for mission .scx files: &lt;user&gt;/&lt;scenario&gt;/&lt;file&gt;.</summary>
    public const string MissionsBucket = "missions";

    private static string MissionFolder(string userId, string scenarioId) =>
        $"{LocalFileCampaignStore.SanitizeUserId(userId)}/{StrategicMapEngine.SanitizeId(scenarioId)}";

    /// <summary>
    /// T181: older mission files of a folder, found while the new one went up, to remove once the progress that points
    /// at the new file is saved (<see cref="PruneAfterSave"/>): if that save fails, the saved progress still points at
    /// the old file, and it is still there.
    /// </summary>
    private readonly ConcurrentDictionary<string, (string Keep, List<string> Stale)> _pendingPrune = new(StringComparer.Ordinal);

    /// <summary>
    /// Keeps the file on this instance's disk and uploads it to Storage, so any instance can serve it
    /// later. Only the current mission is kept per scenario: older files in the folder are removed once the
    /// progress that names the new one is saved (T181; before, right after the upload).
    /// A Storage failure is logged and not fatal; the file is still served from this instance.
    /// </summary>
    public long SaveMissionFile(string userId, string scenarioId, string builtScxPath, string fileName)
    {
        long size = _scratchFiles.SaveMissionFile(userId, scenarioId, builtScxPath, fileName);
        if (size == 0) return 0;
        string folder = MissionFolder(userId, scenarioId);
        string name = Path.GetFileName(fileName);
        try
        {
            // T181: the folder's list is read while the file goes up (one round trip, not two); the bucket is made
            // only when the upload says it is missing.
            var listTask = Task.Run(() =>
            {
                try { return _storage.ListFiles(MissionsBucket, folder); }
                catch { return new List<string>(); }   // no bucket yet, or unreadable: nothing to remove this time
            });
            _storage.UploadCreatingBucket(MissionsBucket, $"{folder}/{name}", File.ReadAllBytes(builtScxPath));
            var stale = listTask.GetAwaiter().GetResult()
                .Where(f => !string.Equals(f, name, StringComparison.Ordinal))
                .Select(f => $"{folder}/{f}")
                .ToList();
            if (stale.Count > 0) _pendingPrune[folder] = (name, stale);
            else _pendingPrune.TryRemove(folder, out _);
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[미션 파일] Storage에 저장하지 못했습니다 ({folder}/{name}). 이 서버에 있는 파일로만 내려받을 수 있습니다: {ex.Message}");
        }
        return size;
    }

    /// <summary>
    /// T181: after the progress is saved, removes the folder's older mission files when the saved progress names the
    /// file that went up last. A failure is logged only: the next mission's upload finds the files again.
    /// </summary>
    private void PruneAfterSave(string userId, string scenarioId, string? savedFileName)
    {
        string folder = MissionFolder(userId, scenarioId);
        if (string.IsNullOrEmpty(savedFileName) || !_pendingPrune.TryGetValue(folder, out var p)) return;
        if (!string.Equals(Path.GetFileName(savedFileName), p.Keep, StringComparison.Ordinal)) return;
        if (!((ICollection<KeyValuePair<string, (string, List<string>)>>)_pendingPrune).Remove(new(folder, p))) return;
        try { _storage.Delete(MissionsBucket, p.Stale); }
        catch (Exception ex) { Console.WriteLine($"[미션 파일] 지난 미션 파일을 지우지 못했습니다 ({folder}, 다음 미션 때 다시 지움): {ex.Message}"); }
    }

    /// <summary>This instance's copy first; otherwise fetched from Storage into the scratch folder.</summary>
    public string? ResolveMissionFilePath(string userId, string scenarioId, string safeFileName)
    {
        string? local = _scratchFiles.ResolveMissionFilePath(userId, scenarioId, safeFileName);
        if (local != null) return local;
        try
        {
            byte[]? bytes = _storage.Download(MissionsBucket, $"{MissionFolder(userId, scenarioId)}/{Path.GetFileName(safeFileName)}");
            if (bytes == null) return null;
            string dir = _scratchFiles.GetMissionsDir(userId, scenarioId);
            Directory.CreateDirectory(dir);
            string path = Path.Combine(dir, Path.GetFileName(safeFileName));
            File.WriteAllBytes(path, bytes);
            return path;
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[미션 파일] Storage에서 받지 못했습니다: {ex.Message}");
            return null;
        }
    }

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

    /// <summary>T181: rows read ahead for one request (<see cref="ReadAhead"/>): (table, scenario) → the row's JSON column, or null for no row.</summary>
    private sealed class ReadBatch
    {
        public required string UserId { get; init; }
        public required string Owner { get; init; }   // the store's address, so two stores never share one
        public Dictionary<(string Table, string ScenarioId), JsonNode?> Rows { get; } = new();
        /// <summary>Tables read for every scenario of the account (the list): a scenario not in Rows has no row.</summary>
        public HashSet<string> WholeTables { get; } = new(StringComparer.Ordinal);
        /// <summary>Set by a save or reset of the account, also one on another thread of the request (the object is shared).</summary>
        public volatile bool Dropped;
    }

    private static readonly AsyncLocal<ReadBatch?> Batch = new();

    private sealed class BatchScope : IDisposable
    {
        private readonly ReadBatch? _previous;
        public BatchScope(ReadBatch? previous) => _previous = previous;
        public void Dispose() => Batch.Value = _previous;
    }

    private static readonly (string Table, string Column)[] CampaignTables =
    {
        ("campaign_states", "world_state_json"), ("campaign_choices", "choices_json"), ("campaign_chronicles", "chronicle_json")
    };

    /// <inheritdoc />
    public IDisposable? ReadAhead(string userId, string? scenarioId)
    {
        var previous = Batch.Value;
        var batch = new ReadBatch { UserId = LocalFileCampaignStore.SanitizeUserId(userId), Owner = _supabaseUrl };
        string uid = Uri.EscapeDataString(batch.UserId);
        if (scenarioId == null)
        {
            // every saved progress of the account in one read (war campaigns and tournaments share the table)
            var rows = FetchRows($"campaign_states?user_id=eq.{uid}&select=scenario_id,world_state_json");
            if (rows == null) return null;
            foreach (var row in rows)
                if (row?["scenario_id"]?.GetValue<string>() is string sid)
                    batch.Rows[("campaign_states", sid)] = row["world_state_json"];
            batch.WholeTables.Add("campaign_states");
        }
        else
        {
            // the campaign's three rows at once
            string sid = StrategicMapEngine.SanitizeId(scenarioId);
            string scid = Uri.EscapeDataString(sid);
            var reads = CampaignTables.Select(t => Task.Run(() =>
                (t.Table, Rows: FetchRows($"{t.Table}?user_id=eq.{uid}&scenario_id=eq.{scid}&select={t.Column}&limit=1"), t.Column))).ToArray();
            foreach (var r in reads.Select(x => x.GetAwaiter().GetResult()))
                if (r.Rows != null) batch.Rows[(r.Table, sid)] = r.Rows.Count > 0 ? r.Rows[0]?[r.Column] : null;
        }
        Batch.Value = batch;
        return new BatchScope(previous);
    }

    /// <summary>A PostgREST read's rows, or null when it failed (then each load asks on its own, as before).</summary>
    private JsonArray? FetchRows(string relativeUrl)
    {
        try
        {
            using var req = CreateReq(HttpMethod.Get, relativeUrl);
            using var res = Http.Send(req);
            if (!res.IsSuccessStatusCode) return null;
            return JsonNode.Parse(res.Content.ReadAsStringAsync().GetAwaiter().GetResult())?.AsArray();
        }
        catch { return null; }
    }

    /// <summary>A save or reset of the account: what was read ahead may be old now.</summary>
    private void DropBatch(string userId)
    {
        var b = Batch.Value;
        if (b != null && b.UserId == LocalFileCampaignStore.SanitizeUserId(userId)) b.Dropped = true;
    }

    private JsonNode? FetchSingleJsonField(string table, string column, string userId, string scenarioId)
    {
        var batch = Batch.Value;
        if (batch != null && !batch.Dropped && batch.Owner == _supabaseUrl && batch.UserId == LocalFileCampaignStore.SanitizeUserId(userId))
        {
            string bsid = StrategicMapEngine.SanitizeId(scenarioId);
            if (batch.Rows.TryGetValue((table, bsid), out var cached)) return cached?.DeepClone();
            if (batch.WholeTables.Contains(table)) return null;
        }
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
        DropBatch(userId);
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
        DropBatch(userId);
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
            // T144: a tournament's progress lives in the same column; it is not a war campaign's world
            if (node == null || TournamentRepository.IsTournamentState(node)) return null;
            return node.Deserialize<CampaignWorldState>(JsonOpts);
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
        PruneAfterSave(userId, world.ScenarioId, world.CurrentMission?.FileName);
    }

    /// <summary>
    /// T144: a tournament's progress in the war campaign's table (campaign_states.world_state_json), so the table
    /// does not change. Its object says stateType "tournament"; a row that holds a war world reads as no progress.
    /// </summary>
    public string? LoadTournamentJson(string userId, string scenarioId)
    {
        try
        {
            var node = FetchSingleJsonField("campaign_states", "world_state_json", userId, scenarioId);
            return node != null && TournamentRepository.IsTournamentState(node) ? node.ToJsonString() : null;
        }
        catch
        {
            return null;
        }
    }

    public void SaveTournamentJson(string userId, string scenarioId, string json)
    {
        var node = JsonNode.Parse(json)!;
        string? file = node["currentMission"]?["fileName"] is JsonValue fv && fv.TryGetValue<string>(out var f) ? f : null;
        UpsertJsonRow("campaign_states", "world_state_json", userId, scenarioId, node);
        PruneAfterSave(userId, scenarioId, file);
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
        // T181: the three rows and the mission files at once (each on its own, a failure of one does not stop the rest)
        string folder = MissionFolder(userId, scenarioId);
        _pendingPrune.TryRemove(folder, out _);
        var work = CampaignTables.Select(t => Task.Run(() => { try { DeleteRow(t.Table, userId, scenarioId); } catch { } }))
            .Append(Task.Run(() =>
            {
                try { _storage.Delete(MissionsBucket, _storage.ListFiles(MissionsBucket, folder).Select(f => $"{folder}/{f}")); }
                catch { }
            }))
            .ToArray();
        Task.WaitAll(work);
        DropBatch(userId);
        return _scratchFiles.ResetScenario(userId, scenarioId) + 3;
    }
}
