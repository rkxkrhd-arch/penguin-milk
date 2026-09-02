package com.penguinmilk.backend.company;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * 업종 코드 ↔ 한국어 이름 — 006 FR-002 ③(검색어가 업종명이면 그 업종 토픽 전부를 결과에 합친다).
 *
 * <p>DB의 {@code industry}는 영어 코드 6개인데({@code schema.sql}의 CHECK 제약) 사용자가 치는 것은
 * 한국어다. 그 사이를 잇는 표가 코드 어디에도 없어 006이 만든다.
 *
 * <p>⚠️ <b>여기는 002 패키지다.</b> {@code search}가 아니라 여기 둔 이유는 {@link Countries}와 같다 —
 * 업종은 종목의 속성이고 002 스크리너·005 지구본·006 검색이 함께 쓴다. {@code search} 안에 숨기면
 * 다음 사람이 자기 것을 또 만들고, 그러면 계약 스키마가 갈린다. {@code Countries} javadoc이 경고하는
 * 그 상황이다.
 *
 * <p>{@code Countries}가 남긴 미결도 그대로 물려받는다 — 도메인 패키지에 {@code topic}이 생기면
 * (005·007 소유) 둘을 함께 옮길지 팀이 정한다.
 *
 * <p><b>값의 진실은 {@code schema.sql}의 {@code industry} CHECK다.</b> 거기가 바뀌면 여기도 바뀐다 —
 * {@code IndustriesTest}가 둘이 어긋나면 실패한다.
 */
public final class Industries {

    /**
     * 코드 → 한국어 이름. 삽입 순서를 유지하는 맵이라 {@code schema.sql}의 CHECK와 같은 순서로 읽힌다.
     * 이름은 사용자가 검색창에 실제로 칠 법한 말이다 — 정식 산업 분류명이 아니다.
     */
    private static final Map<String, String> BY_CODE = new LinkedHashMap<>();

    static {
        BY_CODE.put("semiconductor", "반도체");
        BY_CODE.put("auto", "자동차");
        BY_CODE.put("oil", "석유");
        BY_CODE.put("finance", "금융");
        BY_CODE.put("telecom", "통신");
        BY_CODE.put("renewable", "신재생");
    }

    private Industries() {
    }

    /**
     * 한국어 업종명을 코드로. <b>완전 일치만</b> 본다.
     *
     * <p>부분 일치를 허용하면 {@code 반도} 하나로 그 업종 토픽 수백 건이 딸려 와 키워드 매칭의 의미가
     * 사라진다(006 {@code contracts/search-matching.md} §3). 오타 보정도 하지 않는다 — 업종은 여섯 개뿐이라
     * 사용자가 틀릴 여지가 작고, 틀렸다면 키워드 쪽 유사 매칭이 받아 준다.
     *
     * @return 업종명이 아니면 {@code null}
     */
    public static String codeOf(String koreanName) {
        if (koreanName == null) {
            return null;
        }
        String name = koreanName.trim();
        for (Map.Entry<String, String> entry : BY_CODE.entrySet()) {
            if (entry.getValue().equals(name)) {
                return entry.getKey();
            }
        }
        return null;
    }

    /**
     * 코드를 한국어 이름으로.
     *
     * @return 모르는 코드면 코드를 그대로 돌려준다 — 업종이 늘었는데 여기를 안 고친 경우가 500보다 낫다
     *     ({@link Countries#of}와 같은 판단)
     */
    public static String nameOf(String code) {
        if (code == null) {
            return null;
        }
        return BY_CODE.getOrDefault(code.trim().toLowerCase(Locale.ROOT), code);
    }

    /** {@code schema.sql}의 CHECK와 대조하기 위한 것 — 테스트가 쓴다. */
    public static java.util.Set<String> codes() {
        return java.util.Set.copyOf(BY_CODE.keySet());
    }
}
