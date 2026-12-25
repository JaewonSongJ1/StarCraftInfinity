using System;
using System.Net.Http;
using System.Text.RegularExpressions;
using System.Threading.Tasks;

namespace ScxTool;

/// <summary>
/// A failed AI call, sorted for the page (T107): the key is wrong, the account has no credit or hit its limit, the
/// model is not there, the provider could not be reached, or something else. The message never holds the key:
/// <see cref="From"/> takes it out of whatever the provider or the network said.
/// </summary>
public sealed class AiProviderException : Exception
{
    public const string InvalidKey = "invalid_key";
    public const string Quota = "quota";
    public const string ModelNotFound = "model_missing";
    public const string Network = "network";
    public const string Other = "error";
    /// <summary>T163: not sent: the server's AI budget for the day is spent.</summary>
    public const string ServerBudget = "server_budget";
    /// <summary>T163: not sent: the server's AI counts could not be read or written.</summary>
    public const string ServerUnavailable = "server_unavailable";

    /// <summary>invalid_key | quota | model_missing | network | error</summary>
    public string Kind { get; }
    /// <summary>The HTTP status, 0 when no answer came.</summary>
    public int Status { get; }

    public AiProviderException(string kind, int status, string message) : base(message)
    {
        Kind = kind;
        Status = status;
    }

    /// <summary>The kind of a provider's error answer, from its HTTP status and message.</summary>
    public static string Classify(int status, string message)
    {
        // The status decides when it is a clear one; the words only for the rest (Gemini answers a bad key with 400).
        if (status is 401 or 403) return InvalidKey;
        if (status is 402 or 429) return Quota;
        if (status == 404) return ModelNotFound;
        if (status >= 500) return Other;
        string m = message.ToLowerInvariant();
        if (m.Contains("api key not valid") || m.Contains("api_key_invalid") || m.Contains("invalid api key")
            || m.Contains("incorrect api key") || m.Contains("invalid x-api-key") || m.Contains("authentication"))
            return InvalidKey;
        if (m.Contains("insufficient") || m.Contains("quota") || m.Contains("credit balance") || m.Contains("billing")
            || m.Contains("resource_exhausted") || m.Contains("rate limit"))
            return Quota;
        if ((m.Contains("model") && (m.Contains("not found") || m.Contains("does not exist") || m.Contains("not_found"))))
            return ModelNotFound;
        return Other;
    }

    /// <summary>
    /// The same failure as a safe exception: its kind, and its message with the key (and anything shaped like a key)
    /// taken out, so it can go into the log, an error answer or the page.
    /// </summary>
    public static AiProviderException From(Exception ex, string? apiKey)
    {
        if (ex is AiProviderException ap)
            return ap.Message == Redact(ap.Message, apiKey) ? ap : new AiProviderException(ap.Kind, ap.Status, Redact(ap.Message, apiKey));
        string kind = ex is HttpRequestException { StatusCode: null } or TaskCanceledException or System.Net.Sockets.SocketException ? Network : Other;
        int status = ex is HttpRequestException { StatusCode: { } sc } ? (int)sc : 0;
        if (status > 0) kind = Classify(status, ex.Message);
        return new AiProviderException(kind, status, Redact(ex.Message, apiKey));
    }

    // Shapes of provider keys: Anthropic sk-ant-…, OpenAI/DeepSeek sk-…, Google AIza…
    private static readonly Regex KeyShape = new(@"(sk-ant-[A-Za-z0-9_\-]{8,}|sk-[A-Za-z0-9_\-*]{8,}|AIza[0-9A-Za-z_\-]{20,})", RegexOptions.Compiled);

    /// <summary>Text with the key, any 8+ character piece of it, and anything shaped like a key replaced by "[키]".</summary>
    public static string Redact(string? text, string? apiKey)
    {
        if (string.IsNullOrEmpty(text)) return text ?? "";
        string s = text;
        string key = (apiKey ?? "").Trim();
        if (key.Length > 0)
        {
            s = s.Replace(key, "[키]", StringComparison.Ordinal);
            // A provider may echo part of the key ("sk-abc…xyz"): any run of 8 of its characters goes too.
            if (key.Length >= 8)
                for (int i = 0; i + 8 <= key.Length; i++)
                {
                    string piece = key.Substring(i, 8);
                    if (s.Contains(piece, StringComparison.Ordinal)) s = s.Replace(piece, "[키]", StringComparison.Ordinal);
                }
        }
        return KeyShape.Replace(s, "[키]");
    }
}
