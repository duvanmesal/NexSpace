using NexSpace.Infrastructure;
using Xunit;

namespace NexSpace.IntegrationTests;

public sealed class LiveFolderTests : IDisposable
{
    readonly string root = Directory.CreateTempSubdirectory("NexSpace-live-").FullName;
    public void Dispose() => Directory.Delete(root, true);

    void Put(string name, int minutesAgo)
    {
        var path = Path.Combine(root, name);
        File.WriteAllText(path, "demo");
        var at = DateTime.UtcNow.AddMinutes(-minutesAgo);
        File.SetCreationTimeUtc(path, at);
        File.SetLastWriteTimeUtc(path, at);
    }

    [Fact]
    public void Lists_the_newest_first_and_only_of_this_folder()
    {
        Put("viejo.txt", 60); Put("nuevo.docx", 1); Put("medio.pdf", 10);
        var sub = Directory.CreateDirectory(Path.Combine(root, "Sub")).FullName;
        File.WriteAllText(Path.Combine(sub, "dentro.txt"), "demo");
        Directory.SetCreationTimeUtc(sub, DateTime.UtcNow.AddMinutes(-30));
        Directory.SetLastWriteTimeUtc(sub, DateTime.UtcNow.AddMinutes(-30));
        var (entries, total) = LiveFolder.List(root, 3);
        Assert.Equal(["nuevo.docx", "medio.pdf", "Sub"], entries.Select(e => e.Name));
        Assert.True(entries[2].Folder);
        Assert.Equal(4, total);
    }

    [Fact]
    public void Skips_hidden_and_unfinished_files()
    {
        Put("bien.txt", 1); Put("~$bien.docx", 1); Put("peli.mkv.crdownload", 1); Put("oculto.txt", 1);
        File.SetAttributes(Path.Combine(root, "oculto.txt"), FileAttributes.Hidden);
        Assert.Equal(["bien.txt"], LiveFolder.List(root, 10).Entries.Select(e => e.Name));
    }

    [Fact]
    public void An_old_file_that_has_just_arrived_is_new()
    {
        Put("ayer.txt", 60 * 24); Put("copiado.txt", 1);
        File.SetLastWriteTimeUtc(Path.Combine(root, "copiado.txt"), DateTime.UtcNow.AddDays(-400));
        Assert.Equal("copiado.txt", LiveFolder.List(root, 10).Entries[0].Name);
    }

    [Theory]
    [InlineData("..")] [InlineData(@"..\fuera.txt")] [InlineData(@"C:\Windows\notepad.exe")] [InlineData("a/b")] [InlineData("")] [InlineData(null)] [InlineData("no-existe.txt")]
    public void A_child_is_only_a_name_of_this_folder(string? name)
    {
        Put("si.txt", 1);
        Assert.Null(LiveFolder.Child(root, name));
        Assert.Equal(Path.Combine(root, "si.txt"), LiveFolder.Child(root, "si.txt"));
    }
}
