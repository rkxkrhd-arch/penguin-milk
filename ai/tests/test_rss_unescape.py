"""S15P21E103-181 — 국내 RSS 제목의 HTML 엔티티를 푼다.

2026-09-09 토픽 레포트 화면에서 관측했다. 국내 기사 제목이 이렇게 나왔다.

    &#039;김지찬 AG 차출→대체 1순위&#039; 박승규 &quot;당연한 선발은 없다…&quot;

`news_gdelt.py`는 PAGE_TITLE을 두 번 풀고 있었는데 RSS 경로에는 그 처리가 아예 없었다.
화면만의 문제가 아니다 — 이 문자열이 키워드 후보 추출과 임베딩 입력으로 들어가고,
006 검색은 제목을 2순위 매칭 대상으로 삼는다.
"""

from datetime import UTC, datetime

from collector.news_rss import parse_entry

# feedparser가 주는 struct_time. 값 자체는 이 테스트와 무관하지만 없으면 엔트리가 버려진다.
PUBLISHED = datetime(2026, 9, 9, 1, 21, tzinfo=UTC).utctimetuple()


def _entry(title: str, summary: str = "") -> dict:
    return {
        "link": "https://news.mt.co.kr/mtview.php?no=2026090901",
        "title": title,
        "summary": summary,
        "published_parsed": PUBLISHED,
    }


def test_observed_title_comes_out_readable():
    """화면에서 본 제목 그대로를 넣고 사람이 읽는 형태로 나오는지 본다."""
    raw = "&#039;김지찬 AG 차출→대체 1순위&#039; 박승규 &quot;당연한 선발은 없다&quot;"
    record = parse_entry(_entry(raw), "mt")

    assert record is not None
    assert record["title"] == "'김지찬 AG 차출→대체 1순위' 박승규 \"당연한 선발은 없다\""


def test_summary_is_unescaped_too():
    """요약은 화면에 안 쓰이지만 `embed.article_text`가 제목과 이어 붙여 임베딩에 넣는다."""
    record = parse_entry(_entry("제목", "&quot;인용&quot;이 섞인 요약"), "mt")

    assert record is not None
    assert record["summary"] == '"인용"이 섞인 요약'


def test_named_and_numeric_entities_both():
    # `&quot;`(이름)와 `&#039;`(숫자) 두 형태가 한 제목에 섞여 온다.
    record = parse_entry(_entry("&quot;3달 동안 못 이겨&quot;악몽의 89일&#039; 끝낸 류현진"), "mt")

    assert record is not None
    assert record["title"] == "\"3달 동안 못 이겨\"악몽의 89일' 끝낸 류현진"


def test_ampersand_survives():
    """`&amp;`는 `&`가 되어야 한다 — 한 번 푸는 것의 정의다."""
    record = parse_entry(_entry("AT&amp;T 3분기 실적"), "mt")

    assert record is not None
    assert record["title"] == "AT&T 3분기 실적"


def test_only_one_level_is_unwrapped():
    """**이 단언이 GDELT 방식을 복사하는 것을 막는다.**

    `news_gdelt.py`는 `html.unescape`를 두 번 부른다. 그쪽은 GKG의 PAGE_TITLE이 이중
    인코딩이라 맞는 처리다. 이쪽은 **`feedparser`를 통과한 결과에 한 겹이 남아 있었다** —
    관측된 값이 `&#039;`이지 `&amp;#039;`가 아니었다. 원천 RSS가 한 겹이라는 뜻이
    아니라 우리가 받는 자리에서 한 겹이라는 뜻이다(코드리뷰 2026-09-09).

    두 번 풀면 아래 입력이 `"오늘"`이 되어, **엔티티를 글자 그대로 보여주려던 원문의
    의도를 먹는다.** 원천이 감싼 횟수만큼만 푼다.
    """
    record = parse_entry(_entry("&amp;quot;오늘&amp;quot; 표기법"), "mt")

    assert record is not None
    assert record["title"] == "&quot;오늘&quot; 표기법"


def test_plain_title_is_untouched():
    # 엔티티가 없는 제목이 대부분이다. 그것들이 변형되지 않아야 한다.
    plain = "박승규 데뷔 첫 10홈런 터졌다! 삼성, KIA 막판 추격 따돌리고 3연승 질주"
    record = parse_entry(_entry(plain), "mt")

    assert record is not None
    assert record["title"] == plain


def test_entry_without_title_is_still_dropped():
    """푸는 처리를 넣으면서 기존 판정이 깨지지 않았는지 본다."""
    assert parse_entry({"link": "https://a.example/1", "published_parsed": PUBLISHED}, "mt") is None


def test_published_at_is_unchanged():
    """이 수정이 손대지 않은 필드다. 같은 함수를 고쳤으므로 함께 확인한다.

    기대값을 구현과 같은 식(`fromtimestamp(timegm(...))`)으로 만들지 않는다. 그러면
    변환식이 통째로 틀려도 양쪽이 같이 틀려 통과한다(코드리뷰 2026-09-09). 확정 문자열로
    비교해야 그 식 자체를 검사한다.
    """
    record = parse_entry(_entry("제목"), "mt")

    assert record is not None
    assert record["published_at"] == "2026-09-09T01:21:00+00:00"


def test_summary_none_does_not_kill_the_feed():
    """`summary` 키가 있고 값이 `None`이면 예전 코드가 `TypeError`로 죽었다.

    `entry.get("summary", "")`의 기본값은 **키가 없을 때만** 적용된다. 값이 `None`이면
    그대로 흘러와 `html.unescape(None)`이 터지고, 수집기가 그 자리에서 멈춰 그날 그 매체
    기사가 통째로 빠진다.

    `feedparser`가 실제로 이 값을 내는지는 확인하지 못했다(코드리뷰 2026-09-09). 그래도
    막는 비용이 한 줄이라 넣었고, 이 단언이 그 방어를 지킨다.
    """
    entry = _entry("제목")
    entry["summary"] = None

    record = parse_entry(entry, "mt")

    assert record is not None
    assert record["summary"] == ""


def test_missing_summary_key_is_empty():
    """키가 아예 없는 경우. 실측으로 확인한 정상 경로다 — 요약 없는 RSS 항목이 그렇다."""
    entry = _entry("제목")
    del entry["summary"]

    record = parse_entry(entry, "mt")

    assert record is not None
    assert record["summary"] == ""
