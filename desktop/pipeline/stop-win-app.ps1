param(
  [string]$ExePath = "dist\win-unpacked\Pot.exe"
)

$ErrorActionPreference = "SilentlyContinue"
$resolved = Resolve-Path -LiteralPath $ExePath -ErrorAction SilentlyContinue
if (-not $resolved) { exit 0 }
$target = $resolved.Path

function Get-TargetPotProcesses {
  @(Get-Process -Name "Pot" -ErrorAction SilentlyContinue | Where-Object {
    -not $_.Path -or $_.Path -ieq $target
  })
}

$procs = Get-TargetPotProcesses
$probes = @(Get-Process -Name "pot-atlas-probe" -ErrorAction SilentlyContinue)
if ($procs.Count -eq 0 -and $probes.Count -eq 0) { exit 0 }

if ($probes.Count -gt 0) {
  Write-Host "[dist:win] stopping running pot-atlas-probe.exe ($($probes.Count) process(es))..."
  foreach ($pr in $probes) {
    Stop-Process -Id $pr.Id -Force -ErrorAction SilentlyContinue
  }
}

if ($procs.Count -gt 0) {
  Write-Host "[dist:win] stopping running Pot.exe ($($procs.Count) process(es))..."
  foreach ($p in $procs) {
    Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
  }
}

# Wait up to 5s for all Electron child processes to release Pot.exe / app.asar locks
for ($i = 0; $i -lt 25; $i++) {
  $alive = Get-TargetPotProcesses
  if ($alive.Count -eq 0) {
    Start-Sleep -Milliseconds 300
    exit 0
  }
  Start-Sleep -Milliseconds 200
}

Write-Error "[dist:win] Pot.exe is still running (possibly elevated). Please close Pot manually and re-run."
exit 1
