using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;

namespace ScxTool;

/// <summary>
/// Small client for the Supabase Storage REST API (no packages): private buckets, upload, download,
/// list and delete, all with the server's secret key. Not tied to missions: the base-map pool (plan
/// P011) is meant to use it too. Object paths are "folder/folder/file"; each part is URL-escaped here.
/// </summary>
public sealed class SupabaseStorage
{
    private static readonly HttpClient Http = RequestTiming.Client(RequestTiming.SupabaseHandler, TimeSpan.FromSeconds(30));   // T181: one shared, timed pool
    private static readonly ConcurrentDictionary<string, bool> EnsuredBuckets = new(StringComparer.Ordinal);

    private readonly string _url;
    private readonly string _key;

    public SupabaseStorage(string supabaseUrl, string secretKey)
    {
        _url = supabaseUrl.Trim().TrimEnd('/');
        _key = secretKey.Trim();
    }

    private HttpRequestMessage Req(HttpMethod method, string relative, HttpContent? content = null)
    {
        var req = new HttpRequestMessage(method, $"{_url}/storage/v1/{relative}") { Content = content };
        req.Headers.Add("apikey", _key);
        // Same rule as the database client: new sb_secret_ keys go only in apikey; legacy JWT keys also as Bearer.
        if (!_key.StartsWith("sb_", StringComparison.OrdinalIgnoreCase))
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _key);
        return req;
    }

    private static string EscapePath(string objectPath) =>
        string.Join("/", objectPath.Split('/', StringSplitOptions.RemoveEmptyEntries).Select(Uri.EscapeDataString));

    private static StringContent Json(JsonNode body) => new(body.ToJsonString(), Encoding.UTF8, "application/json");

    /// <summary>Creates the bucket as private if it does not exist yet. Checked once per bucket per process.</summary>
    public void EnsurePrivateBucket(string bucket)
    {
        if (EnsuredBuckets.ContainsKey($"{_url}|{bucket}")) return;
        using (var get = Req(HttpMethod.Get, $"bucket/{Uri.EscapeDataString(bucket)}"))
        using (var res = Http.Send(get))
        {
            if (res.IsSuccessStatusCode)
            {
                EnsuredBuckets[$"{_url}|{bucket}"] = true;
                return;
            }
        }
        var body = new JsonObject { ["id"] = bucket, ["name"] = bucket, ["public"] = false };
        using var create = Req(HttpMethod.Post, "bucket", Json(body));
        using var created = Http.Send(create);
        string text = created.Content.ReadAsStringAsync().GetAwaiter().GetResult();
        // A bucket made by another instance meanwhile answers "already exists": that is fine.
        if (!created.IsSuccessStatusCode && !text.Contains("already exists", StringComparison.OrdinalIgnoreCase)
            && !text.Contains("Duplicate", StringComparison.OrdinalIgnoreCase))
            throw new HttpRequestException($"버킷 {bucket}을 만들지 못했습니다 ({(int)created.StatusCode}): {Trim(text)}");
        EnsuredBuckets[$"{_url}|{bucket}"] = true;
    }

    /// <summary>
    /// Whether the bucket exists and its "public" setting. Public is null ("unknown") when the answer has no
    /// boolean "public" field: callers must not take that for private (T025).
    /// </summary>
    public (bool Exists, bool? Public) BucketVisibility(string bucket)
    {
        using var get = Req(HttpMethod.Get, $"bucket/{Uri.EscapeDataString(bucket)}");
        using var res = Http.Send(get);
        if (res.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.BadRequest) return (false, null);
        if (!res.IsSuccessStatusCode)
            throw new HttpRequestException($"버킷 {bucket} 정보를 읽지 못했습니다 ({(int)res.StatusCode})");
        var node = JsonNode.Parse(res.Content.ReadAsStringAsync().GetAwaiter().GetResult());
        var field = node?["public"];
        return (true, field != null && field.GetValueKind() is System.Text.Json.JsonValueKind.True or System.Text.Json.JsonValueKind.False
            ? field.GetValue<bool>() : null);
    }

    public void Upload(string bucket, string objectPath, byte[] bytes, string contentType = "application/octet-stream")
    {
        var content = new ByteArrayContent(bytes);
        content.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        using var req = Req(HttpMethod.Post, $"object/{Uri.EscapeDataString(bucket)}/{EscapePath(objectPath)}", content);
        req.Headers.Add("x-upsert", "true");
        using var res = Http.Send(req);
        if (!res.IsSuccessStatusCode)
            throw new HttpRequestException($"Storage 업로드 실패 ({(int)res.StatusCode}): {Trim(res.Content.ReadAsStringAsync().GetAwaiter().GetResult())}");
    }

    /// <summary>
    /// T181: an upload into a private bucket that may not exist yet, without asking first: the bucket is made (private)
    /// only when the upload answers that it is missing, then the upload is tried once more. Saves the bucket check's
    /// round trip on the first upload of each server.
    /// </summary>
    public void UploadCreatingBucket(string bucket, string objectPath, byte[] bytes, string contentType = "application/octet-stream")
    {
        if (EnsuredBuckets.ContainsKey($"{_url}|{bucket}"))
        {
            Upload(bucket, objectPath, bytes, contentType);
            return;
        }
        try
        {
            Upload(bucket, objectPath, bytes, contentType);
        }
        catch (HttpRequestException ex) when (ex.Message.Contains("not found", StringComparison.OrdinalIgnoreCase))
        {
            EnsurePrivateBucket(bucket);
            Upload(bucket, objectPath, bytes, contentType);
        }
        EnsuredBuckets[$"{_url}|{bucket}"] = true;
    }

    /// <summary>The object's bytes, or null when it does not exist.</summary>
    public byte[]? Download(string bucket, string objectPath)
    {
        using var req = Req(HttpMethod.Get, $"object/{Uri.EscapeDataString(bucket)}/{EscapePath(objectPath)}");
        using var res = Http.Send(req);
        if (res.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.BadRequest) return null; // Storage answers 400 "Object not found"
        if (!res.IsSuccessStatusCode)
            throw new HttpRequestException($"Storage 다운로드 실패 ({(int)res.StatusCode})");
        return res.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult();
    }

    /// <summary>File names (not folders) directly inside a folder.</summary>
    public List<string> ListFiles(string bucket, string folder)
    {
        var body = new JsonObject { ["prefix"] = folder.Trim('/'), ["limit"] = 1000, ["offset"] = 0 };
        using var req = Req(HttpMethod.Post, $"object/list/{Uri.EscapeDataString(bucket)}", Json(body));
        using var res = Http.Send(req);
        if (!res.IsSuccessStatusCode)
            throw new HttpRequestException($"Storage 목록 조회 실패 ({(int)res.StatusCode})");
        var arr = JsonNode.Parse(res.Content.ReadAsStringAsync().GetAwaiter().GetResult())?.AsArray();
        var names = new List<string>();
        if (arr == null) return names;
        foreach (var item in arr)
        {
            // Folders come back with id = null.
            string? name = item?["name"]?.GetValue<string>();
            if (!string.IsNullOrEmpty(name) && item?["id"] != null && item["id"]!.GetValueKind() != System.Text.Json.JsonValueKind.Null)
                names.Add(name);
        }
        return names;
    }

    /// <summary>
    /// T175: the files directly inside a folder with their size and eTag (Storage gives the MD5 of a file sent in one
    /// piece as its eTag), page by page so a folder of more than one page is read whole.
    /// </summary>
    public Dictionary<string, (long? Size, string? ETag)> ListObjects(string bucket, string folder)
    {
        const int page = 1000;
        var result = new Dictionary<string, (long? Size, string? ETag)>(StringComparer.Ordinal);
        for (int offset = 0; ; offset += page)
        {
            var body = new JsonObject
            {
                ["prefix"] = folder.Trim('/'), ["limit"] = page, ["offset"] = offset,
                ["sortBy"] = new JsonObject { ["column"] = "name", ["order"] = "asc" }
            };
            using var req = Req(HttpMethod.Post, $"object/list/{Uri.EscapeDataString(bucket)}", Json(body));
            using var res = Http.Send(req);
            if (res.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.BadRequest) return result;   // no bucket yet
            if (!res.IsSuccessStatusCode)
                throw new HttpRequestException($"Storage 목록 조회 실패 ({(int)res.StatusCode})");
            var arr = JsonNode.Parse(res.Content.ReadAsStringAsync().GetAwaiter().GetResult())?.AsArray();
            if (arr == null || arr.Count == 0) return result;
            foreach (var item in arr)
            {
                string? name = item?["name"]?.GetValue<string>();
                if (string.IsNullOrEmpty(name) || item?["id"] == null || item["id"]!.GetValueKind() == System.Text.Json.JsonValueKind.Null) continue;
                var meta = item["metadata"];
                long? size = meta?["size"] is JsonValue sv && sv.TryGetValue<long>(out long s) ? s : null;
                string? etag = meta?["eTag"] is JsonValue ev && ev.TryGetValue<string>(out string? e) ? e : null;
                result[name] = (size, etag);
            }
            if (arr.Count < page) return result;
        }
    }

    public void Delete(string bucket, IEnumerable<string> objectPaths)
    {
        var list = objectPaths.ToList();
        if (list.Count == 0) return;
        var prefixes = new JsonArray();
        foreach (var p in list) prefixes.Add(p.Trim('/'));
        using var req = Req(HttpMethod.Delete, $"object/{Uri.EscapeDataString(bucket)}", Json(new JsonObject { ["prefixes"] = prefixes }));
        using var res = Http.Send(req);
        if (!res.IsSuccessStatusCode)
            throw new HttpRequestException($"Storage 삭제 실패 ({(int)res.StatusCode})");
    }

    private static string Trim(string s) => s.Length > 200 ? s[..200] : s;
}
