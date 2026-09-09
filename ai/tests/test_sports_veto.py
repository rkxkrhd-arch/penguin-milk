"""S15P21E103-182 — 스포츠 기사에 종목을 붙이지 않는다.

2026-09-09 토픽 레포트에서 관측했다. 야구 12건짜리 토픽에 업종 `자동차`와 종목
`기아`·`KT`가 붙어 있었다. 프로 구단 이름이 모기업 이름과 같아서다.

**별칭에서 빼는 방향은 택하지 않았다.** `기아`와 `KT`는 둘 다 정식 상호다 — 빼면 그
회사를 주 경로로 못 찾는다. 그래서 회사가 아니라 기사를 거른다.
"""

import pytest

from batch.mapping import is_sports, map_direct, map_indirect, texts_for_indirect
from batch.relevance import classify
from common.dictionaries import DictionaryError, load_dictionaries

DICT_DIR = "dictionaries"

# 실제로 관측된 제목. 이 한 건이 기아와 KT를 동시에 붙였다 — 열 개 구단이 다 들어 있다.
DRAFT = (
    "[오피셜] 키움→두산→KIA→롯데→KT→NC→삼성→SSG→한화→LG, "
    "대망의 2027 KBO 신인 드래프트 21일 개최"
)


def _article(title: str, summary: str = "", entities: list[str] | None = None) -> dict:
    return {
        "title": title,
        "summary": summary,
        "source": "mt",
        "entities": entities or [],
        "source_country": "kr",
        "region": None,
    }


def _dicts():
    return load_dictionaries(DICT_DIR)


# ── 잡으려던 것 ──────────────────────────────────────────────────────────


def test_the_observed_draft_article_maps_to_nothing():
    """**이 단언이 그 결함을 지킨다.** 고침을 되돌리면 기아와 KT가 다시 붙는다."""
    labels, companies = map_direct([_article(DRAFT)], _dicts(), {})

    assert labels == {}
    assert companies == set()


def test_a_baseball_article_naming_kia_is_vetoed():
    """구단명 없이 모기업 이름만 나오는 야구 기사.

    비교 대상을 `기아`로 잡는다. 처음에는 `삼성`으로 썼는데 **사전에 `삼성` 별칭이 없어
    고침을 되돌려도 통과하는 무의미한 단언**이었다(코드리뷰 2026-09-09).
    """
    title = "'선두 싸움 최절정' 기아, 불펜 지원군 있나요? 김태형 감독대행"
    labels, companies = map_direct([_article(title)], _dicts(), {})

    assert companies == set(), "거부어를 빼면 기아가 붙어야 이 단언이 의미를 갖는다"


def test_the_entity_path_is_blocked_too():
    """원천 개체명 경로도 함께 막혀야 한다.

    GDELT는 본문에서 뽑은 개체명을 따로 실어 보낸다. 원문 별칭만 막고 그쪽을 열어 두면
    `KIA`가 개체명으로 그대로 들어온다.
    """
    article = _article("타이거즈, 라이온즈 상대로 40홈런 대기록", entities=["KIA"])
    _labels, companies = map_direct([article], _dicts(), {})

    assert companies == set()


def test_the_gate_rejects_sports_before_the_macro_path():
    """**매크로 경로로 우회하지 못한다** (코드리뷰 2026-09-09).

    `map_direct`만 막으면 게이트가 이어서 매크로 키워드를 본다. 아래 제목은 `달러`가
    있어 그 경로로 통과했다 — 같은 기사가 다른 문으로 들어오는 것이다.
    """
    article = _article("KBO 외국인 선수, 100만 달러 계약 체결")

    assert not classify(article, _dicts()).accepted


# ── 잃으면 안 되는 것 ────────────────────────────────────────────────────


def test_a_real_kia_article_still_maps():
    """정식 상호로 쓴 진짜 기사는 그대로 잡혀야 한다. 이것이 별칭을 빼지 않은 이유다."""
    _labels, companies = map_direct(
        [_article("기아, 3분기 영업이익 시장 기대치 상회")], _dicts(), {}
    )

    assert ("KR", "000270") in companies


def test_a_real_kt_article_still_maps():
    _labels, companies = map_direct(
        [_article("KT, 지니 TV 셋톱박스 A2 출시…AI로 콘텐츠 찾고 화질은 4K로")], _dicts(), {}
    )

    assert ("KR", "030200") in companies


def test_latin_abbreviations_respect_word_boundaries():
    """**이 단언이 처음 판을 깨뜨렸다** (코드리뷰 2026-09-09).

    거부어를 전부 부분 문자열로 보다가 `fpga` 안의 `pga`에 걸려 AMD를 잃었다. 같은 파일의
    `_text_matcher`가 이미 같은 함정을 적어 두었는데(`ford`가 `Stanford`에 걸린다) 그
    교훈을 처음에 쓰지 않았다.

    `pga`가 weak로 내려간 뒤(6회차) `fpga` 하나로는 이 단언이 아무것도 못 잡게 됐다 —
    weak 하나는 어차피 거부하지 않으니까(7회차 리뷰). 그래서 **weak 하나를 진짜로 넣어**
    경계가 무너지면 둘이 되어 거부되게 했다. 경계가 맞으면 `버디` 하나라 통과한다.
    """
    text = "AMD, FPGA 기반 갤럭시 버디 협업"
    assert not is_sports(text.lower(), _dicts()), "fpga 안의 pga가 잡혔다 — 라틴 경계가 무너짐"

    _labels, companies = map_direct([_article(text)], _dicts(), {})
    assert ("US", "AMD") in companies


def test_words_that_business_articles_use_are_not_vetoed():
    """**이 단언이 목록이 넓어지는 것을 막는다.**

    후원·인수 기사에 정상적으로 나오는 말(`올림픽`·`월드컵`·`구단`)과, 일반어에 섞이는
    말(`안타`)을 목록에서 뺐다. 누가 다시 넣으면 진짜 기사를 잃고 **그 손실은 화면에서
    보이지 않는다** — 안 나오는 것은 눈에 띄지 않기 때문이다.
    """
    for text in [
        "현대차 올림픽 공식 후원 계약 체결",
        "월드컵 특수에 유통주 강세",
        "지주회사 구단 인수 검토",
        "삼성전자, 신제품 흥행 안타깝다",
        "경기 침체 우려에 코스피 하락",
        "금융감독원, 시중은행 대출 점검",
        "반도체 성수기 시즌 진입",
        # 경제 기사의 야구 비유 — 3회차 리뷰가 `구원투수`를 잡았고 `홈런`은 같은 눈으로 뺐다
        "기아, 수출 구원투수로 실적 개선",
        "SK하이닉스, 3분기 실적 홈런",
    ]:
        assert not is_sports(text.lower(), _dicts()), f"경제 기사가 거부됐다 — {text}"

    _labels, companies = map_direct([_article("기아, 수출 구원투수로 실적 개선")], _dicts(), {})
    assert ("KR", "000270") in companies


def test_words_hidden_inside_company_names_are_not_vetoed():
    """**한국어는 부분 문자열이라 회사 이름 안의 말도 잡는다** (코드리뷰 2회차 2026-09-09).

    1회차에서 `안타`를 뺀 뒤 나머지를 같은 눈으로 다시 훑지 않았다. 2회차가 넷을 더
    잡았고 전부 실제로 거부되는 것을 확인했다. 두 글자 일반 명사는 거의 다 어딘가에
    들어간다.
    """
    for text in [
        "KT, 네오위즈와 클라우드 사업 협력",        # 위즈
        "삼진제약, 영업이익 증가",                  # 삼진
        "캐디락, 전기차 판매 확대",                 # 캐디
        "기아, 미래 모빌리티 선도타자로",           # 타자
    ]:
        assert not is_sports(text.lower(), _dicts()), f"회사 이름 안의 말에 걸렸다 — {text}"

    _labels, companies = map_direct([_article("KT, 네오위즈와 클라우드 사업 협력")], _dicts(), {})
    assert ("KR", "030200") in companies


def test_one_weak_term_does_not_veto_but_two_do():
    """**거부어는 두 등급이다** (코드리뷰 4회차 2026-09-09).

    네 회차가 매번 한 단어 충돌을 새로 잡았다 — 회사 이름, 비유, 제품명, 주식 용어,
    금융회사. 목록을 다듬어서는 끝나지 않으므로 구단명·타석·타점·버디·홀인원은 서로
    다른 것이 둘 이상 있어야 거부한다. 4회차가 든 세 반례가 그대로 아래 첫 묶음이다.
    """
    for text in [
        "삼성전자, 갤럭시 버디2 출시",            # 버디 — 제품명
        "기아, 매수 타점 분석",                    # 타점 — 주식 용어
        "베어스턴스 위기 재연 우려에 달러 강세",   # 베어스 — 금융회사 안의 말
        "기아, 타이거즈 후원 계약 확대",           # 3회차까지는 알고 잃던 후원 기사
        "SK텔레콤, 포트폴리오의 골키퍼…통신주에서 성장주로",  # 골키퍼 — 5회차, 비유·탈레스 제품명
        "바이오리더스, 폴리감마글루탐산(PGA) 화장품 DOCTORS PGA 출시",  # pga — 6회차, 다른 뜻
    ]:
        assert not is_sports(text.lower(), _dicts()), f"weak 하나로 거부됐다 — {text}"

    _labels, companies = map_direct([_article("기아, 매수 타점 분석")], _dicts(), {})
    assert ("KR", "000270") in companies

    for text in [
        "타이거즈, 라이온즈 꺾고 선두 탈환",   # 구단 둘
        "베어스 4번 타자 타석에서 타점 추가",   # 구단 + 타석 + 타점
        "타이거즈 홈에서 홀인원 이벤트, 버디 축제",  # 골프 둘 + 구단
        "PGA 투어 최종전, 버디 행진으로 역전 우승",   # pga + 버디
    ]:
        assert is_sports(text.lower(), _dicts()), f"weak 둘 이상인데 통과했다 — {text}"


def test_a_sports_industry_article_is_lost_and_we_know_it():
    """**알고 택한 손실 셋째.** `kbo`·`프로야구`는 strong이라 스포츠 산업 기사도 거부된다.

    `티빙, KBO 효과로 반등 발판 마련`은 매출·가입자를 다루는 실적 기사다(코드리뷰
    6회차). 그래도 `kbo`를 weak로 내리지 않는다 — 야구 군집은 기사 전부가 야구라 새는
    기사가 12건 중 4건만 돼도 언급 비율이 0.33으로 임계를 넘고, 1회차가 잡은 `KBO 외국인
    선수, 100만 달러 계약`이 매크로 경로로 되살아난다. 이 단언이 깨지면 그 둘을 어떻게
    막을지 함께 답해야 한다.
    """
    assert is_sports("적자는 계속됐지만…티빙, KBO 효과로 반등 발판 마련".lower(), _dicts())
    assert not classify(_article("KBO 외국인 선수, 100만 달러 계약 체결"), _dicts()).accepted


def test_a_single_team_name_article_is_lost_and_we_know_it():
    """**알고 택한 손실.** 구단명 하나만 나오는 짧은 기사는 거부하지 못한다.

    한 단어로 거부하면 `베어스턴스`가 걸린다. 야구 기사 한 건이 새는 것은 군집의 언급
    비율(DIRECT_MIN_RATIO)이 한 번 더 걸러 주지만, 경제 기사가 거부되는 것은 아무 데서도
    걸러 주지 않는다. 누가 구단명을 `strong`으로 올려 이 단언이 깨지면, 그때는
    `베어스턴스`·`라이온즈클럽`을 어떻게 통과시킬지 함께 답해야 한다.
    """
    assert not is_sports("라이온즈 3연패".lower(), _dicts())


def test_a_marketing_article_naming_two_teams_is_lost_and_we_know_it():
    """**반대쪽의 알고 받아들이는 손실.** 구단 둘을 함께 말하는 경제 기사는 거부된다.

    5회차 리뷰가 든 반례다. 어떤 단어 규칙도 반례를 구성할 수는 있다 — 임계를 3으로
    올리면 야구 기사를 더 놓치고, 문맥을 읽으려면 규칙이 아니라 모델이 필요하다. 임계는
    리뷰가 아니라 하루치 실측으로 정한다. 이 단언이 깨지면 임계가 바뀐 것이고, 그때는
    실측 결과가 함께 있어야 한다.
    """
    text = "삼성전자·LG전자, 라이온즈·트윈스 활용한 스마트폰 마케팅 확대"
    assert is_sports(text.lower(), _dicts())


# ── 거부어는 사전 7종의 하나다 (S15P21E103-198) ───────────────────────────


def _dict_dir_with_veto(tmp_path, veto_csv: str | None):
    """사전 디렉터리 사본. `veto_csv`가 None이면 거부어 파일을 빼서 "없는" 경우를 만든다."""
    import shutil

    target = tmp_path / "dictionaries"
    shutil.copytree(DICT_DIR, target, dirs_exist_ok=True)
    veto = target / "sports_veto.csv"
    if veto_csv is None:
        veto.unlink()
    else:
        veto.write_text(veto_csv, encoding="utf-8")
    return target


def test_a_missing_veto_file_stops_the_load_like_any_other_dictionary(tmp_path):
    """**이 단언이 -198의 핵심을 지킨다.** 예전에는 파일이 없으면 조용히 빈 목록으로 돌았다.

    헌법의 오매핑 0을 지키는 규칙이 헤더 오타 하나로 아무 표시 없이 꺼지는 경로였다. 이제
    사전 6종과 같이 기동이 선다 — 없는 것과 형식이 틀린 것이 같은 급의 설정 오류다.
    """
    with pytest.raises(FileNotFoundError):
        load_dictionaries(_dict_dir_with_veto(tmp_path, None))


def test_a_bad_header_is_rejected_not_ignored(tmp_path):
    with pytest.raises(DictionaryError, match="헤더"):
        load_dictionaries(_dict_dir_with_veto(tmp_path, "word,strength\nkbo,strong\n"))


def test_an_empty_or_unknown_strength_is_rejected(tmp_path):
    """등급 칸이 비면 예전에는 weak로 접어 주었다. 그러면 등급을 빠뜨린 실수가 조용히
    지나간다 — 거절해서 넣는 사람이 정하게 한다."""
    header = "term,strength,category,note\n"
    with pytest.raises(DictionaryError, match="빈 칸 'strength'"):
        load_dictionaries(_dict_dir_with_veto(tmp_path, header + "kbo,,리그,\n"))
    with pytest.raises(DictionaryError, match="strength"):
        load_dictionaries(_dict_dir_with_veto(tmp_path, header + "kbo,medium,리그,\n"))


def test_a_header_only_file_is_rejected(tmp_path):
    """**1회차 리뷰의 Hard.** 헤더만 남은 파일은 형식 검사를 전부 통과하고 거부어 0개로 돈다 —
    이 이슈가 없애려던 "조용히 꺼지는" 경로가 그대로 남아 있었다."""
    with pytest.raises(DictionaryError, match="한 줄도 없다"):
        load_dictionaries(_dict_dir_with_veto(tmp_path, "term,strength,category,note\n"))


def test_an_unquoted_comma_in_note_is_a_dictionary_error(tmp_path):
    """`note`에 쉼표를 쓰고 인용을 빠뜨리면 열이 헤더보다 많아진다. 예전 `_rows`는 여기서
    `AttributeError`를 냈다(1회차 리뷰, 기존 구멍) — 형식 오류는 `DictionaryError`여야 한다."""
    header = "term,strength,category,note\n"
    bad = header + "kbo,strong,리그,한국 프로야구, 경제 기사에 쓰이지 않는다\n"
    with pytest.raises(DictionaryError, match="열이 헤더보다 많다"):
        load_dictionaries(_dict_dir_with_veto(tmp_path, bad))

    good = header + 'kbo,strong,리그,"한국 프로야구, 경제 기사에 쓰이지 않는다"\n'
    assert load_dictionaries(_dict_dir_with_veto(tmp_path, good)).sports_veto == {"kbo": "strong"}


def test_an_unclosed_quote_cannot_swallow_the_following_terms(tmp_path):
    """**2회차 리뷰의 Hard.** 닫히지 않은 큰따옴표는 기본 CSV 모드에서 뒤의 행들을 그 칸의
    내용으로 삼킨다. 열 수도 맞고 첫 거부어도 남아 다른 검사를 전부 통과하는데, 뒤의 거부어가
    조용히 사라진다 — 이 이슈가 없애려던 바로 그 경로다."""
    header = "term,strength,category,note\n"
    bad = header + 'kbo,strong,리그,"열림\nkbl,strong,리그,\n버디,weak,골프,\n'
    with pytest.raises(DictionaryError, match="CSV 형식 오류.*4행까지"):
        load_dictionaries(_dict_dir_with_veto(tmp_path, bad))

    # 따옴표가 뒤 행에서 우연히 닫히면 CSV 파싱은 성공한다 — 그때는 칸 안의 줄바꿈 검사가
    # 잡아야 한다(3회차 리뷰: 이 경로는 strict만으로는 보호되지 않는다)
    closed_later = header + 'kbo,strong,리그,"열림\nkbl,strong,리그,닫힘"\n버디,weak,골프,\n'
    with pytest.raises(DictionaryError, match="줄바꿈"):
        load_dictionaries(_dict_dir_with_veto(tmp_path, closed_later))

    # 규칙대로 인용한 큰따옴표와 CRLF 줄 끝은 통과한다 — 공용 `_rows`라 다른 사전도 같은 길을 간다
    fine = header.replace("\n", "\r\n") + 'kbo,strong,리그,"""KBO"" 약어"\r\n'
    assert load_dictionaries(_dict_dir_with_veto(tmp_path, fine)).sports_veto == {"kbo": "strong"}


def test_duplicate_terms_are_rejected(tmp_path):
    """**같은 말이 두 줄이면 거절한다** (코드리뷰 -182 5회차, -198에서 로더로 옮김).

    weak를 "서로 다른 것이 둘"로 세므로 `버디` 한 줄이 실수로 두 번 들어가면 한 단어 거부가
    되살아난다. 예전에는 조용히 하나로 접었는데, 사전 6종은 중복을 거절하므로 같게 한다.
    """
    veto = "term,strength,category,note\n버디,weak,골프,\n버디,weak,골프,중복\n"
    with pytest.raises(DictionaryError, match="중복 거부어 '버디'"):
        load_dictionaries(_dict_dir_with_veto(tmp_path, veto))

    # 대소문자만 다른 중복도 같다 — 소문자로 접어 저장하므로 (1회차 리뷰가 보탬)
    veto = "term,strength,category,note\nkbo,strong,리그,\nKBO,strong,리그,\n"
    with pytest.raises(DictionaryError, match="중복 거부어 'kbo'"):
        load_dictionaries(_dict_dir_with_veto(tmp_path, veto))


def test_an_empty_term_is_rejected(tmp_path):
    with pytest.raises(DictionaryError, match="빈 칸 'term'"):
        load_dictionaries(_dict_dir_with_veto(tmp_path, "term,strength,category,note\n,strong,,\n"))


def test_category_and_note_may_be_empty(tmp_path):
    veto = "term,strength,category,note\nkbo,strong,,\n"
    dicts = load_dictionaries(_dict_dir_with_veto(tmp_path, veto))

    assert dicts.sports_veto == {"kbo": "strong"}


def test_a_changed_file_takes_effect_on_the_next_load(tmp_path):
    """**캐시가 옛 목록을 붙들지 않는다** (-198). 수집기는 폴링마다 사전을 다시 읽는다 —
    파일을 고치면 다음 주기에 새 판정기가 쓰여야 한다. 예전에는 빈 결과가 `lru_cache`에
    남아 재시작 전까지 적용되지 않았다."""
    header = "term,strength,category,note\n"
    target = _dict_dir_with_veto(tmp_path, header + "kbo,strong,리그,\n")
    before = load_dictionaries(target)
    assert is_sports("kbo 개막", before)
    assert not is_sports("kbl 개막", before)

    # **같은 경로**의 파일을 고쳐 다시 읽는다 — 운영에서 일어나는 일 그대로 (1회차 리뷰)
    (target / "sports_veto.csv").write_text(header + "kbl,strong,리그,\n", encoding="utf-8")
    after = load_dictionaries(target)
    assert is_sports("kbl 개막", after)
    assert not is_sports("kbo 개막", after), "옛 목록이 남아 있다"


def test_the_shipped_file_loads_and_has_both_strengths():
    """실제 파일이 로더의 규칙을 통과하고 두 등급이 모두 있다 — 등급 하나가 통째로 빠지면
    `is_sports`의 절반이 죽는데 아무 테스트도 눈치채지 못한다."""
    veto = _dicts().sports_veto

    assert veto
    assert set(veto.values()) == {"strong", "weak"}


# ── 군집 안에서의 동작 ───────────────────────────────────────────────────


def test_sports_articles_do_not_contribute_but_stay_in_the_denominator():
    """거부는 기사 단위이고 분모(`total`)는 줄이지 않는다.

    분모를 줄이면 스포츠가 대부분인 군집에서 소수의 진짜 언급이 100%가 되어 업종 비중이
    부풀려진다. 리뷰도 같은 판단이었다.

    아래는 4건 중 진짜 기아 기사가 1건이라 0.25 < DIRECT_MIN_RATIO(0.3)이다. 분모를
    줄였다면 1/1 = 1.0이 되어 라벨이 붙었을 것이다.
    """
    articles = [
        _article("기아, 3분기 영업이익 시장 기대치 상회"),
        _article(DRAFT),
        _article("타이거즈, 라이온즈 상대로 국내 최초 40홈런"),
        _article("프로야구 불펜 투수 삼진 기록"),
    ]
    labels, _companies = map_direct(articles, _dicts(), {})

    assert labels == {}, "분모가 줄면 이 단언이 깨진다"


def test_a_real_cluster_is_untouched_by_one_sports_article():
    """진짜 기사가 다수면 스포츠 한 건이 섞여도 라벨이 남는다."""
    articles = [
        _article("기아, 3분기 영업이익 시장 기대치 상회"),
        _article("기아 실적 발표 앞두고 증권가 목표주가 상향"),
        _article(DRAFT),
    ]
    labels, companies = map_direct(articles, _dicts(), {})

    assert ("KR", "000270") in companies
    assert ("KR", "030200") not in companies, "스포츠 기사의 KT는 들어오면 안 된다"
    # 업종은 자동차 하나, 비율은 3건 중 2건 → 0.67 (코드리뷰 2회차: 업종 키도 확인한다)
    assert set(labels) == {"auto"}
    assert labels["auto"] == pytest.approx(2 / 3)


# ── 간접 경로 ────────────────────────────────────────────────────────────


def test_sports_articles_are_kept_out_of_the_indirect_texts():
    """**배치의 간접 경로도 막는다** (코드리뷰 2회차 2026-09-09).

    `map_direct`가 종목을 안 붙여도 `run.py`는 군집 전체 원문을 이어서 매크로 게이트를
    본다. 야구 기사의 `달러`가 fx 게이트를 열면 그 군집에 간접 라벨이 붙는다.
    """
    sports = _article("KBO 외국인 선수, 100만 달러 계약 체결")
    real = _article("원·달러 환율 1,400원 돌파에 수출주 강세")

    texts = texts_for_indirect([sports, real], _dicts())

    assert len(texts) == 1
    assert "환율" in texts[0]
    assert texts_for_indirect([sports], _dicts()) == []


def test_an_all_sports_cluster_gets_no_indirect_label():
    """스포츠 기사만으로 이뤄진 군집은 매크로가 크게 움직인 날에도 간접 라벨이 없다."""
    macro_keywords = {"fx": {"달러", "환율"}}
    sensitivity = {("fx", "auto"): 0.8}
    moves, sigma = {"fx": 2.0}, {"fx": 0.5}      # z = 2.0 / (2·0.5) = 2 → cap 1 → conf 0.8

    cluster = [_article(DRAFT), _article("KBO 외국인 선수, 100만 달러 계약 체결")]

    kept = texts_for_indirect(cluster, _dicts())
    with_veto = map_indirect(kept, macro_keywords, sensitivity, moves, sigma)
    assert with_veto == {}

    # 걸러 내지 않으면 붙는다 — 이 단언이 위 단언의 의미를 지킨다
    raw = [f"{a['title']} {a['summary']}" for a in cluster]
    assert map_indirect(raw, macro_keywords, sensitivity, moves, sigma) == {"auto": ("up", 0.8)}
