# StarCraft Infinity — v0.1 아키텍처 & 로드맵

## 1. v0.1 배포 범위 (3개 시나리오)
1. **타로스-IV 전선 (`taros_iv`)**: 오리지널 변경 행성 3종족 동적/랜덤 시나리오
2. **삼국지: 중원쟁패 (`three_kingdoms`)**: 중국 성(省)·주요 도시 단위 상세 지도 + 세력권 색상 표시 (코에이 삼국지 전략 지도 스타일)
3. **지구 침공 (`earth_invasion`)**: 세계 지도 기반 주요 도시 + 각 종족(인류/저그/프로토스) 세력권 표시

---

## 2. 핵심 설계 원칙: 엔진(Engine)과 콘텐츠(Content) 완전 분리

지금까지처럼 미션마다 `Ep01M01.cs`, `Ep02M03.cs`를 새로 작성하는 구조에서 벗어나, **모든 시나리오가 하나의 공통 데이터 포맷(`MissionSpec.json`)**으로 작동하도록 통합합니다.

```text
StarCraftInfinity/
├─ engine/                      # [공통 엔진] 시나리오 내용을 전혀 모름
│  ├─ ScxTool/                  # .NET 8: MPQ/CHK, UNIx, STRx, WAV 임베딩, 리플레이 분석, 로컬 API
│  │  ├─ MissionSpecBuilder.cs  # MissionSpec.json -> .scx 통합 빌더 (유일한 맵 생성기)
│  │  ├─ ReplayAnalyzer.cs      # SCR(seRS/zlib) 리플레이 자동 분석
│  │  └─ CampaignServer.cs      # /api/scenarios, /api/state, /api/complete-mission
│  └─ voice/                    # Python (옵션): edge-tts + 종족 DSP + 44.1kHz 마스터링
│     ├─ generate_voice.py
│     └─ requirements.txt
│
├─ scenarios/                   # [콘텐츠 팩] 폴더 하나 = 시나리오 하나
│  ├─ taros_iv/
│  │  ├─ scenario.json          # 시나리오 메타데이터, 세력 정의, 지도/노드 연결, 기본 영웅
│  │  ├─ map.geojson            # 구역(폴리곤) 경계 데이터
│  │  ├─ state.json             # 현재 세력권, 영웅 Lv/XP/생사, 사용 맵, 전투 기록
│  │  └─ replays/
│  ├─ three_kingdoms/
│  │  ├─ scenario.json          # 주/도시 노드(장안, 낙양, 허창, 성도, 형주, 건업 등) & 세력
│  │  ├─ map.geojson            # 실제 중국 성(省) 경계 GeoJSON (Natural Earth / DataV)
│  │  ├─ state.json
│  │  └─ replays/
│  └─ earth_invasion/
│     ├─ scenario.json          # 세계 주요 도시 노드(서울, 도쿄, 베이징, 런던, 뉴욕 등) & 세력
│     ├─ map.geojson            # 실제 세계 국가/대륙 경계 GeoJSON (Natural Earth 110m)
│     ├─ state.json
│     └─ replays/
│
├─ client/                      # [프런트엔드] 시나리오 JSON & GeoJSON을 읽어 자동 렌더링
│  ├─ index.html                # 미니멀 탭 UI (지도 / 영웅 / 세력 / 기록)
│  ├─ styles.css
│  └─ app.js                    # GeoJSON 프로젝션 렌더러 + 세력권 색상 채우기 + 원클릭 API
│
├─ docs/
│  ├─ ARCHITECTURE.md           # 본 문서
│  └─ BRIEFING_GUIDE.md         # 브리핑 연출, 초상화 매핑, 종족별 음성 DSP 규율
└─ StarCraftInfinity.exe        # 원클릭 실행 (로컬 서버 + 브라우저 자동 오픈)
```

---

## 3. 지도 품질 업그레이드 전략 (대충 그린 SVG 제거!)
* **삼국지 (`three_kingdoms`)**:
  * 실제 **중국 행정구역(성/주) GeoJSON 경계**를 프로젝트에 로컬 포함 (`scenarios/three_kingdoms/map.geojson`, 오프라인 작동!)
  * 각 주(Polygon)에 **지배 세력 색상(위/촉/오)**을 채우고, 그 위에 **주요 도시 노드 + 보급로 + 다음 격전지 마커**를 렌더링합니다.
* **지구 침공 (`earth_invasion`)**:
  * 실제 **세계 지도 GeoJSON (Natural Earth 110m 경량화, 약 100KB 이하)**을 로컬 포함 (`scenarios/earth_invasion/map.geojson`)
  * 대륙/국가별 **종족 세력권 색상** + **주요 거점 도시** + **전선 펄스** 표시
* **타로스-IV (`taros_iv`)**:
  * 행성 구역별 **Voronoi / 다각형 영토 맵**을 `map.geojson` 포맷으로 통일해, 세 시나리오 모두 **동일한 지도 렌더러**를 공유합니다.

---

## 4. `MissionSpec.json` 통합 포맷 (브리핑 + 음성 + 맵)
미션 생성기(`MissionSpecBuilder.cs`)와 음성 생성기(`generate_voice.py`)가 **동일한 JSON 파일**을 읽습니다:
* `meta`: 미션 ID, 제목, 베이스 `.scx`, 목표(최대 6줄)
* `players`: P1~P4 종족, 색상, AI 스크립트(`TMCx`/`PMCx`/`ZMCx`), 초기 자원
* `heroes`: 영웅 `unitId`, `UNIx` 스탯(`hp`, `armor`, `damage`, `displayName`), 비치명적 여부
* `briefing`: `openingPattern`(`player_first` | `council`), 시퀀스(`show` / `hide` / `speak` with `slot`, `unitId`, `preset`, `enVoiceText`, `koSubtitle`)
* `triggers`: 자원 지급, `Kills` 마일스톤, 구출/증원, 승패 조건

---

## 5. 단계별 실행 로드맵
1. **Step 1 — 폴더·스키마 정리**: `scenarios/` 구조 생성, 기존 `campaign_state.json` → `scenarios/taros_iv/state.json` 이관
2. **Step 2 — 통합 빌더**: `Ep*.cs` 로직을 **`MissionSpecBuilder.cs`** 1개로 통합
3. **Step 3 — 진짜 지도 적용**: 중국 성 경계 GeoJSON & 세계 지도 GeoJSON 로컬 번들링 + 웹 지도 렌더러 교체
4. **Step 4 — 3개 시나리오 v0.1 검증**: 각 시나리오의 1번 미션 생성·실행 테스트 및 GitHub 배포 문서 정리
