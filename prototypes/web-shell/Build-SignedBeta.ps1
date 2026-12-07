<#
.SYNOPSIS
  Release Ready 0.3.0: signed beta in one step. Build (Build-Pilot -Beta), assembly (New-BetaRelease) and
  verification of the update package (bench/Verify-UpdateRelease.mjs). Publishes nothing.

.DESCRIPTION
  Production (owner): uses the committed public key src-tauri/updater/nexspace-updater.pub and the private key
  file (default %USERPROFILE%\.nexspace-keys\nexspace-updater.key). The key is passed to the Tauri CLI as a PATH
  (TAURI_SIGNING_PRIVATE_KEY); its content is never read by this script. The password is asked with hidden input
  (or taken from TAURI_SIGNING_PRIVATE_KEY_PASSWORD if already set) and only lives in this process; both variables
  are restored when the script ends.

  -Rehearsal: the same pipeline on the isolated identity «NexSpace Release Test» with a TEST-ONLY key and a local
  endpoint, to check the scripts without the production key. Its artifacts go to artifacts/release-test.
#>
[CmdletBinding()]
param(
    [string]$KeyPath = (Join-Path $HOME '.nexspace-keys\nexspace-updater.key'),
    [ValidateSet('beta','stable')][string]$Channel = 'beta',
    [string]$Notes,
    [string]$Validation,
    [string]$DotNet,
    [string]$ToolchainRoot,
    [switch]$Rehearsal,
    [string]$RehearsalPublicKey,
    [string]$TestVersion,
    [string]$TestEndpoint
)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot/../..").Path
$conf = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'src-tauri/tauri.beta.conf.json') -Raw | ConvertFrom-Json
if (!$Notes) { $Notes = Join-Path $repo "docs/release/notes/$($conf.version).md" }
if (!(Test-Path -LiteralPath $Notes)) { throw "Faltan las notas de la versión: $Notes" }
$KeyPath = [IO.Path]::GetFullPath($KeyPath)
if (!(Test-Path -LiteralPath $KeyPath)) { throw "No se encuentra la clave privada en $KeyPath (ver New-UpdaterKey.ps1)." }
if ($KeyPath.StartsWith($repo, [StringComparison]::OrdinalIgnoreCase)) { throw 'La clave privada no puede estar dentro del repositorio.' }
if ($Rehearsal) {
    if (!$RehearsalPublicKey -or !$TestVersion -or !$TestEndpoint) { throw 'El ensayo requiere -RehearsalPublicKey (TEST-ONLY), -TestVersion y -TestEndpoint http://127.0.0.1:<puerto>.' }
    $pub = (Resolve-Path -LiteralPath $RehearsalPublicKey).Path
    $storage = Join-Path $repo 'artifacts/release-test/windows'
} else {
    $pub = Join-Path $PSScriptRoot 'src-tauri/updater/nexspace-updater.pub'
    if (!(Test-Path -LiteralPath $pub)) { throw 'Falta src-tauri/updater/nexspace-updater.pub (ver New-UpdaterKey.ps1).' }
    $storage = Join-Path $repo 'artifacts/beta/windows'
}

$saved = @{}
foreach ($name in 'TAURI_SIGNING_PRIVATE_KEY', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD') { $saved[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
try {
    $env:TAURI_SIGNING_PRIVATE_KEY = $KeyPath
    if ($null -eq $saved.TAURI_SIGNING_PRIVATE_KEY_PASSWORD) {
        $secure = Read-Host -AsSecureString 'Contraseña de la clave de actualización'
        $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        try { $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
        finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
    }

    $build = @{ Beta = $true; UpdaterPublicKey = $pub }
    if ($DotNet) { $build.DotNet = $DotNet }
    if ($ToolchainRoot) { $build.ToolchainRoot = $ToolchainRoot }
    if ($Rehearsal) { $build.ReleaseTest = $true; $build.TestVersion = $TestVersion; $build.TestEndpoint = $TestEndpoint }
    & (Join-Path $PSScriptRoot 'Build-Pilot.ps1') @build
    $buildId = (Get-Content -LiteralPath (Join-Path $storage 'build-status.json') -Raw | ConvertFrom-Json).id

    $assemble = @{ BuildId = $buildId; Channel = $Channel; Notes = $Notes }
    if ($Validation) { $assemble.Validation = $Validation }
    if ($Rehearsal) { $assemble.ReleaseTest = $true; $assemble.AssetBaseUrl = "$TestEndpoint/files" }
    $out = @(& (Join-Path $PSScriptRoot 'New-BetaRelease.ps1') @assemble)[-1]
} finally {
    foreach ($name in $saved.Keys) { [Environment]::SetEnvironmentVariable($name, $saved[$name], 'Process') }
}

$verify = @((Join-Path $PSScriptRoot 'bench/Verify-UpdateRelease.mjs'), $out, $pub, '--json', (Join-Path $out 'verification.json'))
if ($Rehearsal) { $verify += @('--expect-base', "$TestEndpoint/files/") }
& node @verify
if ($LASTEXITCODE) { throw "La verificación del paquete de actualización falló: $out" }
$installer = Get-ChildItem -LiteralPath $out -Filter '*-setup.exe' | Select-Object -First 1
$manifest = Get-Content -LiteralPath (Join-Path $out 'build-manifest.json') -Raw | ConvertFrom-Json
[ordered]@{
    release = $out
    version = $manifest.version
    commit = $manifest.commit
    tag = "v$($manifest.version) -> $($manifest.commit) ($($manifest.checks.tag))"
    installer = $installer.Name
    bytes = $installer.Length
    sha256 = (Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash
    publicKeySha256 = (Get-FileHash -LiteralPath $pub -Algorithm SHA256).Hash
    upload = @($installer.Name, "$($installer.Name).sig", 'SHA256SUMS.txt', 'latest.json')
} | ConvertTo-Json
