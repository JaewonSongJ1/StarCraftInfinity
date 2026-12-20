# StarCraft Infinite Campaign

스타크래프트 1 (브루드워 / 리마스터)용 **AI 던전 마스터 기반 무한 동적 캠페인 생성 도구**입니다.

고정된 유즈맵을 배포하는 대신, **리플레이(`.rep`) 분석 → 세계관 판도 갱신 → 영웅 성장(`UNIx`) → 새 미션 `.scx` 빌드 → 브리핑 음성(`.wav`) 생성 → 웹 전략 지도 반영**까지 전 과정을 코드로 자동화합니다.

---

## 프로젝트 구조

```text
StarCraft/
├─ tools/
│  ├─ ScxTool/                 # .NET 8 핵심 엔진 (MPQ/CHK 읽기·쓰기, 리플레이 분석, 로컬 HTTP 서버)
│  │  ├─ MpqArchive.cs         # 순수 C# MPQ v1 리더/라이터 + PKWARE Explode
│  │  ├─ ChkDocument.cs        # scenario.chk 파서/직렬화, STRx(UTF-8), UNIx 영웅 스탯 개조, TRIG/MBRF
│  │  ├─ ReplayAnalyzer.cs     # SCR(seRS/zlib) 리플레이 자동 분석 (시간/APM/빌드/구역 교전 히트맵)
│  │  ├─ DynamicMissionBuilder.cs # 무한 미션 자동 생성기 (확장형 AI, Kills 마일스톤, 영웅 성장)
│  │  ├─ CampaignServer.cs     # http://localhost:5050 로컬 API 서버 (원클릭 자동화)
│  │  └─ Ep*.cs                # 에피소드별 수제/테스트 미션 빌더
│  └─ voice/                   # edge-tts + 포터블 ffmpeg 종족별 음성 DSP 파이프라인
│     ├─ generate_voice.py
│     └─ requirements.txt
├─ campaign/
│  ├─ campaign_state.json      # 현재 행성 판도, 세력력, 영웅 생사·레벨·XP, 히스토리
│  ├─ replays/                 # 자동 분석된 .rep 및 .analysis.json 보관
│  └─ README.md
├─ client/                     # 미니멀 탭 기반 전략 지휘실 클라이언트 (지도/영웅/시나리오 설정)
├─ docs/
│  └─ BRIEFING_GUIDE.md        # 미션 브리핑 · 초상화 선택 · 종족별 음성 합성/마스터링 규율
├─ work/                       # 베이스 공식 맵 추출본, 생성된 .wav 등 작업 디렉토리
├─ output/                     # 빌드된 .scx 미션 파일 출력 위치
└─ start_campaign_client.bat   # 원클릭 실행 (로컬 서버 + 브라우저 자동 오픈)
```

---

## 빠른 시작

### 1. 웹 전략 지휘실 실행 (원클릭 자동화)
```text
start_campaign_client.bat 더블클릭
```
- 브라우저에서 `http://localhost:5050/`이 열립니다.
- 시나리오 전환: `타로스-IV 전선` (실시간 연동) / `삼국지: 중원쟁패` (기획 초안) / `한반도 방어선` (기획 초안)
- 미션을 스타크래프트 리마스터(`싱글 플레이 → 확장팩 → 사용자 지정 게임 → 유즈맵`)에서 완료한 뒤, 웹 우측 상단의 **`승리 · 다음 미션`** *(또는 **`패배 기록`**)* 버튼만 누르면 `LastReplay.rep`을 자동 분석해 다음 미션 `.scx`를 생성·배포합니다.

### 2. 음성 생성 환경 (선택 사항)
음성 생성은 옵션입니다. 새 브리핑 음성을 생성하려면 Python 환경에 아래만 설치하세요:
```bash
pip install -r tools/voice/requirements.txt
```
자세한 초상화·음성 규율은 [docs/BRIEFING_GUIDE.md](docs/BRIEFING_GUIDE.md)를 참고하세요.

---

## 핵심 설계 원칙
1. **순수 네이티브 `.scx` 유지**: EUD 메모리 개조를 쓰지 않아 스타크래프트 리마스터의 싱글 세이브/로드와 배포 호환성이 100% 유지됩니다.
2. **승리 시에만 진행**: 패배 시 다음 미션으로 넘어가지 않고 해당 미션을 재도전합니다.
3. **성장형 보너스 영웅**: 일반/야전 영웅은 전사해도 미션이 즉시 실패하지 않으며, **전선 교전(리플레이 검증) + 생존** 시 다음 미션에서 `UNIx` 스탯(HP/방어/공격력/이름)이 누적 강화됩니다.
4. **짧고 명확한 목표 창**: 좌측 하단 `목표` 창이 잘리지 않도록 4~6줄 이내의 간결한 항목으로 작성합니다.
