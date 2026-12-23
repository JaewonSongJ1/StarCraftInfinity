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

    /// <summary>
    /// The record, empty when there is none yet. Null when it exists but cannot be read (T035): then nobody knows
    /// which files are whose, so nothing is deleted and the file is not overwritten (that would lose every other
    /// account's entries); the player or an operator fixes or removes it.
    /// </summary>
    private static List<Entry>? Load(string path)
    {
        try
        {
            if (!File.Exists(path)) return new();
            return JsonSerializer.Deserialize<List<Entry>>(File.ReadAllText(path, Encoding.UTF8)) ?? new();
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[WARN] 배포 기록({path})을 읽지 못했습니다. 기록을 고치거나 지울 때까지 미션 파일과 폴더를 지우지 않습니다: {ex.Message}");
            return null;
        }
    }

    private static void Save(string path, List<Entry> entries)
    {
        // Written to a temporary file and then moved over the record: a PC that turns off while writing keeps the
        // old record whole, not a cut one that reset could never read again (T035 review).
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        string temp = path + ".tmp";
        using (var fs = new FileStream(temp, FileMode.Create, FileAccess.Write, FileShare.None))
        {
            byte[] bytes = new UTF8Encoding(false).GetBytes(JsonSerializer.Serialize(entries, Json));
            fs.Write(bytes, 0, bytes.Length);
            fs.Flush(true); // on the disk before the move, not only in the OS cache (T050, from the T035 review)
        }
        File.Move(temp, path, overwrite: true);
    }

    private static bool Same(string a, string b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// Copies a built mission into the scenario's Maps folder (made again if a reset removed it) and records
    /// it, both under the record's lock: a reset removing the folder (T036) waits until the file is recorded.
    /// </summary>
    public static void Deploy(string workspaceRoot, string userId, string scenarioId, string deployDir, string builtPath)
    {
        lock (Gate)
        {
            string fileName = Path.GetFileName(builtPath);
            try
            {
                Directory.CreateDirectory(deployDir);
                File.Copy(builtPath, Path.Combine(deployDir, fileName), overwrite: true);
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[WARN] 미션을 Maps 폴더({deployDir})에 복사하지 못했습니다: {ex.Message}");
                return;
            }
            Record(workspaceRoot, userId, scenarioId, deployDir, fileName);
        }
    }

    public static void Record(string workspaceRoot, string userId, string scenarioId, string deployDir, string fileName)
    {
        lock (Gate)
        {
            string path = LogPath(workspaceRoot);
            var entries = Load(path);
            if (entries == null) return;   // unreadable: keep it as it is, the file stays unrecorded (never deleted)
            if (entries.Any(e => Same(e.UserId, userId) && Same(e.ScenarioId, scenarioId)
                                 && Same(e.DeployDir, deployDir) && Same(e.FileName, fileName)))
                return;
            entries.Add(new Entry { UserId = userId, ScenarioId = scenarioId, DeployDir = deployDir, FileName = fileName });
            Save(path, entries);
        }
    }

    private static readonly System.Text.RegularExpressions.Regex MissionFileName =
        new(@"^EP\d{2,}_[^\\/]*\.scx$", System.Text.RegularExpressions.RegexOptions.IgnoreCase);

    /// <summary>
    /// After a reset (T036): removes the scenario's own Maps folder when nothing but our mission files
    /// (EP##_*.scx) is left in it and no other account's record points into it. A folder with any other
    /// file or a sub-folder is kept, and so is the folder every scenario shared before T030.
    /// Returns the mission files deleted with it.
    /// </summary>
    public static int RemoveScenarioFolder(string workspaceRoot, string deployDir)
    {
        lock (Gate)
        {
            try
            {
                if (!Directory.Exists(deployDir)) return 0;
                string name = Path.GetFileName(Path.TrimEndingDirectorySeparator(deployDir));
                if (name.Length == 0 || Same(name, CampaignServer.LegacyDeployFolder)) return 0;
                if (Directory.EnumerateDirectories(deployDir).Any()) return 0;
                var files = Directory.GetFiles(deployDir);
                if (files.Any(f => !MissionFileName.IsMatch(Path.GetFileName(f)))) return 0;
                var full = Path.GetFullPath(deployDir);
                var entries = Load(LogPath(workspaceRoot));
                if (entries == null) return 0;   // unreadable record: another account's files may be in there
                if (entries.Any(e => Same(Path.GetFullPath(e.DeployDir).TrimEnd('\\', '/'), full.TrimEnd('\\', '/')))) return 0;
                foreach (var f in files) File.Delete(f);
                Directory.Delete(deployDir);
                return files.Length;
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[WARN] 시나리오 폴더({deployDir})를 지우지 못했습니다: {ex.Message}");
                return 0;
            }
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
            if (entries == null) return 0;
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
