# 거래일 18행을 실데이터로 덮는다

`03-correct.sql`이 지우지 않고 남기는 행입니다. **닷새 내내 같은 값이 들어 있지만 그날은
시장이 열려 있었습니다.** 지우면 진짜 구멍이 되므로 덮어야 합니다.

| 변수 | 날짜 | 지금 값 | 시장 |
| --- | --- | ---: | --- |
| `oil` · `gold` | 2025-03-03 ~ 03-07 (5일) | 78.050456 · 2664.001869 | US 달력, 닷새 다 거래일 |
| `fx` · `rate` | 2025-03-04 ~ 03-07 (4일) | 1376.341540 · 3.502570 | KR 달력, 2025-03-03은 휴장이라 `03-correct.sql`이 지웁니다 |

## 왜 새벽 체인이 이것을 안 고쳤나

새벽 체인은 `--days 550` 창을 매일 다시 받습니다. 2026-09-16 기준으로 그 창의 시작은
2025-03-15이고 **2025-03-03 ~ 03-14가 창 밖입니다.** 목 값이 거기서 살아남은 이유입니다.

## 명령

`--only macro`는 매핑 변수 넷을 **함께** 받습니다. 구간만 지정하는 문이 따로 없으므로 창을
늘려 부릅니다. 오늘 기준으로 565일이면 2025-03-01까지 닿습니다.

```sh
docker exec s15p21e103-collector-batch-1 \
  python -m collector.batch_daily --only macro --days 565
```

## 비용과 조건

| 원천 | 부르는 횟수 | 주의 |
| --- | ---: | --- |
| 수출입은행 (`fx`) | 약 400 (창 안 영업일마다) | **하루 상한 1,000콜을 FR-003 소급·새벽 체인과 나눠 씁니다** |
| ECOS (`rate`) | 1 (계열 조회) | — |
| KIS (`oil`·`gold`) | 각 6 (1콜 100행) | 상시 수집기와 앱키를 공유합니다 |

**FR-003 소급이 끝난 뒤에 도는 것이 편합니다.** 지금은 그쪽이 하루 500콜을 쓰고 새벽 체인이
약 390콜을 써서 여유가 110콜뿐입니다. 이 명령 하나가 400콜이라 같은 날에 셋을 다 돌리면
넘칩니다.

`upsert`라 기존 행은 갱신되고 없던 날은 새로 들어갑니다. `03-correct.sql`이 지운 78행 중
창 안의 휴장일은 **다시 들어오지 않습니다** — 원천이 그날 값을 주지 않기 때문입니다.
그것이 애초에 지우는 근거였습니다.

## 확인

```sql
-- 반복이 사라졌는가
SELECT variable, obs_date, value FROM macro_daily
 WHERE obs_date BETWEEN DATE '2025-03-03' AND DATE '2025-03-07'
   AND variable IN ('rate','fx','oil','gold') ORDER BY 1, 2;

-- 휴장일 행이 다시 생기지 않았는가 (0이어야 한다)
WITH cal(variable, market) AS (VALUES ('rate','KR'),('fx','KR'),('oil','US'),('gold','US'))
SELECT count(*) FROM macro_daily m JOIN cal USING (variable)
  JOIN market_calendar c ON c.market = cal.market AND c.cal_date = m.obs_date
 WHERE NOT c.is_trading_day AND m.obs_date <> DATE '2025-12-31';
```
