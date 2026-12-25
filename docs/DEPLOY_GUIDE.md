# StarCraft Infinity — 온라인 웹 배포 가이드

StarCraft Infinity는 단일 Docker 컨테이너([Dockerfile](../Dockerfile))로 **웹 클라이언트(`client/`)**와 **캠페인 서버(`ScxTool`)**를 동시에 서빙합니다.  
HTTPS 주소 하나로 배포되므로 Chrome/Edge의 **`Maps 폴더 연결`(File System Access API)**과 **Google OAuth 로그인**이 별도 프록시 없이 바로 동작합니다.

---

## 1단계: Supabase 무료 프로젝트 설정 (약 5분)

1. [Supabase](https://supabase.com/)에서 무료 프로젝트 생성 (리전: `Northeast Asia (Seoul)` 권장).
2. 좌측 **SQL Editor**에서 [docs/supabase_schema.sql](supabase_schema.sql) 전체 내용을 붙여넣고 **Run** 실행.
   - 이미 쓰던 프로젝트라면 파일 끝의 **AI 사용량** 구역(`ai_usage` 표와 함수)만 붙여넣어 실행하세요. 앞부분을 다시 실행하면 이미 있는 정책 때문에 오류가 납니다. 서버 AI(AI 낮음)의 하루 미션 수와 하루 비용은 이 표로 셉니다(T163). 이 구역이 없거나 읽고 쓰지 못하면 서버 AI를 부르지 않고 AI 없이 만듭니다 (로그에 `[AI 사용량]` 안내가 남습니다).
   - 예전의 AI 체험 미션(T106) 표 `trial_usage`와 함수는 T163부터 쓰지 않습니다. 지우는 SQL은 [supabase_schema.sql](supabase_schema.sql)에 넣지 않았습니다(지울지는 운영자가 정함).
3. 좌측 **Project Settings → API**에서 아래 3개 값을 복사해 둡니다:
   - `SUPABASE_URL` (Project URL)
   - `SUPABASE_ANON_KEY` (`anon` `public` key)
   - `SUPABASE_SERVICE_ROLE_KEY` (`service_role` `secret` key — 절대 클라이언트/Git에 노출 금지)
4. 좌측 **Authentication → Providers → Google** 활성화:
   - Google Cloud Console에서 OAuth 2.0 Client ID 발급 후 Client ID / Secret 입력.
   - **Authentication → URL Configuration**의 **Site URL** 및 **Redirect URLs**에 배포된 서비스 주소(`https://<your-domain>/`)를 추가합니다.
5. **Storage**: 따로 만들 것이 없습니다. 서버가 처음 미션을 만들 때 비공개 버킷 `missions`를 스스로 만들고, 미션 파일을 `<사용자ID>/<시나리오ID>/<파일명>`에 저장합니다 (시나리오마다 현재 미션 파일 하나만 보관). 서버 인스턴스가 바뀌어도 미션 파일을 다시 내려받을 수 있습니다.
6. **공식 맵 풀 (선택)**: 저장소에는 `base_maps/original/`의 기본 맵(고른 대회 맵 36개와 각 맵의 `.layers` 지형 파일)만 있고, 수백 개의 전체 풀은 Git에 넣지 않습니다(로컬 `work/base_maps/`, 온라인은 Supabase Storage). 먼저 로컬 StarCraft에서 `ScxTool extract-tilesets "C:/Program Files (x86)/StarCraft"`로 지형 속성 파일(cv5·vf4)을 `work/tilesets`에 꺼내 둡니다(vcpkg의 CascLib 사용, Blizzard 파일이니 Git에 넣지 않음). 가져오기가 이 파일로 맵마다 유닛·건물을 놓을 수 있는 칸을 계산해 `catalog.json`에 넣으므로, 게임 파일이 없는 서버도 절벽·장식물 위에 유닛을 놓지 않습니다. 그다음 로컬에서 `ScxTool import-official-maps work/base_maps/official ../StarCraftInfinity-MapGenerator/data/official_maps_distinct.json ../StarCraftInfinity-MapGenerator/data/community_maps_distinct.json`로 두 목록에 있는 맵만 한 풀로 가져오고(앞 목록과 같은 맵은 한 번만)(각 맵의 SHA-256을 확인하고, 미션을 만들 수 없는 맵은 `import_report.json`에 이유와 함께 남깁니다), `ScxTool build-layers work/base_maps/official`로 맵마다 지형 파일(`<맵>.layers`)을 만듭니다.
   - **올리기 (T175)**: 메인 폴더의 `work/upload-map-pool.cmd`를 더블 클릭합니다(저장소 밖 도우미, `work/upload-map-pool.ps1`과 함께). 저장소의 최신 코드로 올리기 도구를 `work/upload-tool`에 새로 만들고, 먼저 확인 모드 결과(올릴 맵·지형 파일 수와 용량, 사용자가 뺀 맵, 지형 파일이 없거나 맵과 맞지 않는 맵)를 보여 준 뒤 올릴지 묻습니다. 비밀 키(`sb_secret_...`)는 가려진 입력으로 받아 올리는 프로세스의 표준 입력으로만 넘기며, 파일·환경 변수·명령줄·기록에 남지 않습니다. Supabase 주소는 비밀이 아니어서 도우미에 들어 있습니다(웹 `/api/auth/config`의 `supabaseUrl`). 끝나면 결과를 보여 주고 창을 닫지 않습니다.
   - 같은 일을 직접 하려면 `ScxTool upload-map-pool work/base_maps/official`(확인 모드) 뒤에 `--apply`를 붙입니다. 키는 `SUPABASE_SECRET_KEY`, 또는 `--key-stdin`으로 표준 입력의 첫 줄에서 읽고, 주소는 `SUPABASE_URL` 또는 `--url=`입니다. 키는 출력에 나오지 않습니다.
   - 올리는 것: 비공개 버킷 `base-maps`의 `official/`에 맵마다 맵 → 그 지형 파일, 마지막에 목록(`catalog.json`). 목록을 맨 끝에 올리므로 서버는 아직 올라가지 않은 파일을 목록에서 보지 않습니다. 올리는 목록은 폴더의 `catalog.json`에서 사용자가 뺀 맵(T118·T130의 14개)과 파일이 없는 맵만 뺀 것이고, 폴더의 `catalog.json`은 바꾸지 않습니다. 버킷이 공개이거나 공개 여부를 알 수 없으면 아무것도 올리지 않습니다.
   - 다시 돌려도 됩니다: Storage에 크기와 MD5(eTag)가 같은 파일이 있으면 건너뜁니다. 파일마다 세 번까지 다시 해 보고, 그래도 실패하면 목록을 올리지 않고 멈춥니다(웹은 전의 풀을 계속 씀). 다시 실행하면 이어서 올립니다. 50개마다 진행 상황을 보여 줍니다.
   - 2026-12-25 로컬 풀: 목록 450개 중 올릴 맵 436개(40.1 MB)와 지형 파일 436개(20.3 MB), 모두 61.9 MB. 모든 맵에 맞는 지형 파일이 있습니다.
   - 온라인 서버는 목록을 10분마다(`SCX_MAP_POOL_REFRESH_SECONDS`) 확인하고, 맵 파일과 그 지형 파일은 처음 쓸 때 함께 받아 인스턴스 디스크에 둡니다(같은 맵을 두 요청이 함께 받아도 한 번만 받음). 지형 파일이 없거나, 받지 못하거나, 다른 맵 파일로 만든 것이면 그 맵은 옛 배치 방식으로 미션을 만들고 로그를 남기며, 10분 뒤(오류면 1분 뒤) 다음 미션 때 다시 받아 봅니다. 풀이 없거나 맵을 받지 못하면 `base_maps/original`로 미션을 만듭니다.
   - **순서**: 지형 파일을 받는 서버(T175)가 웹에 반영된 뒤에 올립니다. 그 전의 서버는 지형 파일을 받지 않아 맵이 옛 배치 방식으로 떨어집니다.

> **참고**: Supabase 환경 변수를 넣지 않고 먼저 배포해도 서버는 정상 기동하며, 로컬 테스트 계정 로그인 모드로 바로 웹 동작을 검증할 수 있습니다.

---

## 2단계: 컨테이너 서버 배포 (택 1)

### Google Cloud Run *(추천 — 서울 리전 · 무료 티어 넉넉)*

1. [Google Cloud Console → Cloud Run](https://console.cloud.google.com/run) → **서비스 만들기**.
2. **저장소에서 지속적으로 배포** 선택 → GitHub `StarCraftInfinity` 저장소 연결 → 빌드 유형 **Dockerfile**(`/Dockerfile`).
3. 기본 설정:
   - 리전: `asia-northeast3 (서울)`
   - 인증: **인증되지 않은 호출 허용** (공개 웹앱)
   - 컨테이너 포트: `8080`
   - 메모리: `512 MiB`, CPU: `1`, 최소 인스턴스: `0` (유휴 시 과금 0원)
4. **변수 및 보안 비밀** 탭에 아래 환경 변수 추가 후 **만들기** 클릭.
   - ⚠️ 변수 **이름** 앞뒤에 공백이 들어가지 않도록 주의하세요. 이름이 `SUPABASE_SECRET_KEY ` 처럼 공백을 포함하면 서버가 인식하지 못해 `/health`의 `storage`가 `local_file`로 표시됩니다.

---

## 3단계: 필수 / 선택 환경 변수 목록

| 환경 변수 | 필수 여부 | 예시 / 기본값 | 설명 |
| :--- | :---: | :--- | :--- |
| `SCX_ONLINE_MODE` | 자동 (`Dockerfile`) | `true` | 온라인 웹 모드 활성화 (원격 종료 차단 · 웹 UI 최적화) |
| `SCX_BIND_HOST` | 자동 (`Dockerfile`) | `+` | 컨테이너 외부 요청 수신 바인딩 |
| `PORT` | 자동 (`Dockerfile`, Cloud Run) | `8080` (로컬 기본 `5050`) | 서버가 듣는 포트. 명령줄 포트가 있으면 그것이 먼저 |
| `WORKSPACE_ROOT` | 자동 (`Dockerfile`) | `/app/workspace` | `client`·`scenarios`·`campaign`이 있는 작업 폴더. 명령줄 폴더가 있으면 그것이 먼저. 대회 시나리오(스타리그)의 데이터와 경기 맵(`scenarios/starleague_2001/maps/`)도 `scenarios/`째로 이미지에 들어가며, 온라인에서도 목록에 보입니다(T170. 숨기던 `SCX_TOURNAMENT_PREVIEW`는 없앴습니다) |
| `K_SERVICE` | 자동 (Cloud Run) | (Cloud Run이 넣음) | 있으면 `SCX_ONLINE_MODE` 없이도 온라인 모드로 봅니다. `RENDER`·`FLY_APP_NAME`·`RAILWAY_ENVIRONMENT`도 같은 뜻으로 읽습니다(다른 호스트용, 지금은 쓰지 않음) |
| `SERVER_AI_PROVIDER` | 권장 | `gemini` | 서버가 제공하는 AI(AI 낮음)의 제공자 (`gemini` / `claude` / `openai` / `deepseek`) |
| `SERVER_AI_MODEL` | Ollama만 | (쓰지 않음) | Ollama의 모델. Gemini·Claude·OpenAI·DeepSeek는 README 4절의 표가 모델을 고르므로 이 값을 쓰지 않습니다(T102, T107) |
| `SERVER_AI_BASE_URL` | Ollama만 | (없음) | 서버가 제공하는 AI가 Ollama일 때 그 주소. 다른 제공자는 공식 주소로만 갑니다 |
| `SERVER_AI_KEY` | 권장 | `AIza...` | 서버가 제공하는 AI의 API 키. 이 키로 나가는 호출은 화면이 무엇을 보내도 늘 가벼운 모델(`gemini-3.5-flash-lite`), 생각 설정 없이 나갑니다(T163) |
| `SERVER_AI_USER_DAILY_MISSIONS` | 선택 | `10` | 계정마다 하루(한국 시간 0시 기준)에 서버 AI로 만드는 미션 수 (T163). AI가 미션을 만들었을 때만 하나로 셉니다. 넘으면 그 미션은 AI 없이 만들고 이유를 알립니다(`aiSource: builtin_daily_limit`) |
| `SERVER_AI_DAILY_BUDGET_KRW` | 선택 | `10000` | 서버 AI가 하루(한국 시간)에 쓰는 돈의 한도(원), 모든 계정 합계 (T163). 호출마다(재시도 포함) 부르기 전에 종류별 단가로 더해, 넘을 호출은 보내지 않습니다(`aiSource: builtin_budget`). T167: 서버 키 호출은 출력이 미션·세계 정세 2,000토큰, 미리보기 400토큰을 넘지 않고, 단가는 그 상한까지 다 썼을 때의 값입니다. 미션 약 12.0원, 세계 정세 약 10.4원, 미리보기 약 2.5원. 그래서 실제 지출이 한도를 넘지 않습니다(근거는 `tools/ScxTool/ServerAiBudget.cs`). 1만 원이면 미션 요청(세계 정세 포함) 약 440개 |
| `SERVER_AI_USER_DAILY_TURNPLANS` | 선택 | `30` | 미션 요청 밖의 세계 정세(전황 분석) 서버 AI 호출의 계정별 하루 한도 (T163). 미션을 만들지 않고 세계 정세만 되풀이해 비용을 쓰는 것을 막습니다. 넘으면 기본 전황 |
| `SERVER_AI_KEY_CHECK_PER_MINUTE` | 선택 | `5` | 본인 키 연결 확인(`POST /api/ai/check-key`)의 계정·IP별 1분 한도 (T107, 남의 키를 시험하는 데 쓰이지 않게) |
| `SERVER_AI_PREVIEW_USER_DAILY_LIMIT` | 선택 | `60` | 지역 미리보기 서버 AI의 계정별 하루 한도 (T163: 300에서 60으로. 미션 수와 따로 셈, 초과 시 기본 문구) |
| `SERVER_AI_PREVIEW_PER_MINUTE` | 선택 | `10` | 지역 미리보기 서버 AI의 계정별 1분 한도 (자동 반복 요청 차단) |
| `SCX_ALLOWED_HOSTS` | 선택 (로컬) | `mypc.local` | 로컬 서버가 `localhost`·`127.0.0.1`·`[::1]` 말고도 응답할 이름(쉼표 목록). DNS rebinding을 막느라 그 밖의 Host는 거절합니다(T113) |
| `SCX_START_ERROR_FILE` | 자동 (런처) | (런처가 정함) | 서버가 시작하지 못한 이유를 적을 파일. `StarCraftInfinity.exe`가 넣습니다(T155) |
| `SCX_REQUEST_TIMING` | 선택 | `1` | 로컬 서버에서도 API 요청마다 시간 한 줄(`[시간]`)을 남깁니다(T181). 온라인 서버는 늘 남깁니다 |
| `SCX_AUTH_CACHE_SECONDS` · `SCX_AUTH_CACHE_MAX` | 시험용 | `300` · `5000` | 확인한 로그인 토큰을 다시 묻지 않고 믿는 시간(초)과 기억하는 토큰 수(T116). 운영에서는 두지 않습니다 |
| `SCX_TRUSTED_PROXY_HOPS` | 선택 | `1` | 게스트 접속 IP를 `X-Forwarded-For`의 오른쪽에서 몇 번째 값으로 읽을지. Cloud Run만 쓰면 `1`, 앞에 Google 부하 분산기를 두면 `2`. 서버 시작 후 첫 요청 때 로그에 `[접속 IP] X-Forwarded-For 값 N개 ...`가 남으니 배포 후 한 번 확인하세요 |
| `SUPABASE_URL` | 클라우드 저장 시 | `https://<project-id>.supabase.co` | Supabase Project URL |
| `SUPABASE_PUBLISHABLE_KEY` *(또는 `SUPABASE_ANON_KEY`)* | 클라우드 저장 시 | `sb_publishable_...` | Supabase Publishable Key (Google JWT 검증) |
| `SUPABASE_SECRET_KEY` *(또는 `SUPABASE_SERVICE_ROLE_KEY`)* | 클라우드 저장 시 | `sb_secret_...` | Supabase Secret Key (클라우드 DB 저장) |

`SCI_`로 시작하는 변수(`SCI_GEMINI_BASE_URL` 등 가짜 AI 주소, `SCI_POOL_*`, `SCI_LAYERS`, `SCI_TILESET_DIR` …)와 `VCPKG_ROOT`는 테스트·개발 도구용입니다. 운영 서버에는 두지 않습니다.

---

## 4단계: 배포 후 라이브 테스트 체크리스트

1. `https://<your-domain>/health` 접속 (Cloud Run은 `z`로 끝나는 경로를 예약하므로 `/healthz` 대신 `/health` 사용) → `{"ok": true, "status": "healthy", "onlineMode": true, ...}` 확인.
2. Chrome 또는 Edge로 `https://<your-domain>/` 접속:
   - 메인 메뉴에서 `프로그램 종료` 버튼이 숨겨져 있는지 확인.
   - 우측 상단 **`로그인`** 버튼 → Google 로그인(또는 테스트 로그인) 동작 확인.
   - **`환경 설정 → Maps 폴더 → Maps 폴더 연결`** 클릭 → PC의 `Documents\StarCraft\Maps` 선택.
3. 시나리오 시작 → `.scx` 파일이 선택한 `Maps` 폴더에 자동 저장되는지 확인.
4. 브라우저 새로고침 또는 다른 브라우저에서 동일 계정 로그인 → 클라우드 세이브 복원 확인.

---

## 요청 시간 기록 (T181)

온라인 서버는 API 요청마다 로그에 한 줄을 남깁니다. 주소·키·계정·내용은 적지 않고, 요청 종류와 횟수, 밀리초만 적습니다.

```
[시간] POST /api/start-campaign 200 | 총 10429ms | 외부 20번 기다림 10239ms (합 12197ms, 동시 최대 4) | DB 4번 1150ms | 함수 6번 1728ms | Storage 8번 2291ms | AI 2번 7028ms
```

- **외부 N번 기다림**: Supabase(DB 표, 함수, Storage, 로그인 확인)나 AI 호출이 하나라도 열려 있던 시간입니다. **합**은 호출마다 걸린 시간을 더한 값이라, 합이 기다림보다 크면 그만큼 호출을 동시에 했다는 뜻입니다. **동시 최대**는 한꺼번에 열려 있던 호출 수입니다.
- 종류: `인증`(로그인 토큰 확인), `DB`(표 읽기·쓰기), `함수`(AI 사용 횟수), `Storage`(맵 풀, 미션 파일), `AI`.
- Cloud Logging에서 `textPayload:"[시간]"`로 찾습니다. 로컬 서버는 기본으로 적지 않고, `SCX_REQUEST_TIMING=1`이면 적습니다.
- 로컬에서 웹과 비슷하게 재려면 가짜 Supabase에 왕복 지연을 넣어 `tests/api/web-speed-t181.test.cjs`만 돌립니다: `SCI_SPEED_LATENCY_MS=280 SCI_SPEED_AI_MS=3500 SCI_SPEED_REPORT=1` (요청별 표를 출력합니다. `SCI_SPEED_TRACE=1`이면 요청마다 가짜 Supabase가 받은 호출을 차례대로 보여 줍니다).
- Supabase 연결은 모든 Supabase 호출이 하나의 연결 풀을 함께 쓰고, 서버가 켜질 때 미리 엽니다. 쉬던 연결은 5분 동안 살려 둡니다. HTTP/1.1만 씁니다: Supabase 호출은 동기(`HttpClient.Send`)인데 .NET은 동기 호출을 HTTP/2로 보내지 않습니다(연결 전에 `NotSupportedException`). 동시에 보내는 호출은 풀에서 연결을 하나씩 따로 씁니다(최대 32개). `tests/api/supabase-https-t181.test.cjs`가 https 주소로 이 길을 시험합니다.
