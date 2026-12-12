using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using NexSpace.Domain;

internal sealed class ShellIcons
{
    private const uint IconFlag = 0x100;
    private const uint UseFileAttributes = 0x10;
    private const uint LinkOverlay = 0x8000;
    private const uint SysIconIndex = 0x4000;
    private readonly Dictionary<string, string?> cache = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// 0.3.0-beta.2 · Icon for a reference. Files whose icon depends on the file itself (programs, shortcuts, Internet
    /// links, icon files) get their own Shell icon at the requested size, without the shortcut arrow; other files
    /// share the icon of their type. Nothing is executed and network paths are never touched: they get the type
    /// icon (resolved from the extension only). The cache key carries the file's size and write time, so editing
    /// a shortcut (or replacing a program) refreshes its icon. Null is the explicit fallback (the UI draws a glyph).
    /// </summary>
    public (string Key, string? Png) Get(ContainerItemReference item, int pixels)
    {
        var plan = Plan(item.Kind, item.Target);
        var stamp = plan == IconSource.OwnFile ? Stamp(item.Target) : "";
        var key = plan switch
        {
            IconSource.OwnFile => $"{pixels}:{item.Id:N}:{stamp}",
            IconSource.Type => $"{pixels}:{item.Kind}:{Path.GetExtension(item.Target).ToLowerInvariant()}",
            _ => $"{pixels}:{item.Kind}:{item.Id:N}",
        };
        if (cache.TryGetValue(key, out var png)) return (key, png);
        if (cache.Count >= 256) cache.Clear();
        png = plan switch
        {
            IconSource.None => null,
            IconSource.Type => Encode(ReadTypeAtSize(item.Target, pixels) ?? ReadAssociated(item.Target, 0x80, UseFileAttributes)),
            _ => Encode(ReadOwn(item.Target, pixels) ?? ReadAssociated(item.Target, 0, 0)),
        };
        cache[key] = png;
        return (key, png);
    }

    internal enum IconSource { None, Type, OwnFile, Folder }

    /// <summary>Extensions whose icon belongs to the file itself rather than to its type.</summary>
    internal static readonly HashSet<string> OwnIconExtensions = new(StringComparer.OrdinalIgnoreCase)
        { ".exe", ".lnk", ".url", ".website", ".ico", ".appref-ms", ".msc", ".cpl", ".scr" };

    /// <summary>Pure decision (unit-tested by the pilot tests): where the icon of a reference comes from.</summary>
    internal static IconSource Plan(ContainerItemKind kind, string target)
    {
        if (kind == ContainerItemKind.SystemResource) return IconSource.None;
        var remote = target.StartsWith(@"\\", StringComparison.Ordinal) || target.StartsWith("//", StringComparison.Ordinal);
        if (kind == ContainerItemKind.Folder) return remote ? IconSource.Type : IconSource.Folder;
        var extension = Path.GetExtension(target);
        if (remote) return IconSource.Type;
        if (kind is ContainerItemKind.Shortcut or ContainerItemKind.Application || OwnIconExtensions.Contains(extension)) return IconSource.OwnFile;
        return extension.Length > 0 ? IconSource.Type : IconSource.OwnFile;
    }

    static string Stamp(string path)
    {
        try { var f = new FileInfo(path); return f.Exists ? $"{f.Length:x}-{f.LastWriteTimeUtc.Ticks:x}" : "missing"; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException) { return "unknown"; }
    }

    internal static string? Encode(Bitmap? bitmap)
    {
        if (bitmap is null) return null;
        try
        {
            using (bitmap)
            {
                using var stream = new MemoryStream();
                bitmap.Save(stream, ImageFormat.Png);
                if (stream.Length is > 0 and < 12000) return Convert.ToBase64String(stream.ToArray());
                // Keep a full page under the IPC reply limit even when every item has unique artwork.
                using var smaller = new Bitmap(48, 48, PixelFormat.Format32bppArgb);
                using (var g = Graphics.FromImage(smaller))
                {
                    g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                    g.DrawImage(bitmap, 0, 0, 48, 48);
                }
                stream.SetLength(0);
                smaller.Save(stream, ImageFormat.Png);
                return stream.Length < 12000 ? Convert.ToBase64String(stream.ToArray()) : null;
            }
        }
        catch (Exception exception) when (exception is ArgumentException or ExternalException or IOException) { return null; }
    }

    private static Bitmap? ReadAssociated(string target, uint attributes, uint flags)
    {
        try
        {
        if (SHGetFileInfo(target, attributes, out var info, (uint)Marshal.SizeOf<ShellFileInfo>(), flags | IconFlag) == 0 ||
            info.Icon == 0) return null;
        try { using var icon = Icon.FromHandle(info.Icon); return icon.ToBitmap(); }
        finally { _ = DestroyIcon(info.Icon); }
        }
        catch (Exception e) when (e is ArgumentException or ExternalException) { return null; }
    }

    /// <summary>
    /// 0.3.0-beta.2 · Type icon at the requested size. SHGFI_ICON only gives the 32 px «large» icon, which looked
    /// blurry when drawn at 48 px or more. The system image list is asked for its 48 px (or 256 px) image of the
    /// extension instead, resolved from the extension only (the file is never opened), then reduced to the size.
    /// </summary>
    internal static Bitmap? ReadTypeAtSize(string target, int pixels)
    {
        try
        {
            if (SHGetFileInfo(target, 0x80, out var info, (uint)Marshal.SizeOf<ShellFileInfo>(), UseFileAttributes | SysIconIndex) == 0)
                return null;
            var iid = typeof(IImageList).GUID;
            if (SHGetImageList(pixels > 48 ? 4 : 2, ref iid, out var list) < 0 || list is null) return null;
            try
            {
                if (list.GetIcon(info.Index, 1, out var handle) < 0 || handle == 0) return null;
                try
                {
                    using var icon = Icon.FromHandle(handle);
                    using var full = icon.ToBitmap();
                    if (full.Width == pixels) return (Bitmap)full.Clone();
                    var scaled = new Bitmap(pixels, pixels, PixelFormat.Format32bppArgb);
                    using var g = Graphics.FromImage(scaled);
                    g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                    g.DrawImage(full, 0, 0, pixels, pixels);
                    return scaled;
                }
                finally { _ = DestroyIcon(handle); }
            }
            finally { _ = Marshal.ReleaseComObject(list); }
        }
        catch (Exception e) when (e is ArgumentException or ExternalException or InvalidCastException) { return null; }
    }

    /// <summary>
    /// 0.3.0-beta.2 · The Internet Shortcut handler (.url/.website) only honours IconFile on an STA thread; from
    /// NexCore's MTA threads every link got the blank document icon. Those files are read on a short-lived STA thread.
    /// </summary>
    static Bitmap? ReadOwn(string target, int pixels)
    {
        var ext = Path.GetExtension(target);
        if (!(ext.Equals(".url", StringComparison.OrdinalIgnoreCase) || ext.Equals(".website", StringComparison.OrdinalIgnoreCase)) ||
            Thread.CurrentThread.GetApartmentState() == ApartmentState.STA)
            return ReadAtSize(target, pixels);
        Bitmap? result = null;
        var worker = new Thread(() => result = ReadAtSize(target, pixels)) { IsBackground = true, Name = "NexSpace icon (STA)" };
        worker.SetApartmentState(ApartmentState.STA);
        worker.Start();
        return worker.Join(TimeSpan.FromSeconds(5)) ? result : null;
    }

    /// <summary>Shell icon of a parsing name (a path or shell:AppsFolder\AUMID) at the requested size, with alpha.</summary>
    internal static Bitmap? ReadAtSize(string target, int pixels)
    {
        try { return ReadAtSizeCore(target, pixels); }
        catch (Exception e) when (e is ArgumentException or ExternalException or InvalidCastException or COMException) { return null; }
    }

    private static Bitmap? ReadAtSizeCore(string target, int pixels)
    {
        var iid = typeof(IShellItemImageFactory).GUID;
        if (SHCreateItemFromParsingName(target, 0, ref iid, out var factory) < 0 || factory is null) return null;
        try
        {
            // BiggerSizeOk | IconOnly. Request the Shell icon rather than document contents or thumbnails.
            if (factory.GetImage(new Size(pixels, pixels), 0x5, out var handle) < 0 || handle == 0) return null;
            try
            {
                // FromHbitmap drops straight alpha. Copy the 32-bit DIB into an owned ARGB bitmap.
                using var source = Image.FromHbitmap(handle);
                var dimensions = new Rectangle(0, 0, source.Width, source.Height);
                using var bitmap = new Bitmap(source.Width, source.Height, PixelFormat.Format32bppArgb);
                var data = bitmap.LockBits(dimensions, ImageLockMode.WriteOnly, bitmap.PixelFormat);
                bool copied;
                try
                {
                    var header = new BitmapHeader
                    {
                        Size = (uint)Marshal.SizeOf<BitmapHeader>(), Width = source.Width, Height = -source.Height,
                        Planes = 1, Bits = 32
                    };
                    var dc = GetDC(0);
                    try
                    {
                        copied = dc != 0 && GetDIBits(dc, handle, 0, (uint)source.Height, data.Scan0, ref header, 0) == source.Height;
                    }
                    finally { if (dc != 0) _ = ReleaseDC(0, dc); }
                }
                finally { bitmap.UnlockBits(data); }
                return copied ? bitmap.Clone(dimensions, PixelFormat.Format32bppArgb) : null;
            }
            finally { _ = DeleteObject(handle); }
        }
        finally { _ = Marshal.ReleaseComObject(factory); }
    }

    [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItemImageFactory
    {
        [PreserveSig] int GetImage(Size size, uint flags, out nint bitmap);
    }

    /// <summary>IImageList (commctrl). Only GetIcon is called; the earlier slots keep the vtable order.</summary>
    [ComImport, Guid("46EB5926-582E-4017-9FDF-E8998DAA0950"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IImageList
    {
        [PreserveSig] int Add(nint image, nint mask, out int index);
        [PreserveSig] int ReplaceIcon(int i, nint icon, out int index);
        [PreserveSig] int SetOverlayImage(int image, int overlay);
        [PreserveSig] int Replace(int i, nint image, nint mask);
        [PreserveSig] int AddMasked(nint image, int mask, out int index);
        [PreserveSig] int Draw(nint parameters);
        [PreserveSig] int Remove(int i);
        [PreserveSig] int GetIcon(int i, int flags, out nint icon);
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct ShellFileInfo
    {
        public nint Icon;
        public int Index;
        public uint Attributes;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string DisplayName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 80)] public string TypeName;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct BitmapHeader
    {
        public uint Size;
        public int Width, Height;
        public ushort Planes, Bits;
        public uint Compression, ImageSize;
        public int XResolution, YResolution;
        public uint Colors, Important;
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, EntryPoint = "SHGetFileInfoW")]
    private static extern nuint SHGetFileInfo(string path, uint attributes, out ShellFileInfo info, uint size, uint flags);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SHCreateItemFromParsingName(string path, nint bindContext, ref Guid iid, out IShellItemImageFactory? item);
    [DllImport("shell32.dll")]
    private static extern int SHGetImageList(int list, ref Guid iid, out IImageList? images);
    [DllImport("user32.dll")] private static extern bool DestroyIcon(nint icon);
    [DllImport("user32.dll")] private static extern nint GetDC(nint window);
    [DllImport("user32.dll")] private static extern int ReleaseDC(nint window, nint dc);
    [DllImport("gdi32.dll")] private static extern bool DeleteObject(nint bitmap);
    [DllImport("gdi32.dll")]
    private static extern int GetDIBits(nint dc, nint bitmap, uint first, uint count, nint buffer, ref BitmapHeader header, uint usage);
}
