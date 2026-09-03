"""수집 단계 관련성 게이트 (T048 결정 A, FR-030).

**왜 있는가.** 2026-09-01 GDELT 하루치 실측에서 라벨 없음이 93.8%였다. 원인은 매핑
실패가 아니라 입력 대부분이 우리 6업종과 무관한 뉴스였다는 것이다 — 경제 테마 필터를
통과한 기사 중 제목에 업종 단서가 있는 것은 3.2%뿐이었다(`t048-coverage-measurement.md`).
라벨을 못 붙일 기사에 임베딩·군집을 돌리는 것은 비용만 15배로 내는 일이고, 그렇다고
3순위 폴백으로 억지 라벨을 붙이면 헌법의 **오매핑 0**이 깨진다. 그래서 아예 받지 않는다.

**무엇을 통과시키나.** 둘 중 하나라도 걸리면 통과다.
  - `direct` — 원문·개체명이 사전(별칭·해외기업)을 통해 업종으로 풀린다
  - `macro`  — 원문에 매크로 키워드가 있다(간접 경로의 게이트가 열릴 수 있다)

**거친 그물이다.** 매체 단위 개체명 오염 제외(FR-006)는 파티션 전체를 봐야 하는
ai-batch의 일이라 여기서 못 쓴다. 따라서 오염 매체의 기사가 통과할 수 있는데, 그건
ai-batch에서 제외되어 결국 라벨 없는 토픽이 된다 — 낭비지 오매핑은 아니다. 판정의
정본은 언제나 ai-batch다(`batch/mapping.py`).

**왜 `batch/`에 있나.** 수집기가 쓰는 코드지만 판정 규칙은 매핑의 것이다. `common/`에
두면 `common`이 `batch`를 의존하게 되고, 수집기 쪽에 복사하면 규칙이 두 벌이 된다.
수집기가 `batch.relevance`를 임포트하는 것이 "수집기가 배치의 매핑 규칙을 미리
적용한다"는 실제 관계를 그대로 읽히게 한다.
"""

from batch.mapping import macro_gate_open, map_direct
from common.dictionaries import Dictionaries

PASS_DIRECT = "direct"
PASS_MACRO = "macro"
REJECT = "none"


def article_text(record: dict) -> str:
    return f"{record.get('title') or ''} {record.get('summary') or ''}".lower()


def relevance(record: dict, dicts: Dictionaries) -> str:
    """`direct` · `macro` · `none`. 지표 라벨로 그대로 쓴다(수집 거절률 분해).

    `record`는 수집기가 내는 `ingest.news` 레코드다 — title·summary·source·entities.
    """
    # 직접 경로 판정은 ai-batch와 **같은 함수**를 쓴다. 기사 1건이므로 언급 비율은
    # 0 또는 1이고 DIRECT_MIN_RATIO(0.3)는 사실상 "하나라도 있으면"이 된다.
    if map_direct([record], dicts, {})[0]:
        return PASS_DIRECT

    text = article_text(record)
    if any(macro_gate_open(text, terms) for terms in dicts.macro_keywords.values()):
        return PASS_MACRO
    return REJECT


def is_relevant(record: dict, dicts: Dictionaries) -> bool:
    return relevance(record, dicts) != REJECT
