using System;
using System.Linq;
using System.Security.Cryptography;
using System.Text.Json.Nodes;

namespace ScxTool;

// T192: the victory code: four digits the mission file shows after the win, which the result must bring.
public static partial class CampaignServer
{
    /// <summary>A new code for a new mission file: 1000-9999, drawn at random.</summary>
    internal static int NewVictoryCode() => RandomNumberGenerator.GetInt32(1000, 10000);

    /// <summary>
    /// Whether winning the war's current mission surely ends the campaign, as the victory resolution decides it
    /// (VictoryResolver: a numeric mission limit that the win reaches). An infinite campaign, or a limit the mission does
    /// not reach, goes on. A limit changed after the file was made (scenario settings) cannot be known then: a mission
    /// made without a code is then taken without one, and one made with a code keeps it.
    /// </summary>
    internal static bool IsLastWarMission(CampaignWorldState world)
    {
        if (world.MissionLimit.Equals("infinite", StringComparison.OrdinalIgnoreCase)) return false;
        int? limit = StrategicMapEngine.ParseNumericLimit(world.MissionLimit);
        return limit.HasValue && world.CompletedMissions + 1 >= limit.Value;
    }

    /// <summary>The code for the war mission about to be made: none (0) for the campaign's last mission.</summary>
    internal static int WarVictoryCode(CampaignWorldState world) => IsLastWarMission(world) ? 0 : NewVictoryCode();

    /// <summary>What a mission's runtime keeps: the code only when a file showing it was made (none when simulated).</summary>
    internal static int? KeptVictoryCode(int code, bool fileMade) => fileMade && MissionSpecBuilder.IsVictoryCode(code) ? code : null;

    /// <summary>
    /// The refusal of a win that does not bring the mission's code, or null when it may go on: a mission with no code (the
    /// last one, one made before) takes any result, and so does debugWin (debug mode only, checked before). Nothing is read
    /// or changed here: the caller checks before it reads or keeps the replay. The code is never in the answer.
    /// </summary>
    internal static object? VictoryCodeRefusal(int? stored, JsonObject? body, bool debugWin)
    {
        if (debugWin || !MissionSpecBuilder.IsVictoryCode(stored ?? 0)) return null;
        string given = (body?["victoryCode"] is JsonValue v ? v.ToString() : "").Trim();
        if (given.Length == 0)
            return new { ok = false, code = "victory_code_required", error = "승리 코드를 입력해 주세요. 미션에서 이기면 게임 화면에 4자리 승리 코드가 나옵니다." };
        bool fourDigits = given.Length == 4 && given.All(char.IsAsciiDigit);
        if (!fourDigits || int.Parse(given) != stored)
            return new { ok = false, code = "bad_victory_code", error = "승리 코드가 맞지 않습니다. 게임 화면에 나온 4자리 숫자를 다시 확인해 주세요." };
        return null;
    }
}
