namespace ScxTool;

/// <summary>
/// The AI quality setting (T102; T163: three tiers, the page's AI 없음 / 낮음 / 높음).
///   none: no AI call at all; the world situation, previews, missions and briefings come from the built-in logic.
///   low:  every call (turn plan, previews, the mission and its retry) goes to the light model, without thinkingConfig.
///         Online the server's own key pays for it (AiRuntimePolicy); the default.
///   high: the world situation (turn plan) and previews go to the light model, without thinkingConfig; the mission
///         (with its briefing, and its retry) goes to the heavy model with thinking "low". Only with the player's own key.
/// The model names live only here (T107: a light and a heavy model for each of the four providers a player may bring
/// a key for: Gemini, Claude, OpenAI, DeepSeek). A model typed in the settings (aiModel) or sent as X-AI-Model is not
/// used for them: the table decides. Ollama (local only) uses its own model for every call, without thinking.
/// An empty or unknown value is low, and so is a settings file with only the old aiThinkingLevel.
/// </summary>
public static class AiQuality
{
    public const string None = "none";
    public const string Low = "low";
    public const string High = "high";
    public const string Default = Low;
    public static readonly string[] Tiers = { None, Low, High };

    /// <summary>The light Gemini model: the turn plan and previews.</summary>
    public const string LightModel = "gemini-3.5-flash-lite";
    /// <summary>The heavy Gemini model: the mission and its briefing.</summary>
    public const string HeavyModel = "gemini-4-helium";
    /// <summary>The thinking level the heavy model gets in high (T101: low thinks less and costs less than medium).</summary>
    public const string HeavyThinking = "low";

    /// <summary>
    /// One provider's two models (T107): the light one (the turn plan and previews) and the heavy one (the mission), with the thinking each gets ("none" = as little as the model allows).
    /// Chosen from each company's model list on 2026-12-24 (prices and reasons in handoff/T107):
    ///   Gemini   gemini-3.5-flash-lite / gemini-4-helium (thinking low)            — T101/T102
    ///   Claude   claude-haiku-5-5 (thinking off) / claude-sonnet-5-5 (effort low)
    ///   OpenAI   gpt-6-luna (reasoning none) / gpt-6.2-sol (reasoning low)
    ///   DeepSeek deepseek-flash (thinking off) / deepseek-v4-pro (thinking, effort low)
    /// </summary>
    public sealed record ProviderModels(string Light, string LightThinking, string Heavy, string HeavyThinking);

    public static readonly System.Collections.Generic.IReadOnlyDictionary<string, ProviderModels> Table =
        new System.Collections.Generic.Dictionary<string, ProviderModels>
        {
            ["gemini"] = new(LightModel, "none", HeavyModel, HeavyThinking),
            ["claude"] = new("claude-haiku-5-5", "none", "claude-sonnet-5-5", "low"),
            ["openai"] = new("gpt-6-luna", "none", "gpt-6.2-sol", "low"),
            ["deepseek"] = new("deepseek-flash", "none", "deepseek-v4-pro", "low"),
        };

    /// <summary>What a call is for; the tier picks the model by it.</summary>
    public enum Use { TurnPlan, Preview, Mission, ConnectionTest }

    /// <summary>Who answers one call: the provider ("none" = no call), the model and the thinking level ("none" = no thinkingConfig).</summary>
    public sealed record Route(string Provider, string Model, string Thinking)
    {
        public bool Calls => Provider != "none";
    }

    /// <summary>none, low or high (T163: anything else is low).</summary>
    public static string Normalize(string? raw)
    {
        string v = (raw ?? "").Trim().ToLowerInvariant();
        return Tiers.Contains(v) ? v : Default;
    }

    /// <summary>The tier of these settings (the old aiThinkingLevel is not read: without aiQuality it is low).</summary>
    public static string Of(CampaignServer.ServerSettings s) => Normalize(s.AiQuality);

    /// <summary>The provider, model and thinking level of one call under these settings.</summary>
    public static Route For(CampaignServer.ServerSettings s, Use use)
    {
        string provider = AiMissionDirector.NormalizeProvider(s.AiProvider);
        string tier = Of(s);
        if (provider == "none" || tier == None) return new Route("none", "", "none");
        if (Table.TryGetValue(provider, out var m))
        {
            bool heavy = tier == High && use is Use.Mission or Use.ConnectionTest;
            return heavy ? new Route(provider, m.Heavy, m.HeavyThinking) : new Route(provider, m.Light, m.LightThinking);
        }
        string model = string.IsNullOrWhiteSpace(s.AiModel) ? AiMissionDirector.GetDefaultModel(provider) : s.AiModel.Trim();
        return new Route(provider, model, "none");
    }
}
