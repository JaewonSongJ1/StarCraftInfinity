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
    B --> C["🗺️ 세계관 판도 갱신<br/>(campaign_state.json)"]
    C --> D["⚔️ 영웅 성장 & 스펙<br/>(UNIx / MissionSpec)"]
    D --> E["🛠️ 새 미션 빌드<br/>(output/*.scx)"]
    E --> F["🎙️ 브리핑 음성 합성<br/>(edge-tts / WAV)"]
    F --> G["🌐 전략 지휘실 반영<br/>(localhost:5050)"]
    G --> A
```

---

## 수록 시나리오

각 시나리오는 고유한 세계관 지도와 세력 구도를 바탕으로, 선택한 종족과 전투 결과에 따라 매번 다른 캠페인 전개가 펼쳐집니다.

| 시나리오 | ID | 소개 | 상세 설정 |
| :--- | :---: | :--- | :---: |
| **타로스-IV 전선** | `taros_iv` | 스타크래프트 오리지널 설정에 기반하여, 코프룰루 구역 행성 중 하나인 타로스-IV 전선에서 테란·저그·프로토스 3종족 간의 치열한 전쟁을 다룹니다. | [SCENARIO.md](scenarios/taros_iv/SCENARIO.md) |
| **삼국지: 중원쟁패** | `three_kingdoms` | 역사 소설 삼국지에 기반한 스타크래프트 미션 시나리오입니다. 황건적의 난부터 천하통일까지, 군웅할거와 주요 역사 사건 속에서 조조(테란)·유비(저그)·손견(프로토스)의 중원 쟁패를 펼칩니다. | [SCENARIO.md](scenarios/three_kingdoms/SCENARIO.md) |
| **지구 침공** | `earth_invasion` | 저그가 지구를 침공하여 정복하려 하고, 이를 저지하려는 테란과 프로토스의 연합 및 갈등에 대하여 다룹니다. 세계 지도를 무대로 인류 구원 또는 지구 정복의 대장정을 경험할 수 있습니다. | [SCENARIO.md](scenarios/earth_invasion/SCENARIO.md) |

---

## 빠른 시작

### 1. 전략 지휘실 실행

```text
StarCraftInfinity.exe 더블클릭
```

1. 브라우저에서 `http://localhost:5050/` 전략 지휘실이 자동으로 열립니다.
2. 시나리오와 시작 종족, 캠페인 길이(`5` / `10` / `15` / `20` / `무한`)를 선택해 캠페인을 시작합니다.
3. 스타크래프트 리마스터(`싱글 플레이 → 브루드 워 → 사용자 지정 플레이`)에서 생성된 `.scx` 미션을 플레이합니다.
4. 미션에서 승리한 뒤 전략 지휘실의 **`전장 상황 업데이트`** 버튼을 누르면 `LastReplay.rep`을 분석해 지도와 영웅 상태를 갱신하고, 다음 공격 거점을 선택해 **`다음 미션 생성`** 으로 새 미션을 바로 생성할 수 있습니다.

### 2. 브리핑 음성 생성 환경 (선택 사항)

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
│  ├─ ScxTool/                    # .NET 8 핵심 엔진 (MPQ/CHK, 리플레이 분석, 로컬 API 서버)
│  │  ├─ MpqArchive.cs            # 순수 C# MPQ v1 리더/라이터 + PKWARE Explode
│  │  ├─ ChkDocument.cs           # scenario.chk 파서/직렬화, STRx(UTF-8), UNIx, TRIG/MBRF
│  │  ├─ ReplayAnalyzer.cs        # SCR(seRS/zlib) 리플레이 자동 분석
│  │  ├─ DynamicMissionBuilder.cs # 무한 미션 자동 생성기 (확장형 AI, Kills, 영웅 성장)
│  │  ├─ MissionSpecBuilder.cs    # MissionSpec JSON -> .scx 통합 빌더
│  │  ├─ CampaignServer.cs        # http://localhost:5050 로컬 API 및 정적 파일 서버
│  │  └─ Ep*.cs                   # 에피소드별 수제/테스트 미션 빌더
│  ├─ Launcher/                   # StarCraftInfinity.exe 원클릭 런처
│  └─ voice/                      # edge-tts + 포터블 ffmpeg 종족별 음성 DSP 파이프라인
│     ├─ generate_voice.py
│     └─ requirements.txt
├─ campaign/
│  ├─ campaign_state.json         # 현재 행성 판도, 세력력, 영웅 생사·레벨·XP, 히스토리
│  ├─ generated_specs/            # 동적 생성된 MissionSpec JSON 보관
│  └─ replays/                    # 자동 분석된 .rep 및 .analysis.json 보관
├─ client/                        # 전략 지휘실 클라이언트 (지도 / 영웅 / 시나리오 설정)
│  ├─ assets/                     # 아이콘, 종족 이미지, 메뉴 BGM (menu_bgm.mp3)
│  └─ data/                       # scenarios.js, maps.js (GeoJSON)
├─ docs/
│  ├─ assets/banner.jpg           # README 와이드 배너
│  ├─ ARCHITECTURE.md             # 엔진-콘텐츠 분리 아키텍처 & 로드맵
│  ├─ BRIEFING_GUIDE.md           # 브리핑·초상화·음성 합성·오리지널 캐릭터 규율
│  └─ MISSION_TYPES.md            # 미션 유형 정의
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

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — 엔진과 콘텐츠 분리 구조 및 로드맵
- [docs/SCENARIO_GUIDE.md](docs/SCENARIO_GUIDE.md) — 시나리오 작성 규약 & `scenario.json` 표준 템플릿
- [docs/BRIEFING_GUIDE.md](docs/BRIEFING_GUIDE.md) — 미션 브리핑 · 초상화 선택 · 종족별 음성 합성 규율
- [docs/MISSION_TYPES.md](docs/MISSION_TYPES.md) — 미션 유형 및 난이도 레벨링 규칙
