using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;

namespace ScxTool;

/// <summary>
/// The official map pool for the online service (T022). Tournament maps are never in Git, so Cloud Run
/// cannot get them from the image: they live in the private Storage bucket "base-maps" under "official/"
/// (catalog.json plus the .scx files), put there by "ScxTool upload-map-pool --apply".
///
/// The server keeps the catalog on the instance disk and refreshes it every few minutes; a map file is
/// downloaded the first time a mission uses it and then served from disk. When the bucket has no pool or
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

    /// <summary>Makes sure a pool map is on the instance disk, downloading it the first time. False on failure.</summary>
    public static bool EnsureMap(string workspaceRoot, string file)
    {
        if (!IsSafeMapName(file)) return false;
        string dir = CacheDir(workspaceRoot);
        string path = Path.Combine(dir, Path.GetFileName(file));
        if (File.Exists(path)) return true;
        lock (Gate)
        {
            if (File.Exists(path)) return true;
            try
            {
                var storage = Storage();
                byte[]? bytes = storage?.Download(Bucket, $"{Folder}/{StorageKey(Path.GetFileName(file))}");
                if (bytes == null || bytes.Length == 0)
                {
                    Console.WriteLine($"[맵 풀] Storage에 맵 파일이 없습니다: {file}");
                    return false;
                }
                Directory.CreateDirectory(dir);
                WriteAtomically(path, bytes);
                Console.WriteLine($"[맵 풀] 맵 파일을 받아 디스크에 두었습니다: {file} ({bytes.Length:N0} bytes)");
                return true;
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[맵 풀] 맵 파일을 받지 못했습니다 ({file}): {ex.Message}");
                return false;
            }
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
    /// "ScxTool upload-map-pool <poolDir> [--apply]": without --apply only counts what would be uploaded;
    /// with it, puts catalog.json and every catalogued map into the private bucket (SUPABASE_URL and
    /// SUPABASE_SECRET_KEY from the environment). Returns the process exit code.
    /// </summary>
    public static int UploadCommand(string poolDir, bool apply)
    {
        string catalogPath = Path.Combine(poolDir, BaseMapCatalog.CatalogFileName);
        if (!File.Exists(catalogPath))
        {
            Console.WriteLine($"[맵 풀 올리기] {catalogPath}가 없습니다. 먼저 import-official-maps를 실행하세요.");
            return 1;
        }
        var catalog = BaseMapCatalog.Load(poolDir);
        var files = (catalog?.Maps ?? new()).Select(m => m.File).Where(f => IsSafeMapName(f) && File.Exists(Path.Combine(poolDir, f))).ToList();
        long bytes = files.Sum(f => new FileInfo(Path.Combine(poolDir, f)).Length) + new FileInfo(catalogPath).Length;
        Console.WriteLine($"[맵 풀 올리기] 버킷 {Bucket}/{Folder}: 맵 {files.Count}개 + catalog.json, 모두 {bytes:N0} bytes ({bytes / 1024.0 / 1024.0:0.0} MB)");
        var clash = files.GroupBy(StorageKey, StringComparer.OrdinalIgnoreCase).FirstOrDefault(g => g.Count() > 1);
        if (clash != null)
        {
            Console.WriteLine($"[맵 풀 올리기] 맵 {string.Join(", ", clash)}의 Storage 이름이 {clash.Key}로 같아 아무것도 올리지 않았습니다.");
            return 1;
        }
        if (!apply)
        {
            Console.WriteLine("[맵 풀 올리기] 확인 모드라 올리지 않았습니다. 올리려면 --apply를 붙이세요.");
            return 0;
        }
        var storage = Storage();
        if (storage == null)
        {
            Console.WriteLine("[맵 풀 올리기] SUPABASE_URL과 SUPABASE_SECRET_KEY가 필요합니다.");
            return 1;
        }
        // Tournament maps must never be readable by anyone with the link: refuse a bucket that is public.
        var before = storage.BucketVisibility(Bucket);
        if (before.Exists && before.Public != false)
        {
            Console.WriteLine(before.Public == true
                ? $"[맵 풀 올리기] 버킷 {Bucket}이 공개로 설정되어 있어 아무것도 올리지 않았습니다. Supabase에서 비공개로 바꾸거나 지운 뒤 다시 실행하세요."
                : $"[맵 풀 올리기] 버킷 {Bucket}의 공개 여부를 알 수 없어(public 필드 없음) 아무것도 올리지 않았습니다.");
            return 2;
        }
        storage.EnsurePrivateBucket(Bucket);
        var after = storage.BucketVisibility(Bucket);
        if (!after.Exists || after.Public != false)
        {
            Console.WriteLine($"[맵 풀 올리기] 버킷 {Bucket}이 비공개인지 확인하지 못해 아무것도 올리지 않았습니다.");
            return 2;
        }
        foreach (var f in files)
            storage.Upload(Bucket, $"{Folder}/{StorageKey(f)}", File.ReadAllBytes(Path.Combine(poolDir, f)));
        // The catalog goes last, so a server never lists a map that is not uploaded yet.
        storage.Upload(Bucket, $"{Folder}/{BaseMapCatalog.CatalogFileName}", File.ReadAllBytes(catalogPath), "application/json");
        Console.WriteLine($"[맵 풀 올리기] {files.Count}개 맵과 목록을 올렸습니다.");
        return 0;
    }
}
