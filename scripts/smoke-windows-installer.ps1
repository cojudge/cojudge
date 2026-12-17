# Installs a Cojudge NSIS installer silently (or unpacks the portable zip),
# launches the app and checks that it really starts: the bundled Node backend
# listens on 127.0.0.1:5376 and a WebView2 process is running. Used by CI on
# GitHub's Windows runners.
#
#   pwsh scripts/smoke-windows-installer.ps1 -Installer path\to\setup.exe
#   pwsh scripts/smoke-windows-installer.ps1 -Zip path\to\portable.zip
param(
	[string]$Installer,
	[string]$Zip,
	[int]$TimeoutSeconds = 90
)
$ErrorActionPreference = 'Stop'
if ([bool]$Installer -eq [bool]$Zip) { throw 'Pass exactly one of -Installer or -Zip' }

$installRoot = Join-Path $env:LOCALAPPDATA 'Cojudge'
$portableRoot = Join-Path $env:RUNNER_TEMP 'cojudge-portable-smoke'

function Stop-Cojudge {
	Get-Process -ErrorAction SilentlyContinue |
		Where-Object { $_.Path -and ($_.Path -like "$installRoot\*" -or $_.Path -like "$portableRoot\*") } |
		Stop-Process -Force -ErrorAction SilentlyContinue
	Start-Sleep -Seconds 2
}

Stop-Cojudge

if ($Installer) {
	$Installer = (Resolve-Path $Installer).Path
	$sizeMb = [math]::Round((Get-Item $Installer).Length / 1MB, 1)
	Write-Host "== Installing $Installer ($sizeMb MB)"
	$proc = Start-Process -FilePath $Installer -ArgumentList '/S' -Wait -PassThru
	if ($proc.ExitCode -ne 0) { throw "Installer exited with code $($proc.ExitCode)" }
	$appDir = $installRoot
} else {
	$Zip = (Resolve-Path $Zip).Path
	$sizeMb = [math]::Round((Get-Item $Zip).Length / 1MB, 1)
	Write-Host "== Unpacking $Zip ($sizeMb MB)"
	if (Test-Path $portableRoot) { Remove-Item -Recurse -Force $portableRoot }
	Expand-Archive -Path $Zip -DestinationPath $portableRoot
	$appDir = Join-Path $portableRoot 'Cojudge'
	if (-not (Test-Path (Join-Path $appDir 'cojudge-portable.txt'))) { throw 'Portable marker cojudge-portable.txt missing' }
	if (Test-Path (Join-Path $appDir 'uninstall.exe')) { throw 'Portable zip must not contain uninstall.exe' }
}

if (-not (Test-Path $appDir)) { throw "App directory $appDir not found" }
$app = Get-ChildItem $appDir -Filter *.exe |
	Where-Object { $_.Name -notmatch '^(cojudge-node|uninstall)' } |
	Select-Object -First 1
if (-not $app) { throw "No app executable in $appDir" }
if (-not (Test-Path (Join-Path $appDir 'cojudge-node.exe'))) { throw 'cojudge-node.exe missing' }
Write-Host "== App: $($app.FullName) (version $($app.VersionInfo.ProductVersion))"

Write-Host '== Launching'
Start-Process -FilePath $app.FullName | Out-Null

$deadline = (Get-Date).AddSeconds($TimeoutSeconds)
$backendUp = $false
$webviewUp = $false
while ((Get-Date) -lt $deadline -and -not ($backendUp -and $webviewUp)) {
	Start-Sleep -Seconds 2
	if (-not $backendUp) {
		$backendUp = [bool](Get-NetTCPConnection -LocalPort 5376 -State Listen -ErrorAction SilentlyContinue)
	}
	if (-not $webviewUp) {
		$webviewUp = [bool](Get-Process msedgewebview2 -ErrorAction SilentlyContinue)
	}
}

# The backend must be the one from this copy, not a leftover install.
$nodeFromHere = [bool](Get-Process cojudge-node -ErrorAction SilentlyContinue |
	Where-Object { $_.Path -like "$appDir\*" })

$status = $null
if ($backendUp) {
	# Any HTTP answer proves the server is serving; it may reject requests
	# without the desktop session token.
	try {
		$status = (Invoke-WebRequest -Uri 'http://127.0.0.1:5376/' -Headers @{ Host = 'cojudge.localhost:5376' } -UseBasicParsing -TimeoutSec 10).StatusCode
	} catch {
		if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode } else { $status = "error: $($_.Exception.Message)" }
	}
}
Write-Host "== backend listening: $backendUp (HTTP $status), node from this copy: $nodeFromHere, webview2 running: $webviewUp"

Stop-Cojudge
if (-not $backendUp) { throw 'Backend never listened on 127.0.0.1:5376' }
if ($status -isnot [int]) { throw "Backend did not answer HTTP: $status" }
if (-not $nodeFromHere) { throw "Backend process is not running from $appDir" }
if (-not $webviewUp) { throw 'No WebView2 process started' }
Write-Host '== OK'
