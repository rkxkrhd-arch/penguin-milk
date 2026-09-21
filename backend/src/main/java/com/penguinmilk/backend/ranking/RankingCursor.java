package com.penguinmilk.backend.ranking;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Map;
import org.springframework.lang.Nullable;

/**
 * 순위표 페이지 커서 — 정렬 키 ↔ 불투명 문자열 (FR-002, research R-16).
 *
 * <p><b>자리 번호를 담지 않는 것이 요점이다.</b> 순위는 007 스트림이 5초마다 고쳐 쓰는 값이라
 * {@code page=2}처럼 끊으면 그사이 한 명이 위로 올라오는 것만으로 다음 페이지 전체가 한 칸씩
 * 밀린다 — 같은 사람이 두 번 나오거나 통째로 빠진다. 그래서 커서에는 <b>마지막 행의 정렬 키</b>가
 * 들어가고, 서버는 {@link RankingOrder}의 비교 규칙으로 그 키보다 뒤에 오는 첫 행을 찾는다.
 *
 * <p><b>키는 {@code (자산, 확인율, 닉네임)}이고 목록에서 유일하다</b> — 닉네임이 유일하기
 * 때문이다(001 FR-004 중복 검사). {@code userId}는 비교에 쓰지 않는다. 담아 두는 이유는 로그에서
 * 어느 행의 커서인지 읽기 위해서다 — 커서가 가리키던 사람이 탈퇴해도 키 비교는 그대로 성립한다.
 *
 * <p><b>닉네임을 맨 뒤에 둔다.</b> 구분자로 {@code |}를 쓰는데 닉네임에 그 글자가 섞여 들어와도
 * 앞의 네 칸은 이미 다 읽은 뒤이므로 나머지를 통째로 이름으로 본다({@code split(…, 5)}).
 * 이름 규칙이 나중에 넓어져도 커서가 조용히 어긋나지 않는다.
 *
 * <p>base64url로 감싸는 이유는 <b>해석하지 말라는 표시</b>다. 형식이 눈에 보이면 화면이 거기서
 * 순위를 꺼내 쓰기 시작하고, 그러면 형식을 못 바꾼다. 계약도 "불투명한 문자열"이라고 적는다.
 */
final class RankingCursor {

    /** 형식이 바뀌면 올린다 — 옛 커서는 {@code VALIDATION}으로 떨어지고 화면은 첫 페이지부터 다시 읽는다. */
    private static final String VERSION = "v1";

    private static final String SEPARATOR = "|";

    /** {@code v1 | 자산 | 확인율 | userId | 닉네임} — 닉네임은 맨 뒤라 나머지를 통째로 가져간다. */
    private static final int FIELDS = 5;

    private RankingCursor() {
    }

    /** 이 행 <b>다음</b>부터 읽으라는 커서. 페이지의 마지막 행을 넘긴다. */
    static String encode(RankingOrder.Ranked last) {
        String raw = String.join(SEPARATOR,
                VERSION,
                String.valueOf(last.totalAssetKrw()),
                last.checkRate() == null ? "" : last.checkRate().toPlainString(),
                String.valueOf(last.userId()),
                last.nickname());
        return Base64.getUrlEncoder().withoutPadding()
                .encodeToString(raw.getBytes(StandardCharsets.UTF_8));
    }

    /**
     * 커서를 정렬 키로 되돌린다. {@link RankingOrder.Row}로 내놓는 이유는 <b>비교에 쓸 것</b>이기
     * 때문이다 — 정렬과 같은 comparator를 그대로 쓰면 자르는 규칙과 줄 세우는 규칙이 갈리지 않는다.
     *
     * <p>깨진 커서는 {@code VALIDATION}이다. 조용히 첫 페이지로 돌려보내지 않는 이유는, 그러면
     * 화면이 이어 읽는 중에 목록의 앞부분을 한 번 더 붙이고도 아무도 그 사실을 모르기 때문이다.
     */
    static RankingOrder.Row decode(String cursor) {
        String raw;
        try {
            raw = new String(Base64.getUrlDecoder().decode(cursor), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException e) {
            throw invalid();
        }

        String[] parts = raw.split("\\" + SEPARATOR, FIELDS);
        if (parts.length != FIELDS || !VERSION.equals(parts[0]) || parts[4].isEmpty()) {
            throw invalid();
        }

        try {
            return new RankingOrder.Row(
                    Long.parseLong(parts[3]),
                    parts[4],
                    Long.parseLong(parts[1]),
                    checkRate(parts[2]));
        } catch (NumberFormatException e) {
            throw invalid();
        }
    }

    @Nullable
    private static BigDecimal checkRate(String field) {
        // 빈 칸은 0%가 아니라 <b>주문 0건</b>이다 — 정렬에서 최후로 밀리는 자리라 둘을 섞으면 안 된다.
        return field.isEmpty() ? null : new BigDecimal(field);
    }

    private static CustomError invalid() {
        return new CustomError(ErrorCode.VALIDATION, ErrorCode.VALIDATION.defaultMessage(),
                Map.of("cursor", "형식이 올바르지 않습니다"));
    }
}
