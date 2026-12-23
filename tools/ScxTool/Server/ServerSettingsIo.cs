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

// Settings file, default folders and the app version (T067: split from CampaignServer.cs).
public static partial class CampaignServer
{
    private static string? _appVersion;

    /// <summary>App version from client/version.js (single source shared with the client and PatchNote).</summary>
    private static string GetAppVersion(string workspaceRoot)
    {
        if (_appVersion != null) return _appVersion;
        string version = "0.0.0";
        try
        {
            string file = Path.Combine(workspaceRoot, "client", "version.js");
            if (File.Exists(file))
            {
                var m = System.Text.RegularExpressions.Regex.Match(File.ReadAllText(file), "SCI_VERSION\\s*=\\s*\"([^\"]+)\"");
                if (m.Success) version = m.Groups[1].Value;
            }
        }
        catch (IOException) { }
        _appVersion = version;
        return version;
    }

    private static string GetDefaultInstallDir()
    {
        string[] candidates =
        {
            @"C:\Program Files (x86)\StarCraft",
            @"C:\Program Files\StarCraft"
        };
        foreach (var dir in candidates)
        {
            if (Directory.Exists(dir)) return dir;
        }
        return candidates[0];
    }

    /// <summary>Expands environment variables (%USERPROFILE% and the like) in a configured folder.</summary>
    internal static string ExpandPath(string? dir) =>
        string.IsNullOrWhiteSpace(dir) ? "" : Environment.ExpandEnvironmentVariables(dir.Trim());

    private static string GetDefaultMapsDir() =>
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "StarCraft", "Maps");

    private static string GetDefaultReplaysDir() =>
        Path.Combine(GetDefaultMapsDir(), "Replays");

    private static ServerSettings CreateDefaultSettings() => new()
    {
        InstallDir = GetDefaultInstallDir(),
        MapsDir = GetDefaultMapsDir(),
        ReplaysDir = GetDefaultReplaysDir(),
        DeployFolderName = "TarosIV_Campaign",
        AiProvider = "none",
        AiModel = "",
        AiApiKey = "",
        AiBaseUrl = "",
        AiSendMapImage = true,
        AiQuality = AiQuality.Default
    };

    private const string MissingBaseMapsError =
        "기본 맵(.scx)을 찾을 수 없습니다. base_maps 또는 work\\base_maps 폴더에 4인용 스타크래프트 공식 맵(.scx)을 넣거나, 환경 설정에서 StarCraft 설치 경로를 확인해 주세요. (스타크래프트 없이 클라이언트만 디버깅하려면 -debug=true 모드로 실행하세요.)";

    private static ServerSettings LoadSettings(string settingsPath)
    {
        try
        {
            if (File.Exists(settingsPath))
            {
                var parsed = JsonSerializer.Deserialize<ServerSettings>(
                    File.ReadAllText(settingsPath, Encoding.UTF8),
                    ReadJson);
                if (parsed != null) return parsed;
            }
        }
        catch { }
        return new ServerSettings();
    }

    private static void SaveSettings(string settingsPath, ServerSettings settings)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(settingsPath)!);
        File.WriteAllText(
            settingsPath,
            JsonSerializer.Serialize(settings, PrettyJson),
            Encoding.UTF8);
    }

    private static string GetLastReplayPath(ServerSettings s) =>
        Path.Combine(s.ReplaysPath, "LastReplay.rep");

    private static string GetDeployDir(ServerSettings s, string deployFolder) => Path.Combine(s.MapsPath, deployFolder);
}
