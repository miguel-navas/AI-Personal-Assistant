function Get-IrisStartupShortcut([string] $Folder, [string] $Launcher) {
    if (-not [IO.Directory]::Exists($Folder)) { throw 'Pasta de inicialização do usuário não encontrada.' }
    $path = Join-Path $Folder 'Iris Desktop.lnk'
    $shell = New-Object -ComObject WScript.Shell
    try {
        $shortcut = $shell.CreateShortcut($path)
        $target = Join-Path $PSHOME 'pwsh.exe'
        $arguments = '-NoProfile -STA -WindowStyle Hidden -File "{0}" -Tray' -f $Launcher
        $exists = [IO.File]::Exists($path)
        # Os argumentos carregam o caminho completo do launcher; o alvo pode ser
        # qualquer pwsh.exe (cache do Codex hoje, instalação estável amanhã).
        $owned = $exists -and [IO.Path]::GetFileName($shortcut.TargetPath) -eq 'pwsh.exe' -and $shortcut.Arguments -eq $arguments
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
    if ($Enabled -and (-not $entry.Exists -or $entry.Shortcut.TargetPath -ne $entry.Target)) {
        $entry.Shortcut.TargetPath = $entry.Target
        $entry.Shortcut.Arguments = $entry.Arguments
        $entry.Shortcut.WorkingDirectory = Split-Path -Parent $Launcher
        $entry.Shortcut.Description = 'Abrir a Íris na área de notificação.'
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
    $tray = [pscustomobject] @{ Icon = $icon; Menu = $menu; Startup = $startup; Wake = $wake; Armed = $false; Listener = $null; NextCheck = 0L; RetryAt = 0L; BackoffStep = 0; FailureBalloonShown = $false; State = $state; Folder = $folder; Launcher = $Launcher }
    # A escuta nasce como o usuário deixou; sem config, nasce ativada.
    if ($wake.Enabled -and (Get-IrisWakeArmedConfig)) {
        Set-IrisTrayWakeState $tray $true $false
    } else {
        $icon.Text = 'Íris: chamado em segundo plano pausado'
    }
    return $tray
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

function Get-IrisWakeConfigPath {
    Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'IrisDesktop\wake-config.json'
}

function Get-IrisWakeArmedConfig {
    try {
        $path = Get-IrisWakeConfigPath
        if ([IO.File]::Exists($path)) {
            $config = [IO.File]::ReadAllText($path) | ConvertFrom-Json
            if ($null -ne $config.armed) { return [bool] $config.armed }
        }
    } catch {
        # Config ilegível não pode impedir a bandeja de subir.
    }
    return $true
}

function Set-IrisWakeArmedConfig([bool] $Enabled) {
    try {
        $path = Get-IrisWakeConfigPath
        [void] [IO.Directory]::CreateDirectory((Split-Path -Parent $path))
        $json = @{ armed = $Enabled } | ConvertTo-Json -Compress
        [IO.File]::WriteAllText($path, $json, [Text.UTF8Encoding]::new($false))
    } catch {
        # Persistir é melhor esforço; a escolha vale para esta sessão.
    }
}

function Register-IrisWakeRetry($Tray, [string] $Code) {
    # Erro transitório não desarma: agenda nova tentativa com espera crescente.
    if ($Code -eq 'RESULT_UserCanceled') {
        $delay = 60000
    } else {
        $delays = @(2000, 5000, 15000, 30000, 60000)
        $delay = $delays[[Math]::Min($Tray.BackoffStep, $delays.Count - 1)]
        $Tray.BackoffStep++
    }
    $Tray.RetryAt = [Environment]::TickCount64 + $delay
}

function Stop-IrisTrayWake($Tray) {
    if (-not $Tray.Listener) { return }
    $listener = $Tray.Listener
    $Tray.Listener = $null
    Stop-IrisNativeWake $listener
}

function Set-IrisTrayWakeState($Tray, [bool] $Enabled, [bool] $Persist = $true) {
    $Tray.Armed = $Enabled
    if ($Enabled) {
        $Tray.RetryAt = 0L
        $Tray.BackoffStep = 0
        $Tray.FailureBalloonShown = $false
    } else {
        try { Stop-IrisTrayWake $Tray } catch { Set-IrisNativeWakeDiagnostic 'STOP_FAILED' }
    }
    if ($Persist) { Set-IrisWakeArmedConfig $Enabled }
    $Tray.Wake.Checked = $Enabled
    $Tray.Wake.Text = if ($Enabled) { 'Pausar chamado em segundo plano' } else { 'Ativar chamado em segundo plano' }
    $Tray.Icon.Text = if ($Enabled) { 'Íris: ouvindo chamado em segundo plano' } else { 'Íris: chamado em segundo plano pausado' }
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
            $Tray.RetryAt = 0L
            $Tray.NextCheck = [Environment]::TickCount64 + 3000
            Open-IrisWindow
        }
        if (-not $Tray.Armed -or $Tray.State.Exit -or [Environment]::TickCount64 -lt $Tray.NextCheck) { return }
        $Tray.NextCheck = [Environment]::TickCount64 + 500
        try {
            if (-not (Test-IrisWindowInBackground)) { Stop-IrisTrayWake $Tray; return }
            if (-not $Tray.Listener) {
                if ([Environment]::TickCount64 -lt $Tray.RetryAt) { return }
                $Tray.Listener = New-IrisNativeWake
                return
            }
            if (Get-IrisNativeWakeTriggered $Tray.Listener) {
                Stop-IrisTrayWake $Tray
                $Tray.BackoffStep = 0
                $Tray.FailureBalloonShown = $false
                $Tray.NextCheck = [Environment]::TickCount64 + 3000
                Open-IrisWindow
            } elseif (-not $Tray.Listener.Process) {
                # PAUSE (tela bloqueada) ou fim de sessão: continua armado.
                $Tray.Listener = $null
                Register-IrisWakeRetry $Tray 'SESSION_PAUSED'
            } elseif ($Tray.Listener.Ready) {
                $Tray.BackoffStep = 0
                $Tray.FailureBalloonShown = $false
            }
        } catch {
            $code = $_.Exception.Data['IrisWakeCode']
            if (-not $code) { $code = 'TRAY_WAKE_FAILED' }
            $message = if ($_.Exception.Data['IrisWakeCode']) { $_.Exception.Message } else { 'Chamado em segundo plano indisponivel. A Iris ainda pode ser aberta normalmente.' }
            Set-IrisNativeWakeDiagnostic $code
            try { Stop-IrisTrayWake $Tray } catch { Set-IrisNativeWakeDiagnostic 'STOP_FAILED' }
            Register-IrisWakeRetry $Tray $code
            if (-not $Tray.FailureBalloonShown) {
                $Tray.FailureBalloonShown = $true
                $Tray.Icon.ShowBalloonTip(4500, 'Iris', $message, [Windows.Forms.ToolTipIcon]::Warning)
            }
        }
    } catch {
        [void] [Windows.Forms.MessageBox]::Show($_.Exception.Message, 'Íris')
    }
}
