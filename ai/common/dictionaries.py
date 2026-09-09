"""사전 7종 로더·검증 (T014, contracts/dictionaries.md — FR-011).

여섯은 매핑·정규화 사전이고 일곱째(`sports_veto.csv`)는 스포츠 기사 거부어다
(S15P21E103-182·-198). 거부어를 여기서 읽는 이유는 아래 `sports_veto` 절에 있다.

형식·충돌 위반은 DictionaryError로 거절한다. **잡는 쪽의 동작은 호출자마다 다르다**
(-198 코드리뷰가 이 문단의 옛 문장 "배치는 이전 버전 사전으로 돈다"가 구현과 다르다고
짚었다): GDELT 수집기는 주기 바깥의 `try`가 잡아 다음 주기에 다시 읽고, RSS 수집기와 배치는
그대로 서서 컨테이너가 재시작한다. 어느 쪽도 잘못된 사전으로 오매핑을 만들지는 않는다 —
그것이 이 로더의 목적이고, "서는 것"은 계약 문서(`contracts/dictionaries.md`)가 적어 둔
이전 버전 복귀보다 거친 동작이다. 복귀를 구현하려면 이전 사전을 어딘가에 들고 있어야 하는데
아직 없다.
`ticker_industry` ↔ DB `company` 일치 검사는 DB가 필요해 배치 시작 단계(integration)에서 한다.
"""

import csv
from dataclasses import dataclass, field
from pathlib import Path

# 001 schema.sql CHECK와 동일한 슬러그 — 어긋나면 적재가 터진다
INDUSTRIES = {"semiconductor", "auto", "oil", "finance", "telecom", "renewable"}
MACRO_VARIABLES = {"rate", "oil", "fx", "gold"}
# 여러 업종에 걸치는 그룹명·약어 — 별칭 등록 금지 (FR-011, clarify 2026-08-28)
FORBIDDEN_ALIASES = {"sk", "현대", "삼성", "gm", "lg", "한화", "롯데"}
# 스포츠 거부어의 등급 — strong은 혼자서, weak는 서로 다른 것이 둘 이상이어야 거부한다
# (`batch/mapping.is_sports`). 다른 값도, 빈 칸도 거절한다 — 빈 칸을 weak로 접어 주면 등급을
# 빠뜨린 실수가 조용히 지나간다(-182 코드리뷰 5회차가 그 경로를 짚었다).
VETO_STRENGTHS = {"strong", "weak"}


class DictionaryError(ValueError):
    """사전 형식·충돌 위반. 메시지에 파일명과 행 내용을 담는다."""


@dataclass
class Dictionaries:
    alias: dict[str, tuple[str, str]] = field(default_factory=dict)        # 별칭 → (market, code)
    foreign_industry: dict[str, str] = field(default_factory=dict)         # 기업명 → 업종 (직행)
    ticker_industry: dict[tuple[str, str], str] = field(default_factory=dict)
    macro_keywords: dict[str, set[str]] = field(default_factory=dict)      # 변수 → 게이트 단어들
    sensitivity: dict[tuple[str, str], float] = field(default_factory=dict)
    keyword_normalize: dict[tuple[str, str], str] = field(default_factory=dict)
    sports_veto: dict[str, str] = field(default_factory=dict)              # 소문자 거부어 → 등급


def _rows(path: Path, expected_header: list[str], optional: frozenset[str] = frozenset()):
    """CSV 행. 헤더가 다르면 거절, `optional`에 없는 칸이 비면 거절.

    파일이 없으면 `FileNotFoundError`가 그대로 난다 — 사전이 없는 것은 형식 오류와 같은
    급의 설정 오류고, 조용히 빈 사전으로 도는 것이 가장 나쁘다(-198).
    """
    with path.open(encoding="utf-8") as f:
        # strict — 인용 규칙 위반을 `csv.Error`로 받는다. 기본 모드는 닫히지 않은 큰따옴표를
        # 조용히 받아 **뒤의 행들을 그 칸의 내용으로 삼킨다**(-198 코드리뷰 2회차) — 열 수도
        # 맞고 첫 행도 남아 아래 검사를 전부 통과하는데 거부어 일부가 사라지는 경로였다.
        reader = csv.DictReader(f, strict=True)
        try:
            if reader.fieldnames != expected_header:
                raise DictionaryError(
                    f"{path.name}: 헤더가 {expected_header}가 아니다 — {reader.fieldnames}"
                )
            for row in reader:
                # 열이 헤더보다 많으면 DictReader가 초과분을 `None` 키 아래 리스트로 넣는다 —
                # 자유 입력 칸(`note`)에 쉼표를 쓰고 인용을 빠뜨린 경우다. 그대로 두면 아래
                # `strip()`이 `AttributeError`를 내서 "형식 오류는 DictionaryError"라는 규약을
                # 벗어난다(-198).
                if None in row:
                    raise DictionaryError(
                        f"{path.name} {reader.line_num}행: 열이 헤더보다 많다 — 쉼표가 든 칸은 "
                        f"큰따옴표로 감싼다. 초과분 {row[None]}"
                    )
                for key, value in row.items():
                    if (value is None or value.strip() == "") and key not in optional:
                        raise DictionaryError(f"{path.name}: 빈 칸 '{key}' — {row}")
                    # 사전은 한 줄에 한 항목이다. 칸 안의 줄바꿈은 닫히지 않은 따옴표가 다음
                    # 행들을 삼킨 흔적이라 거절한다 — strict가 못 잡는 경우의 두 번째 그물.
                    if value is not None and "\n" in value:
                        raise DictionaryError(
                            f"{path.name} {reader.line_num}행: 칸 '{key}' 안에 줄바꿈 — 닫히지 "
                            f"않은 큰따옴표가 다음 행을 삼켰다"
                        )
                yield {k: (v or "").strip() for k, v in row.items()}
        except csv.Error as e:
            # `DictReader.line_num`은 행을 정상 반환한 뒤에야 갱신되므로 파싱 중 실패하면 이전
            # 행을 가리킨다(-198 코드리뷰 3회차). 안쪽 reader의 물리 행 번호는 오류를 알아챈
            # 자리다 — 잘못된 인용이 **시작된** 행이 아니라 거기까지 읽다 멈춘 행이다.
            raise DictionaryError(
                f"{path.name}: CSV 형식 오류 — {e} ({reader.reader.line_num}행까지 읽다 멈춤. "
                f"닫히지 않은 큰따옴표는 그 앞 행에서 시작됐을 수 있다)"
            ) from e


def load_dictionaries(dirpath: str | Path) -> Dictionaries:
    d = Path(dirpath)
    out = Dictionaries()

    for row in _rows(d / "alias.csv", ["alias", "market", "code"]):
        alias = row["alias"].lower()  # 소문자 정규화 저장 (앱 규약, 001 data-model)
        if alias in FORBIDDEN_ALIASES:
            raise DictionaryError(f"alias.csv: 금지 그룹명 '{row['alias']}' — 다업종 이름")
        if alias in out.alias:
            raise DictionaryError(f"alias.csv: 중복 별칭 '{alias}' — 하나의 별칭은 하나의 대상")
        out.alias[alias] = (row["market"], row["code"])

    for row in _rows(d / "foreign_industry.csv", ["name", "industry"]):
        name = row["name"].lower()
        if row["industry"] not in INDUSTRIES:
            raise DictionaryError(
                f"foreign_industry.csv: 미지의 industry '{row['industry']}' (001 슬러그만)"
            )
        if name in out.alias:
            raise DictionaryError(
                f"foreign_industry.csv: '{name}'이 별칭 사전과 충돌 — 직행 경로가 모호해진다"
            )
        if name in out.foreign_industry:
            raise DictionaryError(f"foreign_industry.csv: 중복 '{name}'")
        out.foreign_industry[name] = row["industry"]

    for row in _rows(d / "ticker_industry.csv", ["market", "code", "industry"]):
        if row["industry"] not in INDUSTRIES:
            raise DictionaryError(f"ticker_industry.csv: 미지의 industry '{row['industry']}'")
        out.ticker_industry[(row["market"], row["code"])] = row["industry"]

    for row in _rows(d / "macro_keywords.csv", ["variable", "term"]):
        if row["variable"] not in MACRO_VARIABLES:
            raise DictionaryError(
                f"macro_keywords.csv: 미지의 variable '{row['variable']}' ({MACRO_VARIABLES})"
            )
        out.macro_keywords.setdefault(row["variable"], set()).add(row["term"])

    for row in _rows(d / "sensitivity.csv", ["variable", "industry", "coef"]):
        if row["variable"] not in MACRO_VARIABLES:
            raise DictionaryError(f"sensitivity.csv: 미지의 variable '{row['variable']}'")
        if row["industry"] not in INDUSTRIES:
            raise DictionaryError(f"sensitivity.csv: 미지의 industry '{row['industry']}'")
        coef = float(row["coef"])
        if not (-1.0 <= coef <= 1.0) or coef == 0.0:
            raise DictionaryError(
                f"sensitivity.csv: coef {coef} — [-1,1] 안의 0 아닌 값만 (0 = 행을 지운다)"
            )
        out.sensitivity[(row["variable"], row["industry"])] = coef

    for row in _rows(d / "keyword_normalize.csv", ["surface", "lang", "canonical"]):
        key = (row["surface"], row["lang"])
        if key in out.keyword_normalize:
            raise DictionaryError(f"keyword_normalize.csv: 중복 surface {key}")
        out.keyword_normalize[key] = row["canonical"]

    # 체인·순환 검사: canonical이 다른 행의 surface로 다시 매핑되면 안 된다
    surfaces = {s for s, _ in out.keyword_normalize}
    for (surface, _lang), canonical in out.keyword_normalize.items():
        if canonical in surfaces:
            raise DictionaryError(
                f"keyword_normalize.csv: '{surface}'→'{canonical}' — canonical이 다른 행의 "
                f"surface다 (체인/순환 금지, 대표 키워드로 직접 매핑할 것)"
            )

    # 스포츠 거부어 (S15P21E103-182). **사전 6종과 같은 급으로 다룬다** (-198).
    #
    # 처음에는 `batch/mapping.py`가 `filters/`에서 직접 읽었고, 파일이 없거나 헤더가 틀리면
    # 조용히 빈 목록으로 돌았다. "필터가 과한 것보다 없는 것이 덜 나쁘다"는 판단이었는데,
    # -182 코드리뷰가 세 가지를 짚었다 — ① 빈 결과가 `lru_cache`에 남아 파일을 고쳐도
    # 재시작 전까지 적용되지 않는다(수집기는 며칠씩 도는 상주 프로세스다) ② 없으면 조용히
    # 통과하고 권한·인코딩 오류면 예외로 죽어 **같은 "설정 오류"에 동작이 갈린다** ③ 헤더
    # 오타 하나로 헌법의 오매핑 0을 지키던 규칙이 아무 표시 없이 꺼진다.
    #
    # 여기서 읽으면 셋이 함께 풀린다. 없으면 다른 사전과 같이 예외로 서고, 수집기가 폴링마다
    # `load_dictionaries`를 다시 부르므로 고친 파일이 다음 주기에 반영되고, 형식 검사가 사전
    # 6종과 같은 규약을 따른다. 거부어가 헌법의 오매핑 0을 지키는 규칙 데이터라는 점에서
    # 별칭 사전과 급이 다르지 않다.
    for row in _rows(
        d / "sports_veto.csv",
        ["term", "strength", "category", "note"],
        optional=frozenset({"category", "note"}),
    ):
        term = row["term"].lower()
        if row["strength"] not in VETO_STRENGTHS:
            raise DictionaryError(
                f"sports_veto.csv: '{row['term']}'의 strength '{row['strength']}' — "
                f"{sorted(VETO_STRENGTHS)} 중 하나"
            )
        if term in out.sports_veto:
            # weak를 "서로 다른 것이 둘"로 세므로 같은 말이 두 줄이면 한 단어 거부가 되살아난다
            raise DictionaryError(f"sports_veto.csv: 중복 거부어 '{term}'")
        out.sports_veto[term] = row["strength"]
    if not out.sports_veto:
        # 헤더만 남은 파일은 형식이 맞아 위 검사를 전부 통과하는데, 결과는 "거부어 0개" — 이
        # 이슈가 없애려던 "규칙이 조용히 꺼지는 상황" 그대로다(-198 코드리뷰 1회차). 편집 중
        # 행을 전부 지운 파일을 배포한 경우가 여기 걸린다.
        raise DictionaryError("sports_veto.csv: 거부어가 한 줄도 없다 — 헤더만 있는 파일")

    return out
