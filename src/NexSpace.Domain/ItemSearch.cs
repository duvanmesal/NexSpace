namespace NexSpace.Domain;

/// <summary>One match. <see cref="Index"/> is the item's position in the source order, so the UI can "locate" it.</summary>
public sealed record SearchHit(ContainerItemReference Item, int Index, int Score);

/// <summary>Local search over managed references only. No file-system indexing.</summary>
public static class ItemSearch
{
    public const int MaximumQueryLength = 128;

    public static IReadOnlyList<string> Tokens(string? query)
    {
        var folded = ItemCatalog.Fold((query ?? "").Trim());
        if (folded.Length > MaximumQueryLength) folded = folded[..MaximumQueryLength];
        return folded.Split([' ', '\t'], StringSplitOptions.RemoveEmptyEntries);
    }

    /// <summary>Returns matches ordered by relevance, then by their original position (stable). An empty query matches nothing.</summary>
    public static IReadOnlyList<SearchHit> Run(IReadOnlyList<ContainerItemReference> items, string? query, int limit = 500)
    {
        var tokens = Tokens(query);
        if (tokens.Count == 0) return [];
        var hits = new List<SearchHit>();
        for (var index = 0; index < items.Count; index++)
        {
            var score = Score(items[index], tokens);
            if (score > 0) hits.Add(new SearchHit(items[index], index, score));
        }
        return hits.OrderByDescending(h => h.Score).ThenBy(h => h.Index).Take(Math.Clamp(limit, 1, 5000)).ToArray();
    }

    /// <summary>
    /// Relevance of a container or category <em>name</em> for the query (0 = no match). Every token must appear
    /// (AND); accents and case are ignored. Used by global search so "juegos" finds the container called Juegos.
    /// </summary>
    public static int ScoreName(string? name, string? query)
    {
        var tokens = Tokens(query);
        var folded = ItemCatalog.Fold(name ?? "");
        if (tokens.Count == 0 || folded.Length == 0) return 0;
        var total = 0;
        foreach (var token in tokens)
        {
            var score = folded == token ? 120
                : folded.StartsWith(token, StringComparison.Ordinal) ? 100
                : WordStarts(folded, token) ? 80
                : folded.Contains(token, StringComparison.Ordinal) ? 60 : 0;
            if (score == 0) return 0;
            total += score;
        }
        return total;
    }

    /// <summary>0 means "no match". Every token must match somewhere (AND).</summary>
    public static int Score(ContainerItemReference item, IReadOnlyList<string> tokens)
    {
        var name = ItemCatalog.Fold(item.DisplayName);
        var fileName = ItemCatalog.Fold(SafeFileName(item.Target));
        var ext = ItemCatalog.Extension(item);
        var category = ItemCatalog.Fold(ItemCatalog.Label(ItemCatalog.Classify(item)));
        var total = 0;
        foreach (var token in tokens)
        {
            var best = Best(name, fileName, ext, category, token);
            if (best == 0) return 0;
            total += best;
        }
        return total;
    }

    static int Best(string name, string fileName, string ext, string category, string token)
    {
        var score = 0;
        if (name == token) score = 120;
        else if (name.StartsWith(token, StringComparison.Ordinal)) score = 100;
        else if (WordStarts(name, token)) score = 80;
        else if (name.Contains(token, StringComparison.Ordinal)) score = 60;
        if (score < 55 && fileName.Contains(token, StringComparison.Ordinal)) score = 55;
        var bare = token.TrimStart('.');
        if (score < 50 && bare.Length > 0 && ext.Length > 1 && ext[1..] == bare) score = 50;
        if (score < 30 && category.Contains(token, StringComparison.Ordinal)) score = 30;
        return score;
    }

    static bool WordStarts(string text, string token)
    {
        for (var i = 1; i < text.Length; i++)
            if (!char.IsLetterOrDigit(text[i - 1]) && text.AsSpan(i).StartsWith(token, StringComparison.Ordinal)) return true;
        return false;
    }

    static string SafeFileName(string target)
    {
        try { return Path.GetFileName(Path.TrimEndingDirectorySeparator(target)); } catch (ArgumentException) { return ""; }
    }
}
