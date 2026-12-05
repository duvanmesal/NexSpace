using System.Globalization;
using System.Text;

namespace NexSpace.Domain;

/// <summary>Deterministic, locale-independent classification of a reference. Metadata only; never touches the disk.</summary>
public enum ItemCategory { Folder, Application, Game, Shortcut, Document, Image, Media, Archive, System, Other }

/// <summary>The four coarse groups the user sees in "Por tipo".</summary>
public enum ItemTypeGroup { Folders, Applications, Games, Files }

public static class ItemCatalog
{
    static readonly HashSet<string> Documents = new(StringComparer.OrdinalIgnoreCase)
        { ".txt", ".md", ".pdf", ".doc", ".docx", ".odt", ".rtf", ".xls", ".xlsx", ".csv", ".ppt", ".pptx", ".json", ".xml" };
    static readonly HashSet<string> Images = new(StringComparer.OrdinalIgnoreCase)
        { ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".svg", ".ico", ".heic", ".psd" };
    static readonly HashSet<string> Media = new(StringComparer.OrdinalIgnoreCase)
        { ".mp3", ".wav", ".flac", ".ogg", ".m4a", ".mp4", ".mkv", ".avi", ".mov", ".webm" };
    static readonly HashSet<string> Archives = new(StringComparer.OrdinalIgnoreCase)
        { ".zip", ".7z", ".rar", ".tar", ".gz", ".iso" };
    static readonly HashSet<string> Programs = new(StringComparer.OrdinalIgnoreCase)
        { ".exe", ".msi", ".bat", ".cmd", ".appref-ms" };
    static readonly string[] GameMarkers =
        ["\\steamapps\\", "\\epic games\\", "\\gog galaxy\\", "\\gog games\\", "\\riot games\\", "\\battle.net\\", "\\games\\", "\\juegos\\", "steam://", "com.epicgames.launcher:"];

    public static string Extension(ContainerItemReference item) =>
        item.Kind is ContainerItemKind.Folder or ContainerItemKind.SystemResource
            ? ""
            : SafeExtension(item.Target).ToLowerInvariant();

    static string SafeExtension(string target)
    {
        try { return Path.GetExtension(target); } catch (ArgumentException) { return ""; }
    }

    public static bool LooksLikeGame(ContainerItemReference item)
    {
        var haystack = item.Target.Replace('/', '\\');
        return GameMarkers.Any(m => haystack.Contains(m, StringComparison.OrdinalIgnoreCase));
    }

    public static ItemCategory Classify(ContainerItemReference item)
    {
        if (item.Kind == ContainerItemKind.Folder) return ItemCategory.Folder;
        if (item.Kind == ContainerItemKind.SystemResource) return ItemCategory.System;
        if (LooksLikeGame(item)) return ItemCategory.Game;
        var ext = Extension(item);
        if (item.Kind == ContainerItemKind.Application || Programs.Contains(ext)) return ItemCategory.Application;
        if (item.Kind == ContainerItemKind.Shortcut || ext is ".lnk" or ".url") return ItemCategory.Shortcut;
        if (Documents.Contains(ext)) return ItemCategory.Document;
        if (Images.Contains(ext)) return ItemCategory.Image;
        if (Media.Contains(ext)) return ItemCategory.Media;
        if (Archives.Contains(ext)) return ItemCategory.Archive;
        return ItemCategory.Other;
    }

    public static ItemTypeGroup GroupOf(ItemCategory category) => category switch
    {
        ItemCategory.Folder => ItemTypeGroup.Folders,
        ItemCategory.Application or ItemCategory.System => ItemTypeGroup.Applications,
        ItemCategory.Game => ItemTypeGroup.Games,
        _ => ItemTypeGroup.Files
    };

    public static string Label(ItemCategory category) => category switch
    {
        ItemCategory.Folder => "Carpeta",
        ItemCategory.Application => "Aplicación",
        ItemCategory.Game => "Juego",
        ItemCategory.Shortcut => "Acceso directo",
        ItemCategory.Document => "Documento",
        ItemCategory.Image => "Imagen",
        ItemCategory.Media => "Multimedia",
        ItemCategory.Archive => "Archivo comprimido",
        ItemCategory.System => "Sistema",
        _ => "Archivo"
    };

    public static string Label(ItemTypeGroup group) => group switch
    {
        ItemTypeGroup.Folders => "Carpetas",
        ItemTypeGroup.Applications => "Aplicaciones",
        ItemTypeGroup.Games => "Juegos",
        _ => "Archivos"
    };

    /// <summary>Lower-case, accent-free form used for matching and sorting.</summary>
    public static string Fold(string? text)
    {
        if (string.IsNullOrEmpty(text)) return "";
        var decomposed = text.Normalize(NormalizationForm.FormD);
        var builder = new StringBuilder(decomposed.Length);
        foreach (var c in decomposed)
            if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark) builder.Append(c);
        return builder.ToString().ToLowerInvariant();
    }

    /// <summary>Natural comparison: "Doc2" sorts before "Doc10". Ordinal on folded text, so it never depends on the machine culture.</summary>
    public static int NaturalCompare(string? a, string? b)
    {
        var x = Fold(a); var y = Fold(b);
        int i = 0, j = 0;
        while (i < x.Length && j < y.Length)
        {
            if (char.IsDigit(x[i]) && char.IsDigit(y[j]))
            {
                int si = i, sj = j;
                while (i < x.Length && char.IsDigit(x[i])) i++;
                while (j < y.Length && char.IsDigit(y[j])) j++;
                var nx = x.AsSpan(si, i - si).TrimStart('0');
                var ny = y.AsSpan(sj, j - sj).TrimStart('0');
                if (nx.Length != ny.Length) return nx.Length < ny.Length ? -1 : 1;
                var cmp = nx.CompareTo(ny, StringComparison.Ordinal);
                if (cmp != 0) return cmp < 0 ? -1 : 1;
            }
            else
            {
                if (x[i] != y[j]) return x[i] < y[j] ? -1 : 1;
                i++; j++;
            }
        }
        return (x.Length - i).CompareTo(y.Length - j);
    }
}
