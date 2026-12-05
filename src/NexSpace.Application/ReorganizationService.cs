using NexSpace.Domain;

namespace NexSpace.Application;

/// <summary>Where a list of references lives: a container, or a dock category that owns its own references.</summary>
public readonly record struct OrderOwner(Guid Id, bool IsCategory);

/// <summary>
/// Previews, applies and undoes reference ordering. Changes only the order of metadata rows; the referenced
/// files are never moved, renamed or deleted. The undo history lives in memory for the running session.
/// </summary>
public sealed class ReorganizationService(ContainerService containers, WorkspaceService workspace)
{
    const int HistoryDepth = 10;
    readonly Dictionary<Guid, List<IReadOnlyList<Guid>>> history = [];
    readonly object gate = new();

    public IReadOnlyList<ContainerItemReference>? Items(OrderOwner owner)
    {
        if (!owner.IsCategory) return containers.Get(owner.Id)?.Items;
        var category = workspace.Load().Categories.FirstOrDefault(c => c.Id == owner.Id);
        return category is null || category.ContainerId is not null ? null : category.Items;
    }

    public bool CanUndo(OrderOwner owner)
    {
        lock (gate) return history.TryGetValue(owner.Id, out var stack) && stack.Count > 0;
    }

    /// <summary>Computes the proposed order without saving anything.</summary>
    public ServiceResult<OrganizePlan> Preview(OrderOwner owner, OrganizeMode mode, int itemsPerPage = 0)
    {
        var items = Items(owner);
        if (items is null) return ServiceResult<OrganizePlan>.Failure("not-found", "La lista ya no existe o se edita en su contenedor enlazado.");
        return ServiceResult<OrganizePlan>.Success(ItemOrganizer.Plan(items, mode, itemsPerPage));
    }

    public ServiceResult<OrganizePlan> Apply(OrderOwner owner, OrganizeMode mode, int itemsPerPage = 0)
    {
        var preview = Preview(owner, mode, itemsPerPage);
        if (!preview.Succeeded) return preview;
        var before = Items(owner)!.OrderBy(i => i.SortOrder).ThenBy(i => i.Id).Select(i => i.Id).ToArray();
        var saved = Save(owner, preview.Value!.Order);
        if (!saved.Succeeded) return ServiceResult<OrganizePlan>.Failure(saved.Code, saved.Message);
        if (preview.Value.Moved > 0) Push(owner.Id, before);
        return preview;
    }

    public ServiceResult<bool> Undo(OrderOwner owner)
    {
        IReadOnlyList<Guid> previous;
        lock (gate)
        {
            if (!history.TryGetValue(owner.Id, out var stack) || stack.Count == 0)
                return ServiceResult<bool>.Failure("nothing-to-undo", "No hay una reorganización que deshacer.");
            previous = stack[^1];
        }
        var saved = Save(owner, previous);
        if (!saved.Succeeded) return saved;
        lock (gate) history[owner.Id].RemoveAt(history[owner.Id].Count - 1);
        return ServiceResult<bool>.Success(true, "Reorganización deshecha.");
    }

    /// <summary>Moves one reference to an absolute index (drag and drop between pages).</summary>
    public ServiceResult<bool> MoveTo(OrderOwner owner, Guid itemId, int index)
    {
        var items = Items(owner);
        if (items is null) return ServiceResult<bool>.Failure("not-found", "La lista ya no existe.");
        var order = items.OrderBy(i => i.SortOrder).ThenBy(i => i.Id).Select(i => i.Id).ToArray();
        if (!order.Contains(itemId)) return ServiceResult<bool>.Failure("unknown-reference", "La referencia ya no está disponible.");
        return Save(owner, ItemOrganizer.MoveTo(order, itemId, index));
    }

    ServiceResult<bool> Save(OrderOwner owner, IReadOnlyList<Guid> order)
    {
        try
        {
            if (owner.IsCategory)
            {
                var result = workspace.ReorderReferences(owner.Id, order);
                return result.Succeeded ? ServiceResult<bool>.Success(true) : ServiceResult<bool>.Failure(result.Code, result.Message);
            }
            return containers.ReorderReferences(owner.Id, order);
        }
        catch (Exception) { return ServiceResult<bool>.Failure("reorder-failed", "No se pudo guardar el orden."); }
    }

    void Push(Guid owner, IReadOnlyList<Guid> order)
    {
        lock (gate)
        {
            if (!history.TryGetValue(owner, out var stack)) history[owner] = stack = [];
            stack.Add(order);
            if (stack.Count > HistoryDepth) stack.RemoveAt(0);
        }
    }
}
