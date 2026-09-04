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
    passes_filter,
    resolve_source_country,
)
from collector.news_rss import parse_entry

# ETL이 raw/news Parquet으로 내보내는 컬럼(jobs/etl_news.py의 select).
# attributed_date는 ETL이 만들고, url은 article_key로 정규화된다.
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
    rss = set(parse_entry({"link": "https://a.example/1", "title": "t"}, "mt"))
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


# ── 국가 판정 (T064, 007 오너 결정 2026-09-04) ────────────


def test_source_country_from_srclc():
    """srclc(번역 스트림의 원문 언어)가 1순위 — 도메인이 뭐든 상관없다."""
    assert resolve_source_country("kor", "x.com") == "kr"
    assert resolve_source_country("zho", "x.com") == "cn"
    assert resolve_source_country("jpn", "x.com") == "jp"
    assert resolve_source_country("deu", "x.com") == "de"


def test_source_country_falls_back_to_domain_tld():
    """srclc가 없으면(영어 원문) 도메인 ccTLD가 2순위."""
    assert resolve_source_country(None, "yna.co.kr") == "kr"
    assert resolve_source_country(None, "sueddeutsche.de") == "de"
    assert resolve_source_country(None, "reuters.com") == "us"  # 최종 기본값


def test_source_country_unmapped_language_defaults_to_us():
    """5개국 스코프 밖 언어(예: 스와힐리)는 도메인도 안 맞으면 us로 수렴한다."""
    assert resolve_source_country("swa", "example.com") == "us"


def test_parse_gkg_row_fills_source_country():
    """실제 파싱 경로에서도 같은 규칙이 적용된다."""
    assert parse_gkg_row(gkg_row())["source_country"] == "kr"  # 기본 픽스처 = srclc:kor
    assert parse_gkg_row(gkg_row(c25="", c3="yna.co.kr"))["source_country"] == "kr"
    assert parse_gkg_row(gkg_row(c25="", c3="reuters.com"))["source_country"] == "us"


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


# ── csv 한도 ─────────────────────────────────────────────


@pytest.mark.parametrize("size", [200_000])
def test_csv_field_limit_raised_for_gkg(size):
    """GKG의 V2GCAM·Extras는 기본 한도(131,072)를 넘는다. 임포트 시점에 올려두지
    않으면 실제 파일 첫 행에서 `_csv.Error`로 수집이 0건이 된다."""
    assert csv.field_size_limit() >= 10_000_000
    import io

    row = next(csv.reader(io.StringIO("a\t" + "x" * size + "\n"), delimiter="\t"))
    assert len(row[1]) == size
