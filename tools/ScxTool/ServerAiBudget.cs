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
///   gemini-3.5-flash-lite: input $0.30, output $2.50 per million tokens (ai.google.dev pricing page), at 1,400 won
///   to the dollar (above 1,340).
///   T167: a call on the server's key may write at most <see cref="MaxOutputTokens"/> (AiMissionDirector cuts the
///   caller's limit down to it), and its price is the cost of a call that writes all of it, so even a call that runs
///   to the limit costs no more than it is counted at. The output caps are a little over twice the most measured on
///   2026-12-25 (T163: world situation 937, mission 889 tokens; preview about 80, T101); the inputs are above the most
///   measured (world situation 5,873 / T101 8,000, mission 9,758, preview about 2,000).
///   That gives about 10.4 won a world-situation plan, 12.0 won a mission call and 2.5 won a preview.
///   flash-lite without thinkingConfig wrote no thinking tokens (T163 log: 생각토큰=-).
///   The same prices stand for another provider's light model when the server uses one (they cost more: README 4).
/// </summary>
public static class ServerAiBudget
{
    public const double InputUsdPerMillion = 0.30;
    public const double OutputUsdPerMillion = 2.50;
    public const double KrwPerUsd = 1400;

    public const string Mission = "mission", TurnPlan = "turnplan", Preview = "preview";

    /// <summary>Per kind: the input counted (above the most measured) and the output cap of a call on the server's key.</summary>
    private static readonly Dictionary<string, (int In, int Out)> Tokens = new()
    {
        [TurnPlan] = (8000, 2000),
        [Mission] = (12000, 2000),
        [Preview] = (2500, 400),
    };

    /// <summary>The usage keys of the day's spending, one per kind.</summary>
    public static readonly string[] Keys = Tokens.Keys.Select(Key).ToArray();

    public static string Key(string kind) => "cost:" + kind;

    /// <summary>The won one call of this kind is counted at: the cost of a call that writes its whole output cap.</summary>
    public static double PriceKrw(string kind)
    {
        var t = Tokens.TryGetValue(kind, out var v) ? v : Tokens[Mission];
        return (t.In * InputUsdPerMillion + t.Out * OutputUsdPerMillion) / 1_000_000 * KrwPerUsd;
    }

    /// <summary>The most a call of this kind on the server's key may write (T167); the player's own key keeps the caller's limit.</summary>
    public static int MaxOutputTokens(string kind) => (Tokens.TryGetValue(kind, out var v) ? v : Tokens[Mission]).Out;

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
