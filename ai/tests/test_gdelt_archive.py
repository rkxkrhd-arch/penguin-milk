"""T062 — GDELT 아카이브 타임스탬프 생성·재개 (FR-025, S15P21E103-129 결정 1).

네트워크 없는 단위 테스트(기본 스위트 — integration 마커 없음).
파싱·필터는 collector.news_gdelt 재사용이므로 여기서 재테스트하지 않는다.
"""

from datetime import date

import pytest

from backfill.gdelt_archive import pending, slot_urls, timestamp_range
from collector.news_gdelt import _read_offset, _write_offset


def test_timestamp_range_one_day_96_slots():
    stamps = timestamp_range(date(2026, 5, 30), date(2026, 5, 30))
    assert len(stamps) == 96  # 00:00~23:45, 15분 간격
    assert stamps[0] == "20260530000000"
    assert stamps[-1] == "20260530234500"
    assert stamps[1] == "20260530001500"


def test_timestamp_range_inclusive_both_ends():
    stamps = timestamp_range(date(2026, 5, 30), date(2026, 6, 1))
    assert len(stamps) == 96 * 3
    assert stamps[0].startswith("20260530")
    assert stamps[-1] == "20260601234500"
    assert stamps == sorted(stamps)  # 문자열 비교로 순서 보존 — 재개 로직의 전제


def test_timestamp_range_rejects_reversed_period():
    with pytest.raises(ValueError):
        timestamp_range(date(2026, 6, 1), date(2026, 5, 30))


def test_slot_urls_gkg_and_translation():
    urls = slot_urls("20260530001500")
    assert urls == [
        "http://data.gdeltproject.org/gdeltv2/20260530001500.gkg.csv.zip",
        "http://data.gdeltproject.org/gdeltv2/20260530001500.translation.gkg.csv.zip",
    ]


def test_pending_without_state_returns_all():
    stamps = timestamp_range(date(2026, 5, 30), date(2026, 5, 30))
    assert pending(stamps, None) == stamps


def test_pending_resumes_after_last_done():
    stamps = timestamp_range(date(2026, 5, 30), date(2026, 5, 30))
    todo = pending(stamps, "20260530001500")  # 2번째 슬롯까지 완료
    assert todo == stamps[2:]
    assert todo[0] == "20260530003000"


def test_pending_all_done_is_empty():
    stamps = timestamp_range(date(2026, 5, 30), date(2026, 5, 30))
    assert pending(stamps, stamps[-1]) == []


def test_resume_roundtrip_via_state_file(tmp_path):
    """Ctrl+C 시나리오 — 상태 파일에 기록된 슬롯 다음부터 재개(T024 오프셋 재사용)."""
    state = tmp_path / "gdelt_archive_offset.txt"
    stamps = timestamp_range(date(2026, 5, 30), date(2026, 5, 31))
    assert _read_offset(state) is None  # 최초 실행 — 전체 대상

    _write_offset(state, stamps[95])  # 첫째 날까지 완료하고 중단
    todo = pending(stamps, _read_offset(state))
    assert len(todo) == 96
    assert todo[0] == "20260531000000"


# ── 아카이브 파싱은 파일을 통째로 올리지 않는다 (2026-09-14 OOM) ─────────


def _gkg_zip(tmp_path, rows: list[list[str]]):
    """GKG 한 슬롯짜리 zip 하나를 만든다."""
    import zipfile

    text = "\n".join("\t".join(r) for r in rows) + "\n"
    path = tmp_path / "20260715151500.gkg.csv.zip"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("20260715151500.gkg.csv", text)
    return path


def test_parse_and_filter_never_reads_the_whole_member(tmp_path, monkeypatch):
    """`zf.read()`로 돌아가면 이 테스트가 실패한다.

    22MB짜리 실제 파일에서 통째 읽기는 RSS 최고점을 150MB로 만들고, 512MB 제한이 걸린
    `collector-news-gdelt`가 316번째 파일에서 cgroup OOM으로 죽었다. 한 줄씩 읽으면 23MB다.
    """
    import zipfile
    from collections import Counter

    from backfill import gdelt_archive
    from common.dictionaries import load_dictionaries

    def refuse(self, *a, **kw):
        raise AssertionError("멤버를 통째로 읽었다 — 스트리밍이 아니다")

    monkeypatch.setattr(zipfile.ZipFile, "read", refuse)

    rows = [gdelt_archive_row(), gdelt_archive_row()]
    zip_path = _gkg_zip(tmp_path, rows)
    reasons: Counter = Counter()
    payloads = gdelt_archive._parse_and_filter(
        zip_path, set(), load_dictionaries("dictionaries"), reasons
    )
    assert sum(reasons.values()) == len(rows)  # 두 행 모두 판정을 받았다
    assert isinstance(payloads, list)


def gdelt_archive_row() -> list[str]:
    row = [""] * 27
    row[0] = "20260715151500-1"
    row[1] = "20260715151500"
    row[3] = "newspim.com"
    row[4] = "https://newspim.com/a"
    row[7] = "ECON_STOCKMARKET"
    row[15] = "-2.5,1.0,3.5,4.5,22.9,1.2,15"
    row[26] = "<PAGE_TITLE>test</PAGE_TITLE>"
    return row
