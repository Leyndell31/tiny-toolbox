# release.ps1 — 一键生成 分发\ 目录（给最终用户的成品）
param(
    [string]$Pfx,
    [string]$PfxPassword = $env:FZ_PFX_PASSWORD
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$dist = Join-Path $root 'dist-src'
$out  = Join-Path $root '分发'

Write-Host '[1/4] 编译 ...'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'build.ps1')
if ($LASTEXITCODE -ne 0) { throw "build.ps1 失败（$LASTEXITCODE）" }

Write-Host '[2/4] 打包 + 签名 ...'
$stageArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $root 'stage.ps1'))
if ($Pfx) { $stageArgs += @('-Pfx', $Pfx) }
if ($PfxPassword) { $stageArgs += @('-PfxPassword', $PfxPassword) }
& powershell.exe @stageArgs
if ($LASTEXITCODE -ne 0) { throw "stage.ps1 失败（$LASTEXITCODE）" }

Write-Host '[3/4] 编译单文件安装器 ...'
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'build_installer.ps1')
if ($LASTEXITCODE -ne 0) { throw "build_installer.ps1 失败（$LASTEXITCODE）" }

Write-Host '[4/4] 组装 分发\ ...'
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
[void][System.IO.Directory]::CreateDirectory($out)
if (Test-Path $dist) { Copy-Item (Join-Path $dist '*') $out -Force }
Copy-Item (Join-Path $root 'ForceZip.msix')     $out -Force
Copy-Item (Join-Path $root 'ForceZipSetup.exe') $out -Force
Copy-Item (Join-Path $root 'ForceZip.cer')      $out\forcezip.cer -Force

Get-ChildItem $out | Select-Object Name, @{n='KB';e={[math]::Round($_.Length/1KB,1)}} | Format-Table -AutoSize
Write-Host '分发目录已更新'
