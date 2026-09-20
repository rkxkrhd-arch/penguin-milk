"""품질 지표 이름 상수 + 방출 (tasks T004).

이름은 specs/007-pipeline/data-model.md §4가 진실 — 여기와 어긋나면 그쪽을 따른다.
ai-batch·report-generate는 단명 프로세스라 Prometheus가 scrape할 수 없다:
PUSHGATEWAY_URL이 있으면 push하고, 없으면 구조화 JSON 로그로 방출한다
(pushgateway 컨테이너 추가 여부는 008 확인 대기 — plan Phase 1 결정).
"""

import json
import logging
import sys
import time

from common import config

# --- 메트릭 이름 (data-model.md §4 — 표 14행, 메트릭 15개) ---
CLUSTER_NOISE_RATIO = "pipeline_cluster_noise_ratio"
CLUSTER_DOC_COUNT = "pipeline_cluster_doc_count"
KEYWORD_BLACKLIST_HIT_RATIO = "pipeline_keyword_blacklist_hit_ratio"
LLM_EVIDENCE_PASS_RATIO = "pipeline_llm_evidence_pass_ratio"
MAPPING_CONFIDENCE = "pipeline_mapping_confidence"
INDUSTRY_COVERAGE_RATIO = "pipeline_industry_coverage_ratio"
INGEST_RELEVANCE_RATIO = "pipeline_ingest_relevance_ratio"
# 게이트 판정별 기사 수. 사유는 `relevance.py`가 상수로 닫아 둔 다섯 개(direct·macro·
# none·nocountry + GDELT 앞단의 theme)라 `reason` 라벨의 카디널리티가 유한하다.
# 예전에는 이 **건수를** `pipeline_ingest_relevance_ratio`의 라벨 값으로 실어 보냈다.
# 건수는 폴링마다 바뀌니 push 한 번마다 새 시계열이 생겨 7일에 1,030개까지 늘었다
# (S15P21E103-222). 건수는 값이고, 라벨에는 값의 종류만 둔다.
INGEST_GATE_ARTICLES = "pipeline_ingest_gate_articles"
COUNTRY_INDUSTRY_CELL_RATIO = "pipeline_country_industry_cell_ratio"
INDUSTRY_TERM_RETENTION_RATIO = "pipeline_industry_term_retention_ratio"
TITLE_KEYWORD_OVERLAP_RATIO = "pipeline_title_keyword_overlap_ratio"
MEDIA_EXCLUDED_ENTITIES = "pipeline_media_excluded_entities"
BATCH_DURATION_SECONDS = "pipeline_batch_duration_seconds"
# 비용 단위가 달러가 아니라 GMS 크레딧이다 (2026-09-03). 캐시 적중 지표
# (`pipeline_llm_cache_read_tokens`)는 뺐다 — GMS 경유에서 프롬프트 캐싱이 동작하지
# 않아 항상 0이고, 늘 0인 지표는 경고가 아니라 소음이다(data-model.md §4).
LLM_CREDITS = "pipeline_llm_credits"
QA_VIOLATIONS = "pipeline_qa_violations"

ALL_METRICS = [
    v for k, v in sorted(vars().items()) if isinstance(v, str) and v.startswith("pipeline_")
]


def setup_logging(job: str) -> logging.Logger:
    """구조화 JSON 라인 로거. 컨테이너 stdout → 008 수집."""
    logger = logging.getLogger(job)
    if not logger.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(_JsonFormatter(job))
        logger.addHandler(handler)
        logger.setLevel(logging.INFO)
    return logger


class _JsonFormatter(logging.Formatter):
    def __init__(self, job: str):
        super().__init__()
        self.job = job

    def format(self, record: logging.LogRecord) -> str:
        out = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "level": record.levelname,
            "job": self.job,
            "msg": record.getMessage(),
        }
        extra = getattr(record, "extra_fields", None)
        if extra:
            out.update(extra)
        return json.dumps(out, ensure_ascii=False)


def _group_key(labels: dict[str, str] | None) -> dict[str, str]:
    """push 그룹 키 — 국가가 있으면 국가로 가른다.

    pushgateway의 그룹은 (job + 그룹 키)다. 그룹 키를 안 주면 5개국이 한 그룹을 놓고
    다투어 **마지막 국가만 남는다**. 2026-09-09 pushgateway에 `country="de"`(루프의
    마지막)만 있었던 이유가 이것이고, 그동안 kr·us·cn·jp의 노이즈 비율과 커버리지는
    push되자마자 다음 국가에 지워졌다(S15P21E103-210).

    날짜는 그룹 키에 넣지 않는다 — 그룹은 만료되지 않아서 날짜별로 가르면 하루에
    다섯 개씩 영원히 쌓인다. 날짜는 지표 라벨로 남으므로 그 국가의 마지막 실행이
    언제였는지는 그대로 읽힌다.
    """
    country = (labels or {}).get("country")
    return {"country": country} if country else {}


def emit(
    job: str,
    values: dict[str, float],
    labels: dict[str, str] | None = None,
    by_reason: dict[str, dict[str, float]] | None = None,
) -> str:
    """배치 종료 시 지표 방출. 반환값은 실제 경로("pushgateway" | "log") — 테스트용.

    values: {메트릭 이름: 값}. 이름은 이 모듈의 상수만 쓴다.
    labels: 공통 라벨 (country·date 등, data-model.md §4). **변하는 숫자를 여기에 넣지
        않는다** — 라벨 값이 하나라도 다르면 Prometheus가 다른 시계열로 세기 때문에
        건수를 라벨로 실으면 push마다 시계열이 새로 생긴다(S15P21E103-222).
    by_reason: {메트릭 이름: {사유: 건수}} — 사유를 `reason` 라벨로 펼친 계열 묶음.
        건수를 값 자리에 두고 사유만 라벨로 남기는 통로다. `push_to_gateway`는 PUT이라
        **잡 그룹을 통째로 교체**하므로 한 잡의 메트릭은 이 한 번의 호출에 모아야 한다
        — 나눠 부르면 뒤의 호출이 앞의 것을 지운다.
    """
    unknown = [k for k in values if k not in ALL_METRICS]
    unknown += [k for k in (by_reason or {}) if k not in ALL_METRICS]
    if unknown:
        raise ValueError(f"등록되지 않은 메트릭: {unknown} — data-model.md §4에 먼저 추가")
    # 값이 없는 방출은 **지우는 동작**이다. push_to_gateway는 그 job 그룹을 통째로
    # 갈아치우므로, 빈 레지스트리를 밀면 이전 배치가 남긴 지표까지 사라지고
    # push_time_seconds만 남는다. 2026-09-09 pushgateway에서 report-generate 그룹이
    # 그 상태였다(S15P21E103-210). 라벨만 넘기는 호출은 지표가 아니라 로그다.
    # `by_reason`만 든 호출은 게이지를 실제로 싣기 때문에 빈 방출이 아니다.
    if not values and not by_reason:
        raise ValueError(f"값 없는 방출: job={job} — 빈 레지스트리는 그 job의 지표를 지운다")
    if by_reason and labels and "reason" in labels:
        raise ValueError("`reason`은 by_reason이 붙이는 라벨이다 — labels에 두면 겹친다")

    if config.PUSHGATEWAY_URL:
        from prometheus_client import CollectorRegistry, Gauge, push_to_gateway

        registry = CollectorRegistry()
        label_names = sorted(labels) if labels else []
        for name, value in values.items():
            g = Gauge(name, name, label_names, registry=registry)
            (g.labels(**labels) if labels else g).set(value)
        for name, counts in (by_reason or {}).items():
            g = Gauge(name, name, sorted([*label_names, "reason"]), registry=registry)
            for reason, count in counts.items():
                g.labels(**{**(labels or {}), "reason": reason}).set(count)
        push_to_gateway(
            config.PUSHGATEWAY_URL, job=job, registry=registry, grouping_key=_group_key(labels)
        )
        return "pushgateway"

    logger = setup_logging(job)
    record = logging.LogRecord(job, logging.INFO, "", 0, "metrics", None, None)
    record.extra_fields = {
        "metrics": values,
        "labels": labels or {},
        "by_reason": by_reason or {},
        "emitted_at": time.time(),
    }
    logger.handle(record)
    return "log"
