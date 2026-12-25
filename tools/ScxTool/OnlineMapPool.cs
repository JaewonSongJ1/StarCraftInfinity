using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

namespace ScxTool;

/// <summary>
/// The official map pool for the online service (T022). Tournament maps are never in Git, so Cloud Run
/// cannot get them from the image: they live in the private Storage bucket "base-maps" under "official/"
/// (catalog.json, the .scx files and each map's terrain layers file, T175), put there by "ScxTool upload-map-pool --apply"
/// (or the helper work/upload-map-pool.cmd).
///
/// The server keeps the catalog on the instance disk and refreshes it every few minutes; a map file is
/// downloaded with its layers file the first time a mission uses it and then served from disk. When the bucket has no pool or
/// cannot be read, missions use base_maps/original as before. Only the server holds the Storage key, so
/// browsers cannot fetch the maps.
/// </summary>
public static class OnlineMapPool
{
    public const string Bucket = "base-maps";
    public const string Folder = "official";
    public const string CacheFolderName = "online-cache";

    private static readonly object Gate = new();
    private static DateTime _nextCatalogCheckUtc = DateTime.MinValue;
    private static List<string>? _files;

    private static TimeSpan RefreshInterval =>
        TimeSpan.FromSeconds(int.TryParse(Environment.GetEnvironmentVariable("SCX_MAP_POOL_REFRESH_SECONDS"), out int s) && s >= 0 ? s : 600);

    public static string CacheDir(string workspaceRoot) =>
        Path.Combine(workspaceRoot, "work", "base_maps", CacheFolderName);

    public static bool IsCacheDir(string workspaceRoot, string? dir) =>
        dir != null && string.Equals(Path.GetFullPath(dir).TrimEnd(Path.DirectorySeparatorChar),
                                     Path.GetFullPath(CacheDir(workspaceRoot)).TrimEnd(Path.DirectorySeparatorChar),
                                     StringComparison.OrdinalIgnoreCase);

    private static SupabaseStorage? Storage() =>
        AuthSessionService.IsSupabaseStoreEnabled
            ? new SupabaseStorage(AuthSessionService.SupabaseUrl, AuthSessionService.SupabaseServiceRoleKey)
            : null;

    /// <summary>
    /// The pool's map files, with catalog.json in <see cref="CacheDir"/>; null when the online service has
    /// no Storage pool (or it cannot be read and nothing was cached before).
    /// </summary>
    public static List<string>? Files(string workspaceRoot)
    {
        lock (Gate)
        {
            if (DateTime.UtcNow < _nextCatalogCheckUtc) return _files;
            _nextCatalogCheckUtc = DateTime.UtcNow + RefreshInterval;

            var storage = Storage();
            if (storage == null) return _files = null;
            string dir = CacheDir(workspaceRoot);
            string catalogPath = Path.Combine(dir, BaseMapCatalog.CatalogFileName);
            try
            {
                byte[]? raw = storage.Download(Bucket, $"{Folder}/{BaseMapCatalog.CatalogFileName}");
                if (raw == null)
                {
                    if (_files != null) Console.WriteLine("[맵 풀] Storage에 공식 맵 풀이 없어 오리지널 맵을 씁니다.");
                    TryDelete(catalogPath);
                    return _files = null;
                }
                var catalog = JsonSerializer.Deserialize<BaseMapCatalog.Catalog>(raw, new JsonSerializerOptions { PropertyNameCaseInsensitive = true });
                var all = catalog?.Maps.Select(m => m.File).ToList() ?? new List<string>();
                var files = all.Where(IsSafeMapName).ToList();
                if (files.Count < all.Count)
                    Console.WriteLine($"[맵 풀] 목록에서 쓸 수 없는 파일 이름 {all.Count - files.Count}개를 뺐습니다: {string.Join(", ", all.Where(f => !IsSafeMapName(f)).Take(5))}");
                if (files == null || files.Count == 0) return _files = null;
                Directory.CreateDirectory(dir);
                if (!File.Exists(catalogPath) || !File.ReadAllBytes(catalogPath).AsSpan().SequenceEqual(raw))
                    WriteAtomically(catalogPath, raw);
                if (_files == null || !_files.SequenceEqual(files))
                    Console.WriteLine($"[맵 풀] Storage 공식 맵 풀 목록을 받았습니다 ({files.Count}개, 맵 파일은 처음 쓸 때 받음).");
                return _files = files;
            }
            catch (Exception ex)
            {
                // Keep what was cached; try again after a short pause rather than on every request.
                _nextCatalogCheckUtc = DateTime.UtcNow + TimeSpan.FromSeconds(Math.Min(60, RefreshInterval.TotalSeconds));
                Console.WriteLine($"[맵 풀] Storage 공식 맵 풀 목록을 읽지 못했습니다{(_files != null ? " (이전 목록을 계속 씀)" : " (오리지널 맵을 씀)")}: {ex.Message}");
                return _files;
            }
        }
    }

    /// <summary>
    /// A catalog entry the server will pick and download: a plain ".scx" file name. Never ".", "..", a name
    /// with a path separator or drive colon, or anything else, so a bad catalog cannot reach outside
    /// official/ in the bucket or outside the cache folder on disk (T024).
    /// </summary>
    public static bool IsSafeMapName(string? file) =>
        !string.IsNullOrWhiteSpace(file)
        && file != "." && file != ".."
        && file.IndexOfAny(new[] { '/', '\\', ':' }) < 0
        && file.IndexOfAny(Path.GetInvalidFileNameChars()) < 0
        && file.EndsWith(".scx", StringComparison.OrdinalIgnoreCase)
        && file.Length > ".scx".Length;

    /// <summary>
    /// The object name of a pool map in the bucket. Supabase Storage accepts only ASCII letters, digits and
    /// a few marks in keys, and the official list keeps Korean names such as "(2)신 추풍령2.1_a93998f146.scx",
    /// so every other character becomes '_'. The list's names end in a hash, so two maps never share a key.
    /// The file on disk keeps the list's name; upload and download both go through this.
    /// </summary>
    public static string StorageKey(string file)
    {
        const string marks = "!-.*'() &$@=;:+,_";
        var sb = new System.Text.StringBuilder(file.Length);
        foreach (char ch in file)
            sb.Append(ch is >= 'A' and <= 'Z' or >= 'a' and <= 'z' or >= '0' and <= '9' || marks.Contains(ch) ? ch : '_');
        return sb.ToString();
    }

    // T175: one lock a map file, so two requests for the same map download it once and other maps are not held up.
    private static readonly ConcurrentDictionary<string, object> FileLocks = new(StringComparer.OrdinalIgnoreCase);
    // T175: when a map's layers file may be asked for again after it was missing or failed (no wait once it is on disk).
    private static readonly ConcurrentDictionary<string, DateTime> LayersRetryAtUtc = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// Makes sure a pool map is on the instance disk, downloading it the first time, with its terrain layers file
    /// (&lt;map&gt;.layers, T175) next to it. False only when the map itself cannot be had. A missing, broken or
    /// mismatched layers file does not stop the mission (MissionLayers falls back to the older placement for that
    /// map): it is logged and asked for again on a later mission, after <see cref="RefreshInterval"/> (a minute at
    /// most after an error), so the map never stays on disk without its layers for good.
    /// </summary>
    public static bool EnsureMap(string workspaceRoot, string file)
    {
        if (!IsSafeMapName(file)) return false;
        // T181: a prefetch of this map is waited for; when it brought the map, its layers file was just asked for too,
        // so it is not asked for a second time in the same request
        if (Prefetches.TryRemove(Path.GetFileName(file), out var prefetch))
        {
            try { prefetch.Wait(); } catch { /* tried again below */ }
            if (File.Exists(Path.Combine(CacheDir(workspaceRoot), Path.GetFileName(file)))) return true;
        }
        return EnsureMapCore(workspaceRoot, file);
    }

    private static bool EnsureMapCore(string workspaceRoot, string file)
    {
        string name = Path.GetFileName(file);
        string dir = CacheDir(workspaceRoot);
        string path = Path.Combine(dir, name);
        if (File.Exists(path) && File.Exists(TerrainLayers.FileFor(path))) return true;
        lock (FileLocks.GetOrAdd(name, _ => new object()))
        {
            Task<(bool Ok, byte[]? Bytes)>? layersDownload = null;
            if (!File.Exists(path))
            {
                try
                {
                    var storage = Storage();
                    // T181: the layers file comes down at the same time as the map (one round trip, not two)
                    if (storage != null && !File.Exists(TerrainLayers.FileFor(path)) && LayersDue(name))
                        layersDownload = Task.Run(() => DownloadLayers(storage, name));
                    byte[]? bytes = storage?.Download(Bucket, $"{Folder}/{StorageKey(name)}");
                    if (bytes == null || bytes.Length == 0)
                    {
                        Console.WriteLine($"[맵 풀] Storage에 맵 파일이 없습니다: {file}");
                        return false;
                    }
                    Directory.CreateDirectory(dir);
                    WriteAtomically(path, bytes);
                    Console.WriteLine($"[맵 풀] 맵 파일을 받아 디스크에 두었습니다: {file} ({bytes.Length:N0} bytes)");
                }
                catch (Exception ex)
                {
                    Console.WriteLine($"[맵 풀] 맵 파일을 받지 못했습니다 ({file}): {ex.Message}");
                    return false;
                }
            }
            EnsureLayers(path, name, layersDownload);
            return true;
        }
    }

    /// <summary>
    /// T181: starts bringing a pool map (and its layers file) to the disk while the request does other work (the AI
    /// writing the mission), so the build later finds it there. The build's own <see cref="EnsureMap"/> waits for
    /// it (one lock a map file) and tries again if it failed. Nothing to do for a map from any other folder.
    /// </summary>
    public static void Prefetch(string workspaceRoot, string? baseMapsDir, string? file)
    {
        if (!IsCacheDir(workspaceRoot, baseMapsDir) || !IsSafeMapName(file)) return;
        string path = Path.Combine(CacheDir(workspaceRoot), Path.GetFileName(file!));
        if (File.Exists(path) && File.Exists(TerrainLayers.FileFor(path))) return;
        Prefetches[Path.GetFileName(file!)] = Task.Run(() => EnsureMapCore(workspaceRoot, file!));
    }

    /// <summary>T181: prefetches under way or done and not yet waited for by a build, by map file name.</summary>
    private static readonly ConcurrentDictionary<string, Task> Prefetches = new(StringComparer.OrdinalIgnoreCase);

    private static bool LayersDue(string name) => !(LayersRetryAtUtc.TryGetValue(name, out var at) && DateTime.UtcNow < at);

    /// <summary>Ok false when the download failed (then it is asked again on its own, which logs the error); Bytes null when Storage has no such file.</summary>
    private static (bool Ok, byte[]? Bytes) DownloadLayers(SupabaseStorage storage, string name)
    {
        try { return (true, storage.Download(Bucket, $"{Folder}/{StorageKey(TerrainLayers.FileFor(name))}")); }
        catch { return (false, null); }
    }

    /// <summary>The map's layers file from Storage, kept only when it loads and was made from this map file (T175).</summary>
    private static void EnsureLayers(string mapPath, string name, Task<(bool Ok, byte[]? Bytes)>? downloaded = null)
    {
        string layersPath = TerrainLayers.FileFor(mapPath);
        if (File.Exists(layersPath)) return;
        if (!LayersDue(name)) return;
        string layersName = TerrainLayers.FileFor(name);
        try
        {
            var early = downloaded?.GetAwaiter().GetResult();
            byte[]? bytes = early is { Ok: true } ? early.Value.Bytes : Storage()?.Download(Bucket, $"{Folder}/{StorageKey(layersName)}");
            string? why = null;
            if (bytes == null || bytes.Length == 0) why = "Storage에 없음";
            else
            {
                try
                {
                    var layers = TerrainLayers.Load(bytes);
                    if (!layers.MapSha256.AsSpan().SequenceEqual(SHA256.HashData(File.ReadAllBytes(mapPath)))) why = "다른 맵 파일로 만든 지형 파일";
                }
                catch (InvalidDataException ex) { why = $"읽을 수 없음 ({ex.Message})"; }
            }
            if (why != null)
            {
                LayersRetryAtUtc[name] = DateTime.UtcNow + RefreshInterval;
                Console.WriteLine($"[맵 풀] 지형 파일을 쓰지 못해 이 맵은 옛 배치 방식으로 만듭니다: {layersName} ({why}). 다음 미션 때 다시 받아 봅니다.");
                return;
            }
            WriteAtomically(layersPath, bytes!);
            LayersRetryAtUtc.TryRemove(name, out _);
            Console.WriteLine($"[맵 풀] 지형 파일을 받아 디스크에 두었습니다: {layersName} ({bytes!.Length:N0} bytes)");
        }
        catch (Exception ex)
        {
            LayersRetryAtUtc[name] = DateTime.UtcNow + TimeSpan.FromSeconds(Math.Min(60, RefreshInterval.TotalSeconds));
            Console.WriteLine($"[맵 풀] 지형 파일을 받지 못해 이 맵은 옛 배치 방식으로 만듭니다 ({layersName}): {ex.Message}. 다음 미션 때 다시 받아 봅니다.");
        }
    }

    private static void WriteAtomically(string path, byte[] bytes)
    {
        string tmp = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        File.WriteAllBytes(tmp, bytes);
        File.Move(tmp, path, overwrite: true);
    }

    private static void TryDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { /* cache file */ }
    }

    /// <summary>
    /// "ScxTool upload-map-pool &lt;poolDir&gt; [--apply] [--key-stdin] [--url=&lt;SUPABASE_URL&gt;]". Without --apply it only
    /// reports what would go up: maps, terrain layers files, sizes, maps the user left out, maps whose layers file is
    /// missing or made from another file. With it, each map then its layers file goes into the private bucket, and the
    /// catalog last (T175), so a server never lists a map or layers file that is not there yet.
    /// - The uploaded catalog is the folder's catalog.json without the maps the user left out (T118, T130) and without
    ///   maps whose file is missing; every other field stays as it is. The folder's own catalog.json is not changed.
    /// - A file already in Storage with the same size and MD5 (its eTag) is skipped, so a run cut off half way can be
    ///   started again. Each upload is tried three times before the run stops.
    /// - The key: SUPABASE_SECRET_KEY from the environment, or with --key-stdin the first line of standard input (the
    ///   helper work/upload-map-pool.cmd sends it there, so it is in no file, setting or argument). It is never printed.
    /// Returns the process exit code.
    /// </summary>
    public static int UploadCommand(string poolDir, bool apply, bool keyFromStdin = false, string? url = null)
    {
        const string tag = "[맵 풀 올리기]";
        string catalogPath = Path.Combine(poolDir, BaseMapCatalog.CatalogFileName);
        if (!File.Exists(catalogPath))
        {
            Console.WriteLine($"{tag} {catalogPath}가 없습니다. 먼저 import-official-maps를 실행하세요.");
            return 1;
        }
        System.Text.Json.Nodes.JsonObject catalogNode;
        try { catalogNode = System.Text.Json.Nodes.JsonNode.Parse(File.ReadAllText(catalogPath, Encoding.UTF8))!.AsObject(); }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or NullReferenceException)
        {
            Console.WriteLine($"{tag} catalog.json을 읽지 못했습니다: {ex.Message}");
            return 1;
        }
        var entries = (catalogNode["maps"] as System.Text.Json.Nodes.JsonArray ?? new()).ToList();
        string? FileOf(System.Text.Json.Nodes.JsonNode? e) => e?["file"] is System.Text.Json.Nodes.JsonValue v && v.TryGetValue<string>(out var s) ? s : null;

        var leftOut = new List<string>();
        var missing = new List<string>();
        var unsafeNames = new List<string>();
        var keep = new List<System.Text.Json.Nodes.JsonNode>();
        foreach (var e in entries)
        {
            string? f = FileOf(e);
            if (!IsSafeMapName(f)) { unsafeNames.Add(f ?? "(이름 없음)"); continue; }
            if (MapTerrainStats.LeftOutByUser(f!) != null) { leftOut.Add(f!); continue; }
            if (!File.Exists(Path.Combine(poolDir, f!))) { missing.Add(f!); continue; }
            keep.Add(e!);
        }
        var maps = keep.Select(e => FileOf(e)!).ToList();
        var noLayers = new List<string>();
        var badLayers = new List<string>();
        var withLayers = new List<string>();
        foreach (var f in maps)
        {
            string mapPath = Path.Combine(poolDir, f);
            if (!File.Exists(TerrainLayers.FileFor(mapPath))) noLayers.Add(f);
            else if (TerrainLayers.LoadFor(mapPath) == null) badLayers.Add(f);
            else withLayers.Add(f);
        }

        // the uploaded catalog: the kept entries, every field as it was
        var outCatalog = catalogNode.DeepClone().AsObject();
        var outMaps = new System.Text.Json.Nodes.JsonArray();
        foreach (var e in keep) outMaps.Add(e.DeepClone());
        outCatalog["maps"] = outMaps;
        byte[] catalogBytes = Encoding.UTF8.GetBytes(outCatalog.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));

        long mapBytes = maps.Sum(f => new FileInfo(Path.Combine(poolDir, f)).Length);
        long layersBytes = withLayers.Sum(f => new FileInfo(TerrainLayers.FileFor(Path.Combine(poolDir, f))).Length);
        static string Mb(long b) => $"{b / 1024.0 / 1024.0:0.0} MB";
        static string Some(List<string> l) => string.Join(", ", l.Take(8)) + (l.Count > 8 ? $" 외 {l.Count - 8}개" : "");
        Console.WriteLine($"{tag} 버킷 {Bucket}/{Folder} (폴더 {poolDir})");
        Console.WriteLine($"{tag} 목록의 맵 {entries.Count}개 중 올릴 맵 {maps.Count}개 ({Mb(mapBytes)}), 지형 파일 {withLayers.Count}개 ({Mb(layersBytes)}), 목록 1개. 모두 {Mb(mapBytes + layersBytes + catalogBytes.Length)}");
        if (leftOut.Count > 0) Console.WriteLine($"{tag} 사용자가 뺀 맵 {leftOut.Count}개는 올리지 않고 목록에서도 뺍니다: {Some(leftOut)}");
        if (missing.Count > 0) Console.WriteLine($"{tag} 파일이 없는 맵 {missing.Count}개는 목록에서 뺍니다: {Some(missing)}");
        if (unsafeNames.Count > 0) Console.WriteLine($"{tag} 쓸 수 없는 이름 {unsafeNames.Count}개는 목록에서 뺍니다: {Some(unsafeNames)}");
        if (noLayers.Count > 0) Console.WriteLine($"{tag} 주의: 지형 파일이 없는 맵 {noLayers.Count}개 (맵만 올리고, 서버는 이 맵을 옛 배치 방식으로 씁니다): {Some(noLayers)}");
        if (badLayers.Count > 0) Console.WriteLine($"{tag} 주의: 지형 파일이 맵과 맞지 않거나 읽을 수 없는 맵 {badLayers.Count}개 (지형 파일은 올리지 않습니다. build-layers로 다시 만드세요): {Some(badLayers)}");
        if (noLayers.Count + badLayers.Count == 0) Console.WriteLine($"{tag} 모든 맵에 맞는 지형 파일이 있습니다.");

        var uploads = new List<(string Key, string Path, string Label)>();
        foreach (var f in maps)
        {
            uploads.Add(($"{Folder}/{StorageKey(f)}", Path.Combine(poolDir, f), f));
            if (withLayers.Contains(f))
            {
                string lf = TerrainLayers.FileFor(f);
                uploads.Add(($"{Folder}/{StorageKey(lf)}", Path.Combine(poolDir, lf), lf));
            }
        }
        var clash = uploads.GroupBy(u => u.Key, StringComparer.OrdinalIgnoreCase).FirstOrDefault(g => g.Count() > 1);
        if (clash != null)
        {
            Console.WriteLine($"{tag} {string.Join(", ", clash.Select(u => u.Label))}의 Storage 이름이 {clash.Key}로 같아 아무것도 올리지 않았습니다.");
            return 1;
        }
        if (maps.Count == 0)
        {
            Console.WriteLine($"{tag} 올릴 맵이 없어 아무것도 올리지 않았습니다.");
            return 1;
        }
        if (!apply)
        {
            Console.WriteLine($"{tag} 확인 모드라 올리지 않았습니다. 올리려면 --apply를 붙이세요.");
            return 0;
        }

        string key = keyFromStdin ? (Console.In.ReadLine() ?? "").Trim() : AuthSessionService.SupabaseServiceRoleKey;
        string baseUrl = string.IsNullOrWhiteSpace(url) ? AuthSessionService.SupabaseUrl : url.Trim().TrimEnd('/');
        if (string.IsNullOrWhiteSpace(key) || string.IsNullOrWhiteSpace(baseUrl))
        {
            Console.WriteLine($"{tag} Supabase 주소와 비밀 키가 필요합니다 (SUPABASE_URL 또는 --url=, SUPABASE_SECRET_KEY 또는 --key-stdin).");
            return 1;
        }
        var storage = new SupabaseStorage(baseUrl, key);
        try
        {
            // Tournament maps must never be readable by anyone with the link: refuse a bucket that is public.
            var before = storage.BucketVisibility(Bucket);
            if (before.Exists && before.Public != false)
            {
                Console.WriteLine(before.Public == true
                    ? $"{tag} 버킷 {Bucket}이 공개로 설정되어 있어 아무것도 올리지 않았습니다. Supabase에서 비공개로 바꾸거나 지운 뒤 다시 실행하세요."
                    : $"{tag} 버킷 {Bucket}의 공개 여부를 알 수 없어(public 필드 없음) 아무것도 올리지 않았습니다.");
                return 2;
            }
            storage.EnsurePrivateBucket(Bucket);
            var after = storage.BucketVisibility(Bucket);
            if (!after.Exists || after.Public != false)
            {
                Console.WriteLine($"{tag} 버킷 {Bucket}이 비공개인지 확인하지 못해 아무것도 올리지 않았습니다.");
                return 2;
            }
        }
        catch (Exception ex)
        {
            Console.WriteLine($"{tag} Supabase에 연결하지 못했습니다 (주소와 비밀 키를 확인하세요): {ex.Message}");
            return 1;
        }

        Dictionary<string, (long? Size, string? ETag)> there;
        try { there = storage.ListObjects(Bucket, Folder); }
        catch (Exception ex)
        {
            Console.WriteLine($"{tag} Storage의 파일 목록을 읽지 못해 모두 다시 올립니다: {ex.Message}");
            there = new();
        }
        int done = 0, sent = 0, skipped = 0;
        var sw = System.Diagnostics.Stopwatch.StartNew();
        foreach (var u in uploads)
        {
            byte[] bytes = File.ReadAllBytes(u.Path);
            if (SameAsStored(there, u.Key, bytes)) skipped++;
            else
            {
                if (!UploadWithRetry(storage, u.Key, bytes, "application/octet-stream", u.Label, out string? error))
                {
                    Console.WriteLine($"{tag} {u.Label}을(를) 올리지 못해 멈췄습니다: {error}");
                    Console.WriteLine($"{tag} 여기까지 {done}/{uploads.Count}개 (올림 {sent}, 같은 파일이라 건너뜀 {skipped}). 목록은 올리지 않았으니 서버는 전의 풀을 계속 씁니다. 다시 실행하면 이어서 올립니다.");
                    return 3;
                }
                sent++;
            }
            done++;
            if (done % 50 == 0 || done == uploads.Count)
                Console.WriteLine($"{tag} {done}/{uploads.Count} (올림 {sent}, 같은 파일이라 건너뜀 {skipped}, {sw.Elapsed.TotalSeconds:0}초)");
        }
        // The catalog goes last, so a server never lists a map that is not uploaded yet.
        string catalogKey = $"{Folder}/{BaseMapCatalog.CatalogFileName}";
        if (!SameAsStored(there, catalogKey, catalogBytes)
            && !UploadWithRetry(storage, catalogKey, catalogBytes, "application/json", BaseMapCatalog.CatalogFileName, out string? catError))
        {
            Console.WriteLine($"{tag} 목록(catalog.json)을 올리지 못했습니다: {catError}. 맵과 지형 파일은 올라갔으니 다시 실행하면 목록만 올립니다.");
            return 3;
        }
        Console.WriteLine($"{tag} 끝: 맵 {maps.Count}개, 지형 파일 {withLayers.Count}개, 목록 1개 (새로 올림 {sent}, 같은 파일이라 건너뜀 {skipped}).");
        return 0;
    }

    /// <summary>Storage already holds these bytes: same size and an eTag that is their MD5 (a file sent in one piece).</summary>
    private static bool SameAsStored(Dictionary<string, (long? Size, string? ETag)> there, string key, byte[] bytes)
    {
        string name = key[(key.LastIndexOf('/') + 1)..];
        if (!there.TryGetValue(name, out var meta) || meta.Size != bytes.LongLength || string.IsNullOrEmpty(meta.ETag)) return false;
        string etag = meta.ETag.Trim().Trim('"');
        return etag.Length == 32 && etag.Equals(Convert.ToHexString(MD5.HashData(bytes)), StringComparison.OrdinalIgnoreCase);
    }

    private static bool UploadWithRetry(SupabaseStorage storage, string key, byte[] bytes, string contentType, string label, out string? error)
    {
        error = null;
        for (int attempt = 1; attempt <= 3; attempt++)
        {
            try
            {
                storage.Upload(Bucket, key, bytes, contentType);
                return true;
            }
            catch (Exception ex) when (ex is System.Net.Http.HttpRequestException or TaskCanceledException or IOException)
            {
                error = ex.Message;
                if (attempt < 3)
                {
                    Console.WriteLine($"[맵 풀 올리기] {label} 올리기 실패 ({attempt}/3), 잠시 뒤 다시 합니다: {ex.Message}");
                    System.Threading.Thread.Sleep(attempt * 1000);
                }
            }
        }
        return false;
    }
}
