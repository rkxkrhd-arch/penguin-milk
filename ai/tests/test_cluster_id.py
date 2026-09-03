"""T007 — 군집 식별자 (research R7, FR-014, SC-012).

같은 기사 집합이면 언제 어떤 순서로 계산해도 같은 값, 구성이 다르면 다른 값.
"""

from common.cluster_id import cluster_id


def test_order_invariant():
    a = cluster_id(["url-b", "url-a", "url-c"])
    b = cluster_id(["url-c", "url-a", "url-b"])
    assert a == b


def test_deterministic_across_calls():
    keys = [f"https://x.example/{i}" for i in range(50)]
    assert cluster_id(keys) == cluster_id(list(reversed(keys)))


def test_composition_sensitive():
    base = ["u1", "u2", "u3", "u4", "u5"]
    assert cluster_id(base) != cluster_id(base + ["u6"])  # 기사 하나 추가 = 다른 군집
    assert cluster_id(base) != cluster_id(base[:-1])


def test_shape():
    cid = cluster_id(["only-one"])
    assert len(cid) == 16
    assert all(c in "0123456789abcdef" for c in cid)


def test_duplicate_keys_rejected():
    # 같은 기사가 두 번 들어오면 상류(URL 병합) 버그다 — 조용히 지나가지 않는다
    import pytest

    with pytest.raises(ValueError):
        cluster_id(["u1", "u1", "u2"])
