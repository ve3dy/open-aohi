<div align="center">

<a href="https://github.com/ve3dy/open-aohi"><img src="public/icon.svg" alt="Open AOHI icon" width="64" /></a>

# Open AOHI

**Monitor, configure, and flash custom animations on AOHi smart chargers over Web Bluetooth.**

[![Open web app](https://img.shields.io/badge/Web%20app-openaohi.pages.dev-F5C400?style=flat-square&logo=cloudflarepages&logoColor=111214)](https://openaohi.pages.dev)
[![Hardware verified](https://img.shields.io/badge/Hardware-AOC--C025%20240W-1C1E22?style=flat-square)](protocol_spec.md)
[![Protocol](https://img.shields.io/badge/Protocol-55%20AA%20BLE%20GATT-1C1E22?style=flat-square)](protocol_spec.md)
[![Local only](https://img.shields.io/badge/Runtime-Zero%20cloud%20%C2%B7%20Web%20Bluetooth-1C1E22?style=flat-square)](#get-started)

Local, account-free Web Bluetooth workbench for AOHi smart desktop chargers. Read live per-port wattage and temperature, switch charging profiles, cap individual USB-C and USB-A outputs, flash custom `190 x 190` `GIF89a` charging animations, and inspect raw `55 AA` GATT frames directly in your browser.

</div>

---

## Screenshots

| Power monitor | Port control |
| :---: | :---: |
| ![Power monitor showing live 240W telemetry](unslop/shot-1440-dark-overview.png) | ![Port control showing profiles and wattage caps](unslop/shot-1440-dark-ports.png) |

| OTA Flash | Protocol inspector |
| :---: | :---: |
| ![OTA Flash view with chunk progress map](unslop/shot-1440-dark-otaflash.png) | ![Protocol inspector showing live 55 AA hex frames](unslop/shot-1440-dark-inspector.png) |

---

## Supported hardware

Open AOHI adapts visible ports and power budgets automatically from device identity (`0x01`..`0x03`):

| Device | Ports | Protocol | Status |
| --- | --- | --- | --- |
| **AOHi AOC-C025 (240W)** | USB-C1, C2, C3, A1 | `55 AA` BLE GATT | Telemetry (`0x01`..`0x04`) and UI Animation OTA (`0x07`..`0x09`) verified on real hardware (`BLE 0.1.4`, `MCU 0.1.1`) |
| **AOHi AOC-C024 (170W)** | USB-C1, C2, A1 | `55 AA` BLE GATT | Shares the same `55 AA` protocol and `190 x 190` `GIF89a` animation canvas |
| **Other BLE AOHi models** *(such as AOC-P017)* | Auto-detected | `55 AA` BLE GATT | Compatible when the charger exposes the `07af27a5` / `00001234` GATT service |

> [!IMPORTANT]
> **Anti-brick protections:** Image validation runs both in `OtaFlasherCard.tsx` and inside `AohiClient.flashOta()` before a single `0x07 UPGRADE_START` byte leaves the browser.
> - **UI Animation (`0x03`)** only accepts valid `190 x 190` `GIF89a` files with a `0x3B` trailer byte and a `1.5 MiB` safety limit (the largest official AOHi animation is `1.12 MiB`). The charger only commits the animation after `0x09 UPGRADE_END` verifies the 4-byte Little-Endian checksum (`0x01`), so cancelling or disconnecting mid-transfer leaves the existing animation intact.
> - **Firmware targets (`MCU`, `MODULE`, `PD_*`)** are experimental and untested on real hardware. Open AOHI hard-blocks GIF, PNG, JPEG, WebP, ZIP, PDF, HTML/JSON text, and out-of-range files (`< 256 B` or `> 2 MiB`) and requires explicit confirmation before flashing.

---

## Custom charging animations

The repository includes a ready-to-flash `190 x 190` Phoenix charging animation verified on `AOC-C025` (`235,247 B` raw, `1,838` chunks, verified `0x09 = 0x01`):

| Preview (`190 x 190`) | Asset details |
| :---: | --- |
| <img src="assets/animations/phoenix-charging-190x190.gif" alt="Phoenix 190x190 charging animation" width="190" /> | **File:** [phoenix-charging-190x190.gif](assets/animations/phoenix-charging-190x190.gif)<br>**Format:** `GIF89a`, `190 x 190`, 100 frames, 256-color global palette, `235 KiB`<br>**Generator:** [render_phoenix_animation.py](scripts/render_phoenix_animation.py)<br>**Wire checksum:** Appended automatically by Open AOHI as a 4-byte LE additive sum |

---

## What it does

- **Power monitor:** Live total wattage arc, chassis temperature, active port count, per-port voltage/current/wattage bars, and a rolling load spectrum.
- **Port control:** Switch between `Smart`, `Turbo`, and `Custom` charging profiles, toggle individual USB-C and USB-A outputs, adjust per-port wattage caps, and toggle screen always-on.
- **OTA Flash:** Stream `190 x 190` `GIF89a` animations (`0x03`) or experimental firmware binaries (`0x01`, `0x02`, `0x6F`..`0x7C`) in 128-byte chunks with 16-byte zero padding, adaptive BLE pacing (`55 ms/chunk` on Linux BlueZ, `18 ms/chunk` on faster stacks), dynamic `0x09` timeouts, and automatic polling pause during transfers. The selected GIF plays in a charger-screen preview before you flash, and the last animation the charger verified stays on show for that model in this browser (the charger has no command to read its animation back).
- **Protocol inspector:** Inspect every `TX` and `RX` `55 AA` frame in real time with decoded TLV summaries, direction filters, pause/resume, and clipboard export.
- **Built-in simulator:** Start it from the connect page to explore every view, test controls, and run dry-run OTA transfers with sample `AOC-C025`, `AOC-C024`, or `AOC-P017` data, no hardware needed.

---

## Get started

### 1. Browser mode (Web Bluetooth)

1. Close or force-stop the vendor AOHi phone app so the charger is free to accept a BLE connection.
2. Open [openaohi.pages.dev](https://openaohi.pages.dev) in a Web Bluetooth browser.
3. Select **Connect BLE** and pair with your `AOC-C025` or `AOC-C024`.
4. To flash a custom animation, open **OTA Flash**, keep **UI Animation (.gif / .bin)** selected, drop `phoenix-charging-190x190.gif` (or your own `190 x 190` `GIF89a`), and select **Start flash**.

| Platform | Supported browsers |
| --- | --- |
| **macOS, Windows, ChromeOS** | Chrome, Chromium, Brave, Edge |
| **Linux** | Chrome, Chromium, Brave, Edge (enable `chrome://flags/#enable-experimental-web-platform-features` if Web Bluetooth is hidden) |
| **Android** | Chrome |
| **iOS** | Bluefy |

Safari and Firefox do not implement Web Bluetooth. Simulator mode still works in all browsers.

### 2. Run locally

Requires [Bun](https://bun.sh) (or Node 20+):

```bash
git clone https://github.com/ve3dy/open-aohi.git
cd open-aohi

bun install
bun run dev
```

<details>
<summary>Verification and build commands</summary>

```bash
bun run test       # Vitest protocol, live AOC-C025 captures, and anti-brick tests
bun run typecheck  # TypeScript strict check
bun run build      # Production static bundle in dist/
bun run lint:slop  # UI design-token and style scan
```

</details>

---

## Protocol reference

<details>
<summary>GATT characteristics and opcode summary</summary>

| Item | Value |
| --- | --- |
| Write characteristic | `07af27a5-9c22-11ea-9afe-02fcdc4e7412` (`WRITE_WITHOUT_RESPONSE`) |
| Notify characteristic | `00001234-0000-1000-8000-00805f9b34fb` (`NOTIFY`) |
| Framing | `55 AA <ver> <seq> <cmd> <status> <len_be16> <payload> <sum8>` |
| Control & telemetry opcodes | `0x01` Module info, `0x02` MCU info, `0x03` PD versions, `0x04` Dynamic info (26 TLV tags), `0x05` Control write, `0x06` Dynamic notify, `0x0A` Factory reset |
| OTA opcodes | `0x07` Upgrade start (`u8 type + u32_le size`), `0x08` Data (`u32_le offset + 128 B chunk padded to 16 B`, no RX ACK), `0x09` Verify (`0x01` = pass) |

</details>

Read the full reverse-engineered specification in [protocol_spec.md](protocol_spec.md).

---

## Disclaimer

Open AOHI is an independent open-source project and is not affiliated with or endorsed by AOHi. Flashing executable firmware targets (`MCU`, `MODULE`, `PD_*`) carries hardware risk and is performed at your own responsibility.
