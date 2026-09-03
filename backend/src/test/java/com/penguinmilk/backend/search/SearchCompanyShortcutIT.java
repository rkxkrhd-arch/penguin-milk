package com.penguinmilk.backend.search;

import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.doThrow;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;
import com.penguinmilk.backend.company.CompanyDetailService;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

/**
 * T019 — 종목 바로가기(FR-016). 검색어가 종목 별칭이면 결과 맨 위에 한 행.
 *
 * <p>{@code @ActiveProfiles("seed")} — SeedRunner가 Redis {@code price:*}를 채운다. 없으면
 * {@code QUOTE_UNAVAILABLE}이라 바로가기가 생략된다(002 {@code CompanyDetailControllerTest}와 같은 이유).
 *
 * <p><b>원화 가격을 006이 계산하지 않는다</b>(R-08·헌법 III). {@code company} 패키지가 만든 값을
 * 그대로 싣는다 — 종목 화면과 검색 결과가 같은 종목에 다른 원화 가격을 보이면 안 되고,
 * {@code -9}의 ArchUnit이 {@code search}의 직접 환산을 막기도 한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("seed")
class SearchCompanyShortcutIT extends PostgresRedisContainers {

    @Autowired
    private MockMvc mvc;

    @Test
    @DisplayName("`엔비디아` → 종목 바로가기 + 관련 토픽")
    void koreanCompanyAliasShowsShortcut() throws Exception {
        mvc.perform(get("/api/search").param("q", "엔비디아"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.company.company.code").value("NVDA"))
                .andExpect(jsonPath("$.company.company.market").value("US"))
                .andExpect(jsonPath("$.company.price").isNumber())
                .andExpect(jsonPath("$.company.changePct").isNumber())
                // 미국 종목이라 원화 환산이 있다 — 값은 company 패키지가 만든 것 그대로다
                .andExpect(jsonPath("$.company.priceKrw").isNumber());
    }

    @Test
    @DisplayName("종목 티커(`NVDA`)로도 바로가기가 뜬다")
    void tickerAliasAlsoWorks() throws Exception {
        mvc.perform(get("/api/search").param("q", "NVDA"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.company.company.code").value("NVDA"));
    }

    /** 국내 종목은 환율과 무관하다 — {@code priceKrw}가 현재가와 같다(환율 1). */
    @Test
    @DisplayName("국내 종목 별칭(`삼전`)도 바로가기가 뜬다")
    void domesticCompanyAlias() throws Exception {
        mvc.perform(get("/api/search").param("q", "삼전"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.company.company.code").value("005930"))
                .andExpect(jsonPath("$.company.company.market").value("KR"))
                .andExpect(jsonPath("$.company.priceKrw").isNumber());
    }

    /** 업종명은 종목이 아니다 — `반도체`로는 바로가기가 없다(spec US1-10). */
    @Test
    @DisplayName("업종명으로는 종목 행이 없다")
    void industryNameIsNotACompany() throws Exception {
        mvc.perform(get("/api/search").param("q", "반도체"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.company").doesNotExist())
                .andExpect(jsonPath("$.items").isNotEmpty());
    }
    /** 바로가기 값을 만드는 통로 하나만 끊는다 — 검색의 나머지 경로는 건드리지 않는다. */
    @SpyBean
    private CompanyDetailService companyDetailService;

    @Test
    @DisplayName("시세를 못 가져와도 결과 목록은 그대로 나온다")
    void shortcutFailureDoesNotSinkTheWholeSearch() throws Exception {
        doThrow(new CustomError(ErrorCode.QUOTE_UNAVAILABLE))
                .when(companyDetailService).detail(anyLong());

        mvc.perform(get("/api/search").param("q", "엔비디아"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.company").doesNotExist())
                .andExpect(jsonPath("$.items").isArray())
                .andExpect(jsonPath("$.matchedKeywords").isArray());
    }

    /** 환율이 없을 때도 마찬가지다 — 국내 토픽 검색이 환율 장애에 끌려가면 안 된다(001 FR-019). */
    @Test
    @DisplayName("환율을 못 가져와도 검색은 성공한다")
    void fxFailureDoesNotSinkTheWholeSearch() throws Exception {
        doThrow(new CustomError(ErrorCode.FX_UNAVAILABLE))
                .when(companyDetailService).detail(anyLong());

        mvc.perform(get("/api/search").param("q", "삼전"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.company").doesNotExist());
    }

    /** 별칭이 없는 종목을 가리켜도(데이터 사고) 검색이 죽지 않는다. */
    @Test
    @DisplayName("바로가기 대상이 사라져도 검색은 성공한다")
    void missingCompanyDoesNotSinkTheWholeSearch() throws Exception {
        doThrow(new CustomError(ErrorCode.NOT_FOUND, "종목을 찾을 수 없습니다"))
                .when(companyDetailService).detail(anyLong());

        mvc.perform(get("/api/search").param("q", "엔비디아"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.company").doesNotExist());
    }
}
