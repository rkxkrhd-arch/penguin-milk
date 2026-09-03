import { RequireAuth } from "@/components/shell/RequireAuth";
import { WalletCard } from "@/features/wallet/WalletCard";

/**
 * 지갑 — API는 001 US1(T044)의 `GET /api/wallet`, 화면은 003 T057의 `WalletCard`.
 * 001 US3가 이 화면에 더 얹을 것이 생기면 이 자리에 나란히 두면 된다.
 *
 * <p><b>가드가 없었다.</b> 비로그인으로 URL을 직접 열면 `useWallet`이 401을 받고
 * `client.ts`가 `auth:required`를 쏘는데 그것을 듣는 곳이 없어서(001 T066 미구현) 아무 일도
 * 일어나지 않았다 — 빈 카드만 남았다. `RequireAuth`가 그 자리를 메운다(FR-007, T067).
 */
export default function WalletPage() {
  return (
    <RequireAuth>
      <WalletCard />
    </RequireAuth>
  );
}
