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

// Briefing voice files (T067: split from CampaignServer.cs).
public static partial class CampaignServer
{
    private static (bool Ok, string? WavDir, string Message) TryGenerateBriefingVoices(
        string workspaceRoot,
        string missionId,
        string playerRace,
        MissionSpecBuilder.MissionSpec spec,
        string enemy1Name,
        string enemy2Name,
        string heroName,
        List<string>? customEnglishLines = null)
    {
        try
        {
            string scriptPy = Path.Combine(workspaceRoot, "tools", "voice", "generate_voice.py");
            if (!File.Exists(scriptPy))
                return (false, null, "음성 스크립트 없음");

            string venvPython = Path.Combine(workspaceRoot, ".venv", "Scripts", "python.exe");
            string pythonExe = File.Exists(venvPython) ? venvPython : "python";

            string wavDir = Path.Combine(workspaceRoot, "work", "wav", missionId);
            Directory.CreateDirectory(wavDir);

            string cmdrPreset = playerRace switch
            {
                "Terran" => "terran_adjutant",
                "Protoss" => "protoss_psi",
                _ => "zerg_queen"
            };
            string heroPreset = playerRace switch
            {
                "Terran" => "terran_radio",
                "Protoss" => "protoss_hero",
                _ => "zerg_brute"
            };

            var speakSteps = spec.Briefing.Steps.Where(s => s.Action == "speak" && !s.Continued).ToList();
            if (speakSteps.Count == 0)
                return (false, null, "음성 대사 없음");

            var defaultLines = new List<string>
            {
                $"Command online. {playerRace} vanguard has arrived on the front line.",
                "Enemy forces detected ahead. Ready to breach their perimeter and claim this sector.",
                "Orders confirmed. Move out and secure victory."
            };
            var lines = (customEnglishLines != null && customEnglishLines.Count >= speakSteps.Count && customEnglishLines.All(l => !string.IsNullOrWhiteSpace(l)))
                ? customEnglishLines
                : defaultLines;

            var batch = new JsonArray();
            for (int i = 0; i < speakSteps.Count; i++)
            {
                string fileName = $"{missionId.ToLowerInvariant()}_b{i + 1}.wav";
                // Enemy leaders (T033) speak with their own race's voice.
                string preset = speakSteps[i].Speaker is "enemy" or "enemy1" or "enemy2"
                    ? (speakSteps[i].Race switch { "Terran" => "terran_radio", "Protoss" => "protoss_psi", _ => "zerg_queen" })
                    : speakSteps[i].Speaker == "adjutant" || (speakSteps[i].Speaker != "ally" && speakSteps[i].Slot == 0) ? cmdrPreset : heroPreset;
                string text = !string.IsNullOrWhiteSpace(speakSteps[i].VoiceText) ? speakSteps[i].VoiceText!
                    : i < lines.Count ? lines[i] : "Orders confirmed. Move out.";
                speakSteps[i].WavFile = fileName;
                batch.Add(new JsonObject
                {
                    ["file"] = fileName,
                    ["preset"] = preset,
                    ["text"] = text
                });
            }

            string batchPath = Path.Combine(wavDir, "script.json");
            File.WriteAllText(batchPath, batch.ToJsonString(PrettyJson), new UTF8Encoding(false));

            var psi = new ProcessStartInfo
            {
                FileName = pythonExe,
                Arguments = $"\"{scriptPy}\" --batch \"{batchPath}\" --out-dir \"{wavDir}\"",
                WorkingDirectory = workspaceRoot,
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                CreateNoWindow = true
            };

            using var proc = Process.Start(psi);
            if (proc == null) return (false, null, "음성 프로세스 시작 실패");
            string stderr = proc.StandardError.ReadToEnd();
            if (!proc.WaitForExit(90000))
            {
                try { proc.Kill(); } catch { }
                return (false, null, "음성 생성 시간 초과");
            }
            if (proc.ExitCode != 0)
            {
                Console.WriteLine($"[VOICE ERR] ExitCode={proc.ExitCode}\n{stderr}");
                return (false, null, "음성 생성 실패 - 텍스트만 적용");
            }

            string durPath = Path.Combine(wavDir, "durations.json");
            if (File.Exists(durPath))
            {
                var durs = JsonNode.Parse(File.ReadAllText(durPath, Encoding.UTF8))?.AsArray();
                if (durs != null)
                {
                    foreach (var d in durs)
                    {
                        string? f = d?["file"]?.GetValue<string>();
                        uint ms = (uint)(d?["durationMs"]?.GetValue<int>() ?? 4000);
                        var match = speakSteps.FirstOrDefault(s => s.WavFile == f);
                        if (match != null) match.DurationMs = ms;
                    }
                }
            }
            return (true, wavDir, "OK");
        }
        catch
        {
            return (false, null, "음성 생성 생략 - 텍스트만 적용");
        }
    }
}
