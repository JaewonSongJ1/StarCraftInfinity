# 시나리오 작성 규약 (SCENARIO GUIDE)

**StarCraft Infinity**에서 새 시나리오를 추가하거나 기존 시나리오를 고칠 때 따르는 작성 규약입니다.
Claude Code에서는 `scenario-authoring` skill(`.claude/skills/scenario-authoring/SKILL.md`)이 이 문서를 따라 만드는 순서를 안내하고, 검사 스크립트 `node .claude/skills/scenario-authoring/check-scenario.cjs scenarios/<id>`가 ⑨ 점검표의 대부분을 확인합니다(T128).

시나리오는 두 층으로 나눕니다.
- **서사 가이드(`SCENARIO.md`)**: 사람과 AI가 읽는 세계관, 분위기, 인물, 금기 사항.
- **정형 데이터(`scenario.json`)**: 서버(전략 지도 엔진, 미션 생성기, 브리핑)가 읽는 값.

```text
scenarios/<scenario_id>/
├─ SCENARIO.md      # 서사 가이드. AI에는 앞부분 약 3,200자만 들어가므로 중요한 것을 앞에 둔다
└─ scenario.json    # 정형 데이터 (이 문서 1절의 필드)
```

지역 경계(지도)는 시나리오 폴더에 두지 않는다. 화면이 그리는 `client/data/maps.js`의 `MAP_GEOJSON[geoKey]`가 하나뿐인 지도이고, `nodes[].regionId`가 그 지역 id다. 예전 폴더의 `map.geojson`은 서버도 화면도 읽지 않아 지웠다(T169. 삼국지 폴더에 남은 것도 읽지 않는다).

**시나리오 데이터는 `scenario.json` 한 곳에만 적습니다.** 화면용 `client/data/scenarios.js`는 `scenario.json`들로 자동 생성하는 파일이라 직접 고치지 않습니다(T088).
- `scenario.json`을 고친 뒤 `node scripts/build-client-scenarios.cjs`를 실행해 `scenarios.js`를 다시 만들고 둘을 함께 커밋한다.
- `node scripts/build-client-scenarios.cjs --check`와 `node tests/run.cjs`는 `scenarios.js`가 `scenario.json`과 다르면 실패한다.
- 생성된 `scenarios.js`에는 `scenario.json`의 모든 필드가 그대로 들어간다. 웹에서는 서버가 같은 내용을 보내고(`/api/scenarios?full=true`), `index.html`을 파일로 열면 `scenarios.js`를 읽는다. 두 경우 화면이 받는 데이터가 같다. 목록 순서는 서버와 같다(`order` → 기본 시나리오 → `status` → id).
- 지도는 따로 만든다: `client/data/maps.js`는 `scripts/vectorize-maps.ps1`과 `tools/map_vectorizer/`가, 삼국지 군 경계 `han_china_map.js`는 `tools/map_vectorizer/MapVectorizer.cs`가 만든다.

아래 표의 "읽는 곳" 칸은 그 필드를 누가 읽는지 알려 줍니다. 어느 경우든 적는 곳은 `scenario.json` 하나입니다.
- `서버`: 서버가 읽는다.
- `화면`: 화면만 읽는다(서버는 모르는 필드를 무시한다).
- `서버·화면`: 둘 다 읽는다.
- `아직 없음`: 데이터만 있고 읽는 코드가 아직 없다.

---

## 1. `scenario.json` 필드

실제 시나리오 네 개(`taros_iv`, `valkarion_sector`, `three_kingdoms`, `earth_invasion`)가 쓰는 필드입니다. 전체 모양은 2절 템플릿을 봅니다.
서버는 모르는 필드를 무시하므로 새 필드를 넣어도 깨지지 않지만, 읽는 코드가 생기기 전에는 아무 효과가 없습니다.

### ① 메타

| 필드 | 설명 | 읽는 곳 |
|---|---|---|
| `id` | 영문 소문자 스네이크 케이스. 폴더 이름과 같다 (예: `taros_iv`). | 서버·화면 |
| `kind` | `generative`(선택·리플레이 결과로 다음 미션을 만듦). 지금 시나리오는 모두 이것이다. | 서버·화면 |
| `author` | 저작자 (예: `Jaewon Song · Co-developed with Gemini`). `SCENARIO.md` 위에도 적는다. 화면에 보일 필요는 없다. | 서버·화면 |
| `originalWork` *(선택)* | 원작이 있으면 원작명과 원저작자 (예: `나관중 《삼국지연의》 / 진수 《삼국지》`). | 화면 |
| `name`, `subtitle`, `badge`, `arc`, `description` | 선택 화면에 보이는 이름과 소개 글. | 서버·화면 |
| `status` | `"active"`(정식), `"draft"`(시험판), `"in_development"`(개발 중). 아래 설명. | 화면 |
| `order` | 시나리오 목록의 순서. 작을수록 앞이다. 정식(`active`) → 시험판(`draft`) → 개발 중(`in_development`) 순으로 둔다. 지금 타로스 1, 발카리온 2, 지구 침공 3, 삼국지 4. 서버(T067)가 이 값으로 정렬하고, 없으면 맨 뒤다. 생성 스크립트도 같은 순서로 `scenarios.js` 배열을 만든다. | 서버·화면 |
| `missionCountOptions` | 고를 수 있는 미션 수. ⑩절. | 서버·화면 |
| `bonuses` | 선택 화면의 특징 목록 (문장 2~3개). | 서버 |
| `chronicleCalendar` | 전쟁 연대기의 날짜를 서버가 주지 않을 때 화면이 만드는 날짜. 두 가지 형식 중 하나다. 날짜형 `{ "era": "성력", "startDate": "2514-04-08", "stepDays": 14 }`: 첫 턴이 `startDate`, 턴마다 `stepDays`일씩 간다(타로스 14일, 발카리온 21일, 지구 침공 서기 2050-03-14부터 17일). 연도형 `{ "era": "서기", "startYear": 184, "yearStep": 2 }`: 턴마다 `yearStep`년씩 가고 월·일은 화면이 정한다(삼국지). 없으면 성력 2514-04-08, 14일 간격(T080). | 화면 |
| `eliminationSummary` *(선택)* | `false`면 미션 미리보기에 "○○은 전장에서 완전히 정리되었고, 이제 △△만 남았습니다" 문장을 넣지 않는다. 군웅이 많아 이 문장이 어색한 시나리오용(삼국지 `false`). 없으면 넣는다(T079). | 화면 |
| `sectorName`, `planetName`, `continents` | SF 시나리오의 항성계·행성·대륙 이름. 엔딩 문구의 `{planet}`, `{continent}`에 들어간다. | 서버·화면 |
| `sectorNameEn`, `planetNameEn`, `continentsEn` | 같은 이름의 영어. `continentsEn`은 `continents`와 같은 순서·같은 개수다. 영어 엔딩의 `{planet}`, `{continent}`에 들어간다(T076). | 화면 |
| `sectorPlanets` *(발카리온)* | 행성 목록 `[{ id, name, nameEn, continents: [...], continentsEn: [...] }]`. 서버가 대륙을 하나 정복할 때마다 다음 대륙·행성으로 넘어간다. `nameEn`·`continentsEn`은 영어 이름이고, `continentsEn`은 `continents`와 같은 순서다. 첫 행성은 최상위 `planetName`·`continents`와 같다. | 서버·화면 |

**`status` (T064)**
- `in_development`이면 선택 화면에 "(개발중)"이 붙고 새로 시작할 수 없습니다. 저장된 진행이 있으면 이어 하기는 됩니다.
- 이 값은 `scenario.json`에 적습니다(`scenarios.js`에는 생성 스크립트가 옮긴다). 막는 처리는 화면(`client/js/scenario-select.js`의 `isScenarioInDevelopment`)이 하고, 서버도 저장이 없는 새 캠페인·종족 바꾸기를 409로 거절합니다(T064·T070).
- 현재 값: 타로스·발카리온 `active`, 지구 침공 `draft`, 삼국지 `in_development`.

### ② 세력 (`factions`, `playerFactionId`)

| 필드 | 설명 | 읽는 곳 |
|---|---|---|
| `id`, `name`, `color` | 세력 id, 표시 이름, 지도 색. | 서버·화면 |
| `nameEn` *(선택)* | 세력의 영어 이름. 영어 화면의 엔딩 문구에 `{faction}`을 쓰면 필요하다(없으면 그 문구 대신 기본 문구가 나온다). 지금은 어느 시나리오에도 없어 영어 엔딩에 `{faction}`을 쓰지 않는다. | 화면 |
| `race` | `Terran` / `Zerg` / `Protoss`. 종족마다 플레이어가 고를 수 있는 세력이 하나다. | 서버·화면 |
| `power`, `status`, `leader` | 처음 세력력, 처음 상황 한 줄, 지도자 이름. `leader`에 적힌 인물은 `briefingCast`에서 `isLeader: true`다. | 서버 |
| `doctrine` | 교리: AI 성향과 병력 구성, 브리핑 어조를 한 문장으로 (예: "공성·방어·채굴 — …"). | 서버 |
| `finalGoal` | 이 세력이 바라는 끝. | 서버 |
| `playable`, `minor` *(삼국지)* | 플레이어가 고를 수 있는 세력 / 작은 군웅. 종족에 세력이 여럿이면 `playable: true`가 플레이어 세력이다. | 서버·화면 |
| `noDiplomacy` *(선택)* | `true`면 어떤 세력과도 외교하지 않는다 (지구 침공 저그). [GLOBAL_CAMPAIGN_RULES.md](GLOBAL_CAMPAIGN_RULES.md) 1-4. | 서버 |
| `playerCharacter` | 플레이어가 이 세력을 고를 때 되는 인물. ⑪절. | 아직 없음 |
| `fieldHero` | 미션에 데리고 가는 야전 영웅의 이름과 직함. `{ "name": "선임 중사 브래독 헤일", "title": "헬리온 광구 방위대 돌격대장" }`. 플레이어가 고를 수 있는 세력마다 둔다. 없으면 "헬리온 개척단 영웅"처럼 나온다. 영웅 유닛과 능력치는 종족으로 정해진다(테란 마린, 프로토스 드라군, 저그 히드라리스크 영웅). 플레이어 본인(`playerCharacter`)과 다른 인물이고 플레이어 휘하다. 그래서 세력 지도자(`leader`)를 쓰지 않고, 직함이 플레이어 직함(사령관, 정신체, 집정관)과 겹치지 않게 한다. 원작 인물과 같은 이름은 쓰지 않는다. 화면도 서버 영웅이 오기 전 기본 영웅으로 읽는다(T069). | 서버·화면 |
| `eras` *(선택)* | 연도에 따라 바뀌는 세력 이름·주군·부관. ⑪절. | 아직 없음 |

`playerFactionId`는 기본 플레이어 세력입니다(종족을 고르기 전 값).

관계는 세력 안이 아니라 `diplomacyDefaults`에 둡니다(⑥).

플레이어와 같은 종족의 적(배신 세력)은 `factions`에 넣지 않고 `traitorFactions`에 둡니다(⑫).

### ③ 지도 (`nodes`, `routes`, `territoryMap`, `mapBackdrop`)

| 필드 | 설명 | 읽는 곳 |
|---|---|---|
| `nodes[]` | 도시(지도 위 점). `id`, `regionId`(속한 지역, `client/data/maps.js`의 `MAP_GEOJSON[geoKey]` 지역 id), `name`, `lon`·`lat`(지도 좌표), `owner`(처음 주인 세력), `tileset`(미션 맵을 고를 때 쓰는 타일셋: `Badlands`, `Space Platform`, `Installation`, `Ashworld`, `Jungle`, `Desert`, `Ice`, `Twilight` 중 하나), `mission`·`strength`(표시용 짧은 말. 예: `"핵심 분지"`, `"회랑 요충"`, `"보통"`), `brief`(지역 설명 2문장. `startLayout`을 쓰는 시나리오는 이름·`mission`·`strength`·`brief`에 주인을 적지 않는다. 아래 "시작 판도"), `isIsland`, `strategicTags`, `flashpoint`(선택, 첫 격전지), `file`(선택, 옛 고정 미션 파일 이름). | 서버·화면 |
| `strategicTags` | `capital`(수도·중심지), `choke`(요충지), `resource`(자원), `port`(항구), `island`(섬). 지형 분석과 미션 종류 선택에 쓴다. | 서버 |
| `routes` | 도시 id 두 개짜리 목록 `[["a","b"], ...]`. 침공 경로(그래프의 간선). | 서버·화면 |
| `territoryMap` | 지역 id → 처음 주인 세력 id. 도시가 없는 지역도 주인을 적으면 지도에 그 색으로 칠해진다(타로스는 지도의 28개 지역 모두). | 서버·화면 |
| `mapBackdrop` | 전쟁 지도 배경. ⑩절. | 화면 |
| `previewImage` *(선택)* | 선택 화면 미니맵 이미지. ⑩절. | 화면 |
| `startLayout` *(선택)* | 새 캠페인마다 시작 판도를 바꾸는 규칙(T133·T134). 아래 "시작 판도". 없으면 `owner`대로 고정. | 서버 |
| `initialLayoutsByRace` *(지구 침공)* | 종족별 처음 배치. `{ "Zerg": { "nodeOwners": {...}, "flashpointId": "beijing" }, ... }`. `startLayout`이 있으면 서버는 판도를 맞추지 못했을 때만 이것을 쓴다. 화면 미리보기는 아직 이것을 읽는다. | 서버·화면 |
| `compactFootholdFactions` *(지구 침공)* | 처음에 도시 1~2개로 좁게 시작하는 세력. | 서버·화면 |
| `finalBossFactionId` *(지구 침공)* | 마지막 미션의 적으로 남길 세력. | 서버·화면 |

도시와 지역의 관계, 정복 규칙은 ⑧절입니다.

#### 시작 판도 (`startLayout`)

`startLayout`이 있고 `vary`가 `true`면 서버가 새 캠페인마다 시드를 뽑아 세력의 시작 도시를 다시 나눕니다(T133). 저장된 캠페인은 처음 나눈 판도를 그대로 씁니다. `nodes[].owner`와 `territoryMap`은 원래 판도이자 거점 수의 기준이고, 판도를 맞추지 못했을 때 되돌아갈 판도입니다.

```json
"startLayout": {
  "vary": true,
  "note": "사람이 읽는 설명",
  "factions": {
    "<factionId>": {
      "count": [1, 1],
      "fill": true,
      "contiguous": true,
      "requireTag": "capital",
      "mustHold": ["nodeId"],
      "reason": "사람이 읽는 이유"
    }
  },
  "byRace": { "Zerg": { "factions": { "<factionId>": { "count": [1, 1] } } } }
}
```

| 필드 | 설명 |
|---|---|
| `vary` | `true`면 판도를 바꾼다. `false`거나 `startLayout`이 없으면 `owner`대로 고정(삼국지). |
| `note` | 사람이 읽는 설명. 서버는 읽지 않는다. |
| `factions` *(선택)* | 세력별 규칙. 적지 않은 세력과 적지 않은 항목은 기본값을 쓴다. |
| `byRace` *(선택)* | 플레이어 종족별 덮어쓰기. 그 종족으로 시작할 때 여기 적힌 세력만 `factions` 대신 이 값을 쓴다. |
| `count` | `[최소, 최대]` 시작 도시 수. 기본값은 원래 `owner` 수 ±1, 플레이어 세력은 최소 1. `[0, 0]`은 처음에 없는 세력이고, 그 세력은 `historicalEvents[].arrivals`에 있어야 한다. |
| `fill` | 남은 도시를 모두 갖는 세력. 한 판도에 하나만. 없으면 서버가 가장 큰 세력을 고른다. |
| `contiguous` | 땅이 `routes`로 이어져야 하는지. 기본값 `true`. |
| `requireTag` | 이 `strategicTags`를 가진 도시를 하나 이상 갖는다. |
| `mustHold` | 꼭 가져야 하는 도시 id. 이야기상 꼭 필요할 때만 쓴다. |
| `reason` | 사람이 읽는 이유. 서버는 읽지 않는다. |

규칙은 꼭 필요한 것만 둡니다. 묶을수록 매번 같은 판도가 나와서 판도를 바꾸는 뜻이 없어집니다. 지금 세 시나리오는 `mustHold`를 쓰지 않습니다. 타로스·발카리온은 `vary`와 `note`만 두고 기본값을 쓰고, 지구 침공은 종족마다 시작 형태(한 곳에서 시작하는 침공, 이어진 세 도시의 저항선, 강하 교두보 한 곳)만 `byRace`로 정합니다. 발카리온의 대륙 파일(`continents/NN.json`)에는 넣지 않고 서버가 `scenario.json`의 규칙을 같이 씁니다. 그래서 `count`를 숫자로 고정하면 대륙마다 크기가 달라 맞지 않습니다.

`startLayout`을 쓰면 글도 어느 판도에서나 맞아야 합니다.
- 도시의 `name`·`mission`·`strength`·`brief`는 장소를 설명하고 주인을 적지 않는다. "군체 핵심부", "강하 사령부", "본거지", "초기 교두보"처럼 주인이나 시작 위치를 뜻하는 말을 쓰지 않는다.
- `raceStorylines`, 세력의 `status`, `SCENARIO.md`는 "싱가포르에서 시작"처럼 특정 도시의 주인을 가정하지 않는다. "도시 1곳의 교두보"처럼 시작 형태만 쓴다.
- 역사 배경으로 읽히는 문장(예: "포자 낙하 이후 대도시가 잠식되었다")은 그대로 둬도 된다.
- `historicalEvents[].arrivals[].preferredNodes`는 후보 목록이다. `vary`면 서버가 시드로 섞어 플레이어 땅이 아닌 곳 중 `count`만큼 고른다. 판도가 바뀌어도 고를 곳이 남도록 후보를 넉넉히 적는다.
- 노드의 `flashpoint`와 `initialLayoutsByRace`의 `flashpointId`는 `vary`일 때 쓰지 않는다. 첫 전장은 국경 후보 중에서 고른다.

### ④ 영웅 (`heroes`)

| 필드 | 설명 | 읽는 곳 |
|---|---|---|
| `heroes[]` | 처음 영웅 목록. 화면이 개수를 센다. `id`, `name`, `title`, `race`, `status`(`Alive`), `level`, `xp`, `nextXp`, `hp`, `armor`, `damage`, `avatar`(한 글자), `kills`(선택). | 화면 |

- 미션에 나오는 야전 영웅의 이름과 직함은 세력의 `fieldHero`(②)에서 옵니다(T067). 이 목록에서는 개수와 처음 값만 쓰입니다.
- 새 시나리오는 비워 두거나(`[]`) 세력 지도자 몇 명을 넣습니다. 기존 시나리오의 수치(`hp` 120~500, `level` 1)를 그대로 따라 쓰면 됩니다.
- 정사 영웅 이름은 쓰지 않습니다(⑨).

### ⑤ 이야기와 진행 (`raceStorylines`, `historicalEvents`, `historicalBattles`, `campaignYears`, `timeline`, `history`)

**`raceStorylines`** — 플레이어 종족마다 하나. 플레이어가 고를 수 있는 종족은 모두 있어야 합니다.

| 필드 | 설명 | 읽는 곳 |
|---|---|---|
| `goalShort` | 이 종족의 최종 목표 한 줄. | 서버 |
| `missionDirective` *(선택)* | 미션 생성 AI에 주는 작전 방향 한 문장. | 서버 |
| `vsTerranDirective`, `vsZergDirective` *(선택)* | 상대 종족에 따라 바뀌는 작전 방향 (지구 침공 프로토스). | 서버·화면 |
| `endingTitle`, `endingDesc` | 정복을 끝냈을 때 엔딩 배너의 제목과 설명 (한국어). | 화면 |
| `endingTitleEn`, `endingDescEn` | 같은 내용의 영어. | 화면 |
| `previewMotives`, `earlyFoothold`, `eliminationLines` *(선택)* | 미션 미리보기 문장 규칙. 아래 "미션 미리보기 규칙"(T080). 지금 지구 침공에만 있다. | 화면 |

엔딩 문구에는 자리표시자를 쓸 수 있습니다. 화면이 채웁니다(T069).
- `{planet}`: 지금 행성 이름 (서버 `currentPlanetName`, 없으면 `planetName`)
- `{continent}`: 지금 대륙 이름 (서버 `currentContinentName`, 없으면 `continents[0]`)
- 영어 문구에서는 같은 행성·대륙의 영어 이름이 들어간다. 행성은 `sectorPlanets`에서 `name`이 같은 항목의 `nameEn`, 없으면 `planetNameEn`이다. 대륙은 그 행성의 `continents`에서 같은 이름의 자리를 찾아 `continentsEn`의 같은 자리를 쓴다. 영어 문구에 한국어 이름이 들어가지 않게 한다.
- `{faction}`: 플레이어 세력의 표시 이름 (`factions[].name`). 이름에 괄호가 있거나("조조군 (위)") 시대마다 바뀌는 세력이면 자리표시자 대신 문장에 이름을 직접 쓴다. 삼국지는 "위나라의 기치 아래 …"처럼 쓴다.
- 한국어에서는 자리표시자 바로 뒤에 받침에 따라 바뀌는 조사(이/가, 을/를, 은/는, 과/와, 으로/로)를 붙이지 않습니다. `의`, `에서`처럼 바뀌지 않는 말만 붙입니다. 세력 이름은 종족마다 정해져 있으면 그대로 적습니다(예: "칼락스 군체가").

**연표**

| 필드 | 설명 | 읽는 곳 |
|---|---|---|
| `historicalEvents[]` | 진행도에 맞춰 일어나는 사건. `id`, `minProgress`(0~1), `title`, `year`(선택), `absorptions`(`[{from, to}]`, 세력 흡수), `arrivals`(`[{factionId, preferredNodes, count}]`, 늦게 도착하는 세력. `startLayout.vary`면 `preferredNodes`는 섞어서 고르는 후보). 플레이어 도시는 연표 사건으로 잃지 않는다. | 서버·화면 |
| `historicalBattles[]` *(삼국지)* | 역사 전투. `id`, `year`, `yearRange`, `title`, `nodeIds`, `factions`, `summary`. 비슷한 상황의 미션에 이름과 배경을 붙인다. | 서버·화면 |
| `campaignYears` *(삼국지)* | 미션 미리보기와 진행 표시에 쓰는 지금 연도(T080). `anchors`: `[진행도, 연도]` 점 목록, 점 사이는 직선으로 잇고 반올림한다. `infiniteStep`: 무한 모드에서 승리마다 더하는 해, `infiniteCycle`: 무한 모드에서 몇 승마다 첫 연도로 돌아가는지. 예: `{ "anchors": [[0, 184], [0.36, 200], [1, 234]], "infiniteStep": 3, "infiniteCycle": 18 }`. 없으면 연도를 보이지 않는다. 아래 `timeline`과 같은 내용을 두 번 적은 상태다(아래 주의). | 화면 |
| `timeline`, `timelineInfinite`, `timelineNote` *(삼국지)* | 캠페인 연도. ⑪절. | 아직 없음 |
| `history` | 처음 전쟁 기록. 보통 빈 목록. | 화면 |

진행도는 끝낸 미션 수 ÷ 미션 수 한도입니다.

- **늦게 도착하는 세력**: `historicalEvents[].arrivals`에 들어 있는 세력은 그 사건이 일어나기 전까지 "아직 도착하지 않은 세력"이다. 화면은 그 세력을 미리보기 적 목록과 지도 범례에서 "도착 전"으로 다루고, "전장에서 정리된 세력"으로 세지 않는다(T079, `isFactionAwaitingArrival`). 그래서 처음에 도시가 없는 세력은 반드시 `arrivals`에 넣는다. 서버의 같은 판단(`MapTopologyAnalyzer`)은 아직 지구 침공 id로 되어 있다.
- **연도 필드 주의(삼국지)**: 같은 연도 규칙이 여러 곳에 있다. `campaignYears.anchors`(화면)와 `timeline`(데이터만, ⑪절)은 같은 8개 점이고, 서버 `StrategicMapEngine.GetCampaignYear`에도 같은 점이 코드로 있다. 무한 모드는 서로 다르다: `campaignYears`는 18승마다 184년으로 돌아가고, `timelineInfinite`는 234년에 머문다(`afterEnd: "hold"`). 연대기 날짜의 `chronicleCalendar`(184년부터 턴마다 2년)는 서버가 날짜를 주지 않을 때만 쓰는 또 다른 규칙이다. 새 시나리오는 연도를 한 가지 규칙으로만 적고, 삼국지는 다시 열 때 하나로 합친다.

**미션 미리보기 규칙** (`raceStorylines[종족]`, T080)

화면이 적 도시의 미션 미리보기(작전 개요)를 만들 때 플레이어 종족의 줄거리에서 읽습니다. 세 필드 모두 선택이고, 없으면 일반 문장을 씁니다. 지금은 지구 침공에만 있습니다.

| 필드 | 설명 |
|---|---|
| `previewMotives[]` | 규칙 목록. 위에서부터 조건이 모두 맞는 **첫 규칙** 하나를 쓴다. 조건(모두 선택): `ownerRace`(그 도시 주인의 종족), `factionAlive`(이 세력 id가 도시를 하나라도 가짐), `progress`(`[시작, 끝)` 진행도), `linkedOrEvenSeed`(`true`면 그 도시에 경로가 있거나 미션 시드가 짝수일 때만). 결과(하나 이상): `motive`(작전 개요 끝에 붙는 동기 문장), `alliance`(이 미션의 동맹 설정: `label`, `enemyAlliedCoalition`, `alliedCpuRace`, `alliedPartnerName`, `enemyRace1`, `enemyRace2`), `casus`(개전 명분 목록 `[{ id, label, overview }]`. 시드로 하나를 골라 작전 종류 이름과 개요를 바꾼다). 조건이 없는 규칙을 마지막에 두면 기본 문장이 된다. |
| `earlyFoothold` | 초반 교두보 미션. 승리가 `beforeWins`보다 적고 플레이어 도시가 `maxNodes` 이하일 때 쓴다. `archetypeId`·`archetypeLabel`(작전 종류 id와 이름), `tone`(카드 색: 기본 `emerald`, `info`, `warn`, `danger`, `muted`), `overviews[]`(`{ ownerRace?, texts: [...] }`. 도시 주인 종족이 맞는 첫 항목의 `texts` 중 하나를 시드로 고른다. `ownerRace`가 없으면 모든 종족). |
| `eliminationLines[]` | `{ factionId, text }`. 그 세력이 정리됐을 때 "○○은 정리되었고 △△만 남았습니다" 기본 문장 대신 쓰는 문장. `eliminationSummary: false`면 쓰지 않는다. |

문장의 자리표시자:
- `{node}`(도시 이름), `{owner}`(도시 주인 세력), `{player}`(플레이어 세력), `{feature}`(지형 특징), `{gone}`(정리된 세력, `eliminationLines`만), `{left}`(남은 적, `eliminationLines`만).
- 같은 줄거리의 다른 문자열 필드도 쓸 수 있다(예: `{vsZergDirective}`).
- `{owner:이/가}`처럼 쓰면 받침에 맞는 조사를 붙인다. 쓸 수 있는 것은 `이/가`, `을/를`, `은/는`, `과/와`, `으로/로` 다섯 가지다. 엔딩 문구(위)와 달리 미리보기 문장은 조사를 이렇게 붙일 수 있다.

예 (지구 침공 테란, 줄임):

```json
"previewMotives": [
  { "ownerRace": "Zerg", "factionAlive": "protoss_exped", "progress": [0.3, 0.62],
    "alliance": { "label": "테란·프로토스 임시 연합 vs 저그", "enemyAlliedCoalition": false,
                  "alliedCpuRace": "Protoss", "alliedPartnerName": "황금 집행 함대", "enemyRace1": "Zerg", "enemyRace2": "" },
    "motive": "최근 궤도에서 강림한 황금 집행 함대와 임시 연합을 맺고 저그 주력을 합동 타격합니다." },
  { "motive": "외계 세력 {owner:을/를} 지구에서 완전히 몰아내 인류의 주권을 되찾아야 합니다." }
],
"eliminationLines": [
  { "factionId": "protoss_exped", "text": "{gone:은/는} 지구에서 완전히 축출되었고, 이제 {left}만 남았습니다." }
]
```

**새 시나리오에서 채울 것**
- 꼭: `chronicleCalendar`(없으면 타로스 날짜가 나온다).
- 연도가 있는 역사 시나리오: `campaignYears`, 군웅이 많으면 `eliminationSummary: false`.
- 처음에 도시가 없다가 나중에 오는 세력: `historicalEvents[].arrivals`.
- 선택: `previewMotives`·`earlyFoothold`·`eliminationLines`. 시나리오만의 동맹·명분·초반 문장이 있을 때만.
- 이 필드는 모두 화면만 읽는다. `scenario.json`에 적고 `node scripts/build-client-scenarios.cjs`를 실행한다.

### ⑥ 외교 (`diplomacyDefaults`, `enemyAlliances`)

| 필드 | 설명 | 읽는 곳 |
|---|---|---|
| `diplomacyDefaults[]` | 세력 둘 사이의 처음 관계. `factionA`, `factionB`, `trust`(-100~100), `status`(`Hostile` / `Tense` / `Neutral` 등), `note`(한 줄). 모든 세력 쌍을 적는다. | 서버 |
| `enemyAlliances` *(선택)* | 삼파전에서 두 적 세력을 동맹으로 둘 수 있는 조합. ⑪절. | 서버 |

### ⑦ 미션 종류

미션 종류는 시나리오 데이터에 적지 않습니다. 서버(`TurnDirector`)가 전황과 지형을 보고 아래 **8종** 중에서 고릅니다. 설명은 [MISSION_TYPES.md](MISSION_TYPES.md)와 [GLOBAL_CAMPAIGN_RULES.md](GLOBAL_CAMPAIGN_RULES.md) 3절에 있습니다.

`annihilation`, `ally_rescue_defense`, `timed_raid`, `survival`, `resource_quota`, `assassination`, `three_way_choice`, `commando`

브리핑의 진행 방식(회의 종류)도 서버가 고르므로 시나리오에 적지 않습니다. 시나리오가 정하는 것은 등장 인물과 대면 방식뿐입니다(⑪절).

### ⑧ 그래프 기반 지도 정복 알고리즘 (서버 `StrategicMapEngine.cs`, 오프라인은 `client/territory-engine.js`)
모든 시나리오의 전략 지도는 **도시를 정점($V$), 침공 경로를 간선($E$)으로 모델링한 무방향 전략 그래프 $G=(V, E)$**(`StrategicGraph`) 기반으로 동작합니다:
- **용어 통일 (`도시` / `지역`)**: 지도 위의 정점(`node`)은 주요 거점을 뜻하는 **`도시`**, 그 도시가 속한 폴리곤 영역은 **`지역`**으로 부릅니다.
- **동일 종족 유도 부분그래프 BFS 확장 (타 종족 침범 절대 금지)**:
  - 방어 세력 $F$의 도시 $v^*$를 함락해 연쇄 확장이 발생할 때, 오직 **$F$가 소유한 유도 부분그래프 $G[V_F]$ 내부의 BFS 인접 도시만** 편입합니다.
  - 저그 도시를 함락해도 인접한 프로토스 도시는 절대 넘어오지 않습니다.
- **세력별 잔당 소탕 (1미션) & 최후 잔당 소탕 (마지막 1미션)**:
  - 특정 적 세력이 **도시 1개만 남게 되면** 전용 **`세력 완전 소탕전`**(보통 난이도 1미션)으로 배정되어 승리 시 지도에서 완전히 소멸합니다.
  - 최고 난이도는 **마지막 이전 미션($M_{L-1}$)**까지 유지되며, $M_{L-1}$ 승리 시 대세가 결정되어 **마지막 1개 도시만 남고**, 최종 미션($M_L$)은 **1미션 잔당 소탕**으로 100% 통일을 완성합니다.
- **여유 도시 보존 불변식 (20미션 정체 방지)**:
  - 매 승리 후 잔여 적 도시 수를 `>= remainingMissions`로 보존해, 20개 미션 중 1~2개 도시만 남고 여러 판을 버티는 부자연스러운 정체를 원천 차단합니다.
- **거점(도시) 우선 소유 원칙 & Voronoi 빈 지역 귀속**: 지역 색상은 포함된 도시들의 과반 소유권(동률 시 미함락 세력 우선)을 따르며, 빈 지역만 가장 가까운 도시를 따릅니다.
- **시작 도시 랜덤성 & 선택지 최대 4곳**: 플레이어 종족의 접경 컷셋 $\partial(V_P)$에서 시작 도시를 랜덤 선택하고, 이후 최대 4곳(약 5% 확률로 비인접 내부 도시 특수 침투 1곳 포함)을 제시합니다. 선택지 도시만 아이콘·이름을 표시하고 나머지는 작은 점으로 표시합니다.
- **영토 상실(~5%) & 타 세력 자체 전쟁(~10%)**: `3%` 타 종족 `탈환` / `2%` 동족 `반란`(접경 아군 도시에서만 발생), `10%` 적대 AI 간 접경 간선 교전 (마지막 2미션에서는 비활성화).
- **무한 모드 전장 순환**: `무한` 모드에서는 **20미션마다 1개 지도를 정복**하고 다음 전장으로 전환합니다.
- **지역 크기 균형 원칙**: 거대 국가(미국·중국·러시아 등)는 내부를 균형 잡힌 권역으로 분할합니다.
- **2계층 지도 경계선 규약 (대권역 vs 내부 구역)**:
  - **상위 경계** (삼국지의 `주(州)` 경계, 지구 침공의 `국가(Country)` 경계): **굵고 선명한 외곽선** (`stroke-width: 2.0`, 높은 불투명도)
  - **내부 세부 구역 경계** (삼국지의 `군(郡)` 경계, 지구 침공의 `대국 내부 분할 권역` 경계): **가늘고 흐릿한 선** (`stroke-width: 0.7`, 낮은 불투명도)
- **역사 연표 병행 & 군웅 압축 규약 (`historicalEvents`)**:
  - 삼국지처럼 다수의 초기 군웅이 난립하는 시나리오는 초반에 다양한 색상으로 시작하되, 진행률(`p`)에 따라 핵심 역사 사건(예: 관도대전, 적벽대전, 익주 평정)이 **플레이어 전선과 병행 발생**해 NPC 세력들이 점차 주요 3대 세력으로 압축되도록 구성합니다. *(플레이어가 이미 확보한 도시는 연표 이벤트로 강제 상실되지 않음)*

### ⑨ 일관성 검증 체크리스트
새 시나리오를 추가하거나 고칠 때 아래를 확인합니다.
- [ ] `SCENARIO.md`와 `scenario.json`의 세력·지역·인물 id가 일치하는가?
- [ ] `scenario.json`을 고친 뒤 `node scripts/build-client-scenarios.cjs`로 `client/data/scenarios.js`를 다시 만들었는가? (`scenarios.js`를 손으로 고치지 않는다)
- [ ] 공식 정사 유명 인물 이름과 초상화(`16`, `20`, `75`, `77`, `79`, `87`, `151` 등)를 쓰지 않았는가? ([GLOBAL_CAMPAIGN_RULES.md](GLOBAL_CAMPAIGN_RULES.md) 1-1)
- [ ] 새로 지은 이름이 원작 인물 이름과 똑같지 않은가? (비슷한 느낌은 괜찮다)
- [ ] 플레이어가 고를 수 있는 종족마다 `raceStorylines`, `briefingCast.adjutants`, 세력의 `playerCharacter`·`fieldHero`가 있는가?
- [ ] 모든 세력에 `briefingCast.factionMembers`가 있고, `diplomacyDefaults`가 모든 세력 쌍을 덮는가?
- [ ] 종족 시나리오라면 종족마다 `traitorFactions`가 하나 이상 있고, `splitFrom`·`alliesWith`가 `factions`의 id인가? (⑫)
- [ ] `chronicleCalendar`가 있고, 처음에 도시가 없는 세력은 `historicalEvents[].arrivals`에 있는가?
- [ ] `nodes[].regionId`가 화면 지도(`maps.js`의 `MAP_GEOJSON[geoKey]`)의 지역에 있고, `routes`의 도시 id가 모두 `nodes`에 있는가?
- [ ] `startLayout`을 쓴다면 도시 이름·설명과 이야기가 특정 도시의 주인을 가정하지 않는가? `count`가 `[0, 0]`인 세력은 `arrivals`에 있는가? (③ "시작 판도")
- [ ] `node .claude/skills/scenario-authoring/check-scenario.cjs scenarios/<id>`가 오류 없이 통과하는가?
- [ ] `scenario.json`이 파싱되고 `node tests/run.cjs`가 통과하는가?

### ⑩ 시나리오 선택 화면 표시 (`missionCountOptions`, `mapBackdrop`, `previewImage`)
이 세 필드는 화면이 읽습니다. 다른 필드처럼 `scenario.json`에만 적습니다.

| 필드 | 설명 |
|---|---|
| `missionCountOptions` | 고를 수 있는 미션 수. 숫자와 `"infinite"`(무한)를 섞어 쓴다. 예: `[5, 10, 15, 20, "infinite"]`. 값이 하나뿐이면 화면이 선택 상자 대신 그 값으로 고정해 보여 준다 (예: 발카리온 섹터 `["infinite"]`). |
| `mapBackdrop` | 전쟁 지도(캠페인 화면)의 배경 지도. `type`, `geoKey`, `bounds`(경위도 범위). |
| `previewImage` *(선택)* | 시나리오 선택 화면 미니맵 자리에 보여 줄 이미지. 경로는 `client/` 기준 (예: `assets/backgrounds/valkarion_sector_thumb.svg`). 없으면 `mapBackdrop`으로 미니맵을 그린다. 전쟁 지도에는 영향이 없다. 이미지 크기·비율·이름 규칙은 [DESIGN_GUIDE.md](DESIGN_GUIDE.md) 6절. |

한 대륙 지도로 보여 주기 어려운 시나리오(여러 행성으로 확장되는 발카리온 섹터 등)는 `previewImage`를 씁니다.

### ⑪ 브리핑 등장 인물 (`briefingCast`)
미션 브리핑은 회의입니다. SF 시나리오는 화상 회의(회의 인물이 통신으로 접속), 역사 시나리오는 인물이 직접 찾아와 대면하는 회의입니다(시나리오의 `briefingMedium`).
부관이 "○○로부터 화상 통신이 들어왔습니다"처럼 접속을 알리는 말은 넣어도 되고 빼도 됩니다(T056부터 선택).
회의 종류(상관의 명령, 동맹 제안, 적의 도발, 감청, 삼파전)와 대본 길이(8~11줄, 최대 12줄)는 서버가 정합니다([BRIEFING_GUIDE.md](BRIEFING_GUIDE.md)).
적 인물은 경고·조롱·협박을 하고 아군과 말싸움을 한 뒤 나가며, 구체적인 작전과 목표는 적이 나간 뒤에 말합니다.
등장 인물은 플레이어를 빼고 최대 4명(브리핑 초상화 칸 4개)입니다.
이 데이터는 서버만 읽습니다. 생성된 `scenarios.js`에도 들어가지만 화면은 쓰지 않습니다.

```json
"briefingCast": {
  "note": "설명 한 줄 (서버는 읽지 않음)",
  "adjutants": {
    "Zerg": {
      "id": "vezruk", "name": "베즈룩", "title": "칼락스 군체 부관", "factionId": "kalax_brood",
      "relation": "subordinate", "playerTitle": "정신체", "playerAddress": "정신체님",
      "speechStyle": "충성스럽고 과장된 말투", "portraitUnitId": 42, "portraitUnit": "Overlord",
      "hqScene": "칼락스 군체의 메인 하이브"
    }
  },
  "factionMembers": {
    "helion_syndicate": [
      { "id": "nick_helion_3", "name": "닉 헬리온 3세", "title": "헬리온 개척단 총수", "isLeader": false,
        "portraitUnitId": 12, "portraitUnit": "Battlecruiser",
        "speechStyle": "거만한 재벌 3세", "personality": "오만함, 상대를 벌레로 깔봄",
        "traits": ["overconfident_heir", "greedy_profiteer"] }
    ]
  }
}
```

| 필드 | 설명 |
|---|---|
| `adjutants` | 플레이어 종족(`Terran`/`Zerg`/`Protoss`)마다 부관 1명. `raceStorylines`에 있는 종족은 모두 있어야 한다. |
| `adjutants.*.factionId` | 그 종족을 골랐을 때 플레이어 세력. 세력의 `race`와 종족이 같아야 한다. |
| `adjutants.*.relation` | `subordinate`(부하), `superior`(상관), `ai`(AI 부관, 테란만). |
| `adjutants.*.playerTitle` | 플레이어의 직함 (사령관, 정신체, 집정관, 장군 등). |
| `adjutants.*.playerAddress` | 부관이 플레이어를 부르는 말. 부하·AI는 존칭("사령관님"), 상관은 낮춤("사령관"). |
| `adjutants.*.hqScene` | 회의가 열리는 곳 (대본 첫 장면 설명에 씀). |
| `factionMembers` | 세력 ID마다 회의 인물 2~4명. 모든 세력에 있어야 한다. 플레이어 세력이면 아군, 아니면 적으로 접속한다. 부관이 같은 세력의 회의 인물에도 들어 있을 수 있다(같은 `id`). |
| `factionMembers.*.isLeader` | 세력의 `leader` 필드에 이름이 적힌 인물이면 `true`. |
| `speechStyle` | 말투 한 줄 (부관, 아군일 때). |
| `personality` | 적으로 나올 때 성격 (오만, 냉소, 광신 등). 말싸움 대사에 씀. |
| `traits` | 캐릭터성 id 1~2개. [scenarios/character_traits.json](../scenarios/character_traits.json)의 목록에서 고른다. 성격, 말투, 대화에서 맡는 일(결정한다, 반대한다, 틀린 의견을 내고 반박당한다, 분위기를 푼다 등)이 들어 있다. 같은 회의에 자주 나오는 인물끼리는 `conflictsWith`로 부딪히는 캐릭터성을 골라야 주고받는 대화가 생긴다. `speechStyle`·`personality`는 traits와 어긋나지 않게 쓴다. 부관도 같은 필드를 쓴다. |
| `speechRegister` | `"formal"`(존댓말) 또는 `"informal"`(반말). 그 인물의 기본 말투이고 대본 끝까지 지킨다. 상관 부관은 `informal`, 부하·AI 부관은 `formal`. 캐릭터성 목록에도 같은 이름의 기본값이 있지만 인물에 적은 값이 우선한다. |
| `registerNote` | 선택. 상대에 따라 말투를 바꾸는 인물만 한 줄(예: "아군일 때 정신체에게는 존댓말", "하게체"). |
| `activeYears` | 선택. 역사 시나리오에서 그 인물이 그 세력에서 활동한 해 `[시작, 끝]`(서기). 삼국지에 있다. |
| `portraitUnitId`, `portraitUnit` | 브리핑 초상화로 쓸 유닛 번호와 이름. 일반 유닛만 쓴다. 정사 영웅 초상화(`16`, `20`, `75`, `77`, `79`, `87` 등)는 쓰지 않는다. `151`(Cerebrate)도 원작 정신체 한 명의 얼굴이라 쓰지 않는다. 정신체 역할은 `46`(Defiler) 같은 일반 저그 유닛을 쓴다. `106`(Command Center)은 테란 AI 부관 얼굴이다. |

시나리오 최상위 필드 두 개가 브리핑에 함께 쓰입니다.

| 필드 | 설명 |
|---|---|
| `briefingMedium` | `"video"`(SF: 화상 통신) 또는 `"in_person"`(역사물: 직접 찾아와 대면). 삼국지는 `in_person`이다. 없으면 `video`. |
| `enemyAlliances` | 선택. `{ "allowed": [["세력A", "세력B"], ...] }`. 삼파전에서 두 적 세력을 동맹으로 둘 수 있는 조합. 이 필드가 있으면 목록에 없는 조합은 동맹으로 두지 않는다. 역사 시나리오는 실제로 손잡은 적이 있는 조합만 넣는다(삼국지 근거는 [THREE_KINGDOMS_ACCURACY.md](THREE_KINGDOMS_ACCURACY.md)). |
| `factions[].playerCharacter` | 플레이어가 그 세력을 고를 때 플레이어가 되는 인물. `{ "id", "name", "title", "identity", "portraitUnitId", "portraitUnit", "addressForms", "addressNote" }`. `title`은 부관의 `playerTitle`과 같고, `addressForms`는 브리핑 인물이 부르는 말로, **정해진 직함 하나만** 적는다(예: `["사령관"]`). 플레이어는 이름이나 성으로 부르지 않는다(T093·T096). 존댓말을 쓰는 인물은 직함 뒤에 "님"을 붙인다(`addressNote`). 이름은 새로 짓고 원작 인물과 같은 이름은 쓰지 않는다. 부관이 있는 종족의 세력(`adjutants.*.factionId`)마다 하나씩 둔다. |
| `vocabulary` | 시나리오의 세계관 어휘. `{ "use": [...], "avoid": [...] }`. 브리핑 대사가 이 세계에 맞는 말을 쓰고, 다른 장르의 말(SF에서 "목을 베다", "군막" 등)을 쓰지 않게 한다. |
| `factions[].eras` | 선택. 연도에 따라 바뀌는 세력의 시대 목록. 항목: `fromYear`(이 해부터), `name`(세력 이름), `leader`·`leaderId`(주군 이름과 회의 인물 id), `playerTitle`·`playerAddress`(플레이어 직함과 부관·아군이 부르는 말, 플레이어가 고를 수 있는 세력만), `adjutantId`(선택, 그 시대 부관의 회의 인물 id, 없으면 `adjutants`의 부관), `successionNote`(바뀐 일 한 문장, 브리핑에서 한 번 말함). 첫 항목의 이름·주군은 세력의 `name`·`leader`와 같게 둔다. 플레이어는 자기 세력의 그 시대 주군이다. |
| `timeline` | 선택. 캠페인의 현재 연도. `[{ "minProgress": 0, "year": 184 }, ...]`. 진행도는 끝낸 미션 수 ÷ 미션 수 한도(`historicalEvents`의 `minProgress`와 같은 축)이고, 점 사이는 직선으로 잇는다. `timelineInfinite`(`startYear`, `yearsPerMission`, `endYear`, `afterEnd: "hold"`)는 무한 모드의 규칙이다. 인물의 `activeYears`와 세력의 `eras`가 이 연도를 쓴다. |

`traits`, `activeYears`, `briefingMedium`, `enemyAlliances`는 서버가 읽습니다. `speechRegister`, `registerNote`, `playerCharacter`, `vocabulary`, `eras`, `timeline`은 데이터만 있고 서버가 아직 읽지 않습니다.

대사 음성은 인물마다 정하지 않고 서버가 종족과 역할로 고릅니다(`CampaignServer.cs`의 음성 생성). 프리셋은 `tools/voice/generate_voice.py`에 있습니다: `terran_adjutant`, `terran_radio`, `zerg_queen`, `zerg_brute`, `zerg_hunter`, `zerg_cerebrate`, `protoss_hero`, `protoss_psi`.

종족별 부관은 시나리오마다 섞어서 정합니다. 테란은 AI·인간 부하·상관, 저그는 부하·상관 정신체(`46` Defiler 초상화)·최상위 의지(`148` Overmind 초상화), 프로토스는 부하·고위 기사.

### ⑫ 배신 세력 (`traitorFactions`, P019·T120)

플레이어와 같은 종족의 적입니다. 세뇌된 무리, 광신도 집단, 반란군·이탈 함대처럼 원래 세력에서 갈라져 나온 무리로 둡니다. **지도 세력이 아니라 미션에만 나오는 세력**이라 도시를 갖지 않고, 지도 주인·외교·전멸 처리에 들어가지 않습니다. 서버는 T121(상대 구성 고르기)부터 읽습니다. 언제 어떤 구성으로 나오는지는 규칙표 `opponentMix`와 [MISSION_TYPES.md](MISSION_TYPES.md) 5절에 있습니다.

종족마다 1~2개를 둡니다. 플레이어가 고를 수 있는 세 종족 모두에 둬야 동족 1:1(플레이어 종족)과 후반 "남은 종족 본대 + 배신 분파"(상대 종족)를 둘 다 만들 수 있습니다. 삼국지는 보류 중이라 없습니다.

| 필드 | 설명 | 읽는 곳 |
|---|---|---|
| `id` | 배신 세력 id. 시나리오 안에서 `factions`와 겹치지 않게. | 서버 |
| `race` | `Terran` / `Zerg` / `Protoss`. `splitFrom` 세력의 종족과 같다. | 서버 |
| `splitFrom` | 갈라져 나온 지도 세력 id. 이 세력이 지도에 등장한 뒤에만 나온다. | 서버 |
| `kind` | `brainwashed`(세뇌·조종), `cult`(광신도 집단), `rebel`(반란군·이탈 함대). | 서버 |
| `name`, `nameEn` | 표시 이름. 원작 세력·집단 이름과 똑같이 짓지 않는다. | 서버 |
| `color` | 화면 색. 같은 시나리오의 세력 색과 겹치지 않게. 게임 안 플레이어 색은 서버가 플레이어 색과 겹치지 않게 고른다. | 서버 |
| `emblem` | 문장 한 줄. 브리핑 묘사용. | 서버 |
| `summary`, `summaryEn` | 설정 1~2문장: 누구에게서 왜 갈라졌나. | 서버 |
| `motive` | 이번 전쟁에서 무엇을 노리나(한 문장). 미션 개요·브리핑용. | 서버 |
| `alliesWith` | 2:1 연합에서 손잡을 수 있는 타 종족 지도 세력 id 목록. 비면 연합에 나오지 않는다(동족 1:1·1:1:1에만). | 서버 |
| `allianceNote` | 왜 손잡는지 한 문장(조종이면 "동맹이 아니라 조종"이라고). | 서버 |
| `earliestPhase` | 처음 나올 수 있는 구간 `early` / `mid` / `late`. 지금은 모두 `mid`. | 서버 |
| `leader` | 브리핑에 나오는 지도자. `briefingCast.factionMembers`의 항목과 같은 형식(`id`, `name`, `title`, `isLeader`, `portraitUnitId`, `portraitUnit`, `speechStyle`, `traits`, `speechRegister`). 금지 초상화는 쓰지 않는다. | 서버 |

```json
"traitorFactions": [
  {
    "id": "taros_rift_miners", "race": "Terran", "splitFrom": "helion_syndicate", "kind": "rebel",
    "name": "균열 광부 해방전선", "nameEn": "Rift Miners' Liberation Front", "color": "#ef4444",
    "emblem": "부러진 곡괭이 위의 붉은 별",
    "summary": "헬리온 개척단에 고용된 광부들이 … 일어난 반란군이다.", "summaryEn": "…",
    "motive": "개척단의 광구와 궤도 보급선을 끊어 …",
    "alliesWith": ["orin_conclave"], "allianceNote": "오린 수호회는 채굴을 멈추게 하려고 …",
    "earliestPhase": "mid",
    "leader": { "id": "dorvan_craig", "name": "해방전선 대장 도르반 크레이그", "title": "균열 광부 해방전선 대장", "isLeader": true,
                "portraitUnitId": 32, "portraitUnit": "Firebat", "speechStyle": "…", "traits": ["vengeful_survivor", "defiant_underdog"], "speechRegister": "informal" }
  }
]
```

---

## 2. `scenario.json` 템플릿

`taros_iv`를 줄인 모양입니다. 목록은 항목 하나만 보이고, 긴 문장은 줄였습니다. 실제 값은 `scenarios/taros_iv/scenario.json`을 봅니다.

```json
{
  "id": "taros_iv",
  "kind": "generative",
  "author": "Jaewon Song · Co-developed with Gemini",
  "name": "타로스-IV 대륙 전선",
  "subtitle": "",
  "badge": "",
  "status": "active",
  "order": 1,
  "arc": "단일 대륙 미니 시나리오 · 황혼 균열 대륙",
  "missionCountOptions": [5, 10, 15, 20],
  "description": "외곽 변방 행성 타로스-IV의 단일 대륙을 무대로 …",
  "playerFactionId": "kalax_brood",
  "factions": [
    {
      "id": "helion_syndicate", "name": "헬리온 개척단", "race": "Terran", "color": "#3b82f6",
      "power": 50, "status": "북서부 장악", "leader": "사령관 마르쿠스 반",
      "doctrine": "공성·방어·채굴 — …",
      "finalGoal": "칼락스 군체와 오린 수호회를 축출하고 타로스-IV 산업 패권 확립",
      "playerCharacter": {
        "id": "player_hardin", "name": "레오 하딘", "title": "사령관",
        "identity": "닉 헬리온 3세가 광맥 지대를 지키라고 고용한 광구 방위 사령관",
        "portraitUnitId": 1, "portraitUnit": "Ghost",
        "addressForms": ["사령관"],
        "addressNote": "존댓말을 쓰는 인물은 직책 뒤에 \"님\"을 붙인다(예: 정신체님). … 이름이나 성으로는 부르지 않는다."
      },
      "fieldHero": { "name": "선임 중사 브래독 헤일", "title": "헬리온 광구 방위대 돌격대장" }
    }
  ],
  "territoryMap": { "north_basin": "helion_syndicate" },
  "startLayout": { "vary": true, "note": "세 세력이 거의 동시에 상륙했다. 기본값(원래 거점 수 ±1, 이어진 땅)을 쓴다." },
  "heroes": [
    { "id": "krakk", "name": "추적자 크라크", "title": "선봉 돌격대장 (Hunter Killer)", "race": "Zerg",
      "status": "Alive", "level": 1, "xp": 0, "nextXp": 120, "hp": 160, "armor": 1, "damage": 20, "avatar": "H" }
  ],
  "briefingMedium": "video",
  "vocabulary": {
    "note": "브리핑 대사에 쓰는 세계관 어휘. …",
    "use": ["광구", "채굴권", "정제소", "…"],
    "avoid": ["목을 베다", "군막", "장수", "…"]
  },
  "briefingCast": {
    "note": "…",
    "adjutants": { "Terran": { "id": "…", "factionId": "helion_syndicate", "relation": "superior", "…": "⑪절" } },
    "factionMembers": { "helion_syndicate": [ { "id": "nick_helion_3", "name": "닉 헬리온 3세", "…": "⑪절" } ] }
  },
  "bonuses": ["승리 시에만 다음 미션 진행 (패배 시 재도전)", "…"],
  "routes": [["kalax_core", "kalax_core_b"]],
  "nodes": [
    {
      "id": "north_basin", "regionId": "north_basin", "name": "북부 황혼 분지",
      "lon": 24.9, "lat": 45.8, "owner": "helion_syndicate", "flashpoint": true,
      "tileset": "Twilight", "mission": "강하 평원", "strength": "보통",
      "brief": "평탄한 고원과 안정적인 대기층을 지닌 북서부 대표 강하 평원입니다. …",
      "isIsland": false, "strategicTags": ["choke"]
    }
  ],
  "mapBackdrop": { "type": "geojson", "geoKey": "taros", "bounds": { "minLon": 2, "maxLon": 96, "minLat": 2, "maxLat": 58 } },
  "history": [],
  "raceStorylines": {
    "Terran": {
      "goalShort": "혼합 광맥 독점 및 타로스-IV 대륙 장악",
      "endingTitle": "{planet} {continent} 정복 완료",
      "endingDesc": "헬리온 개척단이 {planet}의 {continent} 전역을 완전히 장악하며 대륙 전쟁을 종결지었습니다.",
      "endingTitleEn": "{planet} ({continent}) Conquered!",
      "endingDescEn": "The Helion Syndicate has secured total dominance over the {continent} on {planet}."
    }
  },
  "diplomacyDefaults": [
    { "factionA": "helion_syndicate", "factionB": "orin_conclave", "trust": -15, "status": "Tense", "note": "케이다린 광맥 채굴권과 봉인 정책을 두고 대립" }
  ],
  "sectorName": "변방 항성계",
  "sectorNameEn": "Frontier System",
  "planetName": "타로스-IV",
  "planetNameEn": "Taros-IV",
  "continents": ["황혼 균열 대륙"],
  "continentsEn": ["Twilight Rift Continent"]
}
```

다른 시나리오에만 있는 필드:
- 발카리온: `previewImage`, `sectorPlanets`, `raceStorylines`의 `missionDirective`, 대륙별 지도(`scenarios/valkarion_sector/continents/`).
- 삼국지: `originalWork`, 세력의 `playable`·`minor`·`eras`, `historicalEvents`, `historicalBattles`, `timeline`, `timelineInfinite`, `timelineNote`, `enemyAlliances`, 회의 인물의 `activeYears`.
- 지구 침공: `historicalEvents`의 `arrivals`, `initialLayoutsByRace`, `startLayout.byRace`, `compactFootholdFactions`, `finalBossFactionId`, 세력의 `noDiplomacy`, `raceStorylines`의 `missionDirective`·`vsTerranDirective`·`vsZergDirective`.
