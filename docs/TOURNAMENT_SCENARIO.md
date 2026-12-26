# 대회 타입 시나리오 규격

전쟁 지도 대신 대진표로 진행하는 "대회" 타입 시나리오의 데이터 규격입니다. 서버-AI(진행·저장·브리핑), 서버-맵(1:1 경기 미션), 클라이언트(대진표 화면)가 이 문서를 보고 작업합니다.

- 만든 작업: T143 (계획 P020). 첫 데이터: `scenarios/starleague_2001/scenario.json` (2001 코카콜라 스타리그. T170까지는 `scenario.tournament.json`이라는 초안 이름이었다)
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

## 2. 파일 이름과 전쟁 타입을 읽는 곳 (T170)

대회도 전쟁 타입처럼 `scenarios/<id>/scenario.json`에 둔다. 공개 여부는 다른 시나리오처럼 `status`로 정한다(`in_development`이면 목록 맨 아래에 보이고 새로 시작할 수 없다).

- T143~T169에는 `scenario.tournament.json`이라는 초안 이름으로 두고 숨김 스위치(`SCX_TOURNAMENT_PREVIEW`)로 로컬에서만 보였다. T170에서 이름을 바꾸고 스위치를 없앴다(사용자 결정 2026-12-25: 온라인에도 공개, 실제 선수 이름 사용).
- 전쟁 타입만 읽는 곳은 `type`이 없거나 `"war"`인 파일만 읽는다:
  - 서버 `ScenarioRepository.LoadScenario`: 전쟁 목록과 전쟁 주소에 대회가 들어가지 않는다(13절).
  - `scripts/build-client-scenarios.cjs`: `client/data/scenarios.js`(서버 연결 전 화면)에 대회를 넣지 않는다. 대회는 서버 목록(13.1)으로만 보인다.
  - `check-scenario.cjs`: `--all`은 대회를 건너뛰고, 대회 폴더를 직접 주면 "검사하지 않는다" 경고만 낸다.
- `tests/unit/tournament-draft.test.cjs`가 데이터가 서로 맞는지와 위 세 곳이 대회를 건너뛰는지 확인한다.
- 이미 저장된 진행은 그대로 이어진다. 진행은 시나리오 id(`starleague_2001`)로 저장되고 파일 이름과 상관없다(13.7).

## 3. 맨 위 칸

| 칸 | 형식 | 뜻 |
|---|---|---|
| `id`, `name`, `subtitle`, `description`, `author`, `status` | 전쟁 타입과 같다 | 시나리오 고르기 화면에 쓴다 |
| `order` | 정수 | 시나리오 목록의 자리. 전쟁 타입과 같은 줄에서 함께 센다(13.1). 스타리그는 4 |
| `selectNote` | 문자열 | 시나리오 고르기 화면에만 보여 줄 한 줄. 스타리그: "본 시나리오는 실제 스타리그 역사에 기반해서 재구성되었습니다." 그 밖의 안내 문구는 두지 않는다(사용자 결정 2026-12-25) |
| `type` | `"tournament"` | 1절 |
| `playableRaces` | `["Terran","Zerg","Protoss"]` | 고를 수 있는 종족. 종족마다 플레이어 선수와 길(`routes`)이 하나씩 있다 |
| `tournament` | 객체 | 대회 정보(4절) |
| `players` | `{종족: {name, race, handle, seed, gameId}}` | 종족별 플레이어 선수 |
| `entrants` | 배열 | 대회 참가자 전원(5절) |
| `bracket` | 객체 | 실제 대회 기록. 대진표에 그릴 다른 경기 결과(6절) |
| `routes` | `{종족: route}` | 종족별 경기 목록, 안내, 엔딩(7절) |
| `endingArt` | `{note, file}` | 엔딩 그림 설명. 그림이 생기면 `file`을 채운다 |

## 4. `tournament`

| 칸 | 뜻 |
|---|---|
| `name` | 대회 정식 이름(대진표 제목) |
| `shortName` | 경기 미션의 캐스터 한 줄과 목표에 쓰는 짧은 이름(T162). 스타리그: "코카콜라 스타리그". 없으면 `name` |
| `endingName` | 엔딩 문구에 쓰는 이름 |
| `period` `{start, end}` | 대회 기간(YYYY-MM-DD) |
| `finalVenue`, `realChampion` | 결승 장소, 실제 우승자 |
| `loseRule` | `"retry"`: 지면 같은 경기를 다시 한다(탈락 없음) |
| `sources` | 실제 기록의 출처 |
| `stages` | `[{id, name, format, groups?, advance?, bestOf?}]`. `format`은 `group`(조별 리그) 또는 `series`(다전제) |
| `maps` | `[{id, name, version, file, starts?, excludedStarts?}]`. 경기와 대진표는 `id`로 가리킨다. `starts`(선택, T182)는 경기가 쓸 수 있는 시작 자리(없으면 네 곳), `excludedStarts`는 쓰지 않는 자리 짝 `[{pair: [자리, 자리], note}]`(어느 쪽이 플레이어든)와 그 이유다(14절). `name`은 캐스터 한 줄에 쓰는 맵 이름이다. `file`은 맵을 저장소에 넣은 뒤 채운다(지금은 null). T147의 `traits`·`edges`·`record`는 중계진 대본용이라 T162에서 없앴다 |
| `strength` | 단계별 상대 세기(9절) |
| `styleNote` | 상대 성향이 게임 설정이라는 안내 |

## 5. `players`와 `entrants`

- `players[종족]`: `name`(선수 이름), `race`, `handle`(대진표 원문에 있는 영문 아이디, 없으면 null), `seed`(시드 여부), `gameId`(게임 안에서 쓰는 아이디, 채팅의 gg 등. 모르면 null).
- `entrants`: `{name, race, seed, ro16, handle?, gameId, excluded?}`. `ro16`은 16강 조. 대진표의 이름과 종족은 여기서 찾는다. T147의 `style`(중계진 대본용)은 T162에서 없앴다.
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
| `story` | 이 길의 줄거리(사람이 읽는다) |
| `notice` | `{start, ending}`. 칸은 남기되 스타리그는 세 편 모두 null(사용자 결정: 안내는 `selectNote` 한 줄만) |
| `bracketEdits` | 이 길에서 실제 대진표와 달라지는 것(7.3절) |
| `matches` | 플레이어가 치르는 경기, 순서대로(7.2절) |
| `ending` | `{text, finePrint}`. `text`는 "OOO 선수가 코카콜라 온게임넷 스타리그에서 우승하였습니다." `finePrint`는 작은 글씨 안내로, 스타리그는 세 편 모두 null |

### 7.2 `matches[]`

| 칸 | 뜻 |
|---|---|
| `id` | 경기 id(종족 안에서 고유). 저장할 때 이 id로 진행을 기록한다 |
| `stage`, `stageName` | `tournament.stages`의 id와 화면에 쓸 이름("16강 A조"). 경기 이름은 이 이름에 경기 번호를 붙인다(8절) |
| `set` | 다전제의 세트 번호. 조별 경기와 대표 한 경기만 하는 4강은 null |
| `opponent` | `{name, race}`. `entrants`에 있어야 한다 |
| `map` | `tournament.maps`의 id |
| `start` | `{player, opponent}`: `SW`·`NW`·`NE`·`SE`(T139 `build-ladder-match`의 시작 위치 이름). **게임 설정이다.** 실제 경기의 시작 위치는 자료에 없다. T182부터 서버는 이 칸을 쓰지 않고 파일을 만들 때마다 자리를 뽑는다(14절). 명령줄 `build-tournament-match`를 씨앗 없이 부를 때만 쓴다 |
| `strength` | `{tier, style, gifts, dropEverySeconds}`. `tier`는 세기 단계, `style`은 `standard`·`rush`·`macro`(T139). `gifts`(선택, T158)는 컴퓨터가 정한 시각에 본진에서 받는 유닛 `[{atSeconds, unitId, count, note}]`다(`atSeconds`는 게임 초, `unitId`는 스타크래프트 유닛 번호, 드랍십 11, 셔틀 69). 그 시각에 컴퓨터 본진이 살아 있고 플레이어 유닛이 그 자리에 없을 때만 생긴다. 수송선이면 1분 뒤 그 수송선으로 작은 견제 드랍(수송선마다 마린 3·메딕 1, 또는 질럿 2)이 한 번 온다. 코드에 선수 이름을 넣지 않고 이 칸으로 정한다. `dropEverySeconds`(선택, T187)는 상대가 테란일 때 게임 내내 오는 드랍의 간격(초)이다(없으면 단계별, 9장). T156의 `startUnits`(시작 유닛)는 없앴다 |
| `bracketRef` | 이 경기가 대진표의 어느 칸인지. 플레이어가 이기면 그 칸의 승자가 플레이어가 된다. 경기 이름의 조별 경기 번호(`ro16.A.g5` → 5경기)와 4강의 조(`semi.A.s2` → A조)도 여기서 얻는다 |
| `history` | `{kind, date, result, realSeat?, note}`. `kind`는 `real`(실제로 있었던 경기) 또는 `hypothetical`(가정한 경기). `result`는 실제 결과 `win`·`loss`, 가정한 경기는 null. `realSeat`은 가정한 경기에서 플레이어가 대신 앉은 실제 선수. `note`는 실제로 어떻게 되었는지 |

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

## 8. 경기 전 브리핑 (T162)

실명 중계진과 대본, AI 브리핑은 없앴다(사용자 결정 2026-12-25: 실명 중계진이 작위적으로 느껴짐). 경기 미션의 브리핑과 목표는 데이터로만 만든다. 서버가 AI를 부르지 않는다.

- 경기 이름: `tournament.shortName` + 단계 이름 + 경기 번호. 조별 경기는 `stageName`에 `bracketRef`의 경기 번호(`ro16.A.g5` → "16강 A조 5경기"), 한 경기만 하는 4강은 `bracketRef`의 조(`semi.A.s2` → "4강 A조"), 세트가 있으면 "결승 1세트". 예: "코카콜라 스타리그 16강 A조 5경기".
- 브리핑: 한 줄만. 초상화·다른 대사·여는 줄·닫는 줄이 없다.
  `캐스터: 코카콜라 스타리그 16강 A조 5경기, 임요환 선수와 김신덕 선수의 경기를 네오 레가시 오브 차에서 지금부터 시작하겠습니다!`
- 미션 목표(브리핑과 게임 안 둘 다) 두 줄. "건물이 모두 파괴되면 패배" 줄은 없다(패배 조건은 그대로).
  - `코카콜라 스타리그 16강 A조 5경기 임요환(당신) vs 김신덕`
  - `상대에게 GG를 받아내고 승리하세요.`
- 종족 표시(T196): 미션 파일의 게임 안 브리핑과 목표는 선수 이름 뒤에 종족을 붙인다: "임요환(T) 선수와 김신덕(Z) 선수의 경기를", "임요환(T)(당신) vs 김신덕(Z)". 응답의 `currentMatch.briefing`(웹이 보여 주는 것)에는 붙이지 않는다(화면이 스스로 붙인다, T197). gg 채팅의 게임 아이디와 이긴 뒤의 캐스터 문구에는 붙이지 않는다.
- 맵 고르기 화면(T196): 맵 이름은 경기 맵 이름(`maps[].name`), 설명은 두 줄 "코카콜라 스타리그 16강 A조 5경기" / "임요환(T) vs 김신덕(Z)". 두 이름의 순서는 대진표(경로 수정을 적용한 칸의 a, b)와 같다. 상대 세기는 spec의 `description`에만 남는다.
- 미션 제목도 경기 이름이다.
- 캐스터 한 줄은 브리핑 화면에 **30초** 보인다(T170, `TournamentBriefing.CasterLineMs`). 플레이어가 "시작"을 누르면 바로 넘어간다. 다른 브리핑의 글 길이 규칙(최대 20초, `BriefingTiming`)은 그대로다. 브리핑 트리거의 글 시간과 Wait는 게임 속도와 상관없는 실제 밀리초다.
- 브리핑과 목표는 같은 함수(`TournamentBriefing`)로 만든다. 확인용으로 `ScxTool build-tournament-match <workspace> <scenarioId> <race> <matchId> <outDir> <outFile> [title]`이 서버와 같은 미션을 만든다.

### 8.1 없앤 칸 (T162)

`broadcast`(중계진 3명, `rules`, `portraitUnitId`), `matches[].talkingPoints`, `matches[].script`, `maps[].traits`·`edges`·`record`, `entrants[].style`, `tournament.styleSourceNote`. 옛 데이터에 남아 있어도 서버는 읽지 않는다.

### 8.2 예전 규칙 (기록용, T144~T161)


- T144~T161에는 캐스터 한 명과 해설 두 명의 대화(5~6줄)를 AI가 쓰고 서버가 검사했으며, AI를 쓰지 않으면 경기마다 써 둔 대본을 썼다. T159부터 게임 안 브리핑에 초상화 셋이 번갈아 나왔다. 모두 T162에서 없앴다.
- `history.note`(실제 결과)는 화면의 "실제 기록" 자리에만 보여 준다. 브리핑에는 넣지 않는다.

## 9. 상대 세기

- `tournament.strength.byStage`: `{ro16: 2, ro8: 3, semi: 5, final: [6, 7, 8]}`(T142 단계표). 경기의 `strength.tier`는 이 값을 따른다.
- `style`은 컴퓨터 상대의 게임 설정이다. 조사한 선수 스타일과 어울리게 골랐지만(임성춘 macro, 김정민 standard, 홍진호·임요환은 결승에서 rush와 standard를 번갈아) 실제 선수의 경기를 흉내 내는 것은 아니다.
- **AI 스크립트(T187)**: 모든 단계가 밀리 AI(TMCx·ZMCx·PMCx)다. 사용자가 T184 시험 맵 셋을 해 보고 유닛 컨트롤이 더 능숙한 밀리 AI를 골랐다. 2단계부터 시작 자원 +광물 400·가스 100(`MeleeStartOre`·`MeleeStartGas`), 분당 자원은 아래 단계표대로다. 단계 차이는 분당 자원, 정한 시각 공격, 멀티 수, 방어 수, 드랍 간격으로 남는다. 예전 캠페인 인세인 AI(TSUx 등)는 명령줄 `--ai=insane`으로만 만든다(비교용).
  - 근거(게임 aiscript.bin): 인세인 스크립트는 처음에 `multirun`으로 `give_money`를 1500프레임(약 1분)마다 돌려 돈이 떨어지지 않는다. 첫 공격은 TSUx 마린 20(배럭 4개 뒤), ZSUx 저글링 20(두 번째 해처리 뒤), PSUx 질럿 12(게이트웨이 3개 뒤)이고 `attack_prepare`·`wait 500` 뒤 `attack_do`. 밀리 AI는 `give_money`가 없고 첫 `attack_do`가 첫 `expand`와 탱크(저그·프로토스 상대: 마린 10·파이어뱃 4·메딕 3에 탱크 4) 뒤라 늦다. 그래서 2번 맵(인세인)의 초반 러시가 날카로웠고 3번(밀리)에는 없었다.
- **공격용 유닛은 주지 않는다(T189)**: 사용자가 "자원을 더 준 정도로도 밸런스가 충분하고, 러시 하라고 유닛을 주면 초보자는 막기 너무 어렵다"고 정했다. T187 초반 공격(인세인 AI 첫 공격을 흉내 내 4:30 저글링 20, 5:30 질럿 10, 6:00 마린 16을 본진에서 만들어 보냄)과 T156 조합 병력(지상 맵 공격 시각마다 앞줄·화력·지원·무거운 유닛)을 뺐다. 정한 시각 총공격은 그대로이고 컴퓨터가 스스로 뽑은 병력만 간다. 지상 맵에서 트리거가 컴퓨터에게 주는 유닛은 방어 건물, 벙커 마린, 멀티 일꾼, 선물 드랍십, 테란 드랍(드랍십과 짐)뿐이다(테스트 `melee-opponent-t187`).
- 정한 시각 총공격(코드 `LadderMatch.For`): 16강·8강(2·3단계)은 없다. 4강(5단계) 7:00부터 4분마다, 결승 1세트(6단계) 7:30부터 4분 30초마다, 결승 2세트(7단계) 10:00부터, 3세트(8단계) 9:30부터 4분마다(T176에서 2·3세트를 2분 30초 늦췄다). `rush`는 4:30·7:00 공격을 더 넣되 다른 공격과 2분 30초 안이면 뺀다. `macro`는 모두 3분 늦다. 총공격은 순정 "Send All Units on Strategic Suicide Missions"(`send_suicide 0` 한 줄)라 컴퓨터의 병력을 모두 보낸다. 일꾼까지 가는지는 aiscript.bin에서 알 수 없다(T139부터 같은 방식이고 그런 보고는 없었다). 트리거 방어에는 이제 유닛(시즈 탱크)을 넣지 않아 총공격이 끌고 나갈 트리거 방어 병력은 벙커 안 마린뿐이다.
- 섬 맵(네오 홀 오브 발할라)은 그대로 공중 병력과 섬 드랍이 온다(T149·T158). 저그는 12:00부터 공중 유닛, 테란은 선물 드랍 뒤 공격 시각마다 섬 드랍이다. 지금 데이터의 섬 맵 프로토스 상대(저그 8강, 3단계)에게는 주는 것이 없다.
- 경기별로 트리거가 주는 공격 유닛(지금 데이터, T189 기준). 플레이어 종족 → 상대.

| 경기 | 맵 | 단계·성향 | 첫 총공격 | 트리거가 주는 공격 유닛 |
|---|---|---|---|---|
| 테란·프로토스 4강 → 저그 | 네오 홀 오브 발할라(섬) | 5 standard·rush | 7:00·4:30 | 15:00·19:00·23:00 뮤탈 4 |
| 테란 결승 1 → 저그 | 네오 홀 오브 발할라(섬) | 6 rush | 4:30 | 12:00 뮤탈 4, 16:30·21:00·25:30·30:00 뮤탈 4와 가디언 1 |
| 저그 8강 → 프로토스 | 네오 홀 오브 발할라(섬) | 3 macro | 없음 | 없음 |
| 저그·프로토스 결승 1 → 테란 | 네오 홀 오브 발할라(섬) | 6 rush | 4:30 | 8:00 선물 드랍십 2(9:00 견제: 배마다 마린 3·메딕 1). 섬 드랍 12:00 2대, 16:30 3대, 21:00·25:30·30:00 4대. 그 사이 드랍 14:00·19:10·27:10·32:50에 2대. 배마다 마린 6·메딕 2, 두 번째 배는 탱크 1·마린 2·메딕 2 |
| 지상 맵 모든 경기 | 정글 스토리·레거시 오브 차·라그나로크 | 2~8 | 단계표대로 | 없음. 상대가 테란이면 드랍(아래) |

- **드랍(T187, `LadderMatch.Raids`)**: 상대가 테란이면 게임 내내 드랍이 온다. 저그(오버로드)·프로토스(셔틀)는 늘리지 않았다.
  - 매번 드랍십 두 대를 컴퓨터 본진에서 만들어 짐을 태워 보낸다(16강·8강 마린 4·메딕 1씩, 4강부터 마린 6·메딕 2, 결승은 두 번째 배에 시즈 탱크 1·마린 2·메딕 2). 배가 내릴 자리에 닿을 때마다 그 배의 짐이 나온다(T156과 같은 방식).
  - 간격은 경기 데이터 `strength.dropEverySeconds`(초)다. 없으면 단계별(16강 6:30, 8강 5:30, 4강 4:30, 결승 3:45, `RaidEverySeconds`). 결승의 임요환 여섯 경기는 150(2:30)이다. 간격에 차례로 0·+40·−30·+20·−20·+30초를 더해 시계처럼 오지 않게 한다.
  - 첫 드랍은 선물 드랍(9:00)이 있으면 그 뒤 한 간격, 없으면 10:00. 8:00보다 이르게는 오지 않는다(초반 레이스·드랍십이 너무 세다는 예전 의견). 40:00까지. 섬 맵에서는 섬 드랍(공격 시각) 1분 30초 안의 것은 뺀다.
  - 컴퓨터 본진이 살아 있고, 일꾼이 셋 이상이고(무너진 상대는 안 함), gg 전이고, 드랍십이 4대 이하일 때만 떠난다(살아 있는 드랍십 6대 상한, `DropshipCap`).
  - 내릴 자리는 플레이어 본진 가장자리 세 곳(T156)과 플레이어 앞마당 뒤쪽 한 곳이다. 매번 다음 자리부터 차례로 보고 플레이어 유닛이 없는 첫 자리에 내린다. 섬 드랍과 선물 드랍은 본진 세 곳만 쓴다.
  - 시간표(빌드 결과): 임요환(2:30) 선물 9:00 뒤 11:30, 14:00, 17:10, 19:10, 22:00, 24:10, 27:10, 29:40, 32:50, 34:50, 37:40, 39:50(지상 맵 12번. 결승 1세트 섬 맵은 섬 드랍 근처를 빼고 7번). 4강 조정현(5단계) 10:00, 14:30, 19:40, 23:40, 28:30, 32:40, 37:40. 16강 김정민(2단계) 10:00, 16:30, 23:40, 29:40, 36:30. 드랍 스위치(202~255)가 모자라면 늦은 것부터 빠지고 빌드 기록에 나온다.
- **멀티(T142, T179, T187)**: 정한 시각(밀리 AI라 단계표보다 2분 늦게)에 확장 자리가 비었으면(T184 빈자리 조건) 일꾼 1기와 건물값을 주고 순정 Area Town 스크립트(TARx·PARx·ZARx)를 돌린다. 스크립트가 본진 건물을 직접 짓는다. 그 건물이 서면 일꾼 6기를 준다. 트리거로 본진 건물을 만들지 않는다. 컴퓨터가 이미 그만큼 본진 건물을 가졌거나 그 자리 근처에 건물이 있으면 하지 않는다. 자리 비우기는 시간 창을 셋으로 나눠 세 번(T184).
  - 원인(T187): 예전에는 트리거로 본진 건물을 만든 뒤 Area Town 스크립트를 돌렸다. 스크립트는 `build 1, Command Center`(Nexus, Hatchery)로 시작하는데, 새 타운이 만들어 둔 건물을 제 것으로 세지 않아 옆에 하나를 더 지었다(사용자가 본 "멀티에 본진 건물 두 개"; 저그는 해처리 두 개라 어색하지 않았다). 만들어 주기 방식(1번 맵)과 밀리 방식(3번 맵, 만들어 주는 멀티는 2분 늦게)에서 생긴다. 일꾼 방식(2번 맵)은 스크립트가 직접 지어 하나다. 새 타운이 기존 건물을 왜 세지 않는지는 게임 안을 볼 수 없어 확정하지 못했다(후보: 트리거로 만든 유닛은 그때 있던 본진 타운에 들어감).
  - 근거(게임 aiscript.bin): TARx `build 1, Command Center` → `build 5, SCV`, PARx `build 1, Nexus` → `build 7, Probe`, ZARx `build 1, Drone` → `build 1, Hatchery`. 밀리 AI는 `expand` 11번, 벙커·터렛·성큰·스포어·캐논을 짓는다.
- **방어(T179, T187, `LadderMatch.Defenses`)**: 밀리 AI가 스스로 짓는 것에 트리거가 모자란 만큼 보탠다. 앞마당과 두 번째 멀티가 먼저(그 멀티 시각 2분 30초 뒤부터), 본진이 다음(앞마당 첫 방어 3분 뒤부터, 멀티가 없는 단계는 7:00)이다. 기지마다 1분 30초 간격, 지상 먼저. 지상 방어(벙커와 마린 4, 성큰, 캐논)는 플레이어 쪽으로 나가는 길 옆, 대공(터렛, 스포어, 캐논)은 미네랄 줄 옆.
  - 하나하나 "그 기지(감시 상자)에 그 종류가 계획한 수보다 적을 때만" 만든다(그 기지의 k번째는 그 종류가 k−1개 이하일 때). AI가 이미 지었으면 보태지 않는다. 그 밖의 조건은 T179·T184와 같다(플레이어가 그 기지 근처에 없을 때, 본진이 살아 있을 때, 앞마당·멀티는 본진 건물이 서 있을 때, 빈자리, 10분 창, 한 번 섰던 것은 다시 안 생김).
  - 시즈 탱크는 넣지 않는다(총공격이 끌고 나간다). 저그는 섬 맵에서만 앞쪽 성큰을 첫째 뒤로 스포어로 바꾼다. 프로토스는 자리마다 파일런을 먼저 놓고, 캐논은 그 파일런에 붙은 자리(미네랄 쪽은 목록의 자리 중 전력 안)에 놓는다.

| 단계 | 앞마당 지상 | 앞마당 대공 | 두 번째 멀티 지상 | 두 번째 멀티 대공 | 본진 지상 | 본진 대공 |
|---|---|---|---|---|---|---|
| 2 (16강) | 1 | 0 | 0 | 0 | 1 | 0 |
| 3 (8강) | 2 | 0 | 0 | 0 | 1 | 1 |
| 4·5 (4강) | 2 | 1 | 1 | 0 | 1 | 1 |
| 6 (결승 1) | 2 | 1 | 1 | 1 | 2 | 1 |
| 7 (결승 2) | 3 | 1 | 2 | 1 | 2 | 1 |
| 8 (결승 3) | 3 | 2 | 2 | 1 | 2 | 2 |

  - 원인(T187, 4번 맵 저그 스포어): 인세인 ZSUx가 본진에서 스스로 성큰 6개 뒤 스포어 12개를 짓는다(`build 6, Sunken Colony` → `build 12, Spore Colony`). 트리거는 본진에 성큰 3·스포어 3을 더했다. 그래서 스포어가 많아 보였다. 트리거 성큰 자리가 점막 밖이라 실패했는지는 확인하지 못했다(자리는 해처리 8타일 안, 후보로 남김).
  - 원인(T187, 5번 맵 프로토스 앞마당): 빌드 기록이 "앞마당 2/4"였다. 캐논을 파일런 전력 안의 자리 목록(서로 2타일 떨어진 자리)에서만 골라 앞마당에서 두 개가 자리를 못 잡았다. PSUx는 캐논 12개를 본진 타운에서 짓는다. 이제 캐논을 파일런 전력 안 가까운 자리에 놓는다.
  - 빈자리 칸 규칙(T187 총괄 검수 1차): 첫 커밋의 시험 맵에서 캐논이 하나도 서지 못했다. 캐논의 빈자리 확인 칸(건물과 둘레 2칸) 안에 제 파일런이 있었고, 앞쪽 캐논은 파일런과 같은 칸을 골랐다(겹침 검사를 2칸 간격으로 하면서 파일런 옆만 예외로 둔 탓). 벙커·터렛·성큰 몇 개도 먼저 선 방어의 중심이 칸 경계선에 걸렸고, 맵 가장자리에서는 칸을 한쪽만 잘라 칸의 가운데(건물이 서는 곳)가 밀렸다. 이제 컴퓨터 한 명의 모든 방어(파일런 포함)에 대해, 어느 쪽에서 보아도 다른 방어의 중심이 제 칸 안이나 경계에서 반 타일 이상 떨어지게 놓는다(`Apart`, `BoxMarginPx` 16). 맵 가장자리에서는 칸을 양쪽 똑같이 줄여 가운데를 건물 가운데로 둔다. 파일런은 옆에 캐논이 들어갈 자리가 있는 곳만 고르고(가장자리 파일런 옆에 캐논이 못 들어간 일이 있었다), 캐논은 파일런과 같은 지상 구역에만 놓는다(벼랑 위 자리를 고른 일이 있었다). 자리 후보는 기지마다 24곳.
  - 점검: 스타리그 18경기의 시작 자리 짝 204개를 모두 빌드해 미션 검사와 방어 검사(발자국 겹침, 칸 안·경계의 다른 중심, 칸 가운데, 캐논 전력)를 했다. 모두 문제 없다. 놓은 방어는 1472개 계획 중 1375개(칸 규칙 전 1392개)다. 좁은 앞마당 몇 곳에서 하나씩 빠진다.
  - 만들지 못한 자리를 게임 안에서 알 방법(순정 트리거로 생성 실패를 볼 수 없음)이 없어 시험 맵 표시는 하지 않았다. 빌드 기록 `[방어]`에 기지마다 놓은 수/계획 수가 나온다.

## 10. 전쟁 타입 칸은 어떻게 하나

대회 타입에는 아래 칸을 **넣지 않는다.** 서버와 화면은 `type: "tournament"`일 때 이 칸을 읽지 않는다.

| 칸 | 대회 타입에서 |
|---|---|
| `nodes`, `routes`(전쟁 타입의 연결선), `territoryMap`, `mapBackdrop`, `continents`, `sectorName`, `planetName` | 없음. 지도 대신 대진표 |
| `factions`, `playerFactionId`, `traitorFactions`, `enemyAlliances`, `diplomacyDefaults` | 없음. 세력·외교가 없다 |
| `startLayout`, `initialLayoutsByRace`, `historicalEvents`, `historicalBattles` | 없음. 시작 판도가 없고, 경기 순서는 `routes[종족].matches`가 정한다 |
| `raceStorylines`, `heroes`, `briefingCast`, `vocabulary`, `briefingMedium` | 없음. 대신 `routes[종족].story`, `players` |
| `missionCountOptions`, `arc`, `bonuses`, `kind` | 없음. 경기 수는 `matches` 길이로 정해진다 |
| `history`(전쟁 타입의 연표) | 없음. 실제 기록은 `bracket` |

- 이름이 겹치는 `routes`는 대회 타입에서 종족별 길이다(전쟁 타입에서는 도시 연결선). 서버가 `ScenarioDefinition`으로 읽는다면 대회 타입은 다른 모델로 읽어야 한다(전쟁 타입의 `routes`는 `List<List<string>>`이라 형식이 맞지 않으면 시나리오 전체를 읽지 못한다).
- `SCENARIO.md`는 아직 두지 않는다. 브리핑 재료는 scenario 파일 안에 모두 있다.

## 11. 역할별로 할 일 (제안)

- **서버-AI**: `type`으로 캠페인 시작을 나눈다. 진행 상태는 종족, 현재 경기 id, 경기별 이긴 기록이면 된다(T186부터 진 것은 보고하지 않는다). 경기 전 브리핑은 8절처럼 데이터로 만든다(AI 없음, T162).
- **서버-맵**: 경기의 `map`·`start`·`strength`를 `build-ladder-match`의 맵·시작 위치·단계·성향으로 넘긴다. 맵 4개를 저장소에 넣은 뒤 `tournament.maps[].file`을 채운다(콘텐츠).
- **클라이언트·디자인**: 대진표는 `bracket`에 `bracketEdits`와 플레이어가 이긴 경기를 덮어 그린다. 시나리오 고르기 화면에 `selectNote`, 끝날 때 `ending.text`. `notice`와 `finePrint`는 null이면 그리지 않는다.

## 12. 자료와 비워 둔 것 (스타리그)

- 실제 기록은 `work/P020-starleague/bracket-namuwiki.txt`(나무위키 대진표)와 1차안 `scenario-draft-11games.md`에서만 가져왔다. 경기 선택은 2차안 `scenario-draft.md`(6경기)를 따랐다.
- 비워 둔 것: 원문에서 정할 수 없는 조별 경기 맵(`map: null`), 8강 A조 재경기 2경기의 승자, 박정석 편의 3·4위전과 4강 2세트, 대부분 선수의 원문 영문 아이디(`handle`), 경기에 나오지 않는 선수의 게임 아이디(`gameId`), 맵 파일, 엔딩 그림.
- 박정석 편 8강은 장진남 선수와 라그나로크에서 치른다(`ro8.A.g2`, 실제로는 조정현 대 장진남). 원문으로는 그 경기의 맵을 정할 수 없어 가정한 경기의 게임 설정으로 쓴다(`history.note`).
- 선수 스타일과 맵 유불리의 출처: 한국어 위키백과(선수 문서, 대회 문서의 맵 전적 표), 게임메카 스타리그 회고 기사, 경향신문 2001년 9월 기사. 나무위키는 자동 읽기가 막혀(403) 읽지 않았고, Liquipedia·TL.net도 쓰지 않았다.
- 시작 위치는 자료에 없어 게임 설정으로 정했다. T182부터는 미션 파일을 만들 때마다 무작위로 고른다(14절).
- 실명과 대회·후원사 이름을 그대로 쓴다. 온라인 공개는 사용자가 알고 정했다(T170, 2026-12-25).

## 13. 서버 요청·응답 (T144)

서버-AI가 정한 대회 타입의 주소와 모양이다. 클라이언트·디자인은 이 절을 보고 화면을 준비한다. 대회는 아래 `/api/tournament/...`만 쓴다. 전쟁 타입의 주소에 대회 id를 넣으면 대회 저장은 바뀌지 않는다: `/api/start-campaign`, `/api/scenario-state`, `/api/generate-next-mission`, `/api/switch-race`, `/api/complete-mission`(승리)은 404이고, `/api/complete-mission`(패배, 전쟁 타입의 재도전)·`/api/scenario-settings`·`/api/state`는 전쟁 타입처럼 200으로 답하지만 대회 진행은 읽지도 쓰지도 않는다. `/api/reset-campaign {scenarioId}`만 대회 진행을 지운다(13.5).

### 13.1 목록 (T170: 로컬과 온라인 모두 공개)

- 서버는 `scenarios/<id>/scenario.json`을 읽을 때 `type`을 먼저 본다. 없거나 `"war"`이면 지금처럼 전쟁 타입, `"tournament"`이면 대회 타입, 그 밖의 값은 목록에서 뺀다.
- 대회는 로컬과 온라인 모두 `GET /api/scenarios` 목록에 나온다. 숨기는 환경 변수는 없다(T157의 `SCX_TOURNAMENT_PREVIEW`는 T170에서 없앴다). 전쟁 항목에는 `type: "war"`가 붙는다.
- 순서: 전쟁 타입과 대회를 한 줄로 세운다(`ScenarioRepository.OrderScenarios`). `status: "in_development"`(아직 공개하지 않은 시나리오)는 늘 맨 아래, 그다음 `order`, `order`가 없으면 기본 시나리오(타로스-IV) → 정식 → 시험판(`draft`), 마지막으로 id. 지금 순서: 타로스-IV, 발카리온, 지구 침공, 스타리그, 삼국지. 화면은 서버가 준 순서대로 그린다. `client/data/scenarios.js`도 같은 규칙으로 만든다(대회는 빠진다, 2절).
- 온라인에서는 누구나 목록과 대회 보기(13.4)를 볼 수 있다. 시작·결과 보고·경기 다시 만들기는 로그인한 계정만 한다(게스트는 401 `login_required`). 진행·미션 파일은 계정마다 따로이고, 다른 계정의 것은 읽거나 바꿀 수 없다(`X-User-Id` 머리글은 온라인에서 쓰지 않는다).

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
      wins, losses                         // 이 경기를 이긴 수(0 또는 1), 진 수(T186 전에 보고된 것만. 이제 늘지 않는다)
    } ],
    currentMatch: null | {
      id, stageName, set, date, opponent, map: {id, name},
      start: { player, opponent },          // SW·NW·NE·SE. T182: 지금 미션 파일을 만든 자리(만들 때마다 뽑는다). 그 전에 저장된 진행은 자료의 start
      strength: { tier, style, builtLevel },  // builtLevel = 실제로 만든 단계(빌더는 1~8, T142)
      attempt,                              // 몇 번째 도전인가(1부터)
      matchArgs: { playerName, opponentName, opponentGameId, decidesTitle },   // 13.9
      mission: { fileName, downloadUrl, scxSizeBytes, baseMap, simulated, deployPath, deployWarning, generatedAtUtc, needsVictoryCode, victoryCodeCheck },   // T192: 결과 보고에 승리 코드가 필요한가, T196: 화면이 먼저 확인할 값
      briefing: { line, objectives: [2줄] }   // T162: 미션의 캐스터 한 줄과 목표(8절). 미션이 없으면 null
    },
    ending: null | { text, finePrint, art: {note, file} },   // 우승했을 때만. finePrint는 null일 수 있다
    results: [ {matchId, outcome: "victory" | "defeat", atUtc, duration, apm, source} ]   // 보고한 경기 기록. "defeat"는 T186 전에 저장된 진행에만 있다
  },
  bracket: null | 대진표(13.6)
}
```

### 13.3 대회 시작

`POST /api/tournament/start` `{ scenarioId, race }`

- 종족마다 정해진 선수와 길로 시작하고 첫 경기의 미션 파일을 만든다. 같은 대회의 저장이 있으면 새로 시작한다(전쟁 타입의 시작과 같다).
- 응답: `{ ok, action: "started", tournament }`. AI를 부르지 않아 ai 칸(`aiSource`, `serverAi` 등)이 없다(T162, T163)
- 오류: 404 `tournament_not_found`(대회가 없거나 꺼져 있음), 400 `race_not_playable`, 401 `login_required`(온라인에서 계정이 아님, 전쟁 타입과 같음), 500 `tournament_map_missing`(맵 파일이 없음. 디버그 모드에서는 맵 없이 `simulated: true`로 계속한다)

### 13.4 상태

`GET /api/tournament/state?scenarioId=starleague_2001` → `{ ok, hasProgress, tournament }`

- AI를 부르지 않고 저장을 바꾸지 않는다.

### 13.5 결과 보고와 엔딩

`POST /api/tournament/report` `{ scenarioId, outcome: "victory", victoryCode?, replayBase64?, replayFileName? }`

- **승리 코드(T192)**: 경기 파일은 이긴 뒤 Victory 전에 4자리 승리 코드를 5번 띄운다(gg와 캐스터 문구 다음). `mission.needsVictoryCode`가 true이면 보고에 그 코드(`victoryCode`, 문자열 4자리)가 있어야 한다. 없으면 400 `victory_code_required`, 틀리면 400 `bad_victory_code`이고 아무것도 바뀌지 않는다. 로그인 확인 뒤, 리플레이를 읽거나 저장하기 전에 확인한다. 마지막 경기(우승이 걸린 경기)와 T192 전에 만든 경기는 코드가 없고(`needsVictoryCode: false`) 지금처럼 받는다. 디버그 모드의 `?debugWin=true`는 코드 없이 된다. 코드는 진행 저장에만 있고 어떤 응답에도 나가지 않는다.
- **빠른 확인 값(T196)**: `needsVictoryCode`가 있는 자리(전쟁 `worldState.currentMission`, 스타리그 `progress.currentMatch.mission`)에 `victoryCodeCheck: { salt, iterations, hash }`가 함께 있다. PBKDF2-HMAC-SHA256, 비밀번호는 코드 4자리 문자열(ASCII), salt는 미션마다 무작위 16바이트(base64), iterations 200000, hash 32바이트(base64). 미션을 만들 때 한 번 계산해 진행과 함께 저장한다. 코드가 없는 미션과 T196 전에 만든 미션은 null이다. 화면은 이것으로 틀린 코드를 서버에 묻기 전에 알려 줄 뿐이고, 서버의 코드 확인은 그대로다.

- 경기 기록(시간, APM)은 전쟁 타입처럼 읽는다: 올린 리플레이, 없으면 로컬의 LastReplay.rep, 디버그 모드의 `?debugWin=true`는 모의 승리. 리플레이가 미션보다 오래되었으면 409 `notPlayed`.
- **이겼을 때**: 그 경기를 이긴 것으로 적고 다음 경기의 미션과 브리핑을 만든다. 응답 `action: "next_match"`.
  마지막 경기를 이기면 미션을 만들지 않고 `action: "champion"`, `progress.phase: "champion"`, `progress.ending`이 채워진다.
- **졌을 때**: 보고하지 않는다(T186, 사용자 결정). 진 경기는 그냥 진 미션이고, 같은 파일로 다시 하면 된다. `outcome`이 `"victory"`가 아니면(`"defeat"` 포함) 400 `bad_outcome`이고 아무것도 저장하지 않는다. T186 전에 저장된 진 수(`losses`)와 `"defeat"` 기록은 그대로 읽고 지우지 않는다(`attempt`는 그 진 수 + 1).
- 우승한 뒤의 보고는 409 `tournament_finished`. 지금 경기의 미션이 없으면(`phase: "needs_mission"`) 409 `no_mission`.
- **다음 경기를 만들지 못했을 때**: 이긴 것은 저장되고 지금 경기는 다음 경기로 넘어가지만 미션은 없다(`phase: "needs_mission"`, `currentMatch.mission`·`briefing` null). 오류는 500 `tournament_map_missing`(맵 파일이 없음) 또는 500 `tournament_build_failed`(미션 파일을 만들다 실패).
- **경기 다시 만들기**: `POST /api/tournament/build` `{ scenarioId }`. 미션이 없을 때만 지금 경기의 미션과 브리핑을 만든다. 응답 `action: "rebuilt"`. 이미 미션이 있으면 409 `mission_exists`, 진행이 없으면 404 `no_progress`, 우승 뒤에는 409 `tournament_finished`.
- 응답: `{ ok, action, tournament, duration, apm, source }`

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

- 진행은 `TournamentState`(`stateType: "tournament"`) 하나다: 종족, 지금 경기 id, 경기별 승패 수, 지금 미션, 기록. 브리핑은 저장하지 않고 데이터로 다시 만든다(T162. 옛 저장의 `briefing` 칸은 읽지 않는다).
- 로컬: `campaign/.../scenarios/<id>/tournament_state.json`. 온라인(Supabase): 전쟁 타입과 같은 `campaign_states` 표의 `world_state_json` 칸에 이 객체를 넣는다. **표는 바꾸지 않는다.** 시나리오 id가 달라 전쟁 캠페인의 행과 겹치지 않는다.
- 미션 파일은 전쟁 타입과 같은 곳(로컬 폴더, 온라인은 Storage `missions` 버킷)에 둔다. 로컬에서는 StarCraft Maps의 시나리오 폴더(`SCInfinity_Starleague2001`)에도 복사한다. 파일 이름은 `SL<경기 순서>_<종족>_<단계>.scx`(예: `SL01_Terran_Ro16.scx`).
- 맵: `scenarios/<id>/maps/`에서 `maps[].file`, 없으면 `<맵 id>.scx`를 찾는다(T148). 일반 맵 풀(`base_maps`)에는 섞이지 않는다.

### 13.8 경기 전 브리핑

- 8절(T162). 서버는 AI를 부르지 않는다. 하루 AI 미션 수·서버 비용 한도·본인 키·AI 품질 규칙은 대회에 쓰이지 않는다(T163).
- 미션 파일의 게임 안 브리핑: 미션 목표 → 캐스터 한 줄(초상화 없는 글 한 줄, 30초 동안 보인다. T170). 게임 안 목표도 같은 두 줄이다.
- 서버 응답의 `currentMatch.briefing`은 `{line, objectives}`다(화면에서 보일지는 클라이언트가 정한다).
- T144~T161의 AI 대본·검사 규칙은 없앴다(8.2절).

### 13.9 경기 미션에 넘기는 값 (T146)

- 서버는 경기마다 `LadderMatch`에 넘길 값을 미리 정해 `currentMatch.matchArgs`로도 돌려준다: `{ playerName, opponentName, opponentGameId, decidesTitle }`.
- `opponentGameId`: 상대의 게임 아이디. `entrants[].gameId`(또는 `players[종족].gameId`)를 읽고, 없거나 null이면 상대 이름을 쓴다.
- `decidesTitle`: 이기면 우승하는 경기(그 길의 마지막 경기, 지금은 결승 3세트)이면 true.
- 미션 파일에는 `LadderMatch.Players(AiName = 상대 이름, AiId = gameId 또는 null, HumanName = 플레이어 이름, Final = decidesTitle)`로 넘긴다(T146: 상대가 그 아이디로 gg를 치고 끝난다).

## 14. 시작 자리 (T182)

- **스타리그**: 경기 미션 파일을 만들 때마다(시작, 다음 경기, 경기 다시 만들기) 플레이어와 상대의 자리를 그 맵의 시작 자리 가운데서 무작위로 고른다(`TournamentStarts.Pick`). 둘은 다른 자리이고, `excludedStarts`의 짝은 쓰지 않는다. 고른 자리는 진행의 `currentMission.playerStart`·`opponentStart`에 남는다. 명령줄 `build-tournament-match ... --seed=N`은 서버처럼 뽑고, 같은 씨앗이면 같은 자리다(씨앗이 없으면 자료의 `start`).
- 멀티 자리, 방어 자리(T179), 정한 시각 공격, 드랍, gg 조건은 빌드할 때 실제 자리에서 계산하므로 자리가 바뀌어도 맞는다. 네 맵의 모든 자리 짝(12개씩)을 세 종족 짝으로 8단계까지 만들어 미션 검사를 했다(144개 모두 문제 없음, T182).
  - 네오 레가시 오브 차에서 상대가 SE이면 미네랄 쪽 방어 자리가 본진과 이어지지 않은 구석에 잡혀 검사에서 걸렸다. 방어 자리는 이제 그 기지와 같은 지상 영역에서만 고른다.
  - 라그나로크의 옆 자리 짝(SW–NW, NE–SE)은 컴퓨터 쪽에 멀티 자리가 없어 앞마당과 앞마당 방어가 빠지므로 `excludedStarts`로 뺐다. 네오 홀 오브 발할라는 어느 짝이든 섬 맵(공중 공격)이다.
- **전쟁 시나리오**: 미션을 새로 만들 때 자리를 섞는다(전과 같다). 진 것을 보고하면(`/api/complete-mission`, `outcome: "defeat"`) 같은 파일로 다시 한다(T182 전처럼, T186).
- **같은 시나리오 안에서 다시 할 때는 자리를 바꾸지 않는다. 리셋하고 새로 시작하면 그때마다 자리를 새로 뽑는다**(T186, 사용자 결정). 스타리그는 시작할 때 첫 경기 파일을, 전쟁은 첫 미션 파일을 새로 만들며 자리를 뽑으므로 따로 할 일은 없다. 리셋 뒤 여러 번 새로 시작하면 자리가 한 가지로만 나오지 않는 것을 테스트로 확인한다.
- T182 뒤에 넣었던 "결과 보고 없이 자리만 바꾸기"(`POST /api/mission/new-starts`)와 진 뒤 자리를 바꿔 다시 만들기(전쟁·대회)는 T186에서 뺐다. 그 주소는 이제 없다(404).
- **미션 파일 하나 안에서는 자리가 고정이다.** 순정 .scx에도 세력의 "시작 위치 무작위"(FORC 속성) 설정이 있어 결과를 보고하지 않고 같은 파일을 다시 열 때도 섞을 수는 있다. 그러나 그러면 게임이 시작 위치를 바꾼 뒤에도 트리거의 로케이션(본진 감시 상자, 멀티·방어 자리, 공격 출발점, 드랍 자리)은 빌드 때의 자리에 그대로 있어 맞지 않는다. 그래서 쓰지 않는다.
- 서버에서 미션을 만드는 동안 빌더의 긴 단계 기록은 그 요청에서만 끈다(`QuietConsole`, 요청의 비동기 흐름 단위). 전에는 `Console.SetOut`을 바꿨다 되돌려서 요청이 겹치면 서버 로그가 계속 꺼질 수 있었다.

## 15. 트리거로 건물 만들기: 빈자리 확인 (T184)

- 건물(방어 건물. T187부터 멀티는 본진 건물 대신 일꾼과 Area Town 스크립트를 같은 조건으로 한 번 준다)은 그 자리가 비었을 때만 만든다. 만드는 트리거마다 조건으로 "모든 플레이어의 유닛이 그 로케이션에 0개 이하"(Bring 최대 0, Any unit)와 크리터(플레이어 12) 종류별 0개를 붙인다. 한 트리거의 조건은 16개까지라 넘치는 크리터 종류는 아래 치우기에 맡긴다.
- 만드는 트리거는 자리마다 하나이고 보존(Preserve)하지 않는다. 시간 창 전체(멀티 `ExpandWindowSeconds` 5분, 방어 `DefenseWindowSeconds` 10분)에서 빈자리 조건이 맞는 첫 순간에 딱 한 번 실행한다. 자리가 비었는데도 실패하는 경우(조건으로 못 보는 지형·점막 등)는 다시 해도 또 실패하므로, 실패 문구는 생겨도 자리마다 많아야 한 번이다. 비우기("아직 그 건물이 없으면 크리터를 치우고 그 자리 유닛(Men)을 본진으로 보내기")만 창을 `ClearTries`(3)로 나눠 멀티 100초, 방어 200초마다 한 번씩 한다. 끝내 비지 않으면 그 건물은 포기한다. 전에는 보존된 트리거가 막힌 자리에 계속 만들려 해서 게임 내내 생성 실패 문구가 떴다(T179 시험 맵: 상대 AI가 5:00 벙커 자리에 먼저 건물을 지은 것으로 본다).
- 멀티 로케이션은 건물 크기보다 사방 2타일 넓게 잡는다. Bring은 유닛의 중심으로 세므로, 넓혀야 걸쳐 있는 건물도 잡힌다. 자원(중립)은 세지 않고 빌드 때 자리를 자원에서 떼어 고른다. 공중 유닛·짓고 있는 건물도 센다(보수적으로). 애드온 자리와 저그 점막은 조건으로 볼 수 없다(방어 자리는 해처리 8타일 안). 트리거의 Create Unit이 점막 없는 자리의 성큰·스포어를 거부하는지는 확인하지 못했다(시험 맵에서 본다).
- 미션 검사(`MissionCheck.BuildingCreateProblems`)가 "보존된 트리거의 건물 생성"과 "빈자리 조건 없는 건물 생성"을 문제로 잡고, 한 자리(같은 건물, 같은 로케이션)에 만들기 트리거가 둘 이상이어도 잡는다. 유닛(일꾼, 벙커 해병, 시즈 탱크, 부대, 선물 드랍십, 공격 웨이브)은 게임이 가까운 빈 곳에 놓으므로 자리가 없을 때만 실패한다.
- 명령줄 `build-ladder-match` 옵션: `--defense=none`은 트리거 방어를 빼고, `--ai=insane`은 예전 캠페인 인세인 AI로 만들며(비교용), `--drop-every=초`는 테란 드랍 간격을 준다(T187). T187에서 `--ai=melee`(밀리 AI가 기본이 됨)와 멀티 방식 옵션은 뺐다. 시험 맵에는 화면 위 카운트다운 타이머에 경과 시간을 2초마다 맞춰 넣는다(`TestClockMinutes` 45분, 타이머는 멈춰 두고 값만 바꾼다). `--clock=off`로 끈다. 서버가 만드는 미션(`build-tournament-match` 포함)에는 시계가 없다. 순정 .scx에는 올라가는 타이머가 없어, 리더보드 대신 멈춘 카운트다운을 쓴다.
