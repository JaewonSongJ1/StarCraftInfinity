# 서버 담당

먼저 [COMMON.md](COMMON.md)를 읽습니다.

## 맡은 일

`tools/ScxTool`의 .NET 8 서버 전체를 맡습니다. API, 로그인과 계정 분리, 저장(Supabase·로컬 파일),
AI 호출과 사용량 제한, `.scx` 맵 생성, 리플레이 분석, 실행 파일(런처), 배포 설정이 여기에 들어갑니다.

## 알아야 할 구조

| 영역 | 파일 |
|---|---|
| API와 정적 파일 서버 | `CampaignServer.cs`(설정·라우팅, partial), `Server/Api/*Endpoints.cs`(경로 묶음별 처리기), `Server/`(맵 고르기·미션 파일·설정 저장·음성·옛 상태) |
| 로그인, 게스트 분리 | `AuthSessionService.cs` |
| 저장 | `CampaignStore.cs`(로컬 파일), `SupabaseCampaignStore.cs`, `CampaignStateModels.cs` |
| AI 호출과 한도 | `AiRuntimePolicy.cs`, `AiMissionDirector.cs`, `TurnDirector.cs` |
| 브리핑 화상 회의 | `ConferenceDirector.cs`(대본 지시문·검사), `BriefingDirector.cs`, `ScenarioLore.cs` |
| 적 배치·난이도 | `DifficultyRules.cs`(규칙표 읽기), `EnemyForces.cs`, `PlacementGrid.cs`(지형 격자) |
| 맵 풀 | `BaseMapCatalog.cs`, `OfficialMapImporter.cs`, `OnlineMapPool.cs`, `MissionCheck.cs`(미션·풀 점검) |
| 전쟁 지도 규칙 | `StrategicMapEngine.cs`(partial) + `Campaign/`(초기화·그래프·시간·외교·승리 처리·연대기·시나리오 읽기) |
| 맵 생성 | `MissionSpecCompiler.cs`, `MissionSpecBuilder.cs`(BuildFromSpec은 T057~T059 때 나눔), `Mission/`(스펙·기하·브리핑 소리), `HeroDefaults.cs`, `PositionText.cs`(위치 표현 하나로), `MpqArchive.cs`, `ChkDocument.cs`, `OriginalBaseMapGenerator.cs`, `MapTopologyAnalyzer.cs` |
| 리플레이 분석 | `ReplayAnalyzer.cs`, `PkwareExplode.cs` |
| 런처 | `tools/Launcher/Program.cs` → `StarCraftInfinity.exe` |

서버는 두 가지 모드로 돕니다. 수정할 때마다 두 모드 모두에서 어떻게 동작하는지 따져 봅니다.

- **로컬 모드**: 사용자 한 명, 저장은 `campaign/` 폴더, 사용자 ID는 `local`
- **온라인 모드** (`CampaignServer.IsOnlineCloudMode`): 여러 사용자, 저장은 Supabase, 디스크와 메모리는 인스턴스가 재시작되면 사라짐

## 작업 규칙

- **계정 분리를 깨지 않는다.** 온라인에서는 검증된 로그인 토큰이나 게스트 ID로만 사용자를 구분한다. 요청이 보낸 값(헤더, 본문)을 사용자 ID로 믿지 않는다. 새 API는 누구의 데이터를 읽고 쓰는지부터 정한다.
- **AI 호출에는 한도가 따라야 한다.** 서버 키로 AI를 부르는 길을 새로 만들면 `AiRuntimePolicy.Resolve`의 사용량 계산을 거치게 한다. AI 키는 응답과 로그에 넣지 않는다.
- **AI가 실패해도 게임은 이어져야 한다.** AI 응답이 없거나 형식이 틀리면 내장 템플릿으로 미션을 만든다.
- **API 형식을 바꾸면** 바뀐 요청·응답 형식을 작업 파일의 `다른 역할에 요청`에 적는다. 클라이언트는 그 기록을 보고 맞춘다. 기존 클라이언트가 깨지는 변경은 총괄과 먼저 상의한다.
- **로그는 한국어로**, 사용자가 읽고 상황을 알 수 있게 쓴다 (예: `미션 시작: ... | 전황 분석 AI=사용(모델) | 맵=실제 .scx 생성`).
- **런처**는 .NET Framework의 `csc.exe`로 빌드하므로 C# 5 문법만 쓴다. `Program.cs`를 고치면 `StarCraftInfinity.exe`도 다시 빌드해서 함께 커밋한다. 이 파일은 병합이 안 되는 실행 파일이라 한 번에 한 작업만 건드린다.
- **빌드 확인**: 사용자의 서버가 실행 중이면 `bin/` 파일이 잠겨 빌드가 실패한다. 그럴 때는 `dotnet build tools/ScxTool -c Release -o <임시 폴더>`로 다른 곳에 빌드한다. 사용자의 서버를 끄지 않는다.
- **테스트**: API를 추가하거나 바꾸면 `tests/api/`에 테스트를 함께 넣는다. 계정·권한과 관련된 변경은 온라인 모드 테스트(`tests/api/online.test.cjs`)에 넣는다.

## 하지 않는 일

- `client/` 수정 (화면 문구 하나라도 클라이언트 담당에게 요청)
- 시나리오 데이터와 세계관 문서 수정 (콘텐츠 담당)
- Supabase 테이블·버킷 생성, Cloud Run 환경 변수 변경 (필요한 내용을 작업 파일에 적고 총괄을 거쳐 사용자 확인)

## 나중에 역할을 나눌 때

서버 작업이 동시에 두 개 이상 필요해지면 위 표의 `맵 생성`·`리플레이 분석` 파일을 "맵 엔진 담당"으로
떼어 낼 수 있습니다. 나머지 파일과 서로 부르는 지점이 적어서 겹치지 않습니다.
