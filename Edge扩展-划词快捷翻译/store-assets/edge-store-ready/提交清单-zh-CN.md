# Microsoft Edge Add-ons 提交清单 · 划词快捷翻译 v0.11.0

本文用于把已完成的上架资料填入 [Microsoft Partner Center（Edge 扩展）](https://partner.microsoft.com/dashboard/microsoftedge/public/login?ref=dd)。提交与发布由账号持有人本人操作；项目里不含任何真实 API Key。

## 1. 待上传文件

| Partner Center 字段 | 使用文件 | 规格 |
|---|---|---|
| 扩展包 `.zip` | `dist/huaci-quick-translate-0.11.0.zip` | 27 个文件；6,017,689 bytes；SHA-256 `59b6d296e4d163bad27debca90049c392a79f4c3d89cc48084b327cc4fcadf02` |
| Extension logo | `store-assets/edge-store-ready/store-icon-300x300.png` | 300 × 300 PNG |
| Screenshot 1 | `store-assets/edge-store-ready/screenshot-1-word-dictionary-volc-baidu-1280x800.png` | 1280 × 800 PNG；英文单词：ECDICT + 火山 + 百度 |
| Screenshot 2 | `store-assets/edge-store-ready/screenshot-2-phrase-volc-baidu-1280x800.png` | 1280 × 800 PNG；短语：火山 + 百度两份译文 |
| Small promotional tile（可选） | `store-assets/edge-store-ready/promo-small-440x280.png` | 440 × 280 PNG |
| Large promotional tile（可选） | `store-assets/edge-store-ready/promo-large-1400x560.png` | 1400 × 560 PNG |
| 详细描述 / 简短描述 | `store-assets/edge-store-ready/listing-zh-CN.md` | 复制其中各段到对应语言页面 |

> 商店截图来自实际扩展 UI 的测试渲染；图内已标注“界面效果示意 · 在线译文为模拟数据”。没有展示真实密钥或真实用户数据。扩展 logo 为项目原创图标。
>
> 截图与推广图必须按上方原始文件上传，不要用聊天工具重新压缩，否则像素尺寸/清晰度可能改变。

## 2. 提交前必须先准备

1. **可公开访问的隐私政策 URL（项目已上传到 `tiny-toolbox`）：**
   `https://github.com/Leyndell31/tiny-toolbox/blob/main/Edge%E6%89%A9%E5%B1%95-%E5%88%92%E8%AF%8D%E5%BF%AB%E6%8D%B7%E7%BF%BB%E8%AF%91/%E9%9A%90%E7%A7%81%E6%94%BF%E7%AD%96.md`
   - 填入 Partner Center 的 **Privacy policy URL** 即可；在浏览器退出登录状态/无痕模式确认能打开。也可以复制 GitHub 网页地址栏显示的地址（中文可能显示为原字，效果相同）。
   - 不要使用本机 `D:\...` 路径，也不要填需要登录才能看的私有仓库链接。
   - 隐私政策版本必须与提交包一致（当前 0.11.0）。
2. **确认公开身份与联系方式。**
   - Partner Center 注册时提交的发布者名称会公开显示。
   - **Support contact detail**（可选但建议填）：可填项目的 GitHub Issues 页面 `https://github.com/Leyndell31/tiny-toolbox/issues`，或你愿意公开的支持邮箱；不要填私人账号密码。
   - **Website**（可选）：填 `https://github.com/Leyndell31/tiny-toolbox`。
3. 本机扩展版本号必须为 **0.11.0**；如果 Partner Center 已有旧包，上传同一个 `huaci-quick-translate-0.11.0.zip` 作为更新包，版本号高于旧版即可。
4. 提交前在 Partner Center 再核对一次最新的 [Microsoft Edge 扩展发布说明](https://learn.microsoft.com/en-us/microsoft-edge/extensions-chromium/publish/publish-extension) 和开发者政策（页面可能更新）。

## 3. Partner Center 逐页填写

### 上传包

- 路径：Partner Center → Microsoft Edge → **Create new extension**（或打开已有扩展的 **Packages**）→ 上传 `dist/huaci-quick-translate-0.11.0.zip`。
- 包内自带 `manifest.json`、全部代码与本地词典、四份许可/声明文件；不会包含 `DEVNOTES.md`、测试或真实凭据。

### Properties（属性）

- **Category**：建议 `Productivity`（生产力 / 效率类）。
- **Website**：可选，填项目 GitHub 主页。
- **Support contact detail**：可选，填 GitHub Issues 或你的公开支持邮箱。
- **Mature content**：不勾选（内容适合一般用户）。

### Availability（可用性）

- **Visibility**：
  - 想先自己验证商店页面和安装，可先选 `Hidden`（只会通过链接访问、不出现在搜索/浏览）；
  - 确认无误后再改 `Public` 公开发布。若你已准备好，也可以直接选 `Public`。
- **Markets**：按你的意愿选择；默认所有市场即可（界面和词典以中文用户为主）。

### Privacy（隐私）

**Single Purpose Description（单一用途）**，可直接粘贴：

> 在用户主动触发时，为网页划选或弹窗输入的中英文本提供词典查询、不同在线翻译源的对照译文和浏览器语音朗读。

**Permission justification（权限理由）**，按表单列出的权限逐项填写：

- `storage`：
  > 在本机保存用户填写的翻译源凭据、启用哪些翻译源、朗读音色偏好等扩展设置；弹窗输入和结果不持久化，这些设置不上传到开发者服务器。
- `contextMenus`：
  > 仅注册一个在选中文字时出现的“翻译…”右键菜单项，用于让用户主动触发划词翻译；不会自动读取或上传选中的文字。
- `https://translate.volcengineapi.com/*`（若表单列为主机权限）：
  > 仅当用户启用火山引擎、自己填写 AccessKey 并主动点击翻译或“保存并测试连接”时，将待译文字发送到火山引擎机器翻译接口获取译文；扩展不内置密钥，也不会在后台自动请求。
- `https://fanyi-api.baidu.com/*`（若表单列为主机权限）：
  > 仅当用户启用百度翻译、自己填写百度翻译开放平台的 APP ID 和密钥并主动点击翻译或“保存并测试连接”时，将待译文字发送到百度通用文本翻译接口获取译文；扩展不内置密钥，也不会在后台自动请求。
- 站点访问 `http://*/*`、`https://*/*`（内容脚本，包括子框架；若表单列“读取和更改所有网站数据”等权限）：
  > 在所有普通 http/https 网页（含子框架）运行内容脚本，用来记录用户右键时的选区位置并显示翻译结果浮层。只有用户点击右键菜单“翻译…”后才把浏览器提供的选中文字发给扩展后台；不会读取或修改页面的其他内容，也不会在后台自动上传。
- 如果表单出现 `storage.session` 相关权限说明：本扩展不申请独立权限；`storage` 权限用于启动时清理旧版本遗留的弹窗状态，当前版本不保存弹窗内容。

**Are you using remote code?** 选择 **No, I am not using remote code**。全部代码、词典、图标随包分发，无远程脚本、无远程样式、无 CDN。

**Data usage / 用户数据收集声明**：以 Partner Center 页面实际选项为准，如实勾选并由你确认。这个扩展的实际情况是：

- 用户主动选中/输入、随后提交翻译的文本，会发送给用户自己启用的第三方翻译源（火山引擎和/或百度翻译）以取得译文；开发者不运营服务器，开发者不会收到这些文本，扩展不把文本用于广告、画像或出售。
- 用户自己填写的翻译源凭据（火山引擎 AccessKey、百度翻译 APP ID/密钥）只保存在本机 `chrome.storage.local`，不上传给开发者；本地存储没有额外加密。
- 本地词典查询不上传；本地词典内嵌的 ECDICT 和 CC-CEDICT 数据也不上传。
- 扩展不读取浏览历史、位置、联系人、健康、财务等信息，不投放广告，不做统计。
- 推荐至少如实披露：与本次翻译相关的**用户提交文本/网页内容**（发送给所选第三方翻译服务）以及**身份验证凭据**（仅本地保存、由用户自备的 API 凭据）——如果表单有对应类别。不要多选未使用的数据类别，也不要漏掉实际向第三方发送文本的事实。最后以你的确认和平台当时表单为准。

**Privacy policy URL**：填第 2 节准备的公开政策链接。可把 `隐私政策.md` 的公开 GitHub 页面链接填入；URL 必须公开可访问且内容与 0.11.0 行为一致。

### Store listings → 语言（建议 `中文（简体）` / zh-CN）

- **Extension name**：`划词快捷翻译`（由 manifest 自动带入，Partner Center 只读）。
- **Short description**：由 manifest `description` 自动带入（只读）；要改只能改 manifest 后重新打包上传。
- **Description**：复制 `listing-zh-CN.md` 的“详细描述”整段（约 1,000+ 字，满足 Microsoft 文档的最低 250 字符要求）。
- **Extension logo**：上传 `store-icon-300x300.png`。
- **Small promotional tile**：可选，上传 `promo-small-440x280.png`。
- **Large promotional tile**：可选，上传 `promo-large-1400x560.png`。
- **Screenshots**：上传两张 `screenshot-1-word...` 和 `screenshot-2-phrase...`（1280×800）；如需更多可再补充实际界面截图，最多 6 张，且每张只能是 640×480 或 1280×800。
- **YouTube video URL**：不填（无视频）。
- **Search terms**（可选，最多 7 个词/短语、合计最多 21 个词，可按平台提示分词）：
  `划词翻译`、`翻译`、`中英互译`、`英汉词典`、`汉英词典`、`火山引擎`、`百度翻译`

### Notes for certification（审核备注，可粘贴）

> 本扩展无需登录开发者账号；包内没有开发者或测试 API 密钥，也不包含任何真实用户数据。在线翻译由用户自行填写火山引擎或百度翻译开放平台的凭据（BYOK）。
>
> 无需任何密钥即可测试：点击工具栏的扩展图标，输入 `hello` 或 `went` → 显示 ECDICT 音标、词性和中文释义，以及内联的“在线翻译未完成”提示；右键选中 `hello` 或 `went` 同理。输入或右键选中 `搜索`（或 `蘋果`）→ 显示 CC-CEDICT 拼音与英文释义。输入 `Good morning`（无凭据）→ 显示缺少在线翻译源配置的提示和“打开设置”。设置页的音色试听使用浏览器本机语音；无语音包时仍可翻译。
>
> 在线翻译验证需要测试者自己的第三方账号凭据，扩展不提供共享密钥：在设置页同时勾选火山引擎和百度翻译，分别填自己的凭据并保存，输入 `Good morning` 会同时显示两份译文；只勾一个源时只显示该源。某个源失败时会保留另一个成功源并显示失败原因；全失败保留本地词典。所有凭据只写在本机 Chrome/Edge 扩展存储，不会发送给开发者。测试连接按钮会真实向每个已启用且有凭据的源发送一次 `Hello`，会消耗少量第三方额度。
>
> 权限：`storage` 保存本机设置/凭据并清理旧版弹窗状态；`contextMenus` 提供右键“翻译…”；`translate.volcengineapi.com` 与 `fanyi-api.baidu.com` 仅在用户主动翻译时调用；`http/https` 内容脚本只用于显示浮层和记录选区位置。无远程代码、无统计、无广告。

## 4. 提交后

1. 点 **Publish** 提交认证；Microsoft 文档称认证最长约 7 个工作日。
2. 认证通过后，可在 Partner Center 的扩展概览页取得商店 listing URL 和扩展 ID。
3. 若选择先 `Hidden`：用无痕窗口打开 listing 链接，确认商店图标、两张截图、描述、隐私政策链接正常，再从商店安装确认版本 0.11.0；确认后把 Visibility 改为 `Public`（如你想公开）。
4. 商店安装后建议手测：点击图标输入 `hello`/`搜索` 看词典、检查设置里两个源同时启用时 `Good morning`（或短语）是否显示两来源文；朗读喇叭是否按预期工作。
5. 如需更新：修改 manifest 版本号（例如 0.11.1/0.12.0）→ 重新运行打包脚本 → 上传新 zip；不要覆盖已发布 zip 的版本号。

## 5. 参考资料

- [Microsoft Edge 扩展发布流程（Microsoft Learn，2026-08 更新）](https://learn.microsoft.com/en-us/microsoft-edge/extensions-chromium/publish/publish-extension)：包、属性、隐私、商店列表、认证说明与各图片尺寸要求。
- 本项目 [README.md](../../README.md)、[隐私政策.md](../../隐私政策.md)、[listing-zh-CN.md](listing-zh-CN.md)。
