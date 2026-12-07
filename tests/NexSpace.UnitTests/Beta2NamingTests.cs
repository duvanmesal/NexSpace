using NexSpace.Application;

namespace NexSpace.UnitTests;

/// <summary>0.3.0-beta.2 · friendly program names come only from trustworthy version information.</summary>
public sealed class Beta2NamingTests
{
    [Theory]
    [InlineData("Plutonium Launcher", "plutonium.exe", "Plutonium Launcher")]
    [InlineData("  Roblox Studio  ", "RobloxStudioBeta.exe", "Roblox Studio")]
    [InlineData("", "plutonium.exe", null)]
    [InlineData(null, "plutonium.exe", null)]
    [InlineData("Launcher", "game.exe", null)]
    [InlineData("Application", "game.exe", null)]
    [InlineData("1.0.0.0", "game.exe", null)]
    [InlineData("game.exe", "game.exe", null)]
    [InlineData(@"C:\evil\path", "game.exe", null)]
    [InlineData("A description that is far too long to be a sensible label for a tile", "game.exe", null)]
    public void Friendly_names_reject_empty_generic_long_and_unsafe_values(string? description, string file, string? expected) =>
        Assert.Equal(expected, ReferenceNames.Friendly(description, file));
}
