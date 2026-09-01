package com.penguinmilk.backend.user;

import com.penguinmilk.backend.ranking.RankingBoard;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 탈퇴(T071, FR-009, SC-006) — 되돌릴 수 없다.
 *
 * <p>지울 것이 DB에만 있지 않다. 계정·지갑·포지션·주문·랭킹 스냅샷·라이벌 관계는 DB가,
 * 순위표 등재와 로그인 세션은 Redis가 갖고 있다. 어느 한쪽만 지우면 이렇게 보인다 —
 * 없는 계정이 랭킹에 뜨거나, 탈퇴한 사람이 다른 기기에서 여전히 로그인 상태로 남는다.
 *
 * <p><b>Redis 정리까지가 한 트랜잭션이다.</b> 커밋 뒤에 Redis를 건드리는 흔한 방식을 쓰지 않았다.
 * 커밋 뒤라면 Redis가 죽어 있을 때 되돌릴 방법이 없다 — 계정은 이미 사라졌는데 다른 기기는
 * 여전히 로그인 상태고 순위표에는 없는 사람이 남는다(SC-006·FR-009 위반). 게다가 그때 던진
 * 예외는 호출자의 세션 무효화까지 건너뛰게 만든다.
 *
 * <p>그래서 DB 삭제를 flush로 확정한 <b>직후, 커밋 전에</b> Redis를 정리한다. 되돌릴 수 없는 쪽을
 * 마지막에 두는 순서다.
 *
 * <p>Redis 정리 자체는 원자적이지 않다 — 세션 여러 개를 지우다가, 혹은 세션과 ZREM 사이에서
 * 죽을 수 있다. 그래도 <b>이것 하나는 보장된다: 계정이 사라졌는데 그 계정의 세션이 살아 있는
 * 경우는 없다.</b> Redis 작업이 전부 끝나야 커밋에 도달하기 때문이다. 중간에 실패하면 DB는
 * 롤백되고 남는 것은 둘 중 하나다 — 세션이 끊긴 멀쩡한 계정(다시 로그인하면 된다), 혹은 순위표에서
 * 잠깐 빠진 계정(다음 스냅샷이 되돌린다). 사용자가 손해 볼 것이 없는 방향뿐이다.
 * 세션을 먼저 지우고 ZREM을 나중에 두는 것도 같은 이유다 — 탈퇴를 누른 사람에게 더 안전한 쪽은
 * "로그아웃된 채 남는" 쪽이다.
 *
 * <p>DB 쪽 연쇄는 FK {@code ON DELETE CASCADE}가 맡는다(V1__baseline.sql) — 지갑·포지션·주문·
 * 랭킹 스냅샷, 그리고 라이벌 관계 양방향이 users 행과 함께 사라진다. 그중 <b>나를 라이벌로
 * 등록한 남의 행</b>만 애플리케이션에서 한 번 더 지운다: 그 관계가 남으면 남의 화면에 유령
 * 라이벌이 뜨는 자리라 회귀를 잡으려면 앱 코드에도 근거가 있어야 한다(R-02).
 *
 * <p>같은 요청이 두 번 와도(더블클릭) 결과는 같다 — 이미 지워진 계정이면 조용히 끝낸다.
 * 계약이 정한 응답은 204 하나뿐이다(openapi {@code DELETE /api/users/me}).
 */
@Service
public class WithdrawalService {

    private static final Logger log = LoggerFactory.getLogger(WithdrawalService.class);

    private final UserRepository userRepository;
    private final RivalRepository rivalRepository;
    private final RankingBoard rankingBoard;
    private final FindByIndexNameSessionRepository<? extends Session> sessions;

    public WithdrawalService(UserRepository userRepository, RivalRepository rivalRepository,
            RankingBoard rankingBoard, FindByIndexNameSessionRepository<? extends Session> sessions) {
        this.userRepository = userRepository;
        this.rivalRepository = rivalRepository;
        this.rankingBoard = rankingBoard;
        this.sessions = sessions;
    }

    @Transactional
    public void withdraw(long userId) {
        Optional<User> found = userRepository.findById(userId);
        if (found.isEmpty()) {
            return;
        }
        String googleSub = found.get().getGoogleSub();

        rivalRepository.deleteByRivalUserId(userId);
        userRepository.delete(found.get());
        userRepository.flush();   // DB에서 깨질 것은 여기서 깨진다 — Redis를 건드리기 전에

        terminateAllSessions(googleSub);
        rankingBoard.remove(userId);
        sweepAgainAfterCommit(googleSub);
    }

    /**
     * 커밋 직전까지 창이 하나 열려 있다 — 그 사이에 <b>다른 브라우저에서 구글 로그인이 끝나면</b>
     * 그 트랜잭션은 아직 지워지지 않은 users 행을 읽고(READ COMMITTED) 우리가 쓸고 지나간 뒤에
     * 세션을 저장한다. 계정은 없는데 ROLE_USER 세션이 남는다.
     *
     * <p>커밋이 끝나면 그 창은 대부분 닫힌다 — 그 뒤에 <i>시작하는</i> 로그인은 users 행을 못 찾아
     * 닉네임 미확정(ROLE_PENDING)이 된다. 그래서 커밋 직후 한 번 더 쓴다.
     *
     * <p>여기서 실패해도 응답은 204다. DB는 이미 확정됐고 되돌릴 수 있는 것이 없으며, 남는 것은
     * 곧 만료될 세션 하나뿐이다. 실패로 204를 500으로 바꾸는 편이 사용자에게 더 나쁘다.
     *
     * <h4>남겨 둔 창 — 의도적 선택</h4>
     * 이 두 번째 청소로도 완전히 닫히지는 않는다. 이미 users 행을 읽어 둔 로그인이 이 청소가
     * 끝난 <i>뒤에</i> 세션을 저장하면 유령 세션이 남는다(codex 리뷰 4회차). 정말로 닫으려면
     * 로그인과 탈퇴를 같은 잠금으로 줄 세워야 하는데(예: {@code pg_advisory_xact_lock(hashtext(sub))}),
     * 그 비용이 <b>로그인 경로</b>에 붙는다 — 훨씬 자주 쓰이고 훨씬 중요한 길이다.
     *
     * <p>남는 피해가 제한적이라 그 값을 치르지 않기로 했다. 유령 세션은 남의 계정에 닿을 수 없다:
     * users.id는 identity라 재사용되지 않으므로 그 세션의 userId는 영원히 없는 사람을 가리킨다.
     * 할 수 있는 일은 자기 데이터 조회가 404로 실패하는 것뿐이고, 로그아웃하거나 세션이 만료되면
     * (7일) 사라진다. 발생 조건도 "탈퇴하는 그 몇 밀리초 사이에 다른 기기에서 구글 로그인이 끝날 것"이다.
     * 부담을 로그인에 옮기는 것보다 이쪽이 낫다고 판단했다 — 재검토하려면 이 주석을 근거로 삼으면 된다.
     */
    private void sweepAgainAfterCommit(String googleSub) {
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                try {
                    terminateAllSessions(googleSub);
                } catch (RuntimeException e) {
                    log.warn("탈퇴 후 세션 재확인 실패 — 남은 세션이 있다면 만료로 사라진다", e);
                }
            }
        });
    }

    /**
     * 이 사람의 세션을 전부 지운다 — 다른 기기·다른 브라우저에 남은 것까지(SC-006).
     * 찾는 열쇠는 구글 {@code sub}다: 세션에 담긴 인증의 이름이 그 값이라 Spring Session이 그것으로 색인한다
     * (그 색인은 {@code spring.session.redis.repository-type: indexed}일 때만 만들어진다).
     */
    private void terminateAllSessions(String googleSub) {
        var found = sessions.findByPrincipalName(googleSub);
        found.keySet().forEach(sessions::deleteById);
        log.info("탈퇴 처리 — 세션 {}개 정리", found.size());
    }
}
