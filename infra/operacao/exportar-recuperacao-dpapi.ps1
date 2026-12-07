param(
  [Parameter(Mandatory=$true)][string]$ArquivoDpapi,
  [Parameter(Mandatory=$true)][string]$Destino,
  [Parameter(Mandatory=$true)][string]$ArquivoCa
)
$ErrorActionPreference = 'Stop'
# Somente o arquivo de chaves-e-papeis da etapa 1 (hex DPAPI, UTF-16LE).
# A frase é digitada pelo titular, nunca recebida em argumento/histórico.
$frase = Read-Host 'Frase secreta nova para recuperação portátil (mínimo 24 caracteres)' -AsSecureString
$confirmacao = Read-Host 'Repita a frase secreta' -AsSecureString
$senha = [System.Net.NetworkCredential]::new('', $frase).Password
if ($senha -cne [System.Net.NetworkCredential]::new('', $confirmacao).Password) { throw 'Frases diferentes' }
if ($senha.Length -lt 24) { throw 'Frase menor que 24 caracteres' }
$materialBytes = $null
$filho = $null
try {
  $bytesCifrados = [Convert]::FromHexString(([IO.File]::ReadAllText((Resolve-Path -LiteralPath $ArquivoDpapi).Path)).Trim())
  $materialBytes = [Security.Cryptography.ProtectedData]::Unprotect($bytesCifrados,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
  $material = [Text.Encoding]::Unicode.GetString($materialBytes) | ConvertFrom-Json
  $entrada = @{senha=$senha;material=@{chavesEPapeis=$material;ca=[IO.File]::ReadAllText((Resolve-Path -LiteralPath $ArquivoCa).Path)}} | ConvertTo-Json -Depth 10 -Compress
  $inicio = [Diagnostics.ProcessStartInfo]::new('node')
  $inicio.ArgumentList.Add((Join-Path $PSScriptRoot 'recuperacao-portatil.mjs'))
  $inicio.ArgumentList.Add('selar')
  $inicio.ArgumentList.Add([IO.Path]::GetFullPath($Destino))
  $inicio.UseShellExecute = $false
  $inicio.RedirectStandardInput = $true
  $inicio.CreateNoWindow = $true
  $filho = [Diagnostics.Process]::Start($inicio)
  $filho.StandardInput.Write($entrada)
  $filho.StandardInput.Close()
  $filho.WaitForExit()
  if ($filho.ExitCode -ne 0) { throw 'Exportação portátil recusada' }
} finally {
  if ($materialBytes) { [Array]::Clear($materialBytes,0,$materialBytes.Length) }
  $material = $null
  $entrada = $null
  $senha = $null
  if ($filho) { $filho.Dispose() }
}
