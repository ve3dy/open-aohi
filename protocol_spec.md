# AOHi Smart Charger BLE Control & OTA / UI Animation Protocol

Reverse engineered from the AOHi Android app (`com.i4season.desktop_charger`, Huawei AppGallery `C117296325`, Dart 3.14.0 AOT `libapp.so` via Blutter) and the `community2` WebView frontend (`https://iotservice.iaohi.com/iot1/static/community2/`), cross-checked against public hardware teardowns (`AOC-C024`) and `atc1441/AOHi_280W_Charger_Hacking` (`AOC-C022`).

## 1. Supported Models & Transport Split

The app (`IOTDeviceModelType` and `community2/assets/index.js`) maps models across two transports:

| Model | Marketing Name | Transport | Firmware / UI Asset Upload Path |
| --- | --- | --- | --- |
| `AOC-C022` | 280W Charging Station | Wi-Fi (MQTT) + BLE provisioning | MQTT `SendAssetsCommand` (cmd `13`) with HTTP URL |
| `AOC-C024` | 170W Smart Charger | BLE Control | Direct BLE OTA (`0x07` / `0x08` / `0x09`) |
| `AOC-C025` | 240W Smart Charger | BLE Control | Direct BLE OTA (`0x07` / `0x08` / `0x09`) |
| `AOC-P017` | 170W Smart 2in1 Charger | BLE Control | Direct BLE OTA (`0x07` / `0x08` / `0x09`) |
| (enum) | 100W Smart 2in1 Charger, 310W Smart Powerbank, 170W Smart Car Charger | BLE Control | Same `BleDeviceController` stack |

## 2. BLE GATT Characteristics (`bluetooth_connection.dart`)

`BluetoothConnection` discovers all GATT services on the connected peripheral and matches these characteristic UUIDs directly (without hardcoding a service UUID, though BK7231N/AOHi peripherals typically expose them under `0000ffff-0000-1000-8000-00805f9b34fb`):

| Role | UUID | Notes |
| --- | --- | --- |
| Write (App -> Device) | `07af27a5-9c22-11ea-9afe-02fcdc4e7412` | `withoutResponse = !props.write`, `allowLongWrite = props.write` |
| Notify (Device -> App) | `00001234-0000-1000-8000-00805f9b34fb` | Enable notifications via CCCD `00002902-0000-1000-8000-00805f9b34fb` |

## 3. Frame Wire Format (`ble_command_utils.dart`)

All BLE control frames (minimum 9 bytes) follow this exact layout:

| Offset | Size | Field | Value / Encoding |
| --- | --- | --- | --- |
| `0..1` | 2 B | Magic Header | `0x55 0xAA` |
| `2` | 1 B | Version / Dir | `0x00` for BLE control devices (`BleControlCommandUtils.buildFrame`) |
| `3` | 1 B | Sequence | Auto-incrementing `seq & 0xFF` per `encodeCommand` call |
| `4` | 1 B | Command ID | `BleControlCommand` (`0x01`..`0x0A`) |
| `5` | 1 B | Status / Error | `0x00` on TX. On RX: `0x00` = OK, non-zero = error (`0x01` = `none`, `0x05` = `overheating`) |
| `6..7` | 2 B | Payload Length | `N`, **16-bit Big-Endian** (`(N >> 8) & 0xFF`, `N & 0xFF`) |
| `8..8+N-1` | `N` B | Payload | Command-specific bytes or TLV list |
| `8+N` | 1 B | Checksum | `sum(frame[0 .. 7+N]) & 0xFF` (8-bit additive sum of all prior bytes, including `55 AA`) |

Note on `AOC-C022` Wi-Fi provisioning vs BLE control:
- BLE-control chargers (`AOC-C024`, `AOC-C025`, `AOC-P017`) set byte `2` to `0x00` and use **Big-Endian** length on both TX and RX (`parseFrame` calls `ByteUtils.byteToIntBigEndian([frame[6], frame[7]])`).
- Wi-Fi provisioning on `AOC-C022` (BK7231N) uses byte `2 = 0x01` (App -> Device) and `0x00` (Device -> App) with Little-Endian length on RX.

## 4. BLE Control Commands (`BleControlCommand`)

| Cmd | Enum Name | TX Payload | RX Payload / Event |
| --- | --- | --- | --- |
| `0x01` | `commandGetModuleInfo` | Empty | TLV list (`BleModuleInfoEvent`): `1` manufacturer, `2` model, `3` version, `4` SN (UTF-8), `5` MAC (raw bytes -> `XX:XX:...`) |
| `0x02` | `commandGetMcuInfo` | Empty | TLV list (`BleMcuInfoEvent`): `1` vendor, `2` model, `3` version (UTF-8) |
| `0x03` | `commandGetOtherInfo` | Empty | TLV list (`BleOtherInfoEvent`): `1` C1 PD ver, `2` C2 PD ver, `3` A1 PD ver, `4` C3 PD ver (UTF-8) |
| `0x04` | `commandGetDynamicInfo` | Empty | TLV list (`BleDynamicInfoEvent`, tags `0x01`..`0x1A`) |
| `0x05` | `commandControl` | TLV list | Empty ACK (`BleControlAckEvent`) |
| `0x06` | `commandDynamicChangeNotify` | (Device -> App) | Unsolicited notify (`BleDynamicChangeNotifyEvent`) |
| `0x07` | `commandUpgradeStart` | `[type (u8), totalSize (u32 LE)]` | Empty ACK (`BleUpgradeStartAckEvent`), 15 s timeout |
| `0x08` | `commandUpgradeData` | `[offset (u32 LE), chunk (16B-aligned)]` | `BleUpgradeDataAckEvent` |
| `0x09` | `commandUpgradeEnd` | Empty | `BleUpgradeEndEvent`: `payload[0] == 0x01` on success, 30 s timeout |
| `0x0A` | `commandFactoryReset` | Empty | Empty ACK (`BleFactoryResetAckEvent`) |

## 5. TLV Encoding & Tag Map (`0x04` / `0x05`)

Each TLV entry is encoded as `[Tag: 1B][Length: 1B][Value: Length B]`.
All 4-byte TLV integers (`ByteUtils.intToFourBytes` / `fourByteToInt`) are **32-bit Big-Endian**.

| Tag | Hex | Size / Type | Access | Field & Units |
| --- | --- | --- | --- | --- |
| 1 | `0x01` | 1 B `u8` | R/W | Charging profile (`BleSetModeCmd` / `switchMode`): `1` = `turbo`, `2` = `smart`, `3` = `custom` |
| 2 | `0x02` | 1 B `i8` | R | Internal temperature in °C (signed 8-bit) |
| 3 | `0x03` | 4 B `u32 BE` | R | Port C1 voltage (mV, app divides by `1000.0`) |
| 4 | `0x04` | 4 B `u32 BE` | R | Port C1 current (mA, app divides by `1000.0`) |
| 5 | `0x05` | 4 B `u32 BE` | R | Port C1 power (0.1 W, app divides by `10.0`) |
| 6 | `0x06` | 4 B `u32 BE` | R/W | Port C1 target power (0.1 W) |
| 7 | `0x07` | 1 B `u8` | R/W | Port C1 output switch (`0` = off, `1` = on) |
| 8 | `0x08` | 4 B `u32 BE` | R | Port C2 voltage (mV) |
| 9 | `0x09` | 4 B `u32 BE` | R | Port C2 current (mA) |
| 10 | `0x0A` | 4 B `u32 BE` | R | Port C2 power (0.1 W) |
| 11 | `0x0B` | 4 B `u32 BE` | R/W | Port C2 target power (0.1 W) |
| 12 | `0x0C` | 1 B `u8` | R/W | Port C2 output switch |
| 13 | `0x0D` | 4 B `u32 BE` | R | Port A1 voltage (mV) |
| 14 | `0x0E` | 4 B `u32 BE` | R | Port A1 current (mA) |
| 15 | `0x0F` | 4 B `u32 BE` | R | Port A1 power (0.1 W) |
| 16 | `0x10` | 4 B `u32 BE` | R/W | Port A1 target power (0.1 W) |
| 17 | `0x11` | 1 B `u8` | R/W | Port A1 output switch |
| 18 | `0x12` | 1 B `u8` | R/W | 2-in-1 power bank operating mode (`setChargingMode` / `buildControlChargingMode`): `0` = `powerBankMode`, `1` = `chargerMode` (power-bank models only; wall chargers such as `AOC-C025` omit it in `0x04` and reject it in `0x05` with status `0x02`) |
| 19 | `0x13` | 4 B `u32 BE` | R | Capacity total (denominator) |
| 20 | `0x14` | 4 B `u32 BE` | R | Capacity current (numerator) |
| 21 | `0x15` | 4 B `u32 BE` | R | Port C3 voltage (mV) |
| 22 | `0x16` | 4 B `u32 BE` | R | Port C3 current (mA) |
| 23 | `0x17` | 4 B `u32 BE` | R | Port C3 power (0.1 W) |
| 24 | `0x18` | 4 B `u32 BE` | R/W | Port C3 target power (0.1 W) |
| 25 | `0x19` | 1 B `u8` | R/W | Port C3 output switch |
| 26 | `0x1A` | 1 B `u8` | R/W | Keep screen on (`0` = off, `1` = on) |

## 6. Firmware & UI Animation (`gif`) BLE OTA Protocol (`ble_device_controller.dart`)

Watch out for mixed endianness: frame length and TLV ints are **Big-Endian**, while all OTA fields (size, offset, GIF trailer checksum) are **Little-Endian**.

### 6.1 `upgradeType` Byte Mapping (`BleUpgradeStartCmd`, cmd `0x07`)

| `fw_type` String | `FirmwareUpdateType` | `upgradeType` Byte |
| --- | --- | --- |
| `"MODULE"` | `module` | `0x01` |
| `"MCU"` | `mcu` | `0x02` |
| `"GIF"` (or unknown) | `gif` | `0x03` |
| `"PD_A1"` / `"PD_A2"` | `pd` | `0x6F` (111) / `0x70` (112) (`0x6E + portNum`) |
| `"PD_C1"`..`"PD_C4"` | `pd` | `0x79` (121)..`0x7C` (124) (`0x78 + portNum`) |
| `"PD"` (no port suffix) | `pd` | `0x03` fallback |

### 6.2 GIF / UI Animation `.bin` Trailer Checksum

Only when `FirmwareUpdateType == gif`, `_sendFirmwareUpdateData` computes a 32-bit unsigned byte sum over the downloaded `.bin` file (`_buildChecksum`) and appends it in **Little-Endian** before starting the transfer:

```python
checksum = sum(raw_bin) & 0xFFFFFFFF
send_data = raw_bin + checksum.to_bytes(4, "little")
```

For `mcu`, `module`, and `pd`, `send_data = raw_bin` (no appended checksum).

### 6.3 Transfer Sequence

1. **Begin (`0x07`)**:
   - Payload (5 B): `bytes([upgrade_type]) + len(send_data).to_bytes(4, "little")`.
   - Wait for `BleUpgradeStartAckEvent` (`cmd = 0x07`, `status = 0x00`). Live `AOC-C025` trace took **4.15 s** to erase flash for a 60 KiB GIF, so larger animations need a generous timeout (**45 s**).
2. **Stream Chunks (`0x08`)**:
   - Iterate `offset = 0, 128, 256, ...` (`0x80`-byte raw chunks).
   - Build packet (`_buildPacket`):
     ```python
     pad = (16 - (len(chunk) & 0xF)) & 0xF
     payload = offset.to_bytes(4, "little") + chunk + (b"\x00" * pad)
     ```
   - Full chunks produce a 132-byte payload and a 141-byte BLE frame (requires ATT MTU >= 144).
   - Write characteristic `07af27a5-9c22-11ea-9afe-02fcdc4e7412` only advertises `WRITE_WITHOUT_RESPONSE` (`prop = 0x04`). Live `AOC-C025` trace confirmed **0 RX notifications** are sent for `0x08` chunks: the sender streams chunks with GATT write flow control (~`17.7 ms/chunk` average on Android for 472 chunks, ~`55 ms/chunk` on Linux BlueZ default connection intervals, retried up to 3 times on GATT write error with a 500 ms delay).
3. **End (`0x09`)**:
   - Payload: empty (`[]`).
   - Wait at least **45 s** (scaled with chunk count on slow BLE stacks like Linux BlueZ) for `BleUpgradeEndEvent` (`cmd = 0x09`, `status = 0x00`) with `payload[0] == 0x01`. Verified on real `AOC-C025` hardware with both official `rocket.bin` (`60,366 B`) and custom `phoenix-charging-190x190.gif` (`235,247 B`, `1,838` chunks, `0x09 = 0x01` in `6.10 s` after `55 ms/chunk` streaming).
   - The charger stays connected after `0x09` and answers `0x01` / `0x02` / `0x03` / `0x04` immediately (`loadDevConfig()`).

## 7. WebView Community Asset Flow & `.bin` Format Findings

1. **No client-side image/GIF converter in APK**:
   - Native libs in `aohi.apk` are only `libapp.so`, `libflutter.so`, `libdartjni.so`, and `libdatastore_shared_counter.so`.
   - Full Dart AOT disassembly confirms the app never decodes GIF/PNG or generates `.bin` assets locally.
2. **`community2` WebView bridge (`firmware_module.dart`, `useAssetDownload-DJvoYosB.js`)**:
   - Articles (`type=2` = `UI_ANIMATION`) are fetched from `/iot1/article/list` (requires login token injected into `window.__AOHI_BOOTSTRAP__`).
   - The frontend selects the cover entry with `type === "bin"`, filters the user's devices by `dev_model`, and calls `firmware.sendAsset(asset, sn)`.
   - For Wi-Fi/MQTT devices (`AOC-C022`), `MqttDeviceController.sendAssetsCommand` publishes MQTT command `13` with JSON `{"url": url, "md5": md5, "type": 1, "filename": "1"}`.
   - For BLE devices (`AOC-C024`, `AOC-C025`, `AOC-P017`), `FirmwareModule._sendAsset` launches `BleFirmwareUpdatingLogic`, downloads the `.bin` over HTTP (180 s Dio timeout), appends the 4-byte LE checksum, and sends it via `0x07` / `0x08` / `0x09`.
3. **Hardware & `.bin` internals**:
   - **`AOC-C024` (170W BLE)** teardown (`chongdiantou.com`): Cmsemicon `BAT32G139` (ARM Cortex-M0+, QFN48) display/control MCU + Zbit `ZB25Q256AWJG` (32 MB SPI-NOR flash) + shielded BLE module + 3x IP6550/IP2766 buck/PD channels.
   - **`AOC-C022` (280W Wi-Fi/BLE)** (`atc1441/AOHi_280W_Charger_Hacking`): HC32F460 (Cortex-M4F) + BK7231N + 32 MB SPI-NOR + 200x480 SPI LCD. Sprites in external flash use **RLE-compressed big-endian RGB565** (opcode byte: bit 7 set = repeat next 2-byte RGB565 color `op & 0x7F` times, bit 7 clear = `op` literal 2-byte RGB565 pixels).
   - **`AOC-C025` (240W BLE) & `AOC-C024` (170W BLE) `.bin` payload internals (confirmed)**: Directly verified against 4 official `.bin` animation files from `/iot1/article/list?type=2` (`ring`, `flow`, `rocket`, `planet`, shared identically between `AOC-C025` and `AOC-C024`). Every official `.bin` is a **plain, unmodified `190 × 190` `GIF89a` file** (byte-for-byte identical to the companion preview `.gif`), with no proprietary header or trailer inside the file. Observed invariants across all 4 official samples:
     - Canvas: `190 × 190` pixels
     - Color table: 256-entry Global Color Table (`packed = 0xF7`), 0 Local Color Tables (`lct = 0`)
     - Interlacing: off (`0`), Disposal method: `1` (keep previous), LZW minimum code size: `8`, `NETSCAPE2.0` loop extension
     - Observed sizes: `59 KiB` (7 frames) up to `1,096.5 KiB` (48 frames), with frame delays from `30 ms` to `100 ms`
     - Checksum: 4-byte LE additive byte sum is appended only on the wire by the sender before `0x07` (`upgradeType = 0x03`) / `0x08` / `0x09`.
   - **Live `AOC-C025` hardware identity** (observed from `0x01`/`0x02`/`0x03`): Module `INJOINIC` `AOC-C025` `v0.1.4`, MCU `MISSION` `00` `v0.1.1`, PD versions `C1 0.4.2`, `C2 0.2.9`, `C3 0.2.5`, `A1 0.1.7`.
