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
        var (ctx, workspaceRoot, _, _, _, _, path, method, userId, _, _, lastReplayPath, _, _) = r;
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
            var built = BuildTournamentMatch(r, def, route, state, route.Matches[0]);
            if (built.Error != null) { WriteJson(ctx.Response, built.Status, built.Error); return true; }
            state.CurrentMission = built.Mission;
            TournamentRepository.SaveState(workspaceRoot, state, userId);
            Console.WriteLine($"[대회] 시작: {def.Id} {race} {route.Player} | 첫 경기 {route.Matches[0].Id}");
            WriteJson(ctx.Response, 200, TournamentAnswer("started", def, state, null));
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
            // T186: only a win is reported; a lost match is just played again with the same file (nothing saved)
            if (outcome != "victory")
            {
                WriteJson(ctx.Response, 400, new { ok = false, code = "bad_outcome", error = "결과는 victory만 보고할 수 있습니다." });
                return true;
            }
            bool debugWin = string.Equals(QueryValue(ctx, "debugWin"), "true", StringComparison.OrdinalIgnoreCase);
            if (debugWin && !_debugMode)
            {
                WriteJson(ctx.Response, 403, new { ok = false, error = "디버깅 모드(-debug=True)에서만 사용할 수 있습니다." });
                return true;
            }
            // T192: the win brings the code the match showed after it, checked before the replay is read or kept
            if (VictoryCodeRefusal(state.CurrentMission.VictoryCode, body, debugWin) is { } codeRefusal)
            {
                WriteJson(ctx.Response, 400, codeRefusal);
                return true;
            }
            var rec = ReadMatchReplay(workspaceRoot, userId, def.Id, body, debugWin, lastReplayPath, state.CurrentMission?.GeneratedAtUtc, match.Id);
            if (rec.Error != null) { WriteJson(ctx.Response, rec.Status, rec.Error); return true; }

            string now = DateTime.UtcNow.ToString("o");
            state.History.Add(new TournamentHistoryEntry { MatchId = match.Id, Outcome = outcome, AtUtc = now, Duration = rec.Duration, Apm = rec.Apm, Source = rec.Source });
            var record = state.Record(match.Id);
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
                WriteJson(ctx.Response, 200, TournamentAnswer("champion", def, state, rec));
                return true;
            }
            var next = route.Matches[idx + 1];
            state.CurrentMatchId = next.Id;
            var built = BuildTournamentMatch(r, def, route, state, next);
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
            Console.WriteLine($"[대회] {match.Id} 승리 → 다음 경기 {next.Id}");
            WriteJson(ctx.Response, 200, TournamentAnswer("next_match", def, state, rec));
            return true;
        }

        if (method == "POST" && path == "/api/tournament/build")
        {
            // only when the progress has no mission (the last build failed); a mission that exists is never made again (13.5)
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
            var built = BuildTournamentMatch(r, def, route, state, match);
            if (built.Error != null) { WriteJson(ctx.Response, built.Status, built.Error); return true; }
            state.CurrentMission = built.Mission;
            TournamentRepository.SaveState(workspaceRoot, state, userId);
            Console.WriteLine($"[대회] 경기 다시 만들기: {def.Id} {match.Id}");
            WriteJson(ctx.Response, 200, TournamentAnswer("rebuilt", def, state, null));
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

    private sealed record TournamentBuild(TournamentMissionRuntime? Mission, int Status = 200, object? Error = null);

    /// <summary>
    /// T162: a match's mission spec: LadderMatch on the tournament's own map, the caster's one line as the briefing and the
    /// match's two objectives (TournamentBriefing), the gg with the opponent's id (T146), the data's gifts (T158). No AI.
    /// </summary>
    internal static MissionSpecBuilder.MissionSpec TournamentMatchSpec(TournamentDefinition def, TournamentRoute route, string race,
        TournamentMatch match, string baseMapFile, string fileName, (string Player, string Opponent)? starts = null)
    {
        var (playerStart, opponentStart) = starts ?? (match.Start.Player, match.Start.Opponent);
        string title = TournamentBriefing.MatchName(def, match);
        int builtLevel = Math.Clamp(match.Strength.Tier, 1, LadderMatch.MaxLevel);
        // T146: the computer types gg with the opponent's in-game id (its name when the data has none); the last match decides the title
        var who = new LadderMatch.Players(match.Opponent.Name, GameIdOrNull(def, match.Opponent.Name), route.Player, route.Matches[^1].Id == match.Id);
        // T158: units given to the computer at a game second from the match data (e.g. two Dropships at 8:00)
        var gifts = match.Strength.Gifts.Where(g => g.AtSeconds > 0 && g.UnitId is >= 0 and < 228 && g.Count > 0)
            .Select(g => new MissionSpecBuilder.GiftSpec { AtSeconds = (uint)g.AtSeconds, UnitId = (ushort)g.UnitId, Count = g.Count }).ToList();
        var spec = LadderMatch.Spec(baseMapFile, fileName, title, race, playerStart, match.Opponent.Race, opponentStart, builtLevel,
            match.Strength.Style, who, gifts, TournamentBriefing.Objectives(def, route, match, races: true), match.Strength.DropEverySeconds);
        spec.Briefing.Steps = TournamentBriefing.ToSteps(def, route, match);
        // T196: the game's map list shows the match's map and the match with its pairing; the opponent's strength stays in
        // the spec's description (and the log), out of the map
        spec.MapName = TournamentBriefing.MapName(def, match);
        spec.MapDescription = TournamentBriefing.MapDescription(def, route, match);
        return spec;
    }

    /// <summary>A match's mission file (LadderMatch on the tournament's own map) with its briefing; its starts drawn anew
    /// each time a file is made (T182).</summary>
    private static TournamentBuild BuildTournamentMatch(RequestScope r, TournamentDefinition def, TournamentRoute route, TournamentState state,
        TournamentMatch match)
    {
        var starts = TournamentStarts.Pick(def, match, Random.Shared);
        string ws = r.WorkspaceRoot;
        var found = TournamentRepository.FindMap(ws, def, match.Map);
        bool simulated = found == null;
        if (simulated && !_debugMode)
            return new(null, 500, new { ok = false, code = "tournament_map_missing", error = $"대회 맵 파일이 없습니다: {def.Map(match.Map)?.Name ?? match.Map} (scenarios/{def.Id}/maps/)" });

        var sw = Stopwatch.StartNew();

        int idx = route.Matches.IndexOf(match);
        string fileName = $"SL{idx + 1:D2}_{PascalWord(state.Race, "Terran")}_{PascalWord(match.Stage, "Match")}.scx";
        int builtLevel = Math.Clamp(match.Strength.Tier, 1, LadderMatch.MaxLevel);
        var mission = new TournamentMissionRuntime
        {
            MatchId = match.Id, FileName = fileName, Simulated = simulated, BuiltLevel = builtLevel,
            BaseMap = found?.File ?? "", GeneratedAtUtc = DateTime.UtcNow.ToString("o"),
            PlayerStart = starts.Player, OpponentStart = starts.Opponent
        };
        if (!simulated)
        {
            var spec = TournamentMatchSpec(def, route, state.Race, match, found!.Value.File, fileName, starts);
            // T192: a new file, a new code; none in the route's last match (the title: nothing follows it)
            spec.VictoryCode = route.Matches[^1].Id == match.Id ? 0 : NewVictoryCode();
            mission.VictoryCode = KeptVictoryCode(spec.VictoryCode, fileMade: true);
            mission.VictoryCodeCheck = VictoryCodeCheck.Of(mission.VictoryCode);   // T196: made once, kept with it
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
                string builtPath;
                // the builder's step log is long; the server log keeps one line (this request only: QuietConsole)
                using (QuietConsole.Begin()) (builtPath, _) = MissionSpecBuilder.BuildFromSpec(spec, found.Value.Dir, buildDir, randomizeCorners: false);
                if (deployDir != null) DeployedMissionLog.Deploy(ws, r.UserId, def.Id, deployDir, builtPath);
                mission.ScxSizeBytes = MirrorMissionToScenarioStore(ws, r.UserId, def.Id, builtPath, fileName);
            }
            catch (Exception ex) when (ex is not OutOfMemoryException)
            {
                // nothing is saved; the win before it stays and the match can be built again (13.5)
                Console.WriteLine($"[대회] 경기 미션 만들기 실패: {def.Id} {match.Id}: {ex.Message}");
                return new(null, 500, new { ok = false, code = "tournament_build_failed", error = $"경기 미션을 만들지 못했습니다: {ex.Message}" });
            }
            finally
            {
                try { if (Directory.Exists(buildDir)) Directory.Delete(buildDir, recursive: true); } catch { }
            }
            mission.DownloadUrl = BuildMissionDownloadUrl(def.Id, fileName);
        }
        else DebugLog($"[대회] 맵 파일이 없어 {match.Id}의 .scx 생성을 건너뜀 (디버그 모의)");
        Console.WriteLine($"[성능] 대회 경기 {def.Id} {match.Id} | 시작 {starts.Player}·상대 {starts.Opponent} | 총 {sw.ElapsedMilliseconds}ms");
        return new(mission);
    }

    private sealed record MatchReplay(string Duration, double Apm, string Source, int Status = 200, object? Error = null);

    /// <summary>The match's record from a replay, as /api/complete-mission reads it (uploaded, the local last replay, or debugWin).</summary>
    private static MatchReplay ReadMatchReplay(string ws, string userId, string scenarioId, JsonObject body, bool debugWin, string lastReplayPath,
        string? generatedAtUtc, string matchId)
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

    private static object TournamentAnswer(string action, TournamentDefinition def, TournamentState state, MatchReplay? rec) => new
    {
        ok = true,
        debug = _debugMode,
        action,
        tournament = TournamentView(def, state),
        duration = rec?.Duration,
        apm = rec?.Apm,
        source = rec?.Source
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
                    // T182: the starts of the file made (drawn each time); the data's in progress saved before
                    start = new { player = state.CurrentMission?.PlayerStart ?? current.Start.Player, opponent = state.CurrentMission?.OpponentStart ?? current.Start.Opponent },
                    strength = new { tier = current.Strength.Tier, style = current.Strength.Style, builtLevel = state.CurrentMission?.BuiltLevel ?? Math.Clamp(current.Strength.Tier, 1, LadderMatch.MaxLevel) },
                    attempt = (state.Matches.FirstOrDefault(x => x.MatchId == current.Id)?.Losses ?? 0) + 1,
                    matchArgs = MatchArgs(def, route, current),
                    mission = state.CurrentMission == null ? null : new
                    {
                        state.CurrentMission.FileName, state.CurrentMission.DownloadUrl, state.CurrentMission.ScxSizeBytes, state.CurrentMission.BaseMap,
                        state.CurrentMission.Simulated, state.CurrentMission.DeployPath, state.CurrentMission.DeployWarning, state.CurrentMission.GeneratedAtUtc,
                        state.CurrentMission.NeedsVictoryCode,   // T192: the result must bring the code the match shows after the win
                        state.CurrentMission.VictoryCodeCheck    // T196: for the page to check the code before it asks the server
                    },
                    // T162: what the mission's briefing shows, from the data (the same for every attempt)
                    briefing = state.CurrentMission == null ? null : new
                    {
                        line = TournamentBriefing.CasterLine(def, route, current),
                        objectives = TournamentBriefing.Objectives(def, route, current)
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

    /// <summary>The tournaments for /api/scenarios (13.1), with what the list is ordered by (T170).</summary>
    private static IEnumerable<(object Entry, string Id, int? Order, string? Status)> TournamentListEntries(string workspaceRoot, string userId) =>
        TournamentRepository.List(workspaceRoot).Select(t =>
        {
            var st = TournamentRepository.LoadState(workspaceRoot, t.Id, userId);
            var rt = st == null ? null : t.RouteFor(st.Race);
            return (Entry: (object)new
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
            }, t.Id, t.Order, (string?)t.Status);
        });
}
