"""S15P21E103-185 — RSS 요약의 HTML 태그를 벗긴다.

`-181` 코드리뷰가 짚었다. 엔티티를 푼다고 HTML 요약이 일반 텍스트가 되지는 않는다.
2026-09-09 확정 6피드 540건을 실측하니 요약 200건(37%)이 태그로 시작했다 — 머니투데이와
뉴시스는 100건 전부. 그 문자열이 키워드 후보 추출과 임베딩 입력으로 그대로 들어갔다.

`feedparser`가 `text/html`이라고 표시한 값만 벗긴다. 표준 라이브러리 `html.parser`를 쓴다.
"""

from datetime import UTC, datetime

from collector.news_rss import parse_entry

PUBLISHED = datetime(2026, 9, 9, 14, 17, tzinfo=UTC).utctimetuple()

# 실측 그대로. 머니투데이는 요약이 썸네일 표로 시작하고 제목도 text/html이다.
MT_TEXT = (
    "프로축구 K리그1 부천FC 신인 성예건이 K리그 데뷔 두 달 만에 "
    "'이달의 영플레이어 상'을 거머쥐었다."
)
MT_SUMMARY = (
    '<table align="left" border="0" cellspacing="5" width="10"><tr><td>'
    '<img src="https://thumb.mt.co.kr/06/2026/09/2026090914171536459_1.jpg" />'
    "</td></tr></table> 프로축구 K리그1 부천FC 신인 성예건이 K리그 데뷔 두 달 만에 "
    "&#039;이달의 영플레이어 상&#039;을 거머쥐었다."
)
NEWSIS_TEXT = "[세종=뉴시스]이수정 기자 = 정부가 2040년 석탄발전 전면 폐지를 반영하기로 했다."
NEWSIS_SUMMARY = (
    '<p><img src="https://image.newsis.com/2019/12/10/NISI20191210_0015885274_web.jpg'
    '?rnd=20191210155551" /></p><br />'
    "[세종=뉴시스]이수정 기자 = 정부가 2040년 석탄발전 전면 폐지를 반영하기로 했다."
)


def _entry(title: str, summary: str | None = "", *, title_type=None, summary_type=None) -> dict:
    entry = {
        "link": "https://news.mt.co.kr/mtview.php?no=2026090901",
        "title": title,
        "summary": summary,
        "published_parsed": PUBLISHED,
    }
    if title_type:
        entry["title_detail"] = {"type": title_type}
    if summary_type:
        entry["summary_detail"] = {"type": summary_type}
    return entry


def _record(**kw) -> dict:
    record = parse_entry(_entry(**kw), "mt")
    assert record is not None
    return record


# ── 잡으려던 것 ──────────────────────────────────────────────────────────


def test_moneytoday_thumbnail_wrapper_is_gone():
    """**이 단언이 그 결함을 지킨다.** 실측 표본 그대로다."""
    summary = _record(title="제목", summary=MT_SUMMARY, summary_type="text/html")["summary"]

    assert summary == MT_TEXT
    assert "<" not in summary and "thumb.mt.co.kr" not in summary


def test_newsis_image_paragraph_is_gone():
    summary = _record(title="제목", summary=NEWSIS_SUMMARY, summary_type="text/html")["summary"]

    assert summary == NEWSIS_TEXT


def test_html_typed_title_is_handled_the_same_way():
    """머니투데이는 제목도 text/html이다 — `-181`에서 본 엔티티가 여기서 나왔다."""
    title = _record(title="&#039;김지찬 AG 차출&#039; 박승규 &quot;당연한 선발은 없다&quot;",
                    title_type="text/html")["title"]

    assert title == "'김지찬 AG 차출' 박승규 \"당연한 선발은 없다\""


# ── 지켜야 하는 것 ───────────────────────────────────────────────────────


def test_entities_are_unwrapped_exactly_once_in_html_too():
    """`-181`의 규칙이 그대로다. 연합의 `E&amp;amp;S`는 원천이 두 겹으로 감싼 것이고 우리는
    한 겹만 푼다 — 실측에서 그렇게 왔다."""
    summary = _record(title="제목", summary="SK이노베이션 E&amp;amp;S가 지원에 나선다",
                      summary_type="text/html")["summary"]

    assert summary == "SK이노베이션 E&amp;S가 지원에 나선다"


def test_a_tag_written_as_entities_stays_as_text():
    """**정규식으로 벗기면 안 되는 이유.** `&lt;b&gt;`는 원문이 글자로 보여주려던 것이다.
    엔티티를 먼저 풀고 태그를 벗기면 이것이 사라진다."""
    summary = _record(title="제목", summary="본문에 &lt;b&gt; 태그를 그대로 적었다",
                      summary_type="text/html")["summary"]

    assert summary == "본문에 <b> 태그를 그대로 적었다"


def test_plain_text_with_angle_bracket_is_untouched():
    """형식 표시가 text/plain이면 `<`는 글자다. 벗기지 않는다."""
    record = _record(title="제목", summary="금리 2% < 물가 3%", summary_type="text/plain")

    assert record["summary"] == "금리 2% < 물가 3%"


def test_entry_without_type_keeps_the_old_behaviour():
    """`_detail`이 없으면 `-181` 그대로 — 엔티티만 한 번 풀고 태그는 건드리지 않는다.
    `test_rss_unescape.py`의 단언들이 이 경로를 지킨다."""
    record = _record(title="&quot;인용&quot;", summary="<p>그대로</p>")

    assert record["title"] == '"인용"'
    assert record["summary"] == "<p>그대로</p>"


def test_whitespace_left_by_tags_is_collapsed():
    """태그 사이의 줄바꿈·연속 공백은 한 칸으로. 키워드 토크나이저에 빈 토큰을 주지 않는다."""
    summary = _record(title="제목", summary="<p>첫 문단</p>\n\n<p>둘째   문단</p>",
                      summary_type="text/html")["summary"]

    assert summary == "첫 문단 둘째 문단"


def test_inline_tags_do_not_split_a_word():
    """**이 반례가 1회차 리뷰의 Hard였다.** 글자 조각을 공백으로 이어 붙이면 `삼성<b>전자</b>`가
    `삼성 전자`가 된다 — 원문 변경이고 키워드 후보와 제목 검색에 들어간다."""
    summary = _record(title="제목", summary="<b>삼성</b>전자, <em>3분기</em> 실적 발표",
                      summary_type="text/html")["summary"]

    assert summary == "삼성전자, 3분기 실적 발표"


def test_block_tags_do_separate_words():
    """문단·줄바꿈은 원문에도 경계가 있다 — 그 자리에서는 공백을 넣어야 두 문장이 붙지 않는다."""
    summary = _record(title="제목", summary="<p>첫 문장.</p><p>둘째 문장.</p>셋째<br />넷째",
                      summary_type="text/html")["summary"]

    assert summary == "첫 문장. 둘째 문장. 셋째 넷째"

    # 정의 목록·표 제목도 경계다 (코드리뷰 2회차) — 없으면 `삼성전자실적 발표`가 된다
    markup = "<caption>실적</caption><dl><dt>삼성전자</dt><dd>실적 발표</dd></dl>"
    summary = _record(title="제목", summary=markup, summary_type="text/html")["summary"]
    assert summary == "실적 삼성전자 실적 발표"


def test_a_title_that_is_only_tags_drops_the_entry():
    """**1회차 리뷰의 둘째 Hard.** 제목 유무를 원문으로 검사하면 태그만 있는 text/html 제목이
    빈 문자열로 발행된다. 변환한 결과로 검사한다."""
    entry = _entry(title="<p><img src='x.jpg' /></p>", summary="정상 요약",
                   title_type="text/html", summary_type="text/html")

    assert parse_entry(entry, "mt") is None

    # 공백만 남는 제목도 같다
    entry = _entry(title="<p> </p>", title_type="text/html")
    assert parse_entry(entry, "mt") is None


def test_malformed_html_does_not_swallow_the_text():
    """**닫히지 않은 따옴표는 파서가 통째로 삼킨다** — 3.12 실측에서 글자 0개, 예외 없음.

    그때만 태그 정규식으로 물러난다. 요약이 빈 문자열이 되어 임베딩 입력이 제목만 남는 것보다
    낫다. 정규식이 첫 선택이 아닌 이유는 `test_a_tag_written_as_entities_stays_as_text`다.
    """
    summary = _record(title="제목", summary='<p><a href="x>깨진 링크</a> E&amp;amp;S 남은 글자',
                      summary_type="text/html")["summary"]

    # 복구된 본문 전체가 있어야 하고(코드리뷰 1회차), 물러난 경로에서도 엔티티는 한 겹만 풀린다
    assert summary == "깨진 링크 E&amp;S 남은 글자"


def test_unclosed_tag_still_yields_its_text():
    """열림만 있는 태그는 파서가 글자를 그대로 낸다 — 물러날 필요가 없는 경우."""
    record = _record(title="제목", summary="<p>열림만 남은 글자", summary_type="text/html")

    assert record["summary"] == "열림만 남은 글자"


def test_html_typed_none_summary_is_empty():
    record = _record(title="제목", summary=None, summary_type="text/html")

    assert record["summary"] == ""
