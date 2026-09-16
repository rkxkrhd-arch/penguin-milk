package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.common.observability.Metrics;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Component;

/**
 * as-of 게이트의 마지막 겹 — 응답에 실을 날짜를 커서와 한 번 더 대본다(009 FR-036 · S50).
 *
 * <p>조회가 이미 {@code <= week_end_on}으로 거르므로 정상 경로에서는 아무 일도 하지 않는다. 그런데도
 * 여기 있는 이유는 <b>fail-closed</b>다: 어느 조회에서 조건이 빠지면 미래 날짜가 화면에 "조용히" 실린다 —
 * 사용자는 그것이 답을 알려 주는 값인지 모른다. 그래서 빈 값으로 대체하지 않고 <b>요청을 실패</b>시키고
 * ({@code IllegalStateException} → 500) 지표({@code replay_asof_leak_total})를 올린다. 0이 정상이고
 * 1이 나오면 조회 조건을 고친다. 조용히 빈 값을 주는 쪽이 사용자에게는 친절하지만, 그 친절이 누출을
 * 감춘다.
 */
@Component
public class ReplayGate {

    private static final Logger log = LoggerFactory.getLogger(ReplayGate.class);

    /** 시각 값을 날짜로 접을 때의 시간대 — 게이트 기준일은 사용자가 사는 시간대의 날짜다. */
    static final ZoneId KST = ZoneId.of("Asia/Seoul");

    private final Metrics metrics;

    public ReplayGate(Metrics metrics) {
        this.metrics = metrics;
    }

    /** 응답에 실을 날짜. 커서 이후면 실패한다. {@code null}은 "값이 없다"이므로 그대로 흘린다. */
    @Nullable
    public LocalDate check(AsOfCursor cursor, @Nullable LocalDate date, String what) {
        if (cursor.leaks(date)) {
            metrics.replayAsOfLeak();
            log.error("as-of 누출 — {}={} > 커서 {} (session={}, week={})", what, date, cursor.weekEndOn(),
                    cursor.sessionId(), cursor.weekNo());
            throw new IllegalStateException("커서 이후 값이 응답에 실리려 했다: " + what + "=" + date);
        }
        return date;
    }

    /** 시각 값(환율 고시 시각 등)은 KST 날짜로 접어 같은 기준으로 본다. */
    @Nullable
    public OffsetDateTime check(AsOfCursor cursor, @Nullable OffsetDateTime at, String what) {
        if (at != null) {
            check(cursor, at.atZoneSameInstant(KST).toLocalDate(), what);
        }
        return at;
    }
}
