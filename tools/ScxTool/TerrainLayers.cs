using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace ScxTool;

/// <summary>
/// Terrain layers v2 of a map (T057): what the ground is like at 8px mini-tiles and 32px tiles, plus layers
/// worked out from it (ground regions, room to walk, resource spots, path distance from each start, chokes
/// and plateaus). <see cref="PlacementGrid"/> (v1, two bits a tile in the catalog) stays as it is.
/// Like v1 it needs the tileset's cv5/vf4 files, which are Blizzard's and never in the repository, so it is
/// made at import and kept as one file per map next to the map (&lt;map&gt;.layers). The format is in
/// docs/terrain-layers-v2.md.
/// </summary>
public sealed class TerrainLayers
{
    /// <summary>3 (T058): the file ends with the SHA-256 of everything before it, so a changed byte anywhere makes it unreadable.</summary>
    public const int FormatVersion = 3;
    /// <summary>Most layers a file may hold, and most bytes a JSON layer may unpack to (T057 review: a made-up file cannot take much memory).</summary>
    public const int MaxLayers = 64, MaxJsonBytes = 1 << 20;
    public const string FileExtension = ".layers";
    private static readonly byte[] Magic = Encoding.ASCII.GetBytes("SCIL");

    /// <summary>Map size in tiles.</summary>
    public int Width { get; }
    public int Height { get; }
    /// <summary>Map size in mini-tiles (4 a tile).</summary>
    public int MiniWidth => Width * 4;
    public int MiniHeight => Height * 4;
    /// <summary>SHA-256 of the map file the layers were made from (32 bytes).</summary>
    public byte[] MapSha256 { get; }

    private readonly Dictionary<string, Layer> _layers = new(StringComparer.Ordinal);

    public sealed class Layer
    {
        public string Name { get; init; } = "";
        /// <summary>1 = byte a cell, 2 = little-endian ushort a cell, 0 = UTF-8 JSON.</summary>
        public int CellBytes { get; init; }
        /// <summary>Cells along one tile side: 1 (tile) or 4 (mini-tile). 0 for JSON.</summary>
        public int Scale { get; init; }
        public byte[] Data { get; init; } = Array.Empty<byte>();
    }

    public TerrainLayers(int width, int height, byte[] mapSha256)
    {
        if (width <= 0 || height <= 0 || width > 1024 || height > 1024) throw new ArgumentException($"Bad map size {width}x{height}");
        if (mapSha256.Length != 32) throw new ArgumentException("Map hash must be 32 bytes");
        Width = width;
        Height = height;
        MapSha256 = mapSha256;
    }

    public IReadOnlyCollection<string> Names => _layers.Keys;
    public Layer? Get(string name) => _layers.TryGetValue(name, out var l) ? l : null;

    public void PutBytes(string name, int scale, byte[] cells)
    {
        int n = Width * scale * Height * scale;
        if (cells.Length != n) throw new ArgumentException($"Layer {name}: {cells.Length} cells, need {n}");
        _layers[name] = new Layer { Name = name, CellBytes = 1, Scale = scale, Data = cells };
    }

    public void PutUShorts(string name, int scale, ushort[] cells)
    {
        int n = Width * scale * Height * scale;
        if (cells.Length != n) throw new ArgumentException($"Layer {name}: {cells.Length} cells, need {n}");
        var bytes = new byte[n * 2];
        Buffer.BlockCopy(cells, 0, bytes, 0, bytes.Length);
        if (!BitConverter.IsLittleEndian) for (int i = 0; i < bytes.Length; i += 2) (bytes[i], bytes[i + 1]) = (bytes[i + 1], bytes[i]);
        _layers[name] = new Layer { Name = name, CellBytes = 2, Scale = scale, Data = bytes };
    }

    public void PutJson<T>(string name, T value) =>
        _layers[name] = new Layer { Name = name, CellBytes = 0, Scale = 0, Data = JsonSerializer.SerializeToUtf8Bytes(value, JsonOpts) };

    public byte[]? Bytes(string name) => Get(name) is { CellBytes: 1 } l ? l.Data : null;

    public ushort[]? UShorts(string name)
    {
        if (Get(name) is not { CellBytes: 2 } l) return null;
        var cells = new ushort[l.Data.Length / 2];
        for (int i = 0; i < cells.Length; i++) cells[i] = (ushort)(l.Data[i * 2] | l.Data[i * 2 + 1] << 8);
        return cells;
    }

    public T? Json<T>(string name) where T : class =>
        Get(name) is { CellBytes: 0 } l ? JsonSerializer.Deserialize<T>(l.Data, JsonOpts) : null;

    public Info? Summary => Json<Info>("info");
    public List<Choke> Chokes => Json<List<Choke>>("chokes") ?? new();
    public List<Plateau> Plateaus => Json<List<Plateau>>("plateaus") ?? new();

    /// <summary>Ground mini-tiles (1/0): walk8 without the tiles under mineral fields and geysers (reserve bit 1). Not stored; rebuilt here.</summary>
    public byte[]? Ground()
    {
        var walk = Bytes("walk8");
        var reserve = Bytes("reserve");
        if (walk == null || reserve == null) return null;
        var ground = (byte[])walk.Clone();
        TakeOutResources(ground, reserve, Width, Height);
        return ground;
    }

    private byte[]? _clearance;

    /// <summary>Clearance of the ground (see <see cref="Analysis"/>). Not stored: two passes over the ground, worked out once.</summary>
    public byte[]? Clearance() => _clearance ??= Ground() is { } g ? ClearanceOf(g, MiniWidth, MiniHeight) : null;

    internal static void TakeOutResources(byte[] ground, byte[] reserve, int w, int h)
    {
        int mw = w * 4;
        for (int t = 0; t < w * h; t++)
        {
            if ((reserve[t] & 1) == 0) continue;
            int tx = t % w, ty = t / w;
            for (int m = 0; m < 16; m++) ground[(ty * 4 + m / 4) * mw + tx * 4 + m % 4] = 0;
        }
    }

    /// <summary>Chessboard distance from each ground mini-tile to the nearest other one or the map edge, capped at <see cref="MaxClearance"/>.</summary>
    internal static byte[] ClearanceOf(byte[] ground, int mw, int mh)
    {
        var d = new int[mw * mh];
        const int Inf = 1 << 20;
        for (int i = 0; i < d.Length; i++) d[i] = ground[i] != 0 ? Inf : 0;
        int At(int x, int y) => x < 0 || y < 0 || x >= mw || y >= mh ? 0 : d[y * mw + x];
        for (int y = 0; y < mh; y++)
            for (int x = 0; x < mw; x++)
            {
                int i = y * mw + x;
                if (d[i] == 0) continue;
                d[i] = Math.Min(d[i], 1 + Math.Min(Math.Min(At(x - 1, y), At(x, y - 1)), Math.Min(At(x - 1, y - 1), At(x + 1, y - 1))));
            }
        for (int y = mh - 1; y >= 0; y--)
            for (int x = mw - 1; x >= 0; x--)
            {
                int i = y * mw + x;
                if (d[i] == 0) continue;
                d[i] = Math.Min(d[i], 1 + Math.Min(Math.Min(At(x + 1, y), At(x, y + 1)), Math.Min(At(x + 1, y + 1), At(x - 1, y + 1))));
            }
        var c = new byte[d.Length];
        for (int i = 0; i < d.Length; i++) c[i] = (byte)Math.Min(MaxClearance, d[i]);
        return c;
    }

    internal static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    // ------------------------------------------------------------------ records stored as JSON layers

    public sealed class Info
    {
        public int Version { get; set; } = FormatVersion;
        public string Tileset { get; set; } = "";
        /// <summary>Mini-tiles walkable (walk8), percent of the map.</summary>
        public double WalkPct { get; set; }
        /// <summary>Tiles buildable, percent of the map.</summary>
        public double BuildPct { get; set; }
        /// <summary>Tiles with some but not all of their 16 mini-tiles walkable.</summary>
        public int PartialTiles { get; set; }
        /// <summary>Tiles whose 16 mini-tiles (walkable or not) are not all of one height.</summary>
        public int MixedTiles { get; set; }
        public int Regions { get; set; }
        /// <summary>Start locations in the order of the startDist.&lt;i&gt; layers.</summary>
        public List<StartInfo> Starts { get; set; } = new();
    }

    public sealed class StartInfo
    {
        public int Slot { get; set; }
        public int XPx { get; set; }
        public int YPx { get; set; }
        /// <summary>Region (tile layer "region") the start stands in; 0 when it stands on no ground.</summary>
        public int Region { get; set; }
        public int Plateau { get; set; }
        /// <summary>
        /// T091: the piece of walkable ground the start stands on once the mineral fields are mined out (geysers stay):
        /// starts with the same value are joined on the ground, a mineral wall between them or not. 0 none; missing in
        /// layers made before (read as Region).
        /// </summary>
        public int MinedRegion { get; set; }
    }

    public sealed class Choke
    {
        public int Id { get; set; }
        public int XPx { get; set; }
        public int YPx { get; set; }
        /// <summary>Narrowest walkable run across the choke, in pixels.</summary>
        public int WidthPx { get; set; }
        public bool Ramp { get; set; }
        /// <summary>Plateaus on the sides (usually two; 0 for a side that is no plateau).</summary>
        public List<int> Plateaus { get; set; } = new();
        public int Region { get; set; }
    }

    public sealed class Plateau
    {
        public int Id { get; set; }
        /// <summary>0 low, 1 middle, 2 high ground.</summary>
        public int Height { get; set; }
        /// <summary>Tiles that are mostly this plateau.</summary>
        public int Tiles { get; set; }
        public int BuildableTiles { get; set; }
        public int CenterXPx { get; set; }
        public int CenterYPx { get; set; }
        public int Region { get; set; }
        public List<int> Chokes { get; set; } = new();
        public int Minerals { get; set; }
        public int Geysers { get; set; }
        public List<int> Starts { get; set; } = new();
    }

    // ------------------------------------------------------------------ file format

    /// <summary>
    /// "SCIL", u16 version, u16 width, u16 height (tiles), 32-byte map SHA-256, u16 layer count, then per layer:
    /// u8 name length, ASCII name, u8 cell bytes (0 JSON, 1 byte, 2 ushort), u8 scale (0, 1 or 4), u8 filter,
    /// u32 raw length, u32 stored length, deflate data; last, the SHA-256 of all the bytes before it (version 3).
    /// Little-endian throughout. Filter (whichever packs smaller):
    /// 0 none; 1 each cell minus the cell to its left in the row (mod 2^bits); 2 as 1, then for ushort cells all low
    /// bytes followed by all high bytes.
    /// </summary>
    public byte[] Save()
    {
        using var ms = new MemoryStream();
        using var w = new BinaryWriter(ms);
        w.Write(Magic);
        w.Write((ushort)FormatVersion);
        w.Write((ushort)Width);
        w.Write((ushort)Height);
        w.Write(MapSha256);
        w.Write((ushort)_layers.Count);
        foreach (var l in _layers.Values)
        {
            byte[] name = Encoding.ASCII.GetBytes(l.Name);
            if (name.Length is 0 or > 255) throw new InvalidDataException($"Bad layer name {l.Name}");
            w.Write((byte)name.Length);
            w.Write(name);
            w.Write((byte)l.CellBytes);
            w.Write((byte)l.Scale);
            byte filter = 0;
            byte[] packed = Deflate(l.Data);
            if (l.CellBytes != 0)
                for (byte f = 1; f <= (l.CellBytes == 2 ? 2 : 1); f++)
                {
                    byte[] p = Deflate(Filter(l.Data, l.CellBytes, Width * l.Scale, f));
                    if (p.Length < packed.Length) { packed = p; filter = f; }
                }
            w.Write(filter);
            w.Write((uint)l.Data.Length);
            w.Write((uint)packed.Length);
            w.Write(packed);
        }
        w.Flush();
        w.Write(SHA256.HashData(ms.ToArray()));
        w.Flush();
        return ms.ToArray();
    }

    public static TerrainLayers Load(byte[] file)
    {
        if (file.Length < 44 + 32 || !file.AsSpan(0, 4).SequenceEqual(Magic)) throw new InvalidDataException("Not a terrain layers file");
        int version = BitConverter.ToUInt16(file, 4);
        if (version != FormatVersion) throw new InvalidDataException($"Terrain layers version {version}, expected {FormatVersion}");
        // the whole file as it was written (T057 review: a changed byte inside a layer read as other values)
        if (!SHA256.HashData(file.AsSpan(0, file.Length - 32)).AsSpan().SequenceEqual(file.AsSpan(file.Length - 32)))
            throw new InvalidDataException("Terrain layers file checksum does not match");
        using var r = new BinaryReader(new MemoryStream(file, 0, file.Length - 32));
        r.ReadBytes(6);
        int w = r.ReadUInt16(), h = r.ReadUInt16();
        var layers = new TerrainLayers(w, h, r.ReadBytes(32));
        int count = r.ReadUInt16();
        if (count > MaxLayers) throw new InvalidDataException($"{count} layers (at most {MaxLayers})");
        for (int i = 0; i < count; i++)
        {
            string name = Encoding.ASCII.GetString(r.ReadBytes(r.ReadByte()));
            int cellBytes = r.ReadByte(), scale = r.ReadByte(), filter = r.ReadByte();
            uint raw = r.ReadUInt32(), stored = r.ReadUInt32();
            // a grid unpacks to exactly its size, a JSON layer to MaxJsonBytes at most
            long most = cellBytes == 0 ? MaxJsonBytes : (long)w * scale * h * scale * cellBytes;
            if (stored > file.Length || raw > most) throw new InvalidDataException($"Layer {name}: bad length");
            byte[] data = Inflate(r.ReadBytes((int)stored), (int)raw);
            if (cellBytes is not (0 or 1 or 2) || (cellBytes != 0 && scale is not (1 or 4))
                || (cellBytes != 0 && data.Length != w * scale * h * scale * cellBytes)
                || filter > 2 || (filter != 0 && cellBytes == 0) || (filter == 2 && cellBytes != 2))
                throw new InvalidDataException($"Layer {name}: bad shape");
            if (filter != 0) data = Unfilter(data, cellBytes, w * scale, filter);
            layers._layers[name] = new Layer { Name = name, CellBytes = cellBytes, Scale = scale, Data = data };
        }
        return layers;
    }

    public static TerrainLayers? TryLoadFile(string path)
    {
        try { return File.Exists(path) ? Load(File.ReadAllBytes(path)) : null; }
        catch { return null; }
    }

    /// <summary>
    /// The layers of a map file, read from &lt;map&gt;.layers next to it; null when there is none, it does not load, or it
    /// was made from another file (its map hash differs), so the caller falls back to v1 as before.
    /// </summary>
    public static TerrainLayers? LoadFor(string mapPath)
    {
        var layers = TryLoadFile(FileFor(mapPath));
        if (layers == null) return null;
        try { return layers.MapSha256.SequenceEqual(SHA256.HashData(File.ReadAllBytes(mapPath))) ? layers : null; }
        catch { return null; }
    }

    /// <summary>The layers file of a map: the map's name with ".layers" in place of ".scx".</summary>
    public static string FileFor(string mapFile) => Path.ChangeExtension(mapFile, FileExtension);

    private static byte[] Filter(byte[] data, int cellBytes, int rowCells, int filter)
    {
        var o = new byte[data.Length];
        int n = data.Length / cellBytes;
        for (int i = 0; i < n; i++)
        {
            bool first = i % rowCells == 0;
            if (cellBytes == 1) o[i] = (byte)(data[i] - (first ? 0 : data[i - 1]));
            else
            {
                int v = data[i * 2] | data[i * 2 + 1] << 8, left = first ? 0 : data[i * 2 - 2] | data[i * 2 - 1] << 8;
                int d = (v - left) & 0xFFFF;
                if (filter == 2) { o[i] = (byte)d; o[n + i] = (byte)(d >> 8); }
                else { o[i * 2] = (byte)d; o[i * 2 + 1] = (byte)(d >> 8); }
            }
        }
        return o;
    }

    private static byte[] Unfilter(byte[] f, int cellBytes, int rowCells, int filter)
    {
        var o = new byte[f.Length];
        int n = f.Length / cellBytes;
        for (int i = 0; i < n; i++)
        {
            bool first = i % rowCells == 0;
            if (cellBytes == 1) o[i] = (byte)(f[i] + (first ? 0 : o[i - 1]));
            else
            {
                int d = filter == 2 ? f[i] | f[n + i] << 8 : f[i * 2] | f[i * 2 + 1] << 8;
                int left = first ? 0 : o[i * 2 - 2] | o[i * 2 - 1] << 8;
                int v = (left + d) & 0xFFFF;
                o[i * 2] = (byte)v; o[i * 2 + 1] = (byte)(v >> 8);
            }
        }
        return o;
    }

    private static byte[] Deflate(byte[] data)
    {
        using var ms = new MemoryStream();
        using (var z = new DeflateStream(ms, CompressionLevel.SmallestSize, leaveOpen: true)) z.Write(data);
        return ms.ToArray();
    }

    private static byte[] Inflate(byte[] data, int raw)
    {
        using var z = new DeflateStream(new MemoryStream(data), CompressionMode.Decompress);
        var buf = new byte[raw];
        int got = 0;
        while (got < raw)
        {
            int n = z.Read(buf, got, raw - got);
            if (n == 0) throw new InvalidDataException("Layer data ends early");
            got += n;
        }
        return buf;
    }

    // ------------------------------------------------------------------ computing

    /// <summary>Mini-tile flags in vf4 (16 a mega-tile).</summary>
    private const ushort VfWalk = 0x0001, VfMid = 0x0002, VfHigh = 0x0004, VfRamp = 0x0010;
    /// <summary>cv5 tile group flag: no buildings.</summary>
    private const ushort Cv5NoBuild = 0x0080;

    /// <summary>Chokes are at most this many mini-tiles from their middle to a wall (about 7 tiles wide).</summary>
    public const int ChokeMaxClearance = 14;
    /// <summary>Gaps narrower than this (about 5 mini-tiles, 40px) are not chokes: small units only.</summary>
    public const int ChokeMinClearance = 3;
    /// <summary>Plateaus smaller than this many mini-tiles (4 tiles) are left out.</summary>
    public const int PlateauMinMiniTiles = 64;
    /// <summary>Ground pieces smaller than this many mini-tiles (one tile) get no region.</summary>
    public const int RegionMinMiniTiles = 16;
    /// <summary>clearance stops counting here (mini-tiles).</summary>
    public const int MaxClearance = 63;

    public static TerrainLayers? Compute(string mapPath, string? tilesetDir)
    {
        byte[] file = File.ReadAllBytes(mapPath);
        var doc = ChkDocument.Parse(MpqArchive.Open(mapPath).ReadFile(@"staredit\scenario.chk"));
        return Compute(doc, SHA256.HashData(file), tilesetDir);
    }

    /// <summary>The layers of a map, or null when the tileset files are not in <paramref name="tilesetDir"/>.</summary>
    public static TerrainLayers? Compute(ChkDocument doc, byte[] mapSha256, string? tilesetDir)
    {
        if (tilesetDir == null) return null;
        byte[]? dim = doc.GetSectionData("DIM ");
        byte[]? era = doc.GetSectionData("ERA ");
        if (dim == null || dim.Length < 4) return null;
        int w = BitConverter.ToUInt16(dim, 0), h = BitConverter.ToUInt16(dim, 2);
        if (w == 0 || h == 0 || w > 256 || h > 256) return null;
        int eraId = era != null && era.Length >= 2 ? BitConverter.ToUInt16(era, 0) & 7 : 0;
        string? cv5Path = Path.Combine(tilesetDir, PlacementGrid.TilesetStems[eraId] + ".cv5");
        string? vf4Path = Path.ChangeExtension(cv5Path, ".vf4");
        if (!File.Exists(cv5Path) || !File.Exists(vf4Path)) return null;
        byte[] cv5 = File.ReadAllBytes(cv5Path), vf4 = File.ReadAllBytes(vf4Path);

        var g = new Grids(w, h);
        byte[] mtxm = PlacementGrid.TerrainTiles(doc, w * h);
        for (int ty = 0; ty < h; ty++)
            for (int tx = 0; tx < w; tx++)
            {
                int i = ty * w + tx;
                ushort id = BitConverter.ToUInt16(mtxm, i * 2);
                int group = id >> 4, index = id & 15, off = group * 52;
                if (off + 52 > cv5.Length) continue;                 // unknown tile: blocked, height 0
                g.Terrain[i] = BitConverter.ToUInt16(cv5, off);
                ushort flags = BitConverter.ToUInt16(cv5, off + 2);
                ushort mega = BitConverter.ToUInt16(cv5, off + 20 + index * 2);
                if ((mega + 1) * 32 > vf4.Length) continue;
                bool allWalk = true;
                for (int m = 0; m < 16; m++)
                {
                    ushort f = BitConverter.ToUInt16(vf4, mega * 32 + m * 2);
                    int mi = (ty * 4 + m / 4) * g.MW + tx * 4 + m % 4;
                    g.Walk[mi] = (byte)(f & VfWalk);
                    g.HeightMap[mi] = (byte)((f & VfHigh) != 0 ? 2 : (f & VfMid) != 0 ? 1 : 0);
                    g.Ramp[mi] = (byte)((f & VfRamp) != 0 ? 1 : 0);
                    if ((f & VfWalk) == 0) allWalk = false;
                }
                g.Build[i] = (byte)(allWalk && (flags & Cv5NoBuild) == 0 ? 1 : 0);
            }

        // Doodads (DD2) and sprites (THG2) block the tile under them, as in v1.
        void BlockTileAt(int px, int py)
        {
            int tx = px >> 5, ty = py >> 5;
            if (tx < 0 || ty < 0 || tx >= w || ty >= h) return;
            g.Build[ty * w + tx] = 0;
            for (int m = 0; m < 16; m++) g.Walk[(ty * 4 + m / 4) * g.MW + tx * 4 + m % 4] = 0;
        }
        byte[] dd2 = doc.GetSectionData("DD2 ") ?? Array.Empty<byte>();
        for (int o = 0; o + 8 <= dd2.Length; o += 8) BlockTileAt(BitConverter.ToUInt16(dd2, o + 2), BitConverter.ToUInt16(dd2, o + 4));
        byte[] thg2 = doc.GetSectionData("THG2") ?? Array.Empty<byte>();
        for (int o = 0; o + 10 <= thg2.Length; o += 10) BlockTileAt(BitConverter.ToUInt16(thg2, o + 2), BitConverter.ToUInt16(thg2, o + 4));

        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT") ?? Array.Empty<byte>());
        var starts = MissionSpecBuilder.PlayableStarts(units);
        var analysis = new Analysis(g, units, starts);
        analysis.Run();

        var layers = new TerrainLayers(w, h, mapSha256);
        layers.PutBytes("walk8", 4, g.Walk);
        layers.PutBytes("height", 4, g.HeightMap);
        layers.PutBytes("ramp", 4, g.Ramp);
        layers.PutBytes("build", 1, g.Build);
        layers.PutUShorts("terrain", 1, g.Terrain);
        layers.PutUShorts("region", 1, analysis.RegionTiles);
        layers.PutBytes("reserve", 1, analysis.Reserve);
        layers.PutUShorts("plateau", 1, analysis.PlateauTiles);
        for (int k = 0; k < analysis.StartDist.Count; k++) layers.PutUShorts($"startDist.{k}", 1, analysis.StartDist[k]);
        layers.PutJson("chokes", analysis.Chokes);
        layers.PutJson("plateaus", analysis.Plateaus);

        int partial = 0, mixed = 0;
        for (int ty = 0; ty < h; ty++)
            for (int tx = 0; tx < w; tx++)
            {
                int walk = 0, hMask = 0;
                for (int m = 0; m < 16; m++)
                {
                    int mi = (ty * 4 + m / 4) * g.MW + tx * 4 + m % 4;
                    hMask |= 1 << g.HeightMap[mi];
                    if (g.Walk[mi] == 0) continue;
                    walk++;
                }
                if (walk is > 0 and < 16) partial++;
                if (hMask != 0 && (hMask & (hMask - 1)) != 0) mixed++;
            }
        layers.PutJson("info", new Info
        {
            Tileset = BaseMapCatalog.TilesetName((ushort)eraId),
            WalkPct = Math.Round(100.0 * g.Walk.Count(b => b != 0) / g.Walk.Length, 2),
            BuildPct = Math.Round(100.0 * g.Build.Count(b => b != 0) / g.Build.Length, 2),
            PartialTiles = partial,
            MixedTiles = mixed,
            Regions = analysis.RegionCount,
            Starts = analysis.StartInfos
        });
        return layers;
    }

    private sealed class Grids
    {
        public readonly int W, H, MW, MH;
        public readonly byte[] Walk, HeightMap, Ramp, Build;
        public readonly ushort[] Terrain;

        public Grids(int w, int h)
        {
            W = w; H = h; MW = w * 4; MH = h * 4;
            Walk = new byte[MW * MH];
            HeightMap = new byte[MW * MH];
            Ramp = new byte[MW * MH];
            Build = new byte[w * h];
            Terrain = new ushort[w * h];
        }
    }

    /// <summary>
    /// The worked-out layers. All of them use "ground": walk8 with the tiles under mineral fields and geysers
    /// taken out (reserve bit 1; they stand in the way of units until mined out). Algorithms:
    /// - clearance (not stored; <see cref="Clearance"/> rebuilds it): chessboard distance (mini-tiles) from each ground mini-tile to the nearest non-ground one
    ///   or the map edge, capped at 63 (504px; wider ground is all the same for placing).
    /// - region: 4-connected pieces of ground mini-tiles, numbered from 1 by size (largest first); pieces under
    ///   <see cref="RegionMinMiniTiles"/> get 0. A tile takes the region most of its ground mini-tiles have.
    /// - startDist.k: shortest ground path from start k (8 directions, a diagonal step only past two open
    ///   sides, 8px straight / 11px diagonal) to each mini-tile; a tile keeps its nearest mini-tile, in units of 8px (rounded).
    ///   65535 = not reachable on the ground.
    /// - reserve: bit 1 tile under a mineral field or geyser, bit 2 on the straight line from a resource to
    ///   the base spot that mines it (start locations and expansion spots within 12 tiles), bit 4 within 3
    ///   tiles of a resource (no town hall there).
    /// - chokes: ridge mini-tiles of the clearance (no smaller value on both sides along some line) with
    ///   clearance c in <see cref="ChokeMinClearance"/>..<see cref="ChokeMaxClearance"/> and no smaller ridge value within c, where blocking a
    ///   square of radius c+1 around them splits the nearby ground (window radius 3c+10) into two or more
    ///   pieces of a tenth of the window or more, out of one piece before the square was put there, that each reach the window's edge (a nook in a cliff does not) and are wider than the choke somewhere
    ///   (a thin strip along a cliff is not a side). Candidates closer than 2c+4 to a narrower one are merged into it.
    ///   Width = the shortest walkable run through the middle (across, down, two diagonals); a candidate wider than
    ///   3c x 8 + 16 px that way is open all round (just outside a passage's mouth) and dropped.
    /// - ramp chokes: a ramp too wide for the split test is still a choke when it joins plateaus of different
    ///   heights (<see cref="AddRampLinks"/>).
    /// - plateaus: 4-connected ground mini-tiles of one height, leaving out ramps and the choke squares,
    ///   of <see cref="PlateauMinMiniTiles"/> or more. A tile takes the plateau most of its mini-tiles have.
    /// </summary>
    private sealed class Analysis
    {
        private readonly Grids _g;
        private readonly List<ChkUnit> _units;
        private readonly List<ChkUnit> _starts;
        private readonly byte[] _ground;
        public byte[] Clearance = Array.Empty<byte>();
        public ushort[] RegionMini = Array.Empty<ushort>();
        public ushort[] RegionTiles = Array.Empty<ushort>();
        public int RegionCount;
        public byte[] Reserve = Array.Empty<byte>();
        public readonly List<ushort[]> StartDist = new();
        public List<Choke> Chokes = new();
        public List<Plateau> Plateaus = new();
        public ushort[] PlateauTiles = Array.Empty<ushort>();
        public List<StartInfo> StartInfos = new();
        private int[] _plateauMini = Array.Empty<int>();
        private readonly List<(int X, int Y, int R)> _chokeBoxes = new();

        private const ushort UnitMineral1 = 176, UnitMineral2 = 177, UnitMineral3 = 178, UnitGeyser = 188;
        private static bool IsMineral(ChkUnit u) => u.UnitId is UnitMineral1 or UnitMineral2 or UnitMineral3;

        public Analysis(Grids g, List<ChkUnit> units, List<ChkUnit> starts)
        {
            _g = g;
            _units = units;
            _starts = starts;
            _ground = (byte[])g.Walk.Clone();   // resources are taken out in Run, from the reserve layer
        }

        /// <summary>Pixel rectangle a resource covers: mineral fields 64x32, geysers 128x64, centred on the unit.</summary>
        private static (int X0, int Y0, int X1, int Y1) Footprint(ChkUnit u) => IsMineral(u)
            ? (u.X - 32, u.Y - 16, u.X + 32, u.Y + 16)
            : (u.X - 64, u.Y - 32, u.X + 64, u.Y + 32);

        public void Run()
        {
            ComputeReserve();
            // Ground: walk8 without the tiles under resources (bit 1 of reserve), so a reader can rebuild it, and
            // clearance from it, out of the two stored layers (TerrainLayers.Ground / Clearance).
            TerrainLayers.TakeOutResources(_ground, Reserve, _g.W, _g.H);
            Clearance = TerrainLayers.ClearanceOf(_ground, _g.MW, _g.MH);
            ComputeRegions();
            ComputeStartDist();
            ComputeMinedRegions();
            ComputeChokes();
            ComputePlateaus();
            LinkChokesAndPlateaus();
            AddRampLinks();
        }

        private void ComputeRegions()
        {
            int mw = _g.MW, mh = _g.MH;
            var label = new int[mw * mh];
            var sizes = new List<int> { 0 };
            var stack = new Stack<int>();
            for (int s = 0; s < label.Length; s++)
            {
                if (_ground[s] == 0 || label[s] != 0) continue;
                int id = sizes.Count, size = 0;
                label[s] = id;
                stack.Push(s);
                while (stack.Count > 0)
                {
                    int i = stack.Pop();
                    size++;
                    int x = i % mw, y = i / mw;
                    if (x > 0 && _ground[i - 1] != 0 && label[i - 1] == 0) { label[i - 1] = id; stack.Push(i - 1); }
                    if (x < mw - 1 && _ground[i + 1] != 0 && label[i + 1] == 0) { label[i + 1] = id; stack.Push(i + 1); }
                    if (y > 0 && _ground[i - mw] != 0 && label[i - mw] == 0) { label[i - mw] = id; stack.Push(i - mw); }
                    if (y < mh - 1 && _ground[i + mw] != 0 && label[i + mw] == 0) { label[i + mw] = id; stack.Push(i + mw); }
                }
                sizes.Add(size);
            }
            // Renumber by size, largest first; specks get 0.
            var order = Enumerable.Range(1, sizes.Count - 1).Where(i => sizes[i] >= RegionMinMiniTiles)
                .OrderByDescending(i => sizes[i]).ThenBy(i => i).ToList();
            var remap = new int[sizes.Count];
            for (int k = 0; k < order.Count && k < 65535; k++) remap[order[k]] = k + 1;
            RegionCount = Math.Min(order.Count, 65535);
            RegionMini = label.Select(l => (ushort)remap[l]).ToArray();
            RegionTiles = TileMajority(RegionMini);
        }

        /// <summary>Per tile, the most common non-zero value of its 16 mini-tiles (0 when none).</summary>
        private ushort[] TileMajority(ushort[] mini)
        {
            var tiles = new ushort[_g.W * _g.H];
            Span<ushort> vals = stackalloc ushort[16];
            for (int ty = 0; ty < _g.H; ty++)
                for (int tx = 0; tx < _g.W; tx++)
                {
                    int n = 0;
                    for (int m = 0; m < 16; m++)
                    {
                        ushort v = mini[(ty * 4 + m / 4) * _g.MW + tx * 4 + m % 4];
                        if (v != 0) vals[n++] = v;
                    }
                    if (n == 0) continue;
                    ushort best = 0;
                    int bestCount = 0;
                    for (int a = 0; a < n; a++)
                    {
                        int c = 0;
                        for (int b = 0; b < n; b++) if (vals[b] == vals[a]) c++;
                        if (c > bestCount || (c == bestCount && vals[a] < best)) { best = vals[a]; bestCount = c; }
                    }
                    tiles[ty * _g.W + tx] = best;
                }
            return tiles;
        }

        private void ComputeReserve()
        {
            int w = _g.W, h = _g.H;
            Reserve = new byte[w * h];
            var resources = _units.Where(u => (IsMineral(u) && u.ResourceAmount > 64) || u.UnitId == UnitGeyser).ToList();
            var bases = _starts.Select(s => ((int)s.X, (int)s.Y))
                .Concat(MissionSpecBuilder.ExpansionSpots(_units, w * 32, h * 32)).ToList();
            void Mark(int tx, int ty, byte bit) { if (tx >= 0 && ty >= 0 && tx < w && ty < h) Reserve[ty * w + tx] |= bit; }
            foreach (var u in resources)
            {
                var (x0, y0, x1, y1) = Footprint(u);
                for (int ty = y0 >> 5; ty <= (y1 - 1) >> 5; ty++)
                    for (int tx = x0 >> 5; tx <= (x1 - 1) >> 5; tx++) Mark(tx, ty, 1);
                for (int ty = (y0 >> 5) - 3; ty <= ((y1 - 1) >> 5) + 3; ty++)
                    for (int tx = (x0 >> 5) - 3; tx <= ((x1 - 1) >> 5) + 3; tx++) Mark(tx, ty, 4);
                // The base that mines it: nearest base spot within 12 tiles.
                var near = bases.Select(b => (B: b, D: Math.Sqrt(Math.Pow(b.Item1 - u.X, 2) + Math.Pow(b.Item2 - u.Y, 2))))
                    .Where(t => t.D <= 12 * 32).OrderBy(t => t.D).FirstOrDefault();
                if (near.D == 0 && near.B == default) continue;
                // Town hall 128x96 around the spot; the path runs from the resource to its edge.
                int hx0 = (near.B.Item1 - 64) >> 5, hy0 = (near.B.Item2 - 48) >> 5, hx1 = (near.B.Item1 + 63) >> 5, hy1 = (near.B.Item2 + 47) >> 5;
                int steps = (int)Math.Ceiling(near.D / 8);
                for (int s = 0; s <= steps; s++)
                {
                    double t = steps == 0 ? 0 : (double)s / steps;
                    int tx = (int)(u.X + (near.B.Item1 - u.X) * t) >> 5, ty = (int)(u.Y + (near.B.Item2 - u.Y) * t) >> 5;
                    if (tx >= hx0 && tx <= hx1 && ty >= hy0 && ty <= hy1) break;
                    Mark(tx, ty, 2);
                }
            }
        }

        private int NearestGround(int px, int py)
        {
            int mx = Math.Clamp(px >> 3, 0, _g.MW - 1), my = Math.Clamp(py >> 3, 0, _g.MH - 1);
            for (int r = 0; r <= 16; r++)
                for (int dy = -r; dy <= r; dy++)
                    for (int dx = -r; dx <= r; dx++)
                    {
                        if (Math.Max(Math.Abs(dx), Math.Abs(dy)) != r) continue;
                        int x = mx + dx, y = my + dy;
                        if (x < 0 || y < 0 || x >= _g.MW || y >= _g.MH) continue;
                        if (_ground[y * _g.MW + x] != 0) return y * _g.MW + x;
                    }
            return -1;
        }

        /// <summary>
        /// Each start's piece of walk8 with the geysers taken out but not the mineral fields (T091): a mineral wall
        /// keeps a start apart in the regions, but workers mine it out, so the starts are still joined.
        /// </summary>
        private void ComputeMinedRegions()
        {
            int mw = _g.MW, mh = _g.MH;
            var walk = (byte[])_g.Walk.Clone();
            foreach (var u in _units.Where(u => u.UnitId == UnitGeyser))
            {
                var (x0, y0, x1, y1) = Footprint(u);
                for (int y = Math.Max(0, y0 >> 3); y < Math.Min(mh, (y1 + 7) >> 3); y++)
                    for (int x = Math.Max(0, x0 >> 3); x < Math.Min(mw, (x1 + 7) >> 3); x++) walk[y * mw + x] = 0;
            }
            var label = new int[mw * mh];
            var stack = new Stack<int>();
            int id = 0;
            foreach (var info in StartInfos)
            {
                int src = -1;
                for (int r = 0; r <= 16 && src < 0; r++)
                    for (int dy = -r; dy <= r && src < 0; dy++)
                        for (int dx = -r; dx <= r && src < 0; dx++)
                        {
                            int x = (info.XPx >> 3) + dx, y = (info.YPx >> 3) + dy;
                            if (x >= 0 && y >= 0 && x < mw && y < mh && walk[y * mw + x] != 0) src = y * mw + x;
                        }
                if (src < 0) continue;
                if (label[src] == 0)
                {
                    label[src] = ++id;
                    stack.Push(src);
                    while (stack.Count > 0)
                    {
                        int i = stack.Pop(), x = i % mw, y = i / mw;
                        if (x > 0 && walk[i - 1] != 0 && label[i - 1] == 0) { label[i - 1] = id; stack.Push(i - 1); }
                        if (x < mw - 1 && walk[i + 1] != 0 && label[i + 1] == 0) { label[i + 1] = id; stack.Push(i + 1); }
                        if (y > 0 && walk[i - mw] != 0 && label[i - mw] == 0) { label[i - mw] = id; stack.Push(i - mw); }
                        if (y < mh - 1 && walk[i + mw] != 0 && label[i + mw] == 0) { label[i + mw] = id; stack.Push(i + mw); }
                    }
                }
                info.MinedRegion = label[src];
            }
        }

        private void ComputeStartDist()
        {
            int mw = _g.MW, mh = _g.MH;
            foreach (var s in _starts)
            {
                var info = new StartInfo { Slot = s.Owner, XPx = s.X, YPx = s.Y };
                StartInfos.Add(info);
                var dist = new int[mw * mh];
                Array.Fill(dist, int.MaxValue);
                int src = NearestGround(s.X, s.Y);
                if (src >= 0)
                {
                    info.Region = RegionMini[src];
                    var pq = new PriorityQueue<int, int>();
                    dist[src] = 0;
                    pq.Enqueue(src, 0);
                    while (pq.TryDequeue(out int i, out int d))
                    {
                        if (d != dist[i]) continue;
                        int x = i % mw, y = i / mw;
                        for (int dy = -1; dy <= 1; dy++)
                            for (int dx = -1; dx <= 1; dx++)
                            {
                                if (dx == 0 && dy == 0) continue;
                                int nx = x + dx, ny = y + dy;
                                if (nx < 0 || ny < 0 || nx >= mw || ny >= mh) continue;
                                int j = ny * mw + nx;
                                if (_ground[j] == 0) continue;
                                if (dx != 0 && dy != 0 && (_ground[y * mw + nx] == 0 || _ground[ny * mw + x] == 0)) continue;
                                int nd = d + (dx != 0 && dy != 0 ? 11 : 8);
                                if (nd < dist[j]) { dist[j] = nd; pq.Enqueue(j, nd); }
                            }
                    }
                }
                var tiles = new ushort[_g.W * _g.H];
                for (int ty = 0; ty < _g.H; ty++)
                    for (int tx = 0; tx < _g.W; tx++)
                    {
                        int best = int.MaxValue;
                        for (int m = 0; m < 16; m++) best = Math.Min(best, dist[(ty * 4 + m / 4) * mw + tx * 4 + m % 4]);
                        tiles[ty * _g.W + tx] = best == int.MaxValue ? ushort.MaxValue : (ushort)Math.Min(65534, (best + 4) / 8);
                    }
                StartDist.Add(tiles);
            }
        }

        private int Clr(int x, int y) => x < 0 || y < 0 || x >= _g.MW || y >= _g.MH ? 0 : Clearance[y * _g.MW + x];

        private static readonly (int X, int Y)[] Axes = { (1, 0), (0, 1), (1, 1), (1, -1) };

        private bool IsRidge(int x, int y)
        {
            int c = Clr(x, y);
            foreach (var (ax, ay) in Axes)
            {
                int a = Clr(x - ax, y - ay), b = Clr(x + ax, y + ay);
                if (a <= c && b <= c && (a < c || b < c)) return true;
            }
            return false;
        }

        private void ComputeChokes()
        {
            int mw = _g.MW, mh = _g.MH;
            var ridge = new bool[mw * mh];
            for (int y = 0; y < mh; y++)
                for (int x = 0; x < mw; x++)
                {
                    int c = Clearance[y * mw + x];
                    if (c >= ChokeMinClearance && c <= ChokeMaxClearance && IsRidge(x, y)) ridge[y * mw + x] = true;
                }

            var found = new List<(int X, int Y, int C)>();
            for (int y = 0; y < mh; y++)
                for (int x = 0; x < mw; x++)
                {
                    if (!ridge[y * mw + x]) continue;
                    int c = Clearance[y * mw + x];
                    // Narrowest ridge point around: no smaller ridge value within c.
                    bool lowest = true;
                    for (int dy = -c; dy <= c && lowest; dy++)
                        for (int dx = -c; dx <= c; dx++)
                        {
                            int nx = x + dx, ny = y + dy;
                            if (nx < 0 || ny < 0 || nx >= mw || ny >= mh) continue;
                            if (ridge[ny * mw + nx] && Clearance[ny * mw + nx] < c) { lowest = false; break; }
                        }
                    if (!lowest) continue;

                    if (SplitsGround(x, y, c)) found.Add((x, y, c));
                }

            // Merge: keep the narrowest of candidates close together.
            var kept = new List<(int X, int Y, int C)>();
            foreach (var f in found.OrderBy(f => f.C).ThenBy(f => f.Y).ThenBy(f => f.X))
                if (!kept.Any(k => Math.Max(Math.Abs(k.X - f.X), Math.Abs(k.Y - f.Y)) <= 2 * Math.Max(k.C, f.C) + 4)) kept.Add(f);

            int id = 0;
            foreach (var k in kept.OrderBy(k => k.Y).ThenBy(k => k.X))
            {
                int width = int.MaxValue;
                foreach (var (ax, ay) in Axes)
                {
                    int run = 1;
                    for (int s = 1; Clr(k.X + ax * s, k.Y + ay * s) > 0; s++) run++;
                    for (int s = 1; Clr(k.X - ax * s, k.Y - ay * s) > 0; s++) run++;
                    width = Math.Min(width, ax != 0 && ay != 0 ? (int)Math.Round(run * 8 * 1.41421) : run * 8);
                }
                // Open in every direction through the middle (a point just outside a passage's mouth): not a choke.
                if (width > 3 * k.C * 8 + 16) continue;
                bool ramp = false;
                for (int dy = -k.C - 2; dy <= k.C + 2 && !ramp; dy++)
                    for (int dx = -k.C - 2; dx <= k.C + 2; dx++)
                    {
                        int nx = k.X + dx, ny = k.Y + dy;
                        if (nx >= 0 && ny >= 0 && nx < mw && ny < mh && _g.Ramp[ny * mw + nx] != 0 && _ground[ny * mw + nx] != 0) { ramp = true; break; }
                    }
                Chokes.Add(new Choke
                {
                    Id = ++id,
                    XPx = k.X * 8 + 4,
                    YPx = k.Y * 8 + 4,
                    WidthPx = width,
                    Ramp = ramp,
                    Region = RegionMini[k.Y * mw + k.X]
                });
                _chokeBoxes.Add((k.X, k.Y, k.C + 1));
            }
        }

        private int[] _seen = Array.Empty<int>(), _baseSeen = Array.Empty<int>(), _baseLabel = Array.Empty<int>();
        private int _stamp;
        private readonly Stack<int> _stack = new();

        /// <summary>
        /// Split test of a choke candidate at mini-tile (x, y) with clearance c: in the window of radius 3c+10, label
        /// the ground pieces first as they are, then with the square of radius c+1 around the candidate blocked.
        /// A choke when one piece of the first labelling falls into two or more big pieces (a tenth of the window
        /// or more, reaching the window's edge, wider than c somewhere). A cliff that crosses the window splits it
        /// without the square, so it does not count.
        /// </summary>
        private bool SplitsGround(int x, int y, int c)
        {
            int mw = _g.MW, mh = _g.MH;
            if (_seen.Length != mw * mh) { _seen = new int[mw * mh]; _baseSeen = new int[mw * mh]; _baseLabel = new int[mw * mh]; }
            int block = c + 1, win = 3 * c + 10, minPiece = Math.Max(3 * c, (2 * win + 1) * (2 * win + 1) / 10);
            int x0 = Math.Max(0, x - win), x1 = Math.Min(mw - 1, x + win), y0 = Math.Max(0, y - win), y1 = Math.Min(mh - 1, y + win);
            _stamp++;
            int label = 0;
            for (int wy = y0; wy <= y1; wy++)
                for (int wx = x0; wx <= x1; wx++)
                {
                    int sIdx = wy * mw + wx;
                    if (_ground[sIdx] == 0 || _baseSeen[sIdx] == _stamp) continue;
                    label++;
                    Flood(sIdx, x0, x1, y0, y1, -1, x, y, c, _baseSeen, label, out _, out _, out _);
                }
            var bigPieces = new Dictionary<int, int>();
            for (int wy = y0; wy <= y1; wy++)
                for (int wx = x0; wx <= x1; wx++)
                {
                    int sIdx = wy * mw + wx;
                    if (_ground[sIdx] == 0 || _seen[sIdx] == _stamp) continue;
                    if (Math.Abs(wx - x) <= block && Math.Abs(wy - y) <= block) continue;
                    Flood(sIdx, x0, x1, y0, y1, block, x, y, c, _seen, 0, out int size, out bool edge, out bool wider);
                    if (size < minPiece || !edge || !wider) continue;
                    int b = _baseLabel[sIdx];
                    int n = bigPieces.GetValueOrDefault(b) + 1;
                    if (n >= 2) return true;
                    bigPieces[b] = n;
                }
            return false;
        }

        /// <summary>4-connected flood of ground in the window, outside the square of radius <paramref name="block"/> (none when -1).</summary>
        private void Flood(int seed, int x0, int x1, int y0, int y1, int block, int x, int y, int c, int[] seen, int label,
            out int size, out bool reachesEdge, out bool wider)
        {
            int mw = _g.MW, win = 3 * c + 10;
            size = 0; reachesEdge = false; wider = false;
            seen[seed] = _stamp;
            _stack.Push(seed);
            while (_stack.Count > 0)
            {
                int i = _stack.Pop();
                size++;
                if (label != 0) _baseLabel[i] = label;
                int ix = i % mw, iy = i / mw;
                if (Math.Abs(ix - x) == win || Math.Abs(iy - y) == win) reachesEdge = true;
                if (Clearance[i] > c) wider = true;
                for (int k = 0; k < 4; k++)
                {
                    int nx = ix + (k == 0 ? -1 : k == 1 ? 1 : 0), ny = iy + (k == 2 ? -1 : k == 3 ? 1 : 0);
                    if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
                    if (block >= 0 && Math.Abs(nx - x) <= block && Math.Abs(ny - y) <= block) continue;
                    int j = ny * mw + nx;
                    if (_ground[j] == 0 || seen[j] == _stamp) continue;
                    seen[j] = _stamp;
                    _stack.Push(j);
                }
            }
        }

        private void ComputePlateaus()
        {
            int mw = _g.MW, mh = _g.MH;
            var open = new bool[mw * mh];
            for (int i = 0; i < open.Length; i++) open[i] = _ground[i] != 0 && _g.Ramp[i] == 0;
            foreach (var (cx, cy, r) in _chokeBoxes)
                for (int y = Math.Max(0, cy - r); y <= Math.Min(mh - 1, cy + r); y++)
                    for (int x = Math.Max(0, cx - r); x <= Math.Min(mw - 1, cx + r); x++) open[y * mw + x] = false;

            _plateauMini = new int[mw * mh];
            var comps = new List<(int Size, int Height, long SumX, long SumY, int First)>();
            var label = new int[mw * mh];
            var stack = new Stack<int>();
            for (int s = 0; s < open.Length; s++)
            {
                if (!open[s] || label[s] != 0) continue;
                int id = comps.Count + 1, height = _g.HeightMap[s], size = 0;
                long sx = 0, sy = 0;
                label[s] = id;
                stack.Push(s);
                while (stack.Count > 0)
                {
                    int i = stack.Pop();
                    size++;
                    int x = i % mw, y = i / mw;
                    sx += x; sy += y;
                    void Try(int j) { if (open[j] && label[j] == 0 && _g.HeightMap[j] == height) { label[j] = id; stack.Push(j); } }
                    if (x > 0) Try(i - 1);
                    if (x < mw - 1) Try(i + 1);
                    if (y > 0) Try(i - mw);
                    if (y < mh - 1) Try(i + mw);
                }
                comps.Add((size, height, sx, sy, s));
            }
            var remap = new int[comps.Count + 1];
            int next = 0;
            // Number plateaus top to bottom, left to right by their first mini-tile.
            foreach (int c in Enumerable.Range(0, comps.Count).Where(c => comps[c].Size >= PlateauMinMiniTiles).OrderBy(c => comps[c].First))
            {
                remap[c + 1] = ++next;
                var comp = comps[c];
                Plateaus.Add(new Plateau
                {
                    Id = next,
                    Height = comp.Height,
                    CenterXPx = (int)(comp.SumX / comp.Size) * 8 + 4,
                    CenterYPx = (int)(comp.SumY / comp.Size) * 8 + 4,
                    Region = RegionMini[comp.First]
                });
            }
            for (int i = 0; i < label.Length; i++) _plateauMini[i] = remap[label[i]];
            PlateauTiles = TileMajority(_plateauMini.Select(v => (ushort)Math.Min(65535, v)).ToArray());
            for (int t = 0; t < PlateauTiles.Length; t++)
            {
                int p = PlateauTiles[t];
                if (p == 0) continue;
                Plateaus[p - 1].Tiles++;
                if (_g.Build[t] != 0) Plateaus[p - 1].BuildableTiles++;
            }
        }

        /// <summary>The plateau nearest a pixel point within <paramref name="reach"/> mini-tiles (0 when none).</summary>
        private int PlateauNear(int px, int py, int reach)
        {
            int mx = px >> 3, my = py >> 3;
            for (int r = 0; r <= reach; r++)
                for (int dy = -r; dy <= r; dy++)
                    for (int dx = -r; dx <= r; dx++)
                    {
                        if (Math.Max(Math.Abs(dx), Math.Abs(dy)) != r) continue;
                        int x = mx + dx, y = my + dy;
                        if (x < 0 || y < 0 || x >= _g.MW || y >= _g.MH) continue;
                        int p = _plateauMini[y * _g.MW + x];
                        if (p != 0) return p;
                    }
            return 0;
        }

        /// <summary>
        /// Ramps wider than a choke (T057): a piece of ramp mini-tiles (8 directions, 24 or more, 64px or longer) whose ground
        /// neighbours (within 2, not ramp) belong to two or more plateaus of different heights, and that no choke
        /// already covers, is listed as a choke with "ramp": its middle, its longer side as the width, its plateaus.
        /// A ramp mark along a cliff edge touches ground on one side only and is not one.
        /// </summary>
        private void AddRampLinks()
        {
            int mw = _g.MW, mh = _g.MH;
            var seen = new bool[mw * mh];
            var stack = new Stack<int>();
            int nextId = Chokes.Count;
            for (int s = 0; s < seen.Length; s++)
            {
                if (seen[s] || _g.Ramp[s] == 0 || _ground[s] == 0) continue;
                var cells = new List<int>();
                seen[s] = true;
                stack.Push(s);
                while (stack.Count > 0)
                {
                    int i = stack.Pop();
                    cells.Add(i);
                    int x = i % mw, y = i / mw;
                    for (int dy = -1; dy <= 1; dy++)
                        for (int dx = -1; dx <= 1; dx++)
                        {
                            int nx = x + dx, ny = y + dy;
                            if (nx < 0 || ny < 0 || nx >= mw || ny >= mh) continue;
                            int j = ny * mw + nx;
                            if (seen[j] || _g.Ramp[j] == 0 || _ground[j] == 0) continue;
                            seen[j] = true;
                            stack.Push(j);
                        }
                }
                if (cells.Count < 24) continue;
                int x0 = cells.Min(c => c % mw), x1 = cells.Max(c => c % mw), y0 = cells.Min(c => c / mw), y1 = cells.Max(c => c / mw);
                if (Math.Max(x1 - x0, y1 - y0) + 1 < 8) continue;   // under 64px: a mark, not a way up
                // Already a choke here?
                if (Chokes.Any(c => c.XPx / 8 >= x0 - 4 && c.XPx / 8 <= x1 + 4 && c.YPx / 8 >= y0 - 4 && c.YPx / 8 <= y1 + 4)) continue;
                var touch = new Dictionary<int, int>();
                foreach (int i in cells)
                {
                    int x = i % mw, y = i / mw;
                    for (int dy = -2; dy <= 2; dy++)
                        for (int dx = -2; dx <= 2; dx++)
                        {
                            int nx = x + dx, ny = y + dy;
                            if (nx < 0 || ny < 0 || nx >= mw || ny >= mh) continue;
                            int p = _plateauMini[ny * mw + nx];
                            if (p != 0) touch[p] = touch.GetValueOrDefault(p) + 1;
                        }
                }
                var sides = touch.Where(kv => kv.Value >= 3).Select(kv => kv.Key).OrderBy(p => p).ToList();
                if (sides.Select(p => Plateaus[p - 1].Height).Distinct().Count() < 2) continue;
                // The ramp cell nearest the middle of the piece.
                double mx = cells.Average(c => c % mw), my = cells.Average(c => c / mw);
                int mid = cells.OrderBy(c => Math.Pow(c % mw - mx, 2) + Math.Pow(c / mw - my, 2)).First();
                var choke = new Choke
                {
                    Id = ++nextId,
                    XPx = mid % mw * 8 + 4,
                    YPx = mid / mw * 8 + 4,
                    WidthPx = (Math.Max(x1 - x0, y1 - y0) + 1) * 8,
                    Ramp = true,
                    Plateaus = sides,
                    Region = RegionMini[mid]
                };
                Chokes.Add(choke);
                foreach (int p in sides) Plateaus[p - 1].Chokes.Add(choke.Id);
            }
        }

        private void LinkChokesAndPlateaus()
        {
            int mw = _g.MW, mh = _g.MH;
            for (int k = 0; k < Chokes.Count; k++)
            {
                var (cx, cy, r) = _chokeBoxes[k];
                // Plateaus touching the ring just outside the choke square (and ramps next to it).
                var counts = new Dictionary<int, int>();
                for (int ring = r + 1; ring <= r + 6; ring++)
                    for (int dy = -ring; dy <= ring; dy++)
                        for (int dx = -ring; dx <= ring; dx++)
                        {
                            if (Math.Max(Math.Abs(dx), Math.Abs(dy)) != ring) continue;
                            int x = cx + dx, y = cy + dy;
                            if (x < 0 || y < 0 || x >= mw || y >= mh) continue;
                            int p = _plateauMini[y * mw + x];
                            if (p != 0) counts[p] = counts.GetValueOrDefault(p) + 1;
                        }
                var sides = counts.Where(kv => kv.Value >= 3).OrderByDescending(kv => kv.Value).ThenBy(kv => kv.Key).Take(4).Select(kv => kv.Key).OrderBy(p => p).ToList();
                Chokes[k].Plateaus = sides;
                foreach (int p in sides) Plateaus[p - 1].Chokes.Add(Chokes[k].Id);
            }
            foreach (var u in _units)
            {
                bool mineral = IsMineral(u) && u.ResourceAmount > 64, geyser = u.UnitId == UnitGeyser;
                if (!mineral && !geyser) continue;
                int p = PlateauNear(u.X, u.Y, geyser ? 8 : 6);
                if (p == 0) continue;
                if (mineral) Plateaus[p - 1].Minerals++; else Plateaus[p - 1].Geysers++;
            }
            foreach (var s in StartInfos)
            {
                s.Plateau = PlateauNear(s.XPx, s.YPx, 12);
                if (s.Plateau != 0) Plateaus[s.Plateau - 1].Starts.Add(s.Slot);
            }
        }
    }
}
