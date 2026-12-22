using System;
using System.Collections.Concurrent;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace ScxTool;

/// <summary>
/// Remembers AI region previews per player, so the same request (same city, turn and situation; the whole
/// request body is the key, like the client's own cache) does not call the AI again after a page reload or
/// from another device. In this instance's memory only: a restart just means one more AI call, and the
/// daily preview limit still bounds the cost. Only AI results are kept; template fallbacks are not.
/// </summary>
public static class PreviewCache
{
    private static readonly TimeSpan Lifetime = TimeSpan.FromHours(12);
    private const int MaxEntries = 20000;

    private sealed record Entry(AiMissionDirector.AiPreviewResult Result, DateTime StoredUtc);

    private static readonly ConcurrentDictionary<string, Entry> Entries = new(StringComparer.Ordinal);

    public static string KeyFor(string userId, AiMissionDirector.MissionPreviewRequest request)
    {
        string body = JsonSerializer.Serialize(request);
        string hash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(body)));
        return $"{LocalFileCampaignStore.SanitizeUserId(userId)}|{hash}";
    }

    public static AiMissionDirector.AiPreviewResult? Get(string key)
    {
        if (!Entries.TryGetValue(key, out var e)) return null;
        if (DateTime.UtcNow - e.StoredUtc <= Lifetime) return e.Result;
        Entries.TryRemove(key, out _);
        return null;
    }

    public static void Put(string key, AiMissionDirector.AiPreviewResult result)
    {
        if (!result.UsedAi) return;
        if (Entries.Count >= MaxEntries)
        {
            // Drop the oldest quarter rather than growing without bound.
            foreach (var old in Entries.OrderBy(kv => kv.Value.StoredUtc).Take(MaxEntries / 4).ToList())
                Entries.TryRemove(old.Key, out _);
        }
        Entries[key] = new Entry(result, DateTime.UtcNow);
    }
}
