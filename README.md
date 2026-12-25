<div align="center">

<img src="docs/assets/banner.jpg" alt="StarCraft Infinity Banner" width="100%" />

# StarCraft Infinity

**플레이할수록 전장이 바뀌는 스타크래프트 리마스터 무한 캠페인 엔진**

<p>
  <img src="https://img.shields.io/badge/StarCraft-Brood%20War%20%2F%20Remastered-1b263b?style=for-the-badge&logo=battlenet&logoColor=00aeff" alt="StarCraft Remastered" />
  <img src="https://img.shields.io/badge/.NET-8.0-512bd4?style=for-the-badge&logo=dotnet&logoColor=white" alt=".NET 8" />
  <img src="https://img.shields.io/badge/Python-edge--tts%20%2B%20ffmpeg-3776ab?style=for-the-badge&logo=python&logoColor=ffd43b" alt="Python" />
  <img src="https://img.shields.io/badge/Map%20Format-Native%20.SCX-2b2d42?style=for-the-badge" alt="Native SCX" />
  <img src="https://img.shields.io/badge/Version-26.0%20Local-2ea043?style=for-the-badge" alt="Status" />
</p>

<p>
  <a href="#핵심-특징">핵심 특징</a> •
  <a href="#자동화-루프">자동화 루프</a> •
  <a href="#수록-시나리오">수록 시나리오</a> •
  <a href="#빠른-시작">빠른 시작</a> •
  <a href="#프로젝트-구조">프로젝트 구조</a> •
  <a href="#핵심-설계-원칙">설계 원칙</a>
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
| **타로스-IV 대륙 전선** | `taros_iv` | 변방 행성 타로스-IV의 단일 대륙(황혼 균열 대륙)에서 칼락스 군체·헬리온 개척단·오린 수호회가 광맥을 두고 겨루는 단기 집중 정복 시나리오입니다. | [SCENARIO.md](scenarios/taros_iv/SCENARIO.md) |
| **발카리온 섹터 정복전** | `valkarion_sector` | 미개척 우주 권역 발카리온 섹터의 13개 행성과 행성당 1~8개 대륙(모두 58개)을 무대로, 한 대륙을 평정하면 다음 대륙과 다음 행성으로 이어지는 성간 정복 대장정입니다. | [SCENARIO.md](scenarios/valkarion_sector/SCENARIO.md) |
| **지구 침공 전선** (초안) | `earth_invasion` | 저그가 지구를 침공하여 정복하려 하고, 이를 저지하려는 테란과 프로토스의 연합 및 갈등에 대하여 다룹니다. 세계 지도를 무대로 인류 구원 또는 지구 정복의 대장정을 경험할 수 있습니다. | [SCENARIO.md](scenarios/earth_invasion/SCENARIO.md) |
| **2001 코카콜라 온게임넷 스타리그** | `starleague_2001` | 2001년 스타리그의 한 선수가 되어 16강부터 결승까지 여섯 경기를 대진표를 따라 치르는 1:1 대회 시나리오입니다. 실제 스타리그 역사에 기반해서 재구성되었습니다. | [규격 문서](docs/TOURNAMENT_SCENARIO.md) |
| **삼국지: 중원쟁패** (개발중) | `three_kingdoms` | 고증 보강 중이라 지금은 새로 시작할 수 없습니다. 역사 소설 삼국지에 기반한 스타크래프트 미션 시나리오입니다. 황건적의 난부터 천하통일까지, 군웅할거와 주요 역사 사건 속에서 조조(테란)·유비(저그)·손견(프로토스)의 중원 쟁패를 펼칩니다. | [SCENARIO.md](scenarios/three_kingdoms/SCENARIO.md) |

---

## 빠른 시작

### 1. 일반 사용자 실행 (배포 패키지)

GitHub Releases에서 배포 압축 파일(`StarCraftInfinity-win-x64.zip`)을 내려받아 압축을 푼 뒤 실행합니다. (.NET 별도 설치 불필요)

```text
StarCraftInfinity.exe 더블클릭
```

1. 브라우저에서 `http://localhost:5050/` 전략 지휘실이 자동으로 열립니다.
2. 시나리오와 시작 종족, 캠페인 길이(시나리오마다 고를 수 있는 길이가 다름, 무한 포함)를 선택해 캠페인을 시작합니다.
   - 지형 맵은 공식·커뮤니티 맵 풀을 먼저 쓰고, 없으면 `base_maps/original/`, 그다음 StarCraft 설치 폴더의 `.scx` 맵을 씁니다. 자원이 지나치게 많은 맵은 빼고, 초반 미션에는 작은 맵을 고릅니다.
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

각 시나리오의 세계관(`SCENARIO.md`)과 직전 전투 결과를 바탕으로 AI가 미션 제목·설명·인게임 브리핑 대사(한글 자막 + 영어 음성 대본)를 동적으로 생성합니다. AI는 서버가 제공하거나(AI 낮음, 계정마다 하루 10개), 플레이어가 자기 API 키를 넣어 씁니다(AI 높음, T107·T163).

- **온라인(Cloud Run)**: 서버 환경 변수 `SERVER_AI_PROVIDER` / `SERVER_AI_KEY`로 설정하며, 온라인은 로그인한 계정만 플레이합니다. 서버 AI는 늘 낮음(가벼운 모델)이고, 계정마다 하루(한국 시간 0시 기준) 10개(`SERVER_AI_USER_DAILY_MISSIONS`)까지 AI로 미션을 만듭니다. 서버가 하루에 쓰는 돈은 `SERVER_AI_DAILY_BUDGET_KRW`(기본 1만 원)로 묶습니다. 한도에 걸리면 그 미션은 AI 없이 만들고 이유를 알립니다. ([배포 가이드](docs/DEPLOY_GUIDE.md))
- **로컬 실행(`StarCraftInfinity.exe`)**: 같은 `SERVER_AI_*` 환경 변수를 지정하거나, `campaign/settings.json`(Git 제외)의 `aiProvider` / `aiModel` / `aiApiKey` / `aiBaseUrl` 값을 직접 입력합니다. 지원 제공자: Google Gemini, Anthropic Claude, OpenAI, DeepSeek(모델은 아래 표), Ollama(로컬 LLM, 모델은 `aiModel`).
- **AI 품질 3단계**(T163, 설정 `aiQuality`, 화면은 요청마다 `X-AI-Quality` 헤더로 보냄, 기본 `low`). 모델 이름은 `tools/ScxTool/AiQuality.cs` 한곳에 있습니다.
  | 단계 | 세계 정세(turn plan) · 지역 미리보기 | 미션 · 브리핑 (재시도 포함) · 연결 확인 |
  | --- | --- | --- |
  | 없음 `none` | AI를 부르지 않음 (내장 로직) | AI를 부르지 않음 (내장 로직) |
  | 낮음 `low` | `gemini-3.5-flash-lite`, 생각 설정 없음 | `gemini-3.5-flash-lite`, 생각 설정 없음 |
  | 높음 `high` | `gemini-3.5-flash-lite`, 생각 설정 없음 | `gemini-4-helium`, 생각 수준 `low` |
  - 높음은 본인 키가 있을 때만 됩니다(온라인에서 키 없이 높음이면 낮음). 서버 키로 나가는 호출은 늘 낮음입니다.
  - 위 표는 Gemini입니다. 제공자별 가벼운 모델(세계 정세·미리보기, 낮음의 모든 호출) / 무거운 모델(미션·연결 확인)은 아래와 같습니다(T107).
    | 제공자 | 가벼운 모델 | 무거운 모델 |
    | --- | --- | --- |
    | `gemini` | `gemini-3.5-flash-lite` (생각 없음) | `gemini-4-helium` (생각 `low`) |
    | `claude` | `claude-haiku-5-5` (생각 끔) | `claude-sonnet-5-5` (effort `low`) |
    | `openai` | `gpt-6-luna` (reasoning_effort `none`) | `gpt-6.2-sol` (reasoning_effort `low`) |
    | `deepseek` | `deepseek-flash` (thinking 끔) | `deepseek-v4-pro` (thinking, effort `low`) |
  - 이 네 제공자는 설정의 `aiModel`을 쓰지 않고 이 표를 따릅니다. Ollama만 `aiModel` 하나를 모든 호출에 씁니다.
  - `aiQuality`가 없거나 모르는 값이면 낮음으로 봅니다(예전 `aiThinkingLevel`은 읽지 않음).
- **본인 키(T107)**: 화면은 요청마다 `X-AI-Provider`(`gemini`|`claude`|`openai`|`deepseek`), `X-AI-Key`, `X-AI-Quality` 헤더로 보냅니다. 서버는 키를 저장·기록하지 않고 각 제공자의 공식 주소로만 보냅니다(주소·모델을 바꾸는 헤더는 받지 않고, Ollama는 본인 키로 받지 않음). 키가 틀리거나 크레딧이 없으면 그 미션은 기본 대본으로 만들고 응답의 `aiSource`(`builtin_byok_invalid_key` 등)와 `aiSourceReason`으로 이유를 알립니다. 본인 키(높음)는 하루 10개에 세지 않습니다.
  - 연결 확인: `POST /api/ai/check-key`(같은 헤더) → `{ok, result, provider, model, ms, message}`. result는 `ok` / `invalid_key` / `quota` / `model_missing` / `network` / `error`, 헤더가 없으면 400 `missing_key`, 1분에 5번(`SERVER_AI_KEY_CHECK_PER_MINUTE`)을 넘으면 429 `too_many`. 온라인에서는 로그인한 계정만 쓸 수 있습니다(손님은 401 `login_required`, T111).
- **보안 헤더(T111)**: 모든 응답에 `Content-Security-Policy: frame-ancestors 'none'`와 `X-Frame-Options: DENY`를 붙여 다른 사이트가 화면을 프레임에 넣지 못하게 합니다. CORS는 온라인에서는 허용하지 않고(화면은 같은 출처에서만 부름), 로컬에서는 이 PC의 페이지(`localhost`, `127.0.0.1`)만 그 출처 그대로 허용합니다.
- **다른 사이트의 요청 막기(T113)**: 상태를 바꾸는 요청(POST 등)은 Origin이 이 PC(로컬) 또는 서버 자신의 주소(온라인)가 아니거나 `Sec-Fetch-Site: cross-site`이면 403, API 본문이 `application/json`이 아니면 415입니다. 로컬 서버는 Host가 `localhost` / `127.0.0.1` / `[::1]`일 때만 응답합니다(DNS rebinding 막기). 다른 이름으로 열어야 하면 `SCX_ALLOWED_HOSTS`(쉼표 목록)에 넣습니다. 로컬은 `/api` GET도 `Sec-Fetch-Site: cross-site`이면 403입니다(T114, 다른 사이트의 그림 태그로 AI 호출이 나지 않게).
- **로그인 확인 실패(T114)**: Supabase가 토큰을 거절하면 손님으로 답하지만, Supabase에 닿지 못하면(5xx·429·연결 실패·시간 초과) `/api` 요청은 503 `auth_unavailable`입니다(`/api/auth/config` 제외). 화면은 세션과 키를 지우지 말고 다시 시도합니다. 최근(약 35분 안) 확인된 토큰은 장애 동안에도 그 계정으로 봅니다. 다만 토큰의 만료 시각(JWT exp)을 넘지 않고, exp를 읽을 수 없으면 유예하지 않습니다(T116). CSP 헤더의 `connect-src`는 이 서버와 `SUPABASE_URL` 주소 하나만 허용합니다.
- 서버 키는 브라우저로 전달되지 않으며(`/api/state` 응답에서 제외), AI가 설정되지 않았거나 오프라인이면 내장 템플릿으로 자동 폴백됩니다.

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
│  ├─ scenario.json               # 시나리오 정본 데이터 (세력·인물·브리핑 참가자·역사 사건)
│  ├─ continents/                 # (발카리온) 대륙 58개 지도
│  └─ SCENARIO.md                 # 시나리오 세계관 및 서사 지침
├─ client/                        # 전략 지휘실 클라이언트 (지도 / 영웅 / 전쟁 기록·외교 / 시나리오 설정)
│  ├─ assets/                     # 아이콘, 종족 이미지, 메뉴 BGM (menu_bgm.mp3)
│  ├─ js/                         # 화면 코드 (기능별 파일로 나누는 중, P017)
│  └─ data/                       # scenarios.js, maps.js, han_china_map.js (GeoJSON)
├─ docs/
│  ├─ assets/banner.jpg           # README 와이드 배너
│  ├─ GLOBAL_CAMPAIGN_RULES.md    # 전 시나리오 공통 캠페인 규칙 (문체·미션 유형)
│  ├─ BRIEFING_GUIDE.md           # 브리핑 화상 회의·초상화·음성 합성 규칙
│  ├─ MISSION_TYPES.md            # 미션 유형 정의
│  ├─ OFFICIAL_CAMPAIGN_LESSONS.md # 공식 캠페인 분석과 적 배치·난이도 규칙표
│  ├─ SCENARIO_GUIDE.md           # 시나리오 작성 규약
│  ├─ DESIGN_GUIDE.md             # 화면 디자인 기준
│  └─ DEPLOY_GUIDE.md 등          # 웹 반영·온라인 구조 문서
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
- [docs/OFFICIAL_CAMPAIGN_LESSONS.md](docs/OFFICIAL_CAMPAIGN_LESSONS.md) — 공식 캠페인 분석과 적 배치·난이도 규칙표
- [docs/DEPLOY_GUIDE.md](docs/DEPLOY_GUIDE.md) — 웹 반영(Cloud Run)과 환경 변수
- [docs/DESIGN_GUIDE.md](docs/DESIGN_GUIDE.md) — 화면 디자인 기준

