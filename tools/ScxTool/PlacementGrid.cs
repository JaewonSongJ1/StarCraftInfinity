using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Runtime.InteropServices;

namespace ScxTool;

/// <summary>
/// Where units and buildings may stand on a map, one entry per 32x32 tile (T029).
/// Bit 1: walkable (all 16 mini-tiles walkable). Bit 2: buildable (walkable and the tile group allows buildings).
/// The tile attributes come from the tileset's cv5 and vf4 files, which are Blizzard's and are never in the
/// repository: the import reads them from a local folder (see <see cref="TilesetDir"/>) and stores the grid in
/// the map pool's catalog, so the server, which has no game files, can still use it.
/// Doodads are tiles of the terrain (MTXM), so their shape is already in the grid; the tile under each DD2
/// doodad and THG2 sprite is blocked as well, on top of that.
/// </summary>
public sealed class PlacementGrid
{
    public const byte Walk = 1;
    public const byte Build = 2;
    public const string EncodingPrefix = "v1:";

    public int Width { get; }
    public int Height { get; }
    private readonly byte[] _tiles;

    public PlacementGrid(int width, int height, byte[] tiles)
    {
        if (width <= 0 || height <= 0 || tiles.Length != width * height)
            throw new ArgumentException($"Bad placement grid {width}x{height} ({tiles.Length} tiles)");
        Width = width;
        Height = height;
        _tiles = tiles;
    }

    public byte At(int tx, int ty) => tx < 0 || ty < 0 || tx >= Width || ty >= Height ? (byte)0 : _tiles[ty * Width + tx];

    /// <summary>True when every tile the pixel rectangle touches has the bits <paramref name="need"/>.</summary>
    public bool AreaHas(int left, int top, int right, int bottom, byte need)
    {
        if (right <= left || bottom <= top) return false;
        int tx0 = left >> 5, ty0 = top >> 5, tx1 = (right - 1) >> 5, ty1 = (bottom - 1) >> 5;
        for (int ty = ty0; ty <= ty1; ty++)
            for (int tx = tx0; tx <= tx1; tx++)
                if ((At(tx, ty) & need) != need) return false;
        return true;
    }

    public int Count(byte need) => _tiles.Count(t => (t & need) == need);

    // ---- encoding for catalog.json: "v1:<w>x<h>:" + base64(deflate(2 bits per tile)) ----

    public string Encode()
    {
        var packed = new byte[(_tiles.Length + 3) / 4];
        for (int i = 0; i < _tiles.Length; i++) packed[i >> 2] |= (byte)((_tiles[i] & 3) << ((i & 3) * 2));
        using var ms = new MemoryStream();
        using (var z = new DeflateStream(ms, CompressionLevel.SmallestSize, leaveOpen: true)) z.Write(packed);
        return $"{EncodingPrefix}{Width}x{Height}:{Convert.ToBase64String(ms.ToArray())}";
    }

    public static PlacementGrid? Decode(string? text)
    {
        if (string.IsNullOrEmpty(text) || !text.StartsWith(EncodingPrefix)) return null;
        try
        {
            string[] parts = text.Substring(EncodingPrefix.Length).Split(':', 2);
            string[] dims = parts[0].Split('x');
            int w = int.Parse(dims[0]), h = int.Parse(dims[1]);
            using var z = new DeflateStream(new MemoryStream(Convert.FromBase64String(parts[1])), CompressionMode.Decompress);
            using var outMs = new MemoryStream();
            z.CopyTo(outMs);
            byte[] packed = outMs.ToArray();
            var tiles = new byte[w * h];
            if (packed.Length < (tiles.Length + 3) / 4) return null;
            for (int i = 0; i < tiles.Length; i++) tiles[i] = (byte)((packed[i >> 2] >> ((i & 3) * 2)) & 3);
            return new PlacementGrid(w, h, tiles);
        }
        catch
        {
            return null;
        }
    }

    // ---- computing from a map and the tileset files ----

    public static readonly string[] TilesetStems = { "badlands", "platform", "install", "ashworld", "jungle", "desert", "ice", "twilight" };

    /// <summary>
    /// The folder with &lt;tileset&gt;.cv5 and &lt;tileset&gt;.vf4: SCI_TILESET_DIR, else work/tilesets under the
    /// current folder or one of its parents. Null when there is none (on the server, for example).
    /// </summary>
    public static string? TilesetDir()
    {
        string? env = Environment.GetEnvironmentVariable("SCI_TILESET_DIR");
        // (a folder with no .cv5 file is no tileset folder: callers then fail instead of building nothing)
        if (!string.IsNullOrWhiteSpace(env)) return Directory.Exists(env) && Directory.EnumerateFiles(env, "*.cv5").Any() ? env : null;
        for (var d = new DirectoryInfo(Directory.GetCurrentDirectory()); d != null; d = d.Parent)
        {
            string p = Path.Combine(d.FullName, "work", "tilesets");
            if (File.Exists(Path.Combine(p, "badlands.cv5"))) return p;
        }
        return null;
    }

    private sealed record TileAttrs(byte[] Cv5, byte[] Vf4);
    private static readonly ConcurrentDictionary<string, TileAttrs?> TilesetCache = new(StringComparer.OrdinalIgnoreCase);

    private static TileAttrs? LoadTileset(string dir, string stem) => TilesetCache.GetOrAdd(Path.Combine(dir, stem), key =>
    {
        string cv5 = key + ".cv5", vf4 = key + ".vf4";
        return File.Exists(cv5) && File.Exists(vf4) ? new TileAttrs(File.ReadAllBytes(cv5), File.ReadAllBytes(vf4)) : null;
    });

    /// <summary>The grid of a map, or null when the tileset files are not in <paramref name="tilesetDir"/>.</summary>
    public static PlacementGrid? Compute(ChkDocument doc, string? tilesetDir)
    {
        if (tilesetDir == null) return null;
        byte[]? dim = doc.GetSectionData("DIM ");
        byte[]? era = doc.GetSectionData("ERA ");
        if (dim == null || dim.Length < 4) return null;
        int w = BitConverter.ToUInt16(dim, 0), h = BitConverter.ToUInt16(dim, 2);
        if (w == 0 || h == 0) return null;
        string stem = TilesetStems[era != null && era.Length >= 2 ? BitConverter.ToUInt16(era, 0) & 7 : 0];
        var attrs = LoadTileset(tilesetDir, stem);
        if (attrs == null) return null;

        byte[] mtxm = TerrainTiles(doc, w * h);
        var tiles = new byte[w * h];
        var memo = new Dictionary<ushort, byte>();
        for (int i = 0; i < tiles.Length; i++)
        {
            if (i * 2 + 2 > mtxm.Length) break;     // missing tiles stay blocked
            ushort id = BitConverter.ToUInt16(mtxm, i * 2);
            if (!memo.TryGetValue(id, out byte v)) memo[id] = v = TileValue(attrs, id);
            tiles[i] = v;
        }

        void BlockTileAt(int px, int py)
        {
            int tx = px >> 5, ty = py >> 5;
            if (tx >= 0 && ty >= 0 && tx < w && ty < h) tiles[ty * w + tx] = 0;
        }
        byte[] dd2 = doc.GetSectionData("DD2 ") ?? Array.Empty<byte>();
        for (int o = 0; o + 8 <= dd2.Length; o += 8) BlockTileAt(BitConverter.ToUInt16(dd2, o + 2), BitConverter.ToUInt16(dd2, o + 4));
        byte[] thg2 = doc.GetSectionData("THG2") ?? Array.Empty<byte>();
        for (int o = 0; o + 10 <= thg2.Length; o += 10) BlockTileAt(BitConverter.ToUInt16(thg2, o + 2), BitConverter.ToUInt16(thg2, o + 4));

        return new PlacementGrid(w, h, tiles);
    }

    /// <summary>
    /// The terrain StarCraft shows: every MTXM section in file order, each written over the start of the
    /// tile array (protected maps add short MTXM sections after the real one). TILE only when there is no MTXM.
    /// </summary>
    public static byte[] TerrainTiles(ChkDocument doc, int tileCount)
    {
        var parts = doc.Sections.Where(sec => sec.Name == "MTXM").ToList();
        if (parts.Count == 0) parts = doc.Sections.Where(sec => sec.Name == "TILE").ToList();
        var tiles = new byte[tileCount * 2];
        foreach (var sec in parts) Array.Copy(sec.Data, tiles, Math.Min(sec.Data.Length, tiles.Length));
        return tiles;
    }

    /// <summary>cv5: 52-byte tile groups (flags at +2, 16 mega-tile ids at +20). vf4: 16 mini-tile flags per mega-tile, bit 1 walkable.</summary>
    private static byte TileValue(TileAttrs a, ushort id)
    {
        int group = id >> 4, index = id & 15;
        int off = group * 52;
        if (off + 52 > a.Cv5.Length) return 0;
        ushort flags = BitConverter.ToUInt16(a.Cv5, off + 2);
        ushort mega = BitConverter.ToUInt16(a.Cv5, off + 20 + index * 2);
        if ((mega + 1) * 32 > a.Vf4.Length) return 0;
        for (int m = 0; m < 16; m++)
            if ((BitConverter.ToUInt16(a.Vf4, mega * 32 + m * 2) & 1) == 0) return 0;
        return (flags & 0x0080) != 0 ? Walk : (byte)(Walk | Build);
    }

    // ---- copying cv5/vf4 out of a local StarCraft install (CascLib from vcpkg) ----

    /// <summary>
    /// Writes &lt;tileset&gt;.cv5 and .vf4 of all eight tilesets from a StarCraft folder into <paramref name="outDir"/>
    /// (keep it under work/, which Git ignores). CascLib.dll: <paramref name="cascLib"/>, else VCPKG_ROOT's x64-windows build.
    /// </summary>
    public static int ExtractTilesets(string gameDir, string outDir, string? cascLib)
    {
        cascLib ??= Path.Combine(Environment.GetEnvironmentVariable("VCPKG_ROOT") ?? "", "installed", "x64-windows", "bin", "CascLib.dll");
        if (!File.Exists(cascLib)) throw new FileNotFoundException($"CascLib.dll not found: {cascLib}");
        Directory.CreateDirectory(outDir);
        using var casc = new Casc(cascLib, gameDir);
        int written = 0;
        foreach (string stem in TilesetStems)
            foreach (string ext in new[] { "cv5", "vf4" })
            {
                byte[] data = casc.Read($"tileset/{stem}.{ext}");
                if (data.Length == 0) throw new InvalidDataException($"tileset/{stem}.{ext} is empty or missing");
                File.WriteAllBytes(Path.Combine(outDir, $"{stem}.{ext}"), data);
                written++;
            }
        return written;
    }

    private sealed class Casc : IDisposable
    {
        [UnmanagedFunctionPointer(CallingConvention.Winapi, CharSet = CharSet.Ansi)]
        private delegate bool OpenStorage(string path, uint locale, out IntPtr storage);
        [UnmanagedFunctionPointer(CallingConvention.Winapi, CharSet = CharSet.Ansi)]
        private delegate bool OpenFile(IntPtr storage, string name, uint locale, uint flags, out IntPtr file);
        [UnmanagedFunctionPointer(CallingConvention.Winapi)]
        private delegate uint GetFileSize(IntPtr file, out uint high);
        [UnmanagedFunctionPointer(CallingConvention.Winapi)]
        private delegate bool ReadFile(IntPtr file, byte[] buffer, uint toRead, out uint read);
        [UnmanagedFunctionPointer(CallingConvention.Winapi)]
        private delegate bool CloseHandle(IntPtr handle);

        private readonly IntPtr _lib, _storage;
        private readonly OpenFile _open;
        private readonly GetFileSize _size;
        private readonly ReadFile _read;
        private readonly CloseHandle _closeFile, _closeStorage;

        public Casc(string dll, string gameDir)
        {
            _lib = NativeLibrary.Load(dll);
            T Fn<T>(string name) where T : Delegate => Marshal.GetDelegateForFunctionPointer<T>(NativeLibrary.GetExport(_lib, name));
            _open = Fn<OpenFile>("CascOpenFile");
            _size = Fn<GetFileSize>("CascGetFileSize");
            _read = Fn<ReadFile>("CascReadFile");
            _closeFile = Fn<CloseHandle>("CascCloseFile");
            _closeStorage = Fn<CloseHandle>("CascCloseStorage");
            if (!Fn<OpenStorage>("CascOpenStorage")(gameDir, 0xffffffff, out _storage))
                throw new IOException($"CascOpenStorage {gameDir}: {Marshal.GetLastPInvokeError()}");
        }

        public byte[] Read(string name)
        {
            if (!_open(_storage, name, 0xffffffff, 0, out IntPtr file)) return Array.Empty<byte>();
            try
            {
                uint size = _size(file, out uint high);
                if (high != 0 || size == 0 || size > 64 * 1024 * 1024) return Array.Empty<byte>();
                var buf = new byte[size];
                return _read(file, buf, size, out uint got) && got == size ? buf : Array.Empty<byte>();
            }
            finally
            {
                _closeFile(file);
            }
        }

        public void Dispose()
        {
            _closeStorage(_storage);
            NativeLibrary.Free(_lib);
        }
    }
}
