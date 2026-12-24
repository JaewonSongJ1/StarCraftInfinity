// A conference script that keeps every rule, built from the ids and the address a mission prompt gives: what a
// fake AI answers in the API tests (T035 briefing-ai, T106 trial missions). Not a test file itself.
"use strict";

// The names in "ENEMY SIDES THIS MISSION: A (…); B (…). …": each name before its parenthesis, which may hold ";" and ".".
function enemySides(prompt) {
  const at = prompt.indexOf("ENEMY SIDES THIS MISSION: ");
  if (at < 0) return [];
  const names = [];
  let depth = 0, name = "";
  for (const ch of prompt.slice(at + "ENEMY SIDES THIS MISSION: ".length)) {
    if (ch === "(") { if (depth++ === 0 && name.trim()) names.push(name.trim()); name = ""; continue; }
    if (ch === ")") { depth--; continue; }
    if (depth > 0) continue;
    if (ch === "." || ch === "\n") break;
    if (ch === ";") { name = ""; continue; }
    name += ch;
  }
  return names;
}

function scriptFor(prompt) {
  const cast = [...prompt.matchAll(/^\s*- "([^"]+)" = .*?, (ADJUTANT|ENEMY|ALLY)\b/gm)].map(m => ({ id: m[1], side: m[2] }));
  const address = (prompt.match(/starting with "([^"]+?),"/) || [])[1] || "사령관님";
  const adj = cast.find(c => c.side === "ADJUTANT").id;
  const guests = cast.filter(c => c.side !== "ADJUTANT").map(c => c.id);
  // T138: the sides the prompt says to name (T121 lineup: a turncoat side must be named, as a real AI is told to)
  const sides = enemySides(prompt);
  const events = [
    { type: "enter", who: adj },
    { type: "say", who: adj, ko: `${address}, 새 보고가 들어왔습니다.${sides.length ? ` 이번 상대는 ${sides.join(", ")}입니다.` : ""}`, en: "A new report." },
    { type: "notice", who: adj, ko: "통신이 연결됩니다.", en: "A call." },
    // one guest at a time, so nobody answers an intercepted enemy while it is there (T056 rule)
    ...guests.flatMap(g => [
      { type: "enter", who: g },
      { type: "say", who: g, ko: "우리 쪽 사정도 들어 두시오.", en: "Hear us." },
      { type: "leave", who: g },
    ]),
    { type: "say", who: adj, ko: "이번 작전의 목표를 완수해 주십시오.", en: "Complete the goal.", objective: true },
    { type: "leave", who: adj },
  ];
  return { title: "가짜 AI 작전", scene: "작전실에 낮은 경보음이 울립니다.", events, adj };
}

module.exports = { scriptFor };
