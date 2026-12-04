# vs.ps1 — 定位 MSVC 与 Windows SDK，并把 INCLUDE / LIB / PATH 注入当前进程
# 由 build.ps1 / build_installer.ps1 以 dot-source 方式引用，不单独运行

function Get-VsInstallRoots {
    $vswhere = 'C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe'
    $roots = @()
    if (Test-Path $vswhere) {
        $roots = @(& $vswhere -all -products * -property installationPath 2>$null |
                   Where-Object { $_ -and (Test-Path (Join-Path $_ 'VC\Tools\MSVC')) })
    }
    if ($roots.Count -eq 0) {
        $roots = @(
            'C:\Program Files\Microsoft Visual Studio\18\Community',
            'C:\Program Files\Microsoft Visual Studio\18\Professional',
            'C:\Program Files\Microsoft Visual Studio\18\Enterprise',
            'C:\Program Files\Microsoft Visual Studio\18\BuildTools',
            'C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools',
            'C:\Program Files\Microsoft Visual Studio\2022\Community',
            'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools'
        ) | Where-Object { Test-Path (Join-Path $_ 'VC\Tools\MSVC') }
    }
    return @($roots)
}

function Get-MsvcDir {
    # 允许手动指定工具集目录（例如从 VS 包缓存里铺出来的副本）
    if ($env:FZ_MSVC_DIR -and (Test-Path (Join-Path $env:FZ_MSVC_DIR 'bin\Hostx64\x64\cl.exe'))) {
        return $env:FZ_MSVC_DIR
    }
    foreach ($root in (Get-VsInstallRoots)) {
        $tools = Join-Path $root 'VC\Tools\MSVC'
        if (-not (Test-Path $tools)) { continue }
        $v = Get-ChildItem $tools -Directory | Sort-Object Name -Descending | Select-Object -First 1
        if ($v -and (Test-Path (Join-Path $v.FullName 'bin\Hostx64\x64\cl.exe'))) { return $v.FullName }
    }
    return $null
}

function Get-SdkRoot {
    foreach ($s in @('C:\Program Files (x86)\Windows Kits\10', 'C:\Program Files\Windows Kits\10')) {
        if (Test-Path (Join-Path $s 'Include')) { return $s }
    }
    return $null
}

# 返回工具路径对象；同时把 PATH / INCLUDE / LIB 写进当前进程
function Initialize-BuildEnv {
    $msvc = Get-MsvcDir
    if (-not $msvc) { throw '找不到 MSVC 工具链。请用 Visual Studio Installer 勾选「使用 C++ 的桌面开发」工作负载。' }
    $sdkRoot = Get-SdkRoot
    if (-not $sdkRoot) { throw '找不到 Windows SDK（Windows Kits\10）。请安装 Windows 10/11 SDK。' }

    $sdkVer = Get-ChildItem (Join-Path $sdkRoot 'Include') -Directory |
              Where-Object { $_.Name -match '^10\.\d+' } | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $sdkVer) { throw 'Windows SDK 目录里没有版本号子目录。' }
    $sdkInc = Join-Path $sdkRoot "Include\$($sdkVer.Name)"
    $sdkLib = Join-Path $sdkRoot "Lib\$($sdkVer.Name)"
    $sdkBin = Join-Path $sdkRoot "bin\$($sdkVer.Name)\x64"

    $env:PATH = "$msvc\bin\Hostx64\x64;$sdkBin;$env:PATH"
    $env:INCLUDE = @(
        "$msvc\include",
        "$sdkInc\ucrt", "$sdkInc\um", "$sdkInc\shared", "$sdkInc\winrt"
    ) -join ';'
    $env:LIB = @(
        "$msvc\lib\x64",
        "$sdkLib\ucrt\x64", "$sdkLib\um\x64"
    ) -join ';'
    if ($env:FZ_EXTRA_LIB) { $env:LIB = $env:LIB + ';' + $env:FZ_EXTRA_LIB }

    Write-Host "MSVC: $msvc"
    Write-Host "SDK : $($sdkVer.Name)"

    return [pscustomobject]@{
        Msvc     = $msvc
        SdkRoot  = $sdkRoot
        SdkVer   = $sdkVer.Name
        Cl       = (Join-Path $msvc 'bin\Hostx64\x64\cl.exe')
        Rc       = (Join-Path $sdkBin 'rc.exe')
        MakeAppx = (Join-Path $sdkBin 'makeappx.exe')
        SignTool = (Join-Path $sdkBin 'signtool.exe')
    }
}
