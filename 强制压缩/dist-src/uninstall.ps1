# uninstall.ps1 — 卸载「强制压缩」右键扩展（需管理员）
$ErrorActionPreference = 'Stop'
$subject = 'CN=ForceZip'

$p = Get-AppxPackage ForceZip -ErrorAction SilentlyContinue
if ($p) {
    Remove-AppxPackage -Package $p.PackageFullName
    Write-Host ("已卸载包: " + $p.Version)
} else {
    Write-Host '包未安装'
}

# 移除机器级证书（不影响文件）
$c = Get-ChildItem 'Cert:\LocalMachine\TrustedPeople' | Where-Object { $_.Subject -eq $subject }
if ($c) {
    $c | Remove-Item -Force
    Write-Host ("已移除证书: " + $c.Thumbprint)
} else {
    Write-Host '证书不存在'
}

Write-Host ''
Write-Host '卸载完成。可继续使用「Shift+右键」经典菜单里的同名项（那是独立的脚本入口）。'
