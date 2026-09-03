"""report-generate — LLM으로 토픽 제목·요약 생성 (T035, FR-015~020).

**LLM 엔드포인트를 아는 코드는 이 패키지뿐이다**(헌법 IV). `--mock` 경로와 단위
테스트는 네트워크 없이 돈다. 외부 SDK를 쓰지 않는다 — 표준 라이브러리 `urllib`면
충분하고, 의존성이 하나 줄면 report 이미지 경계도 그만큼 단순해진다.

**GMS 경유 (2026-09-03).** 팀에 Anthropic 직접 키가 없고 SSAFY GMS 키만 있다.
GMS는 프록시라 원 API와 파라미터·Body가 같지만, **크레딧 정산을 위해 Body 최상위
`model`을 요구한다.** 그 제약이 두 가지를 앗아갔다(실측 근거는 §5-4·§5-5 정정):

  ① **Message Batches 불가** — Batch는 `model`을 `requests[].params`에 중첩하므로
     GMS는 "Model not found"로 거절하고, 최상위에 `model`을 넣으면 Anthropic이
     "Extra inputs are not permitted"로 거절한다. 어느 쪽으로도 못 간다.
     → 동기 호출 N번 + 스레드 동시성으로 바꿨다. 비용 50% 할인은 사라진다.
  ② **프롬프트 캐싱 불가** — `cache_control`은 통과하지만 같은 프리픽스를 연속
     호출해도 `cache_read_input_tokens`가 0이다(생성만 되고 읽히지 않는다).
     → `cache_control`을 보내지 않는다. 캐시 생성 토큰만 더 내는 순손해다.

custom_id = report:{country}:{date}:{cluster_id} (contracts/llm-batch.md). 배치가
없어져 응답 순서 문제는 사라졌지만 **키는 그대로 둔다** — 재실행 멱등의 단위이고
제목 보존(FR-018)의 기준이 `cluster_id`다.

근거 ID가 입력 기사 목록의 부분집합이 아니면 폐기 → 재시도 1회 → 폴백.
이미 title이 있는 토픽은 요청에 넣지 않는다(FR-018).
"""

import argparse
import hashlib
import json
import os
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from batch.persist import read_raw_news_parquet, read_topics_parquet
from common import config, pg
from common.metrics import setup_logging

PROMPT_PATH = Path(__file__).resolve().parent.parent / "prompts" / "topic_report_v1.md"
# 001 schema.sql country_code CHECK와 동일 — 국가는 튜닝 값이 아니라 구조 상수
COUNTRIES = ["kr", "us", "cn", "jp", "de"]

# GMS는 `{베이스}/{원래 호스트}/{원래 경로}` 형태로 프록시한다.
GMS_BASE = os.environ.get("GMS_BASE_URL", "https://gms.ssafy.io/gmsapi")
MESSAGES_URL = f"{GMS_BASE}/api.anthropic.com/v1/messages"
ANTHROPIC_VERSION = "2023-06-01"

# 2026-09-03 GMS에서 실호출로 확인한 ID. `claude-opus-4-1-20250805`는 404다.
# 티어 확정은 T055 — 기본값은 품질을 먼저 보고 깎는다는 §5-3 원칙대로 상위 티어.
LLM_MODEL = os.environ.get("LLM_MODEL", "claude-opus-4-5-20251101")
MAX_TOKENS = 1024
# 배치가 없어 호출이 N번이다. 백필 2,700토픽을 순차로 돌리면 몇 시간이 걸린다.
LLM_CONCURRENCY = int(os.environ.get("LLM_CONCURRENCY", "6"))
LLM_RETRY_COUNT = 3
LLM_RETRY_BACKOFF_SECONDS = 2.0

OUTPUT_SCHEMA = {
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


def build_custom_id(country: str, occurred_on: str, cluster_id: str) -> str:
    return f"report:{country}:{occurred_on}:{cluster_id}"


def parse_custom_id(custom_id: str) -> tuple[str, str, str]:
    _, country, occurred_on, cluster_id = custom_id.split(":", 3)
    return country, occurred_on, cluster_id


def prompt_version() -> str:
    """파일 경로 + 내용 해시 앞 8자 (contracts/llm-batch.md)."""
    digest = hashlib.sha256(PROMPT_PATH.read_bytes()).hexdigest()[:8]
    return f"{PROMPT_PATH.name}@{digest}"


def validate_evidence(evidence_ids: list[str] | None, input_keys: list[str]) -> bool:
    """근거 ID가 비어 있지 않고 입력 목록의 부분집합이어야 한다(FR-017, SC-003)."""
    if not evidence_ids:
        return False
    return set(evidence_ids) <= set(input_keys)


def _is_valid(result: dict | None, input_keys: list[str]) -> bool:
    if not result or "_state" in result:
        return False
    return validate_evidence(result.get("evidence_article_ids"), input_keys)


def handle_result(
    result: dict, input_keys: list[str], retry: Callable[[], dict]
) -> dict | None:
    """유효하면 그대로, 아니면 1회 재시도 후 유효한 쪽을 채택. 둘 다 실패하면 None(폴백).

    배치 시절에는 결과가 24시간 뒤에 한 번에 와서 재시도가 사실상 같은 결과를 다시
    보는 것이었다. 동기 호출로 바뀌면서 **진짜 재호출**이 가능해졌다 — FR-017의
    "재시도 1회"가 이제 문자 그대로 동작한다.
    """
    if _is_valid(result, input_keys):
        return result
    retried = retry()
    return retried if _is_valid(retried, input_keys) else None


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


def build_message_body(request: dict, system_prefix: str) -> dict:
    """한 군집에 대한 `/v1/messages` 요청 본문.

    `cache_control`을 붙이지 않는다 — GMS 경유에서는 캐시가 생성만 되고 읽히지
    않아(실측) 프리픽스 토큰을 캐시 생성 단가로 더 내는 순손해가 된다.
    """
    return {
        "model": LLM_MODEL,
        "max_tokens": MAX_TOKENS,
        "system": system_prefix,
        "messages": [
            {
                "role": "user",
                "content": json.dumps(
                    {
                        "rep_keywords": request["rep_keywords"],
                        "articles": request["articles"],
                    },
                    ensure_ascii=False,
                ),
            }
        ],
        "output_config": {"format": OUTPUT_SCHEMA},
    }


def _post_message(body: dict, api_key: str) -> dict:
    """한 번 호출하고 파싱된 결과 또는 `{"_state": ...}`를 돌려준다.

    실패를 예외로 올리지 않는 이유는 한 토픽의 실패가 그날 화면을 통째로 비우면
    안 되기 때문이다 — 호출자가 `_state`를 보고 폴백한다(§5-8). 4xx는 재시도해도
    같으므로 즉시 포기하고, 429·5xx·연결 오류만 재시도한다.
    """
    payload = json.dumps(body, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        MESSAGES_URL,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "x-api-key": api_key,  # GMS도 원 API와 같은 헤더 이름을 쓴다
            "anthropic-version": ANTHROPIC_VERSION,
        },
    )
    for attempt in range(1, LLM_RETRY_COUNT + 1):
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                data = json.loads(response.read())
            break
        except urllib.error.HTTPError as e:
            if e.code != 429 and e.code < 500:
                return {"_state": f"http_{e.code}"}
            if attempt == LLM_RETRY_COUNT:
                return {"_state": f"http_{e.code}"}
        except OSError:
            if attempt == LLM_RETRY_COUNT:
                return {"_state": "connection"}
        time.sleep(LLM_RETRY_BACKOFF_SECONDS * attempt)

    text = next((b.get("text") for b in data.get("content", []) if b.get("type") == "text"), None)
    if not text:
        return {"_state": "empty"}
    try:
        parsed = json.loads(text)
    except ValueError:
        return {"_state": "unparseable"}
    parsed["_usage"] = data.get("usage", {})
    return parsed


def _call_llm(requests: list[dict]) -> dict[str, dict]:
    """군집 목록 → {custom_id: 결과}. GMS 경유 동기 호출을 동시에 여러 개.

    Batch API가 못 쓰이게 되면서(모듈 docstring) 호출이 토픽 수만큼 생겼다. 백필
    2,700토픽을 순차로 돌리면 몇 시간이라 스레드로 겹친다 — IO 대기라 GIL이 문제되지
    않는다.
    """
    api_key = os.environ.get("GMS_KEY") or os.environ.get("ANTHROPIC_API_KEY")
    if not api_key:
        raise SystemExit("GMS_KEY 없음 — GMS 키를 주입하거나 --mock으로 실행")

    system_prefix = PROMPT_PATH.read_text(encoding="utf-8")
    bodies = [(r["custom_id"], build_message_body(r, system_prefix)) for r in requests]

    with ThreadPoolExecutor(max_workers=LLM_CONCURRENCY) as pool:
        results = list(pool.map(lambda cb: _post_message(cb[1], api_key), bodies))

    out = {custom_id: result for (custom_id, _body), result in zip(bodies, results, strict=True)}
    _emit_usage(out)
    return out


def _emit_usage(results: dict[str, dict]) -> None:
    """토큰 사용량 집계 (FR-020 비용 관찰). 캐시 지표는 더 이상 내지 않는다 —
    GMS 경유에서 캐싱이 동작하지 않아 항상 0이고, 0인 지표는 경고가 아니라 소음이다."""
    from common.metrics import emit

    total_in = sum(r.get("_usage", {}).get("input_tokens", 0) for r in results.values())
    total_out = sum(r.get("_usage", {}).get("output_tokens", 0) for r in results.values())
    failed = sum(1 for r in results.values() if "_state" in r)
    setup_logging("report-generate").info(
        "LLM %d건 — 성공 %d · 실패 %d · 입력 %d토큰 · 출력 %d토큰",
        len(results), len(results) - failed, failed, total_in, total_out,
    )
    emit("report-generate", {}, {"requests": str(len(results)), "failed": str(failed)})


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
            results = _call_llm(requests)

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
