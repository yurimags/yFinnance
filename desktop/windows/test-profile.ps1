param(
    [Parameter(Mandatory)]
    [string] $Aplicativo,

    [Parameter(Mandatory)]
    [ValidateSet('HML', 'PRD')]
    [string] $Ambiente
)

$ErrorActionPreference = 'Stop'
$exe = Get-Item -LiteralPath $Aplicativo
$assembly = [Reflection.Assembly]::LoadFile($exe.FullName)
$desktop = $assembly.GetType('YFinnance.Desktop.DesktopBuild', $true)
$method = $desktop.GetMethod('RemoveProfile', [Reflection.BindingFlags]'NonPublic, Static')

$base = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path.TrimEnd([IO.Path]::DirectorySeparatorChar)
$fixture = [IO.Path]::Combine($base, ('yf-perfil-teste-' + [guid]::NewGuid().ToString('N')))
$null = New-Item -ItemType Directory -Path $fixture
$otherEnvironment = if ($Ambiente -eq 'PRD') { 'HML' } else { 'PRD' }
$profile = Join-Path $fixture "yFinnance/Desktop $Ambiente/WebView2"
$other = Join-Path $fixture "yFinnance/Desktop $otherEnvironment/WebView2"
$sentinel = Join-Path $other 'manter.txt'
$payload = Join-Path $profile 'sessao-sintetica.txt'
$junction = $null

try {
    $null = New-Item -ItemType Directory -Path $profile, $other
    Set-Content -LiteralPath $sentinel -Value 'outra instalação'
    Set-Content -LiteralPath $payload -Value 'sessão sintética'

    $lock = [IO.File]::Open($payload, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
    try {
        if ($method.Invoke($null, @($fixture)) -or !(Test-Path -LiteralPath $payload -PathType Leaf)) {
            throw 'A remoção de um perfil bloqueado aparentou sucesso.'
        }
    } finally {
        $lock.Dispose()
    }

    if (!$method.Invoke($null, @($fixture)) -or (Test-Path -LiteralPath $profile) -or
        !(Test-Path -LiteralPath $sentinel -PathType Leaf)) {
        throw 'A limpeza precisa alcançar somente o perfil do ambiente instalado.'
    }

    if (!$method.Invoke($null, @($fixture))) {
        throw 'Limpar um perfil já removido deve ter sucesso.'
    }

    $junction = New-Item -ItemType Junction -Path $profile -Target $other
    if ($method.Invoke($null, @($fixture)) -or !(Test-Path -LiteralPath $sentinel -PathType Leaf)) {
        throw 'O teste de isolamento do perfil redirecionado falhou.'
    }

    Write-Output "$Ambiente perfil ocupado recusado, limpeza isolada repetível e caminho redirecionado recusado."
} finally {
    if ($null -ne $junction) {
        [IO.Directory]::Delete($junction.FullName)
    }

    $resolved = (Resolve-Path -LiteralPath $fixture).Path
    if ($resolved -ne $fixture -or (Split-Path -Parent $resolved) -ne $base) {
        throw 'A pasta do teste saiu do diretório temporário.'
    }
    Remove-Item -LiteralPath $resolved -Recurse -Force
}
