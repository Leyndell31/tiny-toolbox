# build_installer.ps1 — 编译单文件安装器 ForceZipSetup.exe
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$src  = Join-Path $root 'src'
$pay  = Join-Path $root 'payload'
. (Join-Path $root 'vs.ps1')

$tool = Initialize-BuildEnv

# 1) 载荷：最新 msix + 与本次签名一致的公钥证书 + 安装脚本
#    ForceZip.cer 由 stage.ps1 从签名私钥导出，不是仓库里签入的旧证书
$msix = Join-Path $root 'ForceZip.msix'
$cer  = Join-Path $root 'ForceZip.cer'
if (-not (Test-Path $msix)) { throw '缺少 ForceZip.msix，请先运行 stage.ps1' }
if (-not (Test-Path $cer))  { throw '缺少 ForceZip.cer，请先运行 stage.ps1' }
[void][System.IO.Directory]::CreateDirectory($pay)
Copy-Item $msix $pay -Force
Copy-Item $cer  $pay -Force
Copy-Item (Join-Path $src 'setup.ps1') $pay -Force

# 2) 资源
Write-Host '编译资源 ...'
Push-Location $pay
& $tool.Rc /nologo /fo "$pay\installer.res" "$src\installer.rc"
$rcCode = $LASTEXITCODE
Pop-Location
if ($rcCode -ne 0) { throw "rc 失败: $rcCode" }

# 3) 编译链接（清单声明 requireAdministrator，已作为资源写进 .rc）
Write-Host '编译安装器 ...'
$out = Join-Path $root 'ForceZipSetup.exe'
Push-Location $pay
& $tool.Cl /nologo /O2 /MT /EHsc /utf-8 /W3 `
    "$src\installer.cpp" "$pay\installer.res" `
    /link /SUBSYSTEM:WINDOWS /MANIFEST:NO "/OUT:$out"
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { throw "cl 失败: $code" }

Get-Item $out | Select-Object Name, Length, LastWriteTime | Format-List
Write-Host '安装器编译完成'
