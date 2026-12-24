# StarCraft Infinity — 온라인 기반 일원화 종합 아키텍처 및 단계별 구현 계획

> **2026-12-23 참고**: 처음 세운 계획 문서라 지금 구현과 다른 곳이 있습니다. 실제로는 Supabase 저장소(`SupabaseCampaignStore`), Cloud Run 컨테이너 하나, `/api/missions/download?…` 경로를 쓰고, 온라인은 저장소의 공식·커뮤니티 맵 풀을 먼저 씁니다(사용자 결정 2026-12-22). 지금 구조는 `docs/DEPLOY_GUIDE.md`와 `agents/server.md`를 보세요.

> **핵심 전략**: 온라인 웹 서비스를 **단일 메인 제품(Online-First Unified)**으로 일원화합니다.  
> - **초기 운영 단계**: 유저가 API 키 발급 없이 바로 AI 캠페인을 즐길 수 있도록 **서버 측 경량 LLM(일일 턴 한도 + 월 예산 캡 적용)**을 모든 유저에게 무료 기본 제공합니다.  
> - **성장기 확장 단계**: 유저가 급증해 서버 LLM 비용이 부담되는 시점에 **개인 LLM API 키(BYOK · 브라우저 로컬 보관)** 및 무료 내장 템플릿 모드로 유연하게 전환/병행할 수 있도록 아키텍처를 미리 열어둡니다.  
> - 로컬 실행(`ScxTool` 로컬 서버)은 별도 제품으로 이원화하지 않고, **동일한 단일 코드베이스의 개발/셀프호스팅 모드**로만 유지합니다.

---

## 1. 법적 준수 · IP 보호 · 도네이션 정책 (최상위 헌법)

본 프로젝트는 개인의 비영리 팬 프로젝트이며, 온라인 공개 및 도네이션 링크 운영 시 아래 원칙을 100% 준수합니다.

1. **Blizzard 공식 정책 전면 준수 (`Custom Game Acceptable Use Policy` & `EULA`)**:
   - 유료 구독, 기능 잠금(Paywall), 유료 DLC, 인게임/서비스 내 혜택(전용 유닛·자원·배지·고성능 모델·무제한 턴·선행 접속)은 **일절 제공하지 않습니다.**
   - 후원(도네이션) 여부와 무관하게 **모든 이용자에게 100% 완전히 동일한 기능과 버전을 무료로 제공**합니다.
   - 권리자(Blizzard Entertainment)가 후원 링크 제거 또는 수정을 요청할 경우 즉시 수용합니다.
2. **Donation(후원) 페이지 필수 고지 문구**:
   - *"본 후원은 개인 개발자의 지속적인 개발 및 서버 유지를 응원하는 대가 없는 순수 자발적 후원입니다. 본 프로젝트의 후원은 Blizzard Entertainment의 Custom Game Acceptable Use Policy(커스텀 게임 이용 정책) 및 EULA를 엄격히 준수하며, 후원 여부와 무관하게 모든 이용자에게 완전히 동일한 기능이 무료로 제공됩니다. 후원자에게는 어떠한 인게임 혜택, 전용 콘텐츠 또는 선행 접속 권한도 부여되지 않습니다."*
3. **앱 하단 필수 법적 면책 고지**:
   - `"본 프로젝트는 Blizzard Entertainment와 무관한 비공식 팬 프로젝트이며, StarCraft의 상표권과 저작권은 Blizzard Entertainment에 있습니다."`
4. **에셋 및 저작권 정화**:
   - 오프닝·메뉴에 사용된 공식 `StarCraft_logo.svg`를 100% 오리지널 디자인 워드마크/로고로 교체합니다.
   - 온라인 서버가 `.scx` 빌드에 사용하는 베이스 맵은 블리자드 공식 맵을 포함하지 않습니다. 매퍼들이 공개한 대회·커뮤니티 맵 풀(Supabase Storage)을 쓰고, 받지 못하면 `base_maps/original/`의 고른 대회 맵 36개를 씁니다(2026-12-24 결정, T125).
   - 시나리오 캐릭터·지명·일러스트 역시 공식 정사 인물과 저작권 성역명을 배제한 오리지널 에셋만 유지합니다.

---

## 2. 목표 시스템 아키텍처 (Online-First Unified)

```mermaid
flowchart LR
    subgraph UserPC["유저 PC"]
        SC["StarCraft: Remastered<br/>(Documents/StarCraft/Maps)"]
        Browser["웹 브라우저<br/>(client/ · Chrome/Edge)"]
        LocalStore["Browser localStorage<br/>(BYOK API 키 · 절대 서버 비저장)"]
    end

    subgraph Edge["정적 호스팅 (월 $0)"]
        CF["Cloudflare Pages<br/>(HTTPS · client/)"]
    end

    subgraph Backend["백엔드 API (월 $5~$20)"]
        API["ScxTool Web API<br/>(.NET 8 ASP.NET Core Container)"]
        StoreIf["ICampaignStore 인터페이스"]
        LocalAdp["LocalFileCampaignStore<br/>(개발 · 셀프호스팅용)"]
        CloudAdp["PostgresCampaignStore<br/>(온라인 운영용)"]
    end

    subgraph Cloud["인증 · DB · 스토리지 (무료~$25)"]
        Auth["Supabase Auth<br/>(Google OAuth 2.0)"]
        DB["PostgreSQL<br/>(진행·연대기·업적·랭킹)"]
        R2["Cloudflare R2 / Storage<br/>(커스텀 시나리오 팩 .zip)"]
    end

    subgraph ExternalAI["LLM 연동 (초기: 서버 기본 제공 / 성장기: BYOK 확장)"]
        LLM["Gemini Flash-Lite 등<br/>(초기: 서버 키 + 일일 한도 / 추후 BYOK 전환)"]
    end

    CF --> Browser
    Browser <-->|"File System Access API<br/>(.scx 자동 저장 / .rep 자동 읽기)"| SC
    Browser <--> LocalStore
    Browser <-->|"Google JWT 로그인"| Auth
    Browser <-->|"REST API (추후 옵션 X-AI-Key 헤더)"| API
    API --> StoreIf
    StoreIf --> LocalAdp
    StoreIf --> CloudAdp
    CloudAdp <--> DB
    CloudAdp <--> R2
    API -.->|"초기: 서버 키(안전 한도) / 성장기: BYOK"| LLM
```

### 예상 월 운영 비용 (단계별 LLM 전략)
| 규모 | 프론트 (CF Pages) | Auth + DB (Supabase) | API 서버 (Cloud Run/Fly.io) | LLM API (경량 모델) | **월 합계** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **초기 (MAU ~300명 · 서버 제공)** | \$0 | \$0 (Free) | \$0 ~ \$10 | **\$5 ~ \$12** *(일일 한도 적용)* | **\$5 ~ \$22** |
| **중규모 (MAU ~1,000명 · 서버 제공)** | \$0 | \$25 (Pro) | \$10 ~ \$20 | **\$30 ~ \$40** | **\$65 ~ \$85** |
| **대규모 (성장기 · BYOK 전환 시)** | \$0 | \$25 (Pro) | \$15 ~ \$25 | **\$0** *(유저 개인 키)* | **\$40 ~ \$50** |

---

## 3. 섹션별 구현 및 독립 테스트 계획 (8 Sections)

각 섹션은 **독립적으로 구현하고 바로 실행·검증**할 수 있도록 설계했습니다. 앞 섹션이 통과해야 다음 섹션으로 넘어갑니다.

### Section 1. IP 준수 · 법적 면책 고지 · Donation 정책 페이지 구현 *(로컬 즉시 검증)*
- **구현 내용**:
  1. 앱 하단 글로벌 면책 푸터 바(오프닝·메인·시나리오 선택·소개 화면 하단) 및 `소개` 페이지 마지막 영역에 필수 법적 면책 문구 상시 노출:
     > `"본 프로젝트는 Blizzard Entertainment와 무관한 비공식 취미 팬 프로젝트이며, StarCraft의 상표권과 저작권은 Blizzard Entertainment에 있습니다."`
  2. `도네이션` 버튼 클릭 시 전용 모달/페이지 구현:
     - Blizzard의 **Custom Game Acceptable Use Policy(커스텀 게임 이용 정책)** 및 **EULA** 전면 준수 선언문
     - 완전 동등한 기능 제공(혜택 없음·선행 접속 없음·유료 기능 없음) 명시
     - 외부 커피 후원 링크(Buy Me a Coffee / Ko-fi 등 추후 URL 연결 슬롯)
  3. 오프닝·메인 빌보드의 `StarCraft_logo.svg`를 **100% 오리지널 SF 메탈릭 타이포그래피/SVG 엠블럼**으로 교체.
- **독립 테스트 기준 (Done)**:
  - 오프닝·메인·소개·시나리오 선택 화면에서 공식 블리자드 로고 파일 참조가 0건인지 확인
  - 하단 면책 문구와 도네이션 정책 안내가 한/영 모두 깨짐 없이 출력되는지 브라우저 확인

---

### Section 2. 100% 오리지널 베이스 맵 정화 & 스트리밍 `.scx` / `.rep` API
- **구현 내용**:
  1. ~~100% 자체 제작 오리지널 베이스 맵 제작~~ → 2026-12-24 바뀜: 맵 생성은 별도 프로젝트(StarCraftInfinity-MapGenerator) 몫. `base_maps/original/`에는 대회 맵 풀에서 고른 36개(타일셋 7종, 지형 층 포함)를 둠 (T125).
  2. `CampaignServer.cs` 확장:
     - 미션 생성 시 로컬 StarCraft 폴더 직접 복사 외에 **메모리/임시 버퍼에서 `.scx` 바이너리를 직접 내려주는 `GET /api/missions/{missionId}/download`** 엔드포인트 추가
     - `POST /api/complete-mission`이 로컬 `LastReplay.rep` 경로 탐색 외에 **HTTP 요청 바디(multipart 또는 base64)로 업로드된 `.rep` 바이너리**를 직접 `ReplayAnalyzer`로 분석하도록 확장
- **독립 테스트 기준 (Done)**:
  - StarCraft 미설치 모드에서도 오리지널 베이스 맵으로 `.scx`가 경고 없이 빌드되고 HTTP 다운로드되는지 확인
  - 다운로드된 `.scx`를 스타크래프트 리마스터에서 직접 로드해 브리핑·지형·유닛·승리 트리거 정상 동작 확인
  - `.rep` 파일을 HTTP 업로드로 전송했을 때 승리/패배·교전 구역·킬 수 분석이 로컬 모드와 100% 동일하게 통과하는지 확인

---

### Section 3. 브라우저 `Maps` 폴더 직접 연동 (File System Access API + 폴백)
- **구현 내용**:
  1. Chrome / Edge용 **`LocalFolderBridge` 모듈 (`client/folder-bridge.js`)** 구현:
     - 유저가 최초 1회 **`StarCraft Maps 폴더 연결`** 버튼으로 `Documents\StarCraft\Maps` 폴더를 선택 → `DirectoryHandle`을 브라우저 `IndexedDB`에 저장
     - 미션 생성 시 서버에서 받은 `.scx` 바이너리를 `Maps/StarCraftInfinity/{scenarioId}/`에 **자동 저장**
     - `전장 상황 업데이트` 클릭 시 `Maps/Replays/LastReplay.rep`을 **자동 읽어 서버로 업로드**
     - 브라우저 재시작 후 권한 만료 시 원클릭 재승인 배너 표시
  2. Firefox / Safari 등 미지원 브라우저용 **자동 폴백 UI**:
     - `.scx` 1클릭 다운로드 + 폴더 경로 안내
     - `.rep` 파일 드래그 앤 드롭 / 파일 선택 업로드 영역
- **독립 테스트 기준 (Done)**:
  - Chrome/Edge에서 `http://localhost:5050` 접속 → 테스트용 Maps 폴더 연결 → 미션 생성 시 폴더에 `.scx` 파일 자동 생성 확인
  - 테스트용 `Replays/LastReplay.rep`을 넣은 뒤 `전장 상황 업데이트` 클릭 시 수동 파일 선택 없이 자동 업로드·분석 완료 확인
  - 미지원 브라우저 폴백 UI(수동 다운로드 + 드래그앤드롭 업로드) 정상 동작 확인

---

### Section 4. 서버 저장소 추상화(`ICampaignStore`) · 멀티유저 격리 · 서버 LLM 안전 한도 + BYOK 확장 구조
- **구현 내용**:
  1. `StrategicMapEngine.cs`의 파일 읽기/쓰기를 **`ICampaignStore` 인터페이스**로 추상화:
     - `LocalFileCampaignStore`: 기존 `campaign/scenarios/{id}/` 그대로 유지 (로컬 개발·오픈소스 셀프호스팅 호환 100%)
     - `PostgresCampaignStore`: Supabase PostgreSQL 기반 멀티유저 저장소 구현체 준비
  2. 모든 상태 조회/수정 API에 `userId` 스코프 도입 (`default-local` vs 인증된 `uuid`).
  3. **2단계 LLM 운영 지원 (초기 서버 기본 제공 → 성장기 BYOK 전환)**:
     - **초기 기본 모드**: 서버 환경 변수(`SERVER_AI_PROVIDER`, `SERVER_AI_MODEL`, `SERVER_AI_KEY`)로 경량 LLM을 기본 제공하되, **유저별 일일 턴 한도(Rate Limiter) + 일일 글로벌 호출 캡**으로 비용 폭주 원천 차단 (한도 초과 시 내장 무료 템플릿 폴백 또는 개인 키 입력 안내)
     - **성장기 BYOK 확장 모드**: 유저가 개인 API 키를 입력할 경우 브라우저 `localStorage`에만 저장하고 HTTPS 일회성 헤더(`X-AI-Provider`, `X-AI-Model`, `X-AI-Key`)로 전달(서버 DB·로그 절대 미저장)
  4. `ScxTool` 서버 엔진을 경량 `HttpListener`에서 프로덕션 대응 가능한 **ASP.NET Core Minimal API (`Program.cs` `serve` 모드)** + `Dockerfile`로 승격.
     - ✅ 2026-12-22 완료: Kestrel(`WebApplication`) 호스팅으로 전환. 계기는 Cloud Run 시작 프로브와 관리형 `HttpListener`의 기동 레이스로 인한 컨테이너 크래시 ([PatchNote.md](../PatchNote.md) 참고).
- **독립 테스트 기준 (Done)**:
  - `userA` / `userB` 2개 계정이 동시에 같은 `earth_invasion` 시나리오를 진행해도 영토·영웅·연대기가 완벽히 격리되는지 자동 E2E 테스트 통과
  - 서버 기본 키 + 일일 Rate Limit 동작 확인 및 개인 BYOK 헤더 우선 적용 + 서버 로그 키 미노출 검증

---

### Section 5. Google 로그인 · 클라우드 세이브 · 플레이어 프로필 (Supabase 연동)
- **구현 내용**:
  1. **Supabase Auth (Google OAuth 2.0)** 연동:
     - 상단 우측(톱니바퀴 왼쪽)에 `Google 로그인` / 로그인 후 프로필 아바타·로그아웃 메뉴 배치
     - 백엔드 ASP.NET Core에 Supabase JWT 서명 검증 미들웨어 추가
  2. **PostgreSQL 스키마 구축** (Row-Level Security 포함):
     - `profiles` (`user_id`, `display_name`, `avatar_url`, `created_at`)
     - `campaign_states` (`user_id`, `scenario_id`, `world_state_json`, `turn_plan_json`, `status`, `updated_at`)
     - `campaign_choices` (`user_id`, `scenario_id`, `choices_json`)
     - `campaign_chronicles` (`user_id`, `scenario_id`, `chronicle_json`)
  3. **게스트 → 로그인 원활 전환**: 비로그인 상태에서도 체험 가능하며, 로그인 시 클라우드 세이브 자동 불러오기/저장.
- **독립 테스트 기준 (Done)**:
  - 실제 Google 계정으로 로그인 → 시나리오 2턴 진행 → 브라우저 캐시 삭제 또는 다른 PC/시크릿 창에서 로그인 시 전장 판도·영웅·전쟁 연대기가 100% 복원되는지 확인

---

### Section 6. 리플레이 부정 방지 · 업적(Achievements) · 글로벌 랭킹(Leaderboard)
- **구현 내용**:
  1. **리플레이 무결성 검증 (`ReplayAnalyzer.cs` 고도화)**:
     - 리플레이 파일 **SHA-256 해시**를 `replay_submissions` 테이블에 기록해 동일 리플레이 중복 제출 차단
     - 리플레이 내부 맵 이름(`MapName`)이 서버가 발급한 `currentMission.scx`와 일치하는지 검증
     - 비정상 초단기 클리어(< 60초) 및 치트 커맨드 사용 여부 필터링(랭킹 반영 제외)
  2. **업적 시스템 (`achievements` / `user_achievements`)**:
     - 시나리오 클리어, 3종족 올클리어, 영웅 무후송 Lv.15 달성, 발카리온 섹터 다행성 정복, 연승 등 15~20종 업적 + 해금 토스트 + 프로필 진열장
  3. **글로벌 랭킹 보드 (`leaderboards`)**:
     - 시나리오별 최단 턴 클리어, 무한 모드 최다 정복 대륙/행성, 누적 승리 수 랭킹 탭
- **독립 테스트 기준 (Done)**:
  - 이미 제출한 `.rep` 재업로드 시 `중복 리플레이` 에러로 정상 거부되는지 확인
  - 다른 맵의 `.rep` 업로드 시 `미션 불일치` 에러로 차단되는지 확인
  - 캠페인 완료 시 업적 해금 및 랭킹 보드 즉시 반영 확인

---

### Section 7. 시나리오 팩 제작 도구 (Scenario Pack Creator) & 커뮤니티 허브
- **구현 내용**:
  1. **웹 기반 시나리오 팩 제작 에디터**:
     - 세계관 개요, 세력별 특징·색상·독트린, 세력 간 초기 관계, 등장 영웅, 고정/연도별 이벤트, 지도 구역·도시 배치 폼 UI
     - `시나리오 팩 제작` 클릭 시 표준 `SCENARIO.md` + `scenario.json` + 커스텀 지도 데이터를 묶은 **`.zip` 패키지** 자동 생성·다운로드
  2. **커스텀 시나리오 팩 업로드 & 마켓**:
     - `.zip` 업로드 → JSON 스키마·악성 코드·용량 자동 검증 → Cloudflare R2 저장
     - 기존 `유저 시나리오 다운로드` 버튼과 연동해 커뮤니티 팩 검색·구독·즉시 플레이 지원
- **독립 테스트 기준 (Done)**:
  - 제작 도구에서 새 테스트 시나리오를 입력해 `.zip` 다운로드 → 업로드 → 시나리오 목록에 즉시 표시 → 1턴 미션 생성 및 플레이까지 성공 확인

---

### Section 8. 3D 우주 섹터 · 3D 행성 구체 맵 전환 & 엔딩 연출 + 프로덕션 배포
- **구현 내용**:
  1. **3-Tier 공간 탐색 UI (Three.js 경량 통합)**:
     - **3D 우주 섹터 뷰**: 발카리온 섹터 13개 행성 배치, 좌/우 화살표 버튼으로 행성을 중앙 정렬 → `OO 행성으로 이동`
     - **3D 행성 구체 뷰**: 마우스 드래그 회전 + 대륙별 세력권 텍스처 투영, 대륙 클릭 시 지시선과 함께 `OO 대륙으로 이동 / 닫기` 표시
     - **2D 대륙 지도 줌인 트랜지션**: `OO 대륙으로 이동` 클릭 시 해당 대륙으로 줌인되며 기존 2D 전략 지도 진입
  2. **엔딩 동영상 / 시네마틱 시퀀스**: 정해진 미션 완수 시 종족·시나리오별 엔딩 영상(WebM/MP4 또는 인터랙티브 시네마틱) 재생.
  3. **프로덕션 배포 & 안전장치**:
     - Cloudflare Pages (프론트) + Cloud Run / Fly.io (`ScxTool` 컨테이너) + Supabase (Auth/DB) + Cloudflare R2
     - 서버 비용 상한 알람(월 예산 \$30 캡) 및 Rate Limiting 적용
- **독립 테스트 기준 (Done)**:
  - 프로덕션 HTTPS 도메인에서 Google 로그인 → 3D 섹터→행성→대륙 진입 → Maps 폴더 자동 연동 `.scx` 저장 → StarCraft 플레이 → 리플레이 자동 분석 → 업적/랭킹 갱신 → 엔딩 연출까지 전체 풀사이클 검증

---

## 4. 권장 진행 순서 요약

```mermaid
flowchart TD
    S1["Section 1<br/>IP 준수 · 면책 고지 · 도네이션 정책 · 오리지널 로고"] --> S2["Section 2<br/>오리지널 베이스 맵 · 스트리밍 .scx/.rep API"]
    S2 --> S3["Section 3<br/>브라우저 Maps 폴더 직접 연동 (File System Access API)"]
    S3 --> S4["Section 4<br/>ICampaignStore 추상화 · 멀티유저 격리 · BYOK 헤더 전환"]
    S4 --> S5["Section 5<br/>Google 로그인 · 클라우드 세이브 (Supabase)"]
    S5 --> S6["Section 6<br/>리플레이 부정 방지 · 업적 · 글로벌 랭킹"]
    S6 --> S7["Section 7<br/>시나리오 팩 제작 도구 (.zip) & 커뮤니티 허브"]
    S7 --> S8["Section 8<br/>3D 섹터/행성 구체 맵 · 엔딩 연출 · 프로덕션 배포"]
```

- **Section 1 ~ 4**는 외부 유료 계정 없이 **현재 로컬 PC에서 100% 개발·검증 가능**합니다.
- **Section 5** 시점에 무료 Supabase + Google OAuth 프로젝트만 1회 생성하면 바로 온라인 클라우드 세이브가 열립니다.
- **Section 6 ~ 8**로 온라인 플랫폼의 핵심 재미(업적·랭킹·커스텀 시나리오 생태계·3D 우주 맵)를 순차적으로 완성합니다.
