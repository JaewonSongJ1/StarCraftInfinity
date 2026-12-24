// 자동 생성 — 직접 고치지 말고 scenarios/<id>/scenario.json을 고친 뒤 `node scripts/build-client-scenarios.cjs`를 실행하세요.
// AUTO-GENERATED from scenarios/*/scenario.json by scripts/build-client-scenarios.cjs. Do not edit by hand.

window.SCENARIOS = [
  {
    "id": "taros_iv",
    "kind": "generative",
    "chronicleCalendar": {
      "era": "성력",
      "startDate": "2514-04-08",
      "stepDays": 14
    },
    "author": "Jaewon Song · Co-developed with Gemini",
    "name": "타로스-IV 대륙 전선",
    "subtitle": "",
    "badge": "",
    "status": "active",
    "order": 1,
    "arc": "단일 대륙 미니 시나리오 · 황혼 균열 대륙",
    "missionCountOptions": [
      5,
      10,
      15,
      20
    ],
    "description": "외곽 변방 행성 타로스-IV의 단일 대륙(황혼 균열 대륙)을 무대로 펼쳐지는 단기 집중 정복 시나리오입니다. 베스핀-케이다린 광맥을 둘러싸고 칼락스 군체(저그), 헬리온 개척단(테란), 오린 수호회(프로토스)가 한 대륙의 패권을 놓고 격돌합니다.",
    "playerFactionId": "kalax_brood",
    "factions": [
      {
        "id": "kalax_brood",
        "name": "칼락스 군체",
        "race": "Zerg",
        "color": "#a855f7",
        "power": 30,
        "status": "상륙 완료",
        "leader": "여왕 비라쉬 / 추적자 크라크",
        "doctrine": "확장·침식·기동 — 포자 지대를 중심으로 빠르게 군체를 번식시켜 행성 지각 에너지를 독점합니다.",
        "finalGoal": "헬리온 개척단과 오린 수호회를 전멸시키고 타로스-IV 전역을 군체로 지배",
        "playerCharacter": {
          "id": "player_mordix",
          "name": "모르딕스",
          "title": "정신체",
          "identity": "칼락스 군체의 한 갈래를 이끄는 정신체. 여왕과 추적자들이 그의 뜻을 받아 움직인다",
          "portraitUnitId": 46,
          "portraitUnit": "Defiler",
          "addressForms": [
            "정신체"
          ],
          "addressNote": "존댓말을 쓰는 인물은 직책 뒤에 \"님\"을 붙인다(예: 정신체님). 반말을 쓰는 상관·적은 붙이지 않는다. 이름이나 성으로는 부르지 않는다."
        },
        "fieldHero": {
          "name": "파쇄자 보라크",
          "title": "칼락스 군체 돌격 개체"
        }
      },
      {
        "id": "helion_syndicate",
        "name": "헬리온 개척단",
        "race": "Terran",
        "color": "#3b82f6",
        "power": 50,
        "status": "궤도 강하 완료",
        "leader": "사령관 마르쿠스 반",
        "doctrine": "공성·방어·채굴 — 베스핀-케이다린 혼합 광맥의 산업 독점과 궤도 보급선 장악을 최우선으로 합니다.",
        "finalGoal": "칼락스 군체와 오린 수호회를 축출하고 타로스-IV 산업 패권 확립",
        "playerCharacter": {
          "id": "player_hardin",
          "name": "레오 하딘",
          "title": "사령관",
          "identity": "닉 헬리온 3세가 광맥 지대를 지키라고 고용한 광구 방위 사령관",
          "portraitUnitId": 1,
          "portraitUnit": "Ghost",
          "addressForms": [
            "사령관"
          ],
          "addressNote": "존댓말을 쓰는 인물은 직책 뒤에 \"님\"을 붙인다(예: 정신체님). 반말을 쓰는 상관·적은 붙이지 않는다. 이름이나 성으로는 부르지 않는다."
        },
        "fieldHero": {
          "name": "선임 중사 브래독 헤일",
          "title": "헬리온 광구 방위대 돌격대장"
        }
      },
      {
        "id": "orin_conclave",
        "name": "오린 수호회",
        "race": "Protoss",
        "color": "#f59e0b",
        "power": 50,
        "status": "관문 전개 완료",
        "leader": "집행관 세라엘",
        "doctrine": "정예·봉인·기습 — 케이다린 단층 아래 고대 균열의 폭주를 막고 타 종족의 무분별한 채굴을 저지합니다.",
        "finalGoal": "칼락스 군체와 헬리온 개척단을 제압하고 타로스-IV의 고대 균열을 완전 봉인",
        "playerCharacter": {
          "id": "player_kaelos",
          "name": "카엘로스",
          "title": "집정관",
          "identity": "고대 균열을 다시 봉인하려고 오린 수호회 원정군을 이끄는 집정관",
          "portraitUnitId": 68,
          "portraitUnit": "Archon",
          "addressForms": [
            "집정관"
          ],
          "addressNote": "존댓말을 쓰는 인물은 직책 뒤에 \"님\"을 붙인다(예: 정신체님). 반말을 쓰는 상관·적은 붙이지 않는다. 이름이나 성으로는 부르지 않는다."
        },
        "fieldHero": {
          "name": "수호 기사 오렌딜",
          "title": "오린 수호회 선봉 기사"
        }
      }
    ],
    "traitorFactions": [
      {
        "id": "taros_rift_miners",
        "race": "Terran",
        "splitFrom": "helion_syndicate",
        "kind": "rebel",
        "name": "균열 광부 해방전선",
        "nameEn": "Rift Miners' Liberation Front",
        "color": "#ef4444",
        "emblem": "부러진 곡괭이 위의 붉은 별",
        "summary": "헬리온 개척단에 고용된 광부들이 위험 수당을 떼이고 동료들이 균열 붕괴로 묻히자 채굴 장비를 무기로 바꿔 들고 일어난 반란군이다.",
        "summaryEn": "Miners hired by the Helion Syndicate, cheated of hazard pay and buried by rift collapses, turned their mining gear into weapons and rose up.",
        "motive": "개척단의 광구와 궤도 보급선을 끊어 타로스-IV의 광맥을 광부들 손에 넣으려 한다.",
        "alliesWith": [
          "orin_conclave"
        ],
        "allianceNote": "오린 수호회는 채굴을 멈추게 하려고 해방전선에 무기와 길을 몰래 내준다.",
        "earliestPhase": "mid",
        "leader": {
          "id": "dorvan_craig",
          "name": "해방전선 대장 도르반 크레이그",
          "title": "균열 광부 해방전선 대장",
          "isLeader": true,
          "portraitUnitId": 32,
          "portraitUnit": "Firebat",
          "speechStyle": "거칠고 짧은 현장 말투. 돈과 목숨 이야기를 섞어 상대를 몰아붙인다",
          "traits": [
            "vengeful_survivor",
            "defiant_underdog"
          ],
          "speechRegister": "informal"
        }
      },
      {
        "id": "taros_severed_brood",
        "race": "Zerg",
        "splitFrom": "kalax_brood",
        "kind": "brainwashed",
        "name": "끊긴 신호 무리",
        "nameEn": "Severed Signal Brood",
        "color": "#84cc16",
        "emblem": "점막 위에 박힌 금속 신호탑",
        "summary": "헬리온 개척단의 사이오닉 교란기에 정신체와의 연결이 끊긴 칼락스 군체의 한 갈래다. 교란기 신호에 길들어 옛 군체를 공격한다.",
        "summaryEn": "A strand of the Kalax Brood cut off from its cerebrate by Helion psionic jammers. Tamed by the jammer signal, it now hunts its old swarm.",
        "motive": "교란기가 보내는 신호를 따라 칼락스 군체의 번식지와 포자 지대를 먹어 치운다.",
        "alliesWith": [
          "helion_syndicate"
        ],
        "allianceNote": "헬리온 개척단이 교란기로 이 무리를 조종해 함께 공격한다.",
        "earliestPhase": "mid",
        "leader": {
          "id": "selax",
          "name": "변이 여왕 셀락스",
          "title": "끊긴 신호 무리 우두머리",
          "isLeader": true,
          "portraitUnitId": 45,
          "portraitUnit": "Queen",
          "speechStyle": "말이 자꾸 끊기고 같은 말을 되풀이한다. 옛 정신체를 원망한다",
          "traits": [
            "paranoid_watcher",
            "hungry_predator"
          ],
          "speechRegister": "informal"
        }
      },
      {
        "id": "taros_open_rift_order",
        "race": "Protoss",
        "splitFrom": "orin_conclave",
        "kind": "cult",
        "name": "개문 교단",
        "nameEn": "Order of the Open Rift",
        "color": "#06b6d4",
        "emblem": "갈라진 원 안의 빛줄기",
        "summary": "고대 균열을 봉인할 것이 아니라 열어야 한다고 믿는 오린 수호회의 광신도 집단이다. 균열 너머의 힘이 종족을 다시 일으킨다고 설교한다.",
        "summaryEn": "Zealots of the Orin Conclave who believe the ancient rift must be opened, not sealed, and preach that its power will raise their people again.",
        "motive": "수호회의 봉인 성소를 부수고 균열을 열어젖히려 한다.",
        "alliesWith": [
          "kalax_brood"
        ],
        "allianceNote": "교단은 칼락스 군체를 균열의 뜻이 보낸 심판으로 여겨 봉인 성소로 가는 길을 열어 준다.",
        "earliestPhase": "mid",
        "leader": {
          "id": "mairen",
          "name": "예언자 마이렌",
          "title": "개문 교단 예언자",
          "isLeader": true,
          "portraitUnitId": 67,
          "portraitUnit": "High Templar",
          "speechStyle": "예언하듯 느리고 장엄한 존댓말. 상대를 눈먼 자라고 부른다",
          "traits": [
            "zealous_believer",
            "ancient_sage"
          ],
          "speechRegister": "formal"
        }
      }
    ],
    "territoryMap": {
      "kalax_core": "kalax_brood",
      "spore_marsh": "kalax_brood",
      "obsidian_ridge": "kalax_brood",
      "crimson_hollow": "kalax_brood",
      "acid_delta": "kalax_brood",
      "venom_coast": "kalax_brood",
      "brood_basin": "kalax_brood",
      "west_isle": "kalax_brood",
      "south_vanguard": "kalax_brood",
      "north_basin": "helion_syndicate",
      "iron_plateau": "helion_syndicate",
      "orbital_ring": "helion_syndicate",
      "mining_sector_a": "helion_syndicate",
      "cinder_pass": "helion_syndicate",
      "helix_spire": "helion_syndicate",
      "rust_mesa": "helion_syndicate",
      "nw_atoll": "helion_syndicate",
      "north_bastion": "helion_syndicate",
      "equator_jungle": "orin_conclave",
      "khaydarin_vein": "orin_conclave",
      "ash_wasteland": "orin_conclave",
      "twilight_gate": "orin_conclave",
      "crystal_basin": "orin_conclave",
      "eastern_crag": "orin_conclave",
      "sunken_archive": "orin_conclave",
      "oracle_isle": "orin_conclave",
      "prism_bay": "orin_conclave",
      "silent_plateau": "orin_conclave"
    },
    "startLayout": {
      "vary": true,
      "note": "세 세력이 거의 동시에 상륙했다. 누가 대륙의 어느 쪽에 자리 잡았는지는 정해져 있지 않다. 세력마다 이어진 땅 한 덩어리, 거점 수는 원래 ±1(기본값). 꼭 가져야 하는 거점은 없다."
    },
    "heroes": [
      {
        "id": "virash",
        "name": "여왕 비라쉬",
        "title": "전술 지휘관 (Queen)",
        "race": "Zerg",
        "status": "Alive",
        "level": 1,
        "xp": 0,
        "nextXp": 100,
        "hp": 120,
        "armor": 0,
        "damage": 0,
        "avatar": "Q"
      },
      {
        "id": "krakk",
        "name": "추적자 크라크",
        "title": "선봉 돌격대장 (Hunter Killer)",
        "race": "Zerg",
        "status": "Alive",
        "level": 1,
        "xp": 0,
        "nextXp": 120,
        "hp": 160,
        "armor": 1,
        "damage": 20,
        "avatar": "H"
      }
    ],
    "briefingMedium": "video",
    "vocabulary": {
      "note": "브리핑 대사에 쓰는 세계관 어휘. use는 이 세계에 어울리는 말, avoid는 쓰지 않을 말(역사물·판타지 느낌).",
      "use": [
        "광구",
        "채굴권",
        "정제소",
        "베스핀 가스",
        "광맥 지대",
        "계약",
        "손익",
        "궤도 채굴선",
        "보급 일정",
        "군체",
        "포자",
        "점막",
        "균열",
        "봉인",
        "성소",
        "차원 관문",
        "구역",
        "교전",
        "증원",
        "탐지"
      ],
      "avoid": [
        "목을 베다",
        "군막",
        "장수",
        "성채",
        "봉화",
        "군량",
        "주공",
        "전하",
        "대왕",
        "병졸",
        "창칼",
        "화살",
        "말을 달리다",
        "진을 치다",
        "성문"
      ]
    },
    "briefingCast": {
      "note": "브리핑 화상 회의 등장 인물. adjutants는 플레이어 종족별 부관, factionMembers는 세력별 회의 인물(플레이어 세력이면 아군, 아니면 적). 설명은 SCENARIO.md와 docs/SCENARIO_GUIDE.md ⑪절.",
      "adjutants": {
        "Zerg": {
          "id": "vezruk",
          "name": "베즈룩",
          "title": "칼락스 군체 부관",
          "factionId": "kalax_brood",
          "relation": "subordinate",
          "playerTitle": "정신체",
          "playerAddress": "정신체님",
          "speechStyle": "충성스럽고 과장된 말투. 승전을 부풀려 칭송하고 적을 깔본다",
          "traits": [
            "fanatic_loyalist",
            "arrogant_blunderer"
          ],
          "speechRegister": "formal",
          "portraitUnitId": 42,
          "portraitUnit": "Overlord",
          "hqScene": "칼락스 군체의 메인 하이브"
        },
        "Terran": {
          "id": "nick_helion_3",
          "name": "닉 헬리온 3세",
          "title": "헬리온 개척단 총수",
          "factionId": "helion_syndicate",
          "relation": "superior",
          "playerTitle": "사령관",
          "playerAddress": "사령관",
          "speechStyle": "돈과 광맥 이야기만 하는 거만한 재벌 3세. 명령조로 짧게 말한다",
          "traits": [
            "overconfident_heir",
            "greedy_profiteer"
          ],
          "speechRegister": "informal",
          "registerNote": "누구에게나 반말. 돈줄을 쥔 사람 앞에서만 말끝을 누그러뜨린다",
          "portraitUnitId": 12,
          "portraitUnit": "Battlecruiser",
          "hqScene": "헬리온 개척단 궤도 채굴선 사령실"
        },
        "Protoss": {
          "id": "eiren",
          "name": "고위 전략관 에이렌",
          "title": "오린 수호회 고위 전략관",
          "factionId": "orin_conclave",
          "relation": "subordinate",
          "playerTitle": "집정관",
          "playerAddress": "집정관님",
          "speechStyle": "침착하고 절제된 존댓말. 균열의 위험을 늘 먼저 짚는다",
          "traits": [
            "cold_strategist",
            "sharp_analyst"
          ],
          "speechRegister": "formal",
          "registerNote": "적으로 나와도 차가운 존댓말을 지킨다",
          "portraitUnitId": 71,
          "portraitUnit": "Arbiter",
          "hqScene": "오린 수호회 봉인 성소"
        }
      },
      "factionMembers": {
        "kalax_brood": [
          {
            "id": "virash",
            "name": "여왕 비라쉬",
            "title": "칼락스 군체 전술 지휘관",
            "isLeader": true,
            "portraitUnitId": 45,
            "portraitUnit": "Queen",
            "speechStyle": "냉철하고 교활한 군체 전략가",
            "personality": "교활함, 먹잇감을 비웃음",
            "traits": [
              "cold_strategist",
              "mocking_trickster"
            ],
            "speechRegister": "informal",
            "registerNote": "아군일 때 정신체에게는 존댓말"
          },
          {
            "id": "krakk",
            "name": "추적자 크라크",
            "title": "칼락스 군체 선봉 척후장",
            "isLeader": true,
            "portraitUnitId": 38,
            "portraitUnit": "Hydralisk",
            "speechStyle": "날카롭고 짧은 사냥꾼의 말",
            "personality": "사냥 본능, 피에 굶주림",
            "traits": [
              "hungry_predator",
              "glory_seeker"
            ],
            "speechRegister": "informal"
          },
          {
            "id": "vorak",
            "name": "파쇄자 보라크",
            "title": "칼락스 군체 돌격 개체",
            "isLeader": false,
            "portraitUnitId": 39,
            "portraitUnit": "Ultralisk",
            "speechStyle": "낮고 짧은 위협",
            "personality": "저돌적, 압도적 위압감",
            "traits": [
              "reckless_hothead"
            ],
            "speechRegister": "informal"
          }
        ],
        "helion_syndicate": [
          {
            "id": "nick_helion_3",
            "name": "닉 헬리온 3세",
            "title": "헬리온 개척단 총수",
            "isLeader": false,
            "portraitUnitId": 12,
            "portraitUnit": "Battlecruiser",
            "speechStyle": "거만한 재벌 3세, 손해를 못 참는다",
            "personality": "오만함, 상대를 벌레·광신도로 깔봄",
            "traits": [
              "overconfident_heir",
              "greedy_profiteer"
            ],
            "speechRegister": "informal",
            "registerNote": "누구에게나 반말. 돈줄을 쥔 사람 앞에서만 말끝을 누그러뜨린다"
          },
          {
            "id": "marcus_van",
            "name": "사령관 마르쿠스 반",
            "title": "헬리온 개척단 야전 사령관",
            "isLeader": true,
            "portraitUnitId": 0,
            "portraitUnit": "Marine",
            "speechStyle": "현실적이고 거친 야전 사령관. 냉소적인 농담을 던진다",
            "personality": "거친 협박, 실리 우선",
            "traits": [
              "cynical_joker",
              "grizzled_mentor"
            ],
            "speechRegister": "informal",
            "registerNote": "닉 헬리온 3세에게만 존댓말"
          },
          {
            "id": "elsa_bron",
            "name": "보급 감독관 엘사 브론",
            "title": "헬리온 개척단 궤도 보급 감독관",
            "isLeader": false,
            "portraitUnitId": 9,
            "portraitUnit": "Science Vessel",
            "speechStyle": "숫자와 일정으로 말하는 사무적 말투",
            "personality": "냉소적, 손익 계산",
            "traits": [
              "pragmatic_merchant",
              "sharp_analyst"
            ],
            "speechRegister": "formal"
          }
        ],
        "orin_conclave": [
          {
            "id": "serael",
            "name": "집행관 세라엘",
            "title": "오린 수호회 집행관",
            "isLeader": true,
            "portraitUnitId": 65,
            "portraitUnit": "Zealot",
            "speechStyle": "단호하고 명예로운 전사",
            "personality": "엄격함, 명예를 내세운 최후 경고",
            "traits": [
              "honor_bound",
              "decisive_leader"
            ],
            "speechRegister": "informal",
            "registerNote": "예스러운 하라체. 아군일 때 집정관에게는 존댓말"
          },
          {
            "id": "theoran",
            "name": "고위 기사 테오란",
            "title": "오린 수호회 고위 기사",
            "isLeader": false,
            "portraitUnitId": 67,
            "portraitUnit": "High Templar",
            "speechStyle": "고풍스럽고 근엄한 말투",
            "personality": "고결함을 내세운 경고, 이 땅의 원래 주인이라는 자부심",
            "traits": [
              "ancient_sage",
              "proud_aristocrat"
            ],
            "speechRegister": "informal",
            "registerNote": "예스러운 하라체. 아군일 때 집정관에게는 존댓말"
          },
          {
            "id": "eiren",
            "name": "고위 전략관 에이렌",
            "title": "오린 수호회 고위 전략관",
            "isLeader": false,
            "portraitUnitId": 71,
            "portraitUnit": "Arbiter",
            "speechStyle": "침착하고 절제된 권위",
            "personality": "냉정한 계산, 상대의 무지를 지적",
            "traits": [
              "cold_strategist",
              "sharp_analyst"
            ],
            "speechRegister": "formal",
            "registerNote": "적으로 나와도 차가운 존댓말을 지킨다"
          }
        ]
      }
    },
    "bonuses": [
      "승리 시에만 다음 미션 진행 (패배 시 재도전)",
      "일반/야전 영웅 전사 시 미션 계속 진행",
      "전선 교전(리플레이 검증) + 생존 시 UNIx 스탯 강화"
    ],
    "routes": [
      [
        "kalax_core",
        "kalax_core_b"
      ],
      [
        "kalax_core_b",
        "crimson_hollow"
      ],
      [
        "kalax_core_b",
        "obsidian_ridge"
      ],
      [
        "kalax_core",
        "obsidian_ridge"
      ],
      [
        "kalax_core",
        "crimson_hollow"
      ],
      [
        "kalax_core",
        "west_isle"
      ],
      [
        "kalax_core",
        "spore_marsh"
      ],
      [
        "spore_marsh",
        "west_isle"
      ],
      [
        "spore_marsh",
        "acid_delta"
      ],
      [
        "spore_marsh",
        "venom_coast"
      ],
      [
        "spore_marsh",
        "obsidian_ridge"
      ],
      [
        "venom_coast",
        "acid_delta"
      ],
      [
        "venom_coast",
        "nw_atoll"
      ],
      [
        "acid_delta",
        "north_basin"
      ],
      [
        "acid_delta",
        "mining_sector_a"
      ],
      [
        "acid_delta",
        "nw_atoll"
      ],
      [
        "obsidian_ridge",
        "north_basin"
      ],
      [
        "obsidian_ridge",
        "mining_sector_a"
      ],
      [
        "obsidian_ridge",
        "brood_basin"
      ],
      [
        "obsidian_ridge",
        "khaydarin_vein"
      ],
      [
        "crimson_hollow",
        "brood_basin"
      ],
      [
        "crimson_hollow",
        "sunken_archive"
      ],
      [
        "brood_basin",
        "khaydarin_vein"
      ],
      [
        "brood_basin",
        "sunken_archive"
      ],
      [
        "nw_atoll",
        "rust_mesa"
      ],
      [
        "nw_atoll",
        "north_basin"
      ],
      [
        "rust_mesa",
        "north_basin"
      ],
      [
        "rust_mesa",
        "iron_plateau"
      ],
      [
        "north_basin",
        "north_basin_b"
      ],
      [
        "north_basin_b",
        "mining_sector_a"
      ],
      [
        "north_basin",
        "iron_plateau"
      ],
      [
        "north_basin",
        "mining_sector_a"
      ],
      [
        "iron_plateau",
        "iron_plateau_b"
      ],
      [
        "iron_plateau_b",
        "orbital_ring"
      ],
      [
        "iron_plateau",
        "orbital_ring"
      ],
      [
        "iron_plateau",
        "mining_sector_a"
      ],
      [
        "mining_sector_a",
        "cinder_pass"
      ],
      [
        "mining_sector_a",
        "orbital_ring"
      ],
      [
        "mining_sector_a",
        "khaydarin_vein"
      ],
      [
        "orbital_ring",
        "cinder_pass"
      ],
      [
        "orbital_ring",
        "helix_spire"
      ],
      [
        "cinder_pass",
        "helix_spire"
      ],
      [
        "cinder_pass",
        "equator_jungle"
      ],
      [
        "cinder_pass",
        "khaydarin_vein"
      ],
      [
        "helix_spire",
        "north_bastion"
      ],
      [
        "helix_spire",
        "ash_wasteland"
      ],
      [
        "helix_spire",
        "equator_jungle"
      ],
      [
        "north_bastion",
        "ash_wasteland"
      ],
      [
        "khaydarin_vein",
        "equator_jungle"
      ],
      [
        "khaydarin_vein",
        "silent_plateau"
      ],
      [
        "equator_jungle",
        "twilight_gate"
      ],
      [
        "equator_jungle",
        "crystal_basin"
      ],
      [
        "equator_jungle",
        "silent_plateau"
      ],
      [
        "twilight_gate",
        "twilight_gate_b"
      ],
      [
        "twilight_gate_b",
        "eastern_crag"
      ],
      [
        "twilight_gate",
        "ash_wasteland"
      ],
      [
        "twilight_gate",
        "crystal_basin"
      ],
      [
        "twilight_gate",
        "eastern_crag"
      ],
      [
        "ash_wasteland",
        "prism_bay"
      ],
      [
        "ash_wasteland",
        "eastern_crag"
      ],
      [
        "prism_bay",
        "eastern_crag"
      ],
      [
        "prism_bay",
        "oracle_isle"
      ],
      [
        "eastern_crag",
        "oracle_isle"
      ],
      [
        "eastern_crag",
        "south_vanguard"
      ],
      [
        "oracle_isle",
        "south_vanguard"
      ],
      [
        "sunken_archive",
        "silent_plateau"
      ],
      [
        "sunken_archive",
        "crystal_basin"
      ],
      [
        "silent_plateau",
        "crystal_basin"
      ],
      [
        "crystal_basin",
        "south_vanguard"
      ]
    ],
    "nodes": [
      {
        "id": "kalax_core",
        "regionId": "kalax_core",
        "name": "남서 균열 분지",
        "lon": 22.5,
        "lat": 18.8,
        "owner": "kalax_brood",
        "tileset": "Twilight",
        "mission": "핵심 분지",
        "strength": "보통",
        "brief": "유기물과 고농도 베스핀 가스가 지하 균열에서 끊임없이 분출되는 남서부 핵심 분지입니다. 행성 남부 전역으로 이어지는 지하 굴착망과 생체 보급의 중추적 가치를 지닙니다.",
        "isIsland": false,
        "strategicTags": [
          "capital"
        ]
      },
      {
        "id": "kalax_core_b",
        "regionId": "kalax_core",
        "name": "남서 계단 암반",
        "lon": 25,
        "lat": 17.2,
        "owner": "kalax_brood",
        "tileset": "Twilight",
        "mission": "외곽 관문",
        "strength": "보통",
        "brief": "남서 균열 분지의 동쪽 진입로를 감싸는 계단식 암반 지대입니다. 좁은 협곡과 천연 방벽이 겹쳐 있어 남서부 내륙을 지키는 관문 역할을 합니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "spore_marsh",
        "regionId": "spore_marsh",
        "name": "포자 늪지",
        "lon": 14.6,
        "lat": 28.4,
        "owner": "kalax_brood",
        "tileset": "Twilight",
        "mission": "전선",
        "strength": "보통",
        "brief": "짙은 포자 안개와 발광 습지가 끝없이 펼쳐진 서부 저지대입니다. 탐지 장비의 시야가 극도로 제한되어 은밀한 기동로로 높은 전술적 가치를 지닙니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "obsidian_ridge",
        "regionId": "obsidian_ridge",
        "name": "흑요석 능선",
        "lon": 28.1,
        "lat": 25.7,
        "owner": "kalax_brood",
        "tileset": "Twilight",
        "mission": "전진 고지",
        "strength": "보통",
        "brief": "화산 유리질 암석이 날카롭게 솟은 중서부 고지대 능선입니다. 북부 분지와 남서부 평야를 동시에 내려다보는 천연 관측 요충지입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "crimson_hollow",
        "regionId": "crimson_hollow",
        "name": "붉은 분화구",
        "lon": 34.9,
        "lat": 14.5,
        "owner": "kalax_brood",
        "tileset": "Ashworld",
        "mission": "채취 거점",
        "strength": "보통",
        "brief": "활화산 지열이 끓어오르는 남부 대형 분화구 지대입니다. 고순도 광물과 희귀 동위원소가 밀집해 장기전을 지탱하는 핵심 자원고로 꼽힙니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "acid_delta",
        "regionId": "acid_delta",
        "name": "산성 삼각주",
        "lon": 20.2,
        "lat": 37.1,
        "owner": "kalax_brood",
        "tileset": "Ashworld",
        "mission": "접경지",
        "strength": "보통",
        "brief": "부식성 화학 하천이 여러 갈래로 갈라지며 형성된 험준한 삼각주입니다. 북서부와 남서부를 잇는 유일한 육상 연결 통로로 전략적 중요도가 높습니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "venom_coast",
        "regionId": "venom_coast",
        "name": "맹독 해안",
        "lon": 11.3,
        "lat": 37.6,
        "owner": "kalax_brood",
        "tileset": "Ashworld",
        "mission": "외곽 거점",
        "strength": "보통",
        "brief": "유독성 간헐천과 가파른 현무암 절벽이 이어지는 서부 외곽 해안지대입니다. 서쪽 해상 우회로와 측면 감시망을 통제하는 전초 가치의 땅입니다.",
        "isIsland": false,
        "strategicTags": [
          "port"
        ]
      },
      {
        "id": "brood_basin",
        "regionId": "brood_basin",
        "name": "부화 분지",
        "lon": 39.5,
        "lat": 20.9,
        "owner": "kalax_brood",
        "tileset": "Twilight",
        "mission": "증원 거점",
        "strength": "높음",
        "brief": "사방이 완만한 구릉으로 둘러싸인 중남부의 광활한 내륙 분지입니다. 다수의 수송로가 교차해 대병력이 집결하고 재보급하기에 최적의 입지를 갖춥니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "west_isle",
        "regionId": "west_isle",
        "name": "서부 포자섬",
        "lon": 11.9,
        "lat": 19.5,
        "owner": "kalax_brood",
        "tileset": "Twilight",
        "mission": "고립 거점",
        "strength": "보통",
        "brief": "남서부 해역 너머에 홀로 떠 있는 외딴 군도 거점입니다. 육지와 격리되어 방어에 유리하며, 서해안 공중·해상 보급로를 감시하는 데 핵심적입니다.",
        "isIsland": true,
        "strategicTags": [
          "island",
          "port"
        ]
      },
      {
        "id": "south_vanguard",
        "regionId": "south_vanguard",
        "name": "남동 해안 절벽",
        "lon": 72.7,
        "lat": 19.4,
        "owner": "kalax_brood",
        "tileset": "Twilight",
        "mission": "보조 목표",
        "strength": "보통",
        "brief": "남동부 해안 절벽 위에 홀로 솟은 고지입니다. 동부 내륙의 배후를 찌를 수 있는 몇 안 되는 남쪽 발판이라 전략 가치가 높습니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "north_basin",
        "regionId": "north_basin",
        "name": "북부 황혼 분지",
        "lon": 24.9,
        "lat": 45.8,
        "owner": "helion_syndicate",
        "flashpoint": true,
        "tileset": "Twilight",
        "mission": "강하 평원",
        "strength": "중간",
        "file": "EP01_M01_TwilightLanding.scx",
        "brief": "평탄한 고원과 안정적인 대기층을 지닌 북서부 대표 강하 평원입니다. 궤도 수송선 착륙과 초기 기지 건설에 가장 적합한 타로스-IV 북부의 관문입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "north_basin_b",
        "regionId": "north_basin",
        "name": "황혼 전초지",
        "lon": 27.2,
        "lat": 43.2,
        "owner": "helion_syndicate",
        "tileset": "Twilight",
        "mission": "전초지",
        "strength": "보통",
        "brief": "북부 황혼 분지의 남쪽 고갯길에 자리한 중계 요새 구역입니다. 북부 평원과 중부 채굴 지대를 잇는 주요 군수 도로가 이곳을 관통합니다.",
        "isIsland": false,
        "strategicTags": [
          "resource",
          "choke"
        ]
      },
      {
        "id": "iron_plateau",
        "regionId": "iron_plateau",
        "name": "강철 고원",
        "lon": 35.4,
        "lat": 47,
        "owner": "helion_syndicate",
        "tileset": "Badlands",
        "mission": "방어 고원",
        "strength": "높음",
        "brief": "철광석 함량이 높은 암반으로 이루어진 북부 중앙의 천연 고지대입니다. 사방이 탁 트인 고지 지형 덕분에 북부 방어선 전체의 지휘 통제 거점으로 평가받습니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "iron_plateau_b",
        "regionId": "iron_plateau",
        "name": "고원 보급기지",
        "lon": 38.2,
        "lat": 45.2,
        "owner": "helion_syndicate",
        "tileset": "Badlands",
        "mission": "보급 기지",
        "strength": "보통",
        "brief": "강철 고원 동남쪽 경사면에 건설된 대형 병참·정비 단지입니다. 북부 전역으로 탄약, 연료, 수리 부품을 분배하는 핵심 물류 허브입니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "orbital_ring",
        "regionId": "orbital_ring",
        "name": "폴 스타 궤도 항만",
        "lon": 48.8,
        "lat": 45.7,
        "owner": "helion_syndicate",
        "tileset": "Space Platform",
        "mission": "항만 거점",
        "strength": "높음",
        "brief": "행성 정지궤도 엘리베이터와 지상 수송망이 직결되는 초대형 우주 항만입니다. 행성 외부 증원과 전역 공중 기동력을 좌우하는 최고급 전략 시설입니다.",
        "isIsland": false,
        "strategicTags": [
          "capital",
          "port"
        ]
      },
      {
        "id": "mining_sector_a",
        "regionId": "mining_sector_a",
        "name": "제1 채굴 구역",
        "lon": 33.5,
        "lat": 36.2,
        "owner": "helion_syndicate",
        "tileset": "Badlands",
        "mission": "자원 요충",
        "strength": "높음",
        "brief": "타로스-IV에서 가장 풍부한 미네랄 노천광과 베스핀 간헐천이 공존하는 산업 심장부입니다. 행성 전역의 군수 경제력을 결정짓는 핵심 자원지입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource",
          "capital"
        ]
      },
      {
        "id": "cinder_pass",
        "regionId": "cinder_pass",
        "name": "잿불 회랑",
        "lon": 46.4,
        "lat": 36.4,
        "owner": "helion_syndicate",
        "tileset": "Badlands",
        "mission": "회랑 요충",
        "strength": "높음",
        "brief": "화산재 협곡 사이로 뚫린 행성 중앙의 좁은 대륙 관통로입니다. 북부·서부·동부를 모두 잇는 십자로 지형이라 지정학적 가치가 매우 높습니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "helix_spire",
        "regionId": "helix_spire",
        "name": "헬릭스 첨탑",
        "lon": 59,
        "lat": 44.6,
        "owner": "helion_syndicate",
        "tileset": "Space Platform",
        "mission": "북동 관문",
        "strength": "높음",
        "brief": "행성 전역의 장거리 통신과 레이더 감시망을 중계하는 고고도 나선형 송신탑입니다. 정보전과 북동부 회랑 감시의 중심지 역할을 합니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "rust_mesa",
        "regionId": "rust_mesa",
        "name": "녹슨 메사",
        "lon": 24.2,
        "lat": 51.5,
        "owner": "helion_syndicate",
        "tileset": "Badlands",
        "mission": "외곽 기지",
        "strength": "보통",
        "brief": "붉게 산화된 철광 절벽 위에 세워진 북서부 최외곽 산업 평원입니다. 천연 절벽이 사방을 둘러싸고 있어 안정적인 후방 생산 거점으로 손꼽힙니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "nw_atoll",
        "regionId": "nw_atoll",
        "name": "북서 환초",
        "lon": 13.7,
        "lat": 48.4,
        "owner": "helion_syndicate",
        "tileset": "Badlands",
        "mission": "해안 기지",
        "strength": "보통",
        "brief": "북서 해역에 고리 모양으로 형성된 산호·암반 환초 지대입니다. 해안 방어와 서북부 해상 수송로의 안전을 책임지는 전략적 관문입니다.",
        "isIsland": true,
        "strategicTags": [
          "island",
          "port",
          "choke"
        ]
      },
      {
        "id": "north_bastion",
        "regionId": "north_bastion",
        "name": "북부 요새",
        "lon": 68.6,
        "lat": 48.6,
        "owner": "helion_syndicate",
        "tileset": "Space Platform",
        "mission": "최전방 요새",
        "strength": "매우 높음",
        "brief": "북동쪽 극지 경계에 건설된 중장갑 복합 방어 성채입니다. 동부 대륙의 북쪽 배후로 진입할 수 있는 핵심 요충지입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "equator_jungle",
        "regionId": "equator_jungle",
        "name": "적도 정글 분지",
        "lon": 55.6,
        "lat": 30.4,
        "owner": "orin_conclave",
        "tileset": "Jungle",
        "mission": "미개척",
        "strength": "높음",
        "brief": "거대 외계 수목과 깊은 협곡이 얽힌 적도 한복판의 밀림 지대입니다. 지형이 복잡하고 은폐처가 많아 중부와 동부를 가르는 천연 완충지대 역할을 합니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "khaydarin_vein",
        "regionId": "khaydarin_vein",
        "name": "케이다린 광맥",
        "lon": 44.8,
        "lat": 26.8,
        "owner": "orin_conclave",
        "tileset": "Twilight",
        "mission": "광맥 분쟁지",
        "strength": "높음",
        "brief": "강력한 사이오닉 공명을 일으키는 고순도 케이다린 수정이 지표면까지 드러난 희귀 광맥지입니다. 기술과 에너지 패권을 좌우하는 행성 최고의 분쟁 요지입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "ash_wasteland",
        "regionId": "ash_wasteland",
        "name": "잿빛 황무지",
        "lon": 73.7,
        "lat": 39.1,
        "owner": "orin_conclave",
        "tileset": "Badlands",
        "mission": "미개척",
        "strength": "매우 높음",
        "brief": "오래전 궤도 폭격의 흔적이 남은 동북부의 광활한 화산재 평원입니다. 장애물이 적어 대규모 기갑·공중 부대가 전개하기 좋은 개활지입니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "twilight_gate",
        "regionId": "twilight_gate",
        "name": "황혼 관문",
        "lon": 65.5,
        "lat": 31.2,
        "owner": "orin_conclave",
        "tileset": "Twilight",
        "mission": "요새 후보",
        "strength": "매우 높음",
        "brief": "고대 수정 첨탑과 겹겹의 방벽이 협곡을 가로막는 동부 대륙의 핵심 관문입니다. 동부 내륙 전역으로 통하는 대동맥을 장악하는 요새 지대입니다.",
        "isIsland": false,
        "strategicTags": [
          "capital",
          "choke"
        ]
      },
      {
        "id": "twilight_gate_b",
        "regionId": "twilight_gate",
        "name": "동부 성문",
        "lon": 68.8,
        "lat": 33.4,
        "owner": "orin_conclave",
        "tileset": "Twilight",
        "mission": "성문 요새",
        "strength": "높음",
        "brief": "황혼 관문 동쪽 측면을 보완하는 이중 방어 성문과 감시 회랑입니다. 동부 핵심 지대와 해안 요충을 잇는 군사 교통의 요지입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "crystal_basin",
        "regionId": "crystal_basin",
        "name": "수정 분지",
        "lon": 62.4,
        "lat": 23.8,
        "owner": "orin_conclave",
        "tileset": "Ice",
        "mission": "방어선",
        "strength": "높음",
        "brief": "빙하와 수정 지층이 뒤섞여 푸른 빛을 발하는 남동부 내륙 분지입니다. 풍부한 수정 에너지와 견고한 천연 지형 덕분에 남동부 방어의 핵심축을 이룹니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "eastern_crag",
        "regionId": "eastern_crag",
        "name": "동부 단애",
        "lon": 80.3,
        "lat": 29.2,
        "owner": "orin_conclave",
        "tileset": "Twilight",
        "mission": "절벽 요새",
        "strength": "높음",
        "brief": "동쪽 바다를 향해 깎아지른 듯 솟은 거대 해안 절벽 지대입니다. 동부 해역의 공중·해상 접근로를 한눈에 통제하는 천혜의 감시 거점입니다.",
        "isIsland": false,
        "strategicTags": [
          "port",
          "choke"
        ]
      },
      {
        "id": "sunken_archive",
        "regionId": "sunken_archive",
        "name": "침잠 기록보관소",
        "lon": 50.5,
        "lat": 9.1,
        "owner": "orin_conclave",
        "tileset": "Installation",
        "mission": "유적 구역",
        "strength": "보통",
        "brief": "남부 해저 지각 융기로 드러난 고대 젤나가 계통 지하 연구 시설입니다. 미지의 성간 데이터와 고대 유물이 잠들어 있어 학술·전략적 가치가 막대합니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "oracle_isle",
        "regionId": "oracle_isle",
        "name": "신탁의 섬",
        "lon": 86.1,
        "lat": 23.8,
        "owner": "orin_conclave",
        "tileset": "Twilight",
        "mission": "외곽 섬",
        "strength": "높음",
        "brief": "동쪽 외해에 자리한 신비로운 수정 성소 섬입니다. 해상 요새로서 방어력이 뛰어나며 동부 최외곽 차원 관문 역할을 수행합니다.",
        "isIsland": true,
        "strategicTags": [
          "island",
          "port",
          "choke"
        ]
      },
      {
        "id": "prism_bay",
        "regionId": "prism_bay",
        "name": "프리즘 만",
        "lon": 86.3,
        "lat": 36.7,
        "owner": "orin_conclave",
        "tileset": "Ice",
        "mission": "해안 요충",
        "strength": "높음",
        "brief": "빙결 해안과 수정 암초가 빛을 굴절시키는 동북부의 천연 양항입니다. 동부 함대의 보급선과 극지 항로를 연결하는 해군 거점입니다.",
        "isIsland": false,
        "strategicTags": [
          "port"
        ]
      },
      {
        "id": "silent_plateau",
        "regionId": "silent_plateau",
        "name": "침묵의 고원",
        "lon": 61.1,
        "lat": 18.2,
        "owner": "orin_conclave",
        "tileset": "Twilight",
        "mission": "중남부 고원",
        "strength": "보통",
        "brief": "대기 음파가 기이하게 흡수되는 중남부의 정적 고원지대입니다. 침잠 기록보관소와 수정 분지 사이의 고지 연결망을 장악하는 전략 요충지입니다.",
        "isIsland": false,
        "strategicTags": []
      }
    ],
    "mapBackdrop": {
      "type": "geojson",
      "geoKey": "taros",
      "bounds": {
        "minLon": 2,
        "maxLon": 96,
        "minLat": 2,
        "maxLat": 58
      }
    },
    "history": [],
    "raceStorylines": {
      "Zerg": {
        "goalShort": "타로스-IV 대륙 침식 및 발카리온 성역 군체 패권 확립",
        "endingTitle": "{planet} {continent} 정복 완료",
        "endingDesc": "칼락스 군체가 {planet}의 {continent} 전역을 완전히 장악하며 대륙 전쟁을 종결지었습니다.",
        "endingTitleEn": "{planet} ({continent}) Conquered!",
        "endingDescEn": "The Kalax Brood has secured total dominance over the {continent} on {planet}."
      },
      "Terran": {
        "goalShort": "혼합 광맥 독점 및 타로스-IV 대륙 장악",
        "endingTitle": "{planet} {continent} 정복 완료",
        "endingDesc": "헬리온 개척단이 {planet}의 {continent} 전역을 완전히 장악하며 대륙 전쟁을 종결지었습니다.",
        "endingTitleEn": "{planet} ({continent}) Conquered!",
        "endingDescEn": "The Helion Syndicate has secured total dominance over the {continent} on {planet}."
      },
      "Protoss": {
        "goalShort": "고대 균열 봉인 및 타로스-IV 대륙 정화 완료",
        "endingTitle": "{planet} {continent} 정복 완료",
        "endingDesc": "오린 수호회가 {planet}의 {continent} 전역을 완전히 장악하며 대륙 전쟁을 종결지었습니다.",
        "endingTitleEn": "{planet} ({continent}) Conquered!",
        "endingDescEn": "The Orin Conclave has secured total dominance over the {continent} on {planet}."
      }
    },
    "diplomacyDefaults": [
      {
        "factionA": "helion_syndicate",
        "factionB": "kalax_brood",
        "trust": -65,
        "status": "Hostile",
        "note": "광맥 지대를 둘러싼 전면 교전 중"
      },
      {
        "factionA": "helion_syndicate",
        "factionB": "orin_conclave",
        "trust": -15,
        "status": "Tense",
        "note": "케이다린 광맥 채굴권과 봉인 정책을 두고 대립"
      },
      {
        "factionA": "kalax_brood",
        "factionB": "orin_conclave",
        "trust": -70,
        "status": "Hostile",
        "note": "고대 균열 오염을 둘러싼 사생결단 대립"
      }
    ],
    "sectorName": "변방 항성계",
    "sectorNameEn": "Frontier System",
    "planetName": "타로스-IV",
    "planetNameEn": "Taros-IV",
    "continents": [
      "황혼 균열 대륙"
    ],
    "continentsEn": [
      "Twilight Rift Continent"
    ]
  },
  {
    "id": "valkarion_sector",
    "kind": "generative",
    "chronicleCalendar": {
      "era": "성력",
      "startDate": "2542-07-19",
      "stepDays": 21
    },
    "author": "Jaewon Song · Co-developed with Gemini",
    "name": "발카리온 섹터 정복전",
    "subtitle": "",
    "badge": "",
    "status": "active",
    "order": 2,
    "arc": "발카리온 섹터 · 오리온-IX (제1대륙: 여명 협곡 대륙)",
    "missionCountOptions": [
      "infinite"
    ],
    "description": "알려진 은하 항로에서 약 1만 광년 떨어진 미개척 우주 권역 '발카리온 섹터'. 생명체가 거주 가능한 13개 행성과 행성당 1~8개 대륙을 무대로, 한 대륙을 평정하면 다음 대륙과 다음 행성으로 끝없이 뻗어 나가는 광활한 성간 정복 대장정입니다.",
    "playerFactionId": "valk_terran",
    "factions": [
      {
        "id": "valk_terran",
        "name": "발카리온 성간 함대",
        "race": "Terran",
        "color": "#3b82f6",
        "power": 40,
        "status": "궤도 강하 완료",
        "leader": "제독 이안 크로스",
        "doctrine": "기동 함대·궤도 포격·병참 확장 — 13개 행성의 항로 거점과 자원 대륙을 연쇄 확보하여 섹터 패권을 구축합니다.",
        "finalGoal": "발카리온 섹터의 모든 저항 세력을 제압하고 13개 거주 행성의 성간 항로를 통합",
        "playerCharacter": {
          "id": "player_vask",
          "name": "엘런 바스크",
          "title": "사령관",
          "identity": "크로스 제독 휘하에서 행성 강하 작전을 맡은 지상군 사령관",
          "portraitUnitId": 0,
          "portraitUnit": "Marine",
          "addressForms": [
            "사령관"
          ],
          "addressNote": "존댓말을 쓰는 인물은 직책 뒤에 \"님\"을 붙인다(예: 정신체님). 반말을 쓰는 상관·적은 붙이지 않는다. 이름이나 성으로는 부르지 않는다."
        },
        "fieldHero": {
          "name": "강하 중사 브렌 하로",
          "title": "발카리온 성간 함대 궤도 강하 돌격대장"
        }
      },
      {
        "id": "valk_zerg",
        "name": "심연 포식 군체",
        "race": "Zerg",
        "color": "#a855f7",
        "power": 40,
        "status": "포자 강하 완료",
        "leader": "여왕 아라크니스",
        "doctrine": "초고속 증식·대륙 침식·궤도 포자 살포 — 한 대륙의 생체 자원을 흡수한 뒤 즉시 인접 대륙과 행성으로 번식합니다.",
        "finalGoal": "발카리온 섹터 13개 행성 전체를 심연 포식 군체의 생체권으로 동화",
        "playerCharacter": {
          "id": "player_nexar",
          "name": "넥사르",
          "title": "정신체",
          "identity": "오르쿠스가 새 대륙을 삼키라고 내려보낸 어린 정신체",
          "portraitUnitId": 46,
          "portraitUnit": "Defiler",
          "addressForms": [
            "정신체"
          ],
          "addressNote": "존댓말을 쓰는 인물은 직책 뒤에 \"님\"을 붙인다(예: 정신체님). 반말을 쓰는 상관·적은 붙이지 않는다. 이름이나 성으로는 부르지 않는다."
        },
        "fieldHero": {
          "name": "갈퀴손 비렉",
          "title": "심연 포식 군체 선봉 사냥 개체"
        }
      },
      {
        "id": "valk_protoss",
        "name": "아스트라 성단 원정대",
        "race": "Protoss",
        "color": "#f59e0b",
        "power": 40,
        "status": "차원 관문 전개",
        "leader": "집행관 제라디스",
        "doctrine": "정예 차원 강습·고대 성단 유적 수호 — 발카리온 섹터 전역에 흩어진 고대 성간 관문을 장악하고 질서를 확립합니다.",
        "finalGoal": "발카리온 섹터 13개 행성의 차원 관문망을 장악하고 성단 질서를 확립",
        "playerCharacter": {
          "id": "player_isanther",
          "name": "이산테르",
          "title": "집정관",
          "identity": "제라디스 휘하에서 고대 관문을 되찾는 원정 선봉을 맡은 젊은 집정관",
          "portraitUnitId": 65,
          "portraitUnit": "Zealot",
          "addressForms": [
            "집정관"
          ],
          "addressNote": "존댓말을 쓰는 인물은 직책 뒤에 \"님\"을 붙인다(예: 정신체님). 반말을 쓰는 상관·적은 붙이지 않는다. 이름이나 성으로는 부르지 않는다."
        },
        "fieldHero": {
          "name": "선봉 기사 칼레온",
          "title": "아스트라 성단 원정대 선봉 기사"
        }
      }
    ],
    "traitorFactions": [
      {
        "id": "valk_black_pennant",
        "race": "Terran",
        "splitFrom": "valk_terran",
        "kind": "rebel",
        "name": "흑기 이탈 함대",
        "nameEn": "Black Pennant Fleet",
        "color": "#ef4444",
        "emblem": "검은 삼각기",
        "summary": "성간 함대의 보급이 끊긴 틈에 함선 여러 척을 끌고 달아난 이탈 함대다. 항로를 막고 통행세를 걷는 해적 군벌이 되었다.",
        "summaryEn": "A fleet that fled with several warships when the Interstellar Fleet lost its supply lines, now a pirate warlord taxing the space lanes.",
        "motive": "함대의 항로 거점을 빼앗아 섹터의 길목을 자기 것으로 만들려 한다.",
        "alliesWith": [
          "valk_protoss"
        ],
        "allianceNote": "아스트라 원정대가 고대 관문 좌표를 대가로 흑기 함대를 고용했다.",
        "earliestPhase": "mid",
        "leader": {
          "id": "seva_rowan",
          "name": "이탈 함장 세바 로운",
          "title": "흑기 이탈 함대 함장",
          "isLeader": true,
          "portraitUnitId": 58,
          "portraitUnit": "Valkyrie",
          "speechStyle": "능글맞고 가벼운 말투. 옛 동료를 비웃으며 거래를 건다",
          "traits": [
            "cunning_opportunist",
            "gambler_bold"
          ],
          "speechRegister": "informal"
        }
      },
      {
        "id": "valk_chained_brood",
        "race": "Zerg",
        "splitFrom": "valk_zerg",
        "kind": "brainwashed",
        "name": "사슬 군체",
        "nameEn": "Chained Brood",
        "color": "#84cc16",
        "emblem": "신경 제어관이 박힌 갑각",
        "summary": "성간 함대의 생체 병기 연구소가 신경 제어 장치로 길들인 심연 포식 군체의 한 무리다. 연구소의 명령대로 옛 군체를 사냥한다.",
        "summaryEn": "A brood of the Abyssal Devourer Swarm tamed by the Fleet bioweapons lab with neural control implants. It hunts its old swarm on command.",
        "motive": "제어 장치가 정한 목표, 곧 심연 포식 군체의 번식지를 먼저 친다.",
        "alliesWith": [
          "valk_terran"
        ],
        "allianceNote": "성간 함대가 사슬 군체를 앞세워 함께 공격한다.",
        "earliestPhase": "mid",
        "leader": {
          "id": "varna",
          "name": "통제 여왕 바르나",
          "title": "사슬 군체 통제 개체",
          "isLeader": true,
          "portraitUnitId": 45,
          "portraitUnit": "Queen",
          "speechStyle": "감정 없는 보고서 말투의 존댓말. 가끔 제어 장치의 경고음이 섞인다",
          "traits": [
            "cold_machine",
            "stoic_silent"
          ],
          "speechRegister": "formal"
        }
      },
      {
        "id": "valk_gate_purists",
        "race": "Protoss",
        "splitFrom": "valk_protoss",
        "kind": "cult",
        "name": "관문 순혈회",
        "nameEn": "Gate Purists",
        "color": "#06b6d4",
        "emblem": "닫힌 관문 위의 흰 눈",
        "summary": "고대 관문은 옛 선조만의 것이며 누구도 손대선 안 된다고 믿는 원정대 안의 광신도 집단이다. 관문을 쓰는 자는 같은 종족이라도 처단한다.",
        "summaryEn": "Zealots within the Astra Expedition who hold that the ancient gates belong to the ancestors alone, and punish anyone who uses them, even their own.",
        "motive": "원정대가 연 관문을 다시 닫고 관문을 쓴 자들을 벌하려 한다.",
        "alliesWith": [
          "valk_zerg"
        ],
        "allianceNote": "순혈회는 군체를 관문을 더럽힌 자들에게 내린 벌로 여겨 원정대의 방어선을 열어 준다.",
        "earliestPhase": "mid",
        "leader": {
          "id": "teresian",
          "name": "순혈 예언자 테레시안",
          "title": "관문 순혈회 예언자",
          "isLeader": true,
          "portraitUnitId": 63,
          "portraitUnit": "Dark Archon",
          "speechStyle": "차갑고 단호한 존댓말. 선조의 이름으로 판결하듯 말한다",
          "traits": [
            "zealous_believer",
            "proud_aristocrat"
          ],
          "speechRegister": "formal"
        }
      }
    ],
    "territoryMap": {
      "kalax_core": "valk_terran",
      "spore_marsh": "valk_terran",
      "obsidian_ridge": "valk_terran",
      "crimson_hollow": "valk_terran",
      "acid_delta": "valk_terran",
      "venom_coast": "valk_terran",
      "brood_basin": "valk_terran",
      "west_isle": "valk_terran",
      "south_vanguard": "valk_terran",
      "north_basin": "valk_protoss",
      "iron_plateau": "valk_protoss",
      "orbital_ring": "valk_protoss",
      "mining_sector_a": "valk_protoss",
      "cinder_pass": "valk_protoss",
      "helix_spire": "valk_protoss",
      "rust_mesa": "valk_protoss",
      "nw_atoll": "valk_protoss",
      "north_bastion": "valk_protoss",
      "equator_jungle": "valk_zerg",
      "khaydarin_vein": "valk_zerg",
      "ash_wasteland": "valk_zerg",
      "twilight_gate": "valk_zerg",
      "crystal_basin": "valk_zerg",
      "eastern_crag": "valk_zerg",
      "sunken_archive": "valk_zerg",
      "oracle_isle": "valk_zerg",
      "prism_bay": "valk_zerg",
      "silent_plateau": "valk_zerg"
    },
    "startLayout": {
      "vary": true,
      "note": "세 세력 모두 궤도에서 내려왔다. 대륙마다 누가 어느 땅에 내려앉았는지는 정해져 있지 않다. 세력마다 이어진 땅 한 덩어리, 거점 수는 그 대륙의 원래 ±1(기본값). 꼭 가져야 하는 거점은 없다."
    },
    "heroes": [
      {
        "id": "cross",
        "name": "제독 이안 크로스",
        "title": "성간 함대 지휘관 (Battlecruiser)",
        "race": "Terran",
        "status": "Alive",
        "level": 1,
        "xp": 0,
        "nextXp": 120,
        "hp": 500,
        "armor": 3,
        "damage": 25,
        "avatar": "B"
      },
      {
        "id": "araknis",
        "name": "여왕 아라크니스",
        "title": "심연 군체 모체 (Queen)",
        "race": "Zerg",
        "status": "Alive",
        "level": 1,
        "xp": 0,
        "nextXp": 100,
        "hp": 140,
        "armor": 1,
        "damage": 0,
        "avatar": "Q"
      },
      {
        "id": "zeradis",
        "name": "집행관 제라디스",
        "title": "아스트라 원정 지휘관 (Archon)",
        "race": "Protoss",
        "status": "Alive",
        "level": 1,
        "xp": 0,
        "nextXp": 120,
        "hp": 360,
        "armor": 1,
        "damage": 30,
        "avatar": "A"
      }
    ],
    "briefingMedium": "video",
    "vocabulary": {
      "note": "브리핑 대사에 쓰는 세계관 어휘. use는 이 세계에 어울리는 말, avoid는 쓰지 않을 말(역사물·판타지 느낌).",
      "use": [
        "강하",
        "강하선",
        "궤도 지원",
        "궤도 포격",
        "함대",
        "기함",
        "함교",
        "교전 수칙",
        "구역",
        "항로",
        "보급선",
        "착륙장",
        "지상군",
        "센서",
        "스캔",
        "통신망",
        "섹터",
        "대륙",
        "행성",
        "포자 살포",
        "번식",
        "고대 관문",
        "원정대"
      ],
      "avoid": [
        "목을 베다",
        "군막",
        "장수",
        "성채",
        "봉화",
        "군량",
        "주공",
        "전하",
        "대왕",
        "병졸",
        "창칼",
        "화살",
        "말을 달리다",
        "진을 치다",
        "성문"
      ]
    },
    "briefingCast": {
      "note": "브리핑 화상 회의 등장 인물. adjutants는 플레이어 종족별 부관, factionMembers는 세력별 회의 인물(플레이어 세력이면 아군, 아니면 적). 설명은 SCENARIO.md와 docs/SCENARIO_GUIDE.md ⑪절.",
      "adjutants": {
        "Terran": {
          "id": "ria_morel",
          "name": "리아 모렐 중위",
          "title": "발카리온 성간 함대 함교 부관",
          "factionId": "valk_terran",
          "relation": "subordinate",
          "playerTitle": "사령관",
          "playerAddress": "사령관님",
          "speechStyle": "빠르고 또렷한 군대식 보고. 새 행성 정보에 들떠 있다",
          "traits": [
            "eager_rookie",
            "sharp_analyst"
          ],
          "speechRegister": "formal",
          "portraitUnitId": 34,
          "portraitUnit": "Medic",
          "hqScene": "발카리온 성간 함대 기함 함교"
        },
        "Zerg": {
          "id": "orcus",
          "name": "정신체 오르쿠스",
          "title": "심연 포식 군체 상위 정신체",
          "factionId": "valk_zerg",
          "relation": "superior",
          "playerTitle": "정신체",
          "playerAddress": "정신체",
          "speechStyle": "오만하고 느린 명령조. 다음 대륙과 다음 행성을 탐낸다",
          "traits": [
            "arrogant_conqueror",
            "hungry_predator"
          ],
          "speechRegister": "informal",
          "portraitUnitId": 46,
          "portraitUnit": "Defiler",
          "hqScene": "궤도 포자 둥지"
        },
        "Protoss": {
          "id": "asterion",
          "name": "고위 기사 아스테리온",
          "title": "아스트라 성단 원정대 고위 기사",
          "factionId": "valk_protoss",
          "relation": "superior",
          "playerTitle": "집정관",
          "playerAddress": "집정관",
          "speechStyle": "근엄하고 오래된 말투. 고대 관문의 의미를 일깨운다",
          "traits": [
            "ancient_sage",
            "proud_aristocrat"
          ],
          "speechRegister": "informal",
          "registerNote": "예스러운 하라체",
          "portraitUnitId": 67,
          "portraitUnit": "High Templar",
          "hqScene": "아스트라 원정대 차원 관문 성소"
        }
      },
      "factionMembers": {
        "valk_terran": [
          {
            "id": "cross",
            "name": "제독 이안 크로스",
            "title": "발카리온 성간 함대 제독",
            "isLeader": true,
            "portraitUnitId": 12,
            "portraitUnit": "Battlecruiser",
            "speechStyle": "노련하고 신중한 함대 지휘관. 늘 진지하고 냉정하게, 근거를 들어 말한다",
            "personality": "냉정한 경고, 함대 화력을 담담히 상기시킴",
            "traits": [
              "veteran_cautious"
            ],
            "speechRegister": "informal",
            "registerNote": "부하 사령관에게 낮고 차분한 반말. 적에게도 같은 말투"
          },
          {
            "id": "ria_morel",
            "name": "리아 모렐 중위",
            "title": "발카리온 성간 함대 함교 부관",
            "isLeader": false,
            "portraitUnitId": 34,
            "portraitUnit": "Medic",
            "speechStyle": "빠르고 또렷한 보고",
            "personality": "당돌함, 맞받아치기",
            "traits": [
              "eager_rookie",
              "sharp_analyst"
            ],
            "speechRegister": "formal"
          },
          {
            "id": "dan_cooper",
            "name": "궤도 포격 지휘관 댄 쿠퍼",
            "title": "발카리온 성간 함대 궤도 포격대장",
            "isLeader": false,
            "portraitUnitId": 5,
            "portraitUnit": "Siege Tank",
            "speechStyle": "투박하고 직설적인 포병 말투. 농담과 비꼼을 섞는다",
            "personality": "호전적, 포격 위협",
            "traits": [
              "cynical_joker",
              "reckless_hothead"
            ],
            "speechRegister": "informal",
            "registerNote": "제독에게만 존댓말"
          }
        ],
        "valk_zerg": [
          {
            "id": "araknis",
            "name": "여왕 아라크니스",
            "title": "심연 포식 군체 모체",
            "isLeader": true,
            "portraitUnitId": 45,
            "portraitUnit": "Queen",
            "speechStyle": "속삭이듯 탐욕스러운 말투",
            "personality": "조롱, 모든 생명을 먹이로 봄",
            "traits": [
              "hungry_predator",
              "mocking_trickster"
            ],
            "speechRegister": "informal"
          },
          {
            "id": "orcus",
            "name": "정신체 오르쿠스",
            "title": "심연 포식 군체 상위 정신체",
            "isLeader": false,
            "portraitUnitId": 46,
            "portraitUnit": "Defiler",
            "speechStyle": "오만하고 느린 명령조",
            "personality": "오만함, 섹터 전체를 삼키겠다는 선언",
            "traits": [
              "arrogant_conqueror",
              "hungry_predator"
            ],
            "speechRegister": "informal"
          },
          {
            "id": "gruz",
            "name": "포자 살포체 그루즈",
            "title": "심연 포식 군체 궤도 포자 살포 개체",
            "isLeader": false,
            "portraitUnitId": 62,
            "portraitUnit": "Devourer",
            "speechStyle": "짧고 끈적한 위협",
            "personality": "본능적 적의",
            "traits": [
              "hungry_predator",
              "brash_showoff"
            ],
            "speechRegister": "informal"
          }
        ],
        "valk_protoss": [
          {
            "id": "zeradis",
            "name": "집행관 제라디스",
            "title": "아스트라 성단 원정대 원정 지휘관",
            "isLeader": true,
            "portraitUnitId": 68,
            "portraitUnit": "Archon",
            "speechStyle": "웅장하고 단호한 선언",
            "personality": "질서를 내세운 위압",
            "traits": [
              "iron_disciplinarian",
              "arrogant_conqueror"
            ],
            "speechRegister": "informal",
            "registerNote": "예스러운 하라체"
          },
          {
            "id": "asterion",
            "name": "고위 기사 아스테리온",
            "title": "아스트라 성단 원정대 고위 기사",
            "isLeader": false,
            "portraitUnitId": 67,
            "portraitUnit": "High Templar",
            "speechStyle": "근엄하고 오래된 말투",
            "personality": "고대 유산의 주인이라는 오만",
            "traits": [
              "ancient_sage",
              "proud_aristocrat"
            ],
            "speechRegister": "informal",
            "registerNote": "예스러운 하라체"
          },
          {
            "id": "elion",
            "name": "관문 수호자 엘리온",
            "title": "아스트라 성단 원정대 관문 수호자",
            "isLeader": false,
            "portraitUnitId": 71,
            "portraitUnit": "Arbiter",
            "speechStyle": "차분하고 경계하는 말투",
            "personality": "냉정한 경고, 침입자 취급",
            "traits": [
              "paranoid_watcher",
              "stoic_silent"
            ],
            "speechRegister": "formal",
            "registerNote": "적으로 나와도 차가운 존댓말을 지킨다"
          }
        ]
      }
    },
    "bonuses": [
      "승리 시에만 다음 미션 진행 (패배 시 재도전)",
      "일반/야전 영웅 전사 시 미션 계속 진행",
      "전선 교전(리플레이 검증) + 생존 시 UNIx 스탯 강화"
    ],
    "routes": [
      [
        "kalax_core",
        "kalax_core_b"
      ],
      [
        "kalax_core",
        "spore_marsh"
      ],
      [
        "kalax_core",
        "obsidian_ridge"
      ],
      [
        "kalax_core",
        "crimson_hollow"
      ],
      [
        "kalax_core",
        "venom_coast"
      ],
      [
        "kalax_core_b",
        "obsidian_ridge"
      ],
      [
        "kalax_core_b",
        "crimson_hollow"
      ],
      [
        "kalax_core_b",
        "brood_basin"
      ],
      [
        "spore_marsh",
        "obsidian_ridge"
      ],
      [
        "spore_marsh",
        "acid_delta"
      ],
      [
        "spore_marsh",
        "venom_coast"
      ],
      [
        "obsidian_ridge",
        "brood_basin"
      ],
      [
        "obsidian_ridge",
        "cinder_pass"
      ],
      [
        "crimson_hollow",
        "brood_basin"
      ],
      [
        "crimson_hollow",
        "west_isle"
      ],
      [
        "acid_delta",
        "venom_coast"
      ],
      [
        "acid_delta",
        "north_basin"
      ],
      [
        "acid_delta",
        "north_basin_b"
      ],
      [
        "acid_delta",
        "rust_mesa"
      ],
      [
        "venom_coast",
        "west_isle"
      ],
      [
        "brood_basin",
        "khaydarin_vein"
      ],
      [
        "brood_basin",
        "sunken_archive"
      ],
      [
        "south_vanguard",
        "crystal_basin"
      ],
      [
        "south_vanguard",
        "eastern_crag"
      ],
      [
        "south_vanguard",
        "silent_plateau"
      ],
      [
        "north_basin",
        "north_basin_b"
      ],
      [
        "north_basin",
        "iron_plateau"
      ],
      [
        "north_basin",
        "rust_mesa"
      ],
      [
        "north_basin",
        "nw_atoll"
      ],
      [
        "north_basin_b",
        "iron_plateau"
      ],
      [
        "north_basin_b",
        "mining_sector_a"
      ],
      [
        "iron_plateau",
        "iron_plateau_b"
      ],
      [
        "iron_plateau",
        "orbital_ring"
      ],
      [
        "iron_plateau",
        "mining_sector_a"
      ],
      [
        "iron_plateau_b",
        "orbital_ring"
      ],
      [
        "iron_plateau_b",
        "mining_sector_a"
      ],
      [
        "iron_plateau_b",
        "cinder_pass"
      ],
      [
        "iron_plateau_b",
        "helix_spire"
      ],
      [
        "orbital_ring",
        "helix_spire"
      ],
      [
        "mining_sector_a",
        "cinder_pass"
      ],
      [
        "cinder_pass",
        "helix_spire"
      ],
      [
        "cinder_pass",
        "equator_jungle"
      ],
      [
        "cinder_pass",
        "khaydarin_vein"
      ],
      [
        "helix_spire",
        "north_bastion"
      ],
      [
        "helix_spire",
        "ash_wasteland"
      ],
      [
        "helix_spire",
        "twilight_gate"
      ],
      [
        "rust_mesa",
        "nw_atoll"
      ],
      [
        "north_bastion",
        "ash_wasteland"
      ],
      [
        "equator_jungle",
        "khaydarin_vein"
      ],
      [
        "equator_jungle",
        "twilight_gate"
      ],
      [
        "equator_jungle",
        "crystal_basin"
      ],
      [
        "equator_jungle",
        "silent_plateau"
      ],
      [
        "khaydarin_vein",
        "sunken_archive"
      ],
      [
        "khaydarin_vein",
        "silent_plateau"
      ],
      [
        "ash_wasteland",
        "twilight_gate"
      ],
      [
        "ash_wasteland",
        "twilight_gate_b"
      ],
      [
        "ash_wasteland",
        "prism_bay"
      ],
      [
        "twilight_gate",
        "twilight_gate_b"
      ],
      [
        "twilight_gate",
        "crystal_basin"
      ],
      [
        "twilight_gate",
        "eastern_crag"
      ],
      [
        "twilight_gate_b",
        "eastern_crag"
      ],
      [
        "crystal_basin",
        "eastern_crag"
      ],
      [
        "crystal_basin",
        "silent_plateau"
      ],
      [
        "eastern_crag",
        "oracle_isle"
      ],
      [
        "sunken_archive",
        "silent_plateau"
      ],
      [
        "oracle_isle",
        "prism_bay"
      ]
    ],
    "nodes": [
      {
        "id": "kalax_core",
        "regionId": "kalax_core",
        "name": "여명 분지",
        "lon": 23.5,
        "lat": 20.5,
        "owner": "valk_terran",
        "tileset": "Twilight",
        "mission": "핵심 분지",
        "strength": "보통",
        "brief": "오리온-IX 남서부의 넓고 평탄한 분지입니다. 강하선이 내려앉기 좋은 땅이라 대륙 전역으로 뻗는 병참선의 출발점이 됩니다.",
        "isIsland": false,
        "strategicTags": [
          "capital"
        ]
      },
      {
        "id": "kalax_core_b",
        "regionId": "kalax_core",
        "name": "여명 분지 외곽 방벽",
        "lon": 29,
        "lat": 21.5,
        "owner": "valk_terran",
        "tileset": "Twilight",
        "mission": "외곽 방벽",
        "strength": "보통",
        "brief": "여명 분지 동쪽 진입로를 감싸는 계단식 암반 지대입니다. 좁은 협곡과 천연 방벽이 겹쳐 있어 남서부 내륙을 지키는 첫 방어선 역할을 합니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "spore_marsh",
        "regionId": "spore_marsh",
        "name": "새벽 안개 습지",
        "lon": 16.5,
        "lat": 27,
        "owner": "valk_terran",
        "tileset": "Twilight",
        "mission": "전선",
        "strength": "보통",
        "brief": "해가 뜰 때마다 짙은 안개가 피어오르는 서부 저지대 습지입니다. 탐지 장비의 시야가 크게 줄어들어 은밀한 기동로로 쓰입니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "obsidian_ridge",
        "regionId": "obsidian_ridge",
        "name": "유리 능선",
        "lon": 30.5,
        "lat": 28.2,
        "owner": "valk_terran",
        "tileset": "Twilight",
        "mission": "전진 기지",
        "strength": "보통",
        "brief": "화산 유리질 암석이 칼날처럼 솟은 중서부 고지대 능선입니다. 북부 평원과 남서부 분지를 함께 내려다보는 관측 요충지입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "crimson_hollow",
        "regionId": "crimson_hollow",
        "name": "적광 분화구",
        "lon": 30,
        "lat": 11.5,
        "owner": "valk_terran",
        "tileset": "Ashworld",
        "mission": "채취 거점",
        "strength": "보통",
        "brief": "지열로 붉게 달아오른 남부의 대형 분화구 지대입니다. 고순도 광물과 희귀 동위원소가 몰려 있어 장기전을 버티게 해 주는 자원고입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "acid_delta",
        "regionId": "acid_delta",
        "name": "갈래 삼각주",
        "lon": 11.5,
        "lat": 33.4,
        "owner": "valk_terran",
        "tileset": "Ashworld",
        "mission": "접경지",
        "strength": "보통",
        "brief": "광물이 녹아든 하천이 여러 갈래로 갈라지며 만든 험한 삼각주입니다. 북서부와 남서부를 잇는 유일한 육로라 놓칠 수 없는 통로입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "venom_coast",
        "regionId": "venom_coast",
        "name": "현무 절벽 해안",
        "lon": 9.6,
        "lat": 22.5,
        "owner": "valk_terran",
        "tileset": "Ashworld",
        "mission": "외곽 거점",
        "strength": "보통",
        "brief": "검은 현무암 절벽과 뜨거운 간헐천이 이어지는 서부 외곽 해안입니다. 서쪽 바다로 돌아 들어오는 길과 측면 감시망을 지키는 전초지입니다.",
        "isIsland": false,
        "strategicTags": [
          "port"
        ]
      },
      {
        "id": "brood_basin",
        "regionId": "brood_basin",
        "name": "집결 분지",
        "lon": 39,
        "lat": 18.5,
        "owner": "valk_terran",
        "tileset": "Twilight",
        "mission": "증원 거점",
        "strength": "높음",
        "brief": "완만한 구릉으로 둘러싸인 중남부의 넓은 내륙 분지입니다. 여러 수송로가 만나 대병력이 모이고 다시 보급받기에 가장 좋은 자리입니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "west_isle",
        "regionId": "west_isle",
        "name": "서해 등대섬",
        "lon": 4.4,
        "lat": 11,
        "owner": "valk_terran",
        "tileset": "Twilight",
        "mission": "고립 거점",
        "strength": "보통",
        "brief": "남서부 바다 너머에 홀로 떠 있는 외딴 섬입니다. 오래된 항로 등대가 서해안의 공중·해상 보급로를 지켜봅니다.",
        "isIsland": true,
        "strategicTags": [
          "island",
          "port"
        ]
      },
      {
        "id": "south_vanguard",
        "regionId": "south_vanguard",
        "name": "남동 절벽 초소",
        "lon": 70.5,
        "lat": 8.5,
        "owner": "valk_terran",
        "tileset": "Twilight",
        "mission": "보조 목표",
        "strength": "보통",
        "brief": "남동부 해안 절벽 위에 세운 독립 초소입니다. 동부 내륙의 뒤를 찌를 수 있는 몇 안 되는 남쪽 발판입니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "north_basin",
        "regionId": "north_basin",
        "name": "북부 여명 평원",
        "lon": 20,
        "lat": 44.5,
        "owner": "valk_protoss",
        "flashpoint": true,
        "tileset": "Twilight",
        "mission": "강하 평원",
        "strength": "중간",
        "file": "EP01_M01_TwilightLanding.scx",
        "brief": "평탄한 고원과 고요한 대기를 지닌 북서부의 넓은 강하 평원입니다. 궤도 수송선이 내려앉기 쉬워 오리온-IX 북부로 들어가는 관문입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "north_basin_b",
        "regionId": "north_basin",
        "name": "여명 고개 초소",
        "lon": 25.5,
        "lat": 39,
        "owner": "valk_protoss",
        "tileset": "Twilight",
        "mission": "전초지",
        "strength": "보통",
        "brief": "북부 여명 평원 남쪽 고갯길에 자리한 중계 요새입니다. 북부 평원과 중부 채굴 지대를 잇는 군수 도로가 이곳을 지납니다.",
        "isIsland": false,
        "strategicTags": [
          "resource",
          "choke"
        ]
      },
      {
        "id": "iron_plateau",
        "regionId": "iron_plateau",
        "name": "백광 고원",
        "lon": 37,
        "lat": 48,
        "owner": "valk_protoss",
        "tileset": "Badlands",
        "mission": "방어 고원",
        "strength": "높음",
        "brief": "새벽빛을 받으면 하얗게 빛나는 암반으로 이루어진 북부 중앙의 고지대입니다. 사방이 트여 있어 북부 방어선 전체를 지휘하기 좋습니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "iron_plateau_b",
        "regionId": "iron_plateau",
        "name": "고원 보급 단지",
        "lon": 42.5,
        "lat": 43.5,
        "owner": "valk_protoss",
        "tileset": "Badlands",
        "mission": "보급 기지",
        "strength": "보통",
        "brief": "백광 고원 남동쪽 비탈에 세운 대형 병참 단지입니다. 북부 전역으로 에너지와 장비, 수리 자재를 나누어 보내는 물류 중심지입니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "orbital_ring",
        "regionId": "orbital_ring",
        "name": "고대 궤도 관문",
        "lon": 50,
        "lat": 52,
        "owner": "valk_protoss",
        "tileset": "Space Platform",
        "mission": "항만 거점",
        "strength": "높음",
        "brief": "궤도 위의 고대 차원 관문과 지상 수송망이 곧바로 이어지는 거대 항만입니다. 행성 밖 증원과 공중 기동력을 좌우하는 이 대륙 최고의 전략 시설입니다.",
        "isIsland": false,
        "strategicTags": [
          "capital",
          "port"
        ]
      },
      {
        "id": "mining_sector_a",
        "regionId": "mining_sector_a",
        "name": "광휘 채굴 지대",
        "lon": 33.5,
        "lat": 38.5,
        "owner": "valk_protoss",
        "tileset": "Badlands",
        "mission": "자원 요충",
        "strength": "높음",
        "brief": "오리온-IX에서 가장 풍부한 미네랄 노천광과 베스핀 간헐천이 함께 있는 산업 중심지입니다. 대륙 전역의 군수 생산력을 좌우하는 핵심 자원지입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource",
          "capital"
        ]
      },
      {
        "id": "cinder_pass",
        "regionId": "cinder_pass",
        "name": "대협곡 회랑",
        "lon": 44,
        "lat": 33.4,
        "owner": "valk_protoss",
        "tileset": "Badlands",
        "mission": "회랑 요충",
        "strength": "높음",
        "brief": "여명 협곡 대륙을 가로지르는 거대한 협곡 한가운데의 좁은 통로입니다. 북부·서부·동부를 모두 잇는 십자로라 이 대륙에서 가장 다툼이 잦은 곳입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "helix_spire",
        "regionId": "helix_spire",
        "name": "성좌 첨탑",
        "lon": 58,
        "lat": 45.5,
        "owner": "valk_protoss",
        "tileset": "Space Platform",
        "mission": "북동 관문",
        "strength": "높음",
        "brief": "대륙 전역의 장거리 통신과 감시망을 이어 주는 고대 나선형 첨탑입니다. 정보전과 북동부 회랑 감시의 중심입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "rust_mesa",
        "regionId": "rust_mesa",
        "name": "적철 메사",
        "lon": 13.5,
        "lat": 49.5,
        "owner": "valk_protoss",
        "tileset": "Badlands",
        "mission": "외곽 기지",
        "strength": "보통",
        "brief": "붉게 녹슨 철광 절벽 위에 펼쳐진 북서부 끝의 평원입니다. 천연 절벽이 사방을 막아 주어 안정된 후방 생산 거점이 됩니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "nw_atoll",
        "regionId": "nw_atoll",
        "name": "북서 산호 환초",
        "lon": 4.5,
        "lat": 53.5,
        "owner": "valk_protoss",
        "tileset": "Badlands",
        "mission": "해안 기지",
        "strength": "보통",
        "brief": "북서쪽 바다에 고리 모양으로 생긴 산호·암반 환초입니다. 해안 방어와 북서부 해상 수송로의 안전을 맡는 관문입니다.",
        "isIsland": true,
        "strategicTags": [
          "island",
          "port",
          "choke"
        ]
      },
      {
        "id": "north_bastion",
        "regionId": "north_bastion",
        "name": "북극광 성채",
        "lon": 70,
        "lat": 51,
        "owner": "valk_protoss",
        "tileset": "Space Platform",
        "mission": "최전방 요새",
        "strength": "매우 높음",
        "brief": "극광이 일렁이는 북동쪽 끝에 세운 중장갑 방어 성채입니다. 동부 땅의 북쪽 뒤편으로 들어가는 요충지입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "equator_jungle",
        "regionId": "equator_jungle",
        "name": "적도 덩굴 밀림",
        "lon": 55,
        "lat": 28.5,
        "owner": "valk_zerg",
        "tileset": "Jungle",
        "mission": "미개척",
        "strength": "높음",
        "brief": "거대한 덩굴 수목과 깊은 협곡이 얽힌 적도 한복판의 밀림입니다. 지형이 복잡하고 숨을 곳이 많아 중부와 동부를 가르는 완충지대가 됩니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "khaydarin_vein",
        "regionId": "khaydarin_vein",
        "name": "공명 수정 광맥",
        "lon": 46.5,
        "lat": 24,
        "owner": "valk_zerg",
        "tileset": "Twilight",
        "mission": "광맥 분쟁지",
        "strength": "높음",
        "brief": "강한 사이오닉 공명을 내는 고순도 수정이 땅 위까지 드러난 희귀 광맥입니다. 기술과 에너지 주도권을 가르는 이 대륙 최고의 분쟁지입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "ash_wasteland",
        "regionId": "ash_wasteland",
        "name": "폭격 잿벌판",
        "lon": 72.5,
        "lat": 42.5,
        "owner": "valk_zerg",
        "tileset": "Badlands",
        "mission": "미개척",
        "strength": "매우 높음",
        "brief": "오래전 궤도 폭격의 흔적이 남은 동북부의 넓은 화산재 평원입니다. 막히는 곳이 적어 대규모 기갑·공중 부대가 펼치기 좋습니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "twilight_gate",
        "regionId": "twilight_gate",
        "name": "동녘 대관문",
        "lon": 66.5,
        "lat": 31,
        "owner": "valk_zerg",
        "tileset": "Twilight",
        "mission": "요새 후보",
        "strength": "매우 높음",
        "brief": "고대 수정 첨탑과 겹겹의 방벽이 협곡을 가로막은 동부의 핵심 관문입니다. 동부 내륙으로 통하는 큰길을 쥐고 있는 요새 지대입니다.",
        "isIsland": false,
        "strategicTags": [
          "capital",
          "choke"
        ]
      },
      {
        "id": "twilight_gate_b",
        "regionId": "twilight_gate",
        "name": "동녘 이중 성문",
        "lon": 72,
        "lat": 33.5,
        "owner": "valk_zerg",
        "tileset": "Twilight",
        "mission": "성문 요새",
        "strength": "높음",
        "brief": "동녘 대관문 동쪽을 받치는 이중 방어 성문과 감시 회랑입니다. 동부 중심지와 해안 요충을 잇는 군사 교통의 요지입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "crystal_basin",
        "regionId": "crystal_basin",
        "name": "청빙 분지",
        "lon": 62.5,
        "lat": 20.5,
        "owner": "valk_zerg",
        "tileset": "Ice",
        "mission": "방어선",
        "strength": "높음",
        "brief": "빙하와 수정 지층이 뒤섞여 푸른 빛을 내는 남동부 내륙 분지입니다. 풍부한 수정 에너지와 단단한 지형 덕분에 남동부 방어의 중심축입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "eastern_crag",
        "regionId": "eastern_crag",
        "name": "해돋이 단애",
        "lon": 83,
        "lat": 29.5,
        "owner": "valk_zerg",
        "tileset": "Twilight",
        "mission": "절벽 요새",
        "strength": "높음",
        "brief": "동쪽 바다를 향해 깎아지른 듯 솟은 거대한 해안 절벽입니다. 대륙에서 해가 가장 먼저 뜨는 곳이며, 동부 바다의 공중·해상 접근로를 한눈에 감시합니다.",
        "isIsland": false,
        "strategicTags": [
          "port",
          "choke"
        ]
      },
      {
        "id": "sunken_archive",
        "regionId": "sunken_archive",
        "name": "해저 고대 유적",
        "lon": 50,
        "lat": 9.5,
        "owner": "valk_zerg",
        "tileset": "Installation",
        "mission": "유적 구역",
        "strength": "보통",
        "brief": "남부 해저 지각이 솟아오르며 드러난 고대 문명의 지하 시설입니다. 알 수 없는 성간 기록과 유물이 잠들어 있어 학술·전략 가치가 큽니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "oracle_isle",
        "regionId": "oracle_isle",
        "name": "외해 관문섬",
        "lon": 92.5,
        "lat": 24,
        "owner": "valk_zerg",
        "tileset": "Twilight",
        "mission": "외곽 섬",
        "strength": "높음",
        "brief": "동쪽 먼 바다에 자리한 수정 성소 섬입니다. 방어가 단단한 해상 요새이며 동부 끝의 차원 관문 역할을 합니다.",
        "isIsland": true,
        "strategicTags": [
          "island",
          "port",
          "choke"
        ]
      },
      {
        "id": "prism_bay",
        "regionId": "prism_bay",
        "name": "무지개 빙만",
        "lon": 82.5,
        "lat": 42,
        "owner": "valk_zerg",
        "tileset": "Ice",
        "mission": "해안 요충",
        "strength": "높음",
        "brief": "얼어붙은 해안과 수정 암초가 빛을 무지개처럼 꺾는 동북부의 천연 항구입니다. 동부 함대의 보급선과 극지 항로를 잇는 해군 거점입니다.",
        "isIsland": false,
        "strategicTags": [
          "port"
        ]
      },
      {
        "id": "silent_plateau",
        "regionId": "silent_plateau",
        "name": "고요의 고원",
        "lon": 56.5,
        "lat": 15,
        "owner": "valk_zerg",
        "tileset": "Twilight",
        "mission": "중남부 고원",
        "strength": "보통",
        "brief": "소리가 이상하게 빨려 들어가는 중남부의 고요한 고원입니다. 해저 고대 유적과 청빙 분지 사이 고지대를 쥐는 전략 요충지입니다.",
        "isIsland": false,
        "strategicTags": []
      }
    ],
    "previewImage": "assets/backgrounds/valkarion_sector_thumb.svg",
    "mapBackdrop": {
      "type": "geojson",
      "geoKey": "valkarion",
      "bounds": {
        "minLon": 2,
        "maxLon": 96,
        "minLat": 2,
        "maxLat": 58
      }
    },
    "history": [],
    "raceStorylines": {
      "Zerg": {
        "goalShort": "발카리온 섹터 13개 행성 포식 및 심연 군체 번식",
        "missionDirective": "한 대륙의 생체 자원을 모두 흡수한 뒤 궤도 포자로 다음 대륙과 다음 행성에 번식해, 발카리온 섹터 13개 행성 전체를 심연 포식 군체의 둥지로 만드는 끝없는 포식 원정입니다.",
        "endingTitle": "{planet} {continent} 포식 완료",
        "endingDesc": "심연 포식 군체가 {planet}의 {continent}에서 생체 자원을 모두 흡수했습니다. 궤도 포자는 이미 다음 대륙을 향해 퍼지고 있습니다.",
        "endingTitleEn": "{planet} ({continent}) Consumed!",
        "endingDescEn": "The Abyssal Devourer Swarm has absorbed every living resource of the {continent} on {planet}. Its orbital spores are already drifting toward the next continent."
      },
      "Terran": {
        "goalShort": "13개 행성 항로 거점 확보 및 발카리온 섹터 패권 구축",
        "missionDirective": "기함 함대의 궤도 포격과 병참선을 앞세워 대륙마다 항로 거점과 자원 지대를 확보하고, 오리온-IX에서 오메가 헤이븐까지 발카리온 섹터 13개 행성을 차례로 평정하는 성간 정복 작전입니다.",
        "endingTitle": "{planet} {continent} 평정 완료",
        "endingDesc": "발카리온 성간 함대가 {planet}의 {continent}에서 항로 거점과 자원 지대를 모두 확보했습니다. 함대는 보급을 마치는 대로 다음 대륙으로 강하합니다.",
        "endingTitleEn": "{planet} ({continent}) Pacified!",
        "endingDescEn": "The Valkarion Interstellar Fleet holds every route outpost and resource field of the {continent} on {planet}. Once resupplied, the fleet drops onto the next continent."
      },
      "Protoss": {
        "goalShort": "고대 성간 관문망 장악 및 발카리온 섹터 질서 확립",
        "missionDirective": "발카리온 섹터 전역에 흩어진 고대 성간 관문을 하나씩 되찾고, 관문을 더럽히는 저그와 유적을 약탈하는 테란을 몰아내 13개 행성에 성단의 질서를 세우는 원정입니다.",
        "endingTitle": "{planet} {continent} 관문 수복 완료",
        "endingDesc": "아스트라 성단 원정대가 {planet}의 {continent}에서 고대 관문을 모두 되찾았습니다. 되살아난 관문이 다음 대륙으로 가는 길을 엽니다.",
        "endingTitleEn": "{planet} ({continent}) Gates Restored!",
        "endingDescEn": "The Astra Cluster Expedition has reclaimed every ancient gate of the {continent} on {planet}. The reawakened gates open the way to the next continent."
      }
    },
    "diplomacyDefaults": [
      {
        "factionA": "valk_terran",
        "factionB": "valk_zerg",
        "trust": -55,
        "status": "Hostile",
        "lastNote": "발카리온 섹터 외곽 항로에서 초기 교전 발생"
      },
      {
        "factionA": "valk_terran",
        "factionB": "valk_protoss",
        "trust": -15,
        "status": "Tense",
        "lastNote": "성단 유적 관할권을 두고 긴장 대치 중"
      },
      {
        "factionA": "valk_zerg",
        "factionB": "valk_protoss",
        "trust": -65,
        "status": "Hostile",
        "lastNote": "오리온-IX 강하 직후 전면 충돌"
      }
    ],
    "sectorName": "발카리온 섹터 (Valkarion Sector)",
    "sectorNameEn": "Valkarion Sector",
    "planetName": "오리온-IX",
    "planetNameEn": "Orion-IX",
    "continents": [
      "여명 협곡 대륙",
      "백금 고원 대륙",
      "폭풍 해구 대륙",
      "흑암 화구 대륙",
      "북극 수정 대륙"
    ],
    "continentsEn": [
      "Dawn Canyon Continent",
      "Platinum Plateau Continent",
      "Storm Trench Continent",
      "Black Crater Continent",
      "Arctic Crystal Continent"
    ],
    "sectorPlanets": [
      {
        "id": "orion_ix",
        "name": "오리온-IX",
        "nameEn": "Orion-IX",
        "continents": [
          "여명 협곡 대륙",
          "백금 고원 대륙",
          "폭풍 해구 대륙",
          "흑암 화구 대륙",
          "북극 수정 대륙"
        ],
        "continentsEn": [
          "Dawn Canyon Continent",
          "Platinum Plateau Continent",
          "Storm Trench Continent",
          "Black Crater Continent",
          "Arctic Crystal Continent"
        ]
      },
      {
        "id": "caldera_ix",
        "name": "칼데라-IX",
        "nameEn": "Caldera-IX",
        "continents": [
          "적열 화구 대륙",
          "용암 회랑 대륙",
          "현무암 군도"
        ],
        "continentsEn": [
          "Red-Hot Crater Continent",
          "Lava Corridor Continent",
          "Basalt Archipelago"
        ]
      },
      {
        "id": "veloria",
        "name": "벨로리아",
        "nameEn": "Veloria",
        "continents": [
          "비취 수림 대륙",
          "포자 분지 대륙",
          "덩굴 해안 대륙",
          "운무 고원 대륙",
          "남방 습지 대륙",
          "태고 밀림섬"
        ],
        "continentsEn": [
          "Jade Forest Continent",
          "Spore Basin Continent",
          "Vine Coast Continent",
          "Mist Highland Continent",
          "Southern Marsh Continent",
          "Primeval Jungle Isle"
        ]
      },
      {
        "id": "arkon_prime",
        "name": "아르콘 프라임",
        "nameEn": "Arkon Prime",
        "continents": [
          "중앙 제국 대륙",
          "북방 방벽 대륙",
          "서부 항만 대륙",
          "동부 평원 대륙",
          "황금 삼각주",
          "남해 군도",
          "철벽 고지대",
          "서리 변경"
        ],
        "continentsEn": [
          "Central Imperial Continent",
          "Northern Rampart Continent",
          "Western Harbor Continent",
          "Eastern Plains Continent",
          "Golden Delta",
          "Southern Sea Archipelago",
          "Ironwall Highlands",
          "Frost March"
        ]
      },
      {
        "id": "kryos_iii",
        "name": "크리오스-III",
        "nameEn": "Kryos-III",
        "continents": [
          "백빙 평원 대륙",
          "동토 요새 대륙",
          "오로라 단애 대륙",
          "심빙 해협"
        ],
        "continentsEn": [
          "White Ice Plains Continent",
          "Permafrost Fortress Continent",
          "Aurora Cliffs Continent",
          "Deep Ice Strait"
        ]
      },
      {
        "id": "solaris",
        "name": "소라리스",
        "nameEn": "Solaris",
        "continents": [
          "황사 분지 대륙",
          "흑암 오아시스 대륙"
        ],
        "continentsEn": [
          "Yellow Dust Basin Continent",
          "Dark Oasis Continent"
        ]
      },
      {
        "id": "nyx_vii",
        "name": "닉스-VII",
        "nameEn": "Nyx-VII",
        "continents": [
          "박명 경계 대륙",
          "암흑 협곡 대륙",
          "여명 고원 대륙"
        ],
        "continentsEn": [
          "Twilight Border Continent",
          "Dark Canyon Continent",
          "Dawn Highland Continent"
        ]
      },
      {
        "id": "orbis",
        "name": "오르비스",
        "nameEn": "Orbis",
        "continents": [
          "제1항만 대륙",
          "진주 환초 대륙",
          "폭풍 해협 대륙",
          "등대 고원",
          "동방 조선 대륙",
          "남부 산호 대륙",
          "외해 요새섬"
        ],
        "continentsEn": [
          "First Harbor Continent",
          "Pearl Atoll Continent",
          "Storm Strait Continent",
          "Lighthouse Plateau",
          "Eastern Shipyard Continent",
          "Southern Coral Continent",
          "Outer Sea Fortress Isle"
        ]
      },
      {
        "id": "drakos",
        "name": "드라코스",
        "nameEn": "Drakos",
        "continents": [
          "적색 협곡 대륙",
          "풍식 고원 대륙",
          "단층 요새 대륙",
          "모래 폭풍 평원"
        ],
        "continentsEn": [
          "Red Canyon Continent",
          "Wind-Carved Plateau Continent",
          "Faultline Fortress Continent",
          "Sandstorm Plains"
        ]
      },
      {
        "id": "aetheria",
        "name": "에테리아",
        "nameEn": "Aetheria",
        "continents": [
          "수정 첨탑 대륙",
          "공명 분지 대륙",
          "침묵의 고원",
          "성소 군도",
          "별빛 단애"
        ],
        "continentsEn": [
          "Crystal Spire Continent",
          "Resonance Basin Continent",
          "Silent Plateau",
          "Sanctum Archipelago",
          "Starlight Cliffs"
        ]
      },
      {
        "id": "volkan_v",
        "name": "볼칸-V",
        "nameEn": "Volkan-V",
        "continents": [
          "흑철 단일 초대륙"
        ],
        "continentsEn": [
          "Black Iron Supercontinent"
        ]
      },
      {
        "id": "zephyr_ii",
        "name": "제피르-II",
        "nameEn": "Zephyr-II",
        "continents": [
          "질풍 고원 대륙",
          "구름 협곡 대륙",
          "백악 단애 대륙",
          "천공 회랑",
          "서풍 분지",
          "동부 절벽 대륙"
        ],
        "continentsEn": [
          "Gale Plateau Continent",
          "Cloud Canyon Continent",
          "Chalk Cliffs Continent",
          "Sky Corridor",
          "West Wind Basin",
          "Eastern Cliffs Continent"
        ]
      },
      {
        "id": "omega_haven",
        "name": "오메가 헤이븐",
        "nameEn": "Omega Haven",
        "continents": [
          "관문 중추 대륙",
          "유적 평원 대륙",
          "외곽 방어선",
          "최외곽 보루"
        ],
        "continentsEn": [
          "Gate Nexus Continent",
          "Ruin Plains Continent",
          "Outer Defense Line",
          "Outermost Bastion"
        ]
      }
    ]
  },
  {
    "id": "earth_invasion",
    "kind": "generative",
    "chronicleCalendar": {
      "era": "서기",
      "startDate": "2050-03-14",
      "stepDays": 17
    },
    "author": "Jaewon Song · Co-developed with Gemini",
    "name": "지구 침공 전선",
    "subtitle": "",
    "badge": "",
    "status": "draft",
    "order": 3,
    "arc": "작전명: 블루 마블 수호",
    "missionCountOptions": [
      5,
      10,
      15,
      20,
      "infinite"
    ],
    "description": "25세기 지구 전역에 저그 군체와 프로토스 원정 함대가 동시 강하했다. 저그는 완전 정복을, 테란은 외계 종족 축출과 지구 해방을, 프로토스는 저그 박멸 및 적대 테란 병합 후 인류에게 지구를 반환하는 사명을 걸고 세계 지도 위에서 격돌한다.",
    "raceStorylines": {
      "Zerg": {
        "goalShort": "테란·프로토스 전멸 및 지구 정복",
        "missionDirective": "인류 방위 연합과 프로토스 원정 함대를 모두 전멸시키고 지구 전역을 군체의 영토로 정복하는 침식 공세입니다.",
        "endingTitle": "지구 정복 완료",
        "endingDesc": "인류 방위 연합과 프로토스 원정 함대를 모두 궤멸시켰습니다. 푸른 행성 지구는 이제 완전히 행성 포식 군체의 영토가 되었습니다.",
        "endingTitleEn": "Earth Conquered!",
        "endingDescEn": "The human defense coalition and the Protoss expedition fleet are wiped out, and Earth is fully conquered.",
        "previewMotives": [
          {
            "ownerRace": "Protoss",
            "motive": "행성 정화를 표방하며 갑자기 끼어든 프로토스 원정 함대를 짓밟고 지구 정복의 방해물을 제거해야 합니다."
          },
          {
            "motive": "{owner}의 방어선을 뚫고 지구를 서서히 군체의 점막으로 잠식해 들어가는 확장 공세입니다."
          }
        ],
        "earlyFoothold": {
          "beforeWins": 3,
          "maxNodes": 3,
          "archetypeId": "invasion_expansion",
          "archetypeLabel": "지구 침식 확장전",
          "tone": "emerald",
          "overviews": [
            {
              "texts": [
                "첫 포자 교두보를 뿌리내린 {player:이/가} 본격적으로 인류 문명권으로 세력을 넓히기 시작합니다. {owner:이/가} 대륙 방어망을 완성하기 전에 {node:을/를} 급습해 점막을 확장하십시오.",
                "지구 침공의 서막이 올랐습니다. 첫 교두보에서 증식한 무리를 이끌고 {node}의 {feature:을/를} 돌파해 인류 문명권 침식의 발판을 구축하는 공세입니다."
              ]
            }
          ]
        }
      },
      "Terran": {
        "goalShort": "외계 종족 축출 및 지구 해방",
        "missionDirective": "지구를 침략한 저그 군체와 프로토스 외계 함대를 모두 몰아내고 인류의 고향 지구를 해방하는 반격 작전입니다.",
        "endingTitle": "지구 해방 완료",
        "endingDesc": "저그 군체와 프로토스 외계 함대를 모두 지구에서 몰아냈습니다. 인류는 스스로의 힘으로 고향 지구의 주권과 자유를 되찾았습니다.",
        "endingTitleEn": "Earth Liberated!",
        "endingDescEn": "The Zerg and Protoss invaders are driven off Earth, and humanity's homeworld is free again.",
        "previewMotives": [
          {
            "ownerRace": "Zerg",
            "factionAlive": "protoss_exped",
            "progress": [
              0.3,
              0.62
            ],
            "alliance": {
              "label": "테란·프로토스 임시 연합 vs 저그",
              "enemyAlliedCoalition": false,
              "alliedCpuRace": "Protoss",
              "alliedPartnerName": "황금 집행 함대",
              "enemyRace1": "Zerg",
              "enemyRace2": ""
            },
            "motive": "최근 궤도에서 강림한 황금 집행 함대와 임시 연합을 맺고 저그 주력을 합동 타격합니다."
          },
          {
            "ownerRace": "Protoss",
            "motive": "행성 정화를 내세우며 지구 통제를 시도하는 프로토스 함대와의 갈등이 폭발했습니다. 외계 세력을 모두 몰아내 인류의 주권을 지켜내야 합니다."
          },
          {
            "motive": "외계 세력 {owner:을/를} 지구에서 완전히 몰아내 인류의 주권을 되찾아야 합니다."
          }
        ],
        "eliminationLines": [
          {
            "factionId": "protoss_exped",
            "text": "{gone:은/는} 지구에서 완전히 축출되었고, 이제 {left}만 남았습니다."
          }
        ]
      },
      "Protoss": {
        "goalShort": "저그 박멸 · 적대 테란 병합 후 지구 반환",
        "missionDirective": "지구 전역의 저그를 완전히 박멸하고, 프로토스에 적대적인 테란 세력을 제압·병합해 질서를 회복한 뒤 인류에게 지구를 돌려주고 떠나기 위한 원정 작전입니다.",
        "vsTerranDirective": "프로토스의 구원 의도를 불신하며 적대하는 테란 거점을 제압해 임시 보호령으로 병합해야 합니다. 저그 박멸 사명을 완수하면 지구는 온전히 인류에게 반환될 것입니다.",
        "vsZergDirective": "인류에게 깨끗한 지구를 되돌려주기 위해 행성을 오염시키는 저그 군체를 뿌리째 박멸하는 정화 작전입니다.",
        "endingTitle": "저그 박멸 완료",
        "endingDesc": "지구 전역의 저그 군체를 남김없이 박멸하고 적대하던 테란 세력까지 모두 제압·병합하여 평화를 되찾았습니다. 사명을 완수한 황금 집행 함대는 정화된 지구를 인류에게 돌려주고 성간 너머로 귀환합니다.",
        "endingTitleEn": "Zerg Eradicated!",
        "endingDescEn": "The Zerg are purged from Earth and the hostile Terrans brought to order; Earth is handed back to humanity.",
        "previewMotives": [
          {
            "ownerRace": "Zerg",
            "factionAlive": "earth_un",
            "progress": [
              0.2,
              0.65
            ],
            "linkedOrEvenSeed": true,
            "alliance": {
              "label": "프로토스·테란 합동 정화 vs 저그",
              "enemyAlliedCoalition": false,
              "alliedCpuRace": "Terran",
              "alliedPartnerName": "지구 방위 연합",
              "enemyRace1": "Zerg",
              "enemyRace2": ""
            },
            "motive": "인류 저항군과 임시 협공을 펼쳐 저그의 오염을 정화하고, 사명 완수 후 지구를 인류에게 돌려줄 토대를 마련합니다."
          },
          {
            "ownerRace": "Terran",
            "casus": [
              {
                "id": "anti_protoss_zealots",
                "label": "반프로토스 강경파 제압",
                "overview": "{node:을/를} 장악한 극단적 반(反)프로토스 테란 강경파가 저그 정화 함대의 보급선과 상륙정을 무차별 포격하며 저그 박멸 작전을 정면으로 방해하고 있습니다. 저그 소탕을 완수하기 위해 부득이하게 강경파 지휘부를 무력화하고 임시 보호령으로 병합해야 합니다."
              },
              {
                "id": "rogue_terran_rebels",
                "label": "테란 반란 군벌 토벌",
                "overview": "저그 침공의 혼란을 틈타 지구 방위 연합에 반기를 든 무장 반란 테란 세력이 {node:을/를} 점거하고 인근 인류 방어선을 습격하며 군수 물자를 약탈하고 있습니다. 인류 생존자들을 보호하고 전선 질서를 회복하기 위해 반란 군벌을 제압해야 합니다."
              },
              {
                "id": "quarantine_breach",
                "label": "감염 은폐 구역 강제 정화",
                "overview": "{node} 주둔 테란 지휘부가 도시 외곽의 저그 포자 감염 확산을 은폐한 채 프로토스의 방역·정화 협력을 무력으로 거부하고 있습니다. 대륙 전역으로 감염이 번지는 재앙을 막기 위해 강제 진입해 지휘권을 접수한 뒤 정화해야 합니다."
              },
              {
                "id": "orbital_jamming",
                "label": "궤도 교란 포대 무력화",
                "overview": "{node}에 배치된 테란 강경파의 대공·통신 교란 포대가 프로토스 정화 함대의 궤도 지원과 저그 하이브 타격을 가로막고 있습니다. 저그 박멸 사명을 완수하고 훗날 온전한 지구를 인류에게 돌려주기 위해 해당 방공 거점을 제압해야 합니다."
              }
            ]
          },
          {
            "motive": "{vsZergDirective}"
          }
        ],
        "earlyFoothold": {
          "beforeWins": 3,
          "maxNodes": 3,
          "archetypeId": "purification_expansion",
          "archetypeLabel": "정화 교두보 확장전",
          "tone": "info",
          "overviews": [
            {
              "ownerRace": "Terran",
              "texts": [
                "강하 교두보에서 세력을 전개하던 {player:이/가} 적대적인 테란 방어선({node})과 맞닥뜨렸습니다. 저항을 제압해 임시 보호령으로 병합하고 저그 박멸 작전의 안정적 기반을 확보해야 합니다."
              ]
            },
            {
              "texts": [
                "소규모 선봉 교두보에서 출발한 {player:이/가} 본격적인 지구 정화 작전을 개시합니다. {node:을/를} 장악한 저그 군체를 신속히 소탕해 내륙 진출 거점을 확보하십시오."
              ]
            }
          ]
        },
        "eliminationLines": [
          {
            "factionId": "earth_un",
            "text": "적대·반란 테란 세력은 모두 정리·병합되었고, 이제 지구를 오염시키는 {left}만 남았습니다."
          }
        ]
      }
    },
    "compactFootholdFactions": [
      "zerg_swarm",
      "protoss_exped"
    ],
    "finalBossFactionId": "zerg_swarm",
    "historicalEvents": [
      {
        "id": "earth_protoss_arrival",
        "minProgress": 0.3,
        "title": "황금 집행 함대(프로토스) 궤도 강림 — 행성 정화 선포",
        "arrivals": [
          {
            "factionId": "protoss_exped",
            "preferredNodes": [
              "cairo",
              "sydney",
              "delhi",
              "saopaulo",
              "london"
            ],
            "count": 2
          }
        ]
      }
    ],
    "initialLayoutsByRace": {
      "Zerg": {
        "nodeOwners": {
          "singapore": "zerg_swarm",
          "la": "earth_un",
          "dc": "earth_un",
          "saopaulo": "earth_un",
          "london": "earth_un",
          "moscow": "earth_un",
          "beijing": "earth_un",
          "seoul": "earth_un",
          "tokyo": "earth_un",
          "cairo": "earth_un",
          "delhi": "earth_un",
          "sydney": "earth_un"
        },
        "flashpointId": "beijing"
      },
      "Terran": {
        "nodeOwners": {
          "seoul": "earth_un",
          "tokyo": "earth_un",
          "dc": "earth_un",
          "la": "zerg_swarm",
          "saopaulo": "zerg_swarm",
          "london": "zerg_swarm",
          "moscow": "zerg_swarm",
          "delhi": "zerg_swarm",
          "beijing": "zerg_swarm",
          "singapore": "zerg_swarm",
          "cairo": "zerg_swarm",
          "sydney": "zerg_swarm"
        },
        "flashpointId": "beijing"
      },
      "Protoss": {
        "nodeOwners": {
          "cairo": "protoss_exped",
          "seoul": "earth_un",
          "tokyo": "earth_un",
          "dc": "earth_un",
          "la": "zerg_swarm",
          "saopaulo": "zerg_swarm",
          "london": "zerg_swarm",
          "moscow": "zerg_swarm",
          "delhi": "zerg_swarm",
          "beijing": "zerg_swarm",
          "singapore": "zerg_swarm",
          "sydney": "zerg_swarm"
        },
        "flashpointId": "delhi"
      }
    },
    "startLayout": {
      "vary": true,
      "note": "종족마다 시작 형태(한 곳에서 시작하는 침공, 남은 세 도시의 저항선, 강하 교두보 한 곳)만 지키고 장소는 캠페인마다 고른다. 꼭 가져야 하는 도시는 없다.",
      "byRace": {
        "Zerg": {
          "factions": {
            "zerg_swarm": {
              "count": [
                1,
                1
              ],
              "reason": "저그 플레이는 한 도시에 떨어진 포자 교두보에서 시작하는 침공이다. 장소는 캠페인마다 다르다."
            },
            "protoss_exped": {
              "count": [
                0,
                0
              ],
              "reason": "프로토스는 진행 30%에 historicalEvents로 강림한다."
            },
            "earth_un": {
              "fill": true,
              "contiguous": false,
              "reason": "침공 초기라 인류가 나머지 지구를 모두 통제한다."
            }
          }
        },
        "Terran": {
          "factions": {
            "earth_un": {
              "count": [
                3,
                3
              ],
              "requireTag": "capital",
              "reason": "지구 대부분을 잃고 지휘부가 남은 도시 셋에서 반격한다. 이어진 세 도시가 한 방어선이다."
            },
            "protoss_exped": {
              "count": [
                0,
                0
              ],
              "reason": "프로토스는 진행 30%에 historicalEvents로 강림한다."
            },
            "zerg_swarm": {
              "fill": true,
              "contiguous": false,
              "reason": "저그가 이미 지구 대부분을 잠식했다."
            }
          }
        },
        "Protoss": {
          "factions": {
            "protoss_exped": {
              "count": [
                1,
                1
              ],
              "reason": "작은 강하 교두보 한 곳에서 시작한다. 장소는 캠페인마다 다르다."
            },
            "earth_un": {
              "count": [
                3,
                3
              ],
              "requireTag": "capital",
              "reason": "인류는 지휘부가 남은 도시 셋에서 버티고 있다."
            },
            "zerg_swarm": {
              "fill": true,
              "contiguous": false,
              "reason": "저그가 지구 대부분을 장악했다."
            }
          }
        }
      }
    },
    "playerFactionId": "earth_un",
    "factions": [
      {
        "id": "earth_un",
        "name": "지구 방위 연합",
        "race": "Terran",
        "color": "#3b82f6",
        "power": 45,
        "status": "대륙 방어선",
        "leader": "연합 사령관",
        "doctrine": "생존·주권 수호·실용적 외교 — 저그 침공을 막기 위해 프로토스와 임시 협력하기도 하지만, 외계 통제에 반발해 배신하거나 두 외계 종족을 모두 축출하려 합니다.",
        "finalGoal": "저그와 프로토스 두 외계 종족을 모두 지구에서 몰아내고 인류의 고향 지구를 해방",
        "playerCharacter": {
          "id": "player_seo",
          "name": "서진혁",
          "title": "사령관",
          "identity": "통합사령부가 지구 반격 작전을 맡긴 지구 방위 연합 지상군 사령관",
          "portraitUnitId": 0,
          "portraitUnit": "Marine",
          "addressForms": [
            "사령관"
          ],
          "addressNote": "존댓말을 쓰는 인물은 직책 뒤에 \"님\"을 붙인다(예: 정신체님). 반말을 쓰는 상관·적은 붙이지 않는다. 이름이나 성으로는 부르지 않는다."
        },
        "fieldHero": {
          "name": "강유진",
          "title": "저항군 야전 지휘관"
        }
      },
      {
        "id": "zerg_swarm",
        "name": "행성 포식 군체",
        "race": "Zerg",
        "color": "#a855f7",
        "power": 45,
        "status": "유라시아·남미 침투",
        "leader": "정신체 카르온",
        "doctrine": "압도적 증식·전면 포식·무외교 — 어떠한 세력과도 동맹·신뢰 관계를 맺지 않고 독자적으로 테란과 프로토스 모두를 절멸시켜 지구 전역을 점막으로 덮습니다.",
        "finalGoal": "테란과 프로토스를 모두 전멸시키고 지구 전체를 행성 포식 군체의 영토로 정복",
        "noDiplomacy": true,
        "playerCharacter": {
          "id": "player_urgas",
          "name": "우르가스",
          "title": "정신체",
          "identity": "군체 의지 바일로스가 지구의 대륙 하나를 삼키라고 맡긴 정신체",
          "portraitUnitId": 46,
          "portraitUnit": "Defiler",
          "addressForms": [
            "정신체"
          ],
          "addressNote": "존댓말을 쓰는 인물은 직책 뒤에 \"님\"을 붙인다(예: 정신체님). 반말을 쓰는 상관·적은 붙이지 않는다. 이름이나 성으로는 부르지 않는다."
        },
        "fieldHero": {
          "name": "포식자 볼그",
          "title": "침식 군체 선봉"
        }
      },
      {
        "id": "protoss_exped",
        "name": "황금 집행 함대",
        "race": "Protoss",
        "color": "#f59e0b",
        "power": 35,
        "status": "아프리카·호주 정화",
        "leader": "집행관 아르타",
        "doctrine": "헌신적 지구 구원·저그 박멸 최우선 — 지구를 정화한 뒤 인류에게 돌려준다는 대전제를 지닙니다. 다만 저그 박멸을 방해하는 강경 반프로토스 테란 세력이나 지구 방위 연합에 반란을 일으킨 테란 군벌은 불가피하게 무력 제압·병합합니다.",
        "finalGoal": "저그를 완전히 박멸하고 적대·반란 테란을 평정한 뒤 정화된 지구를 인류에게 반환",
        "playerCharacter": {
          "id": "player_solea",
          "name": "솔레아",
          "title": "집정관",
          "identity": "저그를 지구에서 몰아내려고 황금 집행 함대의 지상 원정을 이끄는 집정관",
          "portraitUnitId": 66,
          "portraitUnit": "Dragoon",
          "addressForms": [
            "집정관"
          ],
          "addressNote": "존댓말을 쓰는 인물은 직책 뒤에 \"님\"을 붙인다(예: 정신체님). 반말을 쓰는 상관·적은 붙이지 않는다. 이름이나 성으로는 부르지 않는다."
        },
        "fieldHero": {
          "name": "심판관 바렐",
          "title": "선봉 함대 집행관"
        }
      }
    ],
    "traitorFactions": [
      {
        "id": "earth_iron_crown",
        "race": "Terran",
        "splitFrom": "earth_un",
        "kind": "rebel",
        "name": "강철 왕관 군벌",
        "nameEn": "Iron Crown Warlords",
        "color": "#ef4444",
        "emblem": "총열로 엮은 왕관",
        "summary": "침공의 혼란을 틈타 지구 방위 연합에 반기를 든 군벌이다. 무너진 도시의 물자와 피난민을 약탈해 세력을 키운다.",
        "summaryEn": "Warlords who turned on the Earth Defense Alliance in the chaos of the invasion, growing strong by looting ruined cities and refugees.",
        "motive": "연합의 보급 창고와 피난 도시를 빼앗아 자기 왕국을 세우려 한다.",
        "alliesWith": [],
        "allianceNote": "누구와도 손잡지 않는다. 동족 1:1이나 1:1:1에만 나온다.",
        "earliestPhase": "mid",
        "leader": {
          "id": "basil_gromov",
          "name": "군벌 총수 바실 그로모프",
          "title": "강철 왕관 군벌 총수",
          "isLeader": true,
          "portraitUnitId": 3,
          "portraitUnit": "Goliath",
          "speechStyle": "거만하고 위협적인 말투. 연합을 무능한 늙은이들이라 부른다",
          "traits": [
            "arrogant_conqueror",
            "greedy_profiteer"
          ],
          "speechRegister": "informal"
        }
      },
      {
        "id": "earth_spore_militia",
        "race": "Terran",
        "splitFrom": "earth_un",
        "kind": "brainwashed",
        "name": "포자 감염 민병대",
        "nameEn": "Spore-Bound Militia",
        "color": "#78716c",
        "emblem": "점막에 덮인 연합 휘장",
        "summary": "포자에 오래 노출돼 군체의 신호에 정신이 묶인 연합 민병대다. 사람의 말을 하지만 군체의 뜻대로 움직인다.",
        "summaryEn": "Alliance militia whose minds were bound to the swarm after long spore exposure. They still speak like people, but move as the swarm wills.",
        "motive": "군체가 가리키는 연합 방어선과 피난 도시를 안에서부터 무너뜨린다.",
        "alliesWith": [
          "zerg_swarm"
        ],
        "allianceNote": "동맹이 아니라 조종이다. 행성 포식 군체가 민병대를 앞세워 함께 공격한다(군체의 무외교 원칙과 어긋나지 않는다).",
        "earliestPhase": "mid",
        "leader": {
          "id": "lee_seonwoo",
          "name": "감염 대위 이선우",
          "title": "포자 감염 민병대 지휘관",
          "isLeader": true,
          "portraitUnitId": 34,
          "portraitUnit": "Medic",
          "speechStyle": "예전 말투와 군체의 속삭임이 뒤섞인다. 옛 동료의 이름을 부르며 항복을 권한다",
          "traits": [
            "cold_machine",
            "sadistic_tormentor"
          ],
          "speechRegister": "informal"
        }
      },
      {
        "id": "earth_bound_brood",
        "race": "Zerg",
        "splitFrom": "zerg_swarm",
        "kind": "brainwashed",
        "name": "속박된 무리",
        "nameEn": "Bound Brood",
        "color": "#84cc16",
        "emblem": "황금 족쇄를 찬 갑각",
        "summary": "황금 집행 함대가 사이오닉 족쇄로 붙잡아 길들인 군체의 한 갈래다. 함대의 명령대로 옛 군체를 공격한다.",
        "summaryEn": "A strand of the swarm captured and tamed by the Golden Enforcer Fleet with psionic shackles. It attacks its old swarm on the fleet's orders.",
        "motive": "족쇄가 명령하는 대로 행성 포식 군체의 번식지를 정화 함대보다 먼저 친다.",
        "alliesWith": [
          "protoss_exped"
        ],
        "allianceNote": "황금 집행 함대가 속박된 무리를 앞세워 함께 공격한다.",
        "earliestPhase": "mid",
        "leader": {
          "id": "ikar",
          "name": "속박 여왕 이카르",
          "title": "속박된 무리 우두머리",
          "isLeader": true,
          "portraitUnitId": 45,
          "portraitUnit": "Queen",
          "speechStyle": "억눌린 목소리의 짧은 존댓말. 족쇄를 원망하면서도 명령을 되풀이한다",
          "traits": [
            "cold_machine",
            "battle_weary"
          ],
          "speechRegister": "formal"
        }
      },
      {
        "id": "earth_covenant_defectors",
        "race": "Protoss",
        "splitFrom": "protoss_exped",
        "kind": "rebel",
        "name": "맹약 이탈단",
        "nameEn": "Covenant Defectors",
        "color": "#06b6d4",
        "emblem": "푸른 손바닥 문양",
        "summary": "함대의 정화 작전이 인류까지 해친다며 집행관의 명령을 거부하고 떠난 기사들이다. 인류를 지키겠다는 맹약을 내세운다.",
        "summaryEn": "Knights who refused the Executor's orders, saying the purge harms humanity too, and left the fleet under an oath to protect humans.",
        "motive": "정화 함대의 작전 거점을 끊어 인류 도시를 정화로부터 지키려 한다.",
        "alliesWith": [
          "earth_un"
        ],
        "allianceNote": "지구 방위 연합과 손잡고 정화 함대에 맞선다.",
        "earliestPhase": "mid",
        "leader": {
          "id": "asel",
          "name": "이탈 기사 아셀",
          "title": "맹약 이탈단 기사",
          "isLeader": true,
          "portraitUnitId": 65,
          "portraitUnit": "Zealot",
          "speechStyle": "곧고 단정한 존댓말. 옛 형제들에게 명예를 묻는다",
          "traits": [
            "idealist_righteous",
            "honor_bound"
          ],
          "speechRegister": "formal"
        }
      },
      {
        "id": "earth_white_flame",
        "race": "Protoss",
        "splitFrom": "protoss_exped",
        "kind": "cult",
        "name": "백열 정화단",
        "nameEn": "White Flame Purgers",
        "color": "#ec4899",
        "emblem": "흰 불꽃 속의 눈",
        "summary": "지구는 인류째 불태워야 정화된다고 믿는 함대 안의 광신도 집단이다. 지구를 돌려주겠다는 함대의 약속을 배신이라 부른다.",
        "summaryEn": "Zealots in the fleet who believe Earth can only be cleansed by burning it, humans and all, and call the promise to return Earth a betrayal.",
        "motive": "함대의 지휘부를 무너뜨리고 지구 전역을 불태우려 한다.",
        "alliesWith": [],
        "allianceNote": "누구와도 손잡지 않는다. 동족 1:1이나 1:1:1에만 나온다.",
        "earliestPhase": "mid",
        "leader": {
          "id": "korben",
          "name": "정화 사제 코르벤",
          "title": "백열 정화단 사제",
          "isLeader": true,
          "portraitUnitId": 67,
          "portraitUnit": "High Templar",
          "speechStyle": "불길한 설교조의 존댓말. 모든 것을 불태워야 한다고 되풀이한다",
          "traits": [
            "zealous_believer",
            "sadistic_tormentor"
          ],
          "speechRegister": "formal"
        }
      }
    ],
    "territoryMap": {
      "wld_001": "earth_un",
      "wld_002": "earth_un",
      "wld_007": "earth_un",
      "wld_008": "earth_un",
      "wld_010": "earth_un",
      "wld_011": "earth_un",
      "wld_037": "earth_un",
      "wld_076": "earth_un",
      "wld_013": "earth_un",
      "wld_014": "earth_un",
      "wld_015": "earth_un",
      "wld_016": "earth_un",
      "wld_018": "earth_un",
      "wld_023": "earth_un",
      "wld_027": "earth_un",
      "wld_028": "earth_un",
      "wld_029": "earth_un",
      "wld_031": "earth_un",
      "wld_033": "earth_un",
      "wld_043": "earth_un",
      "wld_051": "earth_un",
      "wld_057": "earth_un",
      "wld_060": "earth_un",
      "wld_063": "earth_un",
      "wld_049": "earth_un",
      "wld_070": "earth_un",
      "wld_004": "zerg_swarm",
      "wld_026": "zerg_swarm",
      "wld_030": "zerg_swarm",
      "wld_032": "zerg_swarm",
      "wld_054": "zerg_swarm",
      "wld_084": "zerg_swarm",
      "wld_093": "zerg_swarm",
      "wld_095": "zerg_swarm",
      "wld_097": "zerg_swarm",
      "wld_098": "zerg_swarm",
      "wld_109": "zerg_swarm",
      "wld_126": "zerg_swarm",
      "wld_128": "zerg_swarm",
      "wld_134": "zerg_swarm",
      "wld_114": "zerg_swarm",
      "wld_115": "zerg_swarm",
      "wld_131": "zerg_swarm",
      "wld_139": "zerg_swarm",
      "wld_147": "zerg_swarm",
      "wld_156": "zerg_swarm",
      "wld_157": "zerg_swarm",
      "wld_056": "protoss_exped",
      "wld_062": "protoss_exped",
      "wld_064": "protoss_exped",
      "wld_066": "protoss_exped",
      "wld_069": "protoss_exped",
      "wld_072": "protoss_exped",
      "wld_077": "protoss_exped",
      "wld_099": "protoss_exped",
      "wld_067": "protoss_exped",
      "wld_071": "protoss_exped",
      "wld_074": "protoss_exped",
      "wld_078": "protoss_exped",
      "wld_086": "protoss_exped",
      "wld_088": "protoss_exped",
      "wld_091": "protoss_exped",
      "wld_092": "protoss_exped",
      "wld_094": "protoss_exped",
      "wld_108": "protoss_exped",
      "wld_110": "protoss_exped",
      "wld_113": "protoss_exped",
      "wld_117": "protoss_exped",
      "wld_130": "protoss_exped",
      "wld_132": "protoss_exped",
      "wld_141": "protoss_exped",
      "wld_144": "protoss_exped",
      "wld_146": "protoss_exped",
      "wld_148": "protoss_exped",
      "wld_151": "protoss_exped",
      "wld_152": "protoss_exped",
      "wld_153": "protoss_exped",
      "wld_154": "protoss_exped",
      "wld_158": "protoss_exped",
      "wld_143": "protoss_exped",
      "wld_149": "protoss_exped",
      "wld_161": "protoss_exped"
    },
    "heroes": [
      {
        "id": "cmd_earth",
        "name": "연합 사령관",
        "title": "지구 방위 사령부 (Terran)",
        "race": "Terran",
        "status": "Alive",
        "level": 1,
        "xp": 0,
        "nextXp": 100,
        "hp": 220,
        "armor": 2,
        "damage": 22,
        "avatar": "E"
      },
      {
        "id": "karion",
        "name": "정신체 카르온",
        "title": "행성 포식 군체 (Zerg)",
        "race": "Zerg",
        "status": "Alive",
        "level": 1,
        "xp": 0,
        "nextXp": 100,
        "hp": 320,
        "armor": 3,
        "damage": 28,
        "avatar": "K"
      },
      {
        "id": "arta",
        "name": "집행관 아르타",
        "title": "황금 집행 함대 (Protoss)",
        "race": "Protoss",
        "status": "Alive",
        "level": 1,
        "xp": 0,
        "nextXp": 100,
        "hp": 300,
        "armor": 3,
        "damage": 30,
        "avatar": "A"
      }
    ],
    "briefingMedium": "video",
    "vocabulary": {
      "note": "브리핑 대사에 쓰는 세계관 어휘. use는 이 세계에 어울리는 말, avoid는 쓰지 않을 말(역사물·판타지 느낌).",
      "use": [
        "통합사령부",
        "방위선",
        "민간인 대피",
        "도시 구역",
        "감염 구역",
        "격리",
        "궤도 방어 포대",
        "위성",
        "전술 데이터링크",
        "연합군",
        "탈환",
        "반격",
        "군체",
        "침식",
        "정화",
        "함대",
        "지상 원정"
      ],
      "avoid": [
        "목을 베다",
        "군막",
        "장수",
        "성채",
        "봉화",
        "군량",
        "주공",
        "전하",
        "대왕",
        "병졸",
        "창칼",
        "화살",
        "말을 달리다",
        "진을 치다",
        "성문"
      ]
    },
    "briefingCast": {
      "note": "브리핑 화상 회의 등장 인물. adjutants는 플레이어 종족별 부관, factionMembers는 세력별 회의 인물(플레이어 세력이면 아군, 아니면 적). 설명은 SCENARIO.md와 docs/SCENARIO_GUIDE.md ⑪절.",
      "adjutants": {
        "Terran": {
          "id": "un_ai",
          "name": "통합사령부 부관",
          "title": "지구 방위 연합 통합사령부 AI",
          "factionId": "earth_un",
          "relation": "ai",
          "playerTitle": "사령관",
          "playerAddress": "사령관님",
          "speechStyle": "감정 없는 정밀한 기계 음성. 보고와 연결 안내만 한다",
          "traits": [
            "cold_machine"
          ],
          "speechRegister": "formal",
          "portraitUnitId": 106,
          "portraitUnit": "Command Center (Adjutant)",
          "hqScene": "지구 방위 연합 종합 상황실"
        },
        "Zerg": {
          "id": "bylos",
          "name": "군체 의지 바일로스",
          "title": "행성 포식 군체 최상위 의지",
          "factionId": "zerg_swarm",
          "relation": "superior",
          "playerTitle": "정신체",
          "playerAddress": "정신체",
          "speechStyle": "울리는 듯한 거대한 의지의 목소리. 짧은 명령과 굶주림",
          "traits": [
            "hungry_predator",
            "decisive_leader"
          ],
          "speechRegister": "informal",
          "portraitUnitId": 148,
          "portraitUnit": "Overmind",
          "hqScene": "지구 궤도의 군체 모선 둥지"
        },
        "Protoss": {
          "id": "arden",
          "name": "조율관 아르덴",
          "title": "황금 집행 함대 함대 전략관",
          "factionId": "protoss_exped",
          "relation": "subordinate",
          "playerTitle": "집정관",
          "playerAddress": "집정관님",
          "speechStyle": "이성적인 존댓말. 사명을 마치면 지구를 인류에게 돌려준다는 점을 강조한다",
          "traits": [
            "silver_tongued_diplomat",
            "cold_strategist"
          ],
          "speechRegister": "formal",
          "portraitUnitId": 67,
          "portraitUnit": "High Templar",
          "hqScene": "황금 집행 함대 기함 함교"
        }
      },
      "factionMembers": {
        "earth_un": [
          {
            "id": "kim_san",
            "name": "김산 장군",
            "title": "지구 방위 연합 대한민국 제1군단 3사단장",
            "isLeader": false,
            "portraitUnitId": 0,
            "portraitUnit": "Marine",
            "speechStyle": "예의 바르고 단단한 군인 말투. 반격 작전을 직접 제안한다",
            "personality": "끈질김, 물러서지 않는 고집",
            "traits": [
              "defiant_underdog",
              "gambler_bold"
            ],
            "speechRegister": "formal"
          },
          {
            "id": "james_walker",
            "name": "제임스 워커 원수",
            "title": "지구 방위 연합 아시아 지역 사령관",
            "isLeader": false,
            "portraitUnitId": 12,
            "portraitUnit": "Battlecruiser",
            "speechStyle": "무게 있는 상관의 말투, 하게체",
            "personality": "현실주의, 냉정한 경고",
            "traits": [
              "veteran_cautious",
              "battle_weary"
            ],
            "speechRegister": "informal",
            "registerNote": "하게체(…하게, …일세). 상관의 무게가 있는 반말"
          },
          {
            "id": "kang_yujin",
            "name": "강유진 사령관",
            "title": "지구 방위 연합 야전 지휘관",
            "isLeader": true,
            "portraitUnitId": 1,
            "portraitUnit": "Ghost",
            "speechStyle": "단호함, 인류 주권과 지구 해방 최우선",
            "personality": "외계인 불신, 날 선 반박",
            "traits": [
              "decisive_leader",
              "paranoid_watcher"
            ],
            "speechRegister": "formal",
            "registerNote": "외계 세력에게는 반말"
          }
        ],
        "zerg_swarm": [
          {
            "id": "karion",
            "name": "정신체 카르온",
            "title": "행성 포식 군체 정신체",
            "isLeader": true,
            "portraitUnitId": 46,
            "portraitUnit": "Defiler",
            "speechStyle": "느리고 탐욕스러운 포식자의 말",
            "personality": "광기 어린 굶주림, 협상 거부",
            "traits": [
              "hungry_predator",
              "zealous_believer"
            ],
            "speechRegister": "informal"
          },
          {
            "id": "karna",
            "name": "여왕 카르나",
            "title": "행성 포식 군체 지구 지휘 개체",
            "isLeader": false,
            "portraitUnitId": 45,
            "portraitUnit": "Queen",
            "speechStyle": "잔혹하고 교활한 말투",
            "personality": "조롱, 전 대륙 포식 선언",
            "traits": [
              "sadistic_tormentor",
              "mocking_trickster"
            ],
            "speechRegister": "informal"
          },
          {
            "id": "volg",
            "name": "포식자 볼그",
            "title": "행성 포식 군체 침식 선봉",
            "isLeader": false,
            "portraitUnitId": 38,
            "portraitUnit": "Hydralisk",
            "speechStyle": "짧고 거친 위협",
            "personality": "저돌적 파괴욕",
            "traits": [
              "reckless_hothead",
              "brash_showoff"
            ],
            "speechRegister": "informal"
          }
        ],
        "protoss_exped": [
          {
            "id": "arta",
            "name": "집행관 아르타",
            "title": "황금 집행 함대 집행관",
            "isLeader": true,
            "portraitUnitId": 65,
            "portraitUnit": "Zealot",
            "speechStyle": "엄숙한 사명의 말투",
            "personality": "우월감 섞인 훈계, 인류를 어린아이 취급",
            "traits": [
              "proud_aristocrat",
              "iron_disciplinarian"
            ],
            "speechRegister": "informal",
            "registerNote": "예스러운 하라체"
          },
          {
            "id": "arden",
            "name": "조율관 아르덴",
            "title": "황금 집행 함대 함대 전략관",
            "isLeader": false,
            "portraitUnitId": 67,
            "portraitUnit": "High Templar",
            "speechStyle": "이성적이고 차분한 설명",
            "personality": "냉정한 논리, 정화의 대의",
            "traits": [
              "silver_tongued_diplomat",
              "cold_strategist"
            ],
            "speechRegister": "formal"
          },
          {
            "id": "varel",
            "name": "심판관 바렐",
            "title": "황금 집행 함대 선봉 집행관",
            "isLeader": false,
            "portraitUnitId": 66,
            "portraitUnit": "Dragoon",
            "speechStyle": "단호하고 짧은 선고",
            "personality": "광신에 가까운 저그 박멸 의지, 반항하는 테란 경고",
            "traits": [
              "zealous_believer",
              "ruthless_pragmatist"
            ],
            "speechRegister": "informal",
            "registerNote": "예스러운 하라체"
          }
        ]
      }
    },
    "bonuses": [
      "동아시아 두 거점 연결 시: 동아시아 보급선 확보",
      "런던·워싱턴 D.C. 연결 시: 대서양 함대 증원",
      "프로토스 강하 교두보 차단 시: 궤도 증원 봉쇄"
    ],
    "routes": [
      [
        "dc",
        "la"
      ],
      [
        "dc",
        "london"
      ],
      [
        "dc",
        "saopaulo"
      ],
      [
        "london",
        "moscow"
      ],
      [
        "london",
        "cairo"
      ],
      [
        "moscow",
        "beijing"
      ],
      [
        "cairo",
        "delhi"
      ],
      [
        "beijing",
        "seoul"
      ],
      [
        "seoul",
        "tokyo"
      ],
      [
        "beijing",
        "delhi"
      ],
      [
        "beijing",
        "singapore"
      ],
      [
        "delhi",
        "singapore"
      ],
      [
        "singapore",
        "sydney"
      ],
      [
        "la",
        "tokyo"
      ]
    ],
    "nodes": [
      {
        "id": "la",
        "regionId": "wld_037",
        "name": "로스앤젤레스",
        "lon": 8.6,
        "lat": 33.4,
        "owner": "earth_un",
        "tileset": "Badlands",
        "mission": "태평양 관문",
        "strength": "높음",
        "brief": "북미 서해안의 거대 항공우주 산업 단지와 태평양 해군 항만이 집결한 대도시입니다. 태평양 전역으로 향하는 보급선과 위성 통신망의 서쪽 관문입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource",
          "port",
          "capital",
          "choke"
        ]
      },
      {
        "id": "dc",
        "regionId": "wld_037",
        "name": "워싱턴 D.C.",
        "lon": 18.8,
        "lat": 34.1,
        "owner": "earth_un",
        "tileset": "Space Platform",
        "mission": "북미 수도",
        "strength": "강함",
        "brief": "북미 동부 해안의 행정·지휘 중추이자 대서양 방위망의 심장부입니다. 범지구 전략 통신망과 궤도 방어 포대 통제 시설이 밀집한 핵심 수도입니다.",
        "isIsland": false,
        "strategicTags": [
          "capital"
        ]
      },
      {
        "id": "saopaulo",
        "regionId": "wld_131",
        "name": "상파울루",
        "lon": 27.2,
        "lat": 11.6,
        "owner": "zerg_swarm",
        "tileset": "Jungle",
        "mission": "남미 거점",
        "strength": "높음",
        "brief": "남미 최대의 메갈로폴리스이자 풍부한 열대 생물 자원과 산업 인프라가 공존하는 고원 도시입니다. 남대서양과 남미 대륙 전체를 관할하는 핵심 거점입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "london",
        "regionId": "wld_023",
        "name": "런던",
        "lon": 42.34,
        "lat": 38.8,
        "owner": "earth_un",
        "tileset": "Badlands",
        "mission": "유럽 방어 거점",
        "strength": "높음",
        "brief": "대서양과 유럽 대륙을 잇는 해상·항공 물류의 중심지입니다. 촘촘한 방공망과 금융·산업 시설이 집약되어 서유럽 전역의 지휘 거점 가치를 지닙니다.",
        "isIsland": true,
        "strategicTags": [
          "island",
          "choke",
          "port"
        ]
      },
      {
        "id": "moscow",
        "regionId": "wld_004",
        "name": "모스크바",
        "lon": 54.4,
        "lat": 40.3,
        "owner": "zerg_swarm",
        "tileset": "Ice",
        "mission": "북방 전선",
        "strength": "매우 높음",
        "brief": "광활한 유라시아 북방 평원의 철도·에너지 수송망이 모이는 대륙 중심 도시입니다. 혹독한 한랭 기후와 거대한 중공업 단지가 특징적인 전략 요충입니다.",
        "isIsland": false,
        "strategicTags": [
          "capital",
          "resource"
        ]
      },
      {
        "id": "cairo",
        "regionId": "wld_078",
        "name": "카이로",
        "lon": 51.94,
        "lat": 30.6,
        "owner": "protoss_exped",
        "tileset": "Desert",
        "mission": "삼대륙 관문",
        "strength": "높음",
        "brief": "나일강 삼각주와 수에즈 운하를 끼고 유럽·아시아·아프리카 세 대륙을 연결하는 관문입니다. 전 세계 해상 보급로의 목줄을 쥔 지정학적 핵심지입니다.",
        "isIsland": false,
        "strategicTags": [
          "capital",
          "choke",
          "port"
        ]
      },
      {
        "id": "delhi",
        "regionId": "wld_072",
        "name": "뉴델리",
        "lon": 66.8,
        "lat": 29.4,
        "owner": "protoss_exped",
        "tileset": "Ashworld",
        "mission": "남아시아 거점",
        "strength": "높음",
        "brief": "인도 아대륙 북부 평야의 행정·군사 중심지이자 방대한 인구와 공업 역량을 지닌 대도시입니다. 중동과 동아시아를 잇는 육상 대동맥의 요충입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "beijing",
        "regionId": "wld_030",
        "name": "베이징",
        "lon": 76.2,
        "lat": 34.8,
        "owner": "zerg_swarm",
        "tileset": "Twilight",
        "mission": "동아시아 중심축",
        "strength": "매우 높음",
        "brief": "화북 평원 북단에 자리한 동아시아 최대 규모의 정치·교통·군수 허브입니다. 유라시아 동부와 한반도·태평양을 연결하는 대륙 전략의 중심축입니다.",
        "isIsland": false,
        "strategicTags": [
          "capital",
          "choke"
        ]
      },
      {
        "id": "seoul",
        "regionId": "wld_063",
        "name": "서울",
        "lon": 81.36,
        "lat": 33.4,
        "owner": "earth_un",
        "flashpoint": true,
        "tileset": "Badlands",
        "mission": "동아시아 요충",
        "strength": "높음",
        "brief": "첨단 반도체·방산 산업과 험준한 산악 방어선이 어우러진 한반도의 핵심 메갈로폴리스입니다. 유라시아 대륙과 태평양 해역을 잇는 동아시아 최요충지입니다.",
        "isIsland": false,
        "strategicTags": [
          "capital",
          "choke"
        ]
      },
      {
        "id": "tokyo",
        "regionId": "wld_060",
        "name": "도쿄",
        "lon": 84.8,
        "lat": 33.2,
        "owner": "earth_un",
        "tileset": "Space Platform",
        "mission": "태평양 최전선",
        "strength": "보통",
        "brief": "서태평양 최대 규모의 첨단 조선·항공 인프라와 심해 항만을 갖춘 해양 대도시입니다. 북미와 동아시아를 잇는 태평양 보급선의 핵심 중계 거점입니다.",
        "isIsland": true,
        "strategicTags": [
          "island",
          "port"
        ]
      },
      {
        "id": "singapore",
        "regionId": "wld_126",
        "name": "싱가포르",
        "lon": 75.5,
        "lat": 21.11,
        "owner": "zerg_swarm",
        "tileset": "Jungle",
        "mission": "해상 통로",
        "strength": "보통",
        "brief": "말라카 해협 최남단에서 인도양과 남중국해를 가르는 세계 최대 해상 관문입니다. 전 지구적 해운 물류와 에너지 수송로가 집중되는 전략적 목줄입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource",
          "choke",
          "port"
        ]
      },
      {
        "id": "sydney",
        "regionId": "wld_149",
        "name": "시드니",
        "lon": 88.8,
        "lat": 7.9,
        "owner": "protoss_exped",
        "tileset": "Desert",
        "mission": "남반구 거점",
        "strength": "높음",
        "brief": "천연 양항과 남반구 최대 우주 추적·통신 기지를 품은 오세아니아의 중심 도시입니다. 남태평양 전역의 궤도 감시와 후방 보급을 뒷받침하는 핵심 거점입니다.",
        "isIsland": true,
        "strategicTags": [
          "island",
          "port"
        ]
      }
    ],
    "mapBackdrop": {
      "type": "geojson",
      "geoKey": "world",
      "bounds": {
        "minLon": 0,
        "maxLon": 100,
        "minLat": 0,
        "maxLat": 48.3
      }
    },
    "history": [],
    "diplomacyDefaults": [
      {
        "factionA": "earth_un",
        "factionB": "protoss_exped",
        "trust": 10,
        "status": "Neutral",
        "note": "저그라는 공동의 적 앞에서의 위태로운 임시 협력과 불신 공존"
      }
    ]
  },
  {
    "id": "three_kingdoms",
    "kind": "generative",
    "chronicleCalendar": {
      "era": "서기",
      "startYear": 184,
      "yearStep": 2
    },
    "campaignYears": {
      "anchors": [
        [
          0,
          184
        ],
        [
          0.18,
          194
        ],
        [
          0.36,
          200
        ],
        [
          0.52,
          208
        ],
        [
          0.68,
          215
        ],
        [
          0.8,
          222
        ],
        [
          0.92,
          228
        ],
        [
          1,
          234
        ]
      ],
      "infiniteStep": 3,
      "infiniteCycle": 18
    },
    "eliminationSummary": false,
    "author": "Jaewon Song · Co-developed with Gemini",
    "originalWork": "나관중 《삼국지연의》 / 진수 《삼국지》",
    "name": "삼국지: 중원쟁패",
    "subtitle": "",
    "badge": "",
    "status": "in_development",
    "order": 4,
    "arc": "제1장: 황건적의 난 & 군웅할거 (184년)",
    "missionCountOptions": [
      5,
      10,
      15,
      20,
      "infinite"
    ],
    "description": "후한 13주·군 지도 위에서 황건적의 난과 군웅할거로 시작해, 관도·적벽·입촉 등 역사 연표와 병행하며 조조(테란)·유비(저그)·손견(프로토스) 3국으로 압축되어 천하통일까지 격돌한다.",
    "playerFactionId": "wei",
    "factions": [
      {
        "id": "wei",
        "name": "조조군 (위)",
        "race": "Terran",
        "color": "#3b82f6",
        "power": 20,
        "status": "연주·예주 거병",
        "leader": "조조",
        "playable": true,
        "doctrine": "둔전 보급·규율 화력·기동 포위 — 중원의 행정력과 군사력을 바탕으로 난세를 신속히 평정합니다.",
        "finalGoal": "하북·형주·강동·파촉을 모두 아우르는 천하통일",
        "eras": [
          {
            "fromYear": 184,
            "name": "조조군 (위)",
            "leader": "조조",
            "leaderId": "caocao",
            "playerTitle": "기도위",
            "playerAddress": "주공",
            "adjutantId": "xiahou_dun",
            "successionNote": ""
          },
          {
            "fromYear": 192,
            "name": "조조군 (위)",
            "leader": "조조",
            "leaderId": "caocao",
            "playerTitle": "연주 목",
            "playerAddress": "주공",
            "adjutantId": "xiahou_dun",
            "successionNote": "조조가 연주 목이 되어 처음으로 자기 땅을 얻었다."
          },
          {
            "fromYear": 196,
            "name": "조조군 (위)",
            "leader": "조조",
            "leaderId": "caocao",
            "playerTitle": "사공 · 행 거기장군",
            "playerAddress": "명공",
            "adjutantId": "xiahou_dun",
            "successionNote": "조조가 헌제를 허도로 맞아들이고 사공이 되었다."
          },
          {
            "fromYear": 208,
            "name": "조조군 (위)",
            "leader": "조조",
            "leaderId": "caocao",
            "playerTitle": "승상",
            "playerAddress": "승상",
            "adjutantId": "xiahou_dun",
            "successionNote": "조조가 삼공을 없애고 승상이 되어 조정을 쥐었다."
          },
          {
            "fromYear": 213,
            "name": "조조군 (위)",
            "leader": "조조",
            "leaderId": "caocao",
            "playerTitle": "위공",
            "playerAddress": "주공",
            "adjutantId": "xiahou_dun",
            "successionNote": "조조가 위공에 봉해지고 위나라를 세웠다."
          },
          {
            "fromYear": 216,
            "name": "조조군 (위)",
            "leader": "조조",
            "leaderId": "caocao",
            "playerTitle": "위왕",
            "playerAddress": "대왕",
            "adjutantId": "xiahou_dun",
            "successionNote": "조조가 위왕에 올랐다."
          },
          {
            "fromYear": 220,
            "name": "조비군 (위)",
            "leader": "조비",
            "leaderId": "cao_pi",
            "playerTitle": "위왕",
            "playerAddress": "대왕",
            "adjutantId": "sima_yi",
            "successionNote": "조조가 낙양에서 병사하고 세자 조비가 위왕을 이었다."
          },
          {
            "fromYear": 221,
            "name": "조비군 (위)",
            "leader": "조비",
            "leaderId": "cao_pi",
            "playerTitle": "위 황제",
            "playerAddress": "폐하",
            "adjutantId": "sima_yi",
            "successionNote": "조비가 헌제에게서 선양을 받아 위의 황제가 되었다(220년 겨울)."
          },
          {
            "fromYear": 226,
            "name": "조예군 (위)",
            "leader": "조예",
            "leaderId": "cao_rui",
            "playerTitle": "위 황제",
            "playerAddress": "폐하",
            "adjutantId": "sima_yi",
            "successionNote": "조비가 병사하고 태자 조예가 황제에 올랐다."
          }
        ],
        "fieldHero": {
          "name": "하후돈",
          "title": "위 선봉 대장"
        }
      },
      {
        "id": "shu",
        "name": "유비군 (촉)",
        "race": "Zerg",
        "color": "#a855f7",
        "power": 15,
        "status": "탁군·평원 의병",
        "leader": "유비",
        "playable": true,
        "doctrine": "인화·험지 유격·재기 돌파 — 대의명분과 장수의 용맹으로 약세를 뒤집고 한실 부흥을 노립니다.",
        "finalGoal": "형주와 익주를 기반으로 중원을 수복하여 천하통일",
        "eras": [
          {
            "fromYear": 184,
            "name": "유비군 (촉)",
            "leader": "유비",
            "leaderId": "liu_bei",
            "playerTitle": "의병장",
            "playerAddress": "주공",
            "adjutantId": "jian_yong",
            "successionNote": ""
          },
          {
            "fromYear": 194,
            "name": "유비군 (촉)",
            "leader": "유비",
            "leaderId": "liu_bei",
            "playerTitle": "예주 자사 · 서주 목",
            "playerAddress": "사군",
            "adjutantId": "sun_qian",
            "successionNote": "도겸이 죽으며 유비에게 서주를 맡겼다."
          },
          {
            "fromYear": 196,
            "name": "유비군 (촉)",
            "leader": "유비",
            "leaderId": "liu_bei",
            "playerTitle": "진동장군 · 예주 목",
            "playerAddress": "사군",
            "adjutantId": "sun_qian",
            "successionNote": "서주를 여포에게 빼앗긴 유비가 조정에서 진동장군에 올랐다."
          },
          {
            "fromYear": 209,
            "name": "유비군 (촉)",
            "leader": "유비",
            "leaderId": "liu_bei",
            "playerTitle": "형주 목",
            "playerAddress": "주공",
            "adjutantId": "sun_qian",
            "successionNote": "적벽 뒤 유비가 형남 4군을 얻고 형주 목이 되었다."
          },
          {
            "fromYear": 214,
            "name": "유비군 (촉)",
            "leader": "유비",
            "leaderId": "liu_bei",
            "playerTitle": "익주 목",
            "playerAddress": "주공",
            "adjutantId": "zhuge_liang",
            "successionNote": "유장이 항복하고 유비가 익주 목이 되었다."
          },
          {
            "fromYear": 219,
            "name": "유비군 (촉)",
            "leader": "유비",
            "leaderId": "liu_bei",
            "playerTitle": "한중왕",
            "playerAddress": "대왕",
            "adjutantId": "zhuge_liang",
            "successionNote": "한중을 차지한 유비가 한중왕에 올랐다."
          },
          {
            "fromYear": 221,
            "name": "유비군 (촉)",
            "leader": "유비",
            "leaderId": "liu_bei",
            "playerTitle": "한 황제",
            "playerAddress": "폐하",
            "adjutantId": "zhuge_liang",
            "successionNote": "위가 한을 찬탈하자 유비가 성도에서 한의 황제에 올랐다."
          },
          {
            "fromYear": 223,
            "name": "유선군 (촉)",
            "leader": "유선",
            "leaderId": "liu_shan",
            "playerTitle": "한 황제",
            "playerAddress": "폐하",
            "adjutantId": "zhuge_liang",
            "successionNote": "유비가 백제성에서 죽고 태자 유선이 즉위했다. 나라의 일은 승상 제갈량이 맡았다."
          }
        ],
        "fieldHero": {
          "name": "관우",
          "title": "촉 선봉 장수"
        }
      },
      {
        "id": "wu",
        "name": "손견군 (오)",
        "race": "Protoss",
        "color": "#f59e0b",
        "power": 18,
        "status": "장사·강동 기병",
        "leader": "손견",
        "playable": true,
        "doctrine": "강동 정예 수군·화공·장강 수성 — 장강 수계를 장악하고 상황에 따라 촉과 연합하거나 형주를 노립니다.",
        "finalGoal": "장강 이남을 굳건히 지키며 북상하여 천하통일",
        "eras": [
          {
            "fromYear": 184,
            "name": "손견군 (오)",
            "leader": "손견",
            "leaderId": "sun_jian",
            "playerTitle": "좌군사마",
            "playerAddress": "주공",
            "adjutantId": "han_dang",
            "successionNote": ""
          },
          {
            "fromYear": 187,
            "name": "손견군 (오)",
            "leader": "손견",
            "leaderId": "sun_jian",
            "playerTitle": "장사 태수",
            "playerAddress": "부군",
            "adjutantId": "han_dang",
            "successionNote": "손견이 장사 태수가 되었다."
          },
          {
            "fromYear": 190,
            "name": "손견군 (오)",
            "leader": "손견",
            "leaderId": "sun_jian",
            "playerTitle": "파로장군 · 예주 자사",
            "playerAddress": "장군",
            "adjutantId": "han_dang",
            "successionNote": "반동탁 연합에 나선 손견이 파로장군이 되었다."
          },
          {
            "fromYear": 192,
            "name": "손책군 (오)",
            "leader": "손책",
            "leaderId": "sun_ce",
            "playerTitle": "손씨 가문 당주",
            "playerAddress": "주공",
            "adjutantId": "han_dang",
            "successionNote": "손견이 유표의 장수 황조를 치다 전사하고 맏아들 손책이 뒤를 이었다."
          },
          {
            "fromYear": 196,
            "name": "손책군 (오)",
            "leader": "손책",
            "leaderId": "sun_ce",
            "playerTitle": "회계 태수",
            "playerAddress": "부군",
            "adjutantId": "han_dang",
            "successionNote": "손책이 강동을 평정하고 회계 태수가 되었다."
          },
          {
            "fromYear": 198,
            "name": "손책군 (오)",
            "leader": "손책",
            "leaderId": "sun_ce",
            "playerTitle": "토역장군 · 오후",
            "playerAddress": "장군",
            "adjutantId": "han_dang",
            "successionNote": "손책이 원술과 갈라서고 조정에서 토역장군에 봉해졌다."
          },
          {
            "fromYear": 200,
            "name": "손권군 (오)",
            "leader": "손권",
            "leaderId": "sun_quan",
            "playerTitle": "토로장군 · 회계 태수",
            "playerAddress": "장군",
            "adjutantId": "han_dang",
            "successionNote": "손책이 자객에게 입은 상처로 죽고 아우 손권이 열아홉에 뒤를 이었다."
          },
          {
            "fromYear": 209,
            "name": "손권군 (오)",
            "leader": "손권",
            "leaderId": "sun_quan",
            "playerTitle": "행 거기장군 · 서주 목",
            "playerAddress": "장군",
            "adjutantId": "han_dang",
            "successionNote": "적벽 뒤 손권이 거기장군 직무를 맡았다."
          },
          {
            "fromYear": 221,
            "name": "손권군 (오)",
            "leader": "손권",
            "leaderId": "sun_quan",
            "playerTitle": "오왕",
            "playerAddress": "대왕",
            "adjutantId": "han_dang",
            "successionNote": "손권이 위에 신하를 칭하고 오왕에 봉해졌다."
          },
          {
            "fromYear": 228,
            "name": "손권군 (오)",
            "leader": "손권",
            "leaderId": "sun_quan",
            "playerTitle": "오왕",
            "playerAddress": "대왕",
            "adjutantId": "lu_xun",
            "successionNote": "오랜 장수 한당이 세상을 떠나 육손이 손권 곁을 지킨다."
          },
          {
            "fromYear": 229,
            "name": "손권군 (오)",
            "leader": "손권",
            "leaderId": "sun_quan",
            "playerTitle": "오 황제",
            "playerAddress": "폐하",
            "adjutantId": "lu_xun",
            "successionNote": "손권이 무창에서 황제에 올랐다."
          }
        ],
        "fieldHero": {
          "name": "손책",
          "title": "강동 소패왕"
        }
      },
      {
        "id": "yellow_turbans",
        "name": "황건적",
        "race": "Zerg",
        "color": "#eab308",
        "power": 15,
        "status": "중원 봉기",
        "leader": "장각",
        "minor": true,
        "doctrine": "황건적의 세력 확장과 생존 전략을 수행합니다.",
        "finalGoal": "황건적의 최종 패권 확립"
      },
      {
        "id": "dong_zhuo",
        "name": "동탁군",
        "race": "Terran",
        "color": "#dc2626",
        "power": 25,
        "status": "사례·낙양 장악",
        "leader": "동탁",
        "minor": true,
        "doctrine": "동탁군의 세력 확장과 생존 전략을 수행합니다.",
        "finalGoal": "동탁군의 최종 패권 확립"
      },
      {
        "id": "yuan_shao",
        "name": "원소군",
        "race": "Terran",
        "color": "#14b8a6",
        "power": 28,
        "status": "하북·기주 맹주",
        "leader": "원소",
        "minor": true,
        "doctrine": "원소군의 세력 확장과 생존 전략을 수행합니다.",
        "finalGoal": "원소군의 최종 패권 확립"
      },
      {
        "id": "gongsun_zan",
        "name": "공손찬군",
        "race": "Terran",
        "color": "#94a3b8",
        "power": 14,
        "status": "유주 백마의종",
        "leader": "공손찬",
        "minor": true,
        "doctrine": "공손찬군의 세력 확장과 생존 전략을 수행합니다.",
        "finalGoal": "공손찬군의 최종 패권 확립"
      },
      {
        "id": "yuan_shu",
        "name": "원술군",
        "race": "Protoss",
        "color": "#f97316",
        "power": 16,
        "status": "회남·수춘 할거",
        "leader": "원술",
        "minor": true,
        "doctrine": "원술군의 세력 확장과 생존 전략을 수행합니다.",
        "finalGoal": "원술군의 최종 패권 확립"
      },
      {
        "id": "lu_bu",
        "name": "여포군",
        "race": "Terran",
        "color": "#ec4899",
        "power": 12,
        "status": "서주·하비 주둔",
        "leader": "여포",
        "minor": true,
        "doctrine": "여포군의 세력 확장과 생존 전략을 수행합니다.",
        "finalGoal": "여포군의 최종 패권 확립"
      },
      {
        "id": "liu_biao",
        "name": "유표군",
        "race": "Protoss",
        "color": "#10b981",
        "power": 20,
        "status": "형주 9군 수비",
        "leader": "유표",
        "minor": true,
        "doctrine": "유표군의 세력 확장과 생존 전략을 수행합니다.",
        "finalGoal": "유표군의 최종 패권 확립",
        "eras": [
          {
            "fromYear": 184,
            "name": "유표군",
            "leader": "유표",
            "leaderId": "liu_biao",
            "successionNote": ""
          },
          {
            "fromYear": 208,
            "name": "유종군",
            "leader": "유종",
            "leaderId": "liu_cong",
            "successionNote": "유표가 병사하고 둘째 아들 유종이 형주를 이었으나 곧 조조에게 항복했다."
          }
        ]
      },
      {
        "id": "liu_zhang",
        "name": "유장군",
        "race": "Zerg",
        "color": "#84cc16",
        "power": 20,
        "status": "익주·파촉 할거",
        "leader": "유장",
        "minor": true,
        "doctrine": "유장군의 세력 확장과 생존 전략을 수행합니다.",
        "finalGoal": "유장군의 최종 패권 확립"
      },
      {
        "id": "ma_teng",
        "name": "마등군",
        "race": "Terran",
        "color": "#b45309",
        "power": 14,
        "status": "량주 서량 기병",
        "leader": "마등",
        "minor": true,
        "doctrine": "마등군의 세력 확장과 생존 전략을 수행합니다.",
        "finalGoal": "마등군의 최종 패권 확립"
      }
    ],
    "historicalEvents": [
      {
        "id": "tk_dongzhuo_fall",
        "minProgress": 0.16,
        "year": 192,
        "title": "동탁 몰락 & 중원 재편",
        "absorptions": [
          {
            "from": "yellow_turbans",
            "to": "wei"
          },
          {
            "from": "dong_zhuo",
            "to": "wei"
          }
        ]
      },
      {
        "id": "tk_guandu",
        "minProgress": 0.36,
        "year": 200,
        "title": "관도대전 — 조조 하북 평정",
        "absorptions": [
          {
            "from": "gongsun_zan",
            "to": "wei"
          },
          {
            "from": "yuan_shao",
            "to": "wei"
          },
          {
            "from": "lu_bu",
            "to": "wei"
          }
        ]
      },
      {
        "id": "tk_chibi",
        "minProgress": 0.52,
        "year": 208,
        "title": "적벽대전 & 강동 통합",
        "absorptions": [
          {
            "from": "yuan_shu",
            "to": "wu"
          },
          {
            "from": "ma_teng",
            "to": "wei"
          }
        ]
      },
      {
        "id": "tk_yizhou",
        "minProgress": 0.66,
        "year": 214,
        "title": "익주 평정 — 위·촉·오 삼국정립",
        "absorptions": [
          {
            "from": "liu_zhang",
            "to": "shu"
          },
          {
            "from": "liu_biao",
            "to": "shu"
          }
        ]
      }
    ],
    "historicalBattles": [
      {
        "id": "hb_yellow_turbans",
        "year": 184,
        "yearRange": [
          184,
          189
        ],
        "title": "황건적의 난",
        "nodeIds": [
          "runan",
          "wan",
          "xuchang",
          "puyang"
        ],
        "factions": [
          "yellow_turbans"
        ],
        "summary": "장각이 일으킨 태평도 황건적의 봉기가 중원 남부로 들불처럼 번졌습니다. 민심 동요와 약탈이 걷잡을 수 없이 확산되기 전에 황건적의 보급 거점과 지휘 본진을 토벌해야 합니다."
      },
      {
        "id": "hb_dongzhuo",
        "year": 190,
        "yearRange": [
          189,
          193
        ],
        "title": "반동탁 연합 · 호로관 전투",
        "nodeIds": [
          "luoyang",
          "wan",
          "guandu",
          "changan"
        ],
        "factions": [
          "dong_zhuo"
        ],
        "summary": "폭정을 일삼는 동탁을 토벌하기 위해 각지 제후들이 궐기했습니다. 낙양 외곽의 험준한 관문을 지키는 서량 정예군을 돌파해 황도의 주도권을 되찾아야 합니다."
      },
      {
        "id": "hb_jieqiao",
        "year": 191,
        "yearRange": [
          190,
          196
        ],
        "title": "계교 전투",
        "nodeIds": [
          "beiping",
          "nanpi",
          "pingyuan"
        ],
        "factions": [
          "gongsun_zan",
          "yuan_shao"
        ],
        "summary": "하북의 패권을 두고 유주의 백마의종 기병과 기주의 대군이 강변 평원에서 정면 격돌합니다. 적의 기동 돌파를 차단하고 하북 북부의 제해권과 병참을 장악해야 합니다."
      },
      {
        "id": "hb_yanzhou_xuzhou",
        "year": 194,
        "yearRange": [
          193,
          197
        ],
        "title": "연주 · 서주 쟁탈전",
        "nodeIds": [
          "xuzhou",
          "puyang",
          "xiapi"
        ],
        "factions": [
          "lu_bu",
          "wei"
        ],
        "summary": "중원 동부의 요충 연주와 서주를 둘러싸고 기습과 역습이 숨 가쁘게 교차합니다. 적의 맹공을 꺾고 황하 이남의 풍요로운 곡창 지대와 교통로를 확보해야 합니다."
      },
      {
        "id": "hb_shouchun",
        "year": 197,
        "yearRange": [
          196,
          199
        ],
        "title": "수춘 원술 토벌전",
        "nodeIds": [
          "shouchun",
          "hefei",
          "runan"
        ],
        "factions": [
          "yuan_shu"
        ],
        "summary": "옥새를 손에 넣고 황제를 자칭한 원술이 회남에 거점을 쌓았습니다. 천하의 명분을 세우고 회남의 막대한 군량과 성채를 접수하기 위한 합동 토벌 작전입니다."
      },
      {
        "id": "hb_wan_night",
        "year": 197,
        "yearRange": [
          196,
          199
        ],
        "title": "완성 야습전",
        "nodeIds": [
          "wan",
          "xinya"
        ],
        "factions": [
          "wei",
          "liu_biao",
          "yellow_turbans"
        ],
        "summary": "남양 완의 성곽과 보급로를 두고 기습전이 벌어집니다. 좁은 성문과 외곽 진지를 둘러싼 난전 속에서 적의 포위를 뚫고 전선을 안정시켜야 합니다."
      },
      {
        "id": "hb_xiapi",
        "year": 198,
        "yearRange": [
          197,
          200
        ],
        "title": "하비 수공전",
        "nodeIds": [
          "xiapi",
          "xuzhou"
        ],
        "factions": [
          "lu_bu",
          "wei",
          "shu"
        ],
        "summary": "천하무쌍 여포군이 농성하는 하비성을 사수·기수의 물길과 포위망으로 압박하는 공성전입니다. 외곽 기병 기지를 먼저 무력화해 성채의 숨통을 끊어야 합니다."
      },
      {
        "id": "hb_guandu",
        "year": 200,
        "yearRange": [
          198,
          203
        ],
        "title": "관도대전",
        "nodeIds": [
          "guandu",
          "ye",
          "puyang",
          "xuchang",
          "pingyuan"
        ],
        "factions": [
          "wei",
          "yuan_shao"
        ],
        "summary": "하북의 대군과 중원의 정예가 황하 남안 관도에서 천하의 명운을 걸고 대치합니다. 정면 방어선을 버텨내며 적의 군량 보급 거점을 기습 타격해 전세를 뒤집는 세기의 결전입니다."
      },
      {
        "id": "hb_bowangpo",
        "year": 202,
        "yearRange": [
          201,
          207
        ],
        "title": "박망파 · 신야 방어전",
        "nodeIds": [
          "xinya",
          "wan",
          "xiangyang"
        ],
        "factions": [
          "shu",
          "wei"
        ],
        "summary": "형주 북쪽 관문 신야로 밀려드는 대군에 맞서 협곡 지형과 화공을 활용한 정교한 요격전이 펼쳐집니다. 적 선봉대의 예봉을 꺾어 형북 전선을 지켜내야 합니다."
      },
      {
        "id": "hb_ye_siege",
        "year": 204,
        "yearRange": [
          203,
          207
        ],
        "title": "업성 공략전",
        "nodeIds": [
          "ye",
          "nanpi",
          "jinyang"
        ],
        "factions": [
          "wei",
          "yuan_shao"
        ],
        "summary": "관도 패배 이후 흔들리는 하북 본거지 업성을 향한 총공세가 시작됩니다. 겹겹의 성벽과 외곽 보루를 돌파해 하북 전역의 패권을 확정 지어야 합니다."
      },
      {
        "id": "hb_bailang",
        "year": 207,
        "yearRange": [
          205,
          209
        ],
        "title": "백랑산 · 요동 원정",
        "nodeIds": [
          "beiping",
          "liaodong"
        ],
        "factions": [
          "wei",
          "gongsun_zan",
          "yuan_shao"
        ],
        "summary": "북방 변경 너머 잔존 세력이 연합해 후방을 위협합니다. 험준한 산악 행군로를 따라 기습 기동을 감행해 동북 전선을 완전히 평정해야 합니다."
      },
      {
        "id": "hb_changban",
        "year": 208,
        "yearRange": [
          207,
          210
        ],
        "title": "장판파 추격전",
        "nodeIds": [
          "xiangyang",
          "jiangling",
          "xinya"
        ],
        "factions": [
          "wei",
          "shu"
        ],
        "summary": "형주를 따라 남하하는 정예 기병대가 강릉을 향해 이동하는 아군 전선을 거세게 압박합니다. 요충지와 다리를 사수하며 적의 추격 예봉을 꺾는 필사의 전투입니다."
      },
      {
        "id": "hb_chibi",
        "year": 208,
        "yearRange": [
          206,
          212
        ],
        "title": "적벽대전",
        "nodeIds": [
          "chibi",
          "jiangxia",
          "chaisang",
          "jiangling"
        ],
        "factions": [
          "wei",
          "shu",
          "wu"
        ],
        "allianceMode": {
          "sideA": [
            "wei"
          ],
          "sideB": [
            "shu",
            "wu"
          ],
          "label": "위 vs 촉·오 연합"
        },
        "summary": "장강 북안에 집결한 위군 대함대와 이에 맞선 촉·오 연합군이 적벽에서 천하의 운명을 걸고 격돌합니다. 화공과 수군 기동이 교차하는 위 대 촉·오 연합 구도의 세기적 결전입니다."
      },
      {
        "id": "hb_nanjun",
        "year": 209,
        "yearRange": [
          209,
          213
        ],
        "title": "남군 · 형남 평정전",
        "nodeIds": [
          "jiangling",
          "changsha",
          "wuling",
          "lingling",
          "guiyang"
        ],
        "factions": [
          "shu",
          "wu",
          "wei"
        ],
        "summary": "적벽의 포연이 가시기도 전에 천하 제일의 요충 형주 남군과 형남 4군을 차지하기 위한 속도전이 벌어집니다. 먼저 거점을 장악해 중원·강동·익주로 뻗는 발판을 확보해야 합니다."
      },
      {
        "id": "hb_tongguan",
        "year": 211,
        "yearRange": [
          210,
          214
        ],
        "title": "동관 · 서량 대전",
        "nodeIds": [
          "changan",
          "anding",
          "xiliang",
          "tianshui"
        ],
        "factions": [
          "wei",
          "ma_teng"
        ],
        "summary": "서량 철기병의 거센 돌격과 관중 수비군이 동관과 위수 일대에서 정면 충돌합니다. 기동력이 뛰어난 적 기병의 보급선을 끊고 서북 관중의 주도권을 잡아야 합니다."
      },
      {
        "id": "hb_yizhou_campaign",
        "year": 214,
        "yearRange": [
          212,
          216
        ],
        "title": "익주 공략전 (입촉)",
        "nodeIds": [
          "chengdu",
          "jiangzhou",
          "yongan",
          "hanzhong"
        ],
        "factions": [
          "shu",
          "liu_zhang"
        ],
        "summary": "천부의 땅 파촉을 차지해 천하삼분의 기틀을 세우기 위한 대원정이 시작됩니다. 험준한 협곡과 관문 수비대를 돌파해 성도의 문을 열어야 합니다."
      },
      {
        "id": "hb_hefei",
        "year": 215,
        "yearRange": [
          213,
          219
        ],
        "title": "합비 대전",
        "nodeIds": [
          "hefei",
          "shouchun",
          "lujiang",
          "jianye"
        ],
        "factions": [
          "wu",
          "wei"
        ],
        "summary": "강동 대군이 북상해 합비성을 압박하고, 중원의 정예 수비대가 철벽 항전으로 맞섭니다. 장강 북안과 회남의 관문을 두고 양군의 정예가 맞부딪히는 치열한 공방전입니다."
      },
      {
        "id": "hb_hanzhong",
        "year": 219,
        "yearRange": [
          217,
          221
        ],
        "title": "한중 공방전 (정군산)",
        "nodeIds": [
          "hanzhong",
          "shangyong",
          "changan"
        ],
        "factions": [
          "shu",
          "wei"
        ],
        "summary": "파촉의 북쪽 관문이자 관중 진출의 발판인 한중을 두고 위와 촉이 총력을 기울입니다. 정군산 일대의 고지 우세를 확보해 적 주력군을 무너뜨려야 합니다."
      },
      {
        "id": "hb_fancheng",
        "year": 219,
        "yearRange": [
          218,
          221
        ],
        "title": "번성 · 양양 수몰전",
        "nodeIds": [
          "xiangyang",
          "jiangling",
          "wan"
        ],
        "factions": [
          "shu",
          "wei",
          "wu"
        ],
        "summary": "형주에서 북상한 주력이 양양·번성을 압박하는 사이 강동 세력이 배후를 노리며 3국이 얽힙니다. 홍수와 증원군이 변수로 작용하는 숨 막히는 대전투입니다."
      },
      {
        "id": "hb_yiling",
        "year": 222,
        "yearRange": [
          220,
          225
        ],
        "title": "이릉 대전",
        "nodeIds": [
          "yongan",
          "jiangling",
          "wuling",
          "jiangzhou"
        ],
        "factions": [
          "shu",
          "wu"
        ],
        "summary": "형주 탈환을 외치며 동진한 대군과 이를 요격하는 강동 방어군이 장강 삼협과 수림 지대에서 정면 충돌합니다. 길게 늘어진 진영과 화공의 위협을 극복해야 하는 결전입니다."
      },
      {
        "id": "hb_nanman",
        "year": 225,
        "yearRange": [
          223,
          227
        ],
        "title": "남만 정벌전",
        "nodeIds": [
          "jianning",
          "yunnan"
        ],
        "factions": [
          "shu",
          "wu"
        ],
        "summary": "서남 변방의 험준한 밀림과 산악 지대에서 대규모 반란이 일어났습니다. 북벌을 앞두고 후방 안정을 다지기 위해 남중 깊숙한 거점을 평정해야 합니다."
      },
      {
        "id": "hb_northern_exp",
        "year": 228,
        "yearRange": [
          226,
          231
        ],
        "title": "제갈량 1차 북벌 · 가정 전투",
        "nodeIds": [
          "tianshui",
          "anding",
          "changan",
          "hanzhong"
        ],
        "factions": [
          "shu",
          "wei"
        ],
        "summary": "기산과 량주 남부로 진출한 북벌군과 이를 차단하려는 방어군이 전략 요충 가정을 두고 맞붙습니다. 산악 보급로를 장악하는 쪽이 관중의 열쇠를 쥐게 됩니다."
      },
      {
        "id": "hb_wuzhang",
        "year": 234,
        "yearRange": [
          232,
          245
        ],
        "title": "오장원 최후 결전",
        "nodeIds": [
          "changan",
          "tianshui",
          "hanzhong"
        ],
        "factions": [
          "shu",
          "wei"
        ],
        "summary": "위수를 사이에 두고 두 거대 세력이 마지막 국력을 쏟아붓는 대치전입니다. 교착된 지구전을 깨고 관중의 관문을 돌파해 천하의 명운을 결정지어야 합니다."
      }
    ],
    "timeline": [
      {
        "minProgress": 0,
        "year": 184
      },
      {
        "minProgress": 0.18,
        "year": 194
      },
      {
        "minProgress": 0.36,
        "year": 200
      },
      {
        "minProgress": 0.52,
        "year": 208
      },
      {
        "minProgress": 0.68,
        "year": 215
      },
      {
        "minProgress": 0.8,
        "year": 222
      },
      {
        "minProgress": 0.92,
        "year": 228
      },
      {
        "minProgress": 1,
        "year": 234
      }
    ],
    "timelineInfinite": {
      "startYear": 184,
      "yearsPerMission": 3,
      "endYear": 234,
      "afterEnd": "hold"
    },
    "timelineNote": "캠페인의 현재 연도. 진행도 = 끝낸 미션 수 / 미션 수 한도(historicalEvents의 minProgress와 같은 축). 두 점 사이는 직선으로 잇는다. 무한 모드는 미션 하나에 3년씩, 234년에 이르면 그대로 머문다. 인물의 activeYears와 세력의 eras가 이 연도를 쓴다.",
    "territoryMap": {
      "han_001": "gongsun_zan",
      "han_003": "gongsun_zan",
      "han_004": "gongsun_zan",
      "han_005": "gongsun_zan",
      "han_006": "gongsun_zan",
      "han_010": "gongsun_zan",
      "han_011": "gongsun_zan",
      "han_015": "gongsun_zan",
      "han_017": "gongsun_zan",
      "han_018": "gongsun_zan",
      "han_020": "gongsun_zan",
      "han_022": "gongsun_zan",
      "han_027": "gongsun_zan",
      "han_008": "yuan_shao",
      "han_012": "yuan_shao",
      "han_014": "yuan_shao",
      "han_016": "yuan_shao",
      "han_019": "yuan_shao",
      "han_021": "yuan_shao",
      "han_023": "yuan_shao",
      "han_025": "yuan_shao",
      "han_028": "yuan_shao",
      "han_029": "yuan_shao",
      "han_030": "yuan_shao",
      "han_031": "yuan_shao",
      "han_032": "yuan_shao",
      "han_033": "yuan_shao",
      "han_034": "yuan_shao",
      "han_035": "yuan_shao",
      "han_037": "yuan_shao",
      "han_038": "yuan_shao",
      "han_040": "yuan_shao",
      "han_041": "yuan_shao",
      "han_042": "yuan_shao",
      "han_043": "yuan_shao",
      "han_044": "yuan_shao",
      "han_045": "yuan_shao",
      "han_002": "ma_teng",
      "han_007": "ma_teng",
      "han_009": "ma_teng",
      "han_013": "ma_teng",
      "han_024": "ma_teng",
      "han_026": "ma_teng",
      "han_036": "ma_teng",
      "han_039": "ma_teng",
      "han_048": "ma_teng",
      "han_052": "ma_teng",
      "han_071": "ma_teng",
      "han_046": "dong_zhuo",
      "han_053": "dong_zhuo",
      "han_055": "dong_zhuo",
      "han_061": "dong_zhuo",
      "han_065": "dong_zhuo",
      "han_066": "dong_zhuo",
      "han_070": "dong_zhuo",
      "han_047": "wei",
      "han_049": "wei",
      "han_050": "wei",
      "han_054": "wei",
      "han_056": "wei",
      "han_057": "wei",
      "han_058": "wei",
      "han_059": "wei",
      "han_060": "wei",
      "han_062": "wei",
      "han_063": "wei",
      "han_067": "wei",
      "han_069": "wei",
      "han_074": "wei",
      "han_076": "wei",
      "han_079": "yellow_turbans",
      "han_080": "yellow_turbans",
      "han_051": "lu_bu",
      "han_064": "lu_bu",
      "han_068": "lu_bu",
      "han_072": "lu_bu",
      "han_073": "lu_bu",
      "han_075": "lu_bu",
      "han_077": "lu_bu",
      "han_084": "yuan_shu",
      "han_091": "liu_biao",
      "han_095": "shu",
      "han_097": "shu",
      "han_102": "shu",
      "han_103": "shu",
      "han_078": "liu_zhang",
      "han_081": "liu_zhang",
      "han_082": "liu_zhang",
      "han_083": "liu_zhang",
      "han_085": "liu_zhang",
      "han_092": "liu_zhang",
      "han_093": "liu_zhang",
      "han_098": "liu_zhang",
      "han_099": "liu_zhang",
      "han_100": "liu_zhang",
      "han_101": "liu_zhang",
      "han_104": "liu_zhang",
      "han_086": "wu",
      "han_087": "wu",
      "han_088": "wu",
      "han_089": "wu",
      "han_090": "wu",
      "han_094": "wu",
      "han_096": "wu",
      "han_105": "wu",
      "han_106": "wu",
      "han_107": "wu",
      "han_108": "wu",
      "han_109": "wu",
      "han_110": "wu",
      "han_111": "wu"
    },
    "heroes": [
      {
        "id": "caocao",
        "name": "조조",
        "title": "위(魏) 군주",
        "race": "Terran",
        "status": "Alive",
        "level": 1,
        "xp": 0,
        "nextXp": 60,
        "hp": 200,
        "armor": 2,
        "damage": 18,
        "kills": 0
      },
      {
        "id": "liubei",
        "name": "유비",
        "title": "촉(蜀) 군주",
        "race": "Zerg",
        "status": "Alive",
        "level": 1,
        "xp": 0,
        "nextXp": 60,
        "hp": 220,
        "armor": 2,
        "damage": 22,
        "kills": 0
      },
      {
        "id": "sunjian",
        "name": "손견",
        "title": "오(吳) 군주",
        "race": "Protoss",
        "status": "Alive",
        "level": 1,
        "xp": 0,
        "nextXp": 60,
        "hp": 260,
        "armor": 3,
        "damage": 28,
        "kills": 0
      }
    ],
    "briefingMedium": "in_person",
    "briefingCast": {
      "note": "브리핑 회의 등장 인물(삼국지는 직접 찾아와 대면하는 회의). adjutants는 플레이어 종족별 부관, factionMembers는 세력별 회의 인물(플레이어 세력이면 아군, 아니면 적). 설명은 SCENARIO.md와 docs/SCENARIO_GUIDE.md ⑪절. traits는 scenarios/character_traits.json의 캐릭터성 id, activeYears는 정사 기준으로 그 인물이 이 세력에서 활동한 해(서기)다. 플레이어는 자기 세력의 그 시대 주군이다(세력의 eras). 부관은 eras의 adjutantId, 없으면 adjutants의 사람이다.",
      "adjutants": {
        "Terran": {
          "id": "xiahou_dun",
          "name": "하후돈",
          "title": "조조가 거병할 때부터 따른 장수",
          "factionId": "wei",
          "relation": "subordinate",
          "playerTitle": "기도위",
          "playerAddress": "주공",
          "speechStyle": "거칠고 직선적인 무장의 말투. 주군에게는 충직하다",
          "traits": [
            "reckless_hothead",
            "loyal_guardian"
          ],
          "activeYears": [
            189,
            220
          ],
          "portraitUnitId": 32,
          "portraitUnit": "Firebat",
          "hqScene": "조조군 본영 군막"
        },
        "Zerg": {
          "id": "jian_yong",
          "name": "간옹",
          "title": "유비의 고향 친구이자 종사",
          "factionId": "shu",
          "relation": "subordinate",
          "playerTitle": "의병장",
          "playerAddress": "주공",
          "speechStyle": "느긋하고 거리낌 없는 말투. 농담을 섞는다",
          "traits": [
            "cynical_joker",
            "silver_tongued_diplomat"
          ],
          "activeYears": [
            184,
            214
          ],
          "portraitUnitId": 42,
          "portraitUnit": "Overlord",
          "hqScene": "유비군 군막"
        },
        "Protoss": {
          "id": "han_dang",
          "name": "한당",
          "title": "손씨 3대를 섬긴 장수",
          "factionId": "wu",
          "relation": "subordinate",
          "playerTitle": "좌군사마",
          "playerAddress": "주공",
          "speechStyle": "말수가 적고 무게 있는 노장의 말투. 지난 전장을 빗대어 짧게 충고한다",
          "traits": [
            "grizzled_mentor",
            "loyal_guardian"
          ],
          "activeYears": [
            184,
            227
          ],
          "portraitUnitId": 60,
          "portraitUnit": "Corsair",
          "hqScene": "손씨 강동군 장강 수채 군막"
        }
      },
      "factionMembers": {
        "wei": [
          {
            "id": "caocao",
            "name": "조조",
            "title": "조조군 주군",
            "isLeader": true,
            "portraitUnitId": 1,
            "portraitUnit": "Ghost",
            "speechStyle": "호방하고 날카로운 군주",
            "personality": "냉소, 상대를 시세 모르는 자로 비웃음",
            "traits": [
              "decisive_leader",
              "ruthless_pragmatist"
            ],
            "activeYears": [
              184,
              220
            ]
          },
          {
            "id": "xiahou_dun",
            "name": "하후돈",
            "title": "조조군 장수",
            "isLeader": false,
            "portraitUnitId": 32,
            "portraitUnit": "Firebat",
            "speechStyle": "거칠고 직선적인 무장",
            "personality": "호전적, 일전 요구",
            "traits": [
              "reckless_hothead",
              "loyal_guardian"
            ],
            "activeYears": [
              189,
              220
            ]
          },
          {
            "id": "xun_yu",
            "name": "순욱",
            "title": "조조군 모사",
            "isLeader": false,
            "portraitUnitId": 9,
            "portraitUnit": "Science Vessel",
            "speechStyle": "차분하고 논리적인 문관",
            "personality": "명분을 내세운 냉정한 지적",
            "traits": [
              "cold_strategist",
              "idealist_righteous"
            ],
            "activeYears": [
              191,
              212
            ]
          },
          {
            "id": "zhang_liao",
            "name": "장료",
            "title": "조조군 장수",
            "isLeader": false,
            "portraitUnitId": 0,
            "portraitUnit": "Marine",
            "speechStyle": "짧고 결연한 무장의 말",
            "personality": "자신감, 기습 예고",
            "traits": [
              "gambler_bold",
              "stoic_silent"
            ],
            "activeYears": [
              198,
              222
            ]
          },
          {
            "id": "cao_pi",
            "name": "조비",
            "title": "조조의 맏아들, 위왕을 거쳐 위 황제",
            "isLeader": true,
            "portraitUnitId": 12,
            "portraitUnit": "Battlecruiser",
            "speechStyle": "차갑고 계산적인 젊은 군주의 말투. 문장을 즐겨 인용한다",
            "personality": "의심, 정적을 견제하는 냉정함",
            "traits": [
              "cold_strategist",
              "paranoid_watcher"
            ],
            "activeYears": [
              211,
              226
            ]
          },
          {
            "id": "cao_rui",
            "name": "조예",
            "title": "위 황제 (조비의 아들)",
            "isLeader": true,
            "portraitUnitId": 8,
            "portraitUnit": "Wraith",
            "speechStyle": "총명하고 엄한 젊은 황제의 말투",
            "personality": "자존심, 위의 정통을 내세운 위압",
            "traits": [
              "decisive_leader",
              "proud_aristocrat"
            ],
            "activeYears": [
              226,
              239
            ]
          },
          {
            "id": "sima_yi",
            "name": "사마의",
            "title": "조조·조비·조예를 섬긴 모사·장수",
            "isLeader": false,
            "portraitUnitId": 9,
            "portraitUnit": "Science Vessel",
            "speechStyle": "느리고 신중한 말투. 속내를 드러내지 않는다",
            "personality": "인내, 상대가 지치기를 기다리는 냉정함",
            "traits": [
              "veteran_cautious",
              "schemer_with_secret"
            ],
            "activeYears": [
              208,
              251
            ]
          }
        ],
        "shu": [
          {
            "id": "liu_bei",
            "name": "유비",
            "title": "유비군 주군",
            "isLeader": true,
            "portraitUnitId": 45,
            "portraitUnit": "Queen",
            "speechStyle": "인자하고 겸손한 말투",
            "personality": "대의명분, 한실을 내세운 꾸짖음",
            "traits": [
              "idealist_righteous",
              "compassionate_guardian"
            ],
            "activeYears": [
              184,
              223
            ]
          },
          {
            "id": "guan_yu",
            "name": "관우",
            "title": "유비군 장수",
            "isLeader": false,
            "portraitUnitId": 39,
            "portraitUnit": "Ultralisk",
            "speechStyle": "위엄 있고 느린 말투",
            "personality": "자부심, 상대를 소인배로 봄",
            "traits": [
              "honor_bound",
              "proud_aristocrat"
            ],
            "activeYears": [
              184,
              219
            ]
          },
          {
            "id": "zhang_fei",
            "name": "장비",
            "title": "유비군 장수",
            "isLeader": false,
            "portraitUnitId": 38,
            "portraitUnit": "Hydralisk",
            "speechStyle": "우렁차고 다혈질인 말투",
            "personality": "분노, 고함과 도발",
            "traits": [
              "reckless_hothead",
              "brash_showoff"
            ],
            "activeYears": [
              184,
              221
            ]
          },
          {
            "id": "zhuge_liang",
            "name": "제갈량",
            "title": "유비군 군사",
            "isLeader": false,
            "portraitUnitId": 46,
            "portraitUnit": "Defiler",
            "speechStyle": "침착하고 깊은 책사의 말투",
            "personality": "여유로운 냉소, 계략 암시",
            "traits": [
              "cold_strategist",
              "veteran_cautious"
            ],
            "activeYears": [
              207,
              234
            ]
          },
          {
            "id": "liu_shan",
            "name": "유선",
            "title": "촉한 황제 (유비의 아들)",
            "isLeader": true,
            "portraitUnitId": 45,
            "portraitUnit": "Queen",
            "speechStyle": "유순하고 온화한 젊은 황제의 말투",
            "personality": "선황의 대업을 잇겠다는 다짐",
            "traits": [
              "indecisive_ruler"
            ],
            "activeYears": [
              223,
              263
            ]
          },
          {
            "id": "jian_yong",
            "name": "간옹",
            "title": "유비의 고향 친구이자 종사",
            "isLeader": false,
            "portraitUnitId": 42,
            "portraitUnit": "Overlord",
            "speechStyle": "느긋하고 거리낌 없는 말투. 농담을 섞는다",
            "personality": "능청스러운 조롱",
            "traits": [
              "cynical_joker",
              "silver_tongued_diplomat"
            ],
            "activeYears": [
              184,
              214
            ]
          },
          {
            "id": "sun_qian",
            "name": "손건",
            "title": "유비군 종사",
            "isLeader": false,
            "portraitUnitId": 42,
            "portraitUnit": "Overlord",
            "speechStyle": "온화하고 공손한 문관의 말투. 백성과 대의를 자주 말한다",
            "personality": "대의를 내세운 정중한 꾸짖음",
            "traits": [
              "silver_tongued_diplomat",
              "loyal_guardian"
            ],
            "activeYears": [
              194,
              214
            ]
          },
          {
            "id": "jiang_wei",
            "name": "강유",
            "title": "촉한 장수 (제갈량의 후계자)",
            "isLeader": false,
            "portraitUnitId": 43,
            "portraitUnit": "Mutalisk",
            "speechStyle": "젊고 결연한 무장의 말투",
            "personality": "북벌을 잇겠다는 집념",
            "traits": [
              "defiant_underdog",
              "gambler_bold"
            ],
            "activeYears": [
              228,
              263
            ]
          }
        ],
        "wu": [
          {
            "id": "sun_jian",
            "name": "손견",
            "title": "손견군 주군 (장사 태수 · 파로장군)",
            "isLeader": true,
            "portraitUnitId": 66,
            "portraitUnit": "Dragoon",
            "speechStyle": "용맹하고 호쾌한 말투",
            "personality": "자부심, 강동의 호랑이라는 위세",
            "traits": [
              "decisive_leader",
              "reckless_hothead"
            ],
            "activeYears": [
              184,
              191
            ]
          },
          {
            "id": "sun_ce",
            "name": "손책",
            "title": "토역장군 · 회계 태수",
            "isLeader": true,
            "portraitUnitId": 65,
            "portraitUnit": "Zealot",
            "speechStyle": "젊고 호쾌하며 거침없는 말투",
            "personality": "자신감, 강동을 단숨에 평정했다는 기세",
            "traits": [
              "gambler_bold",
              "glory_seeker"
            ],
            "activeYears": [
              192,
              200
            ]
          },
          {
            "id": "sun_quan",
            "name": "손권",
            "title": "강동 손씨 가문 군주 (손책의 아우)",
            "isLeader": true,
            "portraitUnitId": 71,
            "portraitUnit": "Arbiter",
            "speechStyle": "신중하고 무게 있는 말투",
            "personality": "냉정한 계산, 강동 수성 의지, 형세에 따라 동맹을 고름",
            "traits": [
              "veteran_cautious",
              "cunning_opportunist"
            ],
            "activeYears": [
              200,
              252
            ]
          },
          {
            "id": "zhou_yu",
            "name": "주유",
            "title": "손책·손권 휘하 도독",
            "isLeader": false,
            "portraitUnitId": 67,
            "portraitUnit": "High Templar",
            "speechStyle": "자신만만하고 우아한 말투",
            "personality": "자신감, 화공으로 태워 버리겠다는 위협",
            "traits": [
              "cold_strategist",
              "gambler_bold"
            ],
            "activeYears": [
              195,
              210
            ]
          },
          {
            "id": "huang_gai",
            "name": "황개",
            "title": "손씨 3대를 섬긴 노장",
            "isLeader": false,
            "portraitUnitId": 65,
            "portraitUnit": "Zealot",
            "speechStyle": "투박하고 충직한 노장",
            "personality": "고집, 몸을 던지는 각오",
            "traits": [
              "loyal_guardian",
              "gambler_bold"
            ],
            "activeYears": [
              184,
              215
            ]
          },
          {
            "id": "han_dang",
            "name": "한당",
            "title": "손씨 3대를 섬긴 장수",
            "isLeader": false,
            "portraitUnitId": 60,
            "portraitUnit": "Corsair",
            "speechStyle": "말수가 적고 무게 있는 노장의 말투. 지난 전장을 빗대어 짧게 충고한다",
            "personality": "노련함, 물러서지 않는 고집",
            "traits": [
              "grizzled_mentor",
              "loyal_guardian"
            ],
            "activeYears": [
              184,
              227
            ]
          },
          {
            "id": "lu_su",
            "name": "노숙",
            "title": "손권 휘하 도독 (주유의 후임)",
            "isLeader": false,
            "portraitUnitId": 67,
            "portraitUnit": "High Templar",
            "speechStyle": "대범하고 시원한 말투. 천하의 형세를 크게 말한다",
            "personality": "대국을 내세운 담판",
            "traits": [
              "silver_tongued_diplomat",
              "gambler_bold"
            ],
            "activeYears": [
              200,
              217
            ]
          },
          {
            "id": "lu_meng",
            "name": "여몽",
            "title": "손권 휘하 장수 (형주를 되찾은 장수)",
            "isLeader": false,
            "portraitUnitId": 66,
            "portraitUnit": "Dragoon",
            "speechStyle": "짧고 날카로운 무장의 말투",
            "personality": "상대를 방심시키는 계략",
            "traits": [
              "gambler_bold",
              "schemer_with_secret"
            ],
            "activeYears": [
              200,
              219
            ]
          },
          {
            "id": "lu_xun",
            "name": "육손",
            "title": "손권 휘하 대도독 (이릉의 승장)",
            "isLeader": false,
            "portraitUnitId": 71,
            "portraitUnit": "Arbiter",
            "speechStyle": "겸손하고 차분한 말투. 서두르지 않는다",
            "personality": "기다렸다가 한 번에 태우는 냉정함",
            "traits": [
              "veteran_cautious",
              "cold_strategist"
            ],
            "activeYears": [
              203,
              245
            ]
          }
        ],
        "yellow_turbans": [
          {
            "id": "zhang_jiao",
            "name": "장각",
            "title": "황건적 대현량사",
            "isLeader": true,
            "portraitUnitId": 46,
            "portraitUnit": "Defiler",
            "speechStyle": "주술 같은 예언조 말투",
            "personality": "광신, 창천이 죽었다는 선언",
            "traits": [
              "zealous_believer",
              "ancient_sage"
            ],
            "activeYears": [
              184,
              184
            ]
          },
          {
            "id": "zhang_bao",
            "name": "장보",
            "title": "황건적 지공장군",
            "isLeader": false,
            "portraitUnitId": 45,
            "portraitUnit": "Queen",
            "speechStyle": "음산한 위협",
            "personality": "광신, 요술 과시",
            "traits": [
              "zealous_believer",
              "mocking_trickster"
            ],
            "activeYears": [
              184,
              184
            ]
          },
          {
            "id": "zhang_liang",
            "name": "장량",
            "title": "황건적 인공장군",
            "isLeader": false,
            "portraitUnitId": 38,
            "portraitUnit": "Hydralisk",
            "speechStyle": "거칠고 성급한 말투",
            "personality": "분노, 무리의 숫자 과시",
            "traits": [
              "reckless_hothead",
              "brash_showoff"
            ],
            "activeYears": [
              184,
              184
            ]
          }
        ],
        "dong_zhuo": [
          {
            "id": "dong_zhuo",
            "name": "동탁",
            "title": "동탁군 상국",
            "isLeader": true,
            "portraitUnitId": 12,
            "portraitUnit": "Battlecruiser",
            "speechStyle": "탐욕스럽고 거만한 권신",
            "personality": "오만, 황제를 손에 쥔 자의 협박",
            "traits": [
              "arrogant_conqueror",
              "sadistic_tormentor"
            ],
            "activeYears": [
              189,
              192
            ]
          },
          {
            "id": "li_ru",
            "name": "이유",
            "title": "동탁군 낭중령 (모사)",
            "isLeader": false,
            "portraitUnitId": 1,
            "portraitUnit": "Ghost",
            "speechStyle": "음험하고 차가운 말투",
            "personality": "냉소, 독계 암시",
            "traits": [
              "schemer_with_secret",
              "ruthless_pragmatist"
            ],
            "activeYears": [
              189,
              192
            ]
          },
          {
            "id": "hua_xiong",
            "name": "화웅",
            "title": "동탁군 장수",
            "isLeader": false,
            "portraitUnitId": 32,
            "portraitUnit": "Firebat",
            "speechStyle": "거칠고 자만한 무장",
            "personality": "도발, 목을 베겠다는 큰소리",
            "traits": [
              "brash_showoff"
            ],
            "activeYears": [
              189,
              191
            ]
          }
        ],
        "yuan_shao": [
          {
            "id": "yuan_shao",
            "name": "원소",
            "title": "원소군 맹주",
            "isLeader": true,
            "portraitUnitId": 12,
            "portraitUnit": "Battlecruiser",
            "speechStyle": "명문가 출신의 점잖고 거만한 말투",
            "personality": "오만, 가문과 대군 과시",
            "traits": [
              "proud_aristocrat",
              "indecisive_ruler"
            ],
            "activeYears": [
              189,
              202
            ]
          },
          {
            "id": "tian_feng",
            "name": "전풍",
            "title": "원소군 모사",
            "isLeader": false,
            "portraitUnitId": 9,
            "portraitUnit": "Science Vessel",
            "speechStyle": "고지식하고 직언하는 말투",
            "personality": "냉정한 경고",
            "traits": [
              "veteran_cautious",
              "paranoid_watcher"
            ],
            "activeYears": [
              191,
              200
            ]
          },
          {
            "id": "yan_liang",
            "name": "안량",
            "title": "원소군 장수",
            "isLeader": false,
            "portraitUnitId": 3,
            "portraitUnit": "Goliath",
            "speechStyle": "자신만만한 무장",
            "personality": "호전적 도발",
            "traits": [
              "brash_showoff",
              "glory_seeker"
            ],
            "activeYears": [
              191,
              200
            ]
          }
        ],
        "gongsun_zan": [
          {
            "id": "gongsun_zan",
            "name": "공손찬",
            "title": "공손찬군 분무장군",
            "isLeader": true,
            "portraitUnitId": 2,
            "portraitUnit": "Vulture",
            "speechStyle": "날래고 자부심 강한 기병 장수",
            "personality": "오만, 백마 기병 과시",
            "traits": [
              "brash_showoff",
              "arrogant_conqueror"
            ],
            "activeYears": [
              189,
              199
            ]
          },
          {
            "id": "tian_kai",
            "name": "전해",
            "title": "공손찬군 청주 자사",
            "isLeader": false,
            "portraitUnitId": 0,
            "portraitUnit": "Marine",
            "speechStyle": "충직하고 딱딱한 말투",
            "personality": "완고한 경고",
            "traits": [
              "loyal_guardian"
            ],
            "activeYears": [
              191,
              199
            ]
          },
          {
            "id": "yan_gang",
            "name": "엄강",
            "title": "공손찬군 장수",
            "isLeader": false,
            "portraitUnitId": 58,
            "portraitUnit": "Valkyrie",
            "speechStyle": "짧고 성급한 무장의 말",
            "personality": "도발",
            "traits": [
              "reckless_hothead"
            ],
            "activeYears": [
              191,
              192
            ]
          }
        ],
        "yuan_shu": [
          {
            "id": "yuan_shu",
            "name": "원술",
            "title": "원술군 군주",
            "isLeader": true,
            "portraitUnitId": 72,
            "portraitUnit": "Carrier",
            "speechStyle": "허세 가득한 귀족 말투",
            "personality": "오만, 스스로 천명을 받았다는 망상",
            "traits": [
              "proud_aristocrat",
              "arrogant_blunderer"
            ],
            "activeYears": [
              189,
              199
            ]
          },
          {
            "id": "ji_ling",
            "name": "기령",
            "title": "원술군 장수",
            "isLeader": false,
            "portraitUnitId": 65,
            "portraitUnit": "Zealot",
            "speechStyle": "우직한 무장",
            "personality": "고집스러운 위협",
            "traits": [
              "loyal_guardian"
            ],
            "activeYears": [
              194,
              199
            ]
          },
          {
            "id": "zhang_xun",
            "name": "장훈",
            "title": "원술군 장수",
            "isLeader": false,
            "portraitUnitId": 66,
            "portraitUnit": "Dragoon",
            "speechStyle": "아첨 섞인 말투",
            "personality": "비굴한 허세",
            "traits": [
              "cunning_opportunist"
            ],
            "activeYears": [
              195,
              199
            ]
          }
        ],
        "lu_bu": [
          {
            "id": "lu_bu",
            "name": "여포",
            "title": "여포군 군주",
            "isLeader": true,
            "portraitUnitId": 3,
            "portraitUnit": "Goliath",
            "speechStyle": "오만하고 짧은 무인의 말",
            "personality": "천하무적을 자부하는 오만, 조롱",
            "traits": [
              "brash_showoff",
              "cunning_opportunist"
            ],
            "activeYears": [
              189,
              198
            ]
          },
          {
            "id": "chen_gong",
            "name": "진궁",
            "title": "여포군 모사",
            "isLeader": false,
            "portraitUnitId": 1,
            "portraitUnit": "Ghost",
            "speechStyle": "냉정하고 날 선 책사의 말투",
            "personality": "냉소, 배신자를 꾸짖음",
            "traits": [
              "cold_strategist",
              "grudge_rival"
            ],
            "activeYears": [
              194,
              198
            ]
          },
          {
            "id": "gao_shun",
            "name": "고순",
            "title": "여포군 함진영 장수",
            "isLeader": false,
            "portraitUnitId": 0,
            "portraitUnit": "Marine",
            "speechStyle": "말수 적고 단호한 말투",
            "personality": "묵직한 경고",
            "traits": [
              "stoic_silent",
              "loyal_guardian"
            ],
            "activeYears": [
              194,
              198
            ]
          }
        ],
        "liu_biao": [
          {
            "id": "liu_biao",
            "name": "유표",
            "title": "유표군 형주 목",
            "isLeader": true,
            "portraitUnitId": 67,
            "portraitUnit": "High Templar",
            "speechStyle": "점잖고 우유부단한 말투",
            "personality": "형주의 부와 명망을 내세운 훈계",
            "traits": [
              "indecisive_ruler",
              "proud_aristocrat"
            ],
            "activeYears": [
              190,
              208
            ]
          },
          {
            "id": "cai_mao",
            "name": "채모",
            "title": "유표군 장수",
            "isLeader": false,
            "portraitUnitId": 70,
            "portraitUnit": "Scout",
            "speechStyle": "교만하고 계산적인 말투",
            "personality": "오만, 형주 병력 과시",
            "traits": [
              "cunning_opportunist"
            ],
            "activeYears": [
              190,
              208
            ]
          },
          {
            "id": "kuai_yue",
            "name": "괴월",
            "title": "유표군 모사",
            "isLeader": false,
            "portraitUnitId": 71,
            "portraitUnit": "Arbiter",
            "speechStyle": "신중하고 차분한 말투",
            "personality": "냉정한 계산",
            "traits": [
              "pragmatic_merchant"
            ],
            "activeYears": [
              190,
              208
            ]
          },
          {
            "id": "liu_cong",
            "name": "유종",
            "title": "유표의 둘째 아들, 형주 목",
            "isLeader": true,
            "portraitUnitId": 67,
            "portraitUnit": "High Templar",
            "speechStyle": "불안하고 조심스러운 말투",
            "personality": "항복을 저울질하는 망설임",
            "traits": [
              "timid_bureaucrat"
            ],
            "activeYears": [
              208,
              208
            ]
          }
        ],
        "liu_zhang": [
          {
            "id": "liu_zhang",
            "name": "유장",
            "title": "유장군 익주 목",
            "isLeader": true,
            "portraitUnitId": 45,
            "portraitUnit": "Queen",
            "speechStyle": "유약하고 조심스러운 말투",
            "personality": "험지를 믿는 허세",
            "traits": [
              "timid_bureaucrat",
              "indecisive_ruler"
            ],
            "activeYears": [
              194,
              214
            ]
          },
          {
            "id": "huang_quan",
            "name": "황권",
            "title": "유장군 모사",
            "isLeader": false,
            "portraitUnitId": 46,
            "portraitUnit": "Defiler",
            "speechStyle": "강직한 직언",
            "personality": "냉정한 경고, 촉도의 험난함 강조",
            "traits": [
              "paranoid_watcher",
              "honor_bound"
            ],
            "activeYears": [
              194,
              214
            ]
          },
          {
            "id": "yan_yan",
            "name": "엄안",
            "title": "유장군 노장",
            "isLeader": false,
            "portraitUnitId": 38,
            "portraitUnit": "Hydralisk",
            "speechStyle": "꼿꼿한 노장의 말투",
            "personality": "목을 내놓을지언정 항복하지 않는 고집",
            "traits": [
              "defiant_underdog",
              "grizzled_mentor"
            ],
            "activeYears": [
              194,
              214
            ]
          }
        ],
        "ma_teng": [
          {
            "id": "ma_teng",
            "name": "마등",
            "title": "마등군 정서장군",
            "isLeader": true,
            "portraitUnitId": 1,
            "portraitUnit": "Ghost",
            "speechStyle": "강직하고 거친 서량 무인",
            "personality": "한실 충신을 자처한 꾸짖음",
            "traits": [
              "idealist_righteous"
            ],
            "activeYears": [
              189,
              211
            ]
          },
          {
            "id": "ma_chao",
            "name": "마초",
            "title": "마등군 장수",
            "isLeader": false,
            "portraitUnitId": 2,
            "portraitUnit": "Vulture",
            "speechStyle": "젊고 혈기 넘치는 말투",
            "personality": "분노, 일전을 청하는 도발",
            "traits": [
              "reckless_hothead",
              "glory_seeker"
            ],
            "activeYears": [
              194,
              214
            ]
          },
          {
            "id": "pang_de",
            "name": "방덕",
            "title": "마등군 장수",
            "isLeader": false,
            "portraitUnitId": 32,
            "portraitUnit": "Firebat",
            "speechStyle": "결연하고 짧은 말",
            "personality": "죽음을 각오한 도발",
            "traits": [
              "loyal_guardian",
              "defiant_underdog"
            ],
            "activeYears": [
              194,
              215
            ]
          }
        ]
      }
    },
    "bonuses": [
      "관도·업 장악 시: 하북 자원 보너스",
      "형주(양양/강릉) 장악 시: 중원·강동 동시 진격로 개방",
      "적벽 승리 시: 공중 함대 해금"
    ],
    "routes": [
      [
        "liaodong",
        "beiping"
      ],
      [
        "beiping",
        "nanpi"
      ],
      [
        "beiping",
        "jinyang"
      ],
      [
        "nanpi",
        "pingyuan"
      ],
      [
        "nanpi",
        "ye"
      ],
      [
        "pingyuan",
        "ye"
      ],
      [
        "pingyuan",
        "beihai"
      ],
      [
        "pingyuan",
        "puyang"
      ],
      [
        "jinyang",
        "ye"
      ],
      [
        "jinyang",
        "luoyang"
      ],
      [
        "jinyang",
        "changan"
      ],
      [
        "ye",
        "guandu"
      ],
      [
        "ye",
        "puyang"
      ],
      [
        "puyang",
        "beihai"
      ],
      [
        "puyang",
        "guandu"
      ],
      [
        "puyang",
        "xuzhou"
      ],
      [
        "beihai",
        "xuzhou"
      ],
      [
        "guandu",
        "luoyang"
      ],
      [
        "guandu",
        "xuchang"
      ],
      [
        "guandu",
        "xuzhou"
      ],
      [
        "xuzhou",
        "xiapi"
      ],
      [
        "xuzhou",
        "xuchang"
      ],
      [
        "xuzhou",
        "shouchun"
      ],
      [
        "xiapi",
        "hefei"
      ],
      [
        "xiapi",
        "jianye"
      ],
      [
        "xiapi",
        "wujun"
      ],
      [
        "luoyang",
        "changan"
      ],
      [
        "luoyang",
        "xuchang"
      ],
      [
        "luoyang",
        "wan"
      ],
      [
        "changan",
        "anding"
      ],
      [
        "changan",
        "tianshui"
      ],
      [
        "changan",
        "hanzhong"
      ],
      [
        "changan",
        "shangyong"
      ],
      [
        "anding",
        "xiliang"
      ],
      [
        "anding",
        "tianshui"
      ],
      [
        "xiliang",
        "tianshui"
      ],
      [
        "tianshui",
        "hanzhong"
      ],
      [
        "xuchang",
        "wan"
      ],
      [
        "xuchang",
        "runan"
      ],
      [
        "xuchang",
        "shouchun"
      ],
      [
        "wan",
        "xinya"
      ],
      [
        "wan",
        "shangyong"
      ],
      [
        "xinya",
        "xiangyang"
      ],
      [
        "xinya",
        "runan"
      ],
      [
        "runan",
        "xiangyang"
      ],
      [
        "runan",
        "chibi"
      ],
      [
        "runan",
        "shouchun"
      ],
      [
        "shouchun",
        "hefei"
      ],
      [
        "hefei",
        "jianye"
      ],
      [
        "hefei",
        "lujiang"
      ],
      [
        "lujiang",
        "jianye"
      ],
      [
        "lujiang",
        "jiangxia"
      ],
      [
        "lujiang",
        "chaisang"
      ],
      [
        "shangyong",
        "xiangyang"
      ],
      [
        "shangyong",
        "yongan"
      ],
      [
        "shangyong",
        "hanzhong"
      ],
      [
        "hanzhong",
        "chengdu"
      ],
      [
        "chengdu",
        "yongan"
      ],
      [
        "chengdu",
        "jiangzhou"
      ],
      [
        "chengdu",
        "jianning"
      ],
      [
        "jianning",
        "yunnan"
      ],
      [
        "jianning",
        "jiangzhou"
      ],
      [
        "jiangzhou",
        "yongan"
      ],
      [
        "yongan",
        "jiangling"
      ],
      [
        "yongan",
        "wuling"
      ],
      [
        "xiangyang",
        "jiangling"
      ],
      [
        "xiangyang",
        "chibi"
      ],
      [
        "jiangling",
        "chibi"
      ],
      [
        "jiangling",
        "wuling"
      ],
      [
        "jiangling",
        "changsha"
      ],
      [
        "chibi",
        "jiangxia"
      ],
      [
        "chibi",
        "changsha"
      ],
      [
        "jiangxia",
        "chaisang"
      ],
      [
        "jiangxia",
        "changsha"
      ],
      [
        "wuling",
        "lingling"
      ],
      [
        "wuling",
        "changsha"
      ],
      [
        "lingling",
        "guiyang"
      ],
      [
        "lingling",
        "guilin"
      ],
      [
        "changsha",
        "guiyang"
      ],
      [
        "changsha",
        "chaisang"
      ],
      [
        "guiyang",
        "nanhai"
      ],
      [
        "guilin",
        "nanhai"
      ],
      [
        "chaisang",
        "jianye"
      ],
      [
        "chaisang",
        "kuaiji"
      ],
      [
        "chaisang",
        "nanhai"
      ],
      [
        "jianye",
        "wujun"
      ],
      [
        "wujun",
        "kuaiji"
      ],
      [
        "kuaiji",
        "nanhai"
      ],
      [
        "guilin",
        "jiaozhi"
      ]
    ],
    "nodes": [
      {
        "id": "liaodong",
        "regionId": "han_003",
        "name": "양평(요동)",
        "lon": 85.25,
        "lat": 90.5,
        "owner": "gongsun_zan",
        "tileset": "Badlands",
        "mission": "유주 요동",
        "strength": "보통",
        "brief": "유주 동북쪽 끝에 자리한 요동군의 치소이자 변경 무역 요지입니다. 험준한 산악과 요하가 천연 해자를 이루어 북방 방어와 후방 보급 기지로서 높은 가치를 지닙니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "beiping",
        "regionId": "han_018",
        "name": "북평",
        "lon": 67.97,
        "lat": 88.22,
        "owner": "gongsun_zan",
        "tileset": "Badlands",
        "mission": "유주 어양·우북평",
        "strength": "보통",
        "brief": "유주 북방 초원과 중원을 가르는 광활한 기병 산지이자 변경 관문입니다. 군마 조달이 풍부하고 장성 이남으로 내려가는 핵심 회랑을 통제하는 전략 요지입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "jinyang",
        "regionId": "han_031",
        "name": "진양",
        "lon": 55.26,
        "lat": 80,
        "owner": "yuan_shao",
        "tileset": "Badlands",
        "mission": "병주 태원",
        "strength": "보통",
        "brief": "태행산맥 서쪽 병주 태원군의 분지에 세워진 천연 산악 성채입니다. 하북 평원과 관중 북부를 동시에 견제할 수 있는 난공불락의 전략 거점입니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "nanpi",
        "regionId": "han_029",
        "name": "남피",
        "lon": 68.73,
        "lat": 80.68,
        "owner": "yuan_shao",
        "tileset": "Badlands",
        "mission": "기주 발해",
        "strength": "보통",
        "brief": "발해만 연안과 기주 동북부 평야를 잇는 물류·군량 집산지입니다. 풍부한 염전과 곡창 지대를 품고 있어 하북 대군의 병참을 지탱하는 핵심 도시입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "pingyuan",
        "regionId": "han_038",
        "name": "평원",
        "lon": 68.11,
        "lat": 77.16,
        "owner": "yuan_shao",
        "tileset": "Badlands",
        "mission": "청주 평원",
        "strength": "보통",
        "brief": "황하 하류 북안에 펼쳐진 비옥한 평야 도시로, 기주와 청주를 잇는 교통의 결절점입니다. 대병력이 기동하고 도하를 준비하기에 최적의 지리적 여건을 갖춥니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "ye",
        "regionId": "han_045",
        "name": "업",
        "lon": 61.47,
        "lat": 74.03,
        "owner": "yuan_shao",
        "tileset": "Badlands",
        "mission": "기주 위군",
        "strength": "높음",
        "brief": "장하와 태행산맥을 등진 기주 위군의 대도시이자 하북 패권의 심장부입니다. 막대한 인구와 군수 물자, 견고한 성곽을 겸비한 북방 제일의 전략 수도입니다.",
        "isIsland": false,
        "strategicTags": [
          "capital"
        ]
      },
      {
        "id": "beihai",
        "regionId": "han_042",
        "name": "북해",
        "lon": 76.53,
        "lat": 75.91,
        "owner": "yuan_shao",
        "tileset": "Badlands",
        "mission": "청주 북해",
        "strength": "보통",
        "brief": "산동 반도 초입에 위치한 청주의 풍요로운 학문·상업 거점입니다. 해안 어업과 제염업이 발달해 동부 전선의 안정적인 재정과 병참을 뒷받침합니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "puyang",
        "regionId": "han_047",
        "name": "복양",
        "lon": 64.97,
        "lat": 73.35,
        "owner": "wei",
        "tileset": "Badlands",
        "mission": "연주 동군",
        "strength": "보통",
        "brief": "황하 중하류 남안의 도하 요충지이자 연주 동군의 중심 도시입니다. 하북과 중원 한복판을 직결하는 대동맥에 자리해 군사적 가치가 매우 높습니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "guandu",
        "regionId": "han_062",
        "name": "관도",
        "lon": 62.13,
        "lat": 68.27,
        "owner": "wei",
        "tileset": "Badlands",
        "mission": "연주 진류",
        "strength": "보통",
        "brief": "황하와 탕수 운하가 교차하는 중원 북부의 핵심 수륙 교차로입니다. 평탄한 개활지와 군량 수송로가 맞물려 중원 패권을 가르는 천하의 요충으로 손꼽힙니다.",
        "isIsland": false,
        "strategicTags": [
          "choke",
          "resource"
        ]
      },
      {
        "id": "xuchang",
        "regionId": "han_074",
        "name": "허창",
        "lon": 58.6,
        "lat": 65.34,
        "owner": "wei",
        "tileset": "Badlands",
        "mission": "예주 영천",
        "strength": "강함",
        "brief": "비옥한 예주 영천 평야 한복판에 자리한 행정·둔전·군사의 대도시입니다. 사통팔달 도로망과 막대한 식량 생산력을 바탕으로 중원 통치의 중추 역할을 합니다.",
        "isIsland": false,
        "strategicTags": [
          "capital",
          "resource"
        ]
      },
      {
        "id": "luoyang",
        "regionId": "han_065",
        "name": "낙양",
        "lon": 57.51,
        "lat": 67.61,
        "owner": "dong_zhuo",
        "tileset": "Badlands",
        "mission": "사례 하남윤",
        "strength": "높음",
        "brief": "사례 하남윤의 천년 황도이자 천하 정통성의 상징입니다. 숭산과 황하, 8개 관문이 사방을 감싸는 지리적 중심지로 중원 전역에 막강한 위신을 미칩니다.",
        "isIsland": false,
        "strategicTags": [
          "capital",
          "choke"
        ]
      },
      {
        "id": "changan",
        "regionId": "han_070",
        "name": "장안",
        "lon": 46.73,
        "lat": 65.83,
        "owner": "dong_zhuo",
        "tileset": "Badlands",
        "mission": "사례 경조윤",
        "strength": "높음",
        "brief": "함곡관과 진령산맥으로 둘러싸인 관중 평야의 천혜 요새 도시입니다. 서북 실크로드와 중원을 잇는 관문이자 제국의 옛 서도로서 최고의 방어적 가치를 지닙니다.",
        "isIsland": false,
        "strategicTags": [
          "capital",
          "choke"
        ]
      },
      {
        "id": "anding",
        "regionId": "han_036",
        "name": "안정",
        "lon": 37.6,
        "lat": 74.11,
        "owner": "ma_teng",
        "tileset": "Badlands",
        "mission": "량주 안정",
        "strength": "보통",
        "brief": "관중 서북부와 량주 고원을 연결하는 황토 고원의 관문 도시입니다. 서북 유목 지대와 내륙을 잇는 군마 보급로가 지나는 핵심 요지입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "xiliang",
        "regionId": "han_024",
        "name": "서량(무위)",
        "lon": 30.84,
        "lat": 79.51,
        "owner": "ma_teng",
        "tileset": "Badlands",
        "mission": "량주 무위",
        "strength": "높음",
        "brief": "하서주랑 초입에 위치한 량주 무위군의 중심 거점입니다. 광활한 초원과 서역 교역로를 배경으로 정예 기병을 육성하는 서북 최강의 군사 기지입니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "tianshui",
        "regionId": "han_048",
        "name": "천수",
        "lon": 34.01,
        "lat": 70.33,
        "owner": "ma_teng",
        "tileset": "Badlands",
        "mission": "량주 한양",
        "strength": "보통",
        "brief": "기산과 위수 상류를 끼고 있는 량주 남부의 전략 거점입니다. 한중·관중·량주 세 방면이 맞닿는 삼거리 요충으로 서북 전선의 열쇠로 불립니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "xuzhou",
        "regionId": "han_068",
        "name": "서주",
        "lon": 70.09,
        "lat": 66.78,
        "owner": "lu_bu",
        "tileset": "Badlands",
        "mission": "서주 팽성",
        "strength": "보통",
        "brief": "사수와 회수 유역의 풍요로운 곡창 지대를 품은 동부 교통의 중심지입니다. 중원·청주·회남을 잇는 십자로에 놓여 군량과 병력 집결 가치가 뛰어납니다.",
        "isIsland": false,
        "strategicTags": [
          "resource",
          "choke"
        ]
      },
      {
        "id": "xiapi",
        "regionId": "han_073",
        "name": "하비",
        "lon": 72.62,
        "lat": 63.92,
        "owner": "lu_bu",
        "tileset": "Badlands",
        "mission": "서주 하비",
        "strength": "높음",
        "brief": "사수와 기수가 합류하는 수로 요충에 세워진 견고한 성곽 도시입니다. 강동과 중원 동부 사이의 핵심 관문이자 풍부한 수운 물류를 장악하는 거점입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "wan",
        "regionId": "han_079",
        "name": "완",
        "lon": 53.66,
        "lat": 61.23,
        "owner": "yellow_turbans",
        "tileset": "Badlands",
        "mission": "형주 남양",
        "strength": "보통",
        "brief": "남양 분지의 중심이자 제철·상업이 번성한 대도시입니다. 중원에서 형주로 내려가는 관문 역할을 맡아 남북 왕래의 요충지로 중시됩니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "xinya",
        "regionId": "han_079",
        "name": "신야",
        "lon": 55.2,
        "lat": 58.6,
        "owner": "liu_biao",
        "tileset": "Badlands",
        "mission": "형북 전초",
        "strength": "보통",
        "brief": "남양 분지 남단과 양양 사이에 자리한 형주 북방의 아담한 전초 성읍입니다. 완과 양양을 잇는 대로상에 놓여 형주 방어의 완충 지대 역할을 합니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "runan",
        "regionId": "han_080",
        "name": "여남",
        "lon": 63.37,
        "lat": 61.76,
        "owner": "yellow_turbans",
        "tileset": "Jungle",
        "mission": "예주 여남",
        "strength": "보통",
        "brief": "예주 남부의 너른 하천 평야에 자리한 인구 밀집 지역입니다. 중원 남쪽 배후와 회남을 잇는 길목으로 식량과 병력 동원 잠재력이 큽니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "shouchun",
        "regionId": "han_084",
        "name": "수춘",
        "lon": 70.3,
        "lat": 60.4,
        "owner": "yuan_shu",
        "tileset": "Jungle",
        "mission": "양주 구강",
        "strength": "높음",
        "brief": "회수 남안의 비옥한 평야를 통괄하는 회남 제일의 군사·경제 중심지입니다. 중원에서 장강 유역으로 남하할 때 대군이 집결하는 핵심 병참 기지입니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "hefei",
        "regionId": "han_084",
        "name": "합비",
        "lon": 72.2,
        "lat": 58.4,
        "owner": "yuan_shu",
        "tileset": "Jungle",
        "mission": "강동 관문",
        "strength": "높음",
        "brief": "소호 북쪽의 좁은 회랑에 세워진 회남-강동 사이의 철벽 관문 성채입니다. 소수 정예로도 대군을 저지할 수 있는 천연 요새 지형으로 유명합니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "lujiang",
        "regionId": "han_087",
        "name": "여강",
        "lon": 66.57,
        "lat": 54.96,
        "owner": "wu",
        "tileset": "Jungle",
        "mission": "양주 여강",
        "strength": "보통",
        "brief": "대별산 남쪽과 장강 북안 사이에 자리한 수군·철강 보급 거점입니다. 합비와 장강 본류를 연결해 도하 작전을 지원하는 전략적 가치가 큽니다.",
        "isIsland": false,
        "strategicTags": [
          "port",
          "choke"
        ]
      },
      {
        "id": "shangyong",
        "regionId": "han_078",
        "name": "상용",
        "lon": 48.2,
        "lat": 59,
        "owner": "liu_biao",
        "tileset": "Jungle",
        "mission": "한중-형주 통로",
        "strength": "보통",
        "brief": "한수 상류의 험준한 산악 협곡에 자리한 전략 요충입니다. 한중과 형주 양양을 직결하는 산악 회랑을 통제해 두 대륙권의 허리 역할을 합니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "xiangyang",
        "regionId": "han_091",
        "name": "양양",
        "lon": 51.6,
        "lat": 55.6,
        "owner": "liu_biao",
        "tileset": "Twilight",
        "mission": "형주 남군 북부",
        "strength": "높음",
        "brief": "한수 남안의 견고한 성곽과 수군 기지를 갖춘 형주 9군의 실질적 심장부입니다. 중원·익주·강동을 모두 조망하는 천하 제일의 전략 요새로 꼽힙니다.",
        "isIsland": false,
        "strategicTags": [
          "choke",
          "port",
          "capital"
        ]
      },
      {
        "id": "jiangling",
        "regionId": "han_091",
        "name": "강릉",
        "lon": 51.2,
        "lat": 51.4,
        "owner": "liu_biao",
        "tileset": "Twilight",
        "mission": "형주 남군",
        "strength": "치열",
        "brief": "장강 중류 북안의 최대 수륙 물류항이자 형주 남군의 치소입니다. 익주 삼협과 장강 하류를 동시에 제어할 수 있어 사방 세력이 노리는 핵심 요지입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "chibi",
        "regionId": "han_088",
        "name": "적벽",
        "lon": 57.6,
        "lat": 52.3,
        "owner": "wu",
        "flashpoint": true,
        "tileset": "Space Platform",
        "mission": "적벽대전",
        "strength": "최우선 결전",
        "brief": "붉은 절벽이 장강 수면 위로 깎아지른 듯 솟은 수군 전략 요충지입니다. 강폭이 넓어지고 계절풍이 거세게 부는 지형적 특성으로 대함대 결전의 무대가 됩니다.",
        "isIsland": false,
        "strategicTags": [
          "choke",
          "port"
        ]
      },
      {
        "id": "jiangxia",
        "regionId": "han_088",
        "name": "강하",
        "lon": 60.4,
        "lat": 54.6,
        "owner": "wu",
        "tileset": "Jungle",
        "mission": "형주 강하",
        "strength": "높음",
        "brief": "장강과 한수가 하나로 합류하는 천연 수군 요새 도시입니다. 형주 동부와 강동 서쪽 국경을 맞대는 수로 관문으로 군선 조선과 보급에 탁월합니다.",
        "isIsland": false,
        "strategicTags": [
          "port",
          "choke"
        ]
      },
      {
        "id": "hanzhong",
        "regionId": "han_078",
        "name": "한중",
        "lon": 43.2,
        "lat": 61.3,
        "owner": "liu_zhang",
        "tileset": "Jungle",
        "mission": "익주 한중",
        "strength": "보통",
        "brief": "진령산맥과 대파산맥 사이에 둘러싸인 풍요로운 천연 요새 분지입니다. 파촉의 북쪽 대문이자 관중으로 통하는 험준한 잔도의 출발점입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "chengdu",
        "regionId": "han_082",
        "name": "성도",
        "lon": 27.35,
        "lat": 58.41,
        "owner": "liu_zhang",
        "tileset": "Jungle",
        "mission": "익주 촉군",
        "strength": "강함",
        "brief": "도강언 관개 수로가 적시는 천부의 땅, 익주 파촉의 번영하는 수도입니다. 사방이 험준한 산맥으로 보호되어 장기전을 지탱할 막대한 물자를 생산합니다.",
        "isIsland": false,
        "strategicTags": [
          "capital",
          "resource"
        ]
      },
      {
        "id": "jiangzhou",
        "regionId": "han_085",
        "name": "강주",
        "lon": 37.5,
        "lat": 52.2,
        "owner": "liu_zhang",
        "tileset": "Jungle",
        "mission": "익주 파군",
        "strength": "보통",
        "brief": "장강과 가릉강이 합류하는 험준한 절벽 위의 수군 거점입니다. 성도와 삼협·영안을 연결하는 익주 동부 수운의 핵심 길목입니다.",
        "isIsland": false,
        "strategicTags": [
          "port"
        ]
      },
      {
        "id": "yongan",
        "regionId": "han_085",
        "name": "영안",
        "lon": 42.6,
        "lat": 54.5,
        "owner": "liu_zhang",
        "tileset": "Jungle",
        "mission": "삼협 관문",
        "strength": "높음",
        "brief": "장강 삼협의 깎아지른 협곡 입구를 지키는 백제성 일대의 천험 관문입니다. 형주에서 익주로 진입하는 물길과 산길을 틀어막는 난공불락의 방벽입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "jianning",
        "regionId": "han_101",
        "name": "건녕(장가)",
        "lon": 32.46,
        "lat": 33.99,
        "owner": "liu_zhang",
        "tileset": "Jungle",
        "mission": "익주 장가",
        "strength": "보통",
        "brief": "고원과 깊은 계곡, 울창한 아열대 수림이 어우러진 남중 통치의 중심지입니다. 풍부한 광물과 목재 자원을 품은 익주 남방의 전략 후방입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "yunnan",
        "regionId": "han_104",
        "name": "운남(익주군)",
        "lon": 22.98,
        "lat": 34.25,
        "owner": "liu_zhang",
        "tileset": "Jungle",
        "mission": "서남 변방",
        "strength": "보통",
        "brief": "서남쪽 끝자락의 험준한 고산 협곡과 밀림 지대입니다. 접근로가 좁고 지형이 거칠어 방어 측에 절대적으로 유리한 변방 요새입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "wuling",
        "regionId": "han_095",
        "name": "무릉",
        "lon": 46.43,
        "lat": 44,
        "owner": "shu",
        "tileset": "Jungle",
        "mission": "형주 무릉",
        "strength": "보통",
        "brief": "동정호 서쪽의 깊은 산림과 강줄기가 만나는 형남 서부 거점입니다. 익주 남부와 형주 중부를 잇는 산악·수로 통로를 감시합니다.",
        "isIsland": false,
        "strategicTags": []
      },
      {
        "id": "lingling",
        "regionId": "han_102",
        "name": "영릉",
        "lon": 51.12,
        "lat": 37.81,
        "owner": "shu",
        "tileset": "Jungle",
        "mission": "형남 영릉",
        "strength": "보통",
        "brief": "상강 상류와 남령 산맥 북쪽에 자리한 형남 서남쪽 관문입니다. 중부 내륙과 최남단 교주 지역을 연결하는 핵심 산악 통로입니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "changsha",
        "regionId": "han_097",
        "name": "장사",
        "lon": 56.86,
        "lat": 44.09,
        "owner": "shu",
        "tileset": "Jungle",
        "mission": "형주 장사",
        "strength": "보통",
        "brief": "동정호 남쪽 상강 유역의 비옥한 평야를 품은 형남 4군의 중심 도시입니다. 풍부한 군량과 조선 자원을 갖춘 남방 최고의 보급 기지입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "guiyang",
        "regionId": "han_103",
        "name": "계양",
        "lon": 57.31,
        "lat": 33.82,
        "owner": "shu",
        "tileset": "Jungle",
        "mission": "형남 계양",
        "strength": "보통",
        "brief": "남령 산맥의 험준한 고개를 끼고 형주와 교주 남해를 잇는 광산·교통 거점입니다. 은광과 철광이 풍부해 남부 군수 산업에 기여합니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "chaisang",
        "regionId": "han_096",
        "name": "예장(시상)",
        "lon": 65.84,
        "lat": 42.04,
        "owner": "wu",
        "tileset": "Jungle",
        "mission": "양주 예장",
        "strength": "높음",
        "brief": "파양호와 장강이 만나는 광활한 수계에 조성된 강동 최대 수군 훈련 기지입니다. 형주와 건업을 연결하는 중부 수로의 핵심 중계지입니다.",
        "isIsland": false,
        "strategicTags": [
          "port"
        ]
      },
      {
        "id": "jianye",
        "regionId": "han_090",
        "name": "건업(단양)",
        "lon": 74.31,
        "lat": 53.42,
        "owner": "wu",
        "tileset": "Jungle",
        "mission": "양주 단양",
        "strength": "강함",
        "brief": "용이 서리고 호랑이가 웅크린 형세로 불리는 장강 하류 강동의 대수도입니다. 넓은 장강을 천연 방벽 삼아 번영하는 동남부 정치·해운의 중심지입니다.",
        "isIsland": false,
        "strategicTags": [
          "capital"
        ]
      },
      {
        "id": "wujun",
        "regionId": "han_089",
        "name": "오",
        "lon": 79.6,
        "lat": 55.2,
        "owner": "wu",
        "tileset": "Jungle",
        "mission": "양주 오군",
        "strength": "보통",
        "brief": "태호와 운하망이 얽힌 강동 제일의 비옥한 곡창이자 비단·상업 중심지입니다. 막대한 경제력과 수운 인프라로 강동 세력의 국고를 지탱합니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      },
      {
        "id": "kuaiji",
        "regionId": "han_094",
        "name": "회계",
        "lon": 76.07,
        "lat": 41.32,
        "owner": "wu",
        "tileset": "Jungle",
        "mission": "양주 회계",
        "strength": "보통",
        "brief": "동남 해안과 험준한 산악이 어우러진 강동 남부의 안전한 후방 거점입니다. 대형 선박 건조와 해상 교역이 활발한 해양 전략지입니다.",
        "isIsland": false,
        "strategicTags": [
          "port"
        ]
      },
      {
        "id": "guilin",
        "regionId": "han_105",
        "name": "울림(교주)",
        "lon": 41.06,
        "lat": 28.34,
        "owner": "wu",
        "tileset": "Jungle",
        "mission": "교주 울림",
        "strength": "보통",
        "brief": "기암절벽과 아열대 강줄기가 굽이치는 교주 내륙의 천연 요새입니다. 남부 밀림과 형남을 잇는 내륙 수로의 관문 역할을 합니다.",
        "isIsland": false,
        "strategicTags": [
          "choke"
        ]
      },
      {
        "id": "nanhai",
        "regionId": "han_107",
        "name": "남해",
        "lon": 63.14,
        "lat": 27.77,
        "owner": "wu",
        "tileset": "Jungle",
        "mission": "교주 남해",
        "strength": "보통",
        "brief": "주강 삼각주에 자리한 남방 최대 해상 무역항입니다. 남해 교역을 통한 막대한 부와 풍부한 조선 자원을 지닌 최남단 핵심 거점입니다.",
        "isIsland": false,
        "strategicTags": [
          "resource",
          "port"
        ]
      },
      {
        "id": "jiaozhi",
        "regionId": "han_108",
        "name": "교지",
        "lon": 32.3,
        "lat": 21.33,
        "owner": "wu",
        "tileset": "Jungle",
        "mission": "교주 남부",
        "strength": "보통",
        "brief": "후한 최남단 홍강 삼각주의 비옥한 평야에 세워진 교주 통치의 중심지입니다. 온화한 기후와 풍부한 이모작 곡창으로 남방 후방을 지탱합니다.",
        "isIsland": false,
        "strategicTags": [
          "resource"
        ]
      }
    ],
    "mapBackdrop": {
      "type": "geojson",
      "geoKey": "china",
      "bounds": {
        "minLon": 1,
        "maxLon": 99,
        "minLat": 1,
        "maxLat": 99
      }
    },
    "history": [],
    "raceStorylines": {
      "Terran": {
        "goalShort": "조조군(위)의 패권으로 중원·천하 통일",
        "endingTitle": "천하 통일 완료",
        "endingDesc": "위나라의 기치 아래 난세가 종식되고 천하가 하나로 통일되었습니다.",
        "endingTitleEn": "China Unified!",
        "endingDescEn": "Under the banner of Wei, the chaos ends and China is united."
      },
      "Zerg": {
        "goalShort": "유비군(촉)의 대의로 한실 부흥 및 천하 통일",
        "endingTitle": "천하 통일 완료",
        "endingDesc": "촉나라의 기치 아래 난세가 종식되고 천하가 하나로 통일되었습니다.",
        "endingTitleEn": "China Unified!",
        "endingDescEn": "Under the banner of Shu, the chaos ends and China is united."
      },
      "Protoss": {
        "goalShort": "손견군(오)의 강동 패업으로 천하 통일",
        "endingTitle": "천하 통일 완료",
        "endingDesc": "오나라의 기치 아래 난세가 종식되고 천하가 하나로 통일되었습니다.",
        "endingTitleEn": "China Unified!",
        "endingDescEn": "Under the banner of Wu, the chaos ends and China is united."
      }
    },
    "diplomacyDefaults": [
      {
        "factionA": "wei",
        "factionB": "shu",
        "trust": -35,
        "status": "Hostile",
        "note": "천하 패권과 대의명분을 두고 대립"
      },
      {
        "factionA": "wei",
        "factionB": "wu",
        "trust": -30,
        "status": "Hostile",
        "note": "회남·장강 전선을 사이에 둔 경계"
      },
      {
        "factionA": "shu",
        "factionB": "wu",
        "trust": 20,
        "status": "Neutral",
        "note": "강대한 위군을 견제하기 위한 잠재적 연합 가능성"
      }
    ],
    "enemyAlliances": {
      "note": "삼파전에서 두 적 세력을 동맹으로 둘 수 있는 조합. 역사(정사 삼국지)에서 실제로 손잡고 제3의 세력과 싸운 적이 있는 조합만 넣는다. 근거는 docs/THREE_KINGDOMS_ACCURACY.md.",
      "allowed": [
        [
          "shu",
          "wu"
        ],
        [
          "wei",
          "wu"
        ],
        [
          "shu",
          "liu_biao"
        ],
        [
          "shu",
          "gongsun_zan"
        ],
        [
          "wei",
          "yuan_shao"
        ],
        [
          "yuan_shu",
          "lu_bu"
        ],
        [
          "yuan_shu",
          "gongsun_zan"
        ]
      ]
    }
  }
];
