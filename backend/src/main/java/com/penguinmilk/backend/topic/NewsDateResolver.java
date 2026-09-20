package com.penguinmilk.backend.topic;

import java.time.LocalDate;
import java.util.Optional;
import org.springframework.lang.Nullable;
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
 * <p>009의 as-of 열람(FR-009·FR-011)이 붙은 곳도 여기 하나다 — {@link #resolve(LocalDate)}.
 * 네 컨트롤러가 {@code date}를 그대로 넘기고, 날짜를 "정하는" 규칙은 이 클래스 밖에 없다(헌법 VI).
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

    /**
     * 009 FR-009·FR-011 — 요청이 날짜를 주면 <b>그 날짜 그대로</b>, 없으면 {@link #resolve()}.
     *
     * <p>준 날짜를 "적재된 날 중 가까운 것"으로 보정하지 않는다. 사용자가 고른 날에 자료가 없으면
     * 그 사실({@code dayStatus.prepared=false})을 보여야 하고, 옆 날짜로 슬쩍 바꾸면 화면의 날짜와
     * 선택기의 날짜가 어긋난다. 미생성 날짜는 404가 아니라 200 + 미준비다(FR-013).
     */
    public Optional<LocalDate> resolve(@Nullable LocalDate requested) {
        return requested != null ? Optional.of(requested) : resolve();
    }
}
