using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;

namespace ScxTool;

// T144: the tournament scenario type: /api/tournament/start, /api/tournament/state, /api/tournament/report,
// /api/tournament/build// (docs/TOURNAMENT_SCENARIO.md 13). The war campaign endpoints never read a tournament.
public static partial class CampaignServer
{
    private static bool HandleTournamentRoutes(RequestScope r)
    {
        var (ctx, workspaceRoot, _, _, _, replaysDir, path, method, userId, _, settings, lastReplayPath, _, _) = r;
        if (!path.StartsWith("/api/tournament/", StringComparison.Ordinal)) return false;

        if (method == "GET" && path == "/api/tournament/state")
        {
            string id = StrategicMapEngine.SanitizeId(QueryValue(ctx, "scenarioId"));
            var def = TournamentRepository.Load(workspaceRoot, id);
            if (def == null) { TournamentNotFound(ctx, id); return true; }
            var state = TournamentRepository.LoadState(workspaceRoot, def.Id, userId);
            WriteJson(ctx.Response, 200, new { ok = true, hasProgress = state != null, tournament = TournamentView(def, state) });
            return true;
        }

        if (method == "POST" && path == "/api/tournament/start")
        {
            if (RefuseWithoutLogin(ctx, userId)) return true;
            var body = ReadBodyObject(ctx);
            string id = StrategicMapEngine.SanitizeId(body["scenarioId"]?.ToString());
            var def = TournamentRepository.Load(workspaceRoot, id);
            if (def == null) { TournamentNotFound(ctx, id); return true; }
            string race = TournamentRace(body["race"]?.ToString());
            var route = def.RouteFor(race);
            if (route == null)
            {
                WriteJson(ctx.Response, 400, new { ok = false, code = "race_not_playable", error = $"{def.Name}에서 고를 수 없는 종족입니다: {body["race"]}" });
                return true;
            }
            var now = DateTime.UtcNow.ToString("o");
            var state = new TournamentState
            {
                ScenarioId = def.Id, Race = race, Player = route.Player, StartedAtUtc = now,
                CurrentMatchId = route.Matches[0].Id,
                Matches = route.Matches.Select(m => new TournamentMatchRecord { MatchId = m.Id }).ToList()
            };
            var aiRes = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, AiRuntimePolicy.Charge.Mission);
            var built = BuildTournamentMatch(r, def, route, state, route.Matches[0], aiRes);
            if (built.Error != null) { WriteJson(ctx.Response, built.Status, built.Error); return true; }
            state.CurrentMission = built.Mission;
            TournamentRepository.SaveState(workspaceRoot, state, userId);
            aiRes.CommitMission();
            Console.WriteLine($"[대회] 시작: {def.Id} {race} {route.Player} | 첫 경기 {route.Matches[0].Id} | 브리핑 {built.Mission!.Briefing.Source} | {built.Ai?.Note}");
            WriteJson(ctx.Response, 200, TournamentAnswer("started", def, state, aiRes, built.Ai, null));
            return true;
        }

        if (method == "POST" && path == "/api/tournament/report")
        {
            if (RefuseWithoutLogin(ctx, userId)) return true;
            var body = ReadBodyObject(ctx);
            string id = StrategicMapEngine.SanitizeId(body["scenarioId"]?.ToString() ?? QueryValue(ctx, "scenarioId"));
            var def = TournamentRepository.Load(workspaceRoot, id);
            if (def == null) { TournamentNotFound(ctx, id); return true; }
            var state = TournamentRepository.LoadState(workspaceRoot, def.Id, userId);
            var route = state == null ? null : def.RouteFor(state.Race);
            var match = route?.Matches.FirstOrDefault(m => m.Id == state!.CurrentMatchId);
            if (state == null || route == null)
            {
                WriteJson(ctx.Response, 404, new { ok = false, code = "no_progress", error = "진행 중인 대회가 없습니다. 먼저 대회를 시작해 주세요." });
                return true;
            }
            if (state.Champion || match == null)
            {
                WriteJson(ctx.Response, 409, new { ok = false, code = "tournament_finished", error = "이미 우승한 대회입니다. 처음부터 다시 하려면 초기화해 주세요.", tournament = TournamentView(def, state) });
                return true;
            }
            if (state.CurrentMission == null)
            {
                // the last build failed (13.5): the match is made again with /api/tournament/build, never reported without a mission
                WriteJson(ctx.Response, 409, new { ok = false, code = "no_mission", error = "이 경기의 미션이 아직 없습니다. 경기를 다시 만들어 주세요.", tournament = TournamentView(def, state) });
                return true;
            }
            string outcome = (body["outcome"]?.ToString() ?? "").Trim().ToLowerInvariant();
            if (outcome is not ("victory" or "defeat"))
            {
                WriteJson(ctx.Response, 400, new { ok = false, code = "bad_outcome", error = "결과는 victory 또는 defeat여야 합니다." });
                return true;
            }
            bool debugWin = string.Equals(QueryValue(ctx, "debugWin"), "true", StringComparison.OrdinalIgnoreCase);
            if (debugWin && !_debugMode)
            {
                WriteJson(ctx.Response, 403, new { ok = false, error = "디버깅 모드(-debug=True)에서만 사용할 수 있습니다." });
                return true;
            }
            var rec = ReadMatchReplay(workspaceRoot, userId, def.Id, body, debugWin, lastReplayPath, replaysDir, state.CurrentMission?.GeneratedAtUtc, match.Id);
            if (rec.Error != null) { WriteJson(ctx.Response, rec.Status, rec.Error); return true; }

            string now = DateTime.UtcNow.ToString("o");
            state.History.Add(new TournamentHistoryEntry { MatchId = match.Id, Outcome = outcome, AtUtc = now, Duration = rec.Duration, Apm = rec.Apm, Source = rec.Source });
            var record = state.Record(match.Id);
            if (outcome == "defeat")
            {
                // the same match again: same mission file and briefing, no AI call, nothing counted (as a war mission's retry)
                record.Losses++;
                TournamentRepository.SaveState(workspaceRoot, state, userId);
                WriteJson(ctx.Response, 200, TournamentAnswer("retry", def, state, null, null, rec));
                return true;
            }

            record.Wins = 1;
            record.WonAtUtc = now;
            int idx = route.Matches.FindIndex(m => m.Id == match.Id);
            if (idx == route.Matches.Count - 1)
            {
                state.Champion = true;
                state.ChampionAtUtc = now;
                state.CurrentMatchId = null;
                state.CurrentMission = null;
                TournamentRepository.SaveState(workspaceRoot, state, userId);
                Console.WriteLine($"[대회] 우승: {def.Id} {state.Race} {state.Player}");
                WriteJson(ctx.Response, 200, TournamentAnswer("champion", def, state, null, null, rec));
                return true;
            }
            var next = route.Matches[idx + 1];
            state.CurrentMatchId = next.Id;
            var aiRes = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, AiRuntimePolicy.Charge.Mission);
            var built = BuildTournamentMatch(r, def, route, state, next, aiRes);
            if (built.Error != null)
            {
                // the win is kept; the next match is made again with /api/tournament/build (phase "needs_mission")
                state.CurrentMission = null;
                TournamentRepository.SaveState(workspaceRoot, state, userId);
                WriteJson(ctx.Response, built.Status, built.Error);
                return true;
            }
            state.CurrentMission = built.Mission;
            TournamentRepository.SaveState(workspaceRoot, state, userId);
            aiRes.CommitMission();
            Console.WriteLine($"[대회] {match.Id} 승리 → 다음 경기 {next.Id} | 브리핑 {built.Mission!.Briefing.Source} | {built.Ai?.Note}");
            WriteJson(ctx.Response, 200, TournamentAnswer("next_match", def, state, aiRes, built.Ai, rec));
            return true;
        }

        if (method == "POST" && path == "/api/tournament/build")
        {
            // only when the progress has no mission (the last build failed); a mission that exists is never made again,
            // so this is no way to spend more of the day's missions on the same match (13.5)
            if (RefuseWithoutLogin(ctx, userId)) return true;
            var body = ReadBodyObject(ctx);
            string id = StrategicMapEngine.SanitizeId(body["scenarioId"]?.ToString() ?? QueryValue(ctx, "scenarioId"));
            var def = TournamentRepository.Load(workspaceRoot, id);
            if (def == null) { TournamentNotFound(ctx, id); return true; }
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
            if (state.CurrentMission != null)
            {
                WriteJson(ctx.Response, 409, new { ok = false, code = "mission_exists", error = "이 경기의 미션이 이미 있습니다.", tournament = TournamentView(def, state) });
                return true;
            }
            var aiRes = AiRuntimePolicy.Resolve(ctx.Request, settings, userId, AiRuntimePolicy.Charge.Mission);
            var built = BuildTournamentMatch(r, def, route, state, match, aiRes);
            if (built.Error != null) { WriteJson(ctx.Response, built.Status, built.Error); return true; }
            state.CurrentMission = built.Mission;
            TournamentRepository.SaveState(workspaceRoot, state, userId);
            aiRes.CommitMission();
            Console.WriteLine($"[대회] 경기 다시 만들기: {def.Id} {match.Id} | 브리핑 {built.Mission!.Briefing.Source} | {built.Ai?.Note}");
            WriteJson(ctx.Response, 200, TournamentAnswer("rebuilt", def, state, aiRes, built.Ai, null));
            return true;
        }

        WriteJson(ctx.Response, 404, new { ok = false, error = "없는 대회 주소입니다." });
        return true;
    }

    private static void TournamentNotFound(HttpContext ctx, string id) =>
        WriteJson(ctx.Response, 404, new { ok = false, code = "tournament_not_found", error = $"대회 시나리오를 찾을 수 없습니다: {id}" });

    private static JsonObject ReadBodyObject(HttpContext ctx)
    {
        try
        {
            using var reader = new StreamReader(ctx.Request.Body, Encoding.UTF8);
            string raw = reader.ReadToEnd();
            return string.IsNullOrWhiteSpace(raw) ? new JsonObject() : JsonNode.Parse(raw)?.AsObject() ?? new JsonObject();
        }
        catch (JsonException) { return new JsonObject(); }
    }

    private static string TournamentRace(string? raw) => (raw ?? "").Trim().ToLowerInvariant() switch
    {
        "terran" => "Terran",
        "zerg" => "Zerg",
        "protoss" => "Protoss",
        _ => ""
    };

    private sealed record TournamentBuild(TournamentMissionRuntime? Mission, TournamentBriefing.Result? Ai, int Status = 200, object? Error = null);

    /// <summary>A match's mission file (LadderMatch on the tournament's own map) and its briefing.</summary>
    private static TournamentBuild BuildTournamentMatch(RequestScope r, TournamentDefinition def, TournamentRoute route, TournamentState state,
        TournamentMatch match, AiRuntimePolicy.EffectiveAiResolution aiRes)
    {
        string ws = r.WorkspaceRoot;
        var found = TournamentRepository.FindMap(ws, def, match.Map);
        bool simulated = found == null;
        if (simulated && !_debugMode)
        {
            aiRes.FinishMission(false);
            return new(null, null, 500, new { ok = false, code = "tournament_map_missing", error = $"대회 맵 파일이 없습니다: {def.Map(match.Map)?.Name ?? match.Map} (scenarios/{def.Id}/maps/)" });
        }

        var sw = Stopwatch.StartNew();
        var ai = TournamentBriefing.Generate(aiRes.Settings, TournamentBriefing.For(def, route, state.Race, match, state.Won));
        // one of the day's missions counts only when the AI's lines went in (as a war mission's script, T106)
        aiRes.FinishMission(ai.Briefing.Source == TournamentBriefing.SourceAi, ai.ErrorKind);
        long briefingMs = sw.ElapsedMilliseconds;

        int idx = route.Matches.IndexOf(match);
        string fileName = $"SL{idx + 1:D2}_{PascalWord(state.Race, "Terran")}_{PascalWord(match.Stage, "Match")}.scx";
        string title = $"{def.Tournament.Name} {match.StageName}{(match.Set is int s ? $" {s}세트" : "")}";
        int builtLevel = Math.Clamp(match.Strength.Tier, 1, LadderMatch.MaxLevel);
        var mission = new TournamentMissionRuntime
        {
            MatchId = match.Id, FileName = fileName, Simulated = simulated, BuiltLevel = builtLevel,
            BaseMap = found?.File ?? "", GeneratedAtUtc = DateTime.UtcNow.ToString("o"), Briefing = ai.Briefing
        };
        if (!simulated)
        {
            // T146: the computer types gg with the opponent's in-game id (its name when the data has none); the last match decides the title
            var who = new LadderMatch.Players(match.Opponent.Name, GameIdOrNull(def, match.Opponent.Name), route.Player, route.Matches[^1].Id == match.Id);
            // T158: units given to the computer at a game second from the match data (e.g. two Dropships at 8:00)
            var gifts = match.Strength.Gifts.Where(g => g.AtSeconds > 0 && g.UnitId is >= 0 and < 228 && g.Count > 0)
                .Select(g => new MissionSpecBuilder.GiftSpec { AtSeconds = (uint)g.AtSeconds, UnitId = (ushort)g.UnitId, Count = g.Count }).ToList();
            var spec = LadderMatch.Spec(found!.Value.File, fileName, title, state.Race, match.Start.Player, match.Opponent.Race, match.Start.Opponent, builtLevel, match.Strength.Style, who, gifts);
            spec.Briefing.Steps = TournamentBriefing.ToSteps(def, match, ai.Briefing);
            string? deployDir = null;
            if (!IsOnlineCloudMode)
            {
                string folder = ScenarioDeployFolder(null, def.Id);
                deployDir = TryEnsureDeployDir(r.Settings, GetDeployDir(r.Settings, folder), out string? warning);
                mission.DeployWarning = warning;
                if (deployDir != null) mission.DeployPath = Path.Combine(deployDir, fileName);
            }
            string buildDir = Path.Combine(ws, "output", "building", Guid.NewGuid().ToString("N"));
            try
            {
                var saved = Console.Out;
                string builtPath;
                Console.SetOut(TextWriter.Null);   // the builder's step log is long; the server log keeps one line
                try { (builtPath, _) = MissionSpecBuilder.BuildFromSpec(spec, found.Value.Dir, buildDir, randomizeCorners: false); }
                finally { Console.SetOut(saved); }
                if (deployDir != null) DeployedMissionLog.Deploy(ws, r.UserId, def.Id, deployDir, builtPath);
                mission.ScxSizeBytes = MirrorMissionToScenarioStore(ws, r.UserId, def.Id, builtPath, fileName);
            }
            catch (Exception ex) when (ex is not OutOfMemoryException)
            {
                // nothing is saved and the day's mission goes back; the win before it stays and the match can be built again (13.5)
                aiRes.FinishMission(false);
                Console.WriteLine($"[대회] 경기 미션 만들기 실패: {def.Id} {match.Id}: {ex.Message}");
                return new(null, null, 500, new { ok = false, code = "tournament_build_failed", error = $"경기 미션을 만들지 못했습니다: {ex.Message}" });
            }
            finally
            {
                try { if (Directory.Exists(buildDir)) Directory.Delete(buildDir, recursive: true); } catch { }
            }
            mission.DownloadUrl = BuildMissionDownloadUrl(def.Id, fileName);
        }
        else DebugLog($"[대회] 맵 파일이 없어 {match.Id}의 .scx 생성을 건너뜀 (디버그 모의)");
        Console.WriteLine($"[성능] 대회 경기 {def.Id} {match.Id} | 브리핑 {briefingMs}ms | 총 {sw.ElapsedMilliseconds}ms | {AiQualityLabel(aiRes.Settings)}");
        return new(mission, ai);
    }

    private sealed record MatchReplay(string Duration, double Apm, string Source, int Status = 200, object? Error = null);

    /// <summary>The match's record from a replay, as /api/complete-mission reads it (uploaded, the local last replay, or debugWin).</summary>
    private static MatchReplay ReadMatchReplay(string ws, string userId, string scenarioId, JsonObject body, bool debugWin, string lastReplayPath,
        string replaysDir, string? generatedAtUtc, string matchId)
    {
        if (debugWin)
            return new($"{Random.Shared.Next(7, 15):D2}:{Random.Shared.Next(0, 60):D2}", Math.Round(115 + Random.Shared.NextDouble() * 55, 1), "debug_simulated");
        string scReplays = StrategicMapEngine.GetStore(ws).GetReplaysDir(userId, scenarioId);
        Directory.CreateDirectory(scReplays);
        string savedPath = Path.Combine(scReplays, $"{matchId}_{Directory.GetFiles(scReplays, "*.rep").Length + 1:D2}.rep");
        string? b64 = body["replayBase64"]?.ToString();
        ReplayAnalyzer.ReplayReport rep;
        string source;
        if (!string.IsNullOrWhiteSpace(b64))
        {
            byte[] bytes;
            try { bytes = Convert.FromBase64String(b64); }
            catch (FormatException) { return new("", 0, "", 400, new { ok = false, error = "업로드된 리플레이 데이터(Base64)가 손상되었습니다." }); }
            if (bytes.Length < 16 || bytes.Length > 10 * 1024 * 1024)
                return new("", 0, "", 400, new { ok = false, error = "리플레이 파일 크기가 유효하지 않습니다 (최대 10MB)." });
            File.WriteAllBytes(savedPath, bytes);
            try { rep = ReplayAnalyzer.AnalyzeBytes(bytes, Path.GetFileName(body["replayFileName"]?.ToString() ?? "uploaded.rep")); }
            catch (Exception ex) { return new("", 0, "", 400, new { ok = false, error = $"업로드된 리플레이(.rep) 분석에 실패했습니다: {ex.Message}" }); }
            source = "uploaded_replay";
        }
        else
        {
            if (!File.Exists(lastReplayPath))
                return new("", 0, "", 404, new { ok = false, error = $"리플레이 파일을 찾을 수 없습니다: {lastReplayPath}" });
            if (DateTime.TryParse(generatedAtUtc, null, System.Globalization.DateTimeStyles.RoundtripKind, out var gen)
                && File.GetLastWriteTimeUtc(lastReplayPath) < gen.ToUniversalTime())
                return new("", 0, "", 409, new { ok = false, notPlayed = true, error = "아직 이 경기를 하지 않았습니다. 게임을 한 뒤 결과를 알려 주세요." });
            File.Copy(lastReplayPath, savedPath, overwrite: true);
            try { rep = ReplayAnalyzer.Analyze(savedPath); }
            catch (Exception ex) { return new("", 0, "", 400, new { ok = false, error = $"리플레이(.rep) 분석에 실패했습니다: {ex.Message}" }); }
            source = "replay";
        }
        return new(rep.DurationFormatted, rep.Players.FirstOrDefault()?.Apm ?? 0, source);
    }

    private static object TournamentAnswer(string action, TournamentDefinition def, TournamentState state, AiRuntimePolicy.EffectiveAiResolution? aiRes,
        TournamentBriefing.Result? ai, MatchReplay? rec) => new
    {
        ok = true,
        debug = _debugMode,
        action,
        tournament = TournamentView(def, state),
        duration = rec?.Duration,
        apm = rec?.Apm,
        source = rec?.Source,
        aiUsed = ai?.Briefing.Source == TournamentBriefing.SourceAi,
        aiProvider = ai?.Provider,
        aiModel = ai?.Model,
        aiNote = ai?.Note,
        aiMode = aiRes?.Mode,
        aiSource = aiRes?.AiSource,
        aiSourceReason = aiRes?.AiSourceReason,
        serverAi = aiRes?.ServerAi,   // T163
        aiQuotaExceeded = aiRes?.QuotaExceeded ?? false,
        aiNotice = aiRes?.Notice
    };

    /// <summary>The tournament as the screen reads it (13.2): the scenario, each race's path, and the progress with the bracket.</summary>
    internal static object TournamentView(TournamentDefinition def, TournamentState? state)
    {
        var info = def.Tournament;
        var route = state == null ? null : def.RouteFor(state.Race);
        object? progress = null;
        JsonObject? bracket = null;
        if (state != null && route != null)
        {
            var current = route.Matches.FirstOrDefault(m => m.Id == state.CurrentMatchId);
            string today = state.Champion ? info.Period.End : current?.History.Date ?? info.Period.End;
            var player = def.Players.GetValueOrDefault(state.Race);
            int ci = current == null ? route.Matches.Count : route.Matches.IndexOf(current);
            object Side(TournamentSide s) => new { name = s.Name, race = s.Race };
            object MapOf(string id) => new { id, name = def.Map(id)?.Name ?? id };
            progress = new
            {
                race = state.Race,
                player = player == null ? null : new { player.Name, player.Race, player.Handle, player.Seed },
                history = route.History,
                phase = state.Champion ? "champion" : state.CurrentMission == null ? "needs_mission" : "ready_to_play",
                currentMatchId = state.Champion ? null : state.CurrentMatchId,
                today,
                wins = route.Matches.Count(m => state.Won(m.Id)),
                totalMatches = route.Matches.Count,
                matches = route.Matches.Select((m, i) =>
                {
                    bool won = state.Won(m.Id), cur = !state.Champion && m.Id == state.CurrentMatchId;
                    bool open = won || cur;
                    var rec = state.Matches.FirstOrDefault(x => x.MatchId == m.Id);
                    return new
                    {
                        id = m.Id, stage = m.Stage, stageName = m.StageName, set = m.Set, date = m.History.Date,
                        status = won ? "won" : cur ? "current" : "upcoming",
                        opponent = open ? Side(m.Opponent) : null,
                        map = open ? MapOf(m.Map) : null,
                        historyKind = m.History.Kind,
                        realSeat = open ? m.History.RealSeat : null,
                        realRecord = won ? m.History.Note : null,
                        wins = rec?.Wins ?? 0,
                        losses = rec?.Losses ?? 0
                    };
                }).ToList(),
                currentMatch = current == null || state.Champion ? null : new
                {
                    id = current.Id, stageName = current.StageName, set = current.Set, date = current.History.Date,
                    opponent = Side(current.Opponent), map = MapOf(current.Map),
                    start = new { player = current.Start.Player, opponent = current.Start.Opponent },
                    strength = new { tier = current.Strength.Tier, style = current.Strength.Style, builtLevel = state.CurrentMission?.BuiltLevel ?? Math.Clamp(current.Strength.Tier, 1, LadderMatch.MaxLevel) },
                    attempt = (state.Matches.FirstOrDefault(x => x.MatchId == current.Id)?.Losses ?? 0) + 1,
                    matchArgs = MatchArgs(def, route, current),
                    mission = state.CurrentMission == null ? null : new
                    {
                        state.CurrentMission.FileName, state.CurrentMission.DownloadUrl, state.CurrentMission.ScxSizeBytes, state.CurrentMission.BaseMap,
                        state.CurrentMission.Simulated, state.CurrentMission.DeployPath, state.CurrentMission.DeployWarning, state.CurrentMission.GeneratedAtUtc
                    },
                    briefing = state.CurrentMission == null ? null : new
                    {
                        source = state.CurrentMission.Briefing.Source,
                        lines = state.CurrentMission.Briefing.Lines.Select(l =>
                        {
                            var c = def.Broadcast.Of(l.Who);
                            return new { who = l.Who, name = c.Name, role = c.Role, text = l.Text };
                        }).ToList(),
                        note = state.CurrentMission.Briefing.Note
                    }
                },
                ending = state.Champion ? new { text = route.Ending.Text, finePrint = route.Ending.FinePrint, art = def.EndingArt } : null,
                results = state.History
            };
            bracket = TournamentBracket.View(def, route, state.Won, state.Champion ? null : current?.BracketRef, today, state.Champion);
        }
        return new
        {
            scenarioId = def.Id,
            name = def.Name,
            subtitle = def.Subtitle,
            description = def.Description,
            status = def.Status,
            selectNote = def.SelectNote,
            // the bracket's race colors (T144 review 6): name, race and whether left out; never styles or results
            entrants = def.Entrants.Select(e => new { name = e.Name, race = e.Race, excluded = e.Excluded }).ToList(),
            info = new
            {
                name = info.Name, endingName = info.EndingName, period = info.Period, finalVenue = info.FinalVenue, loseRule = info.LoseRule,
                stages = info.Stages, maps = info.Maps.Select(m => new { m.Id, m.Name, m.Version }), styleNote = info.StyleNote
            },
            broadcast = new
            {
                caster = new { def.Broadcast.Caster.Name, def.Broadcast.Caster.Role },
                analyst = new { def.Broadcast.Analyst.Name, def.Broadcast.Analyst.Role },
                analyst2 = def.Broadcast.Analyst2 == null ? null : new { def.Broadcast.Analyst2.Name, def.Broadcast.Analyst2.Role },
                speakers = def.Broadcast.Speakers
            },
            races = def.PlayableRaces.Where(rc => def.Routes.ContainsKey(rc)).ToDictionary(rc => rc, rc =>
            {
                var rt = def.Routes[rc];
                var p = def.Players.GetValueOrDefault(rc);
                return (object)new
                {
                    player = p == null ? null : new { p.Name, p.Race, p.Handle, p.Seed },
                    history = rt.History,
                    story = rt.Story,
                    notice = rt.Notice
                };
            }),
            progress,
            bracket
        };
    }

    /// <summary>
    /// What the match mission takes for T146 (13.9): the two names, the opponent's in-game id (its gameId, else its
    /// name), and whether the match decides the title (the route's last one).
    /// </summary>
    internal static object MatchArgs(TournamentDefinition def, TournamentRoute route, TournamentMatch m) => new
    {
        playerName = route.Player,
        opponentName = m.Opponent.Name,
        opponentGameId = OpponentGameId(def, m.Opponent.Name),
        decidesTitle = route.Matches.Count > 0 && route.Matches[^1].Id == m.Id
    };

    internal static string OpponentGameId(TournamentDefinition def, string name) => GameIdOrNull(def, name) ?? name;

    /// <summary>The player's in-game id from the data (entrants[].gameId, else players[race].gameId), or null.</summary>
    internal static string? GameIdOrNull(TournamentDefinition def, string name)
    {
        string? id = def.Entrant(name)?.GameId ?? def.Players.Values.FirstOrDefault(p => p.Name == name)?.GameId;
        return string.IsNullOrWhiteSpace(id) ? null : id.Trim();
    }

    /// <summary>The tournaments for /api/scenarios (13.1): only those this server reads (the draft only while previewing).</summary>
    private static IEnumerable<object> TournamentListEntries(string workspaceRoot, string userId) =>
        TournamentRepository.List(workspaceRoot).Select(t =>
        {
            var st = TournamentRepository.LoadState(workspaceRoot, t.Id, userId);
            var rt = st == null ? null : t.RouteFor(st.Race);
            return (object)new
            {
                id = t.Id,
                name = t.Name,
                subtitle = t.Subtitle,
                description = t.Description,
                selectNote = t.SelectNote,
                type = TournamentRepository.TypeTournament,
                status = t.Status,
                playableRaces = t.PlayableRaces,
                matchCount = t.Routes.Values.Select(x => x.Matches.Count).DefaultIfEmpty(0).Max(),
                hasProgress = st != null,
                completed = st?.Champion == true,
                completedMissions = rt == null ? 0 : rt.Matches.Count(m => st!.Won(m.Id)),
                playerRace = st?.Race ?? ""
            };
        });
}
