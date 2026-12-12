using System.Collections.Concurrent;
using System.Diagnostics;
using System.Globalization;
using System.Text;

/// <summary>
/// 0.3.0-beta.2 · What NexDock's search finds outside NexSpace, from sources Windows already maintains:
/// <list type="bullet">
/// <item><b>Applications</b>: the «Todas las aplicaciones» list of Start (<c>shell:AppsFolder</c>, desktop and Store
/// apps), enumerated once and cached for two minutes.</item>
/// <item><b>Files and folders</b>: the Windows Search index (<c>Search.CollatorDSO</c>, file name match, limited to
/// the user's profile, top 20, 2 s at most). The index only knows the locations Windows indexes.</item>
/// <item><b>Quick scan</b>: always, a bounded walk of Escritorio, Descargas and Documentos (depth 3, 4000 entries,
/// 250 ms), so recent files that are not indexed yet still appear. It is never a scan of the whole disk.</item>
/// </list>
/// Results get short tokens; only a token returned by the latest searches can be opened, so the UI cannot ask NexCore
/// to run an arbitrary path. Opening is delegated to Windows (associations, <c>shell:AppsFolder</c>).
/// </summary>
sealed class SystemSearch
{
    sealed record App(string Name, string Parsing);
    public sealed record Hit(string Token, string Kind, string Name, string Detail, string? Path, string Source, string? Icon = null);

    /// <summary>Icons already read (PNG, base64; null = Windows has none, the panel draws its glyph), by kind and target.</summary>
    readonly ConcurrentDictionary<string, string?> icons = new(StringComparer.OrdinalIgnoreCase);
    readonly ConcurrentDictionary<string, byte> queued = new(StringComparer.OrdinalIgnoreCase);
    readonly ConcurrentStack<(string Key, string Kind, string Target)> wanted = new();
    readonly SemaphoreSlim signal = new(0);
    Thread? painter;

    List<App>? apps;
    DateTime appsAt;
    readonly Dictionary<string, (string Kind, string Target)> tokens = new(StringComparer.Ordinal);
    int serial;

    /// <summary>Folders of the quick scan. NEXSPACE_SEARCH_ROOTS (pilot/tests, ';'-separated) replaces them.</summary>
    static string[] ScanRoots()
    {
        var custom = Environment.GetEnvironmentVariable("NEXSPACE_SEARCH_ROOTS");
        if (!string.IsNullOrWhiteSpace(custom)) return custom.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        return new[]
        {
            Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
            Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory),
            Path.Combine(profile, "Downloads"),
            Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
        }.Where(p => !string.IsNullOrEmpty(p) && Directory.Exists(p)).Distinct(StringComparer.OrdinalIgnoreCase).ToArray();
    }

    /// <summary>Accent- and case-insensitive containment («blo» finds «Bloc de notas», «camara» finds «Cámara»).</summary>
    internal static string Fold(string text)
    {
        var d = text.Normalize(NormalizationForm.FormD);
        var b = new StringBuilder(d.Length);
        foreach (var c in d) if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark) b.Append(char.ToLowerInvariant(c));
        return b.ToString();
    }

    /// <summary>Lower is better: whole-name match, then prefix, then word prefix, then anywhere.</summary>
    internal static int Rank(string name, string query)
    {
        var n = Fold(name); var q = Fold(query);
        if (n == q) return 0;
        if (n.StartsWith(q, StringComparison.Ordinal)) return 1;
        if (n.Split(' ', '-', '_', '.').Any(w => w.StartsWith(q, StringComparison.Ordinal))) return 2;
        return n.Contains(q, StringComparison.Ordinal) ? 3 : int.MaxValue;
    }

    public object Find(string? raw)
    {
        var query = (raw ?? "").Trim();
        if (query.Length < 2 || query.Length > 120)
        {
            // The panel opens with an empty query: prepare the application list meanwhile, so the first letters
            // typed do not wait for Start's list to be read.
            if (query.Length == 0) Warm();
            return new { query, apps = Array.Empty<Hit>(), files = Array.Empty<Hit>(), index = "skipped", appsSource = "skipped" };
        }
        if (tokens.Count > 2000) tokens.Clear();

        string appsSource = "start";
        List<App> all;
        try { all = Apps(); }
        catch { all = []; appsSource = "error"; }
        var appHits = all.Select(a => (a, rank: Rank(a.Name, query))).Where(t => t.rank != int.MaxValue)
            .OrderBy(t => t.rank).ThenBy(t => t.a.Name, StringComparer.CurrentCultureIgnoreCase)
            .DistinctBy(t => Fold(t.a.Name)).Take(8)
            .Select(t => Token("app", t.a.Parsing, t.a.Name, "Aplicación", null, "start")).ToList();

        var files = new List<Hit>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var (indexState, indexed) = Indexed(query);
        foreach (var (path, folder) in indexed)
            if (seen.Add(path)) files.Add(Token(folder ? "folder" : "file", path, Path.GetFileName(path), Path.GetDirectoryName(path) ?? "", path, "index"));
        var appNames = appHits.Select(a => Fold(a.Name)).ToHashSet();
        foreach (var (path, folder) in Scan(query))
        {
            // Desktop shortcuts: shown by name, without repeating an application already listed above.
            var shortcut = !folder && Path.GetExtension(path).ToLowerInvariant() is ".lnk" or ".url";
            var name = shortcut ? Path.GetFileNameWithoutExtension(path) : Path.GetFileName(path);
            if (shortcut && appNames.Contains(Fold(name))) continue;
            if (seen.Add(path)) files.Add(Token(folder ? "folder" : shortcut ? "shortcut" : "file", path, name, Path.GetDirectoryName(path) ?? "", path, "scan"));
        }
        var ranked = files.OrderBy(h => Rank(h.Name, query)).ThenBy(h => h.Source == "index" ? 0 : 1).ThenBy(h => h.Name, StringComparer.CurrentCultureIgnoreCase).Take(16).ToArray();
        return new { query, apps = appHits, files = ranked, index = indexState, appsSource, scanned = ScanRoots().Length };
    }

    Hit Token(string kind, string target, string name, string detail, string? path, string source)
    {
        var token = $"r{++serial:x}";
        tokens[token] = (kind, target);
        return new Hit(token, kind, name, detail, path, source, icons.GetValueOrDefault(kind + "|" + target));
    }

    /// <summary>
    /// Icons of some results (comma-separated tokens): what is ready now, and how many are still being read. They are
    /// read on their own STA thread, newest request first, so neither typing nor the results wait for them. A token
    /// names exactly one target, so an icon can never land on another result.
    /// </summary>
    public object Icons(string? raw)
    {
        var ready = new Dictionary<string, string?>();
        int pending = 0;
        foreach (var token in (raw ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Take(24).Reverse())
        {
            if (!tokens.TryGetValue(token, out var hit)) continue;
            var key = hit.Kind + "|" + hit.Target;
            if (icons.TryGetValue(key, out var png)) { ready[token] = png; continue; }
            pending++;
            if (queued.TryAdd(key, 0)) { wanted.Push((key, hit.Kind, hit.Target)); signal.Release(); }
        }
        if (pending > 0 && painter is null)
        {
            painter = new Thread(Paint) { IsBackground = true, Name = "search-icons" };
            painter.SetApartmentState(ApartmentState.STA);
            painter.Start();
        }
        return new { icons = ready, pending };
    }

    void Paint()
    {
        while (true)
        {
            signal.Wait();
            if (!wanted.TryPop(out var next)) continue;
            string? png = null;
            try { png = ShellIcons.Encode(Picture(next.Kind, next.Target)); } catch (Exception) { }
            if (icons.Count > 600) icons.Clear();
            icons[next.Key] = png;
            queued.TryRemove(next.Key, out _);
        }
    }

    /// <summary>The icon Windows itself shows: Start's for applications, the file's own or its type's otherwise.</summary>
    static Bitmap? Picture(string kind, string target)
    {
        if (kind == "app") return ShellIcons.ReadAtSize("shell:AppsFolder\\" + target, 48);
        if (target.StartsWith(@"\\", StringComparison.Ordinal)) return null;
        if (kind == "folder" || kind == "shortcut" || ShellIcons.OwnIconExtensions.Contains(Path.GetExtension(target))) return ShellIcons.ReadAtSize(target, 48);
        return ShellIcons.ReadTypeAtSize(target, 48);
    }

    /// <summary>Opens a result («open») or shows it selected in File Explorer («locate»).</summary>
    public void Open(string? token, string? mode)
    {
        if (token is null || !tokens.TryGetValue(token, out var hit)) throw new InvalidOperationException("unknown-result");
        if (hit.Kind == "app")
        {
            // Start's own launch path for desktop and packaged apps; nothing else can be passed here.
            Process.Start(new ProcessStartInfo("explorer.exe", "shell:AppsFolder\\" + hit.Target) { UseShellExecute = false })?.Dispose();
            return;
        }
        if (!File.Exists(hit.Target) && !Directory.Exists(hit.Target)) throw new InvalidOperationException("missing");
        if (mode == "locate")
            Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{hit.Target}\"") { UseShellExecute = false })?.Dispose();
        else
            Process.Start(new ProcessStartInfo(hit.Target) { UseShellExecute = true })?.Dispose();
    }

    Thread? warming;
    void Warm()
    {
        if (warming is { IsAlive: true } || apps is not null && DateTime.UtcNow - appsAt < TimeSpan.FromMinutes(2)) return;
        warming = new Thread(() =>
        {
            try { var list = Read(); lock (tokens) { apps = list; appsAt = DateTime.UtcNow; } } catch { }
        }) { IsBackground = true, Name = "apps-warm" };
        warming.SetApartmentState(ApartmentState.STA);
        warming.Start();
    }

    List<App> Apps()
    {
        if (warming is { IsAlive: true }) warming.Join(3000);
        lock (tokens) if (apps is not null && DateTime.UtcNow - appsAt < TimeSpan.FromMinutes(2)) return apps;
        var list = Read();
        lock (tokens) { apps = list; appsAt = DateTime.UtcNow; }
        return list;
    }

    static List<App> Read()
    {
        var list = new List<App>();
        var shellType = Type.GetTypeFromProgID("Shell.Application") ?? throw new InvalidOperationException("shell");
        dynamic shell = Activator.CreateInstance(shellType)!;
        try
        {
            dynamic folder = shell.NameSpace("shell:AppsFolder");
            foreach (dynamic item in folder.Items())
            {
                string name = item.Name;
                string parsing = item.Path;
                if (!string.IsNullOrWhiteSpace(name) && !string.IsNullOrWhiteSpace(parsing) && !parsing.StartsWith("http", StringComparison.OrdinalIgnoreCase))
                    list.Add(new App(name, parsing));
            }
        }
        finally { System.Runtime.InteropServices.Marshal.FinalReleaseComObject(shell); }
        return list;
    }

    /// <summary>«file:C:/Users/…» of the index as a path that exists, or null.</summary>
    internal static string? RealPath(string? url)
    {
        if (url is null || !url.StartsWith("file:", StringComparison.OrdinalIgnoreCase)) return null;
        var path = url[5..].TrimStart('/').Replace('/', '\\');
        return Path.IsPathFullyQualified(path) && (File.Exists(path) || Directory.Exists(path)) ? path : null;
    }

    /// <summary>Windows Search index, file-name match inside the user profile. State: ok | unavailable.</summary>
    static (string State, List<(string Path, bool Folder)> Hits) Indexed(string query)
    {
        var hits = new List<(string, bool)>();
        var type = Type.GetTypeFromProgID("ADODB.Connection");
        if (type is null) return ("unavailable", hits);
        dynamic? connection = null;
        try
        {
            connection = Activator.CreateInstance(type)!;
            connection.ConnectionTimeout = 2;
            connection.CommandTimeout = 2;
            connection.Open("Provider=Search.CollatorDSO;Extended Properties='Application=Windows';");
            // Only letters, digits, spaces and a few safe symbols reach the SQL text (no quotes, no wildcards).
            var safe = new string(query.Where(c => char.IsLetterOrDigit(c) || c is ' ' or '-' or '_' or '.').ToArray()).Trim();
            if (safe.Length < 2) return ("ok", hits);
            var scope = new Uri(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)).AbsoluteUri;
            string sql = $"SELECT TOP 20 System.ItemUrl, System.ItemType FROM SystemIndex WHERE SCOPE='{scope}' AND System.FileName LIKE '%{safe}%' AND System.ItemType <> '.lnk'";
            dynamic rs = connection.Execute(sql);
            try
            {
                while (!(bool)rs.EOF)
                {
                    // ItemUrl, not ItemPathDisplay: the display path is translated («Usuarios», «Escritorio») and does
                    // not exist on disk, so those results could not be opened and had no icon.
                    string? path = RealPath(rs.Fields.Item(0).Value as string);
                    string? kind = rs.Fields.Item(1).Value as string;
                    if (!string.IsNullOrEmpty(path) && Path.IsPathFullyQualified(path)) hits.Add((path, kind == "Directory"));
                    rs.MoveNext();
                }
            }
            finally { try { rs.Close(); } catch { } }
            return ("ok", hits);
        }
        catch { return ("unavailable", hits); }
        finally { try { connection?.Close(); } catch { } }
    }

    /// <summary>Bounded, time-boxed walk of the quick-scan folders. Never follows links; skips hidden/system items.</summary>
    static IEnumerable<(string Path, bool Folder)> Scan(string query)
    {
        var watch = Stopwatch.StartNew();
        var found = new List<(string, bool)>();
        int visited = 0;
        var options = new EnumerationOptions { IgnoreInaccessible = true, RecurseSubdirectories = false, AttributesToSkip = FileAttributes.Hidden | FileAttributes.System | FileAttributes.ReparsePoint };
        var pending = new Queue<(string Dir, int Depth)>(ScanRoots().Select(r => (r, 0)));
        while (pending.Count > 0 && visited < 4000 && watch.ElapsedMilliseconds < 250 && found.Count < 30)
        {
            var (dir, depth) = pending.Dequeue();
            IEnumerable<string> entries;
            try { entries = Directory.EnumerateFileSystemEntries(dir, "*", options); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { continue; }
            foreach (var entry in entries)
            {
                if (++visited >= 4000 || watch.ElapsedMilliseconds >= 250) break;
                bool folder = Directory.Exists(entry);
                var name = Path.GetFileName(entry);
                if (folder && depth < 3) pending.Enqueue((entry, depth + 1));
                if (Rank(Path.GetFileNameWithoutExtension(name), query) != int.MaxValue && !name.EndsWith(".ini", StringComparison.OrdinalIgnoreCase))
                    found.Add((entry, folder));
            }
        }
        return found;
    }
}
