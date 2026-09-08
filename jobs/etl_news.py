"""Spark ETL — `ingest.news` 누적 → `raw/news` Parquet (T026, FR-003·004·005).

`spark-submit --master yarn jobs/etl_news.py --date 2026-08-28` (008 R7, spark-client 컨테이너).
로컬에는 PySpark가 없어 이 잡 자체는 이 환경에서 실행·검증할 수 없다 — 순수 로직
(거래일 귀속 판정)은 아래 `attribute_trading_day`로 분리해 두어 이 함수만이라도 별도
파이썬 프로세스에서 임포트·확인할 수 있게 했다(§완료 보고에서 미검증으로 표시).

파이프라인:
  1. Kafka `ingest.news` 원시 레코드(GDELT·RSS 혼합, 그날치 누적분) 읽기
  2. 소스별 필터는 수집기 단계(FR-003, T024·T025)에서 이미 적용됨 — 여기서는 재검증 없음
  3. `common.urlnorm.normalize`로 URL 정규화 → 동일 URL 병합(FR-005, 그룹 내 대표 1건)
  4. 거래일 귀속(FR-004) — market_calendar 기준으로 발행 시각을 해당 거래일에 배정.
     `published_at`은 두 수집기 모두 ISO 8601 UTC 문자열 계약(`parse_published_at`이
     이 계약에만 기댄다) — Spark가 JSON에서 string으로 읽으므로 UDF 안에서 직접 판다
  5. `raw/news/country={CC}/date={YYYY-MM-DD}` Parquet + `_SUCCESS`(contracts/parquet-layout.md)
"""

import argparse
# `datetime.UTC`(3.11+) 대신 `timezone.utc`를 쓴다 — 이 파일만 `spark-client`
# 컨테이너에서 돌고 그 이미지의 파이썬이 3.10이다(다른 007 컨테이너는 3.12).
# 둘은 같은 객체이고 이쪽이 두 버전에서 다 돈다. 이미지 정렬은 008 T062.
from datetime import date, datetime, timedelta, timezone

# 열람 전용국(cn·jp·de)은 자체 거래일 캘린더가 없다(001 schema market_calendar은 KR·US만) —
# 미국 캘린더를 대리로 쓴다. 스펙이 명시하지 않은 지점이라 007 오너 확인 대상으로 남긴다.
COUNTRY_MARKET = {"kr": "KR", "us": "US", "cn": "US", "jp": "US", "de": "US"}
# 기사가 어느 국가 파티션으로 가는지는 **수집기가 정한다**(T064, batch/relevance.decide_country).
# 여기서는 그 값으로 나누기만 한다 — 판정 규칙이 두 군데 있으면 반드시 어긋난다.


def attribute_trading_day(
    published_at: datetime,
    country: str,
    trading_days: set[date],
    closes: dict[date, int] | None = None,
) -> date:
    """장 마감 후·주말·공휴일 발행 기사를 다음 거래일에 귀속한다(FR-004).

    `trading_days`·`closes`는 그 country의 market 것을 **호출자가 골라** 넘긴다
    (`COUNTRY_MARKET`). 이 함수는 순수 함수로 남는다.

    `closes`: 거래일 → 장 마감 **에폭 초**. 초로 받는 이유는 Spark JDBC가 TIMESTAMPTZ를
    세션 타임존 기준 naive datetime으로 돌려주기 때문이다 — aware인 `published_at`과
    비교하면 TypeError로 태스크가 죽고, 세션 타임존이 서버 설정에 따라 달라져 결과도
    흔들린다. 에폭 초는 두 문제가 다 없다(호출자가 `unix_timestamp`로 뽑는다).

    **마감 시각 자체는 다음 거래일이다**(반개구간) — 003 `MarketHours`가 주문 마감을
    같은 규칙으로 판정하므로 여기서도 맞춘다.

    `closes`가 없거나 그 날짜가 비면 날짜만 보고 판정한다 — 캘린더 결손에서 기사를
    통째로 잃는 것보다 낫다.
    """
    closes = closes or {}
    published_ts = published_at.timestamp()
    d = published_at.date()
    # 최대 14일 탐색 — 연휴가 그보다 길게 이어지는 시장은 없다고 가정(휴장 이례치는
    # market_calendar 데이터 결손으로 보고 다음 배치 재처리에 맡긴다)
    for _ in range(14):
        if d in trading_days:
            close_ts = closes.get(d)
            if close_ts is None or published_ts < close_ts:
                return d
        d += timedelta(days=1)
    return d  # 캘린더 결손 — 원 귀속일 다음날 그대로 반환(다음 배치가 정정)


def dedup_key(url: str) -> str:
    """정규화 URL — GDELT·RSS 중복 병합의 유일한 키(FR-005)."""
    from common.urlnorm import normalize

    return normalize(url)


def parse_published_at(raw: str) -> datetime:
    """Kafka JSON의 `published_at`(ISO 8601 UTC 문자열, 두 수집기 공통 포맷) → datetime.

    Spark의 JSON 스키마 추론이 이 컬럼을 string으로 잡아서(2026-09-04 실측 —
    `attribute_trading_day`에 문자열이 그대로 들어가 `'str' object has no
    attribute 'date'`로 stage 7이 죽었다) UDF 안에서 직접 파싱해야 한다.
    `F.to_timestamp`는 오프셋 포함 ISO 문자열을 세션 시간대로 잘못 해석할 수 있어
    쓰지 않는다 — 이쪽이 정확하고, GDELT·RSS 둘 다 이 포맷으로 낸다는 계약에만 기댄다.
    """
    return datetime.fromisoformat(raw)


def jdbc_options(pg_dsn: str) -> dict:
    """psycopg DSN → Spark JDBC 옵션(url·user·password·driver).

    `PG_DSN`은 파이썬 드라이버 형식(`postgresql://user:pass@host:port/db`)이고 Spark는
    `jdbc:postgresql://host:port/db` + 자격증명 분리를 요구한다. 접속 정보를 두 벌로
    두면 반드시 어긋나므로 **하나에서 변환한다.**

    이 함수가 없던 동안 `spark.read.jdbc(url=None, ...)`이 그대로 남아 있었고,
    그대로 실행하면 첫 파티션에서 죽는다(2026-09-03 발견).
    """
    from urllib.parse import unquote, urlparse

    if not pg_dsn:
        raise ValueError("PG_DSN 없음 — market_calendar를 읽을 수 없다(FR-004 거래일 귀속)")
    parsed = urlparse(pg_dsn)
    if not parsed.hostname or not parsed.path.lstrip("/"):
        raise ValueError(f"PG_DSN 형식이 아니다: 호스트·DB가 없다 ({pg_dsn.split('@')[-1]})")
    port = parsed.port or 5432
    return {
        "url": f"jdbc:postgresql://{parsed.hostname}:{port}{parsed.path}",
        "user": unquote(parsed.username or ""),
        "password": unquote(parsed.password or ""),
        "driver": "org.postgresql.Driver",
    }


def _demo() -> None:
    """자체 점검 — 거래일 귀속·URL 병합 키·JDBC 변환(PySpark 없이 도는 순수 로직만)."""
    trading = {date(2026, 8, 28), date(2026, 8, 31)}  # 금·월만 거래일(주말 낀 3일 연휴 흉내)
    friday = datetime(2026, 8, 28, 10, 0, tzinfo=timezone.utc)
    assert attribute_trading_day(friday, "kr", trading) == date(2026, 8, 28)  # 거래일 당일
    saturday_night = datetime(2026, 8, 29, 23, 0, tzinfo=timezone.utc)
    assert attribute_trading_day(saturday_night, "kr", trading) == date(2026, 8, 31)  # 다음 거래일

    # 장 마감 후 — FR-004의 나머지 절반. `closes` 없이 부르면 위 두 줄처럼 날짜만 본다
    # (캘린더 결손 대비 하위 호환).
    kr_close = {  # KR 마감 06:30 UTC = 15:30 KST
        d: int(datetime(d.year, d.month, d.day, 6, 30, tzinfo=timezone.utc).timestamp())
        for d in trading
    }
    assert attribute_trading_day(
        datetime(2026, 8, 28, 5, 0, tzinfo=timezone.utc), "kr", trading, kr_close
    ) == date(2026, 8, 28)  # 마감 전 → 당일
    assert attribute_trading_day(
        datetime(2026, 8, 28, 10, 0, tzinfo=timezone.utc), "kr", trading, kr_close
    ) == date(2026, 8, 31)  # 마감 후 → 다음 거래일
    assert attribute_trading_day(
        datetime(2026, 8, 28, 6, 30, tzinfo=timezone.utc), "kr", trading, kr_close
    ) == date(2026, 8, 31)  # 마감 정각은 다음 거래일(반개구간, 003 MarketHours와 동일)

    assert dedup_key("https://a.example/x?utm=1") == dedup_key("https://a.example/x?utm=2")

    assert parse_published_at("2026-09-04T02:45:00+00:00") == datetime(
        2026, 9, 4, 2, 45, tzinfo=timezone.utc
    )

    opts = jdbc_options("postgresql://pm:se%40cret@postgres:5432/penguinmilk")
    assert opts["url"] == "jdbc:postgresql://postgres:5432/penguinmilk"
    assert opts["user"] == "pm"
    assert opts["password"] == "se@cret"  # 퍼센트 인코딩 복원 — 안 하면 인증이 조용히 실패
    assert jdbc_options("postgresql://pm:x@postgres/penguinmilk")["url"].endswith(":5432/penguinmilk")
    for bad in ("", "postgresql://postgres:5432", "not-a-dsn"):
        try:
            jdbc_options(bad)
        except ValueError:
            pass
        else:
            raise AssertionError(f"거절했어야 한다: {bad!r}")


def run(spark, date_str: str, kafka_bootstrap: str, warehouse_root: str, pg_dsn: str) -> None:
    from pyspark.sql import functions as F
    from pyspark.sql.types import StringType

    jdbc = jdbc_options(pg_dsn)
    # market_calendar는 국가별 루프 밖에서 **한 번만** 읽는다 — 5개국이 같은 테이블을
    # 보는데 파티션마다 다시 읽으면 JDBC 왕복이 5배가 된다.
    calendar = (
        spark.read.format("jdbc")
        .options(**jdbc, dbtable="market_calendar")
        .load()
        .filter(F.col("is_trading_day"))
        # `close_at`은 에폭 초로 뽑는다 — 이유는 `attribute_trading_day` 주석에 있다
        # (세션 타임존에 따라 naive/aware가 갈려 UDF가 죽는다).
        .select("market", "cal_date", F.unix_timestamp("close_at").alias("close_ts"))
        .collect()
    )
    trading_by_market: dict[str, set] = {}
    closes_by_market: dict[str, dict] = {}
    for row in calendar:
        trading_by_market.setdefault(row.market, set()).add(row.cal_date)
        if row.close_ts is not None:
            closes_by_market.setdefault(row.market, {})[row.cal_date] = row.close_ts

    normalize_udf = F.udf(dedup_key, StringType())

    raw = (
        spark.read.format("kafka")
        .option("kafka.bootstrap.servers", kafka_bootstrap)
        .option("subscribe", "ingest.news")
        .option("startingOffsets", "earliest")
        .load()
    )
    parsed = spark.read.json(raw.selectExpr("CAST(value AS STRING) as json").rdd.map(
        lambda r: r.json
    ))
    parsed = parsed.withColumn("article_key", normalize_udf(F.col("url")))

    # FR-005 — 같은 article_key는 한 번만. GDELT·RSS 둘 다 온 경우 개체명이 더 풍부한
    # GDELT 쪽을 대표로 남긴다(entities 배열 길이 내림차순, 동률이면 먼저 온 것).
    from pyspark.sql import Window

    window = Window.partitionBy("article_key").orderBy(F.size("entities").desc())
    deduped = (
        parsed.withColumn("rn", F.row_number().over(window))
        .filter(F.col("rn") == 1)
        .drop("rn")
    )

    for country, market in COUNTRY_MARKET.items():
        trading_days = trading_by_market.get(market, set())
        closes = closes_by_market.get(market, {})
        if not trading_days:
            raise ValueError(
                f"market_calendar에 {market} 거래일이 없다 — collector-batch의 "
                f"calendar 적재가 먼저다(FR-004)"
            )
        # `.isoformat()`로 `str`을 돌려준다. `attribute_trading_day`는 `date`를 반환하는데
        # `StringType()` UDF에 `date`를 그대로 흘리면 PySpark가 `str(date)`가 아니라
        # `java.util.GregorianCalendar[...]`의 repr을 담는다 — `== date_str` 비교가 영영
        # 안 맞아 `country_df`가 매번 비고, ETL이 `raw/news`를 한 줄도 못 쓴 채 exit 0 한다
        # (2026-09-06 백필 첫 실행에서 5개국·3일 전부 산출물 0으로 드러났다). 파티션 경로가
        # `date=YYYY-MM-DD`이고 하류 필터도 문자열이라 여기서 문자열로 맞춘다.
        attribute = F.udf(
            lambda ts, _country=country, _days=trading_days, _closes=closes: (
                attribute_trading_day(
                    parse_published_at(ts), _country, _days, _closes
                ).isoformat()
            ),
            StringType(),
        )

        # 국가는 수집기가 정해 `country` 필드에 실어 보낸다 (T064 — 매핑된 시장 →
        # 기사 지역 → 매체 국적). **여기서 걸러야 한다** — 예전에는 이 필터가 없어
        # 5개국 파티션에 같은 데이터가 통째로 들어갔다.
        country_df = (
            deduped.filter(F.col("country") == country)
            .withColumn("attributed_date", attribute(F.col("published_at")))
            .filter(F.col("attributed_date") == date_str)
        )
        if country_df.rdd.isEmpty():
            continue

        out_path = f"{warehouse_root}/raw/news/country={country}/date={date_str}"
        tmp_path = f"{out_path}.tmp"
        country_df.select(
            "article_key", "title", "summary", "source", "country", "source_country",
            "published_at", "attributed_date", "lang", "tone", "entities", "ingest_source",
        ).write.mode("overwrite").parquet(tmp_path)
        # `.tmp` → 최종 경로 rename. Spark 기본 커미터가 표준 산출물에는 이미 이렇게 동작하지만
        # country별 분할 쓰기라 명시적으로 맞춘다(contracts/parquet-layout.md). `.write.parquet`이
        # `.tmp` 안에 `_SUCCESS`를 이미 넣으므로 rename 뒤 최종 디렉터리에 딸려 온다(별도 마커 불필요).
        # `hdfs` CLI를 쓰지 않는다 — `apache/spark` 이미지에 그 실행파일이 없어
        # `FileNotFoundError: 'hdfs'`로 죽는다(2026-09-06 백필 첫 write에서 확인). Spark 세션이
        # 이미 들고 있는 Hadoop FileSystem으로 처리한다.
        hadoop = spark._jvm.org.apache.hadoop
        fs = hadoop.fs.FileSystem.get(spark._jsc.hadoopConfiguration())
        dst = hadoop.fs.Path(out_path)
        if fs.exists(dst):
            fs.delete(dst, True)  # 같은 파티션 재실행 대비 — 이전 최종 산출물을 비운다
        if not fs.rename(hadoop.fs.Path(tmp_path), dst):
            raise RuntimeError(f"HDFS rename 실패: {tmp_path} -> {out_path}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", required=False)
    ap.add_argument("--selfcheck", action="store_true", help="PySpark 없이 순수 로직만 점검")
    args = ap.parse_args()

    if args.selfcheck:
        _demo()
        print("selfcheck OK")
        return 0
    if not args.date:
        ap.error("--date는 --selfcheck가 아니면 필수")

    from pyspark.sql import SparkSession

    from common import config

    spark = SparkSession.builder.appName("etl_news").getOrCreate()
    run(spark, args.date, config.KAFKA_BOOTSTRAP, config.WAREHOUSE_ROOT, config.PG_DSN)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
