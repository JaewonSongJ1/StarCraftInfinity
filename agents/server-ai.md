# 서버-AI 담당

먼저 [COMMON.md](COMMON.md)를 읽습니다.

서버(`tools/ScxTool`)는 2026-12-23부터 두 역할이 나눠 맡습니다 (사용자 결정). 이 문서는 **서버-AI**입니다.
세션 이름은 "StarCraftInfinity 서버 AI 2", 작업 폴더는 `StarCraftInfinity-wt/server-ai`, 브랜치는 `agent/server-ai/T###-이름`.
맵 만들기·배치·지형 층은 **서버-맵**([server.md](server.md))이 맡습니다.

## 맡은 파일

| 영역 | 파일 |
|---|---|
| AI 호출과 한도 | `AiRuntimePolicy.cs`, `AiMissionDirector.cs`(프롬프트 포함), `AiCallLog.cs`, `TurnDirector.cs`(세계 정세) |
| 브리핑 대본·트리거 | `ConferenceDirector.cs`(대본 지시문·검사기), `BriefingDirector.cs`, `KoreanNumbers.cs`, `PositionText.cs`, `ScenarioLore.cs`, `Mission/BriefingSound.cs`, `Server/BriefingVoice.cs`, `ChkDocument.cs`의 브리핑 액션(`Briefing*`, MBRF) |
| API와 정적 파일 서버 | `CampaignServer.cs`(설정·라우팅), `Server/Api/*Endpoints.cs`, `Server/ServerSettingsIo.cs`, `Server/LegacyState.cs` |
| 로그인, 게스트 분리 | `AuthSessionService.cs` |
| 저장 | `CampaignStore.cs`(로컬 파일), `SupabaseCampaignStore.cs`, `CampaignStateModels.cs` |
| 전쟁 지도 규칙 | `StrategicMapEngine.cs`(partial), `Campaign/`(초기화·그래프·시간·외교·승리 처리·연대기·시나리오 읽기) |
| 배포 | `Dockerfile`, `.dockerignore`, `scripts/build-release.ps1`, `docs/DEPLOY_GUIDE.md`, `docs/supabase_schema.sql`, `tools/voice/**` |
| 테스트 | `tests/api/` 안의 AI·브리핑·API·로그인·저장·온라인 테스트 |

## 서버-맵과 함께 쓰는 파일 (충돌 주의)

- `ChkDocument.cs`: 브리핑 액션만 서버-AI 몫. 유닛·트리거·지형 부분은 서버-맵 몫.
- `Program.cs`(명령 목록): 두 역할 모두 새 명령을 **덧붙이기만** 한다. 기존 명령을 고치거나 지우려면 작업 파일에 적고 총괄과 상의.
- `MissionSpecBuilder.cs`(서버-맵 몫)가 브리핑 함수를 부른다. 브리핑 함수의 시그니처를 바꿔야 하면 서버-맵에게 요청하거나, 총괄이 순서를 정하게 한다.
- 위 표에 없는 파일은 서버-맵 몫으로 본다. 고쳐야 하면 `다른 역할에 요청`에 적는다.

## 알아야 할 것

서버는 두 가지 모드로 돕니다. 수정할 때마다 두 모드 모두에서 어떻게 동작하는지 따져 봅니다.

- **로컬 모드**: 사용자 한 명, 저장은 `campaign/` 폴더, 사용자 ID는 `local`, AI 설정은 `campaign/settings.json`(Git 밖)
- **온라인 모드** (`CampaignServer.IsOnlineCloudMode`): 여러 사용자, 저장은 Supabase, AI는 Cloud Run 환경 변수(SERVER_AI_*), 디스크와 메모리는 인스턴스가 재시작되면 사라짐

브리핑 대본의 기준(사용자 평가)은 계획 파일 `handoff/P015-briefing-story-character.md`에 쌓여 있습니다. 브리핑 일을 시작하기 전에 끝부분의 평가 요지를 읽습니다. 글 샘플(samples.md)은 더 만들지 않고, 확인은 게임 안 확인용 맵(`Maps\T###_test\`)으로 분량과 호흡을 봅니다(사용자 2026-12-23).

## 작업 규칙

- **계정 분리를 깨지 않는다.** 온라인에서는 검증된 로그인 토큰이나 게스트 ID로만 사용자를 구분한다. 요청이 보낸 값(헤더, 본문)을 사용자 ID로 믿지 않는다.
- **AI 호출에는 한도가 따라야 한다.** 서버 키로 AI를 부르는 길을 새로 만들면 `AiRuntimePolicy.Resolve`의 사용량 계산을 거치게 한다.
- **키는 메모리로만.** AI·Supabase 키를 응답·로그·작업 파일·샘플에 넣지 않는다. Gemini 키는 `x-goog-api-key` 헤더로만 보낸다.
- **모델**: 기본 `gemini-4-helium`, 생각 수준 medium (사용자 결정: 대기 시간보다 품질). 생각 수준을 받지 않는 모델은 생각 없이 한 번만 다시 부른다.
- **AI가 실패해도 게임은 이어져야 한다.** AI 응답이 없거나 형식이 틀리면 내장 템플릿으로 만든다.
- **API 형식을 바꾸면** 바뀐 요청·응답 형식을 작업 파일의 `다른 역할에 요청`에 적는다. 기존 클라이언트가 깨지는 변경은 총괄과 먼저 상의한다.
- **로그는 한국어로**, 사용자가 읽고 상황을 알 수 있게 쓴다.
- **빌드 확인**: 사용자의 서버가 실행 중이면 `bin/`이 잠긴다. `dotnet build tools/ScxTool -c Release -o <임시 폴더>`로 다른 곳에 빌드한다. 사용자의 서버를 끄지 않는다. 포트 5050은 사용자 전용.
- **커밋을 합치거나 다시 쌓기 전에** `git log main..HEAD`로 내 커밋만 있는지 확인한다.
- **테스트**: 계정·권한과 관련된 변경은 온라인 모드 테스트(`tests/api/online.test.cjs`)에 넣는다.

## 하지 않는 일

- 서버-맵 몫 파일 수정 ([server.md](server.md) 표)
- `client/` 수정, 시나리오 데이터와 세계관 문서 수정 (`docs/BRIEFING_GUIDE.md`는 콘텐츠 몫이지만, 브리핑 숫자 규칙을 바꾸는 작업에서는 총괄이 작업 파일에 허락을 적으면 함께 고친다)
- Supabase 테이블·버킷 생성, Cloud Run 환경 변수 변경, main push (총괄을 거쳐 사용자 확인)
