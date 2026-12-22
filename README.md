<div align="center">

<img src="docs/assets/banner.jpg" alt="StarCraft Infinity Banner" width="100%" />

# StarCraft Infinity

**플레이할수록 전장이 바뀌는 스타크래프트 리마스터 무한 캠페인 엔진**

<p>
  <img src="https://img.shields.io/badge/StarCraft-Brood%20War%20%2F%20Remastered-1b263b?style=for-the-badge&logo=battlenet&logoColor=00aeff" alt="StarCraft Remastered" />
  <img src="https://img.shields.io/badge/.NET-8.0-512bd4?style=for-the-badge&logo=dotnet&logoColor=white" alt=".NET 8" />
  <img src="https://img.shields.io/badge/Python-edge--tts%20%2B%20ffmpeg-3776ab?style=for-the-badge&logo=python&logoColor=ffd43b" alt="Python" />
  <img src="https://img.shields.io/badge/Map%20Format-Native%20.SCX-2b2d42?style=for-the-badge" alt="Native SCX" />
  <img src="https://img.shields.io/badge/Status-v0.1%20Active-2ea043?style=for-the-badge" alt="Status" />
</p>

<p>
  <a href="#핵심-특징">핵심 특징</a> •
  <a href="#자동화-루프">자동화 루프</a> •
  <a href="#수록-시나리오">수록 시나리오</a> •
  <a href="#빠른-시작">빠른 시작</a> •
  <a href="#프로젝트-구조">프로젝트 구조</a> •
  <a href="#핵심-설계-원칙">설계 원칙</a> •
  <a href="#로드맵">로드맵</a>
</p>

</div>

---

**StarCraft Infinity**는 매번 똑같은 유즈맵을 반복하는 대신, **내 플레이 결과에 맞춰 전장의 판도와 영웅이 함께 성장하고 새로운 미션이 실시간으로 만들어지는 스타크래프트 리마스터용 동적 캠페인 프로그램**입니다.

미션에서 승리하면 리플레이를 자동으로 분석해 전략 지휘실 지도 위 영토가 갱신되며, 다음으로 공략할 거점을 직접 선택해 나만의 전쟁을 이어갈 수 있습니다.

> 순수 네이티브 `.scx` 포맷(EUD 미사용)을 유지하므로 스타크래프트 리마스터의 싱글 세이브/로드와 맵 호환성이 100% 보장됩니다.

---

## 핵심 특징

| 영역 | 설명 |
| :--- | :--- |
| **무한 동적 캠페인** | 리플레이 전투 결과를 분석해 다음 미션의 난이도, 전선 판도, 세력력을 실시간으로 반영 |
| **순수 C# `.SCX` 엔진** | MPQ v1 아카이브, `scenario.chk`, `STRx`(UTF-8), `UNIx` 영웅 스탯 개조, `TRIG`/`MBRF` 자동 생성 |
| **리플레이 자동 분석** | 스타크래프트 리마스터(`seRS/zlib`) 리플레이에서 시간, APM, 빌드, 구역 교전 히트맵 추출 |
| **브리핑 음성 파이프라인** | `edge-tts` + 포터블 `ffmpeg` 종족별 DSP 마스터링으로 44.1kHz 브리핑 `.wav` 자동 합성 |
| **전략 지휘실 클라이언트** | GeoJSON 기반 영토 지도, 영웅/시나리오 설정, BGM/효과음 개별 토글, 한/영 전환 지원 |
| **원클릭 실행 런처** | `StarCraftInfinity.exe` 실행만으로 로컬 API 서버 구동 및 전략 지휘실 자동 오픈 |

---

## 자동화 루프

```mermaid
flowchart LR
    A["🎮 미션 플레이<br/>(StarCraft Remastered)"] --> B["📊 리플레이 분석<br/>(LastReplay.rep)"]
    B --> C["🗺️ 서버 정본 갱신<br/>(world_state / choices / chronicle)"]
    C --> D["🧠 5대 문서 AI Turn Director<br/>(공간 분석 + 선택적 지도 PNG)"]
    D --> E["🎯 분기형 작전 선택 & 컴파일<br/>(8종 네이티브 .scx 미션)"]
    E --> F["🎙️ 브리핑 음성 합성<br/>(edge-tts / WAV)"]
    F --> G["🌐 전략 지휘실 반영<br/>(localhost:5050)"]
    G --> A
```

---

## 수록 시나리오

각 시나리오는 고유한 세계관 지도와 세력 구도를 바탕으로, 선택한 종족과 전투 결과에 따라 매번 다른 캠페인 전개가 펼쳐집니다.

| 시나리오 | ID | 소개 | 상세 설정 |
| :--- | :---: | :--- | :---: |
| **타로스-IV 전선** | `taros_iv` | 알려진 은하 항로에서 약 1만 광년 떨어진 오리지널 미개척 **발카리온 성역(13개 거주 가능 행성)**의 변경 행성 타로스-IV 대륙 위에서 테란·저그·프로토스 3종족 간의 치열한 패권 전쟁을 다룹니다. | [SCENARIO.md](scenarios/taros_iv/SCENARIO.md) |
| **삼국지: 중원쟁패** | `three_kingdoms` | 역사 소설 삼국지에 기반한 스타크래프트 미션 시나리오입니다. 황건적의 난부터 천하통일까지, 군웅할거와 주요 역사 사건 속에서 조조(테란)·유비(저그)·손견(프로토스)의 중원 쟁패를 펼칩니다. | [SCENARIO.md](scenarios/three_kingdoms/SCENARIO.md) |
| **지구 침공** | `earth_invasion` | 저그가 지구를 침공하여 정복하려 하고, 이를 저지하려는 테란과 프로토스의 연합 및 갈등에 대하여 다룹니다. 세계 지도를 무대로 인류 구원 또는 지구 정복의 대장정을 경험할 수 있습니다. | [SCENARIO.md](scenarios/earth_invasion/SCENARIO.md) |

---

## 빠른 시작

### 1. 일반 사용자 실행 (배포 패키지)

GitHub Releases에서 배포 압축 파일(`StarCraftInfinity-win-x64.zip`)을 내려받아 압축을 푼 뒤 실행합니다. (.NET 별도 설치 불필요)

```text
StarCraftInfinity.exe 더블클릭
```

1. 브라우저에서 `http://localhost:5050/` 전략 지휘실이 자동으로 열립니다.
2. 시나리오와 시작 종족, 캠페인 길이(`5` / `10` / `15` / `20` / `무한`)를 선택해 캠페인을 시작합니다.
   - 기본 지형 맵은 `base_maps/`(또는 `work/base_maps/`)의 4인용 `.scx` 맵을 우선 사용하며, 폴더가 비어 있으면 StarCraft 설치 폴더의 공식 `.scx` 맵을 자동으로 탐색합니다.
3. 스타크래프트 리마스터(`싱글 플레이 → 브루드 워 → 사용자 지정 플레이`)에서 생성된 `.scx` 미션을 플레이합니다.
4. 미션에서 승리한 뒤 전략 지휘실의 **`전장 상황 업데이트`** 버튼을 누르면 `LastReplay.rep`을 분석해 지도와 영웅 상태를 갱신하고, 다음 공격 거점을 선택해 **`다음 미션 생성`** 으로 새 미션을 바로 생성할 수 있습니다.

### 2. 개발 / 클라이언트 디버깅 (GitHub 소스 클론 시)

소스 저장소에는 빌드 산출물(`ScxTool.exe`)과 `work/`가 포함되지 않으므로 최초 1회 `.NET 8+ SDK`로 서버 엔진을 빌드해야 합니다.

```powershell
# 1) 서버 엔진 빌드 (최초 1회 — StarCraftInfinity.exe 실행 시 자동 빌드 안내도 지원)
dotnet build tools/ScxTool/ScxTool.csproj

# 2) 일반 실행
.\StarCraftInfinity.exe

# 3) 스타크래프트 / 기본 맵 없이 클라이언트 전체 흐름 디버깅
.\StarCraftInfinity.exe -debug=true
```

> `-debug=true` 모드에서는 기본 `.scx` 맵이나 StarCraft가 설치되지 않은 PC에서도 미션 생성을 시뮬레이션하고, UI의 **`해당 게임 승리`** 버튼으로 리플레이 없이 전체 캠페인 루프를 테스트할 수 있습니다.

**자동 테스트** (Node.js만 필요, 추가 패키지 없음):

```powershell
node tests/run.cjs          # 전체: 지도·점령 규칙 + 서버 API(로컬/온라인 모드)
node tests/run.cjs --unit   # 지도·점령 규칙만 (수 초)
```

> 테스트 서버는 임시 폴더에서 AI 키·Supabase 없이 실행되므로 AI 비용이 들지 않고, 실제 StarCraft Maps 폴더나 캠페인 저장 파일을 건드리지 않습니다. 커밋·배포 전에 실행해 주세요.

### 3. 배포 패키지(ZIP) 빌드

다른 사용자에게 전달할 자립형(Self-contained) 배포본을 만들려면 아래 스크립트를 실행합니다.

```powershell
.\scripts\build-release.ps1
```

완료되면 `dist/StarCraftInfinity-win-x64.zip`이 생성됩니다. (오프라인 환경에서 `.NET 8` 설치 PC용 경량 패키지를 만들려면 `-FrameworkDependent` 옵션을 사용하세요. 이 경우 대상 PC에 **ASP.NET Core Runtime 8**이 설치되어 있어야 합니다.)

### 4. AI 미션 생성기

각 시나리오의 세계관(`SCENARIO.md`)과 직전 전투 결과를 바탕으로 AI가 미션 제목·설명·인게임 브리핑 대사(한글 자막 + 영어 음성 대본)를 동적으로 생성합니다. AI는 **서버가 제공**하며, 사용자가 환경 설정에서 API 키를 입력하는 항목은 없습니다.

- **온라인(Cloud Run)**: 서버 환경 변수 `SERVER_AI_PROVIDER` / `SERVER_AI_MODEL` / `SERVER_AI_KEY`로 설정하며, 유저별·전체 일일 한도(`SERVER_AI_USER_DAILY_LIMIT` / `SERVER_AI_GLOBAL_DAILY_LIMIT`)를 넘으면 시나리오별 내장 템플릿으로 자동 전환됩니다. ([배포 가이드](docs/DEPLOY_GUIDE.md))
- **로컬 실행(`StarCraftInfinity.exe`)**: 같은 `SERVER_AI_*` 환경 변수를 지정하거나, `campaign/settings.json`(Git 제외)의 `aiProvider` / `aiModel` / `aiApiKey` / `aiBaseUrl` 값을 직접 입력합니다. 지원 제공자: Google Gemini(기본 모델 `gemini-3.5-flash-lite`), OpenAI, Anthropic Claude, Ollama(로컬 LLM).
- API 키는 브라우저로 전달되지 않으며(`/api/state` 응답에서 제외), AI가 설정되지 않았거나 오프라인이면 내장 템플릿으로 자동 폴백됩니다.

### 5. 브리핑 음성 생성 환경 (선택 사항)

음성 생성은 옵션입니다. 새 브리핑 음성을 자동 합성하려면 Python 환경에 의존성을 설치하세요.

```bash
pip install -r tools/voice/requirements.txt
```

초상화 선택 및 종족별 음성 DSP 규율은 [docs/BRIEFING_GUIDE.md](docs/BRIEFING_GUIDE.md)를 참고하세요.

---

## 프로젝트 구조

<details>
<summary><b>폴더 트리 펼치기</b></summary>

```text
StarCraftInfinity/
├─ tools/
│  ├─ ScxTool/                    # .NET 8 핵심 엔진 (MPQ/CHK, 리플레이 분석, 유기적 캠페인 디렉터 서버)
│  │  ├─ MpqArchive.cs            # 순수 C# MPQ v1 리더/라이터 + PKWARE Explode
│  │  ├─ ChkDocument.cs           # scenario.chk 파서/직렬화, STRx(UTF-8), UNIx, TRIG/MBRF
│  │  ├─ ReplayAnalyzer.cs        # SCR(seRS/zlib) 리플레이 자동 분석 및 구역 교전 히트맵
│  │  ├─ CampaignStateModels.cs   # 시나리오·세계 상태·외교·선택 원장·연대기·턴 플랜 모델
│  │  ├─ StrategicMapEngine.cs    # 서버 정본 영토 그래프·외교·선택·AI간 교전·2계층 연대기 엔진
│  │  ├─ MapTopologyAnalyzer.cs   # 수학적 공간 형세 분석기 (약소 세력 고립·섬 항전·종심·3파전)
│  │  ├─ TurnDirector.cs          # 5대 문서 기반 턴당 1회 AI 디렉터 + 가드레일 + 폴백 디렉터
│  │  ├─ MissionSpecCompiler.cs   # 8종 네이티브 .scx 미션 컴파일러 + 활성 효과 적용 + 3파전 리플레이 판정
│  │  ├─ MissionSpecBuilder.cs    # MissionSpec JSON -> 순수 네이티브 .scx 빌더
│  │  ├─ AiMissionDirector.cs     # 멀티모달(PNG 지원) Gemini/OpenAI/Claude/Ollama 연동
│  │  └─ CampaignServer.cs        # http://localhost:5050 로컬 API 및 정적 파일 서버
│  ├─ Launcher/                   # StarCraftInfinity.exe 원클릭 런처
│  └─ voice/                      # edge-tts + 포터블 ffmpeg 종족별 음성 DSP 파이프라인
│     ├─ generate_voice.py
│     └─ requirements.txt
├─ campaign/
│  ├─ scenarios/{id}/             # 시나리오별 서버 정본 상태 (world_state, player_choices, war_chronicle — Git 제외)
│  ├─ campaign_state.json         # 레거시 호환 요약 상태 (로컬 exe 전용 · Git 제외)
│  └─ settings.json               # 로컬 StarCraft 경로 및 AI 설정 (Git 제외)
├─ scenarios/{id}/
│  ├─ scenario.json               # 시나리오 정본 데이터 (세력 독트린·외교 초기값·거점 태그·역사 사건)
│  └─ SCENARIO.md                 # 시나리오 세계관 및 서사 지침
├─ client/                        # 전략 지휘실 클라이언트 (지도 / 영웅 / 전쟁 기록·외교 / 시나리오 설정)
│  ├─ assets/                     # 아이콘, 종족 이미지, 메뉴 BGM (menu_bgm.mp3)
│  └─ data/                       # scenarios.js, maps.js, han_china_map.js (GeoJSON)
├─ docs/
│  ├─ assets/banner.jpg           # README 와이드 배너
│  ├─ GLOBAL_CAMPAIGN_RULES.md    # 전 시나리오 공통 캠페인 헌법 (규율·문체·미션 유형 카탈로그)
│  ├─ BRIEFING_GUIDE.md           # 브리핑·초상화·음성 합성·오리지널 캐릭터 규율
│  └─ MISSION_TYPES.md            # 미션 유형 정의
├─ agents/                        # AI 에이전트 역할 지침 (총괄·서버·클라이언트·콘텐츠·디자인·검수)
├─ tests/                         # 자동 테스트 (node tests/run.cjs)
├─ work/                          # 베이스 공식 맵 추출본, 생성된 .wav 등 작업 디렉토리
├─ output/                        # 빌드된 .scx 미션 파일 출력 위치
└─ StarCraftInfinity.exe          # 원클릭 실행 파일
```

</details>

---

## 핵심 설계 원칙

1. **순수 네이티브 `.scx` 유지**: EUD 메모리 개조를 쓰지 않아 스타크래프트 리마스터의 싱글 세이브/로드와 배포 호환성을 유지합니다.
2. **승리 시에만 진행**: 패배 시 다음 미션으로 넘어가지 않고 해당 미션을 재도전합니다.
3. **불사·후송형 성장 영웅**: 영웅은 사망하지 않습니다. 치명적인 피해를 입으면 후방으로 후송되어 해당 미션에서는 더 이상 활약할 수 없으며, 다음 미션에서 다시 등장합니다. (종족별 기본 영웅: 테란 **마린**, 저그 **히드라리스크**, 프로토스 **드라군**)
4. **오리지널 캐릭터 우선**: 특별한 정사 미션이 아닌 한 공식 유명 인물 대신 각 세력의 오리지널 지휘관·영웅을 사용합니다.
5. **짧고 명확한 목표 창**: 좌측 하단 `목표` 창이 잘리지 않도록 4~6줄 이내의 간결한 항목으로 작성합니다.

---

## 관련 문서

- [docs/GLOBAL_CAMPAIGN_RULES.md](docs/GLOBAL_CAMPAIGN_RULES.md) — 전 시나리오 공통 캠페인 헌법 · 문체 규율 · 8종 `.scx` 미션 유형 카탈로그
- [docs/ONLINE_ARCHITECTURE_PLAN.md](docs/ONLINE_ARCHITECTURE_PLAN.md) — 온라인 기반 일원화 종합 아키텍처 · 도네이션/IP 준수 정책 · 섹션별 구현/테스트 로드맵
- [docs/GENERATIVE_MAP_MODEL_IDEA.md](docs/GENERATIVE_MAP_MODEL_IDEA.md) — 생성형 AI 기반 오리지널 StarCraft 베이스 맵 제작 모델 아이디어 (별도 프로젝트)
- [docs/SCENARIO_GUIDE.md](docs/SCENARIO_GUIDE.md) — 시나리오 작성 규약 & `scenario.json` 표준 템플릿
- [docs/BRIEFING_GUIDE.md](docs/BRIEFING_GUIDE.md) — 미션 브리핑 · 초상화 선택 · 종족별 음성 합성 규율
- [docs/MISSION_TYPES.md](docs/MISSION_TYPES.md) — 미션 유형 및 난이도 레벨링 규칙

---

## 로드맵

> 아직 작업으로 나누기 어려운 큰 계획과 장기 프로젝트만 둡니다. 총괄이 관리하며, 시작할 때가 되면 역할별 작업으로 나눠 `handoff/`로 옮깁니다.
> 지금 진행할 작업은 `handoff/`의 작업 파일로 관리합니다 ([agents/README.md](agents/README.md)). 완료 이력은 [PatchNote.md](PatchNote.md)에 있습니다.
> 온라인 일원화 상세 설계는 [docs/ONLINE_ARCHITECTURE_PLAN.md](docs/ONLINE_ARCHITECTURE_PLAN.md)를 참고합니다.

### 공개 오픈 전 준비
- [ ] **Supabase 프로젝트를 서울 리전으로 이전** — 현재 테스트 프로젝트는 `eu-west-1`. 새 프로젝트 생성, 테이블·데이터 이전, Google 로그인·Cloud Run 환경 변수 교체가 필요해 사용자 작업과 결정이 함께 필요함. 미션 파일·AI 사용량 저장(작업 T003·T004)을 마친 뒤 한 번에 옮기는 것이 효율적

### 구조 개선
- [ ] **시나리오 데이터와 규칙을 한곳으로** — 같은 시나리오 내용이 `scenarios/<id>/scenario.json`(서버)과 `client/data/scenarios.js`(화면)에 따로 있고, 점령 규칙도 화면(`territory-engine.js`)과 서버(`StrategicMapEngine.cs`)에 나뉘어 있어 한쪽만 바뀌면 지도와 실제 미션이 어긋남. 서버를 정본으로 두고 화면은 서버에서 받는 방향
- [ ] **큰 파일 나누기** — `client/app.js`(약 5천3백 줄), `tools/ScxTool/CampaignServer.cs`(약 2천6백 줄). 자동 테스트(`node tests/run.cjs`)가 생겨 안전하게 나눌 수 있음. 나눈 뒤에는 프로그래밍 역할을 더 잘게 나눌 수 있음
- [ ] **AI 호출 대기 줄이기** — 미션 생성 때 AI 응답을 4~6초 그대로 기다림. 진행 표시를 더 자세히 하거나 다음 턴 분석을 미리 해 두는 방식 검토

### 기능 로드맵 (온라인 기반 단일 아키텍처)
- [ ] **N파전(4·5파전 이상) 다세력 동시 교전 + 5~8인용 맵** — 삼국지처럼 한 도시에 4개 이상 세력이 몰리는 경우(예: 여남) `4파전`·`5파전`으로 표기하고 실제 `.scx` 미션도 다자전으로 생성. 필요 작업: 5~8인용 오리지널 베이스 맵 생성(현재 4인용 6종뿐), 미션 생성기의 다수 적 세력 시작 위치·승리 조건 지원, AI 전황 분석 규칙(`three_way_choice` → N-way) 확장. 그 전까지 지도는 실제 미션과 같은 3자전(가장 가까운 제3세력 1곳)만 표시
- [ ] **사용자 개인 LLM API 키(BYOK) 옵션** — 서버 AI 사용량이 많아질 경우 도입 검토. 서버는 일회성 `X-AI-*` 요청 헤더(저장·로그 없음)를 이미 지원하므로, 클라이언트 `getByokRequestHeaders()`와 설정 UI만 다시 연결하면 됨
- [ ] **[Section 6] 리플레이 부정 방지 · 업적(Achievements) · 글로벌 랭킹(Leaderboard)**:
  - 리플레이 SHA-256 해시 중복 제출 차단 · 맵 파일명 일치 · 치트 검증, 수집형 업적 시스템 및 시나리오별 랭킹 보드
- [ ] **[Section 7] 시나리오 팩 제작 도구(Scenario Pack Creator) & 커뮤니티 공유 허브**:
  - 세계관, 세력 특징, 세력 간 관계, 등장 영웅, 고정 이벤트 등을 작성해 `.md` + `scenario.json` 묶음 `.zip`으로 패키징하고, `.zip` 업로드만으로 커스텀 시나리오 팩을 설치·배포·플레이할 수 있는 제작/공유 파이프라인
- [ ] **[Section 8] 3D 우주 섹터 · 3D 행성 구체 · 2D 대륙 줌인 맵 & 엔딩 동영상 연출 · 프로덕션 배포**:
  - **3D 섹터 뷰 (우주 공간)**: 발카리온 섹터의 행성들이 우주 공간에 떠 있으며, 좌/우 화살표 버튼으로 행성을 중앙에 정렬 → `OO 행성으로 이동`
  - **3D 행성 구체 뷰**: 3차원 행성 구체를 회전시키며 대륙별 세력권 조망, 대륙 클릭 시 지시선과 함께 `OO 대륙으로 이동 / 닫기` 표시
  - **2D 대륙 지도 전환**: `OO 대륙으로 이동` 클릭 시 해당 대륙으로 카메라 줌인되며 2D 전략 지도로 트랜지션
  - **미션 완료 엔딩 동영상 연출**: 정해진 미션 완수 시 종족·시나리오별 엔딩 동영상 시퀀스 재생 (현재는 `arrival` 일러스트 팝업 선행 적용)
  - **프로덕션 배포**: Cloudflare Pages(프론트) + Cloud Run/Fly.io(`ScxTool` API) + Supabase(Auth/DB) 기반 실서비스 론칭

### 장기 콘텐츠 · 별도 프로젝트 (Long-Term)
- [ ] **AI 기반 시네마틱 오프닝 동영상 제작**: AI 영상·음향 생성 기술을 활용해 StarCraft Infinity의 세계관과 분위기를 압도적으로 보여주는 고퀄리티 오프닝 시네마틱 동영상 제작 및 탑재
- [ ] **[별도 프로젝트] 생성형 AI 기반 StarCraft 오리지널 베이스 맵 제작 모델 (Procedural / Generative Map Studio)**:
  - 다수의 기존 `.scx` 맵 지형·고도·자원·대칭 구조 데이터를 학습해, 저작권 문제없는 고품질 오리지널 StarCraft 베이스 맵(`.scx`)을 생성하는 독립 머신러닝/생성형 프로젝트 ([상세 아이디어 문서](docs/GENERATIVE_MAP_MODEL_IDEA.md))
  - StarCraft Infinity 본체와 분리해 별도 프로젝트로 모델 가중치를 학습·운영하며, 조건부 온디맨드 생성 또는 사전 대량 생성 풀(`base_maps/original/`) 탑재 방식으로 활용
