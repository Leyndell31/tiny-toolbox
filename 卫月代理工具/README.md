# 卫月代理工具

只给 XIVLauncherCN（卫月）单独套本地代理：由它拉起启动器，启动器和之后进入的游戏进程（卫月就跑在游戏进程里）的 HTTP(S) 请求都交给 Clash，浏览器等其它程序不受影响，不用开系统代理。

## 安装

1. 先装 [.NET 10 桌面运行时](https://dotnet.microsoft.com/download/dotnet/10.0)（x64）；
2. 下载 [dalamud-proxy-tool.exe](https://github.com/Leyndell31/tiny-toolbox/releases/download/dalamud-proxy-tool/dalamud-proxy-tool.exe)，双击运行，免安装。

## 使用

1. 先完全退出 XIVLauncherCN 和游戏；
2. 端口填 Clash 的混合端口（默认自动读 Clash Verge Rev 的配置，读不到用 7897），启动器路径一般能自动探测；
3. 点「启动 XIVLauncherCN」，再从它进游戏即可。

托盘菜单可以「开机自启」和静默启动（只留托盘图标）。配置和日志在 `%APPDATA%\DalamudProxyTool`。

游戏已经在跑的话，要先退出游戏、从这个启动器重新进，新进程才会继承代理。

源码在 `DalamudProxyTool/`，用 Visual Studio 2026 打开 `.csproj` 或直接 `dotnet publish` 即可。

## 许可证

MIT，见仓库根目录的 [LICENSE](../LICENSE)。

本项目与 XIVLauncherCN、卫月（Dalamud）、Clash 及其图形客户端的开发者无关，只是通过环境变量给启动器进程设置代理。
