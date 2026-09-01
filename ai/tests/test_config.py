"""T003 자체 검증 — 설정 단일 지점의 env 오버라이드."""

import importlib


def test_defaults():
    from common import config

    assert config.DIRECT_MIN_RATIO == 0.3
    assert config.INDIRECT_MIN_CONF == 0.4
    assert config.CONF_K == 2.0
    assert config.SIGMA_WINDOW == 20
    assert config.CONTAM_DF_THRESHOLD == 0.70
    assert config.CONTAM_MIN_ARTICLES == 20
    assert config.EMBED_MODEL_ID == "intfloat/multilingual-e5-small"


def test_env_override(monkeypatch):
    monkeypatch.setenv("PIPE_DIRECT_MIN_RATIO", "0.25")
    monkeypatch.setenv("PIPE_SIGMA_WINDOW", "60")
    from common import config

    importlib.reload(config)
    assert config.DIRECT_MIN_RATIO == 0.25          # 타입 보존 (float)
    assert config.SIGMA_WINDOW == 60                # 타입 보존 (int)
    monkeypatch.undo()
    importlib.reload(config)                        # 다른 테스트 오염 방지
    assert config.DIRECT_MIN_RATIO == 0.3
