# tiny-toolbox

自己写的小工具，源码公开，成品放在 [Releases](https://github.com/Leyndell31/tiny-toolbox/releases)。

## 工具

| 工具 | 说明 | 获取 |
|---|---|---|
| [卫月代理工具](卫月代理工具/) | 只让 XIVLauncherCN（卫月）和游戏进程里的卫月走本地 Clash，不开系统代理 | [下载 exe](https://github.com/Leyndell31/tiny-toolbox/releases/download/dalamud-proxy-tool/dalamud-proxy-tool.exe) |
| [篡改猴脚本 - B站网页搜索开关](篡改猴脚本-B站网页搜索开关/) | 在 B 站搜索历史旁加一个开关，关掉后不再记录新搜索 | [安装脚本](https://github.com/Leyndell31/tiny-toolbox/releases/download/bilibili-search-history-toggle/bilibili-search-history-toggle.user.js) |

## 约定

- 每个工具一个中文目录，目录里的 `README.md` 写用途、安装和用法；
- 成品放 Release：tag 就是工具 id，资产名固定，更新时覆盖同一个 tag，所以 README 里的下载链接长期有效；
- 目录里带源码的工具（目前是卫月代理工具）可以直接编译：`dotnet publish DalamudProxyTool/DalamudProxyTool.csproj -c Release -o out`。

## 许可证

MIT，见 [LICENSE](LICENSE)。
