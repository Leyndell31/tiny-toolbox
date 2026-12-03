using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Net;
using System.Net.Sockets;
using System.Windows.Forms;

namespace DalamudProxyTool;

internal sealed class MainForm : Form
{
    private const string LauncherProcessName = "XIVLauncherCN";
    private const string GameProcessName = "ffxiv_dx11";

    private static readonly MemoryStream IconStream = LoadIconStream();
    private static readonly Icon AppIcon = CreateAppIcon();

    private readonly AppConfig config;

    private readonly NumericUpDown portInput;
    private readonly TextBox pathBox;
    private readonly Button browseButton;
    private readonly CheckBox autoStartCheck;
    private readonly CheckBox silentStartCheck;
    private readonly Label clashStatus;
    private readonly Label launcherStatus;
    private readonly Label gameStatus;
    private readonly Button startButton;
    private readonly NotifyIcon tray;
    private readonly ToolStripMenuItem autoStartItem;
    private readonly System.Windows.Forms.Timer statusTimer;

    private bool exiting;
    private bool statusBusy;
    private bool trayBalloonShown;
    private bool suppressAutoStartEvent;
    private bool initializing = true;
    private bool allowVisible;
    private int? launchedLauncherPid;
    private DateTime? launchedLauncherStartTime;
    private int? proxiedGamePid;

    public MainForm(AppConfig config, bool startHidden)
    {
        this.config = config;
        allowVisible = !startHidden;

        Text = "卫月代理工具";
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.Sizable;
        MinimizeBox = true;
        MaximizeBox = true;
        AutoScaleDimensions = new SizeF(96F, 96F);
        AutoScaleMode = AutoScaleMode.Dpi;
        Font = new Font("Microsoft YaHei UI", 9F);
        Icon = AppIcon;
        ClientSize = new Size(720, 510);
        MinimumSize = new Size(640, 470);
        ShowInTaskbar = !startHidden;

        var root = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            Padding = new Padding(16),
            ColumnCount = 2,
            RowCount = 7,
        };
        root.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 230F));
        root.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));

        for (var i = 0; i < 6; i++)
            root.RowStyles.Add(new RowStyle(SizeType.AutoSize));

        root.RowStyles.Add(new RowStyle(SizeType.Percent, 100F));

        root.Controls.Add(CreateLabel("Clash 本地端口（混合）"), 0, 0);

        portInput = new NumericUpDown
        {
            Minimum = 1,
            Maximum = 65535,
            Value = Math.Clamp(config.Port, 1, 65535),
            Width = 130,
            Anchor = AnchorStyles.Left,
            Margin = new Padding(0, 4, 0, 4),
        };
        root.Controls.Add(portInput, 1, 0);

        root.Controls.Add(CreateLabel("XIVLauncherCN 路径"), 0, 1);

        var pathPanel = new TableLayoutPanel
        {
            Dock = DockStyle.Fill,
            ColumnCount = 2,
            AutoSize = true,
            Margin = new Padding(0, 4, 0, 4),
        };
        pathPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100F));
        pathPanel.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute, 92F));

        pathBox = new TextBox
        {
            Dock = DockStyle.Fill,
            ReadOnly = true,
            Margin = new Padding(0, 0, 8, 0),
        };

        browseButton = new Button
        {
            Text = "浏览…",
            Dock = DockStyle.Fill,
            Margin = new Padding(0),
        };

        pathPanel.Controls.Add(pathBox, 0, 0);
        pathPanel.Controls.Add(browseButton, 1, 0);
        root.Controls.Add(pathPanel, 1, 1);

        autoStartCheck = new CheckBox
        {
            Text = "开机自启（登录 Windows 后自动在托盘运行）",
            AutoSize = true,
            Margin = new Padding(0, 10, 0, 6),
        };
        root.Controls.Add(autoStartCheck, 0, 2);
        root.SetColumnSpan(autoStartCheck, 2);

        silentStartCheck = new CheckBox
        {
            Text = "静默启动（启动时不显示主界面，直接进入系统托盘）",
            AutoSize = true,
            Margin = new Padding(0, 0, 0, 6),
        };
        root.Controls.Add(silentStartCheck, 0, 3);
        root.SetColumnSpan(silentStartCheck, 2);

        var statusPanel = new FlowLayoutPanel
        {
            Dock = DockStyle.Fill,
            FlowDirection = FlowDirection.TopDown,
            AutoSize = true,
            WrapContents = false,
            Margin = new Padding(0, 6, 0, 6),
        };

        clashStatus = new Label { AutoSize = true, Text = "Clash 端口：检测中…" };
        launcherStatus = new Label { AutoSize = true, Text = "启动器：检测中…" };
        gameStatus = new Label { AutoSize = true, Text = "游戏：检测中…" };

        statusPanel.Controls.AddRange(new Control[] { clashStatus, launcherStatus, gameStatus });
        root.Controls.Add(statusPanel, 0, 4);
        root.SetColumnSpan(statusPanel, 2);

        startButton = new Button
        {
            Text = "启动 XIVLauncherCN",
            Dock = DockStyle.Fill,
            Height = 52,
            Margin = new Padding(0, 8, 0, 8),
            Font = new Font("Microsoft YaHei UI", 11.5F, FontStyle.Bold),
        };
        root.Controls.Add(startButton, 0, 5);
        root.SetColumnSpan(startButton, 2);
        AcceptButton = startButton;

        var hintLabel = new Label
        {
            AutoSize = false,
            Dock = DockStyle.Fill,
            ForeColor = SystemColors.GrayText,
            Text = "使用前请先关闭 XIVLauncherCN 及游戏本体。\n" +
                   "通过本工具启动 XIVLauncherCN，并从该启动器进入游戏后，即可在不开启系统代理的情况下，\n" +
                   "将 XIVLauncherCN 和卫月的 HTTP(S) 请求交由 Clash 代理。\n" +
                   "浏览器等其它程序不受影响。",
            Margin = new Padding(0, 8, 0, 0),
        };
        root.Controls.Add(hintLabel, 0, 6);
        root.SetColumnSpan(hintLabel, 2);

        Controls.Add(root);

        var trayMenu = new ContextMenuStrip();

        var showItem = new ToolStripMenuItem("显示主界面");
        showItem.Click += (_, _) => ShowMainWindow();

        var launchItem = new ToolStripMenuItem("启动 XIVLauncherCN");
        launchItem.Click += async (_, _) =>
        {
            // 从托盘启动时不主动拉起主界面；只有确实需要提示时才弹窗
            await StartLauncherAsync();
        };

        autoStartItem = new ToolStripMenuItem("开机自启") { CheckOnClick = false };
        autoStartItem.Click += (_, _) => SetAutoStart(!config.AutoStart);

        var exitItem = new ToolStripMenuItem("退出");
        exitItem.Click += (_, _) => ExitApplication();

        trayMenu.Items.AddRange(new ToolStripItem[]
        {
            showItem,
            launchItem,
            new ToolStripSeparator(),
            autoStartItem,
            new ToolStripSeparator(),
            exitItem,
        });

        tray = new NotifyIcon
        {
            Icon = AppIcon,
            Text = "卫月代理工具",
            Visible = true,
            ContextMenuStrip = trayMenu,
        };
        tray.DoubleClick += (_, _) => ShowMainWindow();

        portInput.ValueChanged += (_, _) =>
        {
            if (initializing)
                return;

            config.Port = (int)portInput.Value;
            config.Save();
            _ = RefreshStatusAsync();
        };

        browseButton.Click += (_, _) => BrowseForLauncher();

        autoStartCheck.CheckedChanged += (_, _) =>
        {
            if (initializing || suppressAutoStartEvent)
                return;

            SetAutoStart(autoStartCheck.Checked);
        };

        silentStartCheck.CheckedChanged += (_, _) =>
        {
            if (initializing)
                return;

            config.StartMinimized = silentStartCheck.Checked;
            config.Save();
        };

        startButton.Click += async (_, _) => await StartLauncherAsync();

        statusTimer = new System.Windows.Forms.Timer { Interval = 5000 };
        statusTimer.Tick += async (_, _) => await RefreshStatusAsync();
        statusTimer.Start();

        Shown += async (_, _) => await RefreshStatusAsync();

        ApplyConfig();
        RestoreTrackedProcesses();
        initializing = false;
    }

    public void EnsureHandle() => _ = Handle;

    protected override void SetVisibleCore(bool value)
    {
        if (value && !allowVisible)
        {
            if (!IsHandleCreated)
                CreateHandle();

            base.SetVisibleCore(false);
            return;
        }

        base.SetVisibleCore(value);
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == NativeMethods.WmShowMainWindow)
        {
            ShowMainWindow();
            return;
        }

        base.WndProc(ref m);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!exiting && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            HideToTray();
            return;
        }

        base.OnFormClosing(e);
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        statusTimer.Stop();
        statusTimer.Dispose();
        tray.Visible = false;
        tray.Dispose();
        base.OnFormClosed(e);
    }

    private static Label CreateLabel(string text) => new()
    {
        Text = text,
        AutoSize = true,
        Anchor = AnchorStyles.Left,
        Margin = new Padding(0, 8, 8, 8),
    };

    private DialogResult ShowMessage(
        string text,
        string caption,
        MessageBoxButtons buttons = MessageBoxButtons.OK,
        MessageBoxIcon icon = MessageBoxIcon.Information,
        MessageBoxDefaultButton defaultButton = MessageBoxDefaultButton.Button1)
    {
        return Visible
            ? MessageBox.Show(this, text, caption, buttons, icon, defaultButton)
            : MessageBox.Show(text, caption, buttons, icon, defaultButton);
    }

    private static MemoryStream LoadIconStream()
    {
        var buffer = new MemoryStream();

        using (var stream = typeof(MainForm).Assembly.GetManifestResourceStream("DalamudProxyTool.app.ico"))
        {
            if (stream != null)
                stream.CopyTo(buffer);
            else
                SystemIcons.Application.Save(buffer);
        }

        buffer.Position = 0;
        return buffer;
    }

    private static Icon CreateAppIcon()
    {
        try
        {
            return new Icon(IconStream);
        }
        catch
        {
            return SystemIcons.Application;
        }
    }

    private void ApplyConfig()
    {
        pathBox.Text = config.LauncherPath;
        pathBox.SelectionStart = pathBox.TextLength;
        pathBox.SelectionLength = 0;
        autoStartCheck.Checked = config.AutoStart;
        silentStartCheck.Checked = config.StartMinimized;
        autoStartItem.Checked = config.AutoStart;

        // 程序被移动过时，顺便修正开机自启里的路径
        AutoStartManager.SetEnabled(config.AutoStart);
    }

    private void BrowseForLauncher()
    {
        using var dialog = new OpenFileDialog
        {
            Title = "选择 XIVLauncherCN.exe",
            Filter = "XIVLauncherCN.exe|XIVLauncherCN.exe|可执行文件 (*.exe)|*.exe",
            CheckFileExists = true,
            Multiselect = false,
        };

        if (dialog.ShowDialog(this) != DialogResult.OK)
            return;

        config.LauncherPath = dialog.FileName;
        config.Save();
        pathBox.Text = dialog.FileName;
        pathBox.SelectionStart = pathBox.TextLength;
        pathBox.SelectionLength = 0;
        AppLog.Write("手动选择启动器路径：" + dialog.FileName);
    }

    private void SetAutoStart(bool enabled)
    {
        config.AutoStart = enabled;
        config.Save();
        AutoStartManager.SetEnabled(enabled);

        suppressAutoStartEvent = true;
        autoStartCheck.Checked = enabled;
        autoStartItem.Checked = enabled;
        suppressAutoStartEvent = false;

        AppLog.Write($"开机自启：{(enabled ? "开" : "关")}");
    }

    private void HideToTray()
    {
        Hide();
        ShowInTaskbar = false;

        if (trayBalloonShown)
            return;

        trayBalloonShown = true;
        tray.ShowBalloonTip(
            2500,
            "卫月代理工具",
            "已隐藏到系统托盘，双击图标可恢复。",
            ToolTipIcon.Info);
    }

    private void ShowMainWindow()
    {
        if (InvokeRequired)
        {
            BeginInvoke(new Action(ShowMainWindow));
            return;
        }

        ShowInTaskbar = true;
        allowVisible = true;
        Show();

        if (WindowState == FormWindowState.Minimized)
            WindowState = FormWindowState.Normal;

        Activate();
        BringToFront();
        _ = RefreshStatusAsync();
    }

    private void ExitApplication()
    {
        exiting = true;
        statusTimer.Stop();
        tray.Visible = false;
        Close();
    }

    private async Task RefreshStatusAsync()
    {
        if (!Visible || statusBusy)
            return;

        statusBusy = true;

        try
        {
            var port = (int)portInput.Value;
            var portOpen = await IsPortOpenAsync(port);
            var launcherRunning = IsLauncherRunning(out var launcherIsOurs);
            var gamePid = GetRunningProcessId(GameProcessName);

            var trackingChanged = false;

            if (!launcherRunning)
            {
                if (launchedLauncherPid != null || config.LauncherPid != 0)
                {
                    launchedLauncherPid = null;
                    launchedLauncherStartTime = null;
                    config.LauncherPid = 0;
                    config.LauncherStartTimeUtcTicks = 0;
                    trackingChanged = true;
                }
            }

            if (gamePid == null)
            {
                if (proxiedGamePid != null || config.ProxiedGamePid != 0)
                {
                    proxiedGamePid = null;
                    config.ProxiedGamePid = 0;
                    config.ProxiedGameStartTimeUtcTicks = 0;
                    trackingChanged = true;
                }
            }
            else if (launcherIsOurs &&
                     (proxiedGamePid == gamePid ||
                      IsProcessStartedAfter(gamePid.Value, launchedLauncherStartTime)))
            {
                // 游戏是由本工具启动的启动器拉起的，卫月会继承同一套代理环境变量
                if (proxiedGamePid != gamePid)
                {
                    proxiedGamePid = gamePid;
                    config.ProxiedGamePid = gamePid.Value;
                    config.ProxiedGameStartTimeUtcTicks = GetProcessStartTimeUtcTicks(gamePid.Value);
                    trackingChanged = true;
                }
            }

            if (trackingChanged)
                config.Save();

            var gameProxied = gamePid != null && proxiedGamePid == gamePid;

            clashStatus.Text = portOpen
                ? $"Clash 端口 {port}：可连接"
                : $"Clash 端口 {port}：无法连接";
            clashStatus.ForeColor = portOpen ? Color.ForestGreen : Color.Firebrick;

            launcherStatus.Text = !launcherRunning
                ? "启动器：未运行"
                : launcherIsOurs
                    ? "启动器：运行中（本工具已接管）"
                    : "启动器：运行中";
            launcherStatus.ForeColor = !launcherRunning
                ? SystemColors.ControlText
                : launcherIsOurs ? Color.ForestGreen : SystemColors.ControlText;

            gameStatus.Text = gamePid == null
                ? "游戏：未运行"
                : gameProxied
                    ? "游戏：运行中（卫月代理已生效）"
                    : "游戏：运行中（未确认代理，若未通过本工具启动请重开游戏）";
            gameStatus.ForeColor = gamePid == null
                ? SystemColors.ControlText
                : gameProxied ? Color.ForestGreen : Color.DarkOrange;
        }
        catch (Exception ex)
        {
            AppLog.Write("刷新状态失败：" + ex.Message);
        }
        finally
        {
            statusBusy = false;
        }
    }

    private async Task StartLauncherAsync()
    {
        var executable = pathBox.Text.Trim();

        if (string.IsNullOrWhiteSpace(executable) || !File.Exists(executable))
        {
            ShowMessage(
                "找不到 XIVLauncherCN.exe。\n请点击“浏览…”选择启动器路径。",
                "路径无效",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
            return;
        }

        if (IsProcessRunning(LauncherProcessName))
        {
            ShowMessage(
                "XIVLauncherCN 已经在运行。\n\n" +
                "请先手动关闭启动器，再通过本工具启动；否则代理不会生效。\n" +
                "本工具不会替你关闭启动器。",
                "需要先关闭启动器",
                MessageBoxButtons.OK,
                MessageBoxIcon.Information);
            return;
        }

        var port = (int)portInput.Value;

        if (!await IsPortOpenAsync(port))
        {
            var result = ShowMessage(
                $"无法连接 127.0.0.1:{port}。\n\n" +
                "Clash 可能没有启动，或者端口填错了。\n" +
                "仍要启动 XIVLauncherCN 吗？",
                "Clash 端口不可用",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Warning,
                MessageBoxDefaultButton.Button2);

            if (result != DialogResult.Yes)
                return;
        }

        var runningGamePid = GetRunningProcessId(GameProcessName);
        if (runningGamePid != null)
        {
            var gameAlreadyProxied = proxiedGamePid == runningGamePid;
            ShowMessage(
                gameAlreadyProxied
                    ? "游戏正在运行，且当前游戏进程已经继承代理。\n\n" +
                      "新启动的启动器不会影响这个游戏进程；只有之后新启动的游戏才会使用新代理。"
                    : "游戏正在运行。\n\n" +
                      "卫月运行在游戏进程里，需要重新启动游戏后才会走代理。",
                "提示",
                MessageBoxButtons.OK,
                MessageBoxIcon.Information);
        }

        config.Port = port;
        config.LauncherPath = executable;
        config.Save();

        var proxy = $"http://127.0.0.1:{port}";

        try
        {
            var startInfo = new ProcessStartInfo(executable)
            {
                UseShellExecute = false,
                WorkingDirectory = Path.GetDirectoryName(executable) ?? string.Empty,
            };

            foreach (var name in new[]
                     {
                         "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY",
                         "http_proxy", "https_proxy", "all_proxy",
                     })
            {
                startInfo.Environment[name] = proxy;
            }

            foreach (var name in new[] { "NO_PROXY", "no_proxy" })
                startInfo.Environment[name] = string.Empty;

            using var process = Process.Start(startInfo);
            if (process == null)
            {
                ShowMessage(
                    "启动失败：系统没有返回进程信息。",
                    "启动失败",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
                return;
            }

            AppLog.Write($"启动 XIVLauncherCN：PID={process.Id}，路径={executable}，代理={proxy}");

            launchedLauncherPid = process.Id;

            try
            {
                launchedLauncherStartTime = process.StartTime.ToUniversalTime();
            }
            catch
            {
                launchedLauncherStartTime = null;
            }

            proxiedGamePid = null;
            config.LauncherPid = process.Id;
            config.LauncherStartTimeUtcTicks = launchedLauncherStartTime?.Ticks ?? 0;
            config.ProxiedGamePid = 0;
            config.ProxiedGameStartTimeUtcTicks = 0;
            config.Save();

            clashStatus.Text = $"已启动（PID {process.Id}），代理：{proxy}";
            clashStatus.ForeColor = Color.ForestGreen;

            await RefreshStatusAsync();
        }
        catch (Win32Exception ex) when (ex.NativeErrorCode == 740)
        {
            AppLog.Write("启动失败：需要管理员权限（740）");
            ShowMessage(
                "启动器要求管理员权限。\n\n" +
                "请先以管理员身份运行本工具，再点击启动。",
                "需要管理员权限",
                MessageBoxButtons.OK,
                MessageBoxIcon.Warning);
        }
        catch (Exception ex)
        {
            AppLog.Write("启动失败：" + ex);
            ShowMessage(
                "启动失败：" + ex.Message,
                "启动失败",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }
    }

    private static async Task<bool> IsPortOpenAsync(int port)
    {
        try
        {
            using var client = new TcpClient();
            using var timeout = new CancellationTokenSource(500);
            await client.ConnectAsync(IPAddress.Loopback, port, timeout.Token);
            return true;
        }
        catch
        {
            return false;
        }
    }

    private bool IsLauncherRunning(out bool isOurs)
    {
        var processes = Process.GetProcessesByName(LauncherProcessName);

        try
        {
            isOurs = launchedLauncherPid is int pid && processes.Any(process => process.Id == pid);
            return processes.Length > 0;
        }
        finally
        {
            foreach (var process in processes)
                process.Dispose();
        }
    }

    private void RestoreTrackedProcesses()
    {
        var changed = false;

        if (config.LauncherPid > 0 &&
            IsProcessStartTimeMatch(config.LauncherPid, config.LauncherStartTimeUtcTicks))
        {
            launchedLauncherPid = config.LauncherPid;
            launchedLauncherStartTime = new DateTime(config.LauncherStartTimeUtcTicks, DateTimeKind.Utc);
        }
        else if (config.LauncherPid != 0 || config.LauncherStartTimeUtcTicks != 0)
        {
            config.LauncherPid = 0;
            config.LauncherStartTimeUtcTicks = 0;
            changed = true;
        }

        if (config.ProxiedGamePid > 0 &&
            IsProcessStartTimeMatch(config.ProxiedGamePid, config.ProxiedGameStartTimeUtcTicks))
        {
            proxiedGamePid = config.ProxiedGamePid;
        }
        else if (config.ProxiedGamePid != 0 || config.ProxiedGameStartTimeUtcTicks != 0)
        {
            config.ProxiedGamePid = 0;
            config.ProxiedGameStartTimeUtcTicks = 0;
            changed = true;
        }

        if (changed)
            config.Save();
    }

    private static bool IsProcessStartTimeMatch(int processId, long startTimeUtcTicks)
    {
        if (processId <= 0 || startTimeUtcTicks <= 0)
            return false;

        try
        {
            using var process = Process.GetProcessById(processId);
            var ticks = process.StartTime.ToUniversalTime().Ticks;
            return Math.Abs(ticks - startTimeUtcTicks) <= TimeSpan.FromSeconds(2).Ticks;
        }
        catch
        {
            return false;
        }
    }

    private static long GetProcessStartTimeUtcTicks(int processId)
    {
        try
        {
            using var process = Process.GetProcessById(processId);
            return process.StartTime.ToUniversalTime().Ticks;
        }
        catch
        {
            return 0;
        }
    }

    private static bool IsProcessStartedAfter(int processId, DateTime? thresholdUtc)
    {
        if (thresholdUtc == null)
            return true;

        try
        {
            using var process = Process.GetProcessById(processId);
            return process.StartTime.ToUniversalTime() >= thresholdUtc.Value.AddSeconds(-2);
        }
        catch
        {
            return false;
        }
    }

    private static int? GetRunningProcessId(string processName)
    {
        var processes = Process.GetProcessesByName(processName);

        try
        {
            return processes.Length > 0 ? processes[0].Id : null;
        }
        finally
        {
            foreach (var process in processes)
                process.Dispose();
        }
    }

    private static bool IsProcessRunning(string processName)
    {
        var processes = Process.GetProcessesByName(processName);

        try
        {
            return processes.Length > 0;
        }
        finally
        {
            foreach (var process in processes)
                process.Dispose();
        }
    }
}
