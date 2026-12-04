# stage.ps1 — 组装包目录、打包、签名（完整 MSIX，内容全部在包内）
# 签名私钥不入库：密码通过 -PfxPassword 或环境变量 FZ_PFX_PASSWORD 提供
param(
    [string]$Pfx,
    [string]$PfxPassword = $env:FZ_PFX_PASSWORD
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
. (Join-Path $root 'vs.ps1')

$pkg = Join-Path $root 'pkg'
$ext = Join-Path $root 'ext'

if (-not (Test-Path (Join-Path $ext '7zctx.dll'))) { throw '缺少编译产物，请先运行 build.ps1' }

# ---- 选签名证书：命令行 > cert\forcezip.pfx（官方私钥，仅本机）> cert\dev.pfx（自己生成的开发证书）----
if (-not $Pfx) {
    $official = Join-Path $root 'cert\forcezip.pfx'
    $dev      = Join-Path $root 'cert\dev.pfx'
    if (Test-Path $official) { $Pfx = $official }
    elseif (Test-Path $dev) { $Pfx = $dev }
    else { throw '找不到签名证书。先运行 .\make-cert.ps1 -Password <密码> 生成 cert\dev.pfx。' }
}
if (-not (Test-Path $Pfx)) { throw "找不到签名证书：$Pfx" }
if (-not $PfxPassword) { throw '缺少证书密码：设置环境变量 FZ_PFX_PASSWORD，或传 -PfxPassword。' }

$tool = Initialize-BuildEnv

# 1) 清单与图标
if (Test-Path $pkg) { Remove-Item $pkg -Recurse -Force }
[void][System.IO.Directory]::CreateDirectory($pkg)
Copy-Item (Join-Path $root 'AppxManifest.xml') $pkg -Force
Copy-Item (Join-Path $root 'Assets') $pkg -Recurse -Force

# 2) 二进制与脚本一并入包（DLL 会从自身目录找 7z-open.ps1）
Copy-Item (Join-Path $ext '7zctx.dll')  $pkg -Force
Copy-Item (Join-Path $ext '7zpack.exe') $pkg -Force
Copy-Item (Join-Path $root 'runtime\7z-open.ps1') $pkg -Force
Copy-Item (Join-Path $root 'runtime\nanazip.ico') $pkg -Force

# 3) 打包
$msix = Join-Path $root 'ForceZip.msix'
if (Test-Path $msix) { Remove-Item $msix -Force }
& $tool.MakeAppx pack /d $pkg /p $msix /o
if ($LASTEXITCODE -ne 0) { throw "makeappx 失败，退出码 $LASTEXITCODE" }

# 4) 签名
& $tool.SignTool sign /fd SHA256 /f $Pfx /p $PfxPassword /d 'ForceZip' $msix
if ($LASTEXITCODE -ne 0) { throw "signtool 失败，退出码 $LASTEXITCODE" }

# 5) 从私钥导出公钥证书，交给安装器内嵌（必须与本次签名一致，否则安装报 0x800B0109）
$cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($Pfx, $PfxPassword)
$cerPath = Join-Path $root 'ForceZip.cer'
[System.IO.File]::WriteAllBytes($cerPath, $cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert))

Get-Item $msix, $cerPath | Select-Object Name, Length | Format-Table -AutoSize
Write-Host '打包签名完成'
