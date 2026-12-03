using System.Text.Json;

namespace DalamudProxyTool;

internal sealed class AppConfig
{
    public int Port { get; set; } = 7897;

    public string LauncherPath { get; set; } = string.Empty;

    public bool AutoStart { get; set; }

    /// <summary>启动时是否不显示主界面，直接进入系统托盘。</summary>
    public bool StartMinimized { get; set; }

    /// <summary>由本工具启动的启动器进程 ID（用于重启工具后恢复状态）。</summary>
    public int LauncherPid { get; set; }

    /// <summary>由本工具启动的启动器进程启动时间（UTC ticks）。</summary>
    public long LauncherStartTimeUtcTicks { get; set; }

    /// <summary>已确认继承代理环境的游戏进程 ID。</summary>
    public int ProxiedGamePid { get; set; }

    /// <summary>已确认继承代理环境的游戏进程启动时间（UTC ticks）。</summary>
    public long ProxiedGameStartTimeUtcTicks { get; set; }

    private static string ConfigDirectory => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),
        "DalamudProxyTool");

    private static string ConfigFile => Path.Combine(ConfigDirectory, "config.json");

    public static AppConfig Load()
    {
        AppConfig config = new();

        try
        {
            if (File.Exists(ConfigFile))
            {
                var json = File.ReadAllText(ConfigFile);
                config = JsonSerializer.Deserialize<AppConfig>(json) ?? new AppConfig();
            }
        }
        catch (Exception ex)
        {
            AppLog.Write("读取配置失败：" + ex.Message);
            config = new AppConfig();
        }

        var changed = false;

        if (config.Port is < 1 or > 65535)
        {
            config.Port = PortDetector.TryDetectClashPort() ?? 7897;
            changed = true;
        }

        if (string.IsNullOrWhiteSpace(config.LauncherPath) || !File.Exists(config.LauncherPath))
        {
            var detected = LauncherLocator.TryDetect();
            if (!string.IsNullOrWhiteSpace(detected))
            {
                config.LauncherPath = detected;
                changed = true;
            }
        }

        if (!File.Exists(ConfigFile))
            changed = true;

        if (changed)
            config.Save();

        return config;
    }

    public void Save()
    {
        try
        {
            Directory.CreateDirectory(ConfigDirectory);
            File.WriteAllText(
                ConfigFile,
                JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
        }
        catch (Exception ex)
        {
            AppLog.Write("保存配置失败：" + ex.Message);
        }
    }
}
