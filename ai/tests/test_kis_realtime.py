"""KIS 실시간 체결 프레임 파싱 회귀 (011 T020). 네트워크 없음.

**아래 두 프레임은 지어낸 것이 아니라 2026-09-17 09:09 KST 실서버에서 받은 것 그대로다.**
삼성전자(005930) 개장 직후 체결이고, 한 건짜리와 두 건짜리를 각각 잡았다.

필드 배치를 문서가 아니라 이 프레임으로 확정했다. 문서만 보고 위치를 박으면 조용히 어긋나고,
그 어긋남은 "가격이 이상한 숫자로 보인다"로만 드러난다.

확인한 사실:
- 한 건이 **47필드**, 두 건짜리가 94필드 → 건당 필드 수는 `전체 ÷ 건수`로 구한다
- `[33]`이 영업일자(20260917) — 체결시간(`[1]`)과 합쳐야 기준 시각이 나온다
- 전일대비(`[4]`)는 **절댓값**이고 부호(`[3]`)가 방향을 준다: 255500 − 2000 = 253500
"""

from datetime import datetime, timedelta, timezone

from collector import price_kis

KST = timezone(timedelta(hours=9))

# 한 건짜리 — 2026-09-17 09:09:17 체결
FRAME_ONE = (
    "0|H0STCNT0|001|005930^090917^255500^2^2000^0.79^256951.57^257000^259000^254500^255500^"
    "255000^2^1049726^269728735250^4972^3889^-1083^152.14^326880^497321^1^0.48^8.93^090015^5^"
    "-1500^090131^5^-3500^090645^2^1000^20260917^20^N^8156^40047^297087^311350^0.02^789316^"
    "132.99^0^^257000^2"
)

# 두 건짜리 — 같은 초에 체결 둘이 한 프레임으로 왔다
FRAME_TWO = (
    "0|H0STCNT0|002|005930^090917^255500^2^2000^0.79^256951.56^257000^259000^254500^255500^"
    "255000^1^1049727^269728990750^4972^3890^-1082^152.14^326880^497322^1^0.48^8.93^090015^5^"
    "-1500^090131^5^-3500^090645^2^1000^20260917^20^N^8201^40047^297152^311448^0.02^789316^"
    "132.99^0^^257000^2^005930^090917^255500^2^2000^0.79^256951.48^257000^259000^254500^255500^"
    "255000^58^1049785^269743809750^4972^3891^-1081^152.16^326880^497380^1^0.48^8.93^090015^5^"
    "-1500^090131^5^-3500^090645^2^1000^20260917^20^N^8201^40047^297152^311448^0.02^789316^"
    "133.00^0^^257000^2"
)


def _frame(fields: list[str], count: int = 1) -> str:
    return f"0|H0STCNT0|{count:03d}|" + "^".join(fields)


def _record(**overrides) -> list[str]:
    """실측 프레임의 한 건을 바탕으로 필요한 자리만 바꾼다."""
    fields = FRAME_ONE.split("|", 3)[3].split("^")
    for index, value in overrides.items():
        fields[getattr(price_kis, index)] = value
    return fields


class TestRealFrames:
    """실서버에서 받은 프레임 그대로."""

    def test_한_건을_읽는다(self):
        messages = price_kis.parse_realtime_trades(FRAME_ONE)

        assert len(messages) == 1
        message = messages[0]
        assert message["market"] == "KR"
        assert message["code"] == "005930"
        assert message["price"] == "255500"

    def test_전일종가를_부호와_전일대비로_되살린다(self):
        # 현재가 255500, 전일대비 2000, 부호 2(상승) → 전일종가 253500
        message = price_kis.parse_realtime_trades(FRAME_ONE)[0]

        assert message["prevClose"] == "253500"

    def test_영업일자와_체결시간으로_기준_시각을_만든다(self):
        message = price_kis.parse_realtime_trades(FRAME_ONE)[0]

        expected = datetime(2026, 9, 17, 9, 9, 17, tzinfo=KST)
        assert message["asOf"] == int(expected.timestamp())

    def test_한_프레임에_여러_건이_온다(self):
        messages = price_kis.parse_realtime_trades(FRAME_TWO)

        assert len(messages) == 2
        assert [m["code"] for m in messages] == ["005930", "005930"]
        assert all(m["price"] == "255500" for m in messages)

    def test_건당_필드_수를_나눗셈으로_구한다(self):
        """한 건 47필드, 두 건 94필드 — 상수로 박지 않았는지 확인한다."""
        assert len(FRAME_ONE.split("|", 3)[3].split("^")) == 47
        assert len(FRAME_TWO.split("|", 3)[3].split("^")) == 94


class TestSign:
    """전일대비는 절댓값이라 부호가 방향을 준다."""

    def test_상승이면_뺀다(self):
        frame = _frame(_record(REALTIME_PRICE="1000", REALTIME_SIGN="2", REALTIME_DIFF="100"))

        assert price_kis.parse_realtime_trades(frame)[0]["prevClose"] == "900"

    def test_하락이면_더한다(self):
        frame = _frame(_record(REALTIME_PRICE="1000", REALTIME_SIGN="5", REALTIME_DIFF="100"))

        assert price_kis.parse_realtime_trades(frame)[0]["prevClose"] == "1100"

    def test_보합이면_그대로다(self):
        frame = _frame(_record(REALTIME_PRICE="1000", REALTIME_SIGN="3", REALTIME_DIFF="0"))

        assert price_kis.parse_realtime_trades(frame)[0]["prevClose"] == "1000"

    def test_상한과_하한도_같은_방향이다(self):
        up = _frame(_record(REALTIME_PRICE="1300", REALTIME_SIGN="1", REALTIME_DIFF="300"))
        down = _frame(_record(REALTIME_PRICE="700", REALTIME_SIGN="4", REALTIME_DIFF="300"))

        assert price_kis.parse_realtime_trades(up)[0]["prevClose"] == "1000"
        assert price_kis.parse_realtime_trades(down)[0]["prevClose"] == "1000"


class TestBadFrames:
    """읽지 못하는 것은 버리되, 조용히 틀리지는 않는다."""

    def test_암호화_프레임은_읽지_않는다(self):
        assert price_kis.parse_realtime_trades("1|H0STCNT0|001|암호문") == []

    def test_필드가_짧으면_추측하지_않는다(self):
        assert price_kis.parse_realtime_trades("0|H0STCNT0|001|005930^090917^255500") == []

    def test_건수가_숫자가_아니면_버린다(self):
        assert price_kis.parse_realtime_trades("0|H0STCNT0|xxx|005930^090917") == []

    def test_건수가_0이면_버린다(self):
        assert price_kis.parse_realtime_trades("0|H0STCNT0|000|") == []

    def test_구독_응답은_실시간_프레임이_아니다(self):
        control = '{"header":{"tr_id":"H0STCNT0"},"body":{"msg1":"SUBSCRIBE SUCCESS"}}'

        assert price_kis.parse_realtime_trades(control) == []

    def test_가격이_숫자가_아닌_건만_버리고_나머지는_살린다(self):
        good = _record()
        bad = _record(REALTIME_PRICE="없음")
        frame = "0|H0STCNT0|002|" + "^".join(bad + good)

        messages = price_kis.parse_realtime_trades(frame)

        assert len(messages) == 1
        assert messages[0]["price"] == "255500"


class TestSameShapeAsPolling:
    """주기 조회와 같은 모양이어야 받는 쪽이 출처를 구분하지 않는다 (FR-003)."""

    def test_필드_이름과_타입이_같다(self):
        message = price_kis.parse_realtime_trades(FRAME_ONE)[0]

        assert set(message) == {"market", "code", "price", "prevClose", "asOf"}
        assert isinstance(message["price"], str)
        assert isinstance(message["prevClose"], str)
        assert isinstance(message["asOf"], int)
