package com.penguinmilk.backend.replay;

import static org.assertj.core.api.Assertions.assertThat;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.data.jpa.repository.Query;

/**
 * 009 S48 — <b>커서 필수</b>. 세션 자료 조회의 모든 메서드가 {@link AsOfCursor}를 첫 인자로 받고, 쿼리
 * 본문이 커서에서 직접 값을 묶는다(FR-036).
 *
 * <p>리플렉션으로 본다 — 리뷰가 아니라 빌드가 막아야 한다. 새 조회를 더할 때 커서를 빼먹으면 여기서
 * 깨진다. 날짜를 거르는 조회는 {@code <= :#{#cursor.weekEndOn()}}이 본문에 있어야 한다: 호출자가 따로
 * 넘긴 날짜가 커서를 넘어도 결과가 커서에서 잘린다는 뜻이다.
 */
class ReplayQueryRepositoryTest {

    /** 커서의 게이트 표현 — 쿼리가 이 문자열을 그대로 담아야 한다. */
    static final String GATE = "<= :#{#cursor.weekEndOn()}";

    /**
     * 날짜 게이트가 필요 없는 조회 — 회차의 기록(주문·열람)은 세션 자체를 키로 집는다. 그래도 커서에서
     * 값을 묶는다({@code #cursor.runId()}·{@code #cursor.sessionId()}).
     */
    static final List<String> RECORD_QUERIES = List.of("findRunOrders", "findRunViews");

    private static List<Method> queryMethods() {
        List<Method> methods = new ArrayList<>();
        for (Method m : ReplayQueryRepository.class.getDeclaredMethods()) {
            if (!m.isSynthetic() && m.isAnnotationPresent(Query.class)) {
                methods.add(m);
            }
        }
        methods.sort((a, b) -> a.getName().compareTo(b.getName()));
        return methods;
    }

    @Test
    @DisplayName("★ 모든 조회 메서드의 첫 인자가 AsOfCursor다")
    void everyQueryTakesTheCursorFirst() {
        List<Method> methods = queryMethods();
        assertThat(methods).as("검사할 조회가 있어야 검사다").isNotEmpty();

        for (Method m : methods) {
            assertThat(m.getParameterCount()).as("%s — 인자가 없다", m.getName()).isGreaterThan(0);
            assertThat(m.getParameterTypes()[0])
                    .as("%s — 첫 인자가 커서여야 한다(FR-036)", m.getName())
                    .isEqualTo(AsOfCursor.class);
        }
    }

    @Test
    @DisplayName("★ 모든 쿼리 본문이 커서에서 값을 묶는다 — 날짜 조회는 `<= :#{#cursor.weekEndOn()}`")
    void everyQueryBindsFromTheCursor() {
        for (Method m : queryMethods()) {
            String sql = m.getAnnotation(Query.class).value();
            assertThat(sql).as("%s — 커서에서 값을 묶지 않는다", m.getName()).contains("#cursor.");
            if (!RECORD_QUERIES.contains(m.getName())) {
                assertThat(sql).as("%s — 커서 종료일 게이트가 없다(FR-035)", m.getName()).contains(GATE);
            }
        }
    }

    @Test
    @DisplayName("커서 없는 파생 조회(findBy…)가 없다 — 이름 규칙 조회는 게이트를 우회한다")
    void noDerivedQueries() {
        List<String> derived = Arrays.stream(ReplayQueryRepository.class.getDeclaredMethods())
                .filter(m -> !m.isSynthetic() && !m.isAnnotationPresent(Query.class))
                .map(Method::getName)
                .toList();
        assertThat(derived).isEmpty();
    }

    @Test
    @DisplayName("커서는 만들 때부터 값이 있다 — 종료일 없는 커서는 존재할 수 없다(fail-closed)")
    void cursorIsNonNullByConstruction() {
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> new AsOfCursor(1L, "r", 1L, 1, 4, null))
                .isInstanceOf(NullPointerException.class);
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> new AsOfCursor(1L, "r", 1L, 5, 4, java.time.LocalDate.EPOCH))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
