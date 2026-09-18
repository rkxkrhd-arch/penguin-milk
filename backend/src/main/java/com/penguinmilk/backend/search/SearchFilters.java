package com.penguinmilk.backend.search;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.Industries;
import java.time.LocalDate;
import java.util.Map;
import java.util.Set;

/**
 * 검색 필터 — 006 FR-005·FR-007·FR-014, 계약 {@code search-matching.md} §7.
 *
 * <p>파라미터를 <b>검증한 뒤 SQL이 쓰는 모양으로 해소해</b> 담는다. 컨트롤러는 이 record를 만들고
 * 리포지토리는 필드를 그대로 바인딩한다 — 조건을 어디서도 다시 해석하지 않는다.
 *
 * <h2>{@code date}가 {@code period}를 이긴다</h2>
 * 추이 그래프 막대를 누르면 그 하루로 좁힌다(FR-007). 그때 화면에 걸려 있던 {@code period}는
 * <b>무시된다</b> — 계약 §7이 그렇게 정했다. 둘을 합치면(그 하루 <i>그리고</i> 최근 1주) 1주 밖의
 * 막대를 눌렀을 때 <b>0건</b>이 나온다. 사용자는 방금 누른 막대에 건수가 있는 것을 보았으므로
 * 그것을 버그로 읽는다.
 *
 * <p>그래서 {@link #from}과 {@link #on}은 <b>동시에 채워지지 않는다.</b> 이 record가 만들어지는
 * 순간 승자가 정해지고, SQL은 둘 다 {@code null 검사 + 조건}으로 단순히 얹는다.
 *
 * <h2>{@code companyId}는 US1의 그것과 다른 것이다</h2>
 * 이름이 같아 헷갈리기 쉬운데 <b>방향이 반대다.</b>
 *
 * <table>
 *   <tr><th></th><th>출처</th><th>SQL</th><th>효과</th></tr>
 *   <tr><td>US1 FR-016</td><td>검색어가 <b>종목 별칭</b>일 때 사전에서 찾은 종목</td>
 *       <td>{@code OR}</td><td>그 종목 관련 토픽을 결과에 <b>더한다</b></td></tr>
 *   <tr><td>US2 FR-014</td><td>002 종목 상세에서 <b>진입할 때 넘어온</b> 쿼리 파라미터</td>
 *       <td>{@code AND}</td><td>그 종목 관련 토픽으로 <b>좁힌다</b></td></tr>
 * </table>
 *
 * <p>그래서 리포지토리 파라미터 이름도 {@code aliasCompanyId}·{@code scopeCompanyId}로 갈라 두었다.
 * 하나로 합치면 `엔비디아`를 검색했을 때 넓히려던 조건이 좁히는 조건이 된다.
 *
 * <p>"관련"의 정의는 002 FR-017 하나다 — 직접 영향({@code topic_company}) ∪ 그 종목의 업종.
 * {@code SearchRepository.RELATED_TO_COMPANY}가 그 조건을 한 곳에 두고 두 방향이 같이 쓴다.
 *
 * @param country {@code topic.country_code} 완전 일치. {@code null}이면 전체
 * @param industry {@code topic.industry} 완전 일치. {@code null}이면 전체.
 *     <b>FR-002 ③의 업종 매칭과 다른 것이다</b> — 그건 검색어가 업종명일 때 결과를 넓히고,
 *     이건 사용자가 고른 필터로 좁힌다
 * @param companyId 종목 스코프(FR-014). {@code null}이면 전체
 * @param from {@code occurred_on >= from}. {@code null}이면 조건 없음
 * @param on {@code occurred_on = on}(FR-007 막대 클릭). {@code null}이면 조건 없음
 * @param until {@code occurred_on <= until}. <b>{@code asOf}가 왔을 때만 채워진다</b>(FR-017).
 *     기준 시점이 없는 평소에는 {@code null}이고 상한이 사라진다 — 오늘 이후 날짜의 토픽은
 *     애초에 없으므로 조건을 걸 이유가 없다
 * @param anchor 상대 창이 거꾸로 세는 출발점. 평소에는 <b>존이 고정된 오늘</b>이고, {@code asOf}가
 *     오면 그 날짜다. <b>다 쓰고 버리지 않고 들고 있는 이유</b>: 추이 그래프의 90일 창도 같은
 *     기준일을 써야 한다(계약 §10). DB의 {@code current_date}를 쓰면 세션 존에 따라 <b>결과
 *     목록과 그래프의 기준일이 갈린다</b> — UTC 컨테이너에서 KST 00~09시에 실제로 하루가 밀린다.
 *     값을 한 벌만 두어 그 사고를 구조로 막는다. 세션 안에서는 그래프도 그 주차에서 끝나야
 *     하므로 <b>같은 값이 셋을 한꺼번에 옮긴다</b>
 */
public record SearchFilters(String country, String industry, Long companyId,
        LocalDate from, LocalDate on, LocalDate until, LocalDate anchor) {

    /**
     * 국가 코드 6개 — 계약 {@code CountryCode} enum(전체 + 5개국).
     *
     * <p><b>{@code Countries}(002)를 쓰지 않는 이유</b>: {@code Countries.of()}는 모르는 코드를
     * 이름 자리에 그대로 넣어 돌려준다 — 화면이 비지 않게 하려는 <b>의도된 관용</b>이다. 필터에는
     * 그 관용이 독이다. {@code country=xx}가 조용히 통과해 <b>0건</b>이 되면 사용자는 "그 나라
     * 뉴스가 없다"로 읽는다. 필터는 모르는 값을 400으로 거부해야 한다.
     *
     * <p>목록을 여기 둔 대신 {@code SearchFiltersTest}가 {@code schema.sql}의 {@code country_code}
     * CHECK와 대조한다 — {@code Industries}에 했던 것과 같은 방식이다. 국가가 늘면 테스트가 먼저
     * 깨진다.
     */
    static final Set<String> COUNTRY_CODES = Set.of("kr", "us", "cn", "jp", "de");

    // `NONE` 상수는 두지 않는다. `anchor`가 필드로 들어온 뒤로는 "필터 없음"을 상수로 만들면
    // 그 안의 오늘이 클래스 로딩 시각에 굳는다 — JVM이 며칠 떠 있으면 배포일로 고정된다.
    // "필터가 하나도 없다"는 `any()`가 표현한다.

    /**
     * 파라미터를 검증하고 해소한다.
     *
     * <h2>{@code asOf}는 셋째 축이 아니다</h2>
     * 기간 어휘({@code period})와 우선순위({@code date} > {@code period})는 그대로 두고
     * <b>거꾸로 세는 출발점만 바꾼다.</b> 그래서 {@code asOf}가 와도 위 표를 다시 쓸 일이 없다.
     *
     * <p>동시에 <b>상한이 된다.</b> 상대 창은 기준일에서 거꾸로만 세므로 창의 끝이 곧 기준일이고,
     * {@code period=all}이면 시작이 없으니 상한만 남는다. 상한을 걸지 않으면 {@code asOf}가 창의
     * 시작만 옮겨 <b>2020년 주차에서 검색했는데 2026년 기사가 맨 위에 온다</b> — 이 파라미터가
     * 존재하는 이유와 정면으로 어긋난다.
     *
     * @param date 그 하루로 좁힌다(FR-007). {@code period}를 이긴다
     * @param asOf 기준 시점(FR-017). {@code null}이면 {@code today}가 기준이고 상한이 없다
     * @param today 오늘. 존 고정 책임은 부르는 쪽에 있다({@link SearchPeriod#startFrom})
     * @throws CustomError 계약 enum에 없는 {@code period}·{@code country}·{@code industry}면
     *     {@code VALIDATION}. <b>조용히 무시하지 않는다</b> — 무시된 필터는 사용자에게
     *     "필터가 안 먹는다"가 아니라 "결과가 저렇다"로 보인다. 미래 {@code asOf}와 그보다 뒤인
     *     {@code date}도 같은 이유로 거부한다
     */
    static SearchFilters of(String period, String country, String industry, Long companyId,
            LocalDate date, LocalDate asOf, LocalDate today) {
        SearchPeriod window = SearchPeriod.of(period);
        String countryCode = require(country, COUNTRY_CODES, "country");
        String industryCode = require(industry, Industries.codes(), "industry");

        // 미래를 기준으로 삼는 것은 이 파라미터의 뜻과 어긋난다. 조용히 오늘로 당기지 않는다 —
        // 그러면 화면이 `2027년 기준`이라 말하면서 오늘 결과를 그린다.
        if (asOf != null && asOf.isAfter(today)) {
            throw new CustomError(ErrorCode.VALIDATION, "기준 시점이 오늘보다 뒤입니다",
                    Map.of("asOf", "<= " + today));
        }
        // 막대는 기준 시점까지만 그려지므로 화면에서는 나올 수 없는 조합이다. 주소는 사람이
        // 고칠 수 있고, 그대로 두면 상한과 부딪쳐 0건이 된다 — 빈 목록은 이유를 말하지 않는다.
        if (asOf != null && date != null && date.isAfter(asOf)) {
            throw new CustomError(ErrorCode.VALIDATION, "고른 날짜가 기준 시점보다 뒤입니다",
                    Map.of("date", "<= " + asOf));
        }

        LocalDate anchor = asOf == null ? today : asOf;
        // date가 period를 이긴다(계약 §7) — 둘을 함께 걸지 않는다. 위 docblock 참고.
        LocalDate from = date == null ? window.startFrom(anchor) : null;

        return new SearchFilters(countryCode, industryCode, companyId, from, date, asOf, anchor);
    }

    /**
     * 필터가 하나라도 걸려 있는가.
     *
     * <p>0건일 때 두 상황을 가르는 데 쓴다(FR-009) — <b>필터 때문에 0건이면 제안을 주지 않는다.</b>
     * <p><b>기준 시점도 필터로 센다.</b> 세션 안에서 사건 창의 맨 앞 주차를 보면 {@code 1개월}
     * 창이 창 밖으로 나가 0건이 나오는데, 그때 "요즘 급증한 키워드"를 제안하는 것은 2020년을
     * 보는 사람에게 2026년을 권하는 셈이다. 화면은 대신 범위를 넓히라고 안내한다(FR-009).
     *
     * <p>필터를 걷어내면 결과가 있는데 다른 키워드를 제안하는 것은 엉뚱한 안내다. 화면은 대신 필터
     * 해제를 안내한다. (제안 생성 자체는 US4 T031·T032.)
     */
    boolean any() {
        return country != null || industry != null || companyId != null
                || from != null || on != null || until != null;
    }

    private static String require(String value, Set<String> allowed, String name) {
        if (value == null) {
            return null;
        }
        if (!allowed.contains(value)) {
            throw new CustomError(ErrorCode.VALIDATION, "지원하지 않는 " + name + " 값입니다",
                    Map.of(name, "allowed: " + String.join(", ", allowed)));
        }
        return value;
    }
}
