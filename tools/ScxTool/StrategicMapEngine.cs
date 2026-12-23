using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization.Metadata;

namespace ScxTool;

/// <summary>
/// Server-side Single Source of Truth for scenario definitions, strategic territory graph,
/// diplomacy matrix, player choices ledger, active campaign effects, and 2-tier war chronicle.
/// Persists per-scenario state under campaign/scenarios/{scenarioId}/.
/// </summary>
public static partial class StrategicMapEngine
{
    public const int InfiniteSectorSize = 20;

    private static readonly UTF8Encoding Utf8NoBom = new(false);

    private static readonly JsonSerializerOptions PrettyJson = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver()
    };

    private static readonly JsonSerializerOptions ReadJson = new()
    {
        PropertyNameCaseInsensitive = true,
        TypeInfoResolver = new DefaultJsonTypeInfoResolver()
    };

    public static string GetMissionTypeLabelKo(string? missionType) => (missionType ?? "annihilation").Trim().ToLowerInvariant() switch
    {
        "ally_rescue_defense" => "동맹 구원전",
        "timed_raid" => "제한 시간 기습",
        "survival" => "거점 사수전",
        "resource_quota" => "자원 확보전",
        "assassination" => "지휘관 암살",
        "three_way_choice" => "3파전 선택전",
        "commando" => "특수 침투전",
        _ => "전면 섬멸전"
    };

    public static int? ParseNumericLimit(string? raw) =>
        int.TryParse(raw, out int v) && v > 0 ? v : null;

    private static double ParseDurationMinutes(string? formatted)
    {
        if (string.IsNullOrWhiteSpace(formatted)) return 10.0;
        var parts = formatted.Split(':');
        if (parts.Length == 2 && int.TryParse(parts[0], out int m) && int.TryParse(parts[1], out int s))
            return m + s / 60.0;
        return 10.0;
    }

    private static HeroRuntimeState CloneHero(HeroRuntimeState h) => new()
    {
        Id = h.Id,
        Name = h.Name,
        Title = h.Title,
        Race = h.Race,
        Status = h.Status,
        Level = h.Level,
        Xp = h.Xp,
        NextXp = h.NextXp,
        Hp = h.Hp,
        Armor = h.Armor,
        Damage = h.Damage,
        Kills = h.Kills
    };
}
