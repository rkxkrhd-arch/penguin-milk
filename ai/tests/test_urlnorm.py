"""T005 — URL 정규화 (FR-005). 같은 기사가 GDELT·RSS로 두 번 오면 한 키로 병합돼야 한다."""

import pytest

from common.urlnorm import normalize


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        # 쿼리스트링 제거 — GDELT가 utm을 붙여 오는 전형 케이스
        (
            "https://news.example.com/article/123?utm_source=rss&fbclid=x",
            "https://news.example.com/article/123",
        ),
        # 프래그먼트 제거
        ("https://news.example.com/article/123#comments", "https://news.example.com/article/123"),
        # 스킴·호스트 소문자, 경로 대소문자는 보존
        ("HTTPS://News.Example.COM/Article/ABC", "https://news.example.com/Article/ABC"),
        # 트레일링 슬래시 정규화
        ("https://news.example.com/article/123/", "https://news.example.com/article/123"),
        # 루트 경로는 슬래시 유지
        ("https://news.example.com/", "https://news.example.com/"),
        ("https://news.example.com", "https://news.example.com/"),
        # 기본 포트 제거
        ("https://news.example.com:443/a", "https://news.example.com/a"),
        ("http://news.example.com:80/a", "http://news.example.com/a"),
        # 비표준 포트는 보존
        ("http://news.example.com:8080/a", "http://news.example.com:8080/a"),
    ],
)
def test_normalize(raw, expected):
    assert normalize(raw) == expected


def test_gdelt_rss_duplicate_merges_to_same_key():
    gdelt = "https://www.mt.co.kr/economy/2026/08/article-9?utm_source=gdelt"
    rss = "https://www.mt.co.kr/economy/2026/08/article-9/"
    assert normalize(gdelt) == normalize(rss)


def test_idempotent():
    u = "HTTPS://A.B/c/?q=1#f"
    assert normalize(normalize(u)) == normalize(u)
