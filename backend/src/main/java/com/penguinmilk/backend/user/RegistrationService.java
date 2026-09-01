package com.penguinmilk.backend.user;

import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 닉네임 확정 = 계정 생성 + 시드 지급(T041, FR-003·004·024·025).
 * users INSERT와 wallet INSERT는 한 트랜잭션이다 — 지갑 없는 계정이 생기면 랭킹·매매가 전부 어긋난다.
 * 닉네임 유니크 위반은 여기서 잡지 않는다(R-08): ux_users_nickname_ci 위반을
 * GlobalExceptionHandler가 NICKNAME_TAKEN으로 바꾼다. 아래 사전 검사는 흔한 경우를 빨리
 * 돌려주기 위한 것일 뿐, 확정 순간의 진짜 판정은 DB가 한다.
 */
@Service
public class RegistrationService {

    private final UserRepository userRepository;
    private final WalletRepository walletRepository;
    private final NicknameService nicknameService;

    public RegistrationService(UserRepository userRepository, WalletRepository walletRepository,
            NicknameService nicknameService) {
        this.userRepository = userRepository;
        this.walletRepository = walletRepository;
        this.nicknameService = nicknameService;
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
                            Map.of("nickname", "2~12자 한글·영문·숫자"))
                    : new CustomError(ErrorCode.NICKNAME_TAKEN);
        }

        User user = userRepository.save(new User(googleSub, nickname));
        walletRepository.save(new Wallet(user.getId(), Constants.SEED_KRW));
        return user;
    }
}
