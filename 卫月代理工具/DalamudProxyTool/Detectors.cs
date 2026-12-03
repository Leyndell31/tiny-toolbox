using System.Diagnostics;
using System.Text.Json;
using Microsoft.Win32;

namespace DalamudProxyTool;

internal static class PortDetector
{
    /// <summary>读取 Clash Verge Rev 的混合端口，读不到返回 null。</summary>
    public static int? TryDetectClashPort()
    {
        var configDirectory = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
            "io.github.clash-verge-rev.clash-verge-rev");

        foreach (var fileName in new[] { "verge.yaml", "config.yaml" })
        {
            var path = Path.Combine(configDirectory, fileName);
            if (!File.Exists(path))
                continue;

            try
            {
                foreach (var rawLine in File.ReadLines(path))
                {
                    var line = rawLine.Trim();
                    if (!line.StartsWith("verge_mixed_port:", StringComparison.OrdinalIgnoreCase) &&
                        !line.StartsWith("mixed-port:", StringComparison.OrdinalIgnoreCase))
                    {
                        continue;
                    }

                    var value = line[(line.IndexOf(':') + 1)..].Trim().Trim('"', '\'');
                    if (int.TryParse(value, out var port) && port is > 0 and <= 65535)
                        return port;
                }
            }
            catch (Exception ex)
            {
                AppLog.Write($"读取 {fileName} 失败：{ex.Message}");
            }
        }

        return null;
    }
}

internal static class LauncherLocator
{
    /// <summary>尝试自动找到 XIVLauncherCN.exe，找不到返回 null。</summary>
    public static string? TryDetect()
    {
        // 1. 正在运行的启动器
        foreach (var process in Process.GetProcessesByName("XIVLauncherCN"))
        {
            try
            {
                var path = process.MainModule?.FileName;
                if (!string.IsNullOrWhiteSpace(path) && File.Exists(path))
                    return path;
            }
            catch
            {
                // 忽略：可能没有读取权限
            }
            finally
            {
                process.Dispose();
            }
        }

        // 2. 便携版：从 launcherConfigV3.json 的 PatchPath 反推启动器根目录
        try
        {
            var launcherConfig = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
                "XIVLauncherCN",
                "launcherConfigV3.json");

            if (File.Exists(launcherConfig))
            {
                using var document = JsonDocument.Parse(File.ReadAllText(launcherConfig));
                if (document.RootElement.TryGetProperty("PatchPath", out var patchPathElement))
                {
                    var patchPath = patchPathElement.GetString();
                    if (!string.IsNullOrWhiteSpace(patchPath))
                    {
                        var root = Directory.GetParent(patchPath)?.FullName;
                        if (root != null)
                        {
                            foreach (var candidate in new[]
                                     {
                                         Path.Combine(root, "current", "XIVLauncherCN.exe"),
                                         Path.Combine(root, "XIVLauncherCN.exe"),
                                     })
                            {
                                if (File.Exists(candidate))
                                    return candidate;
                            }
                        }
                    }
                }
            }
        }
        catch (Exception ex)
        {
            AppLog.Write("从 launcherConfigV3.json 检测启动器失败：" + ex.Message);
        }

        // 3. 常见安装位置
        var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        var programFilesX86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);

        foreach (var candidate in new[]
                 {
                     Path.Combine(localAppData, "XIVLauncherCN", "XIVLauncherCN.exe"),
                     Path.Combine(localAppData, "Programs", "XIVLauncherCN", "XIVLauncherCN.exe"),
                     Path.Combine(programFiles, "XIVLauncherCN", "XIVLauncherCN.exe"),
                     Path.Combine(programFilesX86, "XIVLauncherCN", "XIVLauncherCN.exe"),
                 })
        {
            if (File.Exists(candidate))
                return candidate;
        }

        return null;
    }
}

internal static class AutoStartManager
{
    private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string ValueName = "DalamudProxyTool";

    public static void SetEnabled(bool enabled)
    {
        try
        {
            using var key = Registry.CurrentUser.CreateSubKey(RunKeyPath);
            if (key == null)
                return;

            if (enabled)
            {
                var executable = Environment.ProcessPath ?? Application.ExecutablePath;
                key.SetValue(ValueName, $"\"{executable}\" --minimized");
            }
            else
            {
                key.DeleteValue(ValueName, throwOnMissingValue: false);
            }
        }
        catch (Exception ex)
        {
            AppLog.Write($"设置开机自启失败：{ex.Message}");
        }
    }
}

internal static class AppLog
{
    private static readonly object Gate = new();

    /// <summary>单个日志文件的上限，超过后滚动到 app.old.log，只保留一份旧日志。</summary>
    private const long MaxLogBytes = 1024 * 1024;

    private static readonly string LogDirectory = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
        "DalamudProxyTool");

    private static readonly string LogFile = Path.Combine(LogDirectory, "app.log");

    private static readonly string BackupLogFile = Path.Combine(LogDirectory, "app.old.log");

    public static void Write(string message)
    {
        try
        {
            Directory.CreateDirectory(LogDirectory);

            lock (Gate)
            {
                try
                {
                    var info = new FileInfo(LogFile);
                    if (info.Exists && info.Length > MaxLogBytes)
                    {
                        File.Delete(BackupLogFile);
                        File.Move(LogFile, BackupLogFile);
                    }
                }
                catch
                {
                    // 滚动失败就继续写当前文件
                }

                File.AppendAllText(
                    LogFile,
                    $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {message}{Environment.NewLine}");
            }
        }
        catch
        {
            // 日志失败不影响主流程
        }
    }
}
