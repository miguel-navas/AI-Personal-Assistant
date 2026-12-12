param([string]$ArchivePath)

$ErrorActionPreference = 'Stop'
$version = 'vosk-model-small-pt-0.3'
$expectedHash = '6E1CE909032E1AFA7A88E68A3D628ECAFFF302BDF195BEFAB308826C395E93B7'
$target = Join-Path $env:LOCALAPPDATA 'Iris\Speech'
$model = Join-Path $target $version
if ((Test-Path -LiteralPath (Join-Path $model 'final.mdl')) -and
    (Test-Path -LiteralPath (Join-Path $model 'HCLr.fst'))) {
    Write-Host "Pacote de ditado presente: $model"
    return
}
New-Item -ItemType Directory -Path $target -Force | Out-Null
if (!$ArchivePath) {
    $ArchivePath = Join-Path $target "$version.zip"
    Invoke-WebRequest "https://alphacephei.com/vosk/models/$version.zip" -OutFile $ArchivePath -TimeoutSec 120
}
if ((Get-FileHash -LiteralPath $ArchivePath -Algorithm SHA256).Hash -ne $expectedHash) {
    throw 'O hash do pacote não confere. Nenhum arquivo foi extraído.'
}
Expand-Archive -LiteralPath $ArchivePath -DestinationPath $target -Force
if (!(Test-Path -LiteralPath (Join-Path $model 'final.mdl'))) {
    throw 'A instalação do pacote de ditado não terminou.'
}
Write-Host "Pacote de ditado local preparado: $model"
