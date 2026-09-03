"""헌법 IV — LLM 격리를 테스트로 강제한다.

2026-09-03까지는 `anthropic` SDK가 report 이미지에만 설치되어 **패키지 부재**가
경계였다. GMS 전환으로 SDK가 사라지면서(표준 라이브러리 POST 한 번이면 된다) 그
장치가 없어졌다. 대신 여기서 지킨다 — `ai/report/` 밖의 어떤 모듈도 LLM 엔드포인트나
키를 알아서는 안 된다.

깨지면 보통 이런 이유다: 배치 단계에서 "요약 한 줄만 뽑자"고 호출을 넣었거나,
공통 모듈에 LLM 클라이언트를 올렸거나.
"""

from pathlib import Path

import pytest

AI_ROOT = Path(__file__).resolve().parent.parent
# report 패키지와 이 테스트 자신은 LLM을 알아도 된다
ALLOWED = {AI_ROOT / "report", Path(__file__)}
# 이 문자열들이 나오면 LLM 호출 경로다
LLM_MARKERS = ("gms.ssafy.io", "api.anthropic.com", "anthropic-version", "GMS_KEY")


def python_files() -> list[Path]:
    return [
        path
        for path in AI_ROOT.rglob("*.py")
        if ".venv" not in path.parts
        and "__pycache__" not in path.parts
        and not any(path == a or a in path.parents for a in ALLOWED)
    ]


@pytest.mark.parametrize("marker", LLM_MARKERS)
def test_llm_endpoint_only_in_report_package(marker):
    offenders = [
        str(path.relative_to(AI_ROOT))
        for path in python_files()
        if marker in path.read_text(encoding="utf-8")
    ]
    assert not offenders, (
        f"'{marker}'가 ai/report/ 밖에서 발견됐다: {offenders} — "
        f"헌법 IV, LLM 호출은 report-generate만 한다"
    )


def test_report_package_actually_contains_the_call():
    """위 테스트가 '아무 데도 없어서' 통과하는 상황을 막는다."""
    report_src = (AI_ROOT / "report" / "run.py").read_text(encoding="utf-8")
    assert "gms.ssafy.io" in report_src
    assert "api.anthropic.com" in report_src


def test_no_llm_sdk_dependency():
    """SDK를 되살리면 이미지가 다시 무거워지고 격리 근거도 흐려진다."""
    common = (AI_ROOT / "requirements.txt").read_text(encoding="utf-8").lower()
    report = (AI_ROOT / "report" / "requirements.txt").read_text(encoding="utf-8")
    assert "anthropic" not in common
    # report 쪽은 주석으로 이력을 남겨 두므로 설치 지시가 아닌지만 본다
    installs = [
        line.strip() for line in report.splitlines()
        if line.strip() and not line.strip().startswith("#")
    ]
    assert installs == ["-r ../requirements.txt"], installs
