"""GDELT GKG 2.1 아카이브 다운로더 — 백필 선행 수집 (T062, FR-025, S15P21E103-129 결정 1).

3개월 백필의 원료를 소급 수집한다. `--from`~`--to` 기간의 15분 단위 GKG 파일
(원문 + 번역 스트림, 하루 96슬롯 × 2파일)을 내려받아 T024 수집기와 **동일한
필터·파싱·발행 코드**(collector.news_gdelt 임포트)로 `ingest.news`에 흘린다.
KR 백필은 GDELT-only가 팀 결정이다 — RSS는 피드 보관량이 일 발행량보다 적어
소급이 불가하다(S15P21E103-129 결정 1).

masterfilelist(수백 MB)를 받지 않는다 — GDELT 파일명은 15분 격자 타임스탬프라
직접 생성이 더 단순하다. 격자에 없는 파일(장애 구간)은 404로 떨어지고 스킵한다.

90일 ≈ 170GB라 보관 금지: 파일당 임시 파일로 받고 파싱 직후 삭제한다.

재개: 마지막으로 **완료한 슬롯**의 타임스탬프를 상태 파일에 기록(T024 오프셋
패턴 재사용). Ctrl+C 후 재실행하면 그 다음 슬롯부터 — 중단된 슬롯은 통째로
재처리될 수 있지만 중복은 하류 멱등이 흡수한다(common/kafka.py 계약).

실행:
  python -m backfill.gdelt_archive --from 2026-05-30 --to 2026-08-28
"""

import argparse
import csv
import io
import json
import os
import shutil
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path

from batch.relevance import classify
from collector.news_gdelt import (  # 이 임포트가 csv.field_size_limit도 올린다
    _load_blacklist,
    _read_offset,
    _write_offset,
    parse_gkg_row,
    passes_filter,
)
from common import metrics
from common.dictionaries import load_dictionaries
from common.kafka import INGEST_NEWS, make_producer, produce_json

GDELT_BASE = "http://data.gdeltproject.org/gdeltv2"

# 튜닝 상수 — 일회성 아카이브 작업이라 config.py(런타임 파이프라인 파라미터)에
# 올리지 않고 모듈 상수로 둔다.
RETRY_COUNT = 3                # 404 이외 네트워크 오류 재시도 횟수
RETRY_BACKOFF_SECONDS = 5.0
DOWNLOAD_TIMEOUT_SECONDS = 120
PROGRESS_EVERY_SLOTS = 20      # 20슬롯(5시간 분량)마다 진행 로그

# **내려받기만 동시에 한다.** 파일당 2.42초가 거의 전부 대기 시간이라(2026-09-14 실측,
# 384파일 930초) 순서대로 받으면 하루치 아카이브에만 15분이 든다. 12주 창이면 22시간이고,
# 창 셋이면 그것만으로 사흘이다.
#
# **파싱은 그대로 한 번에 하나씩 한다.** 압축을 푼 GKG 한 파일이 RSS를 150MB까지 올렸고
# 512MB 제한이 걸린 컨테이너가 그것으로 죽은 적이 있다(2026-09-14). 동시에 푸는 순간
# 그 사고가 배수로 돌아온다. 디스크에만 슬롯 묶음만큼 쌓이고(파일당 약 25MB) 메모리는
# 종전과 같다.
#
# **오프셋은 슬롯 순서대로만 전진한다.** 묶음 안에서 먼저 끝난 슬롯이 있어도 앞선 슬롯을
# 건너뛰고 적지 않는다 — 중간에 죽으면 그 사이가 영영 빈다.
DEFAULT_WORKERS = int(os.environ.get("BACKFILL_ARCHIVE_WORKERS", "6"))
MAX_WORKERS = 12               # GDELT는 공개 파일 서버다. 예의를 지킨다

LOG = metrics.setup_logging("backfill-gdelt-archive")


def timestamp_range(from_date: date, to_date: date) -> list[str]:
    """기간(양끝 포함)의 15분 격자 타임스탬프 — `YYYYMMDDHHMMSS`, 00:00~23:45."""
    if to_date < from_date:
        raise ValueError(f"--to({to_date})가 --from({from_date})보다 앞이다")
    out: list[str] = []
    day = from_date
    while day <= to_date:
        for minutes in range(0, 24 * 60, 15):
            out.append(f"{day:%Y%m%d}{minutes // 60:02d}{minutes % 60:02d}00")
        day += timedelta(days=1)
    return out


def slot_urls(stamp: str) -> list[str]:
    """한 슬롯의 파일 2개 — 원문 스트림 + 번역 스트림."""
    return [
        f"{GDELT_BASE}/{stamp}.gkg.csv.zip",
        f"{GDELT_BASE}/{stamp}.translation.gkg.csv.zip",
    ]


def pending(stamps: list[str], last_done: str | None) -> list[str]:
    """상태 파일의 마지막 완료 슬롯 이후만 — 타임스탬프는 문자열 비교로 순서 보존."""
    if last_done is None:
        return stamps
    return [s for s in stamps if s > last_done]


def _download(url: str, dest: Path) -> bool:
    """True=받음, False=404(격자에 파일 없음). 그 외 오류는 재시도 후 예외."""
    last_err: Exception = RuntimeError("unreachable")
    for attempt in range(1, RETRY_COUNT + 1):
        try:
            with urllib.request.urlopen(url, timeout=DOWNLOAD_TIMEOUT_SECONDS) as resp:
                with dest.open("wb") as f:
                    shutil.copyfileobj(resp, f)
            return True
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return False
            last_err = e
        except OSError as e:  # URLError·timeout 포함
            last_err = e
        LOG.warning(f"다운로드 실패({attempt}/{RETRY_COUNT}) {url} — {last_err}")
        if attempt < RETRY_COUNT:
            time.sleep(RETRY_BACKOFF_SECONDS)
    raise last_err


def _parse_and_filter(
    zip_path: Path, blacklist: set[str], dicts, reasons: Counter
) -> list[bytes]:
    """zip 안의 GKG TSV → T024와 동일한 파싱·필터·관련성 게이트 → 페이로드 목록.

    게이트를 여기서도 통과시켜야 백필과 일일 수집의 유입 기준이 같아진다 — 다르면
    3개월치와 당일치가 서로 다른 모집단이 되어 2차 산출(T060)이 비교 불가가 된다.
    """
    payloads: list[bytes] = []
    # **파일을 통째로 메모리에 올리지 않는다.** `zf.read()`로 받으면 압축을 푼 바이트열과
    # 디코딩한 문자열, `io.StringIO`의 복사본까지 같은 내용이 세 벌 남는다. 22MB짜리 GKG
    # 파일 하나에 RSS 최고점이 150MB까지 올랐고, 512MB 제한이 걸린 `collector-news-gdelt`가
    # 316번째 파일에서 cgroup OOM으로 죽었다(2026-09-14 1일치 E2E). 한 줄씩 흘려 읽으면
    # 같은 파일이 23MB로 끝난다.
    with zipfile.ZipFile(zip_path) as zf:
        (name,) = zf.namelist()
        with zf.open(name) as raw:
            stream = io.TextIOWrapper(raw, encoding="utf-8", errors="ignore", newline="")
            _gate_rows(csv.reader(stream, delimiter="\t"), blacklist, dicts, reasons, payloads)
    return payloads


def _gate_rows(rows, blacklist: set[str], dicts, reasons: Counter, payloads: list[bytes]) -> None:
    """파싱·필터·게이트를 통과한 행만 `payloads`에 넣는다. 판정 기준은 T024와 같다."""
    for row in rows:
        parsed = parse_gkg_row(row)
        if parsed is None or not passes_filter(parsed["themes"], parsed["source"], blacklist):
            reasons["theme"] += 1
            continue
        verdict = classify(parsed, dicts)
        reasons[verdict.reason] += 1
        if not verdict.accepted:
            continue
        parsed["country"] = verdict.country  # 파티션 키 (T064)
        payloads.append(json.dumps(parsed, ensure_ascii=False).encode("utf-8"))


def _download_to_temp(url: str) -> tuple[str, Path | None, Exception | None]:
    """파일 하나를 임시 파일로 받는다 — `(url, 경로 또는 None, 예외 또는 None)`.

    스레드에서 도는 부분은 여기까지다. 파싱·발행·오프셋 기록은 호출부가 순서대로 한다.
    """
    fd, tmp_name = tempfile.mkstemp(suffix=".zip")
    os.close(fd)  # 경로만 쓴다 — fd 누수 방지
    tmp = Path(tmp_name)
    try:
        if not _download(url, tmp):
            tmp.unlink(missing_ok=True)
            return url, None, None  # 404 — 격자에 파일이 없다
    except OSError as e:  # URLError·timeout 포함, 재시도 소진
        tmp.unlink(missing_ok=True)
        return url, None, e
    return url, tmp, None


def _batched(items: list[str], size: int) -> list[list[str]]:
    """슬롯 목록을 묶음으로 자른다 — 묶음 하나가 한 번에 받는 단위다."""
    return [items[i:i + size] for i in range(0, len(items), size)]


def run_archive(
    from_date: date,
    to_date: date,
    state_path: Path,
    blacklist_path: Path,
    dry_run: bool = False,
    dictionaries_dir: str = "dictionaries",
    workers: int = DEFAULT_WORKERS,
) -> dict:
    """기간 전체를 슬롯 단위로 수집·발행하고 요약을 반환한다."""
    blacklist = _load_blacklist(blacklist_path)
    # 사전은 런 시작에 **한 번** 읽는다 — 3개월치 유입 기준이 중간에 바뀌면
    # 앞부분과 뒷부분이 다른 모집단이 된다(일일 수집과 다른 점).
    dicts = load_dictionaries(dictionaries_dir)
    reasons: Counter = Counter()
    stamps = timestamp_range(from_date, to_date)
    todo = pending(stamps, _read_offset(state_path))
    LOG.info(
        f"아카이브 수집 시작 — {from_date}~{to_date}, 슬롯 {len(todo)}/{len(stamps)}"
        f"(파일 {len(todo) * 2}개){' [dry-run]' if dry_run else ''}"
    )

    producer = None if dry_run else make_producer()
    published = files_done = missing = 0
    skipped: list[str] = []
    lanes = max(1, min(workers, MAX_WORKERS))
    LOG.info(f"내려받기 동시 실행 {lanes}줄 (파싱·발행은 슬롯 순서대로 하나씩)")

    index = 0
    with ThreadPoolExecutor(max_workers=lanes) as pool:
        for batch in _batched(todo, lanes):
            # 묶음의 파일을 한꺼번에 받되, 결과는 슬롯 순서대로 꺼내 쓴다.
            fetched = list(pool.map(_download_to_temp, [u for s in batch for u in slot_urls(s)]))
            by_url = {url: (path, err) for url, path, err in fetched}
            for stamp in batch:
                index += 1
                for url in slot_urls(stamp):
                    files_done += 1
                    tmp, err = by_url.get(url, (None, None))
                    if err is not None:
                        # 아카이브라 다음 폴링이 없다 — 스킵 목록에 남겨 마지막에 요약한다.
                        LOG.warning(f"재시도 소진 — 스킵 {url} ({err})")
                        skipped.append(url)
                        continue
                    if tmp is None:
                        missing += 1  # 404 — GDELT 쪽 장애 구간, 정상 스킵
                        continue
                    try:
                        payloads = _parse_and_filter(tmp, blacklist, dicts, reasons)
                    except (OSError, zipfile.BadZipFile, csv.Error) as e:
                        LOG.warning(f"파싱 실패 — 스킵 {url} ({e})")
                        skipped.append(url)
                        continue
                    finally:
                        tmp.unlink(missing_ok=True)  # 170GB 보관 금지 — 즉시 삭제
                    if payloads and producer is not None:
                        produce_json(producer, INGEST_NEWS, payloads)
                    published += len(payloads)
                _write_offset(state_path, stamp)  # 슬롯 완료 후에만 — 재실행 안전
                if index % PROGRESS_EVERY_SLOTS == 0 or index == len(todo):
                    LOG.info(
                        f"진행 — 파일 {files_done}/{len(todo) * 2} · 누적 발행 {published}건 · "
                        f"404 {missing} · 스킵 {len(skipped)}"
                    )

    if skipped:
        LOG.warning(f"스킵된 파일 {len(skipped)}개 — 수동 재수집 대상:\n" + "\n".join(skipped))
    seen = sum(reasons.values())
    summary = {
        "slots": len(todo),
        "files": files_done,
        "published": published,
        "missing_404": missing,
        "skipped": skipped,
        "gate": dict(reasons),
    }
    # 파일·발행·스킵 건수는 라벨이 아니라 아래 로그 줄과 반환하는 `summary`에 있다.
    metrics.emit(
        "backfill-gdelt-archive",
        {metrics.INGEST_RELEVANCE_RATIO: published / seen if seen else 0.0},
        {"source": "gdelt-archive"},
        by_reason={metrics.INGEST_GATE_ARTICLES: dict(reasons)},
    )
    LOG.info(
        f"아카이브 수집 완료 — 파일 {files_done} · 발행 {published}건 · "
        f"404 {missing} · 스킵 {len(skipped)} · 게이트 {dict(reasons)}"
    )
    return summary


def main() -> int:
    ap = argparse.ArgumentParser(description="GDELT GKG 아카이브 소급 수집 — 재개 가능")
    ap.add_argument("--from", dest="from_date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--to", dest="to_date", required=True, help="YYYY-MM-DD")
    ap.add_argument("--state-file", default="state/gdelt_archive_offset.txt")
    ap.add_argument("--blacklist", default="filters/gdelt_domain_blacklist.txt", help="FR-003")
    ap.add_argument("--dry-run", action="store_true", help="발행 없이 다운로드·필터만")
    ap.add_argument("--dictionaries", default="dictionaries", help="관련성 게이트 사전")
    ap.add_argument("--workers", type=int, default=DEFAULT_WORKERS,
                    help=f"동시에 내려받을 슬롯 수 (1~{MAX_WORKERS}, 파싱은 언제나 하나씩)")
    args = ap.parse_args()

    run_archive(
        date.fromisoformat(args.from_date),
        date.fromisoformat(args.to_date),
        Path(args.state_file),
        Path(args.blacklist),
        args.dry_run,
        args.dictionaries,
        args.workers,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
