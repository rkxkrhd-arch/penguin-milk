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
import random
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
from common.partition_io import is_complete

PROMPT_PATH = Path(__file__).resolve().parent.parent / "prompts" / "topic_report_v1.md"
# 001 schema.sql country_code CHECK와 동일 — 국가는 튜닝 값이 아니라 구조 상수
COUNTRIES = ["kr", "us", "cn", "jp", "de"]

# GMS는 `{베이스}/{원래 호스트}/{원래 경로}` 형태로 프록시한다.
GMS_BASE = os.environ.get("GMS_BASE_URL", "https://gms.ssafy.io/gmsapi")
ANTHROPIC_URL = f"{GMS_BASE}/api.anthropic.com/v1/messages"
GEMINI_URL = f"{GMS_BASE}/generativelanguage.googleapis.com/v1beta/models/{{model}}:generateContent"
ANTHROPIC_VERSION = "2023-06-01"

# 2026-09-03 T055 예비 A/B(실 GDELT 군집 4종 × 후보 7종)에서 고른 값.
#
# **gemini-2.5-flash-lite — 토픽당 1 크레딧.** claude-haiku(16.8)의 1/17이고 품질
# 차이가 보이지 않았다. 3개월 백필이 45,900 → 약 2,700 크레딧으로 떨어져 예산이
# 더는 티어를 강제하지 않는다.
#
# 값싼 모델이 다 되는 것은 아니다 — `gpt-4.1-nano`(같은 1 크레딧)는 무관한 기사
# 묶음에 **반도체 시황을 지어냈다.** 근거 ID 부분집합 검증은 통과했다(입력에 있는
# ID를 인용했으므로). 반면 gemini-2.5-flash-lite와 claude-haiku는 "관련 기사 없음"을
# 반환해 거부했다. 모델을 바꿀 때는 **거부 능력**을 반드시 같이 본다.
#
# `gpt-5-nano`는 표기 1 크레딧이지만 실측 15였다 — 추론 토큰이 붙는 모델은 표기값을
# 믿을 수 없다.
LLM_MODEL = os.environ.get("LLM_MODEL", "gemini-2.5-flash-lite")
MAX_TOKENS = 1024
# 배치가 없어 호출이 N번이다. 백필 2,700토픽을 순차로 돌리면 몇 시간이 걸린다.
LLM_CONCURRENCY = int(os.environ.get("LLM_CONCURRENCY", "6"))
# 재시도는 GMS 레이트리밋(429)을 넘기는 수단이다. 3일치 백필에서 제목이 붙은 토픽이
# 72~96%로 흔들렸고, 원인은 `LLM_CONCURRENCY`개 스레드가 같은 429를 같은 시각에 받아
# **같은 시각에** 재시도하는 것이었다(선형 백오프 2·4초, 지터 없음 — 2026-09-06 실측).
# 지수 + 지터로 흩고, 서버가 `Retry-After`를 주면 그 값을 따른다. 동시성 자체는
# `LLM_CONCURRENCY`로 낮출 수 있다 — 90일 백필에서 실패율이 남으면 그 손잡이를 쓴다.
LLM_RETRY_COUNT = int(os.environ.get("LLM_RETRY_COUNT", "5"))
LLM_RETRY_BACKOFF_SECONDS = 2.0
LLM_RETRY_MAX_SECONDS = float(os.environ.get("LLM_RETRY_MAX_SECONDS", "60"))

OUTPUT_SCHEMA = {
    "type": "json_schema",
    "schema": {
        "type": "object",
        "properties": {
            "title": {"type": "string", "maxLength": 40},
            "summary": {"type": "string"},
            "evidence_article_ids": {"type": "array", "items": {"type": "string"}},
        },
        "required": ["title", "summary", "evidence_article_ids"],
        "additionalProperties": False,
    },
}
# Gemini는 타입을 대문자로 쓰고 `additionalProperties`를 받지 않는다.
GEMINI_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "title": {"type": "STRING", "maxLength": 40},
        "summary": {"type": "STRING"},
        "evidence_article_ids": {"type": "ARRAY", "items": {"type": "STRING"}},
    },
    "required": ["title", "summary", "evidence_article_ids"],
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


TITLE_MAX = 40  # 001 schema: CHECK (char_length(title) <= 40) — 지구본 카드에 들어가는 길이


def clamp_title(title: str) -> str:
    """`title`을 `TITLE_MAX`자 이내로. LLM 출력을 DB CHECK가 걸린 컬럼에 그대로 넣으면
    안 된다 — gemini-2.5-flash-lite가 길이 지시를 늘 지키진 않아 55자 제목이 나와
    `topic_title_check` 위반으로 파티션 트랜잭션이 통째로 롤백됐다(2026-09-06 백필).
    가능하면 단어 경계에서 자르고 `…`를 붙인다(프롬프트·스키마도 40자를 요구하므로
    이 절단은 드물게만 걸린다)."""
    if len(title) <= TITLE_MAX:
        return title
    cut = title[: TITLE_MAX - 1]
    if " " in cut[TITLE_MAX // 2 :]:
        cut = cut.rsplit(" ", 1)[0]
    return cut.rstrip(" ,;·-") + "…"


def fallback_title(rep_keywords: list[str]) -> str:
    """대표 키워드 나열 제목 — LLM 미도착·검증 실패 시(FR-018 폴백)."""
    title = " · ".join(rep_keywords)
    return title[:TITLE_MAX]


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


def article_aliases(article_keys: list[str]) -> dict[str, str]:
    """`{"a1": "https://...", ...}` — 모델에게 보여 줄 짧은 이름 → 진짜 article_key.

    **모델에게 URL을 받아쓰게 하지 않는다.** 근거 ID로 60자짜리 URL을 그대로 돌려
    달라고 했더니 `gemini-2.5-flash-lite`가 9건 중 1건을 이렇게 섞었다(2026-09-18
    kr/2022-02-21 실측):

        입력  https://www.donga.com/news/It/article/all/20220220/111950453/1
        응답  https://www.donga.com/news/It/article/all/2022022012520002727
                                                       └ 다른 기사 ID가 끼어들었다

    검증은 부분집합이라 9건 중 1건이 어긋나면 제목이 통째로 버려진다(FR-017). 그래서
    통과율이 계약서 목표 95%가 아니라 **0.75**였고(us/2026-09-14 실측), 실패마다
    재시도까지 불러 크레딧을 두 배로 썼다. 두세 글자면 틀릴 자리가 없다.

    순서는 `article_keys`의 순서이고 1부터 센다 — `custom_id`처럼 같은 입력이면 같은
    별칭이라야 재실행이 멱등이다.
    """
    return {f"a{i}": key for i, key in enumerate(article_keys, start=1)}


def decode_evidence(result: dict, request: dict) -> dict:
    """응답의 별칭(`a1`)을 진짜 article_key로 되돌린다 — 검증 **전에** 부른다.

    표에 없는 값은 그대로 둔다. 지어낸 ID는 URL이든 별칭이든 부분집합 검증에 걸려야
    하고(FR-017), 모델이 별칭 대신 URL을 그대로 옮겨 적었다면 그건 맞는 답이므로
    통과시키면 된다. 어느 쪽도 여기서 판정하지 않는다.
    """
    if not isinstance(result, dict) or "_state" in result:
        return result
    ids = result.get("evidence_article_ids")
    if not isinstance(ids, list):
        return result
    table = article_aliases(request["article_keys"])
    return {**result, "evidence_article_ids": [table.get(i, i) for i in ids]}


def user_content(request: dict) -> str:
    """기사 목록의 `article_key`를 별칭으로 바꿔 넣는다 (`article_aliases` 참고)."""
    alias_of = {key: alias for alias, key in article_aliases(request["article_keys"]).items()}
    articles = [
        {**a, "article_key": alias_of.get(a["article_key"], a["article_key"])}
        for a in request["articles"]
    ]
    return json.dumps(
        {"rep_keywords": request["rep_keywords"], "articles": articles},
        ensure_ascii=False,
    )


def is_gemini(model: str) -> bool:
    return model.startswith("gemini")


def build_request(
    request: dict, system_prefix: str, model: str, api_key: str
) -> tuple[str, dict, dict]:
    """(URL, 헤더, 본문). 공급자마다 요청 모양·인증 헤더 이름이 다르다.

    분기를 추상화하지 않고 그대로 둔다 — 공급자가 둘뿐이고, 얇은 래퍼를 씌우면
    "어느 필드가 어느 API의 것인지"가 오히려 안 보인다.

    두 경우 모두 `cache_control`을 붙이지 않는다 — GMS 경유에서는 캐시가 생성만 되고
    읽히지 않아(실측) 프리픽스 토큰을 캐시 생성 단가로 더 내는 순손해가 된다.
    """
    content = user_content(request)
    if is_gemini(model):
        return (
            GEMINI_URL.format(model=model),
            {"x-goog-api-key": api_key},
            {
                "model": model,  # GMS 크레딧 정산용 — Gemini 스펙엔 없지만 무시된다
                "systemInstruction": {"parts": [{"text": system_prefix}]},
                "contents": [{"parts": [{"text": content}]}],
                "generationConfig": {
                    "responseMimeType": "application/json",
                    "responseSchema": GEMINI_SCHEMA,
                },
            },
        )
    return (
        ANTHROPIC_URL,
        {"x-api-key": api_key, "anthropic-version": ANTHROPIC_VERSION},
        {
            "model": model,
            "max_tokens": MAX_TOKENS,
            "system": system_prefix,
            "messages": [{"role": "user", "content": content}],
            "output_config": {"format": OUTPUT_SCHEMA},
        },
    )


def extract_text(data: dict, model: str) -> str | None:
    """공급자별 응답에서 모델이 낸 JSON 문자열만 꺼낸다."""
    if is_gemini(model):
        try:
            return data["candidates"][0]["content"]["parts"][0]["text"]
        except (KeyError, IndexError):
            return None
    return next(
        (b.get("text") for b in data.get("content", []) if b.get("type") == "text"), None
    )


def extract_usage(data: dict, model: str) -> dict:
    if is_gemini(model):
        meta = data.get("usageMetadata", {})
        return {
            "input_tokens": meta.get("promptTokenCount", 0),
            "output_tokens": meta.get("candidatesTokenCount", 0),
        }
    return data.get("usage", {})


def _retry_delay(attempt: int, retry_after: str | None) -> float:
    """재시도까지 기다릴 초. 서버가 `Retry-After`를 주면 그대로 따르고(상한만 건다),
    아니면 지수 백오프에 지터를 섞는다 — 지터가 재시도를 흩는 부분이다."""
    if retry_after:
        try:
            return min(float(retry_after), LLM_RETRY_MAX_SECONDS)
        except ValueError:
            pass  # HTTP-date 형식 — 지수 백오프로 넘어간다
    delay = min(LLM_RETRY_BACKOFF_SECONDS * 2 ** (attempt - 1), LLM_RETRY_MAX_SECONDS)
    return delay * (1 + random.random())


def _post_message(url: str, headers: dict, body: dict, model: str) -> dict:
    """한 번 호출하고 파싱된 결과 또는 `{"_state": ...}`를 돌려준다.

    실패를 예외로 올리지 않는 이유는 한 토픽의 실패가 그날 화면을 통째로 비우면
    안 되기 때문이다 — 호출자가 `_state`를 보고 폴백한다(§5-8). 4xx는 재시도해도
    같으므로 즉시 포기하고, 429·5xx·연결 오류만 재시도한다.
    """
    request = urllib.request.Request(
        url,
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json", **headers},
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
            delay = _retry_delay(attempt, e.headers.get("Retry-After") if e.headers else None)
        except OSError:
            if attempt == LLM_RETRY_COUNT:
                return {"_state": "connection"}
            delay = _retry_delay(attempt, None)
        time.sleep(delay)

    text = extract_text(data, model)
    if not text:
        return {"_state": "empty"}
    try:
        parsed = json.loads(text)
    except ValueError:
        return {"_state": "unparseable"}
    parsed["_usage"] = extract_usage(data, model)
    return parsed


def _call_llm(requests: list[dict]) -> dict[str, dict]:
    """군집 목록 → {custom_id: 결과}. GMS 경유 동기 호출을 동시에 여러 개.

    Batch API가 못 쓰이게 되면서(모듈 docstring) 호출이 토픽 수만큼 생겼다. 백필
    2,700토픽을 순차로 돌리면 몇 시간이라 스레드로 겹친다 — IO 대기라 GIL이 문제되지
    않는다.
    """
    api_key = os.environ.get("GMS_KEY")
    if not api_key:
        raise SystemExit(
            "GMS_KEY 없음 — https://gms.ssafy.io 에서 발급받은 팀 키를 주입하거나 "
            "--mock으로 실행"
        )

    system_prefix = PROMPT_PATH.read_text(encoding="utf-8")
    prepared = [(r, build_request(r, system_prefix, LLM_MODEL, api_key)) for r in requests]

    with ThreadPoolExecutor(max_workers=LLM_CONCURRENCY) as pool:
        results = list(
            pool.map(lambda p: _post_message(*p[1], LLM_MODEL), prepared)
        )

    # 별칭을 되돌리는 것은 여기와 `_single_call` 두 곳뿐이다 — 검증·저장·로그는
    # 전부 진짜 article_key만 본다.
    out = {
        req["custom_id"]: decode_evidence(result, req)
        for (req, _built), result in zip(prepared, results, strict=True)
    }
    _log_usage(out)
    return out


def _single_call(request: dict) -> dict:
    """요청 하나를 **실제로 다시** 호출한다 (FR-017 "재시도 1회").

    `run()`이 넘기던 재시도는 `lambda r=result: r` — 받은 결과를 그대로 돌려주는
    항등 함수였다. `handle_result`은 그것을 다시 검증하니 판정이 바뀔 수가 없고,
    재시도는 이름만 있고 없는 것이었다(2026-09-08 06:00 실측에서 드러났다 —
    라벨 992군집 중 95건이 제목을 못 받았는데 전송 실패 로그는 15건뿐이었다).
    프리픽스·키를 여기서 다시 읽는 것은 검증 실패 건에만 도는 경로라 비용이 없다.
    """
    api_key = os.environ.get("GMS_KEY", "")
    system_prefix = PROMPT_PATH.read_text(encoding="utf-8")
    built = build_request(request, system_prefix, LLM_MODEL, api_key)
    return decode_evidence(_post_message(*built, LLM_MODEL), request)


def retry_for(request: dict, mock: bool) -> Callable[[], dict]:
    """검증 실패 시 쓸 재시도 콜러블. **`result`가 아니라 `request`를 닫아야 한다** —
    결과를 닫으면 항등 함수가 되어 재시도가 사라진다(위 `_single_call` 주석)."""
    return (lambda: mock_generate(request)) if mock else (lambda: _single_call(request))


def _log_usage(results: dict[str, dict]) -> None:
    """토큰 사용량 집계 (FR-020 비용 관찰). 캐시 지표는 더 이상 내지 않는다 —
    GMS 경유에서 캐싱이 동작하지 않아 항상 0이고, 0인 지표는 경고가 아니라 소음이다.

    지표 방출은 여기가 아니라 `run()`의 파티션 루프가 한다 — 이 함수는 국가·날짜를
    모르는데 data-model.md §4의 라벨이 그 둘이다. 토큰 수에 대응하는 메트릭은 §4에
    없어서 로그로만 남긴다(비용은 `pipeline_llm_credits`가 센다).
    """
    total_in = sum(r.get("_usage", {}).get("input_tokens", 0) for r in results.values())
    total_out = sum(r.get("_usage", {}).get("output_tokens", 0) for r in results.values())
    failed = sum(1 for r in results.values() if "_state" in r)
    setup_logging("report-generate").info(
        "LLM %d건 — 성공 %d · 실패 %d · 입력 %d토큰 · 출력 %d토큰",
        len(results), len(results) - failed, failed, total_in, total_out,
    )


def _build_requests(
    root: str, country: str, occurred_on: str, pending: set[str]
) -> list[dict]:
    """`topics` Parquet(라벨 있는 군집) + `raw/news`(제목·요약) → 요청 목록.

    라벨 없는 군집(FR-015 대상 아님)과 `pending`에 없는 군집은 제외 —
    후자가 제목이 이미 있거나(FR-018) PG에 행이 없는 경우다.
    """
    topics = read_topics_parquet(root, country, occurred_on)
    labeled = [t for t in topics if t["industry_labels"] and t["cluster_id"] in pending]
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


def _pending_clusters(cur, country: str, occurred_on: str) -> set[str]:
    """PG에 **있고** 아직 제목이 없는 cluster_id — LLM을 부를 대상의 진짜 집합.

    제목이 있는 군집을 빼는 것(FR-018)과, Parquet에만 있고 PG에는 없는 군집을 빼는
    것을 한 쿼리로 한다. 후자가 없으면 `UPDATE`가 0행을 갱신하고 호출값이 버려진다 —
    2026-09-09에 PG 행이 지워진 파티션에 제목을 생성해 992건·약 1,000크레딧을
    결과 없이 잃었다. 로그는 "붙음 N"으로 성공처럼 보였다.
    """
    cur.execute(
        "SELECT DISTINCT cluster_id FROM topic "
        "WHERE country_code = %s AND occurred_on = %s AND title IS NULL",
        (country, occurred_on),
    )
    return {row[0] for row in cur.fetchall()}


def _labeled_progress(cur, country: str, occurred_on: str) -> tuple[int, int]:
    """(제목 대상 중 제목이 없는 수, 제목 대상 수) — 완료 판정의 두 값 (T011).

    **제목 대상은 업종 라벨이 있는 행뿐이다**(FR-015). 라벨 없는 군집은 저장되되 미노출이고
    LLM을 부르지도 않으므로 `title IS NULL`로 영영 남는다. 그것까지 세면 완료가 오지 않는다 —
    2026-07-15 1일치 E2E에서 토픽 행 331건 중 82건이 여기에 해당했다.

    `_pending_clusters`와 조건이 다른 것은 일부러다. 저쪽은 "LLM을 부를 대상"이라 라벨을 PG가
    아니라 Parquet으로 거르고, 이쪽은 "끝났는가"를 PG만 보고 판정한다.
    """
    cur.execute(
        "SELECT count(*) FILTER (WHERE title IS NULL), count(*) "
        "FROM topic WHERE country_code = %s AND occurred_on = %s AND industry IS NOT NULL",
        (country, occurred_on),
    )
    missing, total = cur.fetchone()
    return missing, total


def _record_day_status(
    country: str, occurred_on: str, source: str, logger, labeled_in_parquet: int = 0
) -> None:
    """제목이 다 붙은 국가 × 날짜에만 완료 기록을 남긴다 (009 FR-008 · plan R7 · T011).

    **판정은 "`report.run`이 0으로 끝났는가"가 아니라 "제목이 다 붙었는가"다.** 1일치 E2E에서
    재개 실행이 종료코드 0으로 끝났는데 라벨 군집 194개 중 2개가 제목 없이 남아 있었다.
    그 상태에 기록을 남기면 화면이 덜 채운 날을 열람 가능으로 말한다.

    **PG 행이 지워진 파티션에는 남기지 않는다.** Parquet에 라벨 군집이 있는데 PG가 비어 있으면
    `topic_count = 0`이 사실이 아니라 사고의 흔적이다(2026-09-09 T082 — 992건을 결과 없이
    잃었다). 그때 0을 적으면 화면이 토픽 188건이던 날을 "뉴스가 없었다"로 말하게 된다.

    기록하지 않은 날은 행이 없고, 행이 없는 날은 미백필로 읽힌다. 그것이 의도한 안전한 쪽이다.
    """
    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        missing, total = _labeled_progress(cur, country, occurred_on)
        if missing:
            logger.info(
                "완료 기록 안 함 %s/%s — 제목 대상 %d건 중 %d건이 아직 비었다",
                country, occurred_on, total, missing,
            )
            return
        if labeled_in_parquet and not total:
            logger.warning(
                "완료 기록 안 함 %s/%s — Parquet에 라벨 군집 %d개가 있는데 PG에 행이 없다. "
                "topic 행이 지워진 상태이므로 토픽 0건으로 적지 않는다",
                country, occurred_on, labeled_in_parquet,
            )
            return
        pg.upsert_news_day_status(
            cur,
            {
                "country_code": country,
                "occurred_on": occurred_on,
                "topic_count": total,
                "completed_at": datetime.now(UTC),
                "source": source,
            },
        )
        conn.commit()
    logger.info(
        "완료 기록 %s/%s — 토픽 %d건 · source=%s", country, occurred_on, total, source
    )


def _emit_partition(
    country: str, occurred_on: str, titled: int, transport: int, invalid: int, requested: int
) -> None:
    """파티션 하나의 지표 (data-model.md §4 — 라벨은 country·date).

    근거 ID 통과율의 **분모는 "검증까지 간 응답 수"**다(SC-003, 2026-09-09 결정) —
    응답이 오지 않은 전송 실패는 검증할 대상이 없으므로 빼고, 라벨 없는 군집은 애초에
    요청에 들어가지 않는다(FR-015). 전송 실패는 이 비율이 아니라 위 로그로 본다.
    검증까지 간 응답이 0이면(전량 전송 실패) 비율을 내지 않는다 — 0으로 밀면 모델이
    ID를 지어낸 것처럼 읽힌다.
    """
    from backfill import guards
    from common import metrics

    # 호출 수가 아니라 **크레딧**이다. `requested`를 그대로 밀고 있었는데 단가가 2라
    # 이 지표가 실제의 절반이었다(2026-09-18, S15P21E103-65와 같은 뿌리). 단가 표는
    # `backfill.guards` 한 곳에만 둔다 — 두 벌로 두면 또 한쪽만 고치게 된다.
    _model, rate = guards.credits_for(LLM_MODEL)
    values = {metrics.LLM_CREDITS: float(requested * rate)}
    verified = titled + invalid
    if verified:
        values[metrics.LLM_EVIDENCE_PASS_RATIO] = titled / verified
    metrics.emit("report-generate", values, {"country": country, "date": occurred_on})


def run(
    occurred_on: str,
    mock: bool,
    countries: list[str] | None = None,
    source: str = "daily",
) -> None:
    """`source`는 완료 기록에 적을 출처다 (T011). 기본이 `daily`인 이유는
    `infra/scheduler/pipeline-daily.sh`가 008 소관이라 고치지 않기 때문이다 —
    새벽 체인은 인자 없이 그대로 돌고, 백필 체인만 `--source backfill`을 준다.
    """
    logger = setup_logging("report-generate")
    version = prompt_version()
    root = config.WAREHOUSE_ROOT
    total_requested = 0

    for country in countries or COUNTRIES:
        # 산출물이 없는 날은 PG도 LLM도 건드리지 않는다 — 뉴스 없는 날(공휴일)에
        # `batch.run`은 "입력 없음"으로 넘어가므로 여기도 같아야 새벽 체인이 이어진다.
        if not is_complete(root, "topics", country, occurred_on):
            logger.info("입력 없음: topics/%s/%s", country, occurred_on)
            continue
        with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
            pending = _pending_clusters(cur, country, occurred_on)
        if not pending:
            # 제목이 다 붙은 정상 상태일 수도, PG 행이 없는 이상 상태일 수도 있다.
            # 후자는 Parquet에 라벨 군집이 있는데 PG가 비어 있는 경우로 갈린다.
            # 어느 쪽인지는 `_record_day_status`가 PG를 보고 가른다 — 앞쪽이면 기록하고,
            # 뒤쪽이면 경고만 남긴다. LLM은 어느 쪽이든 부르지 않는다.
            labeled_in_parquet = sum(
                1 for t in read_topics_parquet(root, country, occurred_on) if t["industry_labels"]
            )
            _record_day_status(country, occurred_on, source, logger, labeled_in_parquet)
            continue
        requests = _build_requests(root, country, occurred_on, pending)
        if not requests:
            # 제목이 없는 군집이 남았지만 전부 라벨이 없다 — 제목 대상이 아니므로 끝난 날이다.
            _record_day_status(country, occurred_on, source, logger)
            continue
        total_requested += len(requests)

        if mock:
            results = {r["custom_id"]: mock_generate(r) for r in requests}
        else:
            results = _call_llm(requests)

        # 제목이 안 붙는 경로가 둘인데 로그는 전송 실패만 셌다 — 근거 ID 검증 실패는
        # 조용히 title NULL로 끝나 `실패 0`인 배치에서도 제목이 비었다(SC-003 통과율의
        # 분자가 여기다). 세 값을 파티션마다 남긴다.
        titled_n = transport_n = invalid_n = 0
        with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
            for req in requests:
                custom_id = req["custom_id"]
                _, _, cluster_id = parse_custom_id(custom_id)
                result = results.get(custom_id)
                final: dict[str, Any] | None = None
                if result is None or "_state" in result:
                    transport_n += 1
                else:
                    final = handle_result(
                        result, req["article_keys"], retry_for(req, mock)
                    )
                    if final is None:
                        invalid_n += 1
                if final is None:
                    # 폴백 — title NULL 유지(001 CHECK: title↔generated_at 동시 NULL/NOT NULL).
                    # 대표 키워드 나열은 화면이 파생 표시(contracts/llm-batch.md)하므로 여기서
                    # title에 fallback_title을 쓰지 않는다.
                    title, summary, version_, generated_at = None, None, None, None
                else:
                    titled_n += 1
                    title = clamp_title(final["title"])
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
        logger.info(
            "제목 %s/%s — 붙음 %d · 전송실패 %d · 근거ID 검증실패 %d (요청 %d)",
            country, occurred_on, titled_n, transport_n, invalid_n, len(requests),
        )
        _emit_partition(country, occurred_on, titled_n, transport_n, invalid_n, len(requests))
        _record_day_status(country, occurred_on, source, logger)
    logger.info("report-generate done: %d requested", total_requested)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", required=True)
    ap.add_argument("--country", help="생략하면 5개국 전부 (quickstart 기본)")
    ap.add_argument("--mock", action="store_true", help="로컬 검증용 결정적 목 LLM")
    ap.add_argument(
        "--source",
        choices=["daily", "backfill"],
        default="daily",
        help="완료 기록에 적을 출처 (T011). 새벽 체인은 생략한다",
    )
    args = ap.parse_args()
    run(args.date, args.mock, [args.country] if args.country else None, args.source)
