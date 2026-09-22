"use client";

import { Search } from "lucide-react";
import { useId, useState } from "react";
import { Surface } from "@/components/ui/Surface";
import { MAX_USER_QUERY, MIN_USER_QUERY, useUserSuggest } from "@/lib/ranking";
import { useDebounced } from "@/lib/useDebounced";

/**
 * S8 유저 검색창 — 닉네임으로 사람을 찾는다 (FR-010·011).
 *
 * <p><b>왜 랭킹 화면에 검색이 필요한가.</b> 순위표는 이어 내리면 끝까지 닿지만(FR-002 개정
 * 2026-09-21) 상대가 몇 등인지 모르면 그 목록은 <b>훑는 수밖에 없다</b> — 200등을 찾으려고
 * 일곱 페이지를 내리는 것은 사람을 찾는 방법이 아니다.
 *
 * <h2>치는 동안과 고른 뒤를 나눈다</h2>
 *
 * <p><b>검색 API는 엔터에 한 번만 나간다</b>(오너 결정 2026-09-04). 검색 한 번이 서버에서
 * 순위표 전량을 읽으므로(`RankingService.search`) 글자마다 부를 수 없다. 대신 치는 동안에는
 * <b>이름만 돌려주는 가벼운 경로</b>를 디바운스해서 부르고(`/api/ranking/suggest`) 그 결과를
 * 목록으로 내민다. 고르면 그 이름으로 검색이 확정된다.
 *
 * <p>그래서 이 컴포넌트가 두 가지를 안다: <b>제안 목록의 열림·선택</b>(자기 것)과
 * <b>확정된 검색어</b>(호출부 것). 확정만 위로 올린다 — 무엇을 그릴지가 그 값에서 갈린다.
 *
 * <h2>목록은 레이아웃을 밀지 않는다</h2>
 *
 * <p>`absolute`로 띄운다. 예전에 입력칸 아래 안내 문구를 한 줄 뒀더니 나타날 때마다 아래 표가
 * 밀려 내려갔다(오너 지적). 목록은 그보다 훨씬 크므로 흐름에 넣으면 화면이 통째로 출렁인다.
 * z는 콘텐츠 층(20)이다 — 헤더(30)·다이얼로그(40) 아래다(`screens.md §3`).
 *
 * <h2>고르는 방법이 둘이다</h2>
 *
 * <p>키보드는 ↑↓로 옮기고 엔터로 고른다(`aria-activedescendant` — 포커스는 입력칸에 남는다).
 * 마우스는 눌러서 고른다. `onMouseDown`에서 기본 동작을 막는 이유: 클릭이 완성되기 전에
 * blur가 먼저 나서 목록이 닫히면 <b>누른 항목이 사라진 뒤 클릭이 도착한다.</b>
 */
export function UserSearchBox({
  value,
  onChange,
  onSubmit,
  enabled = true,
}: {
  /** 입력칸의 값. 확정 전이라 아직 검색어가 아니다 */
  value: string;
  onChange: (value: string) => void;
  /** 확정된 검색어 — 엔터 또는 제안 선택. 앞뒤 공백은 여기서 다듬어 넘긴다 */
  onSubmit: (term: string) => void;
  /** 닉네임까지 확정된 사용자인가 — 아니면 제안을 부르지 않는다(AGENTS.md §4) */
  enabled?: boolean;
}) {
  const listboxId = useId();
  const [open, setOpen] = useState(false);
  // -1 = 아무것도 고르지 않음. 그때 엔터는 "친 글자 그대로" 검색한다.
  const [active, setActive] = useState(-1);

  const trimmed = value.trim();
  // 제안만 디바운스한다. 확정(엔터)은 기다릴 이유가 없다 — 사용자가 이미 끝났다고 말한 것이다.
  const { suggestions } = useUserSuggest(useDebounced(trimmed), open && enabled);
  const listOpen = open && suggestions.length > 0;
  const optionId = (index: number) => `${listboxId}-option-${index}`;

  function confirm(term: string) {
    const next = term.trim();
    setOpen(false);
    setActive(-1);
    if (next.length < MIN_USER_QUERY) return;   // 2자 미만은 검색이 아니다(useUserSearch와 같은 하한)
    onChange(next);
    onSubmit(next);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setOpen(false);
      setActive(-1);
      return;
    }
    if (!listOpen) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      // 목록 안에서만 돈다. 위쪽 끝에서 한 번 더 올리면 "아무것도 안 고름"으로 빠져나가,
      // 친 글자 그대로 검색하는 길이 키보드에서도 막히지 않는다.
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = active + step;
      setActive(next < -1 ? suggestions.length - 1 : next >= suggestions.length ? -1 : next);
    }
  }

  return (
    // `form` + `role="search"`는 랜드마크다. 제출은 엔터 하나로 들어온다.
    <form
      role="search"
      className="relative"
      onSubmit={(event) => {
        event.preventDefault();
        confirm(active >= 0 ? suggestions[active].nickname : value);
      }}
    >
      {/* 돋보기는 장식이다 — 입력의 접근 가능한 이름은 `aria-label`이 갖는다(AGENTS.md §6) */}
      <div className="glass flex items-center gap-2 rounded-full px-4">
        <Search aria-hidden className="size-4 shrink-0 text-ink-faint" />
        <input
          type="search"
          role="combobox"
          aria-label="유저 검색"
          aria-expanded={listOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? optionId(active) : undefined}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onKeyDown={onKeyDown}
          // 목록을 닫는 것은 blur의 몫이다. 다시 포커스하면 이미 친 글자에 대한 제안이 다시 뜬다.
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          placeholder="닉네임으로 유저 찾기"
          // 닉네임이 16자를 넘지 않으므로 더 긴 검색어는 붙여넣기도 막는다 — 서버는 400이다
          maxLength={MAX_USER_QUERY}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-sm outline-none"
        />
      </div>

      {listOpen && (
        // `glass`의 주인은 `Surface` 하나다(2026-09-04 리팩터링). 패딩만 `p-1`로 덮는다 —
        // 공용 사다리(p-4~p-8)는 카드용이고, 알약 목록 한 곳 때문에 단계를 늘리지 않는다.
        <Surface
          as="ul"
          radius="md"
          pad="none"
          id={listboxId}
          role="listbox"
          aria-label="닉네임 제안"
          className="absolute left-0 right-0 top-full z-20 mt-1 flex flex-col gap-0.5 p-1"
        >
          {suggestions.map((user, index) => (
            <li
              key={user.id}
              id={optionId(index)}
              role="option"
              aria-selected={index === active}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => confirm(user.nickname)}
              className={
                "cursor-pointer truncate rounded-full px-3 py-1.5 text-sm " +
                (index === active ? "bg-void-2 text-ink" : "text-ink-dim")
              }
            >
              {user.nickname}
            </li>
          ))}
        </Surface>
      )}
    </form>
  );
}
