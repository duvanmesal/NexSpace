<#
.SYNOPSIS
  Full copy of the NexSpace data folder (database, settings, WebView storage, logs and automatic backups)
  into a NEW folder, plus the 0.2.0-beta.1 installer for recovery, then verifies every file by SHA-256.
  Reads the data folder; writes only inside the new destination folder. Refuses to run while NexSpace is open.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\Backup-NexSpaceData.ps1
#>
[CmdletBinding()]
param(
    [string]$Root = (Join-Path $HOME 'NexSpace-respaldo'),
    [string]$PreviousInstaller
)
$ErrorActionPreference = 'Stop'
# Windows PowerShell 5.1 does not set $PSScriptRoot while evaluating parameter defaults.
if (!$PreviousInstaller) { $PreviousInstaller = Join-Path $PSScriptRoot '..\..\..\..\artifacts\beta\windows\builds\a33a1661-5d93f078752a4fd89e5bd9b06dc5ec1f\NexSpace_0.2.0-beta.1_x64-setup.exe' }
$src = Join-Path $env:LOCALAPPDATA 'com.duvanmesal.nexspace'
if (Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like 'NexSpace*' }) {
    throw 'NexSpace está abierto. Ciérralo desde el icono de la bandeja (Salir) y vuelve a ejecutar el script.'
}
if (!(Test-Path (Join-Path $src 'floating.db'))) { throw "No se encuentra la biblioteca en $src" }
$dst = Join-Path $Root ("0.2.0-beta.1-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
if (Test-Path $dst) { throw "Ya existe $dst" }
New-Item -ItemType Directory -Path "$dst\datos" | Out-Null

# Copy (robocopy: read from source, write to destination only; exit codes < 8 mean success)
robocopy $src "$dst\datos" /E /COPY:DAT /DCOPY:DAT /R:1 /W:1 /NFL /NDL /NJH /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy falló con código $LASTEXITCODE" }

# Verify every file
$bad = @(); $n = 0
foreach ($f in Get-ChildItem $src -Recurse -File -Force) {
    $rel = $f.FullName.Substring($src.Length + 1); $n++
    $copy = Join-Path "$dst\datos" $rel
    if (!(Test-Path -LiteralPath $copy) -or (Get-FileHash -LiteralPath $f.FullName).Hash -ne (Get-FileHash -LiteralPath $copy).Hash) { $bad += $rel }
}
$installer = $null
if (Test-Path -LiteralPath $PreviousInstaller) {
    Copy-Item -LiteralPath $PreviousInstaller -Destination $dst
    $installer = [ordered]@{ file = Split-Path $PreviousInstaller -Leaf; sha256 = (Get-FileHash (Join-Path $dst (Split-Path $PreviousInstaller -Leaf))).Hash }
}
$manifest = [ordered]@{
    created = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'); version = '0.2.0-beta.1'; files = $n; mismatches = $bad
    databaseSha256 = (Get-FileHash "$dst\datos\floating.db").Hash; previousInstaller = $installer; result = $null
}
$expectedInstaller = '05237AECD5A3D2A9196E22CA235B4BACBEBE43C85AF26AE9B6421DA870244AA5'
$manifest.result = if ($bad.Count -eq 0 -and $installer -and $installer.sha256 -eq $expectedInstaller) { 'PASS' } elseif ($bad.Count -eq 0) { 'PASS (sin instalador 0.2.0)' } else { 'FAIL' }
$manifest | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath "$dst\respaldo.json" -Encoding utf8
"Respaldo: $dst"
$manifest | ConvertTo-Json -Depth 4
if ($manifest.result -eq 'FAIL') { exit 1 }
