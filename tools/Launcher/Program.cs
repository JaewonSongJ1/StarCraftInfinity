using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text.RegularExpressions;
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
            int port = ParsePort(args);
            string root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');

            // T155: a server started earlier (no window unless -debug) may still hold the port. Stop ours
            // before rebuilding (its files are locked while it runs); leave any other program alone.
            if (!FreePort(port)) return;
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
                string errorFile = Path.Combine(Path.GetTempPath(), "StarCraftInfinity-start-" + port + ".txt");
                try { File.Delete(errorFile); } catch { }
                Environment.SetEnvironmentVariable("SCX_START_ERROR_FILE", errorFile);

                var psi = new ProcessStartInfo
                {
                    FileName = serverExe,
                    Arguments = "serve \"" + root + "\" " + port + (debugMode ? " -debug=true" : ""),
                    WorkingDirectory = root,
                    UseShellExecute = debugMode,
                    CreateNoWindow = !debugMode,
                    WindowStyle = debugMode ? ProcessWindowStyle.Normal : ProcessWindowStyle.Hidden
                };
                Process server = Process.Start(psi);

                // T155: open the browser only once the server answers; say why when it ended instead.
                string failure = WaitForServer(server, port, errorFile, TimeSpan.FromSeconds(30));
                if (failure != null)
                {
                    MessageBox.Show(failure, "StarCraft Infinity", MessageBoxButtons.OK, MessageBoxIcon.Error);
                    return;
                }
                // Tests start the launcher beside a running server and need no browser tab.
                if (Environment.GetEnvironmentVariable("SCI_LAUNCHER_NO_BROWSER") == "1") return;
                Process.Start(new ProcessStartInfo
                {
                    FileName = "http://localhost:" + port + "/",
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

        private const string Title = "StarCraft Infinity";

        // True when the port is free to use, after stopping an earlier StarCraft Infinity server if one held it.
        // False after telling the user why it cannot start.
        private static bool FreePort(int port)
        {
            if (!PortAnswers(port)) return true;

            string health = HttpCall("GET", port, "/health", 2000);
            if (!IsOurServer(health))
            {
                string who = PortOwnerName(port);
                MessageBox.Show(
                    "StarCraft Infinity는 " + port + "번 포트를 써야 하는데, 다른 프로그램" +
                    (who != null ? "(" + who + ")" : "") + "이 이미 쓰고 있어 켤 수 없습니다.\n\n" +
                    "그 프로그램을 끈 뒤 다시 실행해 주세요. StarCraft Infinity는 다른 프로그램을 끄지 않습니다.",
                    Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return false;
            }

            string answer = HttpCall("POST", port, "/api/shutdown", 5000);
            if (answer == null || !Regex.IsMatch(answer, "\"ok\"\\s*:\\s*true"))
            {
                MessageBox.Show(
                    "앞서 켠 StarCraft Infinity 서버가 " + port + "번 포트에서 돌고 있는데, 끄라는 요청을 받지 않았습니다.\n\n" +
                    "작업 관리자에서 ScxTool.exe를 끈 뒤 다시 실행해 주세요.",
                    Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return false;
            }

            // The old server first finishes a mission it is making or saving, then lets the port go.
            DateTime askAgainAt = DateTime.UtcNow.AddSeconds(20);
            while (PortAnswers(port))
            {
                if (DateTime.UtcNow >= askAgainAt)
                {
                    string busyHealth = HttpCall("GET", port, "/health", 2000);
                    string why = ActiveRequests(busyHealth) > 0
                        ? "앞서 켠 서버가 하던 작업(미션 만들기나 저장)을 마치는 중입니다."
                        : "앞서 켠 서버가 아직 꺼지지 않았습니다.";
                    DialogResult wait = MessageBox.Show(
                        why + "\n\n조금 더 기다렸다가 새 서버를 켤까요?",
                        Title, MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                    if (wait != DialogResult.Yes) return false;
                    askAgainAt = DateTime.UtcNow.AddSeconds(30);
                }
                Thread.Sleep(300);
            }
            Thread.Sleep(300);
            return true;
        }

        // Null once the server answers /health; otherwise the message to show.
        private static string WaitForServer(Process server, int port, string errorFile, TimeSpan most)
        {
            DateTime until = DateTime.UtcNow + most;
            while (DateTime.UtcNow < until)
            {
                bool exited = false;
                try { exited = server != null && server.HasExited; } catch { }
                if (exited)
                {
                    string reason = null;
                    try { if (File.Exists(errorFile)) reason = File.ReadAllText(errorFile).Trim(); } catch { }
                    int code = 0;
                    try { code = server.ExitCode; } catch { }
                    if (string.IsNullOrEmpty(reason))
                        reason = code == 3
                            ? port + "번 포트를 이미 다른 프로그램이 쓰고 있습니다."
                            : "서버가 켜지자마자 꺼졌습니다(종료 코드 " + code + ").";
                    return "StarCraft Infinity 서버를 켜지 못했습니다.\n\n" + reason + "\n\n" +
                        "자세한 내용은 StarCraftInfinity.exe -debug 로 실행하면 서버 창에서 볼 수 있습니다.";
                }
                if (IsOurServer(HttpCall("GET", port, "/health", 1000))) return null;
                Thread.Sleep(250);
            }
            // Still running but slow to answer: open the page anyway, it will load once the server is up.
            return null;
        }

        private static bool IsOurServer(string health)
        {
            if (string.IsNullOrEmpty(health)) return false;
            return Regex.IsMatch(health, "\"status\"\\s*:\\s*\"healthy\"") &&
                Regex.IsMatch(health, "\"serverManagedAi\"\\s*:");
        }

        private static int ActiveRequests(string health)
        {
            if (string.IsNullOrEmpty(health)) return 0;
            Match m = Regex.Match(health, "\"activeRequests\"\\s*:\\s*(\\d+)");
            return m.Success ? int.Parse(m.Groups[1].Value) : 0;
        }

        // True when something accepts connections on the port (IPv4 or IPv6 loopback).
        private static bool PortAnswers(int port)
        {
            return CanConnect(IPAddress.Loopback, port) || CanConnect(IPAddress.IPv6Loopback, port);
        }

        private static bool CanConnect(IPAddress ip, int port)
        {
            try
            {
                using (var client = new TcpClient(ip.AddressFamily))
                {
                    IAsyncResult ar = client.BeginConnect(ip, port, null, null);
                    if (!ar.AsyncWaitHandle.WaitOne(700)) return false;
                    client.EndConnect(ar);
                    return true;
                }
            }
            catch { return false; }
        }

        // Body of a local HTTP call, or null when it failed.
        private static string HttpCall(string method, int port, string path, int timeoutMs)
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + port + path);
                req.Method = method;
                req.Timeout = timeoutMs;
                req.ReadWriteTimeout = timeoutMs;
                req.Proxy = null;
                if (method == "POST") req.ContentLength = 0;
                using (var res = (HttpWebResponse)req.GetResponse())
                using (var reader = new StreamReader(res.GetResponseStream(), System.Text.Encoding.UTF8))
                {
                    return reader.ReadToEnd();
                }
            }
            catch (WebException ex)
            {
                try
                {
                    if (ex.Response != null)
                        using (var reader = new StreamReader(ex.Response.GetResponseStream(), System.Text.Encoding.UTF8))
                            return reader.ReadToEnd();
                }
                catch { }
                return null;
            }
            catch { return null; }
        }

        // Name of the program listening on the port, from netstat; null when unknown.
        private static string PortOwnerName(int port)
        {
            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = "netstat",
                    Arguments = "-ano -p TCP",
                    UseShellExecute = false,
                    RedirectStandardOutput = true,
                    CreateNoWindow = true
                };
                string output;
                using (var proc = Process.Start(psi))
                {
                    output = proc.StandardOutput.ReadToEnd();
                    proc.WaitForExit(5000);
                }
                foreach (string line in output.Split('\n'))
                {
                    string[] parts = line.Trim().Split(new[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
                    if (parts.Length < 5 || !parts[1].EndsWith(":" + port)) continue;
                    if (parts[3] != "LISTENING") continue;
                    int pid;
                    if (!int.TryParse(parts[4], out pid)) continue;
                    using (Process p = Process.GetProcessById(pid))
                        return p.ProcessName + ".exe, PID " + pid;
                }
            }
            catch { }
            return null;
        }

        // -port=N picks another port (for testing beside a running server); 5050 otherwise.
        private static int ParsePort(string[] args)
        {
            if (args != null)
            {
                foreach (string raw in args)
                {
                    string a = (raw ?? "").Trim();
                    if (a.StartsWith("-port=", StringComparison.OrdinalIgnoreCase) ||
                        a.StartsWith("--port=", StringComparison.OrdinalIgnoreCase))
                    {
                        int p;
                        if (int.TryParse(a.Substring(a.IndexOf('=') + 1), out p) && p > 0 && p < 65536) return p;
                    }
                }
            }
            return 5050;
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
