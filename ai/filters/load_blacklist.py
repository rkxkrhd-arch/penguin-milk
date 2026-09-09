"""`keyword_blacklist_seed.csv` → DB `keyword_blacklist` (T071, FR-013).

배치는 이 파일을 읽지 않는다 — DB만 본다(`batch/run.py::_load_blacklist`). 그래서
`data` 프로파일이 뜬 환경마다 한 번은 넣어 줘야 하고, 시드가 늘면 다시 돌려야 한다.
그 두 가지를 사람이 손으로 하지 않도록 여기 둔다.

**`term`만 갱신 대상이다.** 001 스키마의 `keyword_blacklist`에는 `lang` 컬럼이 없고
그건 007이 바꿀 수 있는 표가 아니다(스펙: 새 테이블·컬럼 없음). CSV의 `lang`은 사람이
목록을 훑을 때 쓰는 값이라 잃지 않도록 `reason` 앞에 붙여 둔다.

**이미 있는 항목은 지우지 않는다.** 사람이 화면을 보다가 직접 넣은 것이 섞여 있고
(pm에 `오늘`·`속보`·`사진`이 그렇게 들어와 있다), 시드에 없다고 지우면 그 판단이
조용히 사라진다. `term` 충돌 시 `reason`만 갱신한다.

사용: python -m filters.load_blacklist [--dry-run]
"""

import csv
import os
import sys
from pathlib import Path

SEED_PATH = Path(__file__).resolve().parent / "keyword_blacklist_seed.csv"


def parse_seed(text: str) -> list[tuple[str, str]]:
    """시드 CSV 본문 → `[(term, reason)]`. `#` 주석과 빈 줄은 버린다.

    `csv.DictReader`에 주석 줄이 그대로 들어가면 첫 줄을 헤더로 잡아 전부 어긋난다.
    그래서 걸러 낸 뒤 넘긴다. `lang`은 `reason` 앞에 붙여 보존한다.
    """
    lines = [ln for ln in text.splitlines() if ln.strip() and not ln.lstrip().startswith("#")]
    out = []
    for row in csv.DictReader(lines):
        term = (row.get("term") or "").strip()
        if not term:
            continue
        lang = (row.get("lang") or "").strip()
        reason = (row.get("reason") or "").strip()
        out.append((term, f"[{lang}] {reason}" if lang else reason))
    return out


def main() -> int:
    dry = "--dry-run" in sys.argv
    entries = parse_seed(SEED_PATH.read_text(encoding="utf-8"))
    print(f"시드 {len(entries)}개 — {SEED_PATH.name}")

    if dry:
        for term, reason in entries[:5]:
            print(f"  {term} — {reason}")
        print("드라이런 — 반영하려면 --dry-run 없이")
        return 0

    dsn = os.environ.get("PG_DSN")
    if not dsn:
        print("PG_DSN 없음")
        return 1

    import psycopg

    with psycopg.connect(dsn) as conn, conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM keyword_blacklist")
        before = cur.fetchone()[0]
        cur.executemany(
            "INSERT INTO keyword_blacklist (term, reason) VALUES (%s, %s) "
            "ON CONFLICT (term) DO UPDATE SET reason = EXCLUDED.reason",
            entries,
        )
        conn.commit()
        cur.execute("SELECT count(*) FROM keyword_blacklist")
        after = cur.fetchone()[0]

    print(f"적재 완료 — {before}행 → {after}행 (신규 {after - before})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
