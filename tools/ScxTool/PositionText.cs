using System.Text.RegularExpressions;

namespace ScxTool;

/// <summary>
/// Words that say where something is on the battle map (T027, T035, T050, T056). A briefing never says it: the player
/// finds the enemy by scouting. One definition for the checker (<see cref="Has"/>), the AI prompt
/// (<see cref="Remove"/>) and the spec texts a player sees (<see cref="RemoveMarked"/>); T067 merged the three
/// slightly different copies there were.
/// </summary>
public static class PositionText
{
    // Clock positions: "{P1_CLOCK}" tokens of older specs, "(11시)", "7시 방향의", "5 o'clock".
    private const string Clock = @"\{P\d+_CLOCK\}|\(\s*\d{1,2}\s*시\s*\)|\d{1,2}\s*시\s*방향(?:의|에서|에|으로|쪽)?|\b\d{1,2}\s*o'?clock\b";
    // Compass sides said as a side: "북서쪽", "동쪽 방향의", "남 방향으로". Not inside a word (T067 review): "이동 방향",
    // "공동 방향" have 동 before 방향 too.
    private const string Side = @"(?<![가-힣])(?:북서|북동|남서|남동|[동서남북]{1,2})\s*(?:쪽(?:\s*방향)?|방향)(?:의|에서|에|으로)?";
    // A side without 쪽/방향 (T056): "북부", "남방", "동녘". Not "남부끄럽다", "남부럽지"; no "편" ("남편").
    // Scenario place names have them ("남부 정제소", "동녘 대관문"), so these count only outside the place names.
    // Not inside a word either: "행동방침", "이동부대".
    private const string Bare = @"(?<![가-힣])(?:북서|북동|남서|남동|[동서남북])(?:부|방|녘)(?!끄|럽)";
    private const string English = @"o'?clock|\b(?:north|south|east|west)(?:ern)?\b";

    private static readonly Regex Marked = new($"{Clock}|{Side}", RegexOptions.IgnoreCase);
    private static readonly Regex MarkedAndSpace = new($"(?:{Clock}|{Side})\\s*", RegexOptions.IgnoreCase);
    private static readonly Regex BareAndSpace = new(Bare + @"\s*");
    private static readonly Regex Any = new($"{Clock}|{Side}|{Bare}|{English}", RegexOptions.IgnoreCase);

    /// <summary>The text says where something is on the map, the scenario's place names left aside.</summary>
    public static bool Has(string? text, IEnumerable<string>? placeNames = null)
    {
        if (string.IsNullOrWhiteSpace(text)) return false;
        string v = text;
        foreach (var n in Names(placeNames)) v = v.Replace(n, " ");
        return Any.IsMatch(v);
    }

    /// <summary>
    /// Text for the AI prompt without positions ("동쪽 진입로" → "진입로", "남서부 핵심 분지" → "핵심 분지"); place names
    /// stay as they are ("남서 군체 핵심부"). About 30 city descriptions have positions, and an AI that copied one
    /// into a line had its whole script replaced by the built-in one (T050).
    /// </summary>
    public static string Remove(string? text, IEnumerable<string>? placeNames = null)
    {
        if (string.IsNullOrWhiteSpace(text)) return "";
        var keep = Names(placeNames);
        string v = text;
        for (int i = 0; i < keep.Count; i++) v = v.Replace(keep[i], $"\uE000{i}\uE001");
        v = MarkedAndSpace.Replace(v, "");
        v = BareAndSpace.Replace(v, "");
        v = Regex.Replace(v, "\uE000(\\d+)\uE001", m => keep[int.Parse(m.Groups[1].Value)]);
        return Regex.Replace(v, @"[ \t]{2,}", " ").Trim();
    }

    /// <summary>
    /// A spec text without clock positions and "…쪽/…방향" sides (T027). Bare sides ("북부") stay: the spec has no
    /// place names to tell "남부 정제소" from a position, and the AI's texts were checked with them already.
    /// The caller tidies the spaces left.
    /// </summary>
    public static string RemoveMarked(string text) => Marked.Replace(text, "");

    private static List<string> Names(IEnumerable<string>? placeNames) =>
        (placeNames ?? Enumerable.Empty<string>()).Where(n => n.Length >= 2).Distinct().OrderByDescending(n => n.Length).ToList();
}
