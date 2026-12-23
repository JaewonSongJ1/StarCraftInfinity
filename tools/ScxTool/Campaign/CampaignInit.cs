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

// A new campaign and a race switch (T067: split from StrategicMapEngine.cs).
public static partial class StrategicMapEngine
{
    public static (CampaignWorldState World, PlayerChoiceLedger Choices, WarChronicle Chronicle) InitializeCampaign(
        string workspaceRoot,
        ScenarioDefinition sc,
        string playerRace,
        string missionLimit,
        bool enableVoice,
        string userId = LocalFileCampaignStore.DefaultLocalUserId)
    {
        var pFac = GetFactionForRace(sc, playerRace);
        var (_, heroBase, heroTitle, hp, armor, dmg, _, _, _) = HeroDefaults.For(pFac, playerRace);

        var hero = new HeroRuntimeState
        {
            Id = $"{playerRace.ToLowerInvariant()}_hero",
            Name = heroBase,
            Title = heroTitle,
            Race = playerRace,
            Status = "Alive",
            Level = 1,
            Xp = 0,
            NextXp = 60,
            Hp = hp,
            Armor = armor,
            Damage = dmg,
            Kills = 0
        };

        // The first continent's map, read the same way as the next ones (T048): continent 00 is scenario.json's map.
        var startSc = sc;
        sc = ScenarioForContinent(workspaceRoot, sc, 0);
        var nodes = StartingNodes(sc);

        // Apply race-specific initial layout if configured (e.g. Earth Invasion)
        string? initialFlashpoint = null;
        if (sc.InitialLayoutsByRace.TryGetValue(playerRace, out var layout) && layout.NodeOwners.Count > 0)
        {
            foreach (var n in nodes)
            {
                if (layout.NodeOwners.TryGetValue(n.Id, out var owner))
                    n.Owner = owner;
                n.Flashpoint = !string.IsNullOrWhiteSpace(layout.FlashpointId) &&
                               n.Id.Equals(layout.FlashpointId, StringComparison.OrdinalIgnoreCase);
            }
            initialFlashpoint = layout.FlashpointId;
        }

        var (initPlanet, initContinent) = ResolvePlanetContinentByIndex(sc, 0);
        var world = new CampaignWorldState
        {
            SchemaVersion = 2,
            ScenarioId = sc.Id,
            PlayerRace = playerRace,
            PlayerFactionId = pFac.Id,
            EnableVoice = enableVoice,
            CampaignPhase = "ready_to_play",
            TurnNumber = 1,
            CompletedMissions = 0,
            MissionLimit = string.IsNullOrWhiteSpace(missionLimit) ? "10" : missionLimit,
            EndingReached = false,
            LastTerritoryEvent = "init",
            CurrentContinentIndex = 0,
            CurrentPlanetName = initPlanet,
            CurrentContinentName = initContinent,
            ActiveHero = hero,
            RaceHeroes = new Dictionary<string, HeroRuntimeState>(StringComparer.OrdinalIgnoreCase)
            {
                [playerRace] = CloneHero(hero)
            },
            Nodes = nodes,
            TerritoryMap = new Dictionary<string, string>(sc.TerritoryMap, StringComparer.OrdinalIgnoreCase),
            Diplomacy = BuildInitialDiplomacy(startSc)
        };

        RebuildTerritoryMapBasic(sc, world);

        // Ensure a valid initial target flashpoint on the border
        var border = GetBorderEnemies(sc, world);
        NodeRuntimeState? fp = !string.IsNullOrWhiteSpace(initialFlashpoint)
            ? world.Nodes.FirstOrDefault(n => n.Id.Equals(initialFlashpoint, StringComparison.OrdinalIgnoreCase) && n.Owner != world.PlayerFactionId)
            : null;
        fp ??= border.FirstOrDefault(n => n.Flashpoint) ?? border.FirstOrDefault();

        foreach (var n in world.Nodes) n.Flashpoint = fp != null && n.Id == fp.Id;
        world.SelectedNodeId = fp?.Id;

        var choices = new PlayerChoiceLedger { ScenarioId = sc.Id };
        var chronicle = new WarChronicle
        {
            ScenarioId = sc.Id,
            RecentTurns = new List<TurnChronicleRecord>
            {
                new()
                {
                    Turn = 0,
                    HistoricalYear = GetCampaignYear(sc, world),
                    InGameDate = FormatInGameDate(sc, world, 0),
                    PlayerFactionId = pFac.Id,
                    PlayerActionSummary = $"{AiMissionDirector.KoJosa(pFac.Name, "이/가")} {sc.Name} 전선의 지휘권을 인수하고 전면 작전에 돌입했습니다."
                }
            }
        };

        SaveWorldState(workspaceRoot, world, userId);
        SaveChoices(workspaceRoot, choices, userId);
        SaveChronicle(workspaceRoot, chronicle, userId);
        return (world, choices, chronicle);
    }

    public static (CampaignWorldState World, PlayerChoiceLedger Choices, WarChronicle Chronicle, string ContextNote) SwitchRace(
        string workspaceRoot,
        ScenarioDefinition sc,
        CampaignWorldState world,
        string newRace,
        string newLimit,
        bool enableVoice,
        string userId = LocalFileCampaignStore.DefaultLocalUserId)
    {
        string oldRace = world.PlayerRace;
        string oldFacName = GetFaction(sc, world.PlayerFactionId).Name;

        // Save old hero
        world.RaceHeroes[oldRace] = CloneHero(world.ActiveHero);

        var newFac = GetFactionForRace(sc, newRace);
        if (!world.RaceHeroes.TryGetValue(newRace, out var newHero))
        {
            var (_, heroBase, heroTitle, hp, armor, dmg, _, _, _) = HeroDefaults.For(newFac, newRace);
            newHero = new HeroRuntimeState
            {
                Id = $"{newRace.ToLowerInvariant()}_hero",
                Name = heroBase,
                Title = heroTitle,
                Race = newRace,
                Status = "Alive",
                Level = 1,
                Xp = 0,
                NextXp = 60,
                Hp = hp,
                Armor = armor,
                Damage = dmg,
                Kills = 0
            };
            world.RaceHeroes[newRace] = CloneHero(newHero);
        }

        world.PlayerRace = newRace;
        world.PlayerFactionId = newFac.Id;
        world.ActiveHero = CloneHero(newHero);
        world.CompletedMissions = 0;
        world.MissionLimit = string.IsNullOrWhiteSpace(newLimit) ? "10" : newLimit;
        world.EndingReached = false;
        world.EnableVoice = enableVoice;
        world.LastTerritoryEvent = "race_switched";
        world.TurnNumber++;

        var owned = world.Nodes.Where(n => n.Owner == newFac.Id).ToList();
        string contextNote;
        if (owned.Count == 0 && world.Nodes.Count > 0)
        {
            var lastStand = world.Nodes.Last();
            lastStand.Owner = newFac.Id;
            lastStand.LossReason = null; lastStand.RebelTraitorId = null;
            RebuildTerritoryMapBasic(sc, world);
            var defNode = sc.Nodes.FirstOrDefault(x => x.Id == lastStand.Id);
            contextNote = $"{newFac.Name}의 최후 잔당이 {defNode?.Name ?? lastStand.Id}에서 대역전 반격을 개시합니다.";
        }
        else
        {
            contextNote = $"현재 {newFac.Name} 보유 거점 {owned.Count}/{world.Nodes.Count}곳입니다. 기존 전선 판도를 이어받아 반격 작전을 개시합니다.";
        }

        var border = GetBorderEnemies(sc, world);
        var fp = border.FirstOrDefault();
        foreach (var n in world.Nodes) n.Flashpoint = fp != null && n.Id == fp.Id;
        world.SelectedNodeId = fp?.Id;

        var choices = LoadChoices(workspaceRoot, sc.Id, userId);
        var chronicle = LoadChronicle(workspaceRoot, sc.Id, userId);

        if (!oldRace.Equals(newRace, StringComparison.OrdinalIgnoreCase))
        {
            choices.Choices.Add(new PlayerChoiceRecord
            {
                Turn = world.TurnNumber,
                MissionId = $"SW{world.TurnNumber:D2}",
                ChosenNodeId = fp?.Id ?? "",
                ChosenNodeName = sc.Nodes.FirstOrDefault(x => x.Id == fp?.Id)?.Name ?? "",
                MissionType = "switch_race",
                Tags = new List<string> { "SWITCHED_FACTION" },
                Summary = $"{AiMissionDirector.KoJosa(oldFacName, "에서")} {AiMissionDirector.KoJosa(newFac.Name, "으로/로")} 지휘 세력을 전환했습니다.",
                TimestampUtc = DateTime.UtcNow.ToString("o")
            });
            chronicle.RecentTurns.Add(new TurnChronicleRecord
            {
                Turn = Math.Max(1, world.TurnNumber - 1),
                HistoricalYear = GetCampaignYear(sc, world),
                InGameDate = FormatInGameDate(sc, world, Math.Max(1, world.TurnNumber - 1), 2),
                PlayerFactionId = newFac.Id,
                PlayerActionSummary = $"지휘 시점이 {oldFacName}에서 {AiMissionDirector.KoJosa(newFac.Name, "으로/로")} 전환되었습니다.",
                WorldEvents = new List<string> { contextNote }
            });
            CompressChronicleIfNeeded(chronicle);
        }

        SaveWorldState(workspaceRoot, world, userId);
        SaveChoices(workspaceRoot, choices, userId);
        SaveChronicle(workspaceRoot, chronicle, userId);
        return (world, choices, chronicle, contextNote);
    }
}
