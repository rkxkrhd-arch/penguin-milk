-- 006 검색 1단계 — 2글자 검색어용 바이그램 표 (S15P21E103-292).
--
-- 트라이그램은 3글자가 최소 단위다. `term ilike '%금리%'`처럼 2글자 패턴에서는 온전한 조각을
-- 하나도 못 만들어, idx_keyword_term_trgm을 타고도 keyword 184,366행 중 189,298건을 후보로
-- 올렸다가 184,253건을 버린다(2026-09-23 pm 실측 886ms). 같은 쿼리가 4글자 `삼성전자`는 6ms다.
-- 인기 검색어 상위 500개 중 55개(11%)가 2글자라 예외가 아니라 가장 흔한 형태다.
--
-- 그래서 트라이그램 인덱스가 3글자로 하는 일을 2글자로 한 벌 더 둔다. 모든 키워드를 2글자 창으로
-- 잘라 넣고, 2글자 검색어는 여기서 완전 일치로 찾는다. `%금리%`와 같은 집합이다 —
-- `position('금리' in term) > 0`이 같은 80건을 냈다. 임시 표로 흉내 내 재 보니 913ms → 10.4ms.
--
-- 소문자로 저장한다. `EV`와 `ev`가 같은 조각이어야 `ilike`와 뜻이 같다. 쿼리 쪽도 lower()로 찾는다.
--
-- 트리거가 따라간다. 007은 keyword를 INSERT ... ON CONFLICT (term, lang) DO UPDATE로 쓰는데
-- (ai/common/pg.py UPSERT_KEYWORD), 갱신하는 것은 doc_freq·first_seen_on·term_jamo뿐이고 term은
-- 건드리지 않는다. 그래서 `UPDATE OF term`으로 걸면 새 키워드가 들어올 때만 돈다. 삭제는 FK
-- CASCADE가 처리한다.
--
-- 기존 행은 여기서 한 번 채운다. 약 220만 행이고 keyword에는 ACCESS SHARE만 잡으므로 007의
-- 쓰기를 막지 않는다. Blue-Green 전환 중에도 안전하다 — 표를 더하기만 하므로 구 버전은 이 표를
-- 모르는 채로 그대로 돈다(README.md "두 버전이 동시에 뜨는 동안").
CREATE TABLE keyword_bigram (
    bigram      TEXT   NOT NULL,
    keyword_id  BIGINT NOT NULL REFERENCES keyword(id) ON DELETE CASCADE,
    PRIMARY KEY (bigram, keyword_id)
);

CREATE FUNCTION keyword_bigram_sync() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM keyword_bigram WHERE keyword_id = NEW.id;
    INSERT INTO keyword_bigram (bigram, keyword_id)
    SELECT DISTINCT lower(substr(NEW.term, i, 2)), NEW.id
      FROM generate_series(1, char_length(NEW.term) - 1) AS i;
    RETURN NEW;
END
$$;

CREATE TRIGGER trg_keyword_bigram_sync
AFTER INSERT OR UPDATE OF term ON keyword
FOR EACH ROW EXECUTE FUNCTION keyword_bigram_sync();

INSERT INTO keyword_bigram (bigram, keyword_id)
SELECT DISTINCT lower(substr(k.term, i, 2)), k.id
  FROM keyword k, generate_series(1, char_length(k.term) - 1) AS i
 WHERE char_length(k.term) >= 2;
