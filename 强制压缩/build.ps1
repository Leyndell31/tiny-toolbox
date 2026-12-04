# build.ps1 — 编译 7zctx.dll、7zpack.exe 与自检工具 testcom.exe
# 不依赖 vcvars64.bat：vs.ps1 负责定位 MSVC / Windows SDK 并注入 INCLUDE / LIB / PATH
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
. (Join-Path $root 'vs.ps1')

$tool = Initialize-BuildEnv

# ---- 输出目录（ext = 外部内容目录，DLL/exe/脚本都放这里）----
$out = Join-Path $root 'ext'
[void][System.IO.Directory]::CreateDirectory($out)

# ---- 编译 DLL（/MT 静态链接 CRT，避免分发时依赖运行库）----
$srcDll = Join-Path $root 'src\7zctx.cpp'
$defDll = Join-Path $root 'src\7zctx.def'
$outDll = Join-Path $out '7zctx.dll'
Write-Host '编译 7zctx.dll ...'
Push-Location $out
& $tool.Cl /nologo /O2 /MT /EHsc /utf-8 /DUNICODE /D_UNICODE /W3 /LD $srcDll /link "/DEF:$defDll" "/OUT:$outDll"
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { throw "DLL 编译失败，退出码 $code" }

# ---- 编译宿主 exe ----
$srcExe = Join-Path $root 'src\7zpack.cpp'
$outExe = Join-Path $out '7zpack.exe'
Write-Host '编译 7zpack.exe ...'
Push-Location $out
& $tool.Cl /nologo /O2 /MT /EHsc /DUNICODE /D_UNICODE /W3 /utf-8 $srcExe /link /SUBSYSTEM:WINDOWS "/OUT:$outExe"
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { throw "EXE 编译失败，退出码 $code" }

# ---- 编译自检工具（开发用，不需要打包进 MSIX）----
$srcTest = Join-Path $root 'src\testcom.cpp'
$outTest = Join-Path $out 'testcom.exe'
Write-Host '编译 testcom.exe ...'
Push-Location $out
& $tool.Cl /nologo /O2 /MT /EHsc /utf-8 /DUNICODE /D_UNICODE /W3 $srcTest /link /SUBSYSTEM:CONSOLE "/OUT:$outTest"
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { throw "testcom 编译失败，退出码 $code" }

Get-ChildItem $out | Where-Object { $_.Extension -in '.dll', '.exe' } |
    Select-Object Name, Length, LastWriteTime | Format-Table -AutoSize
Write-Host '编译完成'
