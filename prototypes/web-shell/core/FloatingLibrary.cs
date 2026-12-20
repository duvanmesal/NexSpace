using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using Microsoft.Data.Sqlite;
using NexSpace.Application;
using NexSpace.Domain;
using NexSpace.Infrastructure;
using NexSpace.Windows;

internal sealed class FloatingLibrary
{
    readonly string database;
    readonly ContainerService containers;
    readonly WorkspaceService workspace;
    readonly ProfileService profiles;
    readonly ReorganizationService reorganization;
    readonly LibrarySearchService librarySearch;
    readonly WindowsContainerItemPlatformService shell = new();
    readonly ShellIcons icons = new();
    readonly ManagedReferenceStore imported;
    /// <summary>0.3.0-beta.2 · Folder copy running in the background (one at a time; polled by the panel).</summary>
    sealed class FolderJob(string id, FolderImportPlan plan, Guid? group, Guid target, Guid item)
    {
        public string Id { get; } = id;
        public FolderImportPlan Plan { get; } = plan;
        public Guid? Group { get; } = group;
        public Guid Target { get; } = target;
        public Guid Item { get; } = item;
        public FolderImportProgress Progress { get; } = new();
        public CancellationTokenSource Cancel { get; } = new();
        public Task<ImportedCopy>? Work { get; set; }
        public object? Final { get; set; }
    }
    FolderJob? folderJob;
    readonly SystemSearch systemSearch = new();
    readonly Dictionary<string, (string Stamp, string? Value)> friendly = new(StringComparer.OrdinalIgnoreCase);
    readonly Dictionary<string, (string Stamp, ShortcutTarget? Link)> links = new(StringComparer.OrdinalIgnoreCase);
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow };

    FloatingLibrary(string db, string? logDirectory = null)
    {
        database = db;
        imported = new(Path.GetDirectoryName(Path.GetFullPath(db))!);
        ManagedFolderImport.CleanStaging(imported);
        containers = new(new SqliteContainerRepository(db));
        Environment.SetEnvironmentVariable("NEXSPACE_DATA_DIR", Path.GetDirectoryName(db));
        workspace = new(new SqliteWorkspaceRepository(db), containers, new JsonEventLog(logDirectory));
        profiles = new(new SqliteProfileRepository(db));
        reorganization = new(containers, workspace);
        librarySearch = new(containers, workspace);
    }

    public static void Start(string[] args, string root)
    {
        var isolated = Environment.GetEnvironmentVariable("NEXSPACE_FLOATING_TEST_DIR");
        if (!string.IsNullOrEmpty(isolated))
        {
            root = Path.GetFullPath(isolated);
            if (!root.StartsWith(Path.Combine(Path.GetTempPath(), "NexSpace-Phase4-"), StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException("El ensayo requiere un directorio temporal aislado.");
        }
        Directory.CreateDirectory(root);
        var db = Path.Combine(root, "floating.db");
        if (args[0] == "--prepare-floating")
        {
            if (File.Exists(db)) return;
            string pending = db + ".preparing-" + Guid.NewGuid().ToString("N");
            if (args.Length == 2)
            {
                using var src = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = args[1], Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString());
                using var dst = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = pending, Pooling = false }.ToString());
                src.Open(); dst.Open(); src.BackupDatabase(dst);
            }
            var library = new FloatingLibrary(pending);
            _ = library.profiles.Load();
            if (args.Length == 1) library.Seed(root);
            File.Move(pending, db);
            return;
        }
        if (!File.Exists(db)) throw new IOException("Prepara primero la biblioteca de demostración.");
        int apartment = CoInitializeEx(0, 2);
        try { new FloatingLibrary(db).Serve(); }
        finally { if (apartment >= 0) CoUninitialize(); }
    }

    public static void StartBeta(string root, string? version = null)
    {
        root = Path.GetFullPath(root);
        var db = Path.Combine(root, "floating.db");
        var backups = Path.Combine(root, "backups");
        var logs = Path.Combine(root, "logs");
        Directory.CreateDirectory(root);
        Directory.CreateDirectory(backups);
        // A different version opens this library for the first time: consistent backup before any migration.
        Action versionSeen = () => { };
        if (version is not null) BetaBackup.BeforeVersionChange(root, version, out versionSeen);
        if (!File.Exists(db))
        {
            var pending = db + ".new-" + Guid.NewGuid().ToString("N");
            var fresh = new FloatingLibrary(pending, logs);
            _ = fresh.profiles.Load();
            fresh.Seed(root, demoReferences: false);
            File.Move(pending, db);
        }
        // Open through the repository before any profile query so migrations use the beta backup directory.
        if (CheckBetaDatabase(db) != 3)
        {
            _ = new SqliteContainerRepository(db, backups).GetAll();
            if (CheckBetaDatabase(db) != 3)
                throw new InvalidDataException("Unexpected schema after migration.");
        }
        versionSeen();
        int apartment = CoInitializeEx(0, 2);
        try { new FloatingLibrary(db, logs).Serve(); }
        finally { if (apartment >= 0) CoUninitialize(); }
    }

    static long CheckBetaDatabase(string db)
    {
        using var existing = new SqliteConnection(new SqliteConnectionStringBuilder
            { DataSource = db, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString());
        existing.Open();
        using var check = existing.CreateCommand();
        check.CommandText = "PRAGMA quick_check(1)";
        if (!Equals(check.ExecuteScalar(), "ok"))
            throw new InvalidDataException("SQLite integrity check failed.");
        check.CommandText = "PRAGMA user_version";
        return (long)check.ExecuteScalar()!;
    }

    void Seed(string root, bool demoReferences = true)
    {
        var sources = demoReferences ? Directory.CreateDirectory(Path.Combine(root, "recursos")).FullName : root;
        var open = new List<Guid>();
        foreach (var (name, place, names, glyph) in new[]{
            ("Archivos",new ContainerPlacement("primary",24,24,ContainerGeometry.StandardWidth,ContainerGeometry.StandardHeight),new[]{"Proyectos","Brief.txt","Notas.txt"},"\uE8B7"),
            ("Juegos",new ContainerPlacement("primary",24,328,ContainerGeometry.StandardWidth,ContainerGeometry.StandardHeight),new[]{"Partidas","Guías","Controles.txt"},"\uE7FC"),
            ("Aplicaciones",new ContainerPlacement("primary",1200,24,ContainerGeometry.StandardWidth,ContainerGeometry.StandardHeight),new[]{"Herramientas","Manuales","Inventario.txt"},"\uE71D")})
        {
            var group = Value(containers.Create(name, place));
            open.Add(group.Id);
            foreach (var label in demoReferences ? names : Array.Empty<string>())
            {
                string path = Path.Combine(sources, label);
                if (Path.HasExtension(label)) { if (!File.Exists(path)) File.WriteAllText(path, "Recurso aislado de NexSpace."); }
                else Directory.CreateDirectory(path);
                Value(containers.AddReference(group.Id, Directory.Exists(path) ? ContainerItemKind.Folder : ContainerItemKind.File, path, label));
            }
            var category = Value(workspace.AddCategory(name, group.Id)).Categories.Last();
            Value(workspace.EditCategory(category.Id, name, glyph, group.Id));
        }
        // Only a library created from nothing is greeted: an existing one, updated or not, has no mark. The manager window
        // removes it when the welcome is completed or skipped (src/engine/look.ts).
        Value(workspace.Change(w => w with
        {
            Session = w.Session with { OpenContainers = open },
            Ui = w.Ui with { Look = """{"welcome":"pending"}""" },
        }));
    }

    object Row(ContainerItemReference i, int index, int? iconPixels, Dictionary<string, string?> art)
    {
        var status = shell.Inspect(i);
        var (key, png) = status.Exists ? icons.Get(i, Math.Clamp(iconPixels ?? 48, 48, 96)) : ("", null);
        if (png is not null) art.TryAdd(key, png);
        var code = status.Code;
        // 0.3.0-beta.2: a shortcut that is still there but whose destination is gone is reported as such.
        if (status.Exists && LinkBroken(i.Target)) code = "target-missing";
        var local = i.Kind != ContainerItemKind.SystemResource && !i.Target.StartsWith(@"\\", StringComparison.Ordinal);
        return new
        {
            i.Id, name = i.DisplayName, status = code, kind = i.Kind.ToString(), key, index,
            category = ItemCatalog.Label(ItemCatalog.Classify(i)),
            // Presentation only (the UI hides .lnk/.url and may show a program's own name); the stored name is `name`.
            file = local ? Path.GetFileName(Path.TrimEndingDirectorySeparator(i.Target)) : null,
            friendly = status.Exists && local && Path.GetExtension(i.Target).Equals(".exe", StringComparison.OrdinalIgnoreCase) ? Friendly(i.Target) : null,
            origin = imported.IsManaged(i.Target) ? "imported" : "reference",
        };
    }

    static string Stamp(string path)
    {
        try { var f = new FileInfo(path); return f.Exists ? $"{f.Length:x}-{f.LastWriteTimeUtc.Ticks:x}" : "-"; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException) { return "?"; }
    }

    string? Friendly(string exe)
    {
        var stamp = Stamp(exe);
        if (friendly.TryGetValue(exe, out var hit) && hit.Stamp == stamp) return hit.Value;
        string? value = null;
        try
        {
            // Reads the version resource only; the program is never started.
            var info = System.Diagnostics.FileVersionInfo.GetVersionInfo(exe);
            value = ReferenceNames.Friendly(info.FileDescription, exe) ?? ReferenceNames.Friendly(info.ProductName, exe);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException) { }
        if (friendly.Count > 512) friendly.Clear();
        friendly[exe] = (stamp, value);
        return value;
    }

    bool LinkBroken(string target)
    {
        if (!ReferenceImportRules.IsShortcut(target)) return false;
        var stamp = Stamp(target);
        // The cache keeps what the shortcut says (it only changes with the shortcut file); whether its destination
        // still exists is checked every time, so uninstalling a program is noticed without touching the shortcut.
        ShortcutTarget? link;
        if (links.TryGetValue(target, out var hit) && hit.Stamp == stamp) link = hit.Link;
        else
        {
            link = ShortcutInspector.Inspect(target);
            if (links.Count > 512) links.Clear();
            links[target] = (stamp, link);
        }
        return link is { Local: true, Path: { } path } && !File.Exists(path) && !Directory.Exists(path);
    }

    static string Live(ContainerItemReference reference) =>
        reference.Kind == ContainerItemKind.Folder && Directory.Exists(reference.Target) ? reference.Target : throw new Fault("live-missing");

    /// <summary>«Importar a NexSpace»: copy a small resource into the managed folder and point this reference at the copy.</summary>
    void Import(ContainerItemReference reference, NexContainer? group, Guid target)
    {
        if (imported.IsManaged(reference.Target)) throw new Fault("already-imported");
        long? bytes = File.Exists(reference.Target) ? new FileInfo(reference.Target).Length : null;
        if (ReferenceImportRules.Refusal(reference.Kind, reference.Target, bytes) is { } refusal) throw new Fault(refusal);
        if (bytes is null) throw new Fault("missing");
        ShortcutTarget? link = ReferenceImportRules.IsShortcut(reference.Target) ? ShortcutInspector.Inspect(reference.Target) : null;
        // A copy of a shortcut whose destination is gone would be just as broken: say so instead of importing.
        if (link?.Broken == true) throw new Fault("target-missing");
        ImportedCopy copy;
        try { copy = imported.Import(reference.Target, link?.Path); }
        catch (IOException) { throw new Fault("import-failed"); }
        catch (UnauthorizedAccessException) { throw new Fault("access-denied"); }
        try { Retarget(group, target, reference.Id, reference.Kind, copy.Path); }
        catch { imported.Discard(copy); throw; }
    }

    /// <summary>
    /// Progress of the folder copy, or its outcome. The finished, verified copy is applied here (on the request
    /// thread): the reference then points at NexSpace's copy. A failure, a cancellation or a reference that changed in
    /// the meantime leaves the reference as it was and removes the copy.
    /// </summary>
    object FolderStatus(string op, string? id)
    {
        var job = folderJob is { } j && j.Id == id ? j : throw new Fault("unknown-job");
        if (job.Final is { } final) return final;
        if (op == "folderCancel") job.Cancel.Cancel();
        var work = job.Work!;
        if (!work.IsCompleted)
        {
            // Wait for the copy to notice the cancellation (it checks between buffers); Wait() would throw for it.
            if (op == "folderCancel") ((IAsyncResult)work).AsyncWaitHandle.WaitOne(TimeSpan.FromSeconds(3));
            if (!work.IsCompleted)
                return new { state = "copying", copied = job.Progress.Files, total = job.Plan.Files.Count, bytes = job.Progress.Bytes, totalBytes = job.Plan.Bytes };
        }
        if (work.IsCanceled || work.Exception?.InnerException is OperationCanceledException)
            job.Final = new { state = "cancelled" };
        else if (work.Exception?.InnerException is FolderImportException f)
            job.Final = new { state = "failed", code = f.Code, file = f.File };
        else if (work.IsFaulted)
            job.Final = new { state = "failed", code = "import-failed", file = (string?)null };
        else
        {
            var copy = work.Result;
            try
            {
                var group = job.Group is Guid g ? containers.Get(g) : null;
                var owner = group?.Items ?? workspace.Resolve(workspace.Load().Categories.FirstOrDefault(c => c.Id == job.Target) ?? throw new Fault("unknown-reference"));
                var current = owner.FirstOrDefault(i => i.Id == job.Item);
                // The reference was removed or relinked while copying: keep it as it is and drop the copy.
                if (current is null || !string.Equals(current.Target, job.Plan.Source, StringComparison.OrdinalIgnoreCase)) throw new Fault("unknown-reference");
                Retarget(group, job.Target, job.Item, ContainerItemKind.Folder, copy.Path);
                job.Final = new { state = "done", files = job.Plan.Files.Count, folders = job.Plan.Folders.Count, bytes = copy.Bytes, skipped = job.Plan.Skipped.Count, path = copy.Path };
            }
            catch (Exception e)
            {
                imported.Discard(copy);
                job.Final = new { state = "failed", code = e is Fault fault ? fault.Message : "import-failed", file = (string?)null };
            }
        }
        return job.Final;
    }

    void Retarget(NexContainer? group, Guid target, Guid item, ContainerItemKind kind, string path)
    {
        if (group != null) Value(containers.RetargetReference(group.Id, item, kind, path));
        else Value(workspace.RetargetReference(target, item, kind, path));
    }

    static OrderOwner? Owner(DockCategory? category, NexContainer? group) =>
        category is null ? group is null ? null : new OrderOwner(group.Id, false)
        : category.ContainerId is Guid link ? new OrderOwner(link, false)
        : new OrderOwner(category.Id, true);

    static T Value<T>(ServiceResult<T> r) => r.Succeeded ? r.Value! : throw new Fault(r.Code);
    void Serve()
    {
        var session = Environment.GetEnvironmentVariable("NEXSPACE_PILOT_SESSION_ID");
        while (Console.ReadLine() is { } line)
        {
            long id = 0; object? data = null; string? error = null;
            Command? request = null;
            try
            {
                if (line.Length > 32768) throw new Fault("message-too-large");
                request = JsonSerializer.Deserialize<Command>(line, Json) ?? throw new Fault("invalid-message");
                id = request.Id;
                if (request.V != 2 || id < 1) throw new Fault("invalid-envelope");
                data = Execute(request);
            }
            catch (Fault ex) { error = ex.Message; }
            catch (JsonException) { error = "invalid-json"; }
            catch (ArgumentException) { error = "invalid-argument"; }
            catch (Exception) { error = "storage-or-platform-error"; }
            if (error != null) Console.Error.WriteLine($"{DateTimeOffset.UtcNow:O} {id} {error}");
            if (session is not null && request is { Op: "add" })
            {
                var source = request.Source is "picker" or "ole-drop" ? request.Source : "test-ipc";
                Console.Error.WriteLine(JsonSerializer.Serialize(new
                {
                    session, id, source, request.Profile, request.Target, ok = error is null, error
                }, Json));
            }
            Console.WriteLine(JsonSerializer.Serialize(new { v = 2, id, data, error }, Json));
        }
    }

    object Manifest(ProfileState ps)
    {
        var w = workspace.Load();
        return new
        {
            profile = ps.ActiveId,
            ps.Profiles,
            vertical = w.Dock.Orientation == DockOrientation.Vertical || (w.Dock.Orientation == DockOrientation.Automatic && w.Dock.Edge is DockEdge.Left or DockEdge.Right),
            groups = containers.GetAll().Select(c => new { c.Id, c.Name, c.Placement, c.IsCollapsed, c.IsPositionLocked, shown = w.Session.OpenContainers.Contains(c.Id) && !hiddenAtStartup.Contains(c.Id) }),
            categories = w.Categories.Select(c => new { c.Id, c.Name, c.Glyph, c.ContainerId }),
            dockMonitor = w.Dock.MonitorKey,
            ui = w.Ui,
            dock = new { size = w.Dock.ItemSize, spacing = w.Dock.Spacing },
            w.Session.RestoreContainers
        };
    }

    readonly HashSet<Guid> hiddenAtStartup = [];
    void RestoreSession(bool starting)
    {
        var state = profiles.Load();
        if (starting && !state.RestoreLast && state.ActiveId != state.DefaultId) profiles.Switch(state.DefaultId);
        hiddenAtStartup.Clear();
        var session = workspace.Load().Session;
        if (!session.RestoreContainers) hiddenAtStartup.UnionWith(session.OpenContainers);
    }

    object Execute(Command r)
    {
        var ps = profiles.Load();
        if (r.Op == "startup") { RestoreSession(true); return true; }
        if (r.Op == "manifest") return Manifest(ps);
        if (r.Op == "diagnostics") return new
        {
            database,
            profile = ps.ActiveId,
            profileName = ps.Profiles.FirstOrDefault(p => p.Id == ps.ActiveId)?.Name,
            corePid = Environment.ProcessId,
            session = Environment.GetEnvironmentVariable("NEXSPACE_PILOT_SESSION_ID")
        };
        // 0.3.0-beta.2 · Search outside NexSpace (Start apps, Windows Search index) does not read any profile.
        if (r.Op == "findSystem") return systemSearch.Find(r.Query);
        if (r.Op == "findIcons") return systemSearch.Icons(r.Query);
        if (r.Op == "openFound")
        {
            try { systemSearch.Open(r.Name, r.Mode); return new { opened = true }; }
            catch (InvalidOperationException e) { throw new Fault(e.Message); }
            catch (Exception e) when (e is System.ComponentModel.Win32Exception or IOException) { throw new Fault("open-failed"); }
        }
        if (r.Profile != ps.ActiveId) throw new Fault("stale-profile");
        var target = r.Target.GetValueOrDefault();
        var item = r.Item.GetValueOrDefault();
        string Name() => r.Name ?? throw new Fault("invalid-name");
        NexContainer Group() => containers.Get(target) ?? throw new Fault("not-found");
        DockCategory Category() => workspace.Load().Categories.FirstOrDefault(c => c.Id == target) ?? throw new Fault("not-found");
        void Visible(Guid id, bool visible) => Value(workspace.Change(w => w with
        {
            Session = w.Session with
            {
                OpenContainers = (visible ? w.Session.OpenContainers.Append(id).Distinct() : w.Session.OpenContainers.Where(i => i != id)).ToArray()
            }
        }));
        switch (r.Op)
        {
            case "createGroup": var added = Value(containers.Create(Name())); Visible(added.Id, true); return added.Id;
            case "renameGroup": Value(containers.Rename(target, Name())); break;
            case "deleteGroup":
                _ = Group();
                Value(workspace.Change(w => w with
                {
                    Session = w.Session with { OpenContainers = w.Session.OpenContainers.Where(id => id != target).ToArray() },
                    Categories = w.Categories.Select(c => c.ContainerId == target ? c with { ContainerId = null } : c).ToArray()
                }));
                Value(containers.Delete(target)); break;
            case "show": _ = Group(); Visible(target, r.Flag ?? true); hiddenAtStartup.Remove(target); break;
            case "lock": Value(containers.UpdatePresentation(target, positionLocked: r.Flag)); break;
            case "collapse": Value(containers.UpdatePresentation(target, collapsed: r.Flag)); break;
            case "listView": Value(containers.UpdatePresentation(target, viewMode: r.Flag == true ? ContainerViewMode.List : ContainerViewMode.Grid)); break;
            // Rows of one adaptive container before it uses pages. Kept in the appearance document (as the window sizing
            // is), so no change to the database; only this value is touched, on the document as it is saved now.
            case "rows":
                _ = Group();
                var rowLimit = r.Index is >= 2 and <= 8 ? r.Index.Value : throw new Fault("invalid-index");
                Value(workspace.Change(w =>
                {
                    var document = string.IsNullOrWhiteSpace(w.Ui.Look) ? new JsonObject() : JsonNode.Parse(w.Ui.Look) as JsonObject ?? new JsonObject();
                    if (document["rows"] is not JsonObject perGroup) document["rows"] = perGroup = new JsonObject();
                    perGroup[target.ToString()] = rowLimit;
                    return w with { Ui = w.Ui with { Look = document.ToJsonString() } };
                }));
                break;
            case "placement": Value(containers.SavePlacement(target, r.Placement ?? throw new Fault("invalid-placement"), recoverPosition: r.Flag == true)); break;
            case "createCategory": Value(workspace.AddCategory(Name(), r.Link)); break;
            case "editCategory": var c = Category(); Value(workspace.EditCategory(target, Name(), c.Glyph, r.Link)); break;
            case "deleteCategory": Value(workspace.RemoveCategory(target)); break;
            case "moveCategory": Value(workspace.MoveCategory(target, r.Offset)); break;
            case "vertical": Value(workspace.Change(w => w with { Dock = w.Dock with { Orientation = r.Flag == true ? DockOrientation.Vertical : DockOrientation.Horizontal, Edge = r.Flag == true ? DockEdge.Left : DockEdge.Bottom } })); break;
            case "createProfile": return profiles.Create(Name(), r.Flag == true).Id;
            case "renameProfile": profiles.Rename(target, Name()); break;
            case "switchProfile": profiles.Switch(target); RestoreSession(false); break;
            case "setUi":
                if (r.Ui is not { } ui) throw new Fault("invalid-preferences");
                var next = ui.Deserialize<UiPreferences>(Json) ?? throw new Fault("invalid-preferences");
                Value(workspace.SetUiPreferences(next)); break;
            case "dockSize":
                var size = r.Index ?? throw new Fault("invalid-index");
                Value(workspace.Change(w => w with { Dock = w.Dock with { ItemSize = Math.Clamp(size, 32, 64) } })); break;
            case "dockSpacing":
                var spacing = r.Index ?? throw new Fault("invalid-index");
                Value(workspace.Change(w => w with { Dock = w.Dock with { Spacing = Math.Clamp(spacing, 4, 20) } })); break;
            case "searchAll":
                {
                    var visible = workspace.Load().Session.OpenContainers;
                    var art = new Dictionary<string, string?>();
                    var found = librarySearch.Global(r.Query, id => visible.Contains(id) && !hiddenAtStartup.Contains(id), r.Flag == true, 120);
                    var rows = found.Take(60).Select(h => new
                    {
                        row = Row(h.Hit.Item, h.Hit.Index, r.IconPixels, art),
                        ownerId = h.Owner.Id,
                        owner = h.OwnerName,
                        isCategory = h.Owner.IsCategory
                    }).ToArray();
                    var owners = librarySearch.Owners(r.Query, id => visible.Contains(id) && !hiddenAtStartup.Contains(id), r.Flag == true)
                        .Select(o => new { id = o.Owner.Id, name = o.Name, isCategory = o.Owner.IsCategory, count = o.Count }).ToArray();
                    return new { query = r.Query, total = found.Count, rows, owners, art };
                }
            default:
                var cat = r.Category ? Category() : null;
                var group = cat == null ? Group() : cat.ContainerId is Guid link ? containers.Get(link) : null;
                if (cat?.ContainerId != null && group == null) throw new Fault("not-found");
                var items = cat == null ? group!.Items : workspace.Resolve(cat);
                if (r.Op == "page")
                {
                    var limit = Math.Clamp(r.Limit ?? 24, 1, 200);
                    var offset = Math.Clamp(r.Offset, 0, items.Count);
                    var entries = items.Skip(offset).Take(limit).ToArray();
                    var art = new Dictionary<string, string?>();
                    var rows = entries.Select((i, n) => Row(i, offset + n, r.IconPixels, art)).ToArray();
                    var current = workspace.Load();
                    var dock = cat == null ? null : current.Dock;
                    var owner = Owner(cat, group);
                    return new { vertical = dock != null && (dock.Orientation == DockOrientation.Vertical || (dock.Orientation == DockOrientation.Automatic && dock.Edge is DockEdge.Left or DockEdge.Right)), name = cat?.Name ?? group!.Name, rows, art, total = items.Count, offset, list = group?.ViewMode == ContainerViewMode.List, locked = group?.IsPositionLocked, collapsed = group?.IsCollapsed, ui = current.Ui, canUndo = owner is { } o && reorganization.CanUndo(o), organizable = owner is not null };
                }
                if (r.Op == "search")
                {
                    var found = librarySearch.InOwner(items, r.Query, 200);
                    var art = new Dictionary<string, string?>();
                    var rows = found.Take(60).Select(h => Row(h.Item, h.Index, r.IconPixels, art)).ToArray();
                    return new { query = r.Query, total = found.Count, rows, art };
                }
                if (r.Op is "organizePreview" or "organizeApply" or "organizeUndo" or "moveTo")
                {
                    var owner = Owner(cat, group) ?? throw new Fault("not-organizable");
                    if (r.Op == "organizeUndo") { Value(reorganization.Undo(owner)); return new { canUndo = reorganization.CanUndo(owner) }; }
                    if (r.Op == "moveTo") { Value(reorganization.MoveTo(owner, item, r.Index ?? throw new Fault("invalid-index"))); return new { canUndo = reorganization.CanUndo(owner) }; }
                    if (!ItemOrganizer.TryParse(r.Mode, out var mode)) throw new Fault("invalid-mode");
                    var capacity = Math.Clamp(r.Capacity ?? 0, 0, 500);
                    var plan = Value(r.Op == "organizePreview" ? reorganization.Preview(owner, mode, capacity) : reorganization.Apply(owner, mode, capacity));
                    var position = items.OrderBy(i => i.SortOrder).ThenBy(i => i.Id).Select((i, n) => (i.Id, n)).ToDictionary(t => t.Id, t => t.n);
                    var byId = items.ToDictionary(i => i.Id);
                    var changes = plan.Order.Select((id, n) => new { id, name = byId[id].DisplayName, from = position[id], to = n }).Where(c => c.from != c.to).Take(200).ToArray();
                    return new { mode = r.Mode, plan.Rules, plan.Moved, changes, applied = r.Op == "organizeApply", canUndo = reorganization.CanUndo(owner) };
                }
                if (r.Op == "add")
                {
                    var path = r.Path ?? throw new Fault("invalid-target");
                    if (!Path.IsPathFullyQualified(path)) throw new Fault("invalid-target");
                    var folder = Directory.Exists(path);
                    if (!folder && !File.Exists(path)) throw new Fault("missing");
                    var label = Path.GetFileName(Path.TrimEndingDirectorySeparator(path));
                    // A shortcut (.lnk, .url…) is kept as NexSpace's own verified copy right away, so the original can
                    // be tidied off the desktop. The original is only read. Programs, folders and documents stay
                    // references (documents can still be imported explicitly). A shortcut whose destination is gone,
                    // or one that cannot be copied, is added as a plain reference, as before.
                    ImportedCopy? copy = null;
                    if (folder)
                    {
                        // A folder already linked here is not an error: the panel offers to turn that link into a copy.
                        var linked = items.FirstOrDefault(i => i.Kind == ContainerItemKind.Folder && string.Equals(
                            Path.TrimEndingDirectorySeparator(i.Target), Path.TrimEndingDirectorySeparator(path), StringComparison.OrdinalIgnoreCase));
                        if (linked is not null && !imported.IsManaged(linked.Target))
                            return new { folder = true, item = linked.Id, name = linked.DisplayName, existing = true };
                        if (imported.HasCopyOf(items.Select(i => i.Target), path)) throw new Fault("already-copied");
                    }
                    if (ReferenceImportRules.ImportOnAdd(folder, path))
                    {
                        if (imported.HasCopyOf(items.Select(i => i.Target), path)) throw new Fault("duplicate-reference");
                        var shortcut = ShortcutInspector.Inspect(path);
                        if (shortcut?.Broken != true)
                        {
                            try { copy = imported.Import(path, shortcut?.Path); }
                            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { copy = null; }
                        }
                    }
                    var entry = new ReferenceDropEntry(copy?.Path ?? path, label, folder);
                    try
                    {
                        if (group != null)
                        {
                            var result = new ReferenceDropProcessor(containers).Process(group.Id, [entry]);
                            if (result.Added != 1) throw new Fault(result.Errors.First());
                        }
                        else Value(workspace.AddReference(target, ReferenceDropProcessor.Kind(entry), entry.Path, label));
                    }
                    catch { if (copy != null) imported.Discard(copy); throw; }
                    if (folder)
                    {
                        // The link is saved first (nothing is lost if the panel closes); the panel then asks whether to
                        // keep NexSpace's own copy, which needs the user's confirmation (size, destination).
                        var known = items.Select(i => i.Id).ToHashSet();
                        var now = cat == null ? containers.Get(target)!.Items : workspace.Resolve(workspace.Load().Categories.First(x => x.Id == target));
                        var created = now.FirstOrDefault(i => !known.Contains(i.Id));
                        if (created is not null) return new { folder = true, item = created.Id, name = created.DisplayName, existing = false };
                    }
                    break;
                }
                if (r.Op == "removeItems")
                {
                    // Only the references: the originals and NexSpace's own copies stay where they are.
                    var ids = (r.Items ?? throw new Fault("unknown-reference")).Distinct().Where(id => items.Any(i => i.Id == id)).ToArray();
                    foreach (var id in ids)
                        if (group != null) Value(containers.RemoveReference(group.Id, id)); else Value(workspace.RemoveReference(target, id));
                    return new { removed = ids.Length };
                }
                if (r.Op is "folderJob" or "folderCancel") return FolderStatus(r.Op, r.Query);
                var reference = items.FirstOrDefault(i => i.Id == item) ?? throw new Fault("unknown-reference");
                switch (r.Op)
                {
                    case "import": Import(reference, group, target); break;
                    case "folderPlan":
                    case "folderImport":
                        {
                            if (reference.Kind != ContainerItemKind.Folder) throw new Fault("import-not-folder");
                            var plan = ManagedFolderImport.Plan(imported, reference.Target);
                            var summary = new
                            {
                                name = plan.Name, refusal = plan.Refusal, files = plan.Files.Count, folders = plan.Folders.Count, bytes = plan.Bytes,
                                skipped = plan.Skipped.Count, skippedSample = plan.Skipped.Take(8).Select(k => new { path = k.RelativePath, reason = k.Reason }),
                                destination = imported.Root, maxBytes = ManagedFolderImport.MaxBytes, maxFiles = ManagedFolderImport.MaxFiles,
                            };
                            if (r.Op == "folderPlan") return summary;
                            if (plan.Refusal is { } refusal) throw new Fault(refusal);
                            if (folderJob is { Final: null }) throw new Fault("import-busy");
                            var job = new FolderJob(Guid.NewGuid().ToString("N"), plan, group?.Id, target, reference.Id);
                            job.Work = Task.Run(() => ManagedFolderImport.Copy(imported, plan, job.Progress, job.Cancel.Token));
                            folderJob = job;
                            return new { job = job.Id, summary };
                        }
                    // ADR-033 · «Carpeta en vivo»: names and dates of the folder this reference points to, newest first.
                    case "liveList":
                        {
                            var folder = Live(reference);
                            var read = Task.Run(() => LiveFolder.List(folder, r.Limit ?? 12));
                            try { if (!read.Wait(TimeSpan.FromSeconds(4))) throw new Fault("folder-slow"); }
                            catch (AggregateException) { throw new Fault("access-denied"); }
                            return new { name = reference.DisplayName, entries = read.Result.Entries, total = read.Result.Total };
                        }
                    case "liveOpen":
                    case "liveReveal":
                    case "livePin":
                        {
                            var child = LiveFolder.Child(Live(reference), r.Name) ?? throw new Fault("live-gone");
                            if (r.Op == "liveReveal")
                            {
                                using var explorer = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("explorer.exe", $"/select,\"{child}\"") { UseShellExecute = false });
                                break;
                            }
                            if (r.Op == "livePin")
                            {
                                var known = items.Select(i => i.Id).ToHashSet();
                                Execute(r with { Op = "add", Path = child, Item = null, Name = null });
                                return new { item = containers.Get(target)!.Items.FirstOrDefault(i => !known.Contains(i.Id))?.Id };
                            }
                            var launched = shell.Open(reference with { Kind = Directory.Exists(child) ? ContainerItemKind.Folder : ContainerItemKind.File, Target = child });
                            if (!launched.Succeeded) throw new Fault(launched.Code);
                            break;
                        }
                    case "relink":
                        {
                            // «Localizar»: the user picked the new location of a moved original. Only this reference changes.
                            var path = r.Path ?? throw new Fault("invalid-target");
                            if (!Path.IsPathFullyQualified(path)) throw new Fault("invalid-target");
                            var isFolder = Directory.Exists(path);
                            if (!isFolder && !File.Exists(path)) throw new Fault("missing");
                            var entry = new ReferenceDropEntry(path, Path.GetFileName(Path.TrimEndingDirectorySeparator(path)), isFolder);
                            Retarget(group, target, item, ReferenceDropProcessor.Kind(entry), path);
                            break;
                        }
                    case "open":
                        // A shortcut whose program or file is gone is not handed to Windows (which would show its own
                        // «problem with shortcut» dialog or search for a replacement): the panel explains it instead.
                        if (shell.Inspect(reference).Exists && LinkBroken(reference.Target)) throw new Fault("target-missing");
                        var opened = shell.Open(reference); if (!opened.Succeeded) throw new Fault(opened.Code); break;
                    case "remove": if (group != null) Value(containers.RemoveReference(group.Id, item)); else Value(workspace.RemoveReference(target, item)); break;
                    case "rename": if (group != null) Value(containers.UpdateItemReference(group.Id, reference with { DisplayName = Name() })); else Value(workspace.RenameReference(target, item, Name())); break;
                    case "moveItem": if (group != null) Value(containers.MoveReference(group.Id, item, r.Offset)); else Value(workspace.MoveReference(target, item, r.Offset)); break;
                    default: throw new Fault("unsupported-operation");
                }
                break;
        }
        return true;
    }
    [DllImport("ole32.dll")] private static extern int CoInitializeEx(nint reserved, uint mode);
    [DllImport("ole32.dll")] private static extern void CoUninitialize();

    sealed record Command(int V, long Id, string Op, Guid? Profile, Guid? Target, Guid? Item, Guid[]? Items, bool Category, Guid? Link, string? Name, bool? Flag, int Offset, string? Path, ContainerPlacement? Placement, int? IconPixels, string? Source, string? Query, int? Limit, string? Mode, int? Index, int? Capacity, JsonElement? Ui);
}
