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
| `selectNote` | 문자열 | 시나리오 고르기 화면에만 보여 줄 한 줄. 스타리그: "본 시나리오는 실제 스타리그 역사에 기반해서 재구성되었습니다." 그 밖의 안내 문구는 두지 않는다(사용자 결정 2026-12-25) |
| `type` | `"tournament"` | 1절 |
| `playableRaces` | `["Terran","Zerg","Protoss"]` | 고를 수 있는 종족. 종족마다 플레이어 선수와 길(`routes`)이 하나씩 있다 |
| `tournament` | 객체 | 대회 정보(4절) |
| `players` | `{종족: {name, race, handle, seed, gameId}}` | 종족별 플레이어 선수 |
| `entrants` | 배열 | 대회 참가자 전원(5절) |
| `bracket` | 객체 | 실제 대회 기록. 대진표에 그릴 다른 경기 결과(6절) |
| `broadcast` | 객체 | 중계진과 지켜야 할 규칙(8절) |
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
| `maps` | `[{id, name, version, file, traits, edges, record}]`. 경기와 대진표는 `id`로 가리킨다. `file`은 맵을 저장소에 넣은 뒤 채운다(지금은 null). 나머지는 4.1절 |
| `strength` | 단계별 상대 세기(9절) |
| `styleNote`, `styleSourceNote` | 상대 성향이 게임 설정이라는 안내, 선수 스타일을 찾지 못한 선수 |

### 4.1 맵의 특징과 유불리

| 칸 | 뜻 |
|---|---|
| `traits` | `[{text, source}]`: 맵의 특징. 맵 파일로 센 값(크기, 시작 위치, 자원 지대 수, 장애물)과 출처가 있는 사실만. 언제 말해도 된다 |
| `edges` | `[{text, matchup, from}]`: 중계진이 말해도 되는 유불리. `matchup`은 종족 머리글자를 abc순으로 잇는다(`TvZ`, `PvT`, `PvZ`). 경기 날짜가 `from` 이후이고 두 종족이 `matchup`일 때만 쓴다. `from`은 대진표에서 그날까지의 기록이 그 말을 받쳐 주는 날이다 |
| `record` | `{text, source, note}`: 대회 전체 종족 전적(위키백과). 결승까지 들어 있어 중계진은 숫자를 말하지 않는다. 사람이 확인하는 자료 |

- 당시 "어느 종족 맵"이라는 평가 자료는 찾지 못했다. 그래서 유불리는 이 대회 기록으로 받쳐지는 것만 둔다(라그나로크 테란 대 저그, 네오 레가시 오브 차 저그 대 테란). 나머지 경기의 `analyst` 줄은 맵의 특징을 말한다.

## 5. `players`와 `entrants`

- `players[종족]`: `name`(선수 이름), `race`, `handle`(대진표 원문에 있는 영문 아이디, 없으면 null), `seed`(시드 여부), `gameId`(게임 안에서 쓰는 아이디, 채팅의 gg 등. 모르면 null).
- `entrants`: `{name, race, seed, ro16, handle?, gameId, style, excluded?}`. `ro16`은 16강 조. 대진표의 이름과 종족은 여기서 찾는다.
  - `style`: `{text, source}` 또는 null. 2001년 무렵의 출처 있는 스타일만. null인 선수의 스타일은 중계진이 말하지 않는다.
  - `excluded: true`: 시나리오에서 이름을 뺀 선수. 이름 자리는 `bracket`을 포함해 모두 `"기록 제외"`이고, 대진과 승패 구조는 그대로다. 경기 상대로 쓰지 않는다.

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
| `notice` | `{start, ending}`. 칸은 남기되 스타리그는 세 편 모두 null(사용자 결정: 안내는 `selectNote` 한 줄만) |
| `bracketEdits` | 이 길에서 실제 대진표와 달라지는 것(7.3절) |
| `matches` | 플레이어가 치르는 경기, 순서대로(7.2절) |
| `ending` | `{text, finePrint}`. `text`는 "OOO 선수가 코카콜라 온게임넷 스타리그에서 우승하였습니다." `finePrint`는 작은 글씨 안내로, 스타리그는 세 편 모두 null |

### 7.2 `matches[]`

| 칸 | 뜻 |
|---|---|
| `id` | 경기 id(종족 안에서 고유). 저장할 때 이 id로 진행을 기록한다 |
| `stage`, `stageName` | `tournament.stages`의 id와 화면에 쓸 이름("16강 A조") |
| `set` | 다전제의 세트 번호. 조별 경기와 대표 한 경기만 하는 4강은 null |
| `opponent` | `{name, race}`. `entrants`에 있어야 한다 |
| `map` | `tournament.maps`의 id |
| `start` | `{player, opponent}`: `SW`·`NW`·`NE`·`SE`(T139 `build-ladder-match`의 시작 위치 이름). **게임 설정이다.** 실제 경기의 시작 위치는 자료에 없다 |
| `strength` | `{tier, style, gifts}`. `tier`는 세기 단계, `style`은 `standard`·`rush`·`macro`(T139). `gifts`(선택, T158)는 컴퓨터가 정한 시각에 본진에서 받는 유닛 `[{atSeconds, unitId, count, note}]`다(`atSeconds`는 게임 초, `unitId`는 스타크래프트 유닛 번호, 드랍십 11, 셔틀 69). 그 시각에 컴퓨터 본진이 살아 있고 플레이어 유닛이 그 자리에 없을 때만 생긴다. 수송선이면 1분 뒤 그 수송선으로 작은 견제 드랍(수송선마다 마린 3·메딕 1, 또는 질럿 2)이 한 번 온다. 코드에 선수 이름을 넣지 않고 이 칸으로 정한다. T156의 `startUnits`(시작 유닛)는 없앴다 |
| `bracketRef` | 이 경기가 대진표의 어느 칸인지. 플레이어가 이기면 그 칸의 승자가 플레이어가 된다 |
| `history` | `{kind, date, result, realSeat?, note}`. `kind`는 `real`(실제로 있었던 경기) 또는 `hypothetical`(가정한 경기). `result`는 실제 결과 `win`·`loss`, 가정한 경기는 null. `realSeat`은 가정한 경기에서 플레이어가 대신 앉은 실제 선수. `note`는 실제로 어떻게 되었는지 |
| `talkingPoints` | 중계진이 소개할 거리. 그 경기에 쓸 수 있는 맵 `traits`·`edges`와 두 선수의 `style`(있는 것만), 필요하면 대진 사실 한 줄 |
| `script` | `[{who: "caster" | "analyst" | "analyst2", text}]`. AI를 쓰지 않을 때의 기본 대본. 세 사람이 앞말을 받아 주고받는 5~6줄 대화(T160, 게임 안 브리핑에 초상화 셋이 번갈아 나온다): 첫 줄은 캐스터가 대진과 맵을 부르고, 해설 둘이 맵의 유불리·특징과 두 선수의 스타일을 짧은 물음과 답으로 이어 가고, 마지막 줄은 캐스터가 경기로 넘긴다. 한 사람이 두 줄을 이어 말하지 않는다. 한 줄 60자 안팎. 같은 줄을 여러 경기에 되풀이하지 않는다 |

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

## 8. `broadcast` (중계진)

- `caster`·`analyst`·`analyst2`: `{name, role, part}`. 스타리그는 당시 실제 중계진인 캐스터 정일훈, 해설 엄재경, 해설 김태형이다(사용자 결정 2026-12-25). `part`는 대본에서 맡는 줄이다. 대사는 게임을 위해 새로 쓴 것이다.
- `portraitUnitId`(T159, 셋 모두 선택): 경기 미션의 게임 안 브리핑에서 그 사람의 초상화로 쓸 게임 기본 유닛 번호. 사람 얼굴인 테란 유닛만 받는다(마린 0, 고스트 1, 벌처 2, 골리앗 3, 시즈 탱크 5, SCV 7, 레이스 8, 사이언스 베슬 9, 드랍십 11, 배틀크루저 12, 시민 15, 파이어뱃 32, 메딕 34, 발키리 58). 원작의 이름 있는 영웅이나 그 밖의 번호, 없는 값이면 기본값(캐스터 15, 해설 9, 해설2 12)을 쓴다. 두 사람이 같은 번호면 뒤 사람은 다른 얼굴로 바꾼다. 실제 인물의 사진이나 닮은 그림은 넣지 않는다.
- `rules`: 브리핑을 만들 때(AI든 기본 대본이든) 지킬 것. 서버-AI는 이 배열을 프롬프트에 그대로 넣는다.
  - 경기 소개(대진, 맵, 종족, 선수 스타일)만 짧게 말한다. 세 사람이 앞사람의 말을 받아 주고받는 대화로, 모두 5~6줄. 첫 줄은 캐스터가 대진과 맵을 부르고 마지막 줄은 캐스터가 경기로 넘긴다. 한 사람이 두 줄을 이어 말하지 않는다.
  - 중계진도 선수도 실존 인물이다. 개인사, 의견 다툼, 특정인 평가나 비하를 쓰지 않는다.
  - 실제 방송에서 한 말의 인용이나 유행어, 말버릇을 지어내지 않는다. 선수의 말이나 생각도 지어내지 않는다.
  - 맵 유불리는 `maps[].traits`와 그날 쓸 수 있는 `maps[].edges`만, 선수 스타일은 `entrants[].style`만 말한다.
  - 중계진은 그 경기 날에 서 있다. 아직 열리지 않은 경기의 결과를 말하지 않는다.
- 경기 전 브리핑 재료: 경기의 `stageName`, 상대, 맵, `talkingPoints`. 기본 대본은 `script`.
- `history.note`는 중계진이 말하지 않는다(그날의 중계진은 결과를 모른다). 화면이 "실제 기록" 같은 따로 된 자리에 보여 준다.

## 9. 상대 세기

- `tournament.strength.byStage`: `{ro16: 2, ro8: 3, semi: 5, final: [6, 7, 8]}`(T142 단계표). 경기의 `strength.tier`는 이 값을 따른다.
- `style`은 컴퓨터 상대의 게임 설정이다. 조사한 선수 스타일과 어울리게 골랐지만(임성춘 macro, 김정민 standard, 홍진호·임요환은 결승에서 rush와 standard를 번갈아) 실제 선수의 경기를 흉내 내는 것은 아니다.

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
- **클라이언트·디자인**: 대진표는 `bracket`에 `bracketEdits`와 플레이어가 이긴 경기를 덮어 그린다. 시나리오 고르기 화면에 `selectNote`, 끝날 때 `ending.text`. `notice`와 `finePrint`는 null이면 그리지 않는다.

## 12. 자료와 비워 둔 것 (스타리그)

- 실제 기록은 `work/P020-starleague/bracket-namuwiki.txt`(나무위키 대진표)와 1차안 `scenario-draft-11games.md`에서만 가져왔다. 경기 선택은 2차안 `scenario-draft.md`(6경기)를 따랐다.
- 비워 둔 것: 원문에서 정할 수 없는 조별 경기 맵(`map: null`), 8강 A조 재경기 2경기의 승자, 박정석 편의 3·4위전과 4강 2세트, 대부분 선수의 원문 영문 아이디(`handle`), 경기에 나오지 않는 선수의 게임 아이디(`gameId`), 출처를 찾지 못한 선수 스타일(박정석, 김신덕, 이근택, 장진남, 조정현), 맵 파일, 엔딩 그림.
- 박정석 편 8강은 장진남 선수와 라그나로크에서 치른다(`ro8.A.g2`, 실제로는 조정현 대 장진남). 원문으로는 그 경기의 맵을 정할 수 없어 가정한 경기의 게임 설정으로 쓴다(`history.note`).
- 선수 스타일과 맵 유불리의 출처: 한국어 위키백과(선수 문서, 대회 문서의 맵 전적 표), 게임메카 스타리그 회고 기사, 경향신문 2001년 9월 기사. 나무위키는 자동 읽기가 막혀(403) 읽지 않았고, Liquipedia·TL.net도 쓰지 않았다.
- 시작 위치는 자료에 없어 게임 설정으로 정했다.
- 실명과 대회·후원사 이름을 그대로 쓴다. 웹에 올리기 전에 사용자에게 한 번 더 여쭙는다(P020).

## 13. 서버 요청·응답 (T144)

서버-AI가 정한 대회 타입의 주소와 모양이다. 클라이언트·디자인은 이 절을 보고 화면을 준비한다. 대회는 아래 `/api/tournament/...`만 쓴다. 전쟁 타입의 주소에 대회 id를 넣으면 대회 저장은 바뀌지 않는다: `/api/start-campaign`, `/api/scenario-state`, `/api/generate-next-mission`, `/api/generate-turn-plan`, `/api/switch-race`, `/api/complete-mission`(승리)은 404이고, `/api/complete-mission`(패배)·`/api/scenario-settings`·`/api/state`는 전쟁 타입처럼 200으로 답하지만 대회 진행은 읽지도 쓰지도 않는다. `/api/reset-campaign {scenarioId}`만 대회 진행을 지운다(13.5).

### 13.1 켜는 방법 (지금은 숨김)

- 서버는 `scenarios/<id>/scenario.json`을 읽을 때 `type`을 먼저 본다. 없거나 `"war"`이면 지금처럼 전쟁 타입, `"tournament"`이면 대회 타입, 그 밖의 값은 목록에서 뺀다.
- `scenario.tournament.json`은 **로컬에서는 기본으로 읽는다**(T157: `StarCraftInfinity.exe`로 켜면 환경 변수 없이 목록에 보인다). 환경 변수 **`SCX_TOURNAMENT_PREVIEW=0`**(또는 `false`)이면 숨긴다. **온라인 모드에서는 이 값과 상관없이 늘 숨긴다**(실제 선수 이름이 들어 있어 공개는 사용자가 정한다).
- 켜져 있으면 `GET /api/scenarios` 목록에 대회 항목이 붙는다. 전쟁 항목에는 `type: "war"`가 붙는다.

```
{ id, name, subtitle, description, selectNote, type: "tournament", status, playableRaces,
  matchCount: 6, hasProgress, completed, completedMissions(이긴 경기 수), playerRace }
```

### 13.2 공통: 대회 보기(`tournament`)

시작, 상태, 결과 보고 응답은 모두 `tournament` 객체를 같은 모양으로 돌려준다. 진행이 없으면 `progress`가 null이다.

```
tournament: {
  scenarioId, name, subtitle, description, status, selectNote,   // selectNote: 고르기 화면의 한 줄, 없으면 null
  entrants: [ {name, race, excluded} ],   // 참가자 16명(대진표의 종족 색). 스타일·결과는 넣지 않는다. excluded면 name은 "기록 제외"
  info: { name, endingName, period: {start, end}, finalVenue, loseRule: "retry",
          stages: [...], maps: [{id, name, version}], styleNote },
  broadcast: { caster: {name, role}, analyst: {name, role}, analyst2: {name, role} | null,
               speakers: ["caster", "analyst", "analyst2"] },   // analyst2가 없는 데이터는 ["caster", "analyst"]
  races: { Terran: { player: {name, race, handle, seed}, history: "real" | "alternate",
                     story, notice: {start, ending} }, Zerg: {...}, Protoss: {...} },   // notice 칸은 null일 수 있다
  progress: null | {
    race, player: {name, race, handle, seed}, history: "real" | "alternate",
    phase: "ready_to_play" | "needs_mission" | "champion",   // needs_mission: 지금 경기의 미션 만들기가 실패해 다시 만들어야 함(13.5)
    currentMatchId,            // 우승 뒤에는 null
    today,                     // 지금 경기의 날짜(YYYY-MM-DD). 우승 뒤에는 대회 마지막 날
    wins, totalMatches,        // 이긴 경기 수, 전체 경기 수
    matches: [ {
      id, stage, stageName, set, date,
      status: "won" | "current" | "upcoming",
      opponent: {name, race} | null,       // upcoming이면 null (아직 누가 올라올지 모르는 날)
      map: {id, name} | null,              // upcoming이면 null
      historyKind: "real" | "hypothetical",
      realSeat,                            // 가정한 경기에서 플레이어가 대신 앉은 실제 선수, 아니면 null
      realRecord,                          // history.note. 이긴 경기에서만 채운다(그 전에는 결과가 드러나서 null)
      wins, losses                         // 이 경기를 이긴 수(0 또는 1), 진 수(재도전 횟수)
    } ],
    currentMatch: null | {
      id, stageName, set, date, opponent, map: {id, name},
      start: { player, opponent },          // SW·NW·NE·SE
      strength: { tier, style, builtLevel },  // builtLevel = 실제로 만든 단계(빌더는 1~8, T142)
      attempt,                              // 몇 번째 도전인가(1부터)
      matchArgs: { playerName, opponentName, opponentGameId, decidesTitle },   // 13.9
      mission: { fileName, downloadUrl, scxSizeBytes, baseMap, simulated, deployPath, deployWarning, generatedAtUtc },
      briefing: { source: "ai" | "script", lines: [ {who: "caster" | "analyst" | "analyst2", name, role, text} ], note }
    },
    ending: null | { text, finePrint, art: {note, file} },   // 우승했을 때만. finePrint는 null일 수 있다
    results: [ {matchId, outcome: "victory" | "defeat", atUtc, duration, apm, source} ]   // 보고한 경기 기록(재도전 포함)
  },
  bracket: null | 대진표(13.6)
}
```

### 13.3 대회 시작

`POST /api/tournament/start` `{ scenarioId, race }`

- 종족마다 정해진 선수와 길로 시작하고 첫 경기의 미션 파일을 만든다. 같은 대회의 저장이 있으면 새로 시작한다(전쟁 타입의 시작과 같다).
- 응답: `{ ok, action: "started", tournament, aiUsed, aiProvider, aiModel, aiNote, aiMode, aiSource, aiSourceReason, trial, aiQuotaExceeded, aiNotice }`
- 오류: 404 `tournament_not_found`(대회가 없거나 꺼져 있음), 400 `race_not_playable`, 401 `login_required`(온라인에서 계정이 아님, 전쟁 타입과 같음), 500 `tournament_map_missing`(맵 파일이 없음. 디버그 모드에서는 맵 없이 `simulated: true`로 계속한다)

### 13.4 상태

`GET /api/tournament/state?scenarioId=starleague_2001` → `{ ok, hasProgress, tournament }`

- AI를 부르지 않고 저장을 바꾸지 않는다.

### 13.5 결과 보고와 재도전, 엔딩

`POST /api/tournament/report` `{ scenarioId, outcome: "victory" | "defeat", replayBase64?, replayFileName? }`

- 경기 기록(시간, APM)은 전쟁 타입처럼 읽는다: 올린 리플레이, 없으면 로컬의 LastReplay.rep, 디버그 모드의 `?debugWin=true`는 모의 승리. 리플레이가 미션보다 오래되었으면 409 `notPlayed`.
- **이겼을 때**: 그 경기를 이긴 것으로 적고 다음 경기의 미션과 브리핑을 만든다. 응답 `action: "next_match"`.
  마지막 경기를 이기면 미션을 만들지 않고 `action: "champion"`, `progress.phase: "champion"`, `progress.ending`이 채워진다.
- **졌을 때(재도전)**: 진 횟수만 올린다. 미션 파일과 브리핑은 같은 것을 그대로 쓴다(AI를 다시 부르지 않고 체험 횟수를 쓰지 않는다. 전쟁 타입의 패배 뒤 재도전과 같다). 응답 `action: "retry"`, `currentMatch.attempt`가 하나 늘어난다. 따로 부를 재도전 주소는 없다.
- 우승한 뒤의 보고는 409 `tournament_finished`. 지금 경기의 미션이 없으면(`phase: "needs_mission"`) 409 `no_mission`.
- **다음 경기를 만들지 못했을 때**: 이긴 것은 저장되고 지금 경기는 다음 경기로 넘어가지만 미션은 없다(`phase: "needs_mission"`, `currentMatch.mission`·`briefing` null). 오류는 500 `tournament_map_missing`(맵 파일이 없음) 또는 500 `tournament_build_failed`(미션 파일을 만들다 실패). 체험 횟수는 쓰지 않는다.
- **경기 다시 만들기**: `POST /api/tournament/build` `{ scenarioId }`. 미션이 없을 때만 지금 경기의 미션과 브리핑을 만든다(체험·키·품질 규칙은 시작과 같다). 응답 `action: "rebuilt"`. 이미 미션이 있으면 409 `mission_exists`(같은 경기를 다시 만들어 체험 횟수를 더 쓰는 길은 없다), 진행이 없으면 404 `no_progress`, 우승 뒤에는 409 `tournament_finished`.
- 응답: `{ ok, action, tournament, duration, apm, source, ai... }` (ai 칸은 새 브리핑을 만들었을 때만 의미가 있다)

처음부터 다시 하기는 전쟁 타입과 같은 `POST /api/reset-campaign` `{ scenarioId }`이다.

### 13.6 대진표(`bracket`)

`bracket`(6절)에 `bracketEdits`(7.3절)와 플레이어가 이긴 경기를 서버가 덮어 준다. 화면은 이것만 그리면 된다.

- 모양은 6절과 같고, 칸마다 `ref`(예: `ro16.A.g5`)와 `status`가 붙는다.
  - `played`: 실제 기록(또는 이 길의 기록)을 보여 준다
  - `player_win`: 플레이어가 이긴 경기 / `assumed`: 이 길의 가정으로 플레이어가 이긴 칸(`assumedWins`)
  - `current`: 지금 치를 경기 / `upcoming`: 아직 열리지 않은 경기(`winner` null)
  - `unknown`: 이 길에서 결과를 알 수 없는 칸(`unknown`), `winner` null
- **가리기**: 지금 경기의 날짜(`today`)와 같거나 뒤인 경기의 결과는 `winner: null`, `status: "upcoming"`이다(같은 날의 다른 경기도 가린다. 하루 안의 순서를 모르기 때문). 예외는 둘: 플레이어가 이긴 경기, 그리고 플레이어가 지금 치르는 다전제에서 지금 세트보다 앞 세트(같은 날이어도 `played`로 보인다). 조의 `advanced`와 `note`는 그 조의 경기(재경기 포함)가 모두 `today` 전일 때만 채운다. 다전제의 `score`는 보이는 세트만 센다. 우승하면 모두 보인다.
- **선수 자리 가리기**: 단계마다 `seated`(true/false)가 붙는다. 그 단계의 첫 날보다 앞선 경기가 모두 끝나야(`today` 전) true다. false이면 조의 `members`는 null, 조 경기와 다전제의 `a`·`b`는 null이다(시작할 때 결승 칸으로 결말이 드러나지 않게).
- **재경기 가리기**: 조의 `rematch`는 그 조의 경기가 모두 끝나기(`today` 전) 전에는 null이다(재경기가 있다는 것도 누가 동률인지도 드러내지 않는다). 플레이어가 지금 그 재경기를 치르는 중이면 보인다. `seated`가 false인 단계에서는 재경기 경기의 `a`·`b`도 null이다.
- 덮어쓰는 순서: `replace`(`fromStage`부터 이름 바꾸기) → 플레이어 경기의 `realSeat`을 그 칸에서 플레이어로 바꾸기 → `drop`(칸 지우기) → `advanced` → `assumedWins` → `assumedRematch`(조의 `rematch`를 `{ assumed: true, note, games: [] }`로) → `unknown` → 플레이어가 이긴 경기 → 다전제 점수와 승자 다시 세기 → 가리기.
- 다전제의 승자: 세트를 과반 이긴 쪽. 플레이어의 길이 그 다전제에서 대표 경기만 치르는 경우(4강)는 그 경기를 이기면 플레이어가 승자다.

### 13.7 저장

- 진행은 `TournamentState`(`stateType: "tournament"`) 하나다: 종족, 지금 경기 id, 경기별 승패 수, 지금 미션과 브리핑, 기록.
- 로컬: `campaign/.../scenarios/<id>/tournament_state.json`. 온라인(Supabase): 전쟁 타입과 같은 `campaign_states` 표의 `world_state_json` 칸에 이 객체를 넣는다. **표는 바꾸지 않는다.** 시나리오 id가 달라 전쟁 캠페인의 행과 겹치지 않는다.
- 미션 파일은 전쟁 타입과 같은 곳(로컬 폴더, 온라인은 Storage `missions` 버킷)에 둔다. 로컬에서는 StarCraft Maps의 시나리오 폴더(`SCInfinity_Starleague2001`)에도 복사한다. 파일 이름은 `SL<경기 순서>_<종족>_<단계>.scx`(예: `SL01_Terran_Ro16.scx`).
- 맵: `scenarios/<id>/maps/`에서 `maps[].file`, 없으면 `<맵 id>.scx`를 찾는다(T148). 일반 맵 풀(`base_maps`)에는 섞이지 않는다.

### 13.8 경기 전 브리핑

- 재료: 대회 이름, 경기 날짜, `stageName`과 세트, 플레이어와 상대(이름, 종족), 맵 이름(결승이면 장소), 맵의 `traits`, 그날 쓸 수 있는 `edges`(경기 날짜가 `from` 이후이고 두 종족이 `matchup`인 것만), 두 선수의 `style`, `talkingPoints`, 중계진의 이름·역할·`part`(옛 데이터는 말투), `broadcast.rules`(그대로). 없는 재료는 "말하지 않는다"고 적어 준다. `story`, `history.note`, `record`, `excluded` 선수는 넣지 않는다(뒤의 일, 실제 결과, 결승까지 든 숫자, 뺀 선수).
- AI는 중계진의 대화만 쓴다(JSON `{"lines":[{"who":"caster"|"analyst"|"analyst2","text":"..."}]}`, `analyst2`는 데이터에 있을 때만). 서버가 검사해서 문제가 있으면 문제를 알려 주고 한 번 더 묻고, 그래도 문제가 있거나 AI를 쓰지 않으면 `script`를 쓴다(`source: "script"`).
- 검사(중계진도 선수도 실존 인물이라 경기 소개만 남긴다. 낱말 목록이 아니라 문장 꼴로 막는다, T144 검수 1):
  - 모양: 3~6줄(AI에게는 5~6줄의 대화를 요구하고, 예전의 3줄 대본도 받는다, T159), 한 줄 100자 이하, 첫 줄은 캐스터, 같은 사람이 두 줄을 이어 말하지 않음, 중계진이 모두 한 번은 말함, 말하는 사람은 데이터의 중계진뿐, 상대 이름과 맵 이름을 한 번은 말함.
  - 남의 대사: 줄이나 문장 맨 앞의 "이름:"은 누구의 이름이든 막는다(중계진·선수·게임 아이디·모르는 말. "1:0" 같은 점수는 이름이 아님). 따옴표 인용도 막는다.
  - 남의 말과 생각 옮기기: "~다고/라고/냐고/자고" + 하다·말하다·전하다·밝히다·듣다·묻다 등, "~다며"·"~라며", "~다더"·"~라더", "~답니다"·"~랍니다", "말처럼"·"말대로", "~에 따르면", "~겠다며/겠다고/겠다는", 각오·다짐·소감·의지 등. "~로 유명합니다", "~다고 봅니다", "바랍니다" 같은 보통 문장은 통과.
  - 아직 일어나지 않은 결과: "3:2" 같은 점수(다전제에서 이미 치른 세트 수보다 크면. 결승 2세트의 "1:0"은 통과), "이기게 되는"·"승리하게 됩니다", "결국 …이깁니다", 사실처럼 말하는 "이깁니다/승리합니다"("이기면 우승합니다"처럼 조건이면 통과), "우승했다".
  - 재료 밖 사람: 참가자 이름 중 재료에 없는 이름, `excluded` 선수, 성과 두 글자로 된 "○○○ 선수"가 재료에 없으면("상대 선수", "두 선수", "공격적인 선수"는 통과), 두 선수 말고 다른 참가자의 게임 아이디(예: "BoxeR"처럼 아이디의 4글자 이상 부분도).
  - 그 밖: 유행어·명언·방송 멘트, 개인사(가족, 나이, 학교, 군대, 건강 등, 낱말 단위라 "잡아내는"·"제대로"는 통과), 사람 평가(천재, 황제, 최강, 부진 등).
  - 다시 물을 때는 걸린 줄과 이유를 그대로 AI에 알려 준다.
- 체험 횟수·본인 키·AI 품질(높음/낮음) 규칙은 전쟁 타입 미션과 같다. 품질 낮음이면 AI를 부르지 않고 `script`를 쓴다. AI가 쓴 대본이 실제로 쓰였을 때만 체험 1회로 센다.
- 미션 파일의 게임 안 브리핑은 전쟁 미션의 회의 브리핑처럼 초상화 대화로 넣는다(T159): 맨 앞에 대회 이름과 단계 한 줄 → 말하는 사람이 처음 말하기 전에 자기 칸에 초상화가 나타난다(캐스터 0번, 해설 1번, 해설2 2번 칸) → 한 줄은 그 칸의 통신으로 초상화가 움직이고 "정일훈(캐스터): …"가 뜬다(음성 없이 짧은 신호음, 읽는 시간은 글 길이로, 길면 두 번에 나눔) → 모두 퇴장 → "곧 경기가 시작됩니다." AI에게는 서로 받아 이어 말하라고 하고, "엄재경 해설위원"처럼 서로 부르는 말은 허용한다.
- 서버 응답의 `briefing.lines`는 그대로다(화면에서 보일지는 클라이언트가 정한다).

### 13.9 경기 미션에 넘기는 값 (T146)

- 서버는 경기마다 `LadderMatch`에 넘길 값을 미리 정해 `currentMatch.matchArgs`로도 돌려준다: `{ playerName, opponentName, opponentGameId, decidesTitle }`.
- `opponentGameId`: 상대의 게임 아이디. `entrants[].gameId`(또는 `players[종족].gameId`)를 읽고, 없거나 null이면 상대 이름을 쓴다.
- `decidesTitle`: 이기면 우승하는 경기(그 길의 마지막 경기, 지금은 결승 3세트)이면 true.
- 미션 파일에는 `LadderMatch.Players(AiName = 상대 이름, AiId = gameId 또는 null, HumanName = 플레이어 이름, Final = decidesTitle)`로 넘긴다(T146: 상대가 그 아이디로 gg를 치고 끝난다).
