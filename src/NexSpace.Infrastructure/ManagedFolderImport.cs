using System.Security.Cryptography;
using System.Text.Json;
using NexSpace.Application;

namespace NexSpace.Infrastructure;

/// <summary>A file or folder left out of a folder import, and why ("program", "link", "unreadable", "system").</summary>
public sealed record FolderSkip(string RelativePath, string Reason);

/// <summary>What importing a folder would copy. <see cref="Refusal"/> is null when it can be imported.</summary>
public sealed record FolderImportPlan(
    string Source, string Name, IReadOnlyList<(string Relative, long Bytes)> Files, IReadOnlyList<string> Folders,
    long Bytes, IReadOnlyList<FolderSkip> Skipped, string? Refusal);

/// <summary>Progress of a running folder copy (read from another thread).</summary>
public sealed class FolderImportProgress
{
    long files, bytes;
    public long Files => Interlocked.Read(ref files);
    public long Bytes => Interlocked.Read(ref bytes);
    internal void Add(long size) { Interlocked.Increment(ref files); Interlocked.Add(ref bytes, size); }
}

/// <summary>A failed folder copy: the code shown to the user and, when known, the file that caused it.</summary>
public sealed class FolderImportException(string code, string? file = null) : Exception(code)
{
    public string Code { get; } = code;
    public string? File { get; } = file;
}

/// <summary>
/// 0.3.0-beta.2 · «Importar carpeta a NexSpace». Copies a folder (files and subfolders) into the managed folder
/// (<c>&lt;data&gt;\imported\&lt;id&gt;\&lt;name&gt;\</c>) so its element keeps working after the original is removed from the
/// desktop. The original is only read: never moved, changed or deleted.
/// <list type="bullet">
/// <item>Programs and scripts are not copied (they are listed as skipped), and folders that look like a program's
/// installation (DLLs, Program Files, WindowsApps…) are refused.</item>
/// <item>Symbolic links and junctions (reparse points) are never followed: no cycles, nothing outside the chosen
/// folder is copied. They are listed as skipped.</item>
/// <item>Limits: <see cref="MaxBytes"/> and <see cref="MaxFiles"/>; larger folders stay references.</item>
/// <item>The copy goes to a staging folder; every file is hashed while it is read and verified again after it is
/// written. Only a complete, verified copy is renamed into place; any failure or a cancellation removes the staging
/// folder and leaves no partial copy behind.</item>
/// </list>
/// </summary>
public static class ManagedFolderImport
{
    public const long MaxBytes = 2L * 1024 * 1024 * 1024;
    public const int MaxFiles = 5000;
    const int MaxDepth = 32;

    static readonly HashSet<string> InstallMarkers = new(StringComparer.OrdinalIgnoreCase) { ".dll", ".sys", ".ocx", ".msi", ".msix", ".appx" };

    public static FolderImportPlan Plan(ManagedReferenceStore store, string source)
    {
        var name = Path.GetFileName(Path.TrimEndingDirectorySeparator(source));
        var files = new List<(string, long)>();
        var folders = new List<string>();
        var skipped = new List<FolderSkip>();
        FolderImportPlan Refuse(string code) => new(source, name, [], [], 0, [], code);

        if (!Path.IsPathFullyQualified(source)) return Refuse("invalid-target");
        if (source.StartsWith(@"\\", StringComparison.Ordinal)) return Refuse("import-network");
        var root = new DirectoryInfo(source);
        if (!root.Exists) return Refuse("missing");
        if (store.IsManaged(source)) return Refuse("already-imported");
        if (root.Parent is null || string.IsNullOrEmpty(name)) return Refuse("import-system-folder");
        if (IsSystemLocation(root.FullName)) return Refuse("import-program-folder");
        if (root.Attributes.HasFlag(FileAttributes.ReparsePoint)) return Refuse("import-link-folder");
        // The managed folder must never end up inside the folder being copied (it would copy itself).
        if (store.Root.StartsWith(Path.TrimEndingDirectorySeparator(root.FullName) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
            return Refuse("import-system-folder");

        long bytes = 0;
        var pending = new Stack<(DirectoryInfo Dir, string Relative, int Depth)>();
        pending.Push((root, "", 0));
        try
        {
            while (pending.Count > 0)
            {
                var (dir, relative, depth) = pending.Pop();
                IEnumerable<FileSystemInfo> entries;
                try { entries = dir.EnumerateFileSystemInfos("*", new EnumerationOptions { RecurseSubdirectories = false, IgnoreInaccessible = false, AttributesToSkip = 0 }).ToArray(); }
                catch (UnauthorizedAccessException) { if (depth == 0) return Refuse("access-denied"); skipped.Add(new(relative, "unreadable")); continue; }
                catch (IOException) { if (depth == 0) return Refuse("import-failed"); skipped.Add(new(relative, "unreadable")); continue; }
                foreach (var entry in entries)
                {
                    var rel = relative.Length == 0 ? entry.Name : Path.Combine(relative, entry.Name);
                    if (entry.Attributes.HasFlag(FileAttributes.ReparsePoint)) { skipped.Add(new(rel, "link")); continue; }
                    if (entry.Attributes.HasFlag(FileAttributes.System) && entry.Attributes.HasFlag(FileAttributes.Hidden)) { skipped.Add(new(rel, "system")); continue; }
                    if (entry is DirectoryInfo sub)
                    {
                        if (depth + 1 > MaxDepth) return Refuse("import-too-deep");
                        folders.Add(rel);
                        pending.Push((sub, rel, depth + 1));
                        continue;
                    }
                    var file = (FileInfo)entry;
                    var extension = file.Extension;
                    if (InstallMarkers.Contains(extension)) return Refuse("import-program-folder");
                    if (ReferenceImportRules.ProgramExtensions.Contains(extension)) { skipped.Add(new(rel, "program")); continue; }
                    files.Add((rel, file.Length));
                    bytes += file.Length;
                    if (files.Count > MaxFiles) return Refuse("import-too-many");
                    if (bytes > MaxBytes) return Refuse("import-too-large");
                }
            }
        }
        catch (PathTooLongException) { return Refuse("import-failed"); }
        folders.Sort(StringComparer.OrdinalIgnoreCase);
        files.Sort((a, b) => StringComparer.OrdinalIgnoreCase.Compare(a.Item1, b.Item1));
        return new(root.FullName, name, files, folders, bytes, skipped, null);
    }

    static bool IsSystemLocation(string full)
    {
        string[] roots =
        [
            Environment.GetFolderPath(Environment.SpecialFolder.Windows),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Microsoft", "WindowsApps"),
        ];
        var path = Path.TrimEndingDirectorySeparator(full);
        foreach (var r in roots.Where(r => !string.IsNullOrEmpty(r)).Select(Path.TrimEndingDirectorySeparator))
            if (path.Equals(r, StringComparison.OrdinalIgnoreCase) || path.StartsWith(r + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) return true;
        // The user profile folder itself (not its subfolders) would copy everything the user has.
        return path.Equals(Path.TrimEndingDirectorySeparator(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)), StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Copies the planned files and returns the record of the verified copy. Throws <see cref="FolderImportException"/>
    /// (nothing is left behind) or <see cref="OperationCanceledException"/>.
    /// </summary>
    public static ImportedCopy Copy(ManagedReferenceStore store, FolderImportPlan plan, FolderImportProgress progress, CancellationToken cancel)
    {
        if (plan.Refusal is { } refusal) throw new FolderImportException(refusal);
        var id = Guid.NewGuid().ToString("N");
        var staging = Path.Combine(store.Root, id + ".partial");
        var final = Path.Combine(store.Root, id);
        var top = Path.Combine(staging, plan.Name);
        Directory.CreateDirectory(store.Root);
        Directory.CreateDirectory(top);
        string? current = null;
        try
        {
            foreach (var folder in plan.Folders) Directory.CreateDirectory(Path.Combine(top, folder));
            var manifest = new List<object>(plan.Files.Count);
            var buffer = new byte[81920];
            foreach (var (relative, _) in plan.Files)
            {
                cancel.ThrowIfCancellationRequested();
                current = relative;
                var from = Path.Combine(plan.Source, relative);
                var to = Path.Combine(top, relative);
                var info = new FileInfo(from);
                if (!info.Exists) throw new FolderImportException("import-source-changed", relative);
                string sourceHash;
                using (var input = new FileStream(from, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (var output = new FileStream(to, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                using (var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256))
                {
                    int read;
                    while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                    {
                        cancel.ThrowIfCancellationRequested();
                        hash.AppendData(buffer, 0, read);
                        output.Write(buffer, 0, read);
                    }
                    sourceHash = Convert.ToHexString(hash.GetHashAndReset());
                }
                string copyHash;
                using (var check = File.OpenRead(to)) copyHash = Convert.ToHexString(SHA256.HashData(check));
                if (copyHash != sourceHash) throw new FolderImportException("copy-mismatch", relative);
                File.SetLastWriteTimeUtc(to, info.LastWriteTimeUtc);
                var size = new FileInfo(to).Length;
                manifest.Add(new { path = relative, bytes = size, sha256 = copyHash });
                progress.Add(size);
            }
            current = null;
            cancel.ThrowIfCancellationRequested();
            // Final check: exactly the planned files, nothing more and nothing less.
            var copied = Directory.EnumerateFiles(top, "*", SearchOption.AllDirectories).Count();
            if (copied != plan.Files.Count) throw new FolderImportException("copy-mismatch");
            var json = JsonSerializer.Serialize(manifest);
            var manifestHash = Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(json)));
            File.WriteAllText(Path.Combine(staging, "manifest.json"), json);
            var record = new ImportedCopy(Path.Combine(final, plan.Name), manifestHash, progress.Bytes, plan.Source, DateTimeOffset.UtcNow, null);
            File.WriteAllText(Path.Combine(staging, "origin.json"), JsonSerializer.Serialize(new
            {
                record.Path, record.Sha256, record.Bytes, record.OriginalPath, record.ImportedUtc, record.LinkTarget,
                kind = "folder", files = plan.Files.Count, folders = plan.Folders.Count,
                skipped = plan.Skipped.Select(s => new { path = s.RelativePath, reason = s.Reason }),
            }, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true }));
            Directory.Move(staging, final);
            return record;
        }
        catch (Exception e)
        {
            try { Directory.Delete(staging, recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            if (e is FolderImportException or OperationCanceledException) throw;
            if (e is UnauthorizedAccessException) throw new FolderImportException("access-denied", current);
            if (e is PathTooLongException) throw new FolderImportException("import-path-too-long", current);
            if (e is FileNotFoundException or DirectoryNotFoundException) throw new FolderImportException("import-source-changed", current);
            if (e is IOException) throw new FolderImportException("import-file-busy", current);
            throw;
        }
    }

    /// <summary>Removes staging folders left by a copy that never finished (process ended mid-copy).</summary>
    public static void CleanStaging(ManagedReferenceStore store)
    {
        try
        {
            if (!Directory.Exists(store.Root)) return;
            foreach (var dir in Directory.EnumerateDirectories(store.Root, "*.partial"))
                try { Directory.Delete(dir, recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }
}
