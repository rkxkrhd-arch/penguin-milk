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

from dataclasses import dataclass

from batch.mapping import is_sports, macro_gate_open, map_direct
from common.dictionaries import Dictionaries

PASS_DIRECT = "direct"
PASS_MACRO = "macro"
REJECT = "none"
REJECT_NO_COUNTRY = "nocountry"

COUNTRIES = ("kr", "us", "cn", "jp", "de")
_MARKET_TO_COUNTRY = {"KR": "kr", "US": "us"}


@dataclass(frozen=True)
class Verdict:
    """게이트 판정 + 국가 배정. 둘을 한 번에 내는 이유는 **같은 `map_direct` 호출**에서
    나오기 때문이다 — 따로 부르면 기사마다 289개 매처를 두 번 돌린다."""

    reason: str              # direct · macro · none · nocountry
    country: str | None      # kr·us·cn·jp·de
    market: str | None       # KR·US — 매핑된 종목의 시장(있을 때만)

    @property
    def accepted(self) -> bool:
        return self.reason in (PASS_DIRECT, PASS_MACRO)


def article_text(record: dict) -> str:
    return f"{record.get('title') or ''} {record.get('summary') or ''}".lower()


def decide_country(record: dict, market: str | None) -> str | None:
    """국가 판정 (T064, 007 오너 2026-09-03). 앞의 것이 있으면 그것으로 끝난다.

    ① **매핑된 종목의 시장** — 투자 제품이라 "그 나라 시장에 영향이 있는 뉴스"가
       사용자가 기대하는 것이고, 게이트를 통과한 기사에는 이미 종목이 붙어 있어
       새 데이터가 필요 없다. 다만 48종목이 KR·US뿐이라 여기서 나오는 답도 둘뿐이다.
    ② **기사가 다루는 지역** — GKG V1Locations 첫 위치(`news_gdelt.parse_region`).
    ③ **매체의 국적** — 원문 언어 → 도메인 TLD(`news_gdelt.parse_source_country`).

    시장이 여럿이면(한 기사가 삼성과 엔비디아를 같이 말하는 경우) ①을 건너뛰고 ②로
    내려간다 — 둘 중 하나를 고를 근거가 없고, 양쪽 파티션에 넣으면 같은 토픽이 지구본에
    두 번 뜬다.
    """
    if market is not None:
        return _MARKET_TO_COUNTRY.get(market)
    for candidate in (record.get("region"), record.get("source_country")):
        if candidate in COUNTRIES:
            return candidate
    return None


def classify(record: dict, dicts: Dictionaries) -> Verdict:
    """게이트 통과 여부와 국가를 한 번에. `record`는 수집기가 내는 `ingest.news` 레코드다."""
    # 스포츠 기사는 **두 경로가 갈리기 전에** 돌려보낸다 (S15P21E103-182).
    #
    # `map_direct`가 스포츠 기사에 종목을 안 붙이는 것만으로는 부족하다. 그러면 아래
    # `elif`가 매크로 키워드를 다시 보고, `KBO 외국인 선수, 100만 달러 계약` 같은 제목이
    # `달러` 때문에 통과한다. 직접 경로만 막고 매크로 경로를 열어 두면 같은 기사가
    # 다른 문으로 들어온다(코드리뷰 2026-09-09).
    if is_sports(article_text(record), dicts):
        return Verdict(REJECT, None, None)

    # 직접 경로 판정은 ai-batch와 **같은 함수**를 쓴다. 기사 1건이므로 언급 비율은
    # 0 또는 1이고 DIRECT_MIN_RATIO(0.3)는 사실상 "하나라도 있으면"이 된다.
    labels, companies = map_direct([record], dicts, {})
    markets = {market for market, _code in companies}
    market = markets.pop() if len(markets) == 1 else None

    if labels:
        reason = PASS_DIRECT
    elif any(macro_gate_open(article_text(record), t) for t in dicts.macro_keywords.values()):
        reason = PASS_MACRO
    else:
        return Verdict(REJECT, None, None)

    country = decide_country(record, market)
    if country is None:
        # 관련은 있는데 어느 나라 파티션에도 놓을 수 없다 — 지구본이 국가 단위라
        # 보여줄 자리가 없다. 거절 사유를 따로 세어 규칙의 사각지대를 관찰한다.
        return Verdict(REJECT_NO_COUNTRY, None, market)
    return Verdict(reason, country, market)


def relevance(record: dict, dicts: Dictionaries) -> str:
    """게이트 사유만. 지표 라벨로 그대로 쓴다(수집 거절률 분해)."""
    return classify(record, dicts).reason


def is_relevant(record: dict, dicts: Dictionaries) -> bool:
    return classify(record, dicts).accepted
