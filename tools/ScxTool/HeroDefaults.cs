namespace ScxTool;

/// <summary>
/// A playable side's field hero and default commander before the campaign has its own state for them (T067: read
/// from the scenario data instead of a switch on scenario ids). The hero unit and its stats are game rules, the same
/// in every scenario, so they stay here by race; the names come from the scenario: factions[].fieldHero for the hero,
/// briefingCast.adjutants[race] for the commander.
/// </summary>
public static class HeroDefaults
{
    public sealed record Hero(ushort Uid, string Name, string Title, uint Hp, byte Armor, ushort Damage, int WeaponId,
        ushort CommanderPortrait, ushort HeroPortrait);

    // Hero unit (Jim Raynor marine / Fenix dragoon / Hunter Killer), its stats and weapon, and the portraits used
    // when the briefing has no cast to take them from.
    private static Hero ForRace(string race) => race switch
    {
        "Terran" => new(20, "마린 영웅", "마린 영웅", 200u, 2, 18, 1, 106, 0),
        "Protoss" => new(78, "드라군 영웅", "드라군 영웅", 260u, 3, 28, 67, 67, 66),
        _ => new(53, "히드라리스크 영웅", "히드라리스크 영웅", 220u, 2, 22, 39, 45, 38)
    };

    /// <summary>
    /// The hero of <paramref name="faction"/> (played as <paramref name="race"/>): its fieldHero's name and title,
    /// else "{faction} 영웅" with the unit's title.
    /// </summary>
    public static Hero For(ScenarioFactionDef? faction, string race)
    {
        var h = ForRace(race);
        var fh = faction?.FieldHero;
        string shortName = ConferenceDirector.ShortName(faction?.Name ?? "");
        string name = !string.IsNullOrWhiteSpace(fh?.Name) ? fh!.Name.Trim()
            : shortName.Length > 0 ? $"{shortName} 영웅" : h.Name;
        string title = !string.IsNullOrWhiteSpace(fh?.Title) ? fh!.Title.Trim() : h.Title;
        return h with { Name = name, Title = title };
    }

    /// <summary>
    /// Who commands the player's side in the AI prompt: the scenario's adjutant for the race, else the faction's
    /// unnamed aide ("{faction} 참모", as the briefing cast names one), else "사령부".
    /// </summary>
    public static string CommanderLabel(ScenarioDefinition? sc, ScenarioFactionDef? faction, string race)
    {
        var adj = sc?.BriefingCast?.Adjutants.FirstOrDefault(kv => kv.Key.Equals(race, StringComparison.OrdinalIgnoreCase)).Value;
        if (!string.IsNullOrWhiteSpace(adj?.Name)) return adj!.Name.Trim();
        string shortName = ConferenceDirector.ShortName(faction?.Name ?? "");
        return shortName.Length > 0 ? $"{shortName} 참모" : "사령부";
    }
}
