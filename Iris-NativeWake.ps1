function Get-IrisNativeWakeExecutable {
    Join-Path $PSScriptRoot 'desktop\bin\Release\net8.0-windows\Iris.NativeWake.exe'
}

function Test-IrisNativeWakeAvailable {
    # Merely creating a WinRT SpeechRecognizer can trigger a microphone
    # privacy prompt. Never launch it from this menu-availability check.
    [IO.File]::Exists((Get-IrisNativeWakeExecutable))
}

function Build-IrisNativeWake {
    $exe = Get-IrisNativeWakeExecutable
    $fx = Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319'
    $meta = Join-Path $env:windir 'System32\WinMetadata'
    $ref = Join-Path ([Environment]::GetEnvironmentVariable('ProgramFiles(x86)')) 'Reference Assemblies\Microsoft\Framework\.NETFramework\v4.8\Facades'
    $dir = Split-Path -Parent $exe
    [void] [IO.Directory]::CreateDirectory($dir)
    $staging = Join-Path $dir ('Iris.NativeWake.' + [Guid]::NewGuid().ToString('N') + '.exe')
    try {
        & "$fx\csc.exe" /nologo /target:exe /nowarn:1701 "/out:$staging" "/r:$meta\Windows.Foundation.winmd" "/r:$meta\Windows.Globalization.winmd" "/r:$meta\Windows.Media.winmd" "/r:$fx\System.Runtime.WindowsRuntime.dll" "/r:$ref\System.Runtime.dll" "/r:$ref\System.Runtime.InteropServices.WindowsRuntime.dll" (Join-Path $PSScriptRoot 'Iris-NativeWake.cs')
        if ($LASTEXITCODE -ne 0) { throw 'Falha na compilacao do auxiliar de fala local.' }
        [IO.File]::Move($staging, $exe, $true)
    } finally {
        [IO.File]::Delete($staging)
    }
}

function Start-IrisNativeWakeProcess {
    $executable = Get-IrisNativeWakeExecutable
    if (-not [IO.File]::Exists($executable)) { throw 'Auxiliar de fala offline da Iris nao foi compilado.' }
    $info = [Diagnostics.ProcessStartInfo]::new($executable)
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.ArgumentList.Add('--listen')
    $process = [Diagnostics.Process]::Start($info)
    $listener = [pscustomobject] @{ Process = $process; NextLine = $null; Ready = $false }
    try {
        # The operational listener does not block the tray UI waiting for the native broker.
        $listener.NextLine = $process.StandardOutput.ReadLineAsync()
        return $listener
    } catch {
        Stop-IrisNativeWake $listener
        throw
    }
}

function New-IrisNativeWake {
    Start-IrisNativeWakeProcess
}

function New-IrisNativeWakeFailure([string] $Code) {
    if ($Code -cnotmatch '^[A-Za-z0-9_]{1,64}$') { $Code = 'INVALID_PROTOCOL' }
    $message = switch ($Code) {
        'HRESULT_80045509' { 'O Windows recusou o acesso ao reconhecimento de fala. Nenhuma configuracao de privacidade foi alterada.' }
        'HRESULT_80070005' { 'O Windows negou o acesso ao microfone para o chamado em segundo plano.' }
        'RESULT_MicrophoneUnavailable' { 'Microfone indisponivel para o chamado em segundo plano.' }
        'RESULT_UserCanceled' { 'O Windows cancelou a escuta do chamado. Aceite o reconhecimento de fala em Configuracoes > Privacidade e seguranca > Fala e tente de novo.' }
        'NO_PORTUGUESE_GRAMMAR' { 'Reconhecimento de fala local em portugues indisponivel.' }
        default { 'O chamado em segundo plano foi interrompido.' }
    }
    $errorInfo = [InvalidOperationException]::new("$message ($Code)")
    $errorInfo.Data['IrisWakeCode'] = $Code
    return $errorInfo
}

function Set-IrisNativeWakeDiagnostic([string] $Code) {
    # The latest code only. No transcript, audio, device ID or stack trace.
    if ($Code -cnotmatch '^[A-Za-z0-9_]{1,64}$') { $Code = 'UNSPECIFIED' }
    try {
        $dir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'IrisDesktop'
        [void] [IO.Directory]::CreateDirectory($dir)
        [IO.File]::WriteAllText((Join-Path $dir 'wake-status.txt'), $Code, [Text.Encoding]::ASCII)
    } catch {
        # A diagnostic write failure must not affect the tray.
    }
}

function Get-IrisNativeWakeTriggered($Listener) {
    if (-not $Listener -or -not $Listener.NextLine -or -not $Listener.NextLine.IsCompleted) { return $false }
    $line = $Listener.NextLine.GetAwaiter().GetResult()
    $Listener.NextLine = $null
    switch ($line) {
        'READY' {
            $Listener | Add-Member -NotePropertyName Ready -NotePropertyValue $true -Force
            Set-IrisNativeWakeDiagnostic 'LISTENING'
            $Listener.NextLine = $Listener.Process.StandardOutput.ReadLineAsync()
            return $false
        }
        'WAKE' {
            Set-IrisNativeWakeDiagnostic 'WAKE'
            Stop-IrisNativeWake $Listener
            return $true
        }
        'PAUSE' {
            Set-IrisNativeWakeDiagnostic 'SESSION_PAUSED'
            Stop-IrisNativeWake $Listener
            return $false
        }
        default {
            Stop-IrisNativeWake $Listener
            $code = 'HELPER_EXIT'
            if ($line -cmatch '^ERROR ([A-Za-z0-9_]{1,64})$') { $code = $Matches[1] }
            elseif ($line) { $code = 'INVALID_PROTOCOL' }
            throw (New-IrisNativeWakeFailure $code)
        }
    }
}

function Stop-IrisNativeWake($Listener) {
    if (-not $Listener -or -not $Listener.Process) { return }
    $process = $Listener.Process
    $Listener.Process = $null
    $Listener.NextLine = $null
    try {
        $process.StandardInput.Close()
        if (-not $process.WaitForExit(800)) {
            $process.Kill()
            if (-not $process.WaitForExit(800)) { throw 'O auxiliar de fala nao encerrou.' }
        }
    } catch [InvalidOperationException] {
        if (-not $process.HasExited) { throw }
    } finally {
        $process.Dispose()
    }
}
