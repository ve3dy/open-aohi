# Open AOHI

Local, account-free Web Bluetooth workbench for AOHi smart desktop chargers (`AOC-C025` 240W 3C1A, `AOC-C024` 170W 2C1A, and compatible BLE-control AOHi models).

Live app: [openaohi.pages.dev](https://openaohi.pages.dev)

![Open AOHI Overview](unslop/shot-1440-dark-overview.png)

## What it does

Open AOHI talks directly to your charger over Web Bluetooth using the reverse-engineered `55 AA` GATT protocol documented in [protocol_spec.md](protocol_spec.md). Everything runs in your browser with no cloud login, no backend, and no telemetry.

- **Power monitor (Overview):** Live total wattage, charger temperature, per-port power breakdown, and a rolling wattage sparkline.
- **Port control (Ports):** Switch charging profiles (`Smart`, `Turbo`, `Custom`), toggle individual USB-C and USB-A outputs, set Custom-mode per-port wattage caps, and toggle screen always-on.
- **OTA Flash (Firmware & UI):** Upload custom `190 x 190` `GIF89a` charging animations (`0x03`, automatic 4-byte Little-Endian additive checksum and 16-byte chunk alignment) directly to the charger over BLE, with built-in anti-brick file validation.
- **Protocol inspector (Inspector):** Live hex dump of every `TX` and `RX` `55 AA` frame with decoded summaries, direction filters, pause/resume, and one-click copy.
- **Built-in simulator:** Opens in simulated `AOC-C025` mode so you can explore every view, test controls, and run dry-run OTA transfers without hardware connected.

## Hardware verification status

Tested on real **AOHi AOC-C025 (240W 3C1A, BLE FW `0.1.4`, MCU `0.1.1`)** hardware:

| Feature | Status | Notes |
| --- | --- | --- |
| Device info & telemetry (`0x01`..`0x04`, `0x06`) | Verified on hardware | Handles empty idle `0x04` replies without wiping live telemetry |
| Controls (`0x05`: profiles, port switches, caps, screen) | Verified on protocol | Built from official app TLV captures |
| UI Animation OTA (`0x07` / `0x08` / `0x09`, type `0x03`) | Verified on hardware | Flashed and verified [phoenix-charging-190x190.gif](assets/animations/phoenix-charging-190x190.gif) (`235,247 B`, `0x09 = 0x01`) |
| MCU / BLE Module / PD Firmware OTA (`0x01`, `0x02`, `0x6F`..`0x7C`) | Experimental | Untested on hardware. Guarded with anti-brick validation and explicit risk confirmation |

## Anti-brick protections

Open AOHI enforces validation both in the UI (`OtaFlasherCard.tsx`) and inside `AohiClient.flashOta()` before a single `0x07 UPGRADE_START` byte leaves the browser:

- **UI Animation (`0x03`)** only accepts valid `190 x 190` `GIF89a` files with a proper `0x3B` trailer byte and a `1.5 MiB` safety ceiling (largest official AOHi animation observed is `1.12 MiB`).
- **Firmware targets (`MCU`, `MODULE`, `PD_*`)** hard-block GIF, PNG, JPEG, WebP, ZIP, PDF, HTML/JSON text, and out-of-range files so an animation or wrong file can never be flashed over executable firmware.
- **Safe transfer behavior:** Background telemetry polling and control writes are paused during OTA, `0x08` streaming paces automatically for Linux BlueZ (`55 ms/chunk`) and faster stacks (`18 ms/chunk`), and the `0x09` verification timeout scales with chunk count so large transfers never abort mid-drain.
- **Atomic GIF commit:** The charger only activates a UI animation after `0x09 UPGRADE_END` validates the 32-bit Little-Endian checksum (`0x01`). Cancelling or disconnecting mid-stream leaves the charger working on its existing animation.

## Custom charging animation example

The repo includes a ready-to-flash `190 x 190` charging animation verified on `AOC-C025`:

- [assets/animations/phoenix-charging-190x190.gif](assets/animations/phoenix-charging-190x190.gif) (`235 KiB`, 100 frames, `190 x 190` `GIF89a`)
- Generator script: [scripts/render_phoenix_animation.py](scripts/render_phoenix_animation.py)

To flash it:

1. Close or force-stop the official AOHi phone app so the charger is free to accept a BLE connection.
2. Open [openaohi.pages.dev](https://openaohi.pages.dev) (or your local dev server) in Chromium, Brave, or Edge.
3. Click **Connect BLE** and select your `AOC-C025` / `AOC-C024`.
4. Open **OTA Flash**, keep **UI Animation (.gif / .bin)** selected, drop `phoenix-charging-190x190.gif`, and click **Start flash**.

## Browser support

Web Bluetooth requires a secure context (HTTPS or `http://127.0.0.1`):

- **Desktop:** Chrome, Chromium, Brave, Edge on macOS, Windows, Linux, and ChromeOS. (On Linux, enable `chrome://flags/#enable-experimental-web-platform-features` if your browser hides Web Bluetooth.)
- **Mobile:** Chrome on Android, or Bluefy on iOS.
- Safari and Firefox do not implement Web Bluetooth (simulator mode still works in all browsers).

## Local development

Requires [Bun](https://bun.sh) (or Node 20+).

```bash
bun install
bun run dev
```

Verification commands:

```bash
bun run test       # Vitest protocol, live hardware frame, and anti-brick tests
bun run typecheck  # TypeScript check
bun run build      # Production static bundle in dist/
bun run lint:slop  # UI style and token checks
```

## Protocol documentation

See [protocol_spec.md](protocol_spec.md) for the full GATT UUIDs, `55 AA` framing, 26 dynamic telemetry TLV tags, mixed Big-Endian / Little-Endian OTA layout, and live `AOC-C025` capture notes.

## Disclaimer

Open AOHI is an independent open-source project and is not affiliated with AOHi. Flashing firmware (`MCU`, `MODULE`, `PD_*`) carries hardware risk and is performed at your own responsibility.
