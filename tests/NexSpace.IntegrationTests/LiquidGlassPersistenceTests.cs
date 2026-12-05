using Microsoft.Data.Sqlite;
using NexSpace.Application;
using NexSpace.Domain;
using NexSpace.Infrastructure;

namespace NexSpace.IntegrationTests;

public sealed class LiquidGlassPersistenceTests : IDisposable
{
    readonly string root = Path.Combine(Path.GetTempPath(), "NexSpace-Integration-" + Guid.NewGuid().ToString("N"));
    readonly string db;
    readonly ContainerService containers;
    readonly WorkspaceService workspace;
    readonly ReorganizationService reorg;
    readonly LibrarySearchService search;

    sealed class NullLog : IEventLog { public void Write(string name, string detail, string? extra = null) { } }

    public LiquidGlassPersistenceTests()
    {
        Directory.CreateDirectory(root);
        db = Path.Combine(root, "lg.db");
        containers = new(new SqliteContainerRepository(db));
        workspace = new(new SqliteWorkspaceRepository(db), containers, new NullLog());
        reorg = new(containers, workspace);
        search = new(containers, workspace);
    }

    public void Dispose() { SqliteConnection.ClearAllPools(); try { Directory.Delete(root, true); } catch (IOException) { } }

    Guid Fill(string name, params string[] names)
    {
        var container = containers.Create(name).Value!;
        foreach (var n in names) Assert.True(containers.AddReference(container.Id, ContainerItemKind.File, Path.Combine(root, n + ".txt"), n).Succeeded);
        return container.Id;
    }

    static string[] Order(NexContainer c) => c.Items.OrderBy(i => i.SortOrder).Select(i => i.DisplayName).ToArray();

    [Fact]
    public void Reorder_persists_across_a_fresh_repository_and_never_touches_originals()
    {
        var original = Path.Combine(root, "c.txt");
        File.WriteAllText(original, "intacto");
        var id = Fill("Docs", "b", "c", "a");
        var order = containers.Get(id)!.Items.OrderBy(i => i.DisplayName).Select(i => i.Id).ToArray();
        Assert.True(containers.ReorderReferences(id, order).Succeeded);
        var reopened = new ContainerService(new SqliteContainerRepository(db));
        Assert.Equal(["a", "b", "c"], Order(reopened.Get(id)!));
        Assert.Equal("intacto", File.ReadAllText(original));
        Assert.Equal(new[] { 0, 1, 2 }, reopened.Get(id)!.Items.Select(i => i.SortOrder).OrderBy(x => x));
    }

    [Fact]
    public void Apply_preview_undo_roundtrip_restores_the_exact_previous_order()
    {
        var id = Fill("Docs", "zeta", "Doc10", "Doc2", "alfa");
        var owner = new OrderOwner(id, false);
        var before = Order(containers.Get(id)!);
        var preview = reorg.Preview(owner, OrganizeMode.NameAscending);
        Assert.Equal(before, Order(containers.Get(id)!));           // la vista previa no guarda nada
        Assert.False(reorg.CanUndo(owner));
        Assert.True(reorg.Apply(owner, OrganizeMode.NameAscending).Succeeded);
        Assert.Equal(["alfa", "Doc2", "Doc10", "zeta"], Order(containers.Get(id)!));
        Assert.True(reorg.CanUndo(owner));
        Assert.True(reorg.Undo(owner).Succeeded);
        Assert.Equal(before, Order(containers.Get(id)!));
        Assert.Equal("nothing-to-undo", reorg.Undo(owner).Code);
        Assert.Equal(4, preview.Value!.Order.Count);
    }

    [Fact]
    public void Applying_an_order_that_changes_nothing_does_not_create_an_undo_step()
    {
        var id = Fill("Docs", "a", "b");
        var owner = new OrderOwner(id, false);
        Assert.True(reorg.Apply(owner, OrganizeMode.NameAscending).Succeeded);
        Assert.False(reorg.CanUndo(owner));
    }

    [Fact]
    public void Undo_after_an_item_was_removed_and_another_added_keeps_every_current_reference()
    {
        var id = Fill("Docs", "d", "c", "b", "a");
        var owner = new OrderOwner(id, false);
        reorg.Apply(owner, OrganizeMode.NameAscending);
        var current = containers.Get(id)!;
        containers.RemoveReference(id, current.Items.First(i => i.DisplayName == "b").Id);
        containers.AddReference(id, ContainerItemKind.File, Path.Combine(root, "e.txt"), "e");
        Assert.True(reorg.Undo(owner).Succeeded);
        var names = Order(containers.Get(id)!);
        Assert.Equal(4, names.Length);
        Assert.Equal(["a", "c", "d", "e"], names.OrderBy(n => n));
        Assert.Equal("e", names[^1]);
    }

    [Fact]
    public void MoveTo_moves_an_item_across_what_would_be_pages_without_losing_data()
    {
        var names = Enumerable.Range(0, 30).Select(i => "n" + i.ToString("00")).ToArray();
        var id = Fill("Big", names);
        var owner = new OrderOwner(id, false);
        var last = containers.Get(id)!.Items.Last();
        Assert.True(reorg.MoveTo(owner, last.Id, 2).Succeeded);
        var after = Order(containers.Get(id)!);
        Assert.Equal("n29", after[2]);
        Assert.Equal(30, after.Distinct().Count());
        Assert.Equal("unknown-reference", reorg.MoveTo(owner, Guid.NewGuid(), 0).Code);
    }

    [Fact]
    public void Category_with_own_references_reorders_and_undoes_through_the_workspace()
    {
        var category = workspace.AddCategory("Apps").Value!.Categories.Single();
        foreach (var n in new[] { "z", "m", "a" }) Assert.True(workspace.AddReference(category.Id, ContainerItemKind.File, Path.Combine(root, n + ".txt"), n).Succeeded);
        var owner = new OrderOwner(category.Id, true);
        Assert.True(reorg.Apply(owner, OrganizeMode.NameAscending).Succeeded);
        Assert.Equal(["a", "m", "z"], workspace.Load().Categories.Single().Items.OrderBy(i => i.SortOrder).Select(i => i.DisplayName));
        Assert.True(reorg.Undo(owner).Succeeded);
        Assert.Equal(["z", "m", "a"], workspace.Load().Categories.Single().Items.OrderBy(i => i.SortOrder).Select(i => i.DisplayName));
    }

    [Fact]
    public void Linked_categories_are_not_reordered_directly()
    {
        var group = Fill("Docs", "a");
        var linked = workspace.AddCategory("Enlazada", group).Value!.Categories.Single();
        Assert.Equal("not-found", reorg.Preview(new OrderOwner(linked.Id, true), OrganizeMode.Smart).Code);
    }

    [Fact]
    public void Global_search_finds_a_container_by_its_own_name_and_respects_visibility()
    {
        var games = Fill("Juegos", "uno");
        var hidden = Fill("Juegos de mesa", "dos");
        var other = Fill("Documentos", "tres");

        var visible = search.Owners("JUEGOS", id => id != hidden);
        var hit = Assert.Single(visible);
        Assert.Equal(games, hit.Owner.Id);
        Assert.False(hit.Owner.IsCategory);
        Assert.Equal(1, hit.Count);

        var all = search.Owners("juegos", id => id != hidden, includeHidden: true);
        Assert.Equal(["Juegos", "Juegos de mesa"], all.Select(o => o.Name));            // exacto antes que parcial
        Assert.Empty(search.Owners("", _ => true));
        Assert.DoesNotContain(all, o => o.Owner.Id == other);
    }

    [Fact]
    public void Global_search_names_the_container_and_respects_visibility()
    {
        var visible = Fill("Trabajo", "Informe final");
        var hidden = Fill("Archivo muerto", "Informe viejo");
        var category = workspace.AddCategory("Favoritos").Value!.Categories.Single();
        workspace.AddReference(category.Id, ContainerItemKind.File, Path.Combine(root, "informe-favorito.txt"), "Informe favorito");

        var hits = search.Global("informe", id => id == visible);
        Assert.Equal(["Informe favorito", "Informe final"], hits.Select(h => h.Hit.Item.DisplayName).OrderBy(n => n));
        Assert.Contains(hits, h => h.OwnerName == "Trabajo" && !h.Owner.IsCategory);
        Assert.Contains(hits, h => h.OwnerName == "Favoritos" && h.Owner.IsCategory);
        Assert.DoesNotContain(hits, h => h.OwnerName == "Archivo muerto");
        Assert.Equal(3, search.Global("informe", _ => false, includeHidden: true).Count);
        Assert.Empty(search.Global("", _ => true));
        _ = hidden;
    }

    [Fact]
    public void Same_target_in_two_containers_is_reported_in_both_places()
    {
        var shared = Path.Combine(root, "compartido.txt");
        var a = containers.Create("A").Value!; var b = containers.Create("B").Value!;
        containers.AddReference(a.Id, ContainerItemKind.File, shared, "compartido");
        containers.AddReference(b.Id, ContainerItemKind.File, shared, "compartido");
        Assert.Equal(["A", "B"], search.Global("compartido", _ => true).Select(h => h.OwnerName).OrderBy(n => n));
    }

    [Fact]
    public void Ui_preferences_persist_and_invalid_values_are_rejected_without_changing_state()
    {
        var chosen = UiPreferences.Default with { Material = "solid", Accent = "#3A7BD5", TileSize = "compact" };
        Assert.True(workspace.SetUiPreferences(chosen).Succeeded);
        Assert.Equal(chosen, new SqliteWorkspaceRepository(db).Load().Ui);
        Assert.False(workspace.SetUiPreferences(chosen with { Material = "<script>" }).Succeeded);
        Assert.Equal(chosen, workspace.Load().Ui);
    }

    [Fact]
    public void Workspace_saved_by_the_previous_beta_without_ui_loads_with_defaults_and_keeps_its_data()
    {
        var category = workspace.AddCategory("Antigua").Value!.Categories.Single();
        using (var connection = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = db, Pooling = false }.ToString()))
        {
            connection.Open();
            using var read = connection.CreateCommand();
            read.CommandText = "SELECT definition FROM workspace_state WHERE id=1";
            var node = System.Text.Json.Nodes.JsonNode.Parse((string)read.ExecuteScalar()!)!.AsObject();
            node.Remove("Ui");
            using var write = connection.CreateCommand();
            write.CommandText = "UPDATE workspace_state SET definition=$d WHERE id=1";
            write.Parameters.AddWithValue("$d", node.ToJsonString());
            write.ExecuteNonQuery();
        }
        var loaded = new SqliteWorkspaceRepository(db).Load();
        Assert.Equal(UiPreferences.Default, loaded.Ui);
        Assert.Equal(category.Id, loaded.Categories.Single().Id);
    }

    [Fact]
    public void Large_library_reorders_and_pages_with_a_single_transaction_quickly()
    {
        var id = containers.Create("Enorme").Value!.Id;
        var repository = new SqliteContainerRepository(db);
        for (var i = 0; i < 1500; i++) repository.AddReference(id, ContainerItemKind.File, Path.Combine(root, "f" + (i * 7919 % 1500) + ".txt"), "f" + (i * 7919 % 1500));
        var clock = System.Diagnostics.Stopwatch.StartNew();
        Assert.True(reorg.Apply(new OrderOwner(id, false), OrganizeMode.NameAscending).Succeeded);
        clock.Stop();
        var names = containers.Get(id)!.Items.OrderBy(i => i.SortOrder).Select(i => i.DisplayName).ToArray();
        Assert.Equal(1500, names.Length);
        Assert.Equal("f0", names[0]);
        Assert.True(clock.ElapsedMilliseconds < 6000, $"Reordenar 1500 referencias tardó {clock.ElapsedMilliseconds} ms.");
    }
}
