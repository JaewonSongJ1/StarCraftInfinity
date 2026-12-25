using System;
using System.Collections.Generic;
using System.Linq;

namespace ScxTool;

/// <summary>
/// T182: a match's starts are drawn each time its mission file is made (start, next match, a rebuild, a retry after a
/// loss): two different starts of the map, never a pair the data excludes, and on a retry not the last attempt's pair.
/// The data's <c>start</c> is kept for the command line (build-tournament-match without a seed).
/// </summary>
public static class TournamentStarts
{
    public static readonly string[] Corners = { "SW", "NW", "NE", "SE" };

    public static bool Excluded(TournamentMapInfo? map, string a, string b) =>
        map != null && map.ExcludedStarts.Any(e => e.Pair.Count == 2
            && ((Same(e.Pair[0], a) && Same(e.Pair[1], b)) || (Same(e.Pair[0], b) && Same(e.Pair[1], a))));

    /// <summary>Every (player, opponent) pair the map allows, in a fixed order.</summary>
    public static List<(string Player, string Opponent)> Pairs(TournamentMapInfo? map)
    {
        var starts = (map?.Starts is { Count: >= 2 } s ? s : Corners.ToList())
            .Where(c => Corners.Contains(c, StringComparer.OrdinalIgnoreCase)).Select(c => c.ToUpperInvariant()).Distinct().ToList();
        return (from a in starts from b in starts where a != b && !Excluded(map, a, b) select (a, b)).ToList();
    }

    /// <summary>A pair for the match; <paramref name="avoid"/> (the last attempt's) only when another is left.</summary>
    public static (string Player, string Opponent) Pick(TournamentDefinition def, TournamentMatch match, Random rng,
        (string Player, string Opponent)? avoid = null)
    {
        var pairs = Pairs(def.Map(match.Map));
        if (avoid is { } last && pairs.Count > 1) pairs = pairs.Where(p => !(Same(p.Player, last.Player) && Same(p.Opponent, last.Opponent))).ToList();
        return pairs.Count == 0 ? (match.Start.Player, match.Start.Opponent) : pairs[rng.Next(pairs.Count)];
    }

    private static bool Same(string? a, string? b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);
}
