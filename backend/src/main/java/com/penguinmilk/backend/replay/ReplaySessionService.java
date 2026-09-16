package com.penguinmilk.backend.replay;

import com.penguinmilk.backend.common.config.Constants;
import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.replay.dto.ReplayRun;
import com.penguinmilk.backend.replay.dto.ReplaySessionView;
import com.penguinmilk.backend.replay.dto.ScenarioPresetView;
import com.penguinmilk.backend.wallet.Wallet;
import com.penguinmilk.backend.wallet.WalletRepository;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 회차의 생애 — 시작·현재·전진·종료·목록(009 FR-023·FR-025·FR-027·FR-028·FR-029·FR-032·FR-042 · S35~S39·S46).
 *
 * <p><b>409의 에러 코드에 대하여.</b> 세션 경합("이미 진행 중" · "커서 불일치" · "이미 종료")은 상태
 * 충돌이라 HTTP 409가 맞는데, 계약 {@code Error.code} enum에 그 뜻의 코드가 없다. enum은 계약 파일
 * ({@code specs/001-foundation/contracts/openapi.yaml})이 소유하고 {@code ErrorCode}와 1:1이라 009가
 * 마음대로 더할 수 없다. 그래서 409인 기존 코드 {@link ErrorCode#MARKET_CLOSED}를 쓰고 사용자 문구와
 * {@code details}로 뜻을 전한다 — "그 상태에서는 그 행동이 닫혀 있다"는 뜻으로 읽힌다.
 * <p><b>2026-09-16 오너 결정 — 이대로 둔다.</b> {@code CONFLICT}를 더하자는 제안을 올렸고 오너가 코드를
 * 바꾸지 않는 쪽을 골랐다. HTTP 상태는 409로 맞고, 화면은 코드가 아니라 {@code message}를 그대로 쓰므로
 * (001 FR-028 ④) 사용자에게 보이는 것은 달라지지 않는다.
 *
 * <p><b>그래서 남는 위험을 적어 둔다.</b> 화면이 {@code code}로 분기하기 시작하면 세션 충돌과 장 마감이
 * 같은 값으로 들어와 갈라지지 않는다. 그때는 {@code details}의 {@code sessionId} 유무로 가르지 말고
 * 계약에 코드를 더하는 쪽이 옳다 — 그 판단이 필요해지면 이 클래스의 {@link #conflict} 하나만 바꾸면 된다.
 * 매매 경로의 "거래일 없는 주차·종료된 세션"은 계약이 명시적으로 {@code MARKET_CLOSED}로 정했으므로
 * 이 논의와 무관하다.
 */
@Service
public class ReplaySessionService {

    private final ReplaySessionRepository sessions;
    private final ScenarioPresetRepository presets;
    private final WalletRepository wallets;

    public ReplaySessionService(ReplaySessionRepository sessions, ScenarioPresetRepository presets,
            WalletRepository wallets) {
        this.sessions = sessions;
        this.presets = presets;
        this.wallets = wallets;
    }

    /** 카드 목록 — 게이트는 쿼리에 있다(FR-020). */
    public ScenarioPresetView.Items presets() {
        return new ScenarioPresetView.Items(presets.findPlayable().stream().map(ScenarioPresetView::of).toList());
    }

    /**
     * 시작(FR-023·FR-027). 회차({@code runId})와 플레이 지갑을 새로 만들고 1주차 커서를 세운다.
     *
     * <p>진행 중 세션이 있으면 409에 {@code details.sessionId}를 싣는다 — 화면이 "끝내고 새로 시작할까요"를
     * 묻는 데 쓴다. 앱의 사전 조회를 두 요청이 나란히 통과하면 부분 유니크({@code ux_replay_session_active})가
     * 막고, 그 위반도 같은 409로 바꾼다.
     */
    @Transactional
    public ReplaySessionView start(long userId, long presetId) {
        Optional<ReplaySession> active = sessions.findByUserIdAndStatus(userId, ReplaySession.STATUS_ACTIVE);
        if (active.isPresent()) {
            throw conflict("진행 중인 과거 모의투자가 있습니다", Map.of("sessionId", active.get().getId()));
        }
        ScenarioPreset preset = presets.findPlayableById(presetId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "시나리오를 찾을 수 없습니다",
                        Map.of("presetId", presetId)));

        String runId = UUID.randomUUID().toString();
        Wallet wallet = wallets.saveAndFlush(new Wallet(userId, Wallet.KIND_REPLAY, runId, Constants.SEED_KRW));
        try {
            ReplaySession session = sessions.saveAndFlush(ReplaySession.start(userId, preset, wallet.getId(), runId));
            return ReplaySessionView.of(session);
        } catch (DataIntegrityViolationException race) {
            // 부분 유니크 위반 — 상대 요청이 먼저 세션을 만들었다. 트랜잭션은 롤백되고(지갑도 함께) 409다.
            Long existing = sessions.findByUserIdAndStatus(userId, ReplaySession.STATUS_ACTIVE)
                    .map(ReplaySession::getId).orElse(null);
            throw conflict("진행 중인 과거 모의투자가 있습니다",
                    existing == null ? Map.of() : Map.of("sessionId", existing));
        }
    }

    /** 진행 중인 내 세션 — 없으면 비어 있다(컨트롤러가 204). */
    public Optional<ReplaySessionView> current(long userId) {
        return sessions.findByUserIdAndStatus(userId, ReplaySession.STATUS_ACTIVE).map(ReplaySessionView::of);
    }

    /**
     * 한 주 전진(FR-028·FR-042). 요청의 {@code currentWeek}는 <b>일치 확인에만</b> 쓴다 — 목적지는 언제나
     * 서버 커서 + 1이다. 뒤로·건너뛰기·중복은 전부 409(FR-029). 마지막 주차에서는 세션을 끝낸다(FR-043).
     *
     * <p>일치 확인을 Java에서 한 번, UPDATE의 {@code where}에서 한 번 더 한다. 앞은 사용자에게 사유를
     * 말하기 위해서고(어느 주차와 어긋났는지 {@code details}), 뒤는 그 사이 끼어든 같은 요청을 막기
     * 위해서다 — 앞의 검사만으로는 두 요청이 나란히 통과한다(S46).
     */
    @Transactional
    public ReplaySessionView advance(long userId, long sessionId, int currentWeek) {
        ReplaySession session = requireOwned(userId, sessionId);
        if (session.isEnded()) {
            throw conflict("이미 끝난 과거 모의투자입니다", Map.of("sessionId", sessionId));
        }
        if (session.getCurrentWeek() != currentWeek) {
            throw conflict("화면의 주차가 서버와 다릅니다 · 다시 불러옵니다",
                    Map.of("sessionId", sessionId, "currentWeek", session.getCurrentWeek(),
                            "requestedWeek", currentWeek));
        }

        int updated;
        if (session.cursor().isLastWeek()) {
            updated = sessions.end(sessionId);
        } else {
            ScenarioPreset preset = presets.findById(session.getPresetId())
                    .orElseThrow(() -> new IllegalStateException("세션의 프리셋이 없다: " + session.getPresetId()));
            updated = sessions.advance(sessionId, currentWeek, preset.weekEndOn(currentWeek + 1));
        }
        if (updated == 0) {
            // 그 사이 같은 요청이 먹었거나 끝났다 — 화면은 세션을 다시 읽는다.
            throw conflict("이미 처리된 요청입니다 · 다시 불러옵니다", Map.of("sessionId", sessionId));
        }
        return ReplaySessionView.of(reload(sessionId));
    }

    /**
     * 종료(FR-025·FR-032). {@code skip}도 {@code quit}도 상태는 {@code ended}다 — 둘의 차이는 화면이 어디로
     * 가는가(채점 / 일반 화면)뿐이고, 채점은 채점표를 읽을 때 계산하므로 여기서 갈릴 것이 없다.
     */
    @Transactional
    public ReplaySessionView finish(long userId, long sessionId, String reason) {
        ReplaySession session = requireOwned(userId, sessionId);
        if (session.isEnded() || sessions.end(sessionId) == 0) {
            throw conflict("이미 끝난 과거 모의투자입니다", Map.of("sessionId", sessionId, "reason", reason));
        }
        return ReplaySessionView.of(reload(sessionId));
    }

    /** 지난 회차 — 본인 것만, 최신 회차부터(FR-025). */
    public ReplayRun.Items runs(long userId) {
        List<ReplaySession> mine = sessions.findByUserIdOrderByStartedAtDescIdDesc(userId);
        List<Long> presetIds = mine.stream().map(ReplaySession::getPresetId).distinct().toList();
        Map<Long, ScenarioPreset> byId = presets.findAllById(presetIds).stream()
                .collect(java.util.stream.Collectors.toMap(ScenarioPreset::getId, p -> p));
        return new ReplayRun.Items(mine.stream()
                .map(s -> new ReplayRun(s.getRunId(), s.getId(), ScenarioPresetView.of(byId.get(s.getPresetId())),
                        s.getStatus(), s.getStartedAt(), s.getEndedAt(), s.getCurrentWeek(), s.getTotalWeeks()))
                .toList());
    }

    // ── 다른 서비스가 쓰는 조회 ──────────────────────────────────

    /** 본인 세션. 남의 것과 없는 것은 같은 404다 — 존재를 알려 줄 이유가 없다(헌법 VII). */
    public ReplaySession requireOwned(long userId, long sessionId) {
        return sessions.findByIdAndUserId(sessionId, userId)
                .orElseThrow(() -> new CustomError(ErrorCode.NOT_FOUND, "과거 모의투자를 찾을 수 없습니다",
                        Map.of("sessionId", sessionId)));
    }

    /** 본인의 <b>진행 중</b> 세션 — 주차 화면·주문·열람 기록이 쓴다. 끝난 세션은 409(채점 화면으로). */
    public ReplaySession requireActive(long userId, long sessionId) {
        ReplaySession session = requireOwned(userId, sessionId);
        if (session.isEnded()) {
            throw conflict("이미 끝난 과거 모의투자입니다 · 채점 화면으로", Map.of("sessionId", sessionId));
        }
        return session;
    }

    public Optional<ReplaySession> findOwnedByRunId(long userId, String runId) {
        return sessions.findByRunIdAndUserId(runId, userId);
    }

    public ScenarioPreset presetOf(ReplaySession session) {
        return presets.findById(session.getPresetId())
                .orElseThrow(() -> new IllegalStateException("세션의 프리셋이 없다: " + session.getPresetId()));
    }

    private ReplaySession reload(long sessionId) {
        return sessions.findById(sessionId)
                .orElseThrow(() -> new IllegalStateException("갱신한 세션이 사라졌다: " + sessionId));
    }

    /** 409 — 코드 선택의 사유는 클래스 주석. */
    static CustomError conflict(String userMessage, Map<String, Object> details) {
        return new CustomError(ErrorCode.MARKET_CLOSED, userMessage, details);
    }
}
