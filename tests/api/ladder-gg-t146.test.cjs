// T146: a 1:1 match ends with a gg. Once the computer is crushed (it once had a base, and now has hardly a worker or a
// fighting unit left), or its last building falls, a chat-like line "<id>: gg" in its colour shows, then the
// announcer's line, and the player wins. It shows once, the player cannot lose after it, and no trigger base comes
// after it. Without the computer's name a match ends as before.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);
const REPO_MAPS = path.resolve(__dirname, "..", "..", "base_maps", "original");
const MAP = "(4)Avalon0.92_4002b1d9c8.scx";
const DIR = LOCAL_WS ? path.join(LOCAL_WS, "..", "ladder-gg-t146") : "";
const BUILT = 200, GG = 201, MEN = 230, BUILDINGS = 231;
const BOXER = "SlayerS_`BoxeR`";

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "utf8" });
  return { status: r.status, out: (r.stdout || "") + (r.stderr || "") };
}

function sections(file) {
  const chk = path.join(DIR, path.basename(file) + ".chk");
  assert.equal(scxTool("dump-chk", file, chk).status, 0);
  const b = fs.readFileSync(chk), s = {};
  for (let p = 0; p + 8 <= b.length;) { const n = b.toString("latin1", p, p + 4), z = b.readInt32LE(p + 4); s[n] = b.subarray(p + 8, p + 8 + z); p += 8 + z; }
  return s;
}

// STRx (VER 206): a u32 count, u32 offsets, UTF-8 strings
function strings(strx) {
  const out = [""];
  for (let i = 1, n = strx.readUInt32LE(0); i <= n; i++) {
    const off = strx.readUInt32LE(i * 4), end = strx.indexOf(0, off);
    out.push(new TextDecoder("utf-8").decode(strx.subarray(off, end < 0 ? strx.length : end)));
  }
  return out;
}

// TRIG: 16 conditions of 20 bytes, 64 actions of 32 bytes, the players at 2372; 2400 bytes a trigger
function triggers(trig, str) {
  const out = [];
  for (let t = 0; t + 2400 <= trig.length; t += 2400) {
    const conds = [], acts = [];
    for (let c = 0; c < 16; c++) {
      const o = t + c * 20, type = trig[o + 15];
      if (type) conds.push({ type, grp: trig.readUInt32LE(o + 4), amt: trig.readUInt32LE(o + 8), u: trig.readUInt16LE(o + 12), cmp: trig[o + 14], sw: trig[o + 16] });
    }
    for (let a = 0; a < 64; a++) {
      const o = t + 320 + a * 32, type = trig[o + 26];
      if (type) acts.push({ type, text: str[trig.readUInt32LE(o + 4)], wav: str[trig.readUInt32LE(o + 8)], time: trig.readUInt32LE(o + 12), g2: trig.readUInt32LE(o + 20), script: trig.toString("latin1", o + 20, o + 24), n: trig[o + 27], u: trig.readUInt16LE(o + 24) });
    }
    out.push({ conds, acts, players: [...trig.subarray(t + 2372, t + 2380)] });
  }
  return out;
}

function build(name, args) {
  fs.mkdirSync(DIR, { recursive: true });
  const r = scxTool("build-ladder-match", REPO_MAPS, MAP, DIR, name, ...args, "--clock=off");   // T184: no test clock in what the tests read
  assert.equal(r.status, 0, r.out);
  const s = sections(path.join(DIR, name)), str = strings(s.STRx);
  return { out: r.out, str, trig: triggers(s.TRIG, str), objectives: str.join("\n") };
}

const sw = (t, n, set) => t.conds.some(c => c.type === 11 && c.sw === n && c.cmp === (set ? 2 : 3));
const setsGg = t => t.acts.some(a => a.type === 13 && a.g2 === GG && a.n === 4);
const victory = m => m.trig.filter(t => t.acts.some(a => a.type === 1));

test("a crushed computer types gg under its id in its colour with the chat sound, three seconds later the announcer calls the win, then victory (T146, T158)", { skip: !enabled }, () => {
  const m = build("T146_t.scx", ["Zerg", "SW", "Terran", "NE", "6", "standard", "결승 1세트", "--ai-name=임요환", `--ai-id=${BOXER}`, "--player-name=홍진호"]);
  // "a base": 12 SCVs and 5 buildings at once, then the built switch
  const built = m.trig.find(t => t.acts.some(a => a.type === 13 && a.g2 === BUILT && a.n === 4));
  assert.ok(built, "no built switch");
  // (T192: and only before a win: the won switch clear)
  assert.deepEqual(built.conds.map(c => [c.type, c.grp, c.u, c.amt, c.cmp]), [[2, 1, 7, 12, 0], [2, 1, BUILDINGS, 5, 0], [11, 0, 0, 0, 3]]);
  assert.equal(built.conds[2].sw, 99);
  // the ways to the gg (T146 two, T156 three more after a fallen main), all the player's triggers and only before the gg
  const wins = victory(m);
  assert.equal(wins.length, 5, "the victory comes only through the gg");
  for (const t of wins) {
    assert.equal(t.players[0], 1);
    assert.ok(sw(t, GG, false) && setsGg(t), "the gg shows once: it needs and sets the switch");
    // T158: the chat beep with the gg, three seconds of nothing, the announcer's line, about five to read it, victory
    // (T192: first the won switch; a match built with no code shows none)
    const [won, set, beep, chat, wait1, announce, wait2, win] = t.acts;
    assert.deepEqual(t.acts.map(a => a.type), [13, 13, 8, 9, 4, 9, 4, 1]);
    assert.deepEqual([won.g2, won.n], [99, 4], "the won switch first");
    assert.equal(beep.wav, "sound\\Misc\\Transmission.wav", "a game file by its path, nothing embedded");
    // the id in the computer's colour (blue 0x0E), the backtick kept, the text in white
    assert.equal(chat.text, `\x0e${BOXER}\x04: gg`);
    assert.equal(announce.text, "\x03gg!!!! 홍진호 선수가 승리합니다!");
    assert.equal(wait1.time, 3000, "three seconds after the gg");
    assert.ok(wait2.time >= 4000, "time to read");
  }
  // crushed: it once had a base, not before 5:00, at most 2 SCVs and 6 Men (SCVs included)
  const crushed = wins.find(t => sw(t, BUILT, true));
  const c = crushed.conds;
  assert.ok(c.some(x => x.type === 12 && x.cmp === 0 && x.amt >= 300), JSON.stringify(c));
  assert.ok(c.some(x => x.type === 2 && x.grp === 1 && x.u === 7 && x.cmp === 1 && x.amt === 2), JSON.stringify(c));
  assert.ok(c.some(x => x.type === 2 && x.grp === 1 && x.u === MEN && x.cmp === 1 && x.amt === 6), JSON.stringify(c));
  // every building down: the gg too, without the built switch
  const last = wins.find(t => t !== crushed);
  assert.ok(last.conds.some(x => x.type === 2 && x.grp === 1 && x.u === BUILDINGS && x.cmp === 1 && x.amt === 0));
  // no defeat after the gg, and no trigger base after it
  const defeat = m.trig.find(t => t.acts.some(a => a.type === 2));
  assert.ok(sw(defeat, GG, false), "the player can lose after the gg");
  // T187: a base comes with the Area Town script (it builds the hall itself)
  const bases = m.trig.filter(t => t.acts.some(a => a.type === 16 && /^[TZP]ARx$/.test(a.script)));
  assert.ok(bases.length >= 1 && bases.every(t => sw(t, GG, false)), "a base can come after the gg");
  // nor to a crushed computer: it needs more SCVs than the gg allows
  assert.ok(bases.every(t => t.conds.some(x => x.type === 2 && x.grp === 1 && x.u === 7 && x.cmp === 0 && x.amt === 3)), "a crushed computer gets a base");
  assert.match(m.objectives, /GG를 받아 내십시오/);
  assert.match(m.out, /GG 승리/);
});

test("the title match calls the championship; a zerg is counted by its fighting units, not larvae or overlords (T146)", { skip: !enabled }, () => {
  const fin = build("T146_final.scx", ["Terran", "NW", "Zerg", "SE", "8", "standard", "결승 3세트", "--ai-name=홍진호", "--ai-id=[NC]...YellOw", "--player-name=임요환", "--final"]);
  const [w] = victory(fin);
  assert.equal(w.acts[3].text, "\x0e[NC]...YellOw\x04: gg", "brackets and dots kept");
  assert.equal(w.acts[5].text, "\x03gg!!!! 임요환 선수가 감격적인 우승을 차지합니다!!!");
  const crushed = victory(fin).find(t => sw(t, BUILT, true));
  const units = crushed.conds.filter(c => c.type === 2 && c.grp === 1 && c.cmp === 1).map(c => c.u);
  assert.ok(units.includes(41), "drones");
  for (const fighter of [37, 38, 39, 43, 103]) assert.ok(units.includes(fighter), `zerg unit ${fighter}`);
  for (const other of [MEN, 35, 42]) assert.ok(!units.includes(other), `zerg crushed counts unit ${other} (Men, larva, overlord)`);
  assert.ok(crushed.conds.length <= 16);
  // no id: the name types the gg
  const p = build("T146_p.scx", ["Zerg", "SW", "Protoss", "NE", "3", "standard", "8강", "--ai-name=임성춘", "--player-name=홍진호"]);
  assert.equal(victory(p)[0].acts[3].text, "\x0e임성춘\x04: gg");
  assert.ok(victory(p).find(t => sw(t, BUILT, true)).conds.some(c => c.u === 64 && c.amt === 2), "probes");
});

test("without the computer's name a match ends as before, on destroying every building (T146)", { skip: !enabled }, () => {
  const m = build("T146_old.scx", ["Zerg", "SW", "Terran", "NE", "5"]);
  const wins = victory(m);
  assert.equal(wins.length, 1);
  // (T192: and only once: the won switch clear)
  assert.deepEqual(wins[0].conds.map(c => [c.type, c.u, c.amt, c.cmp]), [[2, BUILDINGS, 0, 1], [11, 0, 0, 3]]);
  assert.equal(wins[0].conds[1].sw, 99);
  // T179: the bases and defense buildings have switches of their own (from 100), the drops theirs (from 202); none of the gg's
  const gg = s => s === 200 || s === 201;
  assert.ok(!m.trig.some(t => t.conds.some(c => c.type === 11 && gg(c.sw)) || t.acts.some(a => a.type === 13 && gg(a.g2))), "a gg switch without the gg");
  assert.match(m.objectives, /상대의 건물을 모두 파괴하십시오/);
  assert.doesNotMatch(m.objectives, /GG/);
});
