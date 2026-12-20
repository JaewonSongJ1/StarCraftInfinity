<div align="center">

<img src="docs/assets/banner.jpg" alt="StarCraft Infinity Banner" width="100%" />

# StarCraft Infinity

**AI 던전 마스터 기반 스타크래프트 리마스터 무한 동적 캠페인 엔진**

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
  <a href="#타로스-iv-전선">세력 소개</a> •
  <a href="#빠른-시작">빠른 시작</a> •
  <a href="#프로젝트-구조">프로젝트 구조</a> •
  <a href="#핵심-설계-원칙">설계 원칙</a>
</p>

</div>

---

**StarCraft Infinity**는 고정된 유즈맵을 배포하는 대신, **리플레이(`.rep`) 분석부터 세계관 판도 갱신, 영웅 성장(`UNIx`), 새 미션 `.scx` 빌드, 브리핑 음성(`.wav`) 생성, 전략 지휘실 클라이언트 반영**까지 전 과정을 코드로 자동화하는 확장형 캠페인 엔진입니다.

> 순수 네이티브 `.scx` 포맷(EUD 미사용)을 유지하므로 스타크래프트 리마스터의 싱글 세이브/로드와 배포 호환성이 100% 보장됩니다.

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

## 타로스-IV 전선

황혼빛 대기와 불안정한 베스핀-케이다린 광맥으로 뒤덮인 변경 행성에서 세 오리지널 세력이 지배권을 놓고 격돌합니다.

<table>
  <tr>
    <td align="center" width="33%">
      <img src="client/assets/races/terran.png" alt="Terran" width="64" /><br />
      <strong>헬리온 개척단</strong><br />
      <sub>테란 · Terran</sub><br /><br />
      <sub>지휘관: 사령관 마르쿠스 반</sub>
    </td>
    <td align="center" width="33%">
      <img src="client/assets/races/zerg.png" alt="Zerg" width="64" /><br />
      <strong>칼락스 군체</strong><br />
      <sub>저그 · Zerg</sub><br /><br />
      <sub>지휘관: 여왕 비라쉬 / 파쇄자 보라크</sub>
    </td>
    <td align="center" width="33%">
      <img src="client/assets/races/protoss.png" alt="Protoss" width="64" /><br />
      <strong>오린 수호회</strong><br />
      <sub>프로토스 · Protoss</sub><br /><br />
      <sub>지휘관: 집행관 세라엘</sub>
    </td>
  </tr>
</table>

### 수록 시나리오

| 시나리오 | ID | 방식 | 설명 | 상세 설정 |
| :--- | :--- | :---: | :--- | :---: |
| **타로스-IV 전선** | `taros_iv` | 생성형 (`LIVE`) | 오리지널 변경 행성 3종족 주도권 쟁탈전 | [SCENARIO.md](scenarios/taros_iv/SCENARIO.md) |
| **삼국지: 중원쟁패** | `three_kingdoms` | 생성형 | 황건적의 난~천하통일 (유비=저그 / 조조=테란 / 손견=프로토스) | [SCENARIO.md](scenarios/three_kingdoms/SCENARIO.md) |
| **지구 침공** | `earth_invasion` | 생성형 | 저그 점령·테란 반격·프로토스 구원(화합과 갈등) | [SCENARIO.md](scenarios/earth_invasion/SCENARIO.md) |

---

## 빠른 시작

### 1. 전략 지휘실 실행

```text
StarCraftInfinity.exe 더블클릭
```

1. 브라우저에서 `http://localhost:5050/` 전략 지휘실이 자동으로 열립니다.
2. 시나리오와 시작 종족, 미션 개수(`10` / `20` / `무한`)를 선택해 캠페인을 시작합니다.
3. 스타크래프트 리마스터(`싱글 플레이 → 확장팩 → 사용자 지정 게임 → 유즈맵`)에서 생성된 `.scx` 미션을 플레이합니다.
4. 완료 후 전략 지휘실 우측 상단의 **`승리 · 다음 미션`** *(또는 **`패배 기록`**)* 버튼을 누르면 `LastReplay.rep`을 자동 분석해 다음 미션 `.scx`를 생성·배포합니다.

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
