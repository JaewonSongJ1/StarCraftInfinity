using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace ScxTool;

class Program
{
    static int Main(string[] args)
    {
        // UTF-8 output whatever the console code page (949 on Korean Windows, 65001, Linux): tests and the
        // Cloud Run log read one encoding (T029 review).
        try { Console.OutputEncoding = new UTF8Encoding(false); } catch (IOException) { /* no console */ }

        if (args.Length >= 1 && args[0] == "serve")
        {
            string envRoot = Environment.GetEnvironmentVariable("WORKSPACE_ROOT") ?? "";
            string root = args.Length >= 2 ? args[1] : (!string.IsNullOrWhiteSpace(envRoot) ? envRoot : Directory.GetCurrentDirectory());
            int envPort = int.TryParse(Environment.GetEnvironmentVariable("PORT"), out int ep) && ep > 0 ? ep : 5050;
            int port = args.Length >= 3 && int.TryParse(args[2], out int p) ? p : envPort;
            bool debugMode = args.Any(a =>
                string.Equals(a, "-debug", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(a, "--debug", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(a, "-debug=true", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(a, "--debug=true", StringComparison.OrdinalIgnoreCase));
            CampaignServer.Run(root, port, debugMode);
            return 0;
        }

        if (args.Length >= 2 && args[0] == "preview-base-map")
        {
            Console.Write(MapPreview.Render(args[1]));
            return 0;
        }

        if (args.Length >= 1 && args[0] == "catalog-base-maps")
        {
            string mapsDir = args.Length >= 2 ? args[1] : Path.Combine(Directory.GetCurrentDirectory(), "base_maps", "original");
            BaseMapCatalog.Write(mapsDir);
            return 0;
        }

        if (args.Length >= 1 && args[0] == "briefing-samples")
        {
            // T039 tests: conference samples for every scenario, race, mission type and meeting type.
            Console.OutputEncoding = new UTF8Encoding(false);
            Console.WriteLine(BriefingSamplesJson(args.Length >= 2 ? args[1] : Directory.GetCurrentDirectory()));
            return 0;
        }

        if (args.Length >= 9 && args[0] == "check-conference-script")
            return CheckConferenceScript(args);

        if (args.Length >= 9 && args[0] == "repair-conference-script")
            return CheckConferenceScript(args, repair: true);

        if (args.Length < 2)
        {
            Console.WriteLine("Usage:");
            Console.WriteLine("  ScxTool serve [workspaceRoot] [port]");
            Console.WriteLine("  ScxTool catalog-base-maps [mapsDir]");
            Console.WriteLine("  ScxTool import-official-maps <outDir> <list.json> [more lists ...]");
            Console.WriteLine("  ScxTool upload-map-pool [poolDir] [--apply] [--key-stdin] [--url=<SUPABASE_URL>]");
            Console.WriteLine("  ScxTool preview-base-map <file.scx>");
            Console.WriteLine("  ScxTool check-pool-missions <poolDir> [keepDir]");
            Console.WriteLine("  ScxTool check-mission <mission.scx> [baseMap.scx]");
            Console.WriteLine("  ScxTool build-spec <MissionSpec.json> [baseMapsDir] [outputDir] [wavDir] [deployDir]");
            Console.WriteLine("  ScxTool extract-tilesets <StarCraftDir> [outDir] [CascLib.dll]");
            Console.WriteLine("Inspection:");
            Console.WriteLine("  ScxTool verify <file.scx>");
            Console.WriteLine("  ScxTool dump-chk <file.scx> <out.chk>");
            Console.WriteLine("  ScxTool count-forces <mission.scx> [tier missionType [role]]");
            Console.WriteLine("  ScxTool placement-grid <map.scx>");
            Console.WriteLine("  ScxTool layers <map.scx> <outDir>   (terrain layers v2 + PNGs, outDir under work/)");
            Console.WriteLine("  ScxTool layers-info <map.layers>");
            Console.WriteLine("  ScxTool layers-check <map.scx>");
            Console.WriteLine("  ScxTool build-layers <poolDir> [--catalog]");
            Console.WriteLine("  ScxTool map-hashes <dir>");
            Console.WriteLine("  ScxTool resource-stats <dir> [out.csv]");
            Console.WriteLine("  ScxTool resource-sheet <dir> <names.txt> <out.html>");
            Console.WriteLine("  ScxTool terrain-stats <dir> [out.csv]");
            Console.WriteLine("  ScxTool terrain-sheet <dir> <names.txt> <out.html>");
            Console.WriteLine("  ScxTool briefing-order-map <poolDir> <baseMap> <outDir> [lines]");
            Console.WriteLine("For tests:");
            Console.WriteLine("  ScxTool briefing-samples [workspaceRoot]");
            Console.WriteLine("  ScxTool briefing-data <workspaceRoot> <scenarioId> lore|relation|cast ...");
            Console.WriteLine("  ScxTool check-conference-script <workspaceRoot> <scenarioId> <factionId> <missionType> <focus|-> <meeting> <relation> <script.json>");
            Console.WriteLine("  ScxTool repair-conference-script (same arguments: the server's mending first, then the check)");
            Console.WriteLine("  ScxTool pick-base-maps <mapsDir> <times> [missionType] [usedMaps] [tileset] [missionNumber] [missionLimit]");
            Console.WriteLine("  ScxTool preview-window <second,second,...>");
            Console.WriteLine("  ScxTool preview-window-pruned <anything>");
            Console.WriteLine("  ScxTool trigger-action-ids <anything>");
            Console.WriteLine("  ScxTool remove-scenario-folder <workspaceRoot> <deployDir>");
            Console.WriteLine("  ScxTool clip-title <text> <maxLen>");
            Console.WriteLine("  ScxTool data-values <workspaceRoot> <scenarioId> <factionId> [ownerFactionName]");
            Console.WriteLine("  ScxTool position-text <text> [placeName|placeName...]");
            Console.WriteLine("  ScxTool assault-order <line|line...>");
            Console.WriteLine("  ScxTool register-lines <formal|informal> <line|line...>");
            Console.WriteLine("  ScxTool time-digits <line|line...>");
            Console.WriteLine("  ScxTool paint-terrain <in.scx> <out.scx> <step>...");
            Console.WriteLine("  ScxTool make-legacy-map <in.scx> <out.scx>");
            return 1;
        }

        switch (args[0])
        {
            case "verify":
                VerifyMap(args[1], verbose: true);
                return 0;
            case "upload-map-pool":
                // ScxTool upload-map-pool <poolDir> [--apply] [--key-stdin] [--url=<SUPABASE_URL>]   (check mode unless --apply; T175)
                return OnlineMapPool.UploadCommand(args.Length >= 2 && !args[1].StartsWith("--") ? args[1]
                        : Path.Combine(Directory.GetCurrentDirectory(), "work", "base_maps", OfficialMapImporter.PoolFolderName),
                    args.Contains("--apply"), args.Contains("--key-stdin"),
                    args.FirstOrDefault(a => a.StartsWith("--url=", StringComparison.Ordinal))?["--url=".Length..]);
            case "import-official-maps":
            {
                // ScxTool import-official-maps <outDir> <list.json> [more lists ...]
                if (args.Length < 3 || !args.Skip(2).All(a => a.EndsWith(".json", StringComparison.OrdinalIgnoreCase)))
                {
                    Console.WriteLine("Usage: ScxTool import-official-maps <outDir> <official_maps_distinct.json> [community_maps_distinct.json ...]");
                    Console.WriteLine("  Each list (StarCraftInfinity-MapGenerator/data) names each map's zip, entry and SHA-256; only listed maps go in.");
                    Console.WriteLine("  The lists become one pool; a map an earlier list already brought (same SHA-256 or file name) is left out.");
                    return 1;
                }
                var rep = OfficialMapImporter.ImportFromLists(args.Skip(2).ToList(), args[1]);
                Console.WriteLine($"[공식 맵] 목록 {rep.Listed}개 → 가져온 맵 {rep.Imported}개 ({rep.ImportedBytes / 1024.0 / 1024.0:0.0} MB) | 등급 {string.Join(", ", rep.ImportedByTier.Select(k => $"{k.Key} {k.Value}"))}");
                foreach (var l in rep.Lists)
                    Console.WriteLine($"  {Path.GetFileName(l.List)}: 목록 {l.Listed}개 → {l.Imported}개");
                foreach (var kv in rep.RejectedByReason.OrderByDescending(k => k.Value))
                    Console.WriteLine($"  제외 {kv.Value,4}개: {kv.Key}");
                return 0;
            }
            case "pick-base-maps":
            {
                // ScxTool pick-base-maps <mapsDir> <times> [missionType] [usedMap,usedMap,...] [tileset] [missionNumber] [missionLimit] [missionRole] [island]
                // Picks a map that many times (fresh random each time) and prints JSON counts per map, for tests.
                var cat = BaseMapCatalog.Load(args[1]) ?? throw new InvalidOperationException("no catalog.json in " + args[1]);
                var files = Directory.GetFiles(args[1], "*.scx").Select(Path.GetFileName).Cast<string>().ToList();
                int times = int.Parse(args[2]);
                var used = args.Length >= 5 && args[4].Length > 0 ? args[4].Split(',').ToList() : new List<string>();
                var counts = new SortedDictionary<string, int>(StringComparer.Ordinal);
                for (int i = 0; i < times; i++)
                {
                    var picked = BaseMapCatalog.Pick(cat, files, new BaseMapCatalog.PickRequest
                    {
                        MissionType = args.Length >= 4 ? args[3] : null, UsedMaps = used, Tileset = args.Length >= 6 ? args[5] : null, MinPlayers = 3, Seed = i,
                        MissionNumber = args.Length >= 7 ? int.Parse(args[6]) : 0,
                        MissionLimit = args.Length >= 8 && int.TryParse(args[7], out int lim) ? lim : null,
                        MissionRole = args.Length >= 9 && args[8].Length > 0 ? args[8] : "normal",
                        NodeIsIsland = args.Length >= 10 && args[9] == "island"   // T137
                    });
                    if (picked != null) counts[picked.File] = counts.GetValueOrDefault(picked.File) + 1;
                }
                Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(counts));
                return 0;
            }
            case "ai-day":
            {
                // T163 tests: ScxTool ai-day <utc,utc,...> → the day the server's AI counts belong to at each UTC time
                // (the Korean date), and each kind's price in won for one call
                var days = args[1].Split(",").Select(x => AiRuntimePolicy.DayKeyOf(DateTime.Parse(x, System.Globalization.CultureInfo.InvariantCulture,
                    System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal)));
                Console.WriteLine(string.Join(",", days));
                Console.WriteLine(string.Join(",", new[] { ServerAiBudget.Mission, ServerAiBudget.TurnPlan, ServerAiBudget.Preview }
                    .Select(k => $"{k}={ServerAiBudget.PriceKrw(k).ToString("0.00", System.Globalization.CultureInfo.InvariantCulture)}")));
                return 0;
            }
            case "preview-window":
            {
                // T035 tests: ScxTool preview-window <second,second,...> → how many previews a fresh caller has made in
                // the last minute at each of those times (seconds from an arbitrary start)
                string who = "test:" + Guid.NewGuid().ToString("N");
                var counts = args[1].Split(",").Select(x => AiRuntimePolicy.CountPreviewInLastMinute(who, (long)(double.Parse(x, System.Globalization.CultureInfo.InvariantCulture) * TimeSpan.TicksPerSecond)));
                Console.WriteLine(string.Join(",", counts));
                return 0;
            }
            case "preview-window-pruned":
            {
                // T035 tests: ScxTool preview-window-pruned <anything> → a caller's counts at 0 s, at 61 s while the clean-up takes
                // its quiet window out just before the count, and at 62 s. The count at 61 s must not be lost: 1,1,2.
                string who = "test:" + Guid.NewGuid().ToString("N");
                long s = TimeSpan.TicksPerSecond;
                int a = AiRuntimePolicy.CountPreviewInLastMinute(who, 0);
                int b = AiRuntimePolicy.CountPreviewInLastMinute(who, 61 * s, () => AiRuntimePolicy.PrunePreviewWindows(61 * s));
                int c = AiRuntimePolicy.CountPreviewInLastMinute(who, 62 * s);
                Console.WriteLine($"{a},{b},{c}");
                return 0;
            }
            case "trigger-action-ids":
                // T035 tests: the action numbers the builder writes, so a wrong number (T032) is caught even for an
                // action no mission uses yet. ScxTool trigger-action-ids <anything>
                Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(new Dictionary<string, int>
                {
                    ["victory"] = TriggerAction.Victory().ActionType, ["defeat"] = TriggerAction.Defeat().ActionType,
                    ["wait"] = TriggerAction.Wait(1).ActionType, ["text"] = TriggerAction.DisplayText(1).ActionType,
                    ["centerView"] = TriggerAction.CenterView(1).ActionType, ["objectives"] = TriggerAction.SetMissionObjectives(1).ActionType,
                    ["countdown"] = TriggerAction.SetCountdownTimer(1).ActionType, ["resources"] = TriggerAction.SetResources(0, 1, 0).ActionType,
                    ["minimapPing"] = TriggerAction.MinimapPing(1).ActionType, ["createUnits"] = TriggerAction.CreateUnits(0, 0, 1, 1).ActionType,
                    ["alliance"] = TriggerAction.SetAllianceStatus(0, 1).ActionType, ["removeUnit"] = TriggerAction.RemoveUnit(0, 0).ActionType
                }));
                return 0;
            case "remove-scenario-folder":
                // T035 tests: ScxTool remove-scenario-folder <workspaceRoot> <deployDir> → prints the mission files deleted
                if (args.Length < 3) return 1;
                Console.WriteLine(DeployedMissionLog.RemoveScenarioFolder(args[1], args[2]));
                return 0;
            case "check-pool-missions":
                // ScxTool check-pool-missions <poolDir> [keepDir]
                return MissionCheck.CheckPoolCommand(args[1], args.Length >= 3 ? args[2] : null);
            case "briefing-data":
            {
                // T056 tests: ScxTool briefing-data <workspaceRoot> <scenarioId> lore <budget>
                //   | relation <factionA> <factionB> <coalition true|false>   (with an empty diplomacy table)
                //   | cast <playerFactionId> <year|->                          (who may take part that year)
                //   | composition <world.json> <turns> [nodeId composition] [kin]   (T121: who each offer fights, turn by turn)
                if (args.Length < 4) return 1;
                Console.OutputEncoding = new UTF8Encoding(false);
                var sc = StrategicMapEngine.LoadScenario(args[1], args[2], bypassCache: true) ?? throw new ArgumentException("scenario " + args[2]);
                switch (args[3])
                {
                    case "lore":
                        Console.WriteLine(ScenarioLore.Load(args[1], sc.Id, int.Parse(args[4])));
                        return 0;
                    case "relation":
                        Console.WriteLine(BriefingDirector.EnemyRelation(new CampaignWorldState(), StrategicMapEngine.GetFaction(sc, args[4]),
                            StrategicMapEngine.GetFaction(sc, args[5]), args[6] == "true", sc.EnemyAlliances));
                        return 0;
                    case "cast":
                    {
                        var pFac = StrategicMapEngine.GetFaction(sc, args[4]);
                        int? year = args[5] == "-" ? null : int.Parse(args[5]);
                        var json = new System.Text.Json.Nodes.JsonObject();
                        foreach (var fac in sc.Factions)
                        {
                            if (fac.Id == pFac.Id) continue;
                            var cast = ConferenceDirector.BuildCast(sc, pFac.Race, pFac, fac, null, 0,
                                new ConferenceDirector.Defaults("사령부", 106, "영웅", 0), null, fac.Race, null, CharacterTraits.Load(args[1]), year);
                            json[fac.Id] = System.Text.Json.JsonSerializer.SerializeToNode(cast.Enemies1.Select(m => m.Name), Json);
                            json["adjutant"] = cast.Adjutant.Name;
                            json["allies"] = System.Text.Json.JsonSerializer.SerializeToNode(cast.Allies.Select(m => m.Name), Json);
                        }
                        Console.WriteLine(json.ToJsonString(Json));
                        return 0;
                    }
                    case "composition":
                    {
                        // The world's offers given a composition for <turns> turn numbers in a row (each its own seed),
                        // or with nodeId and composition the one offer forced (the debug server's debugComposition).
                        // "kin" last: as after T122 (turncoat sides on the map, MissionComposition.KinScxReady).
                        if (args[^1] == "kin") { MissionComposition.KinScxReady = true; args = args[..^1]; }
                        // "nokin" last (T122): as before T122, the switch off (the default is on since T122)
                        else if (args[^1] == "nokin") { MissionComposition.KinScxReady = false; args = args[..^1]; }
                        var readOpts = new System.Text.Json.JsonSerializerOptions { PropertyNameCaseInsensitive = true };
                        var world = System.Text.Json.JsonSerializer.Deserialize<CampaignWorldState>(File.ReadAllText(args[4], Encoding.UTF8), readOpts)
                            ?? throw new ArgumentException("world " + args[4]);
                        var plan = world.CurrentTurnPlan ?? throw new ArgumentException("no turn plan");
                        var turns = new System.Text.Json.Nodes.JsonArray();
                        int count = int.Parse(args[5]);
                        int firstTurn = world.TurnNumber;
                        for (int t = 0; t < count; t++)
                        {
                            // each turn from the world as saved (an offer decided last turn would look like a historical alliance)
                            world = System.Text.Json.JsonSerializer.Deserialize<CampaignWorldState>(File.ReadAllText(args[4], Encoding.UTF8), readOpts)!;
                            plan = world.CurrentTurnPlan!;
                            world.TurnNumber = firstTurn + t;
                            if (args.Length >= 8)
                            {
                                var offer = plan.MissionOffers.First(o => o.NodeId == args[6]);
                                MissionComposition.Force(sc, world, offer, args[7], DifficultyRules.Load(args[1]));
                            }
                            else MissionComposition.Apply(sc, world, plan, DifficultyRules.Load(args[1]));
                            turns.Add(new System.Text.Json.Nodes.JsonArray(plan.MissionOffers.Select(o => (System.Text.Json.Nodes.JsonNode?)new System.Text.Json.Nodes.JsonObject
                            {
                                ["nodeId"] = o.NodeId,
                                ["missionType"] = o.MissionType,
                                ["phase"] = MissionComposition.PhaseOf(world, o.MissionRole).ToString(),
                                ["composition"] = o.Composition,
                                ["enemyRace1"] = o.EnemyRace1,
                                ["enemyRace2"] = o.EnemyRace2,
                                ["enemyAlliedCoalition"] = o.EnemyAlliedCoalition,
                                ["allianceLabel"] = o.AllianceLabel,
                                ["overview"] = o.Overview,
                                ["slots"] = System.Text.Json.JsonSerializer.SerializeToNode(o.EnemySlots, Json),
                                ["sentence"] = MissionComposition.Sentence(o, MissionComposition.OwnerName(sc, world, o)),
                                ["lineup"] = MissionComposition.LineupForPrompt(sc, o, world.PlayerRace)
                            }).ToArray()));
                        }
                        Console.WriteLine(turns.ToJsonString(Json));
                        return 0;
                    }
                }
                return 1;
            }
            case "briefing-script-map":
                // T083: ScxTool briefing-script-map <poolDir> <baseMap> <outDir> <script.txt>: a mission with a written-out briefing script
                if (args.Length < 5) return 1;
                Console.OutputEncoding = new UTF8Encoding(false);
                return MissionCheck.BriefingScriptMapCommand(args[1], args[2], args[3], args[4]);
            case "dump-briefing":
            {
                // T083: ScxTool dump-briefing <map.scx|scm>: the briefing (MBRF) actions, one line each:
                // type, time, slot (group 1), number (group 2), modifier, wav and text strings
                Console.OutputEncoding = new UTF8Encoding(false);
                var bdoc = ChkDocument.Parse(MpqArchive.Open(args[1]).ReadFile(@"staredit\scenario.chk"));
                var bstr = StrxTable.Effective(bdoc);
                byte[] mbrf = bdoc.GetSectionData("MBRF") ?? Array.Empty<byte>();
                for (int t = 0; t + 2400 <= mbrf.Length; t += 2400)
                {
                    Console.WriteLine($"-- trigger {t / 2400}");
                    for (int i = 0; i < 64; i++)
                    {
                        int o = t + 320 + i * 32;
                        byte type = mbrf[o + 26];
                        if (type == 0) continue;
                        uint text = BitConverter.ToUInt32(mbrf, o + 4), wav = BitConverter.ToUInt32(mbrf, o + 8);
                        string s = text == 0 ? "" : (bstr.Get((int)text) ?? "").Replace("\r", " ").Replace("\n", " ");
                        Console.WriteLine($"{i,2} type={type} time={BitConverter.ToUInt32(mbrf, o + 12)} slot={BitConverter.ToUInt32(mbrf, o + 16)} num={BitConverter.ToUInt32(mbrf, o + 20)} unit={BitConverter.ToUInt16(mbrf, o + 24)} mod={mbrf[o + 27]} flags={mbrf[o + 28]} wav={(wav == 0 ? "" : bstr.Get((int)wav))} text={(s.Length > 50 ? s[..50] : s)}");
                    }
                }
                return 0;
            }
            case "briefing-order-map":
                // T056: ScxTool briefing-order-map <poolDir> <baseMap> <outDir> [lines]: a numbered briefing of the most lines (20 since T075) to play
                if (args.Length < 4) return 1;
                return MissionCheck.BriefingOrderMapCommand(args[1], args[2], args[3], args.Length >= 5 ? int.Parse(args[4]) : ConferenceDirector.MaxSpeechEvents);
            case "check-mission":
            {
                // ScxTool check-mission <mission.scx> [baseMap.scx]: what a player would miss (victory, briefing, texts)
                // and, with the tileset files, units on terrain they cannot stand on; with the base map, its players' units left in (T030)
                var problems = MissionCheck.Problems(args[1], args.Length >= 3 ? args[2] : null);
                Console.WriteLine(problems.Count == 0 ? "[미션 점검] 문제 없음" : "[미션 점검] " + string.Join("\n  ", problems));
                return problems.Count == 0 ? 0 : 1;
            }
            case "data-values":
            {
                // T067 tests: ScxTool data-values <workspaceRoot> <scenarioId> <factionId> [ownerFactionName]: what the
                // server reads from the scenario data (field hero, commander, list order, preview storyline rule)
                var sc = StrategicMapEngine.LoadScenario(args[1], args[2], bypassCache: true) ?? throw new ArgumentException("scenario " + args[2]);
                var fac = sc.Factions.First(f => f.Id == args[3]);
                var hero = HeroDefaults.For(fac, fac.Race);
                string vs = AiMissionDirector.PreviewVsDirective(sc, new AiMissionDirector.MissionPreviewRequest
                    { ScenarioId = sc.Id, PlayerRace = fac.Race, OwnerFactionName = args.Length >= 5 ? args[4] : "" }, out string ownerRace);
                Console.OutputEncoding = new UTF8Encoding(false);
                Console.WriteLine(new System.Text.Json.Nodes.JsonObject
                {
                    ["heroName"] = hero.Name, ["heroTitle"] = hero.Title, ["heroUnit"] = hero.Uid, ["heroHp"] = hero.Hp,
                    ["commander"] = HeroDefaults.CommanderLabel(sc, fac, fac.Race),
                    ["order"] = new System.Text.Json.Nodes.JsonArray(StrategicMapEngine.ListScenarioDefinitions(args[1], bypassCache: true)
                        .Select(s => (System.Text.Json.Nodes.JsonNode)s.Id).ToArray()),
                    ["previewVs"] = vs, ["ownerRace"] = ownerRace
                }.ToJsonString(new System.Text.Json.JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
                return 0;
            }
            case "assault-order":
                // T070 tests: ScxTool assault-order <line|line|...>: for each line, whether the checker reads it as a
                // wipe-out order in a mission that is not one (survival, resources, ally rescue), as "1" or "0"
                Console.OutputEncoding = new UTF8Encoding(false);
                Console.WriteLine(string.Concat(args[1].Split('|').Select(l => ConferenceDirector.IsAssaultOrder(l, false) ? '1' : '0')));
                return 0;
            case "register-lines":
                // T070 tests: ScxTool register-lines <formal|informal> <line|line|...>: built-in lines in that register
                Console.OutputEncoding = new UTF8Encoding(false);
                Console.WriteLine(string.Join("|", args[2].Split('|').Select(l => args[1] == "formal" ? ConferenceDirector.Polite(l) : ConferenceDirector.Plain(l))));
                return 0;
            case "start-layouts":
            {
                // T133 tests: ScxTool start-layouts <workspaceRoot> <scenarioId> <race> <count> [firstSeed] [continentIndex]:
                // one JSON line per seed (firstSeed, firstSeed+1, ...): {seed, kind, firstBattle, owners: {nodeId: factionId}}
                Console.OutputEncoding = new UTF8Encoding(false);
                var sc = StrategicMapEngine.LoadScenario(args[1], args[2], bypassCache: true) ?? throw new ArgumentException("scenario " + args[2]);
                string race = args[3];
                int count = int.Parse(args[4]);
                int first = args.Length >= 6 ? int.Parse(args[5]) : 1;
                int cont = args.Length >= 7 ? int.Parse(args[6]) : 0;
                var map = StrategicMapEngine.ScenarioForContinent(args[1], sc, cont);
                string fac = StrategicMapEngine.GetFactionForRace(sc, race).Id;
                for (int i = 0; i < count; i++)
                {
                    int seed = cont == 0 ? first + i : StrategicMapEngine.ContinentSeed(first + i, cont);
                    var (nodes, kind, fb) = StrategicMapEngine.PlanStart(sc, map, race, fac, seed, cont == 0);
                    var owners = new System.Text.Json.Nodes.JsonObject();
                    foreach (var n in nodes) owners[n.Id] = n.Owner;
                    Console.WriteLine(new System.Text.Json.Nodes.JsonObject { ["seed"] = seed, ["kind"] = kind, ["player"] = fac, ["firstBattle"] = fb, ["owners"] = owners }.ToJsonString());
                }
                return 0;
            }
            case "lineup-check":
                // T121 tests: ScxTool lineup-check <composition> <mustName|...> <sideA|sideB> <line|line|...>: the conference
                // problems of those lines on who the enemy sides are and how they stand (one per output line)
                Console.OutputEncoding = new UTF8Encoding(false);
                foreach (var problem in ConferenceDirector.LineupProblems(
                    new ConferenceDirector.Script { Events = args[4].Split('|').Select(l => new ConferenceDirector.Event { Type = "say", Ko = l }).ToList() },
                    new ConferenceDirector.Plan { Composition = args[1], MustName = args[2].Split('|', StringSplitOptions.RemoveEmptyEntries).ToList(), EnemySides = args[3].Split('|', StringSplitOptions.RemoveEmptyEntries).ToList() }))
                    Console.WriteLine(problem);
                return 0;
            case "time-digits":
                // T082 tests: ScxTool time-digits <line|line|...>: each line with its times in digits, as the checker leaves it
                Console.OutputEncoding = new UTF8Encoding(false);
                Console.WriteLine(string.Join("|", args[1].Split('|').Select(l => KoreanNumbers.Digits(l, out _))));
                return 0;
            case "position-text":
            {
                // T067 tests: ScxTool position-text <text> [placeName|placeName...]: the one position-text definition
                var names = args.Length >= 3 ? args[2].Split('|', StringSplitOptions.RemoveEmptyEntries) : Array.Empty<string>();
                Console.OutputEncoding = new UTF8Encoding(false);
                Console.WriteLine(new System.Text.Json.Nodes.JsonObject
                {
                    ["has"] = PositionText.Has(args[1], names), ["remove"] = PositionText.Remove(args[1], names),
                    ["marked"] = MissionSpecBuilder.HidePositions(args[1])
                }.ToJsonString(new System.Text.Json.JsonSerializerOptions { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
                return 0;
            }
            case "clip-title":
                // ScxTool clip-title <text> <maxLen>: the world-situation title as the server cuts it (T052 item 8)
                Console.OutputEncoding = System.Text.Encoding.UTF8;
                Console.WriteLine(TurnDirector.ClipTitle(args[1], int.Parse(args[2])));
                return 0;
            case "count-forces":
            {
                // ScxTool count-forces <mission.scx> [tier missionType [role [composition]]] (T052): the enemy's starting
                // forces as JSON; with a tier and type, also the rule table's ranges for them and what falls outside
                // (T122: with the opponent composition's strength, when given)
                Console.OutputEncoding = System.Text.Encoding.UTF8;
                var rules = DifficultyRules.Load();
                var counts = MissionCheck.CountForces(args[1], rules);
                var doc = ChkDocument.Parse(MpqArchive.Open(args[1]).ReadFile(@"staredit\scenario.chk"));
                byte[] dim = doc.GetSectionData("DIM ") ?? new byte[4];
                int w = BitConverter.ToUInt16(dim, 0), h = BitConverter.ToUInt16(dim, 2);
                var o = System.Text.Json.Nodes.JsonNode.Parse(System.Text.Json.JsonSerializer.Serialize(counts))!.AsObject();
                if (args.Length >= 4 && int.TryParse(args[2], out int tier))
                {
                    var plan = DifficultyRules.Resolve(rules, tier, args.Length >= 5 ? args[4] : null, args[3], w * h, new Random(0));
                    if (plan != null && args.Length >= 6) DifficultyRules.ApplyComposition(rules, plan, args[5]);
                    if (plan != null)
                    {
                        o["Ranges"] = new System.Text.Json.Nodes.JsonObject
                        {
                            ["Buildings"] = new System.Text.Json.Nodes.JsonArray(plan.Buildings.Rounded.Item1, plan.Buildings.Rounded.Item2),
                            ["Defense"] = new System.Text.Json.Nodes.JsonArray(plan.Defense.Rounded.Item1, plan.Defense.Rounded.Item2),
                            ["Army"] = new System.Text.Json.Nodes.JsonArray(plan.Army.Rounded.Item1, plan.Army.Rounded.Item2),
                        };
                        o["Problems"] = new System.Text.Json.Nodes.JsonArray(MissionCheck.DeploymentProblems(args[1], plan, rules, Math.Min(w, h)).Select(s => (System.Text.Json.Nodes.JsonNode)s).ToArray());
                    }
                }
                Console.WriteLine(o.ToJsonString());
                return 0;
            }
            case "extract-tilesets":
            {
                // ScxTool extract-tilesets <StarCraftDir> [outDir=work/tilesets] [CascLib.dll]: the tile attributes
                // (cv5, vf4) the placement grid needs (T029). Blizzard files: keep them under work/, never in Git.
                string outDir = args.Length >= 3 ? args[2] : Path.Combine(Directory.GetCurrentDirectory(), "work", "tilesets");
                int n = PlacementGrid.ExtractTilesets(args[1], outDir, args.Length >= 4 ? args[3] : null);
                Console.WriteLine($"[타일셋] {n}개 파일을 {outDir}에 썼습니다.");
                return 0;
            }
            case "placement-grid":
            {
                // ScxTool placement-grid <map.scx>: counts of walkable and buildable tiles (needs the tileset files)
                var chk = ChkDocument.Parse(MpqArchive.Open(args[1]).ReadFile(@"staredit\scenario.chk"));
                var grid = PlacementGrid.Compute(chk, PlacementGrid.TilesetDir());
                if (grid == null) { Console.WriteLine("[배치 격자] 타일셋 파일이 없습니다 (SCI_TILESET_DIR 또는 work/tilesets)."); return 1; }
                if (args.Contains("--ascii"))
                {
                    // '#' blocked, '.' walkable only, ' ' buildable, 'S' start location, 'M' mineral, 'G' geyser
                    var marks = ChkUnit.ParseAll(chk.GetSectionData("UNIT") ?? Array.Empty<byte>())
                        .Where(u => u.UnitId is 214 or 176 or 177 or 178 or 188)
                        .GroupBy(u => (u.X >> 5, u.Y >> 5)).ToDictionary(g => g.Key, g => g.First().UnitId);
                    for (int ty = 0; ty < grid.Height; ty++)
                    {
                        var line = new StringBuilder();
                        for (int tx = 0; tx < grid.Width; tx++)
                            line.Append(marks.TryGetValue((tx, ty), out ushort id) ? (id == 214 ? 'S' : id == 188 ? 'G' : 'M')
                                : grid.At(tx, ty) switch { 0 => '#', PlacementGrid.Walk => '.', _ => ' ' });
                        Console.WriteLine(line.ToString());
                    }
                }
                Console.WriteLine($"{{\"width\":{grid.Width},\"height\":{grid.Height},\"walkable\":{grid.Count(PlacementGrid.Walk)},\"buildable\":{grid.Count(PlacementGrid.Build)}}}");
                return 0;
            }
            case "layers":
                return TerrainLayersTool.Layers(args[1], args[2]);
            case "layers-info":
                return TerrainLayersTool.Info(args[1]);
            case "layers-check":
                // ScxTool layers-check <map.scx>: 1 when <map>.layers belongs to this map file (TerrainLayers.LoadFor), else 0
                Console.WriteLine(TerrainLayers.LoadFor(args[1]) != null ? "1" : "0");
                return 0;
            case "build-layers":
                return TerrainLayersTool.BuildPool(args[1], args.Contains("--catalog"));
            case "map-hashes":
                return TerrainLayersTool.Hashes(args[1]);
            case "paint-terrain":
            {
                // ScxTool paint-terrain <in.scx> <out.scx> <step>...: a copy with test terrain, for tests (T029).
                // Steps: fill:<tile> | rect:<tile>:<x0>:<y0>:<x1>:<y1> (tiles, inclusive) | overlay:<tile>:<count>
                // (an extra short MTXM section after the real one, as protected maps have) | sprite:<xPx>:<yPx> (THG2)
                // | doodad:<xPx>:<yPx> (DD2)
                // | minerals:<amount> / gas:<amount> (every mineral field above 64 / every geyser, T030)
                // | unit:<id>:<owner>:<xPx>:<yPx> (a unit the map maker placed, T030)
                // | dense:<count> (that many more 1,500 mineral fields around every start, T037)
                var chk = ChkDocument.Parse(MpqArchive.Open(args[1]).ReadFile(@"staredit\scenario.chk"));
                byte[] dimRaw = chk.GetSectionData("DIM ")!;
                int w = BitConverter.ToUInt16(dimRaw, 0), h = BitConverter.ToUInt16(dimRaw, 2);
                byte[] tiles = PlacementGrid.TerrainTiles(chk, w * h);
                var overlays = new List<byte[]>();
                var sprites = new List<byte>(chk.GetSectionData("THG2") ?? Array.Empty<byte>());
                var doodads = new List<byte>(chk.GetSectionData("DD2 ") ?? Array.Empty<byte>());
                var mapUnits = ChkUnit.ParseAll(chk.GetSectionData("UNIT") ?? Array.Empty<byte>());
                foreach (string step in args.Skip(3))
                {
                    int[] n = step.Split(':').Skip(1).Select(int.Parse).ToArray();
                    void Put(int tx, int ty) => BitConverter.GetBytes((ushort)n[0]).CopyTo(tiles, (ty * w + tx) * 2);
                    switch (step.Split(':')[0])
                    {
                        case "fill": for (int i = 0; i < w * h; i++) Put(i % w, i / w); break;
                        case "rect":
                            for (int ty = Math.Max(0, n[2]); ty <= Math.Min(h - 1, n[4]); ty++)
                                for (int tx = Math.Max(0, n[1]); tx <= Math.Min(w - 1, n[3]); tx++) Put(tx, ty);
                            break;
                        case "overlay":
                            var o = new byte[n[1] * 2];
                            for (int i = 0; i < n[1]; i++) BitConverter.GetBytes((ushort)n[0]).CopyTo(o, i * 2);
                            overlays.Add(o);
                            break;
                        case "sprite":
                            var s = new byte[10];
                            BitConverter.GetBytes((ushort)1).CopyTo(s, 0);
                            BitConverter.GetBytes((ushort)n[0]).CopyTo(s, 2);
                            BitConverter.GetBytes((ushort)n[1]).CopyTo(s, 4);
                            s[6] = 11;
                            BitConverter.GetBytes((ushort)0x1000).CopyTo(s, 8);
                            sprites.AddRange(s);
                            break;
                        case "doodad":
                            var d = new byte[8];
                            BitConverter.GetBytes((ushort)1).CopyTo(d, 0);
                            BitConverter.GetBytes((ushort)n[0]).CopyTo(d, 2);
                            BitConverter.GetBytes((ushort)n[1]).CopyTo(d, 4);
                            d[6] = 11;
                            doodads.AddRange(d);
                            break;
                        case "minerals":
                            foreach (var u in mapUnits.Where(u => u.UnitId is 176 or 177 or 178 && u.ResourceAmount > 64)) u.ResourceAmount = (uint)n[0];
                            break;
                        case "gas":
                            foreach (var u in mapUnits.Where(u => u.UnitId == 188)) u.ResourceAmount = (uint)n[0];
                            break;
                        case "dense":
                            foreach (var st in MissionSpecBuilder.PlayableStarts(mapUnits).ToList())
                            {
                                int added = 0;
                                for (int dy = -8; dy <= 8 && added < n[0]; dy++)
                                    for (int dx = -4; dx <= 4 && added < n[0]; dx++)
                                    {
                                        if (Math.Abs(dx) <= 1 && Math.Abs(dy) <= 2) continue;   // the start itself
                                        mapUnits.Add(new ChkUnit { Serial = (uint)(90000 + mapUnits.Count), UnitId = 176, Owner = 11,
                                            X = (ushort)Math.Clamp(st.X + dx * 64, 32, w * 32 - 32), Y = (ushort)Math.Clamp(st.Y + dy * 32, 32, h * 32 - 32),
                                            ResourceAmount = 1500, ValidProps = 0x0003 });
                                        added++;
                                    }
                            }
                            break;
                        case "unit":
                            mapUnits.Add(new ChkUnit { Serial = (uint)(90000 + mapUnits.Count), UnitId = (ushort)n[0], Owner = (byte)n[1], X = (ushort)n[2], Y = (ushort)n[3], ValidProps = 0x0003 });
                            break;
                        default: throw new ArgumentException("unknown step " + step);
                    }
                }
                chk.SetSectionData("MTXM", tiles);
                foreach (var o in overlays) chk.Sections.Add(new ChkDocument.Section { Name = "MTXM", Data = o });
                if (sprites.Count > 0) chk.SetSectionData("THG2", sprites.ToArray());
                chk.SetSectionData("UNIT", ChkUnit.SerializeAll(mapUnits));
                if (doodads.Count > 0) chk.SetSectionData("DD2 ", doodads.ToArray());
                MpqArchive.WriteArchive(args[2], new Dictionary<string, byte[]> { [@"staredit\scenario.chk"] = chk.Serialize() }, compressZlib: false);
                return 0;
            }
            case "make-legacy-map":
            {
                // ScxTool make-legacy-map <in.scx> <out.scx>: a VER 205 copy whose strings are in a legacy
                // "STR " section only, like many official maps. For tests (T026).
                var mpq = MpqArchive.Open(args[1]);
                var legacy = ChkDocument.Parse(mpq.ReadFile(@"staredit\scenario.chk"));
                var table = StrxTable.Parse(legacy.GetSectionData("STRx") ?? Array.Empty<byte>());
                System.Text.Encoding.RegisterProvider(System.Text.CodePagesEncodingProvider.Instance);
                legacy.SetSectionData("STR ", table.SerializeLegacy(System.Text.Encoding.GetEncoding(949)));
                legacy.Sections.RemoveAll(s => s.Name == "STRx");
                legacy.SetSectionData("VER ", BitConverter.GetBytes((ushort)205));
                MpqArchive.WriteArchive(args[2], new Dictionary<string, byte[]> { [@"staredit\scenario.chk"] = legacy.Serialize() }, compressZlib: false);
                return 0;
            }
            case "dump-chk":
                File.WriteAllBytes(args[2], MpqArchive.Open(args[1]).ReadFile(@"staredit\scenario.chk"));
                return 0;
            case "build-spec":
                if (args.Length < 2)
                {
                    Console.WriteLine("Usage: ScxTool build-spec <MissionSpec.json> [baseMapsDir] [outputDir] [wavDir] [deployDir]");
                    return 1;
                }
                string bmDir = args.Length >= 3 ? args[2] : Path.Combine(Directory.GetCurrentDirectory(), "work", "base_maps");
                string oDir = args.Length >= 4 ? args[3] : Path.Combine(Directory.GetCurrentDirectory(), "output");
                string? wDir = args.Length >= 5 ? args[4] : null;
                string? dDir = args.Length >= 6 ? args[5] : null;
                MissionSpecBuilder.BuildFromFile(args[1], bmDir, oDir, wDir, dDir);
                return 0;
            case "resource-stats":
                // ScxTool resource-stats <dir> [out.csv] (T118): each map's start-base resources against the standard
                return MapResourceStats.Run(args[1], args.Length >= 3 ? args[2] : null);
            case "resource-sheet":
                // ScxTool resource-sheet <dir> <names.txt> <out.html> (T118): resource minimaps of the listed maps on one page
                return MapResourceStats.Sheet(args[1], args[2], args[3]);
            case "difficulty-plan":
            {
                // ScxTool difficulty-plan <tier> <missionType> [role] [composition] (T122): the rule table's plan as JSON,
                // with the opponent composition's strength applied (seed 0, a 128x128 map)
                var rules = DifficultyRules.Load();
                var plan = DifficultyRules.Resolve(rules, int.Parse(args[1]), args.Length >= 4 && args[3] != "-" ? args[3] : null, args[2], 16384, new Random(0));
                if (plan == null) { Console.WriteLine("null"); return 1; }
                DifficultyRules.ApplyComposition(rules, plan, args.Length >= 5 ? args[4] : null);
                Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(plan));
                return 0;
            }
            case "terrain-stats":
                // ScxTool terrain-stats <dir> [out.csv] (T118): each map's height levels, edges, open field, chokes and doodads
                return MapTerrainStats.Run(args[1], args.Length >= 3 ? args[2] : null);
            case "terrain-sheet":
                // ScxTool terrain-sheet <dir> <names.txt> <out.html> (T118): terrain minimaps of the listed maps on one page
                return MapTerrainStats.Sheet(args[1], args[2], args[3]);
            case "build-ladder-match":
                // ScxTool build-ladder-match <mapsDir> <baseMap> <outDir> <outFile> <humanRace> <humanCorner> <aiRace> <aiCorner> <level> [style] [title] (T139)
                return LadderMatch.Command(args);
            case "build-tournament-match":
            {
                // ScxTool build-tournament-match <workspaceRoot> <scenarioId> <race> <matchId> <outDir> <outFile> [title] [--seed=N] (T162):
                // a tournament match's mission as the server makes it (map, briefing line, objectives, gg, gifts), no AI.
                // T182: --seed=N draws the starts as the server does (the same seed, the same starts); without it the data's start
                int? startSeed = args.Where(a => a.StartsWith("--seed=", StringComparison.Ordinal)).Select(a => int.TryParse(a[7..], out int v) ? v : (int?)null).FirstOrDefault();
                args = args.Where(a => !a.StartsWith("--seed=", StringComparison.Ordinal)).ToArray();
                if (args.Length < 7) { Console.WriteLine("Usage: build-tournament-match <workspaceRoot> <scenarioId> <race> <matchId> <outDir> <outFile> [title]"); return 1; }
                var def = TournamentRepository.Load(args[1], args[2]);
                var route = def?.RouteFor(args[3]);
                var match = route?.Matches.FirstOrDefault(m => m.Id == args[4]);
                if (def == null || route == null || match == null) { Console.WriteLine($"대회·종족·경기를 찾지 못함: {args[2]} {args[3]} {args[4]}"); return 1; }
                var found = TournamentRepository.FindMap(args[1], def, match.Map);
                if (found == null) { Console.WriteLine($"맵 파일 없음: {match.Map}"); return 1; }
                string race = def.Players.FirstOrDefault(p => p.Value.Name == route.Player).Key ?? args[3];
                (string, string)? starts = startSeed is int seed ? TournamentStarts.Pick(def, match, new Random(seed)) : null;
                var spec = CampaignServer.TournamentMatchSpec(def, route, race, match, found.Value.File, args[6], starts);
                if (args.Length >= 8) spec.Title = args[7];
                Console.WriteLine($"[대회 경기] 시작: 플레이어 {starts?.Item1 ?? match.Start.Player}, 상대 {starts?.Item2 ?? match.Start.Opponent}");
                Console.WriteLine($"[대회 경기] {spec.Title} | 브리핑: {TournamentBriefing.CasterLine(def, route, match)}");
                foreach (string o in spec.Objectives) Console.WriteLine($"[대회 경기] 목표: {o}");
                var (path, _) = MissionSpecBuilder.BuildFromSpec(spec, found.Value.Dir, args[5], randomizeCorners: false);
                Console.WriteLine(path);
                return 0;
            }
            case "rebuild-on-map":
            {
                // ScxTool rebuild-on-map <spec.json> <mapsDir> <baseMap> <tier> <outDir> <outFile> [seed] (T177): a saved
                // mission spec on another base map, its enemy forces and waves made again by the rule table for that tier
                // and the map's size, as the compiler does; for test maps of a late mission on a big map
                if (args.Length < 7) { Console.WriteLine("Usage: rebuild-on-map <spec.json> <mapsDir> <baseMap> <tier> <outDir> <outFile> [seed]"); return 1; }
                var spec = System.Text.Json.JsonSerializer.Deserialize<MissionSpecBuilder.MissionSpec>(File.ReadAllText(args[1]),
                    new System.Text.Json.JsonSerializerOptions { PropertyNameCaseInsensitive = true }) ?? throw new InvalidDataException(args[1]);
                spec.BaseMap = args[3];
                spec.OutputFile = args[6];
                int tiles = CampaignServer.BaseMapTiles(args[2], args[3]);
                var plan = EnemyForces.ApplyToSpec(spec, DifficultyRules.Load(), int.Parse(args[4]), spec.TypeConfig.MissionRole, tiles > 0 ? tiles : 16384, 0,
                    new Random(args.Length >= 8 ? int.Parse(args[7]) : 0));
                Console.WriteLine($"[다시 만들기] {args[3]} ({tiles}타일), 단계 {plan?.Tier.ToString() ?? "규칙표 없음"}, 공격 {spec.TypeConfig.Waves.Count}번");
                var (path, _) = MissionSpecBuilder.BuildFromSpec(spec, args[2], args[5], randomizeCorners: true, cornerRng: new Random(args.Length >= 8 ? int.Parse(args[7]) : 0));
                Console.WriteLine(path);
                return 0;
            }
            case "victory-code":
            {
                // ScxTool victory-code <mission.scx> (T192): the victory code the mission shows after the win (0 none), how each
                // winning trigger shows it, and what breaks the rules, as JSON
                var vdoc = ChkDocument.Parse(MpqArchive.Open(args[1]).ReadFile(@"staredit\scenario.chk"));
                var rep = MissionCheck.VictoryCodeOf(vdoc, StrxTable.Effective(vdoc));
                Console.OutputEncoding = new UTF8Encoding(false);
                Console.WriteLine(System.Text.Json.JsonSerializer.Serialize(rep, new System.Text.Json.JsonSerializerOptions
                    { PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
                return 0;
            }
            case "tournament-spec":
            {
                // ScxTool tournament-spec <workspaceRoot> <scenarioId> <race> <matchId> <out.json> (T192 tests and test maps): the
                // match's spec as the server makes it (the data's starts), with a victory code unless it is the route's last
                // match; prints the folder of its map, for build-spec
                if (args.Length < 6) { Console.WriteLine("Usage: tournament-spec <workspaceRoot> <scenarioId> <race> <matchId> <out.json>"); return 1; }
                var def = TournamentRepository.Load(args[1], args[2]);
                var route = def?.RouteFor(args[3]);
                var match = route?.Matches.FirstOrDefault(m => m.Id == args[4]);
                if (def == null || route == null || match == null) { Console.WriteLine($"대회·종족·경기를 찾지 못함: {args[2]} {args[3]} {args[4]}"); return 1; }
                var found = TournamentRepository.FindMap(args[1], def, match.Map);
                if (found == null) { Console.WriteLine($"맵 파일 없음: {match.Map}"); return 1; }
                string race = def.Players.FirstOrDefault(p => p.Value.Name == route.Player).Key ?? args[3];
                var spec = CampaignServer.TournamentMatchSpec(def, route, race, match, found.Value.File, Path.GetFileNameWithoutExtension(args[5]) + ".scx");
                spec.VictoryCode = route.Matches[^1].Id == match.Id ? 0 : CampaignServer.NewVictoryCode();
                File.WriteAllText(args[5], System.Text.Json.JsonSerializer.Serialize(spec, new System.Text.Json.JsonSerializerOptions
                    { WriteIndented = true, PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase }), new UTF8Encoding(false));
                Console.WriteLine(found.Value.Dir);
                return 0;
            }
            default:
                Console.WriteLine($"Unknown command: {args[0]}");
                return 1;
        }
    }

    /// <summary>
    /// T039 tests and the handoff record: for every scenario, playable race, mission type and meeting type the cast
    /// allows, the conference plan, the AI prompt part, the built-in script with its problems (none expected) and the
    /// briefing steps it becomes.
    /// </summary>
    static readonly string[] SampleTypes = { "annihilation", "survival", "resource_quota", "ally_rescue_defense", "timed_raid", "assassination", "three_way_choice", "commando" };

    /// <summary>Scenarios that mark no playable faction are played as the first major faction of each race.</summary>
    static IEnumerable<ScenarioFactionDef> SampleFactions(ScenarioDefinition sc) => sc.Factions.Any(x => x.Playable)
        ? sc.Factions.Where(x => x.Playable)
        : sc.Factions.Where(x => !x.Minor).GroupBy(x => x.Race).Select(g => g.First());

    /// <summary>The conference cast and facts the samples use for one scenario, player faction and mission type.</summary>
    static (ConferenceDirector.Cast Cast, BriefingDirector.Facts Facts)? SampleCast(ScenarioDefinition sc, ScenarioFactionDef pFac, string type, string focus, string? workspaceRoot = null)
    {
        var enemies = sc.Factions.Where(x => x.Id != pFac.Id && !x.Minor).OrderByDescending(x => x.Power).ToList();
        if (enemies.Count == 0) return null;
        var e1 = enemies[0];
        var e2 = enemies.Count > 1 ? enemies[1] : null;
        int missionNum = Array.IndexOf(SampleTypes, type) + 1;
        bool two = type == "three_way_choice" && e2 != null;
        var cast = ConferenceDirector.BuildCast(sc, pFac.Race, pFac, e1, two ? e2 : null, missionNum,
            new ConferenceDirector.Defaults("사령부", 106, "강유진 사령관 Lv.3", 0),
            type == "assassination" ? "포식자 군주" : null, e1.Race, two ? e2!.Race : null, CharacterTraits.Load(workspaceRoot));
        var facts = new BriefingDirector.Facts
        {
            Node = "중앙 고원", PlayerFaction = pFac.Name, Enemy1 = e1.Name, Enemy2 = e2?.Name ?? e1.Name,
            Ally = cast.Allies.FirstOrDefault()?.FactionName ?? pFac.Name, Target = "포식자 군주",
            Minutes = type == "survival" ? 20u : type == "timed_raid" ? 18u : 11u, ResourceFocus = focus,
            RecentSetback = missionNum % 2 == 0, WarSituation = "Player holds 3 of 9 sectors"
        };
        return (cast, facts);
    }

    /// <summary>
    /// T039 tests and the handoff record: for every scenario, playable race, mission type and meeting type the cast
    /// allows, the conference plan, the AI prompt part, the built-in script with its problems (none expected) and the
    /// briefing steps it becomes.
    /// </summary>
    /// <summary>The story material the samples show in their prompts (T056); a real mission builds its own.</summary>
    static readonly ConferenceDirector.Story SampleStory = new()
    {
        WhyHere = "The central plateau holds the only refinery between the two fronts.",
        WhyNow = "Last battle: the outpost fell after a long siege.",
        PlayerAim = "Hold the line until the main fleet arrives.",
        EnemyAim = "Cut the supply road and starve the front.",
        IfWin = "The way opens to the river valley.",
        IfLose = "The supply road is cut.",
        BattleFacts = "Enemy attack waves come about 6 min after the start and every 3 min after, from 2 direction(s), aimed at the player's base."
    };

    static string BriefingSamplesJson(string workspaceRoot)
    {
        var samples = new System.Text.Json.Nodes.JsonArray();
        foreach (var sc in StrategicMapEngine.ListScenarioDefinitions(workspaceRoot, bypassCache: true))
        foreach (var pFac in SampleFactions(sc))
        foreach (string type in SampleTypes)
        foreach (string focus in type == "resource_quota" ? new[] { "minerals", "gas", "both" } : new[] { "" })
        {
            if (SampleCast(sc, pFac, type, focus, workspaceRoot) is not var (cast, facts)) continue;
            foreach (string meeting in ConferenceDirector.UsableTypes(cast))
            foreach (string relation in meeting == "three_way" ? new[] { "allied", "hostile" } : new[] { "hostile" })
            {
                var plan = ConferenceDirector.MakePlan(meeting, type, cast, relation, pFac.NoDiplomacy, SampleStory, MissionSpecCompiler.PlaceNames(sc));
                var script = ConferenceDirector.Builtin(plan, facts);
                var problems = ConferenceDirector.Check(script, plan);
                var steps = ConferenceDirector.ToSteps(script, plan);
                samples.Add(new System.Text.Json.Nodes.JsonObject
                {
                    ["scenario"] = sc.Id, ["race"] = pFac.Race, ["faction"] = pFac.Id, ["type"] = type, ["focus"] = focus,
                    ["meeting"] = meeting, ["relation"] = relation, ["playerAddress"] = cast.PlayerAddress, ["medium"] = cast.Medium,
                    ["optional"] = System.Text.Json.JsonSerializer.SerializeToNode(plan.Optional, Json),
                    ["cast"] = System.Text.Json.JsonSerializer.SerializeToNode(plan.Everyone.Select(m => new { m.Id, m.Name, m.Side, m.FactionId, m.Portrait, Traits = m.Traits.Select(t => t.Id) }), Json),
                    ["prompt"] = ConferenceDirector.PromptSection(plan, facts, ""),
                    ["script"] = System.Text.Json.JsonSerializer.SerializeToNode(script, Json),
                    ["problems"] = System.Text.Json.JsonSerializer.SerializeToNode(problems, Json),
                    ["styleNotes"] = System.Text.Json.JsonSerializer.SerializeToNode(ConferenceDirector.StyleNotes(script, plan), Json),
                    ["actions"] = ConferenceDirector.ActionCount(steps),
                    ["steps"] = System.Text.Json.JsonSerializer.SerializeToNode(steps.Select(st => new
                    {
                        st.Action, st.Slot, st.UnitId, st.Subtitle, st.Speaker, Voice = st.VoiceText, st.Continued, st.Objective
                    }), Json)
                });
            }
        }
        var root = new System.Text.Json.Nodes.JsonObject { ["systemPrompt"] = AiMissionDirector.BuildSystemPrompt(), ["samples"] = samples };
        return root.ToJsonString(Json);
    }

    /// <summary>
    /// T039 tests: checks a script (as the AI would send it) against the plan briefing-samples makes for the same
    /// scenario, faction, mission type and meeting type. Prints the problems and the tidied script.
    /// </summary>
    static int CheckConferenceScript(string[] a, bool repair = false)
    {
        // check-conference-script <workspaceRoot> <scenarioId> <factionId> <missionType> <focus|-> <meeting> <relation> <script.json>
        var sc = StrategicMapEngine.LoadScenario(a[1], a[2], bypassCache: true) ?? throw new ArgumentException("scenario " + a[2]);
        var pFac = sc.Factions.First(x => x.Id == a[3]);
        string focus = a[5] == "-" ? "" : a[5];
        var (cast, _) = SampleCast(sc, pFac, a[4], focus, a[1]) ?? throw new ArgumentException("no enemies");
        var plan = ConferenceDirector.MakePlan(a[6], a[4], cast, a[7], pFac.NoDiplomacy, SampleStory, MissionSpecCompiler.PlaceNames(sc));
        var script = System.Text.Json.JsonSerializer.Deserialize<ConferenceDirector.Script>(File.ReadAllText(a[8], Encoding.UTF8),
            new System.Text.Json.JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
        var fixes = new List<string>();
        var problems = repair ? ConferenceDirector.RepairAndCheck(script, plan, out fixes) : ConferenceDirector.Check(script, plan);
        Console.OutputEncoding = new UTF8Encoding(false);
        Console.WriteLine(new System.Text.Json.Nodes.JsonObject
        {
            ["problems"] = System.Text.Json.JsonSerializer.SerializeToNode(problems, Json),
            ["fixes"] = System.Text.Json.JsonSerializer.SerializeToNode(fixes, Json),
            ["styleNotes"] = System.Text.Json.JsonSerializer.SerializeToNode(ConferenceDirector.StyleNotes(script, plan), Json),
            ["script"] = System.Text.Json.JsonSerializer.SerializeToNode(script, Json),
            ["steps"] = problems.Count > 0 ? null : System.Text.Json.JsonSerializer.SerializeToNode(
                ConferenceDirector.ToSteps(script, plan).Select(st => new { st.Action, st.Slot, st.Subtitle, st.Speaker, st.Continued, st.Objective }), Json)
        }.ToJsonString(Json));
        return 0;
    }

    static readonly System.Text.Json.JsonSerializerOptions Json = new()
    {
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase
    };

    // Short form of one CHK section for comparing map headers: name(length) plus the value for the
    // version/type sections and a short hash for VCOD.
    static string SectionSummary(string name, byte[] data)
    {
        string label = $"{name.Trim()}({data.Length})";
        if (name == "TYPE" && data.Length >= 4) return label + "=" + System.Text.Encoding.ASCII.GetString(data, 0, 4);
        if ((name == "VER " || name == "IVER" || name == "IVE2" || name == "ERA ") && data.Length >= 2)
            return label + "=" + BitConverter.ToUInt16(data, 0);
        if (name == "VCOD")
            return label + "=" + Convert.ToHexString(System.Security.Cryptography.MD5.HashData(data))[..8];
        return label;
    }

    static void VerifyMap(string path, bool verbose)
    {
        Console.WriteLine($"=== VERIFY: {Path.GetFileName(path)} ({new FileInfo(path).Length} bytes) ===");
        var mpq = MpqArchive.Open(path);
        Console.WriteLine("  " + mpq.GetFileInfo(@"staredit\scenario.chk"));
        Console.WriteLine("  " + mpq.GetFileInfo("(listfile)"));

        byte[] chkBytes = mpq.ReadFile(@"staredit\scenario.chk");
        var doc = ChkDocument.Parse(chkBytes);
        Console.WriteLine($"  CHK parsed OK: {chkBytes.Length} bytes, {doc.Sections.Count} sections");
        Console.WriteLine("  Sections: " + string.Join(" ", doc.Sections.Select(s => SectionSummary(s.Name, s.Data))));

        var strx = StrxTable.Parse(doc.GetSectionData("STRx") ?? Array.Empty<byte>());
        var sprp = doc.GetSectionData("SPRP")!;
        ushort nameId = BitConverter.ToUInt16(sprp, 0);
        ushort descId = BitConverter.ToUInt16(sprp, 2);
        Console.WriteLine($"  Map Name [STRx {nameId}]: {strx.Get(nameId)}");
        Console.WriteLine($"  Map Desc [STRx {descId}]: {strx.Get(descId).Replace("\r\n", " | ")}");

        var ownr = doc.GetSectionData("OWNR")!;
        var side = doc.GetSectionData("SIDE")!;
        var colr = doc.GetSectionData("COLR")!;
        var forc = doc.GetSectionData("FORC")!;
        Console.WriteLine("  OWNR: " + string.Join(" ", ownr.Take(8)));
        Console.WriteLine("  SIDE: " + string.Join(" ", side.Take(8)));
        Console.WriteLine("  COLR: " + string.Join(" ", colr));
        Console.WriteLine($"  FORC players: [{string.Join(",", forc.Take(8))}], flags: [0x{forc[16]:X2}, 0x{forc[17]:X2}, 0x{forc[18]:X2}, 0x{forc[19]:X2}]");
        for (int f = 0; f < 4; f++)
        {
            ushort fstr = BitConverter.ToUInt16(forc, 8 + f * 2);
            Console.WriteLine($"    Force {f + 1}: '{strx.Get(fstr)}' (flags=0x{forc[16 + f]:X2})");
        }

        // Verify UNIT
        var units = ChkUnit.ParseAll(doc.GetSectionData("UNIT")!);
        Console.WriteLine($"  UNIT: {units.Count} total");
        foreach (var grp in units.GroupBy(u => u.Owner).OrderBy(g => g.Key))
        {
            var breakdown = string.Join(", ", grp.GroupBy(u => u.UnitId).OrderBy(x => x.Key).Select(x => $"id{x.Key}x{x.Count()}"));
            Console.WriteLine($"    Owner {grp.Key,2}: {grp.Count(),3} units ({breakdown})");
        }

        // Verify MRGN
        var mrgn = doc.GetSectionData("MRGN")!;
        Console.WriteLine($"  MRGN: {mrgn.Length / 20} slots");
        for (int i = 0; i < mrgn.Length / 20; i++)
        {
            int o = i * 20;
            uint l = BitConverter.ToUInt32(mrgn, o);
            uint t = BitConverter.ToUInt32(mrgn, o + 4);
            uint r = BitConverter.ToUInt32(mrgn, o + 8);
            uint b = BitConverter.ToUInt32(mrgn, o + 12);
            ushort sidx = BitConverter.ToUInt16(mrgn, o + 16);
            ushort flg = BitConverter.ToUInt16(mrgn, o + 18);
            if (l != 0 || t != 0 || r != 0 || b != 0 || sidx != 0)
                Console.WriteLine($"    Loc[{i + 1,2}] '{strx.Get(sidx)}': ({l},{t})-({r},{b}) flags=0x{flg:X4}");
        }

        // Verify MBRF
        var mbrf = doc.GetSectionData("MBRF") ?? Array.Empty<byte>();
        Console.WriteLine($"  MBRF: {mbrf.Length / 2400} briefing trigger(s) ({mbrf.Length} bytes)");
        if (verbose && mbrf.Length % 2400 == 0)
        {
            for (int t = 0; t < mbrf.Length / 2400; t++)
            {
                int o = t * 2400;
                byte c0 = mbrf[o + 15];
                var pls = Enumerable.Range(0, 28).Where(p => mbrf[o + 2372 + p] != 0);
                Console.WriteLine($"    Briefing[{t}]: cond0={c0}, players=[{string.Join(",", pls)}]");
                for (int a = 0; a < 64; a++)
                {
                    int ao = o + 320 + a * 32;
                    byte at = mbrf[ao + 26];
                    if (at == 0) continue;
                    uint txt = BitConverter.ToUInt32(mbrf, ao + 4);
                    uint wav = BitConverter.ToUInt32(mbrf, ao + 8);
                    uint time = BitConverter.ToUInt32(mbrf, ao + 12);
                    uint g1 = BitConverter.ToUInt32(mbrf, ao + 16);
                    ushort u = BitConverter.ToUInt16(mbrf, ao + 24);
                    string extra = at switch
                    {
                        1 => $"Wait({time}ms)",
                        2 => $"PlayWav('{strx.Get((int)wav)}')",
                        3 => $"Text({time}ms): {strx.Get((int)txt)}",
                        4 => $"MissionObjectives: {strx.Get((int)txt).Replace("\r\n", " / ")}",
                        5 => $"ShowPortrait(slot={g1}, unit={u})",
                        6 => $"HidePortrait(slot={g1})",
                        7 => $"TalkingPortrait(slot={g1}, {time}ms)",
                        _ => $"Act({at})"
                    };
                    Console.WriteLine($"      [{a,2}] {extra}");
                }
            }
        }

        // Verify TRIG
        var trig = doc.GetSectionData("TRIG") ?? Array.Empty<byte>();
        Console.WriteLine($"  TRIG: {trig.Length / 2400} trigger(s) ({trig.Length} bytes)");
        if (verbose && trig.Length % 2400 == 0)
        {
            for (int t = 0; t < trig.Length / 2400; t++)
            {
                int o = t * 2400;
                var conds = new List<string>();
                for (int c = 0; c < 16; c++)
                {
                    int co = o + c * 20;
                    byte ct = trig[co + 15];
                    if (ct == 0) continue;
                    conds.Add($"c{ct}(grp={BitConverter.ToUInt32(trig, co + 4)},amt={BitConverter.ToUInt32(trig, co + 8)},u={BitConverter.ToUInt16(trig, co + 12)},cmp={trig[co + 14]})");
                }
                var acts = new List<string>();
                for (int a = 0; a < 64; a++)
                {
                    int ao = o + 320 + a * 32;
                    byte at = trig[ao + 26];
                    if (at == 0) continue;
                    uint loc = BitConverter.ToUInt32(trig, ao);
                    uint txt = BitConverter.ToUInt32(trig, ao + 4);
                    uint wav = BitConverter.ToUInt32(trig, ao + 8);
                    uint time = BitConverter.ToUInt32(trig, ao + 12);
                    uint g1 = BitConverter.ToUInt32(trig, ao + 16);
                    uint g2 = BitConverter.ToUInt32(trig, ao + 20);
                    ushort u = BitConverter.ToUInt16(trig, ao + 24);
                    string s = at switch
                    {
                        1 => "Victory",
                        2 => "Defeat",
                        4 => $"Wait({time}ms)",
                        8 => $"PlayWav('{strx.Get((int)wav)}')",
                        9 => $"DisplayText('{strx.Get((int)txt)}')",
                        10 => $"CenterView(loc={loc})",
                        12 => "SetMissionObjectives",
                        13 => $"SetSwitch({g2}, {(trig[ao + 27] == 4 ? "set" : trig[ao + 27] == 5 ? "clear" : trig[ao + 27].ToString())})",   // T146
                        15 => $"RunAI('{Encoding.ASCII.GetString(BitConverter.GetBytes(g2))}')",   // T139: without a location
                        16 => $"RunAI('{Encoding.ASCII.GetString(BitConverter.GetBytes(g2))}', loc={loc})",
                        26 => $"SetRes(P{g1 + 1}, {g2}, type={u})",
                        44 => $"Create(P{g1 + 1}, u={u}, n={trig[ao + 27]}, loc={loc})",   // T142
                        46 => $"Order(P{g1 + 1}, u={u}, loc={loc} -> loc={g2}, order={trig[ao + 27]})",   // T149
                        _ => $"a{at}"
                    };
                    acts.Add(s);
                }
                var pls = Enumerable.Range(0, 28).Where(p => trig[o + 2372 + p] != 0);
                Console.WriteLine($"    Trig[{t}] P[{string.Join(",", pls)}]: IF [{string.Join(" & ", conds)}] -> [{string.Join("; ", acts)}]");
            }
        }
    }
}
