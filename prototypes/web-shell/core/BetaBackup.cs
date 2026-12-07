using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Data.Sqlite;

/// <summary>
/// Release Ready 0.3.0: consistent SQLite backups of the beta library before an update or the first
/// start of a different version. Uses SQLite's online backup API (a single-step copy under a read
/// transaction), never a raw copy of a file that may be open. The copy lives in the data directory
/// (<c>backups\</c>), outside the installation folder, so installing or uninstalling never touches it.
/// Backups are never deleted automatically.
/// </summary>
static partial class BetaBackup
{
    [GeneratedRegex("^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$")]
    private static partial Regex VersionPattern();

    static readonly string[] Reasons = ["pre-update", "version-change"];

    public static string Create(string root, string from, string to, string reason)
    {
        root = Path.GetFullPath(root);
        if (!VersionPattern().IsMatch(from) || !VersionPattern().IsMatch(to) || !Reasons.Contains(reason))
            throw new ArgumentException("Parámetros de copia de seguridad inválidos.");
        var db = Path.Combine(root, "floating.db");
        if (!File.Exists(db))
            return JsonSerializer.Serialize(new { skipped = "no-database" });
        var backups = Directory.CreateDirectory(Path.Combine(root, "backups")).FullName;
        var created = DateTimeOffset.UtcNow;
        var name = $"{created:yyyyMMdd'T'HHmmss'Z'}-{reason}-{from.Replace('+', '_')}-to-{to.Replace('+', '_')}";
        var folder = Path.Combine(backups, name);
        for (int i = 2; Directory.Exists(folder); i++) folder = Path.Combine(backups, $"{name}-{i}");
        var pending = folder + ".partial";
        Directory.CreateDirectory(pending);
        var copy = Path.Combine(pending, "floating.db");
        long userVersion;
        string check;
        using (var source = Open(db, SqliteOpenMode.ReadOnly))
        using (var target = Open(copy, SqliteOpenMode.ReadWriteCreate))
        {
            source.Open();
            target.Open();
            source.BackupDatabase(target);
            using var command = target.CreateCommand();
            command.CommandText = "PRAGMA quick_check";
            check = Convert.ToString(command.ExecuteScalar()) ?? "";
            command.CommandText = "PRAGMA user_version";
            userVersion = (long)command.ExecuteScalar()!;
        }
        if (check != "ok")
            throw new InvalidDataException("La copia de seguridad no superó quick_check.");
        string sha;
        using (var stream = File.OpenRead(copy)) sha = Convert.ToHexString(SHA256.HashData(stream));
        var manifest = new
        {
            kind = "nexspace-sqlite-backup",
            method = "sqlite-online-backup-api",
            reason,
            fromVersion = from,
            toVersion = to,
            createdUtc = created.ToString("O"),
            source = "floating.db",
            file = "floating.db",
            bytes = new FileInfo(copy).Length,
            sha256 = sha,
            userVersion,
            quickCheck = check,
        };
        File.WriteAllText(Path.Combine(pending, "manifest.json"), JsonSerializer.Serialize(manifest, new JsonSerializerOptions { WriteIndented = true }));
        Directory.Move(pending, folder);
        return JsonSerializer.Serialize(new { folder = Path.GetFileName(folder), manifest.sha256, manifest.bytes, manifest.userVersion, quickCheck = check });
    }

    /// <summary>
    /// First start of a different version on an existing library: back it up before any migration.
    /// The marker is written only after the library opened correctly with this version.
    /// </summary>
    public static void BeforeVersionChange(string root, string version, out Action commit)
    {
        var marker = Path.Combine(root, "app-version.json");
        string? previous = null;
        if (File.Exists(marker))
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(marker));
            previous = doc.RootElement.TryGetProperty("version", out var v) ? v.GetString() : null;
        }
        commit = () => { };
        if (previous == version) return;
        if (File.Exists(Path.Combine(root, "floating.db")))
            Create(root, previous is not null && VersionPattern().IsMatch(previous) ? previous : "anterior", version, "version-change");
        commit = () =>
        {
            var pending = marker + ".tmp";
            File.WriteAllText(pending, JsonSerializer.Serialize(new { version, previous, changedUtc = DateTimeOffset.UtcNow.ToString("O") }));
            File.Move(pending, marker, overwrite: true);
        };
    }

    static SqliteConnection Open(string path, SqliteOpenMode mode) => new(new SqliteConnectionStringBuilder
        { DataSource = path, Mode = mode, Pooling = false, DefaultTimeout = 30 }.ToString());
}
