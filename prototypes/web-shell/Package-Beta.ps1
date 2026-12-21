function New-WindowsBetaPackage($npm, $dotnet, $target, $release, $out, $metadata, $overlay) {
    $config = Join-Path $PSScriptRoot 'src-tauri/tauri.beta.conf.json'
    $application = Get-Content -LiteralPath $config -Raw | ConvertFrom-Json
    $cli = @('exec','--yes','--package=@tauri-apps/cli@2.12.0','--','tauri')
    # --no-sign skips Authenticode only (no certificate: NotSigned). Updater signing uses TAURI_SIGNING_PRIVATE_KEY.
    $options = @('--config',$config,'--target',$target,'--features','windows-beta','--ci','--no-sign')
    if ($overlay) {
        $options += @('--config',$overlay)
        $extra = Get-Content -LiteralPath $overlay -Raw | ConvertFrom-Json
        foreach ($key in 'productName','version','identifier','mainBinaryName') {
            if ($extra.$key) { $application.$key = $extra.$key }
        }
    }
    Invoke-PilotTool $npm ($cli + @('build','--no-bundle') + $options + @('--','--locked'))

    $payload = Join-Path $out 'payload'
    $core = Join-Path $payload 'core'
    Invoke-PilotTool $dotnet @('publish','core/NexSpace.CorePilot.csproj','-c','Release','-r','win-x64','--self-contained','true','-o',$core)
    # GNU builds load WebView2 through WebView2Loader.dll beside the executable; MSVC builds link the loader
    # statically (webview2-com-sys), so they neither produce nor ship the DLL.
    $binaries = @("$release/$($application.mainBinaryName).exe")
    if ($target.EndsWith('-gnu')) { $binaries += "$release/WebView2Loader.dll" }
    Copy-Item -LiteralPath $binaries -Destination $payload

    # Tauri's Windows bundler includes WebView2Loader.dll independently (GNU targets only).
    $resources = @{}
    foreach ($file in Get-ChildItem -LiteralPath $core -Recurse -File) {
        $relative = $file.FullName.Substring($payload.Length + 1).Replace('\','/')
        $resources[$file.FullName] = $relative
    }
    $map = Join-Path $out 'bundle-resources.json'
    Write-PilotJson $map @{bundle=@{resources=$resources}}
    # In CLI 2.12 --no-sign also skips the updater signature. No Authenticode certificate or signCommand is configured,
    # so signed builds bundle without it: only the minisign updater signature is produced (installer stays NotSigned).
    $bundleOptions = if ($overlay) { @($options | Where-Object { $_ -ne '--no-sign' }) } else { $options }
    Invoke-PilotTool $npm ($cli + @('bundle','--bundles','nsis','--no-binary-patching') + $bundleOptions + @('--config',$map))

    $name = "$($application.productName)_$($application.version)_x64-setup.exe"
    Copy-Item -LiteralPath "$release/bundle/nsis/$name" -Destination $out
    if ($overlay) {
        # Updater signature (minisign). Its trusted comment carries the signed version (requireSignedVersion).
        $sig = "$release/bundle/nsis/$name.sig"
        if (!(Test-Path -LiteralPath $sig)) { throw 'El paquete de actualización no se firmó.' }
        Copy-Item -LiteralPath $sig -Destination $out
        $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String((Get-Content -LiteralPath $sig -Raw).Trim()))
        $metadata.updater.signature = @{file="$name.sig"; trustedComment=(($text -split "`n") | Where-Object { $_ -like 'trusted comment:*' } | Select-Object -First 1).Trim()}
    }
    Copy-Item -LiteralPath "$release/nsis/x64/installer.nsi" -Destination "$out/installer.nsi"
    $files = [ordered]@{}
    foreach ($file in Get-ChildItem -LiteralPath $payload -Recurse -File) {
        $relative = $file.FullName.Substring($out.Length + 1).Replace('\','/')
        $files[$relative] = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash
    }
    $installer = Join-Path $out $name
    $metadata.version = $application.version
    $metadata.productName = $application.productName
    $metadata.identifier = $application.identifier
    $metadata.installMode = $application.bundle.windows.nsis.installMode
    $metadata.installer = @{
        file=$name; bytes=(Get-Item -LiteralPath $installer).Length
        sha256=(Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash
        signature=(Get-AuthenticodeSignature -LiteralPath $installer).Status.ToString()
    }
    $metadata.files = $files
    $metadata.builtUtc = [DateTime]::UtcNow.ToString('o')
    $metadata.versions.tauriCli = '2.12.0'
    Write-PilotJson "$out/package.json" $metadata
}
