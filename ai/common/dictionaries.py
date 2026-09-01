"""사전 6종 로더·검증 (T014, contracts/dictionaries.md — FR-011).

형식·충돌 위반은 DictionaryError로 거절한다. 배치는 이 예외를 잡아 **이전 버전
사전으로 돈다**(파이프라인을 세우지 않되, 잘못된 사전으로 오매핑을 만들지도 않는다).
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


def _rows(path: Path, expected_header: list[str]):
    with path.open(encoding="utf-8") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != expected_header:
            raise DictionaryError(
                f"{path.name}: 헤더가 {expected_header}가 아니다 — {reader.fieldnames}"
            )
        for row in reader:
            if any(v is None or v.strip() == "" for v in row.values()):
                raise DictionaryError(f"{path.name}: 빈 칸 — {row}")
            yield {k: v.strip() for k, v in row.items()}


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

    return out
