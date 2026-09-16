package com.penguinmilk.backend.scoring;

import com.penguinmilk.backend.company.Company;
import com.penguinmilk.backend.company.CompanyRepository;
import com.penguinmilk.backend.order.dto.CompanyRef;
import com.penguinmilk.backend.order.dto.Saw;
import com.penguinmilk.backend.scoring.dto.MyOrder;
import com.penguinmilk.backend.scoring.dto.MyOrdersResponse;
import com.penguinmilk.backend.wallet.Order;
import com.penguinmilk.backend.wallet.OrderRepository;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 내 주문 목록 — 확인 체크리스트 + T+1 성과 (FR-019·020, R-11).
 *
 * <p><b>본인만 본다.</b> 대상을 인자로 받지 않는 것이 그 보장이다 — 남의 id를 넘길 자리가 없다.
 * 타인의 체결 이력은 어디에도 노출하지 않는다(FR-015, 헌법 VII).
 *
 * <p>여기에 {@code executedAt}·{@code qty}가 있어도 되는 이유가 그것이다. FR-015의 비노출 규칙은
 * <b>타인</b> 포트폴리오에 걸리는 것이고, 내 주문 이력은 내가 봐야 하는 정보다.
 *
 * <p><b>{@code hasMore}는 {@code Slice}가 만든다.</b> 전체 개수를 세면 질의가 하나 더 붙고, 그
 * 사이 체결이 들어오면 두 답이 어긋난다. {@code Slice}는 한 건 더 읽어 다음 페이지 유무만
 * 알려 준다 — 오프셋 계산은 프레임워크에 맡긴다. 손으로 {@code size + 1}을 요청했다가
 * 오프셋이 21씩 밀려 21번째 주문을 잃은 적이 있다.
 */
@Service
public class MyOrdersService {

    /** 계약 {@code Page} 파라미터의 고정 페이지 크기(006 FR-010과 같은 20). */
    static final int PAGE_SIZE = 20;

    private static final BigDecimal HUNDRED = BigDecimal.valueOf(100);

    private final OrderRepository orderRepository;
    private final CompanyRepository companyRepository;
    private final OrderTopicRepository orderTopicRepository;

    public MyOrdersService(OrderRepository orderRepository, CompanyRepository companyRepository,
            OrderTopicRepository orderTopicRepository) {
        this.orderRepository = orderRepository;
        this.companyRepository = companyRepository;
        this.orderTopicRepository = orderTopicRepository;
    }

    @Transactional(readOnly = true)
    public MyOrdersResponse myOrders(long userId, int page) {
        // live 지갑 주문만 — 플레이 주문이 섞이면 목록이 과거 주문으로 덮인다(009 FR-024).
        Slice<Order> slice = orderRepository.findLiveByUserIdOrderByExecutedAtDesc(
                userId, PageRequest.of(page, PAGE_SIZE));
        List<Order> shown = slice.getContent();

        Map<Long, Company> companies = new HashMap<>();
        companyRepository.findAllById(shown.stream().map(Order::getCompanyId).toList())
                .forEach(company -> companies.put(company.getId(), company));

        Map<Long, MyOrder.SawNewsTopic> topics = topicsOf(shown);

        List<MyOrder> items = new ArrayList<>(shown.size());
        for (Order order : shown) {
            items.add(new MyOrder(
                    order.getId(),
                    order.getExecutedAt(),
                    CompanyRef.of(companies.get(order.getCompanyId())),
                    order.getSide(),
                    order.getQty(),
                    order.getPriceLocal(),
                    Saw.of(order),
                    sawNewsTopics(order, topics),
                    MyOrder.OrderMetrics.of(order),
                    t1(order)));
        }
        return new MyOrdersResponse(items, page, slice.hasNext());
    }

    /**
     * 이 페이지의 주문들이 가리키는 토픽을 <b>한 번에</b> 읽는다. 주문마다 부르면 20건짜리
     * 페이지가 질의 21번이 된다.
     */
    private Map<Long, MyOrder.SawNewsTopic> topicsOf(List<Order> orders) {
        Set<Long> ids = orders.stream()
                .map(Order::getSawNewsTopicIds)
                .filter(Objects::nonNull)
                .flatMap(List::stream)
                .collect(Collectors.toSet());
        if (ids.isEmpty()) {
            return Map.of();
        }
        Map<Long, MyOrder.SawNewsTopic> byId = new HashMap<>();
        for (OrderTopicRepository.TopicBrief brief : orderTopicRepository.findBriefs(ids)) {
            byId.put(brief.getId(),
                    new MyOrder.SawNewsTopic(brief.getId(), brief.getTitle(), brief.getDate()));
        }
        return byId;
    }

    /**
     * 그 주문에서 연 토픽 — <b>{@code null}을 그대로 흘린다.</b> 003 FR-007 이전 주문에는 기록이
     * 없고, 그것은 "아무 기사도 열지 않았다"(빈 목록)와 다른 사실이다. 화면이 두 문구를 가른다.
     *
     * <p>사라진 토픽은 건너뛴다 — 배열 컬럼에는 외래키를 걸 수 없고 {@code topic}은 파이프라인
     * 재실행으로 없어질 수 있다. <b>저장된 순서를 지킨다</b>(누른 순서다).
     */
    private static List<MyOrder.SawNewsTopic> sawNewsTopics(
            Order order, Map<Long, MyOrder.SawNewsTopic> topics) {
        List<Long> ids = order.getSawNewsTopicIds();
        if (ids == null) {
            return null;
        }
        return ids.stream().map(topics::get).filter(Objects::nonNull).toList();
    }

    /**
     * 채점 결과. 저장은 소수({@code orders.score_return})이고 계약은 % 단위라 여기서 ×100 한다 —
     * 화면이 곱하면 어느 화면은 잊는다.
     */
    private static MyOrder.T1 t1(Order order) {
        if (order.getScoredAt() == null) {
            return MyOrder.T1.pending();
        }
        return new MyOrder.T1(MyOrder.T1.SCORED, order.getScoreCloseLocal(),
                order.getScoreReturn().multiply(HUNDRED));
    }
}
