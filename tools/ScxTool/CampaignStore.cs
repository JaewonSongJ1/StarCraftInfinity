using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization.Metadata;

namespace ScxTool;

/// <summary>
/// Section 4: Storage abstraction decoupling campaign state persistence from local files.
/// Enables a single codebase to run locally (LocalFileCampaignStore) or online with
/// multi-user isolation (and plug in PostgresCampaignStore in Section 5).
/// </summary>
public interface ICampaignStore
{
    string ProviderName { get; }

    string GetScenarioDir(string userId, string scenarioId);
    string GetMissionsDir(string userId, string scenarioId);
    string GetReplaysDir(string userId, string scenarioId);
    string GetGeneratedSpecsDir(string userId, string scenarioId);

    CampaignWorldState? LoadWorldState(string userId, string scenarioId);
    void SaveWorldState(string userId, CampaignWorldState world);

    PlayerChoiceLedger LoadChoices(string userId, string scenarioId);
    void SaveChoices(string userId, PlayerChoiceLedger ledger);

    WarChronicle LoadChronicle(string userId, string scenarioId);
    void SaveChronicle(string userId, WarChronicle chronicle);

    /// <summary>
    /// T144: a tournament's saved progress as JSON (TournamentState), or null. A tournament scenario has its own id,
    /// so it never shares a save with a war campaign.
    /// </summary>
    string? LoadTournamentJson(string userId, string scenarioId);
    void SaveTournamentJson(string userId, string scenarioId, string json);

    /// <summary>Keeps a freshly built mission file for later download; returns its size in bytes (0 if the build is missing).</summary>
    long SaveMissionFile(string userId, string scenarioId, string builtScxPath, string fileName);
    string? ResolveMissionFilePath(string userId, string scenarioId, string safeFileName);
    int ResetScenario(string userId, string scenarioId);

    /// <summary>
    /// T181: reads ahead, in one go, what the request is about to load one by one: with a scenario, its world state,
    /// choices and chronicle at once; without, every saved progress of the account (the scenario list). The loads
    /// inside the returned scope answer from that read; a save or reset in the scope drops it. Null when there is
    /// nothing to gain (local files).
    /// </summary>
    IDisposable? ReadAhead(string userId, string? scenarioId) => null;
}

public sealed class LocalFileCampaignStore : ICampaignStore
{
    public const string DefaultLocalUserId = "local";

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

    private readonly string _workspaceRoot;

    public LocalFileCampaignStore(string workspaceRoot)
    {
        _workspaceRoot = workspaceRoot;
    }

    public string ProviderName => "local_file";

    public static string SanitizeUserId(string? userId)
    {
        if (string.IsNullOrWhiteSpace(userId)) return DefaultLocalUserId;
        string clean = new string(userId.Trim().Where(c => char.IsLetterOrDigit(c) || c == '_' || c == '-').Take(64).ToArray());
        return string.IsNullOrWhiteSpace(clean) ? DefaultLocalUserId : clean.ToLowerInvariant();
    }

    public string GetScenarioDir(string userId, string scenarioId)
    {
        string safeUser = SanitizeUserId(userId);
        string safeSc = StrategicMapEngine.SanitizeId(scenarioId);
        // Preserve exact legacy path for default single-user local mode
        if (safeUser == DefaultLocalUserId)
            return Path.Combine(_workspaceRoot, "campaign", "scenarios", safeSc);
        return Path.Combine(_workspaceRoot, "campaign", "users", safeUser, "scenarios", safeSc);
    }

    public string GetMissionsDir(string userId, string scenarioId) =>
        Path.Combine(GetScenarioDir(userId, scenarioId), "missions");

    public string GetReplaysDir(string userId, string scenarioId) =>
        Path.Combine(GetScenarioDir(userId, scenarioId), "replays");

    public string GetGeneratedSpecsDir(string userId, string scenarioId) =>
        Path.Combine(GetScenarioDir(userId, scenarioId), "generated_specs");

    private string GetWorldPath(string userId, string scenarioId) =>
        Path.Combine(GetScenarioDir(userId, scenarioId), "world_state.json");

    private string GetChoicesPath(string userId, string scenarioId) =>
        Path.Combine(GetScenarioDir(userId, scenarioId), "player_choices.json");

    private string GetChroniclePath(string userId, string scenarioId) =>
        Path.Combine(GetScenarioDir(userId, scenarioId), "war_chronicle.json");

    public CampaignWorldState? LoadWorldState(string userId, string scenarioId)
    {
        string path = GetWorldPath(userId, scenarioId);
        if (!File.Exists(path)) return null;
        try
        {
            string text = File.ReadAllText(path, Encoding.UTF8);
            if (TournamentRepository.IsTournamentState(System.Text.Json.Nodes.JsonNode.Parse(text))) return null;   // T144
            return JsonSerializer.Deserialize<CampaignWorldState>(text, ReadJson);
        }
        catch
        {
            return null;
        }
    }

    public void SaveWorldState(string userId, CampaignWorldState world)
    {
        string path = GetWorldPath(userId, world.ScenarioId);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        world.UpdatedAtUtc = DateTime.UtcNow.ToString("o");
        File.WriteAllText(path, JsonSerializer.Serialize(world, PrettyJson), Utf8NoBom);
    }

    public PlayerChoiceLedger LoadChoices(string userId, string scenarioId)
    {
        string path = GetChoicesPath(userId, scenarioId);
        if (File.Exists(path))
        {
            try
            {
                var parsed = JsonSerializer.Deserialize<PlayerChoiceLedger>(File.ReadAllText(path, Encoding.UTF8), ReadJson);
                if (parsed != null) return parsed;
            }
            catch { }
        }
        return new PlayerChoiceLedger { ScenarioId = StrategicMapEngine.SanitizeId(scenarioId) };
    }

    public void SaveChoices(string userId, PlayerChoiceLedger ledger)
    {
        string path = GetChoicesPath(userId, ledger.ScenarioId);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, JsonSerializer.Serialize(ledger, PrettyJson), Utf8NoBom);
    }

    public WarChronicle LoadChronicle(string userId, string scenarioId)
    {
        string path = GetChroniclePath(userId, scenarioId);
        if (File.Exists(path))
        {
            try
            {
                var parsed = JsonSerializer.Deserialize<WarChronicle>(File.ReadAllText(path, Encoding.UTF8), ReadJson);
                if (parsed != null) return parsed;
            }
            catch { }
        }
        return new WarChronicle { ScenarioId = StrategicMapEngine.SanitizeId(scenarioId) };
    }

    public void SaveChronicle(string userId, WarChronicle chronicle)
    {
        string path = GetChroniclePath(userId, chronicle.ScenarioId);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, JsonSerializer.Serialize(chronicle, PrettyJson), Utf8NoBom);
    }

    private string GetTournamentPath(string userId, string scenarioId) =>
        Path.Combine(GetScenarioDir(userId, scenarioId), "tournament_state.json");

    public string? LoadTournamentJson(string userId, string scenarioId)
    {
        string path = GetTournamentPath(userId, scenarioId);
        try { return File.Exists(path) ? File.ReadAllText(path, Encoding.UTF8) : null; }
        catch (IOException) { return null; }
    }

    public void SaveTournamentJson(string userId, string scenarioId, string json)
    {
        string path = GetTournamentPath(userId, scenarioId);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, json, Utf8NoBom);
    }

    public long SaveMissionFile(string userId, string scenarioId, string builtScxPath, string fileName)
    {
        if (!File.Exists(builtScxPath)) return 0;
        string dir = GetMissionsDir(userId, scenarioId);
        Directory.CreateDirectory(dir);
        string dest = Path.Combine(dir, Path.GetFileName(fileName));
        File.Copy(builtScxPath, dest, overwrite: true);
        return new FileInfo(dest).Length;
    }

    public string? ResolveMissionFilePath(string userId, string scenarioId, string safeFileName)
    {
        string scPath = Path.Combine(GetMissionsDir(userId, scenarioId), safeFileName);
        if (File.Exists(scPath)) return scPath;
        if (SanitizeUserId(userId) == DefaultLocalUserId)
        {
            string outPath = Path.Combine(_workspaceRoot, "output", safeFileName);
            if (File.Exists(outPath)) return outPath;
        }
        return null;
    }

    public int ResetScenario(string userId, string scenarioId)
    {
        string dir = GetScenarioDir(userId, scenarioId);
        if (!Directory.Exists(dir)) return 0;
        int count = Directory.GetFiles(dir, "*", SearchOption.AllDirectories).Length;
        try { Directory.Delete(dir, recursive: true); } catch { }
        return count;
    }
}
