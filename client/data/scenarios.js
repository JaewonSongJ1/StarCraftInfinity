// StarCraft Infinity — 3-Scenario Data (v0.1 Architecture)
// Scenario kinds:
//   - "generative" (생성형): dynamically generates each next .scx mission from player race, replays & choices
//   - "fixed"      (고정형): steps through an author's pre-made missions list and updates progress only
// - taros_iv: Live custom planet scenario
// - three_kingdoms: Real China province GeoJSON (adcode territory map) + 15 iconic cities (lon/lat)
// - earth_invasion: Real World country GeoJSON (ISO-3 territory map) + 12 global cities (lon/lat)

window.SCENARIOS = [
  {
    id: "taros_iv",
    kind: "generative",
    author: "Jaewon Song (jaewon.song.j1@gmail.com) · Co-developed with Gemini",
    name: "타로스-IV 전선",
    subtitle: "오리지널 변경 행성 · LIVE",
    badge: "LIVE · EP01 M01",
    status: "active",
    arc: "제1장: 균열의 상륙",
    missionCountOptions: [10, 20, "infinite"],
    description: "황혼빛 대기와 불안정한 베스핀-케이다린 광맥으로 뒤덮인 변경 행성. 칼락스 군체(저그), 헬리온 개척단(테란), 오린 수호회(프로토스)가 격돌 중이다.",
    playerFactionId: "kalax_brood",
    factions: [
      { id: "kalax_brood", name: "칼락스 군체", race: "Zerg", color: "#a855f7", power: 30, status: "상륙 완료", leader: "여왕 비라쉬 / 추적자 크라크" },
      { id: "helion_syndicate", name: "헬리온 개척단", race: "Terran", color: "#ef4444", power: 50, status: "북서부 장악", leader: "사령관 마르쿠스 반" },
      { id: "orin_conclave", name: "오린 수호회", race: "Protoss", color: "#3b82f6", power: 50, status: "북동부 장악", leader: "집행관 세라엘" }
    ],
    territoryMap: {
      // Zerg Kalax Brood (SW/W)
      "kalax_core": "kalax_brood", "spore_marsh": "kalax_brood", "obsidian_ridge": "kalax_brood",
      "crimson_hollow": "kalax_brood", "acid_delta": "kalax_brood", "venom_coast": "kalax_brood",
      "brood_basin": "kalax_brood", "west_isle": "kalax_brood", "south_vanguard": "kalax_brood",
      // Terran Helion Syndicate (NW/N)
      "north_basin": "helion_syndicate", "iron_plateau": "helion_syndicate", "orbital_ring": "helion_syndicate",
      "mining_sector_a": "helion_syndicate", "cinder_pass": "helion_syndicate", "helix_spire": "helion_syndicate",
      "rust_mesa": "helion_syndicate", "nw_atoll": "helion_syndicate", "north_bastion": "helion_syndicate",
      // Protoss Orin Conclave (E/SE)
      "equator_jungle": "orin_conclave", "khaydarin_vein": "orin_conclave", "ash_wasteland": "orin_conclave",
      "twilight_gate": "orin_conclave", "crystal_basin": "orin_conclave", "eastern_crag": "orin_conclave",
      "sunken_archive": "orin_conclave", "oracle_isle": "orin_conclave", "prism_bay": "orin_conclave",
      "silent_plateau": "orin_conclave"
    },
    heroes: [
      { id: "virash", name: "여왕 비라쉬", title: "전술 지휘관 (Queen)", race: "Zerg", status: "Alive", level: 1, xp: 0, nextXp: 100, hp: 120, armor: 0, damage: 0, avatar: "Q" },
      { id: "krakk", name: "추적자 크라크", title: "선봉 돌격대장 (Hunter Killer)", race: "Zerg", status: "Alive", level: 1, xp: 0, nextXp: 120, hp: 160, armor: 1, damage: 20, avatar: "H" }
    ],
    bonuses: [
      "승리 시에만 다음 미션 진행 (패배 시 재도전)",
      "일반/야전 영웅 전사 시 미션 계속 진행",
      "전선 교전(리플레이 검증) + 생존 시 UNIx 스탯 강화"
    ],
    routes: [
      ["kalax_core", "obsidian_ridge"], ["kalax_core", "crimson_hollow"],
      ["obsidian_ridge", "north_basin"], ["obsidian_ridge", "khaydarin_vein"],
      ["north_basin", "mining_sector_a"], ["mining_sector_a", "orbital_ring"],
      ["orbital_ring", "helix_spire"], ["mining_sector_a", "equator_jungle"],
      ["khaydarin_vein", "equator_jungle"], ["equator_jungle", "twilight_gate"],
      ["twilight_gate", "ash_wasteland"], ["helix_spire", "ash_wasteland"],
      ["crimson_hollow", "sunken_archive"], ["sunken_archive", "crystal_basin"],
      ["crystal_basin", "south_vanguard"], ["south_vanguard", "twilight_gate"]
    ],
    nodes: [
      { id: "kalax_core", name: "남서 군체 핵심부", lon: 22.5, lat: 18.8, owner: "kalax_brood", tileset: "Twilight", mission: "본거지", strength: "초기 교두보", brief: "칼락스 군체의 핵심 산란지입니다. 이곳을 장악하면 행성 남서부의 저그 병력 공급선을 완전히 끊을 수 있습니다." },
      { id: "obsidian_ridge", name: "흑요석 능선", lon: 28.1, lat: 25.7, owner: "kalax_brood", tileset: "Twilight", mission: "전진 둥지", strength: "보통", brief: "테란과 저그 전선이 맞닿은 전략적 능선입니다. 적의 전진 둥지를 먼저 무너뜨려 남부 진격로를 열어야 합니다." },
      { id: "crimson_hollow", name: "붉은 분화구", lon: 34.9, lat: 14.5, owner: "kalax_brood", tileset: "Ashworld", mission: "채취 거점", strength: "보통", brief: "화산 지대 깊숙이 자리한 자원 채취 거점입니다. 저그의 증원 속도를 늦추기 위해 보급로를 차단해야 합니다." },
      { id: "north_basin", name: "북부 황혼 분지", lon: 24.9, lat: 45.8, owner: "helion_syndicate", flashpoint: true, tileset: "Twilight", mission: "EP01 M01 · 다음 격전지", strength: "중간 (테란/프로토스)", file: "EP01_M01_TwilightLanding.scx", brief: "타로스-IV 북부의 첫 상륙 교두보입니다. 전초기지를 세우고 인근 적 선발대를 밀어내야 합니다." },
      { id: "mining_sector_a", name: "제1 채굴 구역", lon: 33.5, lat: 36.2, owner: "helion_syndicate", tileset: "Badlands", mission: "자원 요충", strength: "높음", brief: "베스핀과 미네랄이 풍부한 핵심 산업 구역입니다. 향후 대규모 병력을 유지하려면 반드시 확보해야 하는 요충지입니다." },
      { id: "orbital_ring", name: "폴 스타 궤도 항만", lon: 48.8, lat: 45.7, owner: "helion_syndicate", tileset: "Space Platform", mission: "미개척", strength: "높음", brief: "행성 궤도 보급선과 연결되는 우주 항만입니다. 이곳의 제어권을 잡으면 북부 전역의 기동력이 크게 올라갑니다." },
      { id: "helix_spire", name: "헬릭스 첨탑", lon: 59.0, lat: 44.6, owner: "helion_syndicate", tileset: "Space Platform", mission: "북동 관문", strength: "높음", brief: "북동부로 이어지는 통신 중계 첨탑입니다. 고립된 선발대가 적의 포위망을 뚫고 안전하게 철수하거나 거점을 사수해야 합니다." },
      { id: "khaydarin_vein", name: "케이다린 광맥", lon: 44.8, lat: 26.8, owner: "orin_conclave", tileset: "Twilight", mission: "광맥 분쟁지", strength: "높음", brief: "강력한 에너지가 흐르는 케이다린 수정 광맥입니다. 세 세력 모두 노리는 분쟁지이므로 치열한 교전이 예상됩니다." },
      { id: "equator_jungle", name: "적도 정글 분지", lon: 55.6, lat: 30.4, owner: "orin_conclave", tileset: "Jungle", mission: "미개척", strength: "높음", brief: "짙은 수풀과 좁은 협곡이 얽힌 적도 요충지입니다. 기습과 매복에 대비하며 적 방어선을 돌파해야 합니다." },
      { id: "twilight_gate", name: "황혼 관문", lon: 66.7, lat: 32.0, owner: "orin_conclave", tileset: "Twilight", mission: "요새 후보", strength: "매우 높음", brief: "동부 전선으로 통하는 거대한 관문 요새입니다. 이곳을 뚫으면 오린 수호회의 내륙 방어선이 크게 흔들립니다." },
      { id: "ash_wasteland", name: "잿빛 황무지", lon: 73.7, lat: 39.1, owner: "orin_conclave", tileset: "Badlands", mission: "미개척", strength: "매우 높음", brief: "끝없는 먼지와 폐허가 펼쳐진 외곽 전선입니다. 적의 측면 우회 기지를 파괴해 북동부 후방을 안정시켜야 합니다." },
      { id: "sunken_archive", name: "침잠 기록보관소", lon: 50.5, lat: 9.1, owner: "orin_conclave", tileset: "Installation", mission: "유적 구역", strength: "보통", brief: "고대 신호가 감지되는 지하 연구 유적입니다. 적 수비대를 제압하고 핵심 데이터를 회수해야 합니다." },
      { id: "crystal_basin", name: "수정 분지", lon: 62.4, lat: 23.8, owner: "orin_conclave", tileset: "Ice", mission: "방어선", strength: "높음", brief: "남동부 전선을 지키는 수정 지대 방어선입니다. 겹겹이 배치된 방어선을 돌파해 돌파구를 열어야 합니다." },
      { id: "south_vanguard", name: "남동부 선발대", lon: 72.7, lat: 19.4, owner: "kalax_brood", tileset: "Twilight", mission: "보조 목표", strength: "구조 가능", brief: "남동부에 고립된 전초 거점입니다. 주변 적을 몰아내고 안전하게 거점을 장악해 포위망을 완성해야 합니다." }
    ],
    mapBackdrop: {
      type: "geojson",
      geoKey: "taros",
      bounds: { minLon: 2, maxLon: 96, minLat: 2, maxLat: 58 }
    },
    history: []
  },

  {
    id: "three_kingdoms",
    kind: "generative",
    author: "Jaewon Song (jaewon.song.j1@gmail.com) · Co-developed with Gemini",
    originalWork: "나관중 《삼국지연의》 / 진수 《삼국지》",
    name: "삼국지: 중원쟁패",
    subtitle: "중국 성(省) 지도 기반 · DRAFT",
    badge: "DRAFT · 기획",
    status: "draft",
    arc: "천하삼분지계 (208년 적벽 직전)",
    missionCountOptions: [10, 20, "infinite"],
    description: "실제 중국 행정구역(성) 경계 위에서 위(테란)·촉(프로토스)·오(저그) 세 제국이 15개 주요 도시와 주(州)의 지배권을 두고 격돌한다.",
    playerFactionId: "wei",
    factions: [
      { id: "wei", name: "위(魏) · 북방 기갑군", race: "Terran", color: "#3b82f6", power: 55, status: "중원 장악", leader: "조조" },
      { id: "shu", name: "촉(蜀) · 파촉 성단", race: "Protoss", color: "#22c55e", power: 30, status: "익주·형주 거점", leader: "유비 / 제갈량" },
      { id: "wu", name: "오(吳) · 강동 군체", race: "Zerg", color: "#ef4444", power: 40, status: "양주·강남 방어선", leader: "손권 / 주유" }
    ],
    // Real China province adcode -> controlling faction
    territoryMap: {
      // Wei (북방·중원)
      "110000": "wei", "120000": "wei", "130000": "wei", "140000": "wei",
      "150000": "wei", "210000": "wei", "220000": "wei", "230000": "wei",
      "370000": "wei", "410000": "wei", "610000": "wei", "620000": "wei",
      "640000": "wei", "630000": "wei", "340000": "wei",
      // Shu (서촉·파촉)
      "510000": "shu", "500000": "shu", "520000": "shu", "530000": "shu",
      "430000": "shu",
      // Wu (강동·화남)
      "310000": "wu", "320000": "wu", "330000": "wu", "350000": "wu",
      "360000": "wu", "420000": "wu", "440000": "wu", "450000": "wu",
      "460000": "wu"
    },
    heroes: [
      { id: "caocao", name: "조조", title: "위왕 (Battlecruiser)", race: "Terran", status: "Alive", level: 1, xp: 0, nextXp: 100, hp: 500, armor: 3, damage: 25, avatar: "조" },
      { id: "liubei", name: "유비", title: "촉한 군주 (Zealot/Templar)", race: "Protoss", status: "Alive", level: 1, xp: 0, nextXp: 100, hp: 180, armor: 2, damage: 20, avatar: "유" },
      { id: "sunquan", name: "손권", title: "강동 도독 (Zerg Hive)", race: "Zerg", status: "Alive", level: 1, xp: 0, nextXp: 100, hp: 300, armor: 2, damage: 24, avatar: "손" }
    ],
    bonuses: [
      "관도·업 장악 시: 하북 자원 보너스",
      "형주(양양/강릉) 장악 시: 중원·강동 동시 진격로 개방",
      "적벽 승리 시: 공중 함대(배틀/뮤탈/캐리어) 해금"
    ],
    routes: [
      ["beiping", "ye"], ["ye", "guandu"], ["guandu", "xuchang"], ["guandu", "xuzhou"],
      ["changan", "luoyang"], ["luoyang", "xuchang"], ["changan", "hanzhong"],
      ["hanzhong", "chengdu"], ["chengdu", "jiangling"],
      ["xuchang", "xiangyang"], ["xiangyang", "jiangling"], ["xiangyang", "chibi"],
      ["xuchang", "hefei"], ["xuzhou", "hefei"], ["hefei", "jianye"],
      ["chibi", "jianye"], ["jiangling", "changsha"], ["chibi", "changsha"]
    ],
    // Real lon/lat coordinates for 15 iconic Three Kingdoms cities!
    nodes: [
      { id: "beiping", name: "북평", lon: 116.4, lat: 39.9, owner: "wei", tileset: "Badlands", mission: "북방 요충", strength: "보통" },
      { id: "ye", name: "업", lon: 114.4, lat: 36.6, owner: "wei", tileset: "Badlands", mission: "하북 본거지", strength: "높음" },
      { id: "guandu", name: "관도", lon: 114.1, lat: 34.7, owner: "wei", tileset: "Badlands", mission: "회전 후보", strength: "보통" },
      { id: "luoyang", name: "낙양", lon: 112.4, lat: 34.6, owner: "wei", tileset: "Badlands", mission: "구 수도", strength: "높음" },
      { id: "changan", name: "장안", lon: 108.9, lat: 34.3, owner: "wei", tileset: "Badlands", mission: "서부 관문", strength: "높음" },
      { id: "xuchang", name: "허창", lon: 113.8, lat: 34.0, owner: "wei", tileset: "Badlands", mission: "위(魏) 수도", strength: "강함" },
      { id: "xuzhou", name: "서주", lon: 117.2, lat: 34.2, owner: "wei", tileset: "Badlands", mission: "동부 전선", strength: "보통" },
      { id: "hefei", name: "합비", lon: 117.2, lat: 31.8, owner: "wei", tileset: "Jungle", mission: "강동 관문", strength: "높음" },
      { id: "hanzhong", name: "한중", lon: 107.0, lat: 33.1, owner: "shu", tileset: "Jungle", mission: "북벌 전진기지", strength: "보통" },
      { id: "chengdu", name: "성도", lon: 104.1, lat: 30.7, owner: "shu", tileset: "Jungle", mission: "촉(蜀) 수도", strength: "강함" },
      { id: "xiangyang", name: "양양", lon: 112.1, lat: 32.0, owner: "wei", tileset: "Twilight", mission: "형북 요충", strength: "높음" },
      { id: "jiangling", name: "강릉(형주)", lon: 112.2, lat: 30.3, owner: "shu", tileset: "Twilight", mission: "핵심 요충", strength: "치열" },
      { id: "changsha", name: "장사", lon: 113.0, lat: 28.2, owner: "shu", tileset: "Jungle", mission: "형남 거점", strength: "보통" },
      { id: "chibi", name: "적벽", lon: 113.9, lat: 29.7, owner: "wu", flashpoint: true, tileset: "Space Platform", mission: "적벽대전 (예정)", strength: "최우선 결전" },
      { id: "jianye", name: "건업", lon: 118.8, lat: 32.1, owner: "wu", tileset: "Jungle", mission: "오(吳) 수도", strength: "강함" }
    ],
    mapBackdrop: {
      type: "geojson",
      geoKey: "china",
      bounds: { minLon: 95, maxLon: 125, minLat: 20, maxLat: 43 } // Focused on Three Kingdoms heartland!
    },
    history: []
  },

  {
    id: "earth_invasion",
    kind: "generative",
    author: "Jaewon Song (jaewon.song.j1@gmail.com) · Co-developed with Gemini",
    name: "지구 침공 전선",
    subtitle: "실제 세계 지도 기반 · DRAFT",
    badge: "DRAFT · 기획",
    status: "draft",
    arc: "작전명: 블루 마블 수호",
    missionCountOptions: [10, 20, "infinite"],
    description: "25세기 지구 전역에 저그 군체와 프로토스 원정 함대가 동시 강하했다. 실제 세계 지도 위에서 인류 연합(테란)이 주요 거점 도시를 수복하며 반격한다.",
    playerFactionId: "earth_un",
    factions: [
      { id: "earth_un", name: "지구 방위 연합", race: "Terran", color: "#3b82f6", power: 45, status: "대륙 방어선", leader: "연합 사령관" },
      { id: "zerg_swarm", name: "행성 포식 군체", race: "Zerg", color: "#a855f7", power: 45, status: "유라시아·남미 침투", leader: "정신체 카르온" },
      { id: "protoss_exped", name: "황금 집행 함대", race: "Protoss", color: "#f59e0b", power: 35, status: "아프리카·호주 정화", leader: "집행관 아르타" }
    ],
    // ISO-3 country code -> controlling faction
    territoryMap: {
      // Earth UN (Terran): North America, Western Europe, Korea, Japan
      "USA": "earth_un", "CAN": "earth_un", "MEX": "earth_un",
      "GBR": "earth_un", "FRA": "earth_un", "DEU": "earth_un", "ESP": "earth_un", "ITA": "earth_un", "POL": "earth_un", "UKR": "earth_un", "SWE": "earth_un", "NOR": "earth_un", "FIN": "earth_un",
      "KOR": "earth_un", "JPN": "earth_un", "TWN": "earth_un",
      // Zerg Swarm: Russia, China, Southeast Asia, South America
      "RUS": "zerg_swarm", "CHN": "zerg_swarm", "MNG": "zerg_swarm", "KAZ": "zerg_swarm", "PRK": "zerg_swarm",
      "VNM": "zerg_swarm", "THA": "zerg_swarm", "IDN": "zerg_swarm", "MYS": "zerg_swarm", "PHL": "zerg_swarm",
      "BRA": "zerg_swarm", "ARG": "zerg_swarm", "COL": "zerg_swarm", "PER": "zerg_swarm", "CHL": "zerg_swarm", "VEN": "zerg_swarm",
      // Protoss Expedition: India, Middle East, Africa, Australia
      "IND": "protoss_exped", "PAK": "protoss_exped", "IRN": "protoss_exped", "SAU": "protoss_exped", "TUR": "protoss_exped", "IRQ": "protoss_exped",
      "EGY": "protoss_exped", "ZAF": "protoss_exped", "NGA": "protoss_exped", "ETH": "protoss_exped", "DZA": "protoss_exped", "LBY": "protoss_exped", "SDN": "protoss_exped", "COD": "protoss_exped", "AGO": "protoss_exped", "KEN": "protoss_exped", "TZA": "protoss_exped", "MAR": "protoss_exped",
      "AUS": "protoss_exped", "NZL": "protoss_exped"
    },
    heroes: [
      { id: "cmd_earth", name: "연합 사령관", title: "지구 방위 사령부 (Terran)", race: "Terran", status: "Alive", level: 1, xp: 0, nextXp: 100, hp: 220, armor: 2, damage: 22, avatar: "E" },
      { id: "karion", name: "정신체 카르온", title: "행성 포식 군체 (Zerg)", race: "Zerg", status: "Alive", level: 1, xp: 0, nextXp: 100, hp: 320, armor: 3, damage: 28, avatar: "K" },
      { id: "arta", name: "집행관 아르타", title: "황금 집행 함대 (Protoss)", race: "Protoss", status: "Alive", level: 1, xp: 0, nextXp: 100, hp: 300, armor: 3, damage: 30, avatar: "A" }
    ],
    bonuses: [
      "서울·도쿄 방어선 유지 시: 동아시아 보급선 확보",
      "런던·뉴욕 연결 시: 대서양 함대 증원",
      "카이로·뉴델리 돌파 시: 프로토스 관문 차단"
    ],
    routes: [
      ["dc", "la"], ["dc", "london"], ["dc", "saopaulo"],
      ["london", "moscow"], ["london", "cairo"],
      ["moscow", "beijing"], ["cairo", "delhi"],
      ["beijing", "seoul"], ["seoul", "tokyo"],
      ["beijing", "delhi"], ["delhi", "singapore"],
      ["singapore", "sydney"], ["la", "tokyo"]
    ],
    nodes: [
      { id: "la", name: "로스앤젤레스", lon: -118.2, lat: 34.0, owner: "earth_un", tileset: "Badlands", mission: "태평양 사령부", strength: "높음" },
      { id: "dc", name: "워싱턴 D.C.", lon: -77.0, lat: 38.9, owner: "earth_un", tileset: "Space Platform", mission: "연합 수도", strength: "강함" },
      { id: "saopaulo", name: "상파울루", lon: -46.6, lat: -23.5, owner: "zerg_swarm", tileset: "Jungle", mission: "남미 군체 둥지", strength: "높음" },
      { id: "london", name: "런던", lon: -0.1, lat: 51.5, owner: "earth_un", tileset: "Badlands", mission: "유럽 방어 거점", strength: "높음" },
      { id: "moscow", name: "모스크바", lon: 37.6, lat: 55.7, owner: "zerg_swarm", tileset: "Ice", mission: "북방 저그 전선", strength: "매우 높음" },
      { id: "cairo", name: "카이로", lon: 31.2, lat: 30.0, owner: "protoss_exped", tileset: "Desert", mission: "프로토스 관문", strength: "높음" },
      { id: "delhi", name: "뉴델리", lon: 77.2, lat: 28.6, owner: "protoss_exped", tileset: "Ashworld", mission: "남아시아 거점", strength: "높음" },
      { id: "beijing", name: "베이징", lon: 116.4, lat: 39.9, owner: "zerg_swarm", tileset: "Twilight", mission: "동아시아 주둥지", strength: "매우 높음" },
      { id: "seoul", name: "서울", lon: 127.0, lat: 37.5, owner: "earth_un", flashpoint: true, tileset: "Badlands", mission: "1차 방어 결전지 (예정)", strength: "최우선 사수" },
      { id: "tokyo", name: "도쿄", lon: 139.7, lat: 35.7, owner: "earth_un", tileset: "Space Platform", mission: "태평양 최전선", strength: "보통" },
      { id: "singapore", name: "싱가포르", lon: 103.8, lat: 1.3, owner: "zerg_swarm", tileset: "Jungle", mission: "해상 통로", strength: "보통" },
      { id: "sydney", name: "시드니", lon: 151.2, lat: -33.9, owner: "protoss_exped", tileset: "Desert", mission: "남반구 교두보", strength: "높음" }
    ],
    mapBackdrop: {
      type: "geojson",
      geoKey: "world",
      bounds: { minLon: -140, maxLon: 165, minLat: -48, maxLat: 70 }
    },
    history: []
  }
];
