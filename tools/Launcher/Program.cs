using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace StarCraftInfinityLauncher
{
    static class Program
    {
        [STAThread]
        static void Main()
        {
            string root = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            string[] candidates = new[]
            {
                Path.Combine(root, "work", "build_tool_v12", "ScxTool.exe"),
                Path.Combine(root, "work", "build_tool_v11", "ScxTool.exe"),
                Path.Combine(root, "work", "build_tool_v10", "ScxTool.exe"),
                Path.Combine(root, "work", "build_tool_v9", "ScxTool.exe"),
                Path.Combine(root, "work", "build_tool_v8", "ScxTool.exe"),
                Path.Combine(root, "work", "build_tool_v7", "ScxTool.exe"),
                Path.Combine(root, "work", "build_tool_v6", "ScxTool.exe"),
                Path.Combine(root, "work", "build_tool_v5", "ScxTool.exe"),
                Path.Combine(root, "work", "build_tool_v4", "ScxTool.exe"),
                Path.Combine(root, "work", "build_tool_v3", "ScxTool.exe"),
                Path.Combine(root, "work", "build_tool_v2", "ScxTool.exe"),
                Path.Combine(root, "work", "build_tool_latest", "ScxTool.exe"),
                Path.Combine(root, "work", "build_tool_verify", "ScxTool.exe"),
                Path.Combine(root, "work", "build_tool", "ScxTool.exe"),
                Path.Combine(root, "tools", "ScxTool", "bin", "Debug", "net8.0", "ScxTool.exe")
            };

            string serverExe = null;
            DateTime bestTime = DateTime.MinValue;
            foreach (string c in candidates)
            {
                if (File.Exists(c))
                {
                    string dll = Path.Combine(Path.GetDirectoryName(c), "ScxTool.dll");
                    DateTime t = File.Exists(dll) ? File.GetLastWriteTimeUtc(dll) : File.GetLastWriteTimeUtc(c);
                    if (serverExe == null || t > bestTime)
                    {
                        serverExe = c;
                        bestTime = t;
                    }
                }
            }

            if (serverExe == null)
            {
                MessageBox.Show(
                    "서버 실행 파일을 찾을 수 없습니다:\n" + candidates[1],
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
                    Arguments = "serve \"" + root + "\" 5050",
                    WorkingDirectory = root,
                    UseShellExecute = true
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
    }
}
