---
name: scenario-authoring
description: StarCraft Infinity의 시나리오(scenarios/<id>/)를 만든다. 세계관·세력·인물·줄거리 얼개를 받아 새 시나리오를 만들거나, 기존 시나리오를 규격에 맞게 고칠 때 쓴다. 폴더와 파일, 세력·지도, 인물, 미션 흐름·배신 세력, 브리핑 말투를 순서대로 채우고 검사 스크립트로 확인한다.
---

# 시나리오 만들기

세계관·인물·줄거리 얼개를 받아 이 프로젝트 규격의 시나리오 폴더 `scenarios/<id>/`를 만든다.
규격은 이 파일에 옮겨 적지 않았다. 각 단계에서 가리키는 문서를 읽고 따른다. 단계별로 볼 곳과 자주 틀리는 점은 [reference.md](reference.md)에 있다.

## 1. 받을 것과 물어볼 것

받을 것: 세계관(무대, 시대, 분위기), 세력과 종족(Terran / Zerg / Protoss), 주요 인물, 줄거리 얼개(시작 → 중반 → 끝), 브리핑 분위기.

빠졌으면 만들기 전에 묻는다. 다만 아래 기본값으로 정해도 되는 것은 기본값을 쓰고 무엇을 정했는지 알린다.

| 빠진 것 | 묻는가 | 기본값 |
| :--- | :--- | :--- |
| 무대·세력 구도 | 묻는다 | — |
| 플레이어가 고를 수 있는 종족 | 묻는다 | — |
| 시나리오 id | 아니다 | 무대 이름의 영어 소문자_밑줄 (예: `taros_iv`) |
| 미션 수 | 아니다 | `[5, 10, 15, 20]` |
| 브리핑 방식 | 아니다 | SF는 `video`(화상 회의), 역사물은 `in_person` |
| 지도 | 아니다 | 새 지도가 없으면 기존 지도 모양(`mapBackdrop.geoKey`)을 빌리고 그렇다고 알린다 |
| 상태 | 아니다 | `draft`(시험판). 정식(`active`)은 사람이 정한다 |
| 순서(`order`) | 아니다 | 마지막 시험판 다음. 개발 중 시나리오가 뒤에 있으면 그 `order`를 하나씩 민다(reference.md) |
| 지은이(`author`) | 아니다 | 기존 시나리오와 같은 형식 `"Jaewon Song · Co-developed with Claude"` |
| 영웅 목록(`heroes`) | 아니다 | 세력 지도자 몇 명(SCENARIO_GUIDE ④) |
| 시작 판도(`startLayout`) | 아니다 | 종족 시나리오는 `{ "vary": true, "note": "…" }`(새 캠페인마다 시작 땅이 바뀜, 기본 규칙). 역사처럼 판도가 정해진 이야기는 넣지 않는다 |

## 2. 만드는 순서

각 단계 끝에 검사를 돌려도 된다(4절). 기존 시나리오 `scenarios/taros_iv/`가 가장 작은 완성 예시다. 필드 이름과 형식은 기존 시나리오와 똑같이 쓴다.

1. **폴더와 파일**: `scenarios/<id>/`에 `scenario.json`, `SCENARIO.md`. 지도는 `client/data/maps.js`의 것을 `mapBackdrop.geoKey`로 고른다(폴더에 지도 파일을 두지 않는다).
   - 기준: `docs/SCENARIO_GUIDE.md` 머리말(폴더 구조)과 ①, 2절 템플릿.
2. **세력·지도**: `factions`, `playerFactionId`, `nodes`, `routes`, `territoryMap`, `startLayout`, `mapBackdrop`, `diplomacyDefaults`.
   - 기준: SCENARIO_GUIDE ②③⑥⑧⑩, 시작 판도는 ③의 "시작 판도".
   - 지켜야 할 것: 종족마다 고를 수 있는 세력은 하나, 도시 하나에 지역 하나, 모든 도시가 보급로로 이어짐, 지도에 있는 지역 id만 씀.
   - `startLayout`을 쓰면 시작 땅이 캠페인마다 바뀐다. 도시 이름·설명과 이야기에 "누가 어디를 가졌다"를 적지 않고, 규칙은 꼭 필요한 것만 둔다.
3. **인물**: `briefingCast`(종족별 부관, 세력별 회의 인물), 세력의 `playerCharacter`·`fieldHero`.
   - 기준: SCENARIO_GUIDE ⑪, `docs/BRIEFING_GUIDE.md` 1·2절, `scenarios/character_traits.json`.
4. **미션 흐름·배신 세력**: `raceStorylines`(종족별 목표·엔딩), 필요하면 `historicalEvents`·미리보기 문장, `chronicleCalendar`, `traitorFactions`(종족마다 1~2개).
   - 기준: SCENARIO_GUIDE ⑤⑫, `docs/MISSION_TYPES.md` 4·5절. 엔진이 만들 수 있는 미션만 약속한다(MISSION_TYPES 1·2절).
5. **브리핑 말투**: `briefingMedium`, `vocabulary`(use/avoid), 인물별 `speechStyle`·`speechRegister`·`traits`, `SCENARIO.md`의 서사 지침.
   - 기준: BRIEFING_GUIDE 1절, `docs/GLOBAL_CAMPAIGN_RULES.md` 2절(문체).
6. **화면용 파일과 검사**: `node scripts/build-client-scenarios.cjs`로 `client/data/scenarios.js`를 다시 만들고 검사한다(4절).

## 3. 꼭 지킬 규칙

- **원작 이름**: 원작 인물·집단과 이름이 **완전히 같을 때만** 바꾼다. 비슷한 느낌의 이름은 괜찮다. 원작 인물 초상화 번호(16, 20, 75, 77, 79, 87, 151)는 쓰지 않는다. (GLOBAL_CAMPAIGN_RULES 1-1)
- **Blizzard 자산·원문 금지**: 공식 맵 파일, 미션 이름, 대사, 브리핑 원문, 배치 좌표를 옮기지 않는다. 종족·유닛 이름처럼 게임 실행에 필요한 것만 쓴다.
- **"취미"라는 단어를 쓰지 않는다.**
- **필드 이름·형식은 기존 시나리오 그대로**: 새 필드를 지어내지 않는다. 서버는 모르는 필드를 무시하지만, 아는 필드의 형식이 틀리면(숫자 자리에 문자열 등) 시나리오를 통째로 못 읽는다.
- **플레이어 호칭은 직함만**: `playerCharacter.addressForms`에는 직함 하나만 적는다(예: `["사령관"]`). 플레이어를 이름으로 부르지 않는다.
- **`client/data/scenarios.js`는 손으로 고치지 않는다**: 정본은 `scenario.json` 하나다.
- **문서와 실제 파일이 어긋나면**: 기존 시나리오 파일과 서버 모델(`tools/ScxTool/CampaignStateModels.cs`)을 믿고, 문서(SCENARIO_GUIDE 등, 콘텐츠 소유)를 고친다. 서버·화면 코드는 고치지 않는다.

## 4. 검사

```
node .claude/skills/scenario-authoring/check-scenario.cjs scenarios/<id>
node .claude/skills/scenario-authoring/check-scenario.cjs --all
node tests/run.cjs --unit
```

- 검사 스크립트는 문제를 한 줄에 하나씩 낸다. "오류"는 고쳐야 하고(종료 코드 1), "경고"는 의도한 것인지 확인한다.
- 잡는 것: 필수 파일·필드, 서버가 읽는 필드의 형식, `startLayout`의 세력·종족·태그 참조와 `count`, 세력 수·종족 값, id 중복, 존재하지 않는 세력·도시·지역 참조, 끊긴 보급로, 원작 이름, 금지 초상화, 인물 특성 목록, `traitorFactions` 형식, 이름이 든 호칭, "취미", `scenarios.js`가 최신인지.
- 잡지 못하는 것: 이야기의 질, 문체, 역사 고증, 엔진이 만들 수 없는 장면. 이것은 문서를 보고 직접 확인한다.
- `node tests/run.cjs --unit`은 생성된 `scenarios.js`의 모든 시나리오에 대해 지역 분할과 캠페인 끝까지의 진행을 시험한다. 저장소에 넣을 시나리오라면 `node tests/run.cjs`까지 통과시킨다.
- 새 시나리오를 넣었을 때 다른 역할 소유의 테스트가 실패하면(예전 T129의 시나리오 수 고정처럼) 직접 고치지 말고 작업 기록의 "다른 역할에 요청"에 적는다.
- 저장소 밖(임시 폴더)에서 만든 시나리오는 검사 스크립트만 돌릴 수 있다. 단위 테스트는 저장소 `scenarios/`에 넣고 생성 스크립트를 돌린 뒤에 된다.
