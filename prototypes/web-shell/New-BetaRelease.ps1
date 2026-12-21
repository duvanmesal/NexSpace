<#
.SYNOPSIS
  Release Ready 0.3.0: assembles the release artifacts of a verified beta build. Publishes nothing.

.DESCRIPTION
  From artifacts/<storage>/builds/<BuildId> it writes, in a new folder that is never overwritten
  (releases/<version>/<commit8>-<build8>/):
    - the NSIS installer (also the update package) and its .sig (minisign, when the build was signed);
    - latest.json (Tauri static updater manifest for the channel), only for signed builds;
    - SHA256SUMS.txt, release-notes.md, build-manifest.json and validation-report.json.
  Checks: build identity, current commit, channel rule (stable never receives a prerelease) and tag.
  Uploading to GitHub Releases (draft + prerelease) is a separate, authorized step (see docs/release).
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$BuildId,
    [ValidateSet('beta','stable')][string]$Channel = 'beta',
    [Parameter(Mandatory)][string]$Notes,
    [string]$AssetBaseUrl,
    [string]$Validation,
    [switch]$ReleaseTest,
    # Internal candidate without updater signature (the installed copy could not update). Never distributed.
    [switch]$AllowUnsignedCandidate
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/Pilot-Tools.ps1"
$repo = (Resolve-Path "$PSScriptRoot/../..").Path
$storage = Join-Path $repo $(if ($ReleaseTest) { 'artifacts/release-test/windows' } else { 'artifacts/beta/windows' })
if ($BuildId -notmatch '^[0-9a-f]{8}-[0-9a-f]{32}$') { throw 'BuildId inválido.' }
$build = Join-Path $storage "builds/$BuildId"
$package = Get-Content -LiteralPath "$build/package.json" -Raw | ConvertFrom-Json
if (!$package.commit.StartsWith($BuildId.Substring(0, 8))) { throw 'El build no corresponde a su commit.' }
$version = $package.version
$prerelease = $version -match '-'
if ($Channel -eq 'stable' -and $prerelease) { throw "El canal estable no admite la versión preliminar $version." }
if (!$ReleaseTest -and $package.identifier -ne 'com.duvanmesal.nexspace') { throw 'Identificador inesperado para una publicación.' }

$head = (& git -C $repo rev-parse HEAD).Trim()
$branch = (& git -C $repo rev-parse --abbrev-ref HEAD).Trim()
$tag = "v$version"
$tagCommit = (& git -C $repo rev-parse -q --verify "refs/tags/$tag^{commit}" 2>$null)
$checks = [ordered]@{
    commitIsHead = ($package.commit -eq $head)
    cleanSource = (-not $package.dirty)
    tag = if ($tagCommit) { if ($tagCommit.Trim() -eq $package.commit) { 'matches' } else { 'MISMATCH' } } else { 'pending' }
    branch = $branch
    authenticode = $package.installer.signature
}
if ($checks.tag -eq 'MISMATCH') { throw "La etiqueta $tag apunta a otro commit." }

# A beta meant to receive updates must ship with its updater enabled: without the updater signature (built with the
# committed production public key) the installed copy could never be updated. Unsigned candidates are only
# assembled on request and are marked as not distributable.
$isSigned = Test-Path -LiteralPath "$build/$($package.installer.file).sig"
if (!$ReleaseTest) {
    if ($isSigned) {
        if ($package.updater.keyKind -ne 'production') { throw 'El build firmado no usa la clave de publicación.' }
        $repoPub = Join-Path $PSScriptRoot 'src-tauri/updater/nexspace-updater.pub'
        if (!(Test-Path -LiteralPath $repoPub) -or $package.updater.publicKeySha256 -ne (Get-FileHash -LiteralPath $repoPub -Algorithm SHA256).Hash) {
            throw 'La clave pública del build no coincide con src-tauri/updater/nexspace-updater.pub.'
        }
    } elseif (!$AllowUnsignedCandidate) {
        throw 'El build no tiene firma del actualizador: la beta instalada no podría actualizarse. Reconstruir con Build-SignedBeta.ps1 (o usar -AllowUnsignedCandidate para un candidato interno NO distribuible).'
    }
}

$out = Join-Path $storage "releases/$version/$($package.commit.Substring(0,8))-$($BuildId.Substring(9,8))"
if (Test-Path -LiteralPath $out) { throw "Ya existe $out; los artefactos publicados no se sobrescriben." }
New-Item -ItemType Directory -Path $out | Out-Null

$installer = $package.installer.file
Copy-Item -LiteralPath "$build/$installer" -Destination $out
if ((Get-FileHash -LiteralPath "$out/$installer" -Algorithm SHA256).Hash -ne $package.installer.sha256) { throw 'El instalador no coincide con el build.' }
Copy-Item -LiteralPath $Notes -Destination "$out/release-notes.md"
$signed = Test-Path -LiteralPath "$build/$installer.sig"
if ($signed) {
    Copy-Item -LiteralPath "$build/$installer.sig" -Destination $out
    if (!$AssetBaseUrl) { $AssetBaseUrl = "https://github.com/duvanmesal/NexSpace/releases/download/$tag" }
    $assetName = $installer -replace ' ', '.'   # GitHub replaces spaces in asset names with dots.
    $platform = @{ signature = (Get-Content -LiteralPath "$out/$installer.sig" -Raw).Trim(); url = "$($AssetBaseUrl.TrimEnd('/'))/$([Uri]::EscapeDataString($assetName))" }
    # Release notes are UTF-8 without BOM; Windows PowerShell 5.1 would otherwise read them as ANSI.
    $notesText = (Get-Content -LiteralPath $Notes -Raw -Encoding UTF8).Trim()
    Write-PilotJson "$out/latest.json" ([ordered]@{
        version = $version; notes = $notesText; pub_date = ([DateTime]$package.builtUtc).ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
        platforms = [ordered]@{ 'windows-x86_64-nsis' = $platform; 'windows-x86_64' = $platform }
    })
}

$hashes = [ordered]@{}
foreach ($file in Get-ChildItem -LiteralPath $out -File | Sort-Object Name) {
    $hashes[$file.Name] = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
}
($hashes.GetEnumerator() | ForEach-Object { "$($_.Value.ToLowerInvariant())  $($_.Key)" }) -join "`n" |
    Set-Content -LiteralPath "$out/SHA256SUMS.txt" -Encoding ascii -NoNewline

Write-PilotJson "$out/build-manifest.json" ([ordered]@{
    product = $package.productName; identifier = $package.identifier; version = $version; channel = $Channel
    prerelease = $prerelease; architecture = $package.architecture; installMode = $package.installMode
    commit = $package.commit; buildId = $BuildId; builtUtc = $package.builtUtc; checks = $checks
    toolchain = $package.versions; updater = $package.updater
    state = if ($ReleaseTest) { 'release-test (TEST key, isolated identity; never publish)' } elseif ($signed) { 'candidate-signed' } else { 'candidate-unsigned: NO DISTRIBUIR (actualizador sin clave de publicación)' }
    hashes = $hashes; payload = $package.files
})
if ($Validation) { Copy-Item -LiteralPath $Validation -Destination "$out/validation-report.json" }
else { Write-PilotJson "$out/validation-report.json" @{ status = 'NOT_TESTED'; note = 'Adjuntar el informe de validación de la versión.' } }
Write-Host "Release $version ($Channel): $out"
$out
