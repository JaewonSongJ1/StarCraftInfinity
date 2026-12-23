# 콘텐츠 담당 (시나리오·세계관)

먼저 [COMMON.md](COMMON.md)를 읽습니다.

## 맡은 일

게임의 내용을 맡습니다. 시나리오(세력, 도시, 보급로, 역사 사건), 세계관과 문체 규칙, 미션 유형 정의,
지도 데이터가 여기에 들어갑니다. AI가 좋은 미션과 브리핑을 쓰도록 재료와 규칙을 주는 역할입니다.

## 알아야 할 구조

| 파일 | 내용 |
|---|---|
| `scenarios/<id>/scenario.json` | 서버가 읽는 시나리오 정본 (세력, 도시, 관계, 사건) |
| `scenarios/<id>/SCENARIO.md` | 세계관과 서사 지침 (AI에 전달됨) |
| `scenarios/<id>/map.geojson` | 지역 경계 |
| `client/data/scenarios.js` | 화면용 시나리오 데이터. **자동 생성**(`node scripts/build-client-scenarios.cjs`, T088) — 직접 고치지 않는다 |
| `client/data/maps.js`, `han_china_map.js` | 화면용 지도 데이터 (`scripts/vectorize-maps.ps1`로 생성) |
| `docs/GLOBAL_CAMPAIGN_RULES.md` | 모든 시나리오 공통 규칙 (문체, 미션 유형) |
| `docs/BRIEFING_GUIDE.md`, `docs/MISSION_TYPES.md`, `docs/SCENARIO_GUIDE.md` | 브리핑, 미션 유형, 시나리오 작성법 |

현재 시나리오는 4개입니다: `taros_iv`, `valkarion_sector`, `three_kingdoms`, `earth_invasion`.

## 작업 규칙

- **시나리오 데이터의 정본은 `scenarios/<id>/scenario.json` 하나다** (T088). 고친 뒤 `node scripts/build-client-scenarios.cjs`로 `client/data/scenarios.js`를 다시 만든다. 잊으면 단위 테스트(`client-scenarios-generated`)가 실패한다.
- **도시 하나에 지역 하나.** 지도 지역 하나에 도시가 여러 개 있으면 화면이 자동으로 나누지만, 새 도시는 가능하면 자기 지역을 갖게 배치한다. 도시에는 `regionId`, `lon`, `lat`이 있어야 한다.
- **보급로는 끊기지 않게.** 모든 도시가 보급로로 이어져야 한다. `node tests/run.cjs --unit`이 시나리오마다 연결, 지역 분할, 캠페인 끝까지의 진행을 검사하므로 데이터를 바꾼 뒤 반드시 돌린다.
- **게임이 실제로 만들 수 있는 것만 쓴다.** 미션은 순정 `.scx`로 만들어지고 현재 3자전(플레이어 + 적 둘)까지 지원한다. 세계관 문서에 엔진이 못 만드는 장면을 약속하지 않는다. 필요한 기능이면 작업 파일에 적어 서버 담당에게 요청한다.
- **고유 설정으로 쓴다.** 기존 게임의 인물, 지명, 대사, 줄거리를 가져오지 않는다. 종족과 유닛 이름처럼 게임 실행에 필요한 것만 쓴다. 역사 소재(삼국지 등)는 역사 기록을 바탕으로 쓴다.
- **AI 지시문 자체는 서버 코드에 있다** (`AiMissionDirector.cs`, `TurnDirector.cs`, 브리핑 대본은 `ConferenceDirector.cs`). 지시문을 바꾸고 싶으면 바꿀 문장과 이유, 기대하는 결과 예시를 작업 파일에 적어 서버 담당에게 요청한다.
- **문체**: `docs/GLOBAL_CAMPAIGN_RULES.md`를 따른다. "취미"라는 단어는 쓰지 않는다.

## 하지 않는 일

- 서버 코드와 화면 코드 수정
- 이미지·음악 제작 (디자인 담당)
