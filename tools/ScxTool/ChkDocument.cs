using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace ScxTool;

/// <summary>
/// Reads, modifies, and serializes StarCraft: Brood War / Remastered scenario.chk files.
/// Supports VER 206 (STRx UTF-8 strings), UNIT, MRGN, OWNR, IOWN, SIDE, COLR, FORC, SPRP, TRIG, and MBRF.
/// </summary>
public class ChkDocument
{
    public class Section
    {
        public string Name { get; set; } = "";
        public byte[] Data { get; set; } = Array.Empty<byte>();
    }

    public List<Section> Sections { get; } = new();

    public static ChkDocument Parse(byte[] raw)
    {
        var doc = new ChkDocument();
        int pos = 0;
        while (pos + 8 <= raw.Length)
        {
            string name = Encoding.ASCII.GetString(raw, pos, 4);
            int size = BitConverter.ToInt32(raw, pos + 4);
            if (size < 0 || pos + 8 + size > raw.Length)
                throw new InvalidDataException($"Corrupt CHK section '{name}' (size={size}) at offset {pos}.");

            byte[] data = new byte[size];
            Array.Copy(raw, pos + 8, data, 0, size);
            doc.Sections.Add(new Section { Name = name, Data = data });
            pos += 8 + size;
        }
        return doc;
    }

    public byte[]? GetSectionData(string name)
        => Sections.LastOrDefault(s => s.Name == name)?.Data;

    public void SetSectionData(string name, byte[] data)
    {
        // Remove duplicates if any and replace in-place (preserving original section order!)
        int firstIdx = Sections.FindIndex(s => s.Name == name);
        if (firstIdx >= 0)
        {
            Sections.RemoveAll(s => s.Name == name);
            Sections.Insert(firstIdx, new Section { Name = name, Data = data });
        }
        else
        {
            Sections.Add(new Section { Name = name, Data = data });
        }
    }

    public byte[] Serialize()
    {
        using var ms = new MemoryStream();
        using var bw = new BinaryWriter(ms);
        foreach (var sec in Sections)
        {
            byte[] nameBytes = Encoding.ASCII.GetBytes(sec.Name.PadRight(4)[..4]);
            bw.Write(nameBytes);
            bw.Write((uint)sec.Data.Length);
            bw.Write(sec.Data);
        }
        return ms.ToArray();
    }

    /// <summary>
    /// Customizes a unit's HP, armor, optional custom name, and optional weapon damage in the Brood War UNIx (4168-byte) section.
    /// </summary>
    public void SetUnixHeroStats(int unitId, uint hp, byte armor, int nameStrId = 0, int weaponId = -1, ushort weaponDamage = 0, ushort weaponUpgradeBonus = 0)
    {
        var unixRaw = GetSectionData("UNIx");
        if (unixRaw == null || unixRaw.Length < 4168) return;
        byte[] unix = (byte[])unixRaw.Clone();

        // useDefault[unitId] = 0 -> apply custom stats
        unix[unitId] = 0;
        // HP is stored as HP * 256 (u32[228] at offset 228)
        BitConverter.GetBytes(hp * 256u).CopyTo(unix, 228 + unitId * 4);
        // Armor (u8[228] at offset 1596)
        unix[1596 + unitId] = armor;
        // Custom unit name string index (u16[228] at offset 3192)
        if (nameStrId > 0)
            BitConverter.GetBytes((ushort)nameStrId).CopyTo(unix, 3192 + unitId * 2);

        if (weaponId >= 0 && weaponId < 130)
        {
            BitConverter.GetBytes(weaponDamage).CopyTo(unix, 3648 + weaponId * 2);
            if (weaponUpgradeBonus > 0)
                BitConverter.GetBytes(weaponUpgradeBonus).CopyTo(unix, 3908 + weaponId * 2);
        }

        SetSectionData("UNIx", unix);
    }
}

/// <summary>
/// UTF-8 STRx String Table (1-based indexing) for StarCraft: Remastered (VER 206).
/// </summary>
public class StrxTable
{
    private readonly List<string> _strings = new() { "" }; // index 0 unused

    public static StrxTable Parse(byte[] raw)
    {
        var table = new StrxTable();
        if (raw.Length < 4) return table;
        uint count = BitConverter.ToUInt32(raw, 0);
        for (int i = 1; i <= count; i++)
        {
            uint off = BitConverter.ToUInt32(raw, i * 4);
            if (off >= raw.Length)
            {
                table._strings.Add("");
                continue;
            }
            int end = Array.IndexOf(raw, (byte)0, (int)off);
            if (end < 0) end = raw.Length;
            table._strings.Add(Encoding.UTF8.GetString(raw, (int)off, end - (int)off));
        }
        return table;
    }

    /// <summary>
    /// A STRx table holding the strings of a legacy "STR " section (VER 205 maps keep only that one), at the
    /// same indices, so the map's unit, location and force names stay where its other sections point. Text
    /// is read as UTF-8 when it is valid UTF-8, else as CP949 (Korean maps).
    /// </summary>
    public static StrxTable FromLegacyStr(byte[] raw)
    {
        var table = new StrxTable();
        if (raw.Length < 2) return table;
        Encoding.RegisterProvider(CodePagesEncodingProvider.Instance);
        var utf8 = new UTF8Encoding(false, true);
        var cp949 = Encoding.GetEncoding(949);
        int count = BitConverter.ToUInt16(raw, 0);
        for (int i = 1; i <= count; i++)
        {
            int at = i * 2;
            int off = at + 2 <= raw.Length ? BitConverter.ToUInt16(raw, at) : raw.Length;
            if (off >= raw.Length)
            {
                table._strings.Add("");
                continue;
            }
            int end = Array.IndexOf(raw, (byte)0, off);
            if (end < 0) end = raw.Length;
            byte[] bytes = raw[off..end];
            string text;
            try { text = utf8.GetString(bytes); }
            catch (DecoderFallbackException) { text = cp949.GetString(bytes); }
            table._strings.Add(text);
        }
        return table;
    }

    /// <summary>
    /// The string table StarCraft reads for this map: STRx for VER 206 maps that have one, else "STR ".
    /// </summary>
    public static StrxTable Effective(ChkDocument doc)
    {
        byte[]? ver = doc.GetSectionData("VER ");
        bool remastered = ver != null && ver.Length >= 2 && BitConverter.ToUInt16(ver, 0) >= 206;
        byte[]? strx = doc.GetSectionData("STRx");
        if (remastered && strx != null) return Parse(strx);
        return FromLegacyStr(doc.GetSectionData("STR ") ?? Array.Empty<byte>());
    }

    /// <summary>
    /// The table as a legacy "STR " section (16-bit count and offsets, at most 64 KB) in the given encoding.
    /// Only for making test maps in the old form (T026).
    /// </summary>
    public byte[] SerializeLegacy(Encoding encoding)
    {
        int count = _strings.Count - 1;
        int header = 2 + count * 2;
        using var pool = new MemoryStream();
        pool.WriteByte(0);
        var offsets = new ushort[count];
        for (int i = 1; i <= count; i++)
        {
            if (string.IsNullOrEmpty(_strings[i])) { offsets[i - 1] = (ushort)header; continue; }
            offsets[i - 1] = checked((ushort)(header + pool.Position));
            byte[] b = encoding.GetBytes(_strings[i]);
            pool.Write(b, 0, b.Length);
            pool.WriteByte(0);
        }
        using var ms = new MemoryStream();
        using var bw = new BinaryWriter(ms);
        bw.Write(checked((ushort)count));
        foreach (var o in offsets) bw.Write(o);
        pool.Position = 0;
        pool.CopyTo(ms);
        return ms.ToArray();
    }

    public string Get(int index) => (index >= 1 && index < _strings.Count) ? _strings[index] : "";

    /// <summary>The highest string number in the table.</summary>
    public int Count => _strings.Count - 1;

    public int Add(string value)
    {
        // Reuse existing identical non-empty string if present
        for (int i = 1; i < _strings.Count; i++)
        {
            if (_strings[i] == value) return i;
        }
        // Reuse first empty slot above 20 so we keep indices compact
        for (int i = 1; i < _strings.Count; i++)
        {
            if (string.IsNullOrEmpty(_strings[i]))
            {
                _strings[i] = value;
                return i;
            }
        }
        _strings.Add(value);
        return _strings.Count - 1;
    }

    public byte[] Serialize(int minSlotCount = 1024)
    {
        int count = Math.Max(minSlotCount, _strings.Count - 1);
        int headerBytes = 4 + count * 4;
        uint emptyOffset = (uint)headerBytes; // points to shared '\0' byte at start of string pool

        using var pool = new MemoryStream();
        pool.WriteByte(0); // shared empty string at headerBytes

        uint[] offsets = new uint[count];
        for (int i = 1; i <= count; i++)
        {
            string s = (i < _strings.Count) ? _strings[i] : "";
            if (string.IsNullOrEmpty(s))
            {
                offsets[i - 1] = emptyOffset;
            }
            else
            {
                offsets[i - 1] = (uint)(headerBytes + pool.Position);
                byte[] utf8 = Encoding.UTF8.GetBytes(s);
                pool.Write(utf8, 0, utf8.Length);
                pool.WriteByte(0);
            }
        }

        using var ms = new MemoryStream();
        using var bw = new BinaryWriter(ms);
        bw.Write((uint)count);
        for (int i = 0; i < count; i++)
            bw.Write(offsets[i]);
        pool.Position = 0;
        pool.CopyTo(ms);
        return ms.ToArray();
    }
}

public class ChkUnit
{
    // UNIT "valid properties" bits: 0x01 owner, 0x02 HP, 0x04 shields, 0x08 energy, 0x10 resource amount,
    // 0x20 hangar. StarCraft ignores a resource amount without 0x10 and the field holds 0 minerals (T023).
    // Official maps write resources as 0x12 with valid special properties 0x18; we write the same.
    public const ushort ValidResourceProps = 0x0012;

    public uint Serial;
    public ushort X;
    public ushort Y;
    public ushort UnitId;
    public ushort RelationFlags;
    public ushort ValidSpecialProps;
    public ushort ValidProps;
    public byte Owner;
    public byte HpPercent = 100;
    public byte ShieldPercent = 100;
    public byte EnergyPercent = 100;
    public uint ResourceAmount;
    public ushort HangarCount;
    public ushort StateFlags;
    public uint Unused;
    public uint LinkedSerial;

    public static List<ChkUnit> ParseAll(byte[] raw)
    {
        var list = new List<ChkUnit>();
        int count = raw.Length / 36;
        for (int i = 0; i < count; i++)
        {
            int o = i * 36;
            list.Add(new ChkUnit
            {
                Serial = BitConverter.ToUInt32(raw, o),
                X = BitConverter.ToUInt16(raw, o + 4),
                Y = BitConverter.ToUInt16(raw, o + 6),
                UnitId = BitConverter.ToUInt16(raw, o + 8),
                RelationFlags = BitConverter.ToUInt16(raw, o + 10),
                ValidSpecialProps = BitConverter.ToUInt16(raw, o + 12),
                ValidProps = BitConverter.ToUInt16(raw, o + 14),
                Owner = raw[o + 16],
                HpPercent = raw[o + 17],
                ShieldPercent = raw[o + 18],
                EnergyPercent = raw[o + 19],
                ResourceAmount = BitConverter.ToUInt32(raw, o + 20),
                HangarCount = BitConverter.ToUInt16(raw, o + 24),
                StateFlags = BitConverter.ToUInt16(raw, o + 26),
                Unused = BitConverter.ToUInt32(raw, o + 28),
                LinkedSerial = BitConverter.ToUInt32(raw, o + 32)
            });
        }
        return list;
    }

    public static byte[] SerializeAll(List<ChkUnit> units)
    {
        byte[] buf = new byte[units.Count * 36];
        for (int i = 0; i < units.Count; i++)
        {
            var u = units[i];
            int o = i * 36;
            BitConverter.GetBytes(u.Serial).CopyTo(buf, o);
            BitConverter.GetBytes(u.X).CopyTo(buf, o + 4);
            BitConverter.GetBytes(u.Y).CopyTo(buf, o + 6);
            BitConverter.GetBytes(u.UnitId).CopyTo(buf, o + 8);
            BitConverter.GetBytes(u.RelationFlags).CopyTo(buf, o + 10);
            BitConverter.GetBytes(u.ValidSpecialProps).CopyTo(buf, o + 12);
            BitConverter.GetBytes(u.ValidProps).CopyTo(buf, o + 14);
            buf[o + 16] = u.Owner;
            buf[o + 17] = u.HpPercent;
            buf[o + 18] = u.ShieldPercent;
            buf[o + 19] = u.EnergyPercent;
            BitConverter.GetBytes(u.ResourceAmount).CopyTo(buf, o + 20);
            BitConverter.GetBytes(u.HangarCount).CopyTo(buf, o + 24);
            BitConverter.GetBytes(u.StateFlags).CopyTo(buf, o + 26);
            BitConverter.GetBytes(u.Unused).CopyTo(buf, o + 28);
            BitConverter.GetBytes(u.LinkedSerial).CopyTo(buf, o + 32);
        }
        return buf;
    }
}

public struct TriggerCondition
{
    public uint Location;
    public uint Group;
    public uint Amount;
    public ushort UnitType;
    public byte Comparison;
    public byte ConditionType;
    public byte ResourceOrScoreType;
    public byte Flags;
    public ushort MaskFlag;

    public void WriteTo(byte[] buf, int offset)
    {
        BitConverter.GetBytes(Location).CopyTo(buf, offset);
        BitConverter.GetBytes(Group).CopyTo(buf, offset + 4);
        BitConverter.GetBytes(Amount).CopyTo(buf, offset + 8);
        BitConverter.GetBytes(UnitType).CopyTo(buf, offset + 12);
        buf[offset + 14] = Comparison;
        buf[offset + 15] = ConditionType;
        buf[offset + 16] = ResourceOrScoreType;
        buf[offset + 17] = Flags;
        BitConverter.GetBytes(MaskFlag).CopyTo(buf, offset + 18);
    }

    public static TriggerCondition Always() => new() { ConditionType = 22 };
    public static TriggerCondition BriefingCondition() => new() { ConditionType = 13 };
    public static TriggerCondition ElapsedTimeAtLeast(uint seconds) => new() { Amount = seconds, Comparison = 0, ConditionType = 12 };
    public static TriggerCondition ElapsedTimeAtMost(uint seconds) => new() { Amount = seconds, Comparison = 1, ConditionType = 12 };
    public static TriggerCondition CommandAtLeast(uint playerOrGroup, ushort unitType, uint count)
        => new() { Group = playerOrGroup, Amount = count, UnitType = unitType, Comparison = 0, ConditionType = 2 };
    /// <summary>Switch (11): set (2) or cleared (3); the switch number (0-based) in the byte after the comparison, as the campaign maps have it.</summary>
    public static TriggerCondition SwitchIs(byte switch0, bool set) => new() { Comparison = (byte)(set ? 2 : 3), ConditionType = 11, ResourceOrScoreType = switch0 };
    public static TriggerCondition CommandAtMost(uint playerOrGroup, ushort unitType, uint count)
        => new() { Group = playerOrGroup, Amount = count, UnitType = unitType, Comparison = 1, ConditionType = 2 };
    public static TriggerCondition BringAtLeast(uint playerOrGroup, ushort unitType, uint location1Based, uint count)
        => new() { Location = location1Based, Group = playerOrGroup, Amount = count, UnitType = unitType, Comparison = 0, ConditionType = 3 };
    public static TriggerCondition BringAtMost(uint playerOrGroup, ushort unitType, uint location1Based, uint count)
        => new() { Location = location1Based, Group = playerOrGroup, Amount = count, UnitType = unitType, Comparison = 1, ConditionType = 3 };
    public static TriggerCondition KillsAtLeast(uint playerOrGroup, ushort unitType, uint count)
        => new() { Group = playerOrGroup, Amount = count, UnitType = unitType, Comparison = 0, ConditionType = 5 };
    public static TriggerCondition AccumulateAtLeast(uint player, byte resourceType /* 0=Ore,1=Gas,2=Both */, uint amount)
        => new() { Group = player, Amount = amount, Comparison = 0, ConditionType = 4, ResourceOrScoreType = resourceType };
    public static TriggerCondition CountdownTimerAtMost(uint seconds)
        => new() { Amount = seconds, Comparison = 1, ConditionType = 1 };
}

public struct TriggerAction
{
    public uint SourceLocation;
    public uint TextString;
    public uint WavString;
    public uint Time;
    public uint FirstGroup;
    public uint SecondGroup;
    public ushort UnitType;
    public byte ActionType;
    public byte Number;
    public byte Flags;

    public void WriteTo(byte[] buf, int offset)
    {
        BitConverter.GetBytes(SourceLocation).CopyTo(buf, offset);
        BitConverter.GetBytes(TextString).CopyTo(buf, offset + 4);
        BitConverter.GetBytes(WavString).CopyTo(buf, offset + 8);
        BitConverter.GetBytes(Time).CopyTo(buf, offset + 12);
        BitConverter.GetBytes(FirstGroup).CopyTo(buf, offset + 16);
        BitConverter.GetBytes(SecondGroup).CopyTo(buf, offset + 20);
        BitConverter.GetBytes(UnitType).CopyTo(buf, offset + 24);
        buf[offset + 26] = ActionType;
        buf[offset + 27] = Number;
        buf[offset + 28] = Flags;
    }

    private static uint FourCC(string s)
    {
        byte[] b = Encoding.ASCII.GetBytes(s);
        return BitConverter.ToUInt32(b, 0);
    }

    // --- Standard TRIG Actions --- (ids as StarCraft numbers them: 14 Set Countdown Timer, 27 is Set Score,
    // 28 Minimap Ping, 31 Unmute Unit Speech, 41 Set Next Scenario, 57 Set Alliance Status; T032)
    public static TriggerAction Victory() => new() { ActionType = 1 };
    public static TriggerAction Defeat() => new() { ActionType = 2 };
    public static TriggerAction Wait(uint ms) => new() { Time = ms, ActionType = 4 };
    public static TriggerAction PlayWav(uint wavStrId) => new() { WavString = wavStrId, ActionType = 8 };
    public static TriggerAction DisplayText(uint textStrId) => new() { TextString = textStrId, ActionType = 9, Flags = 0x04 };
    public static TriggerAction CenterView(uint loc1Based) => new() { SourceLocation = loc1Based, ActionType = 10 };
    public static TriggerAction SetMissionObjectives(uint textStrId) => new() { TextString = textStrId, ActionType = 12 };
    /// <summary>Set Switch (13): the switch number (0-based) in the second group, 4 set / 5 clear, as the campaign maps have it.</summary>
    public static TriggerAction SetSwitch(uint switch0, bool set = true) => new() { SecondGroup = switch0, ActionType = 13, Number = (byte)(set ? 4 : 5) };
    /// <summary>Run AI Script without a location (action 15), as real maps run "Suic" and "SuiR" (T139).</summary>
    public static TriggerAction RunAiScript(string fourCC) => new() { SecondGroup = FourCC(fourCC), ActionType = 15 };
    public static TriggerAction RunAiScriptAtLocation(string fourCC, uint loc1Based)
        => new() { SourceLocation = loc1Based, SecondGroup = FourCC(fourCC), ActionType = 16 };
    public static TriggerAction SetResources(uint player, uint amount, ushort resType /* 0=Ore,1=Gas,2=Both */, byte modifier = 7 /* SetTo */)
        => new() { FirstGroup = player, SecondGroup = amount, UnitType = resType, ActionType = 26, Number = modifier };
    public static TriggerAction SetAllianceStatus(uint targetPlayer, ushort status /* 0=Enemy,1=Ally,2=AlliedVictory */)
        => new() { FirstGroup = targetPlayer, UnitType = status, ActionType = 57 };
    public static TriggerAction CreateUnits(uint player, ushort unitType, byte count, uint loc1Based)
        => new() { SourceLocation = loc1Based, FirstGroup = player, UnitType = unitType, ActionType = 44, Number = count };
    /// <summary>Order (46): the player's units of a type at one location go to another; order 0 move, 1 patrol, 2 attack (T052 waves).</summary>
    public static TriggerAction Order(uint player, ushort unitType, uint fromLoc1Based, uint toLoc1Based, byte order = 2)
        => new() { SourceLocation = fromLoc1Based, FirstGroup = player, UnitType = unitType, SecondGroup = toLoc1Based, ActionType = 46, Number = order };
    public static TriggerAction MinimapPing(uint loc1Based)
        => new() { SourceLocation = loc1Based, ActionType = 28 };
    public static TriggerAction SetCountdownTimer(uint seconds, byte modifier = 7 /* SetTo */)
        => new() { Time = seconds, ActionType = 14, Number = modifier };
    /// <summary>Remove Unit: every unit of the type the player owns, without a death (T036: map revealers).</summary>
    public static TriggerAction RemoveUnit(uint player, ushort unitType)
        => new() { FirstGroup = player, UnitType = unitType, ActionType = 24 };
    /// <summary>T179: Preserve Trigger (3): the trigger runs again while its conditions hold.</summary>
    public static TriggerAction PreserveTrigger() => new() { ActionType = 3 };
    /// <summary>T184: 54 Pause Timer (the countdown timer stops and stays on screen).</summary>
    public static TriggerAction PauseTimer() => new() { ActionType = 54 };
    /// <summary>T179: Remove Unit At Location (25): count 0 is all of the player's units of the type in the location.</summary>
    public static TriggerAction RemoveUnitAt(uint player, ushort unitType, uint loc1Based, byte count = 0)
        => new() { SourceLocation = loc1Based, FirstGroup = player, UnitType = unitType, ActionType = 25, Number = count };

    // --- Mission Briefing (MBRF) Actions ---
    public static TriggerAction BriefingWait(uint ms) => new() { Time = ms, ActionType = 1 };
    public static TriggerAction BriefingTextMessage(uint textStrId, uint durationMs)
        => new() { TextString = textStrId, Time = durationMs, ActionType = 3, Flags = 0x04 };
    public static TriggerAction BriefingMissionObjectives(uint textStrId) => new() { TextString = textStrId, ActionType = 4 };
    public static TriggerAction BriefingShowPortrait(uint slot0Based, ushort unitId)
        => new() { FirstGroup = slot0Based, UnitType = unitId, ActionType = 5 };
    public static TriggerAction BriefingHidePortrait(uint slot0Based)
        => new() { FirstGroup = slot0Based, ActionType = 6 };
    /// <summary>
    /// A whole briefing line in one action (T056), as the official campaign briefings write theirs: the portrait in
    /// the slot talks, the text shows and the sound plays. One action a line lets the lines fit in the briefing's one
    /// trigger of 64 actions. The briefing waits for the Time field, so it holds the whole line: the voice and the
    /// time to read the text (T083: it held only the beep, 400 ms, and the lines flashed by; the "set duration"
    /// modifier is not used in briefings). As in Blizzard's campaign briefings, the modifier is left at subtract 0
    /// (modifier 9, number 0).
    /// Flags stay 4, "always display", where Blizzard's have 0 (T090): with 0 the text shows only when the player has
    /// subtitles on, which a fully voiced campaign can afford. Our lines are the text: most have no voice (a beep).
    /// </summary>
    public static TriggerAction BriefingTransmission(uint textStrId, uint slot0Based, uint wavStrId, uint lineMs)
        => new() { TextString = textStrId, WavString = wavStrId, Time = lineMs, FirstGroup = slot0Based, SecondGroup = 0, Number = 9, ActionType = 8, Flags = 0x04 };
}

public class ChkTrigger
{
    public List<TriggerCondition> Conditions { get; } = new();
    public List<TriggerAction> Actions { get; } = new();
    public uint ExecutionFlags;
    public byte[] Players { get; } = new byte[28]; // 0..7=P1..P8, 17=AllPlayers, 18..21=Force1..4

    public byte[] Serialize()
    {
        byte[] buf = new byte[2400];
        for (int i = 0; i < Math.Min(16, Conditions.Count); i++)
            Conditions[i].WriteTo(buf, i * 20);
        for (int i = 0; i < Math.Min(64, Actions.Count); i++)
            Actions[i].WriteTo(buf, 320 + i * 32);
        BitConverter.GetBytes(ExecutionFlags).CopyTo(buf, 2368);
        Array.Copy(Players, 0, buf, 2372, 28);
        return buf;
    }

    public static byte[] SerializeAll(IEnumerable<ChkTrigger> triggers)
    {
        using var ms = new MemoryStream();
        foreach (var t in triggers)
        {
            byte[] b = t.Serialize();
            ms.Write(b, 0, b.Length);
        }
        return ms.ToArray();
    }
}
