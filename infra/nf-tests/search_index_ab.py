"""008 US5 AC5 — 검색 인덱스 유/무 비교 (FR-022 시나리오 5, FR-021 검색 p95 300ms).

## 무엇을 증명하려는 것인가

헌법 V가 Elasticsearch를 금지하고 PostgreSQL `pg_trgm`으로 검색을 대신하기로 했다
(FR-009). 그 선택이 옳았다는 근거는 "인덱스가 있으면 목표 안에 들어오고, 없으면 얼마나
나빠지는가"를 숫자로 보여주는 것뿐이다. 그래서 이 스크립트는 **인덱스를 실제로 지웠다
다시 만든다.**

## 파괴적이므로 가드가 있다

`DROP INDEX`는 되돌릴 수 있지만 그 사이 검색이 느려진다. 그래서
- `--allow-ddl`을 주지 않으면 측정만 하고 DDL은 건드리지 않는다
- 지우기 전에 `pg_indexes`에서 정의를 떠 두고, `finally`에서 반드시 되살린다
- 되살리기가 실패하면 그 사실을 크게 알린다 — 조용히 끝내면 스테이징이 계속 느리다

발표 서버(`pma`)에서는 돌리지 않는다. 프로젝트 이름으로 막는다.

## 왜 API를 재는가

DB 쿼리만 재면 인덱스 효과가 과대평가된다. 사용자가 겪는 것은 API 왕복이고 FR-021도
그 기준이다(검색 p95 300ms). 검색어는 실제 `keyword` 테이블에서 뽑아 쓴다 — 없는 말을
넣으면 0건 경로만 재게 된다.

실행: python3 search_index_ab.py [--allow-ddl] [--requests 60] [--concurrency 4]
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "lib"))
import harness  # noqa: E402

TRGM_INDEXES = ("idx_keyword_term_trgm", "idx_keyword_jamo_trgm")


def psql(project: str, sql: str) -> str:
    return subprocess.run(
        ["docker", "exec", "%s-postgres-1" % project, "psql",
         "-U", "penguinmilk", "-d", "penguinmilk", "-At", "-c", sql],
        capture_output=True, text=True, check=True).stdout.strip()


def sample_terms(project: str, n: int) -> list[str]:
    """실제 키워드에서 뽑는다. 2자 이상만 — FR-001이 그 아래를 거부한다."""
    out = psql(project, """
        select term from keyword
        where char_length(term) >= 2
        order by md5(term)
        limit %d
    """ % n)
    return [t for t in out.splitlines() if t.strip()]


def measure(base: str, terms: list[str], total: int, conc: int, label: str,
            warmup: int = 10) -> harness.Result:
    """워밍업 요청을 버리고 잰다.

    첫 측정이 JIT·DB 버퍼·커넥션 풀을 데우고 두 번째 측정이 그 이득을 가져가면,
    인덱스 효과가 아니라 순서를 재게 된다 — 2026-09-03 첫 실행에서 "인덱스 없는 쪽이
    더 빠름"이 그렇게 나왔다.
    """
    urls = [base + "/api/search?q=" + urllib.parse.quote(t) for t in terms]
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=conc) as pool:
        list(pool.map(lambda i: harness.fetch(urls[i % len(urls)], timeout=30),
                      range(warmup)))
        res = harness.Result(label)
        for s in pool.map(lambda i: harness.fetch(urls[i % len(urls)], timeout=30),
                          range(total)):
            res.add(s)
    return res


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", default="s15p21e103")
    ap.add_argument("--base", default=harness.env("NF_BASE_URL", "https://j15e103.p.ssafy.io"))
    ap.add_argument("--requests", type=int, default=60)
    ap.add_argument("--concurrency", type=int, default=4)
    ap.add_argument("--allow-ddl", action="store_true",
                    help="인덱스를 실제로 지웠다 되살린다. 없으면 있는 상태만 측정한다")
    args = ap.parse_args()

    if "pma" in args.project:
        print("!! 발표 서버(pma)에서는 돌리지 않는다 — DDL이 들어간다")
        return 2

    terms = sample_terms(args.project, 12)
    if len(terms) < 3:
        print("!! keyword 테이블에 검색할 말이 거의 없다(%d개) — 측정이 무의미하다" % len(terms))
        return 2
    rows = psql(args.project, "select count(*) from keyword")
    print("검색어 %d개 표본: %s" % (len(terms), ", ".join(terms[:5])))
    print("keyword 테이블 행 수: %s — 인덱스 이득은 이 규모에 달려 있다" % rows)

    defs: dict[str, str] = {}
    for name in TRGM_INDEXES:
        d = psql(args.project, "select indexdef from pg_indexes where indexname = '%s'" % name)
        if d:
            defs[name] = d
    print("현재 trgm 인덱스 %d개: %s" % (len(defs), ", ".join(defs) or "없음"))

    with_idx = measure(args.base, terms, args.requests, args.concurrency, "인덱스 있음")
    harness.emit("AC5 검색 — 인덱스 있음", {
        "요청": with_idx.n, "성공률": "%.1f%%" % (with_idx.success_rate * 100),
        "p50(ms)": "%.1f" % with_idx.p50, "p95(ms)": "%.1f" % with_idx.p95,
        "목표": "300ms", "판정": "PASS" if with_idx.p95 <= 300 else "FAIL",
    })

    without_idx = None
    if not args.allow_ddl:
        print("\n--allow-ddl 을 주지 않았다 — 인덱스 없는 쪽은 측정하지 않는다.")
    elif not defs:
        print("\n지울 인덱스가 없다 — 비교할 수 없다.")
    else:
        try:
            for name in defs:
                psql(args.project, "drop index %s" % name)
            print("\n인덱스 %d개 삭제 — 이제 순차 스캔으로 검색한다" % len(defs))
            without_idx = measure(args.base, terms, args.requests, args.concurrency, "인덱스 없음")
            harness.emit("AC5 검색 — 인덱스 없음", {
                "요청": without_idx.n, "성공률": "%.1f%%" % (without_idx.success_rate * 100),
                "p50(ms)": "%.1f" % without_idx.p50, "p95(ms)": "%.1f" % without_idx.p95,
            })
        finally:
            restored, failed = [], []
            for name, ddl in defs.items():
                try:
                    psql(args.project, ddl)
                    restored.append(name)
                except subprocess.CalledProcessError as e:
                    failed.append("%s (%s)" % (name, (e.stderr or "").strip()[:80]))
            print("인덱스 복원 %d개: %s" % (len(restored), ", ".join(restored)))
            if restored and not failed:
                # A/B/A: 되살린 뒤 다시 재서 두 A가 비슷한지 본다. 크게 다르면 그 차이는
                # 인덱스가 아니라 시간에 따른 드리프트다.
                again = measure(args.base, terms, args.requests, args.concurrency,
                                "인덱스 있음(재측정)")
                harness.emit("AC5 검색 — 인덱스 있음(재측정)", {
                    "p50(ms)": "%.1f" % again.p50, "p95(ms)": "%.1f" % again.p95,
                })
                globals()["_again"] = again
            if failed:
                print("!!!! 복원 실패 — 검색이 계속 느립니다. 수동 복구가 필요합니다:")
                for f in failed:
                    print("     %s" % f)
                for name, ddl in defs.items():
                    print("     %s;" % ddl)

    if without_idx:
        gain = without_idx.p95 / with_idx.p95 if with_idx.p95 else float("nan")
        print("\n개선폭  p95 %.1fms → %.1fms (%.1f배)"
              % (without_idx.p95, with_idx.p95, gain))
        print("NFJSON " + json.dumps({
            "scenario": "AC5 검색 인덱스 유/무",
            "target": "인덱스 있을 때 p95 300ms 이내, 없을 때 대비 개선폭 기록",
            "with_index_p95_ms": round(with_idx.p95, 1),
            "without_index_p95_ms": round(without_idx.p95, 1),
            "speedup": round(gain, 2),
            "with_index_again_p95_ms": (round(globals()["_again"].p95, 1)
                                        if "_again" in globals() else None),
            "keyword_rows": rows,
            "verdict": "PASS" if with_idx.p95 <= 300 else "FAIL",
        }, ensure_ascii=False))
    else:
        print("NFJSON " + json.dumps({
            "scenario": "AC5 검색 인덱스 유/무",
            "target": "인덱스 있을 때 p95 300ms 이내",
            "with_index_p95_ms": round(with_idx.p95, 1),
            "without_index_p95_ms": None,
            "verdict": "부분 — 인덱스 없는 쪽 미측정",
        }, ensure_ascii=False))

    return 0 if with_idx.p95 <= 300 else 1


if __name__ == "__main__":
    sys.exit(main())
