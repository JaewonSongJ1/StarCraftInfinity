// T052 item 8 (from T053): a world-situation title longer than its limit (34 characters for an event, 38 for an
// AI title) was cut in the middle, often inside a bracket. Now it is cut before a bracket that would be left open,
// else at a space in its second half, and ends with "…"; a title that fits is left as it is.
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const LOCAL_WS = process.env.SCI_LOCAL_WS;
const SCXTOOL = path.join(LOCAL_WS, "..", "server", "ScxTool.dll");

function clip(text, max) {
  const r = spawnSync("dotnet", [SCXTOOL, "clip-title", text, String(max)], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.replace(/\r?\n$/, "");
}

test("a long world-situation title is cut before an open bracket or at a space, with an ellipsis (T052)", () => {
  // fits: unchanged
  assert.equal(clip("최종 결전의 서막", 34), "최종 결전의 서막");
  const exact = "가".repeat(34);
  assert.equal(clip(exact, 34), exact);

  // a bracket the cut would leave open: everything from it goes
  assert.equal(clip("세계 정세: 북부 전선 붕괴 (테란 자치령과 프로토스 연합군)", 25), "세계 정세: 북부 전선 붕괴…");
  assert.equal(clip("칼디르 함락 「저그 무리의 대공세가 시작되다」", 20), "칼디르 함락…");
  // a closed bracket stays, the cut falls at a space
  assert.equal(clip("[긴급] 칼디르 방어선 돌파, 저그 무리가 남하 중", 20), "[긴급] 칼디르 방어선 돌파…");
  // no space in the second half: a hard cut, still with the ellipsis
  assert.equal(clip("가".repeat(50), 34), "가".repeat(33) + "…");

  for (const [t, max] of [["세계 정세: 북부 전선 붕괴 (테란 자치령과 프로토스 연합군)", 25], ["[긴급] 칼디르 방어선 돌파, 저그 무리가 남하 중", 20], ["가".repeat(50), 34]]) {
    const c = clip(t, max);
    assert.ok(c.length <= max, `${c} is ${c.length} characters`);
    const opens = (c.match(/[(\[「]/g) || []).length, closes = (c.match(/[)\]」]/g) || []).length;
    assert.equal(opens, closes, `${c}: a bracket left open`);
  }
});
