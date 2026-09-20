"""T013 — 사전 로더·검증 (contracts/dictionaries.md, FR-011).

잘못된 사전은 로드 시점에 거절된다 — 조용히 오매핑을 만드는 것보다 시끄럽게 서는 게 낫다.
(배치는 이 예외를 잡아 이전 버전 사전으로 돈다.)
"""

from pathlib import Path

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
    # 일곱째 사전 — 스포츠 거부어 (S15P21E103-198). 없으면 다른 사전과 같이 로드가 선다
    _write(
        tmp_path,
        "sports_veto.csv",
        ["term,strength,category,note", "kbo,strong,리그,", "버디,weak,골프,"],
    )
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
    assert d.sports_veto == {"kbo": "strong", "버디": "weak"}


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


# ── 실제 사전 파일 (T059 완료 기준) ─────────────────────────────
# 위 테스트들은 로더 로직을 픽스처로 검증한다. 아래는 **레포에 커밋된 실물**을 읽는다 —
# 누가 잘못된 별칭 행을 추가하면 여기서 잡힌다.

REAL_DICT_DIR = Path(__file__).parents[1] / "dictionaries"


@pytest.fixture(scope="module")
def real():
    return load_dictionaries(REAL_DICT_DIR)


def test_real_dictionaries_load(real):
    """검증 로더가 실제 사전을 거절하지 않는다 — T059 완료 기준."""
    assert real.alias and real.foreign_industry and real.sensitivity


def test_real_alias_covers_all_48_stocks(real):
    """48종목 전부에 별칭이 하나 이상 있어야 한다. 없으면 그 종목 뉴스는 영영 안 잡힌다."""
    covered = set(real.alias.values())
    missing = sorted(set(real.ticker_industry) - covered)
    assert not missing, f"별칭 없는 종목: {missing}"
    assert len(real.ticker_industry) == 48


def test_real_foreign_industry_covers_six_industries(real):
    """열람 전용국 기업이 6업종에 고루 있어야 지구본이 한쪽만 차지 않는다."""
    from common.dictionaries import INDUSTRIES

    got = {industry for industry in real.foreign_industry.values()}
    assert got == INDUSTRIES, f"빠진 업종: {sorted(INDUSTRIES - got)}"


def test_real_sensitivity_within_bounds(real):
    """민감도 계수가 확신의 상한이다(conf = |coef| × 변동항). 범위를 벗어나면 확신이 깨진다."""
    for (variable, industry), coef in real.sensitivity.items():
        assert -1.0 <= coef <= 1.0 and coef != 0.0, f"{variable}/{industry} = {coef}"
    assert len(real.sensitivity) <= 24  # 6업종 × 4매크로


def test_real_aliases_are_lowercase_normalized(real):
    """소문자 정규화 저장 규약 — 원문 매칭이 소문자 텍스트에 대고 도는 전제다."""
    assert all(a == a.lower() for a in real.alias)
    assert all(n == n.lower() for n in real.foreign_industry)
