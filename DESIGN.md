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

<!-- impeccable:design-map -->
Name: Open AOHI
Colors: primary: safety-yellow #f8c537; neutral: canvas-obsidian #060606; primary: danger-red #f05252; neutral: charcoal-panel #161618; neutral: charcoal-raised #1f1f22 (+11 more in the sidecar)
Fonts: Barlow Condensed (display, title); DM Sans (body, label); JetBrains Mono (mono)
Type sizes: display 40px, title 22px, body 14px, label 13px, mono 12px
Spacing: xs 4px, sm 8px, md 12px, lg 16px, xl 20px, frame 28px
Radius: inner 8px, control 10px, inset 12px, nav 14px, panel 20px, pill 9999px
North Star: "Matte Charcoal Instrument Panel"
Rules:
- The One Bright Element Rule. Each view carries at most one bright focal element while navigation, headers, and controls stay neutral grey.
- The Concentric Radii Rule. Corner radii nest strictly so outer radius equals inner radius plus padding gap.
Elevation:
- Shadow Vocabulary: No ambient drop shadows.
- Motion: One easing curve (--ease: cubic-bezier(0.22, 1, 0.36, 1)) drives 160ms control transitions and the 480ms OLED gauge arc update.
Don't:
- Don't add gradients, glows, colored shadows, or second decorative accent hues.
- Don't nest bordered cards inside panels or add borders around `.panel` containers.
- Don't use uppercase tracked labels, italics, emoji, exclamation marks, or em dashes in UI copy.
- Don't add looping CSS animations or bypass `prefers-reduced-motion`.
Do:
- Do keep navigation, headers, and standard controls neutral grey so only one bright element anchors each view.
- Do keep font weights between 400 and 600 and preserve global `tabular-nums` on all numeric telemetry.
- Do match nested corner radii mathematically (`outer = inner + gap`) and separate panels with tonal fill alone.
- Do keep the charger OLED inset pure `#000000` in both dark and light themes.
Components (6): Primary Button, Secondary Button, Danger Button, Top Navigation Bar, Port Toggle Switch, OLED Power Dial
Map: src/styles/app.css
Map: index.html
Map: src/assets/fonts/
Map: GATES.md
Full: .impeccable/design-full.md (read a section when you need its detail)
