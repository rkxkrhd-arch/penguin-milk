"""기사 임베딩 (T028, FR-028 · research R1).

모델은 지연 로딩한다 — 단위 테스트와 비임베딩 단계에서 수백 MB를 받지 않기 위해서다.
시드를 고정하고, 산출물은 파티션 Parquet에 남기며 **재계산하지 않는다**(§9 재현성).
상류 raw가 바뀐 경우에만 emb·topics를 함께 지우고 다시 만든다(계보 순서).
"""

from collections.abc import Sequence

from common import config

_model = None


def load_model():
    """sentence-transformers 모델 1회 로딩. 배치 프로세스 수명 동안 재사용."""
    global _model
    if _model is None:
        import numpy as np
        import torch
        from sentence_transformers import SentenceTransformer

        np.random.seed(config.RANDOM_SEED)
        torch.manual_seed(config.RANDOM_SEED)
        _model = SentenceTransformer(config.EMBED_MODEL_ID)
    return _model


def embed_texts(texts: Sequence[str], encoder=None) -> list[list[float]]:
    """L2 정규화된 임베딩. encoder를 주면 그것을 쓴다(테스트에서 가짜 주입용).

    정규화해 두면 코사인 유사도가 내적이 되어 후병합·군집이 단순해진다(research R2).
    """
    model = encoder if encoder is not None else load_model()
    vectors = model.encode(
        list(texts),
        batch_size=64,
        normalize_embeddings=True,
        show_progress_bar=False,
    )
    return [list(map(float, v)) for v in vectors]


def article_text(article: dict) -> str:
    """임베딩 입력 — 제목 + 요약. 본문은 수집하지 않는다(NON-GOAL).

    제목은 이미 고밀도로 압축된 텍스트라 이 제약이 오히려 유리하다(arch §2).
    """
    return f"{article.get('title', '')} {article.get('summary', '')}".strip()
