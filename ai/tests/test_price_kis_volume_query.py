"""거래량 질의가 실제 스키마와 맞는지 본다 — 011 · S15P21E103-274.

**왜 이 테스트가 필요한가.** 파이썬은 SQL 문자열 안의 컬럼 이름을 검사하지 않는다. 틀려도
임포트와 문법 검사를 전부 통과하고, 그 줄이 실제로 실행될 때에야 `UndefinedColumn`으로 터진다.

2026-09-17에 그 일이 배포에서 났다. `daily_price`의 컬럼은 `trade_date`인데 질의가 `traded_on`을
읽고 있었고, 수집기가 기동하자마자 죽어 **시세 수집이 통째로 멈췄다.** 이 함수에는 테스트가 아예
없었다.

**DB 없이 잡는다.** 컨테이너를 띄우는 테스트로 만들면 도커가 없는 곳에서 건너뛰게 되고, 그러면
같은 자리를 또 놓친다. 스키마 파일을 읽어 대조하는 것으로 충분하다.
"""

from __future__ import annotations

import re
from pathlib import Path

from collector.price_kis import RECENT_VOLUMES_SQL

SCHEMA = Path(__file__).resolve().parents[2] / "specs" / "001-foundation" / "schema.sql"

#: 질의가 건드리는 표. 늘어나면 여기에 더한다.
TABLES = ("company", "daily_price")

#: 컬럼이 아닌 낱말. 아래 검사가 식별자만 남기도록 걸러 낸다.
SQL_WORDS = {
    "select", "from", "join", "lateral", "where", "order", "by", "desc", "asc",
    "limit", "on", "true", "and", "or", "as", "kr",
}


def schema_columns(table: str) -> set[str]:
    """`schema.sql`에서 그 표의 컬럼 이름을 읽는다."""
    text = SCHEMA.read_text(encoding="utf-8")
    body = re.search(rf"CREATE TABLE {table} \((.*?)\n\);", text, re.S)
    assert body, f"{table} 정의를 schema.sql에서 찾지 못했다"
    columns = set()
    for line in body.group(1).splitlines():
        line = line.split("--")[0].strip()
        matched = re.match(r"([a-z_][a-z0-9_]*)\s+[A-Z]", line)
        if matched:
            columns.add(matched.group(1))
    return columns


def test_schema_has_trade_date_not_traded_on() -> None:
    """실제 컬럼 이름을 못 박는다. 스키마가 바뀌면 여기가 먼저 알려 준다."""
    columns = schema_columns("daily_price")
    assert "trade_date" in columns
    assert "traded_on" not in columns


def test_query_uses_only_existing_columns() -> None:
    """★ 이 테스트가 이 파일의 이유다. 질의의 모든 식별자가 스키마에 있어야 한다."""
    known = set()
    for table in TABLES:
        known |= schema_columns(table)
        known.add(table)

    # 별칭(`c`, `dp`)과 `c.id` 같은 한정 이름에서 컬럼 부분만 남긴다.
    aliases = set(re.findall(r"\b(?:FROM|JOIN)\s+\w+\s+(\w+)\b", RECENT_VOLUMES_SQL))
    aliases |= set(re.findall(r"\)\s*(\w+)\s+ON\b", RECENT_VOLUMES_SQL))

    words = set(re.findall(r"[a-z_][a-z0-9_]*", RECENT_VOLUMES_SQL.lower()))
    identifiers = words - SQL_WORDS - aliases

    unknown = identifiers - known
    assert not unknown, f"스키마에 없는 이름을 쓴다: {sorted(unknown)}"


def test_query_reads_volume_per_company() -> None:
    """무엇을 읽는 질의인지 고정한다 — 리팩터링이 뜻을 바꾸면 여기가 걸린다."""
    assert "volume" in RECENT_VOLUMES_SQL
    assert "c.market = 'KR'" in RECENT_VOLUMES_SQL, "국내 종목만 실시간 대상이다(FR-004)"
    assert "LIMIT 1" in RECENT_VOLUMES_SQL, "종목당 가장 최근 하루만 본다"
