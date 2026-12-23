# MissionSpec 미션 아키타입 카탈로그 (MISSION TYPES)

`MissionSpec.json` 통합 빌더(`MissionSpecBuilder.cs`)가 지원하는 **순수 네이티브 `.scx` 기반 미션 유형** 정의입니다.
*(모든 유형은 EUD 메모리 개조 없이 스타크래프트: 리마스터 세이브/로드와 100% 호환됩니다.)*

**지금 생성기가 만드는 미션은 8종입니다** (`TurnDirector.ValidMissionTypes`): `annihilation`, `ally_rescue_defense`, `timed_raid`, `survival`, `resource_quota`, `assassination`, `three_way_choice`, `commando`. 아래 2절의 `escort`, `capture_hold`, `boss_citadel`은 **아직 만들지 않습니다(미구현)**. 미션을 만든 뒤에는 `HidePositions`가 제목·설명·목표·자막에서 시계 방향과 "…쪽/…방향" 같은 위치 표현을 지웁니다(T027, T067).

---

## 1. 기본 5대 미션 유형 (핵심)

### ① `annihilation` — 기본 섬멸전
* **개요**: 자원을 채취하고 병력을 생산해 적 전체 또는 특정 세력의 모든 건물을 파괴.
* **승리 조건**: `CommandAtMost(TargetEnemy, Buildings, 0)`
* **패배 조건**: `CommandAtMost(P1, Buildings, 0)`
* **핵심 연출**: 확장형 AI(`TMCx`/`PMCx`/`ZMCx`). 적 기지와 병력은 규칙표 Tier 1~4를 따릅니다(T052, `scenarios/mission_difficulty_profiles.json`). *(아군 전체 킬수 기반 자원 보너스/알림은 사용하지 않음 — 추후 난이도 밸런싱에 맞춰 영웅 개인 킬/활약 중심으로 레벨링 조율 예정, 현재는 수월한 기본 레벨링 적용)*

### ② `resource_quota` — 자원 / 군량 확보전
* **개요**: 스타1 오리지널 스타일의 경제·방어 미션. 목표 미네랄/가스를 모을 때까지 적 공세를 버티며 멀티를 확장.
* **승리 조건**: `Accumulate(P1, AtLeast, Ore, 10000)` 및/또는 `Gas >= 5000`
* **패배 조건**: `CommandAtMost(P1, Buildings, 0)`
* **핵심 연출**: 시작 시 목표량 안내, 절반(50%) 달성 시 중간 대사 & 적 추가 공세 경고 트리거.

### ③ `commando` — 소수 정예 유격 / 침투전
* **개요**: 기지·일꾼·자원 없이 미리 주어진 정예 부대(+영웅)만으로 다단계 전술 목표 수행.
* **승리 조건**: 체크포인트 돌파 → 최종 목표 건물/유닛 파괴
* **패배 조건**: `CommandAtMost(P1, AnyUnit, 0)` *(일반 영웅 전사 시엔 미션 계속)*
* **핵심 연출**: 체크포인트 진입 시 `CreateUnits` 매복 증원 합류 + `MinimapPing` + 중립 구조 가능 동맹 부대.

### ④ `assassination` — 특정 영웅 암살전
* **개요**: 적 기지 깊숙이 주둔한 표적 영웅(`UNIx` 강화 가능)을 제거하면 즉시 승리.
* **승리 조건**: `CommandAtMost(Enemy, TargetHeroUnitId, 0)`
* **패배 조건**: `CommandAtMost(P1, Buildings, 0)` (또는 유격형일 경우 전멸)
* **핵심 연출**:
  * **시작 시 위치 암시**: `MinimapPing(TargetLoc)` + 짧은 시야 개방(또는 `CenterView` 연출) 후 아군 기지로 복귀.
  * **암살 직후 연출**: `PlayWav` + `DisplayText` + `Wait(3000~4000ms)` 극적 정지 연출 → `Victory`.

### ⑤ `survival` — 제한 시간 방어 / 생존전
* **개요**: 정해진 시간(예: 15분 / 20분) 동안 물밀듯이 몰려오는 적 웨이브로부터 본진을 사수.
* **승리 조건**: `CountdownTimer(AtMost, 0)`
* **패배 조건**: `CommandAtMost(P1, Buildings, 0)`
* **핵심 연출**: `SetCountdownTimer(seconds)` + 주기적 웨이브 타이머/스위치 → `CreateUnits` + `Order(Attack, P1_Base)` + 남은 시간 3분·1분 긴급 경보.

### ⑤-1 `ally_rescue_defense` — 동맹 구원 방어전
* **개요**: 적에게 포위된 동맹 기지를 정해진 시간 동안 지켜 냅니다. 지도에 동맹 세력이 있을 때만 후보가 됩니다(`MapTopologyAnalyzer`).
* **승리 조건**: `CountdownTimer(AtMost, 0)` 동안 동맹 기지가 남아 있음
* **패배 조건**: 동맹 기지 전멸 또는 아군 전멸
* **브리핑**: 섬멸 지시를 하지 않습니다. 검사기는 생존·자원·동맹 구원 미션에서 "모조리 쓸어버려라" 같은 섬멸 명령이 아군 입에서 나오면 대본을 버립니다(감정 표현은 괜찮음, T062).

---

## 2. 스타1 / 브루드워 / 스타2 참고 추가 미션 유형

### ⑥ `escort` — 호위 / 철수 작전 **(미구현)** *(SC1 "Norad II" / SC2 "Safe Haven")*
* **개요**: 핵심 인물이나 수송선/특수 유닛을 출발지에서 탈출 지점(`Extraction`)까지 안전하게 호송.
* **승리 조건**: `Bring(P1, EscortUnit, ExtractionLoc, AtLeast, 1)`
* **패배 조건**: `CommandAtMost(P1, EscortUnit, 0)` *(핵심 호위 대상이므로 전사 시 패배)*

### ⑦ `capture_hold` — 거점 점령 및 사수 **(미구현)** *(SC2 "Lock & Load" / SC1 유적 점령)*
* **개요**: 중앙 유적·중계기·광맥 등 특정 거점에 아군 유닛을 일정 시간 유지해 점령.
* **승리 조건**: 거점 내 아군 유지 상태에서 `CountdownTimer == 0`
* **기믹**: 적이 거점에 난입하면 타이머 정지/경고 메시지.

### ⑧ `timed_raid` — 제한 시간 돌파 / 파괴전 *(SC1 비밀 미션 해금 기믹)*
* **개요**: 적의 증원 함대/궤도 폭격이 도착하기 전에 핵심 시설을 파괴.
* **승리 조건**: `CountdownTimer > 0` 상태에서 핵심 건물 전멸
* **패배 조건**: `CountdownTimer == 0` 또는 아군 전멸
* **캠페인 연동**: 조기 클리어 시 **히든 보너스/다음 미션 특수 보상** 해금!

### ⑨ `three_way_choice` — 3파전 세력 선택전 *(BW 테란 5A/5B 분기)*
* **개요**: 서로 적대적인 두 세력 중 어느 쪽을 먼저 무너뜨릴지(또는 둘 다 칠지) 플레이어가 선택.
* **캠페인 연동**: 리플레이 분석 결과에 따라 다음 미션의 **동맹/적대 판도**가 달라짐.

### ⑩ `boss_citadel` — 거대 요새 / 보스 공략전 **(미구현)** *(SC1/SC2 챕터 피날레)*
* **개요**: 다중 방어선과 `UNIx`로 대폭 강화된 보스 기함/괴수(예: HP 2,000 배틀크루저, 초강화 토라스크)를 격파.
* **기믹**: 보조 거점(보급소/발전기)을 먼저 파괴하면 보스방 외곽 방어선 약화 또는 아군 증원 투하.

---

## 3. 공통 `MissionSpec.json` 필수 필드 요약

```json
{
  "missionId": "EP01_M01",
  "title": "황혼의 교두보",
  "missionType": "three_way_choice",
  "baseMap": "(4)Deja Vu SE 2.0.scx",
  "objectives": ["[주 목표]", "- 테란 또는 프로토스 기지 파괴", "[보조 목표]", "- 선발대 회수"],
  "players": [],
  "heroes": [],
  "briefing": {
    "openingPattern": "three_way",
    "script": { "scene": "…", "events": [] },
    "steps": []
  },
  "typeConfig": {}
}
```

- `briefing.openingPattern`은 회의 종류입니다(`superior_order`, `ally_proposal`, `enemy_taunt`, `intercepted`, `three_way`). `script`는 회의 대본(장면 한 줄과 사건들), `steps`는 대본으로 만든 브리핑 동작(show/speak/hide)입니다. 자세한 규칙은 [BRIEFING_GUIDE.md](BRIEFING_GUIDE.md) 1절.
- 목표에는 위치를 적지 않습니다. 플레이어가 정찰해서 찾습니다.

---

## 4. 캠페인 난이도 & 영토 확장 일반 규칙 (그래프 기반)

> 난이도 단계와 미션 종류마다 적을 얼마나, 어디에 놓을지는 [OFFICIAL_CAMPAIGN_LESSONS.md](OFFICIAL_CAMPAIGN_LESSONS.md)와 규칙표 데이터 `scenarios/mission_difficulty_profiles.json`을 따른다(T051, 공식 캠페인 분석).

특별한 지시가 없는 한 모든 시나리오는 **서버의 그래프 엔진**(`tools/ScxTool/Campaign/WarGraph.cs`, 승리 처리는 `VictoryResolver.cs`)과 연동하여 **마지막 이전 미션($M_{L-1}$)까지 최고 난이도**를 유지하고, **최종 미션($M_L$) 1판**과 **특정 세력 최후 1도시 제거전**만 `보통 (잔당 소탕)`으로 배치합니다.

| 구간 | 조건 | 난이도 (Tier) | 적 세력 / 적 기지 Tier | 영토 확장 방식 |
| :--- | :---: | :---: | :---: | :--- |
| **서막 (손풀기)** | `M1` | 입문 (1) | 1개 / 1 | 도시 1개만 확보 |
| **초반 (균형 접전)** | `p < 0.35` | 보통 (2) | 1개 / 2 | 도시 1개 = 지역 1개 (추가 확장 없음) |
| **중반 (전선 격화)** | `0.35 ≤ p < 0.65` | 어려움 (3) | 2개 / 2 | 동일 종족 BFS 인접 도시 부분 연쇄 편입 |
| **클라이맥스 (결전)** | `p ≥ 0.65` | **극한 (4)** | **2개 / 3** | 동일 종족 BFS 대규모 편입 |
| **최종 결전** | `M_{L-1}` 또는 climax 역할 | **극한 (4)** | **2개 / 3** | $M_{L-1}$에서 대부분 장악 |
| **세력 완전 소탕전** | 해당 적 세력 1도시 잔존 | 보통 (2) | 1개 / 2 | 1미션으로 해당 세력 완전 소멸 |
| **최후의 잔당 소탕** | **`M_L` (딱 1미션)** | 보통 (2) | 1개 / 2 | 마지막 남은 거점 정리 → **100% 통일** |

`p = (미션 번호 - 2) / (미션 수 - 3)`(무한 모드는 분모 14), 코드는 `MissionSpecCompiler.ComputeDifficultyProfile`입니다. 시간 제한 돌파전은 적 기지 Tier를 하나 낮추고, 아군 AI가 함께 싸우면 하나 높입니다(최대 4).
