# Contract: report-generate ↔ LLM Message Batches

**근거**: FR-015~020, 헌법 IV, `arch/ai-pipeline.md §5`. **이 계약 밖에서 LLM을 부르는 코드는 존재하지 않는다.**

## 호출 단위 · custom_id

- 호출 단위 = **업종 라벨이 있는 군집**(업종 아님 — 다중 업종 토픽은 생성물 공유, research R6).
- `custom_id = report:{CC}:{YYYY-MM-DD}:{cluster_id}` — 재실행 시 멱등 매칭. **결과 매칭은 custom_id로만**, 순서 의존 금지(FR-017).
- 이미 `title IS NOT NULL`(정식)인 군집은 요청에 넣지 않는다(FR-018).

## 요청 구성 (FR-019 캐싱)

```
[고정 프리픽스 — cache breakpoint]          [군집별 가변부]
지침 · 업종 6 · 국가 5 목록                  대표 키워드 8
금지 사항(아래) · 출력 형식                  기사 목록: article_key · title · summary
```

- 고정 프리픽스 ≥ 1,024토큰, 시각·배치별 목록 정렬 등 가변 요소 삽입 금지(캐시 무효화 원인).
- 배치 완료 후 `usage.cache_read_input_tokens == 0`이면 경고 메트릭(`pipeline_llm_cache_read_tokens`).

**프롬프트 금지 사항(FR-016, 프롬프트에 명시)**: 기사 목록에 없는 사실 금지 · 업종/방향 판단 금지 · 전망·매수/매도 권유 금지 · 발행국별 시각 서술 금지 · 모든 문장은 근거 기사로 뒷받침.

## 출력 (구조화, `output_config.format`으로 강제)

```jsonc
{
  "title": "string, ≤40자, 한국어",
  "summary": "string, 2~3문장, 한국어",
  "evidence_article_ids": ["article_key", ...]   // 입력 기사 목록의 부분집합이어야 함
}
```

## 검증 · 상태 · 폴백 (FR-017 · FR-018)

| 상황 | 처리 |
| --- | --- |
| `evidence_article_ids` ⊄ 입력 목록 | 결과 폐기 → 재시도 1회 → 재실패 시 폴백 |
| `errored` / `expired` / `canceled` | 다음 주기 재시도(custom_id 멱등). 24h 미도착 = expired 취급 |
| 폴백 | 대표 키워드 나열 제목(`반도체 · 수출규제 · 상무부`) + 기사 목록. `topic.title` NULL 유지, 화면이 파생 표시 |
| 폴백 → 정식 교체 | 이후 재시도 성공 시 **1회만** UPDATE. 그 뒤 재생성 없음 |
| 성공 | `title`·`summary`·`prompt_version`·`generated_at` UPDATE. `pipeline_llm_evidence_pass_ratio`에 반영(목표 ≥95%) |

## 프롬프트 버전 (FR-019 · FR-028)

- 프롬프트는 `ai/prompts/` 파일로 버전 관리. `prompt_version` = 파일 경로 + 내용 해시 앞 8자.
- 결과 행에 기록 — 프롬프트를 고쳐도 기존 토픽은 불변, 부분 재생성 판단의 근거.

## 키 격리 (FR-020 · SC-009)

`ANTHROPIC_API_KEY`는 report-generate 컨테이너 환경 변수에만 존재(008 FR-011 기동검사). `ai/report/requirements.txt`에만 `anthropic`을 두어 다른 이미지에는 SDK 자체가 설치되지 않는다.
