package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.wallet.Order;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

/**
 * 세션이 보는 시장 자료 — <b>모든 메서드의 첫 인자가 {@link AsOfCursor}다</b>(009 FR-035·FR-036 · S48).
 *
 * <p>게이트는 SQL 안에 있다: 날짜 조건이 {@code :#{#cursor.weekEndOn()}}으로 <b>커서에서 직접</b> 묶인다.
 * 호출자가 날짜를 따로 넘기는 자리가 없으므로 "실수로 오늘을 넘긴" 조회가 성립하지 않는다. 날짜를 하나
 * 더 받는 메서드(직전 주차 종가·구간 시작 지수)도 커서 조건을 <b>함께</b> 단다 — 그 날짜가 커서를 넘으면
 * 결과가 커서에서 잘린다. 이 형태는 {@code ReplayQueryRepositoryTest}가 리플렉션으로 강제한다.
 *
 * <p>도메인 타입이 {@code Order}인 것은 {@link #findRunOrders}가 주문 엔티티를 그대로 돌려주기 때문이다.
 * 나머지는 전부 네이티브 projection이라 도메인 타입과 무관하다({@code topic}·{@code daily_price} 등에
 * 엔티티를 만들지 않는다 — 001 FR-027).
 *
 * <p>실시간 현재가·현재 환율·시계를 읽는 메서드는 없다. 세션의 지금은 커서다(package-info).
 */
public interface ReplayQueryRepository extends Repository<Order, Long> {

    // ── 종가 ───────────────────────────────────────────────────────

    /** 종목당 한 행 — 기준일 이하의 마지막 거래일 종가. */
    interface CloseRow {
        Long getCompanyId();

        LocalDate getTradeDate();

        BigDecimal getCloseLocal();
    }

    /**
     * 종목들의 {@code onOrBefore} 이하 마지막 종가. 주차 화면의 현재 종가는 {@code onOrBefore = 커서}로,
     * 직전 주차 종가는 직전 종료일로 부른다 — 둘 다 커서 조건이 함께 걸려 커서를 넘지 못한다.
     * {@code companyIds}가 비어 있으면 부르지 않는다(호출자 책임 — {@code in ()}은 SQL 오류다).
     */
    @Query(value = """
            select distinct on (p.company_id)
                   p.company_id  as companyId,
                   p.trade_date  as tradeDate,
                   p.close_local as closeLocal
              from daily_price p
             where p.company_id in (:companyIds)
               and p.trade_date <= :onOrBefore
               and p.trade_date <= :#{#cursor.weekEndOn()}
             order by p.company_id, p.trade_date desc
            """, nativeQuery = true)
    List<CloseRow> findLastCloses(@Param("cursor") AsOfCursor cursor, @Param("onOrBefore") LocalDate onOrBefore,
            @Param("companyIds") Collection<Long> companyIds);

    // ── 토픽 ───────────────────────────────────────────────────────

    /** 그 주의 토픽 한 행. {@code keywords}는 폴백 제목용 대표 키워드 상위 3개(` · `로 이음). */
    interface TopicRow {
        Long getId();

        LocalDate getOccurredOn();

        String getCountryCode();

        String getIndustry();

        String getDirection();

        String getImpact();

        String getTitle();

        String getKeywords();

        int getArticleCount();

        boolean getViewed();
    }

    /**
     * 그 주에 발생한 토픽(FR-033 ②) — 발생일이 주차 첫날 이상 <b>커서 이하</b>. 업종 라벨 없는 토픽은
     * 미노출(007 FR-014). {@code viewed}는 이 세션의 열람 기록(어느 주차든)에 있는가다(FR-047).
     *
     * <p><b>정렬은 보도량이 아니라 실현된 가격 반응이다</b>(FR-033-A, 2026-09-17). {@code direct}
     * 토픽은 연결된 종목의 {@code occurred_on} 이후 첫 종가(커서 이하로 이미 관측된 값만) 등락률의
     * 절댓값 × {@code confidence} — 종목이 여럿이면 최댓값. {@code indirect} 토픽은 {@code confidence}
     * 그대로를 쓴다 — 그 값이 이미 007 {@code map_indirect}가 거시 변수 변동을 σ₂₀로 정규화하고
     * {@code sensitivity.csv} 민감도를 곱해 낸 결과라, {@code macro_daily}를 여기서 다시 조회하지
     * 않는다(헌법 V, 같은 계산 두 벌 금지).
     *
     * <p><b>가격 반응을 못 구한 {@code direct} 토픽은 0이다, {@code confidence}로 떨어지지 않는다</b>
     * (2026-09-17 정정, S15P21E103-268). {@code direct}의 {@code confidence}는 개체명 사전이
     * 회사 이름을 정확히 찾았다는 확신일 뿐 시장 충격 크기가 아니다 — 거의 항상 1.000이다. 우리
     * 거래 유니버스(KR·US 48종목) 밖의 회사(Allianz·BMW 등 kr/us가 아닌 국가의 토픽)를 가리키는
     * {@code direct} 토픽은 {@code topic_company} 행이 아예 없는데, 여기서 {@code confidence}로
     * 떨어지면 이 부류 수백 건이 전부 1.000 동점이 되어 사실상 {@code id desc}(최근 생성 순)로
     * 뒤바뀐다 — 실측(2026-09-17, 한 날짜에서 101건 중 73건 동점)으로 확인했다. {@code confidence}가
     * 진짜 충격 크기를 뜻하는 것은 {@code indirect}뿐이다.
     *
     * <p><b>독일(`de`) 토픽은 아예 뺀다</b>(2026-09-17). 기사 제목이 원문 그대로 오는데(FR-009-A)
     * 독일어 번역 품질이 낮아 `wirtschaft · bonds · commerzbank`처럼 사람이 읽을 수 없는 제목이
     * 섞인다. 정렬 순서를 바꿔도 애초에 읽을 수 없는 토픽이 위에 뜨는 문제는 그대로라, 이 화면
     * 에서는 제외하고 나머지를 그대로 우선순위 순으로 보인다. 005 뉴스 페이지는 손대지 않는다
     * — 거기는 열람 전용 국가로 이미 안내하고 있고(001), 이 정정은 과거 모의투자 주차 화면만의
     * 것이다.
     */
    @Query(value = """
            select t.id,
                   t.occurred_on  as occurredOn,
                   t.country_code as countryCode,
                   t.industry, t.direction, t.impact, t.title,
                   (select string_agg(k.term, ' · ' order by tk.weight desc)
                      from (select tk2.keyword_id, tk2.weight
                              from topic_keyword tk2
                             where tk2.topic_id = t.id
                             order by tk2.weight desc
                             limit 3) tk
                      join keyword k on k.id = tk.keyword_id)         as keywords,
                   (select count(*) from topic_article a where a.topic_id = t.id) as articleCount,
                   exists (select 1 from replay_week_view v
                            where v.session_id = :#{#cursor.sessionId()}
                              and v.topic_id = t.id)                  as viewed
              from topic t
             where t.occurred_on >= :weekStart
               and t.occurred_on <= :#{#cursor.weekEndOn()}
               and t.industry is not null
               and t.country_code <> 'de'
             order by
               coalesce(
                 (select max(abs((p2.close_local - p1.close_local) / nullif(p1.close_local, 0)) * t.confidence)
                    from topic_company tc
                    join lateral (
                          select close_local from daily_price
                           where company_id = tc.company_id and trade_date <= t.occurred_on
                           order by trade_date desc limit 1
                         ) p1 on true
                    join lateral (
                          select close_local from daily_price
                           where company_id = tc.company_id and trade_date > t.occurred_on
                             and trade_date <= :#{#cursor.weekEndOn()}
                           order by trade_date asc limit 1
                         ) p2 on true
                   where tc.topic_id = t.id),
                 case when t.impact = 'indirect' then t.confidence else 0 end
               ) desc,
               t.id desc
            """, nativeQuery = true)
    List<TopicRow> findWeekTopics(@Param("cursor") AsOfCursor cursor, @Param("weekStart") LocalDate weekStart);

    /**
     * 토픽들에 직접 연결된 종목(관심 종목 해석) — 연결의 발생일도 커서 이하만. 한국·미국 둘 다
     * 온다(2026-09-17 — 거래 시장을 미국만에서 한국·미국으로 넓혔다, FR-022 개정).
     */
    @Query(value = """
            select distinct tc.company_id
              from topic_company tc
             where tc.topic_id in (:topicIds)
               and tc.occurred_on <= :#{#cursor.weekEndOn()}
            """, nativeQuery = true)
    List<Long> findTopicCompanyIds(@Param("cursor") AsOfCursor cursor, @Param("topicIds") Collection<Long> topicIds);

    /** 열람 기록에 쓸 토픽 — 커서 이하에 존재하고 노출 가능한 것만 {@code occurred_on}을 준다. */
    @Query(value = """
            select t.occurred_on
              from topic t
             where t.id = :topicId
               and t.industry is not null
               and t.occurred_on <= :#{#cursor.weekEndOn()}
            """, nativeQuery = true)
    Optional<LocalDate> findVisibleTopicOccurredOn(@Param("cursor") AsOfCursor cursor, @Param("topicId") Long topicId);

    // ── 주차 재무 ───────────────────────────────────────────────────

    /** {@code replay_week_metric} 한 행. 결손은 {@code null} — 0 금지. */
    interface MetricRow {
        Long getCompanyId();

        LocalDate getAsOfOn();

        BigDecimal getPer();

        BigDecimal getPbr();

        BigDecimal getRevenueYoy();

        BigDecimal getOpYoy();

        BigDecimal getOpMargin();

        BigDecimal getDebtRatio();

        /** {@code -1} 또는 {@code 1}. {@code IndustryMetricAverage.ofSign}이 받는 타입에 맞춰 BigDecimal로 읽는다. */
        BigDecimal getOcfSign();
    }

    /**
     * (프리셋, 주차)의 재무(FR-038). 공시일 상한 {@code as_of_on}이 커서 이하인 것만 — 직전 주차 값을
     * 읽을 때도 같은 조건이라 커서를 넘는 행은 나오지 않는다(SC-013).
     */
    @Query(value = """
            select m.company_id  as companyId,
                   m.as_of_on    as asOfOn,
                   m.per, m.pbr,
                   m.revenue_yoy as revenueYoy,
                   m.op_yoy      as opYoy,
                   m.op_margin   as opMargin,
                   m.debt_ratio  as debtRatio,
                   m.ocf_sign    as ocfSign
              from replay_week_metric m
             where m.preset_id = :presetId
               and m.week_no = :weekNo
               and m.as_of_on <= :#{#cursor.weekEndOn()}
            """, nativeQuery = true)
    List<MetricRow> findWeekMetrics(@Param("cursor") AsOfCursor cursor, @Param("presetId") Long presetId,
            @Param("weekNo") int weekNo);

    // ── 달력 · 지수 ─────────────────────────────────────────────────

    /**
     * 한국·미국 거래일 수 — 0이면 그 주차는 매매를 막고 평가만 한다(FR-030). 둘 중 <b>하나라도</b>
     * 그 주에 열렸으면 그 주는 거래 가능이다(2026-09-17, FR-022 개정 — 요일 단위로 시장별
     * 정확히 맞추지 않는다). 종목별 실제 체결가는 그 종목 시장의 커서 이하 마지막 종가를 그대로
     * 쓰므로(`closesAt`) 그 주에 그 시장이 쉬었어도 자연스럽게 직전 거래일 종가로 채워진다 —
     * 새 규칙이 아니라 원래 있던 폴백이다.
     */
    @Query(value = """
            select count(*)
              from market_calendar c
             where c.market in ('US', 'KR')
               and c.is_trading_day
               and c.cal_date between :from and :to
               and c.cal_date <= :#{#cursor.weekEndOn()}
            """, nativeQuery = true)
    long countTradingDays(@Param("cursor") AsOfCursor cursor, @Param("from") LocalDate from,
            @Param("to") LocalDate to);

    interface SpxRow {
        LocalDate getObsDate();

        BigDecimal getClose();
    }

    /** S&P500 종가 — 기준일 이하 최신(FR-044). 보간하지 않는다. */
    @Query(value = """
            select m.obs_date as obsDate, m.value as close
              from macro_daily m
             where m.variable = 'spx'
               and m.obs_date <= :onOrBefore
               and m.obs_date <= :#{#cursor.weekEndOn()}
             order by m.obs_date desc
             limit 1
            """, nativeQuery = true)
    Optional<SpxRow> findSpxCloseOnOrBefore(@Param("cursor") AsOfCursor cursor,
            @Param("onOrBefore") LocalDate onOrBefore);

    // ── 회차 기록 ───────────────────────────────────────────────────

    /**
     * 이 회차의 주문 전부, 체결 순. 지갑을 {@code run_id}로 집는다 — 사용자 기준 조회를 두지 않는 것은
     * {@code OrderRepository}와 같은 이유다(FR-024).
     */
    @Query("""
            select o
              from Order o join Wallet w on w.id = o.walletId
             where w.runId = :#{#cursor.runId()}
               and w.kind = 'replay'
             order by o.executedAt asc, o.id asc
            """)
    List<Order> findRunOrders(@Param("cursor") AsOfCursor cursor);

    /** 열람 기록 한 행 — 타임라인의 열람 쪽(FR-047). */
    interface ViewRow {
        int getWeekNo();

        Long getTopicId();

        String getTitle();

        LocalDate getOccurredOn();
    }

    @Query(value = """
            select v.week_no     as weekNo,
                   v.topic_id    as topicId,
                   t.title,
                   t.occurred_on as occurredOn
              from replay_week_view v
              join topic t on t.id = v.topic_id
             where v.session_id = :#{#cursor.sessionId()}
             order by v.week_no, v.viewed_at, v.topic_id
            """, nativeQuery = true)
    List<ViewRow> findRunViews(@Param("cursor") AsOfCursor cursor);
}
