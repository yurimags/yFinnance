param(
    [ValidateSet('HML', 'PRD')]
    [string] $Ambiente = 'HML'
)

$ErrorActionPreference = 'Stop'
$producao = $Ambiente -eq 'PRD'

$repository = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$hml = Join-Path $env:LOCALAPPDATA 'yFinnance/desktop-hml-prototype'
$work = if ($producao) { Join-Path $env:LOCALAPPDATA 'yFinnance/desktop-prd-candidate' } else { $hml }
$downloads = Join-Path $hml 'downloads'
$build = Join-Path $work (Join-Path 'builds' ([Guid]::NewGuid().ToString('N')))
$stage = Join-Path $build 'app'
$null = New-Item -ItemType Directory -Force -Path $downloads, $stage

$webViewVersion = '1.0.4402.50'
$webViewName = "microsoft.web.webview2.$webViewVersion.nupkg"
$webViewUrl = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$webViewVersion/$webViewName"
# SHA-512 publicado no catálogo do pacote em api.nuget.org.
$webViewHash = '424rmGU0W+m74G3HM6s+MvPDZa8hGdIsU87vRgVDkzKg67q5Hp2t7quzdEXWqh1KkofUHkcgwHj2dZts1fDR0Q=='

$nsisVersion = '3.13'
$nsisName = "nsis-$nsisVersion.zip"
$nsisUrl = "https://downloads.sourceforge.net/project/nsis/NSIS%203/$nsisVersion/$nsisName"
# SHA-256 do ZIP portátil indicado também no catálogo Chocolatey.
$nsisHash = 'BA63DFFC4410EE89193E1CB5A41989991BD77C61068DA17E3156D136B7B0B3D8'

function Get-VerifiedDownload {
    param([string] $Url, [string] $Name, [string] $ExpectedHash, [string] $Algorithm)

    $target = Join-Path $downloads $Name
    if (!(Test-Path -LiteralPath $target -PathType Leaf)) {
        $partial = Join-Path $build "$Name.partial"
        & curl.exe --fail --silent --show-error --location --max-time 120 --proto '=https' --proto-redir '=https' $Url -o $partial
        if ($LASTEXITCODE -ne 0) { throw "Falha ao baixar $Name." }
        $candidate = $partial
    } else {
        $candidate = $target
    }

    $hash = (Get-FileHash -LiteralPath $candidate -Algorithm $Algorithm).Hash
    if ($Algorithm -eq 'SHA512') {
        $hash = [Convert]::ToBase64String([Convert]::FromHexString($hash))
    }
    if ($hash -cne $ExpectedHash) { throw "Hash de $Name não confere." }
    if ($candidate -ne $target) { Move-Item -LiteralPath $candidate -Destination $target }
    return $target
}

function Expand-VerifiedArchive {
    param([string] $Archive, [string] $Folder)
    $null = New-Item -ItemType Directory -Path $Folder
    & tar.exe -xf $Archive -C $Folder
    if ($LASTEXITCODE -ne 0) { throw "Falha ao extrair $Archive." }
}

function Write-AppIcon {
    param([string] $File, [string] $Icon)
    [byte[]] $png = [IO.File]::ReadAllBytes($File)
    if ($png.Length -lt 24 -or $png[16] -ne 0 -or $png[17] -ne 0 -or $png[18] -ne 0 -or $png[19] -ne 192 -or
        $png[20] -ne 0 -or $png[21] -ne 0 -or $png[22] -ne 0 -or $png[23] -ne 192) {
        throw 'A marca precisa ser o PNG de 192 × 192 pixels do yFinnance.'
    }

    $writer = [IO.BinaryWriter]::new([IO.File]::Open($Icon, [IO.FileMode]::CreateNew))
    try {
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]1)
        $writer.Write([byte]192)
        $writer.Write([byte]192)
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]32)
        $writer.Write([uint32]$png.Length)
        $writer.Write([uint32]22)
        $writer.Write($png)
    } finally {
        $writer.Dispose()
    }
}

function Get-PeMachine {
    param([string] $File)
    [byte[]] $bytes = [IO.File]::ReadAllBytes($File)
    if ($bytes.Length -lt 64 -or $bytes[0] -ne 77 -or $bytes[1] -ne 90) { throw "Arquivo executável inválido: $File" }
    $position = [BitConverter]::ToInt32($bytes, 60)
    if ($position -lt 64 -or $position -gt ($bytes.Length - 6) -or [BitConverter]::ToUInt32($bytes, $position) -ne 17744) {
        throw "Cabeçalho PE inválido: $File"
    }
    return [BitConverter]::ToUInt16($bytes, $position + 4)
}

$webViewPackage = Get-VerifiedDownload $webViewUrl $webViewName $webViewHash 'SHA512'
$nsisPackage = Get-VerifiedDownload $nsisUrl $nsisName $nsisHash 'SHA256'
$webView = Join-Path $build 'WebView2'
$toolchain = Join-Path $build 'toolchain'
Expand-VerifiedArchive $webViewPackage $webView
Expand-VerifiedArchive $nsisPackage $toolchain

$core = Join-Path $stage 'Microsoft.Web.WebView2.Core.dll'
$forms = Join-Path $stage 'Microsoft.Web.WebView2.WinForms.dll'
Copy-Item -LiteralPath (Join-Path $webView 'lib/net462/Microsoft.Web.WebView2.Core.dll') -Destination $core
Copy-Item -LiteralPath (Join-Path $webView 'lib/net462/Microsoft.Web.WebView2.WinForms.dll') -Destination $forms
Copy-Item -LiteralPath (Join-Path $webView 'runtimes/win-x64/native/WebView2Loader.dll') -Destination $stage
Copy-Item -LiteralPath (Join-Path $webView 'LICENSE.txt') -Destination (Join-Path $stage 'Licenca-WebView2.txt')
Copy-Item -LiteralPath (Join-Path $webView 'NOTICE.txt') -Destination (Join-Path $stage 'Avisos-WebView2.txt')

$icon = Join-Path $stage 'yFinnance.ico'
Write-AppIcon (Join-Path $repository 'src/web/icone-192.png') $icon

$framework = Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319'
$app = Join-Path $stage 'yFinnance.exe'
$manifest = Join-Path $PSScriptRoot 'app.manifest'
$defines = @()
if ($producao) {
    $manifestPrd = Join-Path $build 'app.manifest'
    (Get-Content -Raw -LiteralPath $manifest).Replace('name="yFinnance.Desktop.HML"', 'name="yFinnance.Desktop"') |
        Set-Content -LiteralPath $manifestPrd -Encoding utf8
    $manifest = $manifestPrd
    $defines = @('/define:PRODUCAO')
}
$compiler = Join-Path $framework 'csc.exe'
$references = @('System.Drawing.dll', 'System.Windows.Forms.dll', 'System.Web.dll', 'System.Web.Extensions.dll') |
    ForEach-Object { '/reference:' + (Join-Path $framework $_) }
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /langversion:5 /codepage:65001 "/out:$app" "/win32manifest:$manifest" "/win32icon:$icon" "/reference:$core" "/reference:$forms" @defines @references `
    (Join-Path $PSScriptRoot 'App.cs') (Join-Path $PSScriptRoot 'GoogleLoopback.cs')
if ($LASTEXITCODE -ne 0 -or (Get-PeMachine $app) -ne 0x8664) { throw 'Falha ao compilar a janela x64.' }

$installerName = if ($producao) { 'yFinnance-Setup-x64.exe' } else { 'yFinnance-HML-Setup-x64.exe' }
$installer = Join-Path $build $installerName
$nsis = Join-Path $toolchain "nsis-$nsisVersion/Bin/makensis.exe"
$nsisDefines = @(if ($producao) { '/DProducao' })
& $nsis /V2 /WX /INPUTCHARSET UTF8 "/DStage=$stage" "/DArtifact=$installer" @nsisDefines (Join-Path $PSScriptRoot 'installer.nsi')
if ($LASTEXITCODE -ne 0) { throw 'Falha ao empacotar o instalador.' }
$null = Get-PeMachine $installer
$sha256 = (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash
"$($sha256.ToLowerInvariant())  $installerName" |
    Set-Content -LiteralPath "$installer.sha256" -Encoding ascii

[pscustomobject] @{
    Aplicativo     = $app
    Instalador     = $installer
    Bytes          = (Get-Item -LiteralPath $installer).Length
    SHA256         = $sha256
    Assinatura     = (Get-AuthenticodeSignature -LiteralPath $installer).Status.ToString()
    Ambiente       = $Ambiente.ToUpperInvariant()
}
