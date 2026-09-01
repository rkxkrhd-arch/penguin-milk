"""T018 — 목 데이터 생성기의 시나리오 보증.

이 시나리오들이 깨지면 US1~US5 검증(quickstart)이 헛돈다.
"""

import hashlib
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[2] / "seed" / "pipeline"))
from generate_mock import POLLUTED_ENTITY, POLLUTED_MEDIA, generate  # noqa: E402

END = "2026-08-28"
PREV = "2026-08-27"


def _rows(out, country, day):
    p = out / "news" / country / f"{day}.jsonl"
    return [json.loads(line) for line in p.read_text(encoding="utf-8").splitlines()]


def test_contamination_scenario(tmp_path):
    out = generate(tmp_path / "m", days=2, end=END)
    polluted = [r for r in _rows(out, "kr", END) if r["source"] == POLLUTED_MEDIA]
    hits = [r for r in polluted if POLLUTED_ENTITY in r["entities"]]
    assert len(polluted) == 320
    assert 0.70 <= len(hits) / len(polluted) <= 0.75  # 임계 70%를 넘는 72%
    # 전날은 0회 — "오염은 고정이 아니다", 다음 날 자동 복귀 검증용
    prev = [r for r in _rows(out, "kr", PREV) if r["source"] == POLLUTED_MEDIA]
    assert prev and all(POLLUTED_ENTITY not in r["entities"] for r in prev)


def test_nvidia_direct_mapping_scenario(tmp_path):
    out = generate(tmp_path / "m", days=1, end=END)
    story = [r for r in _rows(out, "us", END) if r["source"] == "usnews.example"]
    mentions = [r for r in story if "nvidia" in r["entities"]]
    assert len(story) == 42 and len(mentions) == 19  # 19/42 = 0.45 ≥ 0.3 (US1 시나리오 7)


def test_normalization_target_present(tmp_path):
    out = generate(tmp_path / "m", days=1, end=END)
    assert any(
        "semiconductor" in r["entities"] for r in _rows(out, "us", END)
    )  # keyword_normalize 대상 (US1 시나리오 9)


def test_volume_and_macro(tmp_path):
    out = generate(tmp_path / "m", days=2, end=END)
    for country in ("cn", "jp", "de"):
        n = len(_rows(out, country, END))
        assert 200 <= n <= 600
    macro = (out / "macro_daily.csv").read_text(encoding="utf-8").splitlines()
    last_rate = [ln for ln in macro if ln.startswith("rate,2026-08-28")]
    assert last_rate and abs(float(last_rate[0].split(",")[3])) >= 0.029  # 3σ 날

    cal = (out / "market_calendar.csv").read_text(encoding="utf-8").splitlines()
    # 2026-08-30은 일요일 — 비거래일 (캘린더는 end+30일까지 이어진다)
    sunday = [ln for ln in cal if ",2026-08-30," in ln]
    assert sunday and all(",False," in ln for ln in sunday)


def test_deterministic(tmp_path):
    a = generate(tmp_path / "a", days=2, end=END)
    b = generate(tmp_path / "b", days=2, end=END)
    ha = hashlib.sha256((a / "news" / "kr" / f"{END}.jsonl").read_bytes()).hexdigest()
    hb = hashlib.sha256((b / "news" / "kr" / f"{END}.jsonl").read_bytes()).hexdigest()
    assert ha == hb
