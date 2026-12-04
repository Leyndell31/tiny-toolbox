# setup.ps1 — 由 ForceZipSetup.exe 释放到临时目录后执行（已在管理员上下文中运行）
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$log  = Join-Path $env:TEMP 'forcezip_setup.log'
$subject = 'CN=ForceZip'

"=== ForceZip 强制压缩安装 $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ===" | Set-Content $log -Encoding UTF8
function W($m) { $m | Out-File -FilePath $log -Append -Encoding UTF8 }

try {
    if ([Environment]::OSVersion.Version.Build -lt 19041) {
        throw "系统版本过低：需要 Windows 10 2004（Build 19041）及以上，当前 Build $([Environment]::OSVersion.Version.Build)"
    }
    $cer  = Join-Path $here 'forcezip.cer'
    $msix = Join-Path $here 'ForceZip.msix'
    if (-not (Test-Path $msix)) { throw "安装包缺失：$msix" }

    $store = 'Cert:\LocalMachine\TrustedPeople'
    $hit = Get-ChildItem $store | Where-Object { $_.Subject -eq $subject }
    if ($hit) {
        W ("证书已存在: " + $hit.Thumbprint)
    } else {
        $c = Import-Certificate -FilePath $cer -CertStoreLocation $store
        W ("证书已导入「受信任人」: " + $c.Thumbprint)
    }

    $old = Get-AppxPackage ForceZip -ErrorAction SilentlyContinue
    if ($old) {
        Remove-AppxPackage -Package $old.PackageFullName
        W ("已移除旧版本: " + $old.Version)
    }

    Add-AppxPackage -Path $msix
    $p = Get-AppxPackage ForceZip
    W ("安装成功: " + $p.Name + " " + $p.Version + "  状态 " + $p.Status)
    W ""
    W "使用方法：选中文件或文件夹 → 右键 → 应用扩展 → 强制压缩（占用文件）"
    W "若「应用扩展」里没有它：设置 → 个性化 → 上下文菜单 → 打开「显示应用扩展子菜单」"
} catch {
    $msg = $_.Exception.Message
    W ("失败: " + $msg)
    W ""
    # 把常见错误码翻成人话：门槛不降，但得让用户知道该找谁、改什么
    $hint = switch -Regex ($msg + ' ' + ($_.Exception.HResult)) {
        '0x800B0109|不受信任的证书|root certificate' { '证书没被信任：本机「受信任人」存储写入失败，通常是组策略或杀软拦截。请让管理员确认。' }
        '0x80073CFF|旁加载|sideload'                { '系统策略禁用了旁加载（Sideloading）：需要管理员在「设置 → 系统 → 开发者选项」或组策略里开启。' }
        '0x80073CF3|0x80073CFB|冲突|已安装'          { '已存在同名但不同发布者的包：先卸载旧的（设置 → 应用 → 搜 ForceZip）。' }
        '0x80073D02|正在使用|in use'                 { '包正在被占用：重启电脑后再装。' }
        '0x80070005|拒绝访问|Access is denied'        { '权限不足：请以管理员身份运行本安装器。' }
        '0x80073CF9'                                 { '部署被拒绝：常见于 AppLocker / WDAC 策略限制，需要管理员放行。' }
        default                                       { '' }
    }
    if ($hint) { W ("处理建议：" + $hint) }
    W ""
    W "更多信息：事件查看器 → 应用程序，或 %TEMP%\forcezip_setup.log"
    exit 1
}
