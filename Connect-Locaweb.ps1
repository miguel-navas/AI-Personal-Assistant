param([string]$Address)
$ErrorActionPreference = 'Stop'
if ($Host.Name -ne 'ConsoleHost') { throw 'Execute no seu PowerShell local.' }
if (-not $Address) { $Address = Read-Host 'Endereco da conta Locaweb' }
if ($Address -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') { throw 'Endereco invalido.' }
$node = (Get-Command node.exe -ErrorAction Stop).Source
$private = Read-Host 'Senha da conta Locaweb (digitacao oculta)' -AsSecureString
$encoded = $null
try {
    if ($private.Length -lt 1) { throw 'Nenhuma senha digitada.' }
    $encoded = ConvertFrom-SecureString -SecureString $private
    @{address=$Address;sealed=$encoded} | ConvertTo-Json -Compress | & $node (Join-Path $PSScriptRoot 'mail/connect-locaweb.mjs')
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    if ($private) { $private.Dispose() }
    $encoded = $null
}
