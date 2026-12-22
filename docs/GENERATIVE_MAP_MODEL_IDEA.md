# 생성형 AI 기반 StarCraft 오리지널 베이스 맵 제작 모델 — 구조 아이디어 (별도 프로젝트)

> **목적**: 다수의 기존 StarCraft `.scx` 맵 데이터를 학습하되, 블리자드 공식 맵을 복제하지 않고 **100% 저작권 안전한 고품질 오리지널 StarCraft: Brood War 베이스 맵(`.scx`)**을 자동 생성하는 독립 머신러닝/생성형 프로젝트 기획 초안입니다.  
> **연동 원칙**: StarCraft Infinity 본체에 무겁게 통합하지 않고 **별도 리포지토리/프로젝트**로 학습·운영합니다.

---

## 1. 왜 `MTXM` 타일 ID를 이미지처럼 직접 학습하면 안 되는가?

StarCraft `.scx`의 지형 데이터(`MTXM`)는 일반 RGB 이미지가 아니라 **타일셋(`.cv5`)별 16비트 인덱스 배열**입니다.
- 같은 숫자(`0x0020`)라도 Badlands에서는 흙바닥, Space Platform에서는 우주 공허일 수 있습니다.
- 절벽·경사로(Ramp)·물·모서리 타일은 인접한 4방향 타일과 문법적으로 맞물려야 하며, 1칸만 어긋나도 그래픽 깨짐·유닛 끼임·건물 건설 불가 버그가 발생합니다.

따라서 **원시 `MTXM` 숫자를 직접 생성하지 않고**, **"시맨틱 지형 텐서 생성 → 결정론적 타일셋 컴파일러"** 2단계 파이프라인으로 분리하는 것이 핵심입니다.

---

## 2. 전체 3단계 파이프라인 아키텍처

```mermaid
flowchart LR
    subgraph S1["Stage 1: 데이터셋 추출기 (Offline)"]
        Raw["다수 .scx 맵 데이터셋<br/>(래더 · 커뮤니티 · 캠페인)"] --> Parser["CHK/CV5/VF4 파서<br/>(ScxTool 확장 / Python)"]
        Parser --> Tensor["8채널 시맨틱 텐서<br/>(8 x 128 x 128 .npz)"]
    end

    subgraph S2["Stage 2: 생성형 모델 (PyTorch 별도 프로젝트)"]
        Tensor --> Model["Conditional Diffusion /<br/>VQ-VAE + U-Net"]
        Cond["조건 벡터<br/>(인원수 · 대칭성 · 스타일 · 멀티수)"] --> Model
        Model --> GenTensor["생성된 8채널 시맨틱 맵<br/>(+ 대칭 투영 제약)"]
    end

    subgraph S3["Stage 3: 검증 및 .scx 컴파일러"]
        GenTensor --> Validator["플레이 가능성 자동 검증<br/>(BFS 길찾기 · 본진 공간 · 자원 거리)"]
        Validator -->|"합격"| Tiler["결정론적 ISOM/MTXM 오토타일러<br/>(원하는 타일셋 매핑)"]
        Validator -->|"불합격(폐기)"| Model
        Tiler --> Scx["100% 오리지널 .scx 베이스 맵"]
    end
```

---

## 3. Stage 1 — 8채널 시맨틱 지형 텐서 설계 (`8 × 128 × 128`)

각 학습용 `.scx` 맵의 `MTXM` + 타일셋 속성(`.cv5`, `.vf4`) + `UNIT`을 읽어, 타일셋에 무관한 **공통 공간 채널**로 정규화합니다.

| 채널 | 이름 | 값 범위 / 의미 | 역할 |
| :-: | :--- | :--- | :--- |
| **0** | `Elevation` | `0`(물/우주/불가), `1`(저지대), `2`(중지대), `3`(고지대) | 지형 고저차 및 절벽 윤곽 |
| **1** | `Walkable` | `0.0` ~ `1.0` | 지상 유닛 이동 가능 여부 |
| **2** | `Buildable` | `0.0` ~ `1.0` | 건물 건설 가능 여부 |
| **3** | `Ramp / Bridge` | `0` / `1` | 고지대↔저지대 언덕 경사로 및 다리 통로 |
| **4** | `Minerals` | `0.0` ~ `1.0` | 미네랄 패치 위치 마스크 |
| **5** | `Vespene Geyser` | `0` / `1` | 베스핀 가스 간헐천 위치 |
| **6** | `Start Location` | `0` / `1` | 2/4/8인 본진 시작 위치 |
| **7** | `Doodad / Blocker` | `0` / `1` | 협곡 바위·숲·시야 차단 장식물 |

> **장점**: 이 8채널 표현은 **타일셋에 독립적**이므로 Badlands 맵에서 학습한 지형 패턴을 Twilight, Ice, Jungle, Ashworld 등 어떤 타일셋으로도 자유롭게 렌더링할 수 있습니다.

---

## 4. Stage 2 — 생성형 모델 & 대칭성 강제 전략

### 추천 모델 아키텍처
1. **1안 (추천 — 경량 Conditional DDPM / Flow Matching U-Net)**:
   - 해상도가 `128 × 128 × 8`로 매우 작아, 개인 PC GPU(RTX 3060~4090)로도 수 시간 내 학습 가능.
   - **조건 입력(Conditioning)**:
     - `player_count`: 2인 / 4인 / 8인
     - `symmetry`: `4-fold rotational`, `mirror-horizontal`, `asymmetric-campaign`
     - `biome_archetype`: `open_plains`(평원), `choke_canyon`(협곡), `archipelago_island`(섬/군도), `highground_fortress`(중앙 고지대)
     - `expansion_density`: 자원 풍부도 (낮음/보통/높음)
2. **2안 (초고속 추론 — VQ-VAE + Masked Transformer / DiT)**:
   - `128×128`을 `16×16` 이산 토큰으로 압축한 뒤 생성하면 추론 속도가 0.2초 이내로 빠름.

### 공정성 & 밸런스를 위한 대칭성 강제 (Symmetry Projection)
- 4인용 대칭 맵을 만들 때 Diffusion 샘플링의 매 스텝(또는 최종 단계)에서 **1사분면(`64×64`)을 90° 회전 대칭으로 투영**하면, 모든 플레이어의 본진 크기·언덕 입구 폭·앞마당 거리가 수학적으로 완벽하게 공정해집니다.
- 반대로 캠페인 전용 비대칭 요새 맵(수비전·침투전 등)을 만들 때는 `asymmetric-campaign` 조건을 주어 자연스러운 비대칭 지형을 생성합니다.

---

## 5. Stage 3 — 플레이 가능성 자동 검증기 & 결정론적 `.scx` 컴파일러

생성된 시맨틱 텐서는 `.scx`로 굽기 전에 **자동 품질 필터(Playability Gate)**를 통과해야 합니다.

1. **연결성 검증 (BFS / A\*)**:
   - 일반 지상 맵: 모든 Start Location에서 다른 모든 Start Location까지 `Walkable + Ramp` 경로가 존재하는지 확인 (고립 버그 0%).
   - 섬 맵(`archipelago_island`): 각 섬 내부에 본진 + 앞마당 건설 면적이 충분한지 확인.
2. **본진 기지 건설 공간 검증**:
   - 각 Start Location 주변에 본진 건물(4×3) + 초기 생산 건물 최소 8채를 지을 수 있는 연속 `Buildable` 영역 확인.
3. **자원 채취 거리 검증**:
   - 본진당 미네랄 8~9덩이 + 가스 1개가 본진 중심에서 5~8타일 거리에 겹치지 않게 배치되도록 후처리 스냅(Snap).
4. **결정론적 타일셋 오토타일러 (`ISOM` / `MTXM` Compiler)**:
   - 검증된 고도·경사로·물/우주 마스크를 각 타일셋의 유효한 절벽·경사로·평지 타일셋 규칙(Wave Function Collapse 또는 StarCraft `ISOM` 규칙 테이블)으로 매핑해 깨짐 없는 `.scx` 출력.

---

## 6. StarCraft Infinity 본체와의 2가지 활용 방식

| 방식 | 설명 | 서버 비용 | 추천 시점 |
| :--- | :--- | :---: | :--- |
| **방식 A: 사전 대량 생성 풀 (Batch Pool)** *(강력 추천)* | 별도 프로젝트에서 지형 스타일별(평원·협곡·섬·요새 × 6타일셋)로 **고품질 오리지널 맵 50~100종을 미리 생성·검증**해 `base_maps/original/`에 탑재하고 서버에서 순환 사용 | **\$0** (GPU 불필요) | 초기 ~ 중기 전체 |
| **방식 B: 온디맨드 생성 API (On-Demand)** | 별도 추론 워커(GPU/ONNX)에 거점 태그(`island`, `mountain`, `choke`, `resource`)를 넘겨 해당 미션 전용 맵을 실시간 생성 | GPU 종량제 | 대규모 확장기 (선택) |

---

## 7. 후속 실행 체크리스트 (별도 프로젝트 시작 시)

1. [ ] 학습용 공개/커뮤니티 `.scx` 맵 수집 및 `CHK/CV5/VF4` → `8×128×128` 텐서 추출 스크립트 작성
2. [ ] 추출된 시맨틱 텐서를 다시 `.scx`로 복원하는 **결정론적 오토타일러(Round-trip 검증)** 먼저 완성
3. [ ] PyTorch 경량 Conditional Diffusion 모델 학습 (Colab / 로컬 GPU)
4. [ ] 자동 플레이 가능성 검증기 통과 샘플 50종 선별 → 스타크래프트 리마스터 실테스트 후 `StarCraftInfinity/base_maps/original/`에 탑재
