package com.penguinmilk.backend.ranking;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.fx.FxGate;
import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.fx.FxUnavailableException;
import com.penguinmilk.backend.ranking.dto.RankingResponse;
import com.penguinmilk.backend.ranking.dto.UserSearchResponse;
import com.penguinmilk.backend.ranking.dto.UserSuggestResponse;
import com.penguinmilk.backend.auth.UserRef;
import com.penguinmilk.backend.scoring.CheckRate;
import com.penguinmilk.backend.scoring.ReturnRate;
import com.penguinmilk.backend.user.User;
import com.penguinmilk.backend.user.UserRepository;
import com.penguinmilk.backend.wallet.OrderRepository;
import com.penguinmilk.backend.wallet.SawAggregate;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 랭킹 조회 (FR-001~005·012). {@code GET /api/ranking} · {@code /search} · {@code /suggest}.
 *
 * <p><b>점수를 계산하지 않는다.</b> {@code ranking:live}에 이미 들어 있는 값을 읽어 정렬만 한다 —
 * 그 값의 출처는 {@code AssetValuationService.valuate()} 하나다(NF-01).
 *
 * <p><b>전량을 읽는다.</b> 창 조회가 아니라 ZSET 전체다. 이유는 동점 규칙이고 자세한 것은
 * {@link RankingOrder} 주석에 있다. 사용자 수백 규모(§14)에서 Redis 한 번 + SQL 두 번이다.
 *
 * <p><b>닉네임 검색도 같은 목록의 필터다.</b> 표 밖(상위 10 · 내 주변 ±3 밖)에 있는 사람을
 * 라이벌로 등록할 방법이 없어 {@link #search(long, String)}을 뒀다 — 걸러 내는 규칙은
 * {@link RankingSearch}에 있다. 입력 중의 자동완성({@link #suggest(String)})은 <b>여기에 얹지
 * 않는다</b>: 타이핑마다 순위표 전량을 읽을 수는 없어 닉네임 인덱스만 본다.
 *
 * <p><b>라이벌 탭은 필터다.</b> 같은 정렬 목록을 `나 + 등록한 라이벌`로 걸러 1위부터 다시 매긴다 —
 * 별도 ZSET도 별도 점수도 없다(FR-012, RK-13). 등록·해제는 {@code RivalService}(US3)가 맡고
 * 여기서는 읽기만 한다.
 */
@Service
public class RankingService {

    public static final String TAB_ALL = "all";
    public static final String TAB_RIVALS = "rivals";

    private static final Logger log = LoggerFactory.getLogger(RankingService.class);

    private final RankingBoard rankingBoard;
    private final RankingRefresher rankingRefresher;
    private final RankingSnapshotRepository snapshotRepository;
    private final UserRepository userRepository;
    private final RivalService rivalService;
    private final OrderRepository orderRepository;
    private final FxGate fxGate;

    public RankingService(RankingBoard rankingBoard, RankingRefresher rankingRefresher,
            RankingSnapshotRepository snapshotRepository, UserRepository userRepository,
            RivalService rivalService, OrderRepository orderRepository, FxGate fxGate) {
        this.rankingBoard = rankingBoard;
        this.rankingRefresher = rankingRefresher;
        this.snapshotRepository = snapshotRepository;
        this.userRepository = userRepository;
        this.rivalService = rivalService;
        this.orderRepository = orderRepository;
        this.fxGate = fxGate;
    }

    @Transactional(readOnly = true)
    public RankingResponse board(long viewerUserId, String tab) {
        String normalized = normalizeTab(tab);

        List<RankingOrder.Ranked> ranked = rankedAll();
        if (missingMe(ranked, viewerUserId)) {
            // 등재 훅이 놓친 계정(이 기능 이전 가입자, valuate 실패로 건너뛴 지갑)을 여기서 줍는다.
            // spec Edge Cases "거래가 없는 신규 사용자도 랭킹에 포함된다" · SC-001 자기 행 100%.
            log.info("순위표에 내가 없다 — 한 번 등재하고 다시 읽는다: userId={}", viewerUserId);
            rankingRefresher.refresh(viewerUserId);
            ranked = rankedAll();
        }

        Set<Long> rivalIds = rivalService.rivalIdsOf(viewerUserId);

        List<RankingOrder.Ranked> scoped = TAB_RIVALS.equals(normalized)
                ? rivalScope(ranked, viewerUserId, rivalIds)
                : ranked;

        RankingOrder.Slice slice = RankingOrder.slice(scoped, viewerUserId);

        return new RankingResponse(
                normalized,
                updatedAt(),
                currentFx(),
                scoped.size(),
                rivalIds.size(),
                toRow(slice.me(), viewerUserId, rivalIds),
                toRows(slice.top(), viewerUserId, rivalIds),
                toRows(slice.around(), viewerUserId, rivalIds));
    }

    /**
     * 닉네임으로 사람 찾기 (FR-010·011). {@code GET /api/ranking/search}.
     *
     * <p><b>왜 필요한가.</b> 랭킹 표에는 상위 10명과 내 주변 ±3만 있다(FR-002). 그 밖에 있는
     * 사람은 화면에 나타날 방법이 없어 <b>라이벌로 등록할 수도 없었다</b> — 1위와 내 이웃만
     * 겨룰 상대로 삼을 수 있는 셈이었다. 이 경로는 그 구멍만 메운다.
     *
     * <p><b>순위표와 같은 목록을 본다.</b> {@code users}를 따로 조회하지 않고 {@link #rankedAll()}을
     * 걸러 낸다 — 그래야 검색 결과의 순위·자산이 표에서 본 값과 같다(NF-01). 대가로 순위표에
     * 아직 오르지 않은 사람은 검색에도 안 나오는데, 등재는 닉네임 확정 커밋 직후에 일어나므로
     * (research R-01) 실제로 비는 구간은 평가가 실패한 잠깐뿐이고 다음 갱신이 메운다.
     *
     * <p><b>전량을 읽는 비용을 다시 낸다.</b> {@code board()}와 같은 Redis 1 + SQL 2다.
     * 사용자 수백 규모(§14)에서 검색은 타이핑마다가 아니라 <b>제출할 때</b> 한 번 나가므로
     * 순위표의 30초 폴링보다 훨씬 뜸하다. 이 전제가 깨지면(수만 명) 닉네임 인덱스 조회로
     * 바꾸고 순위는 ZSET {@code ZREVRANK}로 한 명씩 읽어야 한다.
     */
    @Transactional(readOnly = true)
    public UserSearchResponse search(long viewerUserId, @Nullable String q) {
        String query = normalizeQuery(q);
        RankingSearch.Result found = RankingSearch.match(rankedAll(), query);
        Set<Long> rivalIds = rivalService.rivalIdsOf(viewerUserId);
        return new UserSearchResponse(query, found.total(), toRows(found.items(), viewerUserId, rivalIds));
    }

    /**
     * 닉네임 자동완성 (FR-010·011). {@code GET /api/ranking/suggest}.
     *
     * <p><b>{@link #search}와 일부러 다른 자원을 본다.</b> 이쪽은 사용자가 <b>타이핑하는 동안</b>
     * 나가는 요청이라 순위표 전량 읽기(Redis 1 + SQL 2)를 붙일 수 없다 — 닉네임 인덱스 조회 하나로
     * 끝낸다. 순위·자산이 필요한 순간은 사람을 고른 뒤이고 그때 {@code search}가 답한다.
     *
     * <p><b>대가를 알고 고른 것이다.</b> {@code users}를 보므로 순위표에 아직 오르지 않은 사람도
     * 제안에 나오고, 그를 골라 검색하면 잠시 0건일 수 있다(등재 직전의 짧은 구간). 반대로 ZSET을
     * 보게 하면 <b>방금 가입한 사람이 자동완성에서 통째로 사라진다</b> — 그쪽이 더 나쁘다.
     *
     * <p>viewer를 받지 않는다. 제안에는 {@code isRival}·{@code isMe} 같은 관계가 없어서다 —
     * 내 이름이 제안에 섞여도 고른 뒤 결과 행에서 걸러진다(내 행에는 버튼이 없다).
     */
    @Transactional(readOnly = true)
    public UserSuggestResponse suggest(@Nullable String q) {
        String query = normalizeQuery(q);
        List<UserRef> items = userRepository
                .findTop5ByNicknameContainingIgnoreCaseOrderByNicknameAsc(query).stream()
                .map(user -> new UserRef(user.getId(), user.getNickname()))
                .toList();
        return new UserSuggestResponse(query, items);
    }

    /**
     * 전체 순위 — 스냅샷 잡(FR-009)과 포트폴리오(US4)가 쓴다. 화면 창을 자르지 않은 원본이다.
     */
    @Transactional(readOnly = true)
    public List<RankingOrder.Ranked> rankAll() {
        return rankedAll();
    }

    /** 포트폴리오 열람(US4)이 쓰는 순위. 목록에 없으면 0 — 화면은 순위를 못 보여 줄 뿐이다. */
    @Transactional(readOnly = true)
    public int rankOf(long userId) {
        return rankedAll().stream()
                .filter(r -> r.userId() == userId)
                .findFirst()
                .map(RankingOrder.Ranked::rank)
                .orElse(0);
    }

    // ── 내부 ───────────────────────────────────────────────────────

    /**
     * ZSET 전량 + 닉네임 + 확인율을 붙여 정렬한다.
     *
     * <p>ZSET에 있지만 {@code users}에 없는 멤버는 <b>건너뛰고 지운다</b> — 탈퇴 직후 경합이나
     * 옛 데이터다. 없는 계정이 순위표에 뜨는 것보다 조용히 사라지는 게 맞다(FR-009 취지).
     */
    private List<RankingOrder.Ranked> rankedAll() {
        List<RankingBoard.Entry> entries = rankingBoard.all();
        if (entries.isEmpty() && userRepository.count() > 0) {
            restoreFromLatestSnapshot();
            entries = rankingBoard.all();
        }
        if (entries.isEmpty()) {
            return List.of();
        }

        List<Long> userIds = entries.stream().map(RankingBoard.Entry::userId).toList();
        Map<Long, String> nicknames = new HashMap<>();
        userRepository.findAllById(userIds).forEach(u -> nicknames.put(u.getId(), u.getNickname()));

        Map<Long, BigDecimal> checkRates = new HashMap<>();
        for (SawAggregate agg : orderRepository.sawAggregateAll()) {
            checkRates.put(agg.userId(), CheckRate.of(agg.sawSum(), agg.orderCount()));
        }

        List<RankingOrder.Row> rows = new ArrayList<>(entries.size());
        for (RankingBoard.Entry entry : entries) {
            String nickname = nicknames.get(entry.userId());
            if (nickname == null) {
                log.info("순위표에 없는 계정이 남아 있다 — 지운다: userId={}", entry.userId());
                rankingBoard.remove(entry.userId());
                continue;
            }
            rows.add(new RankingOrder.Row(entry.userId(), nickname, entry.totalAssetKrw(),
                    checkRates.get(entry.userId())));
        }
        return RankingOrder.rank(rows);
    }

    private static boolean missingMe(List<RankingOrder.Ranked> ranked, long viewerUserId) {
        return ranked.stream().noneMatch(r -> r.userId() == viewerUserId);
    }

    /**
     * 랭킹 저장소가 비었을 때 마지막 스냅샷으로 되살린다 (FR-009, SC-008).
     *
     * <p><b>재계산이 아니라 스냅샷인 이유</b>: Redis가 비었다는 것은 {@code price:*}(TTL 60s)도
     * 함께 사라졌다는 뜻이고, 그 상태에서 {@code valuate()}는 현재가를 못 읽어 던진다.
     * 스냅샷은 DB에만 의존해 그 상황에서 유일하게 동작한다.
     *
     * <p>복원은 <b>읽기 시점</b>에 한다. 기동 시에만 하면 런타임에 Redis가 날아간 경우를
     * 다음 재시작까지 방치한다. 최신화는 그다음 갱신(체결·매시·007 스트림)이 맡는다.
     */
    private void restoreFromLatestSnapshot() {
        Optional<OffsetDateTime> latest = snapshotRepository.findMaxCapturedAt();
        if (latest.isEmpty()) {
            log.warn("순위표가 비었는데 복원할 스냅샷도 없다 — 다음 갱신을 기다린다");
            return;
        }
        Map<Long, Long> scores = new HashMap<>();
        for (RankingSnapshot snapshot : snapshotRepository.findByCapturedAt(latest.get())) {
            scores.put(snapshot.getUserId(), snapshot.getTotalAssetKrw());
        }
        rankingBoard.restore(scores, latest.get().toInstant());
    }

    /** 나 + 등록한 라이벌만 남기고 1위부터 다시 매긴다. 전체 점수를 그대로 쓴다(FR-012). */
    private static List<RankingOrder.Ranked> rivalScope(List<RankingOrder.Ranked> ranked,
            long viewerUserId, Set<Long> rivalIds) {
        Set<Long> scope = new HashSet<>(rivalIds);
        scope.add(viewerUserId);
        List<RankingOrder.Row> rows = ranked.stream()
                .filter(r -> scope.contains(r.userId()))
                .map(r -> new RankingOrder.Row(r.userId(), r.nickname(), r.totalAssetKrw(), r.checkRate()))
                .toList();
        return RankingOrder.rank(rows);
    }

    /**
     * 검색어를 다듬고 길이를 본다. 공백만 친 경우가 여기서 걸린다 — 다듬으면 빈 문자열이고
     * 그대로 통과시키면 <b>전원</b>이 일치한다({@code "".contains()}는 항상 참이다).
     *
     * <p>{@code q} 자체가 없을 때는 여기까지 오지 않는다 — Spring이 던지는
     * {@code MissingServletRequestParameterException}을 {@code GlobalExceptionHandler}가
     * 같은 {@code VALIDATION}으로 바꾼다.
     */
    private static String normalizeQuery(@Nullable String q) {
        String trimmed = q == null ? "" : q.trim();
        if (trimmed.length() < RankingSearch.MIN_QUERY || trimmed.length() > RankingSearch.MAX_QUERY) {
            throw new CustomError(ErrorCode.VALIDATION, ErrorCode.VALIDATION.defaultMessage(),
                    Map.of("q", RankingSearch.MIN_QUERY + "~" + RankingSearch.MAX_QUERY + "자"));
        }
        return trimmed;
    }

    private String normalizeTab(@Nullable String tab) {
        if (tab == null || tab.isBlank() || TAB_ALL.equals(tab)) {
            return TAB_ALL;
        }
        if (TAB_RIVALS.equals(tab)) {
            return TAB_RIVALS;
        }
        throw new CustomError(ErrorCode.VALIDATION, ErrorCode.VALIDATION.defaultMessage(),
                Map.of("tab", "all 또는 rivals"));
    }

    /**
     * 마지막 갱신 시각. 키가 없으면(초기 기동·복원 직후) 최신 스냅샷 시각으로 대신한다.
     * 그래도 없으면 {@code null} — 아직 아무도 갱신하지 않았다는 뜻이고 화면이 그렇게 읽으면 된다.
     */
    @Nullable
    private OffsetDateTime updatedAt() {
        Optional<OffsetDateTime> fromRedis = rankingBoard.updatedAt()
                .map(instant -> instant.atOffset(ZoneOffset.UTC));
        return fromRedis.or(snapshotRepository::findMaxCapturedAt).orElse(null);
    }

    /**
     * 조회 시점 환율 게이트 값.
     *
     * <p>성공값이 한 번도 없으면 {@code null}을 내린다 — 여기서 503으로 전파하면 <b>국내 종목만
     * 보유한 사람들의 순위표까지</b> 환율 하나 때문에 사라진다(001 FR-019 "국내는 정상").
     * 계약도 그래서 nullable이다(S15P21E103-121).
     *
     * <p>이 값이 점수를 만든 환율이라는 보장은 아니다 — 점수는 ZSET에 이미 있고 007 스트림이
     * 다른 시점 값으로 썼을 수 있다. 화면의 기준환율 줄은 001 {@code FxRateLabel}이 따로 읽는다.
     */
    @Nullable
    private FxQuote currentFx() {
        try {
            return fxGate.getUsdKrwRate();
        } catch (FxUnavailableException e) {
            log.info("환율 성공값이 없어 랭킹 헤더의 기준환율을 비운다 — 순위는 그대로 나간다");
            return null;
        }
    }

    private List<RankingResponse.Row> toRows(List<RankingOrder.Ranked> ranked, long viewerUserId,
            Set<Long> rivalIds) {
        return ranked.stream().map(r -> toRow(r, viewerUserId, rivalIds)).toList();
    }

    @Nullable
    private RankingResponse.Row toRow(@Nullable RankingOrder.Ranked r, long viewerUserId, Set<Long> rivalIds) {
        if (r == null) {
            return null;
        }
        boolean isMe = r.userId() == viewerUserId;
        return new RankingResponse.Row(
                r.rank(), r.userId(), r.nickname(), r.totalAssetKrw(),
                ReturnRate.pct(r.totalAssetKrw()),
                CheckRate.toPct(r.checkRate()),
                !isMe && rivalIds.contains(r.userId()),
                isMe);
    }

}
