# HANDOFF — StarCraft Infinity 작업 인수인계 문서

> **다음 AI/개발자에게**: 이 파일 하나만 읽으면 현재 진행 상황을 파악하고 바로 작업을 이어갈 수 있도록 작성했습니다.
> 마지막 업데이트: 2026-12-22 17:30 (KST)

---

## 0. 지금 당장 이어서 할 일 (최우선)

**Google Cloud Run 첫 배포를 진행하는 중입니다.**

1. **Cloud Build 실패 원인을 수정해서 푸시했습니다** (이 문서와 같은 커밋).
   - 원인: `tools/ScxTool/ScxTool.csproj`의 `<ApplicationIcon>..\..\client\assets\branding\icon.ico</ApplicationIcon>`.
     Dockerfile 빌드 단계는 `tools/ScxTool/`만 복사하므로 아이콘 파일이 없어서 `dotnet publish`가 실패했습니다 → `gcr.io/cloud-builders/docker failed: step exited with non-zero status: 1`.
   - 수정: 아이콘 파일이 있을 때만 `ApplicationIcon`을 적용하도록 조건부 처리했습니다. `tools/ScxTool`만 따로 복사한 격리 폴더에서 `dotnet publish` 성공을 확인했습니다.
1-1. **(해결) 컨테이너 기동 직후 크래시** — Cloud Run 로그: `Unhandled exception. System.ArgumentNullException ... HttpEndPointListener.ProcessAccept ... HttpListener.Start()`.
   - 원인: .NET 관리형(Linux) `HttpListener`의 레이스 버그. `Start()` 중 이미 대기 중인 TCP 연결(Cloud Run 시작 TCP 프로브)이 있으면 내부 필드 초기화 전에 접근해 예외 발생.
   - 수정: `CampaignServer.StartListenerWithRetry()` — 실패 시 리스너 폐기 + GC로 고아 소켓 해제 후 재시도. WSL에서 연결 폭주 조건으로 재현(6/6 크래시) → 수정 후 6/6 정상 확인.
   - 장기적으로는 Kestrel(ASP.NET Core 공유 프레임워크, NuGet 불필요)로 교체하면 근본 해결됨.
   - 로컬 PC에 `gcloud` CLI 설치 및 로그인 완료(프로젝트 `gen-lang-client-0950029765`). 로그 조회: `gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="starcraft-infinity" AND NOT logName:"requests"' --limit 50 --freshness=1h`
2. **사용자가 할 일**: Cloud Run 콘솔에서 재빌드가 자동으로 돌지 않으면 **Cloud Build → 트리거 → 실행**을 누르거나 서비스 **"새 버전 수정 및 배포"**를 실행합니다.
   - 그래도 실패하면 Cloud Build 로그의 **`Step #0` 위쪽 상세 로그**(dotnet 에러 메시지)를 확인해야 합니다. 맨 아래 한 줄 요약만으로는 원인을 알 수 없습니다.
3. 배포가 성공하면:
   - `https://<서비스URL>/health` (Cloud Run은 `/healthz`를 예약하므로 사용 불가) → `{"ok":true,"onlineMode":true,"storage":"supabase_postgres",...}`인지 확인합니다.
   - Supabase **Authentication → URL Configuration**에서 Site URL과 Redirect URLs에 Cloud Run URL을 등록합니다.
   - Supabase **Authentication → Providers → Google**을 켭니다(Google Cloud Console에서 OAuth Client ID/Secret 발급 필요).
   - Chrome/Edge로 접속해 로그인 → `환경 설정 > Maps 폴더 연결` → 캠페인 시작 → `.scx` 자동 저장 → 새로고침 후 클라우드 세이브 복원까지 확인합니다.

### Cloud Run 설정값 (사용자가 입력 중이거나 입력 완료)
| 항목 | 값 |
| :--- | :--- |
| 소스 | 저장소 연결(GitHub `JaewonSongJ1/StarCraftInfinity`, 브랜치 `^main$`), Cloud Build, 빌드 유형 `Dockerfile` (`/Dockerfile`) |
| 리전 | `asia-northeast3` (서울) |
| 인증 | 공개 액세스 허용 |
| 컨테이너 포트 / 메모리 / CPU / 최소 인스턴스 | `8080` / `512MiB` / `1` / `0` |
| 환경 변수 | `SUPABASE_URL=https://thigidstsdocejmorksi.supabase.co`, `SUPABASE_PUBLISHABLE_KEY=sb_publishable_...`, `SUPABASE_SECRET_KEY=sb_secret_...`, `SERVER_AI_PROVIDER=gemini`, `SERVER_AI_MODEL=gemini-3.5-flash-lite`, `SERVER_AI_KEY=<Gemini 키>` |

### Supabase 상태
- 프로젝트 ID `thigidstsdocejmorksi`, 리전 `eu-west-1`(Ireland; `Auto`로 만들어서 이렇게 잡힘. 테스트에는 문제없고, 정식 오픈 때 서울 리전으로 옮기는 것을 권장).
- `docs/supabase_schema.sql` 실행 완료 (Success 확인).
- Data API ON, 새 테이블 자동 API 권한 ON, 새 테이블 자동 RLS ON.
- **신형 키**(`sb_publishable_` / `sb_secret_`)를 사용합니다. 코드에 반영 완료(커밋 `9645b1b`): `sb_` 키는 `Authorization: Bearer` 없이 `apikey` 헤더로만 보냅니다.
- 실제 키 값은 사용자만 보관하고 있습니다. **절대 커밋하지 마세요.**

---

## 1. 프로젝트 개요
- **StarCraft Infinity**: StarCraft: Brood War Remastered용 AI 기반 무한 동적 캠페인 엔진(비공식 팬 프로젝트).
- 구성:
  - `tools/ScxTool/` — .NET 8 C# 서버 겸 엔진(NuGet 의존성 0개). MPQ/CHK `.scx` 빌드, 리플레이 분석, AI Turn Director, HTTP API 서버(`HttpListener`)를 모두 담당합니다.
  - `client/` — 바닐라 JS 웹 클라이언트(`index.html`, `app.js`, `styles.css`, `auth-client.js`, `folder-bridge.js`, `territory-engine.js`).
  - `scenarios/{id}/` — 시나리오 정본(`scenario.json` + `SCENARIO.md`): `taros_iv`, `valkarion_sector`, `three_kingdoms`, `earth_invasion`.
  - `base_maps/original/` — 직접 생성한 오리지널 4인용 `.scx` 6종(블리자드 공식 맵 미사용).
  - `docs/` — `ONLINE_ARCHITECTURE_PLAN.md`(장기 계획), `GLOBAL_CAMPAIGN_RULES.md`, `DEPLOY_GUIDE.md`, `supabase_schema.sql`, `GENERATIVE_MAP_MODEL_IDEA.md` 등.
- **장기 방향 (확정)**: 온라인 우선의 단일 코드베이스입니다. 초기에는 서버가 LLM을 제공하고(유저별·전체 일일 한도), 사용자가 많아지면 BYOK(개인 키, 헤더로 일회성 전달·저장 안 함)로 전환합니다.

## 2. 완료된 마일스톤 (상세: `PatchNote.md`)
- **Section 1**: IP 준수, 하단 법적 면책 고지, 도네이션 정책 모달, 오리지널 로고.
- **Section 2**: 오리지널 베이스 맵 6종, `.scx` 스트리밍 다운로드(`/api/missions/download`), `.rep` 업로드 분석.
- **Section 3**: 브라우저 `Maps 폴더 연결`(File System Access API + IndexedDB, 폴백은 다운로드/파일 선택/드래그 앤 드롭).
- **Section 4**: `ICampaignStore` 저장소 추상화와 유저별 격리, `AiRuntimePolicy`(BYOK → 서버 AI 한도 → 로컬 설정), `/healthz`, `/api/ai-quota`, Dockerfile.
- **Section 5**: Supabase Auth(Google OAuth JWT 검증)와 로컬 테스트 로그인, `SupabaseCampaignStore`, `/api/auth/*`(config, me, dev-login, logout, sync-guest), 클라이언트 로그인·프로필·게스트 진행 데이터 병합 UI.
- **온라인 배포 준비**: `IsOnlineCloudMode`(`SCX_ONLINE_MODE` 또는 Cloud Run/Render 환경 변수 자동 감지), 요청 병렬 처리(`Task.Run`), CORS OPTIONS, 온라인에서 `/api/shutdown` 차단(403), `/api/settings` 키 비노출, 웹에서 종료 버튼과 로컬 경로 입력란 숨김, `render.yaml`, `docs/DEPLOY_GUIDE.md`.
- **Section 6**(리플레이 부정 방지·업적·랭킹)은 사용자 결정으로 **보류**(README TODO에 남김).

## 3. 다음 로드맵 (README.md TODO 참고)
1. (진행 중) Cloud Run 배포 → Google OAuth 연결 → 라이브 테스트.
2. Section 7: 시나리오 팩 제작 도구와 커뮤니티 공유 허브.
3. Section 8: 3D 섹터/행성 뷰, 엔딩 연출, 프로덕션 배포 정비.
4. Section 6: 필요해지면 진행.
5. 별도 프로젝트: 생성형 맵 모델(`docs/GENERATIVE_MAP_MODEL_IDEA.md`).

---

## 4. 반드시 지켜야 할 규칙 (사용자 합의 사항)
- **응답 언어**: 간결한 한국어로 답하고, 파일은 `file:///` 클릭 가능한 링크로 안내합니다.
- **inbox 워크플로우**: 사용자가 "inbox 반영/확인"이라고 하면 `inbox.md`(git 추적 안 함)를 읽고, 공개 항목은 `README.md` TODO 섹션으로, 수익화나 민감한 항목은 `TODO_Private.md`(git 추적 안 함)로 분류해 옮긴 뒤 `inbox.md`를 비웁니다. 그다음 "다음에 이런 작업을 진행할까요?" 식으로 사용자에게 제안합니다.
- **PatchNote 규칙**: 완료한 TODO는 `README.md`에서 지우고 `PatchNote.md`로 옮깁니다(최신순).
- **절대 커밋하거나 노출하지 말 것**: `campaign/settings.json`(로컬 API 키), `campaign/users/`, `campaign/scenarios/`, Supabase/Gemini 키.
- **UI·문서 문구**: "취미"라는 단어를 쓰지 않습니다. 면책 고지는 전역 하단 푸터 한 곳에만 둡니다(소개/도네이션에 중복 박스 금지).
- **엔진 원칙**: 순수 네이티브 `.scx`만 사용합니다(EUD 금지). `ScxTool`에 NuGet 패키지를 추가하지 않습니다.
- **Gemini 호출**: `thinkingConfig`(`thinkingBudget`/`thinkingLevel`)를 넣으면 `gemini-3.5-flash-lite`에서 HTTP 400이 나서 **롤백**했습니다. 요청이 없는 한 다시 넣지 마세요.

## 5. 개발 환경 요령 (Windows / PowerShell 5.1 / 샌드박스)
- PowerShell 5.1에서는 `&&`와 `||`를 쓰지 말고, `;`로 연결한 뒤 `$LASTEXITCODE`를 확인합니다.
- .NET 빌드(샌드박스에서는 아래 환경 변수가 필요):
  ```powershell
  $env:DOTNET_CLI_HOME = "$env:TEMP\dotnet_cli"; $env:DOTNET_SKIP_FIRST_TIME_EXPERIENCE = "1"; $env:DOTNET_CLI_TELEMETRY_OPTOUT = "1"; $env:NUGET_PACKAGES = "$env:TEMP\nuget_pkgs"; $env:APPDATA = "$env:TEMP\appdata"; New-Item -ItemType Directory -Force -Path "$env:TEMP\appdata\NuGet" | Out-Null; dotnet build tools\ScxTool\ScxTool.csproj -c Debug --configfile tools\ScxTool\NuGet.Config
  ```
- 서버 실행: `ScxTool.exe serve <workspaceRoot> <port> [--debug]`. 인자는 위치 기반이며 `--port` 같은 플래그 형식이 아닙니다. 환경 변수 `PORT`, `WORKSPACE_ROOT`, `SCX_BIND_HOST`, `SCX_ONLINE_MODE`도 지원합니다.
- `HttpListener`를 쓰는 E2E 테스트는 샌드박스 밖(BypassSandbox)에서 실행해야 합니다. Node `fetch`가 막는 포트 `5060`(SIP)은 쓰지 말고 `5058`, `5059`, `5062`, `5063`, `5064` 등을 사용합니다.
- `git add/commit/push`는 샌드박스에서 `index.lock` 권한 오류가 나므로 샌드박스 밖에서 실행합니다.
- 기존 E2E 스크립트(직전 AI 작업 폴더의 `scratch/`): `e2e_director_test.js`(5058), `e2e_section2_test.js`(5059), `e2e_section4_test.js`(5062), `e2e_section5_test.js`(5063), `e2e_online_mode_test.js`(5064). 다른 PC나 AI 환경에서는 접근할 수 없을 수 있으므로, 필요하면 다시 작성하세요.

## 6. 주요 API 요약 (`tools/ScxTool/CampaignServer.cs`)
- 상태: `GET /health` (별칭 `/healthz`, Cloud Run에서는 `/health`만 동작), `GET /api/ai-quota`
- 인증: `GET /api/auth/config`, `GET /api/auth/me`, `POST /api/auth/dev-login`, `POST /api/auth/logout`, `POST /api/auth/sync-guest`
- 캠페인: `GET /api/scenarios`, `GET /api/scenario-state`, `POST /api/start-campaign`, `POST /api/generate-turn-plan`, `POST /api/preview-mission`, `POST /api/generate-next-mission`, `POST /api/complete-mission`, `POST /api/switch-race`, `POST /api/reset-campaign`
- 파일: `GET /api/missions/download`, `POST /api/analyze-replay`, `GET /api/base-maps`
- 설정: `GET/POST /api/settings`(온라인 모드에서는 서버에 저장하지 않음), `POST /api/test-ai`, `POST /api/shutdown`(온라인 모드에서는 403)
- 사용자 식별 우선순위: `Authorization: Bearer`(Supabase JWT 또는 `devtok_`) → `X-User-Id` → `local`.
