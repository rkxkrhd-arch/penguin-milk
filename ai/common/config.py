"""튜닝 파라미터 단일 지점 (tasks T003).

스펙·arch가 정한 초기값을 여기 한 곳에만 둔다 — 코드 다른 곳에 리터럴 금지.
전부 환경 변수 `PIPE_<이름>` 으로 오버라이드 가능 (개발·튜닝용).
값의 근거: specs/007-pipeline/spec.md FR-006~010, arch/ai-pipeline.md §2-§4, ADR(2σ 확신식).
"""

import os


def _env(name: str, default):
    """PIPE_<name> 환경 변수가 있으면 default와 같은 타입으로 변환해 반환."""
    raw = os.environ.get(f"PIPE_{name}")
    if raw is None:
        return default
    if isinstance(default, bool):  # bool("0") == True 함정 방지
        return raw.strip().lower() in ("1", "true", "yes")
    return type(default)(raw)


# --- 업종 매핑 (FR-009 · FR-010) ---
DIRECT_MIN_RATIO = _env("DIRECT_MIN_RATIO", 0.3)      # 직접 매핑: 군집 내 언급 비율 임계
INDIRECT_MIN_CONF = _env("INDIRECT_MIN_CONF", 0.4)    # 간접 매핑: 확신 임계
CONF_K = _env("CONF_K", 2.0)  # 2σ 정규화 — conf = |민감도| × min(|Δ|/(k·σ), 1)
SIGMA_WINDOW = _env("SIGMA_WINDOW", 20)               # σ 롤링 윈도우 (영업일)
# 간접 매핑이 쓸 매크로 관측의 최대 지연 (S15P21E103-219).
#
# 05:30 배치 시점에 **어떤 원천도 그날 값을 갖고 있지 않다** — oil·gold는 미국 ETF
# 일봉이라 미국장(22:30 KST 개장) 종가가 다음 날 나오고, rate(ECOS 국고채)는 다음
# 영업일 반영이며, fx(수출입은행 고시)는 그날 11시경이다. 그래서 `obs_date == 그날`을
# 요구하던 예전 조건은 일일 배치에서 매일 거짓이었고 간접 매핑이 조용히 0건이었다.
#
# 5일은 3일 연휴에 원천 장애 하루가 겹쳐도 넘어가는 값이다. 이보다 오래된 변동을
# 붙이는 것은 "매크로가 안 움직였다"보다 나쁜 거짓이라 그때는 아예 안 붙인다.
MACRO_ASOF_MAX_LAG_DAYS = _env("MACRO_ASOF_MAX_LAG_DAYS", 5)

# --- 군집화 (FR-007 · FR-008) ---
#
# MIN_CLUSTER_SIZE 5 → 3 (2026-09-03, T054 실측). 2026-09-01 us 파티션 518건
# (게이트 통과분)에 e5-small 임베딩으로 스윕한 결과:
#
#   mcs   노이즈   군집수   적중 업종
#     2   38.6%     92      —
#     3   51.4%     36      6종 전부   ← 채택
#     4   61.6%     22      —
#     5   66.6%     13      3종만
#
# 5에서는 군집이 13개로 뭉쳐 반도체·금융·정유 3업종만 나왔다. 3으로 내리면 6업종이
# 전부 잡히고(FR-030 (b) 국가×업종 30셀 채움률의 직접 입력) 노이즈도 66.6% → 51.4%로
# 줄며, 군집당 평균 문서 수는 약 7건으로 FR-030의 5~50 범위 안에 남는다.
#
# ⚠️ **노이즈 ≤30% 목표(arch §8)는 실데이터에서 도달 불가다** — mcs=2에서도 38.6%다.
# 실뉴스는 대부분 짝이 없는 단발 기사라 파라미터로 해결되지 않는다. 목표치 자체를
# 고칠지는 T060 오너 판정 대상으로 남긴다.
MIN_CLUSTER_SIZE = _env("MIN_CLUSTER_SIZE", 3)
# HDBSCAN 군집 선택 방식 (S15P21E103-222, 2026-09-11 실측).
#
# 기본값 `eom`(excess of mass)은 **크고 안정적인 군집 하나**를 고르는 성질이 있다.
# 임베딩 공간이 좁으면 — 이 데이터가 그렇다, 기사 쌍 코사인 평균이 0.80이다 — 파티션
# 전체가 하나의 고밀도 덩어리로 보여 그것을 통째로 집는다.
#
# 2026-09-11 새벽 배치에서 실제로 그렇게 됐다. kr 131건 중 **91건이 한 군집**이 되고
# 토픽이 2건만 나왔다(제목: "유가 100달러 돌파, 금리 인상 압박 고조" — TSMC 매출·한미
# 투자 합의·중국 폴더블폰·예금금리가 한 덩어리다). 노이즈도 25.2%로 SC-002의 40~70%
# **아래**로 떨어져, T068이 이상 감지용으로 둔 그 범위가 이것을 잡아냈다.
#
# 여섯 파티션(kr·us × 09-09·10·11, mcs=3)에서 둘을 대조했다.
#
#             eom                        leaf
#   kr 09-09  24군집 49.4% 최대 37       26군집 55.8% 최대 14
#   kr 09-10  16군집 58.0% 최대 13       16군집 58.0% 최대 13   (동일)
#   kr 09-11   2군집 25.2% 최대 91        7군집 68.7% 최대 15   ← 붕괴를 막는다
#   us 09-09  91군집 67.8% 최대 21       94군집 68.9% 최대 19
#   us 09-10  15군집 53.8% 최대 38       18군집 69.4% 최대 13
#   us 09-11   2군집 54.1% 최대 10        2군집 54.1% 최대 10   (동일)
#
# **leaf는 군집을 줄이는 법이 없고 큰 덩어리만 쪼갠다.** 정상인 날은 그대로 두고
# 붕괴한 날만 고친다. 대가는 노이즈 상승이고(최대 69.4%) SC-002의 70% 상한에 가깝다 —
# 그 선을 넘기 시작하면 `MIN_CLUSTER_SIZE`와 함께 다시 본다.
CLUSTER_SELECTION_METHOD = _env("CLUSTER_SELECTION_METHOD", "leaf")
MERGE_SIM_THRESHOLD = _env("MERGE_SIM_THRESHOLD", 0.95)  # 후병합: 중심 코사인 유사도
TOP_KEYWORDS = _env("TOP_KEYWORDS", 8)                   # 대표 키워드 수

# --- 매체 단위 오염 제외 (FR-006, DP-23) ---
CONTAM_DF_THRESHOLD = _env("CONTAM_DF_THRESHOLD", 0.70)  # 매체별 문서 빈도 임계
CONTAM_MIN_ARTICLES = _env("CONTAM_MIN_ARTICLES", 20)    # 매체 기사 수 하한

# --- 편재 개체명 제외 (FR-009, S15P21E103-205) ---
#
# 매체 단위 오염 제외(위)는 **한 매체 안에서** 반복되는 개체명을 잡는다. T055 검수에서
# 그 그물에 걸리지 않는 오염이 나왔다 — 파티션 전역에 퍼진 개체명이다.
#
#   cn/2026-06-29   기사 1,477건 중 huawei      498건 (33.7%)
#   cn/2026-06-17   기사   904건 중 huawei      195건 (21.6%)
#   de/2026-06-18   기사   375건 중 commerzbank  39건 (10.4%)
#
# 매체가 아니라 파티션 전역이라 매체별 임계 70%에 걸리지 않는다. 그리고 기저율이 이미
# 33%면 **군집 내 언급 비율 임계(DIRECT_MIN_RATIO 0.3)를 무작위 군집도 넘는다** — 임계가
# 변별력을 잃는다. 그래서 파티션 기저율로 한 번 더 거른다.
#
# 임계를 10%로 둔 것은 위 세 사례 중 가장 낮은 commerzbank(10.4%)를 잡기 위해서다.
# 파티션 기사의 10분의 1에 붙는 개체명은 그 파티션 안에서 군집을 구별하지 못한다.
# 제외는 **원천 개체명 경로에만** 걸고 원문(제목·요약) 별칭 경로는 그대로 둔다 —
# 군집이 실제로 그 기업을 말하는 날에는 라벨이 붙어야 한다(누락 허용, 오매핑 0).
AMBIENT_DF_THRESHOLD = _env("AMBIENT_DF_THRESHOLD", 0.10)  # 파티션 문서 빈도 임계
AMBIENT_MIN_ARTICLES = _env("AMBIENT_MIN_ARTICLES", 50)    # 파티션 기사 수 하한

# --- 재현성 (FR-028) ---
RANDOM_SEED = _env("RANDOM_SEED", 42)
# e5-small **확정** (2026-09-03, T054 — research R1 기본값을 실측으로 확인).
# 2026-09-01 us 파티션 518건, MiniLM-L12-v2와 대조:
#
#            처리량        노이즈(mcs=3)   군집   적중 업종
#   e5-small   15.4 건/초      51.4%        36    6종 전부
#   MiniLM     59.7 건/초      52.3%        38    5종 (renewable 없음)
#
# MiniLM이 4배 빠르지만 **다국어 병합에서 진다.** 같은 사건(미국-베네수엘라 원유
# 합의)을 e5는 영어·스페인어 기사 8건 한 군집으로 묶었고, MiniLM은 스페인어 4건을
# 따로 떼어 냈다(`acuerdo petrolero`·`delcy rodriguez`). 5개국 뉴스를 다루는
# 파이프라인에서 이건 다국어 모델을 쓰는 이유 자체다.
# 속도 차이는 문제가 아니다 — 하루 4,400건에 e5가 약 4.8분이라 1시간 게이트(SC-001)에
# 여유가 크다. CPU 기준이고 GPU를 붙이면 더 준다.
EMBED_MODEL_ID = _env("EMBED_MODEL_ID", "intfloat/multilingual-e5-small")

# --- 접속 정보 (기본값 없음 — 컨테이너 환경 변수로 주입, 008 FR-017) ---
KAFKA_BOOTSTRAP = os.environ.get("KAFKA_BOOTSTRAP", "")
PG_DSN = os.environ.get("PG_DSN", "")
REDIS_URL = os.environ.get("REDIS_URL", "")
WAREHOUSE_ROOT = os.environ.get("WAREHOUSE_ROOT", "/warehouse")  # contracts/parquet-layout.md
PUSHGATEWAY_URL = os.environ.get("PUSHGATEWAY_URL", "")          # 비면 메트릭은 로그로 방출
