package com.penguinmilk.backend.user;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.time.OffsetDateTime;

/** rival — 양쪽 FK CASCADE. 상대 탈퇴 시 관계도 삭제(FR-009). 최대 20명은 앱 검사(RIVAL_MAX). */
@Entity
@Table(name = "rival")
@IdClass(RivalId.class)
public class Rival {

    @Id
    @Column(name = "user_id")
    private Long userId;

    @Id
    @Column(name = "rival_user_id")
    private Long rivalUserId;

    @Column(name = "added_at", nullable = false, insertable = false, updatable = false)
    private OffsetDateTime addedAt;

    protected Rival() {
    }

    public Rival(Long userId, Long rivalUserId) {
        this.userId = userId;
        this.rivalUserId = rivalUserId;
    }

    public Long getUserId() {
        return userId;
    }

    public Long getRivalUserId() {
        return rivalUserId;
    }

    public OffsetDateTime getAddedAt() {
        return addedAt;
    }
}
