# 시나리오 작성 규약 (SCENARIO GUIDE)

**StarCraft Infinity**에서 새로운 시나리오를 추가하거나, 기존 시나리오를 바탕으로 미션을 연속 생성할 때 따르는 공식 작성 규약입니다.

핵심 원칙은 **서사 가이드(`SCENARIO.md`)**와 **엔진·생성기용 정형 데이터(`scenario.json`)**의 **2층 분리**입니다.

```text
scenarios/<scenario_id>/
├─ SCENARIO.md      # 세계관 배경, 분위기, 챕터 전개, 인물 성격, 금기 사항 (서사 가이드)
├─ scenario.json    # 세력·인물·시대/챕터·지역·관계 규칙 (생성기가 읽는 정형 데이터)
└─ map.geojson      # 영토/지역 경계 데이터 (오프라인 로컬 포함)
```

---

## 1. 필수 규약 8대 항목

### ① 메타 & 톤 (`meta`, `tone`, `constraints`)
- **`id`**: 영문 소문자 스네이크 케이스 (예: `taros_iv`, `three_kingdoms`, `earth_invasion`)
- **`author`**: `SCENARIO.md` 문서 상단에 저작자를 **반드시** 표시합니다. *(실제 게임 클라이언트 화면 UI에 표시할 필요는 없음)* (예: `Jaewon Song · Co-developed with Gemini`)
- **`originalWork`** *(선택)*: 원작이 있는 시나리오의 경우 `SCENARIO.md`에 원작명·원저작자를 함께 병기합니다. (예: `나관중 《삼국지연의》 / 진수 《삼국지》`)
- **`kind`**:
  - `generative` — 플레이어 선택·리플레이 결과에 따라 다음 `.scx` 미션을 동적 생성
  - `fixed` — 제작자가 준비한 미션 목록을 순서대로 진행
- **`tone`**: 브리핑 문체와 대사 분위기 (예: 건조한 군사 SF, 사극 군웅할거, 절망적 생존전)
- **`constraints`**:
  - 공식 스타크래프트 정사 유명 인물(레이너, 케리건, 제라툴, 피닉스, 태사다르, 알다리스 등) **이름 및 초상화 금지** *(정사 기반 특수 시나리오만 예외)*
  - 목표 창 최대 **6줄 이내** ([BRIEFING_GUIDE.md](BRIEFING_GUIDE.md))
  - 아군 총 킬수 기반 자원 보너스/알림 미사용

### ② 세력 정의 & 교리 (`factions`)
- 각 세력은 `Terran` / `Zerg` / `Protoss` 중 하나에 대응합니다.
- **교리(`doctrine`)**: AI 성향, 병력 구성, 브리핑 전술 어조를 결정합니다. (예: 확장·물량 / 공성·방어 / 정예·기습)
- **관계 상태(`relations`)**:
  - `allied` — 동맹 / 공동 작전
  - `tense` — **임시 동맹 또는 잠재적 갈등** (협력과 충돌이 교차하는 시나리오용)
  - `rival` — 주도권 경쟁 / 교전 가능
  - `hostile` — 상시 적대

### ③ 인물 로스터 (`roster`)
미션마다 이름을 즉석에서 생성하면 서사가 붕괴하므로, 미리 정의된 인물 풀에서 **세력 + 등장 구간(`era`) + 생존 상태**로 추출합니다.

| 필드 | 설명 |
| :--- | :--- |
| `id` | 고유 식별자 |
| `name` | 표시 이름 (예: `사령관 마르쿠스 반`, `관우`, `강유진`) |
| `factionId` | 소속 세력 ID |
| `role` | `ruler`(군주) / `commander`(지휘관) / `hero`(야전 영웅) / `strategist`(책사) / `boss`(적 보스) |
| `era` | 등장 진행률 구간 `[min, max]` (`0.0 ~ 1.0`, 또는 연도) |
| `status` | `alive` / `kia` / `captured` / `unjoined` |
| `unitId` | 인게임 유닛 ID (영웅 성장 `UNIx` 대상) |
| `portraitUnitId` | 브리핑 초상화 **일반 유닛 ID** (유명 정사 인물 초상화 금지) |
| `voicePreset` | `tools/voice/generate_voice.py` 프리셋 (`terran_adjutant`, `terran_radio`, `zerg_queen`, `zerg_brute`, `zerg_hunter`, `protoss_hero`) |
| `toneTag` | 말투 키워드 (예: `냉철함`, `호탕함`, `권위적`, `절박함`) |

### ④ 지역·거점 사전 (`regions`)
- 지도(`map.geojson`)의 각 노드와 실제 미션 목표·브리핑 대사를 1:1로 일치시킵니다.
- `id`, 표시명, 전략적 역할(`capital` / `chokepoint` / `resource` / `fortress` / `outpost`), 연결 경로(`routes`), 어울리는 미션 유형(`preferredMissionTypes`)을 포함합니다.

### ⑤ 시대 / 챕터 타임라인 (`arcs`)
사용자가 선택한 미션 수(`10` / `20` / `무한`)와 무관하게 진행률 `p (0.0 → 1.0)`에 따라 기승전결을 유지합니다.
- 각 챕터(`arc`)는 `progressRange`, `title`, `summary`, `featuredFactions`, `recommendedMissionTypes`, `unlockRosterTags`를 정의합니다.
- 난이도 커브는 [MISSION_TYPES.md](MISSION_TYPES.md)의 규칙을 따릅니다:
  - **M1 고정**: `입문 (손풀기)` — 적 1개 세력, Tier 1 전초기지
  - **M2 이후**: `보통` / `어려움` / `극한` **3단 균등 분배**

### ⑥ 동적 외교·상태 변수 (`variables`, `diplomacyEvents`)
- 시나리오당 1~2개의 핵심 상태 변수만 둬서 과도한 복잡도 없이 분기감을 만듭니다.
  - 예: `taros_iv` → 세력력(`power`) 기반 주도권 역전
  - 예: `three_kingdoms` → `unification`(천하통일도) & 연도(`year`)
  - 예: `earth_invasion` → `trust`(테란↔프로토스 신뢰도)
- 이벤트 조건에 따라 동맹 전환, 반란, 기습 상실, 3파전(`three_way_choice`) 미션을 발생시킵니다.

### ⑦ 미션 생성 규칙 (`missionRules`)
- 허용 미션 유형(`allowedMissionTypes`): `annihilation`, `resource_quota`, `commando`, `assassination`, `survival`, `escort`, `capture_hold`, `timed_raid`, `three_way_choice`, `boss_citadel`
- 브리핑 오프닝 패턴: `player_first`(플레이어 선등장 후 수신 연결) 또는 `council`(전원 동시 회담) — [BRIEFING_GUIDE.md](BRIEFING_GUIDE.md) 준수

### ⑧ 그래프 기반 지도 정복 알고리즘 (`client/territory-engine.js`)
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
새 시나리오를 추가하거나 미션을 생성할 때 아래를 확인합니다.
- [ ] `SCENARIO.md`와 `scenario.json`의 세력·지역·인물 ID가 일치하는가?
- [ ] 유명 정사 인물 이름 및 초상화(`20`, `16`, `75`, `77`, `79`, `87`, `151` 등)를 쓰지 않았는가?
- [ ] 모든 브리핑 등장 인물에 퇴장(`HidePortrait`) 규율이 적용되는가?
- [ ] M1 손풀기 이후 `보통 / 어려움 / 극한` 3단 난이도가 유지되는가?
- [ ] 시작 시 모든 종족의 여유 인구수가 충분히 확보되는가?

### ⑩ 시나리오 선택 화면 표시 (`missionCountOptions`, `mapBackdrop`, `previewImage`)
이 세 필드는 `scenario.json`과 `client/data/scenarios.js` 두 곳에 같은 값으로 적습니다.

| 필드 | 설명 |
|---|---|
| `missionCountOptions` | 고를 수 있는 미션 수. 숫자와 `"infinite"`(무한)를 섞어 쓴다. 예: `[5, 10, 15, 20, "infinite"]`. 값이 하나뿐이면 화면이 선택 상자 대신 그 값으로 고정해 보여 준다 (예: 발카리온 섹터 `["infinite"]`). |
| `mapBackdrop` | 전쟁 지도(캠페인 화면)의 배경 지도. `type`, `geoKey`, `bounds`(경위도 범위). |
| `previewImage` *(선택)* | 시나리오 선택 화면 미니맵 자리에 보여 줄 이미지. 경로는 `client/` 기준 (예: `assets/backgrounds/valkarion_sector_thumb.svg`). 없으면 `mapBackdrop`으로 미니맵을 그린다. 전쟁 지도에는 영향이 없다. 이미지 크기·비율·이름 규칙은 [DESIGN_GUIDE.md](DESIGN_GUIDE.md) 6절. |

한 대륙 지도로 보여 주기 어려운 시나리오(여러 행성으로 확장되는 발카리온 섹터 등)는 `previewImage`를 씁니다.

### ⑪ 브리핑 등장 인물 (`briefingCast`)
미션 브리핑은 회의입니다. SF 시나리오는 화상 회의(부관이 "○○로부터 화상 통신이 들어왔습니다"라고 알리면 회의 인물이 접속), 역사 시나리오는 인물이 직접 찾아와 대면하는 회의입니다(시나리오의 `briefingMedium`).
적 인물은 경고·조롱·협박을 하고 아군과 말싸움을 한 뒤 나가며, 구체적인 작전과 목표는 적이 나간 뒤에 말합니다.
등장 인물은 플레이어를 빼고 최대 4명(브리핑 초상화 칸 4개)입니다.
이 데이터는 서버만 읽으므로 `scenario.json`에만 넣고 `client/data/scenarios.js`에는 넣지 않습니다.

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
| `factions[].playerCharacter` | 플레이어가 그 세력을 고를 때 플레이어가 되는 인물. `{ "id", "name", "title", "identity", "portraitUnitId", "portraitUnit", "addressForms", "addressNote" }`. `title`은 부관의 `playerTitle`과 같고, `addressForms`는 브리핑 인물이 부르는 말(이름+직책, 직책, 이름). 존댓말을 쓰는 인물은 뒤에 "님"을 붙인다(`addressNote`). 이름은 새로 짓고 원작 인물과 같은 이름은 쓰지 않는다. 부관이 있는 종족의 세력(`adjutants.*.factionId`)마다 하나씩 둔다. |
| `vocabulary` | 시나리오의 세계관 어휘. `{ "use": [...], "avoid": [...] }`. 브리핑 대사가 이 세계에 맞는 말을 쓰고, 다른 장르의 말(SF에서 "목을 베다", "군막" 등)을 쓰지 않게 한다. |
| `factions[].eras` | 선택. 연도에 따라 바뀌는 세력의 시대 목록. 항목: `fromYear`(이 해부터), `name`(세력 이름), `leader`·`leaderId`(주군 이름과 회의 인물 id), `playerTitle`·`playerAddress`(플레이어 직함과 부관·아군이 부르는 말, 플레이어가 고를 수 있는 세력만), `adjutantId`(선택, 그 시대 부관의 회의 인물 id, 없으면 `adjutants`의 부관), `successionNote`(바뀐 일 한 문장, 브리핑에서 한 번 말함). 첫 항목의 이름·주군은 세력의 `name`·`leader`와 같게 둔다. 플레이어는 자기 세력의 그 시대 주군이다. |
| `timeline` | 선택. 캠페인의 현재 연도. `[{ "minProgress": 0, "year": 184 }, ...]`. 진행도는 끝낸 미션 수 ÷ 미션 수 한도(`historicalEvents`의 `minProgress`와 같은 축)이고, 점 사이는 직선으로 잇는다. `timelineInfinite`(`startYear`, `yearsPerMission`, `endYear`, `afterEnd: "hold"`)는 무한 모드의 규칙이다. 인물의 `activeYears`와 세력의 `eras`가 이 연도를 쓴다. |

종족별 부관은 시나리오마다 섞어서 정합니다. 테란은 AI·인간 부하·상관, 저그는 부하·상관 정신체(`46` Defiler 초상화)·최상위 의지(`148` Overmind 초상화), 프로토스는 부하·고위 기사.

---

## 2. `scenario.json` 표준 템플릿

```json
{
  "id": "example_scenario",
  "kind": "generative",
  "title": "예시 시나리오",
  "tone": "건조한 군사 SF",
  "constraints": {
    "forbidCanonHeroes": true,
    "forbidCanonPortraits": [16, 20, 75, 77, 79, 87],
    "maxObjectiveLines": 6
  },
  "variables": {
    "tension": { "initial": 50, "min": 0, "max": 100 }
  },
  "factions": [
    {
      "id": "faction_a",
      "name": "세력 A",
      "race": "Terran",
      "color": "#ef4444",
      "doctrine": "공성·방어",
      "relations": { "faction_b": "hostile", "faction_c": "tense" }
    }
  ],
  "roster": [
    {
      "id": "cmdr_a",
      "name": "오리지널 지휘관",
      "factionId": "faction_a",
      "role": "commander",
      "era": [0.0, 1.0],
      "unitId": 0,
      "portraitUnitId": 0,
      "voicePreset": "terran_radio",
      "toneTag": "냉철함"
    }
  ],
  "arcs": [
    {
      "id": "arc_1",
      "title": "제1장: 서막",
      "progressRange": [0.0, 0.3],
      "summary": "전선 형성 및 초기 충돌",
      "recommendedMissionTypes": ["annihilation", "survival"]
    }
  ],
  "diplomacyEvents": [],
  "missionRules": {
    "allowedMissionTypes": ["annihilation", "survival", "assassination", "three_way_choice"],
    "defaultBriefingPattern": "player_first"
  }
}
```
