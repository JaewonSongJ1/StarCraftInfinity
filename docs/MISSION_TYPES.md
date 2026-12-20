# MissionSpec 미션 아키타입 카탈로그 (MISSION TYPES)

`MissionSpec.json` 통합 빌더(`MissionSpecBuilder.cs`)가 지원하는 **순수 네이티브 `.scx` 기반 미션 유형** 정의입니다.
*(모든 유형은 EUD 메모리 개조 없이 스타크래프트: 리마스터 세이브/로드와 100% 호환됩니다.)*

---

## 1. 기본 5대 미션 유형 (핵심)

### ① `annihilation` — 기본 섬멸전
* **개요**: 자원을 채취하고 병력을 생산해 적 전체 또는 특정 세력의 모든 건물을 파괴.
* **승리 조건**: `CommandAtMost(TargetEnemy, Buildings, 0)`
* **패배 조건**: `CommandAtMost(P1, Buildings, 0)`
* **핵심 연출**: 확장형 AI(`TMCx`/`PMCx`/`ZMCx`) 1~2기지 가동, `Kills` 마일스톤(50/120킬) 자원 보너스.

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

---

## 2. 스타1 / 브루드워 / 스타2 참고 추가 미션 유형

### ⑥ `escort` — 호위 / 철수 작전 *(SC1 "Norad II" / SC2 "Safe Haven")*
* **개요**: 핵심 인물이나 수송선/특수 유닛을 출발지에서 탈출 지점(`Extraction`)까지 안전하게 호송.
* **승리 조건**: `Bring(P1, EscortUnit, ExtractionLoc, AtLeast, 1)`
* **패배 조건**: `CommandAtMost(P1, EscortUnit, 0)` *(핵심 호위 대상이므로 전사 시 패배)*

### ⑦ `capture_hold` — 거점 점령 및 사수 *(SC2 "Lock & Load" / SC1 유적 점령)*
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

### ⑩ `boss_citadel` — 거대 요새 / 보스 공략전 *(SC1/SC2 챕터 피날레)*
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
  "objectives": ["[주 목표]", "- 11시 테란 또는 1시 프로토스 파괴", "[보조 목표]", "- 5시 선발대 회수"],
  "players": [],
  "heroes": [],
  "briefing": {
    "openingPattern": "player_first",
    "steps": []
  },
  "typeConfig": {}
}
```
