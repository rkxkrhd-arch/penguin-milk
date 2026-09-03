# Contract: report-generate ↔ LLM

**근거**: FR-015~020, 헌법 IV, `arch/ai-pipeline.md §5`. **이 계약 밖에서 LLM을 부르는 코드는 존재하지 않는다.**

> **2026-09-03 개정 — Message Batches를 쓰지 않는다.** 팀에 Anthropic 직접 키가 없고 SSAFY GMS 키만 있는데, GMS는 크레딧 정산을 위해 Body 최상위 `model`을 요구한다. Batch는 `model`을 `requests[].params`에 중첩하므로 GMS가 거절하고(`Model not found`), 최상위에 넣으면 원 API가 거절한다(`Extra inputs are not permitted`). 어느 쪽으로도 못 간다.
>
> 파일 이름은 하위 참조가 많아 그대로 둔다.

## 공급자 · 모델

| | |
| --- | --- |
| 엔드포인트 | `https://gms.ssafy.io/gmsapi/{원래 호스트}/{원래 경로}` |
| 기본 모델 | `gemini-2.5-flash-lite` (토픽당 **1 크레딧**) |
| 인증 | Gemini `x-goog-api-key` · Anthropic `x-api-key` — 둘 다 값은 `GMS_KEY` |
| 호출 방식 | **동기 호출 N번 + 스레드 동시성**(`LLM_CONCURRENCY`, 기본 6) |
| 재시도 | 429·5xx·연결 오류만 3회(선형 백오프). 4xx는 즉시 포기 |

모델 교체 시 **가격만 보지 않는다.** 2026-09-03 A/B에서 `gpt-4.1-nano`(같은 1 크레딧)는 무관한 기사 묶음에 없는 시황을 지어냈고 근거 ID 부분집합 검증을 통과했다 — 입력에 있는 ID를 인용했기 때문이다. `gemini-2.5-flash-lite`·`claude-haiku-4-5`는 "관련 기사 없음"을 반환해 거부했다. **거부 능력을 함께 본다.**

## 호출 단위 · custom_id

- 호출 단위 = **업종 라벨이 있는 군집**(업종 아님 — 다중 업종 토픽은 생성물 공유, research R6).
- `custom_id = report:{CC}:{YYYY-MM-DD}:{cluster_id}`. 동기 호출이라 응답 순서 문제는 사라졌지만 **키는 유지한다** — 재실행 멱등과 제목 보존(FR-018)의 단위가 `cluster_id`다.
- 이미 `title IS NOT NULL`(정식)인 군집은 요청에 넣지 않는다(FR-018).

## 요청 구성

```
[고정 프리픽스]                              [군집별 가변부]
지침 · 업종 6 · 국가 5 목록                  대표 키워드 8
금지 사항(아래) · 출력 형식                  기사 목록: article_key · title · summary
```

- 고정 프리픽스는 매 호출 동일하게 앞에 둔다(프롬프트 버전 관리·재현성의 근거).
- ~~캐시 breakpoint~~ — **GMS 경유에서 프롬프트 캐싱이 동작하지 않는다.** `cache_control`을 보내도 같은 프리픽스를 연속 호출했을 때 `cache_read_input_tokens`가 0이다(생성만 되고 읽히지 않는다). 캐시 생성 토큰만 더 내는 순손해라 붙이지 않으며, `pipeline_llm_cache_read_tokens` 지표도 삭제했다(FR-019 정정).

**프롬프트 금지 사항(FR-016, 프롬프트에 명시)**: 기사 목록에 없는 사실 금지 · 업종/방향 판단 금지 · 전망·매수/매도 권유 금지 · 발행국별 시각 서술 금지 · 모든 문장은 근거 기사로 뒷받침.

## 출력 (구조화 스키마로 강제)

```jsonc
{
  "title": "string, ≤40자, 한국어",
  "summary": "string, 2~3문장, 한국어",
  "evidence_article_ids": ["article_key", ...]   // 입력 기사 목록의 부분집합이어야 함
}
```

스키마 지정 방식이 공급자마다 다르다 — Anthropic `output_config.format`, Gemini `generationConfig.responseSchema`(타입 대문자, `additionalProperties` 미지원).

## 검증 · 상태 · 폴백 (FR-017 · FR-018)

| 상황 | 처리 |
| --- | --- |
| `evidence_article_ids` ⊄ 입력 목록 | 결과 폐기 → **재호출 1회** → 재실패 시 폴백 |
| 4xx · 429·5xx 재시도 소진 · 응답 파싱 실패 | `_state`로 표시 → 폴백. 다음 주기 재시도(custom_id 멱등) |
| 폴백 | 대표 키워드 나열 제목(`반도체 · 수출규제 · 상무부`) + 기사 목록. `topic.title` NULL 유지, 화면이 파생 표시 |
| 폴백 → 정식 교체 | 이후 재시도 성공 시 **1회만** UPDATE. 그 뒤 재생성 없음 |
| 성공 | `title`·`summary`·`prompt_version`·`generated_at` UPDATE. `pipeline_llm_evidence_pass_ratio`에 반영(목표 ≥95%) |

> **부분집합 검증의 사각지대.** 없는 ID를 지어내는 것은 막지만, **입력에 있으나 무관한 기사를 근거로 대는 것은 막지 못한다.** 이 층은 주 20건 사람 검수(FR-030)가 맡는다.
>
> 동기 호출로 바뀌면서 **FR-017의 "재시도 1회"가 문자 그대로 동작하게 됐다** — 배치 시절에는 결과가 한 번에 와서 재시도가 같은 결과를 다시 보는 것이었다.

## 비용 (FR-020)

단위가 **달러가 아니라 GMS 크레딧**이다. 팀 키 10만, 만료 있음. 2026-09-03 실측(토픽 1개):

| 모델 | 크레딧 | 3개월 백필 2,700토픽 |
| --- | ---: | ---: |
| `gemini-2.5-flash-lite` | 1 | 2,700 |
| `gpt-4o-mini` | 1 | 2,700 |
| `claude-haiku-4-5-20251001` | 17 | 45,900 |
| `gemini-3.5-flash` | 20 | 54,000 |
| `claude-sonnet-4-6` | 49 | 132,300 |
| `claude-opus-4-5-20251101` | 86 | 232,200 |

표기 크레딧을 그대로 믿지 않는다 — `gpt-5-nano`는 표기 1인데 실측 15였다(추론 토큰). 백필 가드는 `--budget-credits`(기본 60,000), 지표는 `pipeline_llm_credits`.

## 프롬프트 버전 (FR-019 · FR-028)

- 프롬프트는 `ai/prompts/` 파일로 버전 관리. `prompt_version` = 파일 경로 + 내용 해시 앞 8자.
- 결과 행에 기록 — 프롬프트를 고쳐도 기존 토픽은 불변, 부분 재생성 판단의 근거.

## 키 격리 (FR-020 · SC-009)

`GMS_KEY`는 report-generate 컨테이너 환경 변수에만 존재한다(008 FR-011 기동검사 — **변수명이 바뀌었으니 008이 검사 대상을 갱신해야 한다**).

SDK를 쓰지 않게 되어(표준 라이브러리 POST 한 번) "패키지 부재"라는 이미지 경계 장치는 사라졌다. 그 자리는 `ai/tests/test_llm_isolation.py`가 메운다 — `ai/report/` 밖에서 LLM 엔드포인트나 키를 참조하면 테스트가 깨진다.
