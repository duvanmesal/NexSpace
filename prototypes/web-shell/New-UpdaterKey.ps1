<#
.SYNOPSIS
  Release Ready 0.3.0: creates the DEFINITIVE updater signing key of NexSpace. Run once, by the owner, in an
  interactive PowerShell window.

.DESCRIPTION
  - Never overwrites: stops if the private key, its .pub or the repository's public key already exist
    (it never passes --force to the Tauri CLI).
  - The private key is written only outside the repository (default %USERPROFILE%\.nexspace-keys\), in a folder
    readable only by the current user. Its content is never printed or logged.
  - The password is asked by the Tauri CLI itself (hidden input), so it is not in the command line or history.
  - Copies ONLY the public key to prototypes/web-shell/src-tauri/updater/nexspace-updater.pub.
  - Prints the public key id and SHA-256 so the owner can check them later.

  -DisposableTest: creates a TEST-ONLY key without password (CLI --ci) and leaves the repository untouched.
  It is used to test this script; such a key must never sign a release (Build-Pilot rejects it).
#>
[CmdletBinding()]
param(
    [string]$KeyPath = (Join-Path $HOME '.nexspace-keys\nexspace-updater.key'),
    [switch]$DisposableTest
)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path "$PSScriptRoot/../..").Path
$repoPub = Join-Path $PSScriptRoot 'src-tauri\updater\nexspace-updater.pub'
$KeyPath = [IO.Path]::GetFullPath($KeyPath)

if ($KeyPath.StartsWith($repo, [StringComparison]::OrdinalIgnoreCase)) { throw 'La clave privada no puede guardarse dentro del repositorio.' }
if ($DisposableTest -and (Split-Path $KeyPath -Leaf) -notlike 'TEST-ONLY*') { throw 'Con -DisposableTest el archivo debe llamarse TEST-ONLY*.' }
if (!$DisposableTest -and (Split-Path $KeyPath -Leaf) -like 'TEST-ONLY*') { throw 'Una clave TEST-ONLY no es la clave de publicación.' }
foreach ($existing in @($KeyPath, "$KeyPath.pub") + $(if ($DisposableTest) { @() } else { @($repoPub) })) {
    if (Test-Path -LiteralPath $existing) {
        throw "Ya existe $existing. No se regenera ni se sobrescribe ninguna clave; si es la clave definitiva, consérvala."
    }
}

$dir = Split-Path $KeyPath -Parent
if (!(Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Path $dir | Out-Null
    # Only the current user can read the folder (no inherited permissions).
    & icacls $dir /inheritance:r /grant:r "$($env:USERDOMAIN)\$($env:USERNAME):(OI)(CI)F" | Out-Null
    if ($LASTEXITCODE) { throw 'No se pudieron restringir los permisos de la carpeta de la clave.' }
}

$cli = @('exec', '--yes', '--package=@tauri-apps/cli@2.12.0', '--', 'tauri', 'signer', 'generate', '-w', $KeyPath)
if ($DisposableTest) { $cli += '--ci' } else { Write-Host 'La CLI de Tauri pedirá la contraseña de la clave (dos veces). No se mostrará ni se guardará.' }
Push-Location $PSScriptRoot
# The CLI prints only the two file paths and usage notes (never the key). In the real run its output stays
# visible so its hidden password prompt is shown.
try { if ($DisposableTest) { & npm.cmd @cli | Out-Null } else { & npm.cmd @cli } } finally { Pop-Location }
if ($LASTEXITCODE -or !(Test-Path -LiteralPath $KeyPath) -or !(Test-Path -LiteralPath "$KeyPath.pub")) { throw 'La CLI de Tauri no generó el par de claves.' }

$pubText = (Get-Content -LiteralPath "$KeyPath.pub" -Raw).Trim()
$decoded = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($pubText))
$keyId = (($decoded -split "`n")[0] -replace '^untrusted comment: minisign public key:\s*', '').Trim()
if (!$DisposableTest) {
    New-Item -ItemType Directory -Force -Path (Split-Path $repoPub -Parent) | Out-Null
    Copy-Item -LiteralPath "$KeyPath.pub" -Destination $repoPub
}
[ordered]@{
    privateKey = $KeyPath
    publicKey = if ($DisposableTest) { "$KeyPath.pub" } else { $repoPub }
    keyId = $keyId
    publicKeySha256 = (Get-FileHash -LiteralPath "$KeyPath.pub" -Algorithm SHA256).Hash
} | ConvertTo-Json
if (!$DisposableTest) {
    Write-Host @"

Clave creada. Ahora:
  1. Copia de seguridad: guarda '$KeyPath' y su contraseña en tu gestor de contraseñas o en un medio cifrado fuera de este equipo.
     Si se pierden, las instalaciones de NexSpace no podrán recibir más actualizaciones.
  2. Confirma solo la clave pública:  git add prototypes/web-shell/src-tauri/updater/nexspace-updater.pub
"@
}
