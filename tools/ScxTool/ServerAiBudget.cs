using System;
using System.Collections.Generic;
using System.Linq;

namespace ScxTool;

/// <summary>
/// The server's AI money for one day (T163), counted in won before each call on the server's key, retries included.
/// The ai_usage table only adds one, so each call adds one to its kind's count for the day ("cost:mission",
/// "cost:turnplan", "cost:preview"), and the day's spending is the counts times each kind's price below.
/// The prices are set a little above the real cost, so the real spending stays under SERVER_AI_DAILY_BUDGET_KRW.
///
/// Where the prices come from (all in one place, change them here):
///   gemini-3.5-flash-lite: input $0.30, output $2.50 per million tokens (ai.google.dev pricing page).
///   Tokens per call (T101 measurements): world situation about 8,000 in / 900 out, mission briefing about 7,300 /
///   870, region preview about 2,000 / 80. Each is taken 1.5 times over, at 1,400 won to the dollar (above 1,340).
///   That gives about 9.8 won a world-situation plan, 9.2 won a mission call and 1.7 won a preview.
///   The same prices stand for another provider's light model when the server uses one.
/// </summary>
public static class ServerAiBudget
{
    public const double InputUsdPerMillion = 0.30;
    public const double OutputUsdPerMillion = 2.50;
    public const double KrwPerUsd = 1400;
    public const double Margin = 1.5;

    public const string Mission = "mission", TurnPlan = "turnplan", Preview = "preview";

    private static readonly Dictionary<string, (int In, int Out)> Tokens = new()
    {
        [TurnPlan] = (8000, 900),
        [Mission] = (7300, 870),
        [Preview] = (2000, 80),
    };

    /// <summary>The usage keys of the day's spending, one per kind.</summary>
    public static readonly string[] Keys = Tokens.Keys.Select(Key).ToArray();

    public static string Key(string kind) => "cost:" + kind;

    /// <summary>The won one call of this kind is counted at.</summary>
    public static double PriceKrw(string kind)
    {
        var t = Tokens.TryGetValue(kind, out var v) ? v : Tokens[Mission];
        return (t.In * InputUsdPerMillion + t.Out * OutputUsdPerMillion) / 1_000_000 * KrwPerUsd * Margin;
    }

    /// <summary>The kind of a call from its log purpose: "turn plan", "preview", "key check"/"connection test", else a mission.</summary>
    public static string KindOf(string purpose)
    {
        string p = (purpose ?? "").ToLowerInvariant();
        if (p.StartsWith("turn plan")) return TurnPlan;
        if (p.StartsWith("preview") || p.StartsWith("key check") || p.StartsWith("connection test")) return Preview;
        return Mission;
    }

    /// <summary>The day's budget in won: SERVER_AI_DAILY_BUDGET_KRW, default 10,000.</summary>
    public static int BudgetKrw => AiRuntimePolicy.GetEnvInt("SERVER_AI_DAILY_BUDGET_KRW", 10000);

    /// <summary>The won spent so far today, from the counts of <see cref="Keys"/>.</summary>
    public static double SpentKrw(IReadOnlyDictionary<string, int> counts) =>
        Tokens.Keys.Sum(k => (counts.TryGetValue(Key(k), out int n) ? n : 0) * PriceKrw(k));

    /// <summary>Spent: not enough is left for one more mission call.</summary>
    public static bool Exhausted(IReadOnlyDictionary<string, int> counts) => SpentKrw(counts) + PriceKrw(Mission) > BudgetKrw;
}
