using NexSpace.Application;
using NexSpace.Domain;

namespace NexSpace.UnitTests;

public sealed class ItemCatalogTests
{
    static ContainerItemReference Item(string name, string target, ContainerItemKind kind = ContainerItemKind.File, int order = 0, DateTimeOffset? added = null) =>
        new(Guid.NewGuid(), kind, target, target.ToUpperInvariant(), name, order, added ?? DateTimeOffset.UnixEpoch);

    [Theory]
    [InlineData(@"C:\Docs\informe.PDF", ContainerItemKind.File, ItemCategory.Document)]
    [InlineData(@"C:\Pics\foto.jpg", ContainerItemKind.File, ItemCategory.Image)]
    [InlineData(@"C:\Tools\app.exe", ContainerItemKind.Application, ItemCategory.Application)]
    [InlineData(@"C:\Tools\setup.msi", ContainerItemKind.File, ItemCategory.Application)]
    [InlineData(@"C:\Menu\acceso.lnk", ContainerItemKind.Shortcut, ItemCategory.Shortcut)]
    [InlineData(@"C:\Pics", ContainerItemKind.Folder, ItemCategory.Folder)]
    [InlineData(@"C:\Program Files (x86)\Steam\steamapps\common\Hades\Hades.exe", ContainerItemKind.Application, ItemCategory.Game)]
    [InlineData(@"C:\Backup\todo.zip", ContainerItemKind.File, ItemCategory.Archive)]
    [InlineData(@"C:\Backup\sin-extension", ContainerItemKind.File, ItemCategory.Other)]
    public void Classify_is_deterministic(string target, ContainerItemKind kind, ItemCategory expected) =>
        Assert.Equal(expected, ItemCatalog.Classify(Item("x", target, kind)));

    [Fact]
    public void System_resources_group_with_applications() =>
        Assert.Equal(ItemTypeGroup.Applications, ItemCatalog.GroupOf(ItemCatalog.Classify(Item("Configuración", "ms-settings:", ContainerItemKind.SystemResource))));

    [Fact]
    public void Fold_removes_accents_and_case() => Assert.Equal("musica y canciones", ItemCatalog.Fold("MÚSICA y Canciónes".Replace("Canciónes", "Canciones")));

    [Theory]
    [InlineData("Doc2", "Doc10", -1)]
    [InlineData("Doc10", "Doc2", 1)]
    [InlineData("álbum", "Zeta", -1)]
    [InlineData("a", "A", 0)]
    [InlineData("007", "7", 0)]
    public void NaturalCompare_orders_numbers_numerically(string a, string b, int sign) =>
        Assert.Equal(sign, Math.Sign(ItemCatalog.NaturalCompare(a, b)));
}

public sealed class ItemSearchTests
{
    static ContainerItemReference Item(string name, string target, ContainerItemKind kind = ContainerItemKind.File) =>
        new(Guid.NewGuid(), kind, target, target.ToUpperInvariant(), name, 0, DateTimeOffset.UnixEpoch);

    static readonly ContainerItemReference[] Library =
    [
        Item("Informe anual", @"C:\Docs\informe-anual.pdf"),
        Item("Fotos de viaje", @"C:\Pics\viaje", ContainerItemKind.Folder),
        Item("Calculadora", @"C:\Tools\calc.exe", ContainerItemKind.Application),
        Item("Presentación", @"C:\Docs\Presentación.pptx"),
        Item("Notas.txt", @"C:\Docs\notas.txt"),
    ];

    [Theory]
    [InlineData("Juegos", "juegos", true)]
    [InlineData("Juegos", "JUE", true)]
    [InlineData("Música y vídeo", "musica video", true)]
    [InlineData("Juegos de mesa", "mesa", true)]
    [InlineData("Juegos", "mesa", false)]
    [InlineData("Juegos", "", false)]
    [InlineData("", "juegos", false)]
    public void ScoreName_matches_every_token_ignoring_case_and_accents(string name, string query, bool matches) =>
        Assert.Equal(matches, ItemSearch.ScoreName(name, query) > 0);

    [Fact]
    public void ScoreName_ranks_exact_then_prefix_then_word_start_then_substring()
    {
        var exact = ItemSearch.ScoreName("juegos", "juegos");
        var prefix = ItemSearch.ScoreName("juegos de mesa", "juegos");
        var word = ItemSearch.ScoreName("mis juegos", "juegos");
        var inside = ItemSearch.ScoreName("minijuegos", "juegos");
        Assert.True(exact > prefix && prefix > word && word > inside && inside > 0);
    }

    [Fact]
    public void Empty_query_matches_nothing() => Assert.Empty(ItemSearch.Run(Library, "   "));

    [Fact]
    public void Matches_across_every_page_and_reports_original_position()
    {
        var many = Enumerable.Range(0, 100).Select(i => Item("Archivo " + i, $@"C:\Data\f{i}.txt")).Append(Item("Tesoro escondido", @"C:\Data\tesoro.txt")).ToArray();
        var hit = Assert.Single(ItemSearch.Run(many, "tesoro"));
        Assert.Equal(100, hit.Index);
    }

    [Fact]
    public void Search_ignores_accents_and_case() => Assert.Contains(ItemSearch.Run(Library, "PRESENTACION"), h => h.Item.DisplayName == "Presentación");

    [Fact]
    public void Matches_extension_and_category()
    {
        Assert.Equal("Informe anual", Assert.Single(ItemSearch.Run(Library, ".pdf")).Item.DisplayName);
        Assert.Equal("Calculadora", Assert.Single(ItemSearch.Run(Library, "aplicación")).Item.DisplayName);
        Assert.Equal("Fotos de viaje", Assert.Single(ItemSearch.Run(Library, "carpeta")).Item.DisplayName);
    }

    [Fact]
    public void Every_token_must_match() => Assert.Empty(ItemSearch.Run(Library, "informe viaje"));

    [Fact]
    public void Prefix_outranks_substring_and_ties_keep_original_order()
    {
        var items = new[] { Item("Reinformes", @"C:\a\x1.txt"), Item("Informe b", @"C:\a\x2.txt"), Item("Informe a", @"C:\a\x3.txt") };
        var hits = ItemSearch.Run(items, "informe");
        Assert.Equal(["Informe b", "Informe a", "Reinformes"], hits.Select(h => h.Item.DisplayName));
    }

    [Fact]
    public void Query_is_length_bounded() => Assert.True(ItemSearch.Tokens(new string('a', 5000))[0].Length <= ItemSearch.MaximumQueryLength);

    [Fact]
    public void Large_library_search_is_fast()
    {
        var items = Enumerable.Range(0, 20000).Select(i => Item($"Elemento número {i}", $@"C:\Big\dir{i % 50}\file{i}.dat")).ToArray();
        var clock = System.Diagnostics.Stopwatch.StartNew();
        var hits = ItemSearch.Run(items, "numero 19999");
        clock.Stop();
        Assert.Single(hits);
        Assert.True(clock.ElapsedMilliseconds < 1500, $"Búsqueda con 20 000 referencias tardó {clock.ElapsedMilliseconds} ms.");
    }
}

public sealed class ItemOrganizerTests
{
    static ContainerItemReference Item(string name, string target, ContainerItemKind kind, int order, int addedDay = 0) =>
        new(Guid.NewGuid(), kind, target, target.ToUpperInvariant(), name, order, DateTimeOffset.UnixEpoch.AddDays(addedDay));

    static ContainerItemReference[] Sample() =>
    [
        Item("zeta.txt", @"C:\A\zeta.txt", ContainerItemKind.File, 0, 5),
        Item("Doc10.txt", @"C:\A\Doc10.txt", ContainerItemKind.File, 1, 3),
        Item("Proyectos", @"C:\A\Proyectos", ContainerItemKind.Folder, 2, 1),
        Item("Doc2.txt", @"C:\A\Doc2.txt", ContainerItemKind.File, 3, 4),
        Item("Editor", @"C:\Tools\Editor.exe", ContainerItemKind.Application, 4, 2),
        Item("Hades", @"C:\Steam\steamapps\common\Hades.exe", ContainerItemKind.Application, 5, 6),
    ];

    static IEnumerable<string> Names(IReadOnlyList<ContainerItemReference> source, OrganizePlan plan) =>
        plan.Order.Select(id => source.First(i => i.Id == id).DisplayName);

    [Fact]
    public void Name_ascending_uses_natural_order()
    {
        var items = Sample();
        Assert.Equal(["Doc2.txt", "Doc10.txt", "Editor", "Hades", "Proyectos", "zeta.txt"], Names(items, ItemOrganizer.Plan(items, OrganizeMode.NameAscending)));
    }

    [Fact]
    public void Name_descending_is_the_reverse_of_ascending()
    {
        var items = Sample();
        Assert.Equal(Names(items, ItemOrganizer.Plan(items, OrganizeMode.NameAscending)).Reverse(), Names(items, ItemOrganizer.Plan(items, OrganizeMode.NameDescending)));
    }

    [Fact]
    public void Type_puts_folders_then_apps_then_games_then_files()
    {
        var items = Sample();
        Assert.Equal(["Proyectos", "Editor", "Hades", "Doc2.txt", "Doc10.txt", "zeta.txt"], Names(items, ItemOrganizer.Plan(items, OrganizeMode.Type)));
    }

    [Fact]
    public void Added_orders_by_date_of_incorporation()
    {
        var items = Sample();
        Assert.Equal(["Proyectos", "Editor", "Doc10.txt", "Doc2.txt", "zeta.txt", "Hades"], Names(items, ItemOrganizer.Plan(items, OrganizeMode.Added)));
    }

    [Fact]
    public void Equal_keys_keep_a_stable_order_regardless_of_input_order()
    {
        var a = Item("Mismo", @"C:\1\Mismo.txt", ContainerItemKind.File, 0);
        var b = Item("Mismo", @"C:\2\Mismo.txt", ContainerItemKind.File, 1);
        var c = Item("Mismo", @"C:\3\Mismo.txt", ContainerItemKind.File, 2);
        var first = ItemOrganizer.Plan([a, b, c], OrganizeMode.NameAscending).Order;
        var second = ItemOrganizer.Plan([c, a, b], OrganizeMode.NameAscending).Order;
        Assert.Equal(first, second);
        Assert.Equal([a.Id, b.Id, c.Id], first);
    }

    [Theory]
    [InlineData(OrganizeMode.NameAscending)] [InlineData(OrganizeMode.NameDescending)] [InlineData(OrganizeMode.Type)]
    [InlineData(OrganizeMode.Added)] [InlineData(OrganizeMode.Category)] [InlineData(OrganizeMode.Smart)]
    public void Every_mode_is_a_permutation_with_explanations_and_is_idempotent(OrganizeMode mode)
    {
        var items = Sample();
        var plan = ItemOrganizer.Plan(items, mode, 4);
        Assert.Equal(items.Select(i => i.Id).OrderBy(i => i), plan.Order.OrderBy(i => i));
        Assert.NotEmpty(plan.Rules);
        var again = items.Select(i => i with { SortOrder = Array.IndexOf(plan.Order.ToArray(), i.Id) }).ToArray();
        Assert.Equal(plan.Order, ItemOrganizer.Plan(again, mode, 4).Order);
    }

    [Fact]
    public void Smart_groups_same_type_and_keeps_same_folder_together()
    {
        var items = new[]
        {
            Item("b", @"C:\X\b.txt", ContainerItemKind.File, 0), Item("Carpeta", @"C:\X\Carpeta", ContainerItemKind.Folder, 1),
            Item("a", @"C:\Y\a.txt", ContainerItemKind.File, 2), Item("c", @"C:\X\c.txt", ContainerItemKind.File, 3),
        };
        var names = Names(items, ItemOrganizer.Plan(items, OrganizeMode.Smart)).ToArray();
        Assert.Equal("Carpeta", names[0]);
        Assert.Equal(["b", "c", "a"], names[1..]);
    }

    [Fact]
    public void Smart_does_not_split_small_groups_across_pages_when_a_filler_fits()
    {
        // capacity 4: folders(3) + games(3) would straddle page 1; a one-item file group fills the gap instead.
        var items = new[]
        {
            Item("F1", @"C:\f\F1", ContainerItemKind.Folder, 0), Item("F2", @"C:\f\F2", ContainerItemKind.Folder, 1), Item("F3", @"C:\f\F3", ContainerItemKind.Folder, 2),
            Item("G1", @"C:\Games\G1.exe", ContainerItemKind.Application, 3), Item("G2", @"C:\Games\G2.exe", ContainerItemKind.Application, 4), Item("G3", @"C:\Games\G3.exe", ContainerItemKind.Application, 5),
            Item("nota", @"C:\n\nota.txt", ContainerItemKind.File, 6),
        };
        var plan = ItemOrganizer.Plan(items, OrganizeMode.Smart, 4);
        var names = Names(items, plan).ToArray();
        Assert.Equal(["F1", "F2", "F3", "nota", "G1", "G2", "G3"], names);
        Assert.Contains(plan.Rules, r => r.Contains("no se parten"));
    }

    [Fact]
    public void Reconcile_never_loses_or_duplicates_references()
    {
        Guid a = Guid.NewGuid(), b = Guid.NewGuid(), c = Guid.NewGuid(), stranger = Guid.NewGuid();
        var result = ItemOrganizer.Reconcile([a, b, c], [c, stranger, c, a]);
        Assert.Equal([c, a, b], result);
    }

    [Theory]
    [InlineData(0, new[] { 2, 0, 1, 3 })]
    [InlineData(3, new[] { 0, 1, 3, 2 })]
    [InlineData(99, new[] { 0, 1, 3, 2 })]
    [InlineData(-5, new[] { 2, 0, 1, 3 })]
    public void MoveTo_clamps_and_preserves_the_rest(int index, int[] expected)
    {
        var ids = Enumerable.Range(0, 4).Select(_ => Guid.NewGuid()).ToArray();
        var moved = ItemOrganizer.MoveTo(ids, ids[2], index);
        Assert.Equal(expected.Select(i => ids[i]), moved);
    }

    [Fact]
    public void TryParse_accepts_only_known_modes()
    {
        Assert.True(ItemOrganizer.TryParse("smart", out var mode));
        Assert.Equal(OrganizeMode.Smart, mode);
        Assert.False(ItemOrganizer.TryParse("rm -rf", out _));
        Assert.False(ItemOrganizer.TryParse(null, out _));
    }

    [Fact]
    public void Planning_a_large_library_is_fast()
    {
        var items = Enumerable.Range(0, 20000).Select(i => Item($"Elemento {i * 7919 % 20000}", $@"C:\Big\d{i % 40}\f{i}.dat", ContainerItemKind.File, i)).ToArray();
        var clock = System.Diagnostics.Stopwatch.StartNew();
        var plan = ItemOrganizer.Plan(items, OrganizeMode.Smart, 12);
        clock.Stop();
        Assert.Equal(20000, plan.Order.Distinct().Count());
        Assert.True(clock.ElapsedMilliseconds < 3000, $"Organizar 20 000 referencias tardó {clock.ElapsedMilliseconds} ms.");
    }
}

public sealed class UiPreferencesTests
{
    [Fact]
    public void Defaults_validate() => Assert.Equal(UiPreferences.Default, UiPreferences.Validate(UiPreferences.Default));

    [Theory]
    [InlineData("Ctrl+F", true)] [InlineData("Ctrl+Shift+F", true)] [InlineData("F3", true)]
    [InlineData("Ctrl+Alt+F", false)] [InlineData("F", false)] [InlineData("Alt+F4", false)] [InlineData("ctrl+f", false)] [InlineData("", false)]
    public void Shortcuts_avoid_altgr_and_windows_chords(string shortcut, bool allowed) => Assert.Equal(allowed, UiPreferences.IsAllowedShortcut(shortcut));

    [Fact]
    public void Rejects_unknown_material_bad_accent_and_duplicate_shortcuts()
    {
        Assert.Throws<ArgumentException>(() => UiPreferences.Validate(UiPreferences.Default with { Material = "neon" }));
        Assert.Throws<ArgumentException>(() => UiPreferences.Validate(UiPreferences.Default with { Accent = "red; background:url(x)" }));
        Assert.Throws<ArgumentException>(() => UiPreferences.Validate(UiPreferences.Default with { GlobalSearchShortcut = "Ctrl+F" }));
        Assert.Equal("#336699", UiPreferences.Validate(UiPreferences.Default with { Accent = "#336699" }).Accent);
    }

    [Fact]
    public void Workspace_json_written_before_ui_preferences_existed_still_loads()
    {
        var legacy = System.Text.Json.JsonSerializer.Serialize(NexWorkspace.Empty);
        var node = System.Text.Json.Nodes.JsonNode.Parse(legacy)!.AsObject();
        node.Remove("Ui");
        var loaded = System.Text.Json.JsonSerializer.Deserialize<NexWorkspace>(node.ToJsonString())!;
        Assert.Equal(UiPreferences.Default, loaded.Ui);
        Assert.Equal(UiPreferences.Default, WorkspaceRules.Validate(loaded).Ui);
    }
}

public sealed class UiPreferencesLookTests
{
    [Fact]
    public void Look_defaults_to_empty_and_round_trips_through_the_workspace_json()
    {
        Assert.Equal("", UiPreferences.Default.Look);
        var look = "{\"v\":1,\"preset\":\"frosted\",\"containers\":{\"c1\":{\"iconSize\":48}}}";
        var workspace = NexWorkspace.Empty with { Ui = UiPreferences.Default with { Look = look } };
        var json = System.Text.Json.JsonSerializer.Serialize(workspace);
        var loaded = System.Text.Json.JsonSerializer.Deserialize<NexWorkspace>(json)!;
        Assert.Equal(look, WorkspaceRules.Validate(loaded).Ui.Look);
    }

    [Theory]
    [InlineData("[1,2]")] [InlineData("\"text\"")] [InlineData("{broken")] [InlineData("{\"a\":{\"b\":{\"c\":{\"d\":{\"e\":{\"f\":{\"g\":{\"h\":{\"i\":1}}}}}}}}}")]
    public void Rejects_documents_that_are_not_a_bounded_json_object(string look) =>
        Assert.Throws<ArgumentException>(() => UiPreferences.Validate(UiPreferences.Default with { Look = look }));

    [Fact]
    public void Rejects_oversized_documents() =>
        Assert.Throws<ArgumentException>(() => UiPreferences.Validate(UiPreferences.Default with { Look = "{\"x\":\"" + new string('a', UiPreferences.MaxLookLength) + "\"}" }));

    [Fact]
    public void Preferences_json_without_look_still_loads()
    {
        var node = System.Text.Json.Nodes.JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(UiPreferences.Default))!.AsObject();
        node.Remove("Look");
        var loaded = System.Text.Json.JsonSerializer.Deserialize<UiPreferences>(node.ToJsonString())!;
        Assert.Equal(UiPreferences.Default, UiPreferences.Validate(loaded));
    }
}

public sealed class UiPreferencesMaterialTests
{
    [Theory]
    [InlineData("native")] [InlineData("glass")] [InlineData("reinforced")] [InlineData("solid")] [InlineData("system")]
    public void Every_documented_material_is_accepted(string material) =>
        Assert.Equal(material, UiPreferences.Validate(UiPreferences.Default with { Material = material }).Material);
}
