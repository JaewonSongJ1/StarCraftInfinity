using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace ScxTool;

/// <summary>
/// Parses StarCraft: Brood War / Remastered (.rep) replay files.
/// Supports both classic (pre-1.18) PKWARE-compressed sections and modern SCR (1.18+/1.21+) zlib-compressed sections.
/// Outputs structured JSON with duration, map info, players, action counts, build/morph/train/tech timeline,
/// and spatial attack heatmaps mapped to mission sectors.
/// </summary>
public static class ReplayAnalyzer
{
    public class ReplayReport
    {
        public string FilePath { get; set; } = "";
        public string Sha256 { get; set; } = "";
        public int FileSizeBytes { get; set; }
        public string Format { get; set; } = "";
        public uint TotalFrames { get; set; }
        public double DurationSeconds { get; set; }
        public string DurationFormatted { get; set; } = "";
        public string GameTitle { get; set; } = "";
        public string MapName { get; set; } = "";
        public ushort MapWidthTiles { get; set; }
        public ushort MapHeightTiles { get; set; }
        public List<PlayerSummary> Players { get; set; } = new();
        public int TotalCommandsParsed { get; set; }
        public Dictionary<string, int> CommandHistogram { get; set; } = new();
        public List<BuildEvent> KeyBuildEvents { get; set; } = new();
        public List<SectorActivity> SectorCombatActivity { get; set; } = new();
        public List<string> Notes { get; set; } = new();
    }

    public class PlayerSummary
    {
        public int Slot { get; set; }
        public int PlayerId { get; set; }
        public string Name { get; set; } = "";
        public string Type { get; set; } = "";
        public string Race { get; set; } = "";
        public int Force { get; set; }
        public int ActionCount { get; set; }
        public double Apm { get; set; }
    }

    public class BuildEvent
    {
        public uint Frame { get; set; }
        public string Time { get; set; } = "";
        public int PlayerId { get; set; }
        public string Action { get; set; } = "";
        public string Detail { get; set; } = "";
    }

    public class SectorActivity
    {
        public string Sector { get; set; } = "";
        public int RightClicksOrOrders { get; set; }
        public int AttackOrTargetOrders { get; set; }
    }

    private static readonly Dictionary<byte, string> KnownUnitNames = new()
    {
        [0] = "Marine", [1] = "Ghost", [2] = "Vulture", [3] = "Goliath", [5] = "Siege Tank",
        [7] = "SCV", [8] = "Wraith", [9] = "Science Vessel", [11] = "Dropship", [12] = "Battlecruiser",
        [32] = "Firebat", [34] = "Medic",
        [35] = "Larva", [37] = "Zergling", [38] = "Hydralisk", [39] = "Ultralisk", [41] = "Drone",
        [42] = "Overlord", [43] = "Mutalisk", [44] = "Guardian", [45] = "Queen", [46] = "Defiler",
        [47] = "Scourge", [58] = "Valkyrie", [62] = "Devourer", [103] = "Lurker",
        [64] = "Probe", [65] = "Zealot", [66] = "Dragoon", [67] = "High Templar", [68] = "Archon",
        [69] = "Shuttle", [70] = "Scout", [71] = "Arbiter", [72] = "Carrier", [73] = "Interceptor",
        [61] = "Dark Templar", [63] = "Dark Archon", [60] = "Corsair", [83] = "Reaver", [84] = "Observer",
        [106] = "Command Center", [109] = "Supply Depot", [110] = "Refinery", [111] = "Barracks",
        [112] = "Academy", [113] = "Factory", [114] = "Starport", [116] = "Science Facility",
        [122] = "Engineering Bay", [123] = "Armory", [124] = "Missile Turret", [125] = "Bunker",
        [131] = "Hatchery", [132] = "Lair", [133] = "Hive", [134] = "Nydus Canal",
        [135] = "Hydralisk Den", [136] = "Defiler Mound", [137] = "Greater Spire",
        [138] = "Queen's Nest", [139] = "Evolution Chamber", [140] = "Ultralisk Cavern",
        [141] = "Spire", [142] = "Spawning Pool", [143] = "Creep Colony", [144] = "Spore Colony",
        [146] = "Sunken Colony", [149] = "Extractor",
        [154] = "Nexus", [156] = "Pylon", [157] = "Assimilator", [159] = "Observatory",
        [160] = "Gateway", [162] = "Photon Cannon", [163] = "Citadel of Adun", [164] = "Cybernetics Core",
        [165] = "Templar Archives", [166] = "Forge", [167] = "Stargate", [169] = "Fleet Beacon",
        [170] = "Arbiter Tribunal", [171] = "Robotics Facility", [172] = "Robotics Support Bay", [173] = "Shield Battery"
    };

    private static string GetUnitName(int id)
        => KnownUnitNames.TryGetValue((byte)id, out var n) ? n : $"Unit#{id}";

    private static string FormatTime(double seconds)
    {
        var ts = TimeSpan.FromSeconds(Math.Max(0, seconds));
        return ts.TotalHours >= 1
            ? $"{(int)ts.TotalHours}:{ts.Minutes:D2}:{ts.Seconds:D2}"
            : $"{ts.Minutes:D2}:{ts.Seconds:D2}";
    }

    private static string ClassifyQuadrant(int px, int py, int mapWpx, int mapHpx)
    {
        if (mapWpx <= 0 || mapHpx <= 0) return "Unknown";
        double nx = px / (double)mapWpx;
        double ny = py / (double)mapHpx;
        if (nx > 0.35 && nx < 0.65 && ny > 0.35 && ny < 0.65) return "Center";
        if (nx < 0.5 && ny < 0.5) return "11_oclock (NW)";
        if (nx >= 0.5 && ny < 0.5) return "1_oclock (NE)";
        if (nx < 0.5 && ny >= 0.5) return "7_oclock (SW)";
        return "5_oclock (SE)";
    }

    public static ReplayReport Analyze(string repPath)
    {
        byte[] raw = File.ReadAllBytes(repPath);
        return AnalyzeBytes(raw, repPath);
    }

    public static ReplayReport AnalyzeBytes(byte[] raw, string sourceLabel = "uploaded.rep")
    {
        if (raw == null || raw.Length < 16)
            throw new InvalidDataException("Replay file is empty or too short.");

        var report = new ReplayReport
        {
            FilePath = sourceLabel,
            FileSizeBytes = raw.Length,
            Sha256 = Convert.ToHexString(SHA256.HashData(raw)).ToLowerInvariant()
        };

        using var ms = new MemoryStream(raw);
        using var br = new BinaryReader(ms);

        // Read Replay ID section (4 bytes)
        byte[] idBytes = ReadSection(br, expectedUncompressedSize: 4, out string idFormat);
        report.Format = idFormat;
        string idStr = Encoding.ASCII.GetString(idBytes);
        if (idStr != "reRS" && idStr != "seRR" && idStr != "seRS")
            report.Notes.Add($"Unexpected replay ID signature: '{idStr}' (hex: {BitConverter.ToString(idBytes)})");

        // StarCraft: Remastered ("seRS") places a 4-byte uint32 payload/data size right before Header section!
        if (idStr == "seRS")
        {
            uint scrHeaderExtra = br.ReadUInt32();
            report.Format = $"Remastered/seRS (extra={scrHeaderExtra})";
        }

        // Read Header section (633 bytes)
        byte[] hdr = ReadSection(br, expectedUncompressedSize: 633, out _);
        if (hdr.Length < 633)
            throw new InvalidDataException($"Replay header too short: {hdr.Length} bytes (expected 633).");

        ParseHeader(hdr, report);

        // Read Commands section length (4 bytes) + Commands payload
        try
        {
            byte[] cmdsLenBytes = ReadSection(br, expectedUncompressedSize: 4, out _);
            uint cmdsLen = cmdsLenBytes.Length >= 4 ? BitConverter.ToUInt32(cmdsLenBytes, 0) : 0;
            if (cmdsLen > 0)
            {
                byte[] cmds = ReadSection(br, expectedUncompressedSize: (int)cmdsLen, out _);
                ParseCommands(cmds, report);
            }
        }
        catch (Exception ex)
        {
            report.Notes.Add($"Command stream parse warning: {ex.Message}");
        }

        // Compute APM
        double minutes = Math.Max(0.1, report.DurationSeconds / 60.0);
        foreach (var p in report.Players)
            p.Apm = Math.Round(p.ActionCount / minutes, 1);

        return report;
    }

    private static byte[] ReadSection(BinaryReader br, int expectedUncompressedSize, out string format)
    {
        format = "Classic/PKWARE";
        if (br.BaseStream.Position + 8 > br.BaseStream.Length)
            throw new EndOfStreamException("Unexpected EOF reading replay section header.");

        uint expectedCrc = br.ReadUInt32(); // checksum
        uint blockCount = br.ReadUInt32();
        if (blockCount == 0 || blockCount > 10000)
            throw new InvalidDataException($"Invalid replay block count: {blockCount}");

        using var outMs = new MemoryStream();
        for (uint i = 0; i < blockCount; i++)
        {
            int compLen = br.ReadInt32();
            if (compLen <= 0 || br.BaseStream.Position + compLen > br.BaseStream.Length)
                throw new InvalidDataException($"Invalid replay block length: {compLen}");

            byte[] comp = br.ReadBytes(compLen);
            int expectedBlockSize = (blockCount == 1)
                ? expectedUncompressedSize
                : Math.Min(8192, Math.Max(0, expectedUncompressedSize - (int)outMs.Length));

            // If block length equals expected uncompressed size, it is stored raw!
            if (compLen == expectedBlockSize)
            {
                outMs.Write(comp, 0, comp.Length);
                continue;
            }

            // Modern SCR 1.21+ uses standard zlib header (0x78 0x01 / 0x78 0x5E / 0x78 0x9C / 0x78 0xDA)
            if (comp.Length >= 2 && comp[0] == 0x78 && (comp[1] == 0x01 || comp[1] == 0x5E || comp[1] == 0x9C || comp[1] == 0xDA))
            {
                format = "Remastered/zlib";
                using var zin = new MemoryStream(comp);
                using var z = new ZLibStream(zin, CompressionMode.Decompress);
                z.CopyTo(outMs);
            }
            else if (comp.Length >= 2 && (comp[0] == 0x00 || comp[0] == 0x01) && (comp[1] >= 4 && comp[1] <= 6))
            {
                format = "Classic/PKWARE";
                byte[] dec = PkwareExplode.Decompress(comp, 0, comp.Length, 8192);
                outMs.Write(dec, 0, dec.Length);
            }
            else
            {
                outMs.Write(comp, 0, comp.Length);
            }
        }
        return outMs.ToArray();
    }

    private static string ReadCString(byte[] data, int offset, int maxLen)
    {
        int end = offset;
        int limit = Math.Min(data.Length, offset + maxLen);
        while (end < limit && data[end] != 0) end++;
        return Encoding.UTF8.GetString(data, offset, end - offset).Trim();
    }

    private static void ParseHeader(byte[] hdr, ReplayReport report)
    {
        // Standard SC:BW 633-byte replay header layout (Little-Endian)
        // 0x00: engine (u8)
        // 0x01: frames (u32)
        // 0x08: timestamp (u32)
        // 0x18: title (28 bytes)
        // 0x34: mapWidth (u16), 0x36: mapHeight (u16)
        // 0x45: mapName (26 bytes)
        // 0xA1: players (12 slots * 36 bytes = 432 bytes)
        report.TotalFrames = BitConverter.ToUInt32(hdr, 0x01);
        report.DurationSeconds = Math.Round(report.TotalFrames * 0.042, 1); // ~23.81 fps on Fastest
        report.DurationFormatted = FormatTime(report.DurationSeconds);

        report.GameTitle = ReadCString(hdr, 0x18, 28);
        report.MapWidthTiles = BitConverter.ToUInt16(hdr, 0x34);
        report.MapHeightTiles = BitConverter.ToUInt16(hdr, 0x36);
        report.MapName = ReadCString(hdr, 0x45, 26);

        string[] typeNames = { "Inactive", "Computer", "Human", "RescuePassive", "Unused", "Computer", "HumanOpen", "Neutral" };
        string[] raceNames = { "Zerg", "Terran", "Protoss", "Independent", "Neutral", "UserSelectable", "Random", "Inactive" };

        for (int i = 0; i < 12; i++)
        {
            int o = 0xA1 + i * 36;
            uint slotId = BitConverter.ToUInt32(hdr, o);
            uint playerId = BitConverter.ToUInt32(hdr, o + 4);
            byte type = hdr[o + 8];
            byte race = hdr[o + 9];
            byte team = hdr[o + 10];
            string name = ReadCString(hdr, o + 11, 25);

            if (type == 0 && string.IsNullOrEmpty(name)) continue;
            report.Players.Add(new PlayerSummary
            {
                Slot = (int)slotId,
                PlayerId = (int)playerId,
                Name = string.IsNullOrEmpty(name) ? $"Player{i + 1}" : name,
                Type = type < typeNames.Length ? typeNames[type] : $"Type{type}",
                Race = race < raceNames.Length ? raceNames[race] : $"Race{race}",
                Force = team
            });
        }
    }

    private static void ParseCommands(byte[] cmds, ReplayReport report)
    {
        int pos = 0;
        int mapWpx = report.MapWidthTiles * 32;
        int mapHpx = report.MapHeightTiles * 32;
        var sectorStats = new Dictionary<string, SectorActivity>();

        SectorActivity GetSector(string name)
        {
            if (!sectorStats.TryGetValue(name, out var s))
            {
                s = new SectorActivity { Sector = name };
                sectorStats[name] = s;
            }
            return s;
        }

        void CountCmd(int playerId, string name)
        {
            report.TotalCommandsParsed++;
            report.CommandHistogram[name] = report.CommandHistogram.GetValueOrDefault(name) + 1;
            var p = report.Players.FirstOrDefault(x => x.PlayerId == playerId);
            if (p != null) p.ActionCount++;
        }

        while (pos + 5 <= cmds.Length)
        {
            uint frame = BitConverter.ToUInt32(cmds, pos); pos += 4;
            byte blockLen = cmds[pos++];
            int blockEnd = Math.Min(cmds.Length, pos + blockLen);

            while (pos < blockEnd)
            {
                byte pid = cmds[pos++];
                if (pos >= blockEnd) break;
                byte cmdId = cmds[pos++];

                switch (cmdId)
                {
                    case 0x05: // Keep Alive
                    case 0x08: // Restart
                    case 0x10: // Pause
                    case 0x11: // Resume
                    case 0x1E: // Return Cargo (1 byte)
                    case 0x22: // Cloak (1 byte)
                    case 0x26: // Unload All (1 byte)
                    case 0x2A: // Hold Position (1 byte)
                    case 0x2B: // Burrow (1 byte)
                    case 0x2C: // Unburrow (1 byte)
                    case 0x2D: // Cancel Nuke (0 bytes)
                    case 0x2E: // Lift Off (4 bytes: x, y)
                    case 0x2F: // Cancel Train (2 bytes)
                        CountCmd(pid, $"Cmd_0x{cmdId:X2}");
                        if (cmdId is 0x1E or 0x22 or 0x26 or 0x2A or 0x2B or 0x2C && pos < blockEnd) pos++;
                        else if (cmdId == 0x2E) pos += 4;
                        else if (cmdId == 0x2F) pos += 2;
                        break;

                    case 0x23: // Zerg Unit Morph (u16 unitType)
                        CountCmd(pid, "UnitMorph");
                        if (pos + 2 <= blockEnd)
                        {
                            ushort uid = BitConverter.ToUInt16(cmds, pos);
                            if (report.KeyBuildEvents.Count < 250)
                            {
                                report.KeyBuildEvents.Add(new BuildEvent
                                {
                                    Frame = frame,
                                    Time = FormatTime(frame * 0.042),
                                    PlayerId = pid,
                                    Action = "UnitMorph",
                                    Detail = GetUnitName(uid)
                                });
                            }
                            pos += 2;
                        }
                        else pos = blockEnd;
                        break;

                    case 0x09: // Select
                    case 0x0A: // Select Add
                    case 0x0B: // Select Remove
                        CountCmd(pid, "Select");
                        if (pos < blockEnd)
                        {
                            int cnt = cmds[pos++];
                            pos += cnt * 2;
                        }
                        break;

                    case 0x0C: // Build
                        CountCmd(pid, "Build");
                        if (pos + 7 <= blockEnd)
                        {
                            byte order = cmds[pos];
                            ushort bx = BitConverter.ToUInt16(cmds, pos + 1);
                            ushort by = BitConverter.ToUInt16(cmds, pos + 3);
                            ushort uid = BitConverter.ToUInt16(cmds, pos + 5);
                            report.KeyBuildEvents.Add(new BuildEvent
                            {
                                Frame = frame,
                                Time = FormatTime(frame * 0.042),
                                PlayerId = pid,
                                Action = "Build",
                                Detail = $"{GetUnitName(uid)} at tile ({bx},{by})"
                            });
                            pos += 7;
                        }
                        else pos = blockEnd;
                        break;

                    case 0x13: // Hotkey
                        CountCmd(pid, "Hotkey");
                        pos += 2;
                        break;

                    case 0x14: // Right Click (x, y, unitTag, unitType, queued)
                        CountCmd(pid, "RightClick");
                        if (pos + 9 <= blockEnd)
                        {
                            ushort rx = BitConverter.ToUInt16(cmds, pos);
                            ushort ry = BitConverter.ToUInt16(cmds, pos + 2);
                            var sec = GetSector(ClassifyQuadrant(rx, ry, mapWpx, mapHpx));
                            sec.RightClicksOrOrders++;
                            pos += 9;
                        }
                        else pos = blockEnd;
                        break;

                    case 0x15: // Targeted Order (x, y, unitTag, unitType, orderId, queued)
                        CountCmd(pid, "TargetedOrder");
                        if (pos + 10 <= blockEnd)
                        {
                            ushort tx = BitConverter.ToUInt16(cmds, pos);
                            ushort ty = BitConverter.ToUInt16(cmds, pos + 2);
                            var sec = GetSector(ClassifyQuadrant(tx, ty, mapWpx, mapHpx));
                            sec.AttackOrTargetOrders++;
                            pos += 10;
                        }
                        else pos = blockEnd;
                        break;

                    case 0x1F: // Train
                        CountCmd(pid, "Train");
                        if (pos + 2 <= blockEnd)
                        {
                            ushort uid = BitConverter.ToUInt16(cmds, pos);
                            if (report.KeyBuildEvents.Count < 150)
                            {
                                report.KeyBuildEvents.Add(new BuildEvent
                                {
                                    Frame = frame,
                                    Time = FormatTime(frame * 0.042),
                                    PlayerId = pid,
                                    Action = "Train",
                                    Detail = GetUnitName(uid)
                                });
                            }
                            pos += 2;
                        }
                        else pos = blockEnd;
                        break;

                    case 0x35: // Morph
                        CountCmd(pid, "Morph");
                        if (pos + 2 <= blockEnd)
                        {
                            ushort uid = BitConverter.ToUInt16(cmds, pos);
                            report.KeyBuildEvents.Add(new BuildEvent
                            {
                                Frame = frame,
                                Time = FormatTime(frame * 0.042),
                                PlayerId = pid,
                                Action = "Morph",
                                Detail = GetUnitName(uid)
                            });
                            pos += 2;
                        }
                        else pos = blockEnd;
                        break;

                    case 0x30: // Tech Research
                    case 0x32: // Upgrade
                        CountCmd(pid, cmdId == 0x30 ? "Research" : "Upgrade");
                        if (pos < blockEnd)
                        {
                            byte id = cmds[pos++];
                            report.KeyBuildEvents.Add(new BuildEvent
                            {
                                Frame = frame,
                                Time = FormatTime(frame * 0.042),
                                PlayerId = pid,
                                Action = cmdId == 0x30 ? "Research" : "Upgrade",
                                Detail = $"ID #{id}"
                            });
                        }
                        break;

                    case 0x57: // Leave Game
                        CountCmd(pid, "LeaveGame");
                        if (pos < blockEnd) pos++;
                        break;

                    case 0x5C: // Chat Message
                        CountCmd(pid, "Chat");
                        pos += 81;
                        break;

                    case 0x60: // SCR Right Click (x, y, unitTag, unitType, queued) — 11 bytes (tag is u32? check: 2+2+2+2+2+1)
                        CountCmd(pid, "RightClick");
                        if (pos + 11 <= blockEnd)
                        {
                            ushort rx = BitConverter.ToUInt16(cmds, pos);
                            ushort ry = BitConverter.ToUInt16(cmds, pos + 2);
                            var sec = GetSector(ClassifyQuadrant(rx, ry, mapWpx, mapHpx));
                            sec.RightClicksOrOrders++;
                            pos += 11;
                        }
                        else pos = blockEnd;
                        break;

                    case 0x61: // SCR Targeted Order (x, y, unitTag, unknown, unitType, orderId, queued) — 12 bytes
                        CountCmd(pid, "TargetedOrder");
                        if (pos + 12 <= blockEnd)
                        {
                            ushort tx = BitConverter.ToUInt16(cmds, pos);
                            ushort ty = BitConverter.ToUInt16(cmds, pos + 2);
                            var sec = GetSector(ClassifyQuadrant(tx, ty, mapWpx, mapHpx));
                            sec.AttackOrTargetOrders++;
                            pos += 12;
                        }
                        else pos = blockEnd;
                        break;

                    case 0x63: // SCR Select (cnt + cnt * 4 bytes)
                    case 0x64: // SCR Select Add
                    case 0x65: // SCR Select Remove
                        CountCmd(pid, "SelectSCR");
                        if (pos < blockEnd)
                        {
                            int cnt = cmds[pos++];
                            pos += cnt * 4;
                        }
                        break;

                    default:
                        // Unknown command inside block — stop parsing rest of this frame's block safely
                        report.CommandHistogram[$"Unknown_0x{cmdId:X2}"] = report.CommandHistogram.GetValueOrDefault($"Unknown_0x{cmdId:X2}") + 1;
                        pos = blockEnd;
                        break;
                }
            }
            pos = blockEnd;
        }

        report.SectorCombatActivity = sectorStats.Values
            .OrderByDescending(s => s.AttackOrTargetOrders + s.RightClicksOrOrders)
            .ToList();
    }

    public static void PrintAndSave(string repPath, string? outJsonPath = null)
    {
        var report = Analyze(repPath);
        string json = JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true });
        if (!string.IsNullOrEmpty(outJsonPath))
        {
            Directory.CreateDirectory(Path.GetDirectoryName(outJsonPath)!);
            File.WriteAllText(outJsonPath, json, Encoding.UTF8);
        }
        Console.WriteLine(json);
    }
}
