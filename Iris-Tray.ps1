function Get-IrisStartupShortcut([string] $Folder, [string] $Launcher) {
    if (-not [IO.Directory]::Exists($Folder)) { throw 'Pasta de inicialização do usuário não encontrada.' }
    $path = Join-Path $Folder 'Iris Desktop.lnk'
    $shell = New-Object -ComObject WScript.Shell
    try {
        $shortcut = $shell.CreateShortcut($path)
        $target = Join-Path $PSHOME 'pwsh.exe'
        $arguments = '-NoProfile -STA -WindowStyle Hidden -File "{0}" -Tray' -f $Launcher
        $exists = [IO.File]::Exists($path)
        $owned = $exists -and $shortcut.TargetPath -eq $target -and $shortcut.Arguments -eq $arguments
        return [pscustomobject] @{ Exists = $exists; Owned = $owned; Path = $path; Shortcut = $shortcut; Target = $target; Arguments = $arguments }
    } finally {
        [void] [Runtime.InteropServices.Marshal]::ReleaseComObject($shell)
    }
}

function Set-IrisStartup([string] $Folder, [string] $Launcher, [bool] $Enabled) {
    $entry = Get-IrisStartupShortcut $Folder $Launcher
    if ($entry.Exists -and -not $entry.Owned) {
        throw 'Já existe um atalho com esse nome que não pertence a esta instalação da Íris.'
    }
    if ($Enabled -and -not $entry.Exists) {
        $entry.Shortcut.TargetPath = $entry.Target
        $entry.Shortcut.Arguments = $entry.Arguments
        $entry.Shortcut.WorkingDirectory = Split-Path -Parent $Launcher
        $entry.Shortcut.Description = 'Abrir a Íris na área de notificação, sem ativar o microfone.'
        $entry.Shortcut.WindowStyle = 7
        $entry.Shortcut.Save()
    } elseif (-not $Enabled -and $entry.Owned) {
        Remove-Item -LiteralPath $entry.Path -ErrorAction Stop
    }
}

function New-IrisTray([string] $Launcher) {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $folder = [Environment]::GetFolderPath([Environment+SpecialFolder]::Startup)
    $state = @{ Open = $false; Toggle = $false; Exit = $false; ToggleWake = $false }
    $menu = [Windows.Forms.ContextMenuStrip]::new()
    $open = $menu.Items.Add('Abrir Íris')
    $startup = $menu.Items.Add('Iniciar com o Windows')
    $wake = $menu.Items.Add('Ativar chamado em segundo plano')
    $wake.Enabled = [IO.File]::Exists((Get-IrisDesktopPath)) -and (Get-Command Test-IrisNativeWakeAvailable -ErrorAction SilentlyContinue) -and (Test-IrisNativeWakeAvailable)
    $wake.add_Click({ $state.ToggleWake = $true }.GetNewClosure())
    $exit = $menu.Items.Add('Sair da Íris')
    $open.add_Click({ $state.Open = $true }.GetNewClosure())
    $startup.add_Click({ $state.Toggle = $true }.GetNewClosure())
    $exit.add_Click({ $state.Exit = $true }.GetNewClosure())
    $startup.Checked = [IO.Directory]::Exists($folder) -and (Get-IrisStartupShortcut $folder $Launcher).Owned
    $icon = [Windows.Forms.NotifyIcon]::new()
    $icon.Text = 'Íris'
    $icon.Icon = [Drawing.SystemIcons]::Application
    $icon.ContextMenuStrip = $menu
    $icon.add_DoubleClick({ $state.Open = $true }.GetNewClosure())
    $icon.Visible = $true
    return [pscustomobject] @{ Icon = $icon; Menu = $menu; Startup = $startup; Wake = $wake; Armed = $false; Listener = $null; NextCheck = 0L; State = $state; Folder = $folder; Launcher = $Launcher }
}

function Get-IrisDesktopPath {
    Join-Path $PSScriptRoot 'desktop\bin\Release\net8.0-windows\Iris.Desktop.exe'
}

function Open-IrisWindow {
    $exe = Get-IrisDesktopPath
    if (-not [IO.File]::Exists($exe)) { throw 'O aplicativo desktop da Íris ainda não foi compilado.' }
    Start-Process -FilePath $exe -WorkingDirectory (Split-Path -Parent $exe) -WindowStyle Maximized
}

function Test-IrisWindowInBackground {
    $exe = Get-IrisDesktopPath
    $windows = @(Get-Process -Name 'Iris.Desktop' -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -eq $exe -and $_.MainWindowHandle -ne [IntPtr]::Zero })
    if (-not $windows.Count) { return $true }
    if (-not ('IrisLocal.WindowState' -as [type])) {
        Add-Type -Namespace IrisLocal -Name WindowState -MemberDefinition @'
            [System.Runtime.InteropServices.DllImport("user32.dll")]
            public static extern bool IsIconic(System.IntPtr window);
'@
    }
    return @($windows | Where-Object { -not [IrisLocal.WindowState]::IsIconic($_.MainWindowHandle) }).Count -eq 0
}

function Stop-IrisTrayWake($Tray) {
    if (-not $Tray.Listener) { return }
    $listener = $Tray.Listener
    $Tray.Listener = $null
    Stop-IrisNativeWake $listener
}

function Set-IrisTrayWakeState($Tray, [bool] $Enabled) {
    $Tray.Armed = $Enabled
    if (-not $Enabled) {
        try { Stop-IrisTrayWake $Tray } catch { Set-IrisNativeWakeDiagnostic 'STOP_FAILED' }
    }
    $Tray.Wake.Checked = $Enabled
    $Tray.Wake.Text = if ($Enabled) { 'Pausar chamado em segundo plano' } else { 'Ativar chamado em segundo plano' }
    $Tray.Icon.Text = if ($Enabled) { 'Íris: chamado em segundo plano ativado' } else { 'Íris' }
}

function Update-IrisTray($Tray) {
    [Windows.Forms.Application]::DoEvents()
    try {
        if ($Tray.State.Toggle) {
            $Tray.State.Toggle = $false
            $enabled = (Get-IrisStartupShortcut $Tray.Folder $Tray.Launcher).Owned
            Set-IrisStartup $Tray.Folder $Tray.Launcher (-not $enabled)
            $Tray.Startup.Checked = -not $enabled
        }
        if ($Tray.State.ToggleWake) {
            $Tray.State.ToggleWake = $false
            Set-IrisTrayWakeState $Tray (-not $Tray.Armed)
        }
        if ($Tray.State.Open) {
            $Tray.State.Open = $false
            try { Stop-IrisTrayWake $Tray } catch { Set-IrisNativeWakeDiagnostic 'STOP_FAILED' }
            $Tray.NextCheck = [Environment]::TickCount64 + 3000
            Open-IrisWindow
        }
        if (-not $Tray.Armed -or $Tray.State.Exit -or [Environment]::TickCount64 -lt $Tray.NextCheck) { return }
        $Tray.NextCheck = [Environment]::TickCount64 + 500
        try {
            if (-not (Test-IrisWindowInBackground)) { Stop-IrisTrayWake $Tray; return }
            if (-not $Tray.Listener) {
                $Tray.Listener = New-IrisNativeWake
                return
            }
            if (Get-IrisNativeWakeTriggered $Tray.Listener) {
                Stop-IrisTrayWake $Tray
                $Tray.NextCheck = [Environment]::TickCount64 + 3000
                Open-IrisWindow
            } elseif (-not $Tray.Listener.Process) {
                Set-IrisTrayWakeState $Tray $false
            }
        } catch {
            $code = $_.Exception.Data['IrisWakeCode']
            if (-not $code) { $code = 'TRAY_WAKE_FAILED' }
            $message = if ($_.Exception.Data['IrisWakeCode']) { $_.Exception.Message } else { 'Chamado em segundo plano indisponivel. A Iris ainda pode ser aberta normalmente.' }
            Set-IrisNativeWakeDiagnostic $code
            Set-IrisTrayWakeState $Tray $false
            $Tray.Icon.ShowBalloonTip(4500, 'Iris', $message, [Windows.Forms.ToolTipIcon]::Warning)
        }
    } catch {
        [void] [Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Íris')
    }
}
