using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace ScxTool;

/// <summary>
/// Generates 100% original, Blizzard-asset-free StarCraft: Brood War / Remastered (VER 206 / STRx)
/// base .scx maps (the six legacy 128x128 arenas plus the varied set in VariedBaseMaps) across multiple tilesets so both local StarCraft-less PCs
/// and online cloud servers can compile real .scx missions cleanly without bundling official maps.
/// </summary>
public static class OriginalBaseMapGenerator
{
    /// <param name="Size">Map width and height in tiles (96, 128 or 192).</param>
    /// <param name="Layout">legacy (the first six maps, kept byte-for-byte) | corners | pinwheel | triangle | sides | close</param>
    /// <param name="Resources">scarce | standard | rich</param>
    /// <param name="Obstacles">none | choke | fortress (mineral walls; see <see cref="WallMineralAmount"/>)</param>
    public record BaseMapPreset(string FileName, ushort EraId, string TilesetName, string MapTitle, string Description, int Seed,
        int Size = 128, string Layout = "legacy", string Resources = "standard", string Obstacles = "none");

    /// <summary>Mineral fields holding this little are walls, not income. The catalog counts them as obstacles.</summary>
    public const uint WallMineralAmount = 8;

    public static readonly BaseMapPreset[] LegacyPresets =
    {
        new("(4)Original_Twilight.scx",  7, "Twilight", "StarCraft Infinity Original: Twilight Frontier",  "100% Original 4-player tactical arena (Twilight).",  107),
        new("(4)Original_Badlands.scx",  0, "Badlands", "StarCraft Infinity Original: Badlands Ridge",     "100% Original 4-player tactical arena (Badlands).",  100),
        new("(4)Original_Ashworld.scx",  3, "Ashworld", "StarCraft Infinity Original: Ashworld Caldera",   "100% Original 4-player tactical arena (Ashworld).",  103),
        new("(4)Original_Jungle.scx",    4, "Jungle",   "StarCraft Infinity Original: Emerald Jungle",     "100% Original 4-player tactical arena (Jungle).",    104),
        new("(4)Original_Desert.scx",    5, "Desert",   "StarCraft Infinity Original: Arid Basin",         "100% Original 4-player tactical arena (Desert).",    105),
        new("(4)Original_Ice.scx",       6, "Ice",      "StarCraft Infinity Original: Glacial Expanse",    "100% Original 4-player tactical arena (Ice).",       106)
    };

    public static readonly BaseMapPreset[] Presets = LegacyPresets.Concat(VariedBaseMaps.BuildPresets()).ToArray();

    internal const ushort UnitMineral1 = 176;
    internal const ushort UnitMineral2 = 177;
    internal const ushort UnitMineral3 = 178;
    internal const ushort UnitGeyser = 188;
    internal const ushort UnitStartLocation = 214;

    public static List<string> GenerateAll(string outputDir)
    {
        Directory.CreateDirectory(outputDir);
        var created = new List<string>();
        foreach (var preset in Presets)
        {
            string outPath = Path.Combine(outputDir, preset.FileName);
            byte[] scxBytes = BuildBaseMapBytes(preset);
            File.WriteAllBytes(outPath, scxBytes);
            created.Add(outPath);
            Console.WriteLine($"[OriginalBaseMapGenerator] Generated {preset.FileName} (ERA={preset.EraId} {preset.TilesetName}, {scxBytes.Length} bytes)");
        }
        return created;
    }

    public static byte[] BuildBaseMapBytes(BaseMapPreset preset)
    {
        int MapW = preset.Size, MapH = preset.Size;
        var doc = new ChkDocument();
        var strx = new StrxTable();
        int sName = strx.Add(preset.MapTitle);
        int sDesc = strx.Add(preset.Description);
        int sForce1 = strx.Add("Force 1");
        int sForce2 = strx.Add("Force 2");
        int sForce3 = strx.Add("Force 3");
        int sForce4 = strx.Add("Force 4");
        int sAnywhere = strx.Add("Anywhere");

        // 1. TYPE (RAWB = Brood War .scx) & VER 206 (Remastered UTF-8 STRx)
        doc.SetSectionData("TYPE", Encoding.ASCII.GetBytes("RAWB"));
        doc.SetSectionData("VER ", BitConverter.GetBytes((ushort)206));
        doc.SetSectionData("IVER", BitConverter.GetBytes((ushort)10));
        doc.SetSectionData("IVE2", BitConverter.GetBytes((ushort)11));

        // 2. VCOD: the standard verification table. StarCraft will not open a map whose VCOD does not
        //    verify (T017: an all-zero table made every generated map unplayable).
        doc.SetSectionData("VCOD", Vcod.Standard());

        // 3. IOWN / OWNR / ERA / DIM / SIDE
        doc.SetSectionData("IOWN", new byte[] { 5, 5, 5, 5, 0, 0, 0, 0, 0, 0, 0, 0 });
        doc.SetSectionData("OWNR", new byte[] { 6, 5, 5, 5, 0, 0, 0, 0, 0, 0, 0, 0 });
        doc.SetSectionData("ERA ", BitConverter.GetBytes(preset.EraId));

        byte[] dim = new byte[4];
        BitConverter.GetBytes((ushort)MapW).CopyTo(dim, 0);
        BitConverter.GetBytes((ushort)MapH).CopyTo(dim, 2);
        doc.SetSectionData("DIM ", dim);

        doc.SetSectionData("SIDE", new byte[] { 5, 5, 5, 5, 7, 7, 7, 7, 7, 7, 7, 4 });

        // 4. MTXM & TILE (128x128 buildable flat ground tiles from group 0x0020 with subtle deterministic texture variation)
        byte[] mtxm = new byte[MapW * MapH * 2];
        var rng = new Random(preset.Seed);
        for (int y = 0; y < MapH; y++)
        {
            for (int x = 0; x < MapW; x++)
            {
                // Standard flat buildable ground group (0x0020..0x0025)
                ushort tileVal = (ushort)(0x0020 + (rng.Next(100) < 78 ? 0 : rng.Next(1, 5)));
                BitConverter.GetBytes(tileVal).CopyTo(mtxm, (y * MapW + x) * 2);
            }
        }
        doc.SetSectionData("MTXM", mtxm);
        doc.SetSectionData("TILE", (byte[])mtxm.Clone());

        // 5. ISOM ((MapW/2 + 1) * (MapH + 1) * 4 u16s)
        int isomCells = (MapW / 2 + 1) * (MapH + 1) * 4;
        byte[] isom = new byte[isomCells * 2];
        for (int i = 0; i < isomCells; i++)
            BitConverter.GetBytes((ushort)0x0020).CopyTo(isom, i * 2);
        doc.SetSectionData("ISOM", isom);

        // 6. Default Rules Sections (PUNI, UPGR, UPGx, PTEC, PTEx, PUPx, UNIx, TECx)
        doc.SetSectionData("PUNI", BuildDefaultPuni());
        doc.SetSectionData("UPGR", BuildDefaultUpgr(46));
        doc.SetSectionData("UPGx", BuildDefaultUpgx());
        doc.SetSectionData("PTEC", BuildDefaultPtec(24));
        doc.SetSectionData("PTEx", BuildDefaultPtec(44));
        doc.SetSectionData("PUPx", BuildDefaultPupx());
        doc.SetSectionData("UNIx", BuildDefaultUnix());
        doc.SetSectionData("TECx", BuildDefaultTecx());

        // 7. UNIT (4 balanced corner Start Locations + Mains + Naturals + Center Expansions)
        var units = preset.Layout == "legacy" ? BuildBalancedUnits(rng) : VariedBaseMaps.BuildUnits(preset);
        doc.SetSectionData("UNIT", ChkUnit.SerializeAll(units));

        doc.SetSectionData("THG2", Array.Empty<byte>());

        // 8. MASK (unexplored fog for all players)
        byte[] mask = new byte[MapW * MapH];
        Array.Fill(mask, (byte)0xFF);
        doc.SetSectionData("MASK", mask);

        // 9. MRGN (255 locations; slot 64 = Anywhere)
        byte[] mrgn = new byte[255 * 20];
        int anyOff = 63 * 20;
        BitConverter.GetBytes((uint)0).CopyTo(mrgn, anyOff);
        BitConverter.GetBytes((uint)0).CopyTo(mrgn, anyOff + 4);
        BitConverter.GetBytes((uint)(MapW * 32)).CopyTo(mrgn, anyOff + 8);
        BitConverter.GetBytes((uint)(MapH * 32)).CopyTo(mrgn, anyOff + 12);
        BitConverter.GetBytes((ushort)sAnywhere).CopyTo(mrgn, anyOff + 16);
        BitConverter.GetBytes((ushort)0x0000).CopyTo(mrgn, anyOff + 18);
        doc.SetSectionData("MRGN", mrgn);

        // 10. UPRP / UPUS / TRIG / MBRF / SPRP / FORC / WAV / COLR / STRx
        doc.SetSectionData("UPRP", new byte[64 * 20]);
        doc.SetSectionData("UPUS", new byte[64]);
        doc.SetSectionData("TRIG", Array.Empty<byte>());
        doc.SetSectionData("MBRF", Array.Empty<byte>());

        byte[] sprp = new byte[4];
        BitConverter.GetBytes((ushort)sName).CopyTo(sprp, 0);
        BitConverter.GetBytes((ushort)sDesc).CopyTo(sprp, 2);
        doc.SetSectionData("SPRP", sprp);

        byte[] forc = new byte[20];
        forc[0] = 0; forc[1] = 1; forc[2] = 2; forc[3] = 3;
        forc[4] = 3; forc[5] = 3; forc[6] = 3; forc[7] = 3;
        BitConverter.GetBytes((ushort)sForce1).CopyTo(forc, 8);
        BitConverter.GetBytes((ushort)sForce2).CopyTo(forc, 10);
        BitConverter.GetBytes((ushort)sForce3).CopyTo(forc, 12);
        BitConverter.GetBytes((ushort)sForce4).CopyTo(forc, 14);
        doc.SetSectionData("FORC", forc);

        doc.SetSectionData("WAV ", new byte[512 * 4]);
        doc.SetSectionData("COLR", new byte[] { 0, 1, 2, 3, 4, 5, 6, 7 });
        doc.SetSectionData("STRx", strx.Serialize());

        var mpqFiles = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase)
        {
            [@"staredit\scenario.chk"] = doc.Serialize()
        };
        return MpqArchive.WriteArchiveToBytes(mpqFiles, compressZlib: false);
    }

    private static List<ChkUnit> BuildBalancedUnits(Random rng)
    {
        const int MapW = 128, MapH = 128;
        var units = new List<ChkUnit>();
        uint serial = 1;

        void AddUnit(ushort unitId, int x, int y, byte owner, uint resAmount = 0)
        {
            units.Add(new ChkUnit
            {
                Serial = serial++,
                X = (ushort)Math.Clamp(x, 96, MapW * 32 - 96),
                Y = (ushort)Math.Clamp(y, 96, MapH * 32 - 96),
                UnitId = unitId,
                Owner = owner,
                ValidProps = resAmount > 0 ? ChkUnit.ValidResourceProps : (ushort)0,
                ValidSpecialProps = resAmount > 0 ? ChkUnit.ValidResourceSpecialProps : (ushort)0,
                ResourceAmount = resAmount
            });
        }

        // 4 Corner Main Bases: Start Location + 9 Minerals (1500) + 1 Vespene Geyser (5000)
        var mains = new (int X, int Y, int MinDirX, int MinDirY, int GasDx, int GasDy, byte Owner)[]
        {
            (480,  3616, -1,  1,  0, -256, 0), // SW (7 o'clock)
            (480,  480,  -1, -1,  0,  256, 1), // NW (11 o'clock)
            (3616, 480,   1, -1,  0,  256, 2), // NE (1 o'clock)
            (3616, 3616,  1,  1,  0, -256, 3)  // SE (5 o'clock)
        };

        foreach (var m in mains)
        {
            AddUnit(UnitStartLocation, m.X, m.Y, m.Owner);

            // Mineral arc behind the Start Location (clean 224-256px mining distance)
            for (int i = 0; i < 9; i++)
            {
                int row = i - 4; // -4..+4
                int mx = m.X + m.MinDirX * (224 + Math.Abs(row) * 8);
                int my = m.Y + row * 48;
                ushort mId = (i % 3) switch { 0 => UnitMineral1, 1 => UnitMineral2, _ => UnitMineral3 };
                AddUnit(mId, mx, my, 11, 1500);
            }

            // Vespene Geyser on the flank of each main
            AddUnit(UnitGeyser, m.X + m.GasDx, m.Y + m.GasDy, 11, 5000);
        }

        // 4 Natural Expansions (7 minerals + 1 geyser each)
        var naturals = new (int X, int Y, int DirY)[]
        {
            (1216, 3648,  1), // SW Natural
            (1216, 448,  -1), // NW Natural
            (2880, 448,  -1), // NE Natural
            (2880, 3648,  1)  // SE Natural
        };
        foreach (var nat in naturals)
        {
            for (int i = 0; i < 7; i++)
            {
                int col = i - 3;
                int mx = nat.X + col * 56;
                int my = nat.Y + nat.DirY * 192;
                AddUnit(UnitMineral1, mx, my, 11, 1500);
            }
            AddUnit(UnitGeyser, nat.X + 224, nat.Y + nat.DirY * 96, 11, 5000);
        }

        // 2 Contested Midfield Expansions (West-Center & East-Center, 6 rich minerals + 1 geyser each)
        var centers = new (int X, int Y, int DirX)[]
        {
            (1472, 2048, -1),
            (2624, 2048,  1)
        };
        foreach (var c in centers)
        {
            for (int i = 0; i < 6; i++)
            {
                int row = i - 2;
                AddUnit(UnitMineral2, c.X + c.DirX * 192, c.Y + row * 52, 11, 2000);
            }
            AddUnit(UnitGeyser, c.X + c.DirX * 96, c.Y - 224, 11, 5000);
        }

        return units;
    }

    private static byte[] BuildDefaultPuni()
    {
        // PUNI: u8 availability[12][228] + u8 global[228] + u8 useDefaults[12][228]
        byte[] buf = new byte[228 * 12 + 228 + 228 * 12];
        Array.Fill(buf, (byte)1);
        return buf;
    }

    private static byte[] BuildDefaultUpgr(int count)
    {
        // u8 max[12][N] + u8 start[12][N] + u8 globalMax[N] + u8 globalStart[N] + u8 useDefault[12][N]
        int blk = 12 * count;
        byte[] buf = new byte[blk * 3 + count * 2];
        // Set useDefault = 1
        Array.Fill(buf, (byte)1, blk * 2 + count * 2, blk);
        return buf;
    }

    private static byte[] BuildDefaultUpgx()
    {
        // UPGx (Brood War): 61 upgrades -> useDefault[61] = 1 + 1 pad byte + cost tables (total 794 bytes)
        byte[] buf = new byte[794];
        Array.Fill(buf, (byte)1, 0, 61);
        return buf;
    }

    private static byte[] BuildDefaultPupx()
    {
        // PUPx (Brood War player upgrade limits): 12*61 max + 12*61 start + 61 globalMax + 61 globalStart + 12*61 useDefault = 2318 bytes
        int count = 61;
        int blk = 12 * count;
        byte[] buf = new byte[blk * 3 + count * 2];
        Array.Fill(buf, (byte)1, blk * 2 + count * 2, blk);
        return buf;
    }

    private static byte[] BuildDefaultPtec(int count)
    {
        // PTEC / PTEx: 12*N avail + 12*N researched + N globalAvail + N globalRes + 12*N useDefault
        int blk = 12 * count;
        byte[] buf = new byte[blk * 3 + count * 2];
        Array.Fill(buf, (byte)1, blk * 2 + count * 2, blk);
        return buf;
    }

    private static byte[] BuildDefaultUnix()
    {
        // UNIx (Brood War unit settings): 4168 bytes; first 228 bytes = useDefault (1 = use StarCraft defaults)
        byte[] buf = new byte[4168];
        Array.Fill(buf, (byte)1, 0, 228);
        return buf;
    }

    private static byte[] BuildDefaultTecx()
    {
        // TECx (Brood War tech settings): 396 bytes; first 44 bytes = useDefault (1 = use StarCraft defaults)
        byte[] buf = new byte[396];
        Array.Fill(buf, (byte)1, 0, 44);
        return buf;
    }
}
