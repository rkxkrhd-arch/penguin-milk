package com.penguinmilk.backend.wallet;

import java.io.Serializable;
import java.util.Objects;

public class PositionId implements Serializable {

    private Long walletId;
    private Long companyId;

    public PositionId() {
    }

    public PositionId(Long walletId, Long companyId) {
        this.walletId = walletId;
        this.companyId = companyId;
    }

    @Override
    public boolean equals(Object o) {
        return o instanceof PositionId other
                && Objects.equals(walletId, other.walletId)
                && Objects.equals(companyId, other.companyId);
    }

    @Override
    public int hashCode() {
        return Objects.hash(walletId, companyId);
    }
}
