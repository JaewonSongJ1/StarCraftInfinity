# 서버-맵 담당

먼저 [COMMON.md](COMMON.md)를 읽습니다.

서버(`tools/ScxTool`)는 2026-12-23부터 두 역할이 나눠 맡습니다 (사용자 결정).

- **서버-맵** (이 문서, 세션 "StarCraftInfinity 서버 AI", 작업 폴더 `StarCraftInfinity-wt/server`): `.scx` 맵 만들기, 맵 풀·지형 층, 적 배치·난이도, 미션 점검, 리플레이 분석, 런처
- **서버-AI** ([server-ai.md](server-ai.md), 세션 "StarCraftInfinity 서버 AI 2", 작업 폴더 `StarCraftInfinity-wt/server-ai`): AI 호출·프롬프트, 브리핑 대본과 브리핑 트리거, 세계 정세, API·로그인·저장, 전쟁 지도 규칙, 배포 설정

## 맡은 파일

| 영역 | 파일 |
|---|---|
| 미션 맵 만들기 | `MissionSpecCompiler.cs`, `MissionSpecBuilder.cs`, `Mission/`(스펙·기하·지형 층 배치), `MpqArchive.cs`, `ChkDocument.cs`(브리핑 액션 부분 제외), `MapPreview.cs`, `MapTopologyAnalyzer.cs`, `HeroDefaults.cs` |
| 지형 층 | `TerrainLayers.cs`, `TerrainLayersTool.cs`, `PlacementGrid.cs`, `tools/layers-compare.cjs`, `docs/TERRAIN_LAYERS_V2.md` |
| 적 배치·난이도 | `DifficultyRules.cs`(규칙표 읽기), `EnemyForces.cs` |
| 맵 풀 | `BaseMapCatalog.cs`, `OfficialMapImporter.cs`, `OnlineMapPool.cs`, `Server/BaseMapPicker.cs`, `Server/MissionFiles.cs`, `MissionCheck.cs`(미션·풀 점검), `base_maps/**` |
| 리플레이 분석 | `ReplayAnalyzer.cs`, `PkwareExplode.cs` |
| 런처 | `tools/Launcher/**`, `StarCraftInfinity.exe` |
| 테스트 | `tests/api/` 안의 맵·배치·층·풀·리플레이 테스트 |

## 서버-AI와 함께 쓰는 파일 (충돌 주의)

- `ChkDocument.cs`: 브리핑 액션(`Briefing*` 함수, MBRF)은 서버-AI 몫, 나머지(유닛·트리거·지형)는 서버-맵 몫.
- `Program.cs`(명령 목록): 두 역할 모두 새 명령을 **덧붙이기만** 한다. 기존 명령을 고치거나 지우려면 작업 파일에 적고 총괄과 상의.
- `MissionSpecBuilder.cs`가 부르는 브리핑 쪽 함수(`BriefingDirector`, `ConferenceDirector`)의 시그니처를 바꿔야 하면 상대 역할에게 요청한다.
- 위 표에 없는 파일을 고쳐야 하면 먼저 [server-ai.md](server-ai.md)의 표를 확인하고, 상대 몫이면 `다른 역할에 요청`에 적는다.

## 알아야 할 것

서버는 두 가지 모드로 돕니다. 수정할 때마다 두 모드 모두에서 어떻게 동작하는지 따져 봅니다.

- **로컬 모드**: 사용자 한 명, 저장은 `campaign/` 폴더, 맵 풀은 로컬(공식 풀은 `work/` 아래, 지형 층 `.layers` 포함)
- **온라인 모드** (`CampaignServer.IsOnlineCloudMode`): 맵 풀은 Supabase Storage, 지형 층 파일이 없으면 예전 배치 방식

## 작업 규칙

- **맵 파일**: 기본 맵(`base_maps/original/`)과 테스트용 맵은 저장소에 둔다(사용자 결정 2026-12-24, T125). 전체 맵 풀은 `work/base_maps/`와 Supabase Storage에 둔다. Blizzard 타일셋 원본(cv5·vf4)은 저장소 밖(`work/`)에 둔다. 원본 zip은 고치지 않고, 사용자 실험 폴더(`StarCraftInfinity-MapGenerator`)의 스크립트는 실행하지 않는다.
- **확인용 맵**은 `C:\Users\jaewon.song\Documents\StarCraft\Maps\T###_test\`에 넣고 `README.txt`에 볼 것을 적는다.
- **시험 맵에는 화면 위에 경과 시간을 띄운다**(사용자 요청 2026-12-26). 실제 미션에는 넣지 않는다.
- **트리거로 만들기 전에 빈자리인지 먼저 확인한다**(사용자 요청 2026-12-26). Create Unit이 실패하면 게임 화면에 오류가 뜨므로, 확인 없이 만들거나 성공할 때까지 되풀이하지 않는다.
- **풀 전체 점검**: 배치·생성 규칙을 바꾸면 공식 풀 2,260미션 전·후 수치를 작업 기록에 표로 남긴다.
- **런처**는 .NET Framework의 `csc.exe`로 빌드하므로 C# 5 문법만 쓴다. `Program.cs`를 고치면 `StarCraftInfinity.exe`도 다시 빌드해서 함께 커밋한다. 이 파일은 병합이 안 되는 실행 파일이라 한 번에 한 작업만 건드린다.
- **빌드 확인**: 사용자의 서버가 실행 중이면 `bin/` 파일이 잠겨 빌드가 실패한다. 그럴 때는 `dotnet build tools/ScxTool -c Release -o <임시 폴더>`로 다른 곳에 빌드한다. 사용자의 서버를 끄지 않는다.
- **커밋을 합치거나 다시 쌓기 전에** `git log main..HEAD`로 내 커밋만 있는지 확인한다.
- **로그는 한국어로**, 사용자가 읽고 상황을 알 수 있게 쓴다.

## 하지 않는 일

- 서버-AI 몫 파일 수정 ([server-ai.md](server-ai.md) 표)
- `client/` 수정, 시나리오 데이터와 세계관 문서 수정
- Supabase 업로드, Cloud Run 설정 변경 (필요한 내용을 작업 파일에 적고 총괄을 거쳐 사용자 확인)
