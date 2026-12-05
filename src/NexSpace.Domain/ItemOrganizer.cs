namespace NexSpace.Domain;

public enum OrganizeMode { NameAscending, NameDescending, Type, Added, Category, Smart }

/// <summary>The proposed order plus a human-readable explanation of each rule that produced it.</summary>
public sealed record OrganizePlan(OrganizeMode Mode, IReadOnlyList<Guid> Order, IReadOnlyList<string> Rules, int Moved);

/// <summary>
/// Local, deterministic and explainable ordering. Operates on references only; files on disk are never touched.
/// Every comparison ends in (SortOrder, Id) so equal keys keep a stable, repeatable order.
/// </summary>
public static class ItemOrganizer
{
    public static bool TryParse(string? mode, out OrganizeMode value)
    {
        value = mode switch
        {
            "name-asc" => OrganizeMode.NameAscending,
            "name-desc" => OrganizeMode.NameDescending,
            "type" => OrganizeMode.Type,
            "added" => OrganizeMode.Added,
            "category" => OrganizeMode.Category,
            "smart" => OrganizeMode.Smart,
            _ => (OrganizeMode)(-1)
        };
        return Enum.IsDefined(value);
    }

    /// <param name="itemsPerPage">Optional visible capacity; only the smart mode uses it to avoid splitting small groups.</param>
    public static OrganizePlan Plan(IReadOnlyList<ContainerItemReference> items, OrganizeMode mode, int itemsPerPage = 0)
    {
        var current = items.OrderBy(i => i.SortOrder).ThenBy(i => i.Id).ToArray();
        IReadOnlyList<ContainerItemReference> ordered;
        IReadOnlyList<string> rules;
        switch (mode)
        {
            case OrganizeMode.NameAscending:
                ordered = current.OrderBy(i => i, Comparer<ContainerItemReference>.Create(ByName)).ThenBy(Tie).ToArray();
                rules = ["Orden alfabético A–Z, con números naturales (Doc2 antes que Doc10), sin distinguir mayúsculas ni acentos."];
                break;
            case OrganizeMode.NameDescending:
                ordered = current.OrderByDescending(i => i, Comparer<ContainerItemReference>.Create(ByName)).ThenBy(Tie).ToArray();
                rules = ["Orden alfabético Z–A, con números naturales, sin distinguir mayúsculas ni acentos."];
                break;
            case OrganizeMode.Type:
                ordered = current.OrderBy(i => (int)ItemCatalog.GroupOf(ItemCatalog.Classify(i)))
                    .ThenBy(i => i, Comparer<ContainerItemReference>.Create(ByName)).ThenBy(Tie).ToArray();
                rules = ["Primero carpetas, luego aplicaciones, juegos y archivos.", "Dentro de cada tipo, orden alfabético."];
                break;
            case OrganizeMode.Added:
                ordered = current.OrderBy(i => i.AddedUtc).ThenBy(Tie).ToArray();
                rules = ["De la referencia incorporada primero a la más reciente."];
                break;
            case OrganizeMode.Category:
                ordered = current.OrderBy(i => (int)ItemCatalog.Classify(i))
                    .ThenBy(i => i, Comparer<ContainerItemReference>.Create(ByName)).ThenBy(Tie).ToArray();
                rules = ["Agrupado por categoría: carpeta, aplicación, juego, acceso directo, documento, imagen, multimedia, comprimido, sistema y otros.", "Dentro de cada categoría, orden alfabético."];
                break;
            default:
                (ordered, rules) = Smart(current, itemsPerPage);
                break;
        }
        var order = ordered.Select(i => i.Id).ToArray();
        var moved = order.Where((id, index) => current[index].Id != id).Count();
        return new OrganizePlan(mode, order, rules, moved);
    }

    static int ByName(ContainerItemReference a, ContainerItemReference b) => ItemCatalog.NaturalCompare(a.DisplayName, b.DisplayName);
    static (int, Guid) Tie(ContainerItemReference i) => (i.SortOrder, i.Id);

    static string Parent(ContainerItemReference i)
    {
        if (i.Kind == ContainerItemKind.SystemResource) return "";
        try { return ItemCatalog.Fold(Path.GetDirectoryName(Path.TrimEndingDirectorySeparator(i.Target)) ?? ""); }
        catch (ArgumentException) { return ""; }
    }

    static (IReadOnlyList<ContainerItemReference>, IReadOnlyList<string>) Smart(IReadOnlyList<ContainerItemReference> current, int pageCapacity)
    {
        var rules = new List<string>
        {
            "Se agrupan los elementos del mismo tipo: carpetas, aplicaciones, juegos y archivos.",
            "Dentro de los archivos se separan documentos, imágenes, multimedia y comprimidos.",
            "Las referencias que viven en la misma carpeta de origen quedan contiguas.",
            "Dentro de cada grupo se ordena por nombre con números naturales."
        };
        var groups = current
            .GroupBy(i => (int)ItemCatalog.Classify(i))
            .OrderBy(g => g.Key)
            .Select(g => g.OrderBy(Parent, StringComparer.Ordinal)
                .ThenBy(i => i, Comparer<ContainerItemReference>.Create(ByName)).ThenBy(Tie).ToList())
            .ToList();

        if (pageCapacity > 0)
        {
            var packed = new List<List<ContainerItemReference>>();
            var pending = groups.ToList();
            var used = 0;
            var avoided = false;
            while (pending.Count > 0)
            {
                var remaining = pageCapacity - used % pageCapacity;
                var next = pending[0];
                if (used % pageCapacity != 0 && next.Count <= pageCapacity && next.Count > remaining)
                {
                    var filler = pending.FindIndex(1, g => g.Count <= remaining);
                    if (filler > 0) { next = pending[filler]; pending.RemoveAt(filler); avoided = true; packed.Add(next); used += next.Count; continue; }
                }
                pending.RemoveAt(0);
                packed.Add(next); used += next.Count;
            }
            groups = packed;
            if (avoided) rules.Add($"Con {pageCapacity} elementos por página, los grupos pequeños no se parten entre páginas cuando otro grupo cabe en el hueco.");
        }
        return (groups.SelectMany(g => g).ToArray(), rules);
    }

    /// <summary>
    /// Applies a desired order to the current list. Ids unknown to the list are ignored and ids missing from the
    /// desired order keep their relative position at the end, so no reference is ever lost or duplicated.
    /// </summary>
    public static IReadOnlyList<Guid> Reconcile(IReadOnlyList<Guid> currentOrder, IReadOnlyList<Guid> desired)
    {
        var present = currentOrder.ToHashSet();
        var result = new List<Guid>(currentOrder.Count);
        var seen = new HashSet<Guid>();
        foreach (var id in desired) if (present.Contains(id) && seen.Add(id)) result.Add(id);
        foreach (var id in currentOrder) if (seen.Add(id)) result.Add(id);
        return result;
    }

    /// <summary>Moves one id to an absolute position, clamped to the valid range.</summary>
    public static IReadOnlyList<Guid> MoveTo(IReadOnlyList<Guid> order, Guid id, int index)
    {
        var list = order.ToList();
        var from = list.IndexOf(id);
        if (from < 0) return order;
        list.RemoveAt(from);
        list.Insert(Math.Clamp(index, 0, list.Count), id);
        return list;
    }
}
