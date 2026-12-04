# install.ps1 — 导入证书并安装 MSIX（需管理员）
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$cer  = Join-Path $root 'ForceZip.cer'   # 由 stage.ps1 从签名私钥导出
$msix = Join-Path $root 'ForceZip.msix'
$subject = 'CN=ForceZip'
$log  = Join-Path $root 'logs\install.log'

[void][System.IO.Directory]::CreateDirectory((Split-Path $log))
function W($m) { $m | Tee-Object -FilePath $log -Append }
if (Test-Path $log) { Remove-Item $log -Force }

W ("=== 开始 " + (Get-Date -Format 'HH:mm:ss') + " 身份: " + ([Security.Principal.WindowsIdentity]::GetCurrent().Name))

try {
    # 1) 证书导入本机「受信任人」
    $store = 'Cert:\LocalMachine\TrustedPeople'
    $hit = Get-ChildItem $store | Where-Object { $_.Subject -eq $subject }
    if ($hit) {
        W ("证书已存在: " + $hit.Thumbprint)
    } else {
        $c = Import-Certificate -FilePath $cer -CertStoreLocation $store
        W ("证书已导入: " + $c.Thumbprint)
    }

    # 2) 清掉旧版本
    $old = Get-AppxPackage ForceZip -ErrorAction SilentlyContinue
    if ($old) {
        Remove-AppxPackage -Package $old.PackageFullName
        W '已卸载旧版本'
    }

    # 3) 安装
    Add-AppxPackage -Path $msix
    W 'Add-AppxPackage 成功'

    $p = Get-AppxPackage ForceZip
    W ("包名: " + $p.Name)
    W ("版本: " + $p.Version)
    W ("状态: " + $p.Status)
    W ("位置: " + $p.InstallLocation)
} catch {
    W ("失败: " + $_.Exception.Message)
    W ("异常类型: " + $_.Exception.GetType().FullName)
}
W ("=== 结束 " + (Get-Date -Format 'HH:mm:ss'))
