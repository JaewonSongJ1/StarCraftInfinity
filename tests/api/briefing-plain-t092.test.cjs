// T092: briefings in plainer, politer words (user, T086 samples).
//   - (the short polite form "서 사령관님" was taken back in T093: the player is called only by the title)
//   - the first white line is only who and where ("발카리온 성간 함대, 기함 함교"), written by the server whatever
//     the AI sends; the built-in scripts have it too
//   - the prompt asks for plain words: few place names, other sides by race; the style notes count the scenario's names
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "briefing-t092") : "";

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", maxBuffer: 64 * 1024 * 1024 });
  const out = Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8");
  assert.equal(r.status, 0, out);
  return out;
}

let samples;
test.before(() => {
  if (!enabled) return;
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  samples = JSON.parse(scxTool("briefing-samples", LOCAL_WS)).samples;
});

test("the first white line is only who and where, whatever the AI writes there", { skip: !enabled }, () => {
  const scenes = new Set(samples.filter(s => s.scenario === "valkarion_sector" && s.race === "Terran").map(s => s.script.scene));
  assert.deepEqual([...scenes], ["발카리온 성간 함대, 기함 함교"]);
  for (const s of samples) {
    assert.match(s.script.scene, /^[^.!?]+, [^.!?]+$|^[^.!?,]+$/, `${s.scenario}/${s.race}: ${s.script.scene}`);
    assert.match(s.prompt, new RegExp(`"scene" is just "${s.script.scene.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
  }
  // the faction's name in front of the place goes: 칼락스 군체의 메인 하이브 → 칼락스 군체, 메인 하이브
  assert.ok(samples.some(s => s.script.scene === "칼락스 군체, 메인 하이브"), [...new Set(samples.map(s => s.script.scene))].join(" / "));
  // the AI's mood sentence, a position in it even, is replaced, not checked
  const taunt = samples.find(s => s.scenario === "taros_iv" && s.race === "Terran" && s.type === "survival" && s.meeting === "enemy_taunt");
  const script = JSON.parse(JSON.stringify(taunt.script));
  script.scene = "남동쪽 능선 너머로 포성이 들립니다.";
  const f = path.join(DIR, "scene.json");
  fs.writeFileSync(f, JSON.stringify(script));
  const r = JSON.parse(scxTool("check-conference-script", LOCAL_WS, taunt.scenario, taunt.faction, taunt.type, "-", taunt.meeting, taunt.relation, f));
  assert.deepEqual(r.problems, []);
  assert.equal(r.script.scene, taunt.script.scene);
  assert.equal(r.steps[0].subtitle.replace(/[\x00-\x1f]/g, ""), taunt.script.scene);
});

test("the prompt asks for plain words; the style notes count the scenario's names", { skip: !enabled }, () => {
  for (const s of samples) assert.match(s.prompt, /PLAIN WORDS: .*at most 2 places.*by their race \(테란, 저그, 프로토스\)/);
  const taunt = samples.find(s => s.scenario === "valkarion_sector" && s.race === "Terran" && s.meeting === "enemy_taunt");
  const script = JSON.parse(JSON.stringify(taunt.script));
  const say = script.events.find(e => e.type === "say");
  say.ko = "갈래 삼각주와 유리 능선, 적광 분화구를 지나 대협곡 회랑까지 밀려났습니다.";
  const f = path.join(DIR, "names.json");
  fs.writeFileSync(f, JSON.stringify(script));
  const r = JSON.parse(scxTool("check-conference-script", LOCAL_WS, taunt.scenario, taunt.faction, taunt.type, "-", taunt.meeting, taunt.relation, f));
  const note = r.styleNotes.find(n => n.startsWith("고유명사:"));
  assert.ok(note && /많음/.test(note) && /갈래 삼각주/.test(note), JSON.stringify(r.styleNotes));
  assert.deepEqual(r.problems, [], "a note, never a reason to drop the script");
});
