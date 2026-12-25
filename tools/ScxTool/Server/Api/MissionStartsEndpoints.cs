using System;
using System.Linq;

namespace ScxTool;

// Endpoint: /api/mission/new-starts (T182): the mission at hand made again with other starts, without a result reported.
public static partial class CampaignServer
{
    /// <summary>
    /// POST /api/mission/new-starts { scenarioId }: war and tournament alike. The current mission is made again with starts
    /// other than its last ones (a war mission from its saved spec, a match drawn anew); the record, the losses and the
    /// day's limit stay as they are and no AI is called. Answer { ok, newMission, message } with the war's worldState or
    /// the tournament's tournament (as their other answers); when it cannot be made again, newMission false, a plain
    /// reason, and the file as it was.
    /// </summary>
    private static bool HandleMissionStartsRoutes(RequestScope r)
    {
        var (ctx, workspaceRoot, _, statePath, _, _, path, method, userId, isLocalUser, settings, _, _, _) = r;
        if (!(method == "POST" && path == "/api/mission/new-starts")) return false;
        if (RefuseWithoutLogin(ctx, userId)) return true;
        var body = ReadBodyObject(ctx);
        string id = StrategicMapEngine.SanitizeId(body["scenarioId"]?.ToString() ?? QueryValue(ctx, "scenarioId"));

        var def = TournamentRepository.Load(workspaceRoot, id);
        if (def != null)
        {
            var state = TournamentRepository.LoadState(workspaceRoot, def.Id, userId);
            var route = state == null ? null : def.RouteFor(state.Race);
            if (state == null || route == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, code = "no_progress", error = "진행 중인 대회가 없습니다. 먼저 대회를 시작해 주세요." });
                return true;
            }
            var match = route.Matches.FirstOrDefault(m => m.Id == state.CurrentMatchId);
            if (state.Champion || match == null)
            {
                WriteJson(ctx.Response, 409, new { ok = false, code = "tournament_finished", error = "이미 우승한 대회입니다. 처음부터 다시 하려면 초기화해 주세요.", tournament = TournamentView(def, state) });
                return true;
            }
            if (state.CurrentMission == null)
            {
                WriteJson(ctx.Response, 409, new { ok = false, code = "no_mission", error = "이 경기의 미션이 아직 없습니다. 경기를 다시 만들어 주세요.", tournament = TournamentView(def, state) });
                return true;
            }
            var last = state.CurrentMission;
            var built = BuildTournamentMatch(r, def, route, state, match,
                (last.PlayerStart ?? match.Start.Player, last.OpponentStart ?? match.Start.Opponent));
            bool remade = built.Error == null && built.Mission != null;
            if (remade)
            {
                state.CurrentMission = built.Mission;
                TournamentRepository.SaveState(workspaceRoot, state, userId);
            }
            Console.WriteLine($"[자리 바꾸기] 대회 {def.Id} {match.Id}: {(remade ? $"{built.Mission!.PlayerStart}·{built.Mission.OpponentStart}" : "실패, 같은 파일")}");
            WriteJson(ctx.Response, 200, new
            {
                ok = true,
                newMission = remade,
                message = remade ? "같은 경기를 시작 위치만 바꿔 새로 만들었습니다. 새 파일로 해 주세요." : "이 경기는 지금 다시 만들 수 없습니다. 지금 파일로 해 주세요.",
                tournament = TournamentView(def, state)
            });
            return true;
        }

        var scDef = StrategicMapEngine.LoadScenario(workspaceRoot, id);
        if (scDef == null)
        {
            WriteJson(ctx.Response, 404, new { ok = false, error = $"시나리오를 찾을 수 없습니다: {id}" });
            return true;
        }
        var world = StrategicMapEngine.LoadWorldState(workspaceRoot, scDef.Id, userId);
        if (world?.CurrentMission == null || string.IsNullOrWhiteSpace(world.CurrentMission.FileName))
        {
            WriteJson(ctx.Response, 404, new { ok = false, code = "no_mission", error = "진행 중인 미션이 없습니다. 먼저 캠페인을 시작해 주세요." });
            return true;
        }
        if (world.CampaignPhase != "ready_to_play")
        {
            WriteJson(ctx.Response, 409, new { ok = false, code = "mission_done", error = "이 미션은 이미 끝났습니다. 다음 미션을 만들어 주세요.", worldState = world });
            return true;
        }
        var scForWorld = StrategicMapEngine.ForWorld(workspaceRoot, scDef, world);
        bool ok = TryRebuildMissionWithNewStarts(workspaceRoot, userId, settings, scForWorld, world, out string note);
        if (ok)
        {
            StrategicMapEngine.SaveWorldState(workspaceRoot, world, userId);
            if (isLocalUser) SyncLegacyStateJson(statePath, world);
        }
        Console.WriteLine($"[자리 바꾸기] {scDef.Id} {world.CurrentMission.Id}: {(ok ? "새로 만듦" : "같은 파일")} ({note})");
        WriteJson(ctx.Response, 200, new
        {
            ok = true,
            newMission = ok,
            message = ok
                ? "같은 미션을 시작 위치만 바꿔 새로 만들었습니다. 새 파일로 해 주세요."
                : "이 미션은 지금 다시 만들 수 없습니다(미션 정보나 기본 맵이 이 서버에 없음). 지금 파일로 해 주세요.",
            worldState = world
        });
        return true;
    }
}
