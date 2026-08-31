package com.penguinmilk.backend.company;

import java.util.Locale;
import java.util.Set;

/**
 * 국가 표시 정보 — 001 계약 {@code Country}({@code code}·{@code name}·{@code viewOnly}).
 *
 * <p>001에 이 매핑이 없어 002가 만들었다. <b>005 지구본·토픽 레포트, 006 검색 결과도 같은 배지를
 * 쓴다</b> — 그래서 {@code public}이다. 남이 자기 것을 또 만들면 springdoc이 {@code Country_1}을
 * 생성해 계약 스키마가 갈린다.
 *
 * <p>⚠️ <b>여기는 002 패키지다.</b> 고치려면 002 폴더 MR을 거친다 — 002 화면의 국가 배지가 같이
 * 바뀌기 때문이다. 001이 정한 백엔드 구조는 "도메인 패키지 1단 + {@code common}"이고
 * {@code common}은 횡단 관심사(에러·로그·Jamo)용이라 도메인 값인 이 타입의 자리가 아니다.
 * 도메인 패키지에 {@code topic}이 아직 없다(005·007 소유, 미착수) — <b>005가 착수해
 * {@code topic} 패키지를 만들 때 여기로 옮길지 팀이 정한다.</b>
 *
 * <p>열람 전용({@code viewOnly})은 {@code cn}·{@code jp}·{@code de} <b>3개</b>다 — 005 FR-005.
 * 거래 가능 시장은 {@code kr}·{@code us}뿐이고 나머지는 뉴스만 본다({@code plan.md §14}).
 *
 * <p>⚠️ <b>지원 국가는 5개</b>({@code kr}·{@code us}·{@code cn}·{@code jp}·{@code de})이고
 * {@code plan.md §14} 경고 2에 종속이다 — 일본을 인도·영국으로 바꾸는 검토가 있다. 바뀌면 이 파일과
 * {@code schema.sql}의 {@code country_code} CHECK를 함께 고친다.
 */
public final class Countries {

    /** 거래는 못 하고 뉴스만 보는 국가 3개 — 005 FR-005. */
    private static final Set<String> VIEW_ONLY = Set.of("cn", "jp", "de");

    private Countries() {
    }

    /** 001 계약 {@code Country} 스키마. 005·006도 이 타입을 쓴다. */
    public record Country(String code, String name, boolean viewOnly) {
    }

    /**
     * @param code {@code schema.sql}의 {@code country_code} — 소문자 2자
     * @return 알 수 없는 코드면 이름 자리에 코드를 그대로 넣는다. 화면이 비지 않도록 —
     *     국가가 늘었는데 여기를 안 고친 경우가 500보다 낫다
     */
    public static Country of(String code) {
        if (code == null) {
            return null;
        }
        String c = code.trim().toLowerCase(Locale.ROOT);
        return new Country(c, name(c), VIEW_ONLY.contains(c));
    }

    private static String name(String code) {
        return switch (code) {
            case "kr" -> "대한민국";
            case "us" -> "미국";
            case "cn" -> "중국";
            case "jp" -> "일본";
            case "de" -> "독일";
            default -> code;
        };
    }
}
