package com.penguinmilk.backend.company;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.calc.PriceWindow;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 차트 — 002 FR-009·FR-010·FR-011 (ST-12·ST-13·ST-14).
 *
 * <p>하는 일은 <b>조회와 매핑</b>뿐이다. 정렬·파생 값 계산·잘라내기는
 * {@link PriceWindow#build}가 한다 — 나눠두면 순서를 틀릴 수 있어서 하나로 묶었다.
 *
 * <p>표시 구간보다 {@link PriceWindow#LOOKBACK}거래일 더 읽는다. 그래야 MA60이 표시 첫 봉부터
 * 나온다({@code data-model.md §1}). {@code findRecent}가 내림차순이지만 {@code build}가 안에서
 * 세우므로 그대로 넘긴다.
 */
@Service
public class ChartService {

    /** 계약 {@code ChartRange} enum 그대로 — 문자열을 따로 적지 않는다. */
    private static final Set<String> RANGE_CODES = Arrays.stream(PriceWindow.Range.values())
            .map(PriceWindow.Range::code)
            .collect(Collectors.toUnmodifiableSet());

    private final CompanyRepository companyRepository;
    private final DailyPriceRepository dailyPriceRepository;

    public ChartService(CompanyRepository companyRepository, DailyPriceRepository dailyPriceRepository) {
        this.companyRepository = companyRepository;
        this.dailyPriceRepository = dailyPriceRepository;
    }

    /**
     * 001 계약 {@code Chart} 스키마.
     * {@code bars}는 {@link PriceWindow.Bar}를 그대로 쓴다 — 필드가 계약과 1:1이라 같은 record를
     * 또 만들 이유가 없다. 복제하면 계약에 필드가 하나 늘 때마다 매핑을 빼먹을 자리가 생긴다.
     */
    public record Chart(String range, List<PriceWindow.Bar> bars) {
    }

    /**
     * @param companyId 종목 식별자
     * @param rangeCode 계약의 {@code range} query. 없거나 비면 {@code 3M}
     * @throws CustomError 종목이 없으면 {@code NOT_FOUND}, 기간 값이 계약 밖이면 {@code VALIDATION}
     */
    @Transactional(readOnly = true)
    public Chart chart(long companyId, String rangeCode) {
        // 존재 확인이 먼저다. 없는 종목에 잘못된 기간을 주면 404여야 한다 —
        // 클라이언트가 404로 "종목 없음"을 그리는데 400이 오면 엉뚱한 문구가 뜬다.
        if (!companyRepository.existsById(companyId)) {
            throw new CustomError(ErrorCode.NOT_FOUND, "종목을 찾을 수 없습니다",
                    Map.of("companyId", String.valueOf(companyId)));
        }

        PriceWindow.Range range = parseRange(rangeCode);

        List<DailyPrice> rows = dailyPriceRepository.findRecent(
                companyId, PageRequest.of(0, PriceWindow.fetchSize(range)));

        List<PriceWindow.Candle> candles = rows.stream()
                .map(p -> new PriceWindow.Candle(p.getTradeDate(), p.getCloseLocal(), p.getVolume()))
                .toList();

        return new Chart(range.code(), PriceWindow.build(candles, range));
    }

    /**
     * 계약 밖 기간 값은 400으로 돌려준다. {@code PriceWindow.Range}는 순수 함수라
     * {@code CustomError}(HttpStatus 의존)를 던질 수 없으므로 여기서 판정한다.
     *
     * <p>{@code try/catch}를 쓰지 않는다 — 에러의 유일한 출구는 {@code GlobalExceptionHandler}이고
     * "서비스·컨트롤러는 try/catch를 두지 않는다"(R-06). 001 {@code CompanyService.validate}와
     * 같은 방식으로 허용 집합을 먼저 확인한다.
     */
    private static PriceWindow.Range parseRange(String rangeCode) {
        if (rangeCode == null || rangeCode.isBlank()) {
            return PriceWindow.Range.DEFAULT;
        }
        String normalized = rangeCode.trim().toUpperCase(Locale.ROOT);
        if (!RANGE_CODES.contains(normalized)) {
            throw new CustomError(ErrorCode.VALIDATION, "지원하지 않는 기간입니다",
                    Map.of("range", "allowed: " + String.join(", ", new java.util.TreeSet<>(RANGE_CODES))));
        }
        return PriceWindow.Range.from(normalized);
    }
}
