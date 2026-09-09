"""배치 후 데이터 품질 QA (T049, FR-029).

매 배치 후 스키마·null·중복·범위 위반을 검사해 대시보드(008)로 보낸다.

**적재 전에 잡는 것이 요점이다.** 001 스키마의 CHECK 제약은 잘못된 행을 거절하지만,
거절은 배치를 세우고 원인은 스택트레이스에 묻힌다. 여기서 먼저 세어 두면
"무엇이 몇 건 어긋났는지"가 지표로 남아 추세를 볼 수 있다.

검사 이름(schema·null·dup·range)은 data-model.md §4의
`pipeline_qa_violations{check}` 라벨과 같다.
"""

from dataclasses import dataclass

from common import config
from common.dictionaries import INDUSTRIES

TITLE_MAX = 40  # 001 schema.sql: CHECK (char_length(title) <= 40)
# 노이즈 비율은 절대 품질 바가 아니라 **이상 감지** 지표다(T068 결정, 2026-09-09).
# 구 목표 `≤30%`는 실데이터에서 도달 불가로 확정됐다 — 네 독립 측정이 일치한다:
# T054 파라미터 스윕이 최소값(`min_cluster_size`=2)에서도 38.6%, 동결 구간 81 파티션이
# 38.8~68.1%(중앙값 56.3%), 일일 배치가 44~71%. `min_cluster_size`=3이면 기사 하나가
# 토픽이 되려면 같은 날·같은 국가에 같은 사건 기사가 두 건 더 있어야 하는데 실뉴스는
# 대부분 단발이다. 파라미터로 내려갈 수 있는 값이 아니다.
#
# 70%는 관측 최대(68.1%)에 여유를 둔 값이다. **넘으면 품질 미달이 아니라 "평소와 다르다"**이고,
# 그때 의심할 것은 임베딩 모델 교체·전처리 변경·유입량 급감이다.
NOISE_TARGET = 0.70
DIRECTIONS = {"up", "down", "mixed"}
IMPACTS = {"direct", "indirect"}
LABEL_FIELDS = ("industry", "direction", "impact", "confidence")


@dataclass(frozen=True)
class Violation:
    check: str  # schema | null | dup | range — data-model §4 라벨
    cluster_id: str
    detail: str


def check_partition(topics: list[dict], article_count: int) -> list[Violation]:
    """파티션 하나의 산출물을 검사한다. 위반이 없으면 빈 목록.

    article_count는 그 파티션의 입력 기사 수 — 노이즈 비율의 분모다.
    """
    out: list[Violation] = []
    seen: set[str] = set()

    for topic in topics:
        cid = topic.get("cluster_id") or "<없음>"

        if not topic.get("cluster_id"):
            out.append(Violation("null", cid, "cluster_id가 비었다"))
        elif cid in seen:
            out.append(Violation("dup", cid, "같은 파티션에 cluster_id가 둘 이상 — 군집화 결함"))
        seen.add(cid)

        if not topic.get("article_keys"):
            out.append(Violation("null", cid, "근거 기사 0건 — 화면에 나가면 SC-003 위반"))

        title = topic.get("title")
        if title is not None and len(title) > TITLE_MAX:
            out.append(
                Violation("range", cid, f"제목 {len(title)}자 > {TITLE_MAX} (001 schema CHECK)")
            )

        out.extend(_check_labels(cid, topic.get("industry_labels") or []))

    # 노이즈는 파티션 단위 지표라 토픽 루프 밖에서 한 번만 센다.
    # `noise_count`는 그 **파티션 값이 모든 토픽 행에 같이 실린 것**이므로 합산하면
    # 토픽 수만큼 곱해진다(contracts/parquet-layout.md, cluster.py). 주석은 "한 번만
    # 센다"였는데 코드가 `sum`이었다 — 2026-09-03 관통에서 us 파티션이 `1848.6%`로
    # 찍혀 드러났다(실제 51.3% × 36토픽). 100%를 넘을 수 없는 값이라는 게 단서였다.
    if article_count > 0 and topics:
        ratio = topics[0].get("noise_count", 0) / article_count
        if ratio > NOISE_TARGET:
            out.append(
                Violation(
                    "range",
                    "<파티션>",
                    f"노이즈 비율 {ratio:.1%} > {NOISE_TARGET:.0%} — 평소 범위(40~68%)를 "
                    f"벗어났다. 임베딩 모델·전처리·유입량 급감을 의심한다(T068)",
                )
            )
    return out


def _check_labels(cluster_id: str, labels: list[dict]) -> list[Violation]:
    out: list[Violation] = []
    for label in labels:
        values = [label.get(f) for f in LABEL_FIELDS]
        filled = [v is not None for v in values]
        if any(filled) and not all(filled):
            missing = [f for f, v in zip(LABEL_FIELDS, values, strict=True) if v is None]
            out.append(
                Violation("schema", cluster_id, f"라벨 4필드 부분 채움 — 빈 칸 {missing}")
            )
            continue

        industry, direction, impact, confidence = values
        if industry is not None and industry not in INDUSTRIES:
            out.append(Violation("schema", cluster_id, f"미지의 업종 '{industry}'"))
        if direction is not None and direction not in DIRECTIONS:
            out.append(Violation("schema", cluster_id, f"미지의 방향 '{direction}'"))
        if impact is not None and impact not in IMPACTS:
            out.append(Violation("schema", cluster_id, f"미지의 경로 '{impact}'"))
        if confidence is not None:
            value = float(confidence)
            if not 0.0 <= value <= 1.0:
                out.append(Violation("range", cluster_id, f"확신 {value}가 [0,1] 밖"))
            elif impact == "indirect" and value < config.INDIRECT_MIN_CONF:
                out.append(
                    Violation(
                        "range",
                        cluster_id,
                        f"간접 확신 {value} < 임계 {config.INDIRECT_MIN_CONF} — 미표시여야 한다",
                    )
                )
    return out
