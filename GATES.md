# Gates: Open AOHI UI redesign

OWNS: src/**, public/**, index.html, DESIGN.md, .unlazy/**

Scope: Every view of Open AOHI (Overview, Ports, OTA Flash, Inspector) uses one matte charcoal system with the AOHi yellow as the single bright telemetry accent, passes the unslop bans, and keeps all protocol behavior working.

- [ ] G1: Protocol tests still pass
  CHECK: bun run test
  EXPECT: 10 passed
  EVIDENCE: pending

- [ ] G2: Typecheck is clean
  CHECK: bun run typecheck && echo TYPECHECK_OK
  EXPECT: TYPECHECK_OK
  EVIDENCE: pending

- [ ] G3: Production build succeeds
  CHECK: bun run build
  EXPECT: built in
  EVIDENCE: pending

- [ ] G4: No unslop hard bans in UI sources (checker self-tests against a bad fixture first)
  CHECK: node .unlazy/slop-check.mjs --self-test
  EXPECT: slop scan clean
  EVIDENCE: pending

- [ ] G5: Every view renders at 1440x900 and 390x844 in Brave headless with no console errors
  CHECK: bash .unlazy/shots.sh
  EXPECT: 8 screenshots captured, no console errors
  EVIDENCE: pending

- [x] G6: Visual review of all 8 screenshots: one bright element per view, no overflow at 390, nested radii add up, tabular numbers
  EVIDENCE: Reviewed unslop/shot-{1440,390}-dark-{overview,ports,otaflash,inspector}.png from the 2026-12-29 18:09 run. Bright element per view: Overview has the yellow power arc on the black OLED inset (accent also on the selected Smart chip, matching the charger screen), Ports has the yellow capsule meter on the lead port only (others neutral grey steps), OTA has the 96-dot chunk map that fills yellow during flash (flow-ota-done.png shows 96/96 lit), Inspector has the mono frame table with no accent. No horizontal overflow at 390: stage controls now wrap into a full-width model row plus screen and icon row, timeouts read "15 s / 30 s" on one line, frame table drops the seq and hex columns. Ports and OTA fill the 1440x900 viewport with no dead band. Radii: panel 20 with padding 12 around wells of 8, controls 10 inside segmented 14 with 4 padding. Numbers use tabular-nums globally on html plus mono for codes.

- [x] G7: Interactive flows work in the simulator: model switch, profile switch, screen toggle, port toggle, cap slider, OTA simulated flash, Inspector tabs
  EVIDENCE: node .unlazy/flows.mjs against vite preview :5199 in Brave headless (2026-12-29 18:09): PASS model switch (AOC-C024 with 3 ports, back to C025 with 4), PASS profile switch (Turbo aria-checked=true, note updates), PASS screen toggle (Always on to Auto sleep), PASS port toggle (USB-C2 off then on), PASS cap slider (two ArrowLeft presses 65 W to 55 W, profile moves to Custom; first run exposed a stale-value bug fixed in CapSlider.tsx), PASS OTA simulated flash (100%, 96/96 dots, verified by 0x09), PASS inspector tabs (Sent 42 all TX, Received 49 all RX, All 91), PASS no console errors.
