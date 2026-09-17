"""실시간 구독 대상 고르기 (011 T022 · FR-004). 네트워크 없음.

**앱키 하나가 웹소켓 세션 하나만 열고 그 세션에 41종목이 상한이다**(2026-09-15 실측).
세션을 나눠 늘릴 수 없으므로, 종목이 상한을 넘으면 일부는 주기 조회로 남을 수밖에 없다.

여기서 지키는 것은 **어느 종목이 어느 경로인지 결정이 재현 가능한 것**이다. 같은 입력에 매번 다른
종목이 빠지면 "어제는 되던 종목이 오늘 안 움직인다"가 되고 원인을 찾을 수 없다.
"""

from collector import price_kis


def _kr(n: int) -> list[tuple[str, str]]:
    return [("KR", f"{i:06d}") for i in range(1, n + 1)]


class TestLimit:
    def test_상한_이하면_전부_실시간이다(self):
        realtime, polling = price_kis.select_realtime_codes(_kr(24), {}, limit=41)

        assert len(realtime) == 24
        assert polling == []

    def test_상한을_넘으면_넘치는_만큼만_주기_조회로_남는다(self):
        realtime, polling = price_kis.select_realtime_codes(_kr(48), {}, limit=41)

        assert len(realtime) == 41
        assert len(polling) == 7
        assert all(market == "KR" for market, _ in polling)

    def test_실시간과_주기_조회가_겹치지_않는다(self):
        """겹치면 같은 종목이 두 경로로 들어와 발행이 배로 는다."""
        realtime, polling = price_kis.select_realtime_codes(_kr(48), {}, limit=41)

        assert set(realtime).isdisjoint({code for _, code in polling})

    def test_아무_종목도_빠지지_않는다(self):
        realtime, polling = price_kis.select_realtime_codes(_kr(48), {}, limit=41)

        assert len(realtime) + len(polling) == 48


class TestPriority:
    def test_거래량이_많은_종목이_실시간에_남는다(self):
        companies = _kr(3)
        volumes = {"000001": 10, "000002": 300, "000003": 200}

        realtime, polling = price_kis.select_realtime_codes(companies, volumes, limit=2)

        assert realtime == ["000002", "000003"]
        assert polling == [("KR", "000001")]

    def test_거래량을_모르면_뒤로_간다(self):
        companies = _kr(3)
        volumes = {"000003": 1}

        realtime, _ = price_kis.select_realtime_codes(companies, volumes, limit=1)

        assert realtime == ["000003"]

    def test_거래량이_같으면_코드_순으로_정해진다(self):
        """같은 입력에 같은 답이 나와야 한다 — 어제 되던 종목이 오늘 빠지면 안 된다."""
        companies = _kr(3)
        volumes = {"000001": 5, "000002": 5, "000003": 5}

        first, _ = price_kis.select_realtime_codes(companies, volumes, limit=2)
        second, _ = price_kis.select_realtime_codes(list(reversed(companies)), volumes, limit=2)

        assert first == second == ["000001", "000002"]


class TestOverseas:
    """해외는 실시간에 올리지 않는다 — 프레임 배치를 실측하지 못했다(research R1)."""

    def test_해외는_상한과_무관하게_주기_조회로_남는다(self):
        companies = _kr(2) + [("US", "NVDA"), ("US", "AMD")]

        realtime, polling = price_kis.select_realtime_codes(companies, {}, limit=41)

        assert realtime == ["000001", "000002"]
        assert ("US", "NVDA") in polling
        assert ("US", "AMD") in polling

    def test_해외는_상한을_먹지_않는다(self):
        """국내 41종목이 있으면 해외가 몇이든 국내가 전부 실시간이어야 한다."""
        companies = _kr(41) + [("US", "NVDA")]

        realtime, polling = price_kis.select_realtime_codes(companies, {}, limit=41)

        assert len(realtime) == 41
        assert polling == [("US", "NVDA")]
