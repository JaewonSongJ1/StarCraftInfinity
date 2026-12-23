using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace ScxTool;

/// <summary>Command-line side of the terrain layers v2 (T057): PNG pictures, the whole pool, hashes.</summary>
public static class TerrainLayersTool
{
    /// <summary>
    /// ScxTool layers &lt;map.scx&gt; &lt;outDir&gt;: writes &lt;map&gt;.layers and one PNG a layer into outDir. Inside a Git
    /// repository outDir must be under a "work" folder (Git ignores it; pictures of maps never go in the repository).
    /// Prints the summary.
    /// </summary>
    public static int Layers(string mapPath, string outDir)
    {
        string full = Path.GetFullPath(outDir);
        bool underWork = full.Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar).Any(p => p.Equals("work", StringComparison.OrdinalIgnoreCase));
        if (!underWork && InsideGitRepository(full))
        {
            Console.WriteLine("[지형 층] 저장소 안에서는 출력 폴더가 work/ 아래여야 합니다: " + full);
            return 1;
        }
        var layers = TerrainLayers.Compute(mapPath, PlacementGrid.TilesetDir());
        if (layers == null) { Console.WriteLine("[지형 층] 타일셋 파일이 없습니다 (SCI_TILESET_DIR 또는 work/tilesets)."); return 1; }
        Directory.CreateDirectory(full);
        string stem = Path.GetFileNameWithoutExtension(mapPath);
        File.WriteAllBytes(Path.Combine(full, stem + TerrainLayers.FileExtension), layers.Save());
        WritePngs(layers, full);
        Console.WriteLine(JsonSerializer.Serialize(Describe(layers), TerrainLayers.JsonOpts));
        return 0;
    }

    private static bool InsideGitRepository(string dir)
    {
        for (var d = new DirectoryInfo(dir); d != null; d = d.Parent)
            if (Directory.Exists(Path.Combine(d.FullName, ".git")) || File.Exists(Path.Combine(d.FullName, ".git"))) return true;
        return false;
    }

    /// <summary>ScxTool layers-info &lt;file.layers&gt;: the summary of a saved layers file (tests, checks).</summary>
    public static int Info(string layersPath)
    {
        var layers = TerrainLayers.Load(File.ReadAllBytes(layersPath));
        Console.WriteLine(JsonSerializer.Serialize(Describe(layers), TerrainLayers.JsonOpts));
        return 0;
    }

    /// <summary>What a test or a person wants to see of the layers: info, counts and a few properties.</summary>
    public static object Describe(TerrainLayers l)
    {
        var info = l.Summary;
        var region = l.UShorts("region") ?? Array.Empty<ushort>();
        var starts = new List<object>();
        for (int k = 0; k < (info?.Starts.Count ?? 0); k++)
        {
            var d = l.UShorts($"startDist.{k}") ?? Array.Empty<ushort>();
            var s = info!.Starts[k];
            int tile = Math.Clamp(s.YPx >> 5, 0, l.Height - 1) * l.Width + Math.Clamp(s.XPx >> 5, 0, l.Width - 1);
            // Distance to the other starts, read at their tile.
            var toOthers = info.Starts.Select(o => (int)d[Math.Clamp(o.YPx >> 5, 0, l.Height - 1) * l.Width + Math.Clamp(o.XPx >> 5, 0, l.Width - 1)]).ToList();
            starts.Add(new
            {
                s.Slot, s.XPx, s.YPx, s.Region, s.Plateau,
                atStart = (int)d[tile],
                reachable = d.Count(v => v != ushort.MaxValue),
                maxDist = d.Where(v => v != ushort.MaxValue).DefaultIfEmpty((ushort)0).Max(),
                toStarts = toOthers
            });
        }
        return new
        {
            width = l.Width,
            height = l.Height,
            mapSha256 = Convert.ToHexString(l.MapSha256).ToLowerInvariant(),
            layers = l.Names.OrderBy(n => n, StringComparer.Ordinal).ToList(),
            info = info == null ? null : new { info.Tileset, info.WalkPct, info.BuildPct, info.PartialTiles, info.MixedTiles, info.Regions },
            regionTiles = Enumerable.Range(1, info?.Regions ?? 0).Select(r => region.Count(v => v == r)).Take(8).ToList(),
            starts,
            chokes = l.Chokes,
            plateaus = l.Plateaus
        };
    }

    /// <summary>Catalog summary of a map's layers.</summary>
    public static BaseMapCatalog.LayersSummary Summarize(TerrainLayers l, string file, int bytes)
    {
        var info = l.Summary!;
        return new BaseMapCatalog.LayersSummary
        {
            Version = TerrainLayers.FormatVersion,
            File = file,
            Bytes = bytes,
            WalkPct = info.WalkPct,
            BuildPct = info.BuildPct,
            Regions = info.Regions,
            Chokes = l.Chokes.Count,
            Plateaus = l.Plateaus.Count,
            RampChokes = l.Chokes.Count(c => c.Ramp),
            StartCount = info.Starts.Count,
            // T091: joined once the mineral walls are mined out (layers made before T091: by region)
            JoinedStarts = info.Starts.Select(s => s.MinedRegion != 0 ? s.MinedRegion : s.Region).Where(r => r != 0)
                .GroupBy(r => r).Select(g => g.Count()).DefaultIfEmpty(0).Max()
        };
    }

    /// <summary>
    /// ScxTool build-layers &lt;poolDir&gt; [--catalog]: &lt;map&gt;.layers next to every map of the folder's catalog (or
    /// every .scx when there is none); with --catalog the catalog's "layers" summaries are written too.
    /// Prints time, total size and failures.
    /// </summary>
    public static int BuildPool(string poolDir, bool writeCatalog)
    {
        string? tiles = PlacementGrid.TilesetDir();
        if (tiles == null) { Console.WriteLine("[지형 층] 타일셋 파일이 없습니다 (SCI_TILESET_DIR 또는 work/tilesets)."); return 1; }
        var catalog = BaseMapCatalog.Load(poolDir);
        var files = catalog?.Maps.Select(m => m.File).Where(OnlineMapPool.IsSafeMapName).ToList()
                    ?? Directory.GetFiles(poolDir, "*.scx").Select(Path.GetFileName).Cast<string>().ToList();
        if (files.Count == 0) { Console.WriteLine($"[지형 층] 맵이 없습니다: {poolDir}"); return 1; }
        var watch = Stopwatch.StartNew();
        long total = 0;
        var failures = new List<string>();
        var summaries = new Dictionary<string, BaseMapCatalog.LayersSummary>(StringComparer.OrdinalIgnoreCase);
        var slowest = new List<(string File, long Ms)>();
        foreach (string file in files)
        {
            var one = Stopwatch.StartNew();
            try
            {
                var l = TerrainLayers.Compute(Path.Combine(poolDir, file), tiles);
                if (l == null) { failures.Add($"{file}: no tileset"); continue; }
                byte[] bytes = l.Save();
                string layersFile = TerrainLayers.FileFor(file);
                File.WriteAllBytes(Path.Combine(poolDir, layersFile), bytes);
                total += bytes.Length;
                summaries[file] = Summarize(l, layersFile, bytes.Length);
            }
            catch (Exception ex)
            {
                failures.Add($"{file}: {ex.GetType().Name} {ex.Message}");
            }
            slowest.Add((file, one.ElapsedMilliseconds));
        }
        if (writeCatalog && catalog != null)
        {
            foreach (var m in catalog.Maps) m.Layers = summaries.GetValueOrDefault(m.File);
            BaseMapCatalog.Save(poolDir, catalog);
        }
        var result = new
        {
            maps = files.Count,
            built = summaries.Count,
            failures = failures.Count,
            failureList = failures.Take(20).ToList(),
            seconds = Math.Round(watch.Elapsed.TotalSeconds, 1),
            totalBytes = total,
            averageBytes = summaries.Count == 0 ? 0 : total / summaries.Count,
            slowest = slowest.OrderByDescending(s => s.Ms).Take(5).Select(s => $"{s.File} {s.Ms}ms").ToList(),
            catalog = writeCatalog && catalog != null
        };
        Console.WriteLine(JsonSerializer.Serialize(result, TerrainLayers.JsonOpts));
        return failures.Count == 0 ? 0 : 2;
    }

    /// <summary>ScxTool map-hashes &lt;dir&gt;: file, SHA-256 of the file and of its terrain (MTXM as shown), one JSON line each.</summary>
    public static int Hashes(string dir)
    {
        foreach (string path in Directory.GetFiles(dir, "*.sc?").OrderBy(p => p, StringComparer.OrdinalIgnoreCase))
        {
            try
            {
                var doc = ChkDocument.Parse(MpqArchive.Open(path).ReadFile(@"staredit\scenario.chk"));
                byte[] dim = doc.GetSectionData("DIM ") ?? new byte[4];
                int w = BitConverter.ToUInt16(dim, 0), h = BitConverter.ToUInt16(dim, 2);
                string first = doc.Sections.FirstOrDefault(s => s.Name == "MTXM") is { } sec ? Hex(SHA256.HashData(sec.Data)) : "";
                Console.WriteLine(JsonSerializer.Serialize(new
                {
                    file = Path.GetFileName(path),
                    sha256 = Hex(SHA256.HashData(File.ReadAllBytes(path))),
                    mtxm = Hex(SHA256.HashData(PlacementGrid.TerrainTiles(doc, w * h))),
                    mtxmFirst = first
                }));
            }
            catch (Exception ex)
            {
                Console.WriteLine(JsonSerializer.Serialize(new { file = Path.GetFileName(path), error = ex.Message }));
            }
        }
        return 0;
    }

    private static string Hex(byte[] b) => Convert.ToHexString(b).ToLowerInvariant();

    // ------------------------------------------------------------------ PNG pictures

    /// <summary>
    /// One PNG a grid layer (gray or false colour; no tileset colours), plus "overview.png": plateaus in colour,
    /// cliffs black, ramps white, chokes as red squares, starts as yellow squares.
    /// </summary>
    public static void WritePngs(TerrainLayers l, string dir)
    {
        foreach (string name in l.Names)
        {
            var layer = l.Get(name)!;
            if (layer.CellBytes == 0) continue;
            int w = l.Width * layer.Scale, h = l.Height * layer.Scale;
            byte[] rgb = new byte[w * h * 3];
            if (layer.CellBytes == 1)
            {
                byte[] v = layer.Data;
                int max = Math.Max(1, (int)v.Max());
                for (int i = 0; i < v.Length; i++)
                {
                    byte g = name switch
                    {
                        "walk8" or "ramp" or "build" => (byte)(v[i] != 0 ? 255 : 0),
                        "height" => (byte)(v[i] * 127),
                        "clearance" => (byte)Math.Min(255, v[i] * 16),
                        _ => (byte)(v[i] * 255 / max)
                    };
                    if (name == "reserve")
                    {
                        rgb[i * 3] = (byte)((v[i] & 1) != 0 ? 255 : 0);
                        rgb[i * 3 + 1] = (byte)((v[i] & 2) != 0 ? 255 : 0);
                        rgb[i * 3 + 2] = (byte)((v[i] & 4) != 0 ? 160 : 0);
                    }
                    else rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = g;
                }
            }
            else
            {
                ushort[] v = l.UShorts(name)!;
                bool dist = name.StartsWith("startDist", StringComparison.Ordinal);
                int max = Math.Max(1, (int)v.Where(x => x != ushort.MaxValue).DefaultIfEmpty((ushort)1).Max());
                for (int i = 0; i < v.Length; i++)
                {
                    var (r, g, b) = dist
                        ? v[i] == ushort.MaxValue ? ((byte)0, (byte)0, (byte)60) : Gray((byte)(255 - v[i] * 230 / max))
                        : v[i] == 0 ? ((byte)0, (byte)0, (byte)0) : Colour(v[i]);
                    rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b;
                }
            }
            File.WriteAllBytes(Path.Combine(dir, name + ".png"), Png(w, h, rgb));
        }
        // clearance is not stored; draw it from the rebuilt layer.
        if (l.Clearance() is { } clr)
        {
            byte[] rgb = new byte[clr.Length * 3];
            for (int i = 0; i < clr.Length; i++) rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = (byte)Math.Min(255, clr[i] * 16);
            File.WriteAllBytes(Path.Combine(dir, "clearance.png"), Png(l.MiniWidth, l.MiniHeight, rgb));
        }
        WriteOverview(l, dir);
    }

    private static (byte, byte, byte) Gray(byte g) => (g, g, g);

    private static (byte, byte, byte) Colour(int id)
    {
        uint x = (uint)id * 2654435761u;
        return ((byte)(80 + (x >> 8) % 160), (byte)(80 + (x >> 16) % 160), (byte)(80 + (x >> 24) % 160));
    }

    private static void WriteOverview(TerrainLayers l, string dir)
    {
        int s = 4, w = l.Width * s, h = l.Height * s;
        var walk = l.Bytes("walk8");
        var ramp = l.Bytes("ramp");
        var plateau = l.UShorts("plateau");
        if (walk == null || ramp == null || plateau == null) return;
        byte[] rgb = new byte[w * h * 3];
        void Set(int x, int y, (byte, byte, byte) c)
        {
            if (x < 0 || y < 0 || x >= w || y >= h) return;
            int i = (y * w + x) * 3;
            (rgb[i], rgb[i + 1], rgb[i + 2]) = c;
        }
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++)
            {
                int i = y * w + x;
                int p = plateau[(y / 4) * l.Width + x / 4];
                Set(x, y, walk[i] == 0 ? ((byte)0, (byte)0, (byte)0)
                    : ramp[i] != 0 ? ((byte)255, (byte)255, (byte)255)
                    : p != 0 ? Colour(p) : ((byte)60, (byte)60, (byte)60));
            }
        foreach (var c in l.Chokes)
        {
            int r = Math.Max(2, c.WidthPx / 16);
            for (int d = -r; d <= r; d++)
            {
                Set(c.XPx / 8 + d, c.YPx / 8 - r, (255, 0, 0)); Set(c.XPx / 8 + d, c.YPx / 8 + r, (255, 0, 0));
                Set(c.XPx / 8 - r, c.YPx / 8 + d, (255, 0, 0)); Set(c.XPx / 8 + r, c.YPx / 8 + d, (255, 0, 0));
            }
        }
        foreach (var st in l.Summary?.Starts ?? new())
            for (int dy = -3; dy <= 3; dy++)
                for (int dx = -3; dx <= 3; dx++) Set(st.XPx / 8 + dx, st.YPx / 8 + dy, (255, 220, 0));
        File.WriteAllBytes(Path.Combine(dir, "overview.png"), Png(w, h, rgb));
    }

    /// <summary>An 8-bit RGB PNG (zlib from the framework, CRC-32 here; no packages).</summary>
    public static byte[] Png(int w, int h, byte[] rgb)
    {
        var raw = new byte[(w * 3 + 1) * h];
        for (int y = 0; y < h; y++) Buffer.BlockCopy(rgb, y * w * 3, raw, y * (w * 3 + 1) + 1, w * 3);
        using var z = new MemoryStream();
        using (var zs = new ZLibStream(z, CompressionLevel.Optimal, leaveOpen: true)) zs.Write(raw);
        using var ms = new MemoryStream();
        ms.Write(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A });
        var ihdr = new byte[13];
        WriteBE(ihdr, 0, (uint)w);
        WriteBE(ihdr, 4, (uint)h);
        ihdr[8] = 8; ihdr[9] = 2;
        Chunk(ms, "IHDR", ihdr);
        Chunk(ms, "IDAT", z.ToArray());
        Chunk(ms, "IEND", Array.Empty<byte>());
        return ms.ToArray();
    }

    private static void WriteBE(byte[] b, int o, uint v) { b[o] = (byte)(v >> 24); b[o + 1] = (byte)(v >> 16); b[o + 2] = (byte)(v >> 8); b[o + 3] = (byte)v; }

    private static void Chunk(Stream s, string type, byte[] data)
    {
        var len = new byte[4];
        WriteBE(len, 0, (uint)data.Length);
        s.Write(len);
        byte[] t = Encoding.ASCII.GetBytes(type);
        s.Write(t);
        s.Write(data);
        uint crc = Crc32(Crc32(0xFFFFFFFFu, t), data) ^ 0xFFFFFFFFu;
        var c = new byte[4];
        WriteBE(c, 0, crc);
        s.Write(c);
    }

    private static readonly uint[] CrcTable = Enumerable.Range(0, 256).Select(n =>
    {
        uint c = (uint)n;
        for (int k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xEDB88320u ^ (c >> 1) : c >> 1;
        return c;
    }).ToArray();

    private static uint Crc32(uint crc, byte[] data)
    {
        foreach (byte b in data) crc = CrcTable[(crc ^ b) & 0xFF] ^ (crc >> 8);
        return crc;
    }
}
