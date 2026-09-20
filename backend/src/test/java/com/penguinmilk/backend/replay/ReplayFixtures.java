package com.penguinmilk.backend.replay;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oidcLogin;

import com.penguinmilk.backend.auth.PenguinPrincipal;
import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.user.UserRepository;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.temporal.TemporalAdjusters;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.core.oidc.OidcIdToken;
import org.springframework.security.oauth2.core.oidc.user.DefaultOidcUser;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/**
 * 009 통합 테스트 픽스처 — seed의 2026년 달력·일봉 안에 프리셋을 세운다.
 *
 * <p>seed({@code seed/R__*.sql})에는 {@code market_calendar} 2026년, {@code daily_price} 최근 90거래일,
 * {@code fx_rate} 1행(최근 거래일)만 있고 {@code news_day_status}·{@code scenario_preset}·{@code macro_daily}는
 * 비어 있다. 그래서 프리셋은 "오늘 기준 N주 전 월요일"에서 시작하고, 구간의 {@code news_day_status}와
 * 환율은 테스트가 넣는다. 전부 {@code @Transactional} 테스트 안에서 넣으므로 롤백된다.
 */
final class ReplayFixtures {

    private ReplayFixtures() {
    }

    /** 오늘이 속한 주의 월요일에서 {@code weeks}주 전 월요일. */
    static LocalDate mondayWeeksAgo(int weeks) {
        return LocalDate.now().with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)).minusWeeks(weeks);
    }

    /** 프리셋 한 개. {@code weeks}주 × 7일 구간. 검수 여부와 무관하게 해설을 넣는다(CHECK: 검수 = 해설 있음). */
    static long preset(JdbcTemplate jdbc, LocalDate startOn, int weeks, boolean reviewed) {
        LocalDate endOn = startOn.plusDays(7L * weeks - 1);
        return jdbc.queryForObject("""
                insert into scenario_preset (title, blurb, start_on, end_on, weeks, commentary, reviewed, reviewed_on)
                values (?, ?, ?, ?, ?, ?, ?, ?)
                returning id
                """, Long.class, "테스트 구간 " + startOn, "무슨 일이 있었는지 한 줄", startOn, endOn, weeks,
                "사람이 쓴 해설", reviewed, reviewed ? LocalDate.now() : null);
    }

    /** 구간 전체를 백필 완료로 표시한다(미국 한 나라만 — 한 나라라도 끝난 날은 열 수 있는 날이다). */
    static void coverDays(JdbcTemplate jdbc, LocalDate from, LocalDate to) {
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
            jdbc.update("""
                    insert into news_day_status (country_code, occurred_on, topic_count, completed_at, source)
                    values ('us', ?, 1, now(), 'backfill')
                    on conflict do nothing
                    """, d);
        }
    }

    /**
     * 그 구간의 거래일 달력을 만든다 — 평일은 열고 주말은 닫는다.
     *
     * <p><b>seed 달력은 2026년만 담는다.</b> 확정 창(2020·2022)을 쓰는 테스트는 이 헬퍼로 그 구간을
     * 알려 주어야 한다: 목록 게이트가 <b>"달력이 모르는 날이 하나라도 있으면 내보내지 않는다"</b>이기
     * 때문이다(fail-closed, {@code ScenarioPresetRepository.PLAYABLE}).
     */
    static void calendarDays(JdbcTemplate jdbc, LocalDate from, LocalDate to) {
        jdbc.update("""
                insert into market_calendar (market, cal_date, is_trading_day, open_at, close_at)
                select m.market, d::date,
                       extract(isodow from d) < 6,
                       case when extract(isodow from d) < 6
                            then (d::date || ' 09:30')::timestamp at time zone 'UTC' end,
                       case when extract(isodow from d) < 6
                            then (d::date || ' 16:00')::timestamp at time zone 'UTC' end
                  from generate_series(?::date, ?::date, interval '1 day') d,
                       (values ('KR'), ('US')) as m(market)
                    on conflict do nothing
                """, from, to);
    }

    /**
     * <b>거래일만</b> 백필 완료로 표시한다 — 현실과 같은 모양이다.
     *
     * <p>기사는 거래일에 귀속되므로(007 FR-004) 주말에는 {@code news_day_status} 행이 생길 수 없다.
     * {@link #coverDays}는 달력일 전부를 채우는데, 그것은 운영에서 도달할 수 없는 상태다 —
     * 게이트가 거래일만 요구하는지 보려면 이쪽을 써야 한다.
     */
    static void coverTradingDays(JdbcTemplate jdbc, LocalDate from, LocalDate to) {
        jdbc.update("""
                insert into news_day_status (country_code, occurred_on, topic_count, completed_at, source)
                select 'us', d::date, 1, now(), 'backfill'
                  from generate_series(?::date, ?::date, interval '1 day') d
                 where exists (select 1 from market_calendar c
                                where c.cal_date = d::date and c.is_trading_day)
                    on conflict do nothing
                """, from, to);
    }

    /** 검수 완료 + 구간 전체 백필 — 목록에 나오고 시작할 수 있는 프리셋. */
    static long playablePreset(JdbcTemplate jdbc, LocalDate startOn, int weeks) {
        long id = preset(jdbc, startOn, weeks, true);
        coverDays(jdbc, startOn, startOn.plusDays(7L * weeks - 1));
        return id;
    }

    static void fx(JdbcTemplate jdbc, OffsetDateTime asOf, String rate) {
        jdbc.update("insert into fx_rate (as_of, rate, source) values (?, ?::numeric, 'test') on conflict do nothing",
                java.sql.Timestamp.from(asOf.toInstant()), rate);
    }

    /** 그 날 11:00 KST 고시. */
    static void fxOn(JdbcTemplate jdbc, LocalDate date, String rate) {
        fx(jdbc, date.atTime(11, 0).atOffset(java.time.ZoneOffset.ofHours(9)), rate);
    }

    static void spx(JdbcTemplate jdbc, LocalDate obsDate, String value) {
        jdbc.update("insert into macro_daily (variable, obs_date, value) values ('spx', ?, ?::numeric) on conflict do nothing",
                obsDate, value);
    }

    static long topic(JdbcTemplate jdbc, LocalDate occurredOn, String country, String industry, String title) {
        return topic(jdbc, occurredOn, country, industry, title, "direct", "0.9");
    }

    /** {@code impact}·{@code confidence}를 고르는 자리 — FR-033-A 정렬 테스트가 {@code indirect}를 쓴다. */
    static long topic(JdbcTemplate jdbc, LocalDate occurredOn, String country, String industry, String title,
            String impact, String confidence) {
        return jdbc.queryForObject("""
                insert into topic (cluster_id, country_code, occurred_on, industry, direction, impact, confidence,
                                   title, summary, prompt_version, generated_at)
                values (?, ?, ?, ?, 'down', ?, ?::numeric, ?, '요약', 'v1', now())
                returning id
                """, Long.class, "fx-" + occurredOn + "-" + System.nanoTime(), country, occurredOn, industry, impact,
                confidence, title);
    }

    static void topicCompany(JdbcTemplate jdbc, long topicId, long companyId, LocalDate occurredOn) {
        jdbc.update("insert into topic_company (topic_id, company_id, occurred_on) values (?, ?, ?)", topicId,
                companyId, occurredOn);
    }

    static void dailyPrice(JdbcTemplate jdbc, long companyId, LocalDate tradeDate, String close) {
        jdbc.update("""
                insert into daily_price (company_id, trade_date, close_local, volume) values (?, ?, ?::numeric, 1000)
                on conflict (company_id, trade_date) do update set close_local = excluded.close_local
                """, companyId, tradeDate, close);
    }

    static void weekMetric(JdbcTemplate jdbc, long presetId, int weekNo, long companyId, LocalDate asOfOn,
            String per, String pbr, Integer ocfSign) {
        jdbc.update("""
                insert into replay_week_metric (preset_id, week_no, company_id, as_of_on, per, pbr, ocf_sign)
                values (?, ?, ?, ?, ?::numeric, ?::numeric, ?)
                """, presetId, weekNo, companyId, asOfOn, per, pbr, ocfSign);
    }

    /**
     * 그 시장이 통째로 쉬는 주. 한국·미국 둘 다 닫아야 그 주차가 {@code tradable=false}다
     * (2026-09-17, FR-030 개정 — 한쪽만 닫으면 다른 쪽으로 여전히 거래 가능이다).
     */
    static void closeMarket(JdbcTemplate jdbc, String market, LocalDate from, LocalDate to) {
        jdbc.update("""
                update market_calendar set is_trading_day = false, open_at = null, close_at = null
                 where market = ? and cal_date between ? and ?
                """, market, from, to);
    }

    static void closeUsMarket(JdbcTemplate jdbc, LocalDate from, LocalDate to) {
        closeMarket(jdbc, "US", from, to);
    }

    /** 커서 종료일 이하 마지막 미국 거래일의 종가 — 기대값을 seed에서 읽는다. */
    static Map<String, Object> lastClose(JdbcTemplate jdbc, long companyId, LocalDate onOrBefore) {
        List<Map<String, Object>> rows = jdbc.queryForList("""
                select trade_date, close_local from daily_price
                 where company_id = ? and trade_date <= ? order by trade_date desc limit 1
                """, companyId, onOrBefore);
        return rows.isEmpty() ? null : rows.get(0);
    }

    static long userId(UserRepository users, String sub) {
        return users.findByGoogleSub(sub).orElseThrow().getId();
    }

    static long companyId(CompanyRepository companies, String market, String code) {
        return companies.findByMarket(market).stream().filter(c -> c.getCode().equals(code))
                .findFirst().map(Company::getId).orElseThrow();
    }

    /** {@code OrderServiceIT.penguin2()}와 같은 로그인 — 닉네임 확정된 사용자. */
    static RequestPostProcessor login(long userId, String sub, String nickname) {
        SecurityMockMvcRequestPostProcessors.OidcLoginRequestPostProcessor login = oidcLogin();
        return login.oidcUser(PenguinPrincipal.of(new DefaultOidcUser(
                List.of(new SimpleGrantedAuthority("OIDC_USER")),
                new OidcIdToken("t", Instant.now(), Instant.now().plusSeconds(3600), Map.of("sub", sub))),
                userId, nickname));
    }
}
