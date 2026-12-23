using System.Collections.Concurrent;

namespace ScxTool;

/// <summary>
/// How much the model thinks before it answers (T062): none | low | medium | high. Only Gemini gets it
/// (generationConfig.thinkingConfig.thinkingLevel); other providers ignore it. An empty setting means the default,
/// medium, so a settings file from before T062 thinks too; "none" turns it off.
/// </summary>
public static class AiThinking
{
    public const string Default = "medium";
    public static readonly string[] Levels = { "none", "low", "medium", "high" };

    public static string Normalize(string? raw)
    {
        string v = (raw ?? "").Trim().ToLowerInvariant();
        if (v.Length == 0) return Default;
        return Levels.Contains(v) ? v : Default;
    }

    /// <summary>The level a call sends: the setting's for Gemini, none for every other provider.</summary>
    public static string Effective(CampaignServer.ServerSettings s) =>
        AiMissionDirector.NormalizeProvider(s.AiProvider) == "gemini" ? Normalize(s.AiThinkingLevel) : "none";

    /// <summary>
    /// Output room for the thinking (Gemini counts thought tokens inside maxOutputTokens), so the answer is not cut
    /// short by the model's own thoughts.
    /// </summary>
    public static int Allowance(string level) => level switch
    {
        "low" => 2048,
        "medium" => 8192,
        "high" => 16384,
        _ => 0
    };
}

/// <summary>One AI call (T062): what it was for, how long it took and how many tokens it used. Never the key or the prompt.</summary>
public sealed class AiCallRecord
{
    public string Purpose { get; set; } = "";
    public string Provider { get; set; } = "";
    public string Model { get; set; } = "";
    public string Thinking { get; set; } = "none";
    public long Ms { get; set; }
    public int? InputTokens { get; set; }
    public int? OutputTokens { get; set; }
    public int? ThoughtTokens { get; set; }
    public string? FinishReason { get; set; }
    /// <summary>The model refused the thinking setting (HTTP 400) and was called again without it.</summary>
    public bool RetriedWithoutThinking { get; set; }
    public string Status { get; set; } = "ok";
    public string UtcTime { get; set; } = "";

    public string LogLine() =>
        $"[AI 호출] {Purpose} {Provider}/{Model} 생각={Thinking}{(RetriedWithoutThinking ? "(거부→없이 재시도)" : "")} " +
        $"{Ms}ms 입력={Show(InputTokens)} 출력={Show(OutputTokens)} 생각토큰={Show(ThoughtTokens)}" +
        $"{(string.IsNullOrEmpty(FinishReason) ? "" : $" 끝={FinishReason}")} {Status}";

    private static string Show(int? n) => n?.ToString() ?? "-";
}

/// <summary>The server log of AI calls (T062): one line each, and the last ones kept for the samples tool.</summary>
public static class AiCallLog
{
    private const int Keep = 200;
    private static readonly ConcurrentQueue<AiCallRecord> RecentQueue = new();

    public static void Add(AiCallRecord r)
    {
        r.UtcTime = DateTime.UtcNow.ToString("o");
        Console.WriteLine(r.LogLine());
        RecentQueue.Enqueue(r);
        while (RecentQueue.Count > Keep && RecentQueue.TryDequeue(out _)) { }
    }

    /// <summary>The calls since the given time, oldest first.</summary>
    public static List<AiCallRecord> Since(DateTime utc) =>
        RecentQueue.Where(r => DateTime.Parse(r.UtcTime, null, System.Globalization.DateTimeStyles.RoundtripKind) >= utc).ToList();
}
