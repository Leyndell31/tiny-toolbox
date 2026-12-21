# 第三方数据与许可

本项目的**原创源代码**采用 MIT 许可（仓库根目录的 `LICENSE`）。下列第三方词典数据按各自许可证提供，尤其 **CC-CEDICT 数据采用 CC BY-SA 4.0，不是 MIT**。许可证只约束对应的数据文件，不要求把原创代码改成 CC BY-SA。

## ECDICT（离线英汉词典数据）

- 项目：**ECDICT — Free English to Chinese Dictionary Database**
- 来源：<https://github.com/skywind3000/ECDICT>
- 固定版本：`39cfb9672c0906b63569e0453c2e6abfb9ab182a`（2026-11-02）
- 许可证：**MIT**
- 版权：Copyright (c) 2025 Linwei
- 完整许可证原文随扩展一起分发：`extension/data/ECDICT-LICENSE.txt`

本扩展使用了该数据的一个裁剪子集，并在 `tools/build_dictionary.py` 中转换为紧凑 JSON：保留词频/考试标签/Collins/Oxford 标记覆盖的常用单词，并附带其词形变化映射（例如 went → go）。这些改动不改变原数据许可证；MIT 许可证要求保留的版权与许可声明已随数据一并包含在扩展包内。

## CC-CEDICT（离线汉英词典数据）

- 项目：**CC-CEDICT — Chinese-English dictionary**
- 发布：MDBG 与 CC-CEDICT 贡献者
- 来源：<https://cc-cedict.org/>、<https://www.mdbg.net/chinese/dictionary?page=cc-cedict>
- 使用的快照：官方 CC-CEDICT Editor GZip 导出（<https://cc-cedict.org/editor/editor_export_cedict.php?c=gz>），数据头日期 `2026-12-21T10:02:36Z`，125,611 条
- 原始 `.txt.gz` SHA-256：`dca71996915c1167f14d2dad553a5fb31d5a074aebd78a403169e2e688cd18e6`
- 许可证：**Creative Commons Attribution-ShareAlike 4.0 International（CC BY-SA 4.0）**
- 许可链接：<https://creativecommons.org/licenses/by-sa/4.0/>
- 署名：CC-CEDICT contributors and MDBG；原始 CEDICT Copyright (C) 1997, 1998 Paul Andrew Denisowski
- 随包附带：`extension/data/CC-BY-SA-4.0.txt`（完整法律文本）、`extension/data/CC-CEDICT-NOTICE.txt`（来源、署名、修改说明）

本扩展使用 `tools/build_cedict.py` 把 CC-CEDICT 文本导出转换为紧凑 JSON（`extension/data/cc-cedict.json`）：保留全部词条和英文释义，把数字声调拼音转为声调符号，以 `[繁体, 简体或 null, 拼音, 英文释义[]]` 数组保存；运行时按简繁词头建立索引。**修改后的 CC-CEDICT 派生数据 `cc-cedict.json` 继续按 CC BY-SA 4.0 提供**，不得改标为 MIT；再分发或修改该数据时须保留署名、许可链接并注明修改，且按相同方式共享该数据。该数据许可不改变扩展原创源代码的 MIT 许可。

除 ECDICT 与 CC-CEDICT 数据外，扩展的界面与逻辑代码为原创。没有使用第三方运行时 JavaScript 库、远程脚本或远程样式。

## 在线翻译服务

扩展本身不包含、也不分发火山引擎机器翻译或百度翻译的 SDK；只通过 HTTP 调用用户自己开通的账号接口。使用这些服务时还须遵守相应服务商的条款与隐私政策。Azure 在线源已在 0.10.0 移除，扩展包中不再包含 Azure 相关代码或权限。
