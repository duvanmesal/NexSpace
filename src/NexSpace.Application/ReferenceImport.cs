using NexSpace.Domain;

namespace NexSpace.Application;

/// <summary>
/// 0.3.0-beta.2 · What «Importar a NexSpace» may copy. A reference normally depends on its original; importing
/// copies a small, self-contained resource (a shortcut, an Internet link or a small document) into the folder NexSpace
/// manages, so the original can be tidied away. Programs, folders and large files are never copied automatically:
/// they stay as references. Importing a shortcut copies the <c>.lnk</c> only, never what it points to.
/// </summary>
public static class ReferenceImportRules
{
    public const long MaxDocumentBytes = 25L * 1024 * 1024;

    /// <summary>Shortcut-like files: tiny, and their value is what they point to.</summary>
    public static readonly IReadOnlySet<string> ShortcutExtensions =
        new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".lnk", ".url", ".website", ".appref-ms" };

    /// <summary>Programs and scripts: copying them out of their install folder would break them, so they stay referenced.</summary>
    public static readonly IReadOnlySet<string> ProgramExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        ".exe", ".com", ".scr", ".msi", ".msix", ".appx", ".bat", ".cmd", ".ps1", ".vbs", ".vbe", ".js", ".jse",
        ".wsf", ".wsh", ".dll", ".sys", ".cpl", ".msc", ".jar", ".reg",
    };

    /// <summary>Returns null when the reference can be imported, otherwise the refusal code.</summary>
    public static string? Refusal(ContainerItemKind kind, string target, long? bytes)
    {
        if (kind == ContainerItemKind.SystemResource) return "import-system";
        if (kind == ContainerItemKind.Folder) return "import-folder";
        if (target.StartsWith(@"\\", StringComparison.Ordinal)) return "import-network";
        var extension = Path.GetExtension(target);
        if (ShortcutExtensions.Contains(extension)) return null;
        if (kind == ContainerItemKind.Application || ProgramExtensions.Contains(extension)) return "import-program";
        if (bytes is null) return "missing";
        return bytes > MaxDocumentBytes ? "import-too-large" : null;
    }

    public static bool IsShortcut(string target) => ShortcutExtensions.Contains(Path.GetExtension(target));

    /// <summary>
    /// Whether adding <paramref name="path"/> to a container or category keeps NexSpace's own copy right away
    /// (0.3.0-beta.2 fix): only local shortcut files. Their value is what they point to, so the copy keeps working
    /// after the original is removed from the desktop. Folders, programs, documents and network paths stay references.
    /// </summary>
    public static bool ImportOnAdd(bool isFolder, string path) =>
        !isFolder && IsShortcut(path) && Path.IsPathFullyQualified(path) && !path.StartsWith(@"\\", StringComparison.Ordinal);
}

/// <summary>0.3.0-beta.2 · Friendly name of a program from its version resource (shown instead of «setup.exe»).</summary>
public static class ReferenceNames
{
    static readonly HashSet<string> Generic = new(StringComparer.OrdinalIgnoreCase)
    {
        "application", "app", "program", "launcher", "game", "main", "setup", "installer", "bootstrapper",
        "executable", "client", "win32", "win64", "x64", "x86",
    };

    /// <summary>
    /// Trusted description or null. Rejects empty, generic, overly long and non-printable values; the original name
    /// is kept in those cases. <paramref name="description"/> comes from FileDescription, then ProductName.
    /// </summary>
    public static string? Friendly(string? description, string fileName)
    {
        var text = description?.Trim();
        if (string.IsNullOrEmpty(text) || text.Length < 2 || text.Length > 48) return null;
        if (text.Any(c => char.IsControl(c) || c is '\\' or '/' or ':' or '*' or '?' or '"' or '<' or '>' or '|')) return null;
        if (Generic.Contains(text) || text.All(c => !char.IsLetter(c))) return null;
        // A description equal to the file name adds nothing (and would hide the extension silently).
        return string.Equals(text, Path.GetFileName(fileName), StringComparison.OrdinalIgnoreCase) ? null : text;
    }
}
