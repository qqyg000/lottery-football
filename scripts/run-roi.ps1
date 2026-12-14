[CmdletBinding()]
param(
    [string]$Directory,
    [string]$JarPath,
    [ValidateRange(1, 65535)][int]$Port = 18080,
    [int]$Workers = 0,
    [int]$BackendParallelism = 0,
    [switch]$Resume,
    [switch]$CollectOnly,
    [switch]$Apply
)

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if ($CollectOnly -and $Apply) { throw '仅采集时不能应用参数' }
if (-not $Directory) { $Directory = 'target/roi-' + (Get-Date -Format 'yyyyMMdd-HHmmss') }
$run = if ([IO.Path]::IsPathRooted($Directory)) { [IO.Path]::GetFullPath($Directory) } else { [IO.Path]::GetFullPath((Join-Path $root $Directory)) }
$node = Join-Path $root 'target/node/node.exe'
if (-not $JarPath) { $JarPath = Join-Path $root 'target/lottery-football-1.0.0.jar' }
$cores = [Environment]::ProcessorCount
if ($Workers -le 0) { $Workers = [Math]::Max(1, $cores - 4) }
if ($BackendParallelism -le 0) { $BackendParallelism = [Math]::Min(24, [Math]::Max(1, $cores - 4)) }
$Workers = [Math]::Min($cores, $Workers)
$BackendParallelism = [Math]::Min($cores, $BackendParallelism)
$memory = (Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1MB
$heap = [Math]::Max(1, [Math]::Min(20, [Math]::Floor($memory * 0.45)))
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { throw "端口 $Port 已占用" }
if (-not $Resume) {
    if (Test-Path -LiteralPath $run) { throw '请选择新目录或使用 -Resume' }
    New-Item -ItemType Directory -Path "$run/config","$run/cache" -Force | Out-Null
    Copy-Item -LiteralPath $JarPath -Destination "$run/snapshot.jar"
    Copy-Item -LiteralPath "$root/config/user-config.json" -Destination "$run/baseline.json"
    foreach ($file in 'club-competition-schedules.json','sporttery-market-selections.json') {
        Copy-Item -LiteralPath "$root/config/$file" -Destination "$run/config/$file"
    }
}
$java = (Get-Command java).Source
# 使用实际 JVM 路径，停止快照服务时不会留下启动器的子进程
$properties = & $java -XshowSettings:properties -version 2>&1 | ForEach-Object { $_.ToString() }
$homeSetting = $properties | Select-String '^\s*java\.home\s*=\s*(.+)$' | Select-Object -First 1
if ($homeSetting) { $java = Join-Path $homeSetting.Matches[0].Groups[1].Value.Trim() 'bin/java.exe' }
$arguments = @("-Xmx${heap}g", '-Dfile.encoding=UTF-8', '-jar', 'snapshot.jar', '--server.address=127.0.0.1',
    "--server.port=$Port", "--recommendation-backtest.parallelism=$BackendParallelism",
    '--worldcup.schedule-update.enabled=false', '--worldcup.espn-update.enabled=false',
    '--champions-league.espn-update.enabled=false', '--club-competitions.schedule-update.enabled=false',
    '--sporttery.result-update.enabled=false')
$address = "http://127.0.0.1:$Port"
Write-Host "隔离服务 $address，Java 并发 $BackendParallelism，搜索线程 $Workers，快照 $run"
$server = Start-Process -FilePath $java -ArgumentList $arguments -WorkingDirectory $run -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput "$run/server.out.log" -RedirectStandardError "$run/server.err.log"
try {
    $ready = $false
    for ($attempt = 0; $attempt -lt 100; $attempt++) {
        if ($server.HasExited) { throw "服务退出，请检查 $run/server.out.log" }
        try {
            $ready = (Invoke-RestMethod "$address/api/football/health" -TimeoutSec 2).status -eq 'OK'
            if ($ready) { break }
        } catch { Start-Sleep -Seconds 1 }
    }
    if (-not $ready) { throw '隔离服务未就绪' }
    $options = @("$PSScriptRoot/roi/run.mjs", $run, $address, $Workers, $BackendParallelism)
    if ($CollectOnly) { $options += '--collect-only' }
    if ($Apply) { $options += '--apply' }
    & $node @options
    if ($LASTEXITCODE -ne 0) { throw "回测失败，退出码 $LASTEXITCODE" }
} finally {
    if (-not $server.HasExited) { Stop-Process -Id $server.Id -Force }
}
