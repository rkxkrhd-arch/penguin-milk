package com.penguinmilk.backend.company;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.calc.PriceWindow;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 계약 {@code ChartRange} query 파라미터 해석 — {@code /chart}(T020)와 {@code /topics}(T033)가 공유한다.
 *
 * <p>{@link PriceWindow.Range}는 {@code calc/} 순수 함수라 {@code CustomError}(HttpStatus 의존)를
 * 던질 수 없다. 계약 밖 값을 400으로 옮기는 일을 여기 한 곳에 둔다 — 엔드포인트마다 복사하면
 * {@code allowed: …} 문구가 갈려 400 응답이 서로 달라진다.
 *
 * <p>{@code try/catch}를 쓰지 않는다. 에러의 유일한 출구는 {@code GlobalExceptionHandler}이고
 * "서비스·컨트롤러는 try/catch를 두지 않는다"(R-06).
 *
 * <p>조회를 <b>한 번만</b> 한다. 예전에는 {@code Set.contains}로 확인한 뒤 {@code Range.from}이
 * 문자열 정규화와 enum 순회를 다시 했다 — 두 판정이 어긋나면 {@code from}의
 * {@code IllegalArgumentException}이 500으로 새어 나간다.
 */
final class ChartRangeParam {

    /** 계약 enum에서 파생 — 허용 값 문자열을 따로 적지 않는다. 선언 순서를 유지해 안내 문구가 안정적이다. */
    private static final Map<String, PriceWindow.Range> BY_CODE = Arrays.stream(PriceWindow.Range.values())
            .collect(Collectors.toMap(PriceWindow.Range::code, Function.identity(),
                    (a, b) -> a, LinkedHashMap::new));

    private ChartRangeParam() {
    }

    /**
     * @param raw 계약의 {@code range} query. 계약이 {@code required: false}에 {@code default: 3M}이므로
     *     없거나 비면 {@link PriceWindow.Range#DEFAULT}
     * @throws CustomError 계약 enum에 없는 값이면 {@code VALIDATION}(400)
     */
    static PriceWindow.Range parse(String raw) {
        if (raw == null || raw.isBlank()) {
            return PriceWindow.Range.DEFAULT;
        }
        PriceWindow.Range range = BY_CODE.get(raw.trim().toUpperCase(Locale.ROOT));
        if (range == null) {
            throw new CustomError(ErrorCode.VALIDATION, "지원하지 않는 기간입니다",
                    Map.of("range", "allowed: " + String.join(", ", BY_CODE.keySet())));
        }
        return range;
    }
}
