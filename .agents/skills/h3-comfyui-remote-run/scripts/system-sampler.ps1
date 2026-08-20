param(
  [Parameter(Mandatory = $true)][string]$RunId,
  [Parameter(Mandatory = $true)][string]$OutputDir,
  [Parameter(Mandatory = $true)][string]$ComfyUser,
  [string]$ComfyUrl = 'http://127.0.0.1:8188',
  [int]$SelfTestSeconds = 0
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
$gpuPath = Join-Path $OutputDir 'gpu.jsonl'
$systemPath = Join-Path $OutputDir 'system.jsonl'
$statePath = Join-Path $OutputDir 'monitor-state.json'
$started = Get-Date
$pageBaseline = [double](Get-CimInstance Win32_PageFileUsage | Measure-Object CurrentUsage -Sum).Sum
$hotSince = $null
$highVram = 0
$lastSystem = [datetime]::MinValue
$lastPidScan = [datetime]::MinValue
$comfyPid = $null
$promptId = $null
$seenTarget = $false
$terminalSince = $null
$stopReason = $null
$readyWritten = $false
$comfyHeaders = @{ 'comfy-user' = $ComfyUser }

function Write-JsonLine([string]$Path, $Value) {
  Add-Content -Path $Path -Value ($Value | ConvertTo-Json -Compress -Depth 8) -Encoding UTF8
}

function Get-TargetPrompt($Queue) {
  foreach ($location in @('queue_running', 'queue_pending')) {
    foreach ($entry in @($Queue.$location)) {
      if ($null -ne $entry -and $entry.Count -gt 3 -and $entry[3].dsh_run_id -eq $RunId) {
        return [pscustomobject]@{ promptId = [string]$entry[1]; location = $location }
      }
    }
  }
  return $null
}

while ($true) {
  $now = Get-Date
  try {
    $queue = Invoke-RestMethod -Uri "$ComfyUrl/queue" -Headers $comfyHeaders -TimeoutSec 5
    $target = Get-TargetPrompt $queue
    if ($target) {
      $seenTarget = $true
      $promptId = $target.promptId
      $terminalSince = $null
    } elseif ($seenTarget -and $null -eq $terminalSince) {
      $terminalSince = $now
    }

    $gpuLine = & nvidia-smi --query-gpu=timestamp,memory.used,memory.total,utilization.gpu,utilization.memory,temperature.gpu,power.draw,power.limit,clocks.current.sm,clocks.current.memory,pstate,pcie.link.gen.current,pcie.link.width.current --format=csv,noheader,nounits 2>$null
    $g = @($gpuLine -split ',') | ForEach-Object { $_.Trim() }
    $gpu = [ordered]@{
      timestamp = $now.ToUniversalTime().ToString('o'); run_id = $RunId; prompt_id = $promptId
      memory_used_mib = [double]$g[1]; memory_total_mib = [double]$g[2]
      gpu_util_percent = [double]$g[3]; memory_util_percent = [double]$g[4]
      temperature_c = [double]$g[5]; power_w = [double]$g[6]; power_limit_w = [double]$g[7]
      sm_clock_mhz = [double]$g[8]; memory_clock_mhz = [double]$g[9]; pstate = $g[10]
      pcie_generation = [double]$g[11]; pcie_width = [double]$g[12]
    }
    Write-JsonLine $gpuPath $gpu

    if ($gpu.temperature_c -gt 85) {
      if ($null -eq $hotSince) { $hotSince = $now }
      if (($now - $hotSince).TotalSeconds -ge 60) { $stopReason = 'temperature-sustained' }
    } else { $hotSince = $null }
    if ($gpu.memory_used_mib -gt 16000) { $highVram++ } else { $highVram = 0 }
    if ($highVram -ge 3) { $stopReason = 'vram-sustained' }

    if (($now - $lastSystem).TotalSeconds -ge 3) {
      if (($now - $lastPidScan).TotalSeconds -ge 30) {
        $process = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'main\.py' -and $_.CommandLine -match '8188' } | Select-Object -First 1
        $comfyPid = if ($process) { [int]$process.ProcessId } else { $null }
        $lastPidScan = $now
      }
      $os = Get-CimInstance Win32_OperatingSystem
      $page = [double](Get-CimInstance Win32_PageFileUsage | Measure-Object CurrentUsage -Sum).Sum
      $disk = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk | Where-Object Name -eq '_Total' | Select-Object -First 1
      $proc = if ($comfyPid) { Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object IDProcess -eq $comfyPid | Select-Object -First 1 } else { $null }
      $system = [ordered]@{
        timestamp = $now.ToUniversalTime().ToString('o'); run_id = $RunId; prompt_id = $promptId; comfy_pid = $comfyPid
        ram_total_mib = [math]::Round($os.TotalVisibleMemorySize / 1024, 2); ram_free_mib = [math]::Round($os.FreePhysicalMemory / 1024, 2)
        virtual_total_mib = [math]::Round($os.TotalVirtualMemorySize / 1024, 2); virtual_free_mib = [math]::Round($os.FreeVirtualMemory / 1024, 2)
        pagefile_current_mib = $page; pagefile_baseline_mib = $pageBaseline
        disk_read_bytes_per_sec = if ($disk) { [double]$disk.DiskReadBytesPersec } else { $null }
        disk_write_bytes_per_sec = if ($disk) { [double]$disk.DiskWriteBytesPersec } else { $null }
        disk_queue_length = if ($disk) { [double]$disk.CurrentDiskQueueLength } else { $null }
        comfy_working_set_mib = if ($proc) { [math]::Round([double]$proc.WorkingSetPrivate / 1MB, 2) } else { $null }
        comfy_private_bytes_mib = if ($proc) { [math]::Round([double]$proc.PrivateBytes / 1MB, 2) } else { $null }
        comfy_cpu_percent = if ($proc) { [double]$proc.PercentProcessorTime } else { $null }
        queue_running = @($queue.queue_running).Count; queue_pending = @($queue.queue_pending).Count
      }
      Write-JsonLine $systemPath $system
      if (-not $readyWritten) {
        Write-Output "MONITOR_READY run_id=$RunId output_dir=$OutputDir"
        $readyWritten = $true
      }
      if ($page - $pageBaseline -gt 2048) { $stopReason = 'pagefile-growth' }
      $lastSystem = $now
    }

    if ($seenTarget -and ($now - $started).TotalSeconds -gt 900) { $stopReason = 'execution-timeout' }
    if ($stopReason -and $target -and $target.location -eq 'queue_running') {
      Invoke-RestMethod -Method Post -Uri "$ComfyUrl/interrupt" -Headers $comfyHeaders -TimeoutSec 5 | Out-Null
      $terminalSince = $now
    }
    if ($terminalSince -and ($now - $terminalSince).TotalSeconds -ge 60) { break }
    if ($readyWritten -and $SelfTestSeconds -gt 0 -and ($now - $started).TotalSeconds -ge $SelfTestSeconds) { break }
  } catch {
    Write-JsonLine $systemPath ([ordered]@{ timestamp = $now.ToUniversalTime().ToString('o'); run_id = $RunId; prompt_id = $promptId; monitor_error = $_.Exception.Message })
  }
  Start-Sleep -Seconds 1
}

[ordered]@{
  run_id = $RunId; prompt_id = $promptId; started_at = $started.ToUniversalTime().ToString('o')
  finished_at = (Get-Date).ToUniversalTime().ToString('o'); stop_reason = $stopReason; seen_target = $seenTarget
} | ConvertTo-Json -Depth 4 | Set-Content -Path $statePath -Encoding UTF8
