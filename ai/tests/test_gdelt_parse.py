"""GDELT GKG 2.1 파싱·필터 (T024, FR-001·003).

전부 2026-09-01 하루치 실데이터(16슬롯 × 2스트림, 59,826행)에서 확인한 것들이다.
이 파일이 잡는 것은 조용한 유실이다 — 컬럼이 한 칸 밀리거나 키 하나가 빠지면
배치는 정상 종료하고 기사만 0건이 된다.
"""

import csv

import pytest

from collector.news_gdelt import (
    ECONOMIC_THEME_TAGS,
    parse_gkg_row,
    parse_region,
    parse_source_country,
    passes_filter,
)
from collector.news_rss import parse_entry

# ETL이 raw/news Parquet으로 내보내는 컬럼(jobs/etl_news.py의 select).
# attributed_date는 ETL이 만들고, url은 article_key로 정규화되며,
# country는 게이트가 붙인다(T064 — 파서가 아니라 수집 루프의 일).
ETL_REQUIRED = {
    "title", "summary", "source", "source_country",
    "published_at", "lang", "tone", "entities", "ingest_source",
}


def gkg_row(**over) -> list[str]:
    """GKG 2.1 한 행(27열 고정)."""
    row = [""] * 27
    row[0] = "20260901123000-1"
    row[1] = "20260901123000"          # V2.1DATE
    row[3] = "newspim.com"             # SourceCommonName
    row[4] = "https://newspim.com/a"   # DocumentIdentifier
    row[7] = "ECON_STOCKMARKET;TAX_FNCACT_PRESIDENT"  # V1Themes
    row[11] = "nvidia;samsung"         # V1Persons
    row[13] = "commerce department,GOV"  # V1Organizations
    row[14] = "Disney,555;Espn,259"    # V2EnhancedOrganizations ← tone이 아니다
    row[15] = "-2.5,1.0,3.5,4.5,22.9,1.2,15"  # V1.5Tone
    row[25] = "srclc:kor;eng:Microsoft"  # V2.1TranslationInfo
    row[26] = "<PAGE_TITLE>&#xC0BC;&#xC131;&#xC804;&#xC790;</PAGE_TITLE>"  # V2ExtrasXML
    for idx, value in over.items():
        row[int(idx.removeprefix("c"))] = value
    return row


# ── 스키마 ───────────────────────────────────────────────


def test_gdelt_and_rss_emit_the_same_keys():
    """두 수집기의 키 집합이 어긋나면 ETL의 select가 깨지거나 컬럼이 NULL이 된다."""
    gdelt = set(parse_gkg_row(gkg_row()))
    rss = set(
        parse_entry(
            {"link": "https://a.example/1", "title": "t",
             "published_parsed": (2026, 9, 4, 2, 45, 0, 0, 0, 0)},
            "mt",
        )
    )
    assert ETL_REQUIRED <= gdelt, f"GDELT 누락: {sorted(ETL_REQUIRED - gdelt)}"
    assert ETL_REQUIRED <= rss, f"RSS 누락: {sorted(ETL_REQUIRED - rss)}"


def test_lang_is_never_null():
    """ETL이 `lang IS NOT NULL`로 거른다 — NULL이면 그 기사는 통째로 사라진다."""
    assert parse_gkg_row(gkg_row())["lang"] == "ko"
    assert parse_gkg_row(gkg_row(c25=""))["lang"] == "en"  # 번역 정보 없음 = 영어 스트림
    assert parse_gkg_row(gkg_row(c25="srclc:swa"))["lang"] == "swa"  # 목록 밖도 흘린다


def test_published_at_comes_from_date_column():
    """FR-004 거래일 귀속의 입력. 없으면 UDF가 None에서 죽는다."""
    assert parse_gkg_row(gkg_row())["published_at"].startswith("2026-09-01T12:30:00")
    assert parse_gkg_row(gkg_row(c1="")) is None
    assert parse_gkg_row(gkg_row(c1="not-a-date")) is None


def test_short_row_rejected():
    assert parse_gkg_row(gkg_row()[:16]) is None


# ── 컬럼 인덱스 ──────────────────────────────────────────


def test_tone_reads_v15tone_not_v2organizations():
    """row[14]는 V2EnhancedOrganizations다. 거기서 톤을 읽으면 항상 None이 된다
    (실데이터 59,826행 전부에서 float 파싱 실패)."""
    assert parse_gkg_row(gkg_row())["tone"] == -2.5


def test_tone_none_when_unparseable():
    assert parse_gkg_row(gkg_row(c15="abc"))["tone"] is None


def test_title_extracted_and_html_unescaped():
    """PAGE_TITLE은 HTML 엔티티로 온다(실데이터 57.1%). 디코딩하지 않으면
    한국어 별칭이 하나도 걸리지 않는다."""
    assert parse_gkg_row(gkg_row())["title"] == "삼성전자"
    doubled = "<PAGE_TITLE>&amp;#xC0BC;&amp;#xC131;</PAGE_TITLE>"
    assert parse_gkg_row(gkg_row(c26=doubled))["title"] == "삼성"
    assert parse_gkg_row(gkg_row(c26="<X/>"))["title"] == ""


def test_entities_from_v1_persons_and_organizations():
    entities = parse_gkg_row(gkg_row())["entities"]
    assert "nvidia" in entities and "commerce department" in entities
    assert "Disney" not in entities  # row[14]는 쓰지 않는다


# ── 필터 ─────────────────────────────────────────────────


def test_taxonomy_tags_alone_do_not_pass():
    """`TAX_`는 세금이 아니라 GDELT의 taxonomy 접두사다. 부분 문자열로 보던
    이전 필터는 이것만으로 하루치의 84.2%를 통과시켰다."""
    only_taxonomy = "TAX_FNCACT_PRESIDENT;TAX_WORLDMAMMALS_HUMAN;TAX_FNCACT_POLICE"
    assert not passes_filter(only_taxonomy, "x.com", set())


def test_economic_tag_passes():
    assert passes_filter("ECON_STOCKMARKET;TAX_FNCACT_MAN", "x.com", set())
    assert passes_filter("ENV_OIL;CRISISLEX_C03", "x.com", set())


def test_tag_boundary_not_substring():
    """`MARKET`은 태그 전체와 같을 때만 통과한다 — SUPERMARKET에 걸리면 안 된다."""
    assert "MARKET" in ECONOMIC_THEME_TAGS
    assert not passes_filter("TAX_FNCACT_SUPERMARKET_OWNER", "x.com", set())
    assert passes_filter("MARKET", "x.com", set())


def test_blacklisted_domain_rejected_regardless_of_themes():
    assert not passes_filter("ECON_STOCKMARKET", "spam.com", {"spam.com"})


def test_non_economic_row_rejected():
    assert not passes_filter("SOC_POINTSOFINTEREST;LEADER", "x.com", set())


# ── 국가 판정 입력 (T064) ────────────────────────────────


def test_region_from_first_location():
    """V1Locations 첫 위치의 국가 코드는 **FIPS 10-4**다 — ISO가 아니다.
    FIPS `CH`는 중국이고 스위스가 아니며, 한국은 `KR`이 아니라 `KS`다."""
    assert parse_region("1#South Korea#KS#KS#37#127#KS") == "kr"
    assert parse_region("1#China#CH#CH#35#105#CH") == "cn"      # 스위스 아님
    assert parse_region("1#Japan#JA#JA#36#138#JA") == "jp"
    assert parse_region("1#Germany#GM#GM#51#9#GM") == "de"
    assert parse_region("1#United States#US#US#38#-97#US") == "us"


def test_region_prefers_the_earliest_of_our_countries():
    """등장 순서는 그대로 존중한다 — GDELT가 본문 등장 순으로 싣는다."""
    assert parse_region("1#Japan#JA#JA#36#138#JA;1#United States#US#US#38#-97#US") == "jp"


def test_region_scans_past_countries_we_do_not_serve():
    """첫 위치가 5개국 밖이어도 뒤를 훑는다 (S15P21E103-206).

    예전에는 여기서 판정을 포기하고 3순위(매체 국적)로 내려갔다. 실측에서 게이트를
    통과한 GDELT 기사의 **19.2%**가 이 경우였고, 살아난 국가가 us 35 · cn 18 · jp 12로
    ①(종목 시장)이 구조적으로 못 만드는 cn·jp에 이득이 갔다.

    비교 대상은 "정확한 답"이 아니라 매체 국적이다 — 기사가 일본을 말하고 있는데도
    매체 도메인이 `.com`이라는 이유로 미국으로 가던 것을 막는다.
    """
    assert parse_region("1#India#IN#IN#20#77#IN;4#Tokyo, Japan#JA#JA40#35#139#-246227") == "jp"
    assert parse_region("1#Brazil#BR#BR#-10#-55#BR;1#France#FR#FR#46#2#FR;"
                        "1#China#CH#CH#35#105#CH") == "cn"


def test_region_still_none_when_no_location_is_ours():
    """훑어도 5개국이 하나도 없으면 None이다 — 없는 답을 만들지 않는다."""
    assert parse_region("1#India#IN#IN#20#77#IN;1#Brazil#BR#BR#-10#-55#BR") is None


def test_region_skips_malformed_fields_without_giving_up():
    """망가진 항목 하나가 뒤의 멀쩡한 위치를 가리지 않는다."""
    assert parse_region("garbage;1#Germany#GM#GM#51#9#GM") == "de"
    assert parse_region("1##;;1#South Korea#KS#KS#37#127#KS") == "kr"


def test_region_none_for_outside_and_malformed():
    assert parse_region("1#North Korea#KN#KN#40#127#KN") is None  # KN은 북한 — kr 아님
    assert parse_region("1#India#IN#IN#20#77#IN") is None         # 우리 5개국 밖
    assert parse_region("") is None
    assert parse_region("garbage") is None


def test_source_country_prefers_language():
    assert parse_source_country("reuters.com", "ko") == "kr"
    assert parse_source_country("example.com", "zh") == "cn"
    assert parse_source_country("example.com", "ja") == "jp"


def test_source_country_falls_back_to_tld():
    assert parse_source_country("hani.co.kr", "en") == "kr"
    assert parse_source_country("sina.com.cn", "en") == "cn"


def test_source_country_english_defaults_to_us_unless_foreign_tld():
    """`.com`은 어디서나 쓴다 — 알려진 외국 TLD가 아니면 미국으로 본다(거친 규칙)."""
    assert parse_source_country("cnbc.com", "en") == "us"
    assert parse_source_country("bbc.co.uk", "en") is None
    assert parse_source_country("abc.net.au", "en") is None


def test_source_country_none_for_unwatched_language():
    assert parse_source_country("example.com", "es") is None


def test_parsed_row_carries_country_inputs():
    parsed = parse_gkg_row(gkg_row(c9="1#South Korea#KS#KS#37#127#KS"))
    assert parsed["region"] == "kr"
    assert parsed["source_country"] == "kr"  # srclc:kor
    assert "country" not in parsed  # 판정은 게이트가 한다 — 파서의 일이 아니다


# ── csv 한도 ─────────────────────────────────────────────


@pytest.mark.parametrize("size", [200_000])
def test_csv_field_limit_raised_for_gkg(size):
    """GKG의 V2GCAM·Extras는 기본 한도(131,072)를 넘는다. 임포트 시점에 올려두지
    않으면 실제 파일 첫 행에서 `_csv.Error`로 수집이 0건이 된다."""
    assert csv.field_size_limit() >= 10_000_000
    import io

    row = next(csv.reader(io.StringIO("a\t" + "x" * size + "\n"), delimiter="\t"))
    assert len(row[1]) == size
