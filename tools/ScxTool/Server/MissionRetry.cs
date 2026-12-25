using System;
using System.IO;
using System.Linq;
using System.Text.Json;

namespace ScxTool;

public static partial class CampaignServer
{
    /// <summary>
    /// T182: a war mission lost is made again with other starts for the retry: the same saved spec (map, objectives,
    /// briefing, enemy sides and strength; no AI call, nothing of the day's limit), the corners drawn again away from the
    /// last attempt's. The briefing never says where a side starts (written before the build; clock tokens removed, T027),
    /// so every mission type can be made again. False (and the same file kept) when the spec or the base map is not on
    /// this server (online, a spec is kept on the instance's disk only) or the build fails.
    /// </summary>
    private static bool TryRebuildMissionWithNewStarts(string workspaceRoot, string userId, ServerSettings settings,
        ScenarioDefinition scDef, CampaignWorldState world, out string note)
    {
        note = "";
        var cm = world.CurrentMission;
        if (cm == null || string.IsNullOrWhiteSpace(cm.Id) || string.IsNullOrWhiteSpace(cm.FileName) || string.IsNullOrWhiteSpace(cm.BaseMap))
        { note = "미션 정보 없음"; return false; }
        string race = string.IsNullOrWhiteSpace(cm.Race) ? world.PlayerRace : cm.Race;
        string specPath = Path.Combine(StrategicMapEngine.GetStore(workspaceRoot).GetGeneratedSpecsDir(userId, scDef.Id), $"{cm.Id}_{race}.json");
        if (!File.Exists(specPath)) { note = "저장된 스펙 없음"; return false; }

        // the base map the mission was built on (a stand-in original map when the pool's was not there, T022)
        var (poolDir, _, _) = FindBaseMaps(workspaceRoot, settings);
        string originalDir = Path.Combine(workspaceRoot, "base_maps", "original");
        string? mapsDir = null;
        if (poolDir != null && OnlineMapPool.IsCacheDir(workspaceRoot, poolDir) && !File.Exists(Path.Combine(poolDir, cm.BaseMap)))
            OnlineMapPool.EnsureMap(workspaceRoot, cm.BaseMap);
        foreach (string? dir in new[] { poolDir, originalDir })
            if (dir != null && File.Exists(Path.Combine(dir, cm.BaseMap))) { mapsDir = dir; break; }
        if (mapsDir == null) { note = $"기본 맵 {cm.BaseMap} 없음"; return false; }

        string buildDir = Path.Combine(workspaceRoot, "output", "building", Guid.NewGuid().ToString("N"));
        try
        {
            var spec = JsonSerializer.Deserialize<MissionSpecBuilder.MissionSpec>(File.ReadAllText(specPath),
                new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
            if (spec == null) { note = "스펙을 읽지 못함"; return false; }
            spec.BaseMap = cm.BaseMap;
            spec.OutputFile = cm.FileName;
            // the briefing's voices of the first build, when they are still here (local mode)
            string wav = Path.Combine(workspaceRoot, "work", "wav", cm.Id);
            string? wavDir = world.EnableVoice && Directory.Exists(wav) && Directory.EnumerateFiles(wav, "*.wav").Any() ? wav : null;
            string? deployDir = null;
            if (!IsOnlineCloudMode)
                deployDir = TryEnsureDeployDir(settings, GetDeployDir(settings, ScenarioDeployFolder(scDef, scDef.Id)), out _);

            var saved = Console.Out;
            string builtPath;
            System.Collections.Generic.Dictionary<int, string> corners;
            Console.SetOut(TextWriter.Null);   // the builder's step log is long; the server log keeps one line
            try
            {
                (builtPath, corners) = MissionSpecBuilder.BuildFromSpec(spec, mapsDir, buildDir, wavDir: wavDir, deployDir: null,
                    randomizeCorners: true, avoidCorners: cm.AssignedCorners);
            }
            finally { Console.SetOut(saved); }
            // the new file under the same name: the player's own store and Maps folder only (another account's are never touched)
            if (deployDir != null) DeployedMissionLog.Deploy(workspaceRoot, userId, scDef.Id, deployDir, builtPath);
            cm.ScxSizeBytes = MirrorMissionToScenarioStore(workspaceRoot, userId, scDef.Id, builtPath, cm.FileName);
            string before = string.Join(",", cm.AssignedCorners.OrderBy(kv => kv.Key).Select(kv => $"P{kv.Key + 1}:{kv.Value}"));
            cm.AssignedCorners = corners;
            cm.StartClock = MissionSpecBuilder.CornerToClockLabel(corners.GetValueOrDefault(0, "SW"));
            cm.GeneratedAtUtc = DateTime.UtcNow.ToString("o");
            note = $"{before} → {string.Join(",", corners.OrderBy(kv => kv.Key).Select(kv => $"P{kv.Key + 1}:{kv.Value}"))}";
            return true;
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            note = ex.Message;
            return false;
        }
        finally
        {
            try { if (Directory.Exists(buildDir)) Directory.Delete(buildDir, recursive: true); } catch { }
        }
    }
}
