"""URL 정규화 (T006, FR-005).

같은 기사가 GDELT·RSS 등 여러 소스로 들어올 때 하나의 `article_key`로 병합하기 위한
정규화. 규칙은 tasks T005가 정한 그대로 — 그 이상(스킴 통일, www 제거 등)은 하지 않는다.
과한 정규화는 다른 기사를 같은 키로 합치는 위험이 있고, 그건 누락보다 나쁘다.
"""

from urllib.parse import urlsplit, urlunsplit

_DEFAULT_PORTS = {"http": "80", "https": "443"}


def normalize(url: str) -> str:
    """스킴·호스트 소문자, 쿼리·프래그먼트 제거, 기본 포트 제거, 트레일링 슬래시 정규화."""
    parts = urlsplit(url.strip())
    scheme = parts.scheme.lower()

    host = (parts.hostname or "").lower()
    port = parts.port
    netloc = host
    if port is not None and str(port) != _DEFAULT_PORTS.get(scheme):
        netloc = f"{host}:{port}"

    path = parts.path or "/"
    if path != "/" and path.endswith("/"):
        path = path.rstrip("/")

    return urlunsplit((scheme, netloc, path, "", ""))
