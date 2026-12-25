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
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace ScxTool;

// Mission file names, deploy folders, building and storing a mission, log labels and the live battlefield file (T067: split from CampaignServer.cs).
public static partial class CampaignServer
{
    /// <summary>
    /// Mission file name: the mission's place in the campaign, the player's race and the mission type, e.g.
    /// EP01_Zerg_Assassination.scx, EP02_Terran_ResourceQuota.scx (T030). Each scenario has its own Maps
    /// folder (<see cref="ScenarioDeployFolder"/>), so the name needs no scenario mark any more.
    /// Files made before keep their names (EP01_M01_..., TAROS_IV_EP01_M01_...): downloads and resets look
    /// them up by the name stored with the mission and in the deploy record.
    /// </summary>
    internal static string MissionFileName(int episode, string race, string missionType) =>
        $"EP{Math.Clamp(episode, 1, 99):D2}_{PascalWord(race, "Terran")}_{PascalWord(missionType, "Mission")}.scx";

    /// <summary>"resource_quota" → "ResourceQuota"; letters and digits only.</summary>
    private static string PascalWord(string? text, string fallback)
    {
        var sb = new StringBuilder();
        foreach (string part in (text ?? "").Split(new[] { '_', '-', ' ' }, StringSplitOptions.RemoveEmptyEntries))
        {
            string clean = new string(part.Where(c => c is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or >= '0' and <= '9').ToArray());
            if (clean.Length > 0) sb.Append(char.ToUpperInvariant(clean[0])).Append(clean[1..].ToLowerInvariant());
        }
        return sb.Length == 0 ? fallback : sb.ToString();
    }

    /// <summary>
    /// Which mission of the campaign this is: one more than the victories so far, across race changes
    /// (a defeat is retried under the same number). At least <paramref name="atLeast"/>.
    /// </summary>
    internal static int EpisodeNumber(CampaignWorldState world, int atLeast = 1) =>
        Math.Max(atLeast, world.History.Count(h => h.Outcome.StartsWith("승리", StringComparison.Ordinal)) + 1);

    /// <summary>The Maps sub-folder every mission went to before T030, for all scenarios.</summary>
    internal const string LegacyDeployFolder = "TarosIV_Campaign";
    internal const string DeployFolderPrefix = "SCInfinity_";

    /// <summary>
    /// The scenario's Maps sub-folder (T030): the scenario's deployFolder when it has one, else
    /// "SCInfinity_" and its id in parts, each capitalised, Roman numerals in capitals:
    /// taros_iv → SCInfinity_TarosIV, earth_invasion → SCInfinity_EarthInvasion.
    /// The DeployFolderName setting is no longer used: with one folder for every scenario the new names
    /// (no scenario mark) would overwrite each other.
    /// </summary>
    internal static string ScenarioDeployFolder(ScenarioDefinition? sc, string scenarioId)
    {
        string? own = sc?.DeployFolder;
        if (!string.IsNullOrWhiteSpace(own))
        {
            string clean = new string(own.Trim().Where(c => !Path.GetInvalidFileNameChars().Contains(c)).ToArray()).Trim('.', ' ');
            if (clean.Length > 0) return clean;
        }
        var sb = new StringBuilder(DeployFolderPrefix);
        foreach (string part in (sc?.Id ?? scenarioId ?? "").Split(new[] { '_', '-', ' ' }, StringSplitOptions.RemoveEmptyEntries))
        {
            string clean = new string(part.Where(char.IsLetterOrDigit).ToArray());
            if (clean.Length == 0) continue;
            sb.Append(RomanNumeral.IsMatch(clean) ? clean.ToUpperInvariant()
                : char.ToUpperInvariant(clean[0]) + clean[1..].ToLowerInvariant());
        }
        return sb.Length == DeployFolderPrefix.Length ? DeployFolderPrefix + "Campaign" : sb.ToString();
    }

    private static readonly System.Text.RegularExpressions.Regex RomanNumeral =
        new("^(?=[ivxlcdm])m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$",
            System.Text.RegularExpressions.RegexOptions.IgnoreCase);

    private static bool IsOurDeployFolder(string folderName) =>
        folderName.StartsWith(DeployFolderPrefix, StringComparison.OrdinalIgnoreCase)
        || folderName.Equals(LegacyDeployFolder, StringComparison.OrdinalIgnoreCase);

    private static string BuildMissionDownloadUrl(string scenarioId, string fileName) =>
        $"/api/missions/download?scenarioId={Uri.EscapeDataString(StrategicMapEngine.SanitizeId(scenarioId))}&file={Uri.EscapeDataString(Path.GetFileName(fileName))}";

    /// <summary>
    /// Builds a mission .scx in a folder used by this request only (output/building/<random>/), keeps it in
    /// the player's store, then deletes the build folder. Two players making the same mission number, race
    /// and type at the same moment no longer write the same file in a shared output/ folder.
    /// </summary>
    private static (Dictionary<int, string> Corners, long Size) BuildAndStoreMission(
        string workspaceRoot, string userId, string scenarioId, MissionSpecBuilder.MissionSpec spec,
        string baseMapsDir, string? wavDir, string? deployDir, string fileName, IReadOnlyList<string>? recentMaps = null)
    {
        // A Storage pool map is downloaded the first time it is used. If that fails, the mission is built
        // on one of our original maps with the same tileset instead of failing (T022).
        if (OnlineMapPool.IsCacheDir(workspaceRoot, baseMapsDir) && !OnlineMapPool.EnsureMap(workspaceRoot, spec.BaseMap))
        {
            string originalDir = Path.Combine(workspaceRoot, "base_maps", "original");
            string? tileset = BaseMapCatalog.Load(baseMapsDir)?.Maps.FirstOrDefault(m => m.File == spec.BaseMap)?.Tileset;
            string stand = PickStandInOriginal(originalDir, tileset, recentMaps);
            Console.WriteLine($"[맵 풀] {spec.BaseMap}을 받지 못해 오리지널 맵 {stand}로 미션을 만듭니다.");
            spec.BaseMap = stand;
            baseMapsDir = originalDir;
        }
        // A base map StarCraft opens but our reader cannot (protected maps with bogus header or CHK section
        // sizes, such as Arcadia II 2.02) would end the request with a 500. Build on a stand-in instead.
        if (!CanReadBaseMap(Path.Combine(baseMapsDir, spec.BaseMap), out string? readError))
        {
            UnreadableMaps[spec.BaseMap] = readError ?? "";
            string originalDir = Path.Combine(workspaceRoot, "base_maps", "original");
            string? tileset = BaseMapCatalog.Load(baseMapsDir)?.Maps.FirstOrDefault(m => m.File == spec.BaseMap)?.Tileset;
            var avoid = (recentMaps ?? Array.Empty<string>()).Append(spec.BaseMap).ToList();
            string stand = PickStandInOriginal(originalDir, tileset, avoid);
            Console.WriteLine($"[맵 선택] 기본 맵 {spec.BaseMap}을 읽을 수 없어({readError}) 오리지널 맵 {stand}로 미션을 만듭니다.");
            spec.BaseMap = stand;
            baseMapsDir = originalDir;
        }
        string buildDir = Path.Combine(workspaceRoot, "output", "building", Guid.NewGuid().ToString("N"));
        try
        {
            var (builtPath, corners) = MissionSpecBuilder.BuildFromSpec(
                spec, baseMapsDir, buildDir, wavDir: wavDir, deployDir: null, randomizeCorners: true);
            // Copied and recorded in one step, so a reset of another account (which may remove the folder, T036)
            // never comes between them.
            if (deployDir != null)
                DeployedMissionLog.Deploy(workspaceRoot, userId, scenarioId, deployDir, builtPath);
            return (corners, MirrorMissionToScenarioStore(workspaceRoot, userId, scenarioId, builtPath, fileName));
        }
        finally
        {
            try { if (Directory.Exists(buildDir)) Directory.Delete(buildDir, recursive: true); }
            catch (Exception ex) { Console.WriteLine($"[미션 파일] 임시 폴더를 지우지 못했습니다 ({buildDir}): {ex.Message}"); }
        }
    }

    // Local mode: campaign/ folder. Online with Supabase: also the private "missions" Storage bucket.
    private static long MirrorMissionToScenarioStore(string workspaceRoot, string userId, string scenarioId, string builtScxPath, string fileName) =>
        StrategicMapEngine.GetStore(workspaceRoot).SaveMissionFile(userId, scenarioId, builtScxPath, fileName);

    private static byte[] ReadRequestBytesLimited(Stream stream, int maxBytes)
    {
        using var ms = new MemoryStream();
        byte[] buffer = new byte[65536];
        int read;
        int total = 0;
        while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
        {
            total += read;
            if (total > maxBytes)
                throw new InvalidDataException($"업로드 파일 크기가 허용 한도({maxBytes / (1024 * 1024)}MB)를 초과했습니다.");
            ms.Write(buffer, 0, read);
        }
        return ms.ToArray();
    }

    /// <summary>
    /// The StarCraft campaign folder inside Maps, created if needed. The Maps folder itself is never
    /// created: if it is missing, StarCraft is not installed there (or the setting is wrong), so the
    /// mission stays in output/ and the warning says why.
    /// </summary>
    private static string? TryEnsureDeployDir(ServerSettings s, string deployDir, out string? warning)
    {
        warning = null;
        if (!Directory.Exists(s.MapsPath))
        {
            warning = $"StarCraft Maps 폴더({s.MapsPath})가 없어 미션을 StarCraft에 복사하지 못했습니다 (화면에서 내려받기는 됩니다). 환경 설정에서 StarCraft의 Maps 폴더를 지정해 주세요.";
            Console.WriteLine($"[WARN] {warning}");
            return null;
        }
        try
        {
            Directory.CreateDirectory(deployDir);
            return deployDir;
        }
        catch (Exception ex)
        {
            warning = $"맵 배포 폴더({deployDir})에 접근할 수 없어 미션을 StarCraft에 복사하지 못했습니다 (화면에서 내려받기는 됩니다): {ex.Message}";
            Console.WriteLine($"[WARN] {warning}");
            return null;
        }
    }

    private static Dictionary<int, string> CreateSimulatedCorners(IEnumerable<MissionSpecBuilder.PlayerSpec> players)
    {
        string[] corners = { "SW", "NW", "NE", "SE" };
        for (int i = corners.Length - 1; i > 0; i--)
        {
            int j = Random.Shared.Next(i + 1);
            (corners[i], corners[j]) = (corners[j], corners[i]);
        }
        var result = new Dictionary<int, string>();
        int idx = 0;
        foreach (var p in players)
        {
            result[p.Slot] = corners[idx % corners.Length];
            idx++;
        }
        return result;
    }

    // Readable values for debug/perf logs (instead of True/False).
    /// <summary>The AI quality tier for a log line (T104; T163: three tiers): "AI 품질=없음", "AI 품질=낮음" or
    /// "AI 품질=높음", with "(AI 미설정)" when low or high is asked but no provider or key answers.</summary>
    private static string AiQualityLabel(ServerSettings s)
    {
        string tier = AiQuality.Of(s) switch { AiQuality.None => "없음", AiQuality.Low => "낮음", _ => "높음" };
        bool noAi = AiMissionDirector.NormalizeProvider(s.AiProvider) == "none" && AiQuality.Of(s) != AiQuality.None;
        return $"AI 품질={tier}{(noAi ? "(AI 미설정)" : "")}";
    }

    /// <summary>
    /// One AI call for a log line (T104): "미션 브리핑=4-helium(생각 low)", "전황 분석=3.5-flash-lite(생각 없음)", or "=내장"
    /// when the built-in logic answered. The thinking level is the one the tier sends for that call (T102).
    /// </summary>
    private static string AiCallLabel(string name, bool usedAi, string? model, ServerSettings s, AiQuality.Use use)
    {
        if (!usedAi) return $"{name}=내장";
        string m = string.IsNullOrWhiteSpace(model) ? "모델 미상" : model.Trim();
        if (m.StartsWith("gemini-", StringComparison.OrdinalIgnoreCase)) m = m["gemini-".Length..];
        string th = AiQuality.For(s, use).Thinking;
        return $"{name}={m}({(th == "none" ? "생각 없음" : "생각 " + th)})";
    }

    /// <summary>
    /// The mission briefing's part of a log line (T105): the call as <see cref="AiCallLabel"/> writes it, then
    /// " 재요청" when it was asked for twice, "(고침)" when the server mended the script, or " → 기본 대본(검사 탈락)"
    /// when the script failed the check and the built-in one went in.
    /// </summary>
    private static string MissionCallLabel(AiMissionDirector.AiGenerationResult r, ServerSettings s)
    {
        string label = AiCallLabel("미션 브리핑", r.UsedAi, r.Model, s, AiQuality.Use.Mission);
        if (!r.UsedAi) return label;
        if (r.Retried) label += " 재요청";
        return r.ScriptOutcome switch
        {
            "fixed" => label + "(고침)",
            "fallback" => label + " → 기본 대본(검사 탈락)",
            _ => label
        };
    }

    private static string MapLogLabel(bool simulated) =>
        simulated ? "생략(베이스 맵 없음 · 디버그 모의 진행)" : "실제 .scx 생성";

    /// <summary>
    /// The last battle result shown on the battlefield panel, one file per account (T035): the local player keeps
    /// campaign/live_battlefield.json, other accounts have their own under campaign/users. Every read, write and delete
    /// goes through <see cref="LiveBattlefieldLock"/>, so two requests never open the file at once.
    /// </summary>
    internal static string LiveBattlefieldPath(string workspaceRoot, string userId) =>
        !IsOnlineCloudMode && userId == LocalFileCampaignStore.DefaultLocalUserId
            ? Path.Combine(workspaceRoot, "campaign", "live_battlefield.json")
            : Path.Combine(workspaceRoot, "campaign", "users", LocalFileCampaignStore.SanitizeUserId(userId), "live_battlefield.json");

    private static readonly object LiveBattlefieldLock = new();

    private static void WriteLiveBattlefield(string path, JsonObject snapshot)
    {
        lock (LiveBattlefieldLock)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllText(path, snapshot.ToJsonString(PrettyJson), Encoding.UTF8);
        }
    }

    private static JsonObject? ReadLiveBattlefield(string path)
    {
        lock (LiveBattlefieldLock)
        {
            if (!File.Exists(path)) return null;
            try { return JsonNode.Parse(File.ReadAllText(path, Encoding.UTF8))?.AsObject(); }
            catch { return null; }
        }
    }

    private static bool DeleteLiveBattlefield(string path)
    {
        lock (LiveBattlefieldLock)
        {
            if (!File.Exists(path)) return false;
            try { File.Delete(path); return true; } catch { return false; }
        }
    }
}
