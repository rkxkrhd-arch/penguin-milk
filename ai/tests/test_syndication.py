"""S15P21E103-165 — 신디케이션 병합 (FR-005 확장).

정규화 제목이 같은 기사를 한 건으로 접는다. 통신사·원매체의 기사를 다른 매체가 자기 URL로
재게재하면 `urlnorm`으로는 키가 갈리므로 URL 병합이 잡지 못한다.

실제로 관측된 것을 그대로 픽스처로 쓴다 — 미국 파티션에 같은 제목이 세 건 올라왔고
톤이 1.03·1.23·1.38로 갈려 톤 평균이 기사 하나의 사본 셋 평균이 됐다.
"""

from batch.syndication import merge_syndicated, normalize_title

TITLE = (
    "Chevron Stayed in Venezuela for 20 Years While Rivals Left. "
    "Here's Why Its CEO Says Patience Pays Off."
)


def _article(source: str, published_at: str, tone: float, title: str = TITLE) -> dict:
    return {
        "article_key": f"https://{source}/chevron-venezuela",
        "title": title,
        "summary": "",
        "source": source,
        "source_country": "us",
        "published_at": published_at,
        "tone": tone,
    }


def _observed() -> list[dict]:
    """관측된 세 건. 원문인 fool.com이 **가장 늦다**(06:45)."""
    return [
        _article("fool.com", "2026-09-07T06:45:00Z", 1.03),
        _article("aol.com", "2026-09-07T05:30:00Z", 1.23),
        _article("yahoo.com", "2026-09-07T05:15:00Z", 1.38),
    ]


def test_three_copies_become_one():
    merged, dropped = merge_syndicated(_observed())
    assert len(merged) == 1
    assert dropped == 2


def test_representative_is_the_earliest():
    # 우리가 처음 본 것을 남긴다. 원저작자를 판정할 필드가 GDELT에 없다.
    merged, _ = merge_syndicated(_observed())
    assert merged[0]["source"] == "yahoo.com"


def test_representative_keeps_its_own_tone():
    """톤을 평균하지 않는다 — 어느 원천도 말하지 않은 숫자를 만들지 않는다.

    화면이 기사별 톤을 그대로 보여주므로, 1.03·1.23·1.38의 평균인 1.21을 넣으면
    그 URL에 대해 GDELT가 말한 값이 아닌 것이 표시된다.
    """
    merged, _ = merge_syndicated(_observed())
    assert merged[0]["tone"] == 1.38


def test_same_timestamp_breaks_the_tie_by_key():
    # 시각이 같으면 article_key가 작은 것. 임의 선택을 두지 않는다(FR-014 결정성).
    same = [
        _article("zzz.example", "2026-09-07T05:00:00Z", 1.0),
        _article("aaa.example", "2026-09-07T05:00:00Z", 2.0),
    ]
    merged, dropped = merge_syndicated(same)
    assert dropped == 1
    assert merged[0]["source"] == "aaa.example"


def test_different_titles_are_left_alone():
    articles = [
        _article("a.example", "2026-09-07T01:00:00Z", 1.0, title="첫 번째 기사"),
        _article("b.example", "2026-09-07T02:00:00Z", 1.0, title="두 번째 기사"),
    ]
    merged, dropped = merge_syndicated(articles)
    assert len(merged) == 2
    assert dropped == 0


def test_case_and_whitespace_only_differences_merge():
    articles = [
        _article("a.example", "2026-09-07T02:00:00Z", 1.0, title="Chevron  Stays   IN Venezuela"),
        _article("b.example", "2026-09-07T01:00:00Z", 1.0, title="chevron stays in venezuela"),
    ]
    merged, dropped = merge_syndicated(articles)
    assert dropped == 1
    assert merged[0]["source"] == "b.example"


def test_fullwidth_title_merges_with_halfwidth():
    # 일본·중국 매체가 전각 영문을 쓰는 경우. NFKC가 같은 키로 접는다.
    articles = [
        _article("jp.example", "2026-09-07T02:00:00Z", 1.0, title="ＮＶＩＤＩＡ 決算"),
        _article("kr.example", "2026-09-07T01:00:00Z", 1.0, title="NVIDIA 決算"),
    ]
    merged, dropped = merge_syndicated(articles)
    assert dropped == 1


def test_empty_titles_are_never_merged():
    """**이 단언이 사고를 막는다.** GDELT 파싱이 제목을 못 뽑으면 `""`가 된다.

    빈 제목을 한 키로 묶으면 서로 무관한 기사가 통째로 한 건이 되고, 그 파티션의 기사
    대부분이 사라질 수 있다.
    """
    articles = [
        _article("a.example", "2026-09-07T01:00:00Z", 1.0, title=""),
        _article("b.example", "2026-09-07T02:00:00Z", 1.0, title=""),
        _article("c.example", "2026-09-07T03:00:00Z", 1.0, title="   "),
    ]
    merged, dropped = merge_syndicated(articles)
    assert len(merged) == 3
    assert dropped == 0


def test_merging_twice_changes_nothing():
    """멱등 — run_partition과 process_partition 양쪽에서 불러도 안전한 근거다."""
    once, first_dropped = merge_syndicated(_observed())
    twice, second_dropped = merge_syndicated(once)
    assert first_dropped == 2
    assert second_dropped == 0
    assert twice == once


def test_original_order_is_preserved():
    """군집화가 입력 순서에 의존할 수 있으므로 목록을 새로 정렬하지 않는다.

    그룹은 **처음 나타난 자리**에 대표를 놓는다. 아래에서 중복 그룹이 0번 자리에
    처음 나타났으므로, 대표(C)가 B보다 앞에 있어야 한다.
    """
    articles = [
        _article("a.example", "2026-09-07T03:00:00Z", 1.0),               # 그룹 첫 등장
        _article("b.example", "2026-09-07T02:00:00Z", 1.0, title="다른 기사"),
        _article("c.example", "2026-09-07T01:00:00Z", 1.0),               # 같은 그룹, 더 이름
    ]
    merged, dropped = merge_syndicated(articles)
    assert dropped == 1
    assert [a["source"] for a in merged] == ["c.example", "b.example"]


def test_empty_input():
    assert merge_syndicated([]) == ([], 0)


def test_normalize_title_handles_none():
    # 원천에 title 키가 없는 경우. 빈 키로 떨어져 병합 대상에서 빠진다.
    assert normalize_title(None) == ""
