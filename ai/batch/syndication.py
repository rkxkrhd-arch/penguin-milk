"""신디케이션 병합 (S15P21E103-165, FR-005 확장).

FR-005는 "같은 기사가 여러 소스로 들어오면 정규화 URL로 병합한다"였다. 그 규칙이 잡는
것은 **같은 URL이 GDELT와 RSS 양쪽으로 들어오는 경우**이고, 통신사·원매체의 기사를 다른
매체가 **자기 URL로 재게재하는 경우**는 들어 있지 않았다.

실제로 관측된 것 (미국 파티션, 2026-09-07):

    fool.com   06:45  톤 1.03  Chevron Stayed in Venezuela for 20 Years While Rivals Left...
    aol.com    05:30  톤 1.23  (제목 동일)
    yahoo.com  05:15  톤 1.38  (제목 동일)

Motley Fool의 기사를 AOL과 Yahoo가 받아 실은 것이다. 도메인이 다르므로 `urlnorm`이
아무리 정규화해도 키가 셋으로 갈리고, `topic_article`의 `UNIQUE (topic_id, article_key)`도
셋 다 통과시킨다.

`urlnorm`을 도메인 무시로 고치는 방향은 택하지 않았다. 그 모듈의 판단("과한 정규화는 다른
기사를 같은 키로 합치는 위험이 있고, 그건 누락보다 나쁘다")이 옳고, 재게재는 URL의 문제가
아니라 **내용이 같다**는 문제이기 때문이다.

기사 단위로 세는 값이 전부 부풀려지므로 화면만의 문제가 아니었다:

    keyword_daily   doc_counts가 기사 단위(FR-012)라 키워드가 세 번 세어진다
                    → 006 검색의 추이 막대가 이 값을 그린다
    톤 평균         기사 하나의 사본 셋이 평균에 들어간다
    근거 기사 수    `3건`으로 보이지만 실제 기사는 하나다
    대표 키워드     cluster_tokens에 같은 토큰이 세 벌 → c-TF-IDF 가중이 달라진다
    직접 매핑       map_direct의 분모가 군집 기사 수라 언급 비율이 올라간다
    노이즈 비율     군집이 실제보다 커져 노이즈가 낮게 나온다

마지막 항목은 T068(노이즈 목표치 재검토)과 **반대 방향**이다. 이 병합이 들어가면 측정되는
노이즈 비율이 올라간다. T068의 스윕 수치는 신디케이션이 섞인 값이므로 다시 재야 한다.

판정 근거가 제목뿐인 이유
-------------------------
GDELT는 본문을 주지 않는다(`news_gdelt.py`의 `summary: ""`). 그래서 `embed.article_text`가
쓰는 텍스트도 제목 하나다. 두 가지가 따라온다.

첫째, **사본은 임베딩이 같다.** 제목이 같으면 벡터도 같으므로 세 건은 반드시 같은 군집에
들어간다. 군집은 이미 이들을 같은 사건으로 보고 있었고, 세지 않기만 하면 됐다.

둘째, **제목이 같으면 하류 계산에서 구별할 방법이 없다.** 키워드·군집·업종 매핑이 모두
제목에서 나오므로 사본을 두 번 세는 것은 정보를 더하지 않고 가중만 곱한다.

`summary`를 키에 넣지 않은 것도 그래서다. GDELT는 항상 비어 있어 판정에 기여하지 못하고,
국내 RSS는 통신사 기사를 받을 때 매체가 자기 요약을 붙이는 경우가 있어 오히려 병합을
놓친다.

멱등이다
--------
병합한 목록을 다시 병합해도 결과가 같다. 병합 뒤에는 제목이 모두 다르므로 두 번째 호출은
아무것도 하지 않는다. `run_partition`과 `process_partition` 양쪽에서 불러도 안전한 것이
이 성질 덕분이며, 그래서 두 함수가 각자 독립적으로 옳다 — 어느 쪽을 직접 부르는 호출자도
중복된 목록을 받지 않는다.
"""

import unicodedata

# 접미·접두를 떼지 않는다. `- AOL`처럼 매체가 붙이는 꼬리를 벗기면 병합이 늘지만, 제목
# 끝을 다르게 쓰는 서로 다른 기사를 합칠 위험이 함께 커진다. urlnorm과 같은 판단이다.


def normalize_title(title: str | None) -> str:
    """제목을 병합 키로 만든다 — NFKC · 공백 정리 · 대소문자 무시까지만.

    NFKC를 먼저 거는 이유: 전각 영문·기호가 섞인 제목(일본·중국 매체)이 같은 기사인데
    다른 키가 되는 것을 막는다. `split()`은 연속 공백과 탭·개행을 한꺼번에 정리한다.

    `casefold()`를 쓴다 — `lower()`보다 넓게 접어서 독일어 ß 같은 글자도 맞춰 준다.
    """
    if not title:
        return ""
    return " ".join(unicodedata.normalize("NFKC", title).split()).casefold()


def _order(article: dict) -> tuple:
    """대표 선정 순서 — 이른 시각 우선, 같으면 `article_key`가 작은 것.

    `published_at`을 `str()`로 감싼다. 파티션에 따라 문자열(JSONL)이나 datetime(Parquet)로
    들어오는데, 한 파티션 안에서는 타입이 일정하므로 비교가 일관되고 결정적이다(FR-014).
    타입이 섞이면 datetime과 str을 직접 비교해 TypeError가 난다.
    """
    return (str(article.get("published_at") or ""), article.get("article_key") or "")


def merge_syndicated(articles: list[dict]) -> tuple[list[dict], int]:
    """정규화 제목이 같은 기사를 한 건으로 접는다. 반환: (병합된 목록, 접힌 건수).

    **대표의 필드를 그대로 쓴다.** 사본 셋의 톤을 평균하는 안도 있었지만, 화면이 기사별
    톤을 그대로 보여주므로 어느 원천도 말하지 않은 숫자가 생긴다. 사본의 톤이 다른 것은
    재게재 매체의 광고·위젯이 본문에 섞여서이고, 그 차이를 평균해 얻는 값의 의미가 분명하지
    않다.

    대표로 원저작자를 고르지 않는다. 위 관측에서 원문인 fool.com이 **가장 늦은** 06:45였다.
    GDELT의 시각은 관측 시점이라 발행 순서와 다르고, 원저작자를 판정할 필드가 없다. 없는
    근거로 고르는 대신 "우리가 처음 본 것"을 남긴다.

    **제목이 빈 기사는 병합하지 않는다.** GDELT 파싱이 제목을 못 뽑으면 `""`가 되는데
    (`news_gdelt.py`), 그것들을 한 키로 묶으면 서로 무관한 기사가 통째로 한 건이 된다.

    순서는 **그룹이 처음 나타난 자리**에 대표를 놓는다. 원본 목록의 모양을 가장 적게
    흔들면서 결정적이다 — 군집화가 입력 순서에 의존할 수 있으므로 여기서 목록을 새로
    정렬해 버리면 안 된다.

    남는 위험: 같은 날 같은 나라에서 **제목이 우연히 같은 다른 기사**는 잘못 합쳐진다
    (`오늘의 증시` 같은 정기 칼럼 제목). 다만 제목이 우리가 가진 텍스트의 전부이므로,
    합치지 않아도 키워드·군집·매핑에서 두 기사는 이미 구별되지 않는다. 잃는 것은 기사
    건수 하나다. 실데이터에서 빈도가 관측되면 다시 본다.
    """
    groups: dict[str, list[dict]] = {}
    merged: list[dict] = []        # 제목이 빈 기사는 여기로 바로 통과한다
    slots: list[str | None] = []   # 각 자리가 어느 그룹인지 (None이면 통과분)

    for article in articles:
        key = normalize_title(article.get("title"))
        if not key:
            merged.append(article)
            slots.append(None)
            continue
        if key not in groups:
            groups[key] = []
            slots.append(key)
            merged.append(article)  # 자리만 잡아 둔다. 대표는 아래에서 정한다
        groups[key].append(article)

    representatives = {key: min(members, key=_order) for key, members in groups.items()}
    out = [
        representatives[key] if key is not None else article
        for key, article in zip(slots, merged, strict=True)
    ]
    return out, len(articles) - len(out)
