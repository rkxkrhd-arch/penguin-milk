package com.penguinmilk.backend.wallet;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.hibernate.annotations.Immutable;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * orders — 001에서는 읽기 전용 매핑. 쓰기(체결)는 003이 한다({@link #record}).
 *
 * <p>{@code @Immutable}은 Hibernate에서 UPDATE만 막는다 — INSERT는 허용되므로 append-only 체결에 맞는다.
 * 004의 T+1 채점({@code scored_*})은 그때 이 매핑에서 {@code @Immutable}을 걷어내거나 별도 경로로 채운다.
 */
@Entity
@Immutable
@Table(name = "orders")
public class Order {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "client_order_id", nullable = false, unique = true)
    private UUID clientOrderId;

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Column(name = "wallet_id", nullable = false)
    private Long walletId;

    @Column(name = "company_id", nullable = false)
    private Long companyId;

    @Column(nullable = false)
    private String side;

    @Column(nullable = false)
    private int qty;

    @Column(name = "price_local", nullable = false)
    private BigDecimal priceLocal;

    @Column(name = "fx_rate", nullable = false)
    private BigDecimal fxRate;

    @Column(name = "amount_krw", nullable = false)
    private long amountKrw;

    @Column(name = "fee_krw", nullable = false)
    private long feeKrw;

    @Column(name = "tax_krw", nullable = false)
    private long taxKrw;

    @Column(name = "executed_at", nullable = false)
    private OffsetDateTime executedAt;

    @Column(name = "saw_news", nullable = false)
    private boolean sawNews;

    @Column(name = "saw_chart", nullable = false)
    private boolean sawChart;

    @Column(name = "saw_volume", nullable = false)
    private boolean sawVolume;

    @Column(name = "saw_fin", nullable = false)
    private boolean sawFin;

    /**
     * 뉴스에서 눌러 연 토픽의 id (003 FR-007, V3).
     *
     * <p><b>{@code null}과 빈 목록은 다르다.</b> {@code null}은 V3 이전에 체결되어 기록할 방법이
     * 없던 주문이고, 빈 목록은 목록을 훑기만 하고 기사는 열지 않은 주문이다. 화면이 그 둘을 다르게
     * 적으므로({@code 기록 이전 주문입니다} / {@code 목록을 훑었습니다}) 여기서 하나로 뭉개지 않는다.
     *
     * <p>외래키가 없다 — 배열 원소에는 걸 수 없고 {@code topic}은 파이프라인 재실행으로 사라질 수
     * 있다. 읽는 쪽이 없는 id를 건너뛴다.
     */
    @JdbcTypeCode(SqlTypes.ARRAY)
    @Column(name = "saw_news_topic_ids")
    private List<Long> sawNewsTopicIds;

    /**
     * 체결 시점의 PER·PBR (003 FR-030, V5).
     *
     * <p><b>{@code financial_snapshot}은 종목당 한 행이라 매일 덮어써진다.</b> 주가가 분자에 든
     * 이 둘은 매일 움직이므로 어제 체결한 주문의 PER을 오늘 다시 읽으면 이미 다른 수다. 그때
     * 값은 여기에만 남는다. 나머지 다섯 지표는 공시 때만 바뀌어 조회 시점 값과 같으므로 남기지
     * 않는다.
     *
     * <p><b>업종 평균은 남기지 않는다.</b> 값만 적고 해석은 읽는 쪽에 맡긴다 — 과거 업종 평균이
     * 없어서(뷰다) 지금 평균과 견주면 시점이 다른 두 수가 나란히 서게 된다.
     */
    @Column(name = "metric_per")
    private BigDecimal metricPer;

    @Column(name = "metric_pbr")
    private BigDecimal metricPbr;

    /**
     * 체결 시점 지표를 기록했는가 (V5).
     *
     * <p><b>값의 {@code null}만으로는 두 경우를 가를 수 없어서 있다.</b> 지표 자료가 없는 종목은
     * 그때도 {@code null}이었고(헌법 II — 0으로 채우지 않는다), V5 이전 주문도 {@code null}이다.
     * V3의 {@code saw_news_topic_ids}는 배열이라 {@code null}과 빈 목록으로 갈랐지만 숫자에는
     * 그럴 자리가 없다. 화면이 `기록 이전 주문입니다`와 `지표 자료가 없습니다`를 다르게 적는다.
     */
    @Column(name = "metric_recorded", nullable = false)
    private boolean metricRecorded;

    /**
     * 어느 주차의 매매인가 (009 FR-047, V7). 실시간 주문은 {@code null}이다.
     *
     * <p>체결 시각이 주차 종료일로 박히므로 역산할 수는 있다. 그러나 타임라인·기여도·확인율
     * 쿼리마다 세션 조인과 날짜 산술이 붙고, 이 엔티티가 {@code @Immutable}이라 나중에 채워 넣을
     * 수도 없다. nullable 컬럼 하나가 그 반복을 없앤다(plan-serving §데이터 모델).
     */
    // 컬럼은 SMALLINT다(주차는 26 이하). ddl-auto=validate가 JDBC 타입까지 대조하므로 int2로 못 박는다.
    @JdbcTypeCode(SqlTypes.SMALLINT)
    @Column(name = "replay_week")
    private Integer replayWeek;

    /**
     * 마감 중에 종가로 체결됐는가 (003 FR-032, V8).
     *
     * <p><b>역산할 수 있는데도 남기는 이유는 캘린더가 고쳐지기 때문이다.</b> 체결 시각과
     * {@code market_calendar}로 판정을 다시 만들 수는 있지만, 공휴일이 뒤늦게 반영되거나
     * 서머타임 전환이 정정되면 <b>같은 주문의 답이 달라진다.</b> 체결가가 무엇이었는지를 설명하는
     * 값이라 그때의 판정 그대로 굳혀 둔다.
     *
     * <p><b>1차에서는 이 값으로 아무것도 가르지 않는다.</b> 랭킹·채점·확인율은 마감 중 체결을
     * 장중 체결과 똑같이 센다(003 spec Clarifications 2026-09-17). 기록은 나중의 선택지를 위한
     * 것이고, 그 선택을 하지 않기로 한 것이 지금의 결정이다.
     */
    @Column(name = "after_hours", nullable = false)
    private boolean afterHours;

    @Column(name = "scored_at")
    private OffsetDateTime scoredAt;

    @Column(name = "score_close_local")
    private BigDecimal scoreCloseLocal;

    @Column(name = "score_return")
    private BigDecimal scoreReturn;

    protected Order() {
    }

    /**
     * 003 체결 1건(FR-002·005·007·008, research.md R-03·R-04).
     * {@code id}는 DB가, {@code scored_*}는 004가 채운다.
     *
     * <p><b>{@code executedAt}은 인자다</b>(009 FR-030 · S5). 종전에는 여기서 벽시계를 읽었는데,
     * 그대로 두면 2020년 주차에 넣은 플레이 주문의 체결 시각이 오늘로 박혀 주차별 판단 이력이
     * 어느 주의 매매인지 말하지 못한다. 실시간 체결은 주입 시계({@code Clock})의 지금을, 세션은
     * 주차 종료일을 넘긴다 — 시각을 정하는 것은 체결 코어의 호출자다.
     */
    public static Order record(Long userId, Long walletId, Long companyId, String side, int qty,
            BigDecimal priceLocal, BigDecimal fxRate, long amountKrw, long feeKrw, long taxKrw,
            boolean sawNews, boolean sawChart, boolean sawVolume, boolean sawFin,
            List<Long> sawNewsTopicIds, BigDecimal metricPer, BigDecimal metricPbr,
            UUID clientOrderId, OffsetDateTime executedAt) {
        return record(userId, walletId, companyId, side, qty, priceLocal, fxRate, amountKrw, feeKrw, taxKrw,
                sawNews, sawChart, sawVolume, sawFin, sawNewsTopicIds, metricPer, metricPbr, clientOrderId,
                executedAt, null);
    }

    /**
     * 세션 체결 — {@code replayWeek}가 어느 주차의 매매인지 남긴다(009 FR-047). 실시간은 {@code null}.
     */
    public static Order record(Long userId, Long walletId, Long companyId, String side, int qty,
            BigDecimal priceLocal, BigDecimal fxRate, long amountKrw, long feeKrw, long taxKrw,
            boolean sawNews, boolean sawChart, boolean sawVolume, boolean sawFin,
            List<Long> sawNewsTopicIds, BigDecimal metricPer, BigDecimal metricPbr,
            UUID clientOrderId, OffsetDateTime executedAt, Integer replayWeek) {
        return record(userId, walletId, companyId, side, qty, priceLocal, fxRate, amountKrw, feeKrw, taxKrw,
                sawNews, sawChart, sawVolume, sawFin, sawNewsTopicIds, metricPer, metricPbr, clientOrderId,
                executedAt, replayWeek, false);
    }

    /**
     * 마감 중 체결 — {@code afterHours}가 그 주문이 종가로 체결됐음을 남긴다(003 FR-032, V8).
     *
     * <p>세션 체결은 언제나 {@code false}다. 주차 종가로 체결하는 것은 맞지만 그쪽은 지갑 자체가
     * 과거를 사는 곳이라(`kind='replay'`) 장 개폐라는 개념이 없다 — 이 값은 <b>실시간 지갑의
     * 주문이 실제 시장의 마감 중에 났는가</b>만 뜻한다.
     */
    public static Order record(Long userId, Long walletId, Long companyId, String side, int qty,
            BigDecimal priceLocal, BigDecimal fxRate, long amountKrw, long feeKrw, long taxKrw,
            boolean sawNews, boolean sawChart, boolean sawVolume, boolean sawFin,
            List<Long> sawNewsTopicIds, BigDecimal metricPer, BigDecimal metricPbr,
            UUID clientOrderId, OffsetDateTime executedAt, Integer replayWeek, boolean afterHours) {
        Order o = new Order();
        o.replayWeek = replayWeek;
        o.afterHours = afterHours;
        o.userId = userId;
        o.walletId = walletId;
        o.companyId = companyId;
        o.side = side;
        o.qty = qty;
        o.priceLocal = priceLocal;
        o.fxRate = fxRate;
        o.amountKrw = amountKrw;
        o.feeKrw = feeKrw;
        o.taxKrw = taxKrw;
        o.sawNews = sawNews;
        o.sawChart = sawChart;
        o.sawVolume = sawVolume;
        o.sawFin = sawFin;
        // 체결되는 주문은 언제나 목록을 갖는다 — 컬럼의 null은 V3 이전 주문만 뜻한다.
        o.sawNewsTopicIds = sawNewsTopicIds == null ? List.of() : List.copyOf(sawNewsTopicIds);
        /*
         * 값이 없어도 **기록은 했다.** 지표 자료가 없는 종목이라 그때도 없었다는 사실을 남기는
         * 것이라, 여기서 false로 두면 V5 이전 주문과 섞여 화면이 `기록 이전 주문입니다`를
         * 잘못 적는다. 값의 null과 기록 여부는 따로 흐른다.
         */
        o.metricPer = metricPer;
        o.metricPbr = metricPbr;
        o.metricRecorded = true;
        o.clientOrderId = clientOrderId;
        o.executedAt = java.util.Objects.requireNonNull(executedAt, "executedAt");
        return o;
    }

    public Long getId() {
        return id;
    }

    public UUID getClientOrderId() {
        return clientOrderId;
    }

    public Long getUserId() {
        return userId;
    }

    public Long getWalletId() {
        return walletId;
    }

    public Long getCompanyId() {
        return companyId;
    }

    public String getSide() {
        return side;
    }

    public int getQty() {
        return qty;
    }

    public BigDecimal getPriceLocal() {
        return priceLocal;
    }

    public BigDecimal getFxRate() {
        return fxRate;
    }

    public long getAmountKrw() {
        return amountKrw;
    }

    public long getFeeKrw() {
        return feeKrw;
    }

    public long getTaxKrw() {
        return taxKrw;
    }

    public OffsetDateTime getExecutedAt() {
        return executedAt;
    }

    public boolean isSawNews() {
        return sawNews;
    }

    public boolean isSawChart() {
        return sawChart;
    }

    public boolean isSawVolume() {
        return sawVolume;
    }

    /** V3 이전 주문은 {@code null}이다 — 빈 목록(기사를 열지 않았다)과 구별해 그대로 흘린다. */
    public List<Long> getSawNewsTopicIds() {
        return sawNewsTopicIds;
    }

    public boolean isSawFin() {
        return sawFin;
    }

    // ── 003 체결 시점 지표 (FR-030, V5) ───────────────────────────

    /** 체결 시점 PER. {@code null}은 그때 자료가 없었다는 뜻이다 — {@link #isMetricRecorded()}와 함께 읽는다. */
    public BigDecimal getMetricPer() {
        return metricPer;
    }

    /** 체결 시점 PBR. {@code null}의 뜻은 {@link #getMetricPer()}와 같다. */
    public BigDecimal getMetricPbr() {
        return metricPbr;
    }

    /** 거짓이면 V5 이전 주문이라 기록할 방법이 없었다 — "자료가 없었다"와 다른 사실이다. */
    public boolean isMetricRecorded() {
        return metricRecorded;
    }

    /** 어느 주차의 세션 매매인가. 실시간 주문은 {@code null}(009 FR-047). */
    public Integer getReplayWeek() {
        return replayWeek;
    }

    /** 마감 중에 종가로 체결됐는가 (003 FR-032). 세션 매매는 언제나 {@code false}. */
    public boolean isAfterHours() {
        return afterHours;
    }

    // ── 004 T+1 채점 결과 (FR-019) ─────────────────────────────────
    // 쓰기는 OrderRepository.scoreT1() 네이티브 UPDATE가 한다(@Immutable이 엔티티 UPDATE를 막는다).
    // 읽기는 성적표 목록과 채점 대기 판정이 쓴다.

    /** 채점 시각. {@code null}이면 아직 T+1 종가가 없다 — 화면 `채점 대기`. */
    public OffsetDateTime getScoredAt() {
        return scoredAt;
    }

    /** T+1 종가(종목 통화). 미채점이면 {@code null}. */
    public BigDecimal getScoreCloseLocal() {
        return scoreCloseLocal;
    }

    /** T+1 성과율 — <b>소수</b>다(0.02 = 2%). 계약의 {@code returnPct}는 이 값 ×100. */
    public BigDecimal getScoreReturn() {
        return scoreReturn;
    }
}
