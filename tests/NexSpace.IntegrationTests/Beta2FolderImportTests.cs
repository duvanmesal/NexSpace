using System.Diagnostics;
using System.Security.Cryptography;
using NexSpace.Infrastructure;

namespace NexSpace.IntegrationTests;

/// <summary>
/// 0.3.0-beta.2 · «Importar carpeta a NexSpace». Every folder is a fictitious structure under %TEMP%; the managed data
/// root is another isolated temporary folder. The source is only deleted in the test that proves the copy survives it.
/// </summary>
public sealed class Beta2FolderImportTests : IDisposable
{
    readonly string root = Path.Combine(Path.GetTempPath(), "NexSpace-Beta2-folders-" + Guid.NewGuid().ToString("N"));
    readonly ManagedReferenceStore store;
    readonly List<string> junctions = [];
    public Beta2FolderImportTests()
    {
        Directory.CreateDirectory(root);
        store = new ManagedReferenceStore(Path.Combine(root, "data"));
    }
    public void Dispose()
    {
        // Junctions first, one by one (non-recursive delete removes only the link), then the rest.
        foreach (var junction in junctions) try { if (Directory.Exists(junction)) Directory.Delete(junction); } catch (IOException) { }
        if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
    }

    string Write(string relative, string text)
    {
        var path = Path.Combine(root, relative);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, text);
        return path;
    }
    static string Hash(string path) => Convert.ToHexString(SHA256.HashData(File.ReadAllBytes(path)));

    string Sample()
    {
        Write(@"Proyecto\leeme.txt", "raíz");
        Write(@"Proyecto\Documentos\informe.md", "# Informe");
        Write(@"Proyecto\Documentos\Año 2026\notas ñandú 漢字.txt", "unicode");
        Write(@"Proyecto\Imágenes\vacía\.keep", "");
        Write(@"Proyecto\Herramientas\instalar.exe", "MZ not a real program");
        Write(@"Proyecto\Herramientas\script.ps1", "Write-Host test");
        // Long path: > 260 characters below the source folder.
        var deep = string.Join('\\', Enumerable.Range(0, 8).Select(i => $"subcarpeta-larga-{i:00}-xxxxxxxxxxxxxxxxxxxxxxxx"));
        Write($@"Proyecto\{deep}\profundo.txt", "long path");
        return Path.Combine(root, "Proyecto");
    }

    [Fact]
    public void Copies_files_and_subfolders_verified_skips_programs_and_survives_deleting_the_source()
    {
        var source = Sample();
        var plan = ManagedFolderImport.Plan(store, source);
        Assert.Null(plan.Refusal);
        Assert.Equal(5, plan.Files.Count); // leeme, informe, notas, .keep, profundo
        Assert.Contains(plan.Skipped, s => s.RelativePath.EndsWith("instalar.exe") && s.Reason == "program");
        Assert.Contains(plan.Skipped, s => s.RelativePath.EndsWith("script.ps1") && s.Reason == "program");
        Assert.Contains(plan.Files, f => f.Relative.Length > 260 - 40);
        var hashes = plan.Files.ToDictionary(f => f.Relative, f => Hash(Path.Combine(source, f.Relative)));

        var copy = ManagedFolderImport.Copy(store, plan, new FolderImportProgress(), CancellationToken.None);

        Assert.True(store.IsManaged(copy.Path));
        Assert.True(Directory.Exists(copy.Path));
        Assert.Equal(Path.GetFullPath(source), copy.OriginalPath);
        Assert.Empty(Directory.EnumerateDirectories(store.Root, "*.partial"));
        Assert.False(File.Exists(Path.Combine(copy.Path, @"Herramientas\instalar.exe")));
        Assert.True(Directory.Exists(Path.Combine(copy.Path, @"Imágenes\vacía")));
        // The original is untouched by the import.
        foreach (var (relative, hash) in hashes) Assert.Equal(hash, Hash(Path.Combine(source, relative)));

        Directory.Delete(source, recursive: true);

        foreach (var (relative, hash) in hashes) Assert.Equal(hash, Hash(Path.Combine(copy.Path, relative)));
        Assert.Equal(copy.Path, store.Origin(Path.Combine(copy.Path))?.Path);
    }

    [Fact]
    public void Junctions_are_not_followed_and_nothing_outside_the_folder_is_copied()
    {
        var source = Sample();
        Write(@"Fuera\secreto.txt", "outside");
        var junction = Path.Combine(source, "enlace-afuera");
        var mk = Process.Start(new ProcessStartInfo("cmd.exe", $"/c mklink /J \"{junction}\" \"{Path.Combine(root, "Fuera")}\"") { CreateNoWindow = true, UseShellExecute = false })!;
        mk.WaitForExit();
        junctions.Add(junction);
        Assert.True(Directory.Exists(junction));
        // A junction pointing back at the folder itself would be a cycle.
        var loop = Path.Combine(source, "Documentos", "ciclo");
        Process.Start(new ProcessStartInfo("cmd.exe", $"/c mklink /J \"{loop}\" \"{source}\"") { CreateNoWindow = true, UseShellExecute = false })!.WaitForExit();
        junctions.Add(loop);

        var plan = ManagedFolderImport.Plan(store, source);
        Assert.Null(plan.Refusal);
        Assert.Contains(plan.Skipped, s => s.RelativePath == "enlace-afuera" && s.Reason == "link");
        Assert.Contains(plan.Skipped, s => s.RelativePath.EndsWith("ciclo") && s.Reason == "link");
        Assert.DoesNotContain(plan.Files, f => f.Relative.Contains("secreto"));
        var copy = ManagedFolderImport.Copy(store, plan, new FolderImportProgress(), CancellationToken.None);
        Assert.False(Directory.Exists(Path.Combine(copy.Path, "enlace-afuera")));
        Assert.Empty(Directory.EnumerateFiles(copy.Path, "secreto.txt", SearchOption.AllDirectories));
    }

    [Fact]
    public void Program_installations_system_folders_and_the_managed_folder_are_refused()
    {
        Write(@"App\bin\core.dll", "not a real dll");
        Write(@"App\app.exe", "MZ");
        Assert.Equal("import-program-folder", ManagedFolderImport.Plan(store, Path.Combine(root, "App")).Refusal);
        Assert.Equal("import-program-folder", ManagedFolderImport.Plan(store, Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles)).Refusal);
        Assert.Equal("import-system-folder", ManagedFolderImport.Plan(store, Path.GetPathRoot(root)!).Refusal);
        Assert.Equal("missing", ManagedFolderImport.Plan(store, Path.Combine(root, "no-existe")).Refusal);
        var copy = ManagedFolderImport.Copy(store, ManagedFolderImport.Plan(store, Sample()), new FolderImportProgress(), CancellationToken.None);
        Assert.Equal("already-imported", ManagedFolderImport.Plan(store, copy.Path).Refusal);
        // Copying a folder that contains NexSpace's own data would copy the copy.
        Assert.Equal("import-system-folder", ManagedFolderImport.Plan(store, root).Refusal);
    }

    [Fact]
    public void A_file_in_use_or_a_cancellation_leaves_no_partial_copy()
    {
        var source = Sample();
        var plan = ManagedFolderImport.Plan(store, source);
        using (new FileStream(Path.Combine(source, @"Documentos\informe.md"), FileMode.Open, FileAccess.ReadWrite, FileShare.None))
        {
            var e = Assert.Throws<FolderImportException>(() => ManagedFolderImport.Copy(store, plan, new FolderImportProgress(), CancellationToken.None));
            Assert.Equal("import-file-busy", e.Code);
            Assert.EndsWith("informe.md", e.File);
        }
        Assert.Empty(Directory.EnumerateDirectories(store.Root));

        using var cancel = new CancellationTokenSource();
        cancel.Cancel();
        Assert.ThrowsAny<OperationCanceledException>(() => ManagedFolderImport.Copy(store, plan, new FolderImportProgress(), cancel.Token));
        Assert.Empty(Directory.EnumerateDirectories(store.Root));

        // A file deleted between the plan and the copy is reported, not silently skipped.
        File.Delete(Path.Combine(source, "leeme.txt"));
        Assert.Equal("import-source-changed", Assert.Throws<FolderImportException>(() => ManagedFolderImport.Copy(store, plan, new FolderImportProgress(), CancellationToken.None)).Code);
        Assert.Empty(Directory.EnumerateDirectories(store.Root));
    }

    [Fact]
    public void Two_imports_of_folders_with_the_same_name_do_not_collide()
    {
        Write(@"A\Fotos\uno.txt", "a");
        Write(@"B\Fotos\uno.txt", "b");
        var a = ManagedFolderImport.Copy(store, ManagedFolderImport.Plan(store, Path.Combine(root, @"A\Fotos")), new FolderImportProgress(), CancellationToken.None);
        var b = ManagedFolderImport.Copy(store, ManagedFolderImport.Plan(store, Path.Combine(root, @"B\Fotos")), new FolderImportProgress(), CancellationToken.None);
        Assert.NotEqual(a.Path, b.Path);
        Assert.Equal("a", File.ReadAllText(Path.Combine(a.Path, "uno.txt")));
        Assert.Equal("b", File.ReadAllText(Path.Combine(b.Path, "uno.txt")));
    }
}
