package com.penguinmilk.backend.user;

import java.io.Serializable;
import java.util.Objects;

public class RivalId implements Serializable {

    private Long userId;
    private Long rivalUserId;

    public RivalId() {
    }

    public RivalId(Long userId, Long rivalUserId) {
        this.userId = userId;
        this.rivalUserId = rivalUserId;
    }

    @Override
    public boolean equals(Object o) {
        return o instanceof RivalId other
                && Objects.equals(userId, other.userId)
                && Objects.equals(rivalUserId, other.rivalUserId);
    }

    @Override
    public int hashCode() {
        return Objects.hash(userId, rivalUserId);
    }
}
