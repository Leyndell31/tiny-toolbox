# make-cert.ps1 — 生成自己用的自签代码签名证书（对应私钥只留本机，不要提交）
# 主体必须是 CN=ForceZip，否则和 AppxManifest.xml 里的 Publisher 对不上，包装不上
param(
    [Parameter(Mandatory = $true)]
    [string]$Password,
    [int]$Years = 5
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$out  = Join-Path $root 'cert'
[void][System.IO.Directory]::CreateDirectory($out)

$cert = New-SelfSignedCertificate `
    -Type Custom `
    -Subject 'CN=ForceZip' `
    -KeyUsage DigitalSignature `
    -FriendlyName 'ForceZip 自签开发证书' `
    -CertStoreLocation 'Cert:\CurrentUser\My' `
    -NotAfter (Get-Date).AddYears($Years) `
    -TextExtension @(
        '2.5.29.37={text}1.3.6.1.5.5.7.3.3',   # 扩展密钥用法：代码签名
        '2.5.29.19={text}'                       # 基本约束：非 CA
    )

$pfx = Join-Path $out 'dev.pfx'
$cer = Join-Path $out 'dev.cer'
$secure = ConvertTo-SecureString -String $Password -Force -AsPlainText
Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $secure | Out-Null
Export-Certificate   -Cert $cert -FilePath $cer | Out-Null

Write-Host "证书已生成：$pfx"
Write-Host "公钥证书：  $cer"
Write-Host "有效期至：  $($cert.NotAfter.ToString('yyyy-MM-dd'))"
Write-Host ''
Write-Host '构建前设置密码，stage.ps1 会读取它：'
Write-Host "  `$env:FZ_PFX_PASSWORD = '<你刚才填的密码>'"
Write-Host '  .\release.ps1'
Write-Host ''
Write-Host '注意：换证书后包族名（PFN）不变（Publisher 仍是 CN=ForceZip），但已装旧包需先卸载。'
