"""통합 테스트 공용 픽스처 — 실제 PostgreSQL에 임시 스키마를 만들어 격리한다.

실행: PG_DSN 환경 변수 + `pytest -m integration`. 없으면 skip.
T072 방식 그대로 — `postgres:16.15` + 001 `schema.sql` + 48종목 시드.
"""

import os
import pathlib
import uuid
from contextlib import contextmanager

import pytest

ROOT = pathlib.Path(__file__).parents[2]
SCHEMA_SQL = ROOT / "specs" / "001-foundation" / "schema.sql"
SEED_SQL = ROOT / "seed" / "R__001_company.sql"


@contextmanager
def scoped_schema():
    """임시 스키마를 만들고 그 스키마를 search_path로 갖는 DSN을 준다. 끝나면 DROP.

    `search_path`에 **public을 함께** 둔다. 테이블은 임시 스키마에 만들되(앞에 있으니
    그쪽이 이긴다) `pg_trgm`의 `gin_trgm_ops`는 확장이 설치된 스키마에서 찾아야 한다.

    임시 스키마만 두면 **확장이 미리 없는 DB에서만 통과한다** — 그때는
    `CREATE EXTENSION`이 search_path의 임시 스키마에 확장을 만들어 우연히 보인다.
    실서버처럼 `public`에 이미 설치돼 있으면 `IF NOT EXISTS`가 건너뛰고
    `operator class "gin_trgm_ops" does not exist`로 8건 전부 깨진다
    (2026-09-03 관통 검증에서 실제로 겪었다).

    DSN에 `options=-c search_path=...`를 박아 두므로 배치·리포트 코드가 `config.PG_DSN`으로
    새로 여는 연결도 같은 스키마를 본다(US5 리허설이 이 경로를 쓴다).
    """
    psycopg = pytest.importorskip("psycopg")
    dsn = os.environ.get("PG_DSN")
    if not dsn:
        pytest.skip("PG_DSN 없음 — data 프로파일에서 실행")
    schema = f"t007_{uuid.uuid4().hex[:8]}"
    path = f"{schema},public"  # options 인자는 공백으로 갈라지므로 붙여 쓴다
    scoped = psycopg.conninfo.make_conninfo(dsn, options=f"-c search_path={path}")
    with psycopg.connect(dsn) as c:
        with c.cursor() as cur:
            cur.execute(f"CREATE SCHEMA {schema}")
            cur.execute(f"SET search_path TO {path}")
            cur.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
            cur.execute(SCHEMA_SQL.read_text(encoding="utf-8"))
            cur.execute(SEED_SQL.read_text(encoding="utf-8"))
        c.commit()
        try:
            yield scoped
        finally:
            with c.cursor() as cur:
                cur.execute(f"DROP SCHEMA {schema} CASCADE")
            c.commit()


@pytest.fixture
def pg_dsn():
    with scoped_schema() as dsn:
        yield dsn


@pytest.fixture
def conn(pg_dsn):
    import psycopg

    with psycopg.connect(pg_dsn) as c, c.cursor() as cur:
        yield cur
        c.rollback()
