"""파티션 IO (T012, contracts/parquet-layout.md — FR-025·027).

파티션 = 처리·재시도·멱등의 단위. 쓰기는 임시 경로에 쓴 뒤 rename하고 `_SUCCESS`를
남긴다. `_SUCCESS` 없는 파티션은 미완료 — 잔해를 지우고 처음부터 다시 처리한다.
부분 파일 갱신은 없다.

경로 체계: {root}/{dataset}/country={CC}/date={YYYY-MM-DD}
root는 로컬 경로(개발·테스트) 또는 URI.

- `hdfs://` — pyarrow가 libhdfs(+JVM)를 요구한다. `apache/spark` 이미지(spark-client)에는
  Hadoop 클라이언트가 있어 Spark 잡(`jobs/etl_news.py`)이 이 스킴으로 쓴다.
- `webhdfs://host[:port]/base` — `ai/Dockerfile`(python:3.12-slim) 기반 컨테이너
  (ai-batch·backfill·quality)에는 libhdfs도 JVM도 없다. WebHDFS REST로 같은 HDFS에
  붙는다. Spark가 `hdfs://`로 쓴 `raw/news`를 이쪽이 `webhdfs://`로 읽는다 — 같은
  파일시스템, 같은 경로 규약. `fsspec`의 WebHDFS 구현이 DataNode 리다이렉트를 처리한다.
"""

import os
from collections.abc import Callable
from urllib.parse import urlparse

from pyarrow import fs as pafs

SUCCESS_MARKER = "_SUCCESS"


def resolve_fs(root: str) -> tuple[pafs.FileSystem, str]:
    """root(로컬 경로 또는 URI) → (pyarrow FileSystem, 그 fs 기준 경로)."""
    if root.startswith("webhdfs://"):
        from fsspec.implementations.webhdfs import WebHDFS

        u = urlparse(root)
        wh = WebHDFS(
            host=u.hostname,
            port=u.port or 9870,
            # HDFS는 클라이언트가 알려 준 이름으로 권한을 본다(008 T054f와 같은 이유).
            user=os.environ.get("HADOOP_USER_NAME", "ubuntu"),
        )
        return pafs.PyFileSystem(pafs.FSSpecHandler(wh)), (u.path or "/").rstrip("/") or "/"
    if "://" in root:
        return pafs.FileSystem.from_uri(root)
    return pafs.LocalFileSystem(), root.replace("\\", "/")


_resolve = resolve_fs  # 내부에서 쓰던 이름 유지


def partition_path(base: str, dataset: str, country: str, date: str) -> str:
    return f"{base}/{dataset}/country={country}/date={date}"


def is_complete(root: str, dataset: str, country: str, date: str) -> bool:
    filesystem, base = _resolve(root)
    marker = f"{partition_path(base, dataset, country, date)}/{SUCCESS_MARKER}"
    return filesystem.get_file_info(marker).type == pafs.FileType.File


def ensure_partition(
    root: str,
    dataset: str,
    country: str,
    date: str,
    produce: Callable[[pafs.FileSystem, str], None],
) -> bool:
    """완료된 파티션이면 스킵(False), 아니면 처리 후 마커 생성(True).

    produce(filesystem, tmp_path): 임시 경로에 산출물을 쓴다. 성공하면 최종 경로로
    rename되고 _SUCCESS가 생긴다. 예외가 나면 임시 경로만 남고 최종 경로는 불변.
    """
    if is_complete(root, dataset, country, date):
        return False

    filesystem, base = _resolve(root)
    final = partition_path(base, dataset, country, date)
    tmp = f"{final}.tmp"

    # 이전 실행의 잔해(미완료 최종 경로·임시 경로)를 지운다 — overwrite 멱등
    for stale in (tmp, final):
        if filesystem.get_file_info(stale).type == pafs.FileType.Directory:
            filesystem.delete_dir(stale)

    filesystem.create_dir(tmp, recursive=True)
    produce(filesystem, tmp)
    filesystem.move(tmp, final)
    with filesystem.open_output_stream(f"{final}/{SUCCESS_MARKER}") as f:
        f.write(b"")
    return True
