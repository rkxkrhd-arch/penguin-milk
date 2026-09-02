import { WalletCard } from "@/features/wallet/WalletCard";

/**
 * 지갑 — API는 001 US1(T044)의 `GET /api/wallet`, 화면은 003 T057의 `WalletCard`.
 * ★ 001 소유 라우트 파일에 **마운트 한 줄만** 더한다(003 T057, 001 오너 리뷰).
 * 001 US3가 이 화면에 더 얹을 것이 생기면 이 자리에 나란히 두면 된다.
 */
export default function WalletPage() {
  return <WalletCard />;
}
