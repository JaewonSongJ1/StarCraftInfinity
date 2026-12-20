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
    missionCountOptions: [5, 10, 15, 20, "infinite"],
    description: "황혼빛 대기와 불안정한 베스핀-케이다린 광맥으로 뒤덮인 변경 행성. 칼락스 군체(저그), 헬리온 개척단(테란), 오린 수호회(프로토스)가 격돌 중이다.",
    playerFactionId: "kalax_brood",
    factions: [
      { id: "kalax_brood", name: "칼락스 군체", race: "Zerg", color: "#a855f7", power: 30, status: "상륙 완료", leader: "여왕 비라쉬 / 추적자 크라크" },
      { id: "helion_syndicate", name: "헬리온 개척단", race: "Terran", color: "#3b82f6", power: 50, status: "북서부 장악", leader: "사령관 마르쿠스 반" },
      { id: "orin_conclave", name: "오린 수호회", race: "Protoss", color: "#f59e0b", power: 50, status: "북동부 장악", leader: "집행관 세라엘" }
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
      ["kalax_core", "kalax_core_b"], ["kalax_core_b", "crimson_hollow"], ["kalax_core_b", "obsidian_ridge"],
      ["kalax_core", "obsidian_ridge"], ["kalax_core", "crimson_hollow"], ["kalax_core", "west_isle"], ["kalax_core", "spore_marsh"],
      ["spore_marsh", "west_isle"], ["spore_marsh", "acid_delta"], ["spore_marsh", "venom_coast"], ["spore_marsh", "obsidian_ridge"],
      ["venom_coast", "acid_delta"], ["venom_coast", "nw_atoll"],
      ["acid_delta", "north_basin"], ["acid_delta", "mining_sector_a"], ["acid_delta", "nw_atoll"],
      ["obsidian_ridge", "north_basin"], ["obsidian_ridge", "mining_sector_a"], ["obsidian_ridge", "brood_basin"], ["obsidian_ridge", "khaydarin_vein"],
      ["crimson_hollow", "brood_basin"], ["crimson_hollow", "sunken_archive"],
      ["brood_basin", "khaydarin_vein"], ["brood_basin", "sunken_archive"],
      ["nw_atoll", "rust_mesa"], ["nw_atoll", "north_basin"],
      ["rust_mesa", "north_basin"], ["rust_mesa", "iron_plateau"],
      ["north_basin", "north_basin_b"], ["north_basin_b", "mining_sector_a"],
      ["north_basin", "iron_plateau"], ["north_basin", "mining_sector_a"],
      ["iron_plateau", "iron_plateau_b"], ["iron_plateau_b", "orbital_ring"],
      ["iron_plateau", "orbital_ring"], ["iron_plateau", "mining_sector_a"],
      ["mining_sector_a", "cinder_pass"], ["mining_sector_a", "orbital_ring"], ["mining_sector_a", "khaydarin_vein"],
      ["orbital_ring", "cinder_pass"], ["orbital_ring", "helix_spire"],
      ["cinder_pass", "helix_spire"], ["cinder_pass", "equator_jungle"], ["cinder_pass", "khaydarin_vein"],
      ["helix_spire", "north_bastion"], ["helix_spire", "ash_wasteland"], ["helix_spire", "equator_jungle"],
      ["north_bastion", "ash_wasteland"],
      ["khaydarin_vein", "equator_jungle"], ["khaydarin_vein", "silent_plateau"],
      ["equator_jungle", "twilight_gate"], ["equator_jungle", "crystal_basin"], ["equator_jungle", "silent_plateau"],
      ["twilight_gate", "twilight_gate_b"], ["twilight_gate_b", "eastern_crag"],
      ["twilight_gate", "ash_wasteland"], ["twilight_gate", "crystal_basin"], ["twilight_gate", "eastern_crag"],
      ["ash_wasteland", "prism_bay"], ["ash_wasteland", "eastern_crag"],
      ["prism_bay", "eastern_crag"], ["prism_bay", "oracle_isle"],
      ["eastern_crag", "oracle_isle"], ["eastern_crag", "south_vanguard"],
      ["oracle_isle", "south_vanguard"],
      ["sunken_archive", "silent_plateau"], ["sunken_archive", "crystal_basin"],
      ["silent_plateau", "crystal_basin"],
      ["crystal_basin", "south_vanguard"]
    ],
    nodes: [
      { id: "kalax_core", regionId: "kalax_core", name: "남서 군체 핵심부", lon: 22.5, lat: 18.8, owner: "kalax_brood", tileset: "Twilight", mission: "본거지", strength: "초기 교두보", brief: "칼락스 군체의 핵심 산란지입니다. 이곳을 장악하면 행성 남서부의 저그 병력 공급선을 완전히 끊을 수 있습니다." },
      { id: "kalax_core_b", regionId: "kalax_core", name: "남서 외곽 둥지", lon: 25.0, lat: 17.2, owner: "kalax_brood", tileset: "Twilight", mission: "외곽 둥지", strength: "보통", brief: "남서 군체 핵심부를 방어하는 외곽 산란 둥지입니다. 본진 진입 전에 반드시 정리해야 합니다." },
      { id: "spore_marsh", regionId: "spore_marsh", name: "포자 늪지", lon: 14.6, lat: 28.4, owner: "kalax_brood", tileset: "Twilight", mission: "전선", strength: "보통", brief: "짙은 포자 안개가 깔린 습지대입니다. 시야 확보와 신속한 돌파가 중요합니다." },
      { id: "obsidian_ridge", regionId: "obsidian_ridge", name: "흑요석 능선", lon: 28.1, lat: 25.7, owner: "kalax_brood", tileset: "Twilight", mission: "전진 둥지", strength: "보통", brief: "테란과 저그 전선이 맞닿은 전략적 능선입니다. 적의 전진 둥지를 먼저 무너뜨려 남부 진격로를 열어야 합니다." },
      { id: "crimson_hollow", regionId: "crimson_hollow", name: "붉은 분화구", lon: 34.9, lat: 14.5, owner: "kalax_brood", tileset: "Ashworld", mission: "채취 거점", strength: "보통", brief: "화산 지대 깊숙이 자리한 자원 채취 거점입니다. 저그의 증원 속도를 늦추기 위해 보급로를 차단해야 합니다." },
      { id: "acid_delta", regionId: "acid_delta", name: "산성 삼각주", lon: 20.2, lat: 37.1, owner: "kalax_brood", tileset: "Ashworld", mission: "접경지", strength: "보통", brief: "북부와 남서부를 잇는 험준한 삼각주 지대입니다. 측면을 뚫어 적 방어선을 흔들어야 합니다." },
      { id: "venom_coast", regionId: "venom_coast", name: "맹독 해안", lon: 11.3, lat: 37.6, owner: "kalax_brood", tileset: "Ashworld", mission: "외곽 거점", strength: "보통", brief: "서부 해안의 전초 거점입니다. 이곳을 정리해야 서쪽 측면 기습 위험이 사라집니다." },
      { id: "brood_basin", regionId: "brood_basin", name: "부화 분지", lon: 39.5, lat: 20.9, owner: "kalax_brood", tileset: "Twilight", mission: "증원 거점", strength: "높음", brief: "중남부 병력이 집결하는 분지입니다. 적의 대규모 반격을 막으려면 반드시 끊어야 합니다." },
      { id: "west_isle", regionId: "west_isle", name: "서부 포자섬", lon: 11.9, lat: 19.5, owner: "kalax_brood", tileset: "Twilight", mission: "고립 거점", strength: "보통", brief: "남서부 외곽의 섬 거점입니다. 후방 보급로를 위협하는 적 전초기지를 제거해야 합니다." },
      { id: "south_vanguard", regionId: "south_vanguard", name: "남동부 선발대", lon: 72.7, lat: 19.4, owner: "kalax_brood", tileset: "Twilight", mission: "보조 목표", strength: "구조 가능", brief: "남동부에 고립된 전초 거점입니다. 주변 적을 몰아내고 안전하게 거점을 장악해 포위망을 완성해야 합니다." },

      { id: "north_basin", regionId: "north_basin", name: "북부 황혼 분지", lon: 24.9, lat: 45.8, owner: "helion_syndicate", flashpoint: true, tileset: "Twilight", mission: "EP01 M01", strength: "중간", file: "EP01_M01_TwilightLanding.scx", brief: "타로스-IV 북부의 첫 상륙 교두보입니다. 전초기지를 세우고 인근 적 선발대를 밀어내야 합니다." },
      { id: "north_basin_b", regionId: "north_basin", name: "황혼 전초지", lon: 27.2, lat: 43.2, owner: "helion_syndicate", tileset: "Twilight", mission: "전초지", strength: "보통", brief: "북부 황혼 분지의 남쪽 방면 보조 요새입니다. 전선 돌파를 위한 중요한 전진 기지입니다." },
      { id: "iron_plateau", regionId: "iron_plateau", name: "강철 고원", lon: 35.4, lat: 47.0, owner: "helion_syndicate", tileset: "Badlands", mission: "방어 고원", strength: "높음", brief: "북부 방어선을 지키는 고원 요새입니다. 이곳을 장악하면 중부로 내려다보는 시야와 화력 우위를 얻습니다." },
      { id: "iron_plateau_b", regionId: "iron_plateau", name: "고원 보급기지", lon: 38.2, lat: 45.2, owner: "helion_syndicate", tileset: "Badlands", mission: "보급 기지", strength: "보통", brief: "강철 고원의 병참을 담당하는 보조 보급기지입니다. 북부 전선의 탄약과 자원을 끊을 수 있습니다." },
      { id: "orbital_ring", regionId: "orbital_ring", name: "폴 스타 궤도 항만", lon: 48.8, lat: 45.7, owner: "helion_syndicate", tileset: "Space Platform", mission: "항만 거점", strength: "높음", brief: "행성 궤도 보급선과 연결되는 우주 항만입니다. 이곳의 제어권을 잡으면 북부 전역의 기동력이 크게 올라갑니다." },
      { id: "mining_sector_a", regionId: "mining_sector_a", name: "제1 채굴 구역", lon: 33.5, lat: 36.2, owner: "helion_syndicate", tileset: "Badlands", mission: "자원 요충", strength: "높음", brief: "베스핀과 미네랄이 풍부한 핵심 산업 구역입니다. 향후 대규모 병력을 유지하려면 반드시 확보해야 하는 요충지입니다." },
      { id: "cinder_pass", regionId: "cinder_pass", name: "잿불 회랑", lon: 46.4, lat: 36.4, owner: "helion_syndicate", tileset: "Badlands", mission: "회랑 요충", strength: "높음", brief: "북부와 적도 지대를 잇는 좁은 통로입니다. 세 세력의 진격로가 교차하는 격전지입니다." },
      { id: "helix_spire", regionId: "helix_spire", name: "헬릭스 첨탑", lon: 59.0, lat: 44.6, owner: "helion_syndicate", tileset: "Space Platform", mission: "북동 관문", strength: "높음", brief: "북동부로 이어지는 통신 중계 첨탑입니다. 고립된 선발대가 적의 포위망을 뚫고 안전하게 철수하거나 거점을 사수해야 합니다." },
      { id: "rust_mesa", regionId: "rust_mesa", name: "녹슨 메사", lon: 24.2, lat: 51.5, owner: "helion_syndicate", tileset: "Badlands", mission: "외곽 기지", strength: "보통", brief: "북서쪽 끝 고지대의 산업 기지입니다. 후방 보급 안전을 확보하기 위한 핵심 지점입니다." },
      { id: "nw_atoll", regionId: "nw_atoll", name: "북서 환초", lon: 13.7, lat: 48.4, owner: "helion_syndicate", tileset: "Badlands", mission: "해안 기지", strength: "보통", brief: "북서부 외곽 환초 지대입니다. 해안 방어선을 정리하고 내륙으로 진입할 발판입니다." },
      { id: "north_bastion", regionId: "north_bastion", name: "북부 요새", lon: 68.6, lat: 48.6, owner: "helion_syndicate", tileset: "Space Platform", mission: "최전방 요새", strength: "매우 높음", brief: "북동쪽 끝을 지키는 견고한 요새입니다. 이곳을 뚫으면 동부 전선의 배후가 완전히 열립니다." },

      { id: "equator_jungle", regionId: "equator_jungle", name: "적도 정글 분지", lon: 55.6, lat: 30.4, owner: "orin_conclave", tileset: "Jungle", mission: "미개척", strength: "높음", brief: "짙은 수풀과 좁은 협곡이 얽힌 적도 요충지입니다. 기습과 매복에 대비하며 적 방어선을 돌파해야 합니다." },
      { id: "khaydarin_vein", regionId: "khaydarin_vein", name: "케이다린 광맥", lon: 44.8, lat: 26.8, owner: "orin_conclave", tileset: "Twilight", mission: "광맥 분쟁지", strength: "높음", brief: "강력한 에너지가 흐르는 케이다린 수정 광맥입니다. 세 세력 모두 노리는 분쟁지이므로 치열한 교전이 예상됩니다." },
      { id: "ash_wasteland", regionId: "ash_wasteland", name: "잿빛 황무지", lon: 73.7, lat: 39.1, owner: "orin_conclave", tileset: "Badlands", mission: "미개척", strength: "매우 높음", brief: "끝없는 먼지와 폐허가 펼쳐진 외곽 전선입니다. 적의 측면 우회 기지를 파괴해 북동부 후방을 안정시켜야 합니다." },
      { id: "twilight_gate", regionId: "twilight_gate", name: "황혼 관문", lon: 65.5, lat: 31.2, owner: "orin_conclave", tileset: "Twilight", mission: "요새 후보", strength: "매우 높음", brief: "동부 전선으로 통하는 거대한 관문 요새입니다. 이곳을 뚫으면 오린 수호회의 내륙 방어선이 크게 흔들립니다." },
      { id: "twilight_gate_b", regionId: "twilight_gate", name: "동부 성문", lon: 68.8, lat: 33.4, owner: "orin_conclave", tileset: "Twilight", mission: "성문 요새", strength: "높음", brief: "황혼 관문 동쪽을 지키는 보조 방어 성문입니다. 양쪽에서 협공할 때 결정적인 돌파구가 됩니다." },
      { id: "crystal_basin", regionId: "crystal_basin", name: "수정 분지", lon: 62.4, lat: 23.8, owner: "orin_conclave", tileset: "Ice", mission: "방어선", strength: "높음", brief: "남동부 전선을 지키는 수정 지대 방어선입니다. 겹겹이 배치된 방어선을 돌파해 돌파구를 열어야 합니다." },
      { id: "eastern_crag", regionId: "eastern_crag", name: "동부 단애", lon: 80.3, lat: 29.2, owner: "orin_conclave", tileset: "Twilight", mission: "절벽 요새", strength: "높음", brief: "험준한 절벽 위에 세워진 동부 전초기지입니다. 측면 우회 기동을 막기 위해 점령해야 합니다." },
      { id: "sunken_archive", regionId: "sunken_archive", name: "침잠 기록보관소", lon: 50.5, lat: 9.1, owner: "orin_conclave", tileset: "Installation", mission: "유적 구역", strength: "보통", brief: "고대 신호가 감지되는 지하 연구 유적입니다. 적 수비대를 제압하고 핵심 데이터를 회수해야 합니다." },
      { id: "oracle_isle", regionId: "oracle_isle", name: "신탁의 섬", lon: 86.1, lat: 23.8, owner: "orin_conclave", tileset: "Twilight", mission: "외곽 섬", strength: "높음", brief: "동쪽 바다 너머의 신성한 거점입니다. 정예 수비대를 꺾어야 동부 해안이 완전히 안정됩니다." },
      { id: "prism_bay", regionId: "prism_bay", name: "프리즘 만", lon: 86.3, lat: 36.7, owner: "orin_conclave", tileset: "Ice", mission: "해안 요충", strength: "높음", brief: "푸른 수정빛이 비치는 동북부 만입니다. 적 함대 보급 거점을 제압해야 합니다." },
      { id: "silent_plateau", regionId: "silent_plateau", name: "침묵의 고원", lon: 61.1, lat: 18.2, owner: "orin_conclave", tileset: "Twilight", mission: "중남부 고원", strength: "보통", brief: "남부 전선을 내려다보는 조용한 고원지대입니다. 유적과 수정 분지 사이의 연결을 끊을 수 있습니다." }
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
    arc: "제1장: 황건적의 난 & 군웅할거 (184년)",
    missionCountOptions: [5, 10, 15, 20, "infinite"],
    description: "후한 13주·군 지도 위에서 황건적의 난과 군웅할거로 시작해, 관도·적벽·입촉 등 역사 연표와 병행하며 조조(테란)·유비(저그)·손견(프로토스) 3국으로 압축되어 천하통일까지 격돌한다.",
    playerFactionId: "wei",
    factions: [
      { id: "wei", name: "조조군 (위)", race: "Terran", color: "#3b82f6", power: 20, status: "연주·예주 거병", leader: "조조", playable: true },
      { id: "shu", name: "유비군 (촉)", race: "Zerg", color: "#a855f7", power: 15, status: "탁군·평원 의병", leader: "유비 / 관우 / 장비", playable: true },
      { id: "wu", name: "손견군 (오)", race: "Protoss", color: "#f59e0b", power: 18, status: "장사·강동 기병", leader: "손견 / 손권 / 주유", playable: true },
      { id: "yellow_turbans", name: "황건적", race: "Zerg", color: "#eab308", power: 15, status: "중원 봉기", leader: "장각", minor: true },
      { id: "dong_zhuo", name: "동탁군", race: "Terran", color: "#dc2626", power: 25, status: "사례·낙양 장악", leader: "동탁", minor: true },
      { id: "yuan_shao", name: "원소군", race: "Terran", color: "#14b8a6", power: 28, status: "하북·기주 맹주", leader: "원소", minor: true },
      { id: "gongsun_zan", name: "공손찬군", race: "Terran", color: "#94a3b8", power: 14, status: "유주 백마의종", leader: "공손찬", minor: true },
      { id: "yuan_shu", name: "원술군", race: "Protoss", color: "#f97316", power: 16, status: "회남·수춘 할거", leader: "원술", minor: true },
      { id: "lu_bu", name: "여포군", race: "Terran", color: "#ec4899", power: 12, status: "서주·하비 주둔", leader: "여포", minor: true },
      { id: "liu_biao", name: "유표군", race: "Protoss", color: "#10b981", power: 20, status: "형주 9군 수비", leader: "유표", minor: true },
      { id: "liu_zhang", name: "유장군", race: "Zerg", color: "#84cc16", power: 20, status: "익주·파촉 할거", leader: "유장", minor: true },
      { id: "ma_teng", name: "마등군", race: "Terran", color: "#b45309", power: 14, status: "량주 서량 기병", leader: "마등", minor: true }
    ],
    // Historical timeline events that run in parallel and compress minor warlords into Wei/Shu/Wu!
    historicalEvents: [
      {
        id: "tk_dongzhuo_fall",
        minProgress: 0.16,
        year: 192,
        title: "동탁 몰락 & 중원 재편",
        absorptions: [
          { from: "yellow_turbans", to: "wei" },
          { from: "dong_zhuo", to: "wei" }
        ]
      },
      {
        id: "tk_guandu",
        minProgress: 0.36,
        year: 200,
        title: "관도대전 — 조조 하북 평정",
        absorptions: [
          { from: "gongsun_zan", to: "wei" },
          { from: "yuan_shao", to: "wei" },
          { from: "lu_bu", to: "wei" }
        ]
      },
      {
        id: "tk_chibi",
        minProgress: 0.52,
        year: 208,
        title: "적벽대전 & 강동 통합",
        absorptions: [
          { from: "yuan_shu", to: "wu" },
          { from: "ma_teng", to: "wei" }
        ]
      },
      {
        id: "tk_yizhou",
        minProgress: 0.66,
        year: 214,
        title: "익주 평정 — 위·촉·오 삼국정립",
        absorptions: [
          { from: "liu_zhang", to: "shu" },
          { from: "liu_biao", to: "shu" }
        ]
      }
    ],
    // High-resolution China provinces (Later Han / Three Kingdoms core — excludes modern Xinjiang, Tibet, Qinghai, Inner Mongolia, Jilin, Heilongjiang)
    territoryMap: {
      "110000": "gongsun_zan", "120000": "gongsun_zan", "210000": "gongsun_zan",
      "130000": "yuan_shao", "140000": "yuan_shao", "370000": "yuan_shao",
      "410000": "wei", "610000": "dong_zhuo", "620000": "ma_teng", "640000": "ma_teng",
      "340000": "yuan_shu", "320000": "lu_bu",
      "510000": "liu_zhang", "500000": "liu_zhang", "520000": "liu_zhang", "530000": "liu_zhang",
      "420000": "liu_biao", "430000": "shu",
      "310000": "wu", "330000": "wu", "350000": "wu", "360000": "wu", "440000": "wu", "450000": "wu", "460000": "wu", "710000": "wu"
    },
    heroes: [
      { id: "caocao", name: "조조", title: "위(魏) 군주", race: "Terran", status: "Alive", level: 1, xp: 0, nextXp: 60, hp: 200, armor: 2, damage: 18, kills: 0 },
      { id: "liubei", name: "유비", title: "촉(蜀) 군주", race: "Zerg", status: "Alive", level: 1, xp: 0, nextXp: 60, hp: 220, armor: 2, damage: 22, kills: 0 },
      { id: "sunjian", name: "손견", title: "오(吳) 군주", race: "Protoss", status: "Alive", level: 1, xp: 0, nextXp: 60, hp: 260, armor: 3, damage: 28, kills: 0 }
    ],
    bonuses: [
      "관도·업 장악 시: 하북 자원 보너스",
      "형주(양양/강릉) 장악 시: 중원·강동 동시 진격로 개방",
      "적벽 승리 시: 공중 함대 해금"
    ],
    routes: [
      ["liaodong", "beiping"], ["beiping", "nanpi"], ["beiping", "jinyang"],
      ["nanpi", "pingyuan"], ["nanpi", "ye"], ["pingyuan", "ye"], ["pingyuan", "beihai"], ["pingyuan", "puyang"],
      ["jinyang", "ye"], ["jinyang", "luoyang"], ["jinyang", "changan"],
      ["ye", "guandu"], ["ye", "puyang"],
      ["puyang", "beihai"], ["puyang", "guandu"], ["puyang", "xuzhou"],
      ["beihai", "xuzhou"], ["guandu", "luoyang"], ["guandu", "xuchang"], ["guandu", "xuzhou"],
      ["xuzhou", "xiapi"], ["xuzhou", "xuchang"], ["xuzhou", "shouchun"],
      ["xiapi", "hefei"], ["xiapi", "jianye"], ["xiapi", "wujun"],
      ["luoyang", "changan"], ["luoyang", "xuchang"], ["luoyang", "wan"],
      ["changan", "anding"], ["changan", "tianshui"], ["changan", "hanzhong"], ["changan", "shangyong"],
      ["anding", "xiliang"], ["anding", "tianshui"], ["xiliang", "tianshui"], ["tianshui", "hanzhong"],
      ["xuchang", "wan"], ["xuchang", "runan"], ["xuchang", "shouchun"],
      ["wan", "xinya"], ["wan", "shangyong"], ["xinya", "xiangyang"], ["xinya", "runan"],
      ["runan", "xiangyang"], ["runan", "chibi"], ["runan", "shouchun"],
      ["shouchun", "hefei"], ["hefei", "jianye"], ["hefei", "lujiang"],
      ["lujiang", "jianye"], ["lujiang", "jiangxia"], ["lujiang", "chaisang"],
      ["shangyong", "xiangyang"], ["shangyong", "yongan"], ["shangyong", "hanzhong"],
      ["hanzhong", "chengdu"], ["chengdu", "yongan"], ["chengdu", "jiangzhou"], ["chengdu", "jianning"],
      ["jianning", "yunnan"], ["jianning", "jiangzhou"], ["jiangzhou", "yongan"],
      ["yongan", "jiangling"], ["yongan", "wuling"],
      ["xiangyang", "jiangling"], ["xiangyang", "chibi"],
      ["jiangling", "chibi"], ["jiangling", "wuling"], ["jiangling", "changsha"],
      ["chibi", "jiangxia"], ["chibi", "changsha"],
      ["jiangxia", "chaisang"], ["jiangxia", "changsha"],
      ["wuling", "lingling"], ["wuling", "changsha"],
      ["lingling", "guiyang"], ["lingling", "guilin"],
      ["changsha", "guiyang"], ["changsha", "chaisang"],
      ["guiyang", "nanhai"], ["guilin", "nanhai"],
      ["chaisang", "jianye"], ["chaisang", "kuaiji"], ["chaisang", "nanhai"],
      ["jianye", "wujun"], ["wujun", "kuaiji"], ["kuaiji", "fuzhou"], ["kuaiji", "yizhou_isle"], ["fuzhou", "nanhai"]
    ],
    // 41 iconic cities matching reference/images/china_city.jpg on the high-resolution China GeoJSON!
    nodes: [
      { id: "liaodong", regionId: "210000", name: "양평(요동)", lon: 123.2, lat: 41.3, owner: "gongsun_zan", tileset: "Badlands", mission: "유주 동북", strength: "보통", brief: "유주 요동군, 동북쪽 끝의 방어 거점입니다." },
      { id: "beiping", regionId: "110000", name: "북평", lon: 116.4, lat: 39.9, owner: "gongsun_zan", tileset: "Badlands", mission: "유주 중심", strength: "보통", brief: "유주 광양·우북평, 공손찬의 백마의종 본거지입니다." },
      { id: "jinyang", regionId: "140000", name: "진양", lon: 112.5, lat: 37.9, owner: "yuan_shao", tileset: "Badlands", mission: "병주 태원", strength: "보통", brief: "병주 태원군에 자리한 서북방 산악 요새입니다." },
      { id: "nanpi", regionId: "130000", name: "남피", lon: 116.7, lat: 38.0, owner: "yuan_shao", tileset: "Badlands", mission: "기주 발해", strength: "보통", brief: "기주 발해군의 핵심 보급 거점입니다." },
      { id: "pingyuan", regionId: "370000", name: "평원", lon: 116.4, lat: 37.1, owner: "yuan_shao", tileset: "Badlands", mission: "청주 평원", strength: "보통", brief: "황하 북안, 하북과 청주를 잇는 요지입니다." },
      { id: "ye", regionId: "130000", name: "업", lon: 114.4, lat: 36.4, owner: "yuan_shao", tileset: "Badlands", mission: "기주 위군", strength: "높음", brief: "기주 위군의 중심이자 하북 패권의 상징입니다." },
      { id: "beihai", regionId: "370000", name: "북해", lon: 119.1, lat: 36.7, owner: "yuan_shao", tileset: "Badlands", mission: "청주 북해", strength: "보통", brief: "산동 반도 입구, 청주의 물자 집산지입니다." },
      { id: "puyang", regionId: "410000", name: "복양", lon: 115.0, lat: 35.7, owner: "wei", tileset: "Badlands", mission: "연주 동군", strength: "보통", brief: "연주 동군, 황하 남안의 핵심 교통 요지입니다." },
      { id: "guandu", regionId: "410000", name: "관도", lon: 114.0, lat: 34.7, owner: "wei", tileset: "Badlands", mission: "연주 진류", strength: "보통", brief: "중원의 운명을 가를 전략적 결전지입니다." },
      { id: "xuchang", regionId: "410000", name: "허창", lon: 113.8, lat: 34.0, owner: "wei", tileset: "Badlands", mission: "예주 영천", strength: "강함", brief: "예주 영천군, 조조의 핵심 행정·군사 수도입니다." },
      { id: "luoyang", regionId: "410000", name: "낙양", lon: 112.4, lat: 34.6, owner: "dong_zhuo", tileset: "Badlands", mission: "사례 하남윤", strength: "높음", brief: "사례 하남윤, 천하의 중심이라 불리는 후한의 수도입니다." },
      { id: "changan", regionId: "610000", name: "장안", lon: 108.9, lat: 34.3, owner: "dong_zhuo", tileset: "Badlands", mission: "사례 경조윤", strength: "높음", brief: "사례 경조윤, 관중 평야를 지키는 천혜의 요새입니다." },
      { id: "anding", regionId: "640000", name: "안정", lon: 107.6, lat: 35.6, owner: "ma_teng", tileset: "Badlands", mission: "량주 안정", strength: "보통", brief: "서북 관중과 량주를 잇는 관문 거점입니다." },
      { id: "xiliang", regionId: "620000", name: "서량(무위)", lon: 102.6, lat: 37.9, owner: "ma_teng", tileset: "Badlands", mission: "량주 무위", strength: "높음", brief: "하서주랑 입구, 서량 기병의 본거지입니다." },
      { id: "tianshui", regionId: "620000", name: "천수", lon: 105.7, lat: 34.6, owner: "ma_teng", tileset: "Badlands", mission: "량주 한양", strength: "보통", brief: "북벌과 서량 방어의 분기점이 되는 요충지입니다." },
      { id: "xuzhou", regionId: "320000", name: "서주", lon: 117.2, lat: 34.2, owner: "lu_bu", tileset: "Badlands", mission: "서주 팽성", strength: "보통", brief: "서주 팽성, 중원과 강동 사이의 동부 요충입니다." },
      { id: "xiapi", regionId: "320000", name: "하비", lon: 118.0, lat: 34.0, owner: "lu_bu", tileset: "Badlands", mission: "서주 하비", strength: "높음", brief: "서주 하비, 여포가 최후까지 항전한 성채입니다." },
      { id: "wan", regionId: "410000", name: "완", lon: 112.5, lat: 33.0, owner: "yellow_turbans", tileset: "Badlands", mission: "형주 남양", strength: "보통", brief: "형주 남양군, 중원에서 형주로 내려가는 관문입니다." },
      { id: "xinya", regionId: "410000", name: "신야", lon: 112.3, lat: 32.5, owner: "liu_biao", tileset: "Badlands", mission: "형북 전초", strength: "보통", brief: "유비가 제갈량을 맞이한 형주 북방 전초지입니다." },
      { id: "runan", regionId: "410000", name: "여남", lon: 114.4, lat: 33.0, owner: "yellow_turbans", tileset: "Jungle", mission: "예주 여남", strength: "보통", brief: "예주 여남군, 황건적 봉기와 보급의 요충지입니다." },
      { id: "shouchun", regionId: "340000", name: "수춘", lon: 116.8, lat: 32.6, owner: "yuan_shu", tileset: "Jungle", mission: "양주 구강", strength: "높음", brief: "회남의 중심이자 장강 북안을 겨누는 대군 집결지입니다." },
      { id: "hefei", regionId: "340000", name: "합비", lon: 117.3, lat: 31.8, owner: "yuan_shu", tileset: "Jungle", mission: "강동 관문", strength: "높음", brief: "강동과 중원 사이의 철벽 방어선입니다." },
      { id: "lujiang", regionId: "340000", name: "여강", lon: 117.1, lat: 30.8, owner: "wu", tileset: "Jungle", mission: "양주 여강", strength: "보통", brief: "장강 중하류 북안의 수군 보급 거점입니다." },
      { id: "shangyong", regionId: "420000", name: "상용", lon: 110.2, lat: 32.2, owner: "liu_biao", tileset: "Jungle", mission: "한중-형주 통로", strength: "보통", brief: "한중과 양양을 잇는 산악 전략 통로입니다." },
      { id: "xiangyang", regionId: "420000", name: "양양", lon: 112.1, lat: 32.0, owner: "liu_biao", tileset: "Twilight", mission: "형주 치소", strength: "높음", brief: "형주 남군 북단, 형주 9군을 통괄하는 전략 요충입니다." },
      { id: "jiangling", regionId: "420000", name: "강릉", lon: 112.2, lat: 30.3, owner: "liu_biao", tileset: "Twilight", mission: "형주 남군", strength: "치열", brief: "위·촉·오 세 세력이 맞물리는 천하 제일의 분쟁지입니다." },
      { id: "chibi", regionId: "420000", name: "적벽", lon: 113.9, lat: 29.7, owner: "wu", flashpoint: true, tileset: "Space Platform", mission: "적벽대전", strength: "최우선 결전", brief: "장강의 거대한 물결 위에서 천하의 향방이 갈리는 결전지입니다." },
      { id: "jiangxia", regionId: "420000", name: "강하", lon: 114.3, lat: 30.6, owner: "wu", tileset: "Jungle", mission: "형주 강하", strength: "높음", brief: "장강과 한수가 합류하는 수군 요충입니다." },
      { id: "hanzhong", regionId: "610000", name: "한중", lon: 107.0, lat: 33.1, owner: "liu_zhang", tileset: "Jungle", mission: "익주 한중", strength: "보통", brief: "익주의 문을 지키며 북벌의 출발점이 되는 도시입니다." },
      { id: "chengdu", regionId: "510000", name: "성도", lon: 104.1, lat: 30.7, owner: "liu_zhang", tileset: "Jungle", mission: "익주 촉군", strength: "강함", brief: "천부의 땅이라 불리는 파촉의 수도입니다." },
      { id: "jiangzhou", regionId: "500000", name: "강주", lon: 106.5, lat: 29.6, owner: "liu_zhang", tileset: "Jungle", mission: "익주 파군", strength: "보통", brief: "파촉과 삼협을 연결하는 수군 요충입니다." },
      { id: "yongan", regionId: "500000", name: "영안", lon: 109.5, lat: 31.0, owner: "liu_zhang", tileset: "Jungle", mission: "삼협 관문", strength: "높음", brief: "형주와 익주 사이를 가르는 삼협 협곡 관문입니다." },
      { id: "jianning", regionId: "530000", name: "건녕", lon: 103.8, lat: 25.5, owner: "liu_zhang", tileset: "Jungle", mission: "남중 중심", strength: "보통", brief: "남중 일대를 통제하는 익주 남부 요충입니다." },
      { id: "yunnan", regionId: "530000", name: "운남", lon: 101.2, lat: 25.0, owner: "liu_zhang", tileset: "Jungle", mission: "서남 변방", strength: "보통", brief: "서남 끝자락의 험준한 산악 거점입니다." },
      { id: "wuling", regionId: "430000", name: "무릉", lon: 111.7, lat: 29.0, owner: "shu", tileset: "Jungle", mission: "형주 무릉", strength: "보통", brief: "형남 서부를 방어하는 요충지입니다." },
      { id: "lingling", regionId: "430000", name: "영릉", lon: 111.6, lat: 26.4, owner: "shu", tileset: "Jungle", mission: "형남 영릉", strength: "보통", brief: "형주 남서쪽 끝, 교주로 통하는 관문입니다." },
      { id: "changsha", regionId: "430000", name: "장사", lon: 113.0, lat: 28.2, owner: "shu", tileset: "Jungle", mission: "형주 장사", strength: "보통", brief: "형남 4군의 중심이자 남방 보급 기지입니다." },
      { id: "guiyang", regionId: "430000", name: "계양", lon: 113.0, lat: 25.8, owner: "shu", tileset: "Jungle", mission: "형남 계양", strength: "보통", brief: "형주와 교주 남해를 잇는 남방 통로입니다." },
      { id: "chaisang", regionId: "360000", name: "예장(시상)", lon: 115.9, lat: 28.7, owner: "wu", tileset: "Jungle", mission: "양주 예장", strength: "높음", brief: "강동 수군이 집결하는 중부 전선 거점입니다." },
      { id: "jianye", regionId: "320000", name: "건업", lon: 118.8, lat: 32.1, owner: "wu", tileset: "Jungle", mission: "양주 단양", strength: "강함", brief: "호랑이가 웅크린 형세라 불리는 강동의 수도입니다." },
      { id: "wujun", regionId: "320000", name: "오", lon: 120.6, lat: 31.3, owner: "wu", tileset: "Jungle", mission: "양주 오군", strength: "보통", brief: "강동의 발상지이자 풍요로운 경제 거점입니다." },
      { id: "kuaiji", regionId: "330000", name: "회계", lon: 120.5, lat: 29.8, owner: "wu", tileset: "Jungle", mission: "양주 회계", strength: "보통", brief: "동남 해안과 산악을 지키는 후방 요지입니다." },
      { id: "fuzhou", regionId: "350000", name: "건안(복주)", lon: 119.3, lat: 26.1, owner: "wu", tileset: "Jungle", mission: "양주 남부", strength: "보통", brief: "동남 해안 보급선과 연결된 항구 도시입니다." },
      { id: "yizhou_isle", regionId: "710000", name: "이주", lon: 121.0, lat: 23.8, owner: "wu", tileset: "Jungle", mission: "해상 거점", strength: "보통", brief: "동남 바다 너머의 해상 전초 섬입니다." },
      { id: "guilin", regionId: "450000", name: "교지(계림)", lon: 109.6, lat: 24.3, owner: "wu", tileset: "Jungle", mission: "교주 서부", strength: "보통", brief: "교주 방면으로 이어지는 기암절벽의 요충입니다." },
      { id: "nanhai", regionId: "440000", name: "남해", lon: 113.3, lat: 23.1, owner: "wu", tileset: "Jungle", mission: "교주 남해", strength: "보통", brief: "남방 무역항을 끼고 있는 번영의 도시입니다." }
    ],
    mapBackdrop: {
      type: "geojson",
      geoKey: "china",
      excludeIds: ["150000", "220000", "230000", "540000", "630000", "650000", "810000", "820000"],
      bounds: { minLon: 92.2, maxLon: 126.2, minLat: 18.2, maxLat: 43.8, cosLat: true }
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
    missionCountOptions: [5, 10, 15, 20, "infinite"],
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
