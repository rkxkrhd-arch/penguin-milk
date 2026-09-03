package com.penguinmilk.backend.search;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;

/**
 * 결과 토픽 정렬 — 계약 {@code search-matching.md} §6 ({@code S15P21E103-128} ②).
 *
 * <h4>무엇이 문제였는가</h4>
 * 정렬의 둘째 키가 "매칭된 검색 단어 수"인데, 그 수를 <b>입력 문자열로 다시 세고 있었다</b>.
 * {@code keyword.term ILIKE '%단어%'}로 보았으므로 오타나 별칭으로 들어온 단어는 어느 토픽에서도
 * 세어지지 않았다. {@code 반도채}는 {@code 반도체}를 포함하지 않고 {@code 칩}도 그렇다.
 *
 * <p>1단계가 이미 그 단어를 해소해 두었는데 2단계가 그 사실을 모르는 것이 문제였다. 지금은
 * 1단계가 <b>단어 → 키워드 id 대응</b>을 함께 돌려주고 정렬이 그것을 쓴다.
 *
 * <h4>목 데이터가 이 시나리오를 만들어 둔다</h4>
 * <pre>
 *   D-2   AI 칩 수요 급증          반도체 · 인공지능 · 엔비디아
 *   D-3   반도체 수출 회복세        반도체 · 수출 · 삼성전자      ← 두 단어를 다 가진 토픽
 *   D-6   중국 반도체 자급 확대     반도체 · semiconductor
 *   D-10  중국 전기차 수출 증가     전기차 · 수출
 *   D-15  (관세 토픽)              관세 · 반도체 · tariff
 *   D-21  메모리 단가 하락 우려     반도체 · 실적
 * </pre>
 *
 * <p>{@code 반도채 수출}로 검색하면 고치기 전에는 {@code 수출}만 세어졌다. 그래서 {@code 반도체}만
 * 가진 토픽이 모두 0점이 되어, <b>{@code 수출}만 가진 D-10 토픽이 {@code 반도체}를 가진 D-2 토픽보다
 * 위</b>였다.
 *
 * <h4>어느 테스트가 이 고침을 지키는가</h4>
 * 옛 계산식으로 되돌려 실제로 확인했다. 아래 셋이 실패한다.
 *
 * <ul>
 *   <li>{@link #theMistypedWordCounts} — 오타 단어가 점수에 들어가는지</li>
 *   <li>{@link #theAliasWordCounts} — 별칭으로 들어온 단어가 점수에 들어가는지</li>
 *   <li>{@link #sameScoreFallsBackToNewestFirst} — 같은 점수 안의 날짜순</li>
 * </ul>
 *
 * <p>나머지 둘({@link #theTopicWithBothWordsComesFirst}·{@link #titleOnlyMatchesStaySecondClass})은
 * <b>옛 계산식에서도 통과한다.</b> 이 고침의 증거는 아니고 계약 §6의 다른 조항(1위 규칙, 제목
 * 2순위)을 지키는 회귀 방지 단언이다. 그 사실을 적어 두지 않으면 다섯 개가 모두 이 변경을
 * 검사한다고 오해하게 된다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SearchSortIT extends PostgresRedisContainers {

    private static final ObjectMapper JSON = new ObjectMapper();

    @Autowired
    private MockMvc mvc;

    /**
     * 계약 §6의 완료 조건 — 두 단어를 다 가진 토픽이 위로 온다.
     *
     * <p>{@code 반도채}는 오타이고 {@code 반도체}로 해소된다. {@code mock-kr-semi-1}만 두 단어를
     * 모두 커버한다.
     */
    @Test
    @DisplayName("오타가 섞여도 두 단어를 다 가진 토픽이 1위다")
    void theTopicWithBothWordsComesFirst() throws Exception {
        List<String> titles = titles(search("반도채 수출"));

        assertThat(titles).isNotEmpty();
        assertThat(titles.get(0)).isEqualTo("반도체 수출 회복세");
    }

    /**
     * <b>이 단언이 고침의 증거다.</b> 오타 단어가 점수에 실제로 기여하는지 본다.
     *
     * <p>고치기 전에는 {@code 반도채}가 모든 토픽에서 0이었다. 그래서 {@code 반도체}만 가진
     * D-2 토픽은 0점, {@code 수출}만 가진 D-10 토픽은 1점이 되어 <b>더 오래된 토픽이 위로</b>
     * 왔다. 지금은 둘 다 1점이고 날짜가 순서를 정한다.
     *
     * <p>제목을 쓰지 않고 두 토픽의 상대 순서만 본다 — 사이에 다른 토픽이 들어와도 이 사실은
     * 변하지 않아야 한다.
     */
    @Test
    @DisplayName("오타 단어도 점수에 들어간다 — 그 키워드를 가진 최신 토픽이 위로 온다")
    void theMistypedWordCounts() throws Exception {
        List<String> titles = titles(search("반도채 수출"));

        int semiconductorOnly = titles.indexOf("AI 칩 수요 급증");
        int exportOnly = titles.indexOf("중국 전기차 수출 증가");

        assertThat(semiconductorOnly).as("`반도체`만 가진 D-2 토픽이 결과에 있어야 한다")
                .isNotNegative();
        assertThat(exportOnly).as("`수출`만 가진 D-10 토픽이 결과에 있어야 한다").isNotNegative();
        assertThat(semiconductorOnly)
                .as("오타 단어가 세어지면 D-2가 D-10보다 위다. 세어지지 않으면 뒤집힌다")
                .isLessThan(exportOnly);
    }

    /**
     * 별칭도 같은 문제를 겪었다. {@code 칩}은 {@code 반도체}의 별칭이고
     * {@code keyword.term ILIKE '%칩%'}에는 걸리지 않는다.
     *
     * <p>오타와 별칭은 같은 경로로 해소되므로 고침도 하나다. 그래도 따로 확인한다 — 별칭은
     * {@code viaAlias} CTE라서 단어 대응을 만드는 자리가 다르다.
     *
     * <p>비교 대상으로 D-2 토픽({@code AI 칩 수요 급증})을 쓰지 않는다. <b>그 제목에 {@code 칩}이
     * 들어 있어서</b> 고치기 전에도 제목 매칭으로 세어진다. 그러면 이 단언이 늘 통과해 아무것도
     * 지키지 못한다. 제목에 {@code 칩}이 없는 D-6 토픽을 쓴다.
     */
    @Test
    @DisplayName("별칭으로 들어온 단어도 점수에 들어간다")
    void theAliasWordCounts() throws Exception {
        List<String> titles = titles(search("칩 수출"));

        int semiconductorOnly = titles.indexOf("중국 반도체 자급 확대");
        int exportOnly = titles.indexOf("중국 전기차 수출 증가");

        assertThat(semiconductorOnly).as("`반도체`만 가진 D-6 토픽").isNotNegative();
        assertThat(exportOnly).as("`수출`만 가진 D-10 토픽").isNotNegative();
        assertThat(semiconductorOnly)
                .as("`칩`이 `반도체`로 세어지면 D-6이 D-10보다 위다")
                .isLessThan(exportOnly);
    }

    /**
     * 점수가 같으면 최신순이다(§6 셋째 키 · FR-003).
     *
     * <p>{@code 반도채 수출}에서 한 단어만 커버하는 토픽이 여럿이고, 그들 사이는 날짜가 정한다.
     * 세 토픽의 상대 순서로 확인한다.
     *
     * <p><b>"결과 전체가 날짜 내림차순"으로 단언하면 안 된다.</b> 처음에 그렇게 썼다가 실패했다.
     * 정렬의 첫 키가 1순위 여부이고 둘째가 점수이므로, 점수가 다른 토픽 사이에서는 날짜가
     * 뒤집히는 것이 맞다. 제목에만 {@code 수출}이 있는 D-5 토픽이 맨 뒤로 가는 것도 그래서다.
     */
    @Test
    @DisplayName("점수가 같으면 최신순이다")
    void sameScoreFallsBackToNewestFirst() throws Exception {
        List<String> titles = titles(search("반도채 수출"));

        int day2 = titles.indexOf("AI 칩 수요 급증");
        int day6 = titles.indexOf("중국 반도체 자급 확대");
        int day10 = titles.indexOf("중국 전기차 수출 증가");

        assertThat(List.of(day2, day6, day10)).allSatisfy(i -> assertThat(i).isNotNegative());
        assertThat(day2).as("셋 다 한 단어만 커버하므로 날짜가 순서를 정한다").isLessThan(day6);
        assertThat(day6).isLessThan(day10);
    }

    /**
     * 제목 매칭은 여전히 2순위다(§3 ④). 대응을 쓰게 바뀐 것은 둘째 키이고 첫째 키는 그대로다.
     *
     * <p>{@code mock-jp-semi-1}은 목 데이터가 이 검사를 위해 만들어 둔 토픽이다. 제목
     * ({@code 일본 소재 수출 확대})에 {@code 수출}이 있지만 대표 키워드에 {@code 수출}이 없다.
     * 그래서 키워드로 잡힌 토픽들보다 뒤에 있어야 한다.
     */
    @Test
    @DisplayName("제목으로만 잡힌 토픽은 키워드로 잡힌 토픽보다 뒤다")
    void titleOnlyMatchesStaySecondClass() throws Exception {
        List<String> titles = titles(search("수출"));

        int titleOnly = titles.indexOf("일본 소재 수출 확대");
        int byKeyword = titles.indexOf("반도체 수출 회복세");

        assertThat(titleOnly).as("제목에만 있는 토픽도 결과에는 들어온다").isNotNegative();
        assertThat(byKeyword).isNotNegative();
        assertThat(byKeyword).as("키워드로 잡힌 것이 제목으로만 잡힌 것보다 위다")
                .isLessThan(titleOnly);
    }

    // 도우미

    private static List<String> titles(JsonNode result) {
        List<String> titles = new ArrayList<>();
        for (JsonNode item : result.get("items")) {
            titles.add(item.get("title").asText());
        }
        return titles;
    }

    private JsonNode search(String q) throws Exception {
        String body = mvc.perform(get("/api/search").param("q", q))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(body);
    }
}
