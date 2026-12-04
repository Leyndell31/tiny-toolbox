# install.ps1 — 在任意电脑上安装「强制压缩」右键扩展（需管理员）
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$cer  = Join-Path $here 'forcezip.cer'
$msix = Join-Path $here 'ForceZip.msix'
$subject = 'CN=ForceZip'

Write-Host "安装目录: $here"

# 1) 证书 -> 本机受信任人（MSIX 签名校验只认机器级存储）
$store = 'Cert:\LocalMachine\TrustedPeople'
$hit = Get-ChildItem $store | Where-Object { $_.Subject -eq $subject }
if ($hit) {
    Write-Host ("证书已存在: " + $hit.Thumbprint)
} else {
    $c = Import-Certificate -FilePath $cer -CertStoreLocation $store
    Write-Host ("证书已导入: " + $c.Thumbprint)
}

# 2) 卸载旧版本
$old = Get-AppxPackage ForceZip -ErrorAction SilentlyContinue
if ($old) { Remove-AppxPackage -Package $old.PackageFullName; Write-Host '已移除旧版本' }

# 3) 安装
Add-AppxPackage -Path $msix
$p = Get-AppxPackage ForceZip
Write-Host ("安装完成: " + $p.Name + " " + $p.Version + " 状态 " + $p.Status)
Write-Host ''
Write-Host '接下来：选中文件或文件夹 -> 右键 -> 应用扩展 -> 「强制压缩（占用文件）」'
Write-Host '（若「应用扩展」子菜单里没有，请到 设置 -> 个性化 -> 上下文菜单 打开「显示应用扩展子菜单」）'
