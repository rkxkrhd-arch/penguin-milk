"""파티션 IO (T012, contracts/parquet-layout.md — FR-025·027).

파티션 = 처리·재시도·멱등의 단위. 쓰기는 임시 경로에 쓴 뒤 rename하고 `_SUCCESS`를
남긴다. `_SUCCESS` 없는 파티션은 미완료 — 잔해를 지우고 처음부터 다시 처리한다.
부분 파일 갱신은 없다.

경로 체계: {root}/{dataset}/country={CC}/date={YYYY-MM-DD}
root는 로컬 경로(개발·테스트) 또는 URI. hdfs:// URI는 pyarrow가 libhdfs를 요구한다 —
컨테이너 이미지에 포함 여부는 008 이미지 빌드에서 확인(plan Phase 1 결정 참조).
"""

from collections.abc import Callable

from pyarrow import fs as pafs

SUCCESS_MARKER = "_SUCCESS"


def _resolve(root: str) -> tuple[pafs.FileSystem, str]:
    if "://" in root:
        return pafs.FileSystem.from_uri(root)
    return pafs.LocalFileSystem(), root.replace("\\", "/")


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
