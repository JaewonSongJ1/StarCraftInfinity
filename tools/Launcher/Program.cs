using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace StarCraftInfinityLauncher
{
    static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            bool debugMode = ParseDebugFlag(args);
            string root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            string csprojPath = Path.Combine(root, "tools", "ScxTool", "ScxTool.csproj");
            bool hasSourceProject = File.Exists(csprojPath);

            string serverExe = FindServerExecutable(root, hasSourceProject);

            // Development checkout: rebuild the server when its source is newer than the built binary,
            // so the web client (served straight from client/) never runs against a stale server.
            if (serverExe != null && hasSourceProject && IsServerBuildStale(root, serverExe))
            {
                string rebuildError;
                if (TryAutoBuildServer(root, csprojPath, out rebuildError))
                {
                    serverExe = FindServerExecutable(root, hasSourceProject);
                }
                else
                {
                    DialogResult keepOld = MessageBox.Show(
                        "서버 소스가 변경되어 자동으로 다시 빌드하려 했지만 실패했습니다.\n" +
                        "이전 빌드로 계속 실행할까요? (화면과 서버 버전이 맞지 않아 일부 기능이 동작하지 않을 수 있습니다)\n\n" +
                        "상세 오류:\n" + rebuildError,
                        "StarCraft Infinity",
                        MessageBoxButtons.YesNo,
                        MessageBoxIcon.Warning);
                    if (keepOld != DialogResult.Yes) return;
                }
            }

            if (serverExe == null && hasSourceProject)
            {
                DialogResult choice = MessageBox.Show(
                    "서버 실행 파일(ScxTool.exe)이 아직 빌드되지 않았습니다.\n\n" +
                    "지금 자동으로 빌드(dotnet build)한 뒤 실행할까요?",
                    "StarCraft Infinity",
                    MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question);

                if (choice == DialogResult.Yes)
                {
                    string buildError;
                    if (TryAutoBuildServer(root, csprojPath, out buildError))
                    {
                        serverExe = FindServerExecutable(root, hasSourceProject);
                    }
                    else
                    {
                        MessageBox.Show(
                            "ScxTool 자동 빌드에 실패했습니다.\n" +
                            ".NET 8 SDK 이상이 설치되어 있는지 확인한 뒤 아래 명령을 직접 실행해 주세요:\n\n" +
                            "  dotnet build tools\\ScxTool\\ScxTool.csproj\n\n" +
                            "상세 오류:\n" + buildError,
                            "StarCraft Infinity",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error);
                        return;
                    }
                }
                else
                {
                    return;
                }
            }

            if (serverExe == null)
            {
                string msg = hasSourceProject
                    ? "서버 실행 파일(ScxTool.exe)을 찾을 수 없습니다.\n\n" +
                      "개발 환경에서는 먼저 아래 명령으로 빌드해 주세요:\n" +
                      "  dotnet build tools\\ScxTool\\ScxTool.csproj"
                    : "서버 실행 파일(app\\ScxTool.exe)을 찾을 수 없습니다.\n\n" +
                      "배포 압축 파일(StarCraftInfinity-win-x64.zip)의 전체 폴더를 유지한 상태에서 실행해 주세요.";

                MessageBox.Show(
                    msg,
                    "StarCraft Infinity",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                return;
            }

            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = serverExe,
                    Arguments = "serve \"" + root + "\" 5050" + (debugMode ? " -debug=true" : ""),
                    WorkingDirectory = root,
                    UseShellExecute = debugMode,
                    CreateNoWindow = !debugMode,
                    WindowStyle = debugMode ? ProcessWindowStyle.Normal : ProcessWindowStyle.Hidden
                };
                Process.Start(psi);

                Thread.Sleep(500);
                Process.Start(new ProcessStartInfo
                {
                    FileName = "http://localhost:5050/",
                    UseShellExecute = true
                });
            }
            catch (Exception ex)
            {
                MessageBox.Show(
                    "StarCraft Infinity 실행 중 오류가 발생했습니다:\n" + ex.Message,
                    "StarCraft Infinity",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
            }
        }

        private static string FindServerExecutable(string root, bool hasSourceProject)
        {
            string[] releasePaths = new[]
            {
                Path.Combine(root, "app", "ScxTool.exe"),
                Path.Combine(root, "bin", "ScxTool.exe")
            };

            if (!hasSourceProject)
            {
                foreach (string p in releasePaths)
                {
                    if (File.Exists(p)) return p;
                }
            }

            var candidates = new List<string>(releasePaths)
            {
                Path.Combine(root, "tools", "ScxTool", "bin", "Release", "net8.0", "win-x64", "publish", "ScxTool.exe"),
                Path.Combine(root, "tools", "ScxTool", "bin", "Release", "net8.0", "ScxTool.exe"),
                Path.Combine(root, "tools", "ScxTool", "bin", "Debug", "net8.0", "ScxTool.exe")
            };

            string workDir = Path.Combine(root, "work");
            if (Directory.Exists(workDir))
            {
                try
                {
                    foreach (string dir in Directory.GetDirectories(workDir, "build_tool*"))
                    {
                        candidates.Add(Path.Combine(dir, "ScxTool.exe"));
                    }
                }
                catch { }
            }

            string bestExe = null;
            DateTime bestTime = DateTime.MinValue;
            foreach (string c in candidates)
            {
                if (!File.Exists(c)) continue;
                string dll = Path.Combine(Path.GetDirectoryName(c), "ScxTool.dll");
                DateTime t = File.Exists(dll) ? File.GetLastWriteTimeUtc(dll) : File.GetLastWriteTimeUtc(c);
                if (bestExe == null || t > bestTime)
                {
                    bestExe = c;
                    bestTime = t;
                }
            }

            return bestExe;
        }

        // True when any server source file (tools/ScxTool/*.cs, *.csproj, NuGet.Config; bin/obj excluded)
        // was modified after the server binary the launcher is about to run.
        private static bool IsServerBuildStale(string root, string serverExe)
        {
            try
            {
                string dll = Path.Combine(Path.GetDirectoryName(serverExe), "ScxTool.dll");
                DateTime builtAt = File.Exists(dll) ? File.GetLastWriteTimeUtc(dll) : File.GetLastWriteTimeUtc(serverExe);

                string srcDir = Path.Combine(root, "tools", "ScxTool");
                string binDir = Path.Combine(srcDir, "bin") + Path.DirectorySeparatorChar;
                string objDir = Path.Combine(srcDir, "obj") + Path.DirectorySeparatorChar;
                foreach (string f in Directory.GetFiles(srcDir, "*", SearchOption.AllDirectories))
                {
                    if (f.StartsWith(binDir, StringComparison.OrdinalIgnoreCase) ||
                        f.StartsWith(objDir, StringComparison.OrdinalIgnoreCase)) continue;
                    string ext = Path.GetExtension(f).ToLowerInvariant();
                    bool isSource = ext == ".cs" || ext == ".csproj" ||
                        string.Equals(Path.GetFileName(f), "NuGet.Config", StringComparison.OrdinalIgnoreCase);
                    if (isSource && File.GetLastWriteTimeUtc(f) > builtAt) return true;
                }
            }
            catch { }
            return false;
        }

        private static bool TryAutoBuildServer(string root, string csprojPath, out string error)
        {
            error = "";
            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = "dotnet",
                    Arguments = "build \"" + csprojPath + "\" -c Release",
                    WorkingDirectory = root,
                    UseShellExecute = false,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    CreateNoWindow = true
                };

                using (var proc = Process.Start(psi))
                {
                    if (proc == null)
                    {
                        error = "dotnet 프로세스를 시작할 수 없습니다.";
                        return false;
                    }
                    string stdout = proc.StandardOutput.ReadToEnd();
                    string stderr = proc.StandardError.ReadToEnd();
                    proc.WaitForExit(120000);
                    if (proc.ExitCode == 0)
                        return true;

                    error = string.IsNullOrWhiteSpace(stderr) ? stdout : stderr;
                    return false;
                }
            }
            catch (Exception ex)
            {
                error = ex.Message;
                return false;
            }
        }

        private static bool ParseDebugFlag(string[] args)
        {
            if (args == null || args.Length == 0) return false;
            for (int i = 0; i < args.Length; i++)
            {
                string a = (args[i] ?? "").Trim();
                if (string.Equals(a, "-debug", StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(a, "--debug", StringComparison.OrdinalIgnoreCase))
                {
                    if (i + 1 < args.Length)
                    {
                        string next = (args[i + 1] ?? "").Trim();
                        if (string.Equals(next, "false", StringComparison.OrdinalIgnoreCase) || next == "0")
                            return false;
                        if (string.Equals(next, "true", StringComparison.OrdinalIgnoreCase) || next == "1")
                            return true;
                    }
                    return true;
                }
                if (a.StartsWith("-debug=", StringComparison.OrdinalIgnoreCase) ||
                    a.StartsWith("--debug=", StringComparison.OrdinalIgnoreCase))
                {
                    string val = a.Substring(a.IndexOf('=') + 1).Trim();
                    return string.Equals(val, "true", StringComparison.OrdinalIgnoreCase) || val == "1";
                }
            }
            return false;
        }
    }
}
