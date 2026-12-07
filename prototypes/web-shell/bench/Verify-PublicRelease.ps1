<#
.SYNOPSIS
  After publishing: downloads the public release assets WITHOUT authentication into a new temp folder and checks
  them against the local signed release folder (bytes, SHA-256, update signature, latest.json of updater-beta).
  Read-only for the repository and the installation; touches nothing on GitHub.
#>
[CmdletBinding()]
param(
    [string]$Version = '0.3.0-beta.1',
    [string]$Release = (Join-Path $PSScriptRoot '../../../artifacts/beta/windows/releases/0.3.0-beta.1/ab1999a1-1fc7a421'),
    [string]$Repo = 'duvanmesal/NexSpace',
    [string]$Channel = 'updater-beta',
    [string]$Json
)
$ErrorActionPreference = 'Stop'
$Release = (Resolve-Path -LiteralPath $Release).Path
$pub = Join-Path $PSScriptRoot '../src-tauri/updater/nexspace-updater.pub'
$installer = "NexSpace_${Version}_x64-setup.exe"
$base = "https://github.com/$Repo/releases/download/v$Version/"
$dir = Join-Path ([IO.Path]::GetTempPath()) ("nexspace-public-check-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $dir | Out-Null
$results = [ordered]@{ checkedAt = (Get-Date).ToString('o'); version = $Version; downloads = [ordered]@{} ; checks = [ordered]@{} }
$ok = $true
function Get-Public([string]$url, [string]$file) {
    $r = Invoke-WebRequest -Uri $url -OutFile $file -UseBasicParsing -PassThru -Headers @{ 'User-Agent' = 'nexspace-public-check' }
    return [int]$r.StatusCode
}
foreach ($name in @($installer, "$installer.sig", 'SHA256SUMS.txt', 'latest.json')) {
    $url = $base + $name
    try { $code = Get-Public $url (Join-Path $dir $name) } catch { $code = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { -1 } }
    $same = $code -eq 200 -and ((Get-FileHash (Join-Path $dir $name)).Hash -eq (Get-FileHash (Join-Path $Release $name)).Hash)
    $results.downloads[$name] = [ordered]@{ url = $url; status = $code; identicalToSigned = $same }
    if (!$same) { $ok = $false }
}
$channelUrl = "https://github.com/$Repo/releases/download/$Channel/latest.json"
$channelFile = Join-Path $dir 'channel-latest.json'
try { $code = Get-Public $channelUrl $channelFile } catch { $code = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { -1 } }
$channelSame = $code -eq 200 -and ((Get-FileHash $channelFile).Hash -eq (Get-FileHash (Join-Path $Release 'latest.json')).Hash)
$results.downloads['channel latest.json'] = [ordered]@{ url = $channelUrl; status = $code; identicalToSigned = $channelSame }
if (!$channelSame) { $ok = $false }

$results.checks.installerSha256 = if (Test-Path (Join-Path $dir $installer)) { (Get-FileHash (Join-Path $dir $installer)).Hash } else { $null }
if ($code -eq 200) {
    $m = Get-Content -LiteralPath $channelFile -Raw | ConvertFrom-Json
    $results.checks.channelVersion = $m.version
    $results.checks.channelUrl = $m.platforms.'windows-x86_64-nsis'.url
    if ($m.version -ne $Version -or $m.platforms.'windows-x86_64-nsis'.url -ne ($base + $installer)) { $ok = $false }
}
# Full update-package verification on the downloaded copy (manifest and notes come from the local signed folder).
if ($ok) {
    Copy-Item -LiteralPath (Join-Path $Release 'build-manifest.json'), (Join-Path $Release 'release-notes.md') -Destination $dir
    $vjson = Join-Path $dir 'verification.json'
    & node (Join-Path $PSScriptRoot 'Verify-UpdateRelease.mjs') $dir $pub --expect-base $base --json $vjson | Out-Host
    $results.checks.updatePackageVerification = if ($LASTEXITCODE) { 'FAIL' } else { 'PASS' }
    if ($LASTEXITCODE) { $ok = $false }
}
$results.result = if ($ok) { 'PASS' } else { 'FAIL' }
$results.downloadFolder = $dir
$text = $results | ConvertTo-Json -Depth 5
if ($Json) { Set-Content -LiteralPath $Json -Value $text -Encoding utf8 }
$text
if (!$ok) { exit 1 }
