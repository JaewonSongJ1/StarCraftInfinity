// T070: the briefing checker and the built-in lines after the T062 review.
//   - a wipe-out order in a mission that is not one is caught also as a plain order or a resolve ("쓸어버려!",
//     "섬멸한다."), while feelings, denials, the enemy's aim and questions still pass (the case table below)
//   - built-in lines keep each speaker's register: 존댓말 people say the plain template lines politely
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = LOCAL_WS ? path.join(LOCAL_WS, "..", "server", "ScxTool.dll") : "";
const enabled = !!LOCAL_WS && fs.existsSync(SCXTOOL);

function scxTool(...args) {
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", maxBuffer: 256 * 1024 * 1024 });
  const out = Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8");
  assert.equal(r.status, 0, out.slice(0, 2000));
  return out.trim();
}

// [wipe-out order?, line] in a survival, resource or ally-rescue mission, said by the player's side.
const CASES = [
  [1, "적을 모조리 쓸어버려!"],
  [1, "섬멸해!"],
  [1, "전멸시켜!"],
  [1, "박살 내!"],
  [1, "박살 내 버리자!"],
  [1, "우리는 적을 섬멸한다."],
  [1, "섬멸합니다."],
  [1, "섬멸할 것입니다."],
  [1, "놈들을 전멸시키겠습니다!"],
  [1, "남김없이 섬멸하자!"],
  [1, "섬멸하십시오."],          // caught since T062
  [1, "섬멸하라!"],
  [1, "섬멸해야 합니다."],
  [0, "모조리 짓밟아 주겠습니다!"],   // a feeling
  [0, "모조리 짓밟아 주마!"],
  [0, "전멸시킬 필요는 없다, 버티기만 해라!"],   // denied
  [0, "섬멸하지 말고 버티십시오."],
  [0, "놈들은 우리를 섬멸할 것이다."],   // the enemy's aim
  [0, "적이 아군을 전멸시키려 합니다!"],
  [0, "놈들이 섬멸하려 한다."],
  [0, "섬멸이라도 할 셈이냐?"],          // a question
  [0, "박살 내기엔 시간이 부족해."],      // the assault word is not the verb that ends the line
  [0, "지난번엔 놈들을 박살 냈지."],
  [0, "이번엔 섬멸이 목적이 아니다."],
  [0, "초토화된 거리를 지나 진지를 지켜라."],
  [0, "박살 난 방벽부터 메워라!"],
];

test("the checker reads plain orders and resolves as wipe-out orders, not feelings, denials or the enemy's aim", { skip: !enabled }, () => {
  const got = scxTool("assault-order", CASES.map(c => c[1]).join("|"));
  const wrong = CASES.filter((c, i) => String(c[0]) !== got[i]).map(c => `${c[0] ? "missed" : "caught"}: ${c[1]}`);
  assert.deepEqual(wrong, []);
});

test("plain built-in lines in 존댓말 and back", { skip: !enabled }, () => {
  const plain = ["돌파한다!", "하나도 남기지 않겠다.", "우리 것이다.", "작은 부대다.", "큰소리는 거기까지다.", "와 봐라.", "한 발짝도 내주지 마라.",
    "결판을 내자.", "몰아내 주마.", "끝난 줄 아나?", "무엇을 하겠다는 거냐.", "어리석군.", "들어오겠다고?", "바쁠 텐데.", "이미 끝났다."];
  const polite = ["돌파합니다!", "하나도 남기지 않겠습니다.", "우리 것입니다.", "작은 부대입니다.", "큰소리는 거기까지입니다.", "와 봐요.", "한 발짝도 내주지 마세요.",
    "결판을 내시죠.", "몰아내 주겠습니다.", "끝난 줄 압니까?", "무엇을 하겠다는 겁니까.", "어리석군요.", "들어오겠다고요?", "바쁠 텐데요.", "이미 끝났습니다."];
  assert.deepEqual(scxTool("register-lines", "formal", plain.join("|")).split("|"), polite);
  // Polite lines stay as they are; plain speech turns them back (T035).
  assert.deepEqual(scxTool("register-lines", "formal", "합니다.|하십시오.|있습니까?").split("|"), ["합니다.", "하십시오.", "있습니까?"]);
  assert.deepEqual(scxTool("register-lines", "informal", "증원이 곧 도착합니다.|막아 내십시오.").split("|"), ["증원이 곧 도착한다.", "막아 내라."]);
});

test("every built-in conference keeps each speaker's register: no register slips in any sample", { skip: !enabled }, () => {
  const j = JSON.parse(scxTool("briefing-samples", LOCAL_WS).replace(/^\uFEFF/, ""));
  assert.ok(j.samples.length > 100, `${j.samples.length} samples`);
  const slips = [], problems = [];
  for (const s of j.samples) {
    for (const n of s.styleNotes || []) if (n.startsWith("말투")) slips.push(`${s.scenario}/${s.faction}/${s.meeting}: ${n}`);
    for (const p of s.problems || []) problems.push(`${s.scenario}/${s.meeting}: ${p}`);
  }
  assert.deepEqual(slips.slice(0, 10), []);
  assert.deepEqual(problems.slice(0, 10), []);
});
