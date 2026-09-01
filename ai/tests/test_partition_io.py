"""T011 — 파티션 IO (contracts/parquet-layout.md, FR-025·027).

_SUCCESS 마커가 있으면 스킵, 없으면 재처리. 쓰기는 임시 경로 → rename → 마커.
"""

from common import partition_io as pio


def _producer_factory(calls):
    def produce(fs, path):
        calls.append(path)
        with fs.open_output_stream(f"{path}/part-0.txt") as f:
            f.write(b"data")

    return produce


def test_write_creates_success_marker(tmp_path):
    root = str(tmp_path)
    calls = []
    ran = pio.ensure_partition(root, "raw/news", "kr", "2026-08-28", _producer_factory(calls))
    assert ran is True
    assert len(calls) == 1
    assert pio.is_complete(root, "raw/news", "kr", "2026-08-28")


def test_skip_when_complete(tmp_path):
    root = str(tmp_path)
    calls = []
    pio.ensure_partition(root, "raw/news", "kr", "2026-08-28", _producer_factory(calls))
    ran = pio.ensure_partition(root, "raw/news", "kr", "2026-08-28", _producer_factory(calls))
    assert ran is False  # _SUCCESS 있으면 건너뛴다 (백필 재개, US4)
    assert len(calls) == 1


def test_incomplete_partition_is_reprocessed(tmp_path):
    # 중단된 실행: 데이터는 있는데 _SUCCESS가 없다 → 미완료로 보고 처음부터 다시
    root = str(tmp_path)
    part_dir = tmp_path / "raw" / "news" / "country=kr" / "date=2026-08-28"
    part_dir.mkdir(parents=True)
    (part_dir / "part-0.txt").write_bytes(b"stale")

    assert not pio.is_complete(root, "raw/news", "kr", "2026-08-28")
    calls = []
    ran = pio.ensure_partition(root, "raw/news", "kr", "2026-08-28", _producer_factory(calls))
    assert ran is True
    # 이전 잔해가 남아 있지 않다 (overwrite — 부분 파일 갱신 금지)
    assert (part_dir / "part-0.txt").read_bytes() == b"data"


def test_no_tmp_leftover_after_write(tmp_path):
    root = str(tmp_path)
    pio.ensure_partition(root, "emb", "us", "2026-08-28", _producer_factory([]))
    leftovers = [p for p in tmp_path.rglob("*") if ".tmp" in p.name]
    assert leftovers == []


def test_partition_path_layout(tmp_path):
    # contracts/parquet-layout.md 경로 체계: {root}/{dataset}/country={CC}/date={YYYY-MM-DD}
    pio.ensure_partition(str(tmp_path), "topics", "de", "2026-08-30", _producer_factory([]))
    assert (tmp_path / "topics" / "country=de" / "date=2026-08-30" / "_SUCCESS").exists()
