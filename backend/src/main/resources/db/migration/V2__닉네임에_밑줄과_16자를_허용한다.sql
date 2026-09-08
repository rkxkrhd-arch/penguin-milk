-- 닉네임 CHECK를 넓힌다 — `_` 허용, 상한 12 → 16자.
--
-- MVP 경품 이벤트 참가자는 `부울경_4반_우재현`처럼 `[지역]_[반]_[이름]`으로 닉네임을 짓는다
-- (2026-09-08 오너 결정). 종전 규칙은 구분자 `_`를 받지 않아 그 형식 자체가 저장되지 않았고,
-- 12자 상한은 `부울경_18반_남궁민수`(12자)에서 이미 꽉 찼다.
--
-- 이름은 V1이 컬럼 안에 인라인으로 쓴 CHECK에 PostgreSQL이 붙인 그 이름 그대로 다시 쓴다.
-- schema.sql도 같은 자리에 인라인 CHECK로 두므로 pg_dump 결과가 갈리지 않는다(SchemaSyncIT).
--
-- Blue-Green 전환 중에도 안전하다(README.md "두 버전이 동시에 뜨는 동안"). 제약을 넓히기만
-- 하므로 구 버전이 쓰던 값은 전부 그대로 통과하고, 구 버전은 `_`가 든 닉네임을 쓰지 않을 뿐
-- 읽는 데에는 형식 검사가 없다.
ALTER TABLE users DROP CONSTRAINT users_nickname_check;
ALTER TABLE users ADD CONSTRAINT users_nickname_check CHECK (nickname ~ '^[가-힣A-Za-z0-9_]{2,16}$');
