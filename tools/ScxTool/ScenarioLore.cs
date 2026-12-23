using System.Text;
using System.Text.RegularExpressions;

namespace ScxTool;

/// <summary>
/// The part of a scenario's SCENARIO.md that goes into an AI prompt (T056). The file was cut after its first
/// 3,200 characters, which for the longer scenarios left out the timeline and the character tables; now its "##"
/// sections are taken by importance (story and factions, timeline, characters before map and data notes) until
/// the budget is used, and printed in the file's own order. The author line (with an email address) never goes in.
/// </summary>
public static class ScenarioLore
{
    public static string Load(string workspaceRoot, string? scenarioId, int budget)
    {
        try
        {
            string safeId = new string((scenarioId ?? "").Where(c => char.IsLetterOrDigit(c) || c == '_' || c == '-').ToArray());
            if (safeId.Length == 0) return "";
            string path = Path.Combine(workspaceRoot, "scenarios", safeId, "SCENARIO.md");
            return File.Exists(path) ? Excerpt(File.ReadAllText(path, Encoding.UTF8), budget) : "";
        }
        catch { return ""; }
    }

    private static readonly Regex AuthorLine = new(@"저작자|작성자|\bauthors?\b|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", RegexOptions.IgnoreCase);

    /// <summary>Lower ranks go in first: 0 the title block, then story, factions, timeline, characters; map and data notes last.</summary>
    private static int Rank(string heading)
    {
        if (heading.Length == 0) return 0;
        if (Regex.IsMatch(heading, "세계관|배경|스토리|개요|세력|주역|군웅|구도")) return 1;
        if (Regex.IsMatch(heading, "연표|연도별 대표 역사|사건|타임라인|챕터|전개|arcs", RegexOptions.IgnoreCase)) return 2;
        if (Regex.IsMatch(heading, "인물|로스터|briefingCast", RegexOptions.IgnoreCase)) return 3;
        return 4;
    }

    public static string Excerpt(string md, int budget)
    {
        var lines = md.Replace("\r\n", "\n").Split('\n').Where(l => !AuthorLine.IsMatch(l));
        // Sections: the text before the first "## " heading, then one per "## " heading.
        var sections = new List<(string Heading, StringBuilder Text)> { ("", new StringBuilder()) };
        foreach (var line in lines)
        {
            if (line.StartsWith("## ")) sections.Add((line[3..].Trim(), new StringBuilder()));
            sections[^1].Text.Append(line).Append('\n');
        }
        var texts = sections.Select(s => s.Text.ToString().TrimEnd() + "\n").ToList();
        if (texts.Sum(t => t.Length) <= budget) return string.Concat(texts).Trim();

        var take = new string?[texts.Count];
        int left = budget;
        foreach (int i in Enumerable.Range(0, texts.Count).OrderBy(i => Rank(sections[i].Heading)).ThenBy(i => i))
        {
            if (left <= 0) break;
            if (texts[i].Length <= left) { take[i] = texts[i]; left -= texts[i].Length; }
            else if (left >= 400)
            {
                // Cut at a line end so a table row is not half there.
                string part = texts[i][..left];
                int nl = part.LastIndexOf('\n');
                take[i] = (nl > 0 ? part[..nl] : part) + "\n…(이하 생략)\n";
                left = 0;
            }
        }
        return string.Concat(take.Where(t => t != null)).Trim();
    }
}
