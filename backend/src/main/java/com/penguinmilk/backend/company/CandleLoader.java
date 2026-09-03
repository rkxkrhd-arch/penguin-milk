package com.penguinmilk.backend.company;

import com.penguinmilk.backend.company.calc.PriceWindow;
import java.util.List;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Component;

/**
 * 차트용 일봉 로딩 — {@code /chart}(T020)와 {@code /topics}(T033)가 공유한다.
 *
 * <p>표시 구간보다 {@link PriceWindow#LOOKBACK}거래일 더 읽는다({@code data-model.md §1}).
 * {@code findRecent}가 내림차순이지만 {@link PriceWindow#build}가 안에서 세우므로 그대로 넘긴다.
 *
 * <p>두 서비스가 같은 네 줄을 따로 갖고 있었다 — 조회 크기나 매핑이 갈리면 같은 페이지의 차트와
 * 핀이 다른 구간을 보게 된다. 한 곳에 둔다.
 */
@Component
public class CandleLoader {

    private final DailyPriceRepository dailyPriceRepository;

    public CandleLoader(DailyPriceRepository dailyPriceRepository) {
        this.dailyPriceRepository = dailyPriceRepository;
    }

    /**
     * @return 거래일 내림차순(리포지터리 그대로). 순서는 {@link PriceWindow#build}가 바로잡는다
     */
    public List<PriceWindow.Candle> load(long companyId, PriceWindow.Range range) {
        return dailyPriceRepository
                .findRecent(companyId, PageRequest.of(0, PriceWindow.fetchSize(range))).stream()
                .map(p -> new PriceWindow.Candle(p.getTradeDate(), p.getCloseLocal(), p.getVolume()))
                .toList();
    }
}
