"""재무 공시 수집 · 지표 7종 정규화 (T042~T044, FR-002 · FR-021, research R9).

- 수집(EDGAR·DART): 태그 사전의 후보 태그 팩트를 `financial_fact`에 **insert-only**로 보존.
  `metric` 컬럼 = 정규화 전 원천 태그명(001 schema.sql 주석 그대로) — 이전 공시를 남겨
  2차 as-of에 대비한다.
- 정규화: `(metric, source)` 안에서 priority 오름차순 **첫 매칭** 태그의 팩트만 쓴다.
  **결손 지표는 None — 어떤 경로로도 0을 채우지 않는다** (SC-010).
- 회계기간(fiscal_period)과 공시일(disclosed_on)을 혼동하지 않는다:
  as-of 필터는 공시일, 기간의 최신·전년 동기 비교는 회계기간 기준 (007 엣지).
- `jobs/financial_normalize.py`는 이 모듈 순수 함수의 얇은 래퍼다(Spark 세션 불필요).

DART 파트는 OpenDART 문서 기준 **미검증 초안** — 실제 키 확보 후 검증한다(MR 명시).
"""

import csv
import json
import time
import urllib.request
from datetime import date, timedelta
from pathlib import Path

from common.dictionaries import DictionaryError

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
    resolved: dict[str, list[dict]], price: float | None = None, as_of: date | None = None
) -> dict[str, float | int | None]:
    """지표 7종 계산. 결손은 None — 0 대체 절대 금지 (SC-010, FR-021).

    resolved: resolve_facts 결과(또는 facts_from_mock). price: 현재가(같은 통화) —
    없으면 PER·PBR만 None. as_of: 공시일 상한(2차 as-of 대비, 기본 = 전체).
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
    if price is not None and float(price) > 0 and shares is not None and float(shares["value"]) > 0:
        market_cap = float(price) * float(shares["value"])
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


def collect_edgar(
    cur,
    companies: list[tuple[int, str]],
    tags: dict[tuple[str, str], list[str]],
    ua: str,
    sleep_s: float = 0.15,
) -> int:
    """미국 종목 수집: companies = [(company_id, ticker)]. 반환 = insert 시도 행 수.

    SEC 정책: User-Agent 필수, 10 req/s 이하 — 호출 간 sleep으로 준수.
    sleep_s=0.15는 상한 6.7 req/s. 실측 companyfacts 응답이 1.2~1.8초(4~8MB)라
    실효 1 req/s 미만이라 여유가 크다 — 더 조일 이유가 없다.
    """
    candidate_tags = {t for (_, s), lst in tags.items() if s == "edgar" for t in lst}
    cik = edgar_cik_map(ua)
    # ponytail: 최근 3년만 수집 — 2차 10년 백필 때 파라미터화
    min_end = date.today() - timedelta(days=3 * 365)
    n = 0
    for company_id, ticker in companies:
        if ticker not in cik:
            continue
        time.sleep(sleep_s)
        rows = extract_edgar_facts(
            _get_json(SEC_FACTS_URL.format(cik=cik[ticker]), ua), candidate_tags, min_end
        )
        n += insert_facts(cur, company_id, rows)
    return n


# ─────────────────────────── DART 수집 (T043, 미검증 초안) ───────────────────────────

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
    """OpenDART fnlttSinglAcntAll 응답 → 팩트 rows. **미검증 초안** (실키 확보 후 검증).

    주의(검증 항목): 반기·3분기 보고서의 손익 thstrm_amount는 누적치 — 분기 단독치는
    thstrm_add_amount 대조 필요. 같은 계정과목명이 여러 재무제표(sj_div)에 나오면
    첫 행을 쓴다(값 동일 가정).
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
    """국내 종목 수집: companies = [(company_id, corp_code)]. **미검증 초안**.

    corp_code(8자리) 해석은 호출자 몫(corpCode.xml — collector-batch 진입점에서).
    주식수는 stockTotqySttus의 istc_totqy(유통주식총수)를 태그 'istc_totqy'로 적재.
    """
    candidate_names = {t for (_, s), lst in tags.items() if s == "dart" for t in lst}
    n = 0
    for company_id, corp_code in companies:
        time.sleep(sleep_s)
        payload = _get_json(
            DART_FNLTT_URL.format(key=api_key, corp=corp_code, year=year, reprt=reprt_code), ""
        )
        rows = extract_dart_facts(payload, candidate_names, year, reprt_code)
        if "istc_totqy" in candidate_names:
            time.sleep(sleep_s)
            sh = _get_json(
                DART_SHARES_URL.format(key=api_key, corp=corp_code, year=year, reprt=reprt_code), ""
            )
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
