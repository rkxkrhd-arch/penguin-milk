"""008 US3 AC3 / SC-003 — Blue-Green 전환 중 사용자 요청이 실패하지 않는가.

전환은 순간이라 "전환 뒤에 확인"으로는 잡히지 않는다. 그래서 요청을 계속 흘리면서
그 도중에 전환을 일으키고, 전환 전·중·후를 한 줄기 표본으로 본다.

## 두 가지 실패를 갈라 센다

`nginx -s reload`는 유아한 재적용이라 처리 중인 요청은 지키지만, **놀고 있는 keep-alive
연결은 닫는다.** 그 순간 연결을 되쓰려던 클라이언트는 끊긴 소켓을 만난다. 브라우저와
curl은 이 경우 새 연결로 조용히 다시 보내므로 사용자는 아무것도 겪지 않는다 —
그래서 이것을 실패로 세면 통과할 수 있는 배포가 영원히 실패로 읽힌다.

SC-003이 세는 것은 **5xx**다. 그래서 표본을 셋으로 가른다.

- `5xx` — 서버가 요청을 받고 실패했다. 이것이 0이어야 한다
- `연결 재수립` — 끊긴 keep-alive를 만나 새 연결로 곧바로 다시 보내 성공했다. 사용자
  무영향이지만 몇 건인지 적어 둔다(전환이 실제로 일어났다는 증거이기도 하다)
- `연결 실패` — 다시 보내도 실패했다. 이것도 0이어야 한다

실행: python3 switch_probe.py --base https://... --requests 500 [--switch-cmd '...']
"""
from __future__ import annotations

import argparse
import http.client
import json
import ssl
import subprocess
import sys
import threading
import time
import urllib.parse

CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE

samples: list[tuple[float, int, str]] = []
retried = 0          # 끊긴 keep-alive를 새 연결로 다시 보내 성공한 횟수
_lock = threading.Lock()
stop = threading.Event()


def probe(base: str, path: str) -> None:
    global retried
    u = urllib.parse.urlsplit(base)
    conn = None
    while not stop.is_set():
        t0 = time.perf_counter()
        last = ""
        # 브라우저처럼 한 번은 새 연결로 다시 보낸다. 두 번째도 실패하면 진짜 실패다.
        for attempt in (1, 2):
            try:
                if conn is None:
                    conn = (http.client.HTTPSConnection(u.netloc, timeout=10, context=CTX)
                            if u.scheme == "https"
                            else http.client.HTTPConnection(u.netloc, timeout=10))
                conn.request("GET", path, headers={"Connection": "keep-alive",
                                                   "User-Agent": "penguinmilk-nf/1"})
                r = conn.getresponse()
                r.read()
                if attempt == 2:
                    with _lock:
                        retried += 1
                samples.append(((time.perf_counter() - t0) * 1000, r.status, ""))
                break
            except Exception as e:
                last = type(e).__name__
                try:
                    if conn:
                        conn.close()
                except Exception:
                    pass
                conn = None
        else:
            samples.append(((time.perf_counter() - t0) * 1000, 0, last))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--path", default="/health")
    ap.add_argument("--concurrency", type=int, default=4)
    ap.add_argument("--switch-cmd", default="", help="전환을 일으키는 명령. 비우면 부하만 흘린다")
    ap.add_argument("--warmup", type=float, default=4.0, help="전환 전에 흘릴 초")
    ap.add_argument("--cooldown", type=float, default=6.0, help="전환 후에 흘릴 초")
    args = ap.parse_args()

    threads = [threading.Thread(target=probe, args=(args.base, args.path), daemon=True)
               for _ in range(args.concurrency)]
    for t in threads:
        t.start()

    time.sleep(args.warmup)
    before = len(samples)
    sw_ms, sw_rc, sw_tail = 0.0, 0, ""
    if args.switch_cmd:
        t0 = time.perf_counter()
        p = subprocess.run(args.switch_cmd, shell=True, capture_output=True, text=True)
        sw_ms = (time.perf_counter() - t0) * 1000
        sw_rc = p.returncode
        sw_tail = (p.stdout + p.stderr).strip().splitlines()[-1:] or [""]
        sw_tail = sw_tail[0][:120]
    after = len(samples)
    time.sleep(args.cooldown)
    stop.set()
    time.sleep(0.3)

    total = len(samples)
    codes: dict[int, int] = {}
    for _, code, _ in samples:
        codes[code] = codes.get(code, 0) + 1
    fail5xx = sum(n for c, n in codes.items() if 500 <= c < 600)
    conn_err = codes.get(0, 0)
    during = samples[before:after]
    during_bad = sum(1 for _, c, _ in during if not (200 <= c < 400))

    print("표본 %d건 (전환 구간 %d건)" % (total, len(during)))
    print("응답 분포  %s" % ", ".join("%s×%d" % (c or "연결실패", n)
                                      for c, n in sorted(codes.items())))
    print("5xx %d건 · 연결 실패 %d건 · 전환 구간 실패 %d건" % (fail5xx, conn_err, during_bad))
    print("연결 재수립 %d건 — reload가 닫은 keep-alive를 새 연결로 다시 보내 성공(사용자 무영향)"
          % retried)
    if args.switch_cmd:
        print("전환 명령  종료코드 %d · %.0fms · %s" % (sw_rc, sw_ms, sw_tail))
    ok = fail5xx == 0 and conn_err == 0 and sw_rc == 0
    print("NFJSON " + json.dumps({
        "scenario": "US3/AC3 Blue-Green 전환 중 요청 실패",
        "target": "전환 동안 사용자 요청 실패 0건 (SC-003, 요청 500회 기준)",
        "samples": total,
        "samples_during_switch": len(during),
        "codes": {str(k): v for k, v in codes.items()},
        "http_5xx": fail5xx,
        "connection_errors": conn_err,
        "keepalive_reconnects": retried,
        "switch_exit_code": sw_rc,
        "switch_ms": round(sw_ms, 1),
        "verdict": "PASS" if ok else "FAIL",
    }, ensure_ascii=False))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
