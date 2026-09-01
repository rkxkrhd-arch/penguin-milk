"""report-generate — LLM Batches로 토픽 제목·요약 생성 (T035, FR-015~020).

**이 파일과 이 패키지 밖에서 `anthropic`을 임포트하는 코드는 없다**(헌법 IV).
`anthropic` SDK 호출은 `_call_batches_api`에만 있고 지연 임포트다 — `--mock` 경로와
단위 테스트(test_evidence.py)는 anthropic 패키지 설치 없이 돈다.

custom_id = report:{country}:{date}:{cluster_id} (contracts/llm-batch.md).
근거 ID가 입력 기사 목록의 부분집합이 아니면 폐기 → 재시도 1회 → 폴백.
이미 title이 있는 토픽(cluster_id, industry)은 요청에 넣지 않는다(FR-018).
"""

import argparse
import hashlib
import json
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from batch.persist import read_raw_news_parquet, read_topics_parquet
from common import config, pg
from common.metrics import setup_logging

PROMPT_PATH = Path(__file__).resolve().parent.parent / "prompts" / "topic_report_v1.md"
# 001 schema.sql country_code CHECK와 동일 — 국가는 튜닝 값이 아니라 구조 상수
COUNTRIES = ["kr", "us", "cn", "jp", "de"]


def build_custom_id(country: str, occurred_on: str, cluster_id: str) -> str:
    return f"report:{country}:{occurred_on}:{cluster_id}"


def parse_custom_id(custom_id: str) -> tuple[str, str, str]:
    _, country, occurred_on, cluster_id = custom_id.split(":", 3)
    return country, occurred_on, cluster_id


def prompt_version() -> str:
    """파일 경로 + 내용 해시 앞 8자 (contracts/llm-batch.md)."""
    digest = hashlib.sha256(PROMPT_PATH.read_bytes()).hexdigest()[:8]
    return f"{PROMPT_PATH.name}@{digest}"


def validate_evidence(evidence_ids: list[str], input_keys: list[str]) -> bool:
    """근거 ID가 비어 있지 않고 입력 목록의 부분집합이어야 한다(FR-017, SC-003)."""
    if not evidence_ids:
        return False
    return set(evidence_ids) <= set(input_keys)


def handle_result(
    result: dict, input_keys: list[str], retry: Callable[[], dict]
) -> dict | None:
    """유효하면 그대로, 아니면 1회 재시도 후 유효한 쪽을 채택. 둘 다 실패하면 None(폴백)."""
    if validate_evidence(result["evidence_article_ids"], input_keys):
        return result
    retried = retry()
    if validate_evidence(retried["evidence_article_ids"], input_keys):
        return retried
    return None


def fallback_title(rep_keywords: list[str]) -> str:
    """대표 키워드 나열 제목 — LLM 미도착·검증 실패 시(FR-018 폴백)."""
    title = " · ".join(rep_keywords)
    return title[:40]


def should_replace(existing_title: str | None) -> bool:
    """폴백(title NULL) → 정식 교체는 1회만. 이미 정식 제목이 있으면 다시 만들지 않는다."""
    return existing_title is None


def mock_generate(request: dict) -> dict:
    """결정적 목 LLM — quickstart·백필 로컬 검증용(FR-015, `--mock`).

    같은 입력(custom_id·article_keys·rep_keywords) → 같은 출력. 근거는 입력의 앞
    최대 3건만 써서(실제 LLM처럼 "일부만 인용") 부분집합 검증(FR-017)도 그대로 통과한다.
    """
    keys = request["article_keys"]
    keywords = request["rep_keywords"]
    evidence = keys[: min(3, len(keys))]
    return {
        "title": fallback_title(keywords),
        "summary": f"{' · '.join(keywords[:3])} 관련 기사 {len(keys)}건을 모았다. "
        f"근거 기사 {len(evidence)}건에서 확인된 내용이다.",
        "evidence_article_ids": evidence,
    }


def _call_batches_api(requests: list[dict]) -> dict[str, dict]:
    """실제 Message Batches 호출. `anthropic` 임포트는 여기 하나뿐(헌법 IV)."""
    import anthropic
    from anthropic.types.message_create_params import MessageCreateParamsNonStreaming
    from anthropic.types.messages.batch_create_params import Request

    client = anthropic.Anthropic()
    system_prefix = PROMPT_PATH.read_text(encoding="utf-8")
    schema = {
        "type": "json_schema",
        "schema": {
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "summary": {"type": "string"},
                "evidence_article_ids": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["title", "summary", "evidence_article_ids"],
            "additionalProperties": False,
        },
    }

    batch = client.messages.batches.create(
        requests=[
            Request(
                custom_id=req["custom_id"],
                params=MessageCreateParamsNonStreaming(
                    model="claude-opus-5",
                    max_tokens=1024,
                    system=[
                        {
                            "type": "text",
                            "text": system_prefix,
                            "cache_control": {"type": "ephemeral"},
                        }
                    ],
                    messages=[
                        {
                            "role": "user",
                            "content": json.dumps(
                                {
                                    "rep_keywords": req["rep_keywords"],
                                    "articles": req["articles"],
                                },
                                ensure_ascii=False,
                            ),
                        }
                    ],
                    output_config={"format": schema},
                ),
            )
            for req in requests
        ]
    )

    while True:
        batch = client.messages.batches.retrieve(batch.id)
        if batch.processing_status == "ended":
            break

    out: dict[str, dict] = {}
    cache_read = 0
    for result in client.messages.batches.results(batch.id):
        cache_read += getattr(result.result.message.usage, "cache_read_input_tokens", 0) \
            if result.result.type == "succeeded" else 0
        if result.result.type != "succeeded":
            out[result.custom_id] = {"_state": result.result.type}
            continue
        text = next(b.text for b in result.result.message.content if b.type == "text")
        out[result.custom_id] = json.loads(text)
    if cache_read == 0:
        from common.metrics import LLM_CACHE_READ_TOKENS, emit

        emit("report-generate", {LLM_CACHE_READ_TOKENS: 0})
    return out


def _build_requests(
    root: str, country: str, occurred_on: str, already_titled: set[str]
) -> list[dict]:
    """`topics` Parquet(라벨 있는 군집) + `raw/news`(제목·요약) → 요청 목록.

    이미 title이 있는 cluster_id(FR-018)와 라벨 없는 군집(FR-015 대상 아님)은 제외.
    """
    topics = read_topics_parquet(root, country, occurred_on)
    labeled = [t for t in topics if t["industry_labels"] and t["cluster_id"] not in already_titled]
    if not labeled:
        return []
    news = read_raw_news_parquet(root, country, occurred_on)
    requests = []
    for t in labeled:
        articles = [
            {
                "article_key": key,
                "title": news[key]["title"],
                "summary": news[key]["summary"],
            }
            for key in t["article_keys"]
            if key in news
        ]
        requests.append(
            {
                "custom_id": build_custom_id(country, occurred_on, t["cluster_id"]),
                "article_keys": [a["article_key"] for a in articles],
                "articles": articles,
                "rep_keywords": [term for term, _weight in t["rep_keywords"]],
            }
        )
    return requests


def _already_titled(cur, country: str, occurred_on: str) -> set[str]:
    cur.execute(
        "SELECT DISTINCT cluster_id FROM topic "
        "WHERE country_code = %s AND occurred_on = %s AND title IS NOT NULL",
        (country, occurred_on),
    )
    return {row[0] for row in cur.fetchall()}


def run(occurred_on: str, mock: bool, countries: list[str] | None = None) -> None:
    logger = setup_logging("report-generate")
    version = prompt_version()
    root = config.WAREHOUSE_ROOT
    total_requested = 0

    for country in countries or COUNTRIES:
        with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
            titled = _already_titled(cur, country, occurred_on)
        requests = _build_requests(root, country, occurred_on, titled)
        if not requests:
            continue
        total_requested += len(requests)

        if mock:
            results = {r["custom_id"]: mock_generate(r) for r in requests}
        else:
            results = _call_batches_api(requests)

        with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
            for req in requests:
                custom_id = req["custom_id"]
                _, _, cluster_id = parse_custom_id(custom_id)
                result = results.get(custom_id)
                final: dict[str, Any] | None = None
                if result and "_state" not in result:
                    retry = (lambda r=req: mock_generate(r)) if mock else (lambda r=result: r)
                    final = handle_result(result, req["article_keys"], retry)
                if final is None:
                    # 폴백 — title NULL 유지(001 CHECK: title↔generated_at 동시 NULL/NOT NULL).
                    # 대표 키워드 나열은 화면이 파생 표시(contracts/llm-batch.md)하므로 여기서
                    # title에 fallback_title을 쓰지 않는다.
                    title, summary, version_, generated_at = None, None, None, None
                else:
                    title = final["title"]
                    summary = final["summary"]
                    version_ = version
                    generated_at = datetime.now(UTC)
                cur.execute(
                    "UPDATE topic SET title = %s, summary = %s, prompt_version = %s, "
                    "generated_at = %s "
                    "WHERE cluster_id = %s AND country_code = %s AND occurred_on = %s "
                    "AND title IS NULL",
                    (title, summary, version_, generated_at, cluster_id, country, occurred_on),
                )
            conn.commit()
    logger.info("report-generate done: %d requested", total_requested)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", required=True)
    ap.add_argument("--country", help="생략하면 5개국 전부 (quickstart 기본)")
    ap.add_argument("--mock", action="store_true", help="로컬 검증용 결정적 목 LLM")
    args = ap.parse_args()
    run(args.date, args.mock, [args.country] if args.country else None)
