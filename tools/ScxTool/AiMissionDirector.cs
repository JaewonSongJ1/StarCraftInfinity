using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization.Metadata;
using System.Threading.Tasks;

namespace ScxTool;

/// <summary>
/// Connects StarCraft Infinity to a user-configured LLM provider (Gemini, OpenAI, Claude, or local Ollama)
/// to generate scenario-aware mission titles, descriptions, Korean briefing dialogue, and English voice scripts.
/// Always falls back cleanly to built-in scenario templates if AI is disabled, unconfigured, offline, or invalid.
/// </summary>
public static class AiMissionDirector
{
    private static readonly HttpClient Http = new()
    {
        Timeout = TimeSpan.FromSeconds(45)
    };

    private static readonly JsonSerializerOptions ReadJson = new()
    {
        PropertyNameCaseInsensitive = true,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver()
    };

    public sealed class MissionPromptContext
    {
        public string ScenarioId { get; set; } = StrategicMapEngine.DefaultScenarioId;
        public string ScenarioName { get; set; } = "";
        public string MissionId { get; set; } = "EP01_M01";
        public int MissionNumber { get; set; } = 1;
        public string MissionLimitLabel { get; set; } = "10";
        public string PlayerRace { get; set; } = "Terran";
        public string PlayerFactionName { get; set; } = "";
        public string CommanderLabel { get; set; } = "사령부";
        public string HeroName { get; set; } = "";
        /// <summary>raceStorylines[race].missionDirective (T067: in place of the Earth-only goal lines).</summary>
        public string StoryDirective { get; set; } = "";
        /// <summary>raceStorylines[race].vsTerranDirective / vsZergDirective for the first enemy's race.</summary>
        public string VsDirective { get; set; } = "";
        public int HeroLevel { get; set; } = 1;
        public string Enemy1Race { get; set; } = "Zerg";
        public string Enemy1FactionName { get; set; } = "";
        public string Enemy2Race { get; set; } = "Protoss";
        public string Enemy2FactionName { get; set; } = "";
        public bool UseTwoEnemies { get; set; }
        public string NodeName { get; set; } = "전선 교두보";
        public string BattleType { get; set; } = "border_clash";
        public string BattleLabel { get; set; } = "접경 지역 공방전";
        public string MissionArchetype { get; set; } = "";
        public string MissionArchetypeLabel { get; set; } = "";
        public string RegionLore { get; set; } = "";
        public string MissionOverview { get; set; } = "";
        public int? HistoricalYear { get; set; }
        public string HistoricalEventTitle { get; set; } = "";
        public string HistoricalEventSummary { get; set; } = "";
        public string AllianceLabel { get; set; } = "";
        public string AlliedPartnerFactionName { get; set; } = "";
        public string EliminatedFactionsSummary { get; set; } = "";
        public string RemainingEnemiesSummary { get; set; } = "";
        public string DifficultyLabel { get; set; } = "입문 (손풀기)";
        public int DifficultyTier { get; set; } = 1;
        public string PreviousBattleSummary { get; set; } = "";
        /// <summary>Place and faction names kept whole when compass sides are taken out of the lore (T056).</summary>
        public List<string> PlaceNames { get; set; } = new();
        /// <summary>Mission type instructions and the conference: cast, meeting flow and rules (T039).</summary>
        public string BriefingSection { get; set; } = "";
        /// <summary>
        /// The conference check of a script, after the server's own mending (T105): the problems left. A script with
        /// problems is asked for once more with them listed. Null = no check here.
        /// </summary>
        public Func<AiMissionCreative, List<string>>? ScriptCheck { get; set; }
    }

    public sealed class AiMissionCreative
    {
        public string? Title { get; set; }
        public string? Description { get; set; }
        /// <summary>The briefing conference script (T039).</summary>
        public string? Scene { get; set; }
        public List<AiScriptEvent>? Events { get; set; }

        public ConferenceDirector.Script? ToScript(string meetingType) => Events == null ? null : new()
        {
            MeetingType = meetingType,
            Scene = Scene ?? "",
            Source = "ai",
            Events = Events.Select(e => new ConferenceDirector.Event { Type = e.Type ?? "", Who = e.Who ?? "", Ko = e.Ko, En = e.En, Objective = e.Objective }).ToList()
        };
    }

    public sealed class AiScriptEvent
    {
        public string? Type { get; set; }
        public string? Who { get; set; }
        public string? Ko { get; set; }
        public string? En { get; set; }
        public bool Objective { get; set; }
    }

    public sealed record AiGenerationResult(
        bool UsedAi,
        string Provider,
        string Model,
        AiMissionCreative? Creative,
        string Note)
    {
        /// <summary>The mission was asked for a second time (a broken answer, or a script that failed the check; T105).</summary>
        public bool Retried { get; init; }
        /// <summary>What became of the AI script (T105): null = used as it came, "fixed" = used after mending, "fallback" = the built-in script instead.</summary>
        public string? ScriptOutcome { get; init; }
        /// <summary>Why the AI call failed (T107): <see cref="AiProviderException.Kind"/>, or null.</summary>
        public string? ErrorKind { get; init; }
    }

    public sealed record AiTestResult(
        bool Ok,
        string Provider,
        string Model,
        long LatencyMs,
        string Message);

    public sealed record AiModelsResult(
        bool Ok,
        string Provider,
        List<string> Models,
        string Message);

    public static string NormalizeProvider(string? raw) => (raw ?? "none").Trim().ToLowerInvariant() switch
    {
        "gemini" or "google" => "gemini",
        "openai" or "gpt" => "openai",
        "claude" or "anthropic" => "claude",
        "deepseek" => "deepseek",   // T107
        "ollama" or "local" => "ollama",
        _ => "none"
    };

    public static string GetDefaultModel(string provider) => NormalizeProvider(provider) switch
    {
        "gemini" => "gemini-4-helium",   // T062: the user's choice, to see what the app can do
        "openai" => AiQuality.Table["openai"].Heavy,     // T107: the tier table decides; this is only a fallback name
        "claude" => AiQuality.Table["claude"].Heavy,
        "deepseek" => AiQuality.Table["deepseek"].Heavy,
        "ollama" => "llama3.1",
        _ => ""
    };

    public static AiGenerationResult TryGenerateCreative(
        string workspaceRoot,
        CampaignServer.ServerSettings settings,
        MissionPromptContext ctx)
    {
        // T102: the AI quality tier picks the model and the thinking level ("none" = no call)
        var route = AiQuality.For(settings, AiQuality.Use.Mission);
        string provider = route.Provider, model = route.Model;
        if (!route.Calls)
            return new AiGenerationResult(false, "none", "", null, "AI 미사용 (내장 템플릿)");

        if (provider != "ollama" && string.IsNullOrWhiteSpace(settings.AiApiKey))
            return new AiGenerationResult(false, provider, model, null, "API 키 미설정 — 내장 템플릿 사용");

        try
        {
            // The lore without compass positions, place names kept (T056 review): the script may not say where things are.
            string lore = ConferenceDirector.WithoutPositions(LoadScenarioLore(workspaceRoot, ctx.ScenarioId), ctx.PlaceNames);
            string systemPrompt = BuildSystemPrompt();
            string userPrompt = BuildUserPrompt(ctx, lore);

            // An answer that does not read as the script (broken JSON, no events) is asked for once more (T035), and so
            // is a script that fails the conference check after the server's mending, with its problems listed (T105).
            // At most two calls; the last answer that reads goes on (the compiler falls back if it still fails).
            AiMissionCreative? best = null;
            bool retried = false;
            string prompt = userPrompt;
            for (int attempt = 1; attempt <= 2; attempt++)
            {
                string rawText;
                try
                {
                    rawText = CallProviderAsync(provider, model, settings.AiApiKey, settings.AiBaseUrl, systemPrompt, prompt, BriefingMaxOutputTokens,
                        route.Thinking, attempt == 1 ? "mission" : "mission (retry)")
                        .GetAwaiter().GetResult();
                }
                catch (AiProviderException ex) when (best != null && ex.Kind is AiProviderException.ServerBudget or AiProviderException.ServerUnavailable)
                {
                    break;   // T163: the retry was not sent (the server's budget); the first script goes on
                }
                var parsed = TryParseCreative(rawText, out string? why);
                if (parsed == null)
                {
                    Console.WriteLine($"[AI 경고] 미션 브리핑 응답 {attempt}번째를 읽지 못함({why})" + (attempt == 1 ? " → 한 번 더 요청" : ""));
                    if (attempt == 1) { retried = true; prompt = userPrompt; }
                    continue;
                }
                SanitizeCreative(parsed, ctx);
                best = parsed;
                var problems = ctx.ScriptCheck?.Invoke(parsed) ?? new List<string>();
                if (problems.Count == 0 || attempt == 2) break;
                Console.WriteLine($"[브리핑] AI 대본이 검사에 걸려 문제를 알려 주고 한 번 더 요청합니다: {string.Join("; ", problems.Take(4))}");
                prompt = userPrompt + RetryNote(problems);
                retried = true;
            }
            if (best == null)
            {
                return new AiGenerationResult(false, provider, model, null, "AI 응답 형식 불완전 — 내장 템플릿 사용") { Retried = retried };
            }

            return new AiGenerationResult(true, provider, model, best, $"AI 생성 완료 ({provider}/{model})") { Retried = retried };
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[AI 경고] 미션 브리핑 AI 실패({provider}/{model}) → 내장 템플릿 사용: {ex.Message}");
            return new AiGenerationResult(false, provider, model, null, $"AI 연결 실패({ex.Message}) — 내장 템플릿 사용") { ErrorKind = (ex as AiProviderException)?.Kind ?? AiProviderException.Other };
        }
    }

    /// <summary>
    /// The note added to the prompt when the script is asked for again (T105): the check's problems, in Korean as the
    /// checker writes them.
    /// </summary>
    internal static string RetryNote(IEnumerable<string> problems) =>
        "\n\nYOUR PREVIOUS ANSWER BROKE THESE RULES (the server's check; \"사건 N\" is the N-th event). Write the whole answer again as the same JSON, keeping every rule above and fixing each of these:\n"
        + string.Join("\n", problems.Take(8).Select(p => "- " + p));

    public sealed class MissionPreviewRequest
    {
        public string ScenarioId { get; set; } = StrategicMapEngine.DefaultScenarioId;
        public string ScenarioName { get; set; } = "";
        public string NodeId { get; set; } = "";
        public string NodeName { get; set; } = "";
        public string Tileset { get; set; } = "";
        public string RegionLore { get; set; } = "";
        public string OwnerFactionName { get; set; } = "";
        public string PlayerFactionName { get; set; } = "";
        public string PlayerRace { get; set; } = "Terran";
        public bool IsOwnedByPlayer { get; set; }
        public string ArchetypeId { get; set; } = "";
        public string ArchetypeLabel { get; set; } = "";
        public int PlayerNodeCount { get; set; }
        public int TotalNodeCount { get; set; }
        public string Enemy1FactionName { get; set; } = "";
        public string Enemy2FactionName { get; set; } = "";
        public string LossReason { get; set; } = "";
        public int? HistoricalYear { get; set; }
        public string HistoricalEventTitle { get; set; } = "";
        public string HistoricalEventSummary { get; set; } = "";
        public string AllianceLabel { get; set; } = "";
        public string EliminatedFactionsSummary { get; set; } = "";
        public string RemainingEnemiesSummary { get; set; } = "";
    }

    public sealed class AiPreviewPayload
    {
        public string? ArchetypeLabel { get; set; }
        public string? Overview { get; set; }
    }

    public sealed record AiPreviewResult(
        bool UsedAi,
        string Provider,
        string Model,
        string? ArchetypeLabel,
        string? Overview,
        string Note);

    /// <summary>
    /// Selects the grammatically correct Korean particle based on the last Hangul syllable's jongseong (batchim).
    /// Supports pairs: "이/가", "을/를", "은/는", "과/와", "으로/로".
    /// </summary>
    public static string KoJosa(string? word, string pair)
    {
        string w = (word ?? "").Trim();
        int lastHangul = -1;
        for (int i = w.Length - 1; i >= 0; i--)
        {
            char c = w[i];
            if (c >= 0xAC00 && c <= 0xD7A3)
            {
                lastHangul = c;
                break;
            }
        }
        int jong = lastHangul >= 0 ? (lastHangul - 0xAC00) % 28 : 0;
        bool hasBatchim = jong != 0;
        return pair switch
        {
            "이/가" => w + (hasBatchim ? "이" : "가"),
            "을/를" => w + (hasBatchim ? "을" : "를"),
            "은/는" => w + (hasBatchim ? "은" : "는"),
            "과/와" => w + (hasBatchim ? "과" : "와"),
            "으로/로" => w + ((hasBatchim && jong != 8) ? "으로" : "로"),
            _ => w
        };
    }

    /// <summary>
    /// raceStorylines[player race].vsTerranDirective / vsZergDirective when the previewed city belongs to an enemy of
    /// that race (found by the owner's faction name), else "".
    /// </summary>
    internal static string PreviewVsDirective(ScenarioDefinition? sc, MissionPreviewRequest req, out string ownerRace)
    {
        ownerRace = "";
        if (sc == null || req.IsOwnedByPlayer || string.IsNullOrWhiteSpace(req.OwnerFactionName)) return "";
        if (!sc.RaceStorylines.TryGetValue(req.PlayerRace, out var rs)) return "";
        string owner = req.OwnerFactionName.Trim();
        var fac = sc.Factions.FirstOrDefault(f => f.Name == owner || ConferenceDirector.ShortName(f.Name) == ConferenceDirector.ShortName(owner));
        if (fac == null || fac.Race.Equals(req.PlayerRace, StringComparison.OrdinalIgnoreCase)) return "";
        ownerRace = fac.Race;
        return fac.Race switch { "Terran" => rs.VsTerranDirective, "Zerg" => rs.VsZergDirective, _ => "" };
    }

    public static AiPreviewResult TryGenerateMissionPreview(
        string workspaceRoot,
        CampaignServer.ServerSettings settings,
        MissionPreviewRequest req)
    {
        var route = AiQuality.For(settings, AiQuality.Use.Preview);   // T102
        string provider = route.Provider, model = route.Model;
        if (!route.Calls)
            return new AiPreviewResult(false, "none", "", null, null, "AI 미사용");

        if (provider != "ollama" && string.IsNullOrWhiteSpace(settings.AiApiKey))
            return new AiPreviewResult(false, provider, model, null, null, "API 키 미설정");

        try
        {
            string lore = LoadScenarioLore(workspaceRoot, req.ScenarioId);
            string sysPrompt =
                """
                You are the Tactical Campaign Briefing Writer for StarCraft Infinity.
                Write a concise, vivid, situation-specific Korean mission overview for the selected map city/region so the player can decide whether to attack this target next.

                HARD RULES:
                1. Output ONLY valid JSON: {"archetypeLabel":"...","overview":"..."} with NO markdown fences.
                2. Write natural, grammatically impeccable Korean. NEVER use mechanical parenthetical particles like '을(를)', '이(가)', '은(는)', '과(와)'.
                3. Focus strictly on the CURRENT battlefield situation and THIS mission's tactical objective/plan — do NOT merely repeat the fixed geography lore.
                4. Make the phrasing unique to this specific city, terrain, faction clash, and force balance (avoid repetitive boilerplate across different cities).
                5. If HistoricalYear is provided (e.g., Three Kingdoms), naturally start with that year (e.g. '서기 208년, ...'). If HistoricalEventTitle is provided, center the tactical preview on that exact historical battle and alliance structure.
                6. Keep 'overview' to 2-3 crisp sentences (100-210 Korean characters). Keep 'archetypeLabel' concise (4-12 Korean characters).
                7. STRICT SPEECH LEVEL (합쇼체 통일): EVERY sentence in 'overview' MUST end in polite formal Korean ('~합니다.', '~입니다.', '~하십시오.', '~바랍니다.'). NEVER mix plain/diary endings ('~한다.', '~된다.', '~이다.', '~있다.', '~하라.').
                8. NEVER mention official StarCraft canon characters (Raynor, Kerrigan, Zeratul, Mengsk, etc.).
                9. NEVER say where any force's base or start location is on the battle map: no clock directions ('7시', '11시 방향'), no compass directions for bases ('북서쪽 적 기지'), no coordinates. The player finds the enemy by scouting.
                """;

            var sb = new StringBuilder();
            sb.AppendLine($"Scenario: {req.ScenarioName} ({req.ScenarioId})");
            sb.AppendLine($"Selected City/Region: {req.NodeName} (Terrain: {req.Tileset})");
            sb.AppendLine($"Region Fixed Lore (background only, do NOT repeat verbatim): {req.RegionLore}");
            sb.AppendLine($"Player Faction: {req.PlayerFactionName} ({req.PlayerRace}) — Controlled Cities: {req.PlayerNodeCount}/{req.TotalNodeCount}");
            sb.AppendLine($"Current City Owner: {req.OwnerFactionName} (OwnedByPlayer: {req.IsOwnedByPlayer})");
            sb.AppendLine($"Suggested Archetype: {req.ArchetypeLabel} ({req.ArchetypeId})");
            if (!string.IsNullOrWhiteSpace(req.Enemy1FactionName))
                sb.AppendLine($"Primary Opponent: {req.Enemy1FactionName}");
            if (!string.IsNullOrWhiteSpace(req.Enemy2FactionName))
                sb.AppendLine($"Second Opponent / 3rd Party: {req.Enemy2FactionName}");
            if (!string.IsNullOrWhiteSpace(req.LossReason))
                sb.AppendLine($"Recent Loss Event: {req.LossReason}");
            if (req.HistoricalYear.HasValue)
                sb.AppendLine($"Current Campaign Year: 서기 {req.HistoricalYear.Value}년");
            if (!string.IsNullOrWhiteSpace(req.HistoricalEventTitle))
                sb.AppendLine($"Matched Historical Event: {req.HistoricalEventTitle}");
            if (!string.IsNullOrWhiteSpace(req.AllianceLabel))
                sb.AppendLine($"Battle Alliance Structure: {req.AllianceLabel}");
            if (!string.IsNullOrWhiteSpace(req.EliminatedFactionsSummary))
                sb.AppendLine($"Eliminated Factions (MUST naturally mention that these faction(s) have already been cleared and only the remaining enemy faction remains): {req.EliminatedFactionsSummary} | Remaining Enemy Faction(s): {req.RemainingEnemiesSummary}");
            if (!string.IsNullOrWhiteSpace(req.HistoricalEventSummary))
                sb.AppendLine($"Historical Event Context: {req.HistoricalEventSummary}");
            // The player's storyline rule against the city owner's race (T067: from raceStorylines, not an Earth-only rule).
            string vsRule = PreviewVsDirective(StrategicMapEngine.LoadScenario(workspaceRoot, req.ScenarioId), req, out string ownerRace);
            if (!string.IsNullOrWhiteSpace(vsRule))
                sb.AppendLine($"SPECIAL LORE RULE ({req.PlayerRace} vs {ownerRace}): {vsRule} State clearly a specific reason why the player MUST engage this city.");

            if (!string.IsNullOrWhiteSpace(lore))
            {
                sb.AppendLine();
                sb.AppendLine("--- SCENARIO REFERENCE ---");
                sb.AppendLine(lore.Length > 2400 ? lore[..2400] : lore);
            }

            string rawText = CallProviderAsync(provider, model, settings.AiApiKey, settings.AiBaseUrl, sysPrompt, sb.ToString(),
                thinkingLevel: route.Thinking, purpose: "preview")
                .GetAwaiter().GetResult();

            string cleaned = ExtractJsonObject(rawText);
            var parsed = JsonSerializer.Deserialize<AiPreviewPayload>(cleaned, ReadJson);
            if (parsed == null || string.IsNullOrWhiteSpace(parsed.Overview))
                return new AiPreviewResult(false, provider, model, null, null, "AI 프리뷰 응답 불완전");

            string overview = CleanSingleLine(parsed.Overview, 320) ?? "";
            string? archLabel = CleanSingleLine(parsed.ArchetypeLabel, 24);
            return new AiPreviewResult(true, provider, model, archLabel, overview, $"AI 전황 분석 완료 ({model})");
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[AI 경고] 지역 미리보기 AI 실패({provider}/{model}): {ex.Message}");
            return new AiPreviewResult(false, provider, model, null, null, $"AI 프리뷰 실패: {ex.Message}");
        }
    }

    public static AiTestResult TestConnection(CampaignServer.ServerSettings settings)
    {
        // T102: the model the tier uses for missions; quality "none" calls nothing
        var route = AiQuality.For(settings, AiQuality.Use.ConnectionTest);
        string provider = route.Provider, model = route.Model;
        if (!route.Calls)
            return new AiTestResult(false, "none", "", 0, NormalizeProvider(settings.AiProvider) == "none"
                ? "AI 제공자를 먼저 선택해 주세요."
                : "AI 품질이 'AI 없음'이라 AI를 부르지 않습니다.");

        if (provider != "ollama" && string.IsNullOrWhiteSpace(settings.AiApiKey))
            return new AiTestResult(false, provider, model, 0, "API 키를 입력해 주세요.");

        var sw = Stopwatch.StartNew();
        try
        {
            string raw = CallProviderAsync(
                provider,
                model,
                settings.AiApiKey,
                settings.AiBaseUrl,
                "Reply strictly with valid JSON: {\"status\":\"ok\"}",
                "Ping test. Return {\"status\":\"ok\"}.",
                thinkingLevel: route.Thinking, purpose: "connection test").GetAwaiter().GetResult();
            sw.Stop();

            if (string.IsNullOrWhiteSpace(raw))
                return new AiTestResult(false, provider, model, sw.ElapsedMilliseconds, "AI 응답이 비어 있습니다.");

            return new AiTestResult(
                true,
                provider,
                model,
                sw.ElapsedMilliseconds,
                $"연결 성공! ({provider} / {model} · {sw.ElapsedMilliseconds}ms)");
        }
        catch (Exception ex)
        {
            sw.Stop();
            return new AiTestResult(false, provider, model, sw.ElapsedMilliseconds, $"연결 실패: {ex.Message}");
        }
    }

    /// <summary>The answer of a key check (T107): result is ok | invalid_key | quota | model_missing | network | error.</summary>
    public sealed record KeyCheckResult(string Result, string Provider, string Model, long Ms, string Message);

    /// <summary>
    /// Checks a player's own key with one very small call to the model the tier uses for missions (T107). Never says
    /// the key; a provider's message is passed on only with the key taken out.
    /// </summary>
    public static KeyCheckResult CheckKey(string provider, string apiKey, string quality)
    {
        var settings = new CampaignServer.ServerSettings { AiProvider = provider, AiApiKey = apiKey, AiQuality = quality == AiQuality.None ? AiQuality.High : quality };
        var route = AiQuality.For(settings, AiQuality.Use.ConnectionTest);
        var sw = Stopwatch.StartNew();
        try
        {
            CallProviderRawAsync(route.Provider, route.Model, apiKey, null,
                "Reply strictly with valid JSON: {\"status\":\"ok\"}", "Ping test. Return {\"status\":\"ok\"}.",
                maxOutputTokens: 64, thinkingLevel: route.Thinking, purpose: "key check").GetAwaiter().GetResult();
            return new KeyCheckResult("ok", route.Provider, route.Model, sw.ElapsedMilliseconds, $"연결됨 ({route.Provider} / {route.Model})");
        }
        catch (Exception ex)
        {
            var e = AiProviderException.From(ex, apiKey);
            string msg = e.Kind switch
            {
                AiProviderException.InvalidKey => "키가 맞지 않습니다. 키를 다시 확인해 주세요.",
                AiProviderException.Quota => "크레딧이 부족하거나 사용 한도에 걸렸습니다. 제공자 계정을 확인해 주세요.",
                AiProviderException.ModelNotFound => $"이 키로는 {route.Model} 모델을 쓸 수 없습니다.",
                AiProviderException.Network => "제공자에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.",
                _ => "확인하지 못했습니다: " + (e.Message.Length > 200 ? e.Message[..200] : e.Message)
            };
            return new KeyCheckResult(e.Kind, route.Provider, route.Model, sw.ElapsedMilliseconds, msg);
        }
    }

    public static AiModelsResult ListModels(CampaignServer.ServerSettings settings)
    {
        string provider = NormalizeProvider(settings.AiProvider);
        if (provider == "none")
            return new AiModelsResult(false, "none", new List<string>(), "AI 제공자를 먼저 선택해 주세요.");
        if (provider != "ollama" && string.IsNullOrWhiteSpace(settings.AiApiKey))
            return new AiModelsResult(false, provider, new List<string>(), "API 키를 입력해 주세요.");

        try
        {
            List<string> models = provider switch
            {
                "gemini" => ListGeminiModelsAsync(settings.AiApiKey.Trim()).GetAwaiter().GetResult(),
                "openai" => ListOpenAiModelsAsync(settings.AiApiKey.Trim(), settings.AiBaseUrl).GetAwaiter().GetResult(),
                "ollama" => ListOllamaModelsAsync(settings.AiBaseUrl).GetAwaiter().GetResult(),
                "claude" or "deepseek" => new List<string> { AiQuality.Table[provider].Light, AiQuality.Table[provider].Heavy },
                _ => new List<string>()
            };

            if (models.Count == 0)
                return new AiModelsResult(false, provider, models, "사용 가능한 모델을 찾지 못했습니다.");

            return new AiModelsResult(true, provider, models, $"{models.Count}개 모델을 불러왔습니다.");
        }
        catch (Exception ex)
        {
            return new AiModelsResult(false, provider, new List<string>(), $"모델 목록 조회 실패: {ex.Message}");
        }
    }

    private static async Task<List<string>> ListGeminiModelsAsync(string apiKey)
    {
        // T070: the key goes in the x-goog-api-key header, never in the URL (a URL can end up in a proxy or a log).
        using var req = new HttpRequestMessage(HttpMethod.Get, $"{GeminiRoot()}/v1beta/models?pageSize=100");
        req.Headers.Add("x-goog-api-key", apiKey);
        using var res = await Http.SendAsync(req);
        string body = await res.Content.ReadAsStringAsync();
        if (!res.IsSuccessStatusCode)
            throw ProviderError("Gemini", (int)res.StatusCode, body);

        var list = new List<string>();
        var root = JsonNode.Parse(body);
        if (root?["models"] is JsonArray arr)
        {
            foreach (var item in arr)
            {
                string? name = item?["name"]?.GetValue<string>();
                if (string.IsNullOrWhiteSpace(name)) continue;
                var methods = item?["supportedGenerationMethods"]?.AsArray();
                bool supportsGen = methods == null || methods.Any(m => string.Equals(m?.GetValue<string>(), "generateContent", StringComparison.OrdinalIgnoreCase));
                if (!supportsGen) continue;
                string shortName = name.StartsWith("models/", StringComparison.OrdinalIgnoreCase) ? name["models/".Length..] : name;
                if (shortName.Contains("gemini", StringComparison.OrdinalIgnoreCase) && !shortName.Contains("embedding", StringComparison.OrdinalIgnoreCase))
                    list.Add(shortName);
            }
        }
        return list
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .OrderByDescending(m => m.Contains("flash-lite", StringComparison.OrdinalIgnoreCase))
            .ThenByDescending(m => m.Contains("flash", StringComparison.OrdinalIgnoreCase))
            .ThenByDescending(m => m, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    private static async Task<List<string>> ListOpenAiModelsAsync(string apiKey, string? baseUrl)
    {
        string rootUrl = string.IsNullOrWhiteSpace(baseUrl) ? "https://api.openai.com/v1" : baseUrl.Trim().TrimEnd('/');
        if (rootUrl.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase))
            rootUrl = rootUrl[..^"/chat/completions".Length];
        string url = $"{rootUrl}/models";

        using var req = new HttpRequestMessage(HttpMethod.Get, url);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
        using var res = await Http.SendAsync(req);
        string body = await res.Content.ReadAsStringAsync();
        if (!res.IsSuccessStatusCode)
            throw ProviderError("OpenAI", (int)res.StatusCode, body);

        var list = new List<string>();
        var root = JsonNode.Parse(body);
        if (root?["data"] is JsonArray arr)
        {
            foreach (var item in arr)
            {
                string? id = item?["id"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(id)) list.Add(id);
            }
        }
        return list.Distinct(StringComparer.OrdinalIgnoreCase).OrderBy(m => m, StringComparer.OrdinalIgnoreCase).ToList();
    }

    private static async Task<List<string>> ListOllamaModelsAsync(string? baseUrl)
    {
        string rootUrl = string.IsNullOrWhiteSpace(baseUrl) ? "http://localhost:11434" : baseUrl.Trim().TrimEnd('/');
        using var res = await Http.GetAsync($"{rootUrl}/api/tags");
        string body = await res.Content.ReadAsStringAsync();
        if (!res.IsSuccessStatusCode)
            throw ProviderError("Ollama", (int)res.StatusCode, body);

        var list = new List<string>();
        var root = JsonNode.Parse(body);
        if (root?["models"] is JsonArray arr)
        {
            foreach (var item in arr)
            {
                string? name = item?["name"]?.GetValue<string>();
                if (!string.IsNullOrWhiteSpace(name)) list.Add(name);
            }
        }
        return list;
    }

    /// <summary>How much of SCENARIO.md the mission prompt carries (T056: was the first 3,200 characters).</summary>
    public const int LoreBudget = 9000;

    private static string LoadScenarioLore(string workspaceRoot, string scenarioId)
    {
        // The story, factions, timeline and characters by importance, never the author line (T056).
        return ScenarioLore.Load(workspaceRoot, scenarioId ?? StrategicMapEngine.DefaultScenarioId, LoreBudget);
    }

    internal static string BuildSystemPrompt() =>
        """
        You are the Campaign Narrative Director for StarCraft Infinity, a dynamic single-player StarCraft: Brood War campaign engine.
        Generate immersive, concise mission metadata and the in-game briefing as a conference script (a video conference, or a meeting in person when the user prompt says so), strictly matching the given scenario's tone, faction names, characters and battle history.

        HARD RULES:
        1. NEVER use official canon StarCraft characters (Raynor, Kerrigan, Zeratul, Fenix, Tassadar, Aldaris, Mengsk, Artanis, DuGalle, Stukov, Duke, etc.).
        2. Output ONLY a single valid JSON object with NO markdown fences or commentary outside JSON.
        3. One script line is one speaker's turn: when a character keeps talking, it stays ONE line of several sentences (max 250 Korean characters; the briefing box scrolls), never two lines in a row by the same character.
        4. Keep each English voice line ("en") concise (1-3 sentences, max 200 characters), matching the tone of the Korean line for TTS audio synthesis.
        5. NEVER use mechanical Korean particle notation like '을(를)', '이(가)', '은(는)', '과(와)'. Write 100% natural Korean grammar.
        6. In 'description', strictly use polite formal Korean endings ('~합니다.', '~입니다.', '~하십시오.') consistently across all sentences — NEVER mix '~한다.' / '~이다.' plain endings.
        7. ONLY when a 'Historical Event Match' field is explicitly provided in the user prompt, weave that exact event name and year into the mission title and briefing. If no 'Historical Event Match' field is provided, NEVER invent or mention unrelated historical events.
        8. NEVER say where any force's base or start location is on the battle map — not in the title, description or briefing lines: no clock directions ('7시', '11시 방향', "7 o'clock"), no compass directions for bases ('북서쪽 적 기지', 'northwest base'), no coordinates. The player finds the enemy by scouting.
        9. The user prompt gives the mission type, the story of the mission, the conference participants (with the ids and personalities to use), the purpose of the meeting and the rules that hold. Follow every rule; how the conversation goes is yours to write. The game adds the speakers' names, never write them inside a line. Every line must fit the mission type's victory condition — a survival, resource or rescue briefing never orders the player to annihilate the enemy.
        10. Write a real conversation, not a list of announcements: the characters answer each other in their own voices, and the story (why here, why now, what is at stake) comes out in what they say. Enemies speak in their own voice (warnings, mockery, sarcasm, threats) and always leave before the plan and the mission goal are told. Keep the words plain for a player new to this world: few place names, other sides mostly by race (테란, 저그, 프로토스).
        11. The briefing is a tight conversation, neither a few lines nor a long one: 8 to 11 spoken lines (say and notice events together, one turn of speech each), about 400 to 550 Korean characters in all.
            Times, distances, counts and odds in Arabic digits ("6분 뒤", "3분 간격", "18분", "5,000"), never Korean number words ("여섯 분", "세 분", "육 분", "삼 분").
        12. JSON schema:
        {
          "title": "Mission title in Korean (max 34 chars)",
          "description": "2-line Korean tactical overview (max 140 chars)",
          "scene": "Who and where only, as the user prompt gives it (the server writes it)",
          "events": [
            {"type": "enter", "who": "<id>"},
            {"type": "say", "who": "<id>", "ko": "Korean line", "en": "English voice line"},
            {"type": "notice", "who": "<id>", "ko": "an announcement (someone arrives, a call comes in)", "en": "..."},
            {"type": "say", "who": "<id>", "ko": "the mission goal", "en": "...", "objective": true},
            {"type": "leave", "who": "<id>"}
          ]
        }
        """;

    internal static string BuildUserPrompt(MissionPromptContext ctx, string lore)
    {
        var sb = new StringBuilder();
        sb.AppendLine($"Scenario: {ctx.ScenarioName} (id: {ctx.ScenarioId})");
        sb.AppendLine($"Mission: {ctx.MissionId} (#{ctx.MissionNumber} / limit: {ctx.MissionLimitLabel})");
        sb.AppendLine($"Target Sector / City: {ctx.NodeName}");
        sb.AppendLine($"Battlefront Type: {ctx.BattleLabel} ({ctx.BattleType})");
        if (!string.IsNullOrWhiteSpace(ctx.MissionArchetypeLabel))
            sb.AppendLine($"Selected Mission Archetype: {ctx.MissionArchetypeLabel} ({ctx.MissionArchetype})");
        // Compass sides are taken out: a line that names one breaks the conference rules (T050).
        if (!string.IsNullOrWhiteSpace(ctx.RegionLore))
            sb.AppendLine($"Region Fixed Lore (never write compass directions or clock positions from it): {ConferenceDirector.WithoutPositions(ctx.RegionLore, ctx.PlaceNames)}");
        if (!string.IsNullOrWhiteSpace(ctx.MissionOverview))
            sb.AppendLine($"Player-Selected Tactical Mission Overview (MUST expand this situation into the title, description, and briefing dialogue): {ConferenceDirector.WithoutPositions(ctx.MissionOverview, ctx.PlaceNames)}");
        if (ctx.HistoricalYear.HasValue)
            sb.AppendLine($"Campaign Year: 서기 {ctx.HistoricalYear.Value}년");
        if (!string.IsNullOrWhiteSpace(ctx.HistoricalEventTitle))
            sb.AppendLine($"Historical Event Match: {ctx.HistoricalEventTitle}");
        if (!string.IsNullOrWhiteSpace(ctx.AllianceLabel))
            sb.AppendLine($"Battle Coalition / Alliance: {ctx.AllianceLabel}");
        if (!string.IsNullOrWhiteSpace(ctx.AlliedPartnerFactionName))
            sb.AppendLine($"Allied AI Partner fighting alongside the player: {ctx.AlliedPartnerFactionName}");
        if (!string.IsNullOrWhiteSpace(ctx.EliminatedFactionsSummary))
            sb.AppendLine($"Eliminated Factions (mention naturally that they are already cleared and only {ctx.RemainingEnemiesSummary} remains): {ctx.EliminatedFactionsSummary}");
        if (!string.IsNullOrWhiteSpace(ctx.HistoricalEventSummary))
            sb.AppendLine($"Historical Event Summary: {ctx.HistoricalEventSummary}");
        if (!string.IsNullOrWhiteSpace(ctx.StoryDirective))
            sb.AppendLine($"{ctx.PlayerRace} Storyline Goal: {ctx.StoryDirective}");
        if (!string.IsNullOrWhiteSpace(ctx.VsDirective))
            sb.AppendLine($"Special Rule vs {ctx.Enemy1Race} (MUST frame the battle with it): {ctx.VsDirective}");
        sb.AppendLine($"Difficulty: {ctx.DifficultyLabel} (Tier {ctx.DifficultyTier})");
        sb.AppendLine($"Player Faction: {ctx.PlayerFactionName} ({ctx.PlayerRace})");
        sb.AppendLine($"Default Commander: {ctx.CommanderLabel}");
        sb.AppendLine($"Active Hero: {ctx.HeroName} (Lv.{ctx.HeroLevel})");
        if (ctx.UseTwoEnemies)
            sb.AppendLine($"Enemies: {ctx.Enemy1FactionName} ({ctx.Enemy1Race}) AND {ctx.Enemy2FactionName} ({ctx.Enemy2Race})");
        else
            sb.AppendLine($"Enemy: {ctx.Enemy1FactionName} ({ctx.Enemy1Race})");

        if (!string.IsNullOrWhiteSpace(ctx.PreviousBattleSummary))
            sb.AppendLine($"Previous Battle Outcome: {ctx.PreviousBattleSummary}");

        if (!string.IsNullOrWhiteSpace(lore))
        {
            sb.AppendLine();
            sb.AppendLine("--- SCENARIO LORE REFERENCE ---");
            sb.AppendLine(lore);
        }

        if (!string.IsNullOrWhiteSpace(ctx.BriefingSection))
        {
            sb.AppendLine();
            sb.AppendLine("--- MISSION TYPE AND BRIEFING PATTERN ---");
            sb.Append(ctx.BriefingSection);
        }

        sb.AppendLine();
        sb.AppendLine("Generate the JSON object for this mission now.");
        return sb.ToString();
    }

    internal static async Task<string> CallProviderRawAsync(
        string provider,
        string model,
        string apiKey,
        string? baseUrl,
        string systemPrompt,
        string userPrompt,
        string? mapImageBase64Png = null,
        int maxOutputTokens = 2200,
        string thinkingLevel = "none",
        string purpose = "ai")
    {
        // T163: a call on the server's own key always goes out with the light model and no thinking, whatever the
        // caller picked, and is counted into the day's budget first (it throws, and nothing is sent, when the budget is
        // spent or the counts cannot be read).
        if (AiRuntimePolicy.IsServerPaid(provider, apiKey, baseUrl))
        {
            var light = AiRuntimePolicy.ServerCallRoute(provider, model);
            model = light.Model;
            thinkingLevel = light.Thinking;
            try { AiRuntimePolicy.SpendServerCall(purpose); }
            catch (AiProviderException ex)
            {
                Console.WriteLine($"[서버 AI] {purpose} 호출을 보내지 않음: {ex.Message}");
                throw;
            }
        }
        string? cleanImg = SanitizeBase64Png(mapImageBase64Png);
        // Every call goes in the server log with its time and tokens (T062); never the key or the prompt.
        var rec = new AiCallRecord { Purpose = purpose, Provider = provider, Model = model, Thinking = provider == "ollama" ? "none" : AiThinking.Normalize(thinkingLevel) };
        var sw = Stopwatch.StartNew();
        try
        {
            return provider switch
            {
                "gemini" => await CallGeminiAsync(model, apiKey.Trim(), systemPrompt, userPrompt, cleanImg, maxOutputTokens, rec),
                "openai" => await CallOpenAiAsync(model, apiKey.Trim(), baseUrl, systemPrompt, userPrompt, cleanImg, maxOutputTokens, rec),
                "claude" => await CallClaudeAsync(model, apiKey.Trim(), systemPrompt, userPrompt, cleanImg, maxOutputTokens, rec),
                "deepseek" => await CallOpenAiAsync(model, apiKey.Trim(), null, systemPrompt, userPrompt, null, maxOutputTokens, rec, deepSeek: true),
                "ollama" => await CallOllamaAsync(model, baseUrl, systemPrompt, userPrompt),
                _ => throw new InvalidOperationException($"Unsupported AI provider: {provider}")
            };
        }
        catch (Exception ex)
        {
            // T107: sorted and without the key, for the log, the error answer and the page
            var safe = AiProviderException.From(ex, apiKey);
            rec.Status = "실패: " + (safe.Message.Length > 160 ? safe.Message[..160] : safe.Message);
            throw safe;
        }
        finally
        {
            rec.Ms = sw.ElapsedMilliseconds;
            AiCallLog.Add(rec);
        }
    }

    private static string? SanitizeBase64Png(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        string s = raw.Trim();
        const string prefix = "data:image/png;base64,";
        if (s.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            s = s[prefix.Length..];
        // Guard against oversized payloads (> 500 KB base64)
        if (s.Length < 64 || s.Length > 550_000) return null;
        return s;
    }

    private static async Task<string> CallProviderAsync(
        string provider,
        string model,
        string apiKey,
        string? baseUrl,
        string systemPrompt,
        string userPrompt,
        int maxOutputTokens = 1200,
        string thinkingLevel = "none",
        string purpose = "ai")
    {
        return await CallProviderRawAsync(provider, model, apiKey, baseUrl, systemPrompt, userPrompt, null, maxOutputTokens, thinkingLevel, purpose);
    }

    /// <summary>
    /// Where Gemini is reached. Tests point it at a fake with SCI_GEMINI_BASE_URL (an operator's environment only,
    /// never a setting or a header, so no one can send the server's key elsewhere).
    /// </summary>
    private static string GeminiRoot() =>
        (Environment.GetEnvironmentVariable("SCI_GEMINI_BASE_URL") is { Length: > 0 } u ? u : "https://generativelanguage.googleapis.com").TrimEnd('/');

    /// <summary>Room for the briefing answer (T056): up to 30 lines (20 since T075) in two languages do not fit the old 1,200 tokens.</summary>
    public const int BriefingMaxOutputTokens = 8192;

    private static async Task<string> CallGeminiAsync(
        string model,
        string apiKey,
        string systemPrompt,
        string userPrompt,
        string? mapImageBase64Png = null,
        int maxOutputTokens = 1200,
        AiCallRecord? rec = null)
    {
        rec ??= new AiCallRecord();
        string cleanModel = model.Trim();
        if (cleanModel.StartsWith("models/", StringComparison.OrdinalIgnoreCase))
            cleanModel = cleanModel["models/".Length..];

        string url = $"{GeminiRoot()}/v1beta/models/{Uri.EscapeDataString(cleanModel)}:generateContent";
        var userParts = new JsonArray { new JsonObject { ["text"] = userPrompt } };
        if (!string.IsNullOrWhiteSpace(mapImageBase64Png))
        {
            userParts.Add(new JsonObject
            {
                ["inlineData"] = new JsonObject
                {
                    ["mimeType"] = "image/png",
                    ["data"] = mapImageBase64Png
                }
            });
        }

        var payload = new JsonObject
        {
            ["systemInstruction"] = new JsonObject
            {
                ["parts"] = new JsonArray { new JsonObject { ["text"] = systemPrompt } }
            },
            ["contents"] = new JsonArray
            {
                new JsonObject
                {
                    ["role"] = "user",
                    ["parts"] = userParts
                }
            },
            ["generationConfig"] = new JsonObject
            {
                ["responseMimeType"] = "application/json",
                ["temperature"] = 0.8,
                ["maxOutputTokens"] = maxOutputTokens
            }
        };
        // T062: the thinking level, with room for the thoughts on top of the answer's own.
        string thinking = rec.Thinking;
        if (thinking != "none")
        {
            payload["generationConfig"]!["thinkingConfig"] = new JsonObject { ["thinkingLevel"] = thinking };
            payload["generationConfig"]!["maxOutputTokens"] = maxOutputTokens + AiThinking.Allowance(thinking);
        }

        async Task<(int Status, string Body)> Send()
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json")
            };
            req.Headers.Add("x-goog-api-key", apiKey);   // T070: never in the URL
            using var res = await Http.SendAsync(req);
            return ((int)res.StatusCode, await res.Content.ReadAsStringAsync());
        }
        var (status, body) = await Send();
        if (status == 400 && thinking != "none")
        {
            // A model that does not think (flash-lite) refuses thinkingConfig: once more without it.
            Console.WriteLine($"[AI 경고] {cleanModel}이(가) 생각 수준 {thinking}을(를) 거부해(HTTP 400) 생각 없이 다시 부릅니다: {ExtractErrorSummary("Gemini", status, body)}");
            var gc = payload["generationConfig"]!.AsObject();
            gc.Remove("thinkingConfig");
            gc["maxOutputTokens"] = maxOutputTokens;
            rec.RetriedWithoutThinking = true;
            (status, body) = await Send();
        }
        if (status < 200 || status >= 300)
            throw ProviderError("Gemini", status, body);

        var root = JsonNode.Parse(body);
        var usage = root?["usageMetadata"];
        rec.InputTokens = (int?)usage?["promptTokenCount"];
        rec.OutputTokens = (int?)usage?["candidatesTokenCount"];
        rec.ThoughtTokens = (int?)usage?["thoughtsTokenCount"];
        rec.FinishReason = (string?)root?["candidates"]?[0]?["finishReason"];
        var parts = root?["candidates"]?[0]?["content"]?["parts"]?.AsArray();
        if (parts != null)
        {
            var sb = new StringBuilder();
            foreach (var p in parts)
            {
                if (p?["thought"]?.GetValue<bool>() == true) continue;
                string? txt = p?["text"]?.GetValue<string>();
                if (!string.IsNullOrEmpty(txt)) sb.Append(txt);
            }
            if (sb.Length > 0) return sb.ToString();
            return parts[0]?["text"]?.GetValue<string>() ?? "";
        }
        return "";
    }

    /// <summary>
    /// Where OpenAI is reached: the local settings' address on this PC (an OpenAI-compatible server), else the official
    /// one. A player's own key online never has an address (X-AI-BaseUrl is not read, T107). Tests point it at a fake
    /// with SCI_OPENAI_BASE_URL (an operator's environment only).
    /// </summary>
    private static string OpenAiRoot(string? baseUrl)
    {
        string root = !string.IsNullOrWhiteSpace(baseUrl) ? baseUrl.Trim()
            : Environment.GetEnvironmentVariable("SCI_OPENAI_BASE_URL") is { Length: > 0 } u ? u : "https://api.openai.com/v1";
        root = root.TrimEnd('/');
        return root.EndsWith("/chat/completions", StringComparison.OrdinalIgnoreCase) ? root[..^"/chat/completions".Length] : root;
    }

    /// <summary>DeepSeek's official address only (T107); SCI_DEEPSEEK_BASE_URL for tests.</summary>
    private static string DeepSeekRoot() =>
        (Environment.GetEnvironmentVariable("SCI_DEEPSEEK_BASE_URL") is { Length: > 0 } u ? u : "https://api.deepseek.com").TrimEnd('/');

    /// <summary>Anthropic's official address only; SCI_ANTHROPIC_BASE_URL for tests.</summary>
    private static string ClaudeRoot() =>
        (Environment.GetEnvironmentVariable("SCI_ANTHROPIC_BASE_URL") is { Length: > 0 } u ? u : "https://api.anthropic.com").TrimEnd('/');

    /// <summary>A provider's error answer as a sorted, key-free failure (T107).</summary>
    private static AiProviderException ProviderError(string provider, int status, string body)
    {
        string summary = ExtractErrorSummary(provider, status, body);
        return new AiProviderException(AiProviderException.Classify(status, summary), status, summary);
    }

    /// <summary>
    /// OpenAI and DeepSeek (T107), both on the Chat Completions format. JSON mode (response_format json_object) for
    /// both; no temperature (the reasoning models take only the default).
    ///   OpenAI:   reasoning_effort "none" (light) or "low" (heavy), max_completion_tokens.
    ///   DeepSeek: thinking {type: disabled | enabled}, with reasoning_effort "low" when enabled; max_tokens.
    /// A server that refuses one of these settings (HTTP 400 naming it) is asked once more without it, so an
    /// OpenAI-compatible local server and a model that takes fewer settings still answer.
    /// </summary>
    private static async Task<string> CallOpenAiAsync(
        string model,
        string apiKey,
        string? baseUrl,
        string systemPrompt,
        string userPrompt,
        string? mapImageBase64Png = null,
        int maxOutputTokens = 1200,
        AiCallRecord? rec = null,
        bool deepSeek = false)
    {
        rec ??= new AiCallRecord();
        string providerName = deepSeek ? "DeepSeek" : "OpenAI";
        string url = (deepSeek ? DeepSeekRoot() : OpenAiRoot(baseUrl)) + "/chat/completions";
        string thinking = rec.Thinking;

        JsonNode userContent = string.IsNullOrWhiteSpace(mapImageBase64Png) || deepSeek
            ? JsonValue.Create(userPrompt)!
            : new JsonArray
            {
                new JsonObject { ["type"] = "text", ["text"] = userPrompt },
                new JsonObject
                {
                    ["type"] = "image_url",
                    ["image_url"] = new JsonObject
                    {
                        ["url"] = $"data:image/png;base64,{mapImageBase64Png}",
                        ["detail"] = "low"
                    }
                }
            };

        int room = maxOutputTokens + AiThinking.Allowance(thinking);
        var payload = new JsonObject
        {
            ["model"] = model,
            ["response_format"] = new JsonObject { ["type"] = "json_object" },
            ["messages"] = new JsonArray
            {
                new JsonObject { ["role"] = "system", ["content"] = systemPrompt },
                new JsonObject { ["role"] = "user", ["content"] = userContent }
            }
        };
        if (deepSeek)
        {
            payload["max_tokens"] = room;
            payload["thinking"] = new JsonObject { ["type"] = thinking == "none" ? "disabled" : "enabled" };
            if (thinking != "none") payload["reasoning_effort"] = thinking;
        }
        else
        {
            payload["max_completion_tokens"] = room;
            payload["reasoning_effort"] = thinking;   // "none" on the light model, "low" on the heavy one
        }

        async Task<(int Status, string Body)> Send()
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, url)
            {
                Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json")
            };
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
            using var res = await Http.SendAsync(req);
            return ((int)res.StatusCode, await res.Content.ReadAsStringAsync());
        }
        var (status, body) = await Send();
        // One retry without the settings a server refused by name (a local OpenAI-compatible server, an older model).
        for (int i = 0; i < 2 && status == 400; i++)
        {
            string lower = body.ToLowerInvariant();
            string? drop = new[] { "reasoning_effort", "thinking", "response_format", "max_completion_tokens" }.FirstOrDefault(k => payload.ContainsKey(k) && lower.Contains(k));
            if (drop == null) break;
            Console.WriteLine($"[AI 경고] {providerName} {model}이(가) {drop} 설정을 받지 않아(HTTP 400) 빼고 다시 부릅니다.");
            payload.Remove(drop);
            if (drop == "max_completion_tokens") payload["max_tokens"] = room;
            if (drop is "reasoning_effort" or "thinking") rec.RetriedWithoutThinking = true;
            (status, body) = await Send();
        }
        if (status < 200 || status >= 300)
            throw ProviderError(providerName, status, body);

        var root = JsonNode.Parse(body);
        var usage = root?["usage"];
        rec.InputTokens = (int?)usage?["prompt_tokens"];
        rec.OutputTokens = (int?)usage?["completion_tokens"];
        rec.ThoughtTokens = (int?)usage?["completion_tokens_details"]?["reasoning_tokens"];
        rec.FinishReason = (string?)root?["choices"]?[0]?["finish_reason"];
        return root?["choices"]?[0]?["message"]?["content"]?.GetValue<string>() ?? "";
    }

    /// <summary>
    /// Claude (T107: the current models). Thinking "none" turns it off (the light Haiku); "low" leaves adaptive
    /// thinking on with effort low (the heavy Sonnet, which cannot turn it off). No temperature (the current models take
    /// only the default) and no prefill; the answer is the text blocks, after any thinking block. A refusal is a failure.
    /// </summary>
    private static async Task<string> CallClaudeAsync(
        string model,
        string apiKey,
        string systemPrompt,
        string userPrompt,
        string? mapImageBase64Png = null,
        int maxOutputTokens = 1200,
        AiCallRecord? rec = null)
    {
        rec ??= new AiCallRecord();
        string url = ClaudeRoot() + "/v1/messages";
        string thinking = rec.Thinking;
        JsonNode userContent = string.IsNullOrWhiteSpace(mapImageBase64Png)
            ? JsonValue.Create(userPrompt)!
            : new JsonArray
            {
                new JsonObject
                {
                    ["type"] = "image",
                    ["source"] = new JsonObject
                    {
                        ["type"] = "base64",
                        ["media_type"] = "image/png",
                        ["data"] = mapImageBase64Png
                    }
                },
                new JsonObject { ["type"] = "text", ["text"] = userPrompt }
            };

        var payload = new JsonObject
        {
            ["model"] = model,
            ["max_tokens"] = Math.Max(700, maxOutputTokens) + AiThinking.Allowance(thinking),
            ["system"] = systemPrompt,
            ["output_config"] = new JsonObject { ["effort"] = "low" },
            ["messages"] = new JsonArray
            {
                new JsonObject { ["role"] = "user", ["content"] = userContent }
            }
        };
        if (thinking == "none") payload["thinking"] = new JsonObject { ["type"] = "disabled" };

        using var req = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json")
        };
        req.Headers.Add("x-api-key", apiKey);
        req.Headers.Add("anthropic-version", "2026-10-21");

        using var res = await Http.SendAsync(req);
        string body = await res.Content.ReadAsStringAsync();
        if (!res.IsSuccessStatusCode)
            throw ProviderError("Claude", (int)res.StatusCode, body);

        var root = JsonNode.Parse(body);
        rec.InputTokens = (int?)root?["usage"]?["input_tokens"];
        rec.OutputTokens = (int?)root?["usage"]?["output_tokens"];
        rec.FinishReason = (string?)root?["stop_reason"];
        if (rec.FinishReason == "refusal")
            throw new AiProviderException(AiProviderException.Other, 200, "Claude가 요청을 거절함(refusal)");
        var sb = new StringBuilder();
        foreach (var block in root?["content"]?.AsArray() ?? new JsonArray())
            if ((string?)block?["type"] == "text") sb.Append((string?)block?["text"]);
        return sb.ToString();
    }

    private static async Task<string> CallOllamaAsync(string model, string? baseUrl, string systemPrompt, string userPrompt)
    {
        string rootUrl = string.IsNullOrWhiteSpace(baseUrl) ? "http://localhost:11434" : baseUrl.Trim().TrimEnd('/');
        string url = $"{rootUrl}/api/chat";

        var payload = new JsonObject
        {
            ["model"] = model,
            ["stream"] = false,
            ["format"] = "json",
            ["messages"] = new JsonArray
            {
                new JsonObject { ["role"] = "system", ["content"] = systemPrompt },
                new JsonObject { ["role"] = "user", ["content"] = userPrompt }
            }
        };

        using var req = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json")
        };

        using var res = await Http.SendAsync(req);
        string body = await res.Content.ReadAsStringAsync();
        if (!res.IsSuccessStatusCode)
            throw ProviderError("Ollama", (int)res.StatusCode, body);

        var root = JsonNode.Parse(body);
        return root?["message"]?["content"]?.GetValue<string>() ?? "";
    }

    private static string ExtractErrorSummary(string provider, int statusCode, string body)
    {
        try
        {
            var node = JsonNode.Parse(body);
            string? msg = node?["error"]?["message"]?.GetValue<string>()
                ?? node?["error"]?.GetValue<string>()
                ?? node?["message"]?.GetValue<string>();
            if (!string.IsNullOrWhiteSpace(msg))
                return $"{provider} HTTP {statusCode}: {msg}";
        }
        catch { }
        return $"{provider} HTTP {statusCode}";
    }

    internal static string ExtractJsonObject(string rawText)
    {
        if (string.IsNullOrWhiteSpace(rawText)) return "";
        string cleaned = rawText.Trim();
        if (cleaned.StartsWith("```"))
        {
            int firstNl = cleaned.IndexOf('\n');
            if (firstNl >= 0) cleaned = cleaned[(firstNl + 1)..];
            int lastFence = cleaned.LastIndexOf("```", StringComparison.Ordinal);
            if (lastFence >= 0) cleaned = cleaned[..lastFence];
            cleaned = cleaned.Trim();
        }
        int start = cleaned.IndexOf('{');
        int end = cleaned.LastIndexOf('}');
        if (start >= 0 && end > start)
            cleaned = cleaned[start..(end + 1)];
        return cleaned;
    }

    private static AiMissionCreative? ParseCreativeJson(string rawText)
    {
        string cleaned = ExtractJsonObject(rawText);
        if (string.IsNullOrWhiteSpace(cleaned)) return null;
        return JsonSerializer.Deserialize<AiMissionCreative>(cleaned, ReadJson);
    }

    /// <summary>Unquoted property names as models sometimes write them: <c>{type: "enter"</c>.</summary>
    private static readonly System.Text.RegularExpressions.Regex BareKey =
        new(@"(?<=[{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:(?=\s*[""\[{0-9tfn-])");

    /// <summary>
    /// The creative answer as a conference script, or null with the reason (T035). Strict JSON first; when that
    /// fails, once more with unquoted property names quoted (only then, since the repair could touch text that
    /// is already valid). An answer without at least three events is no script.
    /// </summary>
    public static AiMissionCreative? TryParseCreative(string rawText, out string? why)
    {
        AiMissionCreative? parsed = null;
        why = null;
        try { parsed = ParseCreativeJson(rawText); }
        catch (JsonException ex)
        {
            try { parsed = ParseCreativeJson(BareKey.Replace(ExtractJsonObject(rawText), "\"$1\":")); }
            catch (JsonException) { why = ex.Message; return null; }
        }
        if (parsed?.Events == null || parsed.Events.Count < 3) { why ??= "사건이 3개 미만"; return null; }
        return parsed;
    }

    private static void SanitizeCreative(AiMissionCreative c, MissionPromptContext ctx)
    {
        c.Title = CleanSingleLine(c.Title, 44);
        c.Description = string.IsNullOrWhiteSpace(c.Description) ? null : c.Description.Trim();
        c.Scene = CleanSingleLine(c.Scene, 200);
        // Lines are checked against the conference rules by ConferenceDirector.Check (T039).
    }

    internal static string? CleanSingleLine(string? s, int maxLen)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        string v = s.Replace("\r", " ").Replace("\n", " ").Trim();
        return v.Length > maxLen ? v[..maxLen] : v;
    }
}
