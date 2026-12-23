using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace ScxTool;

/// <summary>
/// The characters' traits (T055 data, T056 reads it): scenarios/character_traits.json lists traits such as
/// "노련한 신중파", each with a personality, a speech style and what the character does in a conversation
/// (decides, objects, gives a wrong opinion and is corrected, ...). A briefing cast member names one or two by id
/// ("traits"). Without the file, or for an id it does not have, the member's own speechStyle and personality serve.
/// </summary>
public static class CharacterTraits
{
    public const string FileName = "character_traits.json";

    public sealed class Trait
    {
        public string Id { get; set; } = "";
        public string Name { get; set; } = "";
        public string Personality { get; set; } = "";
        public string SpeechStyle { get; set; } = "";
        public string ConversationRole { get; set; } = "";
        /// <summary>formal | informal: the default register of people with this trait (T063).</summary>
        public string SpeechRegister { get; set; } = "";
        public List<string> ConflictsWith { get; set; } = new();
    }

    private sealed class FileShape
    {
        public List<Trait>? Traits { get; set; }
    }

    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
        NumberHandling = JsonNumberHandling.AllowReadingFromString
    };

    private static readonly Dictionary<string, (DateTime Time, long Length, Dictionary<string, Trait> Map)> Cache = new();

    public static string? Locate(string? workspaceRoot = null)
    {
        var tries = new List<string>();
        if (!string.IsNullOrWhiteSpace(workspaceRoot)) tries.Add(Path.Combine(workspaceRoot, "scenarios", FileName));
        foreach (var start in new[] { Directory.GetCurrentDirectory(), AppContext.BaseDirectory })
            for (var d = new DirectoryInfo(start); d != null; d = d.Parent)
                tries.Add(Path.Combine(d.FullName, "scenarios", FileName));
        return tries.FirstOrDefault(File.Exists);
    }

    /// <summary>Every trait by id (empty without the file or when it cannot be read). The file is a list of traits, or {"traits": [...]}.</summary>
    public static IReadOnlyDictionary<string, Trait> Load(string? workspaceRoot = null)
    {
        string? path = Locate(workspaceRoot);
        if (path == null) return new Dictionary<string, Trait>();
        var info = new FileInfo(path);
        lock (Cache)
        {
            if (Cache.TryGetValue(info.FullName, out var hit) && hit.Time == info.LastWriteTimeUtc && hit.Length == info.Length) return hit.Map;
            var map = new Dictionary<string, Trait>(StringComparer.OrdinalIgnoreCase);
            try
            {
                string text = File.ReadAllText(path, Encoding.UTF8).TrimStart('\uFEFF');
                var list = text.TrimStart().StartsWith("[")
                    ? JsonSerializer.Deserialize<List<Trait>>(text, Json)
                    : JsonSerializer.Deserialize<FileShape>(text, Json)?.Traits;
                foreach (var t in list ?? new())
                    if (!string.IsNullOrWhiteSpace(t.Id)) map[t.Id.Trim()] = t;
            }
            catch (Exception ex) { Console.WriteLine($"[캐릭터성] {path}을(를) 읽지 못해 인물의 말투만 씁니다: {ex.Message}"); }
            Cache[info.FullName] = (info.LastWriteTimeUtc, info.Length, map);
            return map;
        }
    }

    /// <summary>The traits a member names that the file has, in its order.</summary>
    public static List<Trait> Resolve(IEnumerable<string>? ids, IReadOnlyDictionary<string, Trait> all) =>
        (ids ?? Enumerable.Empty<string>()).Select(id => all.TryGetValue((id ?? "").Trim(), out var t) ? t : null).Where(t => t != null).Cast<Trait>().ToList();

    /// <summary>Two members whose traits clash (one names the other's trait among its conflicts): a conversation with an argument.</summary>
    public static bool Clash(IEnumerable<Trait> a, IEnumerable<Trait> b)
    {
        var bi = b.Select(t => t.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var ai = a.Select(t => t.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
        return a.Any(t => t.ConflictsWith.Any(bi.Contains)) || b.Any(t => t.ConflictsWith.Any(ai.Contains));
    }
}
