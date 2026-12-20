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
            string primaryExe = Path.Combine(root, "work", "build_tool", "ScxTool.exe");
            string fallbackExe = Path.Combine(root, "tools", "ScxTool", "bin", "Debug", "net8.0", "ScxTool.exe");
            string serverExe = File.Exists(primaryExe) ? primaryExe : fallbackExe;

            if (!File.Exists(serverExe))
            {
                MessageBox.Show(
                    "서버 실행 파일을 찾을 수 없습니다:\n" + primaryExe,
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
