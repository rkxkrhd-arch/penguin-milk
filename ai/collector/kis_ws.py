"""KIS 실시간 시세 웹소켓 — 표준 라이브러리만 (011 T020).

`price_kis`가 쓰는 최소 클라이언트다. 하는 일은 넷뿐이다: 접속키 발급, 핸드셰이크,
프레임 보내기·받기.

**왜 라이브러리를 더하지 않았나.** `price_kis`가 지금도 `urllib`만으로 돌고(`requests`조차 없다),
`ai/requirements.txt`는 collector·ai-batch·quality·backfill **네 이미지가 공유한다.** 시세 수집기
하나 때문에 네 이미지에 의존을 더하는 것보다, 60줄짜리 클라이언트를 이 파일에 두는 편이 싸다.
이 구현은 2026-09-15·09-17에 실서버로 확인했다.

**평문이다.** KIS 실시간은 `ws://`(21000)라 TLS가 없어 소켓을 그대로 쓴다. 마스킹은 규격이
클라이언트 → 서버 방향에만 요구하므로 보낼 때만 한다.
"""

import base64
import json
import os
import socket
import urllib.request

HOST = os.environ.get("KIS_WS_HOST", "ops.koreainvestment.com")
PORT = int(os.environ.get("KIS_WS_PORT", "21000"))
APPROVAL_URL = os.environ.get(
    "KIS_APPROVAL_URL", "https://openapi.koreainvestment.com:9443/oauth2/Approval"
)

#: 국내주식 실시간체결가. 해외(`HDFSCNT0`)는 프레임 배치가 달라 별도 검증이 필요하다.
TR_ID_DOMESTIC_TRADE = "H0STCNT0"

OPCODE_TEXT = 0x1
OPCODE_CLOSE = 0x8
OPCODE_PING = 0x9


def issue_approval_key(app_key: str, app_secret: str, timeout: int = 15) -> str:
    """웹소켓 접속키를 받는다.

    **조회 토큰(`/oauth2/tokenP`)과 다른 엔드포인트다.** 수명도 한도도 별개라 주기 조회 쪽 토큰을
    무효화하지 않는다 — 2026-09-15 실측에서 수집기가 영향받지 않는 것을 확인했다.
    """
    body = json.dumps(
        {"grant_type": "client_credentials", "appkey": app_key, "secretkey": app_secret}
    ).encode()
    request = urllib.request.Request(
        APPROVAL_URL, data=body, headers={"Content-Type": "application/json"}, method="POST"
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read())["approval_key"]


def connect(tr_id: str = TR_ID_DOMESTIC_TRADE, timeout: int = 30) -> socket.socket:
    """핸드셰이크까지 끝낸 소켓을 준다.

    ⚠️ **앱키 하나가 세션 하나만 연다.** 두 번째 연결은 `OPSP8996 / ALREADY IN USE appkey`로
    거부된다(2026-09-15 실측). 그래서 국내와 해외를 한 연결에 함께 싣고, 개발 중에는 pm의
    수집기를 내리거나 목 생성기를 쓴다.
    """
    sock = socket.create_connection((HOST, PORT), timeout=timeout)
    key = base64.b64encode(os.urandom(16)).decode()
    request = (
        f"GET /tryitout/{tr_id} HTTP/1.1\r\n"
        f"Host: {HOST}:{PORT}\r\n"
        "Upgrade: websocket\r\n"
        "Connection: Upgrade\r\n"
        f"Sec-WebSocket-Key: {key}\r\n"
        "Sec-WebSocket-Version: 13\r\n\r\n"
    )
    sock.sendall(request.encode())
    head = b""
    while b"\r\n\r\n" not in head:
        chunk = sock.recv(4096)
        if not chunk:
            raise ConnectionError("핸드셰이크 도중 끊겼다")
        head += chunk
    status = head.split(b"\r\n", 1)[0].decode(errors="replace")
    if "101" not in status:
        # 101이 아니면 통로가 열리지 않은 것이다. 200을 받고 계속 읽으면 영원히 대기한다.
        raise ConnectionError(f"업그레이드 실패: {status}")
    return sock


def send_text(sock: socket.socket, text: str) -> None:
    """텍스트 프레임 하나. **클라이언트가 보내는 프레임은 마스킹이 규격이다.**"""
    data = text.encode()
    mask = os.urandom(4)
    header = bytearray([0x80 | OPCODE_TEXT])
    length = len(data)
    if length < 126:
        header.append(0x80 | length)
    elif length < 65536:
        header.append(0x80 | 126)
        header += length.to_bytes(2, "big")
    else:
        header.append(0x80 | 127)
        header += length.to_bytes(8, "big")
    header += mask
    header += bytes(b ^ mask[i % 4] for i, b in enumerate(data))
    sock.sendall(bytes(header))


def send_pong(sock: socket.socket, payload: bytes = b"") -> None:
    """생존 확인에 답한다.

    **답하지 않으면 서버가 끊는다.** 규격상 pong은 받은 ping의 페이로드를 그대로 돌려준다.
    이 프레임도 클라이언트가 보내는 것이라 마스킹한다.
    """
    mask = os.urandom(4)
    header = bytearray([0x80 | 0xA, 0x80 | len(payload)])
    header += mask
    header += bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
    sock.sendall(bytes(header))


def _read_exactly(sock: socket.socket, count: int) -> bytes:
    buffer = b""
    while len(buffer) < count:
        chunk = sock.recv(count - len(buffer))
        if not chunk:
            raise ConnectionError("상대가 닫았다")
        buffer += chunk
    return buffer


def recv_frame(sock: socket.socket) -> tuple[int, str]:
    """`(opcode, payload)`.

    서버 → 클라이언트 프레임은 마스킹되지 않는 것이 규격이지만 둘 다 받는다.
    """
    first, second = _read_exactly(sock, 2)
    length = second & 0x7F
    if length == 126:
        length = int.from_bytes(_read_exactly(sock, 2), "big")
    elif length == 127:
        length = int.from_bytes(_read_exactly(sock, 8), "big")
    mask = _read_exactly(sock, 4) if (second & 0x80) else None
    payload = _read_exactly(sock, length)
    if mask:
        payload = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
    return first & 0x0F, payload.decode(errors="replace")


def subscribe(
    sock: socket.socket, approval_key: str, tr_id: str, tr_key: str, on: bool = True
) -> None:
    """종목 하나를 등록하거나 해제한다.

    ⚠️ **한 세션에 41종목이 상한이다.** 42번째는 `OPSP0008 / MAX SUBSCRIBE OVER`로 거부된다
    (2026-09-15 실측). 부르는 쪽이 상한 안에서 고른다.
    """
    send_text(
        sock,
        json.dumps(
            {
                "header": {
                    "approval_key": approval_key,
                    "custtype": "P",
                    "tr_type": "1" if on else "2",
                    "content-type": "utf-8",
                },
                "body": {"input": {"tr_id": tr_id, "tr_key": tr_key}},
            }
        ),
    )
