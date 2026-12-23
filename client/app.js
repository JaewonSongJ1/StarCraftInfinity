// StarCraft Infinity — Complete User Flow Client
// Splash -> Main Menu -> Scenario Select (+ Save Detection Modal) -> Intro -> War Room (Left Sidebar: Map / Heroes)

let activeScreen = "splash";
let activeScenarioId = window.SCENARIOS[0].id;
let activeWrTab = "map";
let selectedNodeId = null;

// --- I18N (Common UI only; scenario/mission content remains in its native language) ---
const LANG_KEY = "sc_infinity_lang_v1";
const I18N = {
  ko: {
    locale_tag: "koKR",
    fan_badge: "UNOFFICIAL FAN CAMPAIGN ENGINE",
    legal_disclaimer: "본 프로젝트는 Blizzard Entertainment와 무관한 비공식 팬 프로젝트이며, StarCraft의 상표권과 저작권은 Blizzard Entertainment에 있습니다.",
    ai_disclosure: "본 서비스의 시나리오 분석, 미션 브리핑, 일러스트 등 주요 콘텐츠는 생성형 AI를 활용하여 제작되었습니다.",
    menu_scenarios: "시나리오 선택",
    menu_scenarios_sub: "동적 캠페인 작전 개시",
    menu_exit: "나가기",
    menu_exit_sub: "클라이언트 및 서버 종료",
    menu_about: "소개",
    menu_settings: "환경 설정",
    menu_community: "커뮤니티",
    menu_donation: "도네이션",
    exit_confirm_title: "프로그램 종료",
    exit_confirm_text: "종료하시겠습니까?",
    shutdown_title: "StarCraft Infinity 종료됨",
    shutdown_text: "클라이언트와 로컬 서버가 종료되었습니다. 이 브라우저 탭을 닫으셔도 됩니다.",
    about_title: "StarCraft Infinity 소개",
    about_to_main: "메인으로 [Esc]",
    about_prev: "◀ 이전",
    about_next: "다음 ▶",
    about_done: "완료 ▶",
    about_s1_kicker: "01 · AI CAMPAIGN ENGINE",
    about_s1_title: "AI 기반 싱글 캠페인 자동 생성",
    about_s1_desc: "StarCraft Infinity 는 StarCraft Brood War 의 싱글 캠페인을 AI 기반으로 자동으로 생성하여 플레이할 수 있도록 디자인되었습니다.",
    about_s2_kicker: "02 · INFINITE WAR STORY",
    about_s2_title: "선택이 만드는 무한한 전쟁",
    about_s2_desc: "미리 설정된 세계관과 시나리오 속에서, 플레이어는 자신의 선택에 따라 전혀 새로운 스토리로 전쟁을 수행해 나갈 수 있습니다. 원한다면 무한히 말이죠!",
    about_s3_kicker: "03 · HERO PROGRESSION",
    about_s3_title: "전장을 지배하는 성장형 영웅",
    about_s3_desc: "영웅 시스템이 있는 시나리오에서는 강력한 영웅 유닛을 육성할 수 있습니다. 미션을 거듭하며 더욱 강력해지는 영웅 유닛으로 전장의 판도를 바꿔보세요.",
    select_title: "시나리오 선택",
    select_download: "유저 시나리오 다운로드",
    select_download_sub: "커뮤니티 제작 시나리오 팩 내려받기 ↗",
    select_back: "뒤로 [Esc]",
    select_refresh: "새로고침",
    select_play: "플레이 [Enter]",
    select_reset: "시나리오 리셋",
    badge_in_progress: "진행 중",
    badge_completed: "진행 완료",
    badge_new: "신규",
    badge_in_development: "(개발중)",
    scenario_in_dev_tip: "아직 개발 중인 시나리오라 새로 시작할 수 없습니다.",
    scenario_in_dev_tip_continue: "개발 중인 시나리오입니다. 진행 중인 저장은 이어서 할 수 있지만 새로 시작할 수는 없습니다.",
    kind_generative: "생성형",
    kind_fixed: "고정형",
    kind_generative_full: "생성형 시나리오",
    kind_fixed_full: "고정 시나리오",
    meta_kind: "유형",
    meta_factions: "세력 수",
    meta_factions_val: "{n}개 세력",
    meta_heroes: "영웅 수",
    meta_heroes_val: "{n}명",
    meta_progress: "진행 상태",
    meta_saved: "진행 중",
    meta_completed: "진행 완료",
    meta_unstarted: "미시작",
    intro_start: "작전 개시 ▶",
    wr_tab_map: "시나리오 지도",
    wr_tab_heroes: "영웅",
    wr_tab_chronicle: "전쟁 연대기",
    wr_tab_settings: "시나리오 설정",
    chronicle_title: "전쟁 연대기",
    diplomacy_heading: "세력 외교 관계",
    effects_heading: "활성 캠페인 효과",
    choices_heading: "플레이어 선택 원장",
    war_history_heading: "전쟁 연대기",
    wr_settings_title: "시나리오 설정",
    voice_opt_label: "미션 브리핑 음성 생성하기",
    voice_opt_tooltip: "인게임 미션 브리핑 창에서 텍스트와 함께 음성을 생성할지 결정하는 옵션입니다. 음성 생성하기를 선택하면 미션 생성 시간이 좀더 걸립니다.",
    toast_reset_done: "기존 세이브/미션 파일을 삭제하고 처음부터 시작합니다.",
    wr_back: "← 시나리오 목록",
    wr_main_menu: "← 메인 메뉴",
    wr_switch_race: "플레이 종족 변경",
    switch_race_kicker: "TACTICAL REASSIGNMENT",
    switch_race_select_label: "변경 종족 선택",
    switch_race_current_tag: "현재 종족",
    switch_race_desc: "현재 시나리오 진행 상황에서 종족을 바꾸어 플레이하실 수 있습니다.",
    switch_race_reset_warn: "종족을 변경하면 미션 진행 개수는 초기화됩니다.",
    switch_race_apply: "종족 적용 및 미션 생성 ▶",
    switch_confirm_same: "계속 {faction}({race})으로 플레이 하시겠습니까?",
    switch_confirm_change: "{faction}({race})으로 변경하여 플레이 하시겠습니까?",
    flashpoint_label: "격전지",
    insp_status: "상태",
    insp_threat: "위협",
    insp_terrain: "지형",
    insp_region_label: "지역 정보",
    insp_owner_prefix: "현재 지배 세력",
    insp_mission_preview_label: "미션 개요",
    ending_missions_won: "승리 {n}회",
    insp_complete_kicker: "캠페인 완료",
    insp_complete_victor: "승리 세력",
    insp_complete_result_label: "전역 결과",
    insp_complete_missions: "치른 미션",
    insp_complete_missions_value: "{n}개 (승리 {w}회)",
    insp_complete_territory: "지배 지역",
    insp_complete_next_label: "다음 캠페인",
    insp_complete_next_text: "더 이상 공격할 도시가 없어 이 캠페인은 끝났습니다. 다른 시나리오를 고르거나, 시나리오 선택 화면에서 이 시나리오를 초기화하면 처음부터 다시 시작할 수 있습니다.",
    insp_complete_to_select: "시나리오 선택으로",
    toast_conquest_no_next: "정복을 마친 캠페인이라 다음 미션이 없습니다.",
    mission_banner_title: "미션이 생성되었습니다.",
    how_to_play_label: "플레이 방법",
    how_to_play_tip: "StarCraft 를 실행하고 싱글 플레이 > 브루드 워 > 사용자 지정 플레이에 들어간 다음, {folder} 폴더에서 {file} 를 선택하세요.",
    mission_banner_default: "게임에서 승리한 뒤 아래 '전장 상황 업데이트' 버튼을 눌러주세요.",
    mission_banner_created: "게임에서 승리한 뒤 아래 '전장 상황 업데이트' 버튼을 눌러주세요.",
    clock_prefix: " · 시작: {clock}",
    btn_download_scx: ".scx 다운로드",
    btn_upload_rep: ".rep 업로드",
    btn_update_battlefield: "전장 상황 업데이트",
    btn_debug_win: "해당 게임 승리",
    btn_next_mission: "다음 미션 생성",
    stat_kills: "누적 킬수",
    hero_kia_label: "후송됨",
    hero_evac_note: "영웅은 사망하지 않습니다. 치명적인 피해를 입을 경우 후방으로 후송되어 해당 미션에서는 더 이상 활약할 수 없고, 다음 미션에서 다시 등장합니다.",
    insp_battlefront: "전선 유형",
    bf_interior_cleanup: "세력권 내부 잔당 소탕",
    bf_border_clash: "접경 지역 공방전",
    bf_three_way: "3종족 교차 결전",
    map_origin_tip: "공격 출발 도시 (선택 불가)",
    toast_battlefield_updated: "전장 상황이 업데이트되었습니다. 지도에 표시된 전장 중 다음 전장을 선택한 뒤 '다음 미션 생성' 버튼을 눌러주세요.",
    toast_generating: "{race} 미션 생성 중...",
    heroes_title: "영웅 현황",
    heroes_count: "{n}명",
    stat_hp: "HP",
    stat_armor: "방어",
    stat_damage: "공격",
    continue_title: "진행중인 시나리오",
    continue_text: "진행중인 시나리오가 있습니다. 계속 진행하시겠습니까?",
    completed_title: "완료된 시나리오",
    completed_text: "완료된 시나리오가 있습니다. 결과를 확인하시겠습니까?",
    reset_scenario_title: "시나리오 리셋",
    reset_scenario_text: "[{name}] 시나리오의 진행 기록, 지도 점령 상태, 생성된 미션과 리플레이 데이터를 모두 초기화하시겠습니까?",
    toast_scenario_reset: "[{name}] 시나리오 데이터가 깨끗하게 초기화되었습니다.",
    overwrite_title: "시나리오 덮어쓰기",
    overwrite_text: "기존 시나리오를 덮어쓰고 처음부터 시작하시겠습니까?",
    race_select_label: "시작 종족 선택",
    race_select_tooltip: "시나리오를 시작할 종족을 선택합니다. 종족은 시나리오 진행 중간에도 변경할 수 있습니다.",
    race_terran: "테란",
    race_zerg: "저그",
    race_protoss: "프로토스",
    mission_count_label: "미션 개수를 선택해 주세요.",
    mission_count_locked_label: "이 시나리오의 미션 개수는 정해져 있습니다.",
    settings_required: "필수",
    maps_gate_title: "StarCraft Maps 폴더 연결",
    maps_gate_title_local: "StarCraft Maps 폴더를 찾을 수 없음",
    maps_gate_text_connect: "미션을 만들기 전에 이 PC에 StarCraft가 있는지 확인해 주세요. StarCraft의 Maps 폴더(보통 문서\\StarCraft\\Maps)를 연결하면 미션(.scx)이 바로 저장되고 리플레이도 자동으로 읽어 옵니다. StarCraft가 없는 PC라면 수동으로 진행할 수 있습니다. 이때 .scx가 다운로드되므로 StarCraft가 있는 PC의 Maps 폴더로 직접 옮기고, 리플레이도 직접 올려야 합니다.",
    maps_gate_text_reauth: "연결해 둔 Maps 폴더의 사용 권한이 만료되었습니다. 권한을 다시 허용하면 미션(.scx)이 바로 저장됩니다. 수동으로 진행할 수도 있습니다 (.scx 다운로드 후 직접 옮기기).",
    maps_gate_text_unsupported: "이 브라우저는 Maps 폴더 연결을 지원하지 않습니다 (Chrome·Edge에서 지원). 수동으로 진행하면 미션(.scx)이 다운로드되므로 StarCraft의 Maps 폴더로 직접 옮기고, 게임을 마친 뒤 리플레이(LastReplay.rep)를 직접 올려 주세요.",
    maps_gate_text_local_missing: "환경 설정의 Maps 폴더가 이 PC에 없습니다. StarCraft가 설치되어 있다면 환경 설정에서 Maps 폴더 경로를 맞게 고쳐 주세요. 폴더가 준비될 때까지 미션을 만들지 않습니다.",
    maps_gate_not_maps_warn: "연결한 폴더 이름이 '{name}'입니다. StarCraft의 Maps 폴더가 맞나요? 다른 폴더에 저장하면 게임에서 미션이 보이지 않을 수 있습니다.",
    maps_gate_btn_connect: "Maps 폴더 연결",
    maps_gate_btn_reauth: "권한 다시 허용",
    maps_gate_btn_repick: "다른 폴더 선택",
    maps_gate_btn_continue: "이 폴더로 진행",
    maps_gate_btn_settings: "환경 설정 열기",
    maps_gate_btn_manual: "이 PC는 수동으로 진행",
    maps_gate_manual_set: "이 브라우저는 수동 진행으로 설정했습니다. 환경 설정에서 되돌릴 수 있습니다.",
    maps_gate_connected: "Maps 폴더 [{name}] 연결 완료. 미션을 생성합니다.",
    maps_manual_on: "이 브라우저는 수동 진행으로 설정되어 있습니다 (.scx를 직접 Maps 폴더로 옮김).",
    maps_manual_reset: "다시 묻기",
    maps_manual_reset_done: "다음 미션 생성 때 Maps 폴더 연결을 다시 묻습니다.",
    maps_local_found: "✓ 이 PC에서 Maps 폴더를 찾았습니다.",
    maps_local_missing: "✕ 이 경로에 Maps 폴더가 없습니다. 폴더를 맞게 지정해야 미션을 만들 수 있습니다.",
    maps_local_missing_bridge: "ⓘ 미션은 브라우저로 연결한 [{name}] 폴더에 저장됩니다. (위 경로는 서버가 이 PC에서 찾지 못했지만, 연결한 폴더를 쓰므로 미션을 만들 수 있습니다.)",
    toast_reset_bridge_removed: "시나리오를 초기화하고, 연결한 Maps 폴더에서 이 시나리오의 미션 파일 {n}개를 지웠습니다.",
    toast_reset_bridge_removed_folder: "시나리오를 초기화하고, 연결한 Maps 폴더에서 이 시나리오의 미션 파일 {n}개와 {folder} 폴더를 지웠습니다.",
    reset_bridge_title: "Maps 폴더의 미션 파일",
    reset_bridge_needs_reauth: "시나리오는 초기화했지만, 연결한 Maps 폴더의 사용 권한이 만료되어 이 시나리오의 미션 파일 {n}개를 지우지 못했습니다. 환경 설정에서 [권한 재승인]을 누른 뒤 직접 지우거나, 다음 초기화 때 다시 지웁니다.",
    reset_bridge_partial: "시나리오는 초기화했지만, 이 시나리오의 미션 파일 {n}개는 지우지 못했습니다 (다른 폴더에 저장됐거나 파일을 사용 중). 다음 초기화 때 다시 시도합니다.",
    reset_bridge_other_folder: "시나리오는 초기화했지만, 지금 연결된 폴더가 이 시나리오의 미션을 저장했던 폴더와 다르거나 같은 폴더인지 확인할 수 없어 미션 파일 {n}개를 지우지 않았습니다. 저장했던 폴더를 다시 연결하면 다음 초기화 때 지웁니다.",
    reset_bridge_not_connected: "시나리오는 초기화했지만, 이 브라우저가 Maps 폴더에 저장한 이 시나리오의 미션 파일 {n}개는 폴더가 연결되어 있지 않아 지우지 못했습니다. 폴더를 다시 연결하면 다음 초기화 때 지웁니다.",
    mission_count_tooltip: "시나리오의 엔딩을 보기까지 미션 개수를 선택합니다.",
    bgm_on: "BGM ON",
    bgm_off: "BGM OFF",
    sfx_on: "효과음 ON",
    sfx_off: "효과음 OFF",
    mc_option_n: "{n}개",
    mc_option_inf: "무한",
    mc_hint_n: "{n}개 미션을 모두 달성하면 해당 지역을 정복합니다.",
    mc_hint_inf: "끝없는 치열한 공방전 — 영토 상실 및 반란이 계속 발생합니다.",
    progress_n: "진행도: {done} / {target}",
    progress_inf: "전투: {done}회 · 무한",
    progress_conquered: "정복 완료 ({done} / {target})",
    event_expansion: "영토 확장: [{node}] 확보!",
    event_counterattack: "기습 상실: [{gain}] 확보, 하지만 [{loss}] 거점을 적에게 빼앗겼습니다!",
    event_rebellion: "내부 반란: [{gain}] 확보, 그러나 [{loss}]에서 반란이 일어나 상실했습니다!",
    event_ending: "지역 정복 완료! (승리 {target}회)",
    btn_yes: "예",
    btn_no: "아니오",
    btn_restart: "처음부터",
    settings_title: "환경 설정",
    settings_lang: "언어",
    settings_audio: "사운드",
    settings_install: "StarCraft 설치 경로",
    settings_maps: "Maps 폴더",
    settings_replays: "Replays 폴더",
    btn_reset: "기본값",
    btn_cancel: "취소",
    btn_save: "저장",
    info_title: "안내",
    btn_ok: "확인",
    info_community_title: "커뮤니티",
    info_community_text: "추후 GitHub Discussions / Discord 커뮤니티 페이지로 연결될 예정입니다.",
    donation_modal_title: "개발자 후원 · 도네이션",
    donation_modal_intro: "StarCraft Infinity는 개인 개발자가 비영리로 제작·운영하는 팬 프로젝트입니다. 보내주시는 자발적 후원은 서버 유지비와 지속적인 개발의 원동력이 됩니다.",
    donation_policy_head: "Blizzard 정책 준수 안내 (Custom Game Acceptable Use Policy & EULA)",
    donation_policy_1: "본 도네이션은 Blizzard Entertainment의 Custom Game Acceptable Use Policy(커스텀 게임 이용 정책) 및 EULA 정책을 엄격히 준수하는 대가 없는 순수 자발적 후원입니다.",
    donation_policy_2: "후원 여부와 무관하게 모든 이용자에게 100% 완전히 동일한 버전과 기능이 무료로 제공됩니다.",
    donation_policy_3: "후원자에게는 어떠한 인게임 혜택, 전용 유닛·시나리오, 선행 접속(Early Access) 등 대가성 특혜도 제공되지 않습니다.",
    donation_policy_4: "권리자(Blizzard Entertainment)의 요청이 있을 경우 후원 모금 및 링크는 즉시 중단됩니다.",
    donation_btn_open: "외부 후원 페이지 열기 ↗",
    donation_link_pending: "외부 후원 링크(Buy Me a Coffee / Ko-fi 등)는 정식 온라인 오픈과 함께 연결될 예정입니다. 따뜻한 응원에 감사드립니다.",
    btn_close: "닫기",
    info_download_title: "유저 시나리오 다운로드",
    info_download_text: "다른 제작자가 만든 시나리오를 내려받는 웹 페이지로 연결될 예정입니다. 다운로드 후 '새로고침'을 누르면 목록에 표시됩니다.",
    toast_exit: "타이틀 화면으로 돌아왔습니다.",
    toast_refreshed: "시나리오 목록을 새로고침했습니다.",
    toast_settings_saved: "환경 설정이 저장되었습니다.",
    toast_settings_save_fail: "서버 저장 실패",
    toast_need_exe: "StarCraftInfinity.exe 로 실행하면 리플레이 자동 분석 및 다음 미션 생성이 작동합니다.",
    toast_analyzing: "LastReplay.rep 분석 및 승리 여부 확인 중...",
    toast_analyze_fail: "리플레이 분석 실패",
    toast_checking_server_mode: "서버 연결 방식을 확인하는 중입니다...",
    toast_next_scenario_missing: "서버에서 이 시나리오({id})를 찾을 수 없어 다음 미션을 만들지 못했습니다. 시나리오 목록을 새로고침한 뒤 다시 시도해 주세요.",
    toast_next_done: "다음 미션 생성 완료!",
    toast_server_fail: "로컬 서버 연결 실패",
    auth_login_title: "계정 로그인 · 클라우드 세이브",
    auth_login_desc: "로그인하면 캠페인 진행 상황, 영웅 성장, 전쟁 연대기가 계정별로 안전하게 분리 저장됩니다.",
    auth_google_btn: "Google 계정으로 로그인",
    auth_dev_note: "현재 로컬 서버 모드입니다. 닉네임을 입력해 멀티유저 계정 분리 및 클라우드 세이브 흐름을 바로 테스트할 수 있습니다. (Supabase 환경 변수 연결 시 Google OAuth로 자동 전환)",
    auth_nickname_label: "사령관 닉네임",
    auth_dev_btn: "테스트 계정으로 로그인",
    auth_logout: "로그아웃",
    profile_title: "플레이어 프로필",
    splash_login_start: "로그인해서 시작하기",
    splash_login_help: "로그인을 하면 미션 진행 기록이 서버에 저장됩니다.",
    splash_start: "시작하기",
    splash_signed_in: "{name} 계정으로 로그인됨",
    settings_account: "계정",
    settings_account_guest_hint: "로그인을 하면 미션 진행 기록이 서버에 저장됩니다."
  },
  en: {
    locale_tag: "enUS",
    fan_badge: "UNOFFICIAL FAN CAMPAIGN ENGINE",
    legal_disclaimer: "This is an unofficial, non-commercial fan project not affiliated with Blizzard Entertainment. StarCraft is a trademark and copyright of Blizzard Entertainment.",
    ai_disclosure: "Key content in this service, including scenario analysis, mission briefings and illustrations, is created with generative AI.",
    menu_scenarios: "Select Scenario",
    menu_scenarios_sub: "Launch Dynamic Campaign",
    menu_exit: "Exit",
    menu_exit_sub: "Shut Down Client & Server",
    menu_about: "About",
    menu_settings: "Settings",
    menu_community: "Community",
    menu_donation: "Donate",
    exit_confirm_title: "Exit StarCraft Infinity",
    exit_confirm_text: "Are you sure you want to exit?",
    shutdown_title: "StarCraft Infinity Closed",
    shutdown_text: "The client and local server have shut down. You may now close this browser tab.",
    about_title: "About StarCraft Infinity",
    about_to_main: "Main Menu [Esc]",
    about_prev: "◀ Prev",
    about_next: "Next ▶",
    about_done: "Done ▶",
    about_s1_kicker: "01 · AI CAMPAIGN ENGINE",
    about_s1_title: "AI-Powered Campaign Generation",
    about_s1_desc: "StarCraft Infinity is designed to automatically generate single-player StarCraft: Brood War campaigns powered by AI.",
    about_s2_kicker: "02 · INFINITE WAR STORY",
    about_s2_title: "Your Choices, Endless War",
    about_s2_desc: "Within curated worlds and scenarios, your choices shape an entirely new war story every time — infinitely, if you wish!",
    about_s3_kicker: "03 · HERO PROGRESSION",
    about_s3_title: "Grow Heroes That Turn the Tide",
    about_s3_desc: "In scenarios featuring the hero system, you can raise powerful hero units. Grow stronger across missions and turn the tide of battle.",
    select_title: "Select Scenario",
    select_download: "Download User Scenarios",
    select_download_sub: "Browse community-made scenario packs ↗",
    select_back: "Back [Esc]",
    select_refresh: "Refresh",
    select_play: "Play [Enter]",
    select_reset: "Reset Scenario",
    badge_in_progress: "In Progress",
    badge_completed: "Completed",
    badge_new: "New",
    badge_in_development: "(In development)",
    scenario_in_dev_tip: "This scenario is still in development and cannot be started yet.",
    scenario_in_dev_tip_continue: "This scenario is in development. You can continue your save, but you cannot start it over.",
    kind_generative: "Generative",
    kind_fixed: "Fixed",
    kind_generative_full: "Generative Scenario",
    kind_fixed_full: "Fixed Scenario",
    meta_kind: "Type",
    meta_factions: "Factions",
    meta_factions_val: "{n}",
    meta_heroes: "Heroes",
    meta_heroes_val: "{n}",
    meta_progress: "Progress",
    meta_saved: "In Progress",
    meta_completed: "Completed",
    meta_unstarted: "New",
    intro_start: "Launch Operation ▶",
    wr_tab_map: "Scenario Map",
    wr_tab_heroes: "Heroes",
    wr_tab_chronicle: "War Chronicle",
    wr_tab_settings: "Scenario Settings",
    chronicle_title: "War Chronicle",
    diplomacy_heading: "Faction Diplomacy",
    effects_heading: "Active Campaign Effects",
    choices_heading: "Player Choices Ledger",
    war_history_heading: "War Chronicle",
    wr_settings_title: "Scenario Settings",
    voice_opt_label: "Generate mission briefing voice",
    voice_opt_tooltip: "Controls whether voice audio is generated alongside in-game briefing text. Enabling this increases mission generation time.",
    toast_reset_done: "Previous save/mission files deleted. Starting fresh.",
    wr_back: "← Scenarios",
    wr_main_menu: "← Main Menu",
    wr_switch_race: "Switch Playable Race",
    switch_race_kicker: "TACTICAL REASSIGNMENT",
    switch_race_select_label: "Select New Race",
    switch_race_current_tag: "CURRENT",
    switch_race_desc: "You can switch your playable race at any point during the current scenario.",
    switch_race_reset_warn: "Changing your race will reset your mission progress counter.",
    switch_race_apply: "Apply Race & Generate Mission ▶",
    switch_confirm_same: "Continue playing as {faction} ({race})?",
    switch_confirm_change: "Switch to {faction} ({race}) and continue the war?",
    flashpoint_label: "Flashpoint",
    insp_status: "Status",
    insp_threat: "Threat",
    insp_terrain: "Terrain",
    insp_region_label: "Region Info",
    insp_owner_prefix: "Controlling Faction",
    insp_mission_preview_label: "Mission Overview",
    ending_missions_won: "{n} wins",
    insp_complete_kicker: "Campaign Complete",
    insp_complete_victor: "Victor",
    insp_complete_result_label: "Campaign Result",
    insp_complete_missions: "Missions fought",
    insp_complete_missions_value: "{n} ({w} wins)",
    insp_complete_territory: "Regions held",
    insp_complete_next_label: "Next Campaign",
    insp_complete_next_text: "No city is left to attack, so this campaign is over. Pick another scenario, or reset this one on the scenario screen to start it again from the beginning.",
    insp_complete_to_select: "To Scenario Select",
    toast_conquest_no_next: "This campaign is already won, so there is no next mission.",
    mission_banner_title: "Mission Generated.",
    how_to_play_label: "How to Play",
    how_to_play_tip: "Launch StarCraft, go to Single Player > Brood War > Play Custom, open {folder}, and select {file}.",
    mission_banner_default: "After winning the game, click 'Update Battlefield' below.",
    mission_banner_created: "After winning the game, click 'Update Battlefield' below.",
    clock_prefix: " · Start: {clock}",
    btn_download_scx: "Download .scx",
    btn_upload_rep: "Upload .rep",
    btn_update_battlefield: "Update Battlefield",
    btn_debug_win: "Win This Game (Debug)",
    btn_next_mission: "Generate Next Mission",
    stat_kills: "Total Kills",
    hero_kia_label: "Evacuated",
    hero_evac_note: "Heroes never die. If a hero takes fatal damage, they are evacuated to the rear for the rest of that mission and return in the next mission.",
    insp_battlefront: "Battlefront",
    bf_interior_cleanup: "Interior Remnant Cleanup",
    bf_border_clash: "Border Clash",
    bf_three_way: "3-Way Junction",
    map_origin_tip: "attack origin (not selectable)",
    toast_battlefield_updated: "Battlefield updated! Click 'Generate Next Mission'.",
    toast_generating: "Generating {race} mission...",
    heroes_title: "Heroes",
    heroes_count: "{n}",
    stat_hp: "HP",
    stat_armor: "Armor",
    stat_damage: "Damage",
    continue_title: "Scenario In Progress",
    continue_text: "You have saved progress for this scenario. Would you like to continue?",
    completed_title: "Completed Scenario",
    completed_text: "You have a completed scenario. Would you like to view the results?",
    reset_scenario_title: "Reset Scenario",
    reset_scenario_text: "Reset all progress, conquered territory map, generated missions, and replay data for [{name}]?",
    toast_scenario_reset: "[{name}] scenario data has been completely reset.",
    overwrite_title: "Overwrite Scenario",
    overwrite_text: "Overwrite the existing scenario progress and start from the beginning?",
    race_select_label: "Select Starting Race",
    race_select_tooltip: "Choose the race to start the scenario with. You can change your race later during the campaign.",
    race_terran: "Terran",
    race_zerg: "Zerg",
    race_protoss: "Protoss",
    mission_count_label: "Select number of missions.",
    mission_count_locked_label: "This scenario has a set number of missions.",
    settings_required: "Required",
    maps_gate_title: "Connect StarCraft Maps Folder",
    maps_gate_title_local: "StarCraft Maps Folder Not Found",
    maps_gate_text_connect: "Before creating a mission, check that StarCraft is installed on this PC. Connect StarCraft's Maps folder (usually Documents\\StarCraft\\Maps) and missions (.scx) are saved there directly and replays are read automatically. On a PC without StarCraft you can continue manually: the .scx is downloaded, you move it into the Maps folder on a PC with StarCraft, and you upload the replay yourself.",
    maps_gate_text_reauth: "Access to the connected Maps folder has expired. Allow it again and missions (.scx) are saved there directly. You can also continue manually (download the .scx and move it yourself).",
    maps_gate_text_unsupported: "This browser cannot connect a Maps folder (Chrome and Edge can). If you continue manually, the mission (.scx) is downloaded: move it into StarCraft's Maps folder, and after the game upload the replay (LastReplay.rep) yourself.",
    maps_gate_text_local_missing: "The Maps folder in Settings does not exist on this PC. If StarCraft is installed, correct the Maps folder path in Settings. Missions are not created until the folder is found.",
    maps_gate_not_maps_warn: "The connected folder is named '{name}'. Is it StarCraft's Maps folder? Missions saved elsewhere may not appear in the game.",
    maps_gate_btn_connect: "Connect Maps Folder",
    maps_gate_btn_reauth: "Allow Again",
    maps_gate_btn_repick: "Choose Another Folder",
    maps_gate_btn_continue: "Use This Folder",
    maps_gate_btn_settings: "Open Settings",
    maps_gate_btn_manual: "Continue Manually on This PC",
    maps_gate_manual_set: "This browser is set to manual mode. You can change it in Settings.",
    maps_gate_connected: "Maps folder [{name}] connected. Creating the mission.",
    maps_manual_on: "This browser is set to manual mode (you move each .scx into the Maps folder yourself).",
    maps_manual_reset: "Ask Again",
    maps_manual_reset_done: "You will be asked to connect the Maps folder at the next mission.",
    maps_local_found: "✓ Maps folder found on this PC.",
    maps_local_missing: "✕ No Maps folder at this path. Set the correct folder to create missions.",
    maps_local_missing_bridge: "ⓘ Missions are saved to the folder you connected in the browser [{name}]. (The server could not find the path above on this PC, but missions can still be created because the connected folder is used.)",
    toast_reset_bridge_removed: "Scenario reset. Deleted {n} mission file(s) of this scenario from the connected Maps folder.",
    toast_reset_bridge_removed_folder: "Scenario reset. Deleted {n} mission file(s) of this scenario and the {folder} folder from the connected Maps folder.",
    reset_bridge_title: "Mission Files in the Maps Folder",
    reset_bridge_needs_reauth: "The scenario was reset, but access to the connected Maps folder has expired, so {n} mission file(s) of this scenario were not deleted. Click [Re-authorize] in Settings and delete them yourself, or they will be deleted at the next reset.",
    reset_bridge_partial: "The scenario was reset, but {n} mission file(s) of this scenario could not be deleted (saved in another folder, or in use). They will be tried again at the next reset.",
    reset_bridge_other_folder: "The scenario was reset, but {n} mission file(s) were not deleted because the folder connected now is not the folder this scenario's missions were saved to, or it could not be confirmed to be the same folder. Connect that folder again and they will be deleted at the next reset.",
    reset_bridge_not_connected: "The scenario was reset, but {n} mission file(s) this browser saved for it in the Maps folder were not deleted because the folder is not connected. Connect the folder again and they will be deleted at the next reset.",
    mission_count_tooltip: "Select how many missions to complete before reaching the scenario ending.",
    bgm_on: "BGM ON",
    bgm_off: "BGM OFF",
    sfx_on: "SFX ON",
    sfx_off: "SFX OFF",
    mc_option_n: "{n} Missions",
    mc_option_inf: "Infinite",
    mc_hint_n: "Complete all {n} missions to conquer this region.",
    mc_hint_inf: "Endless fierce war — territories can be lost to attacks or rebellions.",
    progress_n: "Progress: {done} / {target}",
    progress_inf: "Battles: {done} · Infinite",
    progress_conquered: "Conquered ({done} / {target})",
    event_expansion: "Expanded: Captured [{node}]!",
    event_counterattack: "Counterattack: Captured [{gain}], but lost [{loss}] to rivals!",
    event_rebellion: "Rebellion: Captured [{gain}], but [{loss}] rebelled and was lost!",
    event_ending: "Region Conquered! ({target} wins)",
    btn_yes: "Yes",
    btn_no: "No",
    btn_restart: "Restart",
    settings_title: "Settings",
    settings_lang: "Language",
    settings_audio: "Audio",
    settings_install: "StarCraft Install Path",
    settings_maps: "Maps Folder",
    settings_replays: "Replays Folder",
    btn_reset: "Reset",
    btn_cancel: "Cancel",
    btn_save: "Save",
    info_title: "Notice",
    btn_ok: "OK",
    info_community_title: "Community",
    info_community_text: "Will link to the GitHub Discussions / Discord community page.",
    donation_modal_title: "Support Development · Donation",
    donation_modal_intro: "StarCraft Infinity is a non-commercial fan project developed and maintained independently. Voluntary donations help cover server maintenance costs and ongoing development.",
    donation_policy_head: "Blizzard Policy Compliance (Custom Game Acceptable Use Policy & EULA)",
    donation_policy_1: "Donations strictly comply with Blizzard Entertainment's Custom Game Acceptable Use Policy and EULA as purely voluntary, non-reciprocal support.",
    donation_policy_2: "Every user receives 100% identical features and versions completely free of charge, regardless of donation.",
    donation_policy_3: "Donors receive no in-game advantages, exclusive units or scenarios, priority AI access, or early access.",
    donation_policy_4: "Donation links and fundraising will cease immediately upon request from Blizzard Entertainment.",
    donation_btn_open: "Open External Donation Page ↗",
    donation_link_pending: "External donation link (Buy Me a Coffee / Ko-fi) will be connected at public online launch. Thank you for your support!",
    btn_close: "Close",
    info_download_title: "Download User Scenarios",
    info_download_text: "Will open a web page to download community scenarios. Click 'Refresh' after downloading to see them in the list.",
    toast_exit: "Returned to title screen.",
    toast_refreshed: "Scenario list refreshed.",
    toast_settings_saved: "Settings saved.",
    toast_settings_save_fail: "Failed to save to server",
    toast_need_exe: "Launch via StarCraftInfinity.exe to enable replay analysis and automatic mission generation.",
    toast_analyzing: "Analyzing LastReplay.rep and verifying victory...",
    toast_analyze_fail: "Replay analysis failed",
    toast_checking_server_mode: "Checking how this page is connected to the server...",
    toast_next_scenario_missing: "The server could not find this scenario ({id}), so the next mission was not created. Refresh the scenario list and try again.",
    toast_next_done: "Next mission generated!",
    toast_server_fail: "Failed to connect to local server",
    auth_login_title: "Sign In · Cloud Save",
    auth_login_desc: "Sign in to isolate and save your campaign progress, hero progression, and war chronicles per account.",
    auth_google_btn: "Sign in with Google",
    auth_dev_note: "Running in local server mode. Enter a nickname to test multi-user isolation and cloud save sync immediately. (Automatically switches to Google OAuth when Supabase env vars are configured.)",
    auth_nickname_label: "Commander Nickname",
    auth_dev_btn: "Sign In with Test Account",
    auth_logout: "Sign Out",
    profile_title: "Player Profile",
    splash_login_start: "Sign in and Start",
    splash_login_help: "Signing in saves your mission progress to the server.",
    splash_start: "Start",
    splash_signed_in: "Signed in as {name}",
    settings_account: "Account",
    settings_account_guest_hint: "Signing in saves your mission progress to the server."
  }
};

function loadLang() {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === "ko" || saved === "en") return saved;
  } catch {}
  return "ko";
}

let currentLang = loadLang();

function t(key, vars) {
  let str = (I18N[currentLang] && I18N[currentLang][key]) || I18N.ko[key] || key;
  if (vars) {
    Object.entries(vars).forEach(([k, v]) => {
      str = str.replaceAll(`{${k}}`, v);
    });
  }
  return str;
}

function applyLanguage(lang) {
  currentLang = lang === "en" ? "en" : "ko";
  try { localStorage.setItem(LANG_KEY, currentLang); } catch {}
  document.documentElement.lang = currentLang;

  const splashLangLabel = document.getElementById("splashLangLabel");
  if (splashLangLabel) splashLangLabel.textContent = currentLang === "en" ? "English" : "한국어";
  document.querySelectorAll(".lang-option").forEach(btn => {
    const isActive = btn.dataset.lang === currentLang;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-selected", String(isActive));
  });
  const cfgLang = document.getElementById("cfgLang");
  if (cfgLang && cfgLang.value !== currentLang) cfgLang.value = currentLang;

  document.querySelectorAll("[data-i18n]").forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });

  const ver = document.getElementById("menuVersion");
  if (ver) ver.textContent = `v${window.SCI_VERSION || "0.0.0"} · StarCraft Infinity | ${t("locale_tag")}`;
  if (typeof updateSoundToggleUi === "function") updateSoundToggleUi();
  if (window.AuthClient) syncAuthUi(window.AuthClient.getState());
  // The Maps folder status line is built in code, so rebuild it in the new language.
  if (typeof syncFolderBridgeUi === "function" && window.LocalFolderBridge) syncFolderBridgeUi();

  if (activeScreen === "about") renderAboutPage();
  else if (activeScreen === "select") renderScenarioSelect();
  else if (activeScreen === "intro") {
    renderRacePicker(getScenario());
    renderMissionCountSelect(getScenario());
  }
  else if (activeScreen === "warroom") {
    const sc = getScenario();
    updateWrHeaderFactionUi(sc);
    renderWarRoom(sc);
    if (activeWrTab === "switch-race") renderSwitchRacePanel(sc);
  }
}

function renderRacePicker(sc) {
  document.querySelectorAll("#racePicker .race-card").forEach(btn => {
    const r = btn.dataset.race;
    const fac = (sc.factions || []).find(f => String(f.race).toLowerCase() === r.toLowerCase());
    const nameEl = btn.querySelector(".race-name");
    const subEl = btn.querySelector(".race-sub");
    if (nameEl) nameEl.textContent = fac ? fac.name : getRaceLabel(r);
    if (subEl) subEl.textContent = getRaceLabel(r);
    btn.classList.toggle("active", r === selectedIntroRace);
  });
}

// --- SOUND ENGINE (Separate BGM & SFX Toggles + Custom menu_bgm.mp3 / Synth Fallback) ---
const BGM_KEY = "sc_infinity_bgm_v1";
const SFX_KEY = "sc_infinity_sfx_v1";

let bgmEnabled = (() => {
  try {
    const v = localStorage.getItem(BGM_KEY);
    return v === null ? true : v === "true";
  } catch { return true; }
})();

let sfxEnabled = (() => {
  try {
    const v = localStorage.getItem(SFX_KEY);
    return v === null ? true : v === "true";
  } catch { return true; }
})();

let audioCtx = null;
let bgmGain = null;
let bgmOscs = [];
let bgmAudioEl = null;
let bgmStarted = false;

function ensureAudioCtx() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  return audioCtx;
}

function runWithAudioCtx(fn) {
  const ctx = ensureAudioCtx();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    ctx.resume().then(() => {
      try { fn(ctx); } catch {}
    }).catch(() => {});
  } else {
    try { fn(ctx); } catch {}
  }
}

let lastHoverSfxMs = 0;
function playUiHover() {
  if (!sfxEnabled) return;
  const nowMs = performance.now();
  if (nowMs - lastHoverSfxMs < 65) return;
  lastHoverSfxMs = nowMs;

  // Matte, dark tactical micro-tick (no high-pitched "뾱" blip)
  runWithAudioCtx(ctx => {
    const now = ctx.currentTime;
    const dur = 0.014;
    const bufSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 3.0);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(760, now);
    bp.Q.setValueAtTime(1.4, now);

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.065, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(bp);
    bp.connect(ng);
    ng.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.004);
  });
}

function triggerHeavySwitchTransient(ctx, startTime, filterFreq, noiseGainAmt, subStart, subEnd, dur, subGainAmt) {
  // Damped metallic console contact burst
  const bufSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < bufSize; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 2.8);
  }
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuf;

  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(filterFreq, startTime);
  lp.Q.setValueAtTime(0.9, startTime);

  const ng = ctx.createGain();
  ng.gain.setValueAtTime(noiseGainAmt, startTime);
  ng.gain.exponentialRampToValueAtTime(0.001, startTime + dur);

  noise.connect(lp);
  lp.connect(ng);
  ng.connect(ctx.destination);
  noise.start(startTime);
  noise.stop(startTime + dur + 0.005);

  // Weighty sub-bass mechanical switch thump (serious armored feel, zero cartoon pitch blip)
  const osc = ctx.createOscillator();
  const og = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(subStart, startTime);
  osc.frequency.exponentialRampToValueAtTime(subEnd, startTime + dur * 1.4);
  og.gain.setValueAtTime(subGainAmt, startTime);
  og.gain.exponentialRampToValueAtTime(0.001, startTime + dur * 1.6);
  osc.connect(og);
  og.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + dur * 1.7 + 0.005);
}

function playUiClick(isPrimary = false) {
  if (!sfxEnabled) return;
  runWithAudioCtx(ctx => {
    const now = ctx.currentTime;
    const scale = isPrimary ? 1.18 : 0.92;
    // Heavy armored console latch: low metallic clack + deep detent thump
    triggerHeavySwitchTransient(ctx, now, 980, 0.24 * scale, 138, 52, 0.018, 0.26 * scale);
    triggerHeavySwitchTransient(ctx, now + 0.022, 620, 0.16 * scale, 96, 42, 0.022, 0.18 * scale);
  });
}

function playPanelSlideSfx(direction = "in") {
  if (!sfxEnabled) return;
  runWithAudioCtx(ctx => {
    const now = ctx.currentTime;
    const dur = direction === "in" ? 0.40 : 0.30;

    // Layer 1: Deep pressurized air / heavy bulkhead rail slide ("슈우웅-")
    const bufSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    // Pink-ish weighted noise for warm, weighty industrial acoustics
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.96300 * b1 + white * 0.2965164;
      b2 = 0.57000 * b2 + white * 1.0526913;
      const pink = (b0 + b1 + b2 + white * 0.1848) * 0.22;
      const env = Math.sin((i / bufSize) * Math.PI);
      data[i] = Math.max(-1, Math.min(1, pink)) * env;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;

    const lp = ctx.createBiquadFilter();
    lp.type = "bandpass";
    lp.Q.setValueAtTime(1.15, now);
    if (direction === "in") {
      lp.frequency.setValueAtTime(175, now);
      lp.frequency.exponentialRampToValueAtTime(540, now + dur * 0.58);
      lp.frequency.exponentialRampToValueAtTime(210, now + dur);
    } else {
      lp.frequency.setValueAtTime(480, now);
      lp.frequency.exponentialRampToValueAtTime(145, now + dur);
    }

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(direction === "in" ? 0.42 : 0.34, now + 0.055);
    ng.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(lp);
    lp.connect(ng);
    ng.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + dur + 0.02);

    // Layer 2: Deep low-end hydraulic rail rumble (60Hz ~ 115Hz — weighty, NOT shrill)
    const rumbleOsc = ctx.createOscillator();
    const rumbleFilter = ctx.createBiquadFilter();
    const rumbleGain = ctx.createGain();
    rumbleOsc.type = "triangle";
    rumbleFilter.type = "lowpass";
    rumbleFilter.frequency.setValueAtTime(220, now);
    if (direction === "in") {
      rumbleOsc.frequency.setValueAtTime(64, now);
      rumbleOsc.frequency.exponentialRampToValueAtTime(112, now + dur * 0.62);
      rumbleOsc.frequency.exponentialRampToValueAtTime(74, now + dur);
    } else {
      rumbleOsc.frequency.setValueAtTime(104, now);
      rumbleOsc.frequency.exponentialRampToValueAtTime(54, now + dur);
    }
    rumbleGain.gain.setValueAtTime(0.001, now);
    rumbleGain.gain.linearRampToValueAtTime(direction === "in" ? 0.16 : 0.12, now + 0.05);
    rumbleGain.gain.exponentialRampToValueAtTime(0.001, now + dur * 0.96);

    rumbleOsc.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(ctx.destination);
    rumbleOsc.start(now);
    rumbleOsc.stop(now + dur + 0.02);

    // Layer 3: Heavy steel blast-door docking lock ("텅!") on slide-in completion
    if (direction === "in") {
      const lockTime = now + dur * 0.84;
      triggerHeavySwitchTransient(ctx, lockTime, 520, 0.22, 94, 38, 0.048, 0.30);
    }
  });
}

// --- SCENARIO MAPS SUB-FOLDER (T031) ---
// Each scenario has its own Maps sub-folder (SCInfinity_TarosIV …, T030). The server's value wins;
// before it has answered, the same rule is worked out here (LocalFolderBridge.scenarioDeployFolder).
const serverDeployFolders = {};

function rememberDeployFolder(scenarioId, folder) {
  const clean = window.LocalFolderBridge ? window.LocalFolderBridge.safeFolderName(folder) : String(folder || "");
  if (scenarioId && clean) serverDeployFolders[scenarioId] = clean;
}

function getScenarioDeployFolder(scOrId) {
  const id = typeof scOrId === "string" ? scOrId : (scOrId && scOrId.id) || "";
  if (serverDeployFolders[id]) return serverDeployFolders[id];
  const sc = typeof scOrId === "object" && scOrId ? scOrId : (window.SCENARIOS || []).find(s => s.id === id);
  if (window.LocalFolderBridge) return window.LocalFolderBridge.scenarioDeployFolder(id, sc && sc.deployFolder);
  return (sc && sc.deployFolder) || id;
}

function updateHowToPlayTooltip(folder, file) {
  const el = document.getElementById("howToPlayTooltip");
  if (!el) return;
  el.textContent = t("how_to_play_tip", {
    folder: folder || getScenarioDeployFolder(activeScenarioId),
    file: file || "EP01_Terran_Annihilation.scx"
  });
}

function startSynthDrone() {
  const ctx = ensureAudioCtx();
  if (!ctx || bgmOscs.length > 0) return;

  bgmGain = ctx.createGain();
  bgmGain.gain.setValueAtTime(0.0001, ctx.currentTime);
  bgmGain.gain.exponentialRampToValueAtTime(0.032, ctx.currentTime + 1.8);

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(240, ctx.currentTime);

  const freqs = [55, 82.41, 110.2];
  bgmOscs = freqs.map((f, i) => {
    const osc = ctx.createOscillator();
    osc.type = i === 0 ? "sawtooth" : "triangle";
    osc.frequency.setValueAtTime(f, ctx.currentTime);
    osc.detune.setValueAtTime((i - 1) * 6, ctx.currentTime);
    osc.connect(filter);
    osc.start();
    return osc;
  });

  filter.connect(bgmGain);
  bgmGain.connect(ctx.destination);
}

function stopSynthDrone() {
  if (!audioCtx || bgmOscs.length === 0) return;
  try {
    if (bgmGain) bgmGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.25);
    const old = bgmOscs;
    bgmOscs = [];
    setTimeout(() => old.forEach(o => { try { o.stop(); o.disconnect(); } catch {} }), 350);
  } catch {}
}

function ensureBgm() {
  if (!bgmEnabled) {
    if (bgmAudioEl) bgmAudioEl.pause();
    stopSynthDrone();
    return;
  }
  if (!bgmStarted) {
    bgmStarted = true;
    bgmAudioEl = new Audio("assets/audio/menu_bgm.mp3");
    bgmAudioEl.loop = true;
    bgmAudioEl.volume = 0.28;
    bgmAudioEl.play().catch(() => {
      bgmAudioEl = null;
      if (bgmEnabled) startSynthDrone();
    });
    return;
  }
  if (bgmAudioEl) bgmAudioEl.play().catch(() => {});
  else startSynthDrone();
}

function updateSoundToggleUi() {
  const bgmText = bgmEnabled ? t("bgm_on") : t("bgm_off");
  const sfxText = sfxEnabled ? t("sfx_on") : t("sfx_off");

  const bgmBtn = document.getElementById("btnBgmToggle");
  if (bgmBtn) bgmBtn.classList.toggle("off", !bgmEnabled);
  const bgmLbl = document.getElementById("bgmToggleLabel");
  if (bgmLbl) bgmLbl.textContent = bgmText;

  const sfxBtn = document.getElementById("btnSfxToggle");
  if (sfxBtn) sfxBtn.classList.toggle("off", !sfxEnabled);
  const sfxLbl = document.getElementById("sfxToggleLabel");
  if (sfxLbl) sfxLbl.textContent = sfxText;
}

// Tracks campaign mission target & completed count per scenario
const CAMPAIGN_CFG_KEY = "sc_infinity_campaign_cfg_v1";

function loadCampaignCfgMap() {
  try {
    const raw = localStorage.getItem(CAMPAIGN_CFG_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

function saveCampaignCfgMap(map) {
  try {
    localStorage.setItem(CAMPAIGN_CFG_KEY, JSON.stringify(map));
  } catch {}
}

let campaignCfgMap = loadCampaignCfgMap();

function getScenarioCfg(sc) {
  const opts = sc.missionCountOptions || [10, 20, "infinite"];
  const cur = campaignCfgMap[sc.id];
  if (cur) {
    let limit = String(cur.limit || opts[0]);
    // A scenario that lists its own choices (e.g. Valkarion: only "infinite") ignores an old saved
    // value that is no longer one of them. Fixed scenarios store their mission total, so skip them.
    if (sc.kind !== "fixed" && Array.isArray(sc.missionCountOptions) && !sc.missionCountOptions.some(o => String(o) === limit)) {
      limit = String(opts[0]);
    }
    return { limit, completed: cur.completed || 0, enableVoice: !!cur.enableVoice };
  }
  return { limit: String(opts[0]), completed: 0, enableVoice: false };
}

// True when the scenario offers exactly one mission-count choice, so there is nothing to pick.
function isMissionCountLocked(sc) {
  return Array.isArray(sc.missionCountOptions) && sc.missionCountOptions.length === 1;
}

function formatMissionOption(val) {
  return val === "infinite" ? t("mc_option_inf") : t("mc_option_n", { n: val });
}

function updateMissionCountHint(val) {
  const el = document.getElementById("missionCountHint");
  if (!el) return;
  if (val === "infinite") {
    el.textContent = t("mc_hint_inf");
    el.style.display = "";
  } else {
    el.textContent = "";
    el.style.display = "none";
  }
}

function renderMissionCountSelect(sc) {
  const sel = document.getElementById("missionCountSelect");
  if (!sel) return;
  const opts = sc.missionCountOptions || [10, 20, "infinite"];
  const cur = getScenarioCfg(sc).limit;
  sel.innerHTML = opts.map(v => {
    const sv = String(v);
    return `<option value="${sv}" ${sv === String(cur) ? "selected" : ""}>${formatMissionOption(v)}</option>`;
  }).join("");
  const locked = isMissionCountLocked(sc);
  sel.disabled = locked;
  sel.classList.toggle("is-locked", locked);
  const label = document.querySelector('label[for="missionCountSelect"]');
  if (label) {
    // Swap the i18n key too, so a later language switch keeps the right sentence.
    label.dataset.i18n = locked ? "mission_count_locked_label" : "mission_count_label";
    label.textContent = t(label.dataset.i18n);
  }
  updateMissionCountHint(sel.value);
}

const INFINITE_SECTOR_SIZE = 20;

function isScenarioCompleted(sc) {
  if (!sc) return false;
  if (progressMap[sc.id] === "completed") return true;
  if (!progressMap[sc.id]) return false;
  const cfg = getScenarioCfg(sc);
  return cfg.limit !== "infinite" && (cfg.completed || 0) >= Number(cfg.limit || 10);
}

// The campaign is won for good (T034): the server says the ending was reached, or the scenario is
// marked completed here (all missions of a limited campaign won). No city is left to pick then.
function isConquestComplete(sc) {
  if (!sc) return false;
  if (getServerScenarioBundle(sc.id)?.worldState?.endingReached) return true;
  return isScenarioCompleted(sc);
}

// Victories so far: the server's count when it has one, else this browser's.
function getScenarioWinCount(sc) {
  const ws = getServerScenarioBundle(sc.id)?.worldState;
  return Number(ws?.completedMissions ?? getScenarioCfg(sc).completed ?? 0) || 0;
}

function getScenarioEndingInfo(sc) {
  const race = getScenarioRace(sc);
  const fac = getScenarioFactionForRace(sc, race);
  const cfg = getScenarioCfg(sc);
  // The banner counts the same victories as the conquest panel (T042); the goal only when none are known.
  const target = getScenarioWinCount(sc) || (cfg.limit === "infinite" ? (cfg.completed || 0) : Number(cfg.limit || 10));

  if (sc.id === "three_kingdoms") {
    const headline = currentLang === "en" ? "China Unified!" : "천하 통일 완료";
    const desc = currentLang === "en"
      ? `Under ${fac.name}, the chaos ends and China is united.`
      : `${fac.name}의 기치 아래 난세가 종식되고 천하가 하나로 통일되었습니다.`;
    return { headline, desc, fullBanner: `${headline} (${t("ending_missions_won", { n: target })})\n${desc}` };
  }
  if (sc.id === "taros_iv" || sc.id === "valkarion_sector") {
    const bundle = getServerScenarioBundle(sc.id);
    const planetName = bundle?.worldState?.currentPlanetName || sc.planetName || (sc.id === "taros_iv" ? "타로스-IV" : "오리온-IX");
    const contName = bundle?.worldState?.currentContinentName || (sc.continents && sc.continents[0]) || (sc.id === "taros_iv" ? "황혼 균열 대륙" : "여명 협곡 대륙");
    const headline = currentLang === "en" ? `${planetName} (${contName}) Conquered!` : `${planetName} ${contName} 정복 완료`;
    const desc = currentLang === "en"
      ? `${fac.name} has secured total dominance over ${contName} on ${planetName}.`
      : `${koJosa(fac.name, "이/가")} ${planetName}의 ${koJosa(contName, "을/를")} 완전히 장악하며 대륙 전쟁을 종결지었습니다.`;
    return { headline, desc, fullBanner: `${headline} (${t("ending_missions_won", { n: target })})\n${desc}` };
  }
  if (sc.id === "earth_invasion") {
    const sl = sc.raceStorylines && sc.raceStorylines[race];
    const en = currentLang === "en";
    if (race === "Zerg") {
      const headline = en ? "Earth Conquered!" : (sl?.endingTitle || "지구 정복 완료");
      const desc = en
        ? "The human defense coalition and the Protoss expedition fleet are wiped out, and Earth is fully conquered."
        : (sl?.endingDesc || "인류 방위 연합과 프로토스 원정 함대를 모두 전멸시키고 지구를 완전히 정복했습니다.");
      return { headline, desc, fullBanner: `${headline} (${t("ending_missions_won", { n: target })})\n${desc}` };
    }
    if (race === "Terran") {
      const headline = en ? "Earth Liberated!" : (sl?.endingTitle || "지구 해방 완료");
      const desc = en
        ? "The Zerg and Protoss invaders are driven off Earth, and humanity's homeworld is free again."
        : (sl?.endingDesc || "저그와 프로토스 외계 세력을 모두 지구에서 몰아내고 인류의 고향을 해방했습니다.");
      return { headline, desc, fullBanner: `${headline} (${t("ending_missions_won", { n: target })})\n${desc}` };
    }
    const headline = en ? "Zerg Eradicated!" : (sl?.endingTitle || "저그 박멸 완료");
    const desc = en
      ? "The Zerg are purged from Earth and the hostile Terrans brought to order; Earth is handed back to humanity."
      : (sl?.endingDesc || "지구 전역의 저그를 박멸하고 적대 테란 세력을 병합해 질서를 회복한 뒤, 인류에게 지구를 돌려주고 귀환합니다.");
    return { headline, desc, fullBanner: `${headline} (${t("ending_missions_won", { n: target })})\n${desc}` };
  }

  const headline = currentLang === "en" ? `${sc.name} Conquered!` : `${sc.name} 정복 완료`;
  return { headline, desc: "", fullBanner: `${headline} (${t("ending_missions_won", { n: target })})` };
}

function renderMissionProgress(sc) {
  const el = document.getElementById("wrMissionProgress");
  if (!el) return;
  const cfg = getScenarioCfg(sc);
  const done = cfg.completed || 0;
  const year = getScenarioCampaignYear(sc);
  const yearPrefix = year ? `서기 ${year}년 · ` : "";
  const bundle = getServerScenarioBundle(sc.id);
  const planetName = bundle?.worldState?.currentPlanetName || sc.planetName || "";
  const contName = bundle?.worldState?.currentContinentName || (Array.isArray(sc.continents) && sc.continents[0]) || "";
  const contPrefix = contName ? `${planetName ? `${planetName} · ` : ""}${contName} · ` : "";
  if (cfg.limit === "infinite") {
    const sector = Math.floor(done / INFINITE_SECTOR_SIZE) + 1;
    const inSector = done % INFINITE_SECTOR_SIZE;
    el.textContent = contName
      ? `${planetName} · ${contName} (${inSector}/${INFINITE_SECTOR_SIZE} · 누적 ${done}승)`
      : `${yearPrefix}전장 #${sector} · ${inSector} / ${INFINITE_SECTOR_SIZE} (누적 ${done}승)`;
  } else {
    const target = Number(cfg.limit) || 10;
    const baseText = done >= target
      ? `${getScenarioEndingInfo(sc).headline} (${done} / ${target})`
      : t("progress_n", { done, target });
    el.textContent = `${yearPrefix}${contPrefix}${baseText}`;
  }
}

const MAP_STATE_KEY = "sc_infinity_map_state_v1";

function saveScenarioMapState(sc) {
  if (!sc) return;
  try {
    const raw = localStorage.getItem(MAP_STATE_KEY);
    const all = raw ? JSON.parse(raw) : {};
    all[sc.id] = {
      territoryMap: sc.territoryMap ? { ...sc.territoryMap } : null,
      nodes: (sc.nodes || []).map(n => ({ id: n.id, owner: n.owner, flashpoint: !!n.flashpoint, lossReason: n.lossReason || null }))
    };
    localStorage.setItem(MAP_STATE_KEY, JSON.stringify(all));
  } catch {}
}

function clearSavedScenarioMapState(scId) {
  try {
    const raw = localStorage.getItem(MAP_STATE_KEY);
    if (!raw) return;
    const all = JSON.parse(raw);
    delete all[scId];
    localStorage.setItem(MAP_STATE_KEY, JSON.stringify(all));
  } catch {}
}

function restoreSavedScenarioMapStates() {
  try {
    const raw = localStorage.getItem(MAP_STATE_KEY);
    if (!raw) return;
    const all = JSON.parse(raw);
    (window.SCENARIOS || []).forEach(sc => {
      const saved = all[sc.id];
      if (!saved) return;
      if (saved.territoryMap) sc.territoryMap = { ...saved.territoryMap };
      if (Array.isArray(saved.nodes)) {
        const byId = new Map(saved.nodes.map(n => [n.id, n]));
        (sc.nodes || []).forEach(n => {
          const s = byId.get(n.id);
          if (s) {
            n.owner = s.owner;
            n.flashpoint = !!s.flashpoint;
            if (s.lossReason) n.lossReason = s.lossReason;
            else delete n.lossReason;
          }
        });
      }
    });
  } catch {}
}

// Snapshot initial scenario maps so "처음부터" resets territory & nodes completely
const INITIAL_SCENARIO_SNAPSHOTS = {};
(window.SCENARIOS || []).forEach(sc => {
  INITIAL_SCENARIO_SNAPSHOTS[sc.id] = {
    territoryMap: sc.territoryMap ? JSON.parse(JSON.stringify(sc.territoryMap)) : null,
    nodes: (sc.nodes || []).map(n => ({ id: n.id, owner: n.owner, flashpoint: !!n.flashpoint }))
  };
});

function resetScenarioMapData(sc, raceOverride) {
  useBaseScenarioMap(sc); // back to the scenario's own map if a continent map was drawn (T049)
  const snap = INITIAL_SCENARIO_SNAPSHOTS[sc.id];
  if (!snap) return;
  if (snap.territoryMap) sc.territoryMap = JSON.parse(JSON.stringify(snap.territoryMap));
  (sc.nodes || []).forEach(n => {
    const sn = snap.nodes.find(x => x.id === n.id);
    if (sn) {
      n.owner = sn.owner;
      n.flashpoint = sn.flashpoint;
      delete n.lossReason;
    }
  });

  // Apply race-specific initial layout when configured (e.g., Earth Invasion: Zerg tiny foothold vs Terran/Protoss counterattack)
  const targetRace = raceOverride || getScenarioRace(sc);
  const raceLayout = sc.initialLayoutsByRace && sc.initialLayoutsByRace[targetRace];
  if (raceLayout && raceLayout.nodeOwners) {
    (sc.nodes || []).forEach(n => {
      if (raceLayout.nodeOwners[n.id]) {
        n.owner = raceLayout.nodeOwners[n.id];
      }
      n.flashpoint = raceLayout.flashpointId ? (n.id === raceLayout.flashpointId) : false;
      delete n.lossReason;
    });
    const playerFac = getScenarioFactionForRace(sc, targetRace);
    if (window.TerritoryEngine?.StrategicGraph && playerFac) {
      new window.TerritoryEngine.StrategicGraph(sc).rebuildPolygons(playerFac.id);
    }
  }

  liveActiveHero = null;
  liveFallenHeroes = [];
  liveCampaignPhase = "ready_to_play";
  selectedNodeId = null;
  delete sc._triggeredEvents;
  delete sc._arrivalGrace;
}

function getPlayerFactionId(sc) {
  const race = getScenarioRace(sc);
  const matched = (sc.factions || []).find(f => String(f.race).toLowerCase() === String(race).toLowerCase());
  return matched ? matched.id : sc.playerFactionId;
}

function getGraph(sc) {
  return new window.TerritoryEngine.StrategicGraph(sc);
}

function getBorderCityPool(sc, factionId) {
  return getGraph(sc).getBorderEnemies(factionId);
}

function pickRandomBorderCity(sc) {
  const playerFaction = getPlayerFactionId(sc);
  const pool = getBorderCityPool(sc, playerFaction);
  sc.nodes.forEach(n => { n.flashpoint = false; });
  if (pool.length === 0) return null;
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  chosen.flashpoint = true;
  selectedNodeId = chosen.id;
  return chosen;
}

function getInteriorEnemyCities(sc, factionId) {
  return getGraph(sc).getInteriorEnemies(factionId);
}

function getSelectableNodeIds(sc) {
  const playerFaction = getPlayerFactionId(sc);
  const cfg = getScenarioCfg(sc);
  const completed = cfg.completed || 0;
  const pool = getBorderCityPool(sc, playerFaction);

  // During gameplay ("ready_to_play"), lock selection to the single active mission city!
  if (!(liveCampaignPhase === "needs_next_mission" && completed >= 1)) {
    const active = (sc.nodes || []).find(n => (n.id === selectedNodeId || n.flashpoint) && n.owner !== playerFaction) || pool[0];
    return active ? new Set([active.id]) : new Set();
  }

  // If the Server Turn Director generated MissionOffers for this turn, expose those exact candidate cities!
  const bundle = getServerScenarioBundle(sc.id);
  const offers = bundle?.turnPlan?.missionOffers;
  if (Array.isArray(offers) && offers.length > 0) {
    const validIds = offers
      .map(o => o.nodeId)
      .filter(id => (sc.nodes || []).some(n => n.id === id && n.owner !== playerFaction));
    if (validIds.length > 0) return new Set(validIds);
  }

  // Right after "전장 상황 업데이트" (offline fallback): up to 4 selectable frontier cities
  const deep = (sc.nodes || []).find(n => n.isDeepStrike && n.owner !== playerFaction);
  const preferred = pool.filter(n => n.id === selectedNodeId || n.flashpoint);
  const others = pool.filter(n => n.id !== selectedNodeId && !n.flashpoint);
  const ordered = [...preferred, ...others];

  const maxNormal = deep ? 3 : 4;
  const chosen = ordered.slice(0, maxNormal).map(n => n.id);
  if (deep && !chosen.includes(deep.id)) chosen.push(deep.id);
  return new Set(chosen);
}

function applyTerritoryShift(sc, serverEvent, isEnding = false, completedCount = null, targetLimit = null) {
  const playerFaction = getPlayerFactionId(sc);
  const playerFactionObj = getFaction(sc, playerFaction);
  const g = getGraph(sc);
  const result = g.resolveVictory({
    playerFactionId: playerFaction,
    playerRace: playerFactionObj?.race || "",
    selectedNodeId,
    serverEvent,
    isEnding,
    completedCount,
    targetLimit,
    getFaction
  });
  if (result.nextSelectedId) {
    selectedNodeId = result.nextSelectedId;
  }
  return result.message;
}

// Tracks chosen player race per scenario
const RACE_KEY = "sc_infinity_race_v1";

function loadRaceMap() {
  try {
    const raw = localStorage.getItem(RACE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
}

function saveRaceMap(map) {
  try {
    localStorage.setItem(RACE_KEY, JSON.stringify(map));
  } catch {}
}

let raceMap = loadRaceMap();

function getRaceIcon(race) {
  const r = String(race || "").toLowerCase();
  if (r.includes("terran")) return "assets/races/terran.png";
  if (r.includes("protoss")) return "assets/races/protoss.png";
  return "assets/races/zerg.png";
}

// Race mark only for a real race; null for neutral / unknown owners (getRaceIcon would fall back to Zerg).
function getKnownRaceIcon(race) {
  const r = String(race || "").toLowerCase();
  if (r.includes("terran") || r.includes("protoss") || r.includes("zerg")) return getRaceIcon(r);
  return null;
}

function getRaceLabel(race) {
  const r = String(race || "").toLowerCase();
  if (r.includes("terran")) return t("race_terran");
  if (r.includes("protoss")) return t("race_protoss");
  return t("race_zerg");
}

function getScenarioRace(sc) {
  if (raceMap[sc.id]) return raceMap[sc.id];
  const pf = sc.factions.find(f => f.id === sc.playerFactionId) || sc.factions[0];
  return pf ? pf.race : "Zerg";
}

let selectedIntroRace = "Zerg";

// Tracks scenarios with existing replay/progress folder (simulated locally via localStorage when offline, synced with /api/state when online)
const PROGRESS_KEY = "sc_infinity_progress_v1";

function loadProgressMap() {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  // Default: Taros-IV already has a replay folder/progress to showcase the Continue dialog!
  return { taros_iv: true };
}

function saveProgressMap(map) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(map));
  } catch {}
}

let progressMap = loadProgressMap();

const getScenario = () => window.SCENARIOS.find(s => s.id === activeScenarioId) || window.SCENARIOS[0];
const getFaction = (sc, id) => sc.factions.find(f => f.id === id) || { name: id, color: "#a49894", race: "-" };

function closeSplashLangMenu() {
  const wrap = document.getElementById("splashLangDropdown");
  const menu = document.getElementById("splashLangMenu");
  const trigger = document.getElementById("btnSplashLang");
  if (wrap) wrap.classList.remove("open");
  if (menu) menu.hidden = true;
  if (trigger) trigger.setAttribute("aria-expanded", "false");
}

// --- DYNAMIC BACKDROP STAGE (Space -> Planet -> Faction Planet Surface) ---
const BG_IMAGES = {
  none: "",
  space: "assets/backgrounds/bg_space.jpg",
  planet: "assets/backgrounds/bg_planet.jpg",
  terran: "assets/backgrounds/bg_terran.jpg",
  zerg: "assets/backgrounds/bg_zerg.jpg",
  protoss: "assets/backgrounds/bg_protoss.jpg"
};

let activeBgKey = "none";
let activeBgSlot = "A";

function getRaceBgKey(race) {
  const r = String(race || "").toLowerCase();
  if (r.includes("terran")) return "terran";
  if (r.includes("protoss")) return "protoss";
  return "zerg";
}

function setBackdrop(bgKey, dimClass = "dim-space") {
  const stage = document.getElementById("backdropStage");
  if (stage) stage.dataset.bg = bgKey || "none";
  const vig = document.getElementById("bgVignette");
  if (vig) vig.className = `bg-vignette ${dimClass}`;

  const layerA = document.getElementById("bgLayerA");
  const layerB = document.getElementById("bgLayerB");
  if (!layerA || !layerB) return;

  if (bgKey === "none" || !BG_IMAGES[bgKey]) {
    activeBgKey = "none";
    layerA.classList.remove("visible");
    layerB.classList.remove("visible");
    return;
  }
  if (activeBgKey === bgKey) return;
  activeBgKey = bgKey;

  const nextSlot = activeBgSlot === "A" ? "B" : "A";
  const nextEl = nextSlot === "A" ? layerA : layerB;
  const prevEl = activeBgSlot === "A" ? layerA : layerB;
  activeBgSlot = nextSlot;

  nextEl.style.backgroundImage = `url("${BG_IMAGES[bgKey]}")`;
  nextEl.classList.toggle("bg-space-boost", bgKey === "space");
  nextEl.classList.remove("visible");
  void nextEl.offsetWidth;
  nextEl.classList.add("visible");
  prevEl.classList.remove("visible");
}

function updateBackdropForScreen(name) {
  if (name === "splash") {
    setBackdrop("none", "dim-space");
  } else if (name === "menu" || name === "about") {
    setBackdrop("space", "dim-space");
  } else if (name === "select") {
    setBackdrop("planet", "dim-planet");
  } else if (name === "intro") {
    setBackdrop(getRaceBgKey(selectedIntroRace), "dim-surface");
  } else if (name === "warroom") {
    const sc = getScenario();
    const pRace = getScenarioRace(sc);
    setBackdrop(getRaceBgKey(pRace), "dim-warroom");
  }
}

// --- BLAZING GREEN & WHITE PLASMA AURA (Opening Splash Canvas) ---
let splashAuraRaf = null;
const splashEmbers = Array.from({ length: 68 }, () => ({
  angle: Math.random() * Math.PI * 2,
  dist: 30 + Math.random() * 260,
  speed: 0.4 + Math.random() * 1.1,
  drift: (Math.random() - 0.5) * 0.015,
  size: 1.2 + Math.random() * 3.0,
  life: Math.random(),
  white: Math.random() > 0.58
}));

function startSplashAura() {
  const canvas = document.getElementById("splashAuraCanvas");
  if (!canvas || splashAuraRaf) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const resize = () => {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  };
  resize();
  window.addEventListener("resize", resize);
  canvas._resizeFn = resize;

  const render = ts => {
    if (activeScreen !== "splash") {
      stopSplashAura();
      return;
    }
    const tSec = ts * 0.001;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.47;

    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = "lighter";

    // Layer 1: Wide pulsing emerald-green furnace core behind StarCraft Infinity
    const baseR = Math.min(w, h) * 0.42;
    const pulse = 1 + Math.sin(tSec * 2.6) * 0.06 + Math.sin(tSec * 6.3) * 0.025;
    const gOuter = ctx.createRadialGradient(cx, cy, baseR * 0.04, cx, cy, baseR * 1.25 * pulse);
    gOuter.addColorStop(0, "rgba(255, 255, 255, 0.52)");
    gOuter.addColorStop(0.18, "rgba(180, 255, 195, 0.40)");
    gOuter.addColorStop(0.42, "rgba(62, 245, 96, 0.24)");
    gOuter.addColorStop(0.72, "rgba(16, 140, 48, 0.09)");
    gOuter.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = gOuter;
    ctx.beginPath();
    ctx.arc(cx, cy, baseR * 1.25 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Layer 2: Blazing undulating emerald & white plasma tongues
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + Math.sin(tSec * 0.9 + i) * 0.22;
      const flicker = 0.72 + Math.sin(tSec * (3.2 + (i % 4) * 0.7) + i * 1.9) * 0.28;
      const rx = Math.cos(a) * baseR * 0.56 * flicker;
      const ry = Math.sin(a) * baseR * 0.34 * flicker - Math.abs(Math.sin(tSec * 2 + i)) * 22;
      const blobR = baseR * (0.24 + (i % 3) * 0.09) * flicker;

      const gx = cx + rx;
      const gy = cy + ry;
      const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, blobR);
      if (i % 3 === 0) {
        grad.addColorStop(0, "rgba(255, 255, 255, 0.38)");
        grad.addColorStop(0.35, "rgba(165, 255, 185, 0.22)");
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      } else {
        grad.addColorStop(0, "rgba(115, 255, 128, 0.32)");
        grad.addColorStop(0.45, "rgba(24, 210, 76, 0.15)");
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(gx, gy, blobR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Layer 3: Horizontal blazing energy corona flaring behind the title letters
    const flareW = Math.min(w * 0.68, 760) * (0.94 + Math.sin(tSec * 4.5) * 0.06);
    const flareH = 115 * (0.92 + Math.cos(tSec * 5.2) * 0.08);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, flareH / flareW);
    const hGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, flareW * 0.5);
    hGrad.addColorStop(0, "rgba(255, 255, 255, 0.55)");
    hGrad.addColorStop(0.28, "rgba(130, 255, 145, 0.34)");
    hGrad.addColorStop(0.68, "rgba(38, 220, 82, 0.12)");
    hGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = hGrad;
    ctx.beginPath();
    ctx.arc(0, 0, flareW * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Layer 4: Rising incandescent green & white plasma sparks/embers
    for (const p of splashEmbers) {
      p.life += 0.008 * p.speed;
      p.angle += p.drift;
      if (p.life >= 1) {
        p.life = 0;
        p.angle = Math.random() * Math.PI * 2;
        p.dist = 24 + Math.random() * 190;
      }
      const spread = p.dist + p.life * 140;
      const ex = cx + Math.cos(p.angle) * spread * 1.45;
      const ey = cy + Math.sin(p.angle) * spread * 0.55 - p.life * 95;
      const alpha = Math.sin(p.life * Math.PI) * 0.85;
      const r = p.size * (1 - p.life * 0.45);

      ctx.fillStyle = p.white
        ? `rgba(245, 255, 248, ${alpha.toFixed(3)})`
        : `rgba(109, 255, 92, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(ex, ey, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalCompositeOperation = "source-over";
    splashAuraRaf = requestAnimationFrame(render);
  };
  splashAuraRaf = requestAnimationFrame(render);
}

function stopSplashAura() {
  if (splashAuraRaf) {
    cancelAnimationFrame(splashAuraRaf);
    splashAuraRaf = null;
  }
  const canvas = document.getElementById("splashAuraCanvas");
  if (canvas && canvas._resizeFn) {
    window.removeEventListener("resize", canvas._resizeFn);
    canvas._resizeFn = null;
  }
}

// --- GLOBAL TOP-LAYER HELP TOOLTIP (Never clipped by panels/scrollboxes) ---
let activeHelpTipEl = null;

function positionGlobalTooltip(triggerEl) {
  const tipEl = document.getElementById("globalHelpTooltip");
  if (!tipEl || !triggerEl) return;
  const sourceBox = triggerEl.querySelector(".help-tip-box");
  const text = sourceBox ? sourceBox.textContent.trim() : "";
  if (!text) {
    tipEl.hidden = true;
    return;
  }
  tipEl.textContent = text;
  tipEl.hidden = false;

  const rect = triggerEl.getBoundingClientRect();
  const tw = tipEl.offsetWidth;
  const th = tipEl.offsetHeight;
  const pad = 12;

  let left = rect.left + rect.width / 2 - tw / 2;
  left = Math.max(pad, Math.min(window.innerWidth - tw - pad, left));

  let top = rect.top - th - 10;
  if (top < pad) {
    top = rect.bottom + 10;
  }
  top = Math.max(pad, Math.min(window.innerHeight - th - pad, top));

  tipEl.style.left = `${Math.round(left)}px`;
  tipEl.style.top = `${Math.round(top)}px`;
}

function hideGlobalTooltip() {
  activeHelpTipEl = null;
  const tipEl = document.getElementById("globalHelpTooltip");
  if (tipEl) tipEl.hidden = true;
}

document.addEventListener("pointerover", e => {
  const tip = e.target.closest(".help-tip");
  if (tip) {
    activeHelpTipEl = tip;
    positionGlobalTooltip(tip);
  }
});

document.addEventListener("pointerout", e => {
  if (!activeHelpTipEl) return;
  const leaving = e.target.closest(".help-tip");
  if (leaving && (!e.relatedTarget || !leaving.contains(e.relatedTarget))) {
    hideGlobalTooltip();
  }
});

document.addEventListener("focusin", e => {
  const tip = e.target.closest(".help-tip");
  if (tip) {
    activeHelpTipEl = tip;
    positionGlobalTooltip(tip);
  }
});

document.addEventListener("focusout", e => {
  if (e.target.closest(".help-tip")) hideGlobalTooltip();
});

window.addEventListener("scroll", hideGlobalTooltip, true);
window.addEventListener("resize", hideGlobalTooltip);

let screenAnimTimer = null;

function activateScreenImmediate(name) {
  hideGlobalTooltip();
  activeScreen = name;
  document.querySelectorAll(".screen").forEach(el => {
    const isTarget = el.id === `screen-${name}`;
    el.classList.toggle("active", isTarget);
    if (!isTarget) {
      el.classList.remove("mech-in", "mech-exiting");
    }
  });
  const langDrop = document.getElementById("splashLangDropdown");
  if (langDrop) langDrop.hidden = name !== "splash";
  if (name !== "splash") closeSplashLangMenu();

  const legalFooter = document.getElementById("globalLegalFooter");
  if (legalFooter) legalFooter.hidden = (name === "warroom");

  const btnTopProfile = document.getElementById("btnTopProfile");
  // Hidden on splash (own sign-in UI) and in the war room (would overlap the inspector panel corner).
  if (btnTopProfile) btnTopProfile.hidden = (name === "splash" || name === "warroom" || location.protocol === "file:");

  if (name === "splash") startSplashAura();
  else stopSplashAura();

  updateBackdropForScreen(name);

  const targetEl = document.getElementById(`screen-${name}`);
  if (targetEl && targetEl.classList.contains("mech-screen")) {
    targetEl.classList.remove("mech-in", "mech-exiting");
    void targetEl.offsetWidth;
    requestAnimationFrame(() => {
      if (activeScreen === name) {
        targetEl.classList.add("mech-in");
        playPanelSlideSfx("in");
      }
    });
  }
}

function showScreen(name) {
  if (screenAnimTimer) {
    clearTimeout(screenAnimTimer);
    screenAnimTimer = null;
  }

  const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const currentEl = document.getElementById(`screen-${activeScreen}`);

  // Smoothly retract mechanical panels off-screen (zero opacity fade) before switching screens
  if (
    activeScreen !== name &&
    currentEl &&
    currentEl.classList.contains("mech-screen") &&
    currentEl.classList.contains("active") &&
    !reducedMotion
  ) {
    if (currentEl.classList.contains("mech-exiting")) return;
    currentEl.classList.remove("mech-in");
    currentEl.classList.add("mech-exiting");
    playPanelSlideSfx("out");
    screenAnimTimer = setTimeout(() => {
      screenAnimTimer = null;
      activateScreenImmediate(name);
    }, 330);
    return;
  }

  activateScreenImmediate(name);
}

// --- ABOUT / INTRODUCTION (3 Pages) ---
const ABOUT_SLIDES = [
  { img: "assets/about/slide1.jpg", kickerKey: "about_s1_kicker", titleKey: "about_s1_title", descKey: "about_s1_desc" },
  { img: "assets/about/slide2.jpg", kickerKey: "about_s2_kicker", titleKey: "about_s2_title", descKey: "about_s2_desc" },
  { img: "assets/about/slide3.jpg", kickerKey: "about_s3_kicker", titleKey: "about_s3_title", descKey: "about_s3_desc" }
];
let aboutPageIndex = 0;

function renderAboutPage() {
  const total = ABOUT_SLIDES.length;
  aboutPageIndex = Math.max(0, Math.min(total - 1, aboutPageIndex));
  const slide = ABOUT_SLIDES[aboutPageIndex];
  const img = document.getElementById("aboutSlideImg");
  if (img) img.src = slide.img;
  const badge = document.getElementById("aboutPageBadge");
  if (badge) badge.textContent = `${aboutPageIndex + 1} / ${total}`;
  const kicker = document.getElementById("aboutSlideKicker");
  if (kicker) kicker.textContent = t(slide.kickerKey);
  const title = document.getElementById("aboutSlideTitle");
  if (title) title.textContent = t(slide.titleKey);
  const desc = document.getElementById("aboutSlideDesc");
  if (desc) desc.textContent = t(slide.descKey);

  document.querySelectorAll("#aboutDots .about-dot").forEach((dot, i) => {
    dot.classList.toggle("active", i === aboutPageIndex);
    dot.setAttribute("aria-selected", String(i === aboutPageIndex));
  });

  const prevBtn = document.getElementById("btnAboutPrev");
  if (prevBtn) prevBtn.disabled = aboutPageIndex === 0;
  const nextBtn = document.getElementById("btnAboutNext");
  if (nextBtn) nextBtn.textContent = aboutPageIndex === total - 1 ? t("about_done") : t("about_next");
}

function openAboutScreen(page = 0) {
  aboutPageIndex = page;
  renderAboutPage();
  showScreen("about");
}

function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), 2600);
}

function getFactionModalOrnamentSvg(theme) {
  if (theme === "zerg") {
    // Translucent twisted organic bio-tendrils, creeping chitin thorns & spore veins
    return `
      <svg viewBox="0 0 520 320" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="zTendrilGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#c084fc" stop-opacity="0.72" />
            <stop offset="50%" stop-color="#9333ea" stop-opacity="0.58" />
            <stop offset="100%" stop-color="#e11d48" stop-opacity="0.65" />
          </linearGradient>
          <filter id="zBioGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3.5" result="b" />
            <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>
        <g filter="url(#zBioGlow)" fill="none" stroke="url(#zTendrilGrad)" stroke-linecap="round">
          <!-- Upper-left twisted creeping vines & chitin horns -->
          <path d="M 38,52 C 12,34 8,10 30,8 C 54,6 68,26 112,24 C 152,22 178,12 222,22" stroke-width="5.5" opacity="0.78" />
          <path d="M 28,96 C 6,72 16,42 44,32 C 62,25 78,34 94,20" stroke-width="3.2" opacity="0.62" />
          <path d="M 16,138 C 4,106 20,84 26,56" stroke-width="2.4" opacity="0.52" />
          <!-- Upper-right twisted creeping vines -->
          <path d="M 482,52 C 508,34 512,10 490,8 C 466,6 452,26 408,24 C 368,22 342,12 298,22" stroke-width="5.5" opacity="0.78" />
          <path d="M 492,96 C 514,72 504,42 476,32 C 458,25 442,34 426,20" stroke-width="3.2" opacity="0.62" />
          <path d="M 504,138 C 516,106 500,84 494,56" stroke-width="2.4" opacity="0.52" />
          <!-- Lower-left creeping roots & thorns -->
          <path d="M 34,264 C 8,284 12,308 38,310 C 66,312 88,292 146,298 C 194,303 218,314 252,300" stroke-width="5" opacity="0.72" />
          <path d="M 22,212 C 6,244 18,268 48,286" stroke-width="2.8" opacity="0.58" />
          <!-- Lower-right creeping roots & thorns -->
          <path d="M 486,264 C 512,284 508,308 482,310 C 454,312 432,292 374,298 C 326,303 302,314 268,300" stroke-width="5" opacity="0.72" />
          <path d="M 498,212 C 514,244 502,268 472,286" stroke-width="2.8" opacity="0.58" />
        </g>
        <!-- Translucent glowing spore nodules -->
        <g fill="#e879f9" opacity="0.65">
          <circle cx="24" cy="24" r="4.5" /><circle cx="496" cy="24" r="4.5" />
          <circle cx="28" cy="296" r="4" /><circle cx="492" cy="296" r="4" />
          <circle cx="14" cy="112" r="2.8" /><circle cx="506" cy="112" r="2.8" />
        </g>
      </svg>
    `;
  }
  if (theme === "terran") {
    // Translucent heavy armored steel corner clamps, bolts, radar ticks & comms antennas
    return `
      <svg viewBox="0 0 520 320" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
        <g fill="none" stroke="#60a5fa" stroke-opacity="0.72" stroke-width="2.4">
          <!-- Heavy outer armor corner brackets -->
          <path d="M 14,76 L 14,22 L 32,10 L 118,10" stroke-width="3.2" />
          <path d="M 506,76 L 506,22 L 488,10 L 402,10" stroke-width="3.2" />
          <path d="M 14,244 L 14,298 L 32,310 L 118,310" stroke-width="3.2" />
          <path d="M 506,244 L 506,298 L 488,310 L 402,310" stroke-width="3.2" />
          <!-- Side hydraulic pistons & comms antenna ticks -->
          <line x1="8" y1="118" x2="22" y2="118" stroke="#93c5fd" stroke-width="2" />
          <line x1="8" y1="160" x2="18" y2="160" stroke="#6dff5c" stroke-width="2.4" />
          <line x1="8" y1="202" x2="22" y2="202" stroke="#93c5fd" stroke-width="2" />
          <line x1="512" y1="118" x2="498" y2="118" stroke="#93c5fd" stroke-width="2" />
          <line x1="512" y1="160" x2="502" y2="160" stroke="#6dff5c" stroke-width="2.4" />
          <line x1="512" y1="202" x2="498" y2="202" stroke="#93c5fd" stroke-width="2" />
          <!-- Top tactical range bar -->
          <path d="M 176,10 L 210,10 M 310,10 L 344,10" stroke="#f59e0b" stroke-opacity="0.65" stroke-width="2.5" />
        </g>
        <!-- Translucent steel corner gussets & bolts -->
        <g fill="rgba(59, 130, 246, 0.22)" stroke="rgba(147, 197, 253, 0.65)" stroke-width="1.2">
          <polygon points="14,10 46,10 14,42" />
          <polygon points="506,10 474,10 506,42" />
          <polygon points="14,310 46,310 14,278" />
          <polygon points="506,310 474,310 506,278" />
        </g>
      </svg>
    `;
  }
  if (theme === "protoss") {
    // Translucent golden Khala filigree wings, floating crystal pylons & cyan psionic energy arcs
    return `
      <svg viewBox="0 0 520 320" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="pGoldGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#fef08a" stop-opacity="0.88" />
            <stop offset="50%" stop-color="#f59e0b" stop-opacity="0.72" />
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.65" />
          </linearGradient>
          <filter id="pPsiGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="b" />
            <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
          </filter>
        </defs>
        <g filter="url(#pPsiGlow)" fill="none" stroke="url(#pGoldGrad)" stroke-linecap="round">
          <!-- Sweeping golden wing filigree top-left & top-right -->
          <path d="M 8,66 L 26,18 L 96,12 L 138,24" stroke-width="3" />
          <path d="M 18,96 L 14,44 L 56,22" stroke-width="1.8" opacity="0.75" />
          <path d="M 512,66 L 494,18 L 424,12 L 382,24" stroke-width="3" />
          <path d="M 502,96 L 506,44 L 464,22" stroke-width="1.8" opacity="0.75" />
          <!-- Bottom sweeping wings -->
          <path d="M 8,254 L 26,302 L 96,308 L 154,296" stroke-width="3" />
          <path d="M 512,254 L 494,302 L 424,308 L 366,296" stroke-width="3" />
          <!-- Cyan psionic energy side arcs -->
          <path d="M 12,118 Q 2,160 12,202" stroke="#38bdf8" stroke-width="2.2" opacity="0.78" />
          <path d="M 508,118 Q 518,160 508,202" stroke="#38bdf8" stroke-width="2.2" opacity="0.78" />
          <!-- Crown apex geometry -->
          <path d="M 218,14 L 260,3 L 302,14" stroke="#fef08a" stroke-width="2.4" opacity="0.88" />
        </g>
        <!-- Translucent floating Khaydarin crystal diamonds at 4 corners -->
        <g fill="rgba(56, 189, 248, 0.58)" stroke="#fef08a" stroke-width="1.2">
          <polygon points="24,14 31,26 24,38 17,26" />
          <polygon points="496,14 503,26 496,38 489,26" />
          <polygon points="24,282 31,294 24,306 17,294" />
          <polygon points="496,282 503,294 496,306 489,294" />
        </g>
      </svg>
    `;
  }
  return "";
}

function showBusyOverlay(title, sub) {
  const ov = document.getElementById("busyOverlay");
  if (!ov) return;
  const titleEl = document.getElementById("busyTitle");
  const subEl = document.getElementById("busySub");
  if (titleEl) titleEl.textContent = title || "연산 중...";
  if (subEl) subEl.textContent = sub || "AI 전황 분석 및 작전 데이터를 처리하고 있습니다. 잠시만 기다려 주세요.";
  ov.hidden = false;
}

function hideBusyOverlay() {
  const ov = document.getElementById("busyOverlay");
  if (ov) ov.hidden = true;
}

function showInfo(title, text, opts = {}) {
  const modalBox = document.getElementById("infoModalBox");
  const ornamentEl = document.getElementById("infoModalOrnament");
  const emblemEl = document.getElementById("infoModalEmblem");
  const bgEl = document.getElementById("infoModalBg");
  const rawTheme = String(opts.theme || "").toLowerCase();
  const theme = (rawTheme === "zerg" || rawTheme === "terran" || rawTheme === "protoss") ? rawTheme : "";
  const rawKind = String(opts.eventKind || "").toLowerCase();
  const eventKind = (rawKind === "arrival" || rawKind === "defeated") ? rawKind : "";

  if (modalBox) {
    modalBox.classList.remove("theme-zerg", "theme-terran", "theme-protoss", "has-event-bg");
    if (theme) modalBox.classList.add(`theme-${theme}`);
  }
  if (bgEl) {
    if (theme && eventKind) {
      bgEl.style.backgroundImage = `url("assets/events/${theme}_${eventKind}.jpg")`;
      bgEl.hidden = false;
      if (modalBox) modalBox.classList.add("has-event-bg");
    } else {
      bgEl.style.backgroundImage = "";
      bgEl.hidden = true;
    }
  }
  if (ornamentEl) {
    ornamentEl.innerHTML = theme ? getFactionModalOrnamentSvg(theme) : "";
  }
  if (emblemEl) {
    if (theme) {
      emblemEl.hidden = false;
      emblemEl.innerHTML = `<img src="${getRaceIcon(theme)}" alt="${theme}" />`;
    } else {
      emblemEl.hidden = true;
      emblemEl.innerHTML = "";
    }
  }

  document.getElementById("infoTitle").textContent = title;
  document.getElementById("infoText").textContent = text;
  document.getElementById("modalInfo").hidden = false;
}

function getScenarioGeoFeatures(sc) {
  return (window.TerritoryEngine && window.TerritoryEngine.getScenarioGeoFeatures(sc)) || [];
}

function regionKeyOf(sc, node) {
  return window.TerritoryEngine ? window.TerritoryEngine.regionKeyOf(sc, node) : (node.regionId || node.id);
}

// A split cell holds exactly one city, so its owner is that city's owner. This also fills cells
// that a saved or server territory map (keyed by the original region ids) does not know.
function ensureSplitRegionOwners(sc) {
  if (!sc || !sc.territoryMap) return;
  getScenarioGeoFeatures(sc).forEach(feat => {
    if (!feat.splitFrom) return;
    const node = (sc.nodes || []).find(n => n.id === feat.splitNodeId);
    if (node) sc.territoryMap[feat.id] = node.owner;
  });
}

// Bounds of the drawn land only, so the minimap fills its frame even when the scenario's
// map bounds leave wide empty margins (e.g. Three Kingdoms uses 0..99 x 0..99).
function getFeatureExtentBounds(feats, base) {
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  const visit = ring => ring.forEach(([lon, lat]) => {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  });
  feats.forEach(feat => {
    const g = feat.geometry;
    if (!g) return;
    if (g.type === "Polygon") g.coordinates.forEach(visit);
    else if (g.type === "MultiPolygon") g.coordinates.forEach(p => p.forEach(visit));
  });
  if (!(maxLon > minLon) || !(maxLat > minLat)) return base;
  return { ...base, minLon, maxLon, minLat, maxLat };
}

function buildScenarioMapThumbSvg(sc) {
  const isGeo = sc.mapBackdrop && sc.mapBackdrop.type === "geojson" && window.MAP_GEOJSON && window.MAP_GEOJSON[sc.mapBackdrop.geoKey];
  if (!isGeo) return "";
  ensureSplitRegionOwners(sc);
  // Same aspect as the fixed frame's inner box (.prev-map-thumb-wrap: 220x140 minus border and padding).
  const w = 206, h = 126;
  const excludeSet = Array.isArray(sc.mapBackdrop.excludeIds) ? new Set(sc.mapBackdrop.excludeIds) : null;
  const feats = getScenarioGeoFeatures(sc).filter(feat => !excludeSet || !excludeSet.has(feat.splitFrom || feat.id));
  const project = makeProjector(getFeatureExtentBounds(feats, sc.mapBackdrop.bounds), w, h, 6);
  const tMap = sc.territoryMap || {};

  const polys = feats.map(feat => {
    const ownerId = tMap[feat.id];
    const f = ownerId ? getFaction(sc, ownerId) : null;
    const fill = f ? f.color : "#1c2432";
    const fillOp = f ? "0.42" : "0.9";
    const stroke = f ? f.color : "#334155";
    const isInternal = feat.borderLevel === "internal";
    return `<path d="${geomToPath(feat.geometry, project)}" fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-opacity="${isInternal ? "0.25" : "0.7"}" stroke-width="${isInternal ? "0.4" : "0.8"}" />`;
  }).join("");

  const provBorders = window.MAP_PROVINCE_BORDERS && window.MAP_PROVINCE_BORDERS[sc.mapBackdrop.geoKey];
  const provSvg = Array.isArray(provBorders)
    ? provBorders.map(pb => `<path d="${ringToPath(pb.ring, project)}" fill="none" stroke="rgba(230,226,220,0.55)" stroke-width="0.9" />`).join("")
    : "";

  const dots = (sc.nodes || []).map(n => {
    if (typeof n.lon !== "number" || typeof n.lat !== "number") return "";
    const [x, y] = project(n.lon, n.lat);
    const f = getFaction(sc, n.owner);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.8" fill="${f.color}" stroke="#080a0f" stroke-width="0.5" />`;
  }).join("");

  return `<svg class="preview-map-thumb" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">${polys}${provSvg}${dots}</svg>`;
}

// --- SCENARIO SELECT ---
// A scenario marked in its data with status "in_development" (T064) is shown but cannot be started.
// A save that already exists for it can still be continued.
function isScenarioInDevelopment(sc) {
  return !!sc && sc.status === "in_development";
}

function hasScenarioSave(sc) {
  return !!sc && (!!progressMap[sc.id] || isScenarioCompleted(sc));
}

function canStartNewScenario(sc) {
  return !!sc && !isScenarioInDevelopment(sc);
}

// The first scenario that can be opened, for when the selected one is locked.
function pickOpenableScenarioId(currentId) {
  const list = window.SCENARIOS || [];
  const cur = list.find(s => s.id === currentId);
  if (cur && (canStartNewScenario(cur) || hasScenarioSave(cur))) return currentId;
  const open = list.find(s => canStartNewScenario(s) || hasScenarioSave(s));
  return open ? open.id : currentId;
}

function renderScenarioSelect() {
  activeScenarioId = pickOpenableScenarioId(activeScenarioId);
  const list = document.getElementById("scenarioList");
  list.innerHTML = window.SCENARIOS.map(sc => {
    const completed = isScenarioCompleted(sc);
    const hasProgress = !!progressMap[sc.id];
    const inDev = isScenarioInDevelopment(sc);
    const locked = inDev && !hasScenarioSave(sc);
    const badgeClass = completed ? "completed" : (hasProgress ? "" : "draft");
    const badgeText = completed ? t("badge_completed") : (hasProgress ? t("badge_in_progress") : t("badge_new"));
    const devTag = inDev ? ` <span class="si-dev">${t("badge_in_development")}</span>` : "";
    const tip = inDev ? ` title="${String(locked ? t("scenario_in_dev_tip") : t("scenario_in_dev_tip_continue")).replace(/"/g, "&quot;")}"` : "";
    return `
      <button class="scenario-item ${sc.id === activeScenarioId ? "active" : ""}${locked ? " in-dev" : ""}" data-id="${sc.id}"${locked ? ' aria-disabled="true"' : ""}${tip}>
        <div class="si-top">
          <span>${sc.name}${devTag}</span>
          ${locked ? "" : `<span class="si-badge ${badgeClass}">${badgeText}</span>`}
        </div>
      </button>
    `;
  }).join("");

  list.querySelectorAll(".scenario-item").forEach(btn => {
    btn.addEventListener("click", () => {
      const picked = window.SCENARIOS.find(s => s.id === btn.dataset.id);
      if (picked && !canStartNewScenario(picked) && !hasScenarioSave(picked)) {
        toast(t("scenario_in_dev_tip"));
        return;
      }
      activeScenarioId = btn.dataset.id;
      renderScenarioSelect();
    });
  });

  const sc = getScenario();
  const completed = isScenarioCompleted(sc);
  const hasProgress = !!progressMap[sc.id];
  const playBtn = document.getElementById("btnSelectPlay");
  if (playBtn) playBtn.disabled = !canStartNewScenario(sc) && !hasScenarioSave(sc);
  const isFixed = sc.kind === "fixed";
  // A scenario's own preview picture (e.g. Valkarion's planets) wins over the drawn territory map.
  const thumbSvg = sc.previewImage
    ? `<img class="preview-map-thumb preview-map-img" src="${String(sc.previewImage).replace(/"/g, "&quot;")}" alt="" />`
    : buildScenarioMapThumbSvg(sc);
  const statusColor = completed ? "#facc15" : (hasProgress ? "var(--sc-green)" : "var(--muted)");
  const statusText = completed ? t("meta_completed") : (hasProgress ? t("meta_saved") : t("meta_unstarted"));

  document.getElementById("scenarioPreview").innerHTML = `
    <div class="prev-head-row">
      <div>
        <div class="prev-arc">${sc.arc}</div>
        <div class="prev-title">${sc.name}</div>
      </div>
      <div class="prev-map-thumb-wrap">${thumbSvg}</div>
    </div>
    <p class="prev-desc">${sc.description}</p>
    <div class="prev-meta">
      <div class="prev-chip">
        <div class="k">${t("meta_factions")}</div>
        <div class="v">${t("meta_factions_val", { n: sc.factions.length })}</div>
      </div>
      <div class="prev-chip">
        <div class="k">${t("meta_heroes")}</div>
        <div class="v">${t("meta_heroes_val", { n: sc.heroes.length })}</div>
      </div>
      <div class="prev-chip">
        <div class="k">${t("meta_progress")}</div>
        <div class="v" style="color:${statusColor}">${statusText}</div>
      </div>
    </div>
    <div class="prev-kind">${t("meta_kind")}: ${isFixed ? t("kind_fixed_full") : t("kind_generative_full")}</div>
  `;

  const resetBtn = document.getElementById("btnSelectReset");
  if (resetBtn) {
    resetBtn.disabled = !(hasProgress || completed);
  }
}

function onSelectPlay() {
  const sc = getScenario();
  const completed = isScenarioCompleted(sc);
  if (completed || progressMap[sc.id]) {
    const titleEl = document.getElementById("continueModalTitle");
    const textEl = document.getElementById("continueModalText");
    if (titleEl) titleEl.textContent = completed ? t("completed_title") : t("continue_title");
    if (textEl) textEl.textContent = completed ? t("completed_text") : t("continue_text");
    // Starting over is a new start, so it is not offered for a scenario in development.
    const restartBtn = document.getElementById("btnContinueRestart");
    if (restartBtn) restartBtn.hidden = !canStartNewScenario(sc);
    document.getElementById("modalContinue").hidden = false;
  } else if (!canStartNewScenario(sc)) {
    toast(t("scenario_in_dev_tip"));
  } else {
    openScenarioIntro(sc);
  }
}

function openScenarioIntro(sc) {
  if (!canStartNewScenario(sc)) {
    toast(t("scenario_in_dev_tip"));
    return;
  }
  document.getElementById("introArc").textContent = sc.arc;
  document.getElementById("introTitle").textContent = sc.name;
  document.getElementById("introDesc").textContent = sc.description;
  const isFixed = sc.kind === "fixed";
  const raceWrap = document.querySelector(".race-picker-wrap");
  const mcWrap = document.querySelector(".mission-count-wrap");
  if (raceWrap) raceWrap.hidden = isFixed;
  if (mcWrap) mcWrap.hidden = isFixed;
  if (!isFixed) {
    selectedIntroRace = getScenarioRace(sc);
    renderRacePicker(sc);
    renderMissionCountSelect(sc);
    const iv = document.getElementById("chkIntroVoice");
    if (iv) iv.checked = !!getScenarioCfg(sc).enableVoice;
  }
  showScreen("intro");
}

function getScenarioFactionForRace(sc, race) {
  const r = String(race || "").toLowerCase();
  return (sc.factions || []).find(f => String(f.race || "").toLowerCase() === r) || sc.factions?.[0] || { id: "", name: getRaceLabel(race), race };
}

function updateWrHeaderFactionUi(sc) {
  const pRace = getScenarioRace(sc);
  const fac = getScenarioFactionForRace(sc, pRace);
  const raceEl = document.getElementById("wrPlayerRace");
  if (raceEl) {
    raceEl.innerHTML = `<img src="${getRaceIcon(pRace)}" alt="${pRace}" /><span>${fac.name}</span>`;
  }
  const switchBtn = document.getElementById("btnWrSwitchRace");
  if (switchBtn) {
    switchBtn.hidden = sc.kind === "fixed";
    switchBtn.disabled = isScenarioCompleted(sc) || liveCampaignPhase === "ending";
  }
}

function enterWarRoom() {
  const sc = getScenario();
  const fp = sc.nodes.find(n => n.flashpoint) || sc.nodes[0];
  selectedNodeId = fp ? fp.id : null;
  resetMapZoom();
  document.getElementById("wrScenarioTitle").textContent = sc.name;
  // Name this scenario's own Maps folder (T031), not the one of the scenario opened before.
  const curMission = getServerScenarioBundle(sc.id)?.worldState?.currentMission;
  updateHowToPlayTooltip(getScenarioDeployFolder(sc), curMission && curMission.fileName);
  if (isScenarioCompleted(sc)) {
    liveCampaignPhase = "ending";
    const endInfo = getScenarioEndingInfo(sc);
    const bannerEl = document.getElementById("missionBannerText");
    if (bannerEl) bannerEl.textContent = endInfo.fullBanner;
  } else if (liveCampaignPhase === "ending") {
    liveCampaignPhase = "ready_to_play";
  }
  updateWrHeaderFactionUi(sc);
  activeWrTab = "map";
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.wrTab === "map"));
  document.querySelectorAll(".wr-view").forEach(v => v.classList.toggle("active", v.id === "wr-view-map"));
  renderWarRoom(sc);
  showScreen("warroom");
  // Pull authoritative server state (worldState, diplomacy, choices, chronicle, turnPlan)
  fetchServerScenarioState(sc.id).then(applied => {
    if (applied && activeScreen === "warroom" && activeScenarioId === sc.id) {
      updateWrHeaderFactionUi(sc);
      renderWarRoom(sc);
    }
  });
}

// --- MID-CAMPAIGN PLAYABLE RACE SWITCHING ---
let pendingSwitchRace = "Zerg";

function updateSwitchMissionCountHint(val) {
  const hint = document.getElementById("switchMissionCountHint");
  if (!hint) return;
  hint.textContent = val === "infinite" ? t("mc_hint_inf") : t("mc_hint_n", { n: val });
}

function renderSwitchRacePanel(sc) {
  const curRace = getScenarioRace(sc);
  if (pendingSwitchRace === curRace) {
    pendingSwitchRace = ["Terran", "Zerg", "Protoss"].find(r => r !== curRace) || "Zerg";
  }

  document.querySelectorAll("#switchRacePicker .race-card").forEach(btn => {
    const r = btn.dataset.race;
    const isCurrent = r === curRace;
    const fac = getScenarioFactionForRace(sc, r);
    const nameEl = btn.querySelector(".race-name");
    const subEl = btn.querySelector(".race-sub");
    if (nameEl) nameEl.textContent = fac ? fac.name : getRaceLabel(r);
    if (subEl) {
      subEl.innerHTML = isCurrent
        ? `${getRaceLabel(r)} <span class="race-current-tag">${t("switch_race_current_tag")}</span>`
        : getRaceLabel(r);
    }
    btn.disabled = isCurrent;
    btn.classList.toggle("is-current", isCurrent);
    btn.classList.toggle("active", !isCurrent && r === pendingSwitchRace);
  });

  const sel = document.getElementById("switchMissionCountSelect");
  if (sel) {
    const opts = sc.missionCountOptions || [5, 10, 15, 20, "infinite"];
    const cfg = getScenarioCfg(sc);
    const curVal = String(cfg.limit || opts[1] || "10");
    sel.innerHTML = opts.map(o => {
      const val = String(o);
      const label = val === "infinite" ? t("mc_option_inf") : t("mc_option_n", { n: val });
      return `<option value="${val}" ${val === curVal ? "selected" : ""}>${label}</option>`;
    }).join("");
    const locked = isMissionCountLocked(sc);
    sel.disabled = locked;
    sel.classList.toggle("is-locked", locked);
    updateSwitchMissionCountHint(sel.value);
  }
}

function openSwitchRaceView() {
  const sc = getScenario();
  if (sc.kind === "fixed" || isScenarioCompleted(sc) || liveCampaignPhase === "ending") return;
  const curRace = getScenarioRace(sc);
  pendingSwitchRace = ["Terran", "Zerg", "Protoss"].find(r => r !== curRace) || "Zerg";
  renderSwitchRacePanel(sc);
  activeWrTab = "switch-race";
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
  document.querySelectorAll(".wr-view").forEach(v => v.classList.toggle("active", v.id === "wr-view-switch-race"));
  setBackdrop(getRaceBgKey(pendingSwitchRace), "dim-surface");
}

function closeSwitchRaceView() {
  const sc = getScenario();
  activeWrTab = "map";
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b.dataset.wrTab === "map"));
  document.querySelectorAll(".wr-view").forEach(v => v.classList.toggle("active", v.id === "wr-view-map"));
  setBackdrop(getRaceBgKey(getScenarioRace(sc)), "dim-warroom");
}

async function applySwitchRaceConfirmed() {
  // Check the Maps folder before anything changes, so cancelling leaves the campaign as it was.
  if (!(await ensureMissionFolderReady(document.getElementById("btnSwitchRaceApply")))) return;
  const sc = getScenario();
  const prevRace = getScenarioRace(sc);
  const newRace = pendingSwitchRace;
  const sel = document.getElementById("switchMissionCountSelect");
  const newLimit = sel ? sel.value : "10";
  const cfg = getScenarioCfg(sc);

  // Switch active race & reset mission counter while PRESERVING current territory map!
  raceMap[sc.id] = newRace;
  saveRaceMap(raceMap);
  campaignCfgMap[sc.id] = { limit: newLimit, completed: 0, enableVoice: !!cfg.enableVoice };
  saveCampaignCfgMap(campaignCfgMap);

  const newFaction = getScenarioFactionForRace(sc, newRace);
  const ownedNodes = (sc.nodes || []).filter(n => n.owner === newFaction.id);

  // If this faction was previously wiped out, revive 1 edge stronghold as a last-stand comeback base!
  let comebackNote = "";
  if (ownedNodes.length === 0 && sc.nodes && sc.nodes.length > 0) {
    const lastStand = sc.nodes[sc.nodes.length - 1];
    lastStand.owner = newFaction.id;
    lastStand.lossReason = null;
    if (window.TerritoryEngine?.StrategicGraph) {
      new window.TerritoryEngine.StrategicGraph(sc).rebuildPolygons(newFaction.id);
    }
    comebackNote = `${newFaction.name}의 최후 잔당이 ${lastStand.name}에서 대역전 반격을 개시합니다.`;
  } else {
    const total = (sc.nodes || []).length;
    comebackNote = `현재 ${newFaction.name} 보유 거점 ${ownedNodes.length}/${total}곳. 기존 전선 판도를 이어받아 작전을 개시합니다.`;
  }

  // Pick a compelling border target for the newly chosen faction (preferring recently contested/border enemy city)
  sc.nodes.forEach(n => { n.flashpoint = false; });
  const selectableIds = getSelectableNodeIds(sc);
  const candidates = sc.nodes.filter(n => selectableIds.has(n.id));
  const pickedTarget = candidates[0] || sc.nodes.find(n => n.owner !== newFaction.id) || sc.nodes[0];
  if (pickedTarget) {
    pickedTarget.flashpoint = true;
    selectedNodeId = pickedTarget.id;
  }

  const bCtx = pickedTarget ? getNodeBattleContext(sc, pickedTarget) : { battleType: "border_clash", enemyRace1: "", enemyRace2: "" };
  const preview = pickedTarget ? buildNodeMissionPreview(sc, pickedTarget) : null;
  const enemyOwnerFac = pickedTarget ? getFaction(sc, pickedTarget.owner) : null;
  const enemyRace1 = bCtx.enemyRace1 || (enemyOwnerFac && enemyOwnerFac.race !== newRace ? enemyOwnerFac.race : (prevRace !== newRace ? prevRace : ""));
  const battleType = bCtx.battleType || "border_clash";

  const applyBtn = document.getElementById("btnSwitchRaceApply");
  if (applyBtn) applyBtn.disabled = true;
  toast(t("toast_generating", { race: getRaceLabel(newRace) }));

  if (location.protocol !== "file:") {
    showBusyOverlay("종족 전환 및 미션 생성중...", "새 지휘 세력의 전선 판도와 반격 미션을 생성하고 있습니다.");
    try {
      const mapImageBase64 = shouldSendMapSnapshot() ? captureMapSnapshotPng(sc) : null;
      const res = await fetch("/api/switch-race", {
        method: "POST",
        headers: getApiJsonHeaders(),
        body: JSON.stringify({
          scenarioId: sc.id,
          race: newRace,
          previousRace: prevRace,
          missionLimit: newLimit,
          nodeName: pickedTarget ? pickedTarget.name : "핵심 전선 거점",
          battleType,
          enemyRace1,
          enemyRace2: bCtx.enemyRace2 || "",
          missionArchetype: preview ? preview.archetypeId : "counteroffensive",
          missionArchetypeLabel: preview ? preview.archetypeLabel : "전선 역습 공세",
          regionLore: preview ? preview.regionLore : "",
          missionOverview: preview ? preview.missionOverview : comebackNote,
          enableVoice: !!cfg.enableVoice,
          contextNote: comebackNote,
          mapImageBase64
        })
      });
      const data = await res.json();
      if (data && data.perf) console.info("[StarCraft Infinity PERF] start-campaign", data.perf);
      if (res.ok && data.ok) {
        applyServerScenarioState(sc, data);
        liveCampaignPhase = "ready_to_play";
        if (data.state?.activeHero) liveActiveHero = data.state.activeHero;
        if (pickedTarget && data.fileName) pickedTarget.file = data.fileName;
        rememberDeployFolder(sc.id, data.deployFolder);
        updateHowToPlayTooltip(getScenarioDeployFolder(sc), data.fileName);
        document.getElementById("missionBannerText").textContent = t("mission_banner_created");
        toast(data.message || t("toast_next_done"));
        await tryAutoDeployMissionToLocalFolder(data, sc.id);
      } else {
        showInfo(t("info_title"), `${data.error || t("toast_server_fail")}\n(HTTP ${res.status})`);
      }
    } catch {
      showInfo(t("info_title"), t("toast_server_fail"));
    } finally {
      hideBusyOverlay();
      if (applyBtn) applyBtn.disabled = false;
    }
  } else {
    liveCampaignPhase = "ready_to_play";
    if (applyBtn) applyBtn.disabled = false;
  }

  updateWrHeaderFactionUi(sc);
  saveScenarioMapState(sc);
  closeSwitchRaceView();
  renderWarRoom(sc);
}

// --- GEOJSON MAP RENDERER ---
function makeProjector(bounds, width = 860, height = 500, pad = 22) {
  const { minLon, maxLon, minLat, maxLat, cosLat } = bounds;
  const xScale = cosLat ? Math.cos(((minLat + maxLat) / 2) * Math.PI / 180) : 1;
  const lonSpan = (maxLon - minLon) * xScale;
  const latSpan = maxLat - minLat;
  const scale = Math.min((width - pad * 2) / lonSpan, (height - pad * 2) / latSpan);
  const offX = (width - lonSpan * scale) / 2;
  const offY = (height - latSpan * scale) / 2;
  return (lon, lat) => [offX + (lon - minLon) * xScale * scale, offY + (maxLat - lat) * scale];
}

function ringToPath(ring, project) {
  if (!ring || !ring.length) return "";
  let d = "";
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = project(ring[i][0], ring[i][1]);
    d += (i === 0 ? "M" : "L") + x.toFixed(1) + "," + y.toFixed(1);
  }
  return d + "Z";
}

function geomToPath(geom, project) {
  if (!geom) return "";
  if (geom.type === "Polygon") return geom.coordinates.map(r => ringToPath(r, project)).join(" ");
  if (geom.type === "MultiPolygon") return geom.coordinates.map(p => p.map(r => ringToPath(r, project)).join(" ")).join(" ");
  return "";
}

function buildAttackArrowsSvg(sc, targetNode, posMap, playerFacId) {
  if (!targetNode || isScenarioCompleted(sc)) return "";
  const targetPos = posMap[targetNode.id];
  if (!targetPos) return "";

  const allNodes = sc.nodes || [];
  const adjIds = new Set();
  (sc.routes || []).forEach(([a, b]) => {
    if (a === targetNode.id) adjIds.add(b);
    else if (b === targetNode.id) adjIds.add(a);
  });

  const distSq = (a, b) => {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return dx * dx + dy * dy;
  };

  function findClosestOriginForFaction(facId) {
    const tMap = sc.territoryMap || {};
    const owned = allNodes.filter(n => n.owner === facId && n.id !== targetNode.id && posMap[n.id]);
    if (!owned.length) return null;
    // Prefer nodes whose GeoJSON region is also visually owned by facId so arrows NEVER appear to launch from unowned territory
    const visuallyOwned = owned.filter(n => {
      const rk = regionKeyOf(sc, n);
      return !rk || !tMap[rk] || tMap[rk] === facId;
    });
    const verifiedOwned = visuallyOwned.length > 0 ? visuallyOwned : owned;
    const adjacent = verifiedOwned.filter(n => adjIds.has(n.id));
    const pool = adjacent.length > 0 ? adjacent : verifiedOwned;
    pool.sort((a, b) => distSq(posMap[a.id], targetPos) - distSq(posMap[b.id], targetPos));
    return pool[0];
  }

  const attackers = [];
  const usedFacIds = new Set();
  const usedOriginIds = new Set();

  function addAttackerFaction(facId, isPrimary) {
    if (!facId || facId === targetNode.owner || usedFacIds.has(facId)) return;
    const origin = findClosestOriginForFaction(facId);
    if (!origin || usedOriginIds.has(origin.id)) return;
    const fac = getFaction(sc, facId);
    if (!fac) return;
    usedFacIds.add(facId);
    usedOriginIds.add(origin.id);
    attackers.push({ origin, fac, isPrimary });
  }

  // 1) Primary attacker: Player faction strictly from the player's own controlled territory
  if (targetNode.owner !== playerFacId) {
    addAttackerFaction(playerFacId, true);

    // 2) For 3-way choice missions ONLY, also draw the 3rd faction's converging assault arrow
    //    launching strictly from an adjacent city owned by that 3rd faction!
    const planOffers = getServerScenarioBundle(sc.id)?.turnPlan?.missionOffers;
    const offer = Array.isArray(planOffers) ? planOffers.find(o => o.nodeId === targetNode.id) : null;
    const bCtx = getNodeBattleContext(sc, targetNode);
    const isThreeWay = (offer && offer.missionType === "three_way_choice")
      || (!offer && bCtx.battleType === "three_way_junction");
    if (isThreeWay) {
      const targetOwnerFac = getFaction(sc, targetNode.owner);
      const targetOwnerRace = targetOwnerFac ? String(targetOwnerFac.race || "").toLowerCase() : "";
      const pRaceLower = String(getScenarioRace(sc) || "").toLowerCase();
      const thirdRace = (offer && offer.enemyRace2) ? String(offer.enemyRace2).toLowerCase() : "";

      const adjThirdFacIds = Array.from(new Set(
        Array.from(adjIds)
          .map(id => allNodes.find(n => n.id === id))
          .filter(n => {
            if (!n || !n.owner || n.owner === playerFacId || n.owner === targetNode.owner) return false;
            const nf = getFaction(sc, n.owner);
            if (!nf || !nf.race) return false;
            const rLower = String(nf.race).toLowerCase();
            if (rLower === pRaceLower || rLower === targetOwnerRace) return false;
            return !thirdRace || rLower === thirdRace;
          })
          .map(n => n.owner)
      ));

      if (adjThirdFacIds.length > 0) {
        // The generated .scx mission is a 3-player battle (player + target owner + ONE third faction),
        // so draw only the third faction whose launch city is closest to the target.
        // (N-way battles with 5-8 player maps are on the README roadmap.)
        const closestThird = adjThirdFacIds
          .map(fid => ({ fid, origin: findClosestOriginForFaction(fid) }))
          .filter(x => x.origin)
          .sort((a, b) => distSq(posMap[a.origin.id], targetPos) - distSq(posMap[b.origin.id], targetPos))[0];
        if (closestThird) addAttackerFaction(closestThird.fid, false);
      } else if (thirdRace) {
        const thirdFac = (sc.factions || []).find(f => String(f.race || "").toLowerCase() === thirdRace && f.id !== playerFacId && f.id !== targetNode.owner);
        if (thirdFac) addAttackerFaction(thirdFac.id, false);
      }
    }
  }

  if (!attackers.length) return "";

  const dur = "2.2s";
  const kt = "0;0.10;0.62;0.82;1";

  const arrowsMarkup = attackers.map((atk, idx) => {
    const oPos = posMap[atk.origin.id];
    const dx = targetPos.x - oPos.x;
    const dy = targetPos.y - oPos.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 10) return "";

    const sign = idx % 2 === 0 ? -1 : 1;
    const d = computeAssaultArcPath(oPos.x, oPos.y, targetPos.x, targetPos.y, sign, 1.0);
    const pathId = `assaultPath_${idx}`;
    const color = atk.fac.color || "#6dff5c";
    const delay = (idx * 0.32).toFixed(2) + "s";
    const isOriginSelectable = getSelectableNodeIds(sc).has(atk.origin.id);
    const originIcon = getKnownRaceIcon(atk.fac.race);
    // Attack origins are a small DIAMOND badge with no pulse, so they never look like the
    // round, pulsing "selectable next operation" cities.
    const oR = 11;
    const oIcon = oR * 1.15;
    const ox = oPos.x, oy = oPos.y;
    const diamond = `${ox.toFixed(1)},${(oy - oR).toFixed(1)} ${(ox + oR).toFixed(1)},${oy.toFixed(1)} ${ox.toFixed(1)},${(oy + oR).toFixed(1)} ${(ox - oR).toFixed(1)},${oy.toFixed(1)}`;
    const originTip = `${atk.origin.name} · ${atk.fac.name} — ${t("map_origin_tip")}`;

    return `
      <g class="assault-arrow-unit" data-from="${atk.origin.id}" data-to="${targetNode.id}" data-ox="${oPos.x.toFixed(2)}" data-oy="${oPos.y.toFixed(2)}" data-tx="${targetPos.x.toFixed(2)}" data-ty="${targetPos.y.toFixed(2)}" data-sign="${sign}">
        <!-- Attack origin: static diamond badge (no pulse) -->
        ${!isOriginSelectable ? `<g class="zoom-anchor assault-origin-badge" pointer-events="visiblePainted" data-cx="${ox.toFixed(1)}" data-cy="${oy.toFixed(1)}">
          <title>${originTip}</title>
          <polygon class="assault-origin-mark" points="${diamond}" fill="${originIcon ? "rgba(10, 7, 10, 0.92)" : color}" stroke="${color}" stroke-width="2" stroke-linejoin="round" />
          ${originIcon ? `<image class="assault-origin-icon" href="${originIcon}" x="${(ox - oIcon / 2).toFixed(1)}" y="${(oy - oIcon / 2).toFixed(1)}" width="${oIcon.toFixed(1)}" height="${oIcon.toFixed(1)}" pointer-events="none" />` : ""}
          <text class="assault-origin-label" x="${ox.toFixed(1)}" y="${(oy + oR + 13).toFixed(1)}" font-size="11" font-weight="700" text-anchor="middle" pointer-events="none">${atk.origin.name}</text>
        </g>` : ""}

        <!-- Wide soft glowing trail -->
        <path id="${pathId}" class="arrow-stroke-path" data-base-sw="6.0" vector-effect="non-scaling-stroke" d="${d}" pathLength="100" fill="none" stroke="${color}" stroke-width="6.0" stroke-linecap="round" stroke-dasharray="100" stroke-dashoffset="100" opacity="0">
          <animate attributeName="stroke-dashoffset" values="100;84;0;0;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0;0.34;0.42;0.34;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
        </path>

        <!-- Crisp core tactical shaft -->
        <path class="arrow-stroke-path" data-base-sw="2.8" vector-effect="non-scaling-stroke" d="${d}" pathLength="100" fill="none" stroke="${color}" stroke-width="2.8" stroke-linecap="round" stroke-dasharray="100" stroke-dashoffset="100" opacity="0">
          <animate attributeName="stroke-dashoffset" values="100;84;0;0;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0;0.95;1;0.9;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
        </path>

        <!-- Inner bright highlight streak -->
        <path class="arrow-stroke-path" data-base-sw="1.0" vector-effect="non-scaling-stroke" d="${d}" pathLength="100" fill="none" stroke="#ffffff" stroke-width="1.0" stroke-linecap="round" stroke-dasharray="100" stroke-dashoffset="100" opacity="0">
          <animate attributeName="stroke-dashoffset" values="100;84;0;0;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0;0.62;0.72;0.6;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
        </path>

        <!-- Synchronized sweeping arrowhead chevron locked to the leading tip -->
        <g opacity="0">
          <g class="arrow-head-scale">
            <polygon points="4,0 -8,-5.5 -5,0 -8,5.5" fill="${color}" stroke="#ffffff" stroke-width="0.9" stroke-linejoin="round" />
          </g>
          <animateMotion dur="${dur}" begin="${delay}" repeatCount="indefinite" rotate="auto" calcMode="linear" keyPoints="0;0.16;1;1;1" keyTimes="${kt}">
            <mpath href="#${pathId}" />
          </animateMotion>
          <animate attributeName="opacity" values="0;1;1;0.92;0" keyTimes="${kt}" dur="${dur}" begin="${delay}" repeatCount="indefinite" />
        </g>

      </g>
    `;
  }).join("");

  return `<g class="assault-arrow-layer" pointer-events="none">${arrowsMarkup}</g>`;
}

// --- MAP ZOOM & PAN CONTROLLER (Wheel + Vertical Slider + Drag Pan + Adaptive Scale) ---
const MAP_BASE_W = 860;
const MAP_BASE_H = 500;
const MAP_MIN_ZOOM = 1.0;
let mapMaxZoom = 12.0;
const mapView = { zoom: 1.0, x: 0, y: 0 };
let mapJustDragged = false;

function computeDynamicMaxZoom(feats, project) {
  if (!Array.isArray(feats) || !feats.length || !project) return 10.0;
  const spans = [];
  for (const feat of feats) {
    const geom = feat && feat.geometry;
    if (!geom || !geom.coordinates) continue;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const visitRing = ring => {
      if (!Array.isArray(ring)) return;
      for (const pt of ring) {
        if (!Array.isArray(pt) || pt.length < 2) continue;
        const [x, y] = project(pt[0], pt[1]);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    };
    if (geom.type === "Polygon") {
      geom.coordinates.forEach(visitRing);
    } else if (geom.type === "MultiPolygon") {
      geom.coordinates.forEach(poly => poly.forEach(visitRing));
    }
    const w = maxX - minX;
    const h = maxY - minY;
    // Ignore tiny islet specks (< 10 SVG units) so smallest real country/region fills the screen cleanly
    if (Number.isFinite(w) && Number.isFinite(h) && Math.max(w, h) >= 12) {
      const zFit = Math.min(MAP_BASE_W / Math.max(w * 1.12, 12), MAP_BASE_H / Math.max(h * 1.12, 10));
      spans.push(zFit);
    }
  }
  if (!spans.length) return 10.0;
  spans.sort((a, b) => b - a); // descending zoom needed (smallest regions first)
  // Pick the 5th-percentile smallest meaningful region so tiny countries (e.g. Korea/Taiwan) fill the viewport
  const pickIdx = Math.min(spans.length - 1, Math.floor(spans.length * 0.05));
  return Math.max(6.0, Math.min(24.0, Math.round(spans[pickIdx] * 10) / 10));
}

function clampMapView() {
  mapView.zoom = Math.max(MAP_MIN_ZOOM, Math.min(mapMaxZoom, mapView.zoom));
  const vw = MAP_BASE_W / mapView.zoom;
  const vh = MAP_BASE_H / mapView.zoom;
  mapView.x = Math.max(0, Math.min(MAP_BASE_W - vw, mapView.x));
  mapView.y = Math.max(0, Math.min(MAP_BASE_H - vh, mapView.y));
}

function computeAssaultArcPath(ox, oy, tx, ty, sign, nodeScale) {
  const dx = tx - ox;
  const dy = ty - oy;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return `M ${ox.toFixed(2)},${oy.toFixed(2)} L ${tx.toFixed(2)},${ty.toFixed(2)}`;
  const ux = dx / dist;
  const uy = dy / dist;
  // Scale start/end offsets in exact lockstep with zoom-compensated circle radii so arrows ALWAYS kiss the dots!
  const startPad = Math.min(11 * nodeScale, dist * 0.25);
  const endPad = Math.min(15.5 * nodeScale, dist * 0.32);
  const sx = ox + ux * startPad;
  const sy = oy + uy * startPad;
  const ex = tx - ux * endPad;
  const ey = ty - uy * endPad;
  const mx = (sx + ex) / 2;
  const my = (sy + ey) / 2;
  const bend = Math.min(34, Math.max(8 * nodeScale, dist * 0.18)) * sign;
  const cx = mx - uy * bend;
  const cy = my + ux * bend;
  return `M ${sx.toFixed(2)},${sy.toFixed(2)} Q ${cx.toFixed(2)},${cy.toFixed(2)} ${ex.toFixed(2)},${ey.toFixed(2)}`;
}

function applyMapZoomCompensation(svg) {
  if (!svg) return;
  const z = Math.max(1.0, mapView.zoom);
  // Generous readable scale when zoomed in (markers & origin cities remain crisp and easy to click)
  const nodeScale = Math.max(0.22, 1 / Math.pow(z, 0.62));
  const borderFactor = 1 / Math.pow(z, 0.28);
  const arrowFactor = Math.max(0.65, 1 / Math.pow(z, 0.18));

  svg.querySelectorAll(".zoom-anchor").forEach(el => {
    const cx = el.dataset.cx;
    const cy = el.dataset.cy;
    if (z <= 1.001) {
      el.removeAttribute("transform");
    } else {
      el.setAttribute("transform", `translate(${cx},${cy}) scale(${nodeScale.toFixed(4)}) translate(${-Number(cx)},${-Number(cy)})`);
    }
  });

  // Recompute assault arrow paths with zoom-matched start/end padding so endpoints ALWAYS meet the city dots exactly
  svg.querySelectorAll(".assault-arrow-unit").forEach(unit => {
    const ox = Number(unit.dataset.ox);
    const oy = Number(unit.dataset.oy);
    const tx = Number(unit.dataset.tx);
    const ty = Number(unit.dataset.ty);
    const sign = Number(unit.dataset.sign || -1);
    if (!Number.isFinite(ox) || !Number.isFinite(tx)) return;
    const nextD = computeAssaultArcPath(ox, oy, tx, ty, sign, nodeScale);
    unit.querySelectorAll(".arrow-stroke-path").forEach(p => p.setAttribute("d", nextD));
  });

  svg.querySelectorAll(".arrow-head-scale").forEach(el => {
    if (z <= 1.001) el.removeAttribute("transform");
    else el.setAttribute("transform", `scale(${nodeScale.toFixed(4)})`);
  });

  svg.querySelectorAll(".geo-border-path").forEach(el => {
    const baseSw = Number(el.dataset.baseSw || 1.2);
    el.setAttribute("stroke-width", Math.max(0.35, baseSw * borderFactor).toFixed(2));
  });

  svg.querySelectorAll(".arrow-stroke-path").forEach(el => {
    const baseSw = Number(el.dataset.baseSw || 2.5);
    el.setAttribute("stroke-width", Math.max(0.85, baseSw * arrowFactor).toFixed(2));
  });
}

function applyMapViewBox() {
  clampMapView();
  const svg = document.getElementById("strategicMap");
  const vw = MAP_BASE_W / mapView.zoom;
  const vh = MAP_BASE_H / mapView.zoom;
  if (svg) {
    svg.setAttribute("viewBox", `${mapView.x.toFixed(2)} ${mapView.y.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`);
    svg.classList.toggle("zoomed", mapView.zoom > 1.001);
    applyMapZoomCompensation(svg);
  }
  const slider = document.getElementById("mapZoomSlider");
  if (slider) {
    slider.max = String(Math.round(mapMaxZoom * 100));
    slider.value = String(Math.round(mapView.zoom * 100));
  }
  const btnIn = document.getElementById("btnMapZoomIn");
  if (btnIn) btnIn.disabled = mapView.zoom >= mapMaxZoom - 0.001;
  const btnOut = document.getElementById("btnMapZoomOut");
  if (btnOut) btnOut.disabled = mapView.zoom <= MAP_MIN_ZOOM + 0.001;
}

function setMapZoom(nextZoom, pivotSvgX, pivotSvgY) {
  const oldW = MAP_BASE_W / mapView.zoom;
  const oldH = MAP_BASE_H / mapView.zoom;
  const clamped = Math.max(MAP_MIN_ZOOM, Math.min(mapMaxZoom, nextZoom));
  const newW = MAP_BASE_W / clamped;
  const newH = MAP_BASE_H / clamped;

  const px = typeof pivotSvgX === "number" ? pivotSvgX : (mapView.x + oldW / 2);
  const py = typeof pivotSvgY === "number" ? pivotSvgY : (mapView.y + oldH / 2);
  const rx = (px - mapView.x) / oldW;
  const ry = (py - mapView.y) / oldH;

  mapView.zoom = clamped;
  mapView.x = px - rx * newW;
  mapView.y = py - ry * newH;
  applyMapViewBox();
}

function resetMapZoom() {
  mapView.zoom = 1.0;
  mapView.x = 0;
  mapView.y = 0;
  applyMapViewBox();
}

(function initMapZoomAndPan() {
  const svg = document.getElementById("strategicMap");
  if (!svg) return;

  // Mouse wheel zoom centered on cursor
  svg.addEventListener("wheel", e => {
    e.preventDefault();
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const vw = MAP_BASE_W / mapView.zoom;
    const vh = MAP_BASE_H / mapView.zoom;
    const fx = (e.clientX - rect.left) / rect.width;
    const fy = (e.clientY - rect.top) / rect.height;
    const pivotX = mapView.x + fx * vw;
    const pivotY = mapView.y + fy * vh;
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    setMapZoom(mapView.zoom * factor, pivotX, pivotY);
  }, { passive: false });

  // Drag-to-pan when zoomed in (NEVER call setPointerCapture on pointerdown — that steals click from SVG child nodes!)
  let dragging = false;
  let startClientX = 0, startClientY = 0;
  let startViewX = 0, startViewY = 0;

  svg.addEventListener("pointerdown", e => {
    if (e.button !== 0 || mapView.zoom <= 1.001) return;
    dragging = true;
    mapJustDragged = false;
    startClientX = e.clientX;
    startClientY = e.clientY;
    startViewX = mapView.x;
    startViewY = mapView.y;
  });

  window.addEventListener("pointermove", e => {
    if (!dragging) return;
    const dxPx = e.clientX - startClientX;
    const dyPx = e.clientY - startClientY;
    if (!mapJustDragged && Math.hypot(dxPx, dyPx) <= 6) return;
    mapJustDragged = true;
    svg.classList.add("panning");
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const vw = MAP_BASE_W / mapView.zoom;
    const vh = MAP_BASE_H / mapView.zoom;
    mapView.x = startViewX - (dxPx / rect.width) * vw;
    mapView.y = startViewY - (dyPx / rect.height) * vh;
    applyMapViewBox();
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    svg.classList.remove("panning");
    if (mapJustDragged) {
      setTimeout(() => { mapJustDragged = false; }, 60);
    }
  };
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);

  // Single delegated click handler for selectable cities (works reliably at ANY zoom level!)
  svg.addEventListener("click", e => {
    if (mapJustDragged) return;
    const nodeEl = e.target && typeof e.target.closest === "function"
      ? e.target.closest(".map-node.selectable")
      : null;
    if (!nodeEl) return;
    const nid = nodeEl.dataset.id;
    if (!nid) return;
    selectedNodeId = nid;
    const sc = getScenario();
    renderMap(sc);
    renderInspector(sc);
  });

  // Vertical zoom slider & buttons
  const slider = document.getElementById("mapZoomSlider");
  if (slider) {
    slider.addEventListener("input", e => {
      setMapZoom(Number(e.target.value) / 100);
    });
  }
  const btnIn = document.getElementById("btnMapZoomIn");
  if (btnIn) btnIn.addEventListener("click", () => setMapZoom(mapView.zoom * 1.35));
  const btnOut = document.getElementById("btnMapZoomOut");
  if (btnOut) btnOut.addEventListener("click", () => setMapZoom(mapView.zoom / 1.35));
})();

function renderMap(sc) {
  const svg = document.getElementById("strategicMap");
  const isGeo = sc.mapBackdrop.type === "geojson" && window.MAP_GEOJSON && window.MAP_GEOJSON[sc.mapBackdrop.geoKey];
  const project = isGeo ? makeProjector(sc.mapBackdrop.bounds) : null;

  let backdrop = "";
  if (isGeo) {
    const excludeSet = Array.isArray(sc.mapBackdrop.excludeIds) ? new Set(sc.mapBackdrop.excludeIds) : null;
    ensureSplitRegionOwners(sc);
    const feats = getScenarioGeoFeatures(sc).filter(feat => !excludeSet || !excludeSet.has(feat.splitFrom || feat.id));
    mapMaxZoom = computeDynamicMaxZoom(feats, project);
    const tMap = sc.territoryMap || {};
    backdrop = feats.map(feat => {
      const ownerId = tMap[feat.id];
      const f = ownerId ? getFaction(sc, ownerId) : null;
      const fill = f ? f.color : "#171d27";
      const fillOp = f ? "0.30" : "0.9";
      const stroke = f ? f.color : "#2a313c";
      const isInternal = feat.borderLevel === "internal" || feat.properties?.borderLevel === "internal";
      const strokeW = isInternal ? "0.65" : "1.5";
      const strokeOp = isInternal ? "0.28" : (f ? "0.72" : "0.9");
      return `<path class="geo-border-path" data-base-sw="${strokeW}" vector-effect="non-scaling-stroke" d="${geomToPath(feat.geometry, project)}" fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-opacity="${strokeOp}" stroke-width="${strokeW}"><title>${feat.name}${f ? " · " + f.name : ""}</title></path>`;
    }).join("");

    // Render major rivers (Yellow River / Yangtze River) when configured for this map
    const rivers = window.MAP_RIVERS && window.MAP_RIVERS[sc.mapBackdrop.geoKey];
    if (Array.isArray(rivers)) {
      backdrop += rivers.map(rv => {
        if (!rv.points || rv.points.length < 2) return "";
        const d = rv.points.map((pt, idx) => {
          const [rx, ry] = project(pt[0], pt[1]);
          return (idx === 0 ? "M" : "L") + rx.toFixed(1) + "," + ry.toFixed(1);
        }).join(" ");
        return `<path class="geo-border-path" data-base-sw="1.9" vector-effect="non-scaling-stroke" d="${d}" fill="none" stroke="rgba(56, 189, 248, 0.36)" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" pointer-events="none" />`;
      }).join("");
    }

    // Render bold major province/country overlay borders & subtle region labels
    const provBorders = window.MAP_PROVINCE_BORDERS && window.MAP_PROVINCE_BORDERS[sc.mapBackdrop.geoKey];
    if (Array.isArray(provBorders)) {
      backdrop += provBorders.map(pb => {
        const d = ringToPath(pb.ring, project);
        const [lx, ly] = project(pb.cx, pb.cy);
        return `<path class="geo-border-path" data-base-sw="1.6" vector-effect="non-scaling-stroke" d="${d}" fill="none" stroke="rgba(230,226,220,0.62)" stroke-width="1.6" pointer-events="none" />` +
               `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" fill="rgba(230,226,220,0.34)" font-size="11" font-weight="800" text-anchor="middle" pointer-events="none">${pb.name}</text>`;
      }).join("");
    }

    const provLabels = window.MAP_PROVINCE_LABELS && window.MAP_PROVINCE_LABELS[sc.mapBackdrop.geoKey];
    if (Array.isArray(provLabels)) {
      backdrop += provLabels.map(pl => {
        const [lx, ly] = project(pl.lon, pl.lat);
        return `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" fill="rgba(253, 230, 138, 0.34)" font-size="13" font-weight="800" letter-spacing="2" text-anchor="middle" pointer-events="none">${pl.name}</text>`;
      }).join("");
    }
  }

  const posMap = {};
  sc.nodes.forEach(n => {
    if (isGeo && typeof n.lon === "number" && typeof n.lat === "number") {
      const [x, y] = project(n.lon, n.lat);
      posMap[n.id] = { x, y };
    } else {
      posMap[n.id] = { x: n.x, y: n.y };
    }
  });

  // Dashed route lines removed for cleaner strategic map readability
  const routesSvg = "";

  const playerFaction = getFaction(sc, getPlayerFactionId(sc));
  const selectableIds = getSelectableNodeIds(sc);
  if (!selectableIds.has(selectedNodeId)) {
    const firstSel = Array.from(selectableIds)[0];
    if (firstSel) selectedNodeId = firstSel;
  }

  // Arrows are drawn UNDER the cities so a fading arrow never passes over a city label.
  // Their origin marks replace the plain dot of a locked origin city.
  const selectedTargetNode = sc.nodes.find(n => n.id === selectedNodeId && selectableIds.has(n.id)) || null;
  const attackArrowsSvg = buildAttackArrowsSvg(sc, selectedTargetNode, posMap, getPlayerFactionId(sc));
  const arrowOriginIds = new Set(Array.from(attackArrowsSvg.matchAll(/data-from="([^"]+)"/g), m => m[1]));

  const lockedNodesSvg = sc.nodes.filter(n => !selectableIds.has(n.id) && !arrowOriginIds.has(n.id)).map(n => {
    const p = posMap[n.id];
    const f = getFaction(sc, n.owner);
    return `
      <g class="map-node locked" data-id="${n.id}">
        <title>${n.name} · ${f.name}</title>
        <g class="zoom-anchor" data-cx="${p.x.toFixed(1)}" data-cy="${p.y.toFixed(1)}">
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.6" fill="${f.color}" stroke="#090b10" stroke-width="1.2" />
        </g>
      </g>
    `;
  }).join("");

  const selectableNodesSvg = sc.nodes.filter(n => selectableIds.has(n.id)).map(n => {
    const p = posMap[n.id];
    const selected = n.id === selectedNodeId;
    const r = selected ? 14.5 : 12.5;
    const iconSize = r * 1.38;
    // Mark = race that currently controls the city; the outer flash ring stays in the player's
    // color so the city still reads as "attackable".
    const ownerFac = getFaction(sc, n.owner);
    const iconHref = getKnownRaceIcon(ownerFac.race);
    const strokeColor = n.isDeepStrike ? "#38bdf8" : playerFaction.color;
    const coreColor = n.isDeepStrike ? "#38bdf8" : (ownerFac.color || playerFaction.color);
    return `
      <g class="map-node selectable" data-id="${n.id}">
        <g class="zoom-anchor" data-cx="${p.x.toFixed(1)}" data-cy="${p.y.toFixed(1)}">
          <circle class="node-hit" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r + 8}" fill="transparent" />
          <circle class="flash-ring" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r + 5.5}" fill="none" stroke="${strokeColor}" stroke-width="${selected ? 2.4 : 1.6}" pointer-events="none" />
          ${selected ? `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r + 4.5}" fill="none" stroke="#ffffff" stroke-width="2" pointer-events="none" />` : ""}
          <circle class="node-core" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="rgba(10, 7, 10, 0.92)" stroke="${coreColor}" stroke-width="2.2" />
          ${iconHref ? `<image class="node-race-icon" href="${iconHref}" x="${(p.x - iconSize / 2).toFixed(1)}" y="${(p.y - iconSize / 2).toFixed(1)}" width="${iconSize.toFixed(1)}" height="${iconSize.toFixed(1)}" pointer-events="none" />` : ""}
          <text x="${p.x.toFixed(1)}" y="${(p.y + r + 16).toFixed(1)}" fill="${selected ? '#ffffff' : '#f1ede8'}" font-size="${selected ? '13.5' : '12.5'}" font-weight="800" text-anchor="middle" style="paint-order:stroke;stroke:#090b10;stroke-width:3.4px;stroke-linejoin:round;">${n.name}</text>
        </g>
      </g>
    `;
  }).join("");

  const nodesSvg = lockedNodesSvg + selectableNodesSvg;

  svg.innerHTML = backdrop + routesSvg + attackArrowsSvg + nodesSvg;
  applyMapViewBox();
  if (typeof svg.setCurrentTime === "function") {
    try { svg.setCurrentTime(0); } catch {}
  }

  document.getElementById("mapLegend").innerHTML = sc.factions
    .filter(f => {
      const alive = (sc.nodes || []).some(n => n.owner === f.id);
      // Hide minor warlords when absent, and hide Protoss in Earth Invasion before their 1/3 orbital arrival!
      if (f.minor && !alive) return false;
      if (sc.id === "earth_invasion" && f.id === "protoss_exped" && !alive && !(sc._triggeredEvents && sc._triggeredEvents.has("earth_protoss_arrival"))) {
        return false;
      }
      return true;
    })
    .map(f => {
      const alive = (sc.nodes || []).some(n => n.owner === f.id);
      return `<span class="legend-item${alive ? "" : " eliminated"}"><img class="legend-race-icon" src="${getRaceIcon(f.race)}" alt="${f.race}" /><span class="legend-dot" style="background:${f.color}"></span>${f.name}</span>`;
    }).join("");

  const fp = sc.nodes.find(n => n.id === selectedNodeId) || sc.nodes.find(n => selectableIds.has(n.id)) || sc.nodes[0];
  // No flashpoint is left once the campaign is won (T034).
  document.getElementById("nextLabel").innerHTML = fp && !isConquestComplete(sc) ? `${t("flashpoint_label")}: <strong>${fp.name}</strong>` : "";
}

function getNodeBattleContext(sc, node) {
  const playerRace = getScenarioRace(sc);
  const playerFacId = getPlayerFactionId(sc);

  const adjIds = new Set();
  (sc.routes || []).forEach(([a, b]) => {
    if (a === node.id) adjIds.add(b);
    else if (b === node.id) adjIds.add(a);
  });

  const ownerFac = node.owner ? getFaction(sc, node.owner) : null;
  const ownerRace = ownerFac ? ownerFac.race : "";

  // Other rival factions directly bordering this target city (excluding player & target owner)
  const contestingOtherRaces = [];
  adjIds.forEach(aid => {
    const an = (sc.nodes || []).find(x => x.id === aid);
    if (!an || !an.owner || an.owner === playerFacId || an.owner === node.owner) return;
    const af = getFaction(sc, an.owner);
    if (!af || !af.race) return;
    if (String(af.race).toLowerCase() === String(playerRace).toLowerCase()) return;
    if (ownerRace && String(af.race).toLowerCase() === String(ownerRace).toLowerCase()) return;
    if (!contestingOtherRaces.includes(af.race)) contestingOtherRaces.push(af.race);
  });

  const hasPlayerNeighbor = Array.from(adjIds).some(aid => {
    const an = (sc.nodes || []).find(x => x.id === aid);
    return an && an.owner === playerFacId;
  });

  const uniqueEnemyRaces = [];
  if (ownerFac && node.owner !== playerFacId && ownerRace) {
    uniqueEnemyRaces.push(ownerRace);
  }
  contestingOtherRaces.forEach(r => {
    if (!uniqueEnemyRaces.includes(r)) uniqueEnemyRaces.push(r);
  });

  // Check if this enemy node is completely surrounded by player territory (interior remnant cleanup)
  const hasSameOwnerNeighbor = Array.from(adjIds).some(aid => {
    const an = (sc.nodes || []).find(x => x.id === aid);
    return an && an.owner === node.owner;
  });

  let battleType = "border_clash";
  let labelKey = "bf_border_clash";
  if (node.owner === playerFacId && uniqueEnemyRaces.length === 0) {
    battleType = "interior_cleanup";
    labelKey = "bf_interior_cleanup";
  } else if (node.owner !== playerFacId && hasPlayerNeighbor && !hasSameOwnerNeighbor && contestingOtherRaces.length === 0) {
    battleType = "interior_cleanup";
    labelKey = "bf_interior_cleanup";
  } else if (node.owner !== playerFacId && hasPlayerNeighbor && contestingOtherRaces.length >= 1) {
    // True 3-way clash ONLY when target is owned by Enemy A AND directly bordered by BOTH Player AND Rival Enemy B (different race)
    battleType = "three_way_junction";
    labelKey = "bf_three_way";
  }
  return {
    battleType,
    label: t(labelKey),
    enemyRace1: uniqueEnemyRaces[0] || "",
    enemyRace2: uniqueEnemyRaces[1] || ""
  };
}

// --- KOREAN PARTICLE (조사) HELPER & THREE KINGDOMS YEAR / HISTORICAL MATCHER ---
function koJosa(word, pair) {
  const w = String(word || "").trim();
  let lastHangul = -1;
  for (let i = w.length - 1; i >= 0; i--) {
    const code = w.charCodeAt(i);
    if (code >= 0xac00 && code <= 0xd7a3) {
      lastHangul = code;
      break;
    }
  }
  const jong = lastHangul >= 0 ? (lastHangul - 0xac00) % 28 : 0;
  const hasBatchim = jong !== 0;
  if (pair === "이/가") return w + (hasBatchim ? "이" : "가");
  if (pair === "을/를") return w + (hasBatchim ? "을" : "를");
  if (pair === "은/는") return w + (hasBatchim ? "은" : "는");
  if (pair === "과/와") return w + (hasBatchim ? "과" : "와");
  if (pair === "으로/로") return w + (hasBatchim && jong !== 8 ? "으로" : "로");
  return w;
}

function hashSeed(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function pickBySeed(seed, list) {
  if (!list || !list.length) return "";
  return list[seed % list.length];
}

function getScenarioCampaignYear(sc) {
  if (!sc || sc.id !== "three_kingdoms") return null;
  const cfg = getScenarioCfg(sc);
  const done = cfg.completed || 0;
  if (cfg.limit === "infinite") {
    return 184 + (done % 18) * 3;
  }
  const limit = Math.max(1, Number(cfg.limit) || 10);
  const p = Math.min(1, done / limit);
  // Non-linear Three Kingdoms timeline (184 -> 194 -> 204 -> 208 -> 219 -> 230 -> 234)
  const anchors = [
    [0.00, 184],
    [0.18, 194],
    [0.36, 200],
    [0.52, 208],
    [0.68, 215],
    [0.80, 222],
    [0.92, 228],
    [1.00, 234]
  ];
  for (let i = 0; i < anchors.length - 1; i++) {
    const [p0, y0] = anchors[i];
    const [p1, y1] = anchors[i + 1];
    if (p <= p1) {
      const ratio = p1 > p0 ? (p - p0) / (p1 - p0) : 0;
      return Math.round(y0 + (y1 - y0) * ratio);
    }
  }
  return 234;
}

function getTerrainTacticalFlavor(node) {
  const lore = `${node.brief || ""} ${node.mission || ""} ${node.tileset || ""}`;
  if (/장강|수군|해안|항만|삼각주|환초|만|무역항|수로|해상|섬|도하/.test(lore)) {
    return {
      feature: "수륙 연결로와 도하 지점",
      approach: "수상·측면 보급선을 차단하고 교두보를 조기에 확보하는 강습 작전",
      terrainNoun: "강안·해상 요충"
    };
  }
  if (/산악|협곡|능선|고원|고지|절벽|관문|성채|요새|삼협|잔도/.test(lore)) {
    return {
      feature: "험준한 고지대와 좁은 관문 협곡",
      approach: "고지 화력 거점을 먼저 제압해 방어선을 무력화하는 돌파 공성전",
      terrainNoun: "천험 관문 지대"
    };
  }
  if (/궤도|우주|통신|첨탑|수도|행정|사령부/.test(lore)) {
    return {
      feature: "핵심 지휘·통신 시설과 방어 포대",
      approach: "지휘 중추와 보급 항만을 정밀 타격해 적의 작전 능력을 마비시키는 공세",
      terrainNoun: "전략 지휘 중추"
    };
  }
  if (/화산|분화구|광맥|채굴|미네랄|베스핀|광산|철광/.test(lore)) {
    return {
      feature: "풍부한 자원 광맥과 채취 설비",
      approach: "적의 자원 채취 기지를 먼저 끊어 장기전 병력 생산을 차단하는 압박전",
      terrainNoun: "핵심 자원 지대"
    };
  }
  if (/정글|밀림|늪지|습지|포자|수림/.test(lore)) {
    return {
      feature: "시야가 좁은 밀림과 우회로",
      approach: "매복 위험을 정찰로 걷어내며 측면 기동으로 적 진영을 분단하는 전술전",
      terrainNoun: "밀림·습지 격전지"
    };
  }
  return {
    feature: "사통팔달 평야와 보급 도로망",
    approach: "주력 기동 부대로 외곽 방어선을 흔든 뒤 중심 거점을 밀어붙이는 정면 공세",
    terrainNoun: "평야 교통 요충"
  };
}

function matchHistoricalBattle(sc, node, year, playerFacId) {
  if (!sc || !Array.isArray(sc.historicalBattles) || !year || !node) return null;
  const ownerId = node.owner;
  let best = null;
  let bestScore = -1;

  for (const ev of sc.historicalBattles) {
    const nodeMatch = Array.isArray(ev.nodeIds) && ev.nodeIds.includes(node.id);
    if (!nodeMatch) continue;
    const [minY, maxY] = ev.yearRange || [ev.year - 4, ev.year + 4];
    const inWindow = year >= (minY - 3) && year <= (maxY + 4);
    if (!inWindow) continue;

    const facMatchOwner = Array.isArray(ev.factions) && ev.factions.includes(ownerId);
    const facMatchPlayer = Array.isArray(ev.factions) && ev.factions.includes(playerFacId);
    if (!facMatchOwner && !facMatchPlayer) continue;

    let score = 10 - Math.abs(year - ev.year);
    if (ev.nodeIds[0] === node.id) score += 6;
    if (facMatchOwner) score += 5;
    if (facMatchPlayer) score += 3;
    if (ev.allianceMode) score += 4;
    if (score > bestScore) {
      bestScore = score;
      best = ev;
    }
  }
  if (!best) return null;

  // Resolve alliance setup if the matched historical event specifies a coalition (e.g. 적벽대전: 위 vs 촉+오)
  let allianceInfo = null;
  if (best.allianceMode) {
    const sideA = best.allianceMode.sideA || [];
    const sideB = best.allianceMode.sideB || [];
    const inA = sideA.includes(playerFacId);
    const inB = sideB.includes(playerFacId);
    const facToRace = fid => {
      const f = getFaction(sc, fid);
      return f ? f.race : "";
    };
    if (inA && sideB.length >= 2) {
      allianceInfo = {
        label: best.allianceMode.label || "연합군 대결전",
        enemyAlliedCoalition: true,
        alliedCpuRace: "",
        enemyRace1: facToRace(sideB[0]),
        enemyRace2: facToRace(sideB[1])
      };
    } else if (inB && sideA.length >= 1) {
      const partnerId = sideB.find(id => id !== playerFacId);
      const partnerFac = partnerId ? getFaction(sc, partnerId) : null;
      const enemyFac = getFaction(sc, sideA[0]);
      allianceInfo = {
        label: best.allianceMode.label || "연합군 대결전",
        enemyAlliedCoalition: false,
        alliedCpuRace: partnerFac ? partnerFac.race : "",
        alliedPartnerName: partnerFac ? partnerFac.name : "",
        enemyRace1: enemyFac ? enemyFac.race : "",
        enemyRace2: ""
      };
    }
  }

  return { event: best, allianceInfo };
}

const aiPreviewCache = new Map();
let aiPreviewReqSeq = 0;

function getAiPreviewCacheKey(sc, node, preview) {
  const cfg = getScenarioCfg(sc);
  return [
    sc.id,
    node.id,
    node.owner,
    getPlayerFactionId(sc),
    cfg.completed || 0,
    preview.archetypeId,
    preview.historicalEvent ? preview.historicalEvent.id : "",
    preview.historicalYear || ""
  ].join("|");
}

function buildNodeMissionPreview(sc, node) {
  const ownerFac = getFaction(sc, node.owner);
  const playerFacId = getPlayerFactionId(sc);
  const playerFac = getFaction(sc, playerFacId);
  const allNodes = sc.nodes || [];
  const totalNodes = Math.max(1, allNodes.length);
  const playerCount = allNodes.filter(n => n.owner === playerFacId).length;
  const playerShare = playerCount / totalNodes;
  const ownerCount = allNodes.filter(n => n.owner === node.owner).length;
  const isOwnedByPlayer = node.owner === playerFacId;

  const cfg = getScenarioCfg(sc);
  const isInf = cfg.limit === "infinite";
  const nextNum = isInf ? ((cfg.completed || 0) % INFINITE_SECTOR_SIZE) + 1 : (cfg.completed || 0) + 1;
  const lim = isInf ? INFINITE_SECTOR_SIZE : Number(cfg.limit || 10);
  const mRole = getGraph(sc).classifyMissionRole(node, playerFacId, nextNum, lim);
  const bCtx = getNodeBattleContext(sc, node);
  const terrain = getTerrainTacticalFlavor(node);
  const historicalYear = getScenarioCampaignYear(sc);
  const yearTag = historicalYear ? `서기 ${historicalYear}년, ` : "";
  const histMatch = !isOwnedByPlayer ? matchHistoricalBattle(sc, node, historicalYear, playerFacId) : null;

  // Paragraph 1 (ALWAYS FIXED): Regional lore / geography / strategic character of this city
  const regionLore = node.brief
    ? node.brief
    : `${koJosa(node.name, "은/는")} ${node.tileset || "전략"} 지형에 자리한 주요 전략 거점입니다.`;

  // Neighboring enemy factions for context
  const adjIds = new Set();
  (sc.routes || []).forEach(([a, b]) => {
    if (a === node.id) adjIds.add(b);
    else if (b === node.id) adjIds.add(a);
  });
  const adjEnemyFacNames = Array.from(new Set(
    Array.from(adjIds)
      .map(id => allNodes.find(x => x.id === id))
      .filter(an => an && an.owner && an.owner !== playerFacId)
      .map(an => getFaction(sc, an.owner)?.name)
      .filter(Boolean)
  ));

  const e1Fac = bCtx.enemyRace1 ? getScenarioFactionForRace(sc, bCtx.enemyRace1) : ownerFac;
  const e2Fac = bCtx.enemyRace2 ? getScenarioFactionForRace(sc, bCtx.enemyRace2) : null;
  const seed = hashSeed(`${sc.id}|${node.id}|${node.owner}|${playerFacId}|${cfg.completed || 0}`);

  // Earth Invasion race-specific narrative context & dynamic Terran-Protoss alliance/conflict phases
  const pRace = getScenarioRace(sc);
  const completedCnt = cfg.completed || 0;
  const campProg = cfg.limit === "infinite"
    ? ((completedCnt % INFINITE_SECTOR_SIZE) / INFINITE_SECTOR_SIZE)
    : (completedCnt / Math.max(1, Number(cfg.limit || 10)));
  const isEarthEarlyFoothold = sc.id === "earth_invasion"
    && (pRace === "Zerg" || pRace === "Protoss")
    && completedCnt < 3
    && playerCount <= 3;

  let earthAllianceInfo = null;
  let earthMotiveSuffix = "";
  let earthProtossTerranCasus = null;
  if (sc.id === "earth_invasion" && !isOwnedByPlayer && sc.raceStorylines) {
    const ownerRace = String(ownerFac?.race || "");
    const sl = sc.raceStorylines[pRace];
    const protossAlive = allNodes.some(n => n.owner === "protoss_exped");
    const terranAlive = allNodes.some(n => n.owner === "earth_un");

    if (pRace === "Terran") {
      if (ownerRace === "Zerg" && protossAlive && campProg >= 0.30 && campProg < 0.62) {
        earthAllianceInfo = {
          label: "테란·프로토스 임시 연합 vs 저그",
          enemyAlliedCoalition: false,
          alliedCpuRace: "Protoss",
          alliedPartnerName: "황금 집행 함대",
          enemyRace1: "Zerg",
          enemyRace2: ""
        };
        earthMotiveSuffix = " 최근 궤도에서 강림한 황금 집행 함대와 임시 연합을 맺고 저그 주력을 합동 타격합니다.";
      } else if (ownerRace === "Protoss") {
        earthMotiveSuffix = " 행성 정화를 내세우며 지구 통제를 시도하는 프로토스 함대와의 갈등이 폭발했습니다. 외계 세력을 모두 몰아내 인류의 주권을 지켜내야 합니다.";
      } else {
        earthMotiveSuffix = ` 외계 세력 ${koJosa(ownerFac.name, "을/를")} 지구에서 완전히 몰아내 인류의 주권을 되찾아야 합니다.`;
      }
    } else if (pRace === "Protoss") {
      if (ownerRace === "Zerg" && terranAlive && campProg >= 0.20 && campProg < 0.65 && (seed % 2 === 0 || adjIds.size > 0)) {
        earthAllianceInfo = {
          label: "프로토스·테란 합동 정화 vs 저그",
          enemyAlliedCoalition: false,
          alliedCpuRace: "Terran",
          alliedPartnerName: "지구 방위 연합",
          enemyRace1: "Zerg",
          enemyRace2: ""
        };
        earthMotiveSuffix = " 인류 저항군과 임시 협공을 펼쳐 저그의 오염을 정화하고, 사명 완수 후 지구를 인류에게 돌려줄 토대를 마련합니다.";
      } else if (ownerRace === "Terran") {
        // Protoss attacking a Terran city MUST have a compelling, specific tactical justification!
        earthProtossTerranCasus = pickBySeed(seed, [
          {
            id: "anti_protoss_zealots",
            label: "반프로토스 강경파 제압",
            overview: `${koJosa(node.name, "을/를")} 장악한 극단적 반(反)프로토스 테란 강경파가 저그 정화 함대의 보급선과 상륙정을 무차별 포격하며 저그 박멸 작전을 정면으로 방해하고 있습니다. 저그 소탕을 완수하기 위해 부득이하게 강경파 지휘부를 무력화하고 임시 보호령으로 병합해야 합니다.`
          },
          {
            id: "rogue_terran_rebels",
            label: "테란 반란 군벌 토벌",
            overview: `저그 침공의 혼란을 틈타 지구 방위 연합에 반기를 든 무장 반란 테란 세력이 ${koJosa(node.name, "을/를")} 점거하고 인근 인류 방어선을 습격하며 군수 물자를 약탈하고 있습니다. 인류 생존자들을 보호하고 전선 질서를 회복하기 위해 반란 군벌을 제압해야 합니다.`
          },
          {
            id: "quarantine_breach",
            label: "감염 은폐 구역 강제 정화",
            overview: `${node.name} 주둔 테란 지휘부가 도시 외곽의 저그 포자 감염 확산을 은폐한 채 프로토스의 방역·정화 협력을 무력으로 거부하고 있습니다. 대륙 전역으로 감염이 번지는 재앙을 막기 위해 강제 진입해 지휘권을 접수한 뒤 정화해야 합니다.`
          },
          {
            id: "orbital_jamming",
            label: "궤도 교란 포대 무력화",
            overview: `${node.name}에 배치된 테란 강경파의 대공·통신 교란 포대가 프로토스 정화 함대의 궤도 지원과 저그 하이브 타격을 가로막고 있습니다. 저그 박멸 사명을 완수하고 훗날 온전한 지구를 인류에게 돌려주기 위해 해당 방공 거점을 제압해야 합니다.`
          }
        ]);
      } else {
        earthMotiveSuffix = ` ${sl?.vsZergDirective || ""}`;
      }
    } else if (pRace === "Zerg") {
      if (ownerRace === "Protoss") {
        earthMotiveSuffix = " 행성 정화를 표방하며 갑자기 끼어든 프로토스 원정 함대를 짓밟고 지구 정복의 방해물을 제거해야 합니다.";
      } else {
        earthMotiveSuffix = ` ${ownerFac.name}의 방어선을 뚫고 지구를 서서히 군체의 점막으로 잠식해 들어가는 확장 공세입니다.`;
      }
    }
  }

  // Paragraph 2 (DYNAMIC): Live situation-aware mission archetype & region-specific tactical overview
  let archetypeId = "frontline_assault";
  let archetypeLabel = "전선 돌파 공세";
  let tone = "emerald";
  let missionOverview = "";

  if (isOwnedByPlayer) {
    if (adjEnemyFacNames.length > 0) {
      archetypeId = "allied_frontline";
      archetypeLabel = "아군 최전선 거점";
      tone = "info";
      missionOverview = pickBySeed(seed, [
        `${yearTag}${koJosa(playerFac.name, "이/가")} ${node.name}의 ${koJosa(terrain.feature, "을/를")} 지키며 인접한 ${adjEnemyFacNames.join("·")} 세력과 대치하고 있습니다. 이곳을 발판 삼아 인접 적 거점으로 진격 작전을 개시할 수 있습니다.`,
        `${yearTag}${koJosa(node.name, "은/는")} ${adjEnemyFacNames.join("·")} 전선과 맞닿은 ${playerFac.name}의 최전방 방패입니다. 인근 적 거점을 선택해 다음 출정 목표를 지정하십시오.`
      ]);
    } else {
      archetypeId = "allied_rear";
      archetypeLabel = "아군 후방 보급 거점";
      tone = "muted";
      missionOverview = pickBySeed(seed, [
        `${yearTag}${koJosa(playerFac.name, "이/가")} 안정적으로 통제하는 후방 거점으로, 최전선 부대의 군수 보급과 병력 충원을 뒷받침하고 있습니다.`,
        `${yearTag}${node.name} 일대는 적의 직접 위협에서 벗어난 안전 지대입니다. 이곳의 자원과 보급망이 전선 공세의 원동력이 되고 있습니다.`
      ]);
    }
  } else if (histMatch) {
    const ev = histMatch.event;
    archetypeId = ev.id;
    archetypeLabel = histMatch.allianceInfo ? histMatch.allianceInfo.label : "역사적 대전";
    tone = histMatch.allianceInfo ? "warn" : "danger";
    let coalitionLine = "";
    if (histMatch.allianceInfo) {
      if (histMatch.allianceInfo.enemyAlliedCoalition) {
        coalitionLine = ` ${koJosa(e1Fac.name, "과/와")} ${koJosa(e2Fac ? e2Fac.name : "동맹군", "이/가")} 연합 전선을 구축하고 있어 정면 돌파와 각개격파가 관건입니다.`;
      } else if (histMatch.allianceInfo.alliedPartnerName) {
        coalitionLine = ` 이번 전투에서는 ${koJosa(histMatch.allianceInfo.alliedPartnerName, "이/가")} 동맹군으로 합류해 ${koJosa(ownerFac.name, "을/를")} 상대로 합동 공세를 펼칩니다.`;
      }
    }
    missionOverview = `서기 ${historicalYear}년, ${ev.summary}${coalitionLine}`;
  } else if (mRole.role === "final_cleanup") {
    archetypeId = "final_cleanup";
    archetypeLabel = "최종 통일전";
    tone = "danger";
    missionOverview = pickBySeed(seed, [
      `${yearTag}전 구역에 마지막으로 남은 적의 저항 거점입니다. ${ownerFac.name}의 최후 방어선인 ${koJosa(node.name, "을/를")} 무너뜨리면 모든 전쟁이 종식되고 ${playerFac.name}의 완전한 통일이 확정됩니다.`,
      `${yearTag}길었던 전쟁의 마침표를 찍을 최종 결전입니다. ${koJosa(ownerFac.name, "이/가")} ${node.name}에 결집시킨 잔여 전력을 소탕해 대승을 완성하십시오.`
    ]);
  } else if (mRole.role === "faction_elimination") {
    archetypeId = "faction_elimination";
    archetypeLabel = "세력 종말전";
    tone = "danger";
    missionOverview = pickBySeed(seed, [
      `${yearTag}${ownerFac.name}의 마지막 남은 보루입니다. ${koJosa(terrain.approach, "으로/로")} ${koJosa(node.name, "을/를")} 함락시키면 ${koJosa(ownerFac.name, "은/는")} 전장에서 완전히 퇴장합니다.`,
      `${yearTag}궁지에 몰린 ${koJosa(ownerFac.name, "이/가")} ${node.name}에 모든 잔여 병력을 집중했습니다. 이곳을 꺾어 적 세력의 숨통을 완전히 끊고 전선의 주도권을 굳혀야 합니다.`
    ]);
  } else if (node.lossReason) {
    archetypeId = "recapture";
    archetypeLabel = "거점 탈환전";
    tone = "warn";
    missionOverview = pickBySeed(seed, [
      `${yearTag}최근 교전으로 상실한 요충지입니다(${node.lossReason}). ${koJosa(ownerFac.name, "이/가")} ${terrain.feature}에 방어망을 굳히기 전, 신속한 역습으로 ${koJosa(node.name, "을/를")} 되찾아야 합니다.`,
      `${yearTag}방금 전 적에게 내어준 ${node.name} 탈환 작전입니다(${node.lossReason}). 적의 점령군이 전열을 정비하기 전에 기습 돌파해 빼앗긴 거점을 수복하십시오.`
    ]);
  } else if (earthProtossTerranCasus) {
    archetypeId = earthProtossTerranCasus.id;
    archetypeLabel = earthProtossTerranCasus.label;
    tone = "warn";
    missionOverview = earthProtossTerranCasus.overview;
  } else if (isEarthEarlyFoothold) {
    if (pRace === "Zerg") {
      archetypeId = "invasion_expansion";
      archetypeLabel = "지구 침식 확장전";
      tone = "emerald";
      missionOverview = pickBySeed(seed, [
        `싱가포르 일대에 첫 포자 교두보를 뿌리내린 ${koJosa(playerFac.name, "이/가")} 본격적으로 인류 문명권으로 세력을 넓히기 시작합니다. ${koJosa(ownerFac.name, "이/가")} 대륙 방어망을 완성하기 전에 ${koJosa(node.name, "을/를")} 급습해 점막을 확장하십시오.`,
        `지구 침공의 서막이 올랐습니다. 싱가포르 거점에서 증식한 무리를 이끌고 ${node.name}의 ${koJosa(terrain.feature, "을/를")} 돌파해 아시아·태평양 침식의 발판을 구축하는 공세입니다.`
      ]);
    } else {
      archetypeId = "purification_expansion";
      archetypeLabel = "정화 교두보 확장전";
      tone = "info";
      missionOverview = ownerFac.race === "Terran"
        ? `카이로 강하 교두보에서 세력을 전개하던 ${koJosa(playerFac.name, "이/가")} 적대적인 테란 방어선(${node.name})과 맞닥뜨렸습니다. 저항을 제압해 임시 보호령으로 병합하고 저그 박멸 작전의 안정적 기반을 확보해야 합니다.`
        : `소규모 선봉 교두보에서 출발한 ${koJosa(playerFac.name, "이/가")} 본격적인 지구 정화 작전을 개시합니다. ${koJosa(node.name, "을/를")} 장악한 저그 군체를 신속히 소탕해 내륙 진출 거점을 확보하십시오.`;
    }
  } else if (playerShare <= 0.25 || playerCount <= 3) {
    archetypeId = "desperate_counter";
    archetypeLabel = "배수진 반격전";
    tone = "danger";
    missionOverview = pickBySeed(seed, [
      `${yearTag}${playerFac.name}의 세력이 크게 위축된 위기 국면입니다(보유 거점 ${playerCount}/${totalNodes}). ${koJosa(ownerFac.name, "이/가")} 장악한 ${node.name}에 주력을 쏟아부어 전세를 뒤집는 반격의 실마리를 열어야 합니다.`,
      `${yearTag}물러설 곳이 없는 배수진 상황입니다(보유 거점 ${playerCount}/${totalNodes}). ${node.name}의 ${koJosa(terrain.feature, "을/를")} 노린 과감한 반격으로 적의 포위 압박을 끊어내야 합니다.`
    ]);
  } else if (mRole.role === "climax") {
    archetypeId = "climax_siege";
    archetypeLabel = "대규모 총력 결전";
    tone = "warn";
    missionOverview = pickBySeed(seed, [
      `${yearTag}캠페인의 대세를 결정짓는 최고 난이도의 총력전입니다. ${ownerFac.name}의 정예 방어선이 집결한 ${koJosa(node.name, "을/를")} 정면으로 꺾으면 주변 광역 전선까지 단숨에 무너뜨릴 수 있습니다.`,
      `${yearTag}양 세력의 명운이 ${node.name}에 걸렸습니다. ${koJosa(terrain.approach, "으로/로")} ${ownerFac.name}의 주력을 격파해 승기를 결정지으십시오.`
    ]);
  } else if (node.isDeepStrike || mRole.role === "deep_strike") {
    archetypeId = "deep_strike";
    archetypeLabel = "적진 침투 특수작전";
    tone = "info";
    missionOverview = pickBySeed(seed, [
      `${yearTag}전선 너머 ${ownerFac.name}의 배후 깊숙이 투입되는 고위험 특수작전입니다. ${node.name}의 병참·생산 기반을 기습 타격해 적 전선 전체의 균형을 흔들어야 합니다.`,
      `${yearTag}적 세력권 한복판 ${koJosa(node.name, "으로/로")} 강행 침투하는 교란 작전입니다. 정면 소모전을 피하고 핵심 목표를 신속히 타격해 적 지휘부를 혼란에 빠뜨리십시오.`
    ]);
  } else if (bCtx.battleType === "three_way_junction" && e2Fac) {
    archetypeId = "three_way_junction";
    archetypeLabel = "3세력 혼전 쟁탈전";
    tone = "warn";
    missionOverview = pickBySeed(seed, [
      `${yearTag}세 세력의 전선이 ${node.name}에서 정면 충돌합니다. ${koJosa(e1Fac.name, "과/와")} ${koJosa(e2Fac.name, "이/가")} 동시에 개입하는 삼파전 속에서 ${koJosa(terrain.feature, "을/를")} 먼저 장악해야 합니다.`,
      `${yearTag}${koJosa(e1Fac.name, "과/와")} ${e2Fac.name} 모두 호시탐탐 노리는 삼자 교차 격전지입니다. 양측의 공세를 역이용하며 ${koJosa(node.name, "을/를")} 손에 넣는 기민한 전술이 요구됩니다.`
    ]);
  } else if (bCtx.battleType === "interior_cleanup") {
    archetypeId = "interior_cleanup";
    archetypeLabel = "고립 거점 포위 소탕전";
    tone = "info";
    missionOverview = pickBySeed(seed, [
      `${yearTag}아군 영토 한복판에 고립된 ${ownerFac.name}의 잔존 거점입니다. 후방 보급로 교란을 원천 차단하기 위해 ${koJosa(node.name, "을/를")} 포위 압박해 신속히 정리해야 합니다.`,
      `${yearTag}증원선이 끊긴 ${ownerFac.name} 수비대가 ${node.name}에서 버티고 있습니다. 아군 후방을 안정시키기 위한 단기 포위 소탕 작전으로 전개됩니다.`
    ]);
  } else {
    archetypeId = "frontline_assault";
    archetypeLabel = pickBySeed(seed, ["전선 돌파 공세", "요충지 강습전", "보급로 차단 작전", "교두보 확보전"]);
    tone = "emerald";
    const ownerPressure = ownerCount >= Math.ceil(totalNodes * 0.45)
      ? `세력을 크게 불린 ${ownerFac.name}의 공세를 꺾기 위한 핵심 공략지입니다.`
      : `${koJosa(ownerFac.name, "이/가")} ${terrain.terrainNoun}의 이점을 살려 수비 중인 접경 거점입니다.`;
    missionOverview = pickBySeed(seed, [
      `${yearTag}${ownerPressure} ${koJosa(terrain.approach, "으로/로")} ${koJosa(node.name, "을/를")} 확보하면 인접 전선으로 진격로를 크게 열 수 있습니다.`,
      `${yearTag}${koJosa(ownerFac.name, "이/가")} ${node.name}의 ${terrain.feature}에 전진 방어선을 세웠습니다. 적 외곽 보급선을 끊고 주력 거점을 돌파해 다음 공세의 발판을 마련해야 합니다.`,
      `${yearTag}${node.name} 방면에서 ${koJosa(ownerFac.name, "과/와")} 국지전이 격화되고 있습니다. ${koJosa(terrain.approach, "을/를")} 통해 적 수비대를 밀어내고 전선 주도권을 가져오는 작전입니다.`,
      `${yearTag}${ownerFac.name}의 전선 허리를 잇는 ${koJosa(node.name, "을/를")} 노리는 진격 작전입니다. ${koJosa(terrain.feature, "을/를")} 선점해 적의 증원 기동을 차단하며 거점을 함락하십시오.`
    ]);
  }

  // Track eliminated vs remaining rival factions (for Taros-IV and Earth Invasion — excluding Three Kingdoms)
  let eliminatedFactionsSummary = "";
  let remainingEnemiesSummary = "";
  let eliminatedLeadSentence = "";
  if (sc.id === "taros_iv" || sc.id === "valkarion_sector" || sc.id === "earth_invasion") {
    const rivalFacs = (sc.factions || []).filter(f => !f.minor && f.id !== playerFacId);
    const eliminatedFacs = rivalFacs.filter(f => {
      const alive = allNodes.some(n => n.owner === f.id);
      if (alive) return false;
      // In Earth Invasion, don't claim Protoss is "eliminated" before they even arrive at 1/3 progress!
      if (sc.id === "earth_invasion" && f.id === "protoss_exped" && !(sc._triggeredEvents && sc._triggeredEvents.has("earth_protoss_arrival"))) {
        return false;
      }
      return true;
    });
    const aliveFacs = rivalFacs.filter(f => allNodes.some(n => n.owner === f.id));
    if (eliminatedFacs.length > 0 && aliveFacs.length > 0) {
      eliminatedFactionsSummary = eliminatedFacs.map(f => f.name).join("·");
      remainingEnemiesSummary = aliveFacs.map(f => f.name).join("·");
      const lastTargetName = remainingEnemiesSummary;
      if (sc.id === "earth_invasion" && pRace === "Protoss" && eliminatedFacs.some(f => f.id === "earth_un")) {
        eliminatedLeadSentence = `적대·반란 테란 세력은 모두 정리·병합되었고, 이제 지구를 오염시키는 ${lastTargetName}만 남았습니다. `;
      } else if (sc.id === "earth_invasion" && pRace === "Terran" && eliminatedFacs.some(f => f.id === "protoss_exped")) {
        eliminatedLeadSentence = `${koJosa(eliminatedFactionsSummary, "은/는")} 지구에서 완전히 축출되었고, 이제 ${lastTargetName}만 남았습니다. `;
      } else {
        eliminatedLeadSentence = `${koJosa(eliminatedFactionsSummary, "은/는")} 전장에서 완전히 정리되었고, 이제 ${lastTargetName}만 남았습니다. `;
      }
    }
  }

  if (earthMotiveSuffix && !isOwnedByPlayer && !histMatch) {
    missionOverview = `${missionOverview}${earthMotiveSuffix}`;
  }
  if (eliminatedLeadSentence && !isOwnedByPlayer) {
    missionOverview = `${eliminatedLeadSentence}${missionOverview}`;
  }

  return {
    archetypeId,
    archetypeLabel,
    tone,
    regionLore,
    missionOverview,
    historicalYear,
    historicalEvent: histMatch ? histMatch.event : null,
    allianceInfo: (histMatch && histMatch.allianceInfo) || earthAllianceInfo || null,
    eliminatedFactionsSummary,
    remainingEnemiesSummary,
    enemy1Name: e1Fac ? e1Fac.name : ownerFac.name,
    enemy2Name: e2Fac ? e2Fac.name : "",
    playerNodeCount: playerCount,
    totalNodeCount: totalNodes,
    isOwnedByPlayer
  };
}

const serverScenarioStateCache = new Map();

function getServerScenarioBundle(scId) {
  return serverScenarioStateCache.get(scId) || null;
}

function getMissionTypeDisplay(missionType) {
  const m = String(missionType || "annihilation").toLowerCase();
  switch (m) {
    case "ally_rescue_defense": return { icon: "🛡️", label: "동맹 구원전" };
    case "timed_raid": return { icon: "⏱️", label: "제한 시간 기습" };
    case "survival": return { icon: "🏰", label: "거점 사수전" };
    case "resource_quota": return { icon: "💎", label: "자원 확보전" };
    case "assassination": return { icon: "🎯", label: "지휘관 암살" };
    case "three_way_choice": return { icon: "⚔️", label: "3파전 선택전" };
    case "commando": return { icon: "🕵️", label: "특수 침투전" };
    default: return { icon: "🔥", label: "전면 섬멸전" };
  }
}

function getDiplomacyStatusLabel(status) {
  const s = String(status || "Neutral").toLowerCase();
  if (currentLang === "en") return status || "Neutral";
  switch (s) {
    case "allied": return "동맹";
    case "friendly": return "우호";
    case "neutral": return "중립";
    case "tense": return "긴장";
    case "hostile": return "적대";
    case "betrayed": return "배신";
    default: return status || "중립";
  }
}

// AI availability as reported by the server (/api/state). The client never holds an AI key:
// the server answers with its own AI (SERVER_AI_* env vars) or the local settings.json.
let serverAiInfo = { available: false, provider: "none", sendMapImage: false };

// Per-user API keys (BYOK) are not offered in the UI for now. The server still accepts
// X-AI-* headers, so a future BYOK option only needs to return them here.
function getByokRequestHeaders() {
  return {};
}

function getAuthRequestHeaders() {
  return window.AuthClient ? window.AuthClient.getAuthHeaders() : {};
}

function getApiJsonHeaders() {
  return { "Content-Type": "application/json", ...getAuthRequestHeaders(), ...getByokRequestHeaders() };
}

function shouldSendMapSnapshot() {
  if (location.protocol === "file:") return false;
  return !!(serverAiInfo.available && serverAiInfo.sendMapImage);
}

function captureMapSnapshotPng(sc) {
  try {
    if (!sc || !sc.mapBackdrop || sc.mapBackdrop.type !== "geojson") return null;
    ensureSplitRegionOwners(sc);
    const feats = getScenarioGeoFeatures(sc);
    if (!Array.isArray(feats) || feats.length === 0) return null;

    const w = 640, h = 370;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.fillStyle = "#080b12";
    ctx.fillRect(0, 0, w, h);

    const project = makeProjector(sc.mapBackdrop.bounds, w, h, 14);
    const excludeSet = Array.isArray(sc.mapBackdrop.excludeIds) ? new Set(sc.mapBackdrop.excludeIds) : null;
    const tMap = sc.territoryMap || {};

    const drawRing = (ring) => {
      if (!ring || ring.length < 2) return;
      ctx.moveTo(...project(ring[0][0], ring[0][1]));
      for (let i = 1; i < ring.length; i++) {
        ctx.lineTo(...project(ring[i][0], ring[i][1]));
      }
      ctx.closePath();
    };

    for (const feat of feats) {
      if (excludeSet && excludeSet.has(feat.id)) continue;
      const ownerId = tMap[feat.id];
      const f = ownerId ? getFaction(sc, ownerId) : null;
      ctx.beginPath();
      const geom = feat.geometry;
      if (geom?.type === "Polygon") {
        geom.coordinates.forEach(drawRing);
      } else if (geom?.type === "MultiPolygon") {
        geom.coordinates.forEach(p => p.forEach(drawRing));
      }
      ctx.fillStyle = f ? f.color : "#171d27";
      ctx.globalAlpha = f ? 0.42 : 0.9;
      ctx.fill();
      ctx.globalAlpha = 0.72;
      ctx.strokeStyle = f ? f.color : "#2a313c";
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    ctx.globalAlpha = 1.0;
    ctx.font = "bold 10px sans-serif";
    ctx.textAlign = "center";
    for (const n of (sc.nodes || [])) {
      if (typeof n.lon !== "number" || typeof n.lat !== "number") continue;
      const [x, y] = project(n.lon, n.lat);
      const f = getFaction(sc, n.owner);
      ctx.beginPath();
      ctx.arc(x, y, n.flashpoint ? 6 : 4, 0, Math.PI * 2);
      ctx.fillStyle = f ? f.color : "#cbd5e1";
      ctx.fill();
      ctx.strokeStyle = n.flashpoint ? "#ffffff" : "#090b10";
      ctx.lineWidth = n.flashpoint ? 2 : 1;
      ctx.stroke();
      ctx.fillStyle = "#f1f5f9";
      ctx.fillText(n.name, x, y + 13);
    }

    const dataUrl = canvas.toDataURL("image/png");
    const prefix = "data:image/png;base64,";
    return dataUrl.startsWith(prefix) ? dataUrl.slice(prefix.length) : null;
  } catch {
    return null;
  }
}

// ---- One map per continent (P013/T049) ----
// A scenario with several continents (Valkarion: sectorPlanets[].continents) draws the continent the
// campaign is on: GET /api/scenarios/{id}/continents/{index} gives its nodes, routes, territoryMap and
// geojson, in the same shape as the scenario's own. Each continent is asked for once per page; if it
// cannot be had, the scenario's own map is drawn, as before. Other scenarios never ask.
const continentMapCache = new Map(); // "scId|index" -> data, or null when it could not be had
const continentMapPending = new Map(); // "scId|index" -> Promise

function scenarioHasContinentMaps(sc) {
  return !!(sc && Array.isArray(sc.sectorPlanets)
    && sc.sectorPlanets.some(p => p && Array.isArray(p.continents) && p.continents.length));
}

function isValidContinentMap(data) {
  return !!(data && typeof data === "object"
    && Array.isArray(data.nodes) && data.nodes.length > 0
    && Array.isArray(data.routes)
    && data.territoryMap && typeof data.territoryMap === "object"
    && data.geojson && data.geojson.type === "FeatureCollection" && Array.isArray(data.geojson.features)
    && data.geojson.features.length > 0);
}

// The scenario's own map, kept the first time a continent map replaces it.
function keepBaseScenarioMap(sc) {
  if (sc._baseMap) return sc._baseMap;
  sc._baseMap = {
    nodes: JSON.parse(JSON.stringify(sc.nodes || [])),
    routes: JSON.parse(JSON.stringify(sc.routes || [])),
    territoryMap: sc.territoryMap ? JSON.parse(JSON.stringify(sc.territoryMap)) : null,
    geoKey: sc.mapBackdrop ? sc.mapBackdrop.geoKey : ""
  };
  return sc._baseMap;
}

function useContinentMap(sc, index, data) {
  if (sc._continentIndex === index) return;
  const base = keepBaseScenarioMap(sc);
  const geoKey = `${base.geoKey}__continent${index}`;
  window.MAP_GEOJSON = window.MAP_GEOJSON || {};
  // MAP_GEOJSON entries are plain feature arrays ({ id, name, geometry }), so the file's features go in.
  window.MAP_GEOJSON[geoKey] = data.geojson.features;
  sc.nodes = JSON.parse(JSON.stringify(data.nodes));
  sc.routes = JSON.parse(JSON.stringify(data.routes));
  sc.territoryMap = JSON.parse(JSON.stringify(data.territoryMap));
  sc.mapBackdrop = { ...sc.mapBackdrop, geoKey };
  sc._continentIndex = index;
}

function useBaseScenarioMap(sc) {
  if (!sc || sc._continentIndex === undefined || !sc._baseMap) return;
  const base = sc._baseMap;
  sc.nodes = JSON.parse(JSON.stringify(base.nodes));
  sc.routes = JSON.parse(JSON.stringify(base.routes));
  sc.territoryMap = base.territoryMap ? JSON.parse(JSON.stringify(base.territoryMap)) : null;
  sc.mapBackdrop = { ...sc.mapBackdrop, geoKey: base.geoKey };
  delete sc._continentIndex;
}

async function fetchContinentMap(scId, index) {
  const key = `${scId}|${index}`;
  if (continentMapCache.has(key)) return continentMapCache.get(key);
  if (continentMapPending.has(key)) return continentMapPending.get(key);
  const p = (async () => {
    let data = null;
    try {
      const res = await fetch(`/api/scenarios/${encodeURIComponent(scId)}/continents/${index}`, {
        headers: getAuthRequestHeaders()
      });
      if (res.ok) {
        const body = await res.json();
        if (isValidContinentMap(body)) data = body;
      }
    } catch {}
    continentMapCache.set(key, data);
    continentMapPending.delete(key);
    return data;
  })();
  continentMapPending.set(key, p);
  return p;
}

// Puts the continent the campaign is on in place, if its map is already here. Returns false when it
// still has to be fetched (the caller applies the state again once it arrives).
function syncContinentMap(sc, ws) {
  if (!scenarioHasContinentMaps(sc)) return true;
  const index = Number.isInteger(ws?.currentContinentIndex) ? ws.currentContinentIndex : null;
  if (index === null || location.protocol === "file:") {
    useBaseScenarioMap(sc);
    return true;
  }
  const key = `${sc.id}|${index}`;
  if (!continentMapCache.has(key)) return false;
  const data = continentMapCache.get(key);
  if (data) useContinentMap(sc, index, data);
  else useBaseScenarioMap(sc);
  return true;
}

function applyServerScenarioState(sc, payload) {
  if (!sc || !payload) return false;
  rememberDeployFolder(sc.id, payload.deployFolder);
  const ws = payload.worldState;
  if (ws && !syncContinentMap(sc, ws)) {
    // Draw what we have now; once the continent's map is here, apply this state again on top of it.
    const index = ws.currentContinentIndex;
    fetchContinentMap(sc.id, index).then(() => {
      const latest = getServerScenarioBundle(sc.id)?.worldState;
      if (latest && latest.currentContinentIndex !== index) return; // moved on meanwhile
      applyServerScenarioState(sc, payload);
      if (activeScenarioId === sc.id && activeScreen === "warroom") renderWarRoom(sc);
    });
  }
  const bundle = {
    worldState: ws || getServerScenarioBundle(sc.id)?.worldState || null,
    choices: payload.choices || getServerScenarioBundle(sc.id)?.choices || null,
    chronicle: payload.chronicle || getServerScenarioBundle(sc.id)?.chronicle || null,
    turnPlan: payload.turnPlan || ws?.currentTurnPlan || getServerScenarioBundle(sc.id)?.turnPlan || null,
    mapReport: payload.mapReport || getServerScenarioBundle(sc.id)?.mapReport || null
  };
  serverScenarioStateCache.set(sc.id, bundle);

  if (!ws) return false;

  if (ws.playerRace) {
    raceMap[sc.id] = ws.playerRace;
    saveRaceMap(raceMap);
  }
  campaignCfgMap[sc.id] = {
    limit: String(ws.missionLimit || "10"),
    completed: ws.completedMissions || 0,
    enableVoice: !!ws.enableVoice
  };
  saveCampaignCfgMap(campaignCfgMap);
  progressMap[sc.id] = ws.endingReached ? "completed" : true;
  saveProgressMap(progressMap);

  if (ws.activeHero) liveActiveHero = ws.activeHero;
  if (ws.campaignPhase) liveCampaignPhase = ws.campaignPhase;

  if (Array.isArray(ws.nodes) && ws.nodes.length > 0) {
    const byId = new Map(ws.nodes.map(n => [n.id, n]));
    (sc.nodes || []).forEach(n => {
      const sn = byId.get(n.id);
      if (sn) {
        n.owner = sn.owner;
        n.flashpoint = !!sn.flashpoint;
        if (sn.lossReason) n.lossReason = sn.lossReason;
        else delete n.lossReason;
        if (sn.isDeepStrike) {
          n.isDeepStrike = true;
          n.deepStrikeKind = sn.deepStrikeKind || "특수 침투 작전";
        } else {
          delete n.isDeepStrike;
          delete n.deepStrikeKind;
        }
        if (sn.file) n.file = sn.file;
      }
    });
  }

  sc._triggeredEvents = new Set(Array.isArray(ws.triggeredEvents) ? ws.triggeredEvents : []);
  sc._arrivalGrace = ws.arrivalGrace ? { ...ws.arrivalGrace } : {};

  if (window.TerritoryEngine?.StrategicGraph) {
    new window.TerritoryEngine.StrategicGraph(sc).rebuildPolygons(ws.playerFactionId || getPlayerFactionId(sc));
  }
  if (ws.selectedNodeId) selectedNodeId = ws.selectedNodeId;
  if (ws.currentMission?.file) {
    // The bare name the player sees in StarCraft; "file" may be the server's own path.
    const curFile = ws.currentMission.fileName || ws.currentMission.file.split(/[\\/]/).pop();
    updateHowToPlayTooltip(getScenarioDeployFolder(sc), curFile);
  }
  saveScenarioMapState(sc);
  return true;
}

async function fetchServerScenarioState(scenarioId) {
  if (location.protocol === "file:") return false;
  try {
    const res = await fetch(`/api/scenario-state?scenarioId=${encodeURIComponent(scenarioId)}`, {
      headers: getAuthRequestHeaders()
    });
    if (!res.ok) return false;
    const data = await res.json();
    if (data.ok) rememberDeployFolder(scenarioId, data.deployFolder);
    if (!data.ok || !data.hasProgress || !data.worldState) return false;
    const sc = window.SCENARIOS.find(s => s.id === scenarioId);
    if (!sc) return false;
    return applyServerScenarioState(sc, data);
  } catch {
    return false;
  }
}

async function syncServerScenariosSummary(refresh = false) {
  if (location.protocol === "file:") return false;
  try {
    const qs = refresh ? "?full=true&refresh=true" : "?full=true";
    const res = await fetch(`/api/scenarios${qs}`, {
      headers: getAuthRequestHeaders()
    });
    if (!res.ok) return false;
    const data = await res.json();
    if (!data.ok || !Array.isArray(data.scenarios)) return false;

    // Hydrate window.SCENARIOS directly from canonical scenarios/*/scenario.json on the server!
    const canonicalList = [];
    for (const s of data.scenarios) {
      if (s.definition && s.definition.id) {
        canonicalList.push(s.definition);
      }
      rememberDeployFolder(s.id, s.deployFolder);
      if (s.completed) {
        progressMap[s.id] = "completed";
      } else if (s.hasProgress) {
        progressMap[s.id] = true;
      }
      if (s.playerRace) {
        raceMap[s.id] = s.playerRace;
      }
      if (s.hasProgress) {
        const cur = campaignCfgMap[s.id] || {};
        campaignCfgMap[s.id] = {
          limit: String(s.missionLimit || cur.limit || "10"),
          completed: s.completedMissions || 0,
          enableVoice: !!cur.enableVoice
        };
      }
    }

    if (canonicalList.length > 0) {
      window.SCENARIOS = canonicalList;
      // Rebuild initial snapshots from canonical server scenario.json definitions
      canonicalList.forEach(sc => {
        INITIAL_SCENARIO_SNAPSHOTS[sc.id] = {
          territoryMap: sc.territoryMap ? JSON.parse(JSON.stringify(sc.territoryMap)) : null,
          nodes: (sc.nodes || []).map(n => ({ id: n.id, owner: n.owner, flashpoint: !!n.flashpoint }))
        };
      });
      if (!window.SCENARIOS.some(s => s.id === activeScenarioId)) {
        activeScenarioId = window.SCENARIOS[0].id;
      }
      restoreSavedScenarioMapStates();
    }

    saveProgressMap(progressMap);
    saveRaceMap(raceMap);
    saveCampaignCfgMap(campaignCfgMap);
    if (activeScreen === "select") renderScenarioSelect();
    return true;
  } catch {
    return false;
  }
}

// The server shortens a long event title to a fixed length (T053: TurnDirector cuts the major-event
// line at 34 characters), which can stop inside "[...]", e.g. "… 다음 원정지 [". When the summary starts
// with the same line, the whole sentence is shown from it; otherwise the title ends before the open
// bracket with "…". Titles without an open bracket are shown as they are.
function tidyWorldSituationTitle(title, summary) {
  const text = String(title || "").trim();
  const opens = s => (s.split("[").length - s.split("]").length) + (s.split("(").length - s.split(")").length);
  if (!text || opens(text) <= 0) return text;
  const sum = String(summary || "").trim();
  if (sum.startsWith(text)) {
    const rest = /^[^!?。\n]*[!?。]?/.exec(sum.slice(text.length));
    const full = (text + (rest ? rest[0] : "")).trim();
    if (opens(full) === 0 && full.length <= 90) return full;
  }
  const cut = Math.max(text.lastIndexOf("["), text.lastIndexOf("("));
  return text.slice(0, cut).replace(/[\s—–\-·:,]+$/u, "") + "…";
}

function renderTurnSituationBanner(sc) {
  const banner = document.getElementById("turnSituationBanner");
  if (!banner) return;
  const bundle = getServerScenarioBundle(sc.id);
  const plan = bundle?.turnPlan;
  const ws = bundle?.worldState;

  if (!plan || !plan.worldSituationSummary) {
    banner.hidden = true;
    return;
  }

  banner.hidden = false;
  banner.classList.remove("theme-zerg", "theme-terran", "theme-protoss", "theme-neutral");
  banner.classList.add(`theme-${plan.worldSituationTheme || "neutral"}`);

  const kickerEl = document.getElementById("tsbKicker");
  const yrStr = plan.historicalYear ? ` · 서기 ${plan.historicalYear}년` : "";
  if (kickerEl) kickerEl.textContent = `TURN ${plan.turnNumber || ws?.turnNumber || 1}${yrStr} · 세계 정세`;

  const titleEl = document.getElementById("tsbTitle");
  if (titleEl) titleEl.textContent = tidyWorldSituationTitle(plan.worldSituationTitle, plan.worldSituationSummary);

  const aiPill = document.getElementById("tsbAiPill");
  if (aiPill) aiPill.hidden = true;

  const sumEl = document.getElementById("tsbSummary");
  if (sumEl) sumEl.textContent = plan.worldSituationSummary || "";

  const effStrip = document.getElementById("activeEffectsStrip");
  if (effStrip) {
    effStrip.hidden = true;
    effStrip.innerHTML = "";
  }
}

function formatFallbackChronicleDate(sc, turn) {
  if (turn && turn.inGameDate) return turn.inGameDate;
  const tNum = Number(turn?.turn || 0);
  if (sc.id === "three_kingdoms") {
    const yr = turn?.historicalYear || (184 + tNum * 2);
    const m = 1 + ((tNum * 5 + 2) % 12);
    const d = 1 + ((tNum * 9 + 11) % 28);
    return `서기 ${yr}년 ${m}월 ${d}일`;
  }
  if (sc.id === "earth_invasion") {
    const dt = new Date(Date.UTC(2050, 2, 14 + tNum * 17));
    return `서기 ${dt.getUTCFullYear()}년 ${dt.getUTCMonth() + 1}월 ${dt.getUTCDate()}일`;
  }
  if (sc.id === "valkarion_sector") {
    const dt = new Date(Date.UTC(2542, 6, 19 + tNum * 21));
    return `성력 ${dt.getUTCFullYear()}년 ${dt.getUTCMonth() + 1}월 ${dt.getUTCDate()}일`;
  }
  const dt = new Date(Date.UTC(2514, 3, 8 + tNum * 14));
  return `성력 ${dt.getUTCFullYear()}년 ${dt.getUTCMonth() + 1}월 ${dt.getUTCDate()}일`;
}

function renderChronicleAndDiplomacy(sc) {
  const histEl = document.getElementById("warChronicleList");
  const metaEl = document.getElementById("chronicleTurnMeta");
  if (!histEl) return;

  const bundle = getServerScenarioBundle(sc.id);
  const ws = bundle?.worldState;
  const eraSummaries = bundle?.chronicle?.eraSummaries || [];
  const recentTurns = bundle?.chronicle?.recentTurns || [];

  if (metaEl) {
    metaEl.textContent = ws ? `완료 미션 ${ws.completedMissions}회` : "로컬 오프라인 모드";
  }

  if (eraSummaries.length === 0 && recentTurns.length === 0) {
    histEl.innerHTML = `<div class="empty-note">전쟁 연대기가 아직 비어 있습니다. 미션을 완료하면 각 세력의 주요 활동과 플레이어의 작전 기록이 연대기 순으로 기록됩니다.</div>`;
    return;
  }

  const eraHtml = eraSummaries.map(era => `
    <div class="era-summary-card">
      <div class="log-meta"><span>📜 ${era.title}</span></div>
      <div class="log-body">${era.summary}</div>
    </div>
  `).join("");

  const recentHtml = recentTurns.slice().reverse().map(turn => {
    const dateLabel = formatFallbackChronicleDate(sc, turn);
    const hasMission = !!turn.missionTitle;
    const durationLabel = turn.missionDuration ? `수행 시간 ${turn.missionDuration}` : "";

    const missionBoxHtml = hasMission
      ? `
        <div class="chronicle-mission-box">
          <div class="chronicle-mission-head">
            <span class="chronicle-mission-title">⚔️ ${turn.missionTitle}</span>
            ${durationLabel ? `<span class="chronicle-mission-time">⏱ ${durationLabel}</span>` : ""}
          </div>
          <div class="log-body">${turn.playerActionSummary || ""}</div>
        </div>
      `
      : `<div class="log-body">${turn.playerActionSummary || ""}</div>`;

    const factionActs = Array.isArray(turn.factionActivities) && turn.factionActivities.length > 0
      ? turn.factionActivities.map(act => `
          <div class="chronicle-faction-ev">
            <span class="chronicle-faction-date">[${act.date || dateLabel}]</span>
            <span>${act.summary}</span>
          </div>
        `).join("")
      : (turn.aiWarEvents || []).map(a => `
          <div class="chronicle-faction-ev">
            <span class="chronicle-faction-date">[${dateLabel}]</span>
            <span>${a}</span>
          </div>
        `).join("");

    const worldEvHtml = (turn.worldEvents || [])
      .filter(w => !String(w).startsWith("캠페인 개시 ("))
      .map(w => `<div class="log-sub world-ev">⚡ ${w}</div>`)
      .join("");

    return `
      <div class="turn-log-item">
        <div class="log-meta">
          <span class="chronicle-date-pill">${dateLabel}</span>
        </div>
        ${missionBoxHtml}
        ${worldEvHtml}
        ${factionActs}
      </div>
    `;
  }).join("");

  histEl.innerHTML = recentHtml + eraHtml;
}

// Right panel once the campaign is won (T034): no city or mission preview is left, only the result.
function renderConquestCompleteHtml(sc) {
  const el = document.getElementById("mapInspector");
  if (!el) return;
  const endInfo = getScenarioEndingInfo(sc);
  const ws = getServerScenarioBundle(sc.id)?.worldState;
  const victor = getFaction(sc, getPlayerFactionId(sc));
  const cfg = getScenarioCfg(sc);
  const wins = getScenarioWinCount(sc);
  const fought = Math.max(wins, Array.isArray(ws?.history) ? ws.history.length : 0);
  const owned = sc.nodes.filter(n => n.owner === victor.id).length;
  el.innerHTML = `
    <div class="insp-complete" id="conquestCompletePanel">
      <div class="insp-complete-kicker">${t("insp_complete_kicker")}</div>
      <div class="insp-title insp-complete-title">${endInfo.headline}</div>
      <div class="insp-sub-row">
        <img class="insp-race-icon" src="${getRaceIcon(victor.race)}" alt="${victor.race}" />
        <div class="insp-sub"><span class="insp-owner-label">${t("insp_complete_victor")} : </span><span style="color:${victor.color}">${victor.name}</span></div>
      </div>
      <div class="insp-section insp-complete-result">
        <div class="insp-section-head"><span class="insp-section-label">${t("insp_complete_result_label")}</span></div>
        <div class="insp-row"><span>${t("insp_complete_missions")}</span><span>${t("insp_complete_missions_value", { n: fought, w: wins })}</span></div>
        <div class="insp-row"><span>${t("insp_complete_territory")}</span><span>${owned} / ${sc.nodes.length}</span></div>
        ${endInfo.desc ? `<div class="insp-overview-text insp-complete-desc">${endInfo.desc}</div>` : ""}
      </div>
      <div class="insp-section insp-complete-next">
        <div class="insp-section-head"><span class="insp-section-label">${t("insp_complete_next_label")}</span></div>
        <div class="insp-overview-text">${t("insp_complete_next_text")}</div>
        <button class="sc-btn insp-complete-btn" id="btnConquestToSelect">${t("insp_complete_to_select")}</button>
      </div>
    </div>
  `;
  document.getElementById("btnConquestToSelect")?.addEventListener("click", () => {
    renderScenarioSelect();
    showScreen("select");
  });
}

function renderInspectorHtml(sc, node, preview, aiStatus) {
  // A late mission preview (e.g. an AI answer) must not bring a city back after the campaign is won.
  if (isConquestComplete(sc)) {
    renderConquestCompleteHtml(sc);
    return;
  }
  const f = getFaction(sc, node.owner);
  const isAnalyzing = aiStatus === "loading";
  const histBadgeHtml = preview.historicalEvent
    ? `<span class="insp-history-badge">📜 ${preview.historicalEvent.title}${preview.historicalYear ? ` (${preview.historicalYear}년)` : ""}</span>`
    : (preview.historicalYear ? `<span class="insp-history-badge">🗓️ 서기 ${preview.historicalYear}년</span>` : "");

  const mTypeInfo = preview.missionType ? getMissionTypeDisplay(preview.missionType) : null;
  const mTypeBadgeHtml = !isAnalyzing && mTypeInfo
    ? `<span class="insp-mtype-badge mtype-${preview.missionType}">${mTypeInfo.icon} ${mTypeInfo.label}</span>`
    : "";

  const allianceHtml = !isAnalyzing && preview.allianceInfo
    ? `<div class="insp-alliance-pill">⚔️ 연합 구도: ${preview.allianceInfo.label}</div>`
    : "";

  // Global Rule: NEVER display numeric diplomacy deltas, mechanical spoiler pills, or internal AI engine status tags!
  const previewBodyHtml = isAnalyzing
    ? `<div class="insp-analyzing-box"><span class="insp-scan-dot"></span><span class="insp-analyzing-text">전황 분석중...</span></div>`
    : `
      <div class="insp-overview-text">${preview.missionOverview}</div>
      ${allianceHtml}
    `;

  const badgesHtml = isAnalyzing
    ? (histBadgeHtml ? `<span class="insp-badges-row">${histBadgeHtml}</span>` : "")
    : `<span class="insp-badges-row">${mTypeBadgeHtml}${histBadgeHtml}<span class="insp-archetype-badge">${preview.archetypeLabel}</span></span>`;

  document.getElementById("mapInspector").innerHTML = `
    <div class="insp-title">${node.name}</div>
    <div class="insp-sub-row">
      <img class="insp-race-icon" src="${getRaceIcon(f.race)}" alt="${f.race}" />
      <div class="insp-sub"><span class="insp-owner-label">${t("insp_owner_prefix")} : </span><span style="color:${f.color}">${f.name}</span></div>
    </div>
    <div class="insp-section insp-lore">
      <div class="insp-section-head">
        <span class="insp-section-label">${t("insp_region_label")}</span>
      </div>
      <div class="insp-lore-text">${preview.regionLore}</div>
    </div>
    <div class="insp-section insp-mission-preview tone-${isAnalyzing ? "muted" : preview.tone}">
      <div class="insp-section-head">
        <span class="insp-section-label">${t("insp_mission_preview_label")}</span>
        ${badgesHtml}
      </div>
      ${previewBodyHtml}
    </div>
  `;
}

async function fetchAiMissionPreviewIfEnabled(sc, node, basePreview) {
  if (location.protocol === "file:") return;
  if (!serverAiInfo.available) return;

  const cacheKey = getAiPreviewCacheKey(sc, node, basePreview);
  if (aiPreviewCache.has(cacheKey)) {
    const cached = aiPreviewCache.get(cacheKey);
    renderInspectorHtml(sc, node, {
      ...basePreview,
      archetypeLabel: cached.archetypeLabel || basePreview.archetypeLabel,
      missionOverview: cached.overview || basePreview.missionOverview
    }, "ready");
    return;
  }

  const reqSeq = ++aiPreviewReqSeq;
  renderInspectorHtml(sc, node, basePreview, "loading");

  try {
    const playerFac = getFaction(sc, getPlayerFactionId(sc));
    const ownerFac = getFaction(sc, node.owner);
    const res = await fetch("/api/preview-mission", {
      method: "POST",
      headers: getApiJsonHeaders(),
      body: JSON.stringify({
        scenarioId: sc.id,
        scenarioName: sc.name,
        nodeId: node.id,
        nodeName: node.name,
        tileset: node.tileset || "",
        regionLore: basePreview.regionLore,
        ownerFactionName: ownerFac ? ownerFac.name : "",
        playerFactionName: playerFac ? playerFac.name : "",
        playerRace: getScenarioRace(sc),
        isOwnedByPlayer: basePreview.isOwnedByPlayer,
        archetypeId: basePreview.archetypeId,
        archetypeLabel: basePreview.archetypeLabel,
        playerNodeCount: basePreview.playerNodeCount,
        totalNodeCount: basePreview.totalNodeCount,
        enemy1FactionName: basePreview.enemy1Name,
        enemy2FactionName: basePreview.enemy2Name,
        lossReason: node.lossReason || "",
        historicalYear: basePreview.historicalYear,
        historicalEventTitle: basePreview.historicalEvent ? basePreview.historicalEvent.title : "",
        historicalEventSummary: basePreview.historicalEvent ? basePreview.historicalEvent.summary : "",
        allianceLabel: basePreview.allianceInfo ? basePreview.allianceInfo.label : "",
        eliminatedFactionsSummary: basePreview.eliminatedFactionsSummary || "",
        remainingEnemiesSummary: basePreview.remainingEnemiesSummary || ""
      })
    });
    if (reqSeq !== aiPreviewReqSeq) return; // User clicked another city in the meantime
    if (!res.ok) {
      renderInspectorHtml(sc, node, basePreview, "none");
      return;
    }
    const data = await res.json();
    if (reqSeq !== aiPreviewReqSeq) return;
    if (data.ok && data.usedAi && data.overview) {
      aiPreviewCache.set(cacheKey, {
        archetypeLabel: data.archetypeLabel || basePreview.archetypeLabel,
        overview: data.overview
      });
      renderInspectorHtml(sc, node, {
        ...basePreview,
        archetypeLabel: data.archetypeLabel || basePreview.archetypeLabel,
        missionOverview: data.overview
      }, "ready");
    } else {
      renderInspectorHtml(sc, node, basePreview, "none");
    }
  } catch {
    if (reqSeq === aiPreviewReqSeq) {
      renderInspectorHtml(sc, node, basePreview, "none");
    }
  }
}

function getEffectiveMissionPreview(sc, node) {
  const basePreview = buildNodeMissionPreview(sc, node);
  const cacheKey = getAiPreviewCacheKey(sc, node, basePreview);
  if (aiPreviewCache.has(cacheKey)) {
    const cached = aiPreviewCache.get(cacheKey);
    return {
      ...basePreview,
      archetypeLabel: cached.archetypeLabel || basePreview.archetypeLabel,
      missionOverview: cached.overview || basePreview.missionOverview
    };
  }
  return basePreview;
}

function renderInspector(sc) {
  if (isConquestComplete(sc)) {
    renderConquestCompleteHtml(sc);
    return;
  }
  const node = sc.nodes.find(n => n.id === selectedNodeId) || sc.nodes.find(n => n.flashpoint) || sc.nodes[0];
  if (!node) return;

  // Instantaneous 0ms render from pre-generated Server Turn Director MissionOffers!
  const bundle = getServerScenarioBundle(sc.id);
  const plan = bundle?.turnPlan;
  const offer = Array.isArray(plan?.missionOffers)
    ? plan.missionOffers.find(o => o.nodeId === node.id)
    : null;
  if (offer) {
    const regionLore = node.brief || `${koJosa(node.name, "은/는")} ${node.tileset || "전략"} 지형에 자리한 주요 전략 거점입니다.`;
    const offerPreview = {
      archetypeId: offer.archetypeId || offer.missionType,
      archetypeLabel: offer.archetypeLabel || offer.missionTypeLabel,
      missionType: offer.missionType || "annihilation",
      tone: offer.tone || "emerald",
      regionLore,
      missionOverview: offer.overview || "",
      diplomacyPreview: offer.diplomacyPreview || "",
      effectPreview: offer.effectPreview || "",
      historicalYear: offer.historicalYear || plan.historicalYear || null,
      historicalEvent: offer.historicalEventTitle ? { title: offer.historicalEventTitle } : null,
      allianceInfo: offer.allianceLabel ? { label: offer.allianceLabel } : null
    };
    renderInspectorHtml(sc, node, offerPreview, plan.usedAi ? "ready" : "none");
    return;
  }

  const basePreview = buildNodeMissionPreview(sc, node);
  const cacheKey = getAiPreviewCacheKey(sc, node, basePreview);
  if (aiPreviewCache.has(cacheKey)) {
    const cached = aiPreviewCache.get(cacheKey);
    renderInspectorHtml(sc, node, {
      ...basePreview,
      archetypeLabel: cached.archetypeLabel || basePreview.archetypeLabel,
      missionOverview: cached.overview || basePreview.missionOverview
    }, "ready");
    return;
  }

  const aiEnabled = location.protocol !== "file:" && serverAiInfo.available;
  if (aiEnabled) {
    fetchAiMissionPreviewIfEnabled(sc, node, basePreview);
  } else {
    renderInspectorHtml(sc, node, basePreview, "none");
  }
}

let isDebugMode = false;
let liveActiveHero = null;
let liveFallenHeroes = [];
let liveCampaignPhase = "ready_to_play"; // ready_to_play | needs_next_mission | ending

function getDefaultRaceHero(race) {
  if (race === "Terran") return { id: "terran_hero", name: "사령관 마르쿠스 반", title: "마린 영웅", race: "Terran", status: "Alive", level: 1, xp: 0, nextXp: 60, hp: 200, armor: 2, damage: 18, kills: 0 };
  if (race === "Protoss") return { id: "protoss_hero", name: "집행관 세라엘", title: "드라군 영웅", race: "Protoss", status: "Alive", level: 1, xp: 0, nextXp: 60, hp: 260, armor: 3, damage: 28, kills: 0 };
  return { id: "zerg_hero", name: "파쇄자 보라크", title: "히드라리스크 영웅", race: "Zerg", status: "Alive", level: 1, xp: 0, nextXp: 60, hp: 220, armor: 2, damage: 22, kills: 0 };
}

function renderHeroes(sc) {
  const playerRace = getScenarioRace(sc);
  let active = liveActiveHero && String(liveActiveHero.race).toLowerCase() === playerRace.toLowerCase()
    ? liveActiveHero
    : getDefaultRaceHero(playerRace);

  // Hero death system removed: always display the single active hero for the player's race.
  const cards = [active];

  document.getElementById("heroCount").textContent = t("heroes_count", { n: cards.length });
  document.getElementById("heroList").innerHTML = cards.map(h => {
    const nextXp = h.nextXp || 60;
    const xp = h.xp || 0;
    const pct = nextXp > 0 ? Math.min(100, Math.round((xp / nextXp) * 100)) : 0;
    return `
      <div class="hero-card">
        <div class="hero-top">
          <div class="hero-avatar"><img class="hero-race-icon" src="${getRaceIcon(h.race)}" alt="${h.race}" /></div>
          <div>
            <div class="hero-name">${h.name}</div>
            <div class="hero-role">${h.title || h.race}</div>
          </div>
          <span class="tag">Lv.${h.level || 1}</span>
        </div>
        <div class="stats">
          <div class="stat"><div class="k">${t("stat_hp")}</div><div class="v">${h.hp}</div></div>
          <div class="stat"><div class="k">${t("stat_damage")}</div><div class="v">${h.damage || 0}</div></div>
          <div class="stat"><div class="k">${t("stat_armor")}</div><div class="v">${h.armor}</div></div>
          <div class="stat"><div class="k">${t("stat_kills")}</div><div class="v">${h.kills || 0}</div></div>
        </div>
        <div class="xp-meta"><span>XP</span><span>${xp} / ${nextXp}</span></div>
        <div class="bar"><div style="width:${pct}%"></div></div>
      </div>
    `;
  }).join("");
}

function updateActionButtonsUi() {
  const btnUpd = document.getElementById("btnUpdateBattlefield");
  const btnDbgWin = document.getElementById("btnDebugWin");
  const btnNext = document.getElementById("btnNextMission");
  const ctaHead = document.querySelector(".mission-cta-head");
  const dbgBadge = document.getElementById("debugModeBadge");
  if (dbgBadge) dbgBadge.hidden = !isDebugMode;
  if (!btnUpd || !btnNext) return;

  // Always keep both "전장 상황 업데이트" and "다음 미션 생성" visible; toggle disabled state.
  btnUpd.hidden = false;
  btnNext.hidden = false;
  if (btnDbgWin) btnDbgWin.hidden = !isDebugMode;

  const btnSwitchRace = document.getElementById("btnWrSwitchRace");
  const scCur = getScenario();
  if (btnSwitchRace) {
    btnSwitchRace.disabled = isScenarioCompleted(scCur) || liveCampaignPhase === "ending";
  }

  if (liveCampaignPhase === "ending" || isConquestComplete(scCur)) {
    // The campaign is won (T034): no next mission and nothing to update, so the buttons go away.
    btnUpd.disabled = true;
    btnNext.disabled = true;
    btnUpd.hidden = true;
    btnNext.hidden = true;
    if (btnDbgWin) { btnDbgWin.disabled = true; btnDbgWin.hidden = true; }
    if (ctaHead) ctaHead.style.display = "none";
  } else if (liveCampaignPhase === "needs_next_mission") {
    btnUpd.disabled = true;
    btnNext.disabled = false;
    if (btnDbgWin) btnDbgWin.disabled = true;
    if (ctaHead) ctaHead.style.display = "none";
  } else {
    btnUpd.disabled = false;
    btnNext.disabled = true;
    if (btnDbgWin) btnDbgWin.disabled = false;
    if (ctaHead) ctaHead.style.display = "";
  }
}

function renderWarRoom(sc) {
  renderTurnSituationBanner(sc);
  renderMap(sc);
  renderInspector(sc);
  renderHeroes(sc);
  renderChronicleAndDiplomacy(sc);
  renderMissionProgress(sc);
  updateActionButtonsUi();
  // Keep the ending text under the map (a language switch re-applies the default banner text).
  if (isConquestComplete(sc)) {
    const bannerEl = document.getElementById("missionBannerText");
    if (bannerEl) bannerEl.textContent = getScenarioEndingInfo(sc).fullBanner;
  }
  const sv = document.getElementById("chkScenarioVoice");
  if (sv) sv.checked = !!getScenarioCfg(sc).enableVoice;
}

// --- LIVE API ---
async function syncState() {
  if (location.protocol === "file:") return;
  try {
    const res = await fetch("/api/state", { headers: getAuthRequestHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    if (data.ok) {
      isDebugMode = !!data.debug;
      const dbgBadge = document.getElementById("debugModeBadge");
      if (dbgBadge) dbgBadge.hidden = !isDebugMode;
      updateActionButtonsUi();
      // T012: the local server says whether its Maps folder exists (null online).
      serverMapsDirExists = typeof data.mapsDirExists === "boolean" ? data.mapsDirExists : null;
      // The local server always answers true/false here, the online server always null.
      serverStateMode = typeof data.mapsDirExists === "boolean" ? "local" : "online";
      syncMapsSettingsExtras();
      if (data.defaultSettings) {
        DEFAULT_SETTINGS.installDir = data.defaultSettings.installDir || DEFAULT_SETTINGS.installDir;
        DEFAULT_SETTINGS.mapsDir = data.defaultSettings.mapsDir || DEFAULT_SETTINGS.mapsDir;
        DEFAULT_SETTINGS.replaysDir = data.defaultSettings.replaysDir || DEFAULT_SETTINGS.replaysDir;
      }
      if (data.ai) {
        serverAiInfo = {
          available: !!data.ai.available,
          provider: data.ai.provider || "none",
          sendMapImage: !!data.ai.sendMapImage
        };
      }
      if (data.settings) {
        const merged = {
          installDir: data.settings.installDir || DEFAULT_SETTINGS.installDir,
          mapsDir: data.settings.mapsDir || DEFAULT_SETTINGS.mapsDir,
          replaysDir: data.settings.replaysDir || DEFAULT_SETTINGS.replaysDir
        };
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged)); } catch {}
      }
      if (data.state) {
        if (data.state.activeHero) liveActiveHero = data.state.activeHero;
        if (Array.isArray(data.state.fallenHeroes)) liveFallenHeroes = data.state.fallenHeroes;
        if (data.state.campaignPhase) liveCampaignPhase = data.state.campaignPhase;
        const taros = window.SCENARIOS.find(s => s.id === "taros_iv");
        if (taros && data.state.currentMission?.file) {
          const curFile = data.state.currentMission.file.replace(/^output[\\/]/, "");
          const fp = taros.nodes.find(n => n.flashpoint);
          if (fp) fp.file = curFile;
          // Only while Taros IV is the open scenario: another scenario's help names its own folder.
          if (activeScenarioId === taros.id) {
            updateHowToPlayTooltip(getScenarioDeployFolder(taros), data.state.currentMission.fileName || curFile.split(/[\\/]/).pop());
          }
        }
        if (data.state.campaignProgress?.endingReached && data.state.scenarioId) {
          progressMap[data.state.scenarioId] = "completed";
          saveProgressMap(progressMap);
        }
      }
    }
  } catch {}
  syncServerScenariosSummary();
}

async function onDebugWin() {
  if (location.protocol === "file:") {
    toast(t("toast_need_exe"));
    return;
  }
  const btn = document.getElementById("btnDebugWin");
  if (btn) btn.disabled = true;
  try {
    const res = await fetch("/api/debug-simulate-win", { method: "POST", headers: getAuthRequestHeaders() });
    const data = await res.json();
    if (data && data.perf) console.info("[StarCraft Infinity PERF] generate-next-mission", data.perf);
    if (!res.ok || !data.ok) {
      toast(data.error || t("toast_server_fail"));
      return;
    }
    toast(data.message || "승리 결과가 기록되었습니다. '전장 상황 업데이트'를 눌러주세요.");
  } catch {
    toast(t("toast_server_fail"));
  } finally {
    if (btn) btn.disabled = liveCampaignPhase !== "ready_to_play";
  }
}

// Mission files are per account, so the download must carry the auth headers:
// a plain <a href> link would arrive without them and the server could not find the file.
async function downloadMissionFile(url, fileName) {
  const res = await fetch(url, { headers: getAuthRequestHeaders() });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blobUrl = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
}

async function onDownloadCurrentMission() {
  const sc = getScenario();
  const curMission = getServerScenarioBundle(sc.id)?.worldState?.currentMission;
  if (!curMission || !curMission.downloadUrl) {
    toast("다운로드할 미션(.scx) 파일이 없습니다.");
    return;
  }
  const fileName = curMission.fileName || `${curMission.id || "mission"}.scx`;
  try {
    await downloadMissionFile(curMission.downloadUrl, fileName);
    toast(`${fileName} 다운로드를 시작합니다.`);
  } catch (e) {
    toast(`미션 파일 다운로드 실패 (${e.message})`);
  }
}

function syncFolderBridgeUi(status) {
  const bar = document.getElementById("folderBridgeBar");
  const stEl = document.getElementById("folderBridgeStatus");
  const btnConn = document.getElementById("btnConnectMapsFolder");
  const btnDisc = document.getElementById("btnDisconnectMapsFolder");
  if (!bar || !stEl || !btnConn || !btnDisc) return;

  const s = status || (window.LocalFolderBridge ? window.LocalFolderBridge.getStatus() : { supported: false });
  bar.classList.remove("connected", "reauth", "not-maps");
  // Warn (without blocking) when the connected folder is not named "Maps".
  const notMapsEl = document.getElementById("folderBridgeNotMaps");
  const notMaps = !!(s.supported && s.folderName && !isMapsFolderName(s.folderName));
  if (notMapsEl) {
    notMapsEl.hidden = !notMaps;
    if (notMaps) notMapsEl.textContent = t("maps_gate_not_maps_warn", { name: s.folderName });
  }
  if (notMaps) bar.classList.add("not-maps");

  if (!s.supported) {
    stEl.textContent = currentLang === "en"
      ? "Manual mode — use Download .scx & Upload/Drop .rep"
      : "수동 연동 모드 — 아래 '.scx 다운로드' 및 '.rep 업로드(또는 드래그)'를 사용해 주세요.";
    btnConn.hidden = true;
    btnDisc.hidden = true;
  } else if (s.connected) {
    bar.classList.add("connected");
    stEl.textContent = currentLang === "en"
      ? `Connected [${s.folderName}] · Auto-save .scx & auto-read LastReplay.rep`
      : `[${s.folderName}] 자동 연동 중 (.scx 자동 저장 · LastReplay.rep 자동 읽기)`;
    btnConn.hidden = true;
    btnDisc.hidden = false;
    btnDisc.textContent = currentLang === "en" ? "Disconnect" : "연결 해제";
  } else if (s.needsReauth) {
    bar.classList.add("reauth");
    stEl.textContent = currentLang === "en"
      ? `[${s.folderName}] Click to re-authorize folder access`
      : `[${s.folderName}] 브라우저 재시작으로 폴더 권한 재승인이 필요합니다`;
    btnConn.hidden = false;
    btnConn.textContent = currentLang === "en" ? "Re-authorize" : "권한 재승인";
    btnDisc.hidden = false;
    btnDisc.textContent = currentLang === "en" ? "Disconnect" : "연결 해제";
  } else {
    stEl.textContent = currentLang === "en"
      ? "Maps folder not connected (connect once for auto .scx save & .rep read)"
      : "StarCraft Maps 폴더 미연결 (1회 연결 시 .scx 자동 저장 · 리플레이 자동 읽기)";
    btnConn.hidden = false;
    btnConn.textContent = currentLang === "en" ? "Connect Maps Folder" : "Maps 폴더 연결";
    btnDisc.hidden = true;
  }
  // The settings line about the server's Maps path depends on whether a folder is connected (T019).
  syncMapsSettingsExtras();
}

// --- MAPS FOLDER GATE (T013) ---
// AI mission generation needs somewhere for the .scx to go. Local build: the server writes into its
// configured Maps folder (T012 reports whether that folder exists). Online: the browser writes into the
// Maps folder the player connected here, or the player chose to move files by hand on this browser.
const MANUAL_MAPS_KEY = "sc_infinity_manual_maps_v1";
let serverMapsDirExists = null; // true/false from the local server; null online or unknown

function isManualMapsMode() {
  try { return localStorage.getItem(MANUAL_MAPS_KEY) === "1"; } catch { return false; }
}

function setManualMapsMode(on) {
  try {
    if (on) localStorage.setItem(MANUAL_MAPS_KEY, "1");
    else localStorage.removeItem(MANUAL_MAPS_KEY);
  } catch {}
  syncMapsSettingsExtras();
}

// Online or local build, from what is known right now: "online", "local" or "unknown".
// 1) /api/auth/config (AuthClient, modeSource "config"), or its address-based guess when config failed
//    off localhost (modeSource "hostname"); 2) /api/state: the local server always sends mapsDirExists
//    as true/false and the online server always sends null (serverStateMode).
let serverStateMode = ""; // "online" | "local" | "" (no /api/state answer yet)

function getServerModeNow() {
  const st = window.AuthClient ? window.AuthClient.getState() : null;
  if (st && st.modeSource) return st.onlineMode ? "online" : "local";
  if (serverStateMode) return serverStateMode;
  return "unknown";
}

// Anything not known to be the local build is treated as online, so the player is asked about the
// Maps folder and gets the .scx as a download instead of silently getting nothing.
function isOnlineServerMode() {
  return getServerModeNow() !== "local";
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise(resolve => setTimeout(() => resolve(null), ms))]);
}

// Before generating a mission: if the mode is not known yet (config answer still on its way, or it
// failed), wait for AuthClient, then ask /api/state once. Both share one time limit, so the whole
// wait is at most SERVER_MODE_WAIT_MS. Still unknown -> "unknown" (handled as online).
const SERVER_MODE_WAIT_MS = 5000;

async function resolveServerMode() {
  let mode = getServerModeNow();
  if (mode !== "unknown") return mode;
  toast(t("toast_checking_server_mode"));
  const deadline = Date.now() + SERVER_MODE_WAIT_MS;
  if (window.AuthClient && window.AuthClient.whenReady) {
    await withTimeout(window.AuthClient.whenReady(), Math.max(0, deadline - Date.now()));
    mode = getServerModeNow();
    if (mode !== "unknown") return mode;
  }
  const left = deadline - Date.now();
  if (left <= 0) return getServerModeNow();
  try {
    const res = await withTimeout(fetch("/api/state", { headers: getAuthRequestHeaders() }), left);
    if (res && res.ok) {
      const data = await res.json();
      if (data && data.ok) {
        serverStateMode = typeof data.mapsDirExists === "boolean" ? "local" : "online";
        serverMapsDirExists = typeof data.mapsDirExists === "boolean" ? data.mapsDirExists : null;
      }
    }
  } catch {}
  return getServerModeNow();
}

function isMapsFolderName(name) {
  return String(name || "").trim().toLowerCase() === "maps";
}

let mapsGateResolve = null;

function setI18nText(el, key, vars) {
  if (!el) return;
  if (vars) delete el.dataset.i18n; // texts with values are not re-applied by a language switch
  else el.dataset.i18n = key;
  el.textContent = t(key, vars);
}

// Shows the Maps folder dialog. mode: "connect" | "reauth" | "unsupported" | "local_missing" | "not_maps".
// Resolves with "connect", "manual", "settings", "continue" or "cancel".
function askMapsFolderChoice(mode, folderName = "") {
  const modal = document.getElementById("modalMapsGate");
  if (!modal) return Promise.resolve("cancel");
  const textKey = {
    connect: "maps_gate_text_connect",
    reauth: "maps_gate_text_reauth",
    unsupported: "maps_gate_text_unsupported",
    local_missing: "maps_gate_text_local_missing",
    not_maps: "maps_gate_not_maps_warn"
  }[mode] || "maps_gate_text_connect";
  setI18nText(document.getElementById("mapsGateText"), textKey, mode === "not_maps" ? { name: folderName } : null);
  setI18nText(document.getElementById("mapsGateTitle"), mode === "local_missing" ? "maps_gate_title_local" : "maps_gate_title");
  const btnConnect = document.getElementById("btnMapsGateConnect");
  btnConnect.hidden = !(mode === "connect" || mode === "reauth" || mode === "not_maps");
  setI18nText(btnConnect, mode === "reauth" ? "maps_gate_btn_reauth" : (mode === "not_maps" ? "maps_gate_btn_repick" : "maps_gate_btn_connect"));
  document.getElementById("btnMapsGateManual").hidden = !(mode === "connect" || mode === "reauth" || mode === "unsupported");
  document.getElementById("btnMapsGateSettings").hidden = mode !== "local_missing";
  document.getElementById("btnMapsGateContinue").hidden = mode !== "not_maps";
  if (mapsGateResolve) mapsGateResolve("cancel");
  modal.hidden = false;
  return new Promise(resolve => { mapsGateResolve = resolve; });
}

function closeMapsGate(choice) {
  const modal = document.getElementById("modalMapsGate");
  if (modal) modal.hidden = true;
  const resolve = mapsGateResolve;
  mapsGateResolve = null;
  if (resolve) resolve(choice);
}

let missionFolderCheckBusy = false;

// Call right before an AI mission-generation request. Returns true to go ahead, false to stop
// (nothing has been sent to the server and no local state has changed yet).
// Only one check runs at a time: the check can wait for the server mode (up to ~5 s) or for the
// player in the Maps dialog, and clicks during that time must not each start their own mission.
// triggerBtn (the button that started it) is disabled while the check runs and restored after;
// on true the caller disables it again in the same tick, before its request.
async function ensureMissionFolderReady(triggerBtn) {
  if (missionFolderCheckBusy) return false;
  missionFolderCheckBusy = true;
  const wasDisabled = triggerBtn ? triggerBtn.disabled : false;
  if (triggerBtn) triggerBtn.disabled = true;
  try {
    return await checkMissionFolderReady();
  } finally {
    missionFolderCheckBusy = false;
    if (triggerBtn) triggerBtn.disabled = wasDisabled;
  }
}

async function checkMissionFolderReady() {
  if (location.protocol === "file:") return true;
  const bridge = window.LocalFolderBridge;
  const st = bridge ? bridge.getStatus() : { supported: false, connected: false, needsReauth: false };
  if (st.connected) return true;

  if ((await resolveServerMode()) === "local") {
    // Local build: the server deploys straight into its Maps folder, unless that folder is missing.
    if (serverMapsDirExists !== false) return true;
    const choice = await askMapsFolderChoice("local_missing");
    if (choice === "settings") openSettingsModal();
    return false;
  }

  if (isManualMapsMode()) return true;
  const mode = !st.supported ? "unsupported" : (st.needsReauth ? "reauth" : "connect");
  const choice = await askMapsFolderChoice(mode);
  if (choice === "manual") {
    setManualMapsMode(true);
    toast(t("maps_gate_manual_set"));
    return true;
  }
  if (choice !== "connect" || !bridge) return false;
  let res = st.needsReauth ? await bridge.reauthorize() : await bridge.connect();
  // A folder not named "Maps" is only a warning: the player may continue or pick again.
  while (res && res.ok && !isMapsFolderName(res.folderName)) {
    const again = await askMapsFolderChoice("not_maps", res.folderName);
    if (again === "continue") break;
    if (again !== "connect") return false;
    res = await bridge.connect();
  }
  if (res && res.ok) {
    toast(t("maps_gate_connected", { name: res.folderName }));
    return true;
  }
  if (res && !res.cancelled && res.error) toast(res.error);
  return false;
}

// Settings extras around the Maps folder: local folder check result and the manual-mode switch.
function syncMapsSettingsExtras() {
  const localEl = document.getElementById("mapsDirLocalStatus");
  if (localEl) {
    const show = !isOnlineServerMode() && serverMapsDirExists !== null;
    localEl.hidden = !show;
    if (show) {
      // A connected browser folder takes over saving, so a missing server path is not a blocker then.
      const bridge = window.LocalFolderBridge ? window.LocalFolderBridge.getStatus() : null;
      const bridgeOn = !!(bridge && bridge.connected && serverMapsDirExists === false);
      localEl.classList.toggle("ok", serverMapsDirExists === true);
      localEl.classList.toggle("missing", serverMapsDirExists === false && !bridgeOn);
      localEl.classList.toggle("info", bridgeOn);
      localEl.dataset.i18n = serverMapsDirExists ? "maps_local_found" : (bridgeOn ? "maps_local_missing_bridge" : "maps_local_missing");
      localEl.textContent = t(localEl.dataset.i18n, { name: bridgeOn ? bridge.folderName : "" });
    }
  }
  const manualRow = document.getElementById("mapsManualRow");
  if (manualRow) manualRow.hidden = !(isOnlineServerMode() && isManualMapsMode());
}

// --- FILES THIS BROWSER WROTE INTO THE CONNECTED MAPS FOLDER (T019) ---
// A deploy folder may hold files the player put there (and, before T031, the shared TarosIV_Campaign
// folder held every scenario's files), so a reset deletes only the exact files this browser wrote for
// that scenario, in whichever folder they were written to.
// Stored per scenario: [{ root, rootKey, folder, file }]. root is the connected folder's name (for
// messages only); rootKey points at that folder's handle kept by LocalFolderBridge, so a reset can check
// with isSameEntry that the folder connected now is the same folder, not just one with the same name.
const BRIDGE_WRITTEN_KEY = "sc_infinity_bridge_written_v1";

function loadBridgeWrittenMap() {
  try {
    const parsed = JSON.parse(localStorage.getItem(BRIDGE_WRITTEN_KEY) || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch { return {}; }
}

function saveBridgeWrittenMap(map) {
  try { localStorage.setItem(BRIDGE_WRITTEN_KEY, JSON.stringify(map)); } catch {}
}

function sameBridgeFile(a, b) {
  const sameRoot = a.rootKey || b.rootKey ? a.rootKey === b.rootKey : a.root === b.root;
  return sameRoot && a.folder === b.folder && a.file.toLowerCase() === b.file.toLowerCase();
}

function recordBridgeWrittenFile(scenarioId, entry) {
  if (!scenarioId || !entry || !entry.folder || !entry.file) return;
  const map = loadBridgeWrittenMap();
  // The latest write owns the file: if another scenario wrote the same name, it no longer owns it.
  for (const id of Object.keys(map)) {
    map[id] = (map[id] || []).filter(e => !sameBridgeFile(e, entry));
    if (!map[id].length) delete map[id];
  }
  (map[scenarioId] = map[scenarioId] || []).push(entry);
  saveBridgeWrittenMap(map);
}

// On reset: delete this scenario's recorded files from the connected folder.
// Returns { status, removed, left } with status "none" (nothing recorded), "done", "partial",
// "other_folder", "needs_reauth" or "not_connected". Entries not deleted stay recorded, so a later
// reset can retry.
async function deleteScenarioBridgeFiles(scenarioId) {
  const res = await deleteScenarioBridgeRecordedFiles(scenarioId);
  // Then the scenario's own folder in the connected folder, when nothing is left in it (T041/T042).
  // Quiet when it cannot: the files above are what the player is told about.
  let folder = { removed: false, files: 0 };
  try { folder = await removeScenarioBridgeFolder(scenarioId); } catch {}
  const removed = res.removed + (folder.files || 0);
  // An empty folder removed with no recorded files is not worth a message: the status stays as it was.
  return { status: res.status, removed, left: res.left, folderRemoved: folder.removed ? folder.name : "" };
}

// Removes <connected>/<scenario folder> once it is empty after the recorded files went (T041, T042),
// unless another scenario uses a folder of that name or this browser still has another scenario's
// files recorded there. Returns { removed, files, name }.
async function removeScenarioBridgeFolder(scenarioId) {
  const none = { removed: false, files: 0, name: "" };
  const bridge = window.LocalFolderBridge;
  if (!scenarioId || !bridge || !bridge.removeScenarioFolder || !bridge.matchRootKeys || !bridge.getStatus().connected) return none;
  const name = getScenarioDeployFolder(scenarioId);
  if (!name) return none;
  const lower = name.toLowerCase();
  const others = (window.SCENARIOS || []).filter(s => s && s.id && s.id !== scenarioId);
  if (others.some(s => String(getScenarioDeployFolder(s) || "").toLowerCase() === lower)) return none;
  const map = loadBridgeWrittenMap();
  const keys = new Set();
  for (const id of Object.keys(map)) {
    if (id === scenarioId) continue;
    for (const e of map[id] || []) {
      if (e && String(e.folder || "").toLowerCase() === lower) keys.add(e.rootKey || "");
    }
  }
  if (keys.size) {
    // A record with no key could be in this folder; one whose key is this folder certainly is.
    if (keys.has("")) return none;
    const match = await bridge.matchRootKeys([...keys]);
    if ([...keys].some(k => match[k] !== false)) return none;
  }
  // Only an empty folder (T042): EP files this browser did not record may be another account's missions
  // copied there by a local server using the same Maps folder, so they and their folder stay.
  const res = await bridge.removeScenarioFolder(name, { emptyOnly: true });
  return { removed: !!(res && res.removed), files: (res && res.files) || 0, name };
}

async function deleteScenarioBridgeRecordedFiles(scenarioId) {
  const entries = loadBridgeWrittenMap()[scenarioId] || [];
  if (!entries.length) return { status: "none", removed: 0, left: 0 };
  const bridge = window.LocalFolderBridge;
  const st = bridge ? bridge.getStatus() : { connected: false, needsReauth: false };
  if (!bridge || !bridge.deleteMissionFiles || !bridge.matchRootKeys || (!st.connected && !st.needsReauth)) {
    return { status: "not_connected", removed: 0, left: entries.length };
  }
  if (!st.connected) return { status: "needs_reauth", removed: 0, left: entries.length };
  // Only files written into the very folder connected now. A folder that merely has the same name,
  // or a record whose folder cannot be confirmed, is left alone.
  const match = await bridge.matchRootKeys([...new Set(entries.map(e => e.rootKey || ""))]);
  const here = entries.filter(e => e.rootKey && match[e.rootKey] === true);
  const elsewhere = entries.filter(e => !(e.rootKey && match[e.rootKey] === true));
  if (!here.length) return { status: "other_folder", removed: 0, left: entries.length };
  const res = await bridge.deleteMissionFiles(here);
  if (!res || res.needsReauth || res.notConnected) {
    return { status: res && res.needsReauth ? "needs_reauth" : "not_connected", removed: 0, left: entries.length };
  }
  const failed = res.failed || [];
  const left = elsewhere.concat(failed);
  const fresh = loadBridgeWrittenMap();
  if (left.length) fresh[scenarioId] = left;
  else delete fresh[scenarioId];
  saveBridgeWrittenMap(fresh);
  const status = !left.length ? "done" : (failed.length ? "partial" : "other_folder");
  return { status, removed: (res.removed || []).length, left: left.length };
}

async function tryAutoDeployMissionToLocalFolder(data, scenarioId = activeScenarioId) {
  if (!data || !data.downloadUrl || !data.fileName) return;
  const st = window.LocalFolderBridge ? window.LocalFolderBridge.getStatus() : { supported: false, connected: false };
  rememberDeployFolder(scenarioId, data.deployFolder);
  if (st.connected) {
    const res = await window.LocalFolderBridge.writeMissionScx(
      data.downloadUrl,
      getScenarioDeployFolder(scenarioId),
      data.fileName
    );
    if (res && res.ok) {
      recordBridgeWrittenFile(scenarioId, { root: res.rootName, rootKey: res.rootKey || "", folder: res.folder, file: res.file });
      toast(`로컬 폴더 자동 저장 완료: ${res.savedPath}`);
      return;
    } else if (res && res.needsReauth) {
      toast("환경 설정에서 Maps 폴더 권한을 재승인해 주세요.");
    }
  }
  // If server couldn't deploy directly to a local StarCraft Maps folder (e.g. online server or unconfigured PC),
  // automatically download the generated .scx via the browser as part of mission generation!
  // Online the server never deploys and sends no deployWarning, so the online case is checked too.
  if (data.deployWarning || data.mapsDirMissing || isOnlineServerMode()) {
    try {
      await downloadMissionFile(data.downloadUrl, data.fileName);
    } catch (e) {
      toast(`미션 파일 다운로드 실패 (${e.message})`);
      return;
    }
    toast(`${data.fileName} 자동 다운로드를 시작합니다. (환경 설정에서 Maps 폴더를 연결하면 자동 저장됩니다)`);
  }
}

async function handleReplayFileObject(file) {
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".rep")) {
    toast(".rep 리플레이 파일만 업로드할 수 있습니다.");
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    toast("리플레이 파일 크기는 최대 10MB까지 지원합니다.");
    return;
  }
  try {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    const replayBase64 = btoa(binary);
    await onUpdateBattlefield({ replayBase64, replayFileName: file.name });
  } catch {
    toast("리플레이 파일을 읽는 중 오류가 발생했습니다.");
  }
}

async function onUploadReplayFileSelected(e) {
  const file = e.target && e.target.files && e.target.files[0];
  if (e.target) e.target.value = "";
  await handleReplayFileObject(file);
}

async function onUpdateBattlefield(uploadedReplay = null) {
  const sc = getScenario();
  const cfg = getScenarioCfg(sc);

  if (sc.kind === "fixed") {
    liveCampaignPhase = "needs_next_mission";
    toast("전장 상황이 업데이트되었습니다.");
    renderWarRoom(sc);
    return;
  }
  if (location.protocol === "file:") {
    toast(t("toast_need_exe"));
    return;
  }

  // Section 3: If no manual replay uploaded & Maps folder is connected via File System Access API,
  // auto-read Replays/LastReplay.rep directly from the user's connected folder!
  let effectiveReplay = uploadedReplay;
  if ((!effectiveReplay || !effectiveReplay.replayBase64) && !isDebugMode && window.LocalFolderBridge?.getStatus().connected) {
    const readRes = await window.LocalFolderBridge.readLastReplay();
    if (readRes && readRes.ok) {
      const curMission = getServerScenarioBundle(sc.id)?.worldState?.currentMission;
      const genAtMs = curMission?.generatedAtUtc ? Date.parse(curMission.generatedAtUtc) : 0;
      if (genAtMs > 0 && readRes.lastModified && readRes.lastModified < genAtMs - 1500) {
        toast("아직 새 게임을 플레이하지 않았습니다. 게임을 마친 뒤 '전장 상황 업데이트'를 눌러주세요.");
        return;
      }
      effectiveReplay = { replayBase64: readRes.replayBase64, replayFileName: readRes.fileName };
    } else if (readRes && readRes.needsReauth) {
      toast("Maps 폴더 권한이 만료되었습니다. 하단의 '권한 재승인'을 눌러주세요.");
      return;
    }
  }

  const btn = document.getElementById("btnUpdateBattlefield");
  if (btn) btn.disabled = true;
  const hasUpload = !!(effectiveReplay && typeof effectiveReplay === "object" && effectiveReplay.replayBase64);
  showBusyOverlay(
    hasUpload ? "리플레이 분석 및 전장 업데이트중..." : "전장 상황 업데이트중...",
    "전투 결과와 전선 판도를 분석하고 다음 턴 세계 정세를 연산하고 있습니다."
  );
  toast(t("toast_analyzing"));
  try {
    const mapImageBase64 = shouldSendMapSnapshot() ? captureMapSnapshotPng(sc) : null;
    const qs = new URLSearchParams({
      scenarioId: sc.id,
      outcome: "victory",
      mode: "analyze",
      missionLimit: cfg.limit,
      enableVoice: String(!!cfg.enableVoice)
    });
    const reqPayload = {
      scenarioId: sc.id,
      outcome: "victory",
      mode: "analyze",
      missionLimit: cfg.limit,
      mapImageBase64
    };
    if (hasUpload) {
      reqPayload.replayBase64 = effectiveReplay.replayBase64;
      reqPayload.replayFileName = effectiveReplay.replayFileName || "LastReplay.rep";
    }
    const res = await fetch(`/api/complete-mission?${qs.toString()}`, {
      method: "POST",
      headers: getApiJsonHeaders(),
      body: JSON.stringify(reqPayload)
    });
    const data = await res.json();
    if (data && data.perf) console.info("[StarCraft Infinity PERF] generate-next-mission", data.perf);
    if (!res.ok || !data.ok) {
      // Seamless online fallback: if server cannot find local LastReplay.rep (HTTP 404) and no replay was uploaded yet,
      // open the .rep file picker directly from '전장 상황 업데이트' so no separate upload button is needed!
      if (res.status === 404 && !hasUpload && !isDebugMode) {
        toast("리플레이 파일(LastReplay.rep)을 선택해 주세요. (환경 설정에서 Maps 폴더를 연결하면 자동으로 읽어옵니다)");
        document.getElementById("inputUploadReplay")?.click();
        return;
      }
      toast(data.error || t("toast_analyze_fail"));
      return;
    }

    const syncedFromServer = !!data.worldState && applyServerScenarioState(sc, data);
    if (!syncedFromServer) {
      progressMap[activeScenarioId] = true;
      saveProgressMap(progressMap);
      if (data.state?.activeHero) liveActiveHero = data.state.activeHero;
      const nextCfg = { ...cfg, completed: (cfg.completed || 0) + 1 };
      campaignCfgMap[activeScenarioId] = nextCfg;
      saveCampaignCfgMap(campaignCfgMap);
    }

    const isEnding = !!data.endingReached || !!data.worldState?.endingReached;
    const sectorJustCleared = !!data.sectorCleared;

    if (isEnding) {
      liveCampaignPhase = "ending";
      progressMap[activeScenarioId] = "completed";
      saveProgressMap(progressMap);
      if (!syncedFromServer) {
        applyTerritoryShift(sc, data.territoryEvent, true, cfg.completed + 1, Number(cfg.limit || 10));
        saveScenarioMapState(sc);
      }
      const endInfo = getScenarioEndingInfo(sc);
      document.getElementById("missionBannerText").textContent = endInfo.fullBanner;
      showInfo(`${sc.name} — ${endInfo.headline}`, endInfo.fullBanner, { theme: getScenarioRace(sc), eventKind: "arrival" });
      toast(endInfo.headline);
    } else if (sectorJustCleared) {
      liveCampaignPhase = "needs_next_mission";
      const sectorMsg = data.message || "전장을 정복했습니다! 새 전장으로 이동합니다.";
      document.getElementById("missionBannerText").textContent = sectorMsg;
      showInfo(sc.name, sectorMsg, { theme: getScenarioRace(sc), eventKind: "arrival" });
      toast("새 전장 개시!");
    } else {
      liveCampaignPhase = "needs_next_mission";
      const defaultUpdateMsg = "전장 상황이 업데이트되었습니다. 지도에 표시된 전장 중 다음 전장을 선택한 뒤 '다음 미션 생성' 버튼을 눌러주세요.";
      const cleanMsg = syncedFromServer
        ? (data.message || defaultUpdateMsg)
        : (applyTerritoryShift(sc, data.territoryEvent, false, (cfg.completed || 0) + 1, cfg.limit === "infinite" ? INFINITE_SECTOR_SIZE : Number(cfg.limit || 10))
          || defaultUpdateMsg);
      saveScenarioMapState(sc);
      document.getElementById("missionBannerText").textContent = cleanMsg;

      // Popups are strictly reserved for dramatic milestone events:
      // 1) New faction arrival (e.g. Protoss orbital arrival) -> *_arrival.jpg artwork
      // 2) Rival faction completely eliminated -> *_defeated.jpg artwork
      if (data.resolution?.majorEventTitle) {
        showInfo(
          `${sc.name} — ${data.resolution.majorEventTitle}`,
          data.turnPlan?.worldSituationSummary || cleanMsg,
          { theme: data.resolution.majorEventTheme || "protoss", eventKind: "arrival" }
        );
      } else if (data.resolution?.eliminatedFactionName) {
        const elimName = data.resolution.eliminatedFactionName;
        const elimRace = (data.resolution.eliminatedFactionRace || "").toLowerCase() || "terran";
        showInfo(
          `${sc.name} — ${elimName} 전멸`,
          `${koJosa(elimName, "이/가")} 전장에서 완전히 괴멸했습니다. 남은 저항 세력을 향해 진격을 계속하십시오.`,
          { theme: elimRace, eventKind: "defeated" }
        );
      }
      toast("전장 상황이 업데이트되었습니다.");
    }
    updateWrHeaderFactionUi(sc);
    renderWarRoom(sc);
  } catch {
    toast(t("toast_server_fail"));
  } finally {
    hideBusyOverlay();
    updateActionButtonsUi();
  }
}

async function onNextMission() {
  const sc = getScenario();
  const cfg = getScenarioCfg(sc);
  if (isConquestComplete(sc)) {
    toast(t("toast_conquest_no_next"));
    updateActionButtonsUi();
    return;
  }

  if (sc.kind === "fixed") {
    const missions = sc.missions || [];
    const nextIdx = (cfg.completed || 0) + 1;
    const total = missions.length || Number(cfg.limit) || 1;
    campaignCfgMap[activeScenarioId] = { limit: String(total), completed: nextIdx };
    saveCampaignCfgMap(campaignCfgMap);
    liveCampaignPhase = "ready_to_play";
    const nextMission = missions[nextIdx];
    document.getElementById("missionBannerText").textContent =
      t("mission_banner_created", {
        folder: getScenarioDeployFolder(sc),
        file: (nextMission && nextMission.file) || `M${nextIdx + 1}.scx`
      });
    toast(t("toast_next_done"));
    renderWarRoom(sc);
    return;
  }

  if (location.protocol === "file:") {
    toast(t("toast_need_exe"));
    return;
  }
  const btn = document.getElementById("btnNextMission");
  if (!(await ensureMissionFolderReady(btn))) return;
  btn.disabled = true;
  showBusyOverlay("미션 생성중...", "선택한 거점의 작전 목표와 스타크래프트 미션(.scx)을 생성하고 있습니다.");
  toast(t("toast_generating", { race: getRaceLabel(getScenarioRace(sc)) }));
  try {
    const node = sc.nodes.find(n => n.id === selectedNodeId) || sc.nodes.find(n => n.flashpoint) || sc.nodes[0];
    const bCtx = node ? getNodeBattleContext(sc, node) : { battleType: "border_clash", enemyRace1: "", enemyRace2: "" };
    const preview = node ? getEffectiveMissionPreview(sc, node) : null;
    const alliance = preview ? preview.allianceInfo : null;
    const isInf = cfg.limit === "infinite";
    const nextNum = isInf ? ((cfg.completed || 0) % INFINITE_SECTOR_SIZE) + 1 : (cfg.completed || 0) + 1;
    const lim = isInf ? INFINITE_SECTOR_SIZE : Number(cfg.limit || 10);
    const mRole = node ? getGraph(sc).classifyMissionRole(node, getPlayerFactionId(sc), nextNum, lim) : { role: "normal" };
    const effEnemy1 = (alliance && alliance.enemyRace1) || bCtx.enemyRace1;
    const effEnemy2 = (alliance && alliance.enemyRace2) || bCtx.enemyRace2;
    const qs = new URLSearchParams({
      missionLimit: cfg.limit,
      enableVoice: String(!!cfg.enableVoice),
      nodeName: node ? node.name : "전선 지역",
      battleType: bCtx.battleType,
      missionRole: mRole.role,
      enemyRace1: effEnemy1,
      enemyRace2: effEnemy2
    });
    const res = await fetch(`/api/generate-next-mission?${qs.toString()}`, {
      method: "POST",
      headers: getApiJsonHeaders(),
      body: JSON.stringify({
        scenarioId: sc.id,
        nodeId: node ? node.id : "",
        missionLimit: cfg.limit,
        enableVoice: !!cfg.enableVoice,
        nodeName: node ? node.name : "전선 지역",
        battleType: bCtx.battleType,
        missionRole: mRole.role,
        enemyRace1: effEnemy1,
        enemyRace2: effEnemy2,
        missionArchetype: preview ? preview.archetypeId : "frontline_assault",
        missionArchetypeLabel: preview ? preview.archetypeLabel : "전선 돌파 공세",
        regionLore: preview ? preview.regionLore : "",
        missionOverview: preview ? preview.missionOverview : "",
        historicalYear: preview ? preview.historicalYear : null,
        historicalEventTitle: preview && preview.historicalEvent ? preview.historicalEvent.title : "",
        historicalEventSummary: preview && preview.historicalEvent ? preview.historicalEvent.summary : "",
        allianceLabel: alliance ? alliance.label : "",
        alliedCpuRace: alliance ? (alliance.alliedCpuRace || "") : "",
        enemyAlliedCoalition: !!(alliance && alliance.enemyAlliedCoalition),
        eliminatedFactionsSummary: preview ? (preview.eliminatedFactionsSummary || "") : "",
        remainingEnemiesSummary: preview ? (preview.remainingEnemiesSummary || "") : ""
      })
    });
    const data = await res.json();
    if (data && data.perf) console.info("[StarCraft Infinity PERF] generate-next-mission", data.perf);
    if (!res.ok || !data.ok) {
      // Generating the next mission reads no replay, so a 404 here is not a missing LastReplay.rep:
      // the server only answers 404 when it cannot find this scenario's definition.
      if (res.status === 404) {
        toast(t("toast_next_scenario_missing", { id: sc.id }));
        return;
      }
      toast(data.error || t("toast_analyze_fail"));
      return;
    }
    if (data.worldState) applyServerScenarioState(sc, data);
    liveCampaignPhase = "ready_to_play";
    sc.nodes.forEach(n => { n.flashpoint = (n.id === (node ? node.id : "")); });
    if (node) selectedNodeId = node.id;
    rememberDeployFolder(sc.id, data.deployFolder);
    updateHowToPlayTooltip(getScenarioDeployFolder(sc), data.fileName || "OK");
    document.getElementById("missionBannerText").textContent = t("mission_banner_created");
    toast(data.message || "미션이 생성되었습니다.");
    await tryAutoDeployMissionToLocalFolder(data, sc.id);
    renderWarRoom(sc);
  } catch {
    toast(t("toast_server_fail"));
  } finally {
    hideBusyOverlay();
    updateActionButtonsUi();
  }
}

// --- EVENTS ---
function handleToggleBgm(e) {
  e.stopPropagation();
  bgmEnabled = !bgmEnabled;
  try { localStorage.setItem(BGM_KEY, String(bgmEnabled)); } catch {}
  updateSoundToggleUi();
  ensureBgm();
  if (sfxEnabled) playUiClick(true);
}

function handleToggleSfx(e) {
  e.stopPropagation();
  sfxEnabled = !sfxEnabled;
  try { localStorage.setItem(SFX_KEY, String(sfxEnabled)); } catch {}
  updateSoundToggleUi();
  if (sfxEnabled) playUiClick(true);
}

const btnBgmToggleEl = document.getElementById("btnBgmToggle");
if (btnBgmToggleEl) btnBgmToggleEl.addEventListener("click", handleToggleBgm);
const btnSfxToggleEl = document.getElementById("btnSfxToggle");
if (btnSfxToggleEl) btnSfxToggleEl.addEventListener("click", handleToggleSfx);
const btnTopSettingsEl = document.getElementById("btnTopSettings");
if (btnTopSettingsEl) btnTopSettingsEl.addEventListener("click", e => {
  e.stopPropagation();
  openSettingsModal();
});

// StarCraft-style UI click/hover SFX & unlock ambient BGM on first gesture
document.addEventListener("pointerdown", e => {
  if (e.target.closest(".sound-controls, #btnBgmToggle, #btnSfxToggle, #btnTopSettings")) return;
  if (bgmEnabled) ensureBgm();
  const interactive = e.target.closest("button, .scenario-card, .race-card, .map-node");
  if (interactive) playUiClick(interactive.classList.contains("primary"));
});

let lastHoverTarget = null;
document.addEventListener("pointerover", e => {
  const el = e.target.closest("button, .scenario-card, .race-card, .map-node, .help-tip, .nav-btn, .lang-option, .about-dot");
  if (el && el !== lastHoverTarget) {
    lastHoverTarget = el;
    playUiHover();
  } else if (!el) {
    lastHoverTarget = null;
  }
});

// Splash Top-Right Language Dropdown
const btnSplashLang = document.getElementById("btnSplashLang");
const splashLangDropdown = document.getElementById("splashLangDropdown");
const splashLangMenu = document.getElementById("splashLangMenu");

if (btnSplashLang && splashLangDropdown && splashLangMenu) {
  btnSplashLang.addEventListener("click", e => {
    e.stopPropagation();
    const willOpen = splashLangMenu.hidden;
    splashLangMenu.hidden = !willOpen;
    splashLangDropdown.classList.toggle("open", willOpen);
    btnSplashLang.setAttribute("aria-expanded", String(willOpen));
    if (sfxEnabled) playUiClick(false);
  });

  splashLangMenu.querySelectorAll(".lang-option").forEach(btn => {
    btn.addEventListener("click", e => {
      e.stopPropagation();
      applyLanguage(btn.dataset.lang);
      closeSplashLangMenu();
      if (sfxEnabled) playUiClick(true);
    });
  });

  document.addEventListener("click", e => {
    if (!splashLangMenu.hidden && !e.target.closest("#splashLangDropdown")) {
      closeSplashLangMenu();
    }
  });
}

document.getElementById("screen-splash").addEventListener("click", () => {
  if (splashLangMenu && !splashLangMenu.hidden) closeSplashLangMenu();
});
document.getElementById("btnSplashStart").addEventListener("click", () => showScreen("menu"));
document.getElementById("btnSplashLogin").addEventListener("click", () => startLogin({ enterMenuAfter: true }));

document.getElementById("btnMenuScenarios").addEventListener("click", () => {
  renderScenarioSelect();
  showScreen("select");
});
document.getElementById("btnMenuAbout").addEventListener("click", () => openAboutScreen(0));
document.getElementById("btnMenuSettings").addEventListener("click", openSettingsModal);

document.getElementById("btnAboutMain").addEventListener("click", () => showScreen("menu"));
document.getElementById("btnAboutPrev").addEventListener("click", () => {
  if (aboutPageIndex > 0) {
    aboutPageIndex--;
    renderAboutPage();
  }
});
document.getElementById("btnAboutNext").addEventListener("click", () => {
  if (aboutPageIndex < ABOUT_SLIDES.length - 1) {
    aboutPageIndex++;
    renderAboutPage();
  } else {
    showScreen("menu");
  }
});
document.querySelectorAll("#aboutDots .about-dot").forEach(dot => {
  dot.addEventListener("click", () => {
    aboutPageIndex = Number(dot.dataset.page) || 0;
    renderAboutPage();
  });
});
document.getElementById("btnMenuCommunity").addEventListener("click", () => {
  showInfo(t("info_community_title"), t("info_community_text"));
});
const DONATION_EXTERNAL_URL = ""; // Set Buy Me a Coffee / Ko-fi URL when launching publicly

document.getElementById("btnMenuDonation").addEventListener("click", () => {
  const statusEl = document.getElementById("donationLinkStatus");
  if (statusEl) {
    statusEl.hidden = true;
    statusEl.textContent = "";
  }
  document.getElementById("modalDonation").hidden = false;
});
document.getElementById("btnDonationClose").addEventListener("click", () => {
  document.getElementById("modalDonation").hidden = true;
});
document.getElementById("btnDonationExternal").addEventListener("click", () => {
  if (DONATION_EXTERNAL_URL) {
    window.open(DONATION_EXTERNAL_URL, "_blank", "noopener,noreferrer");
  } else {
    const statusEl = document.getElementById("donationLinkStatus");
    if (statusEl) {
      statusEl.textContent = t("donation_link_pending");
      statusEl.hidden = false;
    }
  }
});
document.getElementById("btnMenuExit").addEventListener("click", () => {
  document.getElementById("modalExitConfirm").hidden = false;
});

document.getElementById("btnExitNo").addEventListener("click", () => {
  document.getElementById("modalExitConfirm").hidden = true;
});

document.getElementById("btnExitYes").addEventListener("click", async () => {
  document.getElementById("modalExitConfirm").hidden = true;
  const menuEl = document.getElementById("screen-menu");
  if (menuEl) {
    menuEl.classList.remove("mech-in");
    menuEl.classList.add("mech-exiting");
    playPanelSlideSfx("out");
  }
  if (location.protocol !== "file:") {
    try {
      await fetch("/api/shutdown", { method: "POST" });
    } catch {}
  }
  setTimeout(() => {
    try { window.open("", "_self"); window.close(); } catch {}
    const overlay = document.getElementById("shutdownOverlay");
    if (overlay) overlay.hidden = false;
  }, 340);
});

// --- SETTINGS (StarCraft install / maps / replays paths + AI Mission Director) ---
const SETTINGS_KEY = "sc_infinity_settings_v1";
const DEFAULT_SETTINGS = {
  installDir: "C:\\Program Files (x86)\\StarCraft",
  mapsDir: "%USERPROFILE%\\Documents\\StarCraft\\Maps",
  replaysDir: "%USERPROFILE%\\Documents\\StarCraft\\Maps\\Replays"
};
const LEGACY_AI_SETTING_FIELDS = ["aiProvider", "aiModel", "aiApiKey", "aiBaseUrl", "aiSendMapImage"];

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Older builds kept a personal AI key here; drop it so it is neither shown nor sent.
      if (parsed && LEGACY_AI_SETTING_FIELDS.some(k => k in parsed)) {
        for (const k of LEGACY_AI_SETTING_FIELDS) delete parsed[k];
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(parsed)); } catch {}
      }
      return { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch {}
  return { ...DEFAULT_SETTINGS };
}

let settingsInitialLang = currentLang;

function openSettingsModal() {
  const cfg = loadSettings();
  settingsInitialLang = currentLang;
  const cfgLang = document.getElementById("cfgLang");
  if (cfgLang) cfgLang.value = currentLang;
  document.getElementById("cfgInstallDir").value = cfg.installDir;
  document.getElementById("cfgMapsDir").value = cfg.mapsDir;
  document.getElementById("cfgReplaysDir").value = cfg.replaysDir;
  syncMapsSettingsExtras();
  document.getElementById("modalSettings").hidden = false;
}

const cfgLangEl = document.getElementById("cfgLang");
if (cfgLangEl) {
  cfgLangEl.addEventListener("change", e => {
    applyLanguage(e.target.value);
  });
}

document.getElementById("cfgInstallDir").addEventListener("input", e => {
  const base = e.target.value.replace(/[\\\/]+$/, "");
  if (base) document.getElementById("cfgMapsDir").value = `${base}\\Maps`;
});

document.getElementById("btnSettingsReset").addEventListener("click", () => {
  if (cfgLangEl) cfgLangEl.value = "ko";
  applyLanguage("ko");
  bgmEnabled = true;
  sfxEnabled = true;
  try {
    localStorage.setItem(BGM_KEY, "true");
    localStorage.setItem(SFX_KEY, "true");
  } catch {}
  updateSoundToggleUi();
  ensureBgm();
  document.getElementById("cfgInstallDir").value = DEFAULT_SETTINGS.installDir;
  document.getElementById("cfgMapsDir").value = DEFAULT_SETTINGS.mapsDir;
  document.getElementById("cfgReplaysDir").value = DEFAULT_SETTINGS.replaysDir;
});

document.getElementById("btnSettingsCancel").addEventListener("click", () => {
  if (currentLang !== settingsInitialLang) applyLanguage(settingsInitialLang);
  document.getElementById("modalSettings").hidden = true;
});

document.getElementById("btnSettingsSave").addEventListener("click", async () => {
  if (cfgLangEl) applyLanguage(cfgLangEl.value);
  const cfg = {
    installDir: document.getElementById("cfgInstallDir").value.trim() || DEFAULT_SETTINGS.installDir,
    mapsDir: document.getElementById("cfgMapsDir").value.trim() || DEFAULT_SETTINGS.mapsDir,
    replaysDir: document.getElementById("cfgReplaysDir").value.trim() || DEFAULT_SETTINGS.replaysDir
  };
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg)); } catch {}
  document.getElementById("modalSettings").hidden = true;
  if (location.protocol !== "file:") {
    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cfg)
      });
      const data = await res.json();
      if (typeof data.mapsDirExists === "boolean") {
        serverMapsDirExists = data.mapsDirExists;
        syncMapsSettingsExtras();
      }
      toast(data.ok ? (data.message || t("toast_settings_saved")) : (data.error || t("toast_settings_save_fail")));
      if (data.ok && data.mapsDirExists === false) toast(t("maps_local_missing"));
      return;
    } catch {}
  }
  toast(t("toast_settings_saved"));
});

async function resetScenarioCompletely(sc, openIntroAfter = false) {
  if (!sc) return;
  if (location.protocol !== "file:") {
    try {
      await fetch("/api/reset-campaign", {
        method: "POST",
        headers: getApiJsonHeaders(),
        body: JSON.stringify({ scenarioId: sc.id })
      });
    } catch {}
  }
  // Files this browser wrote into the connected Maps folder for this scenario (T019).
  // The reset goes on even if they could not be deleted; the player is told why.
  let bridgeCleanup = { status: "none", removed: 0, left: 0 };
  try { bridgeCleanup = await deleteScenarioBridgeFiles(sc.id); } catch {}
  delete progressMap[sc.id];
  saveProgressMap(progressMap);
  delete raceMap[sc.id];
  saveRaceMap(raceMap);
  delete campaignCfgMap[sc.id];
  saveCampaignCfgMap(campaignCfgMap);
  clearSavedScenarioMapState(sc.id);
  for (const key of Array.from(aiPreviewCache.keys())) {
    if (key.startsWith(`${sc.id}|`)) aiPreviewCache.delete(key);
  }
  serverScenarioStateCache.delete(sc.id);
  delete sc._triggeredEvents;
  resetScenarioMapData(sc);
  liveCampaignPhase = "ready_to_play";
  liveActiveHero = null;
  if (openIntroAfter) {
    toast(t("toast_reset_done"));
    openScenarioIntro(sc);
  } else {
    renderScenarioSelect();
    toast(t("toast_scenario_reset", { name: sc.name }));
  }
  if (bridgeCleanup.status === "done") {
    toast(bridgeCleanup.folderRemoved
      ? t("toast_reset_bridge_removed_folder", { n: bridgeCleanup.removed, folder: bridgeCleanup.folderRemoved })
      : t("toast_reset_bridge_removed", { n: bridgeCleanup.removed }));
  } else if (bridgeCleanup.status !== "none") {
    // A lasting message (not a toast) so the player knows files may be left in the Maps folder.
    const key = {
      needs_reauth: "reset_bridge_needs_reauth",
      partial: "reset_bridge_partial",
      other_folder: "reset_bridge_other_folder",
      not_connected: "reset_bridge_not_connected"
    }[bridgeCleanup.status];
    if (key) showInfo(t("reset_bridge_title"), t(key, { n: bridgeCleanup.left }));
  }
}

document.getElementById("btnSelectBack").addEventListener("click", () => showScreen("menu"));
document.getElementById("btnSelectPlay").addEventListener("click", onSelectPlay);
const btnSelectResetEl = document.getElementById("btnSelectReset");
if (btnSelectResetEl) {
  btnSelectResetEl.addEventListener("click", () => {
    const sc = getScenario();
    if (!progressMap[sc.id] && !isScenarioCompleted(sc)) return;
    const textEl = document.getElementById("resetScenarioText");
    if (textEl) textEl.textContent = t("reset_scenario_text", { name: sc.name });
    document.getElementById("modalResetScenario").hidden = false;
  });
}
const btnResetScenarioNoEl = document.getElementById("btnResetScenarioNo");
if (btnResetScenarioNoEl) {
  btnResetScenarioNoEl.addEventListener("click", () => {
    document.getElementById("modalResetScenario").hidden = true;
  });
}
const btnResetScenarioYesEl = document.getElementById("btnResetScenarioYes");
if (btnResetScenarioYesEl) {
  btnResetScenarioYesEl.addEventListener("click", async () => {
    document.getElementById("modalResetScenario").hidden = true;
    await resetScenarioCompletely(getScenario(), false);
  });
}
document.getElementById("btnUserDownload").addEventListener("click", () => {
  showInfo(t("info_download_title"), t("info_download_text"));
});
document.getElementById("btnRefreshScenarios").addEventListener("click", async () => {
  await syncServerScenariosSummary(true);
  renderScenarioSelect();
  toast(t("toast_refreshed"));
});

document.getElementById("btnContinueYes").addEventListener("click", () => {
  document.getElementById("modalContinue").hidden = true;
  enterWarRoom();
});
document.getElementById("btnContinueNo").addEventListener("click", () => {
  document.getElementById("modalContinue").hidden = true;
});
document.getElementById("btnContinueRestart").addEventListener("click", () => {
  document.getElementById("modalContinue").hidden = true;
  if (!canStartNewScenario(getScenario())) {
    toast(t("scenario_in_dev_tip"));
    return;
  }
  document.getElementById("modalOverwriteConfirm").hidden = false;
});
document.getElementById("btnOverwriteNo").addEventListener("click", () => {
  document.getElementById("modalOverwriteConfirm").hidden = true;
});
document.getElementById("btnOverwriteYes").addEventListener("click", async () => {
  document.getElementById("modalOverwriteConfirm").hidden = true;
  // Never wipe a save of a scenario that could not be started again afterwards.
  if (!canStartNewScenario(getScenario())) {
    toast(t("scenario_in_dev_tip"));
    return;
  }
  await resetScenarioCompletely(getScenario(), true);
});

document.getElementById("chkScenarioVoice").addEventListener("change", async e => {
  const sc = getScenario();
  const cfg = getScenarioCfg(sc);
  cfg.enableVoice = !!e.target.checked;
  campaignCfgMap[sc.id] = cfg;
  saveCampaignCfgMap(campaignCfgMap);
  if (location.protocol !== "file:") {
    try {
      const res = await fetch("/api/scenario-settings", {
        method: "POST",
        headers: getApiJsonHeaders(),
        body: JSON.stringify({ enableVoice: cfg.enableVoice })
      });
      const data = await res.json();
      if (res.ok && data.ok) toast(data.message);
    } catch {}
  }
});

document.getElementById("missionCountSelect").addEventListener("change", e => {
  updateMissionCountHint(e.target.value);
});

document.querySelectorAll("#racePicker .race-card").forEach(btn => {
  btn.addEventListener("click", () => {
    selectedIntroRace = btn.dataset.race;
    document.querySelectorAll("#racePicker .race-card").forEach(b => {
      b.classList.toggle("active", b === btn);
    });
    if (activeScreen === "intro") {
      setBackdrop(getRaceBgKey(selectedIntroRace), "dim-surface");
    }
  });
});

const btnIntroBackEl = document.getElementById("btnIntroBack");
if (btnIntroBackEl) {
  btnIntroBackEl.addEventListener("click", () => {
    renderScenarioSelect();
    showScreen("select");
  });
}

document.getElementById("btnIntroStart").addEventListener("click", async () => {
  const sc = getScenario();
  const btn = document.getElementById("btnIntroStart");
  const sel = document.getElementById("missionCountSelect");
  const isFixed = sc.kind === "fixed";
  if (!canStartNewScenario(sc)) {
    toast(t("scenario_in_dev_tip"));
    return;
  }

  if (isFixed) {
    const missions = sc.missions || [];
    campaignCfgMap[activeScenarioId] = { limit: String(missions.length || 1), completed: 0 };
    saveCampaignCfgMap(campaignCfgMap);
    progressMap[activeScenarioId] = true;
    saveProgressMap(progressMap);
    if (missions[0]?.file) {
      document.getElementById("missionBannerText").textContent =
        t("mission_banner_created", {
          folder: getScenarioDeployFolder(sc),
          file: missions[0].file
        });
    }
    enterWarRoom();
    return;
  }

  // Check the Maps folder before saving anything, so cancelling leaves no half-started campaign.
  if (!(await ensureMissionFolderReady(btn))) return;
  const limitVal = sel ? sel.value : "10";
  const chkVoice = document.getElementById("chkIntroVoice");
  const enableVoice = !!(chkVoice && chkVoice.checked);

  raceMap[activeScenarioId] = selectedIntroRace;
  saveRaceMap(raceMap);
  campaignCfgMap[activeScenarioId] = { limit: limitVal, completed: 0, enableVoice };
  saveCampaignCfgMap(campaignCfgMap);
  progressMap[activeScenarioId] = true;
  saveProgressMap(progressMap);
  // Pick a random border city adjacent to the chosen race's territory for Mission 1!
  resetScenarioMapData(sc, selectedIntroRace);
  if (!sc.initialLayoutsByRace || !sc.initialLayoutsByRace[selectedIntroRace]?.flashpointId) {
    pickRandomBorderCity(sc);
  }
  saveScenarioMapState(sc);

  if (location.protocol !== "file:") {
    btn.disabled = true;
    showBusyOverlay("미션 생성중...", "초기 전황을 분석하고 첫 스타크래프트 미션(.scx)을 생성하고 있습니다.");
    toast(t("toast_generating", { race: getRaceLabel(selectedIntroRace) }));
    try {
      const mapImageBase64 = shouldSendMapSnapshot() ? captureMapSnapshotPng(sc) : null;
      const res = await fetch("/api/start-campaign", {
        method: "POST",
        headers: getApiJsonHeaders(),
        body: JSON.stringify({
          scenarioId: activeScenarioId,
          race: selectedIntroRace,
          missionLimit: limitVal,
          enableVoice,
          mapImageBase64
        })
      });
      const data = await res.json();
      if (data && data.perf) console.info("[StarCraft Infinity PERF] start-campaign", data.perf);
      if (res.ok && data.ok) {
        if (data.worldState) applyServerScenarioState(sc, data);
        liveCampaignPhase = "ready_to_play";
        if (data.state?.activeHero) liveActiveHero = data.state.activeHero;
        rememberDeployFolder(sc.id, data.deployFolder);
        updateHowToPlayTooltip(getScenarioDeployFolder(sc), data.fileName);
        document.getElementById("missionBannerText").textContent = t("mission_banner_created");
        toast(data.message || t("toast_next_done"));
        await tryAutoDeployMissionToLocalFolder(data, sc.id);
      } else {
        showInfo(
          t("info_title"),
          `${data.error || t("toast_server_fail")}\n(HTTP ${res.status})`
        );
        return;
      }
    } catch (err) {
      console.error("[btnIntroStart] error:", err);
      showInfo(t("info_title"), `${t("toast_server_fail")}${err?.message ? `\n(${err.message})` : ""}`);
      return;
    } finally {
      hideBusyOverlay();
      btn.disabled = false;
    }
  }
  enterWarRoom();
});

document.getElementById("btnWrBack").addEventListener("click", () => {
  renderScenarioSelect();
  showScreen("select");
});

document.getElementById("btnWrMainMenu").addEventListener("click", () => {
  showScreen("menu");
});

document.querySelectorAll(".nav-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    activeWrTab = btn.dataset.wrTab;
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.toggle("active", b === btn));
    document.querySelectorAll(".wr-view").forEach(v => v.classList.toggle("active", v.id === `wr-view-${activeWrTab}`));
    if (activeScreen === "warroom") {
      setBackdrop(getRaceBgKey(getScenarioRace(getScenario())), "dim-warroom");
    }
  });
});

// Mid-Campaign Switch Race Controls
const btnWrSwitchRaceEl = document.getElementById("btnWrSwitchRace");
if (btnWrSwitchRaceEl) btnWrSwitchRaceEl.addEventListener("click", openSwitchRaceView);

document.querySelectorAll("#switchRacePicker .race-card").forEach(btn => {
  btn.addEventListener("click", () => {
    if (btn.disabled || btn.classList.contains("is-current")) return;
    pendingSwitchRace = btn.dataset.race;
    document.querySelectorAll("#switchRacePicker .race-card").forEach(b => {
      b.classList.toggle("active", b === btn);
    });
    setBackdrop(getRaceBgKey(pendingSwitchRace), "dim-surface");
  });
});

const switchMissionSelEl = document.getElementById("switchMissionCountSelect");
if (switchMissionSelEl) {
  switchMissionSelEl.addEventListener("change", e => updateSwitchMissionCountHint(e.target.value));
}

const btnSwitchCancelEl = document.getElementById("btnSwitchRaceCancel");
if (btnSwitchCancelEl) btnSwitchCancelEl.addEventListener("click", closeSwitchRaceView);

const btnSwitchApplyEl = document.getElementById("btnSwitchRaceApply");
if (btnSwitchApplyEl) {
  btnSwitchApplyEl.addEventListener("click", () => {
    const sc = getScenario();
    const curRace = getScenarioRace(sc);
    if (pendingSwitchRace === curRace) return;
    const chosenFac = getScenarioFactionForRace(sc, pendingSwitchRace);
    const textEl = document.getElementById("switchRaceConfirmText");
    if (textEl) {
      textEl.textContent = t("switch_confirm_change", { faction: chosenFac.name, race: getRaceLabel(pendingSwitchRace) });
    }
    document.getElementById("modalSwitchRaceConfirm").hidden = false;
  });
}

const btnSwitchNoEl = document.getElementById("btnSwitchConfirmNo");
if (btnSwitchNoEl) {
  btnSwitchNoEl.addEventListener("click", () => {
    document.getElementById("modalSwitchRaceConfirm").hidden = true;
  });
}

const btnSwitchYesEl = document.getElementById("btnSwitchConfirmYes");
if (btnSwitchYesEl) {
  btnSwitchYesEl.addEventListener("click", () => {
    document.getElementById("modalSwitchRaceConfirm").hidden = true;
    applySwitchRaceConfirmed();
  });
}

document.getElementById("inputUploadReplay")?.addEventListener("change", onUploadReplayFileSelected);
document.getElementById("btnConnectMapsFolder")?.addEventListener("click", async () => {
  if (!window.LocalFolderBridge) return;
  const st = window.LocalFolderBridge.getStatus();
  const res = st.needsReauth ? await window.LocalFolderBridge.reauthorize() : await window.LocalFolderBridge.connect();
  if (res && res.ok) {
    toast(`Maps 폴더 [${res.folderName}] 연결 완료! 이제 .scx 자동 저장 및 리플레이 자동 읽기가 작동합니다.`);
    // If a mission is already ready to play, immediately deploy it to the newly connected folder!
    const curMission = getServerScenarioBundle(activeScenarioId)?.worldState?.currentMission;
    if (liveCampaignPhase === "ready_to_play" && curMission && curMission.downloadUrl && curMission.fileName) {
      await tryAutoDeployMissionToLocalFolder({
        downloadUrl: curMission.downloadUrl,
        deployFolder: getScenarioDeployFolder(activeScenarioId),
        fileName: curMission.fileName
      }, activeScenarioId);
    }
  } else if (res && !res.cancelled && res.error) {
    toast(res.error);
  }
});
document.getElementById("btnMapsGateConnect")?.addEventListener("click", () => closeMapsGate("connect"));
document.getElementById("btnMapsGateContinue")?.addEventListener("click", () => closeMapsGate("continue"));
document.getElementById("btnMapsGateSettings")?.addEventListener("click", () => closeMapsGate("settings"));
document.getElementById("btnMapsGateManual")?.addEventListener("click", () => closeMapsGate("manual"));
document.getElementById("btnMapsGateCancel")?.addEventListener("click", () => closeMapsGate("cancel"));
document.getElementById("btnMapsManualReset")?.addEventListener("click", () => {
  setManualMapsMode(false);
  toast(t("maps_manual_reset_done"));
});
document.getElementById("btnDisconnectMapsFolder")?.addEventListener("click", async () => {
  if (!window.LocalFolderBridge) return;
  await window.LocalFolderBridge.disconnect();
  toast("Maps 폴더 연결이 해제되었습니다.");
});

// Drag-and-drop .rep upload fallback directly onto the Mission CTA Panel
const missionCtaPanel = document.getElementById("missionCtaPanel");
if (missionCtaPanel) {
  missionCtaPanel.addEventListener("dragover", e => {
    if (liveCampaignPhase !== "ready_to_play") return;
    e.preventDefault();
    missionCtaPanel.classList.add("drag-over");
  });
  missionCtaPanel.addEventListener("dragleave", () => {
    missionCtaPanel.classList.remove("drag-over");
  });
  missionCtaPanel.addEventListener("drop", async e => {
    e.preventDefault();
    missionCtaPanel.classList.remove("drag-over");
    if (liveCampaignPhase !== "ready_to_play") return;
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) await handleReplayFileObject(file);
  });
}

if (window.LocalFolderBridge) {
  window.LocalFolderBridge.onChange(syncFolderBridgeUi);
  window.LocalFolderBridge.init();
}

// ============================================================
// Auth & Account Profile UI (Section 5: Google OAuth / Local Test Account)
// ============================================================
function syncOnlineModeUi(isOnline) {
  const online = !!isOnline;
  const exitSlot = document.getElementById("menuSlotExit");
  if (exitSlot) exitSlot.hidden = online;
  const fieldInstall = document.getElementById("fieldInstallDir");
  if (fieldInstall) fieldInstall.hidden = online;
  const fieldReplays = document.getElementById("fieldReplaysDir");
  if (fieldReplays) fieldReplays.hidden = online;
  const cfgMapsInput = document.getElementById("cfgMapsDir");
  if (cfgMapsInput) cfgMapsInput.hidden = online;
  syncMapsSettingsExtras();
}

// Renders a profile photo (e.g. Google avatar) or the name's initial into an avatar element.
// Built with DOM APIs (no innerHTML); falls back to the initial if the image fails to load.
function setAvatarContent(el, avatarUrl, name) {
  const initial = String(name || "").trim().charAt(0).toUpperCase() || "C";
  el.textContent = "";
  if (!avatarUrl) {
    el.textContent = initial;
    return;
  }
  const img = document.createElement("img");
  img.alt = "";
  img.referrerPolicy = "no-referrer"; // Google profile photos may reject requests carrying a foreign Referer
  img.addEventListener("error", () => { el.textContent = initial; }, { once: true });
  img.src = avatarUrl;
  el.appendChild(img);
}

// Signed-in: profile photo (or initial). Guest: generic person silhouette.
function renderPlayerAvatar(el, user) {
  if (!el) return;
  if (user && user.authenticated) {
    setAvatarContent(el, user.avatarUrl, user.displayName || user.email || "Commander");
    return;
  }
  el.textContent = "";
  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(svgNs, "use");
  use.setAttribute("href", "#guestSilhouette");
  svg.appendChild(use);
  el.appendChild(svg);
}

function renderProfileModal(state) {
  const user = state?.user || null;
  const authed = !!user?.authenticated;
  const name = authed ? (user.displayName || user.email || "Commander") : "Guest";
  renderPlayerAvatar(document.getElementById("profileAvatarLg"), authed ? user : null);
  document.getElementById("profileName").textContent = name;
  document.getElementById("profileEmail").textContent = authed ? (user.email || "") : "";
  document.getElementById("profileGuestBox").hidden = authed;
  document.getElementById("btnProfileLogout").hidden = !authed;
  document.getElementById("profileAvatarLg").classList.toggle("signed-in", authed);
}

function openProfileModal() {
  if (!window.AuthClient || location.protocol === "file:") return;
  renderProfileModal(window.AuthClient.getState());
  document.getElementById("modalProfile").hidden = false;
}

function syncAuthUi(state) {
  syncOnlineModeUi(state?.onlineMode);
  const user = state?.user || null;
  const authed = !!user?.authenticated;
  const name = authed ? (user.displayName || user.email || "Commander") : "";

  // Top-right avatar: always shows whether you are signed in or playing as Guest.
  const btnTopProfile = document.getElementById("btnTopProfile");
  if (btnTopProfile) {
    renderPlayerAvatar(document.getElementById("topProfileAvatar"), authed ? user : null);
    btnTopProfile.classList.toggle("signed-in", authed);
    btnTopProfile.title = authed ? (user.email ? `${name} (${user.email})` : name) : "Guest";
    btnTopProfile.setAttribute("aria-label", `${t("profile_title")}: ${authed ? name : "Guest"}`);
  }
  if (!document.getElementById("modalProfile").hidden) renderProfileModal(state);

  // Auth is unavailable when the page is opened as a plain file (no server).
  const authAvailable = location.protocol !== "file:";

  // Splash: "로그인해서 시작하기" for guests; a signed-in note once logged in.
  const splashLoginRow = document.getElementById("splashLoginRow");
  const splashSignedIn = document.getElementById("splashSignedIn");
  if (splashLoginRow) splashLoginRow.hidden = !authAvailable || authed;
  if (splashSignedIn) {
    splashSignedIn.hidden = !authed;
    splashSignedIn.textContent = authed ? t("splash_signed_in", { name }) : "";
  }

  // Settings > 계정: Guest + Google button, or a compact profile with sign-out.
  const accField = document.getElementById("settingsAccountField");
  const accGuest = document.getElementById("settingsAccountGuest");
  const accUser = document.getElementById("settingsAccountUser");
  if (accField) accField.hidden = !authAvailable;
  if (accGuest) accGuest.hidden = authed;
  if (accUser) accUser.hidden = !authed;
  if (authed) {
    const sAvatar = document.getElementById("settingsAccAvatar");
    const sName = document.getElementById("settingsAccName");
    const sEmail = document.getElementById("settingsAccEmail");
    if (sAvatar) setAvatarContent(sAvatar, user.avatarUrl, name);
    if (sName) sName.textContent = name;
    if (sEmail) sEmail.textContent = user.email || "";
  }
}

const ENTER_MENU_AFTER_LOGIN_KEY = "sc_infinity_enter_menu_after_login";
let enterMenuAfterDevLogin = false;

// Google OAuth when Supabase is configured; otherwise the local test-account modal.
function startLogin({ enterMenuAfter = false } = {}) {
  if (!window.AuthClient || location.protocol === "file:") return;
  const state = window.AuthClient.getState();
  if (state.supabaseEnabled) {
    try {
      if (enterMenuAfter) sessionStorage.setItem(ENTER_MENU_AFTER_LOGIN_KEY, "1");
      else sessionStorage.removeItem(ENTER_MENU_AFTER_LOGIN_KEY);
    } catch {}
    const res = window.AuthClient.loginWithGoogle();
    if (res && !res.ok && res.error) toast(res.error);
    return;
  }
  enterMenuAfterDevLogin = enterMenuAfter;
  openLoginModal();
}

async function signOut() {
  await window.AuthClient.logout();
  await refreshAfterAuthChange();
  toast(currentLang === "en" ? "Signed out." : "로그아웃되었습니다.");
}

function openLoginModal() {
  const state = window.AuthClient.getState();
  const googleSec = document.getElementById("loginGoogleSection");
  const devSec = document.getElementById("loginDevSection");
  if (googleSec) googleSec.hidden = !state.supabaseEnabled;
  if (devSec) devSec.hidden = !state.devAuthEnabled;
  document.getElementById("modalLogin").hidden = false;
  const nickInput = document.getElementById("inputDevLoginName");
  if (nickInput && !devSec?.hidden) setTimeout(() => nickInput.focus(), 40);
}

async function refreshAfterAuthChange() {
  serverScenarioStateCache.clear();
  progressMap = {};
  raceMap = {};
  campaignCfgMap = {};
  saveProgressMap(progressMap);
  saveRaceMap(raceMap);
  saveCampaignCfgMap(campaignCfgMap);
  await syncServerScenariosSummary(true);
  if (activeScreen === "select") renderScenarioSelect();
}

const btnLoginCancelEl = document.getElementById("btnLoginCancel");
if (btnLoginCancelEl) btnLoginCancelEl.addEventListener("click", () => {
  document.getElementById("modalLogin").hidden = true;
});

const btnLoginGoogleEl = document.getElementById("btnLoginGoogle");
if (btnLoginGoogleEl) btnLoginGoogleEl.addEventListener("click", () => startLogin({ enterMenuAfter: enterMenuAfterDevLogin }));

document.getElementById("btnSettingsLogin")?.addEventListener("click", () => startLogin());
document.getElementById("btnTopProfile")?.addEventListener("click", openProfileModal);
document.getElementById("btnProfileClose")?.addEventListener("click", () => {
  document.getElementById("modalProfile").hidden = true;
});
document.getElementById("btnProfileLogin")?.addEventListener("click", () => startLogin());
document.getElementById("btnProfileLogout")?.addEventListener("click", () => signOut());
document.getElementById("btnSettingsLogout")?.addEventListener("click", () => signOut());

const btnLoginDevEl = document.getElementById("btnLoginDev");
if (btnLoginDevEl) btnLoginDevEl.addEventListener("click", async () => {
  const input = document.getElementById("inputDevLoginName");
  const displayName = (input?.value || "").trim() || "Commander";
  btnLoginDevEl.disabled = true;
  try {
    await window.AuthClient.loginDev(displayName);
    document.getElementById("modalLogin").hidden = true;
    await refreshAfterAuthChange();
    toast(currentLang === "en" ? `Signed in as ${displayName}.` : `${displayName} 사령관으로 로그인되었습니다.`);
    if (enterMenuAfterDevLogin && activeScreen === "splash") showScreen("menu");
    enterMenuAfterDevLogin = false;
  } catch (err) {
    toast(err.message || "Login failed");
  } finally {
    btnLoginDevEl.disabled = false;
  }
});

if (window.AuthClient) {
  window.AuthClient.onChange(syncAuthUi);
  window.AuthClient.init().then(() => {
    let enterMenu = false;
    try {
      enterMenu = sessionStorage.getItem(ENTER_MENU_AFTER_LOGIN_KEY) === "1";
      sessionStorage.removeItem(ENTER_MENU_AFTER_LOGIN_KEY);
    } catch {}
    if (window.AuthClient.getState()?.user?.authenticated) {
      // Returning from "로그인해서 시작하기" via Google OAuth: go straight to the main menu.
      if (enterMenu && activeScreen === "splash") showScreen("menu");
      refreshAfterAuthChange();
    }
  });
}
document.getElementById("btnUpdateBattlefield").addEventListener("click", () => onUpdateBattlefield());
document.getElementById("btnDebugWin").addEventListener("click", onDebugWin);
document.getElementById("btnNextMission").addEventListener("click", onNextMission);
document.getElementById("btnInfoClose").addEventListener("click", () => {
  document.getElementById("modalInfo").hidden = true;
});

// Keyboard shortcuts matching StarCraft menu!
document.addEventListener("keydown", e => {
  const k = e.key.toLowerCase();
  if (k === "escape" && !document.getElementById("modalMapsGate").hidden) {
    document.getElementById("btnMapsGateCancel").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalResetScenario").hidden) {
    document.getElementById("btnResetScenarioNo").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalOverwriteConfirm").hidden) {
    document.getElementById("btnOverwriteNo").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalContinue").hidden) {
    document.getElementById("btnContinueNo").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalSwitchRaceConfirm").hidden) {
    document.getElementById("btnSwitchConfirmNo").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalDonation").hidden) {
    document.getElementById("btnDonationClose").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalInfo").hidden) {
    document.getElementById("btnInfoClose").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalExitConfirm").hidden) {
    document.getElementById("btnExitNo").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalProfile").hidden) {
    document.getElementById("btnProfileClose").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalLogin").hidden) {
    document.getElementById("btnLoginCancel").click();
    return;
  }
  if (k === "escape" && !document.getElementById("modalSettings").hidden) {
    document.getElementById("btnSettingsCancel").click();
    return;
  }
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  if (activeScreen === "splash" && (k === "enter" || k === " ") && e.target.tagName !== "BUTTON") {
    showScreen("menu");
  } else if (activeScreen === "menu") {
    if (k === "s") { renderScenarioSelect(); showScreen("select"); }
    else if (k === "i") openAboutScreen(0);
    else if (k === "o") openSettingsModal();
    else if (k === "c") document.getElementById("btnMenuCommunity").click();
    else if (k === "d") document.getElementById("btnMenuDonation").click();
    else if (k === "x") {
      const exitSlot = document.getElementById("menuSlotExit");
      if (!exitSlot || !exitSlot.hidden) document.getElementById("btnMenuExit").click();
    }
  } else if (activeScreen === "about") {
    if (k === "escape") showScreen("menu");
    else if (k === "arrowleft" && aboutPageIndex > 0) { aboutPageIndex--; renderAboutPage(); }
    else if (k === "arrowright" || k === "enter") document.getElementById("btnAboutNext").click();
  } else if (activeScreen === "select") {
    if (k === "escape") showScreen("menu");
    else if (k === "enter" && document.getElementById("modalContinue").hidden) onSelectPlay();
  } else if (activeScreen === "intro") {
    if (k === "escape") { renderScenarioSelect(); showScreen("select"); }
  } else if (activeScreen === "warroom" && activeWrTab === "switch-race") {
    if (k === "escape") closeSwitchRaceView();
  }
});

restoreSavedScenarioMapStates();
applyLanguage(currentLang);
updateSoundToggleUi();
startSplashAura();
syncState();
