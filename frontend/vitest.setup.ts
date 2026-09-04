import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

/**
 * `waitFor`·`findBy*`가 포기하는 시각을 **테스트 예산에 맞춘다**.
 *
 * <p>Testing Library의 기본값은 <b>1초</b>이고 vitest의 `testTimeout`은 <b>5초</b>라, 두 값이
 * 어긋나 있었다. 테스트에는 아직 4초가 남았는데 `waitFor`가 먼저 손을 놓는다.
 *
 * <p><b>실제로 그것 때문에 CI와 로컬이 간헐적으로 붉어졌다.</b> 머신에 부하가 걸린 실행에서
 * 무관한 테스트 넷이 한꺼번에 실패하고 같은 코드로 다시 돌리면 통과했다. 제한을 120ms로
 * 조여서 세어 보니 <b>이 천장 하나에 매달린 테스트가 15개</b>였다 — 종목 상세 조립, 랭킹·
 * 포트폴리오, 검색 더 보기, 닉네임 화면 일곱 개가 전부 여기 걸린다. 이들은 목 응답을 여러 번
 * 이어서 기다리는 화면이라 한가한 머신에서 수십 ms면 끝나지만, 코어가 붐비면 1초를 넘긴다.
 *
 * <p><b>제한을 올려도 통과하는 실행은 느려지지 않는다.</b> `waitFor`는 조건이 참이 되는 즉시
 * 돌아오므로 이 값은 <b>기다리는 시간이 아니라 인내의 상한</b>이다. 대신 진짜로 깨진 테스트는
 * 실패를 알리기까지 그만큼 걸린다. 그 대가로 <b>거짓 실패가 사라진다</b> — 간헐적으로 붉어지는
 * 스위트는 아무도 믿지 않게 되고, 그러면 진짜 실패도 함께 무시된다.
 *
 * <p>`testTimeout`은 이 값보다 넉넉해야 한다(`vitest.config.mts`). 둘이 같거나 뒤집히면
 * `waitFor`가 <b>무엇을 기다리다 실패했는지</b> 말하기 전에 테스트가 먼저 죽어서, 화면에는
 * 원인을 알 수 없는 시간 초과만 남는다.
 */
configure({ asyncUtilTimeout: 5_000 });

afterEach(cleanup);
