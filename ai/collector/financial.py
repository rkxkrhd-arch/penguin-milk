"""재무 공시 수집 · 지표 7종 정규화 (T042~T044, FR-002 · FR-021, research R9).

- 수집(EDGAR·DART): 태그 사전의 후보 태그 팩트를 `financial_fact`에 **insert-only**로 보존.
  `metric` 컬럼 = 정규화 전 원천 태그명(001 schema.sql 주석 그대로) — 이전 공시를 남겨
  2차 as-of에 대비한다.
- 정규화: `(metric, source)` 안에서 priority 오름차순 **첫 매칭** 태그의 팩트만 쓴다.
  **결손 지표는 None — 어떤 경로로도 0을 채우지 않는다** (SC-010).
- 회계기간(fiscal_period)과 공시일(disclosed_on)을 혼동하지 않는다:
  as-of 필터는 공시일, 기간의 최신·전년 동기 비교는 회계기간 기준 (007 엣지).
- `jobs/financial_normalize.py`는 이 모듈 순수 함수의 얇은 래퍼다(Spark 세션 불필요).

사용: python -m collector.financial [--source edgar|dart|both] [--dry-run]
       python -m collector.financial --source edgar --codes NVDA,AMD --dry-run   # 실호출 점검
       python -m collector.financial --source edgar --since 2018-01-01           # 과거 프리셋용

수집을 부르는 주체는 이 모듈의 `main()`이다. 진입점이 없던 동안(T079 전) `collect_edgar`·
`collect_dart`는 옳게 동작하는데도 아무도 부르지 않아 `financial_fact`에 목 데이터만
남았고 `financial_snapshot` 48행이 전부 NULL이었다 — 정규화 잡은 매일 빈 값을 갱신했다.

EDGAR·DART 양쪽 다 실호출 검증을 마쳤다(2026-09-03 EDGAR · 2026-09-03·09-09 DART).
"""

import argparse
import csv
import io
import json
import logging
import os
import time
import urllib.request
import zipfile
from datetime import date, timedelta
from pathlib import Path
from xml.etree import ElementTree

from common import config, pg
from common.dictionaries import DictionaryError

log = logging.getLogger("financial")

# 지표 7종의 원천 팩트 (contracts/dictionaries.md "metric ∈ 지표 7종 원천 팩트")
FACT_METRICS = {
    "revenue",            # 매출 YoY · 영업이익률 분모
    "operating_income",   # 영업이익 YoY · 영업이익률 분자
    "net_income",         # PER 분모
    "total_liabilities",  # 부채비율 분자
    "total_equity",       # 부채비율 분모 · PBR 분모
    "ocf",                # 영업현금흐름 부호
    "shares_outstanding", # PER·PBR 시가총액(현재가 × 주식수)
}
SOURCES = {"edgar", "dart"}
MARKETS = {"KR", "US"}  # 001 schema.sql `company.market` CHECK와 같다
SNAPSHOT_COLUMNS = ("per", "pbr", "revenue_yoy", "op_yoy", "op_margin", "debt_ratio", "ocf_sign")


# ─────────────────────────── 태그 사전 (T042) ───────────────────────────


def load_financial_tags(path: str | Path) -> dict[tuple[str, str], list[str]]:
    """financial_tags.csv → {(metric, source): [tag, ...]} — priority 오름차순.

    형식 위반은 DictionaryError (contracts/dictionaries.md — 사전 6종과 같은 규약).
    """
    path = Path(path)
    rows: dict[tuple[str, str], list[tuple[int, str]]] = {}
    with path.open(encoding="utf-8") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != ["metric", "source", "priority", "tag"]:
            raise DictionaryError(
                f"{path.name}: 헤더가 ['metric','source','priority','tag']가 아니다 "
                f"— {reader.fieldnames}"
            )
        for row in reader:
            if any(v is None or v.strip() == "" for v in row.values()):
                raise DictionaryError(f"{path.name}: 빈 칸 — {row}")
            metric, source, tag = row["metric"].strip(), row["source"].strip(), row["tag"].strip()
            if metric not in FACT_METRICS:
                raise DictionaryError(f"{path.name}: 미지의 metric '{metric}' ({FACT_METRICS})")
            if source not in SOURCES:
                raise DictionaryError(f"{path.name}: 미지의 source '{source}' ({SOURCES})")
            try:
                priority = int(row["priority"])
            except ValueError as e:
                raise DictionaryError(f"{path.name}: priority가 정수가 아니다 — {row}") from e
            bucket = rows.setdefault((metric, source), [])
            if any(p == priority for p, _ in bucket):
                raise DictionaryError(
                    f"{path.name}: ({metric},{source}) priority {priority} 중복 — 첫 매칭이 모호"
                )
            if any(t == tag for _, t in bucket):
                raise DictionaryError(f"{path.name}: ({metric},{source}) tag '{tag}' 중복")
            bucket.append((priority, tag))
    return {key: [tag for _, tag in sorted(bucket)] for key, bucket in rows.items()}


def load_stock_splits(path: str | Path) -> dict[tuple[str, str], list[tuple[date, float]]]:
    """stock_splits.csv → {(market, code): [(ex_date, ratio), ...]} — 날짜 오름차순.

    형식 위반은 DictionaryError (contracts/dictionaries.md — 사전들과 같은 규약).

    `ratio`는 분할 배수다. 4:1 분할이면 `4`이고, 주식수가 그 배로 늘어난다. 병합(역분할)은
    1보다 작은 소수로 적는다. `1`은 아무것도 하지 않는 행이라 적는 실수로 보고 거절한다.

    **날짜는 권리락일(ex-date)이다.** 공시일이 아니다 — `adjusted_shares`가 "이 공시 뒤에
    분할이 있었는가"를 판정하는 기준이라 며칠이 밀리면 한 분기치 공시가 잘못 환산된다.
    """
    path = Path(path)
    out: dict[tuple[str, str], list[tuple[date, float]]] = {}
    with path.open(encoding="utf-8") as f:
        reader = csv.DictReader(f, strict=True)
        if reader.fieldnames != ["market", "code", "ex_date", "ratio", "note"]:
            raise DictionaryError(
                f"{path.name}: 헤더가 ['market','code','ex_date','ratio','note']가 아니다 "
                f"— {reader.fieldnames}"
            )
        for row in reader:
            if any(v is None or v.strip() == "" for v in row.values()):
                raise DictionaryError(f"{path.name}: 빈 칸 — {row}")
            market, code = row["market"].strip(), row["code"].strip()
            if market not in MARKETS:
                raise DictionaryError(f"{path.name}: 미지의 market '{market}' ({MARKETS})")
            try:
                ex_date = date.fromisoformat(row["ex_date"].strip())
            except ValueError as e:
                raise DictionaryError(f"{path.name}: ex_date가 YYYY-MM-DD가 아니다 — {row}") from e
            try:
                ratio = float(row["ratio"])
            except ValueError as e:
                raise DictionaryError(f"{path.name}: ratio가 수가 아니다 — {row}") from e
            if ratio <= 0 or ratio == 1:
                raise DictionaryError(f"{path.name}: ratio는 양수이고 1이 아니어야 한다 — {row}")
            bucket = out.setdefault((market, code), [])
            if any(d == ex_date for d, _ in bucket):
                raise DictionaryError(f"{path.name}: ({market},{code}) {ex_date} 중복")
            bucket.append((ex_date, ratio))
    return {key: sorted(bucket) for key, bucket in out.items()}


def load_edgar_cik_extra(path: str | Path) -> dict[str, list[int]]:
    """edgar_cik_extra.csv → {ticker: [cik, ...]}. EDGAR는 미국뿐이라 market 칸이 없다.

    형식 위반은 DictionaryError (contracts/dictionaries.md — 사전들과 같은 규약).

    **여기 적은 CIK는 `company_tickers.json`이 주는 것을 대체하지 않고 더한다.** 회사가
    법인을 새로 등록하면 SEC의 티커 표가 새 CIK를 가리키고 과거는 옛 CIK에 남는데, 새 쪽에만
    있는 최근 분기도 함께 필요하기 때문이다. 같은 팩트가 양쪽에서 와도 `financial_fact`의
    유니크 제약이 걸러 낸다.

    XOM이 그 경우다 — 티커 표가 2115436(2025-06 등록, us-gaap 94태그)을 주는데 과거는
    34088(438태그, Revenues 2009년부터)에 있다(S15P21E103-279).
    """
    path = Path(path)
    out: dict[str, list[int]] = {}
    with path.open(encoding="utf-8") as f:
        reader = csv.DictReader(f, strict=True)
        if reader.fieldnames != ["code", "cik", "note"]:
            raise DictionaryError(
                f"{path.name}: 헤더가 ['code','cik','note']가 아니다 — {reader.fieldnames}"
            )
        for row in reader:
            if any(v is None or v.strip() == "" for v in row.values()):
                raise DictionaryError(f"{path.name}: 빈 칸 — {row}")
            code = row["code"].strip()
            try:
                cik = int(row["cik"])
            except ValueError as e:
                raise DictionaryError(f"{path.name}: cik이 정수가 아니다 — {row}") from e
            if cik <= 0:
                raise DictionaryError(f"{path.name}: cik은 양수여야 한다 — {row}")
            bucket = out.setdefault(code, [])
            if cik in bucket:
                raise DictionaryError(f"{path.name}: {code} CIK {cik} 중복")
            bucket.append(cik)
    return out


def adjusted_shares(fact: dict, splits: list[tuple[date, float]] | None) -> float:
    """공시된 주식수를 **가격과 같은 기준**으로 환산한다 — 공시 뒤에 있었던 분할 배수를 곱한다.

    `daily_price`는 분할이 **소급 반영된** 값이고 EDGAR 주식수는 공시 당시 그대로다. 둘을 그냥
    곱하면 뒤에 분할한 종목의 시가총액이 그 배수만큼 작아지고, PER·PBR이 함께 틀린다.
    2020-02-21 NVDA가 그랬다: 종가 7.3024(실제 그날 약 292달러) × 612,000,000주 = 45억 달러로
    나오는데 실제 시가총액은 1,790억이었다. **40배 작다**(S15P21E103-278).

    가격 쪽을 되돌리지 않는 이유는 원천이 조정가만 주기 때문이다. 그래서 주식수를 올린다.

    <b>자르는 기준은 공시일이지 as-of가 아니다.</b> 공시와 커서 사이에 분할이 끼면 그 분할은
    이미 가격에 반영돼 있는데 주식수에는 없다 — as-of로 자르면 그 한 분기를 놓친다.

    분할이 없는 종목은 `splits`가 비어 있어 값이 그대로다. 사전에 없는 종목도 마찬가지다.
    """
    value = float(fact["value"])
    for ex_date, ratio in splits or []:
        if ex_date > fact["disclosed_on"]:
            value *= ratio
    return value


def resolve_facts(
    raw_facts: list[dict], tags: dict[tuple[str, str], list[str]], source: str
) -> dict[str, list[dict]]:
    """원천 태그 팩트 → 지표 원천명으로 해석. (metric,source) 안에서 태그 하나의 행만.

    priority 순서로 **분기 행이 있는 첫 태그**, 없으면 행이 있는 첫 태그 (T069 — JPM은
    `Revenues`가 10-K에만 있어 단순 첫 매칭이면 분기 신선도를 잃는다). 태그를 섞지 않는다(R9).
    raw_facts: [{"metric": 태그명, "fiscal_period", "value", "disclosed_on"}].
    반환: {지표 원천명: 그 태그의 팩트 rows}. 전 태그 실패 지표는 키 없음(→ 스냅샷 None).
    """
    by_tag: dict[str, list[dict]] = {}
    for f in raw_facts:
        by_tag.setdefault(f["metric"], []).append(f)
    out: dict[str, list[dict]] = {}
    for metric in FACT_METRICS:
        present = [t for t in tags.get((metric, source), []) if by_tag.get(t)]
        quarterly = [
            t for t in present if any(not f["fiscal_period"].endswith("FY") for f in by_tag[t])
        ]
        if present:
            out[metric] = by_tag[(quarterly or present)[0]]
    return out


# ─────────────────────────── 정규화 순수 함수 (T044) ───────────────────────────


def _period_key(period: str) -> tuple[int, int]:
    """회계기간 정렬 키. '2026Q2' → (2026, 2), '2025FY' → (2025, 5) — FY는 그 해 마지막."""
    year = int(period[:4])
    return (year, 5) if period.endswith("FY") else (year, int(period[5:]))


def year_ago_period(period: str) -> str:
    """'2026Q2' → '2025Q2', '2025FY' → '2024FY' — 전년 동기 라벨."""
    return f"{int(period[:4]) - 1}{period[4:]}"


def _latest(facts: list[dict], as_of: date | None) -> dict | None:
    """최신 팩트: 공시일 as-of 필터 후 회계기간이 가장 늦은 것(동기간이면 최신 공시)."""
    cands = [f for f in facts if as_of is None or f["disclosed_on"] <= as_of]
    return max(
        cands, key=lambda f: (_period_key(f["fiscal_period"]), f["disclosed_on"]), default=None
    )


def _at_period(facts: list[dict], period: str, as_of: date | None) -> dict | None:
    """특정 회계기간의 팩트 — 재공시(같은 기간 복수 공시)는 최신 공시일이 이긴다."""
    cands = [
        f
        for f in facts
        if f["fiscal_period"] == period and (as_of is None or f["disclosed_on"] <= as_of)
    ]
    return max(cands, key=lambda f: f["disclosed_on"], default=None)


def _yoy(facts: list[dict], as_of: date | None) -> float | None:
    cur = _latest(facts, as_of)
    if cur is None:
        return None
    prev = _at_period(facts, year_ago_period(cur["fiscal_period"]), as_of)
    if prev is None or float(prev["value"]) == 0:
        return None
    return (float(cur["value"]) - float(prev["value"])) / abs(float(prev["value"]))


def compute_snapshot(
    resolved: dict[str, list[dict]],
    price: float | None = None,
    as_of: date | None = None,
    splits: list[tuple[date, float]] | None = None,
) -> dict[str, float | int | None]:
    """지표 7종 계산. 결손은 None — 0 대체 절대 금지 (SC-010, FR-021).

    resolved: resolve_facts 결과(또는 facts_from_mock). price: 현재가(같은 통화) —
    없으면 PER·PBR만 None. as_of: 공시일 상한(2차 as-of 대비, 기본 = 전체).
    splits: 그 종목의 [(권리락일, 분할 배수)] — `adjusted_shares`가 주식수를 가격과 같은
    기준으로 올린다. 주지 않으면 공시된 주식수를 그대로 쓴다.
    """
    snap: dict[str, float | int | None] = dict.fromkeys(SNAPSHOT_COLUMNS)

    rev_facts = resolved.get("revenue", [])
    snap["revenue_yoy"] = _yoy(rev_facts, as_of)
    op_facts = resolved.get("operating_income", [])
    snap["op_yoy"] = _yoy(op_facts, as_of)

    op = _latest(op_facts, as_of)
    if op is not None:
        rev_same = _at_period(rev_facts, op["fiscal_period"], as_of)  # 같은 기간끼리만
        if rev_same is not None and float(rev_same["value"]) != 0:
            snap["op_margin"] = float(op["value"]) / float(rev_same["value"])

    liab = _latest(resolved.get("total_liabilities", []), as_of)
    equity = _latest(resolved.get("total_equity", []), as_of)
    if liab is not None and equity is not None and float(equity["value"]) != 0:
        snap["debt_ratio"] = float(liab["value"]) / float(equity["value"])

    ocf = _latest(resolved.get("ocf", []), as_of)
    if ocf is not None and float(ocf["value"]) != 0:  # 0은 부호가 없다 — None 유지
        snap["ocf_sign"] = 1 if float(ocf["value"]) > 0 else -1

    shares = _latest(resolved.get("shares_outstanding", []), as_of)
    # 공시 뒤의 분할을 주식수에 반영한다 — 가격은 이미 반영돼 있다(S15P21E103-278)
    share_count = adjusted_shares(shares, splits) if shares is not None else 0.0
    if price is not None and float(price) > 0 and share_count > 0:
        market_cap = float(price) * share_count
        # PER 분모 = 최신 연간(FY) 순이익 — 분기 순이익으로 나누면 4배 왜곡
        ni_fy = _latest(
            [f for f in resolved.get("net_income", []) if f["fiscal_period"].endswith("FY")], as_of
        )
        if ni_fy is not None and float(ni_fy["value"]) != 0:
            snap["per"] = market_cap / float(ni_fy["value"])
        if equity is not None and float(equity["value"]) != 0:
            snap["pbr"] = market_cap / float(equity["value"])

    return snap


def facts_from_mock(row: dict) -> dict[str, list[dict]]:
    """seed/pipeline financials.jsonl 한 줄 → resolved 팩트. facts의 null = 결손(행 없음)."""
    disclosed = date.fromisoformat(row["disclosed_on"])
    out: dict[str, list[dict]] = {}
    for metric, value in row["facts"].items():
        if metric not in FACT_METRICS or value is None:  # 미지 지표·결손 — 0 대체 금지
            continue
        out.setdefault(metric, []).append(
            {
                "metric": metric,
                "fiscal_period": row["fiscal_period"],
                "value": value,
                "disclosed_on": disclosed,
            }
        )
    return out


# ─────────────────────────── EDGAR 수집 (T043) ───────────────────────────

SEC_TICKER_URL = "https://www.sec.gov/files/company_tickers.json"
SEC_FACTS_URL = "https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json"


def _get_json(url: str, ua: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": ua})  # SEC: UA 필수
    with urllib.request.urlopen(req, timeout=60) as r:  # noqa: S310 — https 고정 URL
        return json.loads(r.read())


def edgar_cik_map(ua: str) -> dict[str, int]:
    # UA가 비면 SEC는 403 Forbidden(HTML)을 준다 — 실측 확인. EDGAR_USER_AGENT 누락을
    # 새벽 배치에서 "403"만 보고 헤매지 않도록 여기서 먼저 끊는다.
    if not (ua or "").strip():
        raise ValueError("EDGAR_USER_AGENT가 비었다 — SEC는 UA 없는 요청을 403으로 막는다")
    return {v["ticker"]: int(v["cik_str"]) for v in _get_json(SEC_TICKER_URL, ua).values()}


_QUARTER_ENDS = ((3, 31), (6, 30), (9, 30), (12, 31))


def _calendar_quarter(end: date) -> tuple[int, int]:
    """기간 말일 → 가장 가까운 달력 분기말의 (연도, 분기).

    `(month-1)//3+1`로 자르면 52/53주 회계력을 쓰는 기업이 깨진다. 실측 근거:

    - 애플은 회계 3분기가 7/1에, 4분기(=FY)가 9/30에 끝난다. 둘 다 달력 Q3로 뭉쳐
      `us-gaap:StockholdersEquity` 2023Q3 (filed 2024-08-02)에 60,274M과 62,146M
      두 값이 같은 키로 충돌했고 먼저 순회된 쪽만 남았다 — 어느 쪽이 남는지도 불확정.
    - 엔비디아는 회계연도가 1월에 끝난다. `end.year`로 FY를 붙이면 2026-01-25 마감분이
      `2026FY`(_period_key (2026,5))가 돼, 8월에 공시된 `2026Q3`(2026,3)보다 최신으로
      뽑혔다 — 2월 공시가 8월 공시를 이기는 역전.

    가장 가까운 분기말로 반올림하면 7/1→Q2·9/30→Q3, 1/25→직전해 Q4로 갈려 둘 다 사라진다.
    SEC가 일부 팩트에 붙여 주는 `frame`과도 일치한다 — 애플 7/1은 `CY2023Q2I`,
    엔비디아 2026-01-25 마감 연간은 `CY2025`, 2026-07-26 마감 분기는 `CY2026Q2`.
    (`frame`은 일부 행에만 붙어 있어 근거로만 쓰고 라벨 원천으로는 쓰지 않는다.)

    주식수 `dei:EntityCommonStockSharesOutstanding`만은 기간말이 아니라 **표지 작성일**이
    end라서 라벨이 옆 분기로 밀릴 수 있다(엔비디아 8/19·11/11 → 둘 다 Q3). 공시일이
    달라 행이 사라지지는 않고, 이 지표는 `_latest`로만 쓰여 시총 계산에 영향이 없다.
    """
    cands = [
        (date(y, m, d), y, q)
        for y in (end.year - 1, end.year, end.year + 1)
        for q, (m, d) in enumerate(_QUARTER_ENDS, 1)
    ]
    _, year, quarter = min(cands, key=lambda c: abs((c[0] - end).days))
    return year, quarter


def extract_edgar_facts(
    companyfacts: dict, candidate_tags: set[str], min_end: date | None = None
) -> list[dict]:
    """companyfacts JSON → 팩트 rows (metric = 'us-gaap:...' 태그명 그대로).

    - 기간 팩트(start 있음): 분기(80~100일)·연간(350~380일)만 채택 — 반기·9개월 YTD는
      전년 동기 비교 단위가 아니라 버린다. 실측 duration 분포는 90/97(13·14주 분기),
      363/364/365/370(52·53주 연간), 181/272(YTD, 버림)이라 이 창으로 충분하다.
    - 시점 팩트(재무상태·주식수): end 날짜에서 `_calendar_quarter`로 라벨.
    - disclosed_on = filed(공시일). fiscal_period 라벨은 end 기준 — filing의 fy/fp는
      "그 서류의" 연도라 데이터 기간과 어긋난다(EDGAR 함정).
    - 같은 (태그, 기간, 공시일)이 여러 번 나오면 같은 팩트의 중복이라 첫 행만 남긴다.
      **수정 공시는 filed가 달라 별도 행으로 보존**되고, 어느 값을 쓸지는 정규화
      쪽(`_at_period`)이 최신 공시일로 고른다 — 여기서 미리 버리지 않는다.
    """
    out: dict[tuple, dict] = {}
    facts = companyfacts.get("facts", {})
    for tag in candidate_tags:
        ns, _, name = tag.partition(":")
        node = facts.get(ns, {}).get(name)
        if not node:
            continue
        units = node.get("units", {})
        entries = units.get("USD") or units.get("shares") or next(iter(units.values()), [])
        for e in entries:
            if e.get("val") is None or not e.get("end") or not e.get("filed"):
                continue
            end = date.fromisoformat(e["end"])
            if min_end is not None and end < min_end:
                continue
            year, q = _calendar_quarter(end)
            if e.get("start"):
                dur = (end - date.fromisoformat(e["start"])).days
                if 80 <= dur <= 100:
                    period = f"{year}Q{q}"
                elif 350 <= dur <= 380:
                    period = f"{year}FY"
                else:
                    continue
            else:
                period = f"{year}Q{q}"
            key = (tag, period, e["filed"])
            out.setdefault(
                key,
                {
                    "metric": tag,
                    "fiscal_period": period,
                    "value": e["val"],
                    "disclosed_on": date.fromisoformat(e["filed"]),
                },
            )
    return list(out.values())


def _report_failures(source: str, tried: list[str], failed: list[str]) -> None:
    """종목별 실패를 한 줄로 남기되, **전부 실패면 예외로 세운다** (S15P21E103-221).

    한 종목의 HTTP 오류가 루프 전체를 끊던 것을 고치면서 반대쪽 함정이 생긴다 —
    원천이 통째로 죽은 날에도 "0행 적재"로 조용히 성공하는 것이다. 이 프로젝트에서
    조용한 0은 반복해서 사고를 냈다(`fetch_ecos_series`가 같은 이유로 예외를 세운다).

    부분 실패는 넘어간다. 24종목 중 하나가 500을 주는 것과 원천이 죽은 것은 다르다.
    """
    if not tried:
        return
    if len(failed) == len(tried):
        raise RuntimeError(
            f"{source} {len(tried)}종목 전부 실패 — 원천 장애나 인증 문제를 의심하라"
        )
    if failed:
        log.warning(
            "%s %d/%d 종목 실패 — %s (나머지는 적재했다)",
            source, len(failed), len(tried), ", ".join(failed),
        )


def collect_edgar(
    cur,
    companies: list[tuple[int, str]],
    tags: dict[tuple[str, str], list[str]],
    ua: str,
    sleep_s: float = 0.15,
    since: date | None = None,
    extra_ciks: dict[str, list[int]] | None = None,
) -> int:
    """미국 종목 수집: companies = [(company_id, ticker)]. 반환 = insert 시도 행 수.

    SEC 정책: User-Agent 필수, 10 req/s 이하 — 호출 간 sleep으로 준수.
    sleep_s=0.15는 상한 6.7 req/s. 실측 companyfacts 응답이 1.2~1.8초(4~8MB)라
    실효 1 req/s 미만이라 여유가 크다 — 더 조일 이유가 없다.

    `since`는 담을 회계기간의 하한(`end >= since`)이고 기본은 최근 3년이다.
    **기본값을 과거로 넓히지 않는다** — 새벽 체인이 주 1회 이 경로를 그대로 부르는데, 매번
    전체 이력을 접어 봐야 이미 들어온 행이 `ON CONFLICT DO NOTHING`으로 버려질 뿐이다.
    과거는 프리셋을 확정할 때 사람이 `--since`로 한 번 여는 것으로 충분하다(009 FR-038).

    넓혀도 **HTTP 호출 수는 같다.** companyfacts 응답은 언제나 회사 전체 이력이라, 지금도
    받아 놓고 3년치만 남기고 버리는 중이다. 늘어나는 것은 파싱과 insert 시도뿐이다.

    `extra_ciks`는 티커 표가 주는 CIK에 **더해서** 받을 CIK다(`load_edgar_cik_extra`). 법인을
    새로 등록한 회사는 과거가 옛 CIK에 남는다. 양쪽을 합쳐 한 종목으로 넣고, 겹치는 팩트는
    `financial_fact`의 유니크 제약이 걸러 낸다.
    """
    candidate_tags = {t for (_, s), lst in tags.items() if s == "edgar" for t in lst}
    cik = edgar_cik_map(ua)
    min_end = since if since is not None else date.today() - timedelta(days=3 * 365)
    log.info("EDGAR 수집 — 회계기간 %s 이후, 종목 %d", min_end, len(companies))
    n = 0
    tried: list[str] = []
    failed: list[str] = []
    for company_id, ticker in companies:
        # 티커 표의 CIK + 사전이 더해 준 옛 CIK. 순서는 표가 먼저다(대개 그쪽이 최신이다).
        ciks = [cik[ticker]] if ticker in cik else []
        ciks += [c for c in (extra_ciks or {}).get(ticker, []) if c not in ciks]
        if not ciks:
            continue
        tried.append(ticker)
        rows: list[dict] = []
        broke = False
        for one in ciks:
            time.sleep(sleep_s)
            try:
                rows += extract_edgar_facts(
                    _get_json(SEC_FACTS_URL.format(cik=one), ua), candidate_tags, min_end
                )
            except (OSError, ValueError) as e:  # HTTPError·URLError·timeout·JSON 파손
                broke = True
                log.warning("EDGAR %s CIK %s 실패 — %s", ticker, one, e)
        # 한쪽만 실패하고 다른 쪽이 왔으면 적재한다 — 그 종목을 통째로 버릴 이유가 없다.
        if broke and not rows:
            failed.append(ticker)
            continue
        n += insert_facts(cur, company_id, rows)
    _report_failures("EDGAR", tried, failed)
    return n


# ─────────────────────────── DART 수집 (T043) ───────────────────────────

DART_FNLTT_URL = (
    "https://opendart.fss.or.kr/api/fnlttSinglAcntAll.json"
    "?crtfc_key={key}&corp_code={corp}&bsns_year={year}&reprt_code={reprt}&fs_div=CFS"
)
DART_SHARES_URL = (
    "https://opendart.fss.or.kr/api/stockTotqySttus.json"
    "?crtfc_key={key}&corp_code={corp}&bsns_year={year}&reprt_code={reprt}"
)
DART_REPRT_PERIOD = {"11013": "Q1", "11012": "Q2", "11014": "Q3", "11011": "FY"}


def _dart_amount(raw: str | None) -> float | None:
    raw = (raw or "").replace(",", "").strip()
    return float(raw) if raw not in ("", "-") else None


def _rcept_date(rcept_no: str) -> date | None:
    """접수번호 앞 8자리 = 접수일(YYYYMMDD) — 공시일로 쓴다."""
    if len(rcept_no) < 8 or not rcept_no[:8].isdigit():
        return None
    return date(int(rcept_no[:4]), int(rcept_no[4:6]), int(rcept_no[6:8]))


def extract_dart_facts(
    payload: dict, candidate_names: set[str], year: int, reprt_code: str
) -> list[dict]:
    """OpenDART fnlttSinglAcntAll 응답 → 팩트 rows.

    실호출 검증을 마쳤다 — 삼성전자 2025FY에서 매출액 333.6조 · 영업이익 43.6조 ·
    당기순이익 45.2조 · 부채총계 130.6조 · 자본총계 436.3조(합 = 자산총계 566.9조),
    2026Q1에서 매출액 133.9조 · 영업이익 57.2조(2026-09-03, 2026-09-09 재확인).

    **손익 `thstrm_amount`는 분기 단독치다 — 누적치가 아니다.** 반대로 적혀 있던 주의
    문구를 2026-09-09 실측으로 바로잡았다. 삼성전자 2026 반기 보고서의 매출액
    `thstrm_amount`는 171,499,470,000,000이고 `thstrm_add_amount`가
    305,372,914,000,000인데, 뒤의 값이 1분기(133,873,444,000,000)와 정확히 합쳐진다.
    2025년도 같다(79,140,503 + 74,566,317 = 153,706,820 = 반기 `thstrm_add_amount`).
    누적치가 필요할 때 보는 칸이 `thstrm_add_amount`이고 우리는 그 칸을 쓰지 않는다.

    다만 **현금흐름표는 누적으로만 나온다.** 삼성전자 2025년 영업활동현금흐름은 16.6조 →
    33.9조 → 56.5조 → 85.3조로 단조 증가한다(단독치면 앞의 셋을 더한 107조가 연간 85조를
    넘어 모순이다). `ocf`를 쓰는 지표는 부호뿐(`ocf_sign`)이라 누적 부호로 충분하다.

    같은 계정과목명이 여러 재무제표(sj_div)에 나오면 첫 행을 쓴다(값 동일 가정).
    """
    if payload.get("status") != "000":
        return []
    period = f"{year}{DART_REPRT_PERIOD[reprt_code]}"
    out: dict[str, dict] = {}
    for item in payload.get("list", []):
        name = (item.get("account_nm") or "").strip()
        value = _dart_amount(item.get("thstrm_amount"))
        disclosed = _rcept_date(item.get("rcept_no") or "")
        if name not in candidate_names or value is None or disclosed is None:
            continue
        out.setdefault(
            name,
            {"metric": name, "fiscal_period": period, "value": value, "disclosed_on": disclosed},
        )
    return list(out.values())


def collect_dart(
    cur,
    companies: list[tuple[int, str]],
    tags: dict[tuple[str, str], list[str]],
    api_key: str,
    year: int,
    reprt_code: str,
    sleep_s: float = 0.15,
) -> int:
    """국내 종목 수집: companies = [(company_id, corp_code)].

    corp_code(8자리) 해석은 호출자 몫이다 — 이 모듈의 `dart_corp_code_map`·`dart_companies`가
    `company.code`(6자리 종목코드)를 corpCode.xml로 옮기고 `main()`이 그 결과를 넘긴다.
    주식수는 stockTotqySttus의 istc_totqy(유통주식총수)를 태그 'istc_totqy'로 적재.
    """
    candidate_names = {t for (_, s), lst in tags.items() if s == "dart" for t in lst}
    n = 0
    tried: list[str] = []
    failed: list[str] = []
    for company_id, corp_code in companies:
        tried.append(corp_code)
        time.sleep(sleep_s)
        try:
            payload = _get_json(
                DART_FNLTT_URL.format(key=api_key, corp=corp_code, year=year, reprt=reprt_code), ""
            )
            rows = extract_dart_facts(payload, candidate_names, year, reprt_code)
            sh = {}
            if "istc_totqy" in candidate_names:
                time.sleep(sleep_s)
                sh = _get_json(
                    DART_SHARES_URL.format(
                        key=api_key, corp=corp_code, year=year, reprt=reprt_code
                    ), "",
                )
        except (OSError, ValueError) as e:  # HTTPError·URLError·timeout·JSON 파손
            failed.append(corp_code)
            log.warning("DART %s 실패 — %s (건너뛴다)", corp_code, e)
            continue
        if "istc_totqy" in candidate_names:
            for item in sh.get("list", []) if sh.get("status") == "000" else []:
                value = _dart_amount(item.get("istc_totqy"))
                disclosed = _rcept_date(item.get("rcept_no") or "")
                if value is not None and disclosed is not None:
                    rows.append(
                        {
                            "metric": "istc_totqy",
                            "fiscal_period": f"{year}{DART_REPRT_PERIOD[reprt_code]}",
                            "value": value,
                            "disclosed_on": disclosed,
                        }
                    )
                    break
        n += insert_facts(cur, company_id, rows)
    _report_failures("DART", tried, failed)
    return n


# ─────────────────────────── DB 쓰기 (data-model §2) ───────────────────────────

INSERT_FACT = """
INSERT INTO financial_fact (company_id, metric, fiscal_period, value, disclosed_on)
VALUES (%(company_id)s, %(metric)s, %(fiscal_period)s, %(value)s, %(disclosed_on)s)
ON CONFLICT (company_id, metric, fiscal_period, disclosed_on) DO NOTHING
"""  # insert-only — 이전 공시 보존(2차 as-of), 재실행 멱등

UPSERT_SNAPSHOT = """
INSERT INTO financial_snapshot
    (company_id, per, pbr, revenue_yoy, op_yoy, op_margin, debt_ratio, ocf_sign)
VALUES (%(company_id)s, %(per)s, %(pbr)s, %(revenue_yoy)s, %(op_yoy)s,
        %(op_margin)s, %(debt_ratio)s, %(ocf_sign)s)
ON CONFLICT (company_id) DO UPDATE SET
    per = EXCLUDED.per, pbr = EXCLUDED.pbr, revenue_yoy = EXCLUDED.revenue_yoy,
    op_yoy = EXCLUDED.op_yoy, op_margin = EXCLUDED.op_margin,
    debt_ratio = EXCLUDED.debt_ratio, ocf_sign = EXCLUDED.ocf_sign, updated_at = now()
"""


def insert_facts(cur, company_id: int, rows: list[dict]) -> int:
    for row in rows:
        cur.execute(INSERT_FACT, {"company_id": company_id, **row})
    return len(rows)


def upsert_snapshot(cur, company_id: int, snap: dict) -> None:
    cur.execute(UPSERT_SNAPSHOT, {"company_id": company_id, **snap})


# ─────────────────────────── 진입점 (T079·T080) ───────────────────────────

DART_CORPCODE_URL = "https://opendart.fss.or.kr/api/corpCode.xml?crtfc_key={key}"


def parse_corp_code_zip(blob: bytes) -> dict[str, str]:
    """corpCode.xml zip → {종목코드 6자리: DART 고유번호 8자리}.

    우리 `company.code`는 6자리 종목코드인데 OpenDART 재무 API는 8자리 고유번호를 받는다
    (`collect_dart` docstring이 이 변환을 호출자 몫으로 지정해 둔 그 자리다).

    - 비상장 법인도 같은 파일로 내려오고 그쪽은 `stock_code`가 공백이라 키가 될 수 없어 버린다.
    - 같은 종목코드가 둘 이상이면(상장폐지 후 코드 재사용) `modify_date`가 늦은 쪽이 남는다.
    """
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        xml = z.read(z.namelist()[0])
    rows = []
    for node in ElementTree.fromstring(xml).iter("list"):
        stock = (node.findtext("stock_code") or "").strip()
        corp = (node.findtext("corp_code") or "").strip()
        if stock and corp:
            rows.append(((node.findtext("modify_date") or "").strip(), stock, corp))
    return {stock: corp for _, stock, corp in sorted(rows)}  # 변경일 오름차순 — 늦은 쪽이 이긴다


def dart_corp_code_map(api_key: str) -> dict[str, str]:
    """OpenDART corpCode.xml(zip) 1회 다운로드 → 종목코드 사전. 약 90,000행 · 수 MB."""
    req = urllib.request.Request(
        DART_CORPCODE_URL.format(key=api_key), headers={"User-Agent": "penguin-milk-collector"}
    )
    with urllib.request.urlopen(req, timeout=60) as r:  # noqa: S310 — https 고정 URL
        blob = r.read()
    if not blob.startswith(b"PK"):
        # 인증키 오류·한도 초과면 zip이 아니라 XML 에러 본문이 온다 — BadZipFile보다 읽을 만한
        # 메시지를 준다. 본문에 키는 들어 있지 않다(요청 URL만 갖고 있다).
        raise RuntimeError(f"corpCode.xml이 zip이 아니다 — {blob[:200]!r}")
    return parse_corp_code_zip(blob)


def dart_companies(
    companies: list[tuple[int, str]], corp_codes: dict[str, str]
) -> list[tuple[int, str]]:
    """[(company_id, 종목코드)] → [(company_id, 고유번호)]. 사전에 없는 종목은 뺀다.

    6자리를 8자리 자리에 그대로 넣으면 DART는 오류가 아니라 **빈 목록**을 준다 —
    조용히 0행이 적재되는 대신 여기서 경고를 남기고 건너뛴다.
    """
    out = []
    for company_id, code in companies:
        corp_code = corp_codes.get(code)
        if corp_code is None:
            log.warning("DART 고유번호 없음 %s — 건너뛴다(비상장·상장폐지 확인)", code)
            continue
        out.append((company_id, corp_code))
    return out


# 정기보고서 제출기한 (자본시장법 — 분·반기 45일, 사업보고서 90일). 12월 결산 기준.
_QUARTERLY_DEADLINES = (((5, 15), "11013"), ((8, 14), "11012"), ((11, 14), "11014"))
_ANNUAL_DEADLINE = (3, 31)


def default_dart_periods(today: date) -> list[tuple[int, str]]:
    """DART 기본 조회 기간 — **연간 2년 + 최신 분기 2년**, 오래된 것부터.

    한 기간만 받으면 지표 7종 중 둘이 죽는다. `_yoy`는 최신 팩트의 `year_ago_period`를
    찾으므로 **전년 동기가 같이 들어와야** `revenue_yoy`·`op_yoy`가 값을 갖는다. 갓 만든
    표에 2025FY 하나만 넣으면 둘 다 None이 된다.

    연간을 빼지 않는 이유: `compute_snapshot`의 PER 분모는 **`FY`로 끝나는 순이익만** 쓴다
    (분기 순이익으로 나누면 4배 왜곡). FY 행이 없으면 PER이 영구히 None이다.

    분기를 빼지 않는 이유: `resolve_facts`는 분기 행이 있는 태그를 우선한다(T069). 연간만
    받으면 그 우선 규칙이 발동할 일이 없고 지표가 연 1회만 갱신된다.

    분기·반기 `thstrm_amount`가 누적치가 아니라 **분기 단독치**임은 실측으로 확인했다
    (`extract_dart_facts` docstring). 그래서 반기·3분기도 기본값에 넣을 수 있다 — 어느
    보고서를 쓰든 전년 같은 `reprt_code`와 짝지어 받으므로 YoY는 언제나 같은 단위끼리다.

    기한: 분·반기는 45일(1Q 5/15 · 반기 8/14 · 3Q 11/14), 사업보고서는 90일(3/31)이다.
    기한 당일까지는 아직 다 들어오지 않았다고 보고 그 앞의 보고서를 쓴다.
    """
    md = (today.month, today.day)
    annual = today.year - 1 if md > _ANNUAL_DEADLINE else today.year - 2
    settled = [code for deadline, code in _QUARTERLY_DEADLINES if md > deadline]
    # 1Q 기한(5/15) 전이면 그 해 분기가 아직 없다 — 직전 해 3Q가 최신이다.
    q_year, q_code = (today.year, settled[-1]) if settled else (today.year - 1, "11014")
    return [(annual - 1, "11011"), (annual, "11011"), (q_year - 1, q_code), (q_year, q_code)]


class _DryRunCursor:
    """`--dry-run`용 커서 — insert만 먹는다.

    `collect_*`를 분기시키지 않는 이유: 수집 경로가 실행과 달라지면 드라이런이 검증이 아니게
    된다. HTTP 호출·태그 해석·행 생성은 그대로 돌고 SQL만 버려진다.
    """

    def execute(self, *args, **kwargs) -> None:
        pass


def load_companies(codes: str | None) -> list[tuple[int, str, str]]:
    """[(company_id, market, code)]. `--codes` 우선(company_id=0), 없으면 PG `company` 테이블.

    컬럼은 `code`다 — `ticker`가 아니다(001 schema.sql `company`: id·market·code·name·…).
    """
    if codes:
        return [(0, "KR" if c.isdigit() else "US", c) for c in codes.split(",") if c]
    if not config.PG_DSN:
        raise SystemExit("--codes 또는 PG_DSN 필요")
    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        cur.execute("SELECT id, market, code FROM company ORDER BY market, code")
        return cur.fetchall()


def main() -> int:
    ap = argparse.ArgumentParser(description="EDGAR·OpenDART 재무 공시 → financial_fact")
    ap.add_argument("--source", choices=("edgar", "dart", "both"), default="both")
    ap.add_argument("--dictionaries", default="dictionaries", help="financial_tags.csv가 있는 곳")
    ap.add_argument("--codes", default=None, help="쉼표 구분 (기본: company 테이블 전체)")
    ap.add_argument("--dry-run", action="store_true", help="수집만 하고 insert하지 않는다")
    ap.add_argument(
        "--since",
        type=date.fromisoformat,
        default=None,
        help="EDGAR 회계기간 하한 YYYY-MM-DD (기본: 오늘-3년). 과거 프리셋을 채울 때만 준다",
    )
    ap.add_argument(
        "--year", type=int, default=None, help="DART 사업연도 (기본: default_dart_periods)"
    )
    ap.add_argument(
        "--reprt-code",
        default=None,
        choices=tuple(DART_REPRT_PERIOD),
        help="DART 보고서 코드 11013=1Q·11012=반기·11014=3Q·11011=사업보고서",
    )
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO)

    if args.codes and not args.dry_run:
        raise SystemExit(
            "--codes는 company_id를 모른다(0) — insert는 FK로 죽는다. --dry-run과만 쓴다"
        )

    want_edgar, want_dart = args.source in ("edgar", "both"), args.source in ("dart", "both")
    ua, api_key = os.environ.get("EDGAR_USER_AGENT", ""), os.environ.get("DART_API_KEY", "")
    # 키 확인을 수집 앞에 모아 둔다 — 새벽 배치가 반쪽만 적재하고 죽는 것을 막는다.
    if want_edgar and not ua.strip():
        raise SystemExit("EDGAR_USER_AGENT 없음 — SEC는 UA 없는 요청을 403으로 막는다")
    if want_dart and not api_key.strip():
        raise SystemExit("DART_API_KEY 없음 — .env에 채우고 다시 실행한다")

    tags = load_financial_tags(Path(args.dictionaries) / "financial_tags.csv")
    extra_ciks = load_edgar_cik_extra(Path(args.dictionaries) / "edgar_cik_extra.csv")
    companies = load_companies(args.codes)
    us = [(cid, code) for cid, market, code in companies if market == "US"]
    kr = [(cid, code) for cid, market, code in companies if market == "KR"]
    periods = default_dart_periods(date.today())
    if args.year or args.reprt_code:
        # 한쪽만 주면 나머지는 기본 집합의 가장 신선한 기간에서 채운다.
        periods = [(args.year or periods[-1][0], args.reprt_code or periods[-1][1])]

    def run(cur) -> int:
        n = 0
        if want_edgar and us:
            n += collect_edgar(cur, us, tags, ua, since=args.since, extra_ciks=extra_ciks)
        if want_dart and kr:
            # corpCode.xml은 수 MB라 기간마다 다시 내려받지 않는다 — 한 번만.
            dart_kr = dart_companies(kr, dart_corp_code_map(api_key))
            for year, reprt_code in periods:
                log.info("DART %s년 %s — 종목 %d", year, reprt_code, len(dart_kr))
                n += collect_dart(cur, dart_kr, tags, api_key, year, reprt_code)
        return n

    if args.dry_run:
        log.info("dry-run: 팩트 %d행 — insert하지 않았다", run(_DryRunCursor()))
        return 0
    with pg.connect(config.PG_DSN) as conn, conn.cursor() as cur:
        n = run(cur)
        conn.commit()
    log.info("financial: 팩트 %d행 insert 시도 (중복은 DO NOTHING)", n)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
