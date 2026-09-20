"""블랙리스트 시드 파싱 (T071, FR-013).

주석 줄을 걸러 내지 않고 `csv.DictReader`에 넘기면 첫 주석 줄을 헤더로 잡아 모든 행이
어긋난다 — 조용히 엉뚱한 값이 DB에 들어가는 종류라 파싱만 따로 본다. DB는 건드리지 않는다.
"""

from pathlib import Path

from filters.load_blacklist import SEED_PATH, parse_seed

SAMPLE = """\
# 주석 — 헤더로 잡히면 안 된다
#
# term,lang,reason  ← 주석 안의 가짜 헤더

term,lang,reason
reuters,en,통신사명(df 41)
中金在线,zh,언론사명
오늘,,불용어
"""


def test_skips_comments_and_blank_lines():
    assert parse_seed(SAMPLE) == [
        ("reuters", "[en] 통신사명(df 41)"),
        ("中金在线", "[zh] 언론사명"),
        ("오늘", "불용어"),  # lang이 비면 접두사를 붙이지 않는다
    ]


def test_real_seed_file_parses():
    entries = parse_seed(SEED_PATH.read_text(encoding="utf-8"))
    assert len(entries) >= 30, f"시드가 너무 적다: {len(entries)}"
    terms = [t for t, _ in entries]
    assert len(terms) == len(set(terms)), "term 중복 — PK 충돌로 마지막 값만 남는다"
    assert all(t == t.strip() and t for t in terms), "공백만 있거나 앞뒤 공백이 남은 term"


def test_seed_file_is_where_the_loader_looks():
    """파일을 옮기면 로더가 조용히 빈 목록을 넣는다."""
    assert SEED_PATH.exists()
    expected = Path(__file__).resolve().parents[1] / "filters" / "keyword_blacklist_seed.csv"
    assert SEED_PATH == expected
