using System.Linq;
using System.Threading;
using System.Windows.Forms;

namespace DalamudProxyTool;

internal static class Program
{
    private const string MutexName = @"Local\DalamudProxyTool.SingleInstance";

    [STAThread]
    private static void Main(string[] args)
    {
        using var mutex = new Mutex(initiallyOwned: true, MutexName, out var createdNew);

        if (!createdNew)
        {
            // 已经有实例在运行：优先找到它的窗口（即使隐藏到托盘）再发消息，
            // 找不到时再退回广播。
            var existingWindow = NativeMethods.FindWindow(null, "卫月代理工具");

            if (existingWindow != IntPtr.Zero)
            {
                NativeMethods.PostMessage(
                    existingWindow,
                    NativeMethods.WmShowMainWindow,
                    IntPtr.Zero,
                    IntPtr.Zero);
            }
            else
            {
                NativeMethods.PostMessage(
                    NativeMethods.HWND_BROADCAST,
                    NativeMethods.WmShowMainWindow,
                    IntPtr.Zero,
                    IntPtr.Zero);
            }

            return;
        }

        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        var config = AppConfig.Load();
        var startHidden = config.StartMinimized ||
                          args.Any(argument =>
                              string.Equals(argument, "--minimized", StringComparison.OrdinalIgnoreCase));

        AppLog.Write(
            $"工具启动：端口={config.Port}，启动器={config.LauncherPath}，开机自启={config.AutoStart}，后台启动={startHidden}");
        AppLog.Write($"命令行：{Environment.CommandLine}");

        var form = new MainForm(config, startHidden);

        if (startHidden)
        {
            // 开机自启时只留托盘图标，但需要窗口句柄来接收“显示主界面”的消息
            form.EnsureHandle();
        }

        var context = new ApplicationContext(form);

        if (!startHidden)
            form.Show();

        Application.Run(context);
    }
}
