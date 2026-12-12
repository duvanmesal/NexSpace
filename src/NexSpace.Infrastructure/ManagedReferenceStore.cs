using System.Security.Cryptography;
using System.Text.Json;

namespace NexSpace.Infrastructure;

/// <summary>Copy made by «Importar a NexSpace»: where it is, and what it was copied from.</summary>
public sealed record ImportedCopy(string Path, string Sha256, long Bytes, string OriginalPath, DateTimeOffset ImportedUtc, string? LinkTarget);

/// <summary>
/// 0.3.0-beta.2 · Folder of resources imported into NexSpace (<c>&lt;data&gt;\imported\&lt;id&gt;\</c>). Importing COPIES
/// the original: it is only ever opened for reading and never moved, renamed, changed or deleted. Each copy keeps
/// the original's name and write time, and an <c>origin.json</c> next to it (original path, SHA-256, size, date and,
/// for shortcuts, the target the shortcut pointed to). The copy is verified byte for byte before it is used; a
/// failed import removes only the folder it had just created.
/// </summary>
public sealed class ManagedReferenceStore(string dataRoot)
{
    public string Root { get; } = Path.Combine(Path.GetFullPath(dataRoot), "imported");

    public bool IsManaged(string path)
    {
        try
        {
            var full = Path.GetFullPath(path);
            return full.StartsWith(Root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception e) when (e is ArgumentException or NotSupportedException or PathTooLongException) { return false; }
    }

    public ImportedCopy Import(string original, string? linkTarget = null)
    {
        if (!Path.IsPathFullyQualified(original)) throw new ArgumentException("invalid-target");
        if (IsManaged(original)) throw new InvalidOperationException("already-imported");
        var source = new FileInfo(original);
        if (!source.Exists) throw new FileNotFoundException("missing", original);
        var folder = Path.Combine(Root, Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Root);
        Directory.CreateDirectory(folder);
        try
        {
            var copy = Path.Combine(folder, source.Name);
            string originalHash;
            // Read the original once, through a read-only handle that lets other programs keep using it.
            using (var input = new FileStream(original, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var output = new FileStream(copy, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            using (var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256))
            {
                var buffer = new byte[81920];
                int read;
                while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                {
                    hash.AppendData(buffer, 0, read);
                    output.Write(buffer, 0, read);
                }
                originalHash = Convert.ToHexString(hash.GetHashAndReset());
            }
            File.SetLastWriteTimeUtc(copy, source.LastWriteTimeUtc);
            string copyHash;
            using (var check = File.OpenRead(copy)) copyHash = Convert.ToHexString(SHA256.HashData(check));
            if (copyHash != originalHash) throw new IOException("copy-mismatch");
            var result = new ImportedCopy(copy, copyHash, new FileInfo(copy).Length, source.FullName, DateTimeOffset.UtcNow, linkTarget);
            File.WriteAllText(Path.Combine(folder, "origin.json"), JsonSerializer.Serialize(result, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true }));
            return result;
        }
        catch
        {
            // Only the folder created above (never the original).
            try { Directory.Delete(folder, recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            throw;
        }
    }

    /// <summary>
    /// True when one of <paramref name="targets"/> already is <paramref name="original"/> or a copy imported from it,
    /// so adding the same shortcut twice is reported as a duplicate instead of making a second copy.
    /// </summary>
    public bool HasCopyOf(IEnumerable<string> targets, string original)
    {
        string full;
        try { full = Path.GetFullPath(original); }
        catch (Exception e) when (e is ArgumentException or NotSupportedException or PathTooLongException) { return false; }
        foreach (var target in targets)
        {
            if (string.Equals(target, full, StringComparison.OrdinalIgnoreCase)) return true;
            if (IsManaged(target) && string.Equals(Origin(target)?.OriginalPath, full, StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    /// <summary>Removes a copy this store created in the current operation (used when the reference could not be saved).</summary>
    public void Discard(ImportedCopy copy)
    {
        if (!IsManaged(copy.Path)) return;
        try { Directory.Delete(Path.GetDirectoryName(Path.GetFullPath(copy.Path))!, recursive: true); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
    }

    /// <summary>Origin record of an imported copy, or null when the path is not an imported copy.</summary>
    public ImportedCopy? Origin(string path)
    {
        if (!IsManaged(path)) return null;
        try
        {
            var file = Path.Combine(Path.GetDirectoryName(Path.GetFullPath(path))!, "origin.json");
            return File.Exists(file) ? JsonSerializer.Deserialize<ImportedCopy>(File.ReadAllText(file), new JsonSerializerOptions(JsonSerializerDefaults.Web)) : null;
        }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { return null; }
    }
}
