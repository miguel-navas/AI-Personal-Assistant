param([switch] $Build)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
. (Join-Path $root 'Iris-NativeWake.ps1')

if ($Build) { Build-IrisNativeWake }
function Start-IrisNativeWakeProcess { throw 'A verificacao do menu nao deve iniciar o auxiliar.' }
if (-not (Test-IrisNativeWakeAvailable)) { throw 'Auxiliar de fala nao compilado.' }
& (Get-IrisNativeWakeExecutable) --self-test
if ($LASTEXITCODE -ne 0) { throw 'A comparacao isolada da palavra de ativacao falhou.' }

# Exercise message handling without creating a listening process.
function Set-IrisNativeWakeDiagnostic([string] $Code) {}
foreach ($entry in @{ WAKE = $true; PAUSE = $false }.GetEnumerator()) {
    $listener = [pscustomobject] @{
        Process = $null
        NextLine = [Threading.Tasks.Task]::FromResult([string] $entry.Key)
    }
    if ((Get-IrisNativeWakeTriggered $listener) -ne $entry.Value) {
        throw "Falha no protocolo de ativacao: $($entry.Key)"
    }
    if (Get-IrisNativeWakeTriggered $listener) { throw 'Ativacao deveria ser consumida apenas uma vez.' }
}
$listener = [pscustomobject] @{ Process = $null; NextLine = [Threading.Tasks.Task]::FromResult('ERROR HRESULT_80045509') }
$failed = $false
try { $null = Get-IrisNativeWakeTriggered $listener } catch { $failed = $_.Exception.Data['IrisWakeCode'] -eq 'HRESULT_80045509' }
if (-not $failed) { throw 'Erro do auxiliar de fala deveria ser reportado.' }
$listener = [pscustomobject] @{ Process = $null; NextLine = [Threading.Tasks.Task]::FromResult('ERROR text must not escape') }
$failed = $false
try { $null = Get-IrisNativeWakeTriggered $listener } catch { $failed = $_.Exception.Data['IrisWakeCode'] -eq 'INVALID_PROTOCOL' }
if (-not $failed) { throw 'Texto fora do protocolo nao deve ser exposto.' }
'Native wake: disponibilidade por arquivo, palavra exata e protocolo OK (sem WinRT de fala ou microfone).'
