using System;
using System.Collections.Concurrent;
using System.Collections.Generic;

namespace ScxTool;

// T194: one request at a time per user for the requests that make missions or move the progress.
public static partial class CampaignServer
{
    /// <summary>
    /// The requests that read the progress, then make a mission file or save the progress: two of them at once for the
    /// same user could write the file and the state in opposite orders (a victory code in the file that the state does not
    /// keep, T192 review). Reads (state, download) are never held back.
    /// </summary>
    internal static readonly HashSet<string> OneAtATimePaths = new(StringComparer.Ordinal)
    {
        "/api/start-campaign", "/api/generate-next-mission", "/api/switch-race", "/api/complete-mission",
        "/api/debug-simulate-win", "/api/reset-campaign", "/api/scenario-settings",
        "/api/tournament/start", "/api/tournament/report", "/api/tournament/build"
    };

    /// <summary>The users with such a request running now: an entry is added when it starts and removed when it ends, so
    /// the set holds only requests in flight (never one entry per user ever seen).</summary>
    private static readonly ConcurrentDictionary<string, byte> RequestsInFlight = new(StringComparer.Ordinal);

    private static string GateKey(string userId) => LocalFileCampaignStore.SanitizeUserId(userId);

    /// <summary>
    /// Takes the user's turn for a request of <see cref="OneAtATimePaths"/>, or false when one of theirs is still running
    /// (the caller answers 409 request_in_progress at once: no waiting, nothing read or changed). Other users never wait.
    /// A taken turn must be given back with <see cref="EndUserRequest"/> in a finally.
    /// </summary>
    internal static bool TryBeginUserRequest(string userId) => NoRequestGate || RequestsInFlight.TryAdd(GateKey(userId), 0);

    internal static void EndUserRequest(string userId) { if (!NoRequestGate) RequestsInFlight.TryRemove(GateKey(userId), out _); }

    /// <summary>Tests only (SCX_TEST_NO_REQUEST_GATE=1): no turns, as when one user's requests land on two server
    /// instances (the gate is per instance), so the tests of what must hold across instances (the day's AI count, T167)
    /// still send them at once.</summary>
    private static readonly bool NoRequestGate = Environment.GetEnvironmentVariable("SCX_TEST_NO_REQUEST_GATE") == "1";

    internal static object RequestInProgressAnswer() => new
    {
        ok = false,
        code = "request_in_progress",
        error = "앞의 요청을 아직 처리하고 있습니다. 끝난 뒤 다시 시도해 주세요."
    };
}
