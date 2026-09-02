package com.penguinmilk.backend.ranking;

import java.time.Clock;
import java.time.OffsetDateTime;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 랭킹 스냅샷 (FR-009, RK-07). 매시 정각 + 각 시장 마감 직후.
 *
 * <p>세 가지를 한 번에 한다:
 * <ol>
 *   <li><b>전체 재계산</b> — 스냅샷이 "그 시각의 진짜 값"이 되도록. {@code core}에서 목 시세가
 *       바뀌었을 때 따라잡는 유일한 경로이기도 하고, 어떤 이유로든 벌어진 드리프트를 매시간 고친다.</li>
 *   <li><b>적재</b> — 사용자별 순위·총 평가자산·확인율·시각. 한 실행은 <b>같은 {@code capturedAt}</b>을
 *       쓴다 — 그 값이 배치 식별자이고 복원이 그것으로 배치를 고른다.</li>
 *   <li>결과적으로 <b>MDD 표본</b>이 쌓인다 — 성적표의 최대 낙폭은 "일별 스냅샷 기준"이다(FR-022).</li>
 * </ol>
 *
 * <p><b>blue/green 두 인스턴스가 같은 정각에 깨어난다.</b> PostgreSQL 어드바이저리 락으로
 * 한쪽만 통과시킨다 — 잠금 라이브러리를 들이지 않은 이유는 이 한 줄로 끝나기 때문이다(헌법 V).
 * 못 잡은 쪽은 조용히 종료하고 다음 정각에 다시 온다.
 *
 * <p>{@code @Scheduled}가 전부 꺼진 환경(테스트)에서도 {@link #run()}을 직접 부르면 동작한다 —
 * 트리거와 하는 일이 분리돼 있다.
 */
@Component
public class RankingSnapshotJob {

    private static final Logger log = LoggerFactory.getLogger(RankingSnapshotJob.class);

    private final RankingRefresher rankingRefresher;
    private final RankingService rankingService;
    private final RankingSnapshotRepository snapshotRepository;
    private final Clock clock;

    public RankingSnapshotJob(RankingRefresher rankingRefresher, RankingService rankingService,
            RankingSnapshotRepository snapshotRepository, Clock clock) {
        this.rankingRefresher = rankingRefresher;
        this.rankingService = rankingService;
        this.snapshotRepository = snapshotRepository;
        this.clock = clock;
    }

    /**
     * 매시 정각 — 하루 24개 표본이 MDD의 기본 해상도를 만든다.
     *
     * <p>시장 마감 직후를 따로 두는 이유는 그날의 <b>확정 값</b>을 남기기 위해서다.
     * 서머타임은 {@code zone}이 흡수한다 — 그래서 UTC cron 하나로 뭉치지 않았다.
     * 공휴일에 한 번 더 찍히는 것은 무해하다(같은 값이 하나 더 쌓일 뿐).
     */
    @Scheduled(cron = "0 0 * * * *")
    @Scheduled(cron = "0 31 15 * * MON-FRI", zone = "Asia/Seoul")
    @Scheduled(cron = "0 1 16 * * MON-FRI", zone = "America/New_York")
    @Transactional
    public void run() {
        if (!snapshotRepository.tryLockSnapshotJob()) {
            log.debug("랭킹 스냅샷 건너뜀 — 다른 인스턴스가 하는 중");
            return;
        }

        int refreshed = rankingRefresher.refreshAll();
        OffsetDateTime capturedAt = OffsetDateTime.now(clock);

        List<RankingSnapshot> rows = rankingService.rankAll().stream()
                .map(r -> new RankingSnapshot(r.userId(), r.rank(), r.totalAssetKrw(), r.checkRate(), capturedAt))
                .toList();
        snapshotRepository.saveAll(rows);

        log.info("랭킹 스냅샷 저장: {}행, 재계산 {}명, 기준 {}", rows.size(), refreshed, capturedAt);
    }
}
