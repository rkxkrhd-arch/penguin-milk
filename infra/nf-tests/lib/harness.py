"""008 US5 비기능 시나리오 공용 도구 (FR-022).

pm·pma에 ab·wrk·hey가 없다(2026-09-03 확인). 부하 도구를 새로 설치하는 대신 파이썬
표준 라이브러리로 필요한 만큼만 만든다 — 시나리오가 재는 것은 초당 200건 수준이고,
그 정도는 스레드 풀로 충분하다. 서버에 도구를 깔지 않으니 pma에서도 같은 스크립트가 돈다.

여기에는 측정과 기록만 둔다. 무엇을 재는지는 각 시나리오 스크립트가 정한다.
"""

from __future__ import annotations

import json
import os
import ssl
import statistics
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field

# 사설 IP로 붙을 때 인증서 CN이 맞지 않는다. 재는 것이 지연이라 검증을 끈다.
_CTX = ssl.create_default_context()
_CTX.check_hostname = False
_CTX.verify_mode = ssl.CERT_NONE


@dataclass
class Sample:
    """요청 하나의 결과. 실패도 표본에 남긴다 — 실패를 빼고 p95를 재면 좋아 보인다."""

    ms: float
    status: int
    error: str = ""

    @property
    def ok(self) -> bool:
        return 200 <= self.status < 400


@dataclass
class Result:
    label: str
    samples: list[Sample] = field(default_factory=list)

    def add(self, s: Sample) -> None:
        self.samples.append(s)

    @property
    def n(self) -> int:
        return len(self.samples)

    @property
    def ok_n(self) -> int:
        return sum(1 for s in self.samples if s.ok)

    @property
    def success_rate(self) -> float:
        return self.ok_n / self.n if self.n else 0.0

    def pct(self, q: float) -> float:
        """분위수(ms). 성공 표본만으로 계산한다 — 타임아웃 실패는 지연이 아니라 실패다."""
        vals = sorted(s.ms for s in self.samples if s.ok)
        if not vals:
            return float("nan")
        # 최근접 순위법. 표본이 수백 개 규모라 보간까지 갈 필요가 없다.
        idx = min(len(vals) - 1, max(0, round(q * len(vals)) - 1))
        return vals[idx]

    @property
    def p50(self) -> float:
        return self.pct(0.50)

    @property
    def p95(self) -> float:
        return self.pct(0.95)

    @property
    def mean(self) -> float:
        vals = [s.ms for s in self.samples if s.ok]
        return statistics.fmean(vals) if vals else float("nan")

    def errors(self) -> dict[str, int]:
        out: dict[str, int] = {}
        for s in self.samples:
            if not s.ok:
                key = s.error or "HTTP %d" % s.status
                out[key] = out.get(key, 0) + 1
        return out


def fetch(url: str, cookie: str = "", timeout: float = 10.0) -> Sample:
    req = urllib.request.Request(url, headers={"User-Agent": "penguinmilk-nf/1"})
    if cookie:
        req.add_header("Cookie", cookie)
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_CTX) as r:
            r.read()
            return Sample((time.perf_counter() - t0) * 1000, r.status)
    except urllib.error.HTTPError as e:
        return Sample((time.perf_counter() - t0) * 1000, e.code)
    except Exception as e:  # 타임아웃·연결 거절 등
        return Sample((time.perf_counter() - t0) * 1000, 0, type(e).__name__)


def run_load(url: str, total: int, concurrency: int, cookie: str = "",
             label: str = "") -> Result:
    """요청 total개를 concurrency개씩 겹쳐 보낸다."""
    res = Result(label or url)
    with ThreadPoolExecutor(max_workers=concurrency) as pool:
        for s in pool.map(lambda _: fetch(url, cookie), range(total)):
            res.add(s)
    return res


def run_rps(url: str, rps: int, seconds: int, cookie: str = "",
            label: str = "") -> Result:
    """초당 rps건을 seconds초 동안 보낸다(AC4의 "랭킹 조회 초당 200건").

    도착 간격을 지켜야 "초당 200건"이 된다 — 한꺼번에 던지면 그것은 동시성 측정이다.
    """
    res = Result(label or url)
    interval = 1.0 / rps
    deadline = time.perf_counter() + seconds
    with ThreadPoolExecutor(max_workers=min(rps, 200)) as pool:
        futures = []
        next_at = time.perf_counter()
        while time.perf_counter() < deadline:
            now = time.perf_counter()
            if now < next_at:
                time.sleep(min(next_at - now, 0.01))
                continue
            futures.append(pool.submit(fetch, url, cookie))
            next_at += interval
        for f in futures:
            res.add(f.result())
    return res


def table_row(name: str, target: str, res: Result, verdict: str = "") -> str:
    """results.md에 붙일 표 한 줄."""
    if not verdict:
        verdict = "기록"
    return "| %s | %s | %d | %.1f%% | %.1f | %.1f | %s |" % (
        name, target, res.n, res.success_rate * 100, res.p50, res.p95, verdict)


def emit(name: str, payload: dict) -> None:
    """사람이 읽는 줄과 기계가 읽는 JSON을 함께 남긴다.

    JSON 한 줄을 stdout에 흘려 두면 결과 표를 손으로 옮겨 적지 않아도 된다.
    """
    print("  %s" % name)
    for k, v in payload.items():
        print("    %-28s %s" % (k, v))
    print("NFJSON " + json.dumps({"scenario": name, **payload}, ensure_ascii=False))


def env(key: str, default: str = "") -> str:
    return os.environ.get(key, default)


def require(key: str) -> str:
    v = os.environ.get(key)
    if not v:
        print("!! 환경 변수 %s 가 필요하다" % key, file=sys.stderr)
        sys.exit(2)
    return v

# ── 연결 재사용 ────────────────────────────────────────────────────────────
# `fetch`는 요청마다 새 연결을 연다. 초당 200건을 그렇게 보내면 TLS 핸드셰이크가
# 지연의 대부분을 차지해 **서버가 아니라 클라이언트를 재게 된다** — 2026-09-03 첫 AC4
# 측정에서 p95 3.4초가 나왔고 그 대부분이 그것이었다. 브라우저는 연결을 재사용하므로
# 사용자가 겪는 값도 재사용 쪽에 가깝다.
#
# 스레드마다 연결 하나를 잡아 두고 되쓴다.

import http.client  # noqa: E402
import threading  # noqa: E402
import urllib.parse as _up  # noqa: E402

_local = threading.local()


def _conn(url: str):
    u = _up.urlsplit(url)
    key = (u.scheme, u.netloc)
    have = getattr(_local, "key", None)
    if have != key or getattr(_local, "conn", None) is None:
        if u.scheme == "https":
            c = http.client.HTTPSConnection(u.netloc, timeout=15, context=_CTX)
        else:
            c = http.client.HTTPConnection(u.netloc, timeout=15)
        _local.conn = c
        _local.key = key
    return _local.conn, (u.path + ("?" + u.query if u.query else ""))


def fetch_keepalive(url: str, cookie: str = "") -> Sample:
    """같은 스레드에서 연결을 되쓴다. 끊기면 한 번 다시 연다."""
    headers = {"User-Agent": "penguinmilk-nf/1", "Connection": "keep-alive"}
    if cookie:
        headers["Cookie"] = cookie
    for attempt in (1, 2):
        conn, path = _conn(url)
        t0 = time.perf_counter()
        try:
            conn.request("GET", path, headers=headers)
            r = conn.getresponse()
            r.read()
            return Sample((time.perf_counter() - t0) * 1000, r.status)
        except Exception as e:
            try:
                conn.close()
            except Exception:
                pass
            _local.conn = None
            if attempt == 2:
                return Sample((time.perf_counter() - t0) * 1000, 0, type(e).__name__)
    return Sample(0.0, 0, "unreachable")


def run_rps_keepalive(url: str, rps: int, seconds: int, cookie: str = "",
                      label: str = "", workers: int | None = None) -> Result:
    """초당 rps건을 seconds초 동안, 연결을 재사용해서 보낸다."""
    res = Result(label or url)
    interval = 1.0 / rps
    n_workers = workers or min(rps, 64)
    deadline = time.perf_counter() + seconds
    with ThreadPoolExecutor(max_workers=n_workers) as pool:
        futures = []
        next_at = time.perf_counter()
        while time.perf_counter() < deadline:
            now = time.perf_counter()
            if now < next_at:
                time.sleep(min(next_at - now, 0.005))
                continue
            futures.append(pool.submit(fetch_keepalive, url, cookie))
            next_at += interval
        for f in futures:
            res.add(f.result())
    return res


def run_load_keepalive(url: str, total: int, concurrency: int, cookie: str = "",
                       label: str = "", warmup: int = 6) -> Result:
    """동시 concurrency개로 total건, 연결 재사용. 워밍업 몇 건은 버린다.

    평시와 부하중을 비교하는 자리에서는 특히 중요하다 — 한쪽만 핸드셰이크를 더 하면
    그 차이가 부하 영향으로 잘못 읽힌다.
    """
    with ThreadPoolExecutor(max_workers=concurrency) as pool:
        list(pool.map(lambda _: fetch_keepalive(url, cookie), range(warmup)))
        res = Result(label or url)
        for s in pool.map(lambda _: fetch_keepalive(url, cookie), range(total)):
            res.add(s)
    return res
