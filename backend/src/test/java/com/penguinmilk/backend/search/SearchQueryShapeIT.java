package com.penguinmilk.backend.search;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.penguinmilk.backend.common.text.Jamo;
import com.penguinmilk.backend.support.PostgresRedisContainers;
import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.jpa.repository.Query;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

/**
 * T036 — 006의 성능 게이트다(R-05).
 *
 * <p><b>예산(FR-012)의 0.3초를 여기서 단언하지 않는다.</b> 공유 러너에서 p95 0.3초를 재면 그
 * 테스트는 반드시 흔들리고, 흔들리는 테스트는 결국 꺼진다. 꺼지면 성능 회귀를 아무도 못 본다.
 * 그래서 느려지는 실제 원인을 직접 감시한다 — 쿼리 수가 늘어나는 것과, 조건이 인덱스를 못 타는
 * 형태로 바뀌는 것이다. p95 실측은 {@code quickstart.md} §3에서 사람이 한다.
 *
 * <p>시간 단언은 <b>1초로 느슨하게</b> 하나만 둔다. 쿼리 수와 실행 계획으로 못 잡는 것이 하나
 * 있다 — 쿼리 <b>한 개</b>가 병적으로 무거워지는 경우다(조건이 빠져 교차 조인이 되는 식). 그때
 * 쿼리 수는 그대로이고 인덱스도 타지만 응답은 무너진다. 1초는 목 사전 규모에서 정상값의 수십
 * 배라 러너가 느린 날에도 흔들리지 않으면서 그런 사고는 확실히 잡는다.
 *
 * <h4>측정한 쿼리 수 (2026-09-03, 목 사전 기준)</h4>
 * <pre>
 *   일반 검색(결과 있음)      7
 *   필터 적용                 7
 *   0건(급증 제안 포함)       5
 *   종목 별칭(바로가기 포함)  10   그중 3은 company 위임 몫, search 몫은 7
 *                            8   위임 몫이 1로 줄어드는 상태에서 잰 값
 * </pre>
 *
 * <h4>종목 별칭 경로는 위임 비용을 빼고 센다</h4>
 * 그 경로만 {@code CompanyDetailService}에 위임하고 거기서 환율·시세 계층을 거치는데,
 * <b>그 계층의 조회 수가 환율 캐시 상태에 따라 1에서 3까지 달라진다.</b> 환율이 Redis에 있으면
 * {@code fx_rate}를 읽지 않고, 없으면 최신 행을 한 번 읽어 캐시를 채운다. 그리고 신선도 판정
 * ({@code RedisFxGate.isStale})은 <b>캐시 히트에서도 도므로</b> 시장 달력 조회가 매 호출 나간다.
 *
 * <p>그 계층은 001 소유이고 006이 늘린 조회가 아니다. 그대로 절대값으로 묶으면 006 빌드가 그
 * 계층의 캐시 상태에 매인다 — 실제로 그렇게 됐다. 이 테스트를 <b>혼자 돌리면 8로 통과하고 전체
 * 스위트에서는 10으로 실패</b>했다.
 *
 * <p>그래서 {@link #theAliasPathAddsOnlyItsOwnQueries}는 <b>위임 비용을 직접 재서 뺀다.</b>
 * {@code CompanyShortcutLookup}을 같은 진입점으로 한 번 호출해 그 몫을 재고, 별칭 검색 전체에서
 * 그것을 빼면 남는 것이 {@code search}의 몫이다. 환율 상태가 어떻든 두 측정에 똑같이 들어가므로
 * <b>차이는 상태에 독립적</b>이고, 그러면서 숫자를 놓지 않는다. 실측으로 전체 10 − 위임 3 = 7이고
 * 일반 검색 7과 같다.
 *
 * <h4>정정 — 원인을 fx 테스트로 지목한 것은 틀렸다 (2026-09-03)</h4>
 * 처음에는 {@code FxGateCacheConsistencyIT}·{@code FxGateStaleIT}·{@code Nf01FxConsistencyIT}가
 * {@code @AfterEach}에서 {@code delete from fx_rate}와 Redis 키를 지우면서 <b>seed 상태를 되돌리지
 * 않는 것</b>을 원인으로 적었다. {@code market_calendar}까지 비어 있다고도 적었다.
 *
 * <p><b>둘 다 사실이 아니다.</b> 전체 스위트가 도는 동안 이 시점의 상태를 직접 재 보니
 * {@code fx_rate}는 1행, {@code market_calendar}는 730행으로 <b>seed 그대로였다.</b> 저 세
 * 클래스는 {@code @BeforeEach}에서 자기 픽스처를 만들고 {@code @AfterEach}에서 거두므로 seed를
 * 망가뜨리지 않는다.
 *
 * <p>그때 "달력이 비어 있다"고 본 것은 복원용으로 써 본 {@code insert ... select max(cal_date)
 * ... where not exists (select 1 from fx_rate)}가 실패한 것을 잘못 읽은 결과다. 집계 함수가 있는
 * 쿼리는 {@code where}가 아무 행도 맞히지 못해도 <b>{@code null} 한 행을 돌려주므로</b>, 그
 * 실패는 달력이 비었다는 뜻이 아니라 {@code fx_rate}에 행이 <b>이미 있었다</b>는 뜻이었다.
 *
 * <p>위임 차감이라는 방법 자체는 그대로 옳다 — 원인이 캐시 상태든 다른 무엇이든 위임 몫에
 * 똑같이 들어가기 때문이다. 다만 근거를 다른 스펙의 결함으로 적어 둔 것은 고쳐야 한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
class SearchQueryShapeIT extends PostgresRedisContainers {

    /** R-05가 정한 쿼리 수 상한. 환율이 개입하지 않는 경로에 적용한다(위 docblock). */
    private static final int QUERY_BUDGET = 8;

    private static final ObjectMapper JSON = new ObjectMapper();

    @Autowired
    private MockMvc mvc;

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    @Autowired
    private EntityManager entityManager;

    @Autowired
    private SearchRepository searchRepository;

    @Autowired
    private CompanyShortcutLookup companyShortcutLookup;

    /**
     * 세 경로가 각각 <b>자기가 재려던 경로인지</b> 먼저 확인한다.
     *
     * <p>0건 경로가 그렇지 않으면 조용히 무의미해진다. 목 사전이 바뀌어 {@code 블록체인}에
     * 결과가 생기면 이 항목은 <b>결과가 있는 검색</b>의 쿼리 수를 재면서 "0건 게이트"라는
     * 이름으로 계속 통과한다. 급증 제안 조회는 0건일 때만 나가므로 그 조회를 포함해 재려던
     * 의도도 함께 사라진다(코드리뷰 2026-09-03 지적).
     *
     * <p>결과가 있는 두 경로는 {@link #queryCountDoesNotGrowWithRows}가 건수를 직접 비교하므로
     * 거기서 먼저 깨진다. 그래서 여기서 겹쳐 확인하지 않는다.
     */
    @Test
    @DisplayName("환율이 끼지 않는 경로는 쿼리 예산 안에 있다")
    void everyPathStaysWithinTheQueryBudget() throws Exception {
        JsonNode empty = search("블록체인");
        assertThat(empty.get("total").asInt())
                .as("이 검색어가 0건이어야 아래 항목이 0건 경로를 잰다").isZero();
        assertThat(empty.get("suggestions"))
                .as("급증 제안이 실제로 붙어야 그 조회를 포함해 잰다").isNotEmpty();

        assertThat(queriesFor("반도체")).as("일반 검색").isLessThanOrEqualTo(QUERY_BUDGET);
        assertThat(queriesFor("반도체", "country", "kr", "period", "1m"))
                .as("필터 적용").isLessThanOrEqualTo(QUERY_BUDGET);
        assertThat(queriesFor("블록체인")).as("0건, 급증 제안 포함").isLessThanOrEqualTo(QUERY_BUDGET);
    }

    /**
     * 종목 별칭 경로에서 <b>{@code search}가 자기 몫으로 쓰는 조회</b>만 센다(위 docblock).
     *
     * <p>위임 비용을 짐작하지 않고 같은 진입점을 한 번 호출해 실제로 잰다. 그 값이 환율 상태에
     * 따라 2가 되든 4가 되든, 별칭 검색 전체에도 똑같이 들어 있으므로 차이는 변하지 않는다.
     *
     * <p>순서가 중요하다. 위임을 <b>먼저</b> 재면 그 호출이 환율 캐시를 채워 두므로, 뒤이어 재는
     * 별칭 검색은 채워진 상태에서 돈다. 반대로 하면 캐시를 채우는 일회성 비용이 별칭 검색 쪽에만
     * 섞여 차이가 부풀려진다.
     */
    @Test
    @DisplayName("종목 별칭 경로가 search 몫으로 쓰는 조회는 예산 안이다")
    void theAliasPathAddsOnlyItsOwnQueries() throws Exception {
        Long aliasCompanyId = searchRepository.findCompanyIdByAlias("엔비디아");
        assertThat(aliasCompanyId)
                .as("목 사전에 이 별칭이 있어야 이 테스트가 무언가를 검사한다")
                .isNotNull();

        long delegated = queriesForShortcut(aliasCompanyId);
        long aliasTotal = queriesFor("엔비디아");

        assertThat(aliasTotal - delegated)
                .as("별칭 검색 %d개에서 company 위임 %d개를 뺀 search 몫", aliasTotal, delegated)
                .isLessThanOrEqualTo(QUERY_BUDGET);
    }

    /**
     * 쿼리 <b>한 개</b>가 병적으로 무거워지는 경우를 잡는다(위 docblock).
     *
     * <p>첫 호출은 재지 않는다 — Hibernate의 쿼리 준비와 커넥션 풀 예열이 거기 들어 있어서,
     * 그 시간을 재면 코드가 아니라 예열을 재는 것이 된다.
     */
    @Test
    @DisplayName("검색 한 번이 1초를 넘지 않는다")
    void oneSearchStaysWellUnderASecond() throws Exception {
        search("반도체");

        long start = System.nanoTime();
        search("반도체", "country", "kr", "period", "1m");
        long elapsedMillis = (System.nanoTime() - start) / 1_000_000;

        assertThat(elapsedMillis)
                .as("정상값의 수십 배로 느슨하게 잡은 상한이다. 넘었다면 쿼리 하나가 병적으로 "
                        + "무거워졌다는 뜻이므로 실행 계획을 확인해야 한다")
                .isLessThan(1_000);
    }

    /**
     * <b>N+1이 새로 들어오는지 본다.</b> 예산 단언만으로는 부족하다. 결과가 한 건일 때 예산 안에
     * 들더라도 스무 건일 때 행마다 조회를 날리고 있으면 실제 서비스에서 무너진다.
     *
     * <p>결과 수가 달라도 쿼리 수는 같아야 한다. 토픽별 대표 키워드를 한 번에 긁어 오는 배치
     * 조회가 무너지면 이 단언이 먼저 깨진다.
     */
    @Test
    @DisplayName("쿼리 수가 결과 건수에 따라 늘지 않는다")
    void queryCountDoesNotGrowWithRows() throws Exception {
        long manyRows = totalFor("반도체");
        long fewRows = totalFor("반도체", "country", "cn", "industry", "semiconductor");
        assertThat(manyRows).as("비교가 성립하려면 두 경로의 결과 수가 달라야 한다")
                .isGreaterThan(fewRows);

        long many = queriesFor("반도체");
        long few = queriesFor("반도체", "country", "cn", "industry", "semiconductor");
        assertThat(many).as("결과 %d건과 %d건이 같은 수의 쿼리를 써야 한다", manyRows, fewRows)
                .isEqualTo(few);
    }

    /**
     * 키워드 사전 조회가 <b>trigram 인덱스를 쓸 수 있는 형태인지</b> 본다(R-05).
     *
     * <p>{@code keyword}는 007이 채운 실제 사전이 들어간 표다 — 2026-09-21 pm 실측 184,315행.
     * 조건을 인덱스가 못 타는 형태로 바꾸면(예: 컬럼을 함수로 감싸면) 그때부터 사전 전체를
     * 훑는다. 목 사전이 20행인 여기서는 그 회귀가 느려짐으로 드러나지 않으므로 계획의 형태로
     * 잡아야 한다.
     *
     * <p><b>{@code enable_seqscan}을 끄는 이유</b>: 20행짜리 표에서는 인덱스가 있어도 플래너가
     * 항상 순차 스캔을 고른다. 실제로 그것이 더 싸기 때문이며 잘못된 선택이 아니다. 그래서
     * 순차 스캔의 비용을 크게 올려 두고 <b>인덱스 경로가 존재하는지</b>만 본다. 이 설정을 켠 채로
     * 같은 계획을 뽑아 보면 {@code Seq Scan on keyword k}가 나온다. 즉 이 단언은 설정 덕분에
     * 의미를 가지며, 설정이 없으면 언제나 실패한다.
     *
     * <p>세 갈래를 모두 이름으로 확인한다. 부분 일치({@code ilike})와 원문 유사도가
     * {@code idx_keyword_term_trgm}을 쓰고, 자모 유사도가 {@code idx_keyword_jamo_trgm}을 쓴다.
     * "순차 스캔이 없다"만 보면 인덱스 하나가 빠져도 통과하므로 이름을 직접 단언한다.
     *
     * <p>SQL은 테스트에 복사하지 않고 {@link Query} 애너테이션에서 읽는다. 복사하면 두 벌이 되어
     * 구현이 바뀌어도 테스트는 옛 SQL을 계속 검사한다.
     */
    @Test
    @Transactional
    @DisplayName("키워드 사전 조회가 trigram 인덱스를 탄다")
    void keywordLookupCanUseTheTrigramIndex() {
        String word = "반도체";
        Map<String, String> literals = new LinkedHashMap<>();
        literals.put("candidateCap", "50");
        literals.put("threshold", String.valueOf(SearchService.SIMILARITY_THRESHOLD));
        literals.put("words", quote(word));
        literals.put("keys", quote(Jamo.decompose(word)));

        String plan = explainWithoutSeqScan(sqlOf("findMatchedKeywords"), literals);

        assertThat(plan).as("계획 전문:%n%s", plan)
                .doesNotContain("Seq Scan on keyword")
                .contains("idx_keyword_term_trgm")
                .contains("idx_keyword_jamo_trgm");
    }

    /**
     * 토픽 조회가 <b>연결 표를 인덱스로 좁히는지</b> 본다(R-05).
     *
     * <p>{@code topic_keyword}는 토픽 하나에 키워드가 최대 8개 달리는 표이므로(007 FR-008) 토픽
     * 수의 몇 배로 자란다. 키워드로 토픽을 좁히는 {@code EXISTS} 조건이 인덱스를 못 타면 검색
     * 한 번이 연결 표 전수 조회가 된다.
     *
     * <p><b>"순차 스캔이 없다"만 보면 안 된다.</b> {@code MATCH_WHERE}에서 그 조건이 실수로
     * 빠지면 계획에 {@code topic_keyword}가 아예 나오지 않고, 그때도 "순차 스캔이 없다"는 참이라
     * 테스트가 통과한다. 즉 조건이 사라진 회귀를 못 잡는다. 그래서 <b>접근이 존재하는지</b>와
     * <b>어떤 인덱스로 좁히는지</b>를 함께 본다(코드리뷰 2026-09-03 지적).
     *
     * <p>실측으로 쓰이는 것은 {@code idx_topic_keyword_kid}({@code keyword_id}, {@code topic_id})다.
     * 기본키({@code topic_id}, {@code keyword_id})도 같은 조건을 만족시킬 수 있어서 둘 중 하나를
     * 허용한다 — 플래너가 어느 쪽을 고르든 전수 조회가 아니라는 것이 이 테스트가 지키려는 것이다.
     *
     * <p>대상은 {@link SearchRepository#countTopics}다. 목록과 건수가 {@code MATCH_WHERE} 하나를
     * 공유하므로 조건의 모양은 같고, 건수 쪽은 정렬과 페이지 파라미터가 없어 계획이 조건만 담는다.
     */
    @Test
    @Transactional
    @DisplayName("토픽 조회가 topic_keyword를 인덱스로 좁힌다")
    void topicLookupNarrowsTopicKeywordByIndex() {
        Map<String, String> literals = new LinkedHashMap<>();
        literals.put("words", quote("반도체"));
        literals.put("keywordIds", quote("1,2"));
        literals.put("industries", quote(""));
        literals.put("aliasCompanyId", "null");
        literals.put("country", "null");
        literals.put("industryFilter", "null");
        literals.put("fromDate", "null");
        literals.put("untilDate", "null");
        literals.put("onDate", "null");
        literals.put("scopeCompanyId", "null");

        String plan = explainWithoutSeqScan(sqlOf("countTopics"), literals);

        assertThat(plan).as("계획 전문:%n%s", plan)
                .contains("topic_keyword")
                .doesNotContain("Seq Scan on topic_keyword");
        assertThat(plan)
                .as("연결 표를 인덱스로 좁혀야 한다. 계획 전문:%n%s", plan)
                .containsAnyOf("idx_topic_keyword_kid", "topic_keyword_pkey");
    }

    /**
     * 제목 2순위 매칭이 <b>trigram 인덱스를 쓸 수 있는 형태인지</b> 본다(R-05).
     *
     * <p>이 자리에는 원래 "{@code topic}이 50,000행을 넘지 않는다"는 단언이 있었다. R-06이
     * 제목 인덱스를 1차에 넣지 않으면서 "토픽이 수천 행이라 제목 순차 스캔이 예산의 1퍼센트에도
     * 못 미친다"를 근거로 삼았고, 그 가정이 깨지면 알려 주라고 둔 장치였다.
     *
     * <p><b>그 장치는 한 번도 울리지 않았다.</b> 세고 있던 것이 Testcontainers의 목 DB(30여 행)
     * 였기 때문이다. 2026-09-21 pm 운영 DB는 이미 70,334행이었고 {@code findTopics}가 1,029ms
     * 였다({@code S15P21E103-291}). 운영 규모를 테스트가 알 방법이 없으므로 규모를 세는 단언은
     * 되살리지 않는다 — 대신 인덱스를 넣고, <b>그 인덱스가 계획에 실제로 쓰이는지</b>를 본다.
     *
     * <p>잡으려는 회귀는 이것이다. {@link SearchRepository#TITLE_IDS}를 예전처럼
     * {@code exists (… where t.title ilike …)}로 되돌리면 제목이 바깥 행에서 오는 값이 되어,
     * {@code idx_topic_title_trgm}이 있어도 계획에서 사라지고 행마다 본문을 읽는다. 목 데이터
     * 규모에서는 그것이 느려짐으로 드러나지 않으므로 인덱스 <b>이름</b>으로 잡는다.
     *
     * <p>{@code keywordIds}를 비우는 이유는 제목 갈래만 남겨 그 갈래가 인덱스를 타는지 또렷하게
     * 보기 위해서다. {@code enable_seqscan}을 끄는 이유는
     * {@link #keywordLookupCanUseTheTrigramIndex}와 같다.
     */
    @Test
    @Transactional
    @DisplayName("토픽 제목 매칭이 trigram 인덱스를 탄다")
    void topicTitleLookupCanUseTheTrigramIndex() {
        Map<String, String> literals = new LinkedHashMap<>();
        literals.put("words", quote("반도체"));
        literals.put("keywordIds", quote(""));
        literals.put("industries", quote(""));
        literals.put("aliasCompanyId", "null");
        literals.put("country", "null");
        literals.put("industryFilter", "null");
        literals.put("fromDate", "null");
        literals.put("untilDate", "null");
        literals.put("onDate", "null");
        literals.put("scopeCompanyId", "null");

        String plan = explainWithoutSeqScan(sqlOf("countTopics"), literals);

        assertThat(plan).as("계획 전문:%n%s", plan)
                .contains("idx_topic_title_trgm")
                .doesNotContain("Seq Scan on topic t4");
    }

    /**
     * 2글자 단어가 <b>바이그램 표를 타는지</b> 본다(R-05 · {@code S15P21E103-292}).
     *
     * <p>트라이그램은 3글자가 최소 단위라 {@code '%금리%'}에서는 조각을 못 만든다. 그래서 운영에서
     * {@code 금리}는 {@code idx_keyword_term_trgm}을 타고도 18만 행을 후보로 올려 886ms였고,
     * 3글자 이상 검색어는 6ms였다. {@code keyword_bigram}이 그 질문의 답을 미리 계산해 둔 표고,
     * 2글자 단어는 그 표에서 완전 일치로 찾아야 한다.
     *
     * <p>잡으려는 회귀는 {@code w_short} 갈래가 사라져 2글자가 다시 {@code ilike}로 흘러가는 것이다.
     * 목 사전 20행에서는 느려짐으로 드러나지 않으므로 인덱스 <b>이름</b>으로 잡는다. 유사 매칭
     * ({@code idx_keyword_jamo_trgm})은 길이와 무관하게 남아 있어야 하므로 함께 본다.
     */
    @Test
    @Transactional
    @DisplayName("2글자 키워드 조회가 바이그램 표를 탄다")
    void shortKeywordLookupUsesTheBigramTable() {
        String word = "금리";
        Map<String, String> literals = new LinkedHashMap<>();
        literals.put("candidateCap", "50");
        literals.put("threshold", String.valueOf(SearchService.SIMILARITY_THRESHOLD));
        literals.put("words", quote(word));
        literals.put("keys", quote(Jamo.decompose(word)));

        String plan = explainWithoutSeqScan(sqlOf("findMatchedKeywords"), literals);

        assertThat(plan).as("계획 전문:%n%s", plan)
                .contains("keyword_bigram_pkey")
                .contains("idx_keyword_jamo_trgm")
                .doesNotContain("Seq Scan on keyword k");
    }

    // 도우미

    /** {@code @Query}에 적힌 SQL을 그대로 읽는다. 이름이 겹치는 메서드는 없다. */
    private static String sqlOf(String method) {
        for (var declared : SearchRepository.class.getDeclaredMethods()) {
            if (declared.getName().equals(method) && declared.isAnnotationPresent(Query.class)) {
                return declared.getAnnotation(Query.class).value();
            }
        }
        throw new IllegalArgumentException("그런 이름의 @Query 메서드가 없다: " + method);
    }

    /**
     * 이름 붙은 파라미터를 리터럴로 바꿔 순차 스캔을 끈 상태의 실행 계획을 뽑는다.
     *
     * <p>이름이 긴 것부터 바꾼다. 한쪽 이름이 다른 이름의 접두사인 경우 짧은 것을 먼저 바꾸면
     * 긴 이름이 깨진다. 호출자가 넣은 순서에 의존하지 않도록 여기서 정렬한다.
     */
    private String explainWithoutSeqScan(String sql, Map<String, String> literalsByName) {
        String filled = sql;
        for (String name : literalsByName.keySet().stream()
                .sorted((a, b) -> b.length() - a.length()).toList()) {
            filled = filled.replace(":" + name, literalsByName.get(name));
        }

        entityManager.createNativeQuery("set local enable_seqscan = off").executeUpdate();
        List<?> rows = entityManager.createNativeQuery("explain " + filled).getResultList();
        return rows.stream().map(String::valueOf)
                .reduce((a, b) -> a + System.lineSeparator() + b).orElse("");
    }

    /** SQL 문자열 리터럴로 감싼다. 테스트가 넣는 값에 홑따옴표는 없지만 형태를 지켜 둔다. */
    private static String quote(String value) {
        return "'" + value.replace("'", "''") + "'";
    }

    private long totalFor(String q, String... params) throws Exception {
        return search(q, params).get("total").asLong();
    }

    /** {@code search}가 종목 바로가기를 얻을 때 쓰는 것과 <b>같은 진입점</b>으로 잰다. */
    private long queriesForShortcut(long companyId) {
        Statistics stats = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        stats.clear();
        companyShortcutLookup.orNull(companyId);
        return stats.getPrepareStatementCount();
    }

    private long queriesFor(String q, String... params) throws Exception {
        Statistics stats = entityManagerFactory.unwrap(SessionFactory.class).getStatistics();
        stats.clear();
        search(q, params);
        return stats.getPrepareStatementCount();
    }

    /** @param params 이름과 값을 번갈아 넣는다 */
    private JsonNode search(String q, String... params) throws Exception {
        var request = get("/api/search").param("q", q);
        for (int i = 0; i < params.length; i += 2) {
            request = request.param(params[i], params[i + 1]);
        }
        String body = mvc.perform(request).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8);
        return JSON.readTree(body);
    }
}
