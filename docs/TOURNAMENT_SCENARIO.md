# 대회 타입 시나리오 규격

전쟁 지도 대신 대진표로 진행하는 "대회" 타입 시나리오의 데이터 규격입니다. 서버-AI(진행·저장·브리핑), 서버-맵(1:1 경기 미션), 클라이언트(대진표 화면)가 이 문서를 보고 작업합니다.

- 만든 작업: T143 (계획 P020). 첫 데이터: `scenarios/starleague_2001/scenario.tournament.json` (2001 코카콜라 스타리그)
- 상태: **초안.** 총괄이 서버-AI·클라이언트와 맞춘 뒤 승인한다. 바뀌면 이 문서와 데이터를 함께 고친다.
- 전쟁 타입 규격은 [SCENARIO_GUIDE.md](SCENARIO_GUIDE.md)에 있다. 이 문서는 대회 타입에만 해당한다.

## 1. 타입 칸

scenario.json 맨 위에 `type`을 둔다.

| 값 | 뜻 |
|---|---|
| 없음, `"war"` | 지금의 전쟁 타입(행성·대륙 지도, 영토, 외교). 지금 시나리오 4개는 이 칸이 없으므로 그대로 전쟁 타입이다 |
| `"tournament"` | 대회 타입(대진표, 1:1 경기) |

- 이미 있는 `kind`(`generative`·`fixed`, 미션을 AI로 만드는지)와는 다른 칸이다. 대회 타입은 `kind`를 쓰지 않는다.
- 모르는 `type` 값은 서버와 화면이 시나리오 목록에서 빼는 것을 권한다(잘못 열어 전쟁 캠페인으로 시작하지 않게).

## 2. 지금 게임에서 숨겨 두는 방법

서버(`ScenarioRepository`)와 클라이언트 목록 생성(`scripts/build-client-scenarios.cjs`), 시나리오 검사(`check-scenario.cjs --all`), 단위 테스트는 모두 `scenarios/<id>/scenario.json`만 읽는다. 그래서 대회 데이터는 **`scenario.tournament.json`** 이라는 이름으로 둔다.

- 서버와 화면이 `type: "tournament"`를 알게 되면, 그 작업에서 파일 이름을 `scenario.json`으로 바꾼다. 내용은 그대로 쓴다.
- 그 전까지는 시나리오 목록, `client/data/scenarios.js`, 검사 스크립트에 나타나지 않는다.
- `tests/unit/tournament-draft.test.cjs`가 이 파일이 아직 `scenario.json`이 아닌지와 데이터가 서로 맞는지 확인한다. 이름을 바꿀 때 이 테스트의 첫 항목도 함께 고친다.

## 3. 맨 위 칸

| 칸 | 형식 | 뜻 |
|---|---|---|
| `id`, `name`, `subtitle`, `description`, `author`, `status` | 전쟁 타입과 같다 | 시나리오 고르기 화면에 쓴다 |
| `type` | `"tournament"` | 1절 |
| `playableRaces` | `["Terran","Zerg","Protoss"]` | 고를 수 있는 종족. 종족마다 플레이어 선수와 길(`routes`)이 하나씩 있다 |
| `tournament` | 객체 | 대회 정보(4절) |
| `players` | `{종족: {name, race, handle, seed}}` | 종족별 플레이어 선수 |
| `entrants` | 배열 | 대회 참가자 전원(5절) |
| `bracket` | 객체 | 실제 대회 기록. 대진표에 그릴 다른 경기 결과(6절) |
| `broadcast` | 객체 | 가상 중계진과 지켜야 할 규칙(8절) |
| `routes` | `{종족: route}` | 종족별 경기 목록, 안내, 엔딩(7절) |
| `endingArt` | `{note, file}` | 엔딩 그림 설명. 그림이 생기면 `file`을 채운다 |

## 4. `tournament`

| 칸 | 뜻 |
|---|---|
| `name` | 대회 정식 이름(대진표 제목) |
| `endingName` | 엔딩 문구에 쓰는 이름 |
| `period` `{start, end}` | 대회 기간(YYYY-MM-DD) |
| `finalVenue`, `realChampion` | 결승 장소, 실제 우승자 |
| `loseRule` | `"retry"`: 지면 같은 경기를 다시 한다(탈락 없음) |
| `sources` | 실제 기록의 출처 |
| `stages` | `[{id, name, format, groups?, advance?, bestOf?}]`. `format`은 `group`(조별 리그) 또는 `series`(다전제) |
| `maps` | `[{id, name, version, file}]`. 경기와 대진표는 `id`로 가리킨다. `file`은 맵을 저장소에 넣은 뒤 채운다(지금은 null) |
| `strength` | 단계별 상대 세기. `provisional: true`이면 임시 값(9절) |
| `styleNote` | 상대 성향이 게임 설정이라는 안내 |

## 5. `players`와 `entrants`

- `players[종족]`: `name`(선수 이름), `race`, `handle`(자료에 있는 아이디, 없으면 null), `seed`(시드 여부).
- `entrants`: `{name, race, seed, ro16, handle?}`. `ro16`은 16강 조. 대진표의 이름과 종족은 여기서 찾는다.

## 6. `bracket` (실제 기록)

대진표 화면이 그리는 실제 대회 기록이다. 플레이어의 길에 따라 바뀌는 부분은 `routes[종족].bracketEdits`가 덮어쓴다(7.3절).

```
bracket.stages[]:
  { id: "ro16" | "ro8", groups: [ { id: "A", members: [4명],
        games: [ { id: "g1", date, map, a, b, winner } ×6 ],
        rematch: null | { date, games: [ { id: "r1", map, a, b, winner, note? } ], note },
        advanced: [1위, 2위], note? } ] }
  { id: "semi" | "third" | "final", series: [ { id, date, a, b, venue?,
        sets: [ { set: 1, map, winner } ], score: [a 승, b 승], winner } ] }
```

- `map: null`은 원문에서 정할 수 없는 맵이다. 원문은 이웃 경기의 맵이 같으면 칸을 합쳐 적어 일부 경기의 맵을 알 수 없다. 지어내지 않고 비워 둔다.
- `winner: null`은 원문 표기가 서로 맞지 않아 정할 수 없는 경기다(8강 A조 재경기 2경기).
- 8강 경기 날짜는 원문의 날짜 3개에 조별 여섯 경기를 두 경기씩 나눈 것이다(`bracket.note`).
- 경기를 가리킬 때는 점으로 잇는다: `ro16.A.g5`, `ro8.B.rematch`, `semi.B.s2`, `final.final.s1`.

## 7. `routes[종족]`

### 7.1 칸

| 칸 | 뜻 |
|---|---|
| `player` | 플레이어 선수 이름 |
| `history` | `"real"`(실제 대진을 그대로 걷는 길) 또는 `"alternate"`(실제 역사와 다른 길) |
| `story` | 이 길의 줄거리(사람과 AI 브리핑이 읽는다) |
| `notice.start` | 이 길을 고를 때 보여 줄 안내. `alternate`는 반드시 "실제 역사와 다른 가상의 이야기"라고 밝힌다 |
| `notice.ending` | 엔딩에서 보여 줄 안내(= `ending.finePrint`) |
| `bracketEdits` | 이 길에서 실제 대진표와 달라지는 것(7.3절) |
| `matches` | 플레이어가 치르는 경기, 순서대로(7.2절) |
| `ending` | `{text, finePrint}`. `text`는 "OOO 선수가 코카콜라 온게임넷 스타리그에서 우승하였습니다." `finePrint`는 작은 글씨 안내, `real`이면 null |

### 7.2 `matches[]`

| 칸 | 뜻 |
|---|---|
| `id` | 경기 id(종족 안에서 고유). 저장할 때 이 id로 진행을 기록한다 |
| `stage`, `stageName` | `tournament.stages`의 id와 화면에 쓸 이름("16강 A조") |
| `set` | 다전제의 세트 번호. 조별 경기와 대표 한 경기만 하는 4강은 null |
| `opponent` | `{name, race}`. `entrants`에 있어야 한다 |
| `map` | `tournament.maps`의 id |
| `start` | `{player, opponent}`: `SW`·`NW`·`NE`·`SE`(T139 `build-ladder-match`의 시작 위치 이름). **게임 설정이다.** 실제 경기의 시작 위치는 자료에 없다 |
| `strength` | `{tier, style}`. `tier`는 세기 단계, `style`은 `standard`·`rush`·`macro`(T139) |
| `bracketRef` | 이 경기가 대진표의 어느 칸인지. 플레이어가 이기면 그 칸의 승자가 플레이어가 된다 |
| `history` | `{kind, date, result, realSeat?, note}`. `kind`는 `real`(실제로 있었던 경기) 또는 `hypothetical`(가정한 경기). `result`는 실제 결과 `win`·`loss`, 가정한 경기는 null. `realSeat`은 가정한 경기에서 플레이어가 대신 앉은 실제 선수. `note`는 실제로 어떻게 되었는지 |
| `talkingPoints` | 중계진이 소개할 거리. 자료에 있는 사실과 이 길에서 앞서 일어난 일만 쓴다 |
| `script` | `[{who: "caster" | "analyst", text}]`. AI를 쓰지 않을 때의 기본 대본 |

- 경기 수는 세 종족이 같다(지금은 6경기: 16강, 8강, 4강, 결승 1~3세트).
- 지면 같은 경기를 다시 한다(`loseRule: "retry"`). 모두 이겨야 엔딩이다.
- 결승은 같은 상대와 세 세트를 치르고, 플레이어가 3:0으로 우승한다.

### 7.3 `bracketEdits`

플레이어가 이긴 경기는 `bracketRef`만으로 승자가 바뀐다. 그 밖에 바뀌는 것만 적는다.

| 칸 | 뜻 |
|---|---|
| `advanced` | `{"ro16.A": [1위, 2위]}`: 순위가 달라지는 조 |
| `drop` | 이 길에서 그리지 않는 칸(재경기가 필요 없어진 조, 결승 4·5세트, 대진이 달라져 알 수 없는 3·4위전) |
| `replace` | `[{from, to, fromStage}]`: `fromStage`부터 `from`의 자리를 `to`가 이어받는다 |
| `assumedWins` | 플레이어가 치르지 않지만 이 길의 가정으로 플레이어가 이긴 칸 |
| `assumedRematch` | 가정 때문에 생긴 재경기. 경기 내용은 모르니 글로만 그린다 |
| `unknown` | 이 길에서 결과를 알 수 없어 비워 두는 칸 |
| `note` | 사람이 읽는 설명 |

## 8. `broadcast` (가상 중계진)

- `caster`·`analyst`: `{name, role, voice}`. 실존 중계진의 이름을 쓰지 않는다. 스타리그는 캐스터 윤태하, 해설 백서진이다(둘 다 지어낸 이름).
- `rules`: 브리핑을 만들 때(AI든 기본 대본이든) 지킬 것. 서버-AI는 이 배열을 프롬프트에 그대로 넣는다.
  - 실제 선수가 하지 않은 말을 본인의 말로 쓰지 않는다. 선수의 생각이나 각오를 대신 말하지 않는다.
  - 선수를 깎아내리지 않는다.
  - 실제 기록은 `bracket`과 경기별 `history`, `talkingPoints`에 있는 것만 말한다.
  - 중계진은 그 경기 날에 서 있다. 아직 열리지 않은 경기의 결과를 말하지 않는다.
  - `alternate` 길에서는 그 길에서 일어난 일을 기준으로 말한다. 실제 역사와 다르다는 안내는 화면(`notice`)이 한다.
- 경기 전 브리핑 재료: 경기의 `stageName`, 상대, 맵, `talkingPoints`, 그 길에서 앞서 치른 경기 결과. 기본 대본은 `script`.
- `history.note`는 중계진이 말하지 않는다(그날의 중계진은 결과를 모른다). 화면이 "실제 기록" 같은 따로 된 자리에 보여 준다.

## 9. 상대 세기 (임시)

- `tournament.strength.byStage`: `{ro16: 2, ro8: 3, semi: 4, final: [5, 6, 7]}`. 경기의 `strength.tier`는 이 값을 따른다.
- **임시 값이다.** T142(서버-맵)가 단계표를 정하면 바꾸고 `provisional`을 지운다. 지금 빌더는 1~5단계이고, 6·7은 T142에서 만들 결승용 단계 자리다.
- `style`은 컴퓨터 상대의 게임 설정이다. 실제 선수의 경기 성향을 나타내지 않는다. 같은 단계 안에서 경기마다 느낌이 다르도록 섞었다.

## 10. 전쟁 타입 칸은 어떻게 하나

대회 타입에는 아래 칸을 **넣지 않는다.** 서버와 화면은 `type: "tournament"`일 때 이 칸을 읽지 않는다.

| 칸 | 대회 타입에서 |
|---|---|
| `nodes`, `routes`(전쟁 타입의 연결선), `territoryMap`, `mapBackdrop`, `continents`, `sectorName`, `planetName` | 없음. 지도 대신 대진표 |
| `factions`, `playerFactionId`, `traitorFactions`, `enemyAlliances`, `diplomacyDefaults` | 없음. 세력·외교가 없다 |
| `startLayout`, `initialLayoutsByRace`, `historicalEvents`, `historicalBattles` | 없음. 시작 판도가 없고, 경기 순서는 `routes[종족].matches`가 정한다 |
| `raceStorylines`, `heroes`, `briefingCast`, `vocabulary`, `briefingMedium` | 없음. 대신 `routes[종족].story`, `players`, `broadcast` |
| `missionCountOptions`, `arc`, `bonuses`, `kind` | 없음. 경기 수는 `matches` 길이로 정해진다 |
| `history`(전쟁 타입의 연표) | 없음. 실제 기록은 `bracket` |

- 이름이 겹치는 `routes`는 대회 타입에서 종족별 길이다(전쟁 타입에서는 도시 연결선). 서버가 `ScenarioDefinition`으로 읽는다면 대회 타입은 다른 모델로 읽어야 한다(전쟁 타입의 `routes`는 `List<List<string>>`이라 형식이 맞지 않으면 시나리오 전체를 읽지 못한다).
- `SCENARIO.md`는 아직 두지 않는다. 브리핑 재료는 scenario 파일 안에 모두 있다.

## 11. 역할별로 할 일 (제안)

- **서버-AI**: `type`으로 캠페인 시작을 나눈다. 진행 상태는 종족, 현재 경기 id, 경기별 승패 횟수(재도전 포함)면 된다. 경기 전 브리핑은 8절 재료와 `rules`로 만들고, AI를 쓰지 않거나 실패하면 `script`를 쓴다.
- **서버-맵**: 경기의 `map`·`start`·`strength`를 `build-ladder-match`의 맵·시작 위치·단계·성향으로 넘긴다. 맵 4개를 저장소에 넣은 뒤 `tournament.maps[].file`을 채운다(콘텐츠).
- **클라이언트·디자인**: 대진표는 `bracket`에 `bracketEdits`와 플레이어가 이긴 경기를 덮어 그린다. 시작할 때 `notice.start`, 끝날 때 `ending.text`와 `finePrint`.

## 12. 자료와 비워 둔 것 (스타리그)

- 실제 기록은 `work/P020-starleague/bracket-namuwiki.txt`(나무위키 대진표)와 1차안 `scenario-draft-11games.md`에서만 가져왔다. 경기 선택은 2차안 `scenario-draft.md`(6경기)를 따랐다.
- 비워 둔 것: 원문에서 정할 수 없는 조별 경기 맵(`map: null`), 8강 A조 재경기 2경기의 승자, 박정석 편의 3·4위전과 4강 2세트, 대부분 선수의 아이디(`handle`), 맵 파일, 엔딩 그림.
- 박정석 편 8강 경기의 맵(라그나로크)은 1차안의 추정이다. 원문으로는 정할 수 없는 칸이라 가정한 경기의 게임 설정으로 쓴다(`history.note`).
- 시작 위치는 자료에 없어 게임 설정으로 정했다.
- 실명과 대회·후원사 이름을 그대로 쓴다. 웹에 올리기 전에 사용자에게 한 번 더 여쭙는다(P020).
