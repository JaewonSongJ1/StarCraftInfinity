using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;

namespace ScxTool;

/// <summary>
/// T144: the bracket the screen draws (docs/TOURNAMENT_SCENARIO.md 13.6): the real record (section 6) with the route's
/// bracketEdits (7.3) and the player's won matches laid over it, and every result not yet played on the current
/// match's day hidden.
/// </summary>
public static class TournamentBracket
{
    public const string Played = "played", PlayerWin = "player_win", Assumed = "assumed", Current = "current", Upcoming = "upcoming", Unknown = "unknown";

    /// <summary>
    /// The bracket for a route. <paramref name="today"/> is the current match's date (YYYY-MM-DD): results on or after
    /// it are hidden, except the player's won matches. <paramref name="champion"/> shows everything.
    /// </summary>
    public static JsonObject? View(TournamentDefinition def, TournamentRoute route, Func<string, bool> won, string? currentRef, string today, bool champion)
    {
        if (def.Bracket?["stages"] is not JsonArray) return null;
        var root = def.Bracket.DeepClone().AsObject();
        var stages = root["stages"]!.AsArray();
        var edits = route.BracketEdits ?? new JsonObject();
        string player = route.Player;

        // 1) replace: from fromStage on, a seat taken over by another player
        foreach (var rep in (edits["replace"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
        {
            string from = Str(rep["from"]), to = Str(rep["to"]);
            int start = Math.Max(0, IndexOfStage(stages, Str(rep["fromStage"])));
            if (from.Length == 0 || to.Length == 0) continue;
            for (int i = start; i < stages.Count; i++) ReplaceName(stages[i], from, to);
        }
        // 2) a hypothetical match's real seat goes to the player in that cell (realSeat, 7.2)
        foreach (var m in route.Matches.Where(m => !string.IsNullOrWhiteSpace(m.History.RealSeat)))
        {
            var seat = SeatCell(stages, m.BracketRef);
            if (seat == null) continue;
            foreach (string k in new[] { "a", "b" })
                if (Str(seat[k]) == m.History.RealSeat) seat[k] = player;
            if (seat["members"] is JsonArray mem)
                for (int i = 0; i < mem.Count; i++) if (Str(mem[i]) == m.History.RealSeat) mem[i] = player;
        }
        // 3) drop
        foreach (string r in Strings(edits["drop"])) Drop(stages, r);
        // 4) advanced
        if (edits["advanced"] is JsonObject adv)
            foreach (var (gref, list) in adv)
                if (Find(stages, gref) is JsonObject g && list is JsonArray arr) { g["advanced"] = arr.DeepClone(); g.Remove("note"); }
        // 5) assumedWins, 6) assumedRematch, 7) unknown
        var marks = new Dictionary<JsonObject, string>(ReferenceEqualityComparer.Instance);
        foreach (string r in Strings(edits["assumedWins"]))
            if (Find(stages, r) is JsonObject c) { c["winner"] = player; marks[c] = Assumed; }
        if (edits["assumedRematch"] is JsonObject ar)
            foreach (var (gref, note) in ar)
                if (Find(stages, gref) is JsonObject g) { g["rematch"] = new JsonObject { ["assumed"] = true, ["note"] = Str(note), ["games"] = new JsonArray() }; g.Remove("note"); }
        foreach (string r in Strings(edits["unknown"]))
            if (Find(stages, r) is JsonObject c) { c["winner"] = null; marks[c] = Unknown; }
        // 8) the player's won matches
        foreach (var m in route.Matches.Where(m => won(m.Id)))
            if (Find(stages, m.BracketRef) is JsonObject c) { c["winner"] = player; marks[c] = PlayerWin; }

        // 9) hide what has not happened by today; scores and winners of series again
        bool Seen(string date) => champion || string.CompareOrdinal(date, today) < 0;
        var firstDates = stages.OfType<JsonObject>().Select(FirstDate).ToList();
        var allDates = stages.OfType<JsonObject>().SelectMany(Dates).ToList();
        for (int si = 0; si < stages.Count; si++)
        {
            if (stages[si] is not JsonObject st) continue;
            string sid = Str(st["id"]);
            // who plays in a stage is known once everything dated before its first day has been played
            string first = firstDates[si];
            bool seated = champion || first.Length == 0 || allDates.Where(d => string.CompareOrdinal(d, first) < 0).All(Seen);
            st["seated"] = seated;
            if (st["groups"] is JsonArray groups)
                foreach (var g in groups.OfType<JsonObject>())
                {
                    string gid = Str(g["id"]);
                    var games = g["games"] as JsonArray ?? new JsonArray();
                    foreach (var x in games.OfType<JsonObject>())
                        Mark(x, $"{sid}.{gid}.{Str(x["id"])}", Str(x["date"]));
                    bool groupDone = games.OfType<JsonObject>().All(x => Seen(Str(x["date"])));
                    bool regularDone = groupDone;
                    if (g["rematch"] is JsonObject rm)
                    {
                        if (rm["assumed"]?.GetValue<bool>() == true)
                        {
                            if (!groupDone) { rm["note"] = null; rm["status"] = Upcoming; } else rm["status"] = Assumed;
                        }
                        else
                        {
                            string rd = Str(rm["date"]);
                            foreach (var x in (rm["games"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
                                Mark(x, $"{sid}.{gid}.{Str(x["id"])}", rd);
                            rm["status"] = Seen(rd) ? Played : Upcoming;
                            if (!Seen(rd)) { rm["note"] = null; }
                            groupDone &= Seen(rd);
                        }
                    }
                    g["ref"] = $"{sid}.{gid}";
                    // a rematch (who tied, that there is one) is known only once the group's own games are played,
                    // unless the player is in it now (T144 review 5)
                    if (g["rematch"] is JsonObject && !regularDone && !(currentRef ?? "").StartsWith($"{sid}.{gid}.r", StringComparison.Ordinal))
                        g["rematch"] = null;
                    if (!groupDone) { g["advanced"] = null; g["note"] = null; }
                    if (!seated) g["members"] = null;
                    if (!seated) foreach (var x in games.OfType<JsonObject>().Concat((g["rematch"]?["games"] as JsonArray)?.OfType<JsonObject>() ?? Enumerable.Empty<JsonObject>()))
                        { x["a"] = null; x["b"] = null; }
                }
            if (st["series"] is JsonArray series)
            {
                int need = (def.Tournament.Stage(sid)?.BestOf ?? 1) / 2 + 1;
                foreach (var se in series.OfType<JsonObject>())
                {
                    string seid = Str(se["id"]), date = Str(se["date"]);
                    string sref = $"{sid}.{seid}";
                    var sets = se["sets"] as JsonArray ?? new JsonArray();
                    // in the series the player is playing now, the sets before the current one show, though on the same day
                    int curSet = currentRef != null && currentRef.StartsWith(sref + ".s", StringComparison.Ordinal) && int.TryParse(currentRef[(sref.Length + 2)..], out int cs) ? cs : 0;
                    foreach (var x in sets.OfType<JsonObject>())
                    {
                        int n = x["set"] is JsonValue nv && nv.TryGetValue<int>(out int k) ? k : 0;
                        Mark(x, $"{sref}.s{n}", n > 0 && n < curSet ? "" : date);
                    }
                    string a = Str(se["a"]), b = Str(se["b"]);
                    int wa = sets.OfType<JsonObject>().Count(x => Str(x["winner"]) == a && a.Length > 0);
                    int wb = sets.OfType<JsonObject>().Count(x => Str(x["winner"]) == b && b.Length > 0);
                    se["score"] = new JsonArray(wa, wb);
                    var mine = route.Matches.Where(m => m.BracketRef == sref || m.BracketRef.StartsWith(sref + ".", StringComparison.Ordinal)).ToList();
                    string? winner = wa >= need ? a : wb >= need ? b : null;
                    if (winner == null && mine.Count > 0 && mine.All(m => won(m.Id))) winner = player;   // the route plays one match of it (13.6)
                    else if (winner == null && mine.Count == 0 && Seen(date)) winner = Str(se["winner"]).Length > 0 ? Str(se["winner"]) : null;
                    se["winner"] = winner;
                    se["ref"] = sref;
                    se["status"] = currentRef != null && currentRef.StartsWith(sref, StringComparison.Ordinal) ? Current : Seen(date) || winner != null ? Played : Upcoming;
                    if (!seated) { se["a"] = null; se["b"] = null; }
                }
            }
        }
        return root;

        void Mark(JsonObject cell, string cref, string date)
        {
            cell["ref"] = cref;
            marks.TryGetValue(cell, out string? mark);
            if (mark == PlayerWin) { cell["status"] = PlayerWin; return; }
            if (cref == currentRef) { cell["status"] = Current; cell["winner"] = null; cell.Remove("note"); return; }
            if (!Seen(date)) { cell["status"] = Upcoming; cell["winner"] = null; cell.Remove("note"); return; }
            cell["status"] = mark ?? Played;
        }
    }

    private static string Str(JsonNode? n) => n is JsonValue v && v.TryGetValue<string>(out var s) ? s : "";

    private static IEnumerable<string> Strings(JsonNode? n) => (n as JsonArray ?? new JsonArray()).Select(Str).Where(s => s.Length > 0);

    private static int IndexOfStage(JsonArray stages, string id)
    {
        for (int i = 0; i < stages.Count; i++) if (Str(stages[i]?["id"]) == id) return i;
        return -1;
    }

    private static void ReplaceName(JsonNode? node, string from, string to)
    {
        switch (node)
        {
            case JsonObject o:
                foreach (var key in o.Select(kv => kv.Key).ToList())
                {
                    if (key is "id" or "date" or "map" or "note" or "venue") continue;
                    if (o[key] is JsonValue && Str(o[key]) == from) o[key] = to;
                    else ReplaceName(o[key], from, to);
                }
                break;
            case JsonArray a:
                for (int i = 0; i < a.Count; i++)
                {
                    if (a[i] is JsonValue && Str(a[i]) == from) a[i] = to;
                    else ReplaceName(a[i], from, to);
                }
                break;
        }
    }

    /// <summary>The cell a ref names: a group game ("ro16.A.g5"), a rematch game ("ro16.A.r1"), a group's rematch
    /// ("ro8.B.rematch"), a group ("ro16.A"), a series ("semi.B") or a set ("final.final.s1"). Null if there is none.</summary>
    internal static JsonObject? Find(JsonArray stages, string? cref)
    {
        var p = (cref ?? "").Split('.');
        if (p.Length < 2) return null;
        if (stages.OfType<JsonObject>().FirstOrDefault(s => Str(s["id"]) == p[0]) is not JsonObject st) return null;
        if (st["groups"] is JsonArray groups)
        {
            var g = groups.OfType<JsonObject>().FirstOrDefault(x => Str(x["id"]) == p[1]);
            if (g == null || p.Length == 2) return g;
            if (p[2] == "rematch") return g["rematch"] as JsonObject;
            var inGames = (g["games"] as JsonArray)?.OfType<JsonObject>().FirstOrDefault(x => Str(x["id"]) == p[2]);
            return inGames ?? (g["rematch"]?["games"] as JsonArray)?.OfType<JsonObject>().FirstOrDefault(x => Str(x["id"]) == p[2]);
        }
        if (st["series"] is JsonArray series)
        {
            var se = series.OfType<JsonObject>().FirstOrDefault(x => Str(x["id"]) == p[1]);
            if (se == null || p.Length == 2) return se;
            return p[2].Length > 1 && p[2][0] == 's' && int.TryParse(p[2][1..], out int n)
                ? (se["sets"] as JsonArray)?.OfType<JsonObject>().FirstOrDefault(x => x["set"] is JsonValue v && v.TryGetValue<int>(out int k) && k == n)
                : null;
        }
        return null;
    }

    /// <summary>
    /// T196: whether the bracket names the match's opponent in the first seat (a) and the player in the second, after the
    /// route's edits (replace, realSeat): the map list writes the pairing in the bracket's order.
    /// </summary>
    public static bool OpponentSeatedFirst(TournamentDefinition def, TournamentRoute route, TournamentMatch match)
    {
        var view = View(def, route, _ => false, null, "", champion: true);
        if (view?["stages"] is not JsonArray stages || SeatCell(stages, match.BracketRef) is not JsonObject seat) return false;
        string a = Str(seat["a"]), b = Str(seat["b"]);
        return a == match.Opponent.Name && b != match.Opponent.Name || b == route.Player && a != route.Player;
    }

    /// <summary>The cell whose a/b seats a match: the game itself, or the series of a set.</summary>
    private static JsonObject? SeatCell(JsonArray stages, string cref)
    {
        var p = cref.Split('.');
        return p.Length == 3 && p[2].StartsWith('s') && Find(stages, $"{p[0]}.{p[1]}") is JsonObject se && se["sets"] != null ? se : Find(stages, cref);
    }

    private static void Drop(JsonArray stages, string cref)
    {
        var p = cref.Split('.');
        if (p.Length < 2) return;
        if (p.Length == 3 && p[2] == "rematch" && Find(stages, $"{p[0]}.{p[1]}") is JsonObject g) { g["rematch"] = null; return; }
        var cell = Find(stages, cref);
        if (cell?.Parent is JsonArray arr) arr.Remove(cell);
    }

    private static string FirstDate(JsonObject stage) => Dates(stage).DefaultIfEmpty("").Min(StringComparer.Ordinal) ?? "";

    private static IEnumerable<string> Dates(JsonObject stage)
    {
        foreach (var g in (stage["groups"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
        {
            foreach (var x in (g["games"] as JsonArray ?? new JsonArray()).OfType<JsonObject>()) if (Str(x["date"]).Length > 0) yield return Str(x["date"]);
            if (g["rematch"] is JsonObject rm && Str(rm["date"]).Length > 0) yield return Str(rm["date"]);
        }
        foreach (var se in (stage["series"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
            if (Str(se["date"]).Length > 0) yield return Str(se["date"]);
    }
}
