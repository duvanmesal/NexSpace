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
        // 0.3.0-beta.2 · copies imported into NexSpace (<data>\imported\) are part of the library: back them up too,
        // each one verified by SHA-256 against its source.
        List<ImportedEntry> imported;
        try { imported = CopyImported(Path.Combine(root, "imported"), Path.Combine(pending, "imported")); }
        catch
        {
            // An incomplete backup is never left behind (only the new, unfinished folder is removed).
            try { Directory.Delete(pending, recursive: true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            throw;
        }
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
            imported = new { files = imported.Count, bytes = imported.Sum(f => f.Bytes), entries = imported },
        };
        File.WriteAllText(Path.Combine(pending, "manifest.json"), JsonSerializer.Serialize(manifest, new JsonSerializerOptions { WriteIndented = true }));
        Directory.Move(pending, folder);
        return JsonSerializer.Serialize(new { folder = Path.GetFileName(folder), manifest.sha256, manifest.bytes, manifest.userVersion, quickCheck = check, importedFiles = imported.Count });
    }

    public sealed record ImportedEntry(string Path, long Bytes, string Sha256);

    /// <summary>Copies the managed imports folder (if any) and verifies every copy; the source is only read.</summary>
    static List<ImportedEntry> CopyImported(string source, string target)
    {
        var entries = new List<ImportedEntry>();
        if (!Directory.Exists(source)) return entries;
        foreach (var file in Directory.EnumerateFiles(source, "*", SearchOption.AllDirectories).Order(StringComparer.Ordinal))
        {
            var relative = Path.GetRelativePath(source, file);
            var destination = Path.Combine(target, relative);
            Directory.CreateDirectory(Path.GetDirectoryName(destination)!);
            string expected;
            using (var input = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var output = new FileStream(destination, FileMode.CreateNew, FileAccess.Write, FileShare.None))
            using (var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256))
            {
                var buffer = new byte[81920];
                int read;
                while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                {
                    hash.AppendData(buffer, 0, read);
                    output.Write(buffer, 0, read);
                }
                expected = Convert.ToHexString(hash.GetHashAndReset());
            }
            string actual;
            using (var check = File.OpenRead(destination)) actual = Convert.ToHexString(SHA256.HashData(check));
            if (actual != expected) throw new InvalidDataException("La copia de un elemento importado no coincide.");
            File.SetLastWriteTimeUtc(destination, File.GetLastWriteTimeUtc(file));
            entries.Add(new ImportedEntry(relative.Replace('\\', '/'), new FileInfo(destination).Length, actual));
        }
        return entries;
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
