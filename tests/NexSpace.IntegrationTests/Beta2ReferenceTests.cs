using System.Security.Cryptography;
using Microsoft.Data.Sqlite;
using NexSpace.Application;
using NexSpace.Domain;
using NexSpace.Infrastructure;
using NexSpace.Windows;

namespace NexSpace.IntegrationTests;

/// <summary>
/// 0.3.0-beta.2 · broken references, «Localizar» (retarget one reference) and «Importar a NexSpace» (managed copy).
/// Everything runs on isolated files under %TEMP%; the originals are checked byte for byte and by write time.
/// </summary>
public sealed class Beta2ReferenceTests : IDisposable
{
    readonly string root = Path.Combine(Path.GetTempPath(), "NexSpace-Beta2-" + Guid.NewGuid().ToString("N"));
    public Beta2ReferenceTests() => Directory.CreateDirectory(root);
    public void Dispose() { if (Directory.Exists(root)) Directory.Delete(root, recursive: true); }

    string File(string name, string text = "isolated test resource")
    {
        var path = Path.GetFullPath(Path.Combine(root, name));
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        System.IO.File.WriteAllText(path, text);
        return path;
    }
    static string Hash(string path) => Convert.ToHexString(SHA256.HashData(System.IO.File.ReadAllBytes(path)));

    static string Shortcut(string path, string target)
    {
        // WScript.Shell writes a standard Shell Link; only test files are involved.
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")!)!;
        dynamic link = shell.CreateShortcut(path);
        link.TargetPath = target;
        link.Save();
        return path;
    }

    [Fact]
    public void Retarget_changes_only_this_container_and_keeps_label_order_and_date()
    {
        var db = Path.Combine(root, "library.db");
        var repo = new SqliteContainerRepository(db);
        var service = new ContainerService(repo);
        var games = repo.Create(NexContainer.Create("Juegos"));
        var other = repo.Create(NexContainer.Create("Otros"));
        var moved = File("old/The Forest.url", "[InternetShortcut]\r\nURL=steam://rungameid/242760\r\n");
        var first = repo.AddReference(games.Id, ContainerItemKind.File, File("a.txt"), "A");
        var broken = repo.AddReference(games.Id, ContainerItemKind.File, moved, "The Forest.url");
        repo.AddReference(other.Id, ContainerItemKind.File, moved, "Compartido");
        var newPlace = File("new/The Forest.url", "[InternetShortcut]\r\nURL=steam://rungameid/242760\r\n");

        var result = service.RetargetReference(games.Id, broken.Id, ContainerItemKind.File, newPlace);

        Assert.True(result.Succeeded, result.Message);
        var items = repo.Get(games.Id)!.Items.OrderBy(i => i.SortOrder).ToArray();
        Assert.Equal(new[] { first.Id, result.Value!.Id }, items.Select(i => i.Id));
        Assert.Equal("The Forest.url", items[1].DisplayName);
        Assert.Equal(newPlace, items[1].Target);
        Assert.Equal(broken.AddedUtc, items[1].AddedUtc);
        // The other container keeps the old target: nothing changes automatically elsewhere.
        Assert.Equal(moved, Assert.Single(repo.Get(other.Id)!.Items).Target);
        // Pointing at a target already in the container is refused.
        Assert.Equal("duplicate-reference", service.RetargetReference(games.Id, result.Value.Id, ContainerItemKind.File, first.Target).Code);
        using var c = new SqliteConnection($"Data Source={db};Pooling=False");
        c.Open();
        using var v = c.CreateCommand();
        v.CommandText = "PRAGMA user_version";
        Assert.Equal(3L, (long)v.ExecuteScalar()!); // no schema change: no migration needed for beta.2
    }

    [Fact]
    public void Import_copies_a_shortcut_verifies_it_and_never_touches_the_original()
    {
        var target = File("Programs/Game/game.txt");
        var desktop = Path.Combine(root, "Desktop");
        Directory.CreateDirectory(desktop);
        var lnk = Shortcut(Path.Combine(desktop, "Roblox Studio.lnk"), target);
        var before = (Hash(lnk), System.IO.File.GetLastWriteTimeUtc(lnk));
        var store = new ManagedReferenceStore(Path.Combine(root, "data"));

        var copy = store.Import(lnk, ShortcutInspector.Inspect(lnk)!.Path);

        Assert.Equal(before, (Hash(lnk), System.IO.File.GetLastWriteTimeUtc(lnk)));
        Assert.True(store.IsManaged(copy.Path));
        Assert.Equal("Roblox Studio.lnk", Path.GetFileName(copy.Path));
        Assert.Equal(before.Item1, Hash(copy.Path));
        Assert.Equal(before.Item2, System.IO.File.GetLastWriteTimeUtc(copy.Path));
        Assert.Equal(lnk, store.Origin(copy.Path)!.OriginalPath);
        Assert.Equal(target, store.Origin(copy.Path)!.LinkTarget);

        // The user tidies the desktop (test file only): the imported copy still points at the program.
        System.IO.File.Delete(lnk);
        Assert.False(ShortcutInspector.Inspect(copy.Path)!.Broken);
        // If the program itself goes away, the copy is honestly reported as broken too.
        System.IO.File.Delete(target);
        Assert.True(ShortcutInspector.Inspect(copy.Path)!.Broken);
    }

    [Fact]
    public void Import_refuses_programs_folders_and_large_files_and_accepts_links_and_small_documents()
    {
        Assert.Null(ReferenceImportRules.Refusal(ContainerItemKind.Shortcut, @"C:\Users\x\Desktop\a.lnk", 900));
        Assert.Null(ReferenceImportRules.Refusal(ContainerItemKind.File, @"C:\Users\x\Desktop\The Forest.url", 120));
        Assert.Null(ReferenceImportRules.Refusal(ContainerItemKind.File, @"C:\Users\x\Desktop\notas.txt", 2048));
        Assert.Equal("import-program", ReferenceImportRules.Refusal(ContainerItemKind.Application, @"C:\Games\plutonium.exe", 5_000_000));
        Assert.Equal("import-program", ReferenceImportRules.Refusal(ContainerItemKind.File, @"C:\x\script.ps1", 10));
        Assert.Equal("import-folder", ReferenceImportRules.Refusal(ContainerItemKind.Folder, @"C:\Games", null));
        Assert.Equal("import-too-large", ReferenceImportRules.Refusal(ContainerItemKind.File, @"C:\x\video.mp4", ReferenceImportRules.MaxDocumentBytes + 1));
        Assert.Equal("import-network", ReferenceImportRules.Refusal(ContainerItemKind.File, @"\\server\share\a.txt", 10));
        Assert.Equal("missing", ReferenceImportRules.Refusal(ContainerItemKind.File, @"C:\x\gone.txt", null));
    }

    [Fact]
    public void Import_of_an_imported_copy_or_a_missing_file_fails_without_leaving_anything()
    {
        var store = new ManagedReferenceStore(Path.Combine(root, "data"));
        var copy = store.Import(File("doc.txt"));
        Assert.Throws<InvalidOperationException>(() => store.Import(copy.Path));
        Assert.Throws<FileNotFoundException>(() => store.Import(Path.Combine(root, "nope.txt")));
        Assert.Single(Directory.GetDirectories(store.Root));
        store.Discard(copy);
        Assert.Empty(Directory.GetDirectories(store.Root));
        Assert.True(System.IO.File.Exists(Path.Combine(root, "doc.txt"))); // the original is never part of a discard
    }

    [Fact]
    public void Shortcut_inspector_reads_without_resolving_and_only_flags_missing_local_targets()
    {
        var target = File("tool/app.txt");
        var lnk = Shortcut(Path.Combine(root, "App.lnk"), target);
        Assert.False(ShortcutInspector.Inspect(lnk)!.Broken);
        System.IO.File.Delete(target);
        var broken = ShortcutInspector.Inspect(lnk)!;
        Assert.True(broken.Broken);
        Assert.Equal(target, broken.Path);
        Assert.False(System.IO.File.Exists(target)); // inspection never recreates or repairs anything

        var steam = File("Game.url", "[InternetShortcut]\r\nURL=steam://rungameid/1\r\n");
        Assert.False(ShortcutInspector.Inspect(steam)!.Broken);
        var fileUrl = File("Doc.url", $"[InternetShortcut]\r\nURL={new Uri(Path.Combine(root, "gone.pdf")).AbsoluteUri}\r\n");
        Assert.True(ShortcutInspector.Inspect(fileUrl)!.Broken);
        Assert.Null(ShortcutInspector.Inspect(Path.Combine(root, "notes.txt")));
    }

    [Fact]
    public void Category_references_retarget_inside_the_workspace_document()
    {
        var db = Path.Combine(root, "library.db");
        var containers = new ContainerService(new SqliteContainerRepository(db));
        var workspace = new WorkspaceService(new SqliteWorkspaceRepository(db), containers, new JsonEventLog(Path.Combine(root, "logs")));
        var category = workspace.AddCategory("Atajos", null).Value!.Categories.Last();
        var old = File("x/a.lnk");
        var item = workspace.AddReference(category.Id, ContainerItemKind.Shortcut, old, "a.lnk").Value!.Categories.Single(c => c.Id == category.Id).Items.Single();
        var moved = File("y/a.lnk");

        var result = workspace.RetargetReference(category.Id, item.Id, ContainerItemKind.Shortcut, moved);

        Assert.True(result.Succeeded, result.Message);
        var updated = result.Value!.Categories.Single(c => c.Id == category.Id).Items.Single();
        Assert.Equal((item.Id, item.DisplayName, item.SortOrder, item.AddedUtc, moved), (updated.Id, updated.DisplayName, updated.SortOrder, updated.AddedUtc, updated.Target));
    }

    static (string Target, string Arguments, string Directory, string Icon) ReadShortcut(string path)
    {
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")!)!;
        dynamic link = shell.CreateShortcut(path);
        return ((string)link.TargetPath, (string)link.Arguments, (string)link.WorkingDirectory, (string)link.IconLocation);
    }

    [Fact]
    public void Adding_a_shortcut_imports_it_while_programs_documents_folders_and_network_paths_stay_references()
    {
        // Regression (beta.2): an app added from the desktop was a reference to the .lnk, so deleting the .lnk broke it.
        Assert.True(ReferenceImportRules.ImportOnAdd(false, @"C:\Users\x\Desktop\Juego.lnk"));
        Assert.True(ReferenceImportRules.ImportOnAdd(false, @"C:\Users\x\Desktop\Steam.url"));
        Assert.True(ReferenceImportRules.ImportOnAdd(false, @"C:\Users\x\Desktop\Web.website"));
        Assert.False(ReferenceImportRules.ImportOnAdd(true, @"C:\Users\x\Desktop\Carpeta.lnk"));
        Assert.False(ReferenceImportRules.ImportOnAdd(false, @"C:\Program Files\App\app.exe"));
        Assert.False(ReferenceImportRules.ImportOnAdd(false, @"C:\Users\x\Desktop\Notas.txt"));
        Assert.False(ReferenceImportRules.ImportOnAdd(false, @"\\server\share\Juego.lnk"));
        Assert.False(ReferenceImportRules.ImportOnAdd(false, "Juego.lnk"));
    }

    [Fact]
    public void A_managed_shortcut_keeps_target_arguments_directory_and_icon_and_works_after_the_desktop_copy_is_deleted()
    {
        var program = File("Programs/App/app.cmd", "@echo off");
        var icon = File("Programs/App/app.ico", "icon");
        var desktop = Path.Combine(root, "Desktop");
        Directory.CreateDirectory(desktop);
        var lnk = Path.Combine(desktop, "Mi App.lnk");
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")!)!;
        dynamic link = shell.CreateShortcut(lnk);
        link.TargetPath = program;
        link.Arguments = "--perfil demo";
        link.WorkingDirectory = Path.GetDirectoryName(program);
        link.IconLocation = icon + ",0";
        link.Save();
        var original = ReadShortcut(lnk);
        var store = new ManagedReferenceStore(Path.Combine(root, "data"));

        var copy = store.Import(lnk, ShortcutInspector.Inspect(lnk)!.Path);
        System.IO.File.Delete(lnk); // the test «desktop» is tidied

        Assert.Equal(original, ReadShortcut(copy.Path));
        Assert.Equal((program, "--perfil demo", Path.GetDirectoryName(program)!, icon + ",0"), ReadShortcut(copy.Path));
        Assert.False(ShortcutInspector.Inspect(copy.Path)!.Broken);
        // Only the shortcut was copied: nothing from the program folder.
        Assert.Equal(new[] { "Mi App.lnk", "origin.json" }, Directory.GetFiles(Path.GetDirectoryName(copy.Path)!).Select(Path.GetFileName).Order().ToArray());
        Assert.True(System.IO.File.Exists(program));
    }

    [Fact]
    public void Adding_the_same_shortcut_twice_is_a_duplicate_whether_it_was_imported_or_kept_as_a_reference()
    {
        var target = File("Programs/Game/game.txt");
        Directory.CreateDirectory(Path.Combine(root, "Desktop"));
        var lnk = Shortcut(Path.Combine(root, "Desktop", "Juego.lnk"), target);
        var other = Shortcut(Path.Combine(root, "Desktop", "Otro.lnk"), target);
        var store = new ManagedReferenceStore(Path.Combine(root, "data"));
        var copy = store.Import(lnk, target);

        Assert.True(store.HasCopyOf([copy.Path], lnk));
        Assert.True(store.HasCopyOf([lnk], lnk));
        Assert.True(store.HasCopyOf([lnk.ToUpperInvariant()], lnk));
        Assert.False(store.HasCopyOf([copy.Path], other));
        Assert.False(store.HasCopyOf([], lnk));
    }
}
