# Claude Code statusLine helper: saves only quota windows, never prompts or credentials.
$ErrorActionPreference = 'Stop'
try {
    $raw = [Console]::In.ReadToEnd()
    if ($raw.Length -gt 262144) { throw 'Input too large' }
    $rates = ($raw | ConvertFrom-Json).rate_limits
    $dir = Join-Path $env:LOCALAPPDATA 'Iris'
    $null = [IO.Directory]::CreateDirectory($dir)
    $file = Join-Path $dir 'claude-usage.json'
    $payload = @{ observedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    foreach ($pair in @(@{ input = 'five_hour'; output = 'fiveHour' }, @{ input = 'seven_day'; output = 'sevenDay' })) {
        $window = $rates.($pair.input)
        if ($null -ne $window.used_percentage -and $null -ne $window.resets_at) {
            $payload[$pair.output] = @{ usedPercentage = [double]$window.used_percentage; resetsAt = [long]$window.resets_at }
        }
    }
    $temp = Join-Path $dir ('claude-usage-' + [Guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::WriteAllText($temp, ($payload | ConvertTo-Json -Compress), [Text.UTF8Encoding]::new($false))
        if ([IO.File]::Exists($file)) { [IO.File]::Replace($temp, $file, ($temp + '.bak')) }
        else { [IO.File]::Move($temp, $file) }
    } finally {
        if ([IO.File]::Exists($temp)) { [IO.File]::Delete($temp) }
        if ([IO.File]::Exists($temp + '.bak')) { [IO.File]::Delete($temp + '.bak') }
    }
    if ($payload.ContainsKey('fiveHour')) { "Claude | 5h: $($payload.fiveHour.usedPercentage)% usado" }
    else { 'Claude | limite indisponivel' }
} catch { 'Claude | uso indisponivel' }
