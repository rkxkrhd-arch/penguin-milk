"""통합 테스트 공용 픽스처 — 실제 PostgreSQL에 임시 스키마를 만들어 격리한다.

실행: PG_DSN 환경 변수 + `pytest -m integration`. 없으면 skip.
"""

import os
import pathlib
import uuid

import pytest

SCHEMA_SQL = pathlib.Path(__file__).parents[2] / "specs" / "001-foundation" / "schema.sql"


@pytest.fixture
def conn():
    psycopg = pytest.importorskip("psycopg")
    dsn = os.environ.get("PG_DSN")
    if not dsn:
        pytest.skip("PG_DSN 없음 — data 프로파일에서 실행")
    schema = f"t007_{uuid.uuid4().hex[:8]}"
    # `search_path`에 **public을 함께** 둔다. 테이블은 임시 스키마에 만들되(앞에 있으니
    # 그쪽이 이긴다) `pg_trgm`의 `gin_trgm_ops`는 확장이 설치된 스키마에서 찾아야 한다.
    #
    # 임시 스키마만 두면 **확장이 미리 없는 DB에서만 통과한다** — 그때는
    # `CREATE EXTENSION`이 search_path의 임시 스키마에 확장을 만들어 우연히 보인다.
    # 실서버처럼 `public`에 이미 설치돼 있으면 `IF NOT EXISTS`가 건너뛰고
    # `operator class "gin_trgm_ops" does not exist`로 8건 전부 깨진다
    # (2026-09-03 관통 검증에서 실제로 겪었다).
    path = f"{schema}, public"
    with psycopg.connect(dsn) as c:
        with c.cursor() as cur:
            cur.execute(f"CREATE SCHEMA {schema}")
            cur.execute(f"SET search_path TO {path}")
            cur.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
            cur.execute(SCHEMA_SQL.read_text(encoding="utf-8"))
        c.commit()
        with c.cursor() as cur:
            cur.execute(f"SET search_path TO {path}")
            yield cur
        c.rollback()
        with c.cursor() as cur:
            cur.execute(f"DROP SCHEMA {schema} CASCADE")
        c.commit()
