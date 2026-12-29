# Open AOHI Design System

Before building or changing UI, read this file. Run `node .unlazy/slop-check.mjs` after any change to `src/**/*.tsx`, `src/**/*.css` or `index.html`.

## Direction

- **Thesis:** a matte charcoal instrument panel modelled on the AOHi Future AI charger itself: black OLED dial, charcoal housing, safety-yellow port frame. References: Nixtio "Dashboard UI" on Dribbble (rounded charcoal panels, capsule meters, dot matrices), 21ar/open-ui, evilcharts.
- **One bright element per view.** Connect (first load, until a charger or the simulator attaches): the white pill Connect charger button, no accent, nav hidden. Overview: the yellow power arc on the black OLED inset. Ports: the yellow capsule meter on the lead port only (other ports use neutral grey steps). OTA: the 96-dot chunk map filling yellow during a flash. Inspector: the mono frame table, no accent.
- Chrome (nav, headers, controls) stays neutral grey. Yellow never decorates chrome.

## Color (`src/styles/app.css`)

| Token | Dark | Role |
| --- | --- | --- |
| `--bg` | `#060606` | Page canvas |
| `--surface` | `#161618` | Panels |
| `--surface-raised` / `-hover` / `-active` | `#1f1f22` / `#27272b` / `#303035` | Controls, wells, selected nav pill |
| `--hairline` / `--hairline-strong` | white 7% / 14% | Dividers and control outlines |
| `--ink` / `--ink-secondary` / `--ink-muted` | `#f4f4f5` / `#a4a4ae` / `#8a8a94` | Text levels |
| `--accent` | `#f8c537` | The one bright element, selected charging mode, focus ring |
| `--danger` | `#f05252` | Firmware flash guard, factory reset, thermal warning |
| `--chart-mid` / `--chart-low` / `--track` | `#b9b9c1` / `#2c2c31` / `#242428` | Neutral chart series and empty tracks |
| `--oled` / `--oled-track` | `#000000` / `#1c1c1f` | Charger screen inset, black in both themes |

`[data-theme="light"]` remaps the neutrals and keeps `--accent` and `--oled`. No second accent hue, no gradients, no colored shadows.

## Typography

- Display: `Barlow Condensed` 500/600 for page titles and panel titles.
- UI: `DM Sans` 400 to 600.
- Codes and protocol bytes: `JetBrains Mono`.
- `font-variant-numeric: tabular-nums` is set on `html`, so every readout aligns.
- Weights stay within 400 to 600. No uppercase labels, no italics.

## Surfaces & spacing

- Radii nest (outer = inner + gap): panels use `--radius-panel` 20px and 20px padding. Wells and list rows inside a panel sit 12px from its edge with `--radius-inner` 8px. Segmented controls are 14px with 4px padding around `--radius-control` 10px items.
- Panels separate from the canvas by fill alone, no borders around panels and no cards inside cards.
- Self-hosted WOFF2 fonts in `src/assets/fonts/`, icons from `lucide-react` at stroke 1.6, no shipping rasters.

## Layout

- Max width 1440px. Breakpoints at 1180px, 820px and 480px.
- Ports and OTA fill a 1440x900 viewport with no dead band.
- At 390px: stage controls wrap to a full-width model row plus a screen and icon row, the frame table drops its seq and hex columns, nothing overflows horizontally.

## Motion

- One easing curve, `--ease: cubic-bezier(0.22, 1, 0.36, 1)`, on the power arc, meters and nav pill.
- No looping animation, no glow, no blur. `prefers-reduced-motion` disables transitions.

## Copy

- No emoji, no exclamation marks, no em dashes in UI strings.

## Verification

`bun run test`, `bun run typecheck`, `bun run build`, `node .unlazy/slop-check.mjs --self-test`, and `bash .unlazy/shots.sh` (Brave headless, every view at 1440x900 and 390x844). Gates live in `GATES.md`.
