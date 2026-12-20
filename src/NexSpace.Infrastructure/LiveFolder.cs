namespace NexSpace.Infrastructure;

/// <summary>One entry of a live folder: its name and when it last arrived or changed. Never its content.</summary>
public sealed record LiveEntry(string Name, bool Folder, long Modified);

/// <summary>
/// ADR-033 · «Carpeta en vivo» of an organizer: the most recent entries of one folder the user chose. Only names and
/// dates are read, only of that folder (not its subfolders), and nothing is opened, moved, copied or written.
/// </summary>
public static class LiveFolder
{
    /// <summary>Entries looked at before giving up on a folder that is too big to be «the latest of a folder».</summary>
    public const int MaxScan = 20_000;
    static readonly string[] Unfinished = [".tmp", ".crdownload", ".part", ".partial", ".download"];

    public static (IReadOnlyList<LiveEntry> Entries, int Total) List(string folder, int limit)
    {
        var options = new EnumerationOptions { IgnoreInaccessible = true, AttributesToSkip = FileAttributes.Hidden | FileAttributes.System };
        var all = new DirectoryInfo(folder).EnumerateFileSystemInfos("*", options).Take(MaxScan)
            .Where(f => !f.Name.StartsWith("~$", StringComparison.Ordinal) && !Unfinished.Contains(f.Extension, StringComparer.OrdinalIgnoreCase))
            // A file copied here keeps its old modification date: what matters is when it arrived, or changed, here.
            .Select(f => new LiveEntry(f.Name, (f.Attributes & FileAttributes.Directory) != 0,
                new DateTimeOffset(f.LastWriteTimeUtc > f.CreationTimeUtc ? f.LastWriteTimeUtc : f.CreationTimeUtc).ToUnixTimeMilliseconds()))
            .ToArray();
        return (all.OrderByDescending(e => e.Modified).ThenBy(e => e.Name, StringComparer.OrdinalIgnoreCase).Take(Math.Clamp(limit, 1, 50)).ToArray(), all.Length);
    }

    /// <summary>The full path of a direct child, or null when the name is not just a name or it is no longer there.</summary>
    public static string? Child(string folder, string? name)
    {
        if (string.IsNullOrWhiteSpace(name) || name is "." or ".." || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || Path.GetFileName(name) != name) return null;
        var path = Path.Combine(folder, name);
        return File.Exists(path) || Directory.Exists(path) ? path : null;
    }
}
