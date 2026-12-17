# Builds the Windows portable zip from an NSIS installer: installs it silently,
# copies the installed app (minus the uninstaller and any CLI wrapper), adds the
# portable marker file, zips it under a top-level Cojudge folder, then
# uninstalls again. Run on a CI Windows runner, not on a user's machine.
#
#   pwsh scripts/package-windows-portable.ps1 -Installer setup.exe -Output Cojudge_x_x64-portable.zip
param(
	[Parameter(Mandatory = $true)][string]$Installer,
	[Parameter(Mandatory = $true)][string]$Output
)
$ErrorActionPreference = 'Stop'

$installDir = Join-Path $env:LOCALAPPDATA 'Cojudge'
Get-Process -ErrorAction SilentlyContinue |
	Where-Object { $_.Path -and $_.Path -like "$installDir\*" } |
	Stop-Process -Force -ErrorAction SilentlyContinue

$proc = Start-Process -FilePath (Resolve-Path $Installer).Path -ArgumentList '/S' -Wait -PassThru
if ($proc.ExitCode -ne 0) { throw "Installer exited with code $($proc.ExitCode)" }

$stage = Join-Path $env:RUNNER_TEMP ("portable-" + [guid]::NewGuid().ToString('N'))
$appDir = Join-Path $stage 'Cojudge'
New-Item -ItemType Directory -Force $appDir | Out-Null
Get-ChildItem $installDir -Force |
	Where-Object { $_.Name -ne 'uninstall.exe' -and $_.Name -ne 'cli' } |
	Copy-Item -Destination $appDir -Recurse -Force

foreach ($required in 'cojudge-desktop.exe', 'cojudge-node.exe', 'backend') {
	if (-not (Test-Path (Join-Path $appDir $required))) { throw "Portable copy is missing $required" }
}

# The app checks for this file (see PORTABLE_MARKER in src-tauri/src/main.rs).
@'
Cojudge portable

This file marks this folder as the portable version of Cojudge. Keep it next
to cojudge-desktop.exe.

- Start Cojudge with cojudge-desktop.exe. No installation is needed.
- Requires the Microsoft WebView2 Runtime, which comes with Windows 10 and 11.
  If Cojudge does not open, install it from
  https://developer.microsoft.com/microsoft-edge/webview2/
- To update: download the new portable zip, quit Cojudge, and replace this
  folder with the new one. Your problems and progress are stored in
  %USERPROFILE%\cojudge, not in this folder, so they are kept.
'@ | Set-Content -Encoding utf8 (Join-Path $appDir 'cojudge-portable.txt')

if (Test-Path $Output) { Remove-Item $Output }
Compress-Archive -Path $appDir -DestinationPath $Output -CompressionLevel Optimal

$uninstaller = Join-Path $installDir 'uninstall.exe'
if (Test-Path $uninstaller) { Start-Process $uninstaller -ArgumentList '/S' -Wait }
Remove-Item -Recurse -Force $stage

$sizeMb = [math]::Round((Get-Item $Output).Length / 1MB, 1)
Write-Host "== Wrote $Output ($sizeMb MB)"
