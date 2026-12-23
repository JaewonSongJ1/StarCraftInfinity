namespace ScxTool;

/// <summary>
/// The AI quality setting (T102, user 2026-12-24 after the T101 cost measure): three tiers in place of the four
/// thinking levels.
///   none: no AI call at all; the world situation, previews, missions and briefings come from the built-in logic.
///   low:  every Gemini call goes to the light model, without thinkingConfig.
///   high: the world situation (turn plan) and previews go to the light model, without thinkingConfig; the mission
///         (with its briefing, and its retry) goes to the heavy model with thinking "low". (default)
/// The model names live only here. A Gemini model typed in the settings (aiModel) is not used: the table decides.
/// Another provider (OpenAI, Claude, Ollama ...) uses its own model for every call and no thinking, low and high alike.
/// An empty or unknown value is high, and so is a settings file with only the old aiThinkingLevel.
/// </summary>
public static class AiQuality
{
    public const string None = "none";
    public const string Low = "low";
    public const string High = "high";
    public const string Default = High;
    public static readonly string[] Tiers = { None, Low, High };

    /// <summary>The light Gemini model: every call of low, the turn plan and previews of high.</summary>
    public const string LightModel = "gemini-3.5-flash-lite";
    /// <summary>The heavy Gemini model: the mission and its briefing in high.</summary>
    public const string HeavyModel = "gemini-4-helium";
    /// <summary>The thinking level the heavy model gets in high (T101: low thinks less and costs less than medium).</summary>
    public const string HeavyThinking = "low";

    /// <summary>What a call is for; the tier picks the model by it.</summary>
    public enum Use { TurnPlan, Preview, Mission, ConnectionTest }

    /// <summary>Who answers one call: the provider ("none" = no call), the model and the thinking level ("none" = no thinkingConfig).</summary>
    public sealed record Route(string Provider, string Model, string Thinking)
    {
        public bool Calls => Provider != "none";
    }

    public static string Normalize(string? raw)
    {
        string v = (raw ?? "").Trim().ToLowerInvariant();
        return Tiers.Contains(v) ? v : Default;
    }

    /// <summary>The tier of these settings (the old aiThinkingLevel is not read: without aiQuality it is high).</summary>
    public static string Of(CampaignServer.ServerSettings s) => Normalize(s.AiQuality);

    /// <summary>The provider, model and thinking level of one call under these settings.</summary>
    public static Route For(CampaignServer.ServerSettings s, Use use)
    {
        string provider = AiMissionDirector.NormalizeProvider(s.AiProvider);
        string tier = Of(s);
        if (provider == "none" || tier == None) return new Route("none", "", "none");
        if (provider == "gemini")
        {
            bool heavy = tier == High && use is Use.Mission or Use.ConnectionTest;
            return heavy ? new Route(provider, HeavyModel, HeavyThinking) : new Route(provider, LightModel, "none");
        }
        string model = string.IsNullOrWhiteSpace(s.AiModel) ? AiMissionDirector.GetDefaultModel(provider) : s.AiModel.Trim();
        return new Route(provider, model, "none");
    }
}
