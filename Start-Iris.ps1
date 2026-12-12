[CmdletBinding()]
param([switch] $CheckOnly, [switch] $Tray)

$ErrorActionPreference = 'Stop'
function Write-IrisLauncherLog([string] $Message) {
    try {
        $dir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'IrisDesktop'
        [void] [IO.Directory]::CreateDirectory($dir)
        $line = '{0} {1}{2}' -f (Get-Date -Format 'yyyy-MM-ddTHH:mm:ss'), $Message, [Environment]::NewLine
        [IO.File]::AppendAllText((Join-Path $dir 'launcher.log'), $line, [Text.UTF8Encoding]::new($false))
    } catch {
        # Log é melhor esforço; nunca pode derrubar a inicialização.
    }
}
trap {
    Write-IrisLauncherLog "ERRO: $($_.Exception.Message)"
    break
}
Write-IrisLauncherLog "Inicialização (Tray=$([bool] $Tray), CheckOnly=$([bool] $CheckOnly))."
if ($Tray -and $PSVersionTable.PSEdition -ne 'Core') { throw 'O modo de bandeja da Íris requer PowerShell 7 (pwsh).' }
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) { throw 'Este inicializador é para Windows.' }
$server = Join-Path $PSScriptRoot 'server.mjs'
function Resolve-Executable([string] $Name) {
    $app = Get-Command -Name $Name -CommandType Application -ErrorAction Stop | Select-Object -First 1
    $file = Get-Item -LiteralPath $app.Path -ErrorAction Stop
    if ($file.PSIsContainer -or -not [IO.File]::Exists($file.FullName)) {
        throw "Nenhum executável válido no PATH para $Name."
    }
    return [string] $file.FullName
}
$node = Resolve-Executable 'node.exe'
$ollama = Resolve-Executable 'ollama.exe'
if (-not (Test-Path -LiteralPath $server -PathType Leaf)) { throw 'server.mjs ainda não está disponível.' }

$active = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
foreach ($port in @(11529, 43177)) {
    if ($active.Port -contains $port) {
        throw "A porta $port está ocupada. O inicializador não encerra processos existentes. Veja as opções em README.md."
    }
}
if ($CheckOnly) {
    Write-IrisLauncherLog 'Pré-verificação OK; nada foi iniciado.'
    Write-Output 'Pré-verificação OK: Node, Ollama e servidor presentes; portas livres. Nada foi iniciado.'
    return
}

# Um Job Object limita o encerramento aos processos desta execução, inclusive se o terminal fechar.
if (-not ('IrisLocal.ProcessGroup' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
namespace IrisLocal {
    public sealed class ProcessGroup : IDisposable {
        [StructLayout(LayoutKind.Sequential)]
        private struct BasicLimit {
            public long ProcessTime, JobTime;
            public uint Flags;
            public UIntPtr MinWorkingSet, MaxWorkingSet;
            public uint ActiveProcessLimit;
            public UIntPtr Affinity;
            public uint Priority, Scheduling;
        }
        [StructLayout(LayoutKind.Sequential)]
        private struct IoCounters {
            public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
        }
        [StructLayout(LayoutKind.Sequential)]
        private struct ExtendedLimit {
            public BasicLimit Basic;
            public IoCounters Io;
            public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
        }

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern SafeFileHandle CreateJobObject(IntPtr attributes, string name);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetInformationJobObject(SafeFileHandle job, int infoClass,
            ref ExtendedLimit info, uint length);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AssignProcessToJobObject(SafeFileHandle job, IntPtr process);
        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool TerminateProcess(IntPtr process, uint exitCode);

        private readonly SafeFileHandle _job;
        public ProcessGroup() {
            _job = CreateJobObject(IntPtr.Zero, null);
            if (_job.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
            ExtendedLimit lim = new ExtendedLimit();
            lim.Basic.Flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            if (!SetInformationJobObject(_job, 9, ref lim, (uint)Marshal.SizeOf(typeof(ExtendedLimit)))) {
                int error = Marshal.GetLastWin32Error();
                _job.Dispose();
                throw new Win32Exception(error);
            }
        }
        public void Add(Process child) {
            IntPtr handle = child.Handle;
            if (!AssignProcessToJobObject(_job, handle)) {
                int error = Marshal.GetLastWin32Error();
                // Este handle pertence apenas ao processo que acabamos de criar.
                TerminateProcess(handle, 1);
                throw new Win32Exception(error);
            }
        }
        public void Dispose() { _job.Dispose(); }
    }
}
'@
}
function Start-OwnProcess([IrisLocal.ProcessGroup] $Job, [string] $Exe, [switch] $IsOllama) {
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = $Exe
    $info.Arguments = if ($IsOllama) { 'serve' } else { '"' + $server + '" --ollama-isolado' }
    $info.WorkingDirectory = $PSScriptRoot
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    if ($IsOllama) {
        $info.EnvironmentVariables['OLLAMA_NO_CLOUD'] = '1'
        $info.EnvironmentVariables['OLLAMA_HOST'] = '127.0.0.1:11529'
    } else {
        $info.EnvironmentVariables['IRIS_PORT'] = '43177'
    }
    $child = [Diagnostics.Process]::Start($info)
    try {
        $Job.Add($child)
        $child.BeginOutputReadLine()
        $child.BeginErrorReadLine()
        return $child
    } catch {
        $child.Dispose()
        throw
    }
}
function Wait-OwnLoopback([Diagnostics.Process] $Process, [int] $Port, [int] $Seconds) {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    do {
        if ($Process.HasExited) { throw "O processo próprio encerrou antes de abrir a porta $Port." }
        $listeners = @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object LocalPort -eq $Port)
        if ($listeners.Count -gt 0) {
            if ($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne '127.0.0.1' -or
                $listeners[0].OwningProcess -ne $Process.Id) {
                throw "A porta $Port não pertence exclusivamente à instância própria no loopback."
            }
            return
        }
        Start-Sleep -Milliseconds 250
    } while ($clock.Elapsed.TotalSeconds -lt $Seconds)
    throw "Tempo limite aguardando a porta local $Port."
}

function Assert-OwnLoopback([Diagnostics.Process] $Process, [int] $Port) {
    if ($Process.HasExited) { throw "O processo próprio encerrou durante a inicialização da porta $Port." }
    $listeners = @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object LocalPort -eq $Port)
    if ($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne '127.0.0.1' -or
        $listeners[0].OwningProcess -ne $Process.Id) {
        throw "A porta $Port deixou de pertencer exclusivamente ao processo próprio."
    }
}
function Get-OwnModelTags([Diagnostics.Process] $Process, $Client) {
    $budget = [TimeSpan]::FromSeconds(40)
    $timer = [Diagnostics.Stopwatch]::StartNew()
    while ($timer.Elapsed -lt $budget) {
        Assert-OwnLoopback $Process 11529
        $remaining = $budget - $timer.Elapsed
        if ($remaining.TotalMilliseconds -lt 1) { break }
        $attempt = [TimeSpan]::FromSeconds([Math]::Min(5, $remaining.TotalSeconds))
        $cancel = [Threading.CancellationTokenSource]::new($attempt)
        $response = $null
        try {
            try {
                $response = $Client.GetAsync('http://127.0.0.1:11529/api/tags', $cancel.Token).GetAwaiter().GetResult()
            } catch {
                $cause = $_.Exception
                while ($cause -and $cause -isnot [Net.Http.HttpRequestException] -and
                       $cause -isnot [OperationCanceledException]) { $cause = $cause.InnerException }
                if (-not $cause) { throw }
                # O socket pode estar pronto antes de o serviço aceitar requisições.
                $remaining = $budget - $timer.Elapsed
                if ($remaining.TotalMilliseconds -gt 0) {
                    Start-Sleep -Milliseconds ([int][Math]::Min(300, $remaining.TotalMilliseconds))
                }
                continue
            }
            Assert-OwnLoopback $Process 11529
            if (-not $response.IsSuccessStatusCode) {
                throw "O Ollama próprio respondeu com HTTP $([int]$response.StatusCode) ao consultar os modelos."
            }
            try { return $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json }
            catch { throw 'O Ollama próprio retornou uma lista de modelos inválida.' }
        } finally {
            if ($response) { $response.Dispose() }
            $cancel.Dispose()
        }
    }
    throw 'O Ollama próprio não respondeu à consulta de modelos no limite de inicialização (40 segundos).'
}

$trayView = $null
$startupError = $null
$runtimeErrorReported = $false
$lease = [Threading.Mutex]::new($false, 'Local\Nivel77.Iris.Desktop')
$hasLease = $false
$job = $null
$daemon = $null
$ui = $null
$client = $null
try {
    try { $hasLease = $lease.WaitOne(0) } catch [Threading.AbandonedMutexException] { $hasLease = $true }
    if (-not $hasLease) { throw 'A Íris já está iniciando ou em execução nesta sessão.' }
    try {
    $job = [IrisLocal.ProcessGroup]::new()
    $daemon = Start-OwnProcess $job $ollama -IsOllama
    Wait-OwnLoopback $daemon 11529 40
    Add-Type -AssemblyName System.Net.Http
    $handler = [Net.Http.HttpClientHandler]::new()
    $handler.UseProxy = $false
    $handler.AllowAutoRedirect = $false
    $client = [Net.Http.HttpClient]::new($handler)
    $client.Timeout = [Threading.Timeout]::InfiniteTimeSpan
    $client.MaxResponseContentBufferSize = 262144
    $models = Get-OwnModelTags $daemon $client
    if (-not $models -or $models.models -isnot [array]) { throw 'O Ollama próprio retornou uma lista de modelos inválida.' }
    # Mesmo pin do servidor; o backend também confere formato e capacidades em /api/show.
    $approvedDigest = 'a72c7f4d0a15522df81486d13ce432c79e191bda2558d024fbad4362c4f7cbf8'
    $candidates = @($models.models | Where-Object { $_.name -ceq 'gemma:latest' -or $_.model -ceq 'gemma:latest' })
    $approved = $false
    if ($candidates.Count -eq 1) {
        $tag = $candidates[0]
        $approved = $tag.digest -is [string] -and $tag.digest -ceq $approvedDigest
        foreach ($field in @('name', 'model')) {
            $property = $tag.PSObject.Properties[$field]
            if ($null -ne $property -and ($property.Value -isnot [string] -or $property.Value -cne 'gemma:latest')) {
                $approved = $false
            }
        }
        foreach ($field in @('remote_model', 'remote_host')) {
            $property = $tag.PSObject.Properties[$field]
            if ($null -ne $property -and ($property.Value -isnot [string] -or $property.Value.Length -ne 0)) {
                $approved = $false
            }
        }
    }
    if (-not $approved) {
        throw 'O Gemma local aprovado não foi reconhecido nesta instância do Ollama. Nenhum download foi feito.'
    }
    $activeNow = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    if ($activeNow.Port -contains 43177) { throw 'A porta 43177 foi ocupada durante a inicialização.' }
    $ui = Start-OwnProcess $job $node
    Wait-OwnLoopback $ui 43177 15
    Write-IrisLauncherLog 'Ollama e servidor prontos.'
    Write-Output 'Abra http://127.0.0.1:43177/. A página indica quando o modelo estiver pronto. Para parar, pressione Ctrl+C.'
    } catch {
        if (-not $Tray) { throw }
        $startupError = $_
        Write-IrisLauncherLog "ERRO na inicialização: $($_.Exception.Message) A bandeja será mantida."
    }
    if ($Tray) {
        . (Join-Path $PSScriptRoot 'Iris-Tray.ps1')
        $wakeHelper = Join-Path $PSScriptRoot 'Iris-NativeWake.ps1'
        if ([IO.File]::Exists($wakeHelper)) { . $wakeHelper }
        $trayView = New-IrisTray $PSCommandPath
        Write-IrisLauncherLog 'Bandeja ativa.'
        if ($startupError) {
            $detail = $startupError.Exception.Message
            if ($detail.Length -gt 160) { $detail = $detail.Substring(0, 160) }
            $trayView.Icon.ShowBalloonTip(6000, 'Íris', "Falha ao iniciar servidor/Ollama: $detail Veja launcher.log em %LOCALAPPDATA%\IrisDesktop.", [Windows.Forms.ToolTipIcon]::Warning)
        }
    }
    while ($true) {
        $uiAlive = $ui -and -not $ui.HasExited
        $daemonAlive = $daemon -and -not $daemon.HasExited
        if (-not $Tray) {
            if (-not $uiAlive -or -not $daemonAlive) {
                throw 'Um dos processos próprios da Íris terminou. A sessão local será encerrada.'
            }
            Start-Sleep -Milliseconds 350
            continue
        }
        Update-IrisTray $trayView
        if ($trayView.State.Exit) {
            Write-IrisLauncherLog 'Saída pela bandeja.'
            return
        }
        if ((-not $uiAlive -or -not $daemonAlive) -and -not $runtimeErrorReported) {
            $runtimeErrorReported = $true
            if (-not $startupError) {
                Write-IrisLauncherLog 'ERRO: um dos processos próprios terminou; bandeja mantida.'
                $trayView.Icon.ShowBalloonTip(6000, 'Íris', 'Servidor ou Ollama encerrou. A bandeja continua ativa; veja launcher.log em %LOCALAPPDATA%\IrisDesktop.', [Windows.Forms.ToolTipIcon]::Warning)
            }
        }
        Start-Sleep -Milliseconds 75
    }
}
finally {
    if ($trayView) {
        try { Stop-IrisTrayWake $trayView } catch { }
        $trayView.Icon.Visible = $false
        $trayView.Icon.Dispose()
        $trayView.Menu.Dispose()
    }
    if ($job) { $job.Dispose() }
    if ($ui) { $ui.Dispose() }
    if ($daemon) { $daemon.Dispose() }
    if ($client) { $client.Dispose() }
    if ($hasLease) { $lease.ReleaseMutex() }
    $lease.Dispose()
}
