package com.penguinmilk.backend.user;

import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.ranking.RankingRefresher;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * 닉네임 확정 = 계정 생성 + 시드 지급(T041, FR-003·004·024·025).
 * users INSERT와 wallet INSERT는 한 트랜잭션이다 — 지갑 없는 계정이 생기면 랭킹·매매가 전부 어긋난다.
 * 닉네임 유니크 위반은 여기서 잡지 않는다(R-08): ux_users_nickname_ci 위반을
 * GlobalExceptionHandler가 NICKNAME_TAKEN으로 바꾼다. 아래 사전 검사는 흔한 경우를 빨리
 * 돌려주기 위한 것일 뿐, 확정 순간의 진짜 판정은 DB가 한다.
 *
 * <p><b>계정이 생기는 순간 랭킹에도 올린다</b>(004 FR-001, SC-001). 그러지 않으면 갓 가입한 사람이
 * 랭킹을 열었을 때 자기 행이 없다 — 첫 체결 전이고 정시 스냅샷 잡 전이면 최대 한 시간이다.
 * 004 spec Edge Cases는 "거래가 없는 신규 사용자도 랭킹에 포함된다"고 못 박았고,
 * SC-001은 자기 행이 보이는 비율 100%를 요구한다.
 */
@Service
public class RegistrationService {

    private static final Logger log = LoggerFactory.getLogger(RegistrationService.class);

    private final UserRepository userRepository;
    private final WalletRepository walletRepository;
    private final NicknameService nicknameService;
    private final RankingRefresher rankingRefresher;

    public RegistrationService(UserRepository userRepository, WalletRepository walletRepository,
            NicknameService nicknameService, RankingRefresher rankingRefresher) {
        this.userRepository = userRepository;
        this.walletRepository = walletRepository;
        this.nicknameService = nicknameService;
        this.rankingRefresher = rankingRefresher;
    }

    @Transactional
    public User confirmNickname(String googleSub, String nickname) {
        // 이미 확정한 계정의 재확정 — 시드 재지급 구멍을 막는다(FR-024). 재가입은 탈퇴(US5) 후에만.
        if (userRepository.findByGoogleSub(googleSub).isPresent()) {
            throw new CustomError(ErrorCode.NICKNAME_TAKEN, "이미 닉네임을 확정한 계정입니다");
        }

        NicknameService.Availability availability = nicknameService.check(nickname);
        if (!availability.available()) {
            throw NicknameService.REASON_FORMAT.equals(availability.reason())
                    ? new CustomError(ErrorCode.VALIDATION, ErrorCode.VALIDATION.defaultMessage(),
                            Map.of("nickname", "2~16자 한글·영문·숫자·밑줄(_)"))
                    : new CustomError(ErrorCode.NICKNAME_TAKEN);
        }

        User user = userRepository.save(new User(googleSub, nickname));
        walletRepository.save(new Wallet(user.getId(), Constants.SEED_KRW));
        enrollInRankingAfterCommit(user.getId());
        return user;
    }

    /**
     * 커밋이 끝난 뒤에 순위표에 올린다 — 001 {@code WithdrawalService}가 세션을 한 번 더 쓸어내는
     * 것과 같은 자리다.
     *
     * <p><b>커밋 전에 올리지 않는 이유</b>: 닉네임 유니크 위반은 INSERT가 아니라 flush 때 터진다.
     * 그때 트랜잭션은 롤백되는데 Redis는 되돌아가지 않는다 — 존재하지 않는 계정이 순위표에
     * 남고, 조회 쪽이 그 유령을 지울 때까지 순위가 하나 밀린다.
     *
     * <p>여기서 실패해도 가입은 성공이다. {@code RankingRefresher}가 예외를 삼키고, 놓친 계정은
     * 다음 정각 잡이나 본인이 랭킹을 여는 순간의 자가 복구가 주워 담는다.
     */
    private void enrollInRankingAfterCommit(long userId) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            rankingRefresher.refresh(userId);   // 트랜잭션 밖에서 불린 경우(테스트 등)
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                log.info("가입 직후 랭킹 등재: userId={}", userId);
                rankingRefresher.refresh(userId);
            }
        });
    }
}
