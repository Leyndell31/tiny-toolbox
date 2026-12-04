# ForceZip 强制压缩

在 Windows 11 新版右键菜单的「应用扩展」里加一项「强制压缩（占用文件）」：调用 7-Zip 的 `-ssw`，把正被 Word / WPS 打开、正在写入的文件也一起打进 `.7z`，不再报「另一个程序正在使用此文件」。

## 安装

1. 先装 [NanaZip](https://github.com/M2Team/NanaZip)（或任意带 `7z.exe` 的 7-Zip）；
2. 下载 [forcezip-setup.exe](https://github.com/Leyndell31/tiny-toolbox/releases/download/forcezip/forcezip-setup.exe)，双击安装，会提权一次并自动信任自签证书；
3. 在文件或文件夹上右键 → 应用扩展 → 强制压缩（占用文件）。

看不到这一项时：设置 → 个性化 → 上下文菜单 → 打开「显示应用扩展子菜单」。

## 卸载

设置 → 应用 → ForceZip 强制压缩 → 卸载即可。想连自签证书一起清掉，用仓库 `dist-src/卸载.bat`（右键以管理员身份运行）。

## 源码

`src/` 是 C++ 源码，`runtime/7z-open.ps1` 是真正干活的压缩逻辑，`AppxManifest.xml` 声明新菜单和 COM 服务。构建需要 VS2026「使用 C++ 的桌面开发」+ Windows SDK：

```powershell
.\make-cert.ps1 -Password <自定密码>      # 生成自己的签名证书 cert\dev.pfx
$env:FZ_PFX_PASSWORD = '<自定密码>'
.\release.ps1                            # 编译 + 打包 + 签名 + 生成安装器
```

签名私钥 `.pfx` 不入库，仓库里只有公开证书 `cert\forcezip.cer`。架构说明、踩坑记录和调试方法见 [开发说明.md](开发说明.md)。

## 许可证

MIT，见仓库根目录的 [LICENSE](../LICENSE)。
