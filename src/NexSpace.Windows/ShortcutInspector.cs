using System.Runtime.InteropServices;
using System.Text;

namespace NexSpace.Windows;

/// <summary>What a shortcut points to, read without opening, resolving or running anything.</summary>
public sealed record ShortcutTarget(string? Path, bool Local, bool Exists)
{
    /// <summary>The shortcut names a local file or folder that is no longer there.</summary>
    public bool Broken => Local && Path is not null && !Exists;
}

/// <summary>
/// 0.3.0-beta.2 · Reads the destination stored in a <c>.lnk</c> (Shell Link, loaded read-only; <c>IShellLink.Resolve</c>
/// is never called, so Windows does not search for or repair anything) or the <c>URL=</c> line of a <c>.url</c>.
/// Network destinations are reported but never probed. Anything that is not a plain local path (a packaged app, a
/// steam:// or https:// link, a Control Panel item) counts as not checkable rather than broken.
/// </summary>
public static class ShortcutInspector
{
    public static ShortcutTarget? Inspect(string shortcut)
    {
        var extension = System.IO.Path.GetExtension(shortcut);
        string? target = extension.Equals(".lnk", StringComparison.OrdinalIgnoreCase) ? LinkPath(shortcut)
            : extension.Equals(".url", StringComparison.OrdinalIgnoreCase) || extension.Equals(".website", StringComparison.OrdinalIgnoreCase) ? UrlPath(shortcut)
            : null;
        if (target is null) return extension.Equals(".lnk", StringComparison.OrdinalIgnoreCase) || extension.Equals(".url", StringComparison.OrdinalIgnoreCase) ? new(null, false, false) : null;
        target = Environment.ExpandEnvironmentVariables(target);
        var local = System.IO.Path.IsPathFullyQualified(target) && !target.StartsWith(@"\\", StringComparison.Ordinal);
        return new(target, local, local && (File.Exists(target) || Directory.Exists(target)));
    }

    static string? UrlPath(string file)
    {
        try
        {
            foreach (var line in File.ReadLines(file).Take(64))
            {
                if (!line.StartsWith("URL=", StringComparison.OrdinalIgnoreCase)) continue;
                var value = line[4..].Trim();
                // Only file:// links name a local resource; any other scheme is handled by its own application.
                return Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.IsFile ? uri.LocalPath : null;
            }
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
        return null;
    }

    static string? LinkPath(string file)
    {
        object? link = null;
        try
        {
            var type = Type.GetTypeFromCLSID(new Guid("00021401-0000-0000-C000-000000000046"));
            if (type is null) return null;
            link = Activator.CreateInstance(type);
            ((IPersistFile)link!).Load(file, 0 /* STGM_READ */);
            var buffer = new StringBuilder(1024);
            // SLGP_RAWPATH: the stored path as written (environment variables expanded by the caller).
            ((IShellLinkW)link).GetPath(buffer, buffer.Capacity, 0, 0x4);
            var path = buffer.ToString();
            return path.Length == 0 ? null : path;
        }
        catch (Exception e) when (e is COMException or InvalidCastException or ArgumentException or UnauthorizedAccessException or IOException) { return null; }
        finally { if (link is not null) Marshal.FinalReleaseComObject(link); }
    }

    [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellLinkW
    {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder file, int max, nint findData, uint flags);
        void GetIDList(out nint list);
        void SetIDList(nint list);
        void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder name, int max);
        void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string name);
        void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder dir, int max);
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string dir);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder args, int max);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
        void GetHotkey(out short hotkey);
        void SetHotkey(short hotkey);
        void GetShowCmd(out int show);
        void SetShowCmd(int show);
        void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int max, out int index);
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string path, int index);
        void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string path, uint reserved);
        void Resolve(nint window, uint flags);
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string file);
    }

    [ComImport, Guid("0000010b-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPersistFile
    {
        void GetClassID(out Guid id);
        [PreserveSig] int IsDirty();
        void Load([MarshalAs(UnmanagedType.LPWStr)] string file, uint mode);
        void Save([MarshalAs(UnmanagedType.LPWStr)] string file, [MarshalAs(UnmanagedType.Bool)] bool remember);
        void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string file);
        void GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string file);
    }
}
