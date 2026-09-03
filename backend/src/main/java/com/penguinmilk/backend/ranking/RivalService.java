package com.penguinmilk.backend.ranking;

import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.ranking.dto.RivalCountResponse;
import com.penguinmilk.backend.user.Rival;
import com.penguinmilk.backend.user.RivalId;
import com.penguinmilk.backend.user.RivalRepository;
import com.penguinmilk.backend.user.UserRepository;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 라이벌 등록·해제 (FR-010·011·013, R-07).
 *
 * <p><b>단방향이다.</b> 상대에게 알림도 동의 요청도 가지 않고, 상대의 목록은 바뀌지 않는다.
 * 그래서 이 클래스에 알림·동의 코드가 없는 것이 미구현이 아니라 설계다({@code data-model.md §3-4}).
 *
 * <p>라이벌은 <b>필터</b>다 — 별도 순위표를 만들지 않는다. {@link #rivalIdsOf(long)}이 준 집합으로
 * {@link RankingService}가 전체 순위를 걸러 다시 매긴다(RK-13). 사람마다 ZSET을 두면 점수 하나
 * 바뀔 때마다 팬아웃이 폭발한다.
 */
@Service
public class RivalService {

    private final RivalRepository rivalRepository;
    private final UserRepository userRepository;

    public RivalService(RivalRepository rivalRepository, UserRepository userRepository) {
        this.rivalRepository = rivalRepository;
        this.userRepository = userRepository;
    }

    /**
     * 등록. 같은 상대를 다시 등록하면 <b>아무것도 바꾸지 않고</b> 현재 수를 돌려준다(멱등) —
     * 계약에 "이미 등록됨"에 해당하는 오류 코드가 없고, 두 번 눌러도 같은 화면인 쪽이 단순하다.
     *
     * <p><b>내 계정 행을 잠근다.</b> 세는 것과 넣는 것 사이가 벌어지면 두 요청이 각각 "19명이네"를
     * 읽고 둘 다 넣어 21번째가 생긴다. 잠그는 대상이 상대가 아니라 나인 이유는 상한이
     * <b>내 목록</b>의 성질이기 때문이다 — 같은 사람의 등록 요청만 줄 세우면 충분하다.
     *
     * @return 등록 후 내 라이벌 수
     * @throws CustomError {@code RIVAL_SELF} 자기 자신 · {@code NOT_FOUND} 없는 상대 ·
     *                     {@code RIVAL_LIMIT} 상한 초과
     */
    @Transactional
    public RivalCountResponse add(long userId, long rivalUserId) {
        if (userId == rivalUserId) {
            throw new CustomError(ErrorCode.RIVAL_SELF);
        }
        if (!userRepository.existsById(rivalUserId)) {
            throw new CustomError(ErrorCode.NOT_FOUND);
        }
        userRepository.findForUpdateById(userId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND));

        if (!rivalRepository.existsById(new RivalId(userId, rivalUserId))) {
            if (rivalRepository.countByUserId(userId) >= Constants.RIVAL_MAX) {
                throw new CustomError(ErrorCode.RIVAL_LIMIT);
            }
            rivalRepository.save(new Rival(userId, rivalUserId));
        }
        return new RivalCountResponse((int) rivalRepository.countByUserId(userId));
    }

    /**
     * 해제. 없는 관계를 해제하면 {@code NOT_FOUND}다 — 등록과 달리 멱등으로 두지 않았다.
     * 계약이 404를 명시하고, 화면에서 이미 사라진 버튼을 다시 누를 경로가 없다.
     */
    @Transactional
    public void remove(long userId, long rivalUserId) {
        RivalId id = new RivalId(userId, rivalUserId);
        if (!rivalRepository.existsById(id)) {
            throw new CustomError(ErrorCode.NOT_FOUND);
        }
        rivalRepository.deleteById(id);
    }

    /** 라이벌 탭과 {@code isRival} 표시가 쓰는 집합(FR-012). 최대 20개다. */
    @Transactional(readOnly = true)
    public Set<Long> rivalIdsOf(long userId) {
        return rivalRepository.findByUserId(userId).stream()
                .map(Rival::getRivalUserId)
                .collect(Collectors.toSet());
    }
}
