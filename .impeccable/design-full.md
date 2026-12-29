---
name: Open AOHI
description: Matte charcoal instrument panel modeled on the AOHi Future AI smart charger.
colors:
  safety-yellow: "#f8c537"
  danger-red: "#f05252"
  canvas-obsidian: "#060606"
  charcoal-panel: "#161618"
  charcoal-raised: "#1f1f22"
  charcoal-hover: "#27272b"
  charcoal-active: "#303035"
  oled-black: "#000000"
  oled-track: "#1c1c1f"
  ink-primary: "#f4f4f5"
  ink-secondary: "#a4a4ae"
  ink-muted: "#8a8a94"
  ink-inverse: "#0a0a0b"
  chart-mid: "#b9b9c1"
  chart-low: "#2c2c31"
  track-muted: "#242428"
typography:
  display:
    fontFamily: "Barlow Condensed, DM Sans, system-ui, sans-serif"
    fontSize: "40px"
    fontWeight: 600
    lineHeight: 1
  title:
    fontFamily: "Barlow Condensed, DM Sans, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 500
    lineHeight: 1.1
  body:
    fontFamily: "DM Sans, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "DM Sans, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.45
  mono:
    fontFamily: "JetBrains Mono, ui-monospace, Menlo, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.45
rounded:
  inner: "8px"
  control: "10px"
  inset: "12px"
  nav: "14px"
  panel: "20px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  frame: "28px"
components:
  button-primary:
    backgroundColor: "{colors.ink-primary}"
    textColor: "{colors.ink-inverse}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    height: "36px"
    padding: "0 16px"
  button-primary-hover:
    backgroundColor: "{colors.ink-secondary}"
  button-secondary:
    backgroundColor: "{colors.charcoal-raised}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    height: "36px"
    padding: "0 16px"
  button-secondary-hover:
    backgroundColor: "{colors.charcoal-hover}"
  button-danger:
    backgroundColor: "{colors.charcoal-panel}"
    textColor: "{colors.danger-red}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    height: "36px"
    padding: "0 16px"
  nav-item:
    backgroundColor: "{colors.charcoal-panel}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    height: "36px"
    padding: "0 16px"
  nav-item-active:
    backgroundColor: "{colors.charcoal-active}"
    textColor: "{colors.ink-primary}"
  panel:
    backgroundColor: "{colors.charcoal-panel}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.panel}"
    padding: "20px"
  oled-inset:
    backgroundColor: "{colors.oled-black}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.inset}"
    padding: "16px"
  switch:
    backgroundColor: "{colors.track-muted}"
    rounded: "{rounded.pill}"
    width: "40px"
    height: "24px"
  switch-on:
    backgroundColor: "{colors.ink-primary}"
---

# Design System: Open AOHI

Before building or changing UI, read this file and `src/styles/app.css`. Run `node .unlazy/slop-check.mjs` after any change to `src/**/*.tsx`, `src/**/*.css`, or `index.html`.

## Overview

**Creative North Star: "Matte Charcoal Instrument Panel"**

Open AOHI models its interface on the AOHi Future AI charger sitting on the user's desk: a matte charcoal housing, a true black OLED inset, and a single safety-yellow accent drawn from the charger's port frame. Every screen behaves like a quiet bench instrument rather than a marketing dashboard, keeping telemetry scannable while hardware controls stay calm and neutral.

Visual references include the Nixtio "Dashboard UI" direction (rounded charcoal panels, capsule meters, dot matrices), 21ar/open-ui, and evilcharts. The system rejects multi-color decorative status badges, gradients, glowing blurs, bordered cards inside cards, and synthetic dashboard clutter.

**Key Characteristics:**
- Matte charcoal surfaces separated by tonal steps instead of panel borders
- A single safety-yellow focal element per view, never used on chrome or navigation
- True black OLED inset that stays black in both dark and light themes
- Tabular numeric readouts paired with condensed display titles and monospaced protocol bytes

## Colors

A dark neutral instrument palette anchored by one safety-yellow accent (`#f8c537`), with a light theme override (`[data-theme="light"]` in `src/styles/app.css`) that remaps neutrals while keeping the safety-yellow accent and black OLED inset unchanged.

### Primary
- **Safety Yellow** (`#f8c537`, `--accent`): The one bright element per view, selected charging mode outline, active BLE status pip, and text selection highlight.
- **Danger Red** (`#f05252`, `--danger`, light `#c81e1e`): Firmware flash anti-brick guards, factory reset actions, and thermal warnings only.

### Neutral
- **Canvas Obsidian** (`#060606`, `--bg`, light `#ececef`): Root page backdrop behind all panels.
- **Charcoal Panel** (`#161618`, `--surface`, light `#ffffff`): Primary panel and navigation track surface.
- **Charcoal Raised / Hover / Active** (`#1f1f22` / `#27272b` / `#303035`, `--surface-raised` / `-hover` / `-active`): Controls, recessed wells, button hover fills, and selected navigation pills.
- **OLED Black & Track** (`#000000` / `#1c1c1f`, `--oled` / `--oled-track`): Recessed charger-screen preview and gauge track, black in every theme.
- **Ink Primary / Secondary / Muted / Inverse** (`#f4f4f5` / `#a4a4ae` / `#8a8a94` / `#0a0a0b`): Four-step text hierarchy plus inverse labels on high-contrast primary pills.
- **Chart Mid / Chart Low / Track Muted** (`#b9b9c1` / `#2c2c31` / `#242428`): Neutral chart series, secondary capsule fills, and empty slider or switch tracks.
- **Hairline / Hairline Strong** (`rgba(255, 255, 255, 0.07)` / `0.14`): Table dividers and quiet control rules.

### Named Rules
**The One Bright Element Rule.** Each view carries at most one bright focal element while navigation, headers, and controls stay neutral grey. Connect uses the white Connect charger button with no yellow accent. Overview uses the yellow power arc on the black OLED inset. Ports uses the yellow capsule meter on the lead port only. OTA uses the 96-dot chunk map filling yellow during a flash. Inspector uses the mono frame table with no accent.

## Typography

**Display / Body / Label-Mono Fonts:** Self-hosted WOFF2 files in `src/assets/fonts/` provide `Barlow Condensed` (500, 600) for compact hardware titles, `DM Sans` (400 to 600) for interface controls and prose, and `JetBrains Mono` for `55 AA` protocol bytes and firmware offsets. Global `font-variant-numeric: tabular-nums` on `html` keeps live wattage, voltage, and current columns aligned without horizontal jitter.

### Hierarchy
- **Display** (`Barlow Condensed`, 600, 40px, line-height 1): Page-level stage titles (`.stage-title`).
- **Title** (`Barlow Condensed`, 500, 22px, line-height 1.1): Panel headers (`.panel-title`) and dropzone headings.
- **Body** (`DM Sans`, 400, 14px, line-height 1.45): Default interface text and helper notes.
- **Label** (`DM Sans`, 500, 13px, line-height 1.45): Navigation items, buttons, segmented controls, and compact 12px metadata.
- **Mono** (`JetBrains Mono`, 400, 12px, line-height 1.45): Raw hex frames, opcodes, model identifiers, and byte counts.

## Layout

The application shell (`.app-frame`) caps at 1440px wide with 20px top padding, 28px horizontal and bottom padding, and a 20px vertical rhythm between the top bar and main stage. Ports and OTA views expand to fill a 1440x900 desktop viewport without a dead bottom band.

- **1180px breakpoint:** Multi-column Overview, OTA, and Inspector grids collapse to a single column.
- **820px breakpoint:** Shell padding tightens to 16px, top bar wraps navigation to a second row, and controls compact cleanly.
- **480px and 390px phone widths:** Stage controls stack into a full-width model row above a screen and icon row, and the protocol frame table hides its sequence and hex columns so nothing overflows horizontally.

## Elevation & Depth

Open AOHI uses flat tonal layering with no drop shadows, no glows, and no backdrop blur. Depth comes purely from surface step contrast (`#060606` canvas, `#161618` panel, `#1f1f22` raised control, `#000000` OLED inset).

- **Shadow Vocabulary:** No ambient drop shadows. The active navigation pill uses a crisp top edge highlight (`inset 0 1px 0 rgba(255, 255, 255, 0.06)`), danger buttons use a 1px inset outline (`inset 0 0 0 1px var(--danger)`), and selected OLED mode chips use a 1px accent inset (`inset 0 0 0 1px var(--accent)`).
- **Motion:** One easing curve (`--ease: cubic-bezier(0.22, 1, 0.36, 1)`) drives 160ms control transitions and the 480ms OLED gauge arc update. `prefers-reduced-motion: reduce` collapses transitions to 1ms.

## Shapes

**The Concentric Radii Rule.** Corner radii nest strictly so outer radius equals inner radius plus padding gap.

- Panels use `--radius-panel` (`20px`) with 20px padding.
- Recessed wells (`.well`) sit 12px from the panel edge (`margin-inline: -8px`) with `--radius-inner` (`8px`).
- The OLED inset inside `.display-panel` (8px padding) uses `12px` radius (`20px - 8px`).
- Top navigation and segmented tracks use `14px` radius with 4px padding around `--radius-control` (`10px`) items.
- Switches (`12px` radius on 24px height), capsule meters (`16px` radius on 32px width), and circular brand marks (`50%`) use full pill geometry.

## Components

Icons come from `lucide-react` at stroke width 1.6 with no shipping raster assets.

- **Buttons (`.btn`, `.btn-primary`, `.btn-danger`, `.icon-btn`):** Compact 36px high instrument actions with 10px corners and 0 16px padding (`32px` height and `8px` radius on `.btn-sm`). Primary buttons use high-contrast inverse fill (`--ink` background, `--ink-inverse` text, hovering to `--ink-secondary`). Secondary buttons use `--surface-raised` hovering to `--surface-hover`. Danger buttons stay transparent with a 1px `--danger` inset stroke. Disabled buttons drop to 0.4 opacity. Focus uses a 2px `--ink` outline offset by 2px.
- **Navigation & Segmented Controls (`.top-nav`, `.nav-item`, `.segmented`, `.seg-btn`):** Rounded 14px charcoal trays with 4px inset padding holding 36px neutral buttons (`10px` radius). Hover shifts label color from `--ink-secondary` to `--ink`. Active state (`aria-current="page"` or `aria-checked="true"`) fills with `--surface-active` and a subtle top hairline inset.
- **Panels & Recessed Wells (`.panel`, `.well`, `.notice`):** Borderless 20px-radius `--surface` blocks with 20px padding and 20px internal gap. Never nest a bordered card inside a panel. Inline recessed areas use `.well` (`8px` radius, `--surface-raised` fill).
- **OLED Power Dial & Mode Chips (`.display-panel`, `.oled`, `.gauge`, `.oled-mode`):** Signature hardware replica. A pure black (`#000000`) 12px-radius inset inside an 8px-padded panel houses a 236px max-width semicircular SVG arc (`stroke-width: 10`, `--oled-track` base, `--accent` active fill), centered 40px tabular readout, and 28px mode chips (`4px` radius, `--oled-track` fill, 1px `--accent` inset border when selected).
- **Switches & Cap Sliders (`.switch`, `.cap-slider`):** Hardware output toggles are 40x24px pills (`--track` off with `--ink-muted` 16px thumb, `--ink` on with translated `--ink-inverse` thumb). Per-port power cap sliders use a 4px `--track` bar and 16px circular `--ink` thumb.
- **OTA Target Picker, Dropzone & 96-Dot Chunk Map (`.target-option`, `.dropzone`, `.chunk-map`):** Target rows are 48px high (`8px` radius) with custom circular radio rings. The dropzone fills the image column with `--surface-raised` and previews selected or last-verified `190 x 190` GIFs inside a 228px black square. Transfer progress renders as a 24x4 grid of 96 dots filling `--accent` as chunks stream.

## Do's and Don'ts

### Do:
- **Do** keep navigation, headers, and standard controls neutral grey so only one bright element anchors each view.
- **Do** keep font weights between 400 and 600 and preserve global `tabular-nums` on all numeric telemetry.
- **Do** match nested corner radii mathematically (`outer = inner + gap`) and separate panels with tonal fill alone.
- **Do** keep the charger OLED inset pure `#000000` in both dark and light themes.

### Don't:
- **Don't** add gradients, glows, colored shadows, or second decorative accent hues.
- **Don't** nest bordered cards inside panels or add borders around `.panel` containers.
- **Don't** use uppercase tracked labels, italics, emoji, exclamation marks, or em dashes in UI copy.
- **Don't** add looping CSS animations or bypass `prefers-reduced-motion`.

## Verification

`bun run test`, `bun run typecheck`, `bun run build`, `node .unlazy/slop-check.mjs --self-test`, and `bash .unlazy/shots.sh` (Brave headless, every view at 1440x900 and 390x844). Acceptance gates live in `GATES.md`.
