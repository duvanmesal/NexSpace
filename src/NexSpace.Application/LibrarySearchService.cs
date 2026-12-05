using NexSpace.Domain;

namespace NexSpace.Application;

/// <summary>A match with the place it lives in, so global results can name their container.</summary>
public sealed record LibraryHit(OrderOwner Owner, string OwnerName, SearchHit Hit);

/// <summary>A container or category whose own name matches the query.</summary>
public sealed record OwnerHit(OrderOwner Owner, string Name, int Count, int Score);

/// <summary>Searches only the references NexSpace already manages; it never walks the file system.</summary>
public sealed class LibrarySearchService(ContainerService containers, WorkspaceService workspace)
{
    public IReadOnlyList<SearchHit> InOwner(IReadOnlyList<ContainerItemReference> items, string? query, int limit = 500) =>
        ItemSearch.Run(items, query, limit);

    /// <param name="isVisible">Visibility rule for containers (open in the active profile). Hidden containers are skipped unless <paramref name="includeHidden"/>.</param>
    public IReadOnlyList<LibraryHit> Global(string? query, Func<Guid, bool> isVisible, bool includeHidden = false, int limit = 200)
    {
        var results = new List<LibraryHit>();
        foreach (var container in containers.GetAll())
        {
            if (!includeHidden && !isVisible(container.Id)) continue;
            foreach (var hit in ItemSearch.Run(container.Items, query, limit))
                results.Add(new LibraryHit(new OrderOwner(container.Id, false), container.Name, hit));
        }
        foreach (var category in workspace.Load().Categories.Where(c => c.ContainerId is null))
            foreach (var hit in ItemSearch.Run(category.Items, query, limit))
                results.Add(new LibraryHit(new OrderOwner(category.Id, true), category.Name, hit));
        return results.OrderByDescending(r => r.Hit.Score)
            .ThenBy(r => r.OwnerName, StringComparer.OrdinalIgnoreCase)
            .ThenBy(r => r.Hit.Index)
            .Take(Math.Clamp(limit, 1, 1000)).ToArray();
    }

    /// <summary>
    /// Containers and categories whose <em>name</em> matches. Follows the same visibility rule as <see cref="Global"/>.
    /// Categories linked to a container are skipped because they are views of it.
    /// </summary>
    public IReadOnlyList<OwnerHit> Owners(string? query, Func<Guid, bool> isVisible, bool includeHidden = false, int limit = 20)
    {
        var results = new List<OwnerHit>();
        foreach (var container in containers.GetAll())
        {
            if (!includeHidden && !isVisible(container.Id)) continue;
            var score = ItemSearch.ScoreName(container.Name, query);
            if (score > 0) results.Add(new OwnerHit(new OrderOwner(container.Id, false), container.Name, container.Items.Count, score));
        }
        foreach (var category in workspace.Load().Categories.Where(c => c.ContainerId is null))
        {
            var score = ItemSearch.ScoreName(category.Name, query);
            if (score > 0) results.Add(new OwnerHit(new OrderOwner(category.Id, true), category.Name, category.Items.Count, score));
        }
        return results.OrderByDescending(o => o.Score).ThenBy(o => o.Name, StringComparer.OrdinalIgnoreCase)
            .Take(Math.Clamp(limit, 1, 100)).ToArray();
    }
}
