# 시나리오 작성 규약 (SCENARIO GUIDE)

**StarCraft Infinity**에서 새로운 시나리오를 추가하거나, 기존 시나리오를 바탕으로 미션을 연속 생성할 때 따르는 공식 작성 규약입니다.

핵심 원칙은 **서사 가이드(`SCENARIO.md`)**와 **엔진·생성기용 정형 데이터(`scenario.json`)**의 **2층 분리**입니다.

```text
scenarios/<scenario_id>/
├─ SCENARIO.md      # 세계관 배경, 분위기, 챕터 전개, 인물 성격, 금기 사항 (서사 가이드)
├─ scenario.json    # 세력·인물·시대/챕터·지역·관계 규칙 (생성기가 읽는 정형 데이터)
├─ map.geojson      # 영토/지역 경계 데이터 (오프라인 로컬 포함)
└─ specs/           # 대표/고정 미션 또는 생성 템플릿 JSON
```

---

## 1. 필수 규약 8대 항목

### ① 메타 & 톤 (`meta`, `tone`, `constraints`)
- **`id`**: 영문 소문자 스네이크 케이스 (예: `taros_iv`, `three_kingdoms`, `earth_invasion`)
- **`author`**: `SCENARIO.md` 문서 상단에 저작자를 **반드시** 표시합니다. *(실제 게임 클라이언트 화면 UI에 표시할 필요는 없음)* (예: `Jaewon Song (jaewon.song.j1@gmail.com) · Co-developed with Gemini`)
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

### ⑧ 지도 업데이트 일반 규칙 (`Map Territory Rules`)
모든 시나리오(`taros_iv`, `three_kingdoms`, `earth_invasion` 및 향후 추가 시나리오)의 전략 지도는 아래 공통 규칙을 따릅니다 (`client/app.js` 구현):
- **용어 통일 (`도시` / `지역`)**: 지도 위의 원(`node`)은 주요 거점을 뜻하는 **`도시`**, 그 도시가 속한 폴리곤 영역은 **`지역`**으로 부릅니다.
- **거점(도시) 우선 소유 원칙**: 도시(원/`node`)가 있는 지역 폴리곤(`territoryMap`)은 **해당 도시가 실제로 함락되기 전에는 절대 색을 바꾸지 않으며**, 항상 `node.owner`와 1:1로 일치합니다.
- **빈 주변 지역 자동 귀속 (Voronoi)**: 도시가 없는 빈 지역 폴리곤은 가장 가까운 도시의 `owner`를 따라가 자연스럽게 전선이 확장됩니다.
- **시작 도시 랜덤성**: 새 캠페인 시작 시 플레이어 종족 영토와 **맞닿아 있는 적 도시 중 랜덤으로 1곳**을 첫 전장으로 선택합니다. (종족별·회차별 다양한 전개 보장)
- **점령 세력별 동적 도시 설명**: 같은 도시라도 현재 점령 중인 종족/세력에 따라 인스펙터 설명이 달라집니다.
- **타 세력 간 자체 전쟁 (~10%)**: `전장 상황 업데이트` 시 약 **10% 확률**로 플레이어가 아닌 두 적대 세력이 서로 접경 도시를 주고받습니다.
- **점선 연결 미사용**: 지도에 불필요한 점선(`routesSvg`)을 그리지 않으며, `routes`는 인접도 계산용 내부 데이터로만 사용합니다.
- **선택 가능한 다음 전장 제한**:
  - `전장 상황 업데이트` 직후(`needs_next_mission`)에만 접경 후보 **최대 4곳**(공수/상륙 특수 침투 포함)을 선택 가능하게 표시합니다.
  - 선택 가능한 도시 원 안에는 **현재 플레이 중인 종족 아이콘과 도시 이름**을 표시하고, 나머지 도시는 **작은 점(이름 숨김)**으로 표시해 지도를 깔끔하게 유지합니다.
  - 각 지역에는 **최소 1개 도시**, 주요 지역에는 **2개 도시**를 배치할 수 있으며, 지역 색상은 포함된 도시의 소유권을 따릅니다.
  - **`다음 미션 생성`** 완료 후(`ready_to_play`)에는 선택하지 않은 후보를 즉시 비활성화합니다.
- **무한 모드 전장 순환**: `무한` 모드에서는 **20미션마다 1개 지도를 정복**하고, 완료 시 다음 전장 지도를 새로 생성해 계속 전투를 이어갑니다.
- **모든 거점은 지도 내부에 위치**: 각 노드의 좌표(`lon, lat`)는 반드시 `map.geojson` 폴리곤 내부 중심부에 배치합니다.
- **영토 상실 빈도 및 용어 구분**:
  - 승리 후 기습 상실/반란 발생 확률은 **약 5%**(`3%` 타 종족 탈환 / `2%` 동족 반란, `95%` 정상 확장)로 낮게 유지합니다.
  - **동족(같은 종족)의 적대 세력**이 차지한 경우만 **`반란`**, **타 종족**이 차지한 경우 **`탈환`**으로 표기합니다.
- **유한 캠페인 완전 통일 보장 (기승전결 가중치 페이싱)**:
  - 초반(`M1`~`p<0.35`)은 팽팽한 균형으로 **도시 1개 = 지역 1개**만 확장하고, 중반(`2×`)부터 연쇄 붕괴가 시작되며, **클라이맥스 결전(`0.58 ≤ p < 0.80`, 10미션 기준 M7~M8)** 승리 시 **가장 넓은 영역(`4×`)**을 한꺼번에 장악합니다.
  - 마무리 구간(`p ≥ 0.80`, 10미션 기준 M9~M10)은 대세 확정 후 잔당 소탕 단계로 진행하며, 최종 미션 전에는 **항상 최소 1개 적 도시를 남겨** 조기 통일을 막고 최종 미션 승리 시 **지도 전체를 100% 통일**합니다.
- **지역 크기 균형 원칙**: 지도에서 한 지역의 크기가 지나치게 차이 나지 않도록, 기본적으로 국가/성을 기준으로 나누되 **미국·중국·러시아처럼 거대한 국가는 내부를 여러 권역(동부/중부/서부, 성·주 단위 등)으로 분할**합니다.
- **공수부대 / 상륙작전 특수 침투 (~5%)**: 약 **5% 확률**로 적 내부 깊숙한 도시가 특수 침투 후보로 등장합니다. 승리하더라도 항상 점령되지 않으며, 목표(암살/파괴 등) 완수로 끝나거나 드물게(약 30%) 도시를 직접 장악합니다.

### ⑨ 일관성 검증 체크리스트
새 시나리오를 추가하거나 미션을 생성할 때 아래를 확인합니다.
- [ ] `SCENARIO.md`와 `scenario.json`의 세력·지역·인물 ID가 일치하는가?
- [ ] 유명 정사 인물 이름 및 초상화(`20`, `16`, `75`, `77`, `79`, `87` 등)를 쓰지 않았는가?
- [ ] 모든 브리핑 등장 인물에 퇴장(`HidePortrait`) 규율이 적용되는가?
- [ ] M1 손풀기 이후 `보통 / 어려움 / 극한` 3단 난이도가 유지되는가?
- [ ] 시작 시 모든 종족의 여유 인구수가 충분히 확보되는가?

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
