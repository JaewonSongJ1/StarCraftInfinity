# 타로스-IV 전선 (무한 동적 캠페인)

스타크래프트: 리마스터용 **AI 던전 마스터 기반 무한 캠페인**입니다.
매 미션을 플레이하고 나면 **리플레이가 자동 저장**(`Documents\StarCraft\Maps\Replays\LastReplay.rep`)되므로, **수동으로 리플레이를 저장할 필요 없이** *"다 깼어"*라고만 말씀해 주셔도 됩니다!

## 폴더 구조
- `campaign/campaign_state.json` — 행성 판도, 3종족 세력력, 영웅 생사, 해금 보너스, 히스토리
- `campaign/replays/` — 분석된 `.rep` 및 `.analysis.json` 보관소
- `output/` — 생성된 `.scx` 미션 파일 출력 위치
- `C:\Program Files (x86)\StarCraft\Maps\TarosIV_Campaign\` — 실제 게임 플레이용 배포 폴더
- `tools/ScxTool/` — `.scx` 빌더 & `.rep` 분석 도구 (.NET 8)

## 플레이 루프
1. 스타크래프트 리마스터 → **싱글 플레이 → 확장팩 → 사용자 지정 게임 → `TarosIV_Campaign` → `유즈맵`**
2. 미션 종료 후 채팅으로 *"다 깼어, 다음 미션 만들어줘"* 입력
3. AI가 `LastReplay.rep` 자동 분석 → 판도 갱신 → 다음 미션 `.scx` 생성 및 자동 배포!
