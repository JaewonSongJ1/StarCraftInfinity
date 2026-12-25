# 시나리오 만들기 — 참고

SKILL.md의 단계마다 읽을 곳과 자주 틀리는 점. 규격 자체는 여기 옮겨 적지 않는다. 문서가 정본이다.

## 기준 문서

| 문서 | 무엇을 정하나 |
| :--- | :--- |
| `docs/SCENARIO_GUIDE.md` | `scenario.json`의 모든 필드(①~⑫), "읽는 곳"(서버·화면), 점검표(⑨), 템플릿(2절) |
| `docs/GLOBAL_CAMPAIGN_RULES.md` | 모든 시나리오 공통: 원작 이름 금지(1-1), 영웅 불사, 시나리오 경계, 외교 일관성, 배신 세력(1-6), 문체(2절) |
| `docs/MISSION_TYPES.md` | 엔진이 만들 수 있는 미션 유형(1·2절), 진행 구간별 난이도(4절), 상대 구성과 동족전(5절) |
| `docs/BRIEFING_GUIDE.md` | 브리핑 회의의 규칙(1절: 길이, 호칭, 쉬운 말), 초상화 고르기(2절) |
| `scenarios/character_traits.json` | 인물 `traits`에 쓸 수 있는 특성 id 목록 |
| `scenarios/mission_difficulty_profiles.json` | 난이도 규칙표와 상대 구성 비율(`opponentMix`). 시나리오마다 고치지 않는다 |
| `tools/ScxTool/CampaignStateModels.cs` `ScenarioDefinition` | 서버가 읽는 필드와 형식(읽기만. 고치는 것은 서버 역할) |

예시 시나리오:
- `scenarios/taros_iv/` — 종족 시나리오의 가장 작은 완성 예(세 세력, 대륙 하나, 화상 회의).
- `scenarios/valkarion_sector/` — 여러 행성·대륙(`sectorPlanets`, `continents/NN.json`).
- `scenarios/earth_invasion/` — 실제 세계 지도, 늦게 등장하는 세력(`historicalEvents[].arrivals`), 종족별 시작 배치(`initialLayoutsByRace`, 판도를 바꿀 때의 종족별 규칙 `startLayout.byRace`), 외교하지 않는 세력(`noDiplomacy`).
- `scenarios/three_kingdoms/` — 역사물(대면 회의, 연도, 세력 시대 `eras`, 세력이 많음). 개발 중(`in_development`)이라 빠진 것이 있다.

## 단계별로 볼 곳

### 1. 폴더와 파일
- `scenario.json`: SCENARIO_GUIDE ①(메타)과 2절 템플릿. `id`는 폴더 이름과 같다. `status`는 `active`·`draft`·`in_development`, `order`는 목록 순서.
- `SCENARIO.md`: 세계관과 서사 지침. AI에는 **앞부분 약 3,200자만** 들어가므로 세계관 요약, 세력 구도, 금기 같은 중요한 것을 앞에 둔다. 차례는 `scenarios/taros_iv/SCENARIO.md`를 본뜬다(머리 요약 → 세계관 → 세력 구도 → … → 브리핑 등장 인물: 플레이어 인물 표, 배신 세력 표, 부관 표). 표의 값은 `scenario.json`과 같아야 한다.
- `order`: 목록은 정식(`active`) → 시험판(`draft`) → 개발 중(`in_development`) 순이다. 새 시험판은 마지막 시험판 다음 번호를 쓰고, 그 뒤에 개발 중 시나리오가 있으면 그 `order`를 하나씩 민다(목록 순서만 바뀐다). 검사 스크립트가 순서가 어긋나면 경고한다.
- 지도 파일은 시나리오 폴더에 두지 않는다. 지역 경계는 화면 지도 `client/data/maps.js`의 `MAP_GEOJSON[geoKey]`에 있고, 지역 id가 `nodes[].regionId`·`territoryMap`의 키와 이어진다(T169: 폴더의 `map.geojson`은 아무도 읽지 않아 지웠다).

### 2. 세력·지도
- 세력(②): `race`는 `Terran`/`Zerg`/`Protoss`. 종족마다 세력이 여럿이면 플레이어 세력에 `playable: true`.
- 도시(③): 도시 하나에 지역 하나. 도시마다 `regionId`, `lon`, `lat`.
- 화면 지도는 `client/data/maps.js`의 `MAP_GEOJSON[geoKey]`이고 도구로 만든다(`scripts/vectorize-maps.ps1`, `tools/map_vectorizer/`). 새 지도가 없으면 기존 `geoKey`를 빌린다.

  | geoKey | 지역 수 | 쓰는 시나리오 | 지역 id 예 |
  | :--- | :---: | :--- | :--- |
  | `taros` | 28 | taros_iv | `kalax_core`, `spore_marsh` |
  | `valkarion` | 28 | valkarion_sector | 타로스와 같은 id, 모양이 다름 |
  | `world` | 166 | earth_invasion | `wld_001` |
  | `china` | 111 | three_kingdoms | `han_001` |

  지역 id 목록: `node -e "const vm=require('vm'),fs=require('fs');const c={window:{}};vm.runInNewContext(fs.readFileSync('client/data/maps.js','utf8'),c);console.log(c.window.MAP_GEOJSON.taros.map(f=>f.id+' '+f.name).join('\\n'))"`
- **지도를 빌릴 때**: `mapBackdrop`의 `type`·`geoKey`·`bounds`는 그 지도를 쓰는 시나리오의 값을 그대로 쓴다. 도시의 `lon`·`lat`도 그 시나리오의 같은 지역 도시 좌표를 참고하면 지역 안에 들어간다. 검사 스크립트는 지역 id를 `maps.js`의 그 `geoKey` 지도로 확인하고, `geoKey`가 `maps.js`에 없으면 오류를 낸다(화면이 지도를 그리지 못한다).
- 외교(⑥): `diplomacyDefaults`가 모든 세력 쌍을 덮는 것이 좋다. 빠진 쌍은 서버 기본값.
- `startLayout`(③ "시작 판도"): 타로스처럼 `{ "vary": true, "note": "…" }`만 두면 기본 규칙(원래 거점 수 ±1, 이어진 땅)으로 새 캠페인마다 판도가 바뀐다. 시작 형태가 이야기의 뼈대일 때만(지구 침공의 "한 곳에서 시작하는 침공") `factions`·`byRace`로 묶는다. `nodes[].owner`는 원래 판도이자 거점 수의 기준으로 그대로 적는다.
- `territoryMap`: 도시가 있는 지역은 꼭, 도시가 없는 지역도 주인을 적으면 지도가 그 색으로 칠해진다.
- 도시 수와 미션 수: 서버는 매 승리 뒤 적 도시를 남은 미션 수만큼 남겨 두려 한다(⑧). 도시가 아주 적으면(10개 미만) `missionCountOptions`를 작게(예: `[5, 10]`) 잡는다.

### 3. 인물
- 종족별 부관(`briefingCast.adjutants`)과 세력별 회의 인물(`factionMembers`, 모든 세력). 형식은 ⑪.
- `playerCharacter`(플레이어가 되는 인물)와 `fieldHero`(미션에 데리고 가는 영웅)는 고를 수 있는 세력마다.
- `traits`는 `character_traits.json`의 id 1~2개, `speechRegister`는 `formal`/`informal`.
- `playerCharacter.addressNote`는 기존 시나리오의 문장을 그대로 쓴다("존댓말을 쓰는 인물은 직책 뒤에 \"님\"을 붙인다 …").
- 세력마다 회의 인물 2~4명. 테란 AI 부관처럼 부관이 세력 사람이면 그 세력의 `factionMembers`에도 넣는다.
- 초상화는 BRIEFING_GUIDE 2절. 원작 인물 초상화 번호는 쓰지 않는다.

### 4. 미션 흐름·배신 세력
- `raceStorylines`(⑤): 종족마다 `goalShort`, `missionDirective`, 엔딩 문구(`endingTitle`·`endingDesc`와 영어 `…En`. `{planet}`·`{continent}`·`{faction}` 자리표시). 영어 문구에 `{faction}`을 쓰려면 세력에 `nameEn`이 있어야 한다(②). 위성·우주 정거장처럼 행성이 아니어도 `planetName`·`continents`에 무대 이름과 구역 이름을 넣는다.
- `chronicleCalendar`(①): 연대기 날짜. 없으면 다른 시나리오의 날짜가 나온다.
- 늦게 오는 세력은 `historicalEvents[].arrivals`, 미션 미리보기 문장은 ⑤의 "미션 미리보기 규칙".
- `traitorFactions`(⑫): 종족마다 1~2개, 플레이어와 같은 종족의 적(세뇌·광신도·반란). 지도 세력이 아니다. 언제 나오는지는 MISSION_TYPES 5절(시나리오에서 정하지 않는다).
- 엔진 한계: 미션은 순정 `.scx`이고 적은 둘까지(플레이어 포함 3자). 이보다 큰 장면을 서사에서 약속하지 않는다.

### 5. 브리핑 말투
- `briefingMedium`: `video`(화상 회의) / `in_person`(대면).
- `vocabulary`: 이 세계에 어울리는 말(`use`)과 피할 말(`avoid`).
- 브리핑 길이와 호칭 규칙은 서버가 지킨다(BRIEFING_GUIDE 1절). 시나리오는 인물과 어휘만 준다.

## 자주 틀리는 점 (기존 작업에서 나온 것)

- `client/data/scenarios.js`를 손으로 고침 → `scenario.json`만 고치고 생성 스크립트를 돌린다(T088).
- 호칭에 이름을 넣음("하딘 사령관") → 직함만(T096).
- 형식 틀림: `power: "50"`(문자열) 같은 값은 서버가 시나리오 전체를 못 읽게 만든다.
- 연도 규칙을 여러 곳에 따로 둠(삼국지 `timeline`, `campaignYears`, `chronicleCalendar`) → 새 시나리오는 `chronicleCalendar` 하나로 시작한다.
- 같은 종족 세력을 `factions`에 하나 더 넣어 동족전을 만들려 함 → `traitorFactions`에 둔다.
- 원작 집단 이름(네라짐, 탈다림 등)을 그대로 씀 → 새로 짓는다.
- 시작 판도가 바뀌는데 도시 이름·설명에 주인을 적음("군체 핵심부", "강하 사령부", `mission: "EP01 M01"`, `strength: "초기 교두보"`)이나 이야기에 시작 도시를 적음("싱가포르에서 시작") → 장소와 시작 형태만 쓴다(T134).
