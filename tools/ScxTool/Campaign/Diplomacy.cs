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

// Diplomacy relations and active effect bonuses (T067: split from StrategicMapEngine.cs).
public static partial class StrategicMapEngine
{
    // ========================================================================
    // Diplomacy & Active Effects Helpers
    // ========================================================================

    private static List<DiplomacyRelation> BuildInitialDiplomacy(ScenarioDefinition sc)
    {
        var list = new List<DiplomacyRelation>();
        foreach (var d in sc.DiplomacyDefaults)
        {
            if (IsNoDiplomacyFaction(sc, d.FactionA) || IsNoDiplomacyFaction(sc, d.FactionB))
                continue;
            var (a, b) = NormalizePair(d.FactionA, d.FactionB);
            list.Add(new DiplomacyRelation
            {
                FactionA = a,
                FactionB = b,
                Trust = Math.Clamp(d.Trust, -100, 100),
                Status = string.IsNullOrWhiteSpace(d.Status) ? TrustToStatus(d.Trust) : d.Status,
                LastNote = d.Note,
                UpdatedTurn = 0
            });
        }
        return list;
    }

    public static (string A, string B) NormalizePair(string f1, string f2) =>
        string.Compare(f1, f2, StringComparison.OrdinalIgnoreCase) <= 0 ? (f1, f2) : (f2, f1);

    public static DiplomacyRelation GetOrCreateRelation(CampaignWorldState world, string f1, string f2)
    {
        var (a, b) = NormalizePair(f1, f2);
        var rel = world.Diplomacy.FirstOrDefault(r =>
            r.FactionA.Equals(a, StringComparison.OrdinalIgnoreCase) &&
            r.FactionB.Equals(b, StringComparison.OrdinalIgnoreCase));
        if (rel == null)
        {
            rel = new DiplomacyRelation { FactionA = a, FactionB = b, Trust = -25, Status = "Tense", LastNote = "전선 접촉 시작" };
            world.Diplomacy.Add(rel);
        }
        return rel;
    }

    public static void AdjustDiplomacy(ScenarioDefinition sc, CampaignWorldState world, string f1, string f2, int delta, string note, bool markBetrayed = false)
    {
        if (string.IsNullOrWhiteSpace(f1) || string.IsNullOrWhiteSpace(f2) || f1.Equals(f2, StringComparison.OrdinalIgnoreCase))
            return;
        if (IsNoDiplomacyFaction(sc, f1) || IsNoDiplomacyFaction(sc, f2))
            return;
        // T124: only map factions have relations; a turncoat side of a mission (traitorFactions) never gets one.
        if (!IsMapFaction(sc, f1) || !IsMapFaction(sc, f2))
            return;
        var rel = GetOrCreateRelation(world, f1, f2);
        rel.Trust = Math.Clamp(rel.Trust + delta, -100, 100);
        rel.Status = markBetrayed ? "Betrayed" : TrustToStatus(rel.Trust);
        rel.LastNote = note;
        rel.UpdatedTurn = world.TurnNumber;
    }

    public static string TrustToStatus(int trust) => trust switch
    {
        >= 45 => "Allied",
        >= 15 => "Friendly",
        >= -15 => "Neutral",
        >= -45 => "Tense",
        _ => "Hostile"
    };

    public static (uint BonusOre, uint BonusGas, bool ExtraRescue) AggregateActiveEffectBonuses(CampaignWorldState world)
    {
        int ore = 0, gas = 0;
        bool rescue = false;
        foreach (var e in world.ActiveEffects)
        {
            ore += Math.Max(0, e.BonusStartOre);
            gas += Math.Max(0, e.BonusStartGas);
            if (e.ExtraRescueSquad) rescue = true;
        }
        return ((uint)Math.Min(ore, 1000), (uint)Math.Min(gas, 500), rescue);
    }
}
