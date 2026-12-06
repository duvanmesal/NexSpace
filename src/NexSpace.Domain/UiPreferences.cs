using System.Text.RegularExpressions;

namespace NexSpace.Domain;

/// <summary>
/// Presentation choices shared by every NexSpace surface. Stored inside the versioned workspace document;
/// documents written before this record existed deserialize to <see cref="Default"/> (no schema migration needed).
/// </summary>
public sealed partial record UiPreferences(string Material, string Motion, string Accent, string TileSize, string SearchShortcut, string GlobalSearchShortcut)
{
    public static UiPreferences Default => new("glass", "system", "system", "comfortable", "Ctrl+F", "Ctrl+Shift+F");

    /// <summary>
    /// Liquid Glass 3.1 appearance document (presets, overrides, visual profiles) as versioned JSON. The UI owns
    /// its schema and repairs any value on read (src/engine/look.ts); the domain only guarantees it is empty or a
    /// bounded JSON object, so a damaged document can never break loading the workspace.
    /// </summary>
    public string Look { get; init; } = "";

    public const int MaxLookLength = 60_000;

    public static bool IsAllowedLook(string? look)
    {
        if (look is null) return false;
        if (look.Length == 0) return true;
        if (look.Length > MaxLookLength) return false;
        try
        {
            using var document = System.Text.Json.JsonDocument.Parse(look, new System.Text.Json.JsonDocumentOptions { MaxDepth = 8 });
            return document.RootElement.ValueKind == System.Text.Json.JsonValueKind.Object;
        }
        catch (System.Text.Json.JsonException)
        {
            return false;
        }
    }

    public static readonly IReadOnlySet<string> Materials = new HashSet<string> { "native", "glass", "reinforced", "solid", "system" };
    public static readonly IReadOnlySet<string> Motions = new HashSet<string> { "system", "reduced", "full" };
    public static readonly IReadOnlySet<string> TileSizes = new HashSet<string> { "compact", "comfortable", "large" };

    [GeneratedRegex("^(Ctrl\\+)?(Shift\\+)?(Alt\\+)?([A-Z0-9]|F([1-9]|1[0-2]))$")]
    private static partial Regex ShortcutPattern();

    /// <summary>Shortcuts must contain a modifier or be a function key, and may not collide with Windows-reserved chords.</summary>
    public static bool IsAllowedShortcut(string? shortcut)
    {
        if (shortcut is null || !ShortcutPattern().IsMatch(shortcut)) return false;
        var key = shortcut[(shortcut.LastIndexOf('+') + 1)..];
        var hasModifier = shortcut.Contains('+');
        if (!hasModifier && !(key.Length > 1 && key[0] == 'F')) return false;
        // Ctrl+Alt is AltGr on many keyboards; Alt+F4 / Alt+Tab-style chords belong to Windows.
        if (shortcut.Contains("Ctrl+") && shortcut.Contains("Alt+") && !shortcut.Contains("Shift+")) return false;
        return shortcut is not ("Alt+F4" or "Ctrl+W" or "Ctrl+Alt+Shift+Home");
    }

    public static bool IsAllowedAccent(string? accent) =>
        accent == "system" || (accent is not null && HexAccent().IsMatch(accent));

    [GeneratedRegex("^#[0-9A-Fa-f]{6}$")]
    private static partial Regex HexAccent();

    public static UiPreferences Validate(UiPreferences? value)
    {
        value ??= Default;
        if (value.Look is null) value = value with { Look = "" }; // documents from before Liquid Glass 3.1
        if (!Materials.Contains(value.Material) || !Motions.Contains(value.Motion) || !TileSizes.Contains(value.TileSize) ||
            !IsAllowedAccent(value.Accent) || !IsAllowedShortcut(value.SearchShortcut) || !IsAllowedShortcut(value.GlobalSearchShortcut) ||
            value.SearchShortcut == value.GlobalSearchShortcut || !IsAllowedLook(value.Look))
            throw new ArgumentException("Preferencias de interfaz no válidas.");
        return value;
    }
}
