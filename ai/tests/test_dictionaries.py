"""T013 — 사전 로더·검증 (contracts/dictionaries.md, FR-011).

잘못된 사전은 로드 시점에 거절된다 — 조용히 오매핑을 만드는 것보다 시끄럽게 서는 게 낫다.
(배치는 이 예외를 잡아 이전 버전 사전으로 돈다.)
"""

import pytest

from common.dictionaries import DictionaryError, load_dictionaries


def _write(dirpath, name, rows):
    (dirpath / name).write_text("\n".join(rows) + "\n", encoding="utf-8")


@pytest.fixture
def valid_dir(tmp_path):
    _write(tmp_path, "alias.csv", ["alias,market,code", "엔비디아,US,NVDA", "nvidia,US,NVDA"])
    _write(tmp_path, "foreign_industry.csv", ["name,industry", "tsmc,semiconductor", "byd,auto"])
    _write(
        tmp_path,
        "ticker_industry.csv",
        ["market,code,industry", "US,NVDA,semiconductor", "KR,005930,semiconductor"],
    )
    _write(tmp_path, "macro_keywords.csv", ["variable,term", "rate,금리", "oil,유가"])
    _write(
        tmp_path,
        "sensitivity.csv",
        ["variable,industry,coef", "rate,semiconductor,-0.6", "oil,oil,0.8"],
    )
    _write(tmp_path, "keyword_normalize.csv", ["surface,lang,canonical", "semiconductor,en,반도체"])
    return tmp_path


def test_valid_dictionaries_load(valid_dir):
    d = load_dictionaries(valid_dir)
    assert d.alias["엔비디아"] == ("US", "NVDA")
    assert d.alias["nvidia"] == ("US", "NVDA")
    assert d.foreign_industry["tsmc"] == "semiconductor"
    assert d.ticker_industry[("US", "NVDA")] == "semiconductor"
    assert "금리" in d.macro_keywords["rate"]
    assert d.sensitivity[("rate", "semiconductor")] == -0.6
    assert d.keyword_normalize[("semiconductor", "en")] == "반도체"


def test_alias_is_case_normalized(valid_dir):
    _write(valid_dir, "alias.csv", ["alias,market,code", "NVIDIA,US,NVDA"])
    d = load_dictionaries(valid_dir)
    assert d.alias["nvidia"] == ("US", "NVDA")  # 소문자 정규화 저장


def test_duplicate_alias_rejected(valid_dir):
    # 하나의 별칭 → 하나의 대상 (FR-011). 대소문자만 다른 중복도 잡는다
    _write(valid_dir, "alias.csv", ["alias,market,code", "nvidia,US,NVDA", "NVIDIA,KR,005930"])
    with pytest.raises(DictionaryError, match="중복"):
        load_dictionaries(valid_dir)


def test_forbidden_group_name_rejected(valid_dir):
    # 여러 업종에 걸치는 그룹명·약어는 등록 금지 (FR-011, clarify)
    _write(valid_dir, "alias.csv", ["alias,market,code", "삼성,KR,005930"])
    with pytest.raises(DictionaryError, match="금지"):
        load_dictionaries(valid_dir)


def test_alias_foreign_collision_rejected(valid_dir):
    # 같은 이름이 거래 종목 별칭과 해외기업에 동시에 있으면 직행 경로가 모호해진다
    _write(valid_dir, "foreign_industry.csv", ["name,industry", "nvidia,semiconductor"])
    with pytest.raises(DictionaryError, match="충돌"):
        load_dictionaries(valid_dir)


def test_sensitivity_range_rejected(valid_dir):
    _write(valid_dir, "sensitivity.csv", ["variable,industry,coef", "rate,semiconductor,1.5"])
    with pytest.raises(DictionaryError, match="coef"):
        load_dictionaries(valid_dir)


def test_sensitivity_zero_rejected(valid_dir):
    # 0 행은 두지 않는다 — 미기재 = 무관 (contracts/dictionaries.md)
    _write(valid_dir, "sensitivity.csv", ["variable,industry,coef", "rate,semiconductor,0"])
    with pytest.raises(DictionaryError, match="coef"):
        load_dictionaries(valid_dir)


def test_unknown_macro_variable_rejected(valid_dir):
    _write(valid_dir, "macro_keywords.csv", ["variable,term", "crypto,비트코인"])
    with pytest.raises(DictionaryError, match="variable"):
        load_dictionaries(valid_dir)


def test_normalize_chain_rejected(valid_dir):
    # canonical이 다른 행의 surface면 이중 매핑(체인) — 거절
    _write(
        valid_dir,
        "keyword_normalize.csv",
        ["surface,lang,canonical", "semiconductor,en,반도체", "반도체,ko,칩"],
    )
    with pytest.raises(DictionaryError, match="순환|체인"):
        load_dictionaries(valid_dir)


def test_unknown_industry_slug_rejected(valid_dir):
    # 업종 값은 001 schema CHECK와 같은 6종 슬러그만
    _write(valid_dir, "foreign_industry.csv", ["name,industry", "tsmc,반도체"])
    with pytest.raises(DictionaryError, match="industry"):
        load_dictionaries(valid_dir)
