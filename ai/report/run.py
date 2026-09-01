"""report-generate — 토픽 제목·요약 (T035, FR-015~020, contracts/llm-batch.md).

**LLM을 부르는 유일한 자리다**(헌법 IV). 판단은 이미 끝났고 여기는 표현만 맡는다 —
업종·방향은 batch/mapping.py가 규칙으로 정했다.

환각 통제는 근거 기사 ID 검증 하나로 끝난다: 출력의 evidence_article_ids가 입력 기사
목록의 부분집합이 아니면 결과를 버린다. 재시도 1회 → 폴백(제목 없이 저장, 화면이
대표 키워드로 파생). LLM이 하나도 안 돌아도 서비스는 동작한다.

`anthropic` 임포트는 이 패키지 안에서만, 그것도 실호출 시점에 지연 임포트한다 —
ai/report/requirements.txt에만 SDK가 있어 다른 이미지에서는 임포트 자체가 불가능하다.
"""

import hashlib
from collections.abc import Callable

TITLE_MAX = 40  # 001 schema.sql: CHECK (char_length(title) <= 40)
FALLBACK_SEP = " · "


# --- custom_id — 순서가 아니라 식별자로 매칭한다 (FR-017) ---


def build_custom_id(country_code: str, occurred_on: str, cluster: str) -> str:
    """`report:{CC}:{YYYY-MM-DD}:{cluster_id}` — 군집 단위(업종 아님, research R6).

    제목·요약은 군집당 1회 생성이고 다중 업종 토픽은 그 생성물을 공유한다. 업종을 키에
    넣으면 같은 군집을 업종 수만큼 중복 생성하게 된다.
    """
    return f"report:{country_code}:{occurred_on}:{cluster}"


def parse_custom_id(custom_id: str) -> tuple[str, str, str]:
    _, country_code, occurred_on, cluster = custom_id.split(":", 3)
    return country_code, occurred_on, cluster


# --- 근거 ID 검증 · 폴백 (FR-017·018) ---


def validate_evidence(evidence: list[str], input_keys: list[str]) -> bool:
    """입력 기사 목록의 **비어 있지 않은** 부분집합인가.

    빈 목록도 실패다 — 근거 0건 토픽이 화면에 나가면 SC-003 위반이다.
    """
    if not evidence:
        return False
    return set(evidence) <= set(input_keys)


def handle_result(
    result: dict | None,
    input_keys: list[str],
    retry: Callable[[], dict | None],
) -> dict | None:
    """검증 통과분을 반환, 재시도 1회까지. 최종 실패면 None(= 폴백).

    None을 받은 쪽은 title을 NULL로 두고 저장한다 — 화면이 대표 키워드 나열로 파생하고,
    다음 주기 재시도가 성공하면 그때 1회만 정식 제목으로 교체한다(should_replace).
    """
    if result is not None and validate_evidence(result.get("evidence_article_ids", []), input_keys):
        return result
    retried = retry()
    if retried is not None and validate_evidence(
        retried.get("evidence_article_ids", []), input_keys
    ):
        return retried
    return None


def fallback_title(rep_keywords: list[str]) -> str:
    """`반도체 · 수출규제 · 상무부` — LLM 없이도 화면에 뜨는 제목."""
    return FALLBACK_SEP.join(rep_keywords)[:TITLE_MAX]


def should_replace(existing_title: str | None) -> bool:
    """폴백(title NULL) 상태일 때만 교체한다 — 그 뒤 재생성 없음(FR-018·SC-012)."""
    return existing_title is None


# --- 목 LLM 모드 — 인프라·API 키 없이 quickstart·백필을 검증한다 ---


def mock_generate(request: dict) -> dict:
    """결정적 가짜 생성물. 같은 요청이면 항상 같은 값이라 멱등 검증에 쓸 수 있다.

    실호출과 같은 스키마를 지켜야 검증 코드가 한 벌로 돈다.
    """
    keys = list(request["article_keys"])
    rep = list(request.get("rep_keywords") or [])
    seed = hashlib.sha256(request["custom_id"].encode("utf-8")).hexdigest()[:6]
    title = (FALLBACK_SEP.join(rep) or "토픽")[: TITLE_MAX - 7] + f" [{seed}]"
    return {
        "title": title[:TITLE_MAX],
        "summary": f"{title} 관련 기사 {len(keys)}건. 목 생성물이다.",
        "evidence_article_ids": keys[: min(3, len(keys))],
    }
