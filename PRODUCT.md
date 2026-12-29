# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: Vite + TypeScript static Web Bluetooth web app (PWA-ready, zero-install across macOS, Windows, Linux, ChromeOS, and Android via Chromium Web Bluetooth and iOS via Bluefy, with a built-in simulated charger mode for offline testing)

## Users

Hardware-savvy desk users and enthusiasts who own an AOHi BLE smart charger (primarily the AOC-C025 240W 3C1A at a desk, plus AOC-C024 170W 2C1A and compatible BLE-control AOHi models) and want direct local control without installing or logging into the vendor's mobile app.

## Product Purpose

Provide a fast, lightweight, cross-platform local workbench to monitor live per-port power telemetry, configure charging modes and port power budgets, toggle ports and screen behavior, flash firmware or custom `.bin` UI animations over BLE, and inspect raw `55 AA` protocol frames.

## Positioning

Talks directly to the charger over Web Bluetooth using the exact reverse-engineered `55 AA` GATT protocol with zero cloud account, zero telemetry, and full protocol transparency (including automatic 4-byte Little-Endian checksum trailers for `.bin` UI animations and 16-byte chunk alignment for OTA transfers).

## Operating Context

Used primarily at a workstation desk alongside laptops, phones, and USB-C power-hungry gear, typically in a desktop browser window kept open while checking wattage, tuning Custom mode power caps, switching ports, or uploading a `.bin` animation or firmware file. Also usable on mobile Chromium or Bluefy when away from a desk.

## Capabilities and Constraints

- Direct Web Bluetooth connection to Write UUID `07af27a5-9c22-11ea-9afe-02fcdc4e7412` and Notify UUID `00001234-0000-1000-8000-00805f9b34fb`.
- Full BLE control command coverage (`0x01`..`0x0A`): module info, MCU info, PD port versions, live dynamic telemetry (26 TLV tags: mode, signed temperature, per-port V/A/W/target-W/switch, charging mode, capacity, keep-screen-on), control writes (`0x05`), unsolicited change notifications (`0x06`), OTA start/data/end (`0x07`/`0x08`/`0x09`), and factory reset (`0x0A`, guarded with explicit confirmation).
- Auto-adapts visible port layout (e.g. C1/C2/C3/A1 for AOC-C025 240W, C1/C2/A1 for AOC-C024 170W) from device info, defaulting to AOC-C025.
- OTA and `.bin` UI animation flasher supporting `GIF` (`0x03`, auto-appends 4-byte LE additive checksum), `MCU` (`0x02`), `MODULE` (`0x01`), and per-port `PD` (`0x6F`..`0x70`, `0x79`..`0x7C`), streaming 128-byte chunks with 16-byte zero padding, LE32 offsets, and up to 3 retries with 500 ms backoff.
- Built-in simulated charger mode (clearly labeled as synthetic demo data) so every control, telemetry chart, flasher progress flow, and raw `55 AA` hex log works offline or in browsers without physical hardware attached.
- Constraint: No client-side GIF-to-`.bin` encoder yet (`.bin` internal layout for AOC-C025 requires a captured sample or SPI-NOR dump). Uploader accepts raw `.bin` files and displays file size, computed LE32 checksum, and chunk plan clearly.
- Constraint: Must work as a static web build with no backend server required.

## Brand Commitments

- Product name: **Open AOHI** (confirmed by user).

## Evidence on Hand

- Reverse-engineered protocol specification in `protocol_spec.md`, derived from the AOHi Android app `com.i4season.desktop_charger` (Blutter disassembly of the Dart 3.14.0 AOT `libapp.so`) and the `community2` WebView assets.
- Hardware references: `AOC-C024` teardown (Cmsemicon BAT32G139 + Zbit ZB25Q256AWJG 32 MB flash) and the `AOC-C022` firmware reference in `atc1441/AOHi_280W_Charger_Hacking`.
- No real `.bin` UI animation file for `AOC-C025` is on hand yet; simulator mode provides a clearly labeled synthetic test payload option alongside real file upload.

## Product Principles

- Local-first and account-free: talk straight to the charger with zero cloud dependency.
- Protocol honesty: show exact electrical units (V, A, W, °C), real endianness/checksums, and raw `55 AA` frames when inspected without hiding errors.
- Guard destructive actions: factory reset and MCU/PD flashing require clear target verification and confirmation, while everyday controls (mode, port switches, power caps, screen-on) respond immediately.
- Desk-ready clarity: glanceable per-port wattage and thermal state first, configuration inline without modal detours, low-level tools one click away without cluttering daily use.

## Accessibility & Inclusion

WCAG 2.2 AA contrast, full keyboard operability for switches, sliders, mode selectors, and file uploads, clear focus indicators, tabular numerals for live electrical readouts, and `prefers-reduced-motion` support.
