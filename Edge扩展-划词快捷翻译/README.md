# Edge 扩展 - 划词快捷翻译

一个轻量的 Microsoft Edge 扩展（Manifest V3）：在网页上划选文字后，从右键菜单点“翻译”查看结果；点击工具栏图标也能输入文字翻译。**支持中英互译、双向词典 + 在线翻译对照、点击朗读：**中文自动译成英文，英文/德语/俄语等其他语言自动译成中文；英文单词显示 ECDICT 离线词典释义与在线翻译，中文词条显示 CC-CEDICT 离线拼音/英文释义与在线翻译。喇叭用浏览器自带语音朗读，不需要额外 TTS Key。

![图标](store-assets/icon-512.png)

当前版本 **0.11.0** 已于 2026-12-29 通过 Microsoft Edge 加载项商店审核并上架。

[在 Microsoft Edge 加载项商店安装](https://microsoftedge.microsoft.com/addons/detail/%E5%88%92%E8%AF%8D%E5%BF%AB%E6%8D%B7%E7%BF%BB%E8%AF%91/hkphjcbkdpdibljkgckghbiefeafcegi) · [公开仓库](https://github.com/Leyndell31/tiny-toolbox/tree/main/Edge%E6%89%A9%E5%B1%95-%E5%88%92%E8%AF%8D%E5%BF%AB%E6%8D%B7%E7%BF%BB%E8%AF%91) · [下载扩展包（GitHub Release）](https://github.com/Leyndell31/tiny-toolbox/releases/download/huaci-quick-translate/huaci-quick-translate.zip) · [公开隐私政策](https://github.com/Leyndell31/tiny-toolbox/blob/main/Edge%E6%89%A9%E5%B1%95-%E5%88%92%E8%AF%8D%E5%BF%AB%E6%8D%B7%E7%BF%BB%E8%AF%91/%E9%9A%90%E7%A7%81%E6%94%BF%E7%AD%96.md)

## 功能

- **网页划词（右键菜单触发）**：在普通网页选中文字，打开浏览器右键菜单，点击 **`翻译“…”`**，才会在选区附近弹出结果。**仅仅选中或右键点击不会自动弹窗。**
  - **中文 → 英文（词条对照）**：选中中文后查 CC-CEDICT 汉英词典（精确匹配简体/繁体词条），有词条时显示拼音和英文释义，同时调用在线翻译成英文，两部分一起显示。
  - 中文自由组合词、整句没有 CC-CEDICT 词条时，仍只显示在线英文译文；词典未命中不会阻止在线翻译。
  - **英文单词 → 中文（对照显示）**：查离线 ECDICT 获得音标、多个词性的中文释义（变形词会提示原形，如 `went → go`），同时调用在线翻译；两部分一起显示在卡片里。
  - 离线词典未收录的英文单词：只显示在线译文。
  - 在线翻译部分会显示每个已启用源各自的结果。某个源未配置凭据、认证失败或网络错误时，本地词典和其他成功源的译文仍会显示，失败源单独显示错误说明和“去设置”；不会把整个查词变成错误页。失败或部分成功的结果不缓存。
  - **额度提示**：配置在线凭据后，每次查询英文单词或命中 CC-CEDICT 的中文词条都会向所有已启用且有凭据的在线源同时发起翻译，并分别计入各服务字符额度（用户明确接受用于对照）；相同文本、方向、可用源列表都成功的完整结果在后台存活期间会使用内存缓存，避免重复扣额度。未配置凭据时不会发在线请求。
  - **其他语言 → 中文**：德语、俄语、法语等以及英文短语、短句，调用所选在线翻译源译成简体中文。
  - 方向自动判断：文本含中文字符（且没有日文假名/韩文谚文）时目标为英文，其余情况目标为中文。混有少量英文的中文句子也会译成英文；纯日文/韩文仍译成中文。
  - 鼠标划词本身不会触发翻译；选好后必须从右键菜单点“翻译”。纯数字、标点、表情不会触发；内容上限 1000 个字符。
- **工具栏弹窗**：点击扩展图标弹出输入框，自动聚焦；`Enter` 翻译，`Shift+Enter` 换行，也可以点击翻译箭头按钮。
  - 支持单词、短语、短句和中英双向输入，方向判断与划词一致；英文单词和命中 CC-CEDICT 的中文词条在弹窗里同样显示“词典释义 + 在线翻译”对照，其他中文输入走在线翻译成英文。
  - **关闭弹窗即清空**：移开鼠标/弹窗消失后，已输入的文字和展示的结果都不会保留；再次打开是空白输入框。旧版本可能留在 `chrome.storage.session` 的 `lastPopupState` 会在新版弹窗首次打开时清除。
  - 译文可一键复制。
- **两个可同时启用并同时显示结果的在线翻译源，由用户自带密钥（Azure 已移除）**：
  - **火山引擎文本翻译**：使用 AccessKey ID / Secret Access Key 做请求签名，源语言自动检测，目标简体中文或英文。
  - **百度翻译 · 通用文本翻译**：使用 APP ID + 密钥在本地做 MD5 签名，表单 POST 到百度翻译开放平台，源语言自动检测，目标简体中文或英文。
  - 设置页可以**同时勾选两个源**。当两个源都启用且凭据完整时，每次翻译会**并发请求两个源，并把两份在线译文一起显示**（各有独立来源标题和喇叭）；不会用一个结果替换/顶掉另一个。没有“首选/备用”排序。
  - **翻译单词**：词典命中时会显示词典 + 火山引擎译文 + 百度译文，三块一起出现（英文单词用 ECDICT，中文词条用 CC-CEDICT）；词典未命中则只显示两个在线源的结果。
  - **翻译短句/短语**：没有本地词典时，两个已启用且有凭据的在线源各显示一份译文。
  - 某个源失败不影响另一个：成功源的译文继续显示，失败源单独显示错误面板。两个源都失败时纯翻译显示合并错误；词典命中时保留本地词典并内联两个源的错误。只勾选一个源时只显示该源的结果。
  - 取消勾选某个源不会删除已填凭据；重新勾选即可恢复同时查询。测试连接会同时向所有已启用且有凭据的源各发一次 `Hello`，并显示每个结果/错误。
- **点击朗读（浏览器自带语音）**：翻译卡片的**原文后面**和**译文后面**各有一个喇叭，工具栏弹窗和网页结果浮层一致。
  - 原文喇叭：读原文，用原文语言对应的语音（如 `DeepSeek` 用英文 en-US，`你好世界` 用中文 zh-CN；优先使用翻译源返回的检测语言，缺失时按文字推断）。
  - 译文喇叭：读译文，用目标语言对应的语音（英→中用中文 zh-CN；中→英用英文 en-US）。
  - 对照卡片：英文词头后面有一个喇叭读原词；中文 CC-CEDICT 词头后面有一个喇叭用中文读原文（标题“朗读原文”）；有在线译文时，译文后面还有一只喇叭读译文。在线翻译未完成时只有词头喇叭。
  - 点击开始朗读，再点一次停止；点击另一段会先停止上一段再读新的；朗读结束按钮自动恢复。加载中和错误提示时不显示喇叭。
- **可选音色**：设置页新增“朗读音色（可选）”卡片，可分别选择英文音色和中文音色。
  - 下拉列表来自当前电脑 Edge 的 `speechSynthesis.getVoices()`，只列英语/中文语音，显示名称、语言、系统默认/在线标记；默认是“自动选择（使用系统默认）”。
  - 每个下拉旁有“试听”按钮，用当前选择朗读示例；点“保存设置”后，新的弹窗和刷新后的网页浮层都会使用所选音色。
  - 英文原文/译文共用“英文音色”，中文原文/译文共用“中文音色”；其他语言（如德语）仍按检测语言自动选。
  - 选过的音色在本机不可用（如更换电脑/语音包被删）时自动回退到原来的按语言选择，不会导致朗读失败；设置页会提示。
  - 使用浏览器 `speechSynthesis` 与本机已安装的语音包，**不新增权限、不发语音网络请求、不需要单独的 TTS Key**；没有语音输出的机器仍可正常翻译。
- **设置页**：使用方法说明、勾选启用火山引擎/百度翻译（可只选一个或两个同时选中）、填写凭据、保存并测试连接。
- **不包含**整页翻译、AI 大语言模型、生词本、截图翻译等功能。

## 安装与使用

已在 [Microsoft Edge 加载项商店](https://microsoftedge.microsoft.com/addons/detail/%E5%88%92%E8%AF%8D%E5%BF%AB%E6%8D%B7%E7%BF%BB%E8%AF%91/hkphjcbkdpdibljkgckghbiefeafcegi) 上架（扩展 ID：`hkphjcbkdpdibljkgckghbiefeafcegi`），点击“获取”安装即可。开发/自用也可以在 `edge://extensions` 打开“开发人员模式”，点击“加载解压缩的扩展”，选择本项目的 `extension` 目录，或使用 GitHub Release 的扩展包。

首次安装后：

1. 点击工具栏的扩展图标，再点右上角齿轮（或 `edge://extensions` → 扩展的“扩展选项”）。
2. 设置在“在线翻译源”里可以同时勾选 **火山引擎**和 **百度翻译**（默认两个都勾选）；只勾一个则只用该源。两个都勾选时会同时请求两个源，并把译文一起显示。
   - **火山引擎**：在控制台开通“机器翻译 → 文本翻译”，在访问控制里创建 AccessKey。扩展用 Secret Access Key 在本地计算 v4 签名；建议用仅有机器翻译权限的子用户密钥。
   - **百度翻译**：用已有百度账号登录 [百度翻译开放平台](https://fanyi-api.baidu.com/)，完成开发者/个人认证（选择个人开发者）→ 开通“通用文本翻译”（个人认证可升级高级版）→ 在“开发者信息”或应用信息中取得 **APP ID** 与 **密钥**，填到扩展设置。详细注册流程见下文。
3. 点击“保存设置”。可点“保存并测试连接”，它会真实向每个已启用且有凭据的源同时发送一次 `Hello`，各消耗极少量字符额度，并分别显示结果。
4. 回到普通网页，用鼠标选中文字（英文会译成中文，中文会译成英文）；在选区上点右键，选择 **`翻译“…”`**。也可以点击工具栏图标直接输入。
   - 如果网页是在安装/更新扩展之前就打开的，请先刷新一次页面，右键菜单和新版内容脚本才会生效。

不配置任何密钥时，**英文单词（ECDICT）和命中 CC-CEDICT 的中文词条仍可离线查询**，只是在卡片里提示在线对照未完成；中文短语/句子、英文短语/句子以及其他语言会提示“还没有配置……”，点击“打开设置”即可去填写。

### 百度翻译 API 注册流程（已有百度账号）

百度账号就是百度翻译开放平台的登录账号，**不需要另外注册一个平台账号**；但第一次使用通用文本翻译 API 仍需要完成开发者认证、开通服务并取得 APP ID/密钥：

1. 打开 [百度翻译开放平台](https://fanyi-api.baidu.com/)，用已有百度账号登录，进入“管理控制台”。
2. 首次进入按提示注册为**个人开发者**并完成个人实名认证（准备身份证/手机号等；这是百度翻译开放平台的开发者认证，不是付费会员）。个人认证通过后通用文本翻译可升级为高级版。
3. 在控制台开通“**通用文本翻译**”服务（若页面提供版本选择，个人使用优先选个人认证可用的高级版；页面没有升级入口时先用标准版）。如要求创建应用：应用名可写“划词快捷翻译”，服务选通用文本翻译；应用回调/服务器地址等非必要项不要乱填。
4. 在“开发者信息”或应用详情中复制 **APP ID** 和 **密钥**。注意：这是百度翻译开放平台的 APP ID/密钥，不是百度地图、百度智能云或其他百度产品的 Key，两套不通用。
5. 回到扩展设置页，确认勾选“百度翻译 · 通用文本翻译”，APP ID 填第一步复制的数字 ID，密钥填对应密钥，点“保存设置”。如果火山引擎也勾选且有凭据，之后每次翻译会同时显示火山和百度的译文；再点“保存并测试连接”，成功会分别显示两源结果（会真实消耗少量字符额度）。

测试连接常见报错：`52003`/`54001` 多为 APP ID 或密钥填错；`90107` 为个人认证还没通过/未生效；`58002` 为通用文本翻译服务未开通或被停用；`54004` 为余额/免费额度不足；`58000` 多与 IP 白名单有关。两个源可以同时启用并同时显示结果；如果只想用其中一个，取消勾选另一个即可，不需要删除它的密钥。

### 免费额度提示（2026-12 查到的公开资料，以官网/控制台为准）

- 火山引擎文本翻译：每月前 200 万字符免费，超出按量计费；请在控制台设置消费预警。
- 百度翻译通用文本翻译：标准版每月约 5 万字符免费，个人认证高级版每月约 100 万字符免费（超出约 49 元/百万字符）；额度、认证政策与计费以[百度翻译开放平台定价页](https://fanyi-api.baidu.com/product/112)及控制台为准。

## 权限与隐私

- `permissions: ["storage", "contextMenus"]`：`storage` 用于保存设置/凭据，并清理旧版本遗留的弹窗状态（新版不保存弹窗输入或结果）；`contextMenus` 用于注册只在选中文字时出现的原生右键菜单项 `翻译“…”`。
- `host_permissions` 只包含两个实际调用的翻译接口域名（Azure 相关权限已移除）：
  - `translate.volcengineapi.com`
  - `fanyi-api.baidu.com`
- 内容脚本只注入 `http://*/*` 和 `https://*/*`（含子框架），用于在右键前记录选区位置、接收后台转发的浏览器 `selectionText`、显示 Shadow DOM 结果卡片。为了在浮层里使用所选朗读音色，它会读取本机设置中的 `speech` 音色标识；不会使用或发送 API Key/AccessKey。
- 选中文字由浏览器的 `contextMenus.onClicked` 事件通过 `info.selectionText` 提供，比在扩展自己的脚本里重新读取 `window.getSelection()` 更可靠；扩展再按 `info.frameId` 把请求发到真正拥有选区的子框架。
- **扩展包不含开发者的任何密钥。** 火山引擎 AccessKey、百度翻译 APP ID/密钥只保存在本机 `chrome.storage.local`，不写入源码，不随 Edge 账号同步。它们没有额外加密；能访问 Windows 账户或 Edge 配置目录的人可能读取，请不要在共享电脑保存长期密钥。
- 只有用户主动触发翻译时才把选中的文字/输入的文字发送给所选翻译源（火山引擎或百度翻译；两个都启用且有凭据时会**同时发送给两个源**）；开发者不运营服务器，不收集、不保存数据，无统计。
- 内置 ECDICT 与 CC-CEDICT 词典的查询本身在本机完成；但为了“词典 + 在线翻译”对照，只要用户主动触发英文单词或中文词条翻译且已配置在线凭据，文本也会发送给所选在线翻译源。未配置凭据时只显示本地词典（如有）和在线未完成提示，不联网。
- 点击朗读只把要读的文字交给浏览器自带的语音引擎（`speechSynthesis`），由本机语音包合成；扩展不接入云端 TTS、不发送额外网络请求。
- 所选英文/中文音色标识与其它设置一起保存在本机 `chrome.storage.local`，不上传、不随 Edge 账号同步。
- 详见 [隐私政策.md](隐私政策.md) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 已知限制

- 只支持普通 `http/https` 网页；`edge://`、扩展商店、`file://`、PDF 阅读器、Canvas/图片文字、浏览器内部页面无法划词。
- 输入框、`textarea` 内的选区和结果卡片定位未做专项适配（浏览器可能仍提供右键“翻译”，但卡片会退到页面上方）；这类场景建议用工具栏弹窗输入。
- 子框架（iframe）内会有独立的结果卡片，位置受该框架视口限制，可能被小框架裁切。
- 翻译只在浏览器原生右键菜单的 `翻译“…”` 被点击后才触发。某些网页会拦截/替换右键菜单，此时请改用工具栏弹窗。
- 内置 ECDICT 英汉词典为常用词子集：58,249 个词头 + 43,920 条词形映射；约 5.2 MB，只含英文词条。它用于英文单词→中文；中文词条使用下面的 CC-CEDICT 汉英词典。
- 内置 CC-CEDICT 汉英词典为 125,611 条的完整快照：约 10.7 MB JSON，含简体/繁体词头、声调符号拼音和英文释义。只支持**精确词条匹配**，自由组合词（如“深度搜索”通常没有整词词条）、整句不会拆词查询；未命中仍可仅显示在线译文。
- 翻译方向用轻量脚本判断，不是完整语言识别：含中文字符（且无日文假名/韩文谚文）就译成英文，其余译成中文。纯汉字的日文会被当成中文译成英文；混有假名的日文/韩文会译成中文。要固定方向时可后续再加手动选择。
- 在线翻译的实际质量、可用性和配额取决于所选服务（火山引擎 / 百度翻译）；本版本没有内置免费共享通道。用户已在本机配置火山引擎和百度高级版的真实凭据，反馈百度翻译效果不错（`DeepSeek → 深度求索`）；短语/习语质量两源可能明显不同：用户实测 `look up` 时火山直译为“向上看”，百度译为“查找”。自动化测试只使用假凭据/mock 响应，真实译文由用户本机手测确认。
- **对照模式的额度**：配置在线凭据后，每次查询英文单词或命中 CC-CEDICT 的中文词条都会向所有已启用且有凭据的在线源同时发起翻译（不再因为本地词典命中而跳过），会分别消耗各服务的字符额度；未命中词典的短语/句子等原来就调用在线 API。**两个源都启用时每次翻译会同时计入两边额度**。只有所有候选源都成功的完整结果才使用内存缓存；文本、方向、可用源列表相同则命中缓存不重复请求。部分成功或失败的结果不缓存，下次会重试所有已启用且有凭据的源；不配置凭据则不发起在线请求，只显示本地词典和内联未完成提示（如有）。
- 对照范围：英文单词用 ECDICT 对照中文在线译文；中文词条用 CC-CEDICT 对照英文在线译文。英文短语/句子和未命中 CC-CEDICT 的中文短语/句子只有在线译文。两个在线源都失败时不会显示 API 译文，但本地词典卡片仍可用。Azure Dictionary Lookup 已随 Azure 源一起移除。
- Edge 扩展商店包的体积会因 CC-CEDICT 增加约 4 MB（压缩后）；这是完整本地汉英词典的代价。词典快照固定为 2026-12-21，不包含之后新增的 CC-CEDICT 修订。
- **火山引擎**：用户已在本机用真实的子用户 AK/SK 配置成功（2026-12-21），服务开通与密钥流程已验证；中文→英文的真实输出质量仍建议用 `你好世界` 等样例手测。
- **百度翻译**：0.9.0 新接入；用户已于 2026-12-21 完成个人高级版认证并填入真实 APP ID/密钥，实际翻译成功，反馈效果不错，`DeepSeek` 能识别为“深度求索”（密钥只在本机，不写入项目）。此前单元测试用 Node `crypto` 的 MD5 对照独立验证 UTF-8 签名，E2E 用 SW `fetch` mock 验证空白弹窗翻译、`测试连接`、请求表单、目标语言、错误码映射与设置页；另用无效 APP ID/假签名探测真实百度端点，HTTP 200 返回 `52003 UNAUTHORIZED USER`。真实账号已实测连通；免费额度剩余、长期稳定性等仍以用户控制台/实际使用为准。
- **双源同时显示（0.11.0）**：设置页可以同时启用两个源，每次查询**并发请求两源并同时显示各自译文**；单词命中词典时显示“词典 + 火山译文 + 百度译文”，短语无词典时显示两份在线译文。某源失败时，成功源的译文继续显示、失败源单独显示错误面板；只有两源都失败才显示合并错误（词典命中时保留本地词典与合并提示）。**真实两源同时输出的质量/延迟、真实账号额度与长期稳定性仍需用户实际使用观察**；自动化在线请求为 mock，不调用真实 API。旧 v0.10 的 `primaryProvider` 会被忽略，v0.9 单选设置仍迁移为同时启用两个已填完整凭据的源（没有首选/备用顺序）。
- **朗读**：音质和可用音色取决于 Windows/Edge 已安装的语音包；通常是系统基础语音，不是 Edge“大声朗读”的在线神经网络音色。自动化用替身验证了弹窗两个按钮的语言/音色选择、切换/停止/结束状态；网页浮层用真实 speech API 验证按钮切换。真实扬声器是否发声仍需用户手听确认。弹窗关闭后浏览器可能停止仍在播放的语音，网页内浮层的朗读通常可继续；朗读结果受系统音量/静音影响。其他语言（如德语）按检测到的语言代码请求对应语音，但电脑未必装有该语言语音包。

## 目录结构

| 路径 | 用途 |
|---|---|
| `extension/` | 扩展本体，也是打包上传的根目录 |
| `extension/lib/` | 纯 JS 模块：文本规则、设置、火山引擎/百度翻译、ECDICT/CC-CEDICT 查询、多源并发调度与同时展示；`azure.js` 已删除 |
| `extension/lib/baidu.js` | 百度通用文本翻译：纯 JS UTF-8 MD5 签名、表单请求、响应与错误码映射 |
| `extension/data/ecdict-basic.json` | 裁剪后的离线词典（ECDICT 数据） |
| `extension/data/ECDICT-LICENSE.txt` | ECDICT 的 MIT 许可证原文 |
| `extension/data/cc-cedict.json` | CC-CEDICT 汉英词典快照：125,611 条，约 10.7 MB（**CC BY-SA 4.0**） |
| `extension/data/CC-BY-SA-4.0.txt` | CC BY-SA 4.0 完整法律文本 |
| `extension/data/CC-CEDICT-NOTICE.txt` | CC-CEDICT 来源、快照日期、署名、修改说明 |
| `tests/extension.test.mjs` | Node 单元与结构测试 |
| `tests/edge-e2e.mjs` | 真实 Edge（无头、临时独立配置）端到端测试 |
| `tests/artifacts/` | 测试截图与报告（本地生成，已忽略） |
| `tools/build_dictionary.py` | 从 ECDICT 全量 CSV 重建离线词典（可复现，版本已固定） |
| `tools/build_cedict.py` | 从固定 CC-CEDICT 文本快照重建 `cc-cedict.json`（校验源文件 SHA-256，并转拼音声调） |
| `tools/build_icons.py` | 生成原创图标 |
| `tools/package_extension.py` | 生成可上传到 Partner Center 的 zip 与 SHA-256 |
| `store-assets/` | 图标与商店上架文案 |
| `store-assets/edge-store-ready/` | Edge 商店提交资料：300×300 logo、2 张 1280×800 截图、可选推广图、上架文案与中文提交清单 |
| `dist/` | 生成的扩展包与 SHA-256 |
| `DEVNOTES.md` | 本地开发笔记（已忽略，不公开） |

## 商店上架

**0.11.0 已于 2026-12-29 通过 Microsoft Edge 加载项商店审核并上架**：[划词快捷翻译](https://microsoftedge.microsoft.com/addons/detail/%E5%88%92%E8%AF%8D%E5%BF%AB%E6%8D%B7%E7%BF%BB%E8%AF%91/hkphjcbkdpdibljkgckghbiefeafcegi)（扩展 ID：`hkphjcbkdpdibljkgckghbiefeafcegi`）。

Microsoft Edge Add-ons 的提交资料保留在 [store-assets/edge-store-ready/提交清单-zh-CN.md](store-assets/edge-store-ready/提交清单-zh-CN.md)：包括 300×300 logo、2 张 1280×800 截图、可选的小/大推广图、`listing-zh-CN.md`（名称、简短描述、详细描述、搜索词）、权限/隐私填写说明和认证说明模板，供后续版本更新与商店资料核对使用。对应安装包为 `dist/huaci-quick-translate-0.11.0.zip`。

## 开发与验证

环境：Node.js 24+、Python 3.12+（Pillow、numpy）以及 Windows 上的 Microsoft Edge。

```powershell
# 33 项单元/清单/文件结构测试
node tests/extension.test.mjs

# 37 项真实 Edge 端到端测试（临时配置，不碰日常 Edge）
node tests/edge-e2e.mjs

# 重新生成图标（普通用户不需要）
python tools/build_icons.py

# 重新生成离线词典（从固定版本的 ECDICT；默认下载到系统临时目录）
python tools/build_dictionary.py

# 重新生成 CC-CEDICT 汉英词典（默认下载官方导出并校验固定快照 SHA-256）
python tools/build_cedict.py

# 生成可上传到 Partner Center 的扩展包
python tools/package_extension.py
```

2026-12-21 的验证结果：

- `node tests/extension.test.mjs`：**33 项通过**。**0.11.0 重点**：设置去掉 `primaryProvider`（旧字段丢弃）、保留双源同时启用迁移；service 重写为并发 `Promise.all` 查询所有已启用且有凭据的源：英文单词返回 ECDICT + 两源译文数组，中文词条返回 CC-CEDICT + 两源译文数组，短语返回 `kind:multi` 两源译文；每个源独立结果/错误（部分失败仍返回成功源 + 失败源错误），全部失败抛/内联 `ALL_PROVIDERS_FAILED`；只有所有候选都成功的完整结果才缓存，部分成功/失败不缓存；单独启用一个源保留单源结果形状；`testProvider` 同时查询并返回每源结果/错误；`getSpeechEntries` 为每个成功译文生成带 `provider` 的目标朗读条目（combined 还保留 word；multi 保留 source）；原火山 v4、百度 MD5/错误映射、词典、音色测试保持。
- `node tests/edge-e2e.mjs`：**37 项通过**，Edge **159.0.4402.72**，独立临时 profile。**0.11.0 新增/改写**：设置页确认没有 Azure UI、没有 primary/backup 下拉，双源默认勾选且两块凭据面板可见，说明文字写明同时请求；保存两源假凭据、取消/恢复勾选/只启用单源的门控均通过。真实后台 + SW fetch mock 下：短句 `Good morning` 的弹窗同时显示火山 `早上好（火山）` 与百度 `早上好（百度）` 两个在线面板，来源标签/页脚 “火山引擎文本翻译 + 百度翻译”，一个 source 朗读 + 两个带 provider 的 target 朗读；模拟火山 503 时弹窗仍保留百度译文并显示火山独立错误面板（部分失败两源都展示）；英文单词 `hello` 的浮层同时显示 ECDICT 词典 + 火山 `你好（火山）` + 百度 `你好（百度）` 三块，来源“ECDICT 离线词典 + 火山引擎文本翻译 + 百度翻译”，word 朗读 + 两个带 provider 的 target 朗读；`testProvider` 同时返回两源 `Hello` 结果。保存 `popup-multi-phrase.png`、`overlay-multi-word.png`。其余 ECDICT/CC-CEDICT 单源模拟测试、弹窗不持久化、音色测试保持。
- 朗读/音色自动化：弹窗、设置页用注入的 `speechSynthesis` 替身精确验证按钮/状态/语言/音色选择/切换/试听/保存；网页浮层用真实浏览器 speech API 验证按钮布局与切换状态。**真实扬声器的声音、音量与音色未自动化验证**；真实系统音色列表/发声需要用户在本地“试听”并手听。
- 测试使用真实的 CC-CEDICT/ECDICT 数据和真实 Edge 界面；自动化测试**没有调用真实火山引擎/百度翻译接口**（更不再有 Azure 测试），在线调用都使用假凭据和 SW fetch mock。真实火山/百度凭据已由用户在本机配置并手测成功（2026-12-21；百度 `DeepSeek → 深度求索`）；`0.11.0` 的“同时显示两源结果”只用 mock 响应验证，真实两源同时返回的文案/延迟/限额未在线上触发。
- 设置的模拟 Key 仅写入临时测试 profile，测试结束即删除。

## 版本记录

- **0.11.0**（2026-12-21；2026-12-29 通过 Microsoft Edge 加载项商店审核并上架，扩展 ID `hkphjcbkdpdibljkgckghbiefeafcegi`）：按用户澄清把“同时启用”从自动回退改为**同时请求、同时显示**。`settings.js` 移除 `primaryProvider`（旧字段丢弃），保留 `enabledProviders` 双源同时启用与 v0.9 迁移。`translation-service.js` 改为 `Promise.all` 并发调用所有已启用且有凭据的源：返回结果分别保存在 `translations` / `errors`（纯翻译 `kind:'multi'`）或 `onlineTranslations` / `onlineErrors`（词典命中 `kind:'combined'`），按 `enabledProviders` 固定顺序；每个源成功/失败单独保留。部分成功仍返回成功译文和失败源错误；两个都失败时纯翻译抛、词典命中保留词典并内联 `ALL_PROVIDERS_FAILED`；只有全部候选源都成功的完整结果才缓存，部分成功/失败不缓存；单源启用保留旧单源结果；`testProvider` 并发查询并返回所有结果/错误。`popup.js`/`content.js` 重写在线结果渲染：每个成功源一个 `.online-panel[data-provider]` 在线译文面板（来源标题 + 译文 + 该源 target 喇叭），每个失败源一个独立错误面板；`getSpeechEntries` 为每个成功译文返回带 `provider` 的 target 条目；单词命中词典时显示词典 + 两源在线译文，短语显示两源面板；来源标签/页脚汇总为“ECDICT/CC-CEDICT 词典 + 火山引擎文本翻译 + 百度翻译”或失败时“火山引擎文本翻译未完成”等。设置页删除“首选翻译源”下拉，说明改为同时请求，测试连接同时向每源发送 `Hello` 并显示每源结果；保存/勾选状态保持。`manifest`/`package` 0.11.0，description 改为同时显示火山/百度结果。测试：**33 项单元通过**（并发返回词典+两源、短语两源、部分成功+错误、全部失败、缓存及部分失败不缓存、`testProvider` 两源、speech provider 条目）；**37 项 Edge E2E 通过**（短语弹窗双在线面板、部分失败两源面板、单词浮层词典+两源三块、双源 `testProvider`）。所有在线测试为假凭据/mock，未调用真实 API。
- **0.10.0**（2026-12-21，已被 0.11.0 取代）：按用户要求**移除 Azure 在线源**并**允许同时启用火山引擎和百度翻译**。删除 `extension/lib/azure.js`，移除 Azure 凭据/接入点/词典查询代码、设置 UI、来源标签、三个 Azure `host_permissions` 与相关测试；`text.js` 清掉 Azure 专用目标语言常量。`settings.js` 新结构为 `enabledProviders`（默认 `['volcengine','baidu']`）、`primaryProvider`（默认 `volcengine`）、两源凭据与 speech；旧 v0.9 的 `provider` 单选会自动迁移：原 provider 作为首选，如果另一个源已有完整凭据则自动一起启用，旧 `azure` 字段被丢弃。`translation-service.js` 重写在线调度：只从已启用且凭据完整的源里按“首选→另一个启用源”顺序调用；首选失败自动尝试备用，成功结果带 `fallbackFrom`；两个都失败抛 `ALL_PROVIDERS_FAILED`（消息/detail 汇总两源错误，不含密钥），词典命中时以 `translationError` 内联同样提示并保留本地词典；失败不缓存，成功按可用源顺序+方向+文本缓存，改首选/勾选/凭据会走新缓存键；`testProvider` 跟随同样顺序且仍绕过词典/缓存。设置页改为两个复选框 + “首选翻译源”下拉：可同时启用两源、取消首选自动选剩余源、未勾选源隐藏凭据面板但不删值；保存/测试连接状态会显示实际使用源及自动备用情况。`popup.js` 的未配置提示改为检查任一已启用源是否有凭据；`popup.js`/`content.js` 错误动作对 `ALL_PROVIDERS_FAILED` 显示“去设置”。manifest/package 0.10.0、描述改为火山/百度并自动切换；隐私政策/上架文案同步为两个国内源。测试：**34 项单元通过**（移除 6 项 Azure 专用测试、新增双源设置迁移/验证和自动回退/缓存/双失败/`testProvider` 用例）；**35 项 Edge E2E 通过**（Azure UI 不存在、默认双选、取消首选自动切换、保存双凭据、模拟火山 503→签名百度备用成功及 `fallbackFrom`）。所有自动测试为假凭据/mock，未调用真实 API。
- **0.9.0**（2026-12-21，已被 0.10.0 取代）：新增第三个在线翻译源 **百度翻译 · 通用文本翻译**，用于和火山引擎互为备份。新增 `extension/lib/baidu.js`：纯 JS RFC 1321 MD5（Web Crypto 不提供 MD5）对 UTF-8 `appid + q + salt + key` 签名；`buildBaiduRequest` 生成 `application/x-www-form-urlencoded` POST（`q`、`from=auto`、`to=zh|en`、`appid`、`salt`、`sign`）到 `https://fanyi-api.baidu.com/api/trans/vip/translate`；`baiduTranslate` 解析 `trans_result[].dst` 并拼接多行，映射百度 52001/52002/52003/54001/54003/54004/54005/58000/58001/58002/90107、HTTP/网络/超时错误，不泄露密钥。`settings` 新增 `baidu:{appId,secretKey}`、provider `baidu`、`hasCredentials`；`translation-service` 的 `translate`/`testProvider` 按所选源路由百度并继续与 ECDICT/CC-CEDICT 对照。设置页新增第三个源卡片、“百度翻译凭据”面板（APP ID/密钥）和切换逻辑；`popup`/`content` 的来源标签/页脚新增“百度翻译”。`manifest` 增加 `https://fanyi-api.baidu.com/*` 主机权限、版本 0.9.0。README 新增百度 API 注册流程/额度/许可说明，隐私政策与上架文案更新为三种在线源。测试：**40 项单元通过**（新增 MD5 与 `crypto` 对照、签名/表单编码、响应解析/多行、错误映射、service 路由/测试连接）；**36 项 Edge E2E 通过**（新增设置页百度切换/保存、真实后台签名请求+mock 翻译响应、testProvider）。**未用真实百度密钥调用真实接口，需用户按流程注册后手测。**
- **0.8.0**（2026-12-21，已被 0.9.0 取代）：按用户反馈改为**每次打开工具栏弹窗都是空白**。移除 `background.js` 对 `chrome.storage.session.lastPopupState` 的写入，移除 `popup.js` 的恢复读取；弹窗只保留当前页面内存状态，关闭/鼠标移出使其消失时（`pagehide`）取消尚未完成的序号、停止朗读、清空输入/结果/状态；再次打开会删除旧版本遗留的 `lastPopupState`。词典/音色/翻译设置仍保存在 `chrome.storage.local`，不受影响。隐私政策/上架文案/README 更新为“不保存弹窗输入或结果”。测试 35 单测 + 33 E2E 通过（新增无 session 写入、重开空白/聚焦/旧状态清理；音色偏好测试改为空白弹窗内用 mock 提供商重新翻译）。
- **0.7.0**（2026-12-21，已被后续版本取代）：新增 **CC-CEDICT 本地汉英词典**，中文→英文也支持“词典 + 在线翻译”对照。新增 `tools/build_cedict.py`：从 CC-CEDICT 官方 GZip 导出快照（数据头 2026-12-21T10:02:36Z，125,611 条）解析生成 `extension/data/cc-cedict.json`，保留全部释义，数字声调拼音转声调符号，简繁词头运行时索引；新增 `extension/lib/cedict.js`（`loadCedict`/`lookupInCedict`），`translation-service` 支持 `loadCedict`：中文精确词条命中时返回 `kind:'combined'`，`dictionary.kind='cedict'` 包含拼音/英文释义，`onlineTranslation` 为所选源英文译文；无凭据仍显示 CC-CEDICT + 内联缺 Key 提示；未命中词条照旧走在线/报错。弹窗与浮层新增 CC-CEDICT 词典段（词头 + 拼音 + 英文释义），汉语词头喇叭为 `zh-CN/朗读原文`，英文 API 译文喇叭为 `en-US/朗读译文`，来源标签/页脚显示“CC-CEDICT 词典 + 火山引擎文本翻译”等。随包加入 `CC-BY-SA-4.0.txt`、`CC-CEDICT-NOTICE.txt`，更新 `THIRD_PARTY_NOTICES.md`、隐私政策与许可证说明；**代码仍 MIT，CC-CEDICT 派生数据单独按 CC BY-SA 4.0**。测试：单测 35 项、Edge E2E 34 项通过（新增 `搜索`/`搜尋`/`苹果` 查词、拼音声调、简繁、多词条、中文 combined、无凭据、缓存、弹窗/浮层 CC-CEDICT 对照）。
- **0.6.0**（2026-12-21）：英文单词改为**词典 + 在线翻译同时显示对照**。`translation-service` 重组：本地 ECDICT 命中后不再提前返回，而是继续调用所选的在线机器翻译（Azure 或 Volcengine）；两者命中时返回 `kind:'combined'`，含 `dictionary`、`onlineTranslation`、`translationError` 与顶层 `translation/translatedText`；在线失败或未配置凭据时保留词典并通过 `translationError` 做内联提示（不缓存失败/无凭据结果），短语/中文等没有词典时保持原有的纯翻译或直接报错。Azure 生僻词先 Dictionary Lookup 再同时在线翻译。弹窗与浮层新增 `.online-panel`：ECDICT 词典内容下用分隔线显示“在线翻译 · 服务名”、API 译文和朗读喇叭；顶部/页脚来源显示“ECDICT 离线词典 + 火山引擎文本翻译”等，未完成时显示“在线翻译未完成 / 去设置”。`getSpeechEntries` 对 combined 返回 word（英文词头）+ target（API 译文）。隐私政策更新：配置在线凭据后每次主动查询英文单词都会上传该单词以生成对照，未配置则本地词典仍可用且不发在线请求。测试：单元 32 项、Edge E2E 32 项通过（新增 combined 成功/失败/无凭据/缓存/Azure 词典+翻译路径、弹窗与浮层对照 UI）。
- **0.5.0**（2026-12-21，已被 0.6.0 取代）：新增**可选朗读音色**。设置页增加“朗读音色（可选）”卡片：英文音色、中文音色两个下拉，自动列出本机 `speechSynthesis.getVoices()` 对应的语音，默认“自动选择（使用系统默认）”；支持“试听”，选好后随“保存设置”存入 `chrome.storage.local` 的 `speech.englishVoice` / `speech.chineseVoice`。`pickVoice(voices, lang, preferred)` 优先已保存的 voiceURI/name（语言不符或缺失则回退），`voicesForLanguage`/`preferredVoiceFor`/`normalizeSpeechLang`/`guessSpeechLang` 由 `lib/speech.js` 提供。弹窗和网页浮层朗读时按原文/译文语言读取偏好；修改设置通过 storage.onChanged 或新打开页面生效。旧设置无 `speech` 时自动补齐空值。版本 0.5.0；单测仍 30（扩展音色偏好/设置合并断言）；E2E 增至 30（选项下拉填充/试听/保存/新弹窗采用所选音色）。
- **0.4.1**（2026-12-21，已被 0.5.0 取代）：按用户反馈调整朗读按钮布局，移除卡片右上角（header）唯一的喇叭。翻译结果现在在**原文后面**与**译文后面**各放一个喇叭，分别用原文语言朗读原文、用目标语言朗读译文（`DeepSeek` 英文原文 en-US + `深度搜索` 中文译文 zh-CN；中文→英文则反过来）。词典表格仍只有一个喇叭，放在英文词头后面读英文原词。`lib/speech.js` 的 `getSpeechSpec` 改为 `getSpeechEntries`（source/target 两条，或 dictionary word 一条），新增语言代码归一化和按文字推断语言；弹窗与浮层均支持多个按钮、点击另一段先停上一段、同一个再点停止、朗读结束自动复位。popup.html 移除固定 `#speak-button`，改由 JS 按条目创建 `.speak-button[data-role][data-lang]`；content 同样动态创建；样式将喇叭嵌入文字后并保留 hover/focus/朗读中状态。设置页/README/隐私政策版本 0.4.1。测试：单元仍 30 项通过（朗读相关改为多条目断言）；E2E 增至 **28 项通过**（新增弹窗双喇叭切换及模拟在线结果浮层 DeepSeek→深度搜索布局/切换，截图 `tests/artifacts/overlay-translation.png`）。
- **0.4.0**（2026-12-21，已被 0.4.1 取代）：新增**点击朗读**，使用浏览器自带 SpeechSynthesis，无新权限、无额外 Key。工具栏弹窗和结果浮层增加喇叭按钮：词典卡片读英文原词，译文按目标语言读中文或英文；再点一次停止，新朗读会取消上一段，结束自动复位，错误/加载中隐藏。新增 `extension/lib/speech.js`（纯逻辑：读什么/语言/选择本机音色）；`popup.js`/`content.js` 接入浏览器语音状态；`popup.html/css`、`content.js` 内样式/标记加按钮；设置页使用方法补充朗读说明；测试增至 30 单测 + 26 Edge E2E。
- **0.3.0**（2026-12-21）：新增**中文→英文**（中文划词、右键菜单与工具栏弹窗输入均支持）。文本含汉字且无假名/谚文时自动把 Azure 的 `to` / 火山引擎的 `TargetLanguage` 设为 `en`；其他文本仍译为简体中文。纯中文不再被过滤，改为走在线翻译；英文单词离线查词、英文→中文词典与短语翻译保持不变。弹窗提示/占位符与设置页说明更新为“中英互译”。
- **0.2.0**（2026-12-21）：网页划词改为 **右键菜单点击 `翻译“…”` 后才弹出结果**，不再在选中文字/松开鼠标时自动弹窗；使用浏览器 `contextMenus` 的 `info.selectionText` 取词并按 `frameId` 转发到对应子框架。新增 `contextMenus` 权限；移除“选中文字后自动翻译”设置及内容脚本里的鼠标监听。工具栏弹窗输入翻译保持不变。
- **0.1.0**（2026-12-21）：首个本地版本。网页划词自动查词/翻译、工具栏弹窗输入翻译、ECDICT 离线词典、Azure Translator（含词形变体提示与 Dictionary Lookup 回退）、火山引擎文本翻译签名、设置页凭据与测试连接、隐私说明与打包脚本。

## 第三方数据与许可

- **ECDICT**（英汉词典数据）来自 [skywind3000/ECDICT](https://github.com/skywind3000/ECDICT)，**MIT**，版权归其作者；仅打包常用词子集并重新编码为紧凑 JSON。许可证原文：`extension/data/ECDICT-LICENSE.txt`。
- **CC-CEDICT**（汉英词典数据）来自 [CC-CEDICT / MDBG](https://cc-cedict.org/)，**CC BY-SA 4.0**；随包快照 125,611 条，许可证原文 `extension/data/CC-BY-SA-4.0.txt`，署名/修改说明 `extension/data/CC-CEDICT-NOTICE.txt`。派生数据 `extension/data/cc-cedict.json` 继续按 CC BY-SA 4.0 提供，再分发需保留署名、许可链接和修改说明。
- 详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 许可证

本扩展原创源代码（界面、逻辑、构建和测试脚本）采用 **MIT** 许可，沿用仓库根目录的 `LICENSE`。第三方词典数据按各自许可提供：ECDICT 为 MIT；CC-CEDICT 派生数据为 CC BY-SA 4.0，**不是 MIT**，也不要求把原创代码改成 CC BY-SA。将本扩展并入 `tiny-toolbox` 仓库时，请把仓库根 README 的许可证说明改为“除各目录另有说明外，代码采用 MIT；第三方数据许可见各项目 `THIRD_PARTY_NOTICES.md`”。
