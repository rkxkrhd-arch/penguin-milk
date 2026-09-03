package com.penguinmilk.backend.user;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface RivalRepository extends JpaRepository<Rival, RivalId> {

    /** 탈퇴 연쇄(FR-009) — 나를 등록한 관계까지 지운다. FK CASCADE의 앱 측 거울. */
    void deleteByRivalUserId(Long rivalUserId);

    long countByUserId(Long userId);

    /**
     * 004 라이벌 탭·{@code isRival} 표시(FR-012). 최대 20행이라 그대로 읽는다.
     *
     * <p>라이벌은 <b>필터</b>다 — 이 목록으로 전체 순위를 걸러 다시 매길 뿐, 별도 ZSET을
     * 만들지 않는다(RK-13). 사용자마다 ZSET을 두면 갱신 팬아웃이 폭발한다.
     */
    List<Rival> findByUserId(Long userId);
}
