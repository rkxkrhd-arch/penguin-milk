package com.penguinmilk.backend.company;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.calc.PriceWindow;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 차트 — 002 FR-009·FR-010·FR-011 (ST-12·ST-13·ST-14).
 *
 * <p>하는 일은 <b>조회와 매핑</b>뿐이다. 정렬·파생 값 계산·잘라내기는
 * {@link PriceWindow#build}가 한다 — 나눠두면 순서를 틀릴 수 있어서 하나로 묶었다.
 *
 * <p>일봉 로딩은 {@link CandleLoader}가 한다 — {@code /topics}도 같은 구간을 읽어야 하므로
 * 조회 크기와 매핑을 한 곳에 둔다.
 *
 * <p>기간 파라미터 해석은 {@link ChartRangeParam}이 한다 — {@code /topics}도 같은 파라미터를
 * 받으므로 판정을 한 곳에 둔다.
 */
@Service
public class ChartService {

    private final CompanyRepository companyRepository;
    private final CandleLoader candleLoader;

    public ChartService(CompanyRepository companyRepository, CandleLoader candleLoader) {
        this.companyRepository = companyRepository;
        this.candleLoader = candleLoader;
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

        PriceWindow.Range range = ChartRangeParam.parse(rangeCode);

        List<PriceWindow.Candle> candles = candleLoader.load(companyId, range);
        return new Chart(range.code(), PriceWindow.build(candles, range));
    }
}
