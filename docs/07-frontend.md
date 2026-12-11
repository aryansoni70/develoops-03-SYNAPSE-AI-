# 07 · Frontend

## Sources and licences

| Source | What we take | Licence and rule |
|---|---|---|
| **nao** — `https://github.com/getnao/nao`, pin commit `8cab258e1eec31a4ffe41aebfa1e56bdc87680cc` | The **light theme** tokens (exact), fonts (Geist, Geist Mono), radii, chart palette, the chat + side-panel layout, the story/brief interaction pattern, chart spec shape, tool-call row style | Apache-2.0. Keep a header comment on every copied or adapted file: `Source: getnao/nao <path> @ 8cab258… · Copyright 2025 nao Labs · Apache-2.0 · see /licenses/NAO-APACHE-2.0.txt`. **Never copy files marked `/* @license Enterprise */`** (backoffice, branding, SSO, licence, member budget). Do not copy nao's logo or the Borna font files (separate licence) |
| **Aceraa** — `D:\samx\aceraa-core\apps\web` (the user's own project) | Component set (`components/ui`, `components/shell`, `components/feedback`), chat components, SSE client, feature-folder structure, frontend rules | Own code. Aceraa already carries nao attribution in `src/app/globals.css`, `src/app/layout.tsx`, `src/app/styles.animations.css`; keep those headers when copying |

Copy `D:\samx\aceraa-core\licenses\NAO-APACHE-2.0.txt` and `GEIST-OFL-1.1.txt` to `licenses/` at the repo root.

## UI reference video (the visual target)

`docs/reference/ui-walkthrough.mp4`: 90 s, 1920×1080, 60 fps, supplied by the user. It shows how the product must look and move. The UI must match it **exactly**, including small details: spacing, font sizes and weights, icon sizes, borders, radii, hover and focus states, how step rows expand, how cards and the side panel open, transitions, empty states, the composer, chips and toggles. The file is gitignored (too large for GitHub); it exists on this machine only.

How to study it (frames to a temp folder **outside the repo**):

```sh
FF="/c/Users/z book/AppData/Local/Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe/ffmpeg-9.0.2-full_build/bin/ffmpeg"
OUT="$TEMP/ui-frames"; mkdir -p "$OUT"
"$FF" -i docs/reference/ui-walkthrough.mp4 -vf fps=1 "$OUT/f_%03d.png"                    # 1 frame per second: layout
"$FF" -i docs/reference/ui-walkthrough.mp4 -vf "select='gt(scene,0.08)'" -vsync vfr "$OUT/scene_%03d.png"   # every visible change: interactions
```

1. Go through every frame. In PROGRESS.md write a **UI inventory**: each screen, panel, component and state seen, with the timestamp.
2. For each item, note the measurable details (padding, gap, font size/weight, colour token, radius, icon size) and which nao/Aceraa component it maps to.
3. When a screen is built, take a Playwright screenshot at 1920×1080 of the same state and compare it side by side with the matching frame. Fix differences until they match. Record each comparison (frame timestamp ↔ screenshot path ↔ remaining differences) in PROGRESS.md.
4. Where the video and these docs disagree on looks, the video wins. Where they disagree on behaviour or data rules, the docs win.

## Stack (match Aceraa's `apps/web/package.json` versions)

Next.js 16 App Router, React 19, **Tailwind CSS v4** (`@tailwindcss/postcss`, `tw-animate-css`), `radix-ui`, `class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react`, `sonner` (toasts), `@tanstack/react-query`, `zustand` (UI state only), `react-markdown` + `remark-gfm`, `zod`. Charts: **`recharts@2.15.4`** (nao's version). The current prototype's `app/globals.css` and `components/Desk.tsx` are replaced.

## Theme: nao light, exact

`apps/web/app/globals.css` = Aceraa's `globals.css` structure (imports, `@theme inline` mappings, Aceraa aliases, type scale, motion roles, radii) with the token block **replaced by nao's light `:root`** below (from `apps/frontend/src/styles.css` at the pinned commit). Remove the `.dark` block, the dark pre-paint script in `layout.tsx`, and set `colorScheme: "light"` and `themeColor: "oklch(1 0 0)"` in the viewport.

```css
:root {
  color-scheme: light;
  --radius: 0.625rem;
  --background: oklch(1 0 0);
  --panel: oklch(0.98 0 0);
  --foreground: oklch(0 0 0 / 0.85);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0 0 0 / 0.85);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.129 0.042 264.695);
  --primary: oklch(0.5077 0.281 277.89);
  --primary-muted: oklch(0.721 0.157 290.2);
  --primary-foreground: oklch(0.984 0.003 247.858);
  --secondary: oklch(0.94 0 0);
  --secondary-foreground: oklch(0.208 0.042 265.755);
  --muted: oklch(0.94 0 0);
  --muted-foreground: oklch(0 0 0 / 50%);
  --accent: oklch(0.94 0 0);
  --accent-foreground: oklch(0 0 0 / 0.85);
  --destructive: oklch(0.577 0.245 27.325);
  --border: oklch(0 0 0 / 0.1);
  --input: oklch(0 0 0 / 0.1);
  --ring: oklch(0 0 0 / 0.2);
  --violet: oklch(0.5077 0.281 277.89);

  --gradient-brand: linear-gradient(180deg, #522bff 0%, #6441ff 100%);
  --gradient-brand-hover: linear-gradient(180deg, #6441ff 0%, #7858ff 100%);
  --gradient-brand-border: linear-gradient(180deg, #522bff 0%, #3c1bcd 50.48%, #a591ff 100%);

  --chart-1: oklch(0.398 0.07 227.392);
  --chart-2: oklch(0.646 0.222 41.116);
  --chart-3: oklch(0.6 0.118 184.704);
  --chart-4: oklch(0.828 0.189 84.429);
  --chart-5: oklch(0.769 0.188 70.08);
  --chart-6: oklch(0.704 0.191 22.216);
  --chart-7: oklch(0.58 0.22 295);
  --chart-8: oklch(0.52 0.18 265);
  --chart-9: oklch(0.62 0.18 145);
  --chart-10: oklch(0.65 0.19 335);
  --chart-11: oklch(0.68 0.15 210);
  --chart-12: oklch(0.6 0.15 115);

  --sidebar: oklch(0.99 0 0);
  --sidebar-foreground: oklch(0.129 0.042 264.695);
  --sidebar-primary: oklch(0.208 0.042 265.755);
  --sidebar-primary-foreground: oklch(0.984 0.003 247.858);
  --sidebar-accent: oklch(0.94 0 0);
  --sidebar-accent-foreground: oklch(0.208 0.042 265.755);
  --sidebar-border: oklch(0 0 0 / 0.1);
  --sidebar-ring: oklch(0 0 0 / 0.2);
}
```

Keep Aceraa's alias block after it (`--surface: var(--panel)`, `--accent-soft: color-mix(in oklab, var(--primary) 14%, transparent)`, `--success: #3fb27f`, `--warning: #e5a33b`, the `--type-*` scale, `--motion-*`, sidebar widths) and the nao base rules (`svg.lucide { overflow: visible }`, thin scrollbars with `--border`, `#recharts_measurement_span { line-height: normal }`, `code` style). Status colours for our domain: covered = `--success`, at risk = `--destructive`, late = `--warning`, locked = `--primary`.

Fonts: `Geist` and `Geist_Mono` from `next/font/google` as in Aceraa's `layout.tsx` (`--font-geist`, `--font-geist-mono`). Type scale (Aceraa): micro 10, label 11, caption 12, body-sm 13, **body 14**, body-lg 15, title 16, heading 20, display 28 px. Base radius 10 px.

Primary actions (Send, Approve) use `--primary`; the composer focus ring uses `--gradient-brand-border` like nao's input.

## Layout

The workspace copies the nao chat + story layout from the reference screenshot:

```
┌──┬───────────────────────────────┬──────────────────────────────────────────────┐
│◆ │ Central Cable pause   ⓘ Share │ ✕  Supplier pause · Rau & Vijay   ● Live  ⤴ │
│＋│                     Library ▾ │ ┌ Date range ─────┐ ┌ Location ──┐ ┌ Tier ─┐ │
│⌕ │        ┌──────────────────┐   │ │ 25–31 Mar 2027  │ │ All shops ▾│ │ All ▾ │ │
│▣ │        │ What breaks first?│   │ └─────────────────┘ └────────────┘ └───────┘ │
│☰ │        └──────────────────┘   │ Overview  Orders  Options  Plans  Activity   │
│🔔│ › Checked stock · 3 locations │ ───────────────────────────────────────────  │
│  │ › Compared 5 plans            │ Disruption impact                            │
│  │ › Thought                     │ 3 orders at risk from 26 Mar 12:00; Rahul    │
│  │ ┌───────────────────────────┐ │ Industries (strategic) breaks first.         │
│  │ │▤ Plan · Customer priority ↗│ │ At risk   Units short  First breach  Budget  │
│  │ │  Saves 3 of 3 · ₹720       │ │   3          24       26 Mar 12:00   ₹1200   │
│  │ └───────────────────────────┘ │ Stock vs promised · Rau                      │
│  │ PU-216 for Rahul Industries   │  ▇▇ ▇▇ ▁▁ ▁▁ ▇▇▇  ── cumulative demand      │
│  │ breaks first …                │  ┊due 216  ┊due 218                          │
│  │ 👍 👎 ⧉ ⋯                       │                                   ↻ Replay  │
│  │ ┌───────────────────────────┐ │                                              │
│  │ │Ask about the disruption…  │ │                                              │
│Av│ │✳ DeepSeek V4 Pro ▾   ＋ 🎙 ➤│ │                                              │
└──┴─┴───────────────────────────┴─┴──────────────────────────────────────────────┘
 rail 52px   chat 420–520px (resizable)     brief panel (flex, min 560px)
```

- **Rail** (Aceraa `app-sidebar.tsx` collapsed to `--sidebar-rail-width`, nao icon set): logo, New chat, Search, Briefs (library), Data, Tasks, Inbox bell with unread count, user avatar menu (sign out, switch user).
- **Chat panel** on `--background`, brief panel on `--background` with cards on `--panel`; 1 px `--border` between panels; resizable with nao's `ui/resizable.tsx` pattern.
- **Phone:** the brief becomes a full-screen sheet opened from a reference card or the "Brief" button; the rail becomes a bottom bar.
- Staff roles land on `/inbox` with the same rail (fewer items).

## Components

### Copy from Aceraa (`D:\samx\aceraa-core\apps\web\src`)

| Source | Use |
|---|---|
| `components/ui/*` (accordion, alert-dialog, badge, button, card, checkbox, choice-option, dialog, dropdown-menu, input, label, popover, progress, relative-time, select, separator, skeleton, spinner, switch, tabs, text-shimmer, tooltip) | Primitives. Tokens make them light automatically |
| `components/shell/*` (app-shell, app-sidebar, navigation, page, sidebar-nav-item, user-menu, search-dialog) | Rail, `PageContainer`, `PageHeader`. Replace navigation items; drop `study-plan-promo` |
| `components/feedback/states.tsx` | `EmptyState`, `ErrorState`, loading skeletons |
| `features/chat/components/chat-workspace.tsx`, `chat-message.tsx`, `chat-composer.tsx`, `chat-input-animated-border.tsx`, `thinking-steps.tsx`, `ask-user-card.tsx`, `conversation-browser.tsx`, `new-chat-home.tsx` | Chat UI. `ask-user-card` → `clarification-card`; `thinking-steps` renders step + tool rows |
| `features/chat/hooks/use-chat-stream.ts`, `use-stick-to-bottom.ts`; `features/chat/lib/to-display-message.ts` | Streaming state, auto-scroll, message → display parts (with tests) |
| `features/notifications/hooks/use-background-events.ts` | Pattern only; we poll instead of EventSource |
| `features/observability/components/observe-view.tsx` | `/runs` page |
| `lib/streaming/*`, `lib/utils/cn.ts`, `lib/utils/format-time.ts` | As is |
| `app/styles.animations.css`, `app/providers.tsx` | Motion utilities (keep `prefers-reduced-motion`), QueryClient + Toaster providers |

Drop learning-specific parts (KaTeX, math, question cards, concept maps, voice input unless trivial).

### Build new (in nao's visual language)

| Component | Notes |
|---|---|
| `features/brief/brief-panel.tsx` | Header, filter bar, tabs, Live toggle, Replay. Filters write to URL search params |
| `features/brief/kpi-tiles.tsx` | Big number + label, like nao's "Revenue YTD $4.57M" |
| `features/brief/stock-timeline-chart.tsx` | Recharts `ComposedChart`: bars = stock on hand (`--chart-8`/`--primary`), line = cumulative promised (`--chart-2`), `ReferenceLine` per due time, red `ReferenceArea` where short, right axis for cumulative like nao's mixed chart |
| `features/chat/components/tool-chart.tsx` | Renders a `chart` part from its spec (port nao's `display-chart.tsx` behaviour: series toggles, value formats; simplified) |
| `features/chat/components/reference-card.tsx` | nao story reference card: thumbnail, title, "Created · v1", ↗ opens the brief or plan |
| `features/recommendations/recommendation-card.tsx` | [08](08-approvals-and-notifications.md#the-recommendation-card) |
| `features/recommendations/plan-compare.tsx` | Plans tab: columns per strategy + trade-off strip |
| `features/orders/orders-table.tsx`, `features/options/options-table.tsx` | Inline edit (deadline, ETA, capacity, cost, lock) with optimistic update and rollback toast |
| `features/inbox/*`, `features/tasks/task-board.tsx`, `features/outbox/*`, `features/data/*`, `features/import/*`, `features/settings/priority-weights.tsx` | As in [02](02-product-spec.md) |

## Interaction details that make it feel like nao

- Assistant steps appear live as rows with a chevron and a short label (`text-shimmer` while running), collapse when done.
- A chart or plan the agent makes appears as a reference card in chat **and** opens in the brief panel; editing filters in the panel never re-asks the model.
- `Live` toggle: when on, the brief refetches on every data change (TanStack Query invalidation after any mutation) and animates numbers.
- Thumbs up/down on a reply stores a `feedback` part; shown on `/runs`.
- Suggestion chips under the last reply (from `suggest_follow_ups`).
- Toasts (`sonner`) for every mutation result; inline errors for validation.

## Frontend rules (from Aceraa `apps/web/AGENTS.md`, adapted)

1. Server Components by default; pages prefetch with a server QueryClient and hydrate client views.
2. TanStack Query owns server data, Zustand owns UI state only, URL params own filters.
3. Query keys live in each feature's `*Keys` object; mutations invalidate the brief, orders, options and recommendations keys.
4. Chat streaming uses `streamChatMessage` (fetch POST + SSE parser + zod validation), never `EventSource` for POST.
5. No hand-written colours where a token exists. Every list has loading, empty and error states. Check desktop and phone widths.
6. Files kebab-case, components PascalCase, hooks `use-*.ts`. No `utils.ts` grab-bags.
