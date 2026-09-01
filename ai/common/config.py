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

# --- 군집화 (FR-007 · FR-008) ---
MIN_CLUSTER_SIZE = _env("MIN_CLUSTER_SIZE", 5)
MERGE_SIM_THRESHOLD = _env("MERGE_SIM_THRESHOLD", 0.95)  # 후병합: 중심 코사인 유사도
TOP_KEYWORDS = _env("TOP_KEYWORDS", 8)                   # 대표 키워드 수

# --- 매체 단위 오염 제외 (FR-006, DP-23) ---
CONTAM_DF_THRESHOLD = _env("CONTAM_DF_THRESHOLD", 0.70)  # 매체별 문서 빈도 임계
CONTAM_MIN_ARTICLES = _env("CONTAM_MIN_ARTICLES", 20)    # 매체 기사 수 하한

# --- 재현성 (FR-028) ---
RANDOM_SEED = _env("RANDOM_SEED", 42)
EMBED_MODEL_ID = _env("EMBED_MODEL_ID", "intfloat/multilingual-e5-small")  # research R1 기본값

# --- 접속 정보 (기본값 없음 — 컨테이너 환경 변수로 주입, 008 FR-017) ---
KAFKA_BOOTSTRAP = os.environ.get("KAFKA_BOOTSTRAP", "")
PG_DSN = os.environ.get("PG_DSN", "")
REDIS_URL = os.environ.get("REDIS_URL", "")
WAREHOUSE_ROOT = os.environ.get("WAREHOUSE_ROOT", "/warehouse")  # contracts/parquet-layout.md
PUSHGATEWAY_URL = os.environ.get("PUSHGATEWAY_URL", "")          # 비면 메트릭은 로그로 방출
