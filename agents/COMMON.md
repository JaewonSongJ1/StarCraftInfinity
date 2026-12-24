# 공통 규칙 (모든 역할이 먼저 읽는 문서)

이 문서는 StarCraft Infinity에서 일하는 모든 AI 에이전트가 역할 지침보다 먼저 읽습니다.
어떤 도구(Claude Code, Antigravity, Codex 등)로 들어왔든 같은 규칙을 따릅니다.

## 1. 프로젝트 한 줄 요약

로그인한 사용자가 시나리오를 고르면 AI(Gemini)가 전황과 미션을 만들어 StarCraft `.scx` 맵으로 내보내고,
사용자가 실제 게임을 한 뒤 리플레이를 올리면 전쟁 지도가 진행되는 무한 캠페인 서비스입니다.

- 서버: .NET 8 `tools/ScxTool` (Kestrel). Google Cloud Run에 배포, 저장은 Supabase
- 클라이언트: `client/` 순수 JavaScript (빌드 도구 없음)
- 로컬 실행: `StarCraftInfinity.exe` (서버를 띄우고 브라우저를 엶)
- 자세한 구조는 `README.md`, 완료 이력은 `PatchNote.md`

## 2. 역할과 파일 소유권

자기 역할의 파일만 수정합니다. 다른 역할의 파일을 고쳐야 하면 직접 고치지 말고 핸드오프 파일의
`다른 역할에 요청` 항목에 적습니다. 같은 파일을 두 세션이 동시에 고치면 병합이 깨지기 때문입니다.

| 역할 | 지침 | 수정할 수 있는 파일 |
|---|---|---|
| 총괄 | [lead.md](lead.md) | `README.md`, `PatchNote.md`, `client/version.js`, `.gitignore`, `agents/**`, `handoff/**`, `inbox.md`(비우기만), `outbox.md`, `TODO_Private.md`, `docs/ONLINE_ARCHITECTURE_PLAN.md`, `docs/GENERATIVE_MAP_MODEL_IDEA.md` |
| 서버-맵 | [server.md](server.md) | `tools/ScxTool/**` 중 맵 생성·지형 층·배치·맵 풀·미션 점검·리플레이 파일(목록은 server.md), `tools/Launcher/**`, `StarCraftInfinity.exe`, `base_maps/**`, `tools/layers-compare.cjs`, `docs/TERRAIN_LAYERS_V2.md`, `tests/api/**` 중 맵 쪽 테스트 |
| 서버-AI | [server-ai.md](server-ai.md) | `tools/ScxTool/**` 중 AI 호출·브리핑 대본과 트리거·API·로그인·저장·전쟁 지도 규칙 파일(목록은 server-ai.md), `tools/voice/**`, `Dockerfile`, `.dockerignore`, `scripts/build-release.ps1`, `docs/DEPLOY_GUIDE.md`, `docs/supabase_schema.sql`, `tests/api/**` 중 AI·API 쪽 테스트 |
| 클라이언트 | [client.md](client.md) | `client/index.html`, `client/styles.css`, `client/js/**`, `client/territory-engine.js`, `client/auth-client.js`, `client/folder-bridge.js`, `tests/unit/**` |
| 콘텐츠 | [content.md](content.md) | `scenarios/**`, `.claude/skills/scenario-authoring/**`, `client/data/**`, `docs/GLOBAL_CAMPAIGN_RULES.md`, `docs/BRIEFING_GUIDE.md`, `docs/MISSION_TYPES.md`, `docs/SCENARIO_GUIDE.md`, `scripts/vectorize-maps.ps1`, `tools/map_vectorizer/**` |
| 디자인 | [design.md](design.md) | `client/assets/**`, `docs/DESIGN_GUIDE.md` |
| 검수 | [reviewer.md](reviewer.md) | `tests/run.cjs`, `tests/helpers/**` (제품 코드는 읽기만 함) |

세 파일은 총괄만 수정합니다: `client/version.js`, `PatchNote.md`, `README.md`.
모든 작업이 건드리게 되는 파일이라 여러 역할이 고치면 매번 충돌합니다. 다른 역할은 패치노트에 넣을 문장을
핸드오프 파일에 적어 두고, 총괄이 병합할 때 옮겨 적습니다.

## 3. 작업 흐름

모든 작업은 `handoff/` 폴더의 작업 파일 하나로 시작하고 끝납니다. 양식과 규칙은 [HANDOFF.md](HANDOFF.md)에 있습니다.

1. **사용자**가 `inbox.md`에 하고 싶은 일을 적는다. 어느 역할의 일인지 정하지 않아도 된다.
   사용자가 확인할 것(확인용 맵, 결정할 일)은 총괄이 `outbox.md`에 적는다. 사용자는 outbox를 고치지 않고 채팅으로 결과를 알리며, 총괄이 반영하고 끝난 항목을 지운다 (사용자 결정 2026-12-23).
2. **총괄**이 inbox를 읽고 항목마다 담당 역할을 정해 작업 파일(`handoff/T012-짧은-이름.md`)을 만든다. 여러 역할이 필요한 항목은 역할별 작업으로 나누고 순서(선행 작업)를 적는다.
3. **담당 역할**이 자기 작업을 순서대로 하고, 하나 끝날 때마다 작업 파일에 기록하고 상태를 `검수 요청`으로 바꾼다.
4. **검수**가 다른 세션에서 변경 내용을 직접 확인하고 `승인` 또는 `수정 필요`를 적는다. `수정 필요`면 담당 역할이 고치고 다시 검수를 요청한다. 검수 강도(`꼼꼼히`·`가볍게`·`묶어서`)는 작업마다 총괄이 정하고, 기본은 `가볍게`다 ([HANDOFF.md](HANDOFF.md) "검수 강도"). `가볍게`는 검수 역할 대신 총괄이 훑어보고 승인한다.
5. **총괄**이 `승인`된 작업을 main에 병합하고, 버전과 패치노트를 올리고, 작업 파일을 `handoff/done/`으로 옮긴다.

사용자가 역할을 정하지 않고 말을 걸면 총괄로 일합니다.

**자동 진행 모드**: 총괄이 역할 세션 대신 하위 에이전트를 직접 띄워 2~5번을 진행할 수 있습니다 ([AUTO.md](AUTO.md)).
하위 에이전트로 실행된 역할은 사용자에게 묻지 못하므로, 결정이 필요하면 `사용자 확인 필요`로 바꾸고 질문을 적은 뒤 멈춥니다.
마지막 답에는 작업별 상태, 커밋, 테스트 결과, 막힌 것만 짧게 적습니다. 총괄이 작업 파일로 다시 확인합니다.

### "handoff 확인하고 진행해줘"

사용자가 어떤 역할로 이렇게 말하면, 그 역할의 할 일을 `handoff/`에서 찾아 **목록을 먼저 보고하고, 순서대로 진행**합니다.
할 일을 고르는 기준과 멈춰야 하는 경우는 [HANDOFF.md](HANDOFF.md)의 "할 일 고르는 법"에 있습니다.

| 역할 | 찾는 작업 |
|---|---|
| 서버·클라이언트·콘텐츠·디자인 | 자기 역할의 `수정 필요`, 그다음 `대기` |
| 검수 | 모든 역할의 `검수 요청` |
| 총괄 | `승인`된 작업 병합, `사용자 확인 필요` 항목 보고, 총괄 담당 `대기` 작업, 전체 현황 |

## 4. 브랜치와 작업 폴더 (git worktree)

두 세션 이상이 동시에 일할 때는 역할마다 별도 작업 폴더를 씁니다. 한 폴더에서 두 세션이 일하면 서로의
수정 중인 파일과 브랜치가 섞입니다.

- 메인 폴더(`StarCraftInfinity/`)는 총괄 전용이고 항상 `main` 브랜치입니다.
- 역할별 작업 폴더는 메인 폴더 옆의 `StarCraftInfinity-wt/<역할>`입니다 (`server`, `client`, `content`, `design`, `review`).
- 작업 브랜치 이름은 `agent/<역할>/T012-짧은-이름`입니다.

```powershell
# 총괄이 처음 한 번, 메인 폴더에서 실행 (역할 폴더 만들기)
git worktree add ../StarCraftInfinity-wt/server -b agent/server/idle main
git worktree add --detach ../StarCraftInfinity-wt/review main   # 검수 폴더는 브랜치 없이

# 담당 역할이 작업을 시작할 때, 자기 폴더에서 실행
git switch -c agent/server/T012-mission-storage main

# 검수가 확인할 때, review 폴더에서 실행 (브랜치를 옮기지 않고 내용만 꺼냄)
git switch --detach agent/server/T012-mission-storage
git diff main...HEAD
```

- 지침(`agents/`)과 작업 파일(`handoff/`)은 항상 메인 폴더의 것을 읽습니다. 작업 폴더의 `agents/`는 옛 내용일 수 있습니다.
- 작업을 시작할 때는 `기반 브랜치`(보통 `main`)에서 새 브랜치를 만듭니다. `main`은 모든 작업 폴더가 함께 쓰므로 따로 받아 올 필요가 없습니다.
- 작업 브랜치는 원격에 push하지 않습니다. `main`에 push하면 Cloud Run에 바로 배포되므로, push는 사용자가 승인했을 때 총괄만 합니다.
- 한 세션만 일하는 작은 작업은 메인 폴더의 `main`에서 바로 커밋해도 됩니다. 이때도 작업 파일은 남깁니다.
- 작업 폴더에는 `campaign/settings.json`(AI 키), `inbox.md`, `outbox.md`, `temp/`가 없습니다. Git에 올리지 않는 파일이라 그렇고, 의도된 상태입니다. 실제 AI를 쓰는 확인은 총괄이 메인 폴더에서 합니다.

## 5. 확인 방법

작업을 넘기기 전에 자동 테스트를 돌리고 결과를 작업 파일에 그대로 적습니다. 실패가 있으면 실패했다고 적습니다.

```powershell
node tests/run.cjs          # 전체 (약 1분, 서버를 임시 폴더에 빌드해서 실행)
node tests/run.cjs --unit   # 지도·점령 규칙만 (수 초)
```

테스트는 AI 키 없이 임시 폴더에서 돌아서 비용이 들지 않고 실제 세이브를 건드리지 않습니다.

화면을 직접 봐야 할 때는 자기 작업 폴더에서 서버를 띄웁니다. 먼저 아래 내용으로 `campaign/settings.json`을
만듭니다. 이 파일이 없으면 서버가 생성한 미션을 사용자의 실제 StarCraft Maps 폴더에 저장합니다.

```json
{ "installDir": "output/sc-test", "mapsDir": "output/sc-test/Maps", "replaysDir": "output/sc-test/Replays", "aiProvider": "none" }
```

```powershell
dotnet run --project tools/ScxTool -c Release -- serve . 5080 -debug=true
```

포트는 역할별로 나눕니다: 서버 5080(5061은 Chrome이 막음), 클라이언트 5062, 콘텐츠 5063, 디자인 5064, 검수 5065.
5050은 사용자가 쓰는 포트이므로 쓰지 않습니다. 자기가 띄운 서버만 끕니다.

## 6. 지켜야 할 규칙

- **비밀 정보**: `campaign/settings.json`, `campaign/users/`, `campaign/scenarios/`, Supabase·Gemini 키는 커밋하지 않고, 작업 파일이나 로그에도 적지 않는다.
- **NuGet 패키지 금지**: 서버는 .NET 기본 라이브러리와 ASP.NET Core 공유 프레임워크만 쓴다. 클라이언트와 테스트도 외부 패키지를 추가하지 않는다.
- **EUD 금지**: 맵은 순정 `.scx` 기능만 쓴다.
- **Gemini 생각 수준**: 기본 모델 `gemini-4-helium`에 `thinkingConfig.thinkingLevel`(기본 medium)을 넣는다(사용자 결정 2026-12-23, T062). 받지 않는 모델(예: `gemini-3.5-flash-lite`는 HTTP 400)에는 생각 없이 한 번만 다시 부른다. 다른 곳에 새로 `thinkingConfig`를 넣을 때도 이 규칙을 따른다.
- **문구**: "취미"라는 단어를 쓰지 않는다. 법적 고지는 전역 푸터에만 둔다.
- **기존 게임 자산**: Blizzard의 이미지·음악·타일셋 원본(cv5·vf4 등)은 저장소에 넣지 않는다 (`reference/`는 Git 제외). 매퍼들이 공개한 대회·커뮤니티 맵(.scx·.scm)은 미션 기본 맵으로 쓰고 저장소에 넣어도 된다 — 수익 활동이 없는 프로젝트라 맵 저작권을 크게 걱정하지 않는다(사용자 결정 2026-12-24, T125). 전체 풀(수백 개)은 계속 `work/base_maps/`(로컬)와 Supabase Storage(온라인)에 두고, 저장소에는 `base_maps/original/` 기본 맵과 테스트용 맵만 둔다.
- **버전**: `연도.공개릴리즈.웹업로드.로컬업데이트` (`PatchNote.md` 머리말 참고). 총괄만 올린다.
- **사용자에게 답할 때**: 간결한 한국어로, 쉬운 말로 쓴다.
- **사용자 확인이 필요한 일**: main push(배포), 파일 대량 삭제, Supabase·Cloud Run 설정 변경, 비용이 드는 작업.
