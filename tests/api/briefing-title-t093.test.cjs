// T093: the player is called only by the fixed title of the scenario (사령관님, 정신체님, 집정관님), never by a name
// (user: "서 사령관" would be a stranger to the one playing). T092's short form and T090's "with the name" go.
//   - no prompt gives the player's name; every prompt says "ONLY by the title"; the built-in scripts never name the player
//   - someone in the meeting with the player's title: the player keeps the title, that one is called by name
//   - a line with the player's name is a style note (a warning), never a problem
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "briefing-t093") : "";

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", maxBuffer: 64 * 1024 * 1024 });
  const out = Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8");
  assert.equal(r.status, 0, out);
  return out;
}

const scenario = id => JSON.parse(fs.readFileSync(path.join(LOCAL_WS, "scenarios", id, "scenario.json"), "utf8").replace(/^\uFEFF/, ""));
// the ways a line could name the player: the name, its words, the family name with the title ("서 사령관")
function marks(pc) {
  const m = [pc.name, ...pc.name.split(" ").filter(w => w.length >= 2)];
  if (!pc.name.includes(" ") && pc.name.length >= 3) m.push(`${pc.name[0]} ${pc.title}`);
  return m;
}

let samples;
test.before(() => {
  if (!enabled) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  samples = JSON.parse(scxTool("briefing-samples", LOCAL_WS)).samples;
});

test("the player is called only by the title: no name in the prompt or the built-in lines", { skip: !enabled }, () => {
  let seen = 0;
  for (const id of ["earth_invasion", "taros_iv", "valkarion_sector"]) {
    const sc = scenario(id);
    for (const f of sc.factions.filter(x => x.playerCharacter)) {
      const pc = f.playerCharacter;
      for (const s of samples.filter(x => x.scenario === id && x.faction === f.id)) {
        seen++;
        assert.match(s.prompt, /THE PLAYER is the \S/, `${id}/${f.id}`);
        assert.match(s.prompt, /Characters address the player ONLY by the title "[^"]+"/, `${id}/${f.id}`);
        for (const m of marks(pc)) {
          assert.ok(!s.prompt.includes(m), `${id}/${f.id}/${s.type}/${s.meeting}: the prompt has "${m}"`);
          for (const e of s.script.events.filter(e => e.ko)) assert.ok(!e.ko.includes(m), `${id}/${f.id}: ${e.ko}`);
        }
        assert.doesNotMatch(s.prompt, /short polite form|by name and title/);
      }
    }
  }
  assert.ok(seen > 0);
  // the adjutant's goal line: "사령관님, …"
  for (const s of samples.filter(x => x.scenario === "earth_invasion" && x.race === "Terran")) {
    const goal = s.script.events.find(e => e.objective);
    if (goal.who === s.cast.find(c => c.side === "adjutant").id) assert.match(goal.ko, /^사령관님, /, `${s.type}/${s.meeting}: ${goal.ko}`);
  }
});

test("someone else with the player's title is called by name; the player keeps the title", { skip: !enabled }, () => {
  const twins = samples.filter(s => s.scenario === "valkarion_sector" && s.race === "Zerg" && s.cast.some(c => c.name.includes("오르쿠스")));
  assert.ok(twins.length > 0, "no meeting of the player cerebrate with 오르쿠스");
  for (const s of twins) {
    assert.match(s.prompt, /오르쿠스 \([^)]*\) holds the player's title "정신체" too: the player is still just "정신체(님)?", and 오르쿠스 is called by name \("오르쿠스", politely "오르쿠스님"\)/, `${s.type}/${s.meeting}`);
    assert.doesNotMatch(s.prompt, /NEVER call the player by the bare title/);
  }
  const earth = samples.filter(s => s.scenario === "earth_invasion" && s.race === "Terran" && /holds the player's title "사령관"/.test(s.prompt));
  assert.ok(earth.length > 0);
  for (const s of earth) assert.match(s.prompt, /the player is still just "사령관님"/);
  // without a twin no such line
  const plain = samples.filter(s => s.scenario === "taros_iv" && s.race === "Zerg");
  assert.ok(plain.length > 0 && plain.every(s => !/holds the player's title/.test(s.prompt)));
});

test("a line with the player's name is a style note, never a problem", { skip: !enabled }, () => {
  const s = samples.find(x => x.scenario === "earth_invasion" && x.race === "Terran" && x.meeting === "superior_order");
  assert.ok(s, "no earth Terran superior_order sample");
  const check = mutate => {
    const script = JSON.parse(JSON.stringify(s.script));
    mutate(script);
    const f = path.join(DIR, `t093-${process.hrtime.bigint()}.json`);
    fs.writeFileSync(f, JSON.stringify(script));
    return JSON.parse(scxTool("check-conference-script", LOCAL_WS, s.scenario, s.faction, s.type, "-", s.meeting, s.relation, f));
  };
  const clean = check(() => {});
  assert.ok(!clean.styleNotes.some(n => n.startsWith("호칭:")), JSON.stringify(clean.styleNotes));
  const named = check(script => {
    const says = script.events.filter(e => e.type === "say");
    says[0].ko = "서 사령관님, " + says[0].ko;
    says[1].ko = "서진혁, " + says[1].ko;
  });
  assert.deepEqual(named.problems, []);
  assert.ok(named.styleNotes.includes("호칭: 플레이어 이름이 대사에 나옴 (2줄) — 직함으로만 부를 것"), JSON.stringify(named.styleNotes));
});
