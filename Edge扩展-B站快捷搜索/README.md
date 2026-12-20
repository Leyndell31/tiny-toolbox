# Edge 扩展 - B站快捷搜索

一个轻量的 Microsoft Edge 扩展（Manifest V3）：划词右键，或点击工具栏图标输入关键词，直接用 B 站搜索。**非官方扩展，与哔哩哔哩无隶属关系。**

![商店展示图](store-assets/screenshot-1-1280x800.png)

## 功能

- **划词右键**：在普通网页选中文字后，右键菜单出现 `在 B 站搜索“…”`；点击后在新标签页打开 B 站搜索结果，搜索词就是选中的文字。
- **图标弹窗**：点击工具栏上的扩展图标，弹出搜索框；输入内容后按回车或点击放大镜按钮，在新标签页打开 B 站搜索结果。
- 空内容不搜索；自动去掉首尾空白、合并连续空白；不保存输入，也不保存搜索历史。
- 界面为中文；图标为原创设计（粉蓝渐变圆角方块、放大镜与渐变播放三角）。

## 安装

**[在 Microsoft Edge 加载项商店安装 B站快捷搜索](https://microsoftedge.microsoft.com/addons/detail/b%E7%AB%99%E5%BF%AB%E6%8D%B7%E6%90%9C%E7%B4%A2/glpcjjgcjjgdhdehikidbjmbamhlfilb)**

v1.0.0 已于 2026-12-20 通过 Microsoft Edge 审核并上架。安装后可在工具栏的扩展菜单中固定图标，方便点击弹出搜索框。

扩展工程在 `extension/`，由 Partner Center 上传的扩展包在 `dist/`。本地临时加载只用于开发测试，不面向普通用户。

## 权限与隐私

- 只申请 `contextMenus` 一项权限。
- **没有** host permissions、内容脚本、存储、账号、服务器、统计或远程代码。
- 选中或输入的文字只在浏览器本地用于生成 B 站搜索网址；用户主动搜索时，搜索词才会作为网址参数发送给 B 站。扩展不保存，开发者不接收。
- 详细说明见 [隐私政策](隐私政策.md)，公开版本：[GitHub 页面](https://github.com/Leyndell31/tiny-toolbox/blob/main/Edge扩展-B站快捷搜索/隐私政策.md)。

## 目录结构

| 路径 | 用途 |
|---|---|
| `extension/` | 扩展本体，也是打包上传的内容根目录 |
| `tests/` | 自动测试；`artifacts/` 是生成物，不提交 |
| `tools/` | 图标生成、商店截图合成、zip 打包脚本 |
| `store-assets/` | 商店用图标、1280×800 展示图、上架文案草稿 |
| `dist/` | `tools/package_extension.py` 生成的可上传 zip 与 SHA-256 |
| `设计稿/图标草案/` | 图标设计草案与最终选用的 B 方案生成脚本 |
| `隐私政策.md` | 隐私说明源文件，也是公开给商店的隐私政策 |

开发决策、踩坑记录和后续待办见本地 `DEVNOTES.md`；按项目约定它是本地文件，已写入 `.gitignore`，不随公开仓库发布。

## 开发与验证

环境：Node.js 24+、Python 3.12+（`Pillow`、`numpy`）以及 Windows 上的 Microsoft Edge。

```powershell
# 11 项单元 / 清单 / 文件结构测试
node tests/extension.test.mjs

# 真实 Edge 端到端测试（使用临时独立浏览器配置，不碰日常 Edge 配置）
node tests/edge-e2e.mjs

# 从最终图标草案重新生成各尺寸图标与商店图标
python tools/build_icons.py

# 生成可上传到 Partner Center 的扩展包
python tools/package_extension.py

# 用真实弹窗截图合成 1280x800 商店展示图（需先跑 E2E 生成截图）
python tools/build_store_screenshot.py
```

Edge 端到端测试覆盖：扩展加载、service worker、菜单注册、弹窗自动聚焦与按钮禁用、真实键盘输入和回车提交、点击搜索按钮、空白拦截、关键词编码、搜索后弹窗关闭以及重新打开为空。2026-12-20 的测试结果：Edge 159.0.4402.55，16 项通过；测试产物写入 `tests/artifacts/`（不提交）。

> Edge 在受限沙箱中可能因多进程管道被拒绝而无法启动；测试脚本本身只使用独立临时 profile，结束时会关闭浏览器并清理。普通本地终端运行不受影响。

## 版本记录

- **1.0.0**（2026-12-20）：首个版本，已通过 Microsoft Edge 商店审核并上架。划词右键搜索 + 工具栏弹窗搜索；仅 `contextMenus` 权限；原创图标。

## 许可证

MIT，见仓库根目录的 [LICENSE](../LICENSE)。
