package com.penguinmilk.backend.search;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.company.CompanyDetailService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * 종목 바로가기(FR-016)를 <b>검색 트랜잭션 밖에서</b> 조회한다.
 *
 * <p>바로가기는 덤이다 — 없어도 검색은 성공해야 한다. 시세를 못 가져오면 {@code company}가
 * {@code CustomError}를 던지는데, 그걸 그대로 올리면 결과 목록이 멀쩡한데도 검색 전체가 실패한다.
 * 스펙 Edge Case는 반대로 말한다: "검색 중 조회 실패 — <b>결과 영역만</b> 일시적으로 불러올 수
 * 없습니다". 계약도 이 필드를 {@code oneOf [..., null]}로 열어 두었다.
 *
 * <h4>왜 클래스가 따로 있는가</h4>
 * {@code SearchService} 안에서 그냥 {@code try/catch}로 감싸면 <b>동작하지 않는다.</b>
 * {@link CompanyDetailService#detail}이 {@code @Transactional}이라 {@code search()}의 트랜잭션에
 * {@code REQUIRED}로 참여하고, 거기서 런타임 예외가 나오는 순간 스프링이 <b>공유 트랜잭션을
 * rollback-only로 표시</b>한다. 예외를 삼켜도 바깥 커밋이
 * {@code UnexpectedRollbackException}("Transaction silently rolled back")으로 터져서
 * <b>500이 된다</b> — 저하시키려던 것과 정반대다. 실제로 그렇게 터졌고
 * ({@code SearchCompanyShortcutIT} 3건) 이 클래스가 그 수정이다.
 *
 * <p>{@code NOT_SUPPORTED}로 바깥 트랜잭션을 <b>잠시 밀어 둔다.</b> 그러면 {@code detail()}이
 * 자기 트랜잭션을 새로 열고, 실패해도 롤백되는 것은 그 트랜잭션뿐이다. 검색 트랜잭션은 표식을
 * 받지 않는다. 이 경계가 없으면 "선택적 값"이라는 설계가 성립하지 않는다.
 *
 * <p>{@code REQUIRES_NEW}가 아닌 이유: 이 메서드 자체는 DB를 직접 보지 않는다. 트랜잭션이 필요한
 * 것은 {@code detail()}이고 그건 자기 애너테이션으로 스스로 연다.
 *
 * <p>{@code try/catch}를 두지 않는다는 규칙(001 R-06)의 예외가 아니다 — 그 규칙은 에러를 감추지
 * 말라는 뜻이고, 여기서 하는 일은 <b>선택적 값을 없는 채로 두는</b> 것이다. 삼킨 사실은 로그에
 * 남고, 사용자에게는 계약이 정한 {@code null}로 보인다.
 */
@Service
public class CompanyShortcutLookup {

    private static final Logger log = LoggerFactory.getLogger(CompanyShortcutLookup.class);

    private final CompanyDetailService companyDetailService;

    public CompanyShortcutLookup(CompanyDetailService companyDetailService) {
        this.companyDetailService = companyDetailService;
    }

    /**
     * @return 종목이 없거나 시세를 못 가져오면 {@code null}. 환율만 없는 경우는 예외가 아니라
     *     {@code priceKrw = null}로 들어온다(001 FR-019) — 그건 {@code detail()}이 이미 판단한다
     */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public SearchResponse.CompanyShortcut orNull(long companyId) {
        try {
            return SearchResponse.CompanyShortcut.of(companyDetailService.detail(companyId));
        } catch (CustomError unavailable) {
            log.info("종목 바로가기 생략 — companyId={} code={}", companyId, unavailable.code());
            return null;
        }
    }
}
