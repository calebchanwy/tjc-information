# Runs test.ps1 inside the dockur/windows VM and mirrors its results to the
# host share (\\host.lan\Data), which the workflow polls.
$ErrorActionPreference = 'Continue'
$share = '\\host.lan\Data'
$results = Join-Path $env:PUBLIC 'tjc-install-test'
New-Item -ItemType Directory -Force -Path $results | Out-Null

for ($i = 0; $i -lt 60 -and !(Test-Path $share); $i++) { Start-Sleep 5 }
$progress = Join-Path $share 'progress.log'
function Note([string] $message) {
  Add-Content -Path $progress -Value "[$((Get-Date).ToString('HH:mm:ss'))] $message"
}
Note "VM signed in as $env:USERNAME"
# Wait for the first sign-in animation and Explorer so the test starts on a usable desktop.
for ($i = 0; $i -lt 120 -and ((Get-Process FirstLogonAnim -ErrorAction SilentlyContinue) -or !(Get-Process explorer -ErrorAction SilentlyContinue)); $i++) { Start-Sleep 5 }
Start-Sleep 20
Note 'Desktop ready; starting install test'

$test = Start-Process powershell.exe -PassThru -ArgumentList @(
  '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'C:\OEM\test.ps1',
  '-InstallersDir', 'C:\OEM\installers', '-ResultsDir', $results
)
$null = $test.Handle
while (!$test.HasExited) {
  Start-Sleep 15
  robocopy $results (Join-Path $share 'results') /E /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null
  $log = Join-Path $results 'test.log'
  if (Test-Path $log) { Note "running; last log line: $((Get-Content $log -Tail 1) -join '')" }
}
robocopy $results (Join-Path $share 'results') /E /R:2 /W:2 /NFL /NDL /NJH /NJS /NP | Out-Null
$outcome = 'failed'
if ($test.ExitCode -eq 0) { $outcome = 'passed' }
Note "install test $outcome (exit code $($test.ExitCode))"
[IO.File]::WriteAllText((Join-Path $share 'finished'), $outcome)
