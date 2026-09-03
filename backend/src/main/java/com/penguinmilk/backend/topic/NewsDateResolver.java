package com.penguinmilk.backend.topic;

import java.time.LocalDate;
import java.util.Optional;
import org.springframework.stereotype.Component;

/**
 * "오늘의 뉴스"가 가리키는 날짜를 정한다 (FR-011).
 *
 * <p><b>005의 세 엔드포인트가 쓰는 유일한 날짜 원천이다.</b> 지구본 툴팁 건수와 브리핑 패널
 * 헤더가 같은 날을 세야 SC-007이 성립한다 — 국가별로 날짜를 따로 구하면 미국은 오늘,
 * 독일은 어제를 세면서 툴팁의 `3건`과 패널의 카드 2장이 어긋난다.
 *
 * <p><b>"오늘 배치가 끝났으면 오늘, 아니면 직전 거래일"을 조건문으로 쓰지 않는다.</b>
 * 배치 완료 여부를 따로 물으면 배치 중간 상태(일부 국가만 적재됨)에서 두 값이 갈린다.
 * {@code max(occurred_on)} 하나면 "적재된 것 중 가장 최근"이 자동으로 답이 된다 —
 * 배치가 끝났으면 오늘이 나오고, 안 끝났으면 어제가 나온다.
 *
 * <p>2차의 as-of 열람(NW-16)이 붙으면 고칠 곳도 여기 하나다(헌법 VI).
 */
@Component
public class NewsDateResolver {

    private final TopicQueryRepository topics;

    public NewsDateResolver(TopicQueryRepository topics) {
        this.topics = topics;
    }

    /**
     * @return 화면에 내보낼 날짜. <b>토픽이 하나도 없으면 {@link Optional#empty()}</b> —
     *         호출자가 "오늘 뉴스가 없습니다"를 그릴지, 조회 실패로 볼지 결정한다.
     *         여기서 {@code LocalDate.now()}로 대신 채우지 않는다. 없는 날짜를 지어내면
     *         화면이 "그 날 0건"으로 그려져 데이터 결손이 정상 상태로 보인다.
     */
    public Optional<LocalDate> resolve() {
        return topics.findLatestPublishableDate();
    }
}
