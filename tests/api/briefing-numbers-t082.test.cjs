// T082: times in briefing lines in Arabic digits. The voice read "여섯 분 뒤" (sample 4, S1) as "six persons later".
//   - a Korean number word before 분, 시간 or 초 becomes digits ("여섯 분 뒤" -> "6분 뒤", "십팔 분" -> "18분")
//   - "세 분" meaning three people stays: a native number (or 이, this) before 분 counts as minutes only before a
//     time word (뒤, 후, 간격, 마다, 안, 동안, 이내, 만에, 남았, 전, 째); 안녕, 전투, 후퇴 are not time words
//   - the conference checker leaves the lines so (the S1 lines of sample 4), and the prompt asks for digits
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
  const r = spawnSync("dotnet", [SCXTOOL, ...args], { encoding: "latin1", maxBuffer: 64 * 1024 * 1024 });
  const out = Buffer.from((r.stdout || "") + (r.stderr || ""), "latin1").toString("utf8");
  assert.equal(r.status, 0, out.slice(0, 2000));
  return out.trim();
}

// [line, as the checker leaves it]
const CASES = [
  // sample 4, S1
  ["포자 무리여, 인간들의 강하선이 착륙장에 닿으면 여섯 분 뒤에 첫 공세를 개시하라!", "포자 무리여, 인간들의 강하선이 착륙장에 닿으면 6분 뒤에 첫 공세를 개시하라!"],
  ["그 뒤로는 세 분 간격으로 파상 공세를 퍼부어 놈들의 지상군 기지를 짓밟아라!", "그 뒤로는 3분 간격으로 파상 공세를 퍼부어 놈들의 지상군 기지를 짓밟아라!"],
  ["다 들었어. 징그러운 놈이 아주 친절하게 시간표까지 읊어 주네? 여섯 분마다 오겠다 이거지?", "다 들었어. 징그러운 놈이 아주 친절하게 시간표까지 읊어 주네? 6분마다 오겠다 이거지?"],
  ["정확히는 강하 후 육 분 뒤 첫 공세, 이후 삼 분 간격입니다! 게다가 그루즈가 직접 옵니다.", "정확히는 강하 후 6분 뒤 첫 공세, 이후 3분 간격입니다! 게다가 그루즈가 직접 옵니다."],
  // caught
  ["십팔 분 안에 끝내야 합니다.", "18분 안에 끝내야 합니다."],
  ["제한 시간은 십팔 분입니다.", "제한 시간은 18분입니다."],
  ["두 시간 동안 버티십시오.", "2시간 동안 버티십시오."],
  ["삼십 초 남았습니다!", "30초 남았습니다!"],
  ["열두 분 뒤 증원이 옵니다.", "12분 뒤 증원이 옵니다."],
  ["이십오 분 후에 철수한다.", "25분 후에 철수한다."],
  ["다섯 분 이내로 도착합니다.", "5분 이내로 도착합니다."],
  ["오 분 만에 무너졌다.", "5분 만에 무너졌다."],
  ["세분 뒤에 출발한다.", "3분 뒤에 출발한다."],
  // left alone
  ["세 분 모두 들어오셨습니다.", "세 분 모두 들어오셨습니다."],
  ["이 분이 새로 오신 사령관입니다.", "이 분이 새로 오신 사령관입니다."],
  ["두 분께서 직접 오셨군요.", "두 분께서 직접 오셨군요."],
  ["세 분 안녕하십니까.", "세 분 안녕하십니까."],
  ["네 분 전투 준비를 하십시오.", "네 분 전투 준비를 하십시오."],
  ["이 시간에 무슨 일인가?", "이 시간에 무슨 일인가?"],
  ["분수령이 될 싸움입니다.", "분수령이 될 싸움입니다."],
  ["6분 뒤부터 3분 간격으로 두 갈래 교전이 예상됩니다.", "6분 뒤부터 3분 간격으로 두 갈래 교전이 예상됩니다."],
  ["베스핀 가스 5,000을 모아라.", "베스핀 가스 5,000을 모아라."],
];

test("times written with Korean number words become digits; people stay (T082)", { skip: !enabled }, () => {
  const got = scxTool("time-digits", CASES.map(c => c[0]).join("|")).split("|");
  CASES.forEach(([line, want], i) => assert.equal(got[i], want, line));
});

test("the prompt asks for times in digits (T082)", { skip: !enabled }, () => {
  const src = fs.readFileSync(path.resolve(__dirname, "..", "..", "tools", "ScxTool", "ConferenceDirector.cs"), "utf8");
  assert.match(src, /Arabic digits/);
  assert.match(src, /KoreanNumbers\.Digits/);
  const ai = fs.readFileSync(path.resolve(__dirname, "..", "..", "tools", "ScxTool", "AiMissionDirector.cs"), "utf8");
  assert.match(ai, /Arabic digits/);
});
