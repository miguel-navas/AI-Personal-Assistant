$ErrorActionPreference = 'Stop'
. (Join-Path (Split-Path -Parent $PSScriptRoot) 'Iris-Tray.ps1')
$launcher = Join-Path (Split-Path -Parent $PSScriptRoot) 'Start-Iris.ps1'
$folder = Join-Path ([IO.Path]::GetTempPath()) ('iris-tray-test-' + [guid]::NewGuid())
[void] [IO.Directory]::CreateDirectory($folder)
try {
    if ((Get-IrisStartupShortcut $folder $launcher).Exists) { throw 'Expected opt-in, not automatic setup.' }
    Set-IrisStartup $folder $launcher $true
    $entry = Get-IrisStartupShortcut $folder $launcher
    if (-not $entry.Owned -or -not [IO.File]::Exists($entry.Target) -or $entry.Shortcut.WorkingDirectory -ne (Split-Path -Parent $launcher) -or
        $entry.Arguments -notlike '*-WindowStyle Hidden* -Tray') { throw 'Unexpected startup shortcut.' }
    Set-IrisStartup $folder $launcher $true
    Set-IrisStartup $folder $launcher $false
    if ((Get-IrisStartupShortcut $folder $launcher).Exists) { throw 'Shortcut was not removed.' }
    Set-IrisStartup $folder $launcher $false
    $entry.Shortcut.TargetPath = Join-Path ([Environment]::SystemDirectory) 'notepad.exe'
    $entry.Shortcut.Save()
    foreach ($enabled in @($true, $false)) {
        $blocked = $false
        try { Set-IrisStartup $folder $launcher $enabled } catch { $blocked = $true }
        if (-not $blocked) { throw 'Foreign shortcut was not protected.' }
    }
    $foreign = Get-IrisStartupShortcut $folder $launcher
    if (-not $foreign.Exists -or $foreign.Owned) { throw 'Foreign shortcut was changed.' }
    'IRIS-12: opt-in, target, repeated changes, opt-out and foreign shortcut OK.'
} finally {
    if ([IO.File]::Exists((Join-Path $folder 'Iris Desktop.lnk'))) { Remove-Item -LiteralPath (Join-Path $folder 'Iris Desktop.lnk') }
    [IO.Directory]::Delete($folder)
}

# Check target selection without starting a graphical application.
if ((Get-IrisDesktopPath) -notlike '*\desktop\bin\Release\net8.0-windows\Iris.Desktop.exe') {
    throw 'Unexpected native desktop host target.'
}
function Get-IrisDesktopPath { Join-Path $PSHOME 'pwsh.exe' }
function Start-Process([string] $FilePath, [string] $WorkingDirectory, [string] $WindowStyle) {
    if ($FilePath -ne (Join-Path $PSHOME 'pwsh.exe') -or $WorkingDirectory -ne $PSHOME -or $WindowStyle -ne 'Maximized') {
        throw 'Unexpected Iris window launch.'
    }
    $script:windowLaunchTested = $true
}
Open-IrisWindow
if (-not $windowLaunchTested) { throw 'Iris window launch was not tested.' }
'IRIS: native window launcher verified without opening the browser.'
