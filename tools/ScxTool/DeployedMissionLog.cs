using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;

namespace ScxTool;

/// <summary>
/// Remembers which mission files the local build copied into the StarCraft Maps deploy folder, per
/// account and scenario (T018). Each scenario has its own Maps folder since T030 (SCInfinity_ and its id; before,
/// Maps/TarosIV_Campaign was shared by every scenario); each entry keeps the folder it went to,
/// so a reset deletes only the files this record lists for that scenario, never "*.scx".
/// Kept in the workspace (campaign/deployed_missions.json), not in the player's Maps folder.
/// </summary>
public static class DeployedMissionLog
{
    public sealed class Entry
    {
        public string UserId { get; set; } = "";
        public string ScenarioId { get; set; } = "";
        public string DeployDir { get; set; } = "";
        public string FileName { get; set; } = "";
    }

    private static readonly object Gate = new();
    private static readonly JsonSerializerOptions Json = new() { WriteIndented = true };

    private static string LogPath(string workspaceRoot) =>
        Path.Combine(workspaceRoot, "campaign", "deployed_missions.json");

    private static List<Entry> Load(string path)
    {
        try
        {
            if (File.Exists(path))
                return JsonSerializer.Deserialize<List<Entry>>(File.ReadAllText(path, Encoding.UTF8)) ?? new();
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[WARN] 배포 기록({path})을 읽지 못해 새로 시작합니다: {ex.Message}");
        }
        return new();
    }

    private static void Save(string path, List<Entry> entries)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, JsonSerializer.Serialize(entries, Json), new UTF8Encoding(false));
    }

    private static bool Same(string a, string b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    public static void Record(string workspaceRoot, string userId, string scenarioId, string deployDir, string fileName)
    {
        lock (Gate)
        {
            string path = LogPath(workspaceRoot);
            var entries = Load(path);
            if (entries.Any(e => Same(e.UserId, userId) && Same(e.ScenarioId, scenarioId)
                                 && Same(e.DeployDir, deployDir) && Same(e.FileName, fileName)))
                return;
            entries.Add(new Entry { UserId = userId, ScenarioId = scenarioId, DeployDir = deployDir, FileName = fileName });
            Save(path, entries);
        }
    }

    /// <summary>
    /// Deletes the deployed files recorded for this account and scenario (every scenario when
    /// scenarioId is null) and forgets them. A file another account or scenario also recorded under
    /// the same name is left in place, since it now holds that one's mission. Returns files deleted.
    /// </summary>
    public static int DeleteFor(string workspaceRoot, string userId, string? scenarioId)
    {
        lock (Gate)
        {
            string path = LogPath(workspaceRoot);
            var entries = Load(path);
            var mine = entries.Where(e => Same(e.UserId, userId)
                                          && (scenarioId == null || Same(e.ScenarioId, scenarioId))).ToList();
            if (mine.Count == 0) return 0;
            var rest = entries.Except(mine).ToList();

            int deleted = 0;
            foreach (var e in mine)
            {
                bool sharedWithOther = rest.Any(o => Same(o.DeployDir, e.DeployDir) && Same(o.FileName, e.FileName));
                if (sharedWithOther) continue;
                string file = Path.Combine(e.DeployDir, e.FileName);
                try
                {
                    if (File.Exists(file)) { File.Delete(file); deleted++; }
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[WARN] 배포한 미션 파일({file})을 지우지 못했습니다: {ex.Message}");
                }
            }
            Save(path, rest);
            return deleted;
        }
    }
}
