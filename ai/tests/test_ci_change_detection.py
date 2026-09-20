"""CD 영역 판정이 한국어 파일 이름을 놓치지 않는다 (S15P21E103-65, 2026-09-14).

`scripts/ci/detect-changes.sh`가 바뀐 파일을 영역(backend·frontend·ai·…)으로 가르고,
`deploy/deploy-pm.sh`가 `BACKEND_CHANGED`를 보고 blue-green 전환을 할지 정한다. 전환을
건너뛰면 백엔드가 다시 뜨지 않고 **Flyway가 돌지 않는다.**

git은 기본값에서 비ASCII 파일 이름을 큰따옴표로 감싸고 바이트를 8진 이스케이프로 바꿔
내놓는다. 그러면 그 스크립트의 `case "$path" in backend/*)`가 앞의 따옴표 때문에 맞지 않아
그 파일이 어느 영역에도 안 걸린다.

**이 저장소는 마이그레이션 이름을 한국어로 짓는 것이 관례다.** 그래서 이 결함은 마이그레이션만
담은 커밋마다 되풀이된다. 2026-09-14에 `V4__매크로_일별_표에_지수_자리를_만든다.sql`이 실제로
배포에서 빠졌고, 로그에는 아무것도 남지 않았다 — 실패가 아니라 "바뀐 것이 없다"로 끝났다.

이 테스트는 git을 부르지 않는다(테스트 이미지에 git이 없다). 대신 경로를 나열하는 git 호출이
전부 `-c core.quotePath=false`를 달고 있는지 본다. 되돌리면 여기서 걸린다.
"""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "ci" / "detect-changes.sh"

# 경로 목록을 내놓는 git 하위 명령. 이 목록에 드는 호출은 따옴표를 꺼야 한다.
PATH_LISTING = re.compile(r"git(?P<opts>[^\n|;]*?)\s+(?:diff --name-only|ls-files)")


def _code_lines(text: str) -> str:
    """주석 줄을 뺀 본문. 주석에도 `git ls-files`가 나오므로 그대로 세면 오탐이다."""
    lines = text.splitlines()
    return "\n".join(line for line in lines if not line.lstrip().startswith("#"))


def test_path_listing_git_calls_disable_quoting():
    text = _code_lines(SCRIPT.read_text(encoding="utf-8"))
    calls = list(PATH_LISTING.finditer(text))
    assert calls, "경로를 나열하는 git 호출을 찾지 못했다 — 이 테스트의 전제가 바뀌었다"
    for call in calls:
        assert "core.quotePath=false" in call.group("opts"), (
            f"따옴표를 끄지 않은 git 호출이 있다: {call.group(0)!r} — "
            "한국어 이름의 파일이 영역 판정에서 빠진다"
        )


def test_backend_branch_still_matches_the_migration_directory():
    """`backend/*` 분기가 사라지면 마이그레이션이 어느 영역에도 안 걸린다."""
    text = SCRIPT.read_text(encoding="utf-8")
    assert "backend/*|seed/*)" in text
    migrations = ROOT / "backend" / "src" / "main" / "resources" / "db" / "migration"
    assert migrations.is_dir()
    korean = [f.name for f in migrations.glob("V*.sql") if not f.name.isascii()]
    assert korean, "한국어 이름의 마이그레이션이 없다 — 이 테스트의 전제가 바뀌었다"
