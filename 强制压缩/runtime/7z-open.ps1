<#
  7z-open.ps1
  用途：用 NanaZip 的 7-Zip 内核打包，固定带 -ssw，允许把「正被其他程序写入占用」的文件一起压进去。
  调用：powershell -NoProfile -ExecutionPolicy Bypass -File 7z-open.ps1 "<路径1>" "<路径2>" ...
        通常由「发送到」快捷方式、或资源管理器右键菜单调用，可一次传多个路径。
  输出：与源文件/文件夹同级的 <名称>.7z（同名已存在则按新内容重建）；多选用所在文件夹名。
  窗口：成功自动关闭；失败才停住等回车，方便看是哪条出错。
#>

$ErrorActionPreference = 'Stop'

# 运行日志：出问题时用来定位（%TEMP%\forcezip_run.log）
$script:RunLog = $null
try { $script:RunLog = [System.IO.Path]::Combine([System.IO.Path]::GetTempPath(), 'forcezip_run.log') } catch { }
function Trace($m) {
    if (-not $script:RunLog) { return }
    try { ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m) | Out-File -FilePath $script:RunLog -Append -Encoding UTF8 } catch { }
}
trap {
    Trace ("异常: " + $_.Exception.Message)
    Write-Host ("出错了：" + $_.Exception.Message) -ForegroundColor Red
    if (-not [Console]::IsInputRedirected -and $env:NO_PAUSE -ne '1') { Read-Host '按回车关闭窗口' | Out-Null }
    exit 1
}

# 按优先级找 7z 命令行：同目录自带 > PATH 里的 7z/NanaZipC > 独立版 7-Zip > NanaZip 别名
# 注意：这里不能用 Join-Path 直接接可能为空的环境变量，否则在精简环境的宿主里会直接抛异常
function Get-SevenZipPath {
    $cands = New-Object System.Collections.ArrayList
    if ($PSScriptRoot) { [void]$cands.Add([System.IO.Path]::Combine($PSScriptRoot, '7z.exe')) }
    foreach ($n in @('7z.exe', 'NanaZipC.exe')) {
        $c = Get-Command $n -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($c) { [void]$cands.Add($c.Source) }
    }
    if ($env:ProgramFiles) { [void]$cands.Add([System.IO.Path]::Combine($env:ProgramFiles, '7-Zip\7z.exe')) }
    if (${env:ProgramFiles(x86)}) { [void]$cands.Add([System.IO.Path]::Combine(${env:ProgramFiles(x86)}, '7-Zip\7z.exe')) }
    if ($env:LOCALAPPDATA) { [void]$cands.Add([System.IO.Path]::Combine($env:LOCALAPPDATA, 'Microsoft\WindowsApps\7z.exe')) }

    foreach ($p in $cands) {
        if ($p -and (Test-Path -LiteralPath $p -ErrorAction SilentlyContinue)) { return $p }
    }
    return $null
}

function Exit-With([int]$code, [bool]$success) {
    if (-not $success -and -not [Console]::IsInputRedirected -and $env:NO_PAUSE -ne '1') {
        Write-Host ''
        Read-Host '按回车关闭窗口' | Out-Null
    }
    exit $code
}

Trace ("启动 参数=" + ($args -join ' | ') + "  PSScriptRoot=" + $PSScriptRoot)
$sevenZip = Get-SevenZipPath
Trace ("7z=" + $sevenZip)
if (-not $sevenZip) {
    Write-Host '找不到 7z.exe（NanaZip 命令行）。请确认 NanaZip 已安装，或把 7z.exe 所在目录加入 PATH。' -ForegroundColor Red
    Exit-With 1 $false
}

$inputPaths = @($args | Where-Object { $_ -and $_.Trim() })
if ($inputPaths.Count -eq 0) {
    Write-Host '用法：把文件或文件夹拖到本脚本上；或选中后右键 → 强制压缩（占用文件）。' -ForegroundColor Yellow
    Exit-With 0 $true
}

$items = New-Object System.Collections.ArrayList
$problems = New-Object System.Collections.ArrayList
foreach ($p in $inputPaths) {
    $raw = $p.Trim().Trim('"')
    $full = $null
    try { $full = (Resolve-Path -LiteralPath $raw -ErrorAction Stop).ProviderPath } catch { $full = $null }
    if ($full) { [void]$items.Add((Get-Item -LiteralPath $full -Force)) }
    else { [void]$problems.Add("路径不存在或无法访问：$raw") }
}

if ($items.Count -eq 0) {
    $problems | ForEach-Object { Write-Host $_ -ForegroundColor Red }
    Exit-With 1 $false
}

$first  = $items[0]
$parent = [System.IO.Path]::GetDirectoryName($first.FullName)

if ($items.Count -eq 1) {
    if ($first.PSIsContainer) { $base = $first.Name }
    else { $base = [System.IO.Path]::GetFileNameWithoutExtension($first.Name) }
} else {
    $parents = @($items | ForEach-Object { [System.IO.Path]::GetDirectoryName($_.FullName) } | Select-Object -Unique)
    if ($parents.Count -eq 1) { $base = [System.IO.Path]::GetFileName($parents[0]) } else { $base = '打包' }
}
if ([string]::IsNullOrWhiteSpace($base)) { $base = '打包' }

$archive = Join-Path $parent ($base + '.7z')
$overwrote = $false
if (Test-Path -LiteralPath $archive) {
    Remove-Item -LiteralPath $archive -Force -ErrorAction SilentlyContinue
    $overwrote = $true
}

Write-Host ''
Write-Host ("源：{0} 个项目" -f $items.Count) -ForegroundColor Cyan
Write-Host ("包：{0}" -f $archive) -ForegroundColor Cyan
if ($overwrote) { Write-Host '（同名压缩包已存在，按当前内容重建）' -ForegroundColor DarkGray }
Write-Host ''

Trace ("即将调用 7z，包=" + $archive)
$sw = [System.Diagnostics.Stopwatch]::StartNew()
& $sevenZip a $archive -ssw -mx=5 -xr'!~$*' -y @($items | ForEach-Object { $_.FullName })
$code = $LASTEXITCODE
Trace ("7z 退出码=" + $code)
$sw.Stop()

Write-Host ''
$ok = ($code -eq 0 -and (Test-Path -LiteralPath $archive))

if ($ok) {
    $len = (Get-Item -LiteralPath $archive).Length
    Write-Host ("完成：{0}" -f $archive) -ForegroundColor Green
    Write-Host ("大小 {0:N1} MB，用时 {1:N1} 秒" -f ($len / 1MB), $sw.Elapsed.TotalSeconds) -ForegroundColor Green
} else {
    Write-Host '打包没成功：有文件读不进来。' -ForegroundColor Yellow
    Write-Host '上面带 WARNING 的行会写出具体是哪个文件。若是「另一个程序正在使用此文件」，说明它被某个程序以独占方式打开了——' -ForegroundColor Yellow
    Write-Host '这种锁连 -ssw 也绕不过（共享冲突与权限无关，管理员身份同样读不到）。两条出路：' -ForegroundColor Yellow
    Write-Host '  1) 找到并关掉占用它的程序：Win+R 输入 resmon → CPU → 关联的句柄，搜文件名；'
    Write-Host '  2) 用 VSS 卷影快照打包（管理员 PowerShell，拍只读快照后再压，快照里能读到被独占的文件）。'
    if (Test-Path -LiteralPath $archive) {
        Write-Host '生成的压缩包不完整（缺上面列出的文件），处理完占用重跑一次就会覆盖。' -ForegroundColor Yellow
    }
}

if ($problems.Count -gt 0) {
    Write-Host ''
    $problems | ForEach-Object { Write-Host $_ -ForegroundColor Yellow }
}

if ($ok) { Exit-With 0 $true } else { Exit-With 1 $false }
