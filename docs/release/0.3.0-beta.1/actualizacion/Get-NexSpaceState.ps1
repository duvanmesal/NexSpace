<#
.SYNOPSIS
  Read-only snapshot of the personal NexSpace installation: version, install files, data folder,
  SQLite integrity and row counts, backups. Changes nothing. Shows no names, paths of references or contents.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\Get-NexSpaceState.ps1 -Out "$HOME\NexSpace-respaldo\estado-antes.json"
#>
[CmdletBinding()]
param([string]$Out)
$ErrorActionPreference = 'Stop'
$inst = Join-Path $env:LOCALAPPDATA 'NexSpace'
$data = Join-Path $env:LOCALAPPDATA 'com.duvanmesal.nexspace'
$db = Join-Path $data 'floating.db'
$r = [ordered]@{ takenLocal = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss') }

$key = Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\NexSpace' -ErrorAction SilentlyContinue
$r.registryVersion = $key.DisplayVersion
$exe = Join-Path $inst 'NexSpace.exe'
$r.exeVersion = if (Test-Path $exe) { (Get-Item $exe).VersionInfo.ProductVersion } else { $null }
$r.installFiles = if (Test-Path $inst) { @(Get-ChildItem $inst -Recurse -File).Count } else { 0 }
$r.running = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like 'NexSpace*' } | ForEach-Object { $_.ProcessName })
$r.startMenuShortcut = Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\NexSpace.lnk"

$r.dataFolderExists = Test-Path $data
if (Test-Path $db) {
    $f = Get-Item $db
    $r.database = [ordered]@{ bytes = $f.Length; modified = $f.LastWriteTime.ToString('yyyy-MM-dd HH:mm:ss'); sha256 = (Get-FileHash $db).Hash
        walFile = Test-Path "$db-wal"; journalFile = Test-Path "$db-journal" }
    $py = Get-Command python -ErrorAction SilentlyContinue
    if ($py) {
        # Read-only (mode=ro): takes a shared read lock only; never writes, migrates or creates files.
        # Single quotes only: Windows PowerShell 5.1 strips double quotes from native arguments.
        $code = @'
import sqlite3, sys, json
c = sqlite3.connect('file:' + sys.argv[1].replace(chr(92), '/') + '?mode=ro', uri=True)
q = lambda s: c.execute(s).fetchall()
out = {'userVersion': q('pragma user_version')[0][0], 'journalMode': q('pragma journal_mode')[0][0],
       'quickCheck': q('pragma quick_check')[0][0], 'integrityCheck': q('pragma integrity_check')[0][0], 'tables': {}}
for (t,) in q('select name from sqlite_master where type=? and name not like ? order by name'.replace('?', '%s') % (repr('table'), repr('sqlite_%'))):
    out['tables'][t] = q('select count(*) from [%s]' % t)[0][0]
try:
    w = json.loads(q('select definition from workspace_state')[0][0])
    out['categories'] = len(w.get('Categories') or [])
    out['dockConfigured'] = w.get('Dock') is not None
    out['themeConfigured'] = w.get('Theme') is not None
except Exception as e:
    out['workspaceError'] = type(e).__name__
print(json.dumps(out))
'@
        $r.database.sqlite = (& $py.Source -I -c $code $db) | ConvertFrom-Json
    } else { $r.database.sqlite = 'python no disponible: integridad no comprobada' }
}
$marker = Join-Path $data 'app-version.json'
$r.appVersionMarker = if (Test-Path $marker) { Get-Content $marker -Raw | ConvertFrom-Json } else { $null }
$r.backups = @()
if (Test-Path (Join-Path $data 'backups')) {
    foreach ($b in Get-ChildItem (Join-Path $data 'backups') -Directory | Sort-Object Name) {
        $m = Join-Path $b.FullName 'manifest.json'
        $man = if (Test-Path $m) { Get-Content $m -Raw | ConvertFrom-Json } else { $null }
        $copy = Join-Path $b.FullName 'floating.db'
        $r.backups += [ordered]@{ folder = $b.Name; reason = $man.reason; from = $man.fromVersion; to = $man.toVersion; quickCheck = $man.quickCheck
            userVersion = $man.userVersion; sha256Matches = if ((Test-Path $copy) -and $man) { (Get-FileHash $copy).Hash -eq $man.sha256 } else { $null } }
    }
}
$json = $r | ConvertTo-Json -Depth 6
if ($Out) { New-Item -ItemType Directory -Force -Path (Split-Path $Out) | Out-Null; Set-Content -LiteralPath $Out -Value $json -Encoding utf8 }
$json
