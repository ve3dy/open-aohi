import { describe, expect, it } from 'vitest';
import {
  AOHI_ALT_SERVICE_UUID,
  AOHI_BLE_FILTERS,
  AOHI_SERVICE_UUID,
  BleCommand,
  ChargingMode,
  DynamicTag,
  OTA_END_TIMEOUT_MS,
  OTA_GIF_MAX_BYTES,
  UPGRADE_TARGETS,
  computeOtaEndTimeoutMs,
} from './constants';
import {
  FrameStreamAssembler,
  buildFrame,
  byteToI8,
  bytesToHex,
  bytesToU32Be,
  bytesToU32Le,
  computeFrameChecksum,
  createEmptyDynamicTelemetry,
  decodeDynamicInfo,
  decodeMcuInfo,
  decodeModuleInfo,
  decodeOtherInfo,
  decodeTlv,
  encodeControlTlvs,
  encodeDynamicInfo,
  parseFrame,
  u32BeToBytes,
  u32LeToBytes,
} from './codec';
import {
  buildUpgradeDataPayload,
  buildUpgradeStartPayload,
  computeGifChecksum,
  inspectGifHeader,
  prepareOtaPayload,
  validateOtaImage,
} from './ota';
import { AohiClient, formatBluetoothError } from './transport';
import {
  compareVersions,
  evaluateFirmwareUpdates,
  formatFirmwareUpdates,
  getInstalledFirmwareVersions,
  parseVersionTuple,
  type FirmwareManifest,
} from './updates';
import { SimulatedChargerTransport, createSyntheticTestBin } from './simulator';

describe('AOHi 55 AA wire framing', () => {
  it('encodes 16-bit Big-Endian length and 8-bit additive checksum including 55 AA', () => {
    const payload = new Uint8Array([0x01, 0x02, 0x03]);
    const frame = buildFrame(BleCommand.CONTROL, 0x07, payload, 0x00);

    expect(frame.length).toBe(12);
    expect(frame[0]).toBe(0x55);
    expect(frame[1]).toBe(0xaa);
    expect(frame[2]).toBe(0x00);
    expect(frame[3]).toBe(0x07);
    expect(frame[4]).toBe(0x05);
    expect(frame[5]).toBe(0x00);
    expect(frame[6]).toBe(0x00);
    expect(frame[7]).toBe(0x03);
    expect(frame[11]).toBe((0x55 + 0xaa + 0x00 + 0x07 + 0x05 + 0x00 + 0x00 + 0x03 + 0x01 + 0x02 + 0x03) & 0xff);

    const parsed = parseFrame(frame);
    expect(parsed.cmd).toBe(BleCommand.CONTROL);
    expect(parsed.seq).toBe(0x07);
    expect(Array.from(parsed.payload)).toEqual([0x01, 0x02, 0x03]);
  });

  it('uses Big-Endian length for payloads > 255 bytes', () => {
    const payload = new Uint8Array(300).fill(0x2a);
    const frame = buildFrame(BleCommand.GET_DYNAMIC_INFO, 1, payload);
    expect(frame[6]).toBe(0x01); // 300 = 0x012C
    expect(frame[7]).toBe(0x2c);
    expect(parseFrame(frame).payload.length).toBe(300);
  });

  it('rejects corrupted checksums', () => {
    const frame = buildFrame(BleCommand.GET_MODULE_INFO, 2);
    frame[frame.length - 1] ^= 0xff;
    expect(() => parseFrame(frame)).toThrow(/Checksum mismatch/);
  });

  it('reassembles fragmented and coalesced frames with leading garbage', () => {
    const f1 = buildFrame(BleCommand.GET_MCU_INFO, 1, new Uint8Array([1, 2, 3, 4]));
    const f2 = buildFrame(BleCommand.FACTORY_RESET, 2);
    const stream = new Uint8Array(2 + f1.length + f2.length);
    stream.set([0xde, 0xad], 0);
    stream.set(f1, 2);
    stream.set(f2, 2 + f1.length);

    const assembler = new FrameStreamAssembler();
    const out1 = assembler.push(stream.slice(0, 7));
    const out2 = assembler.push(stream.slice(7));
    expect(out1.length).toBe(0);
    expect(out2.length).toBe(2);
    expect(out2[0].cmd).toBe(BleCommand.GET_MCU_INFO);
    expect(out2[1].cmd).toBe(BleCommand.FACTORY_RESET);
  });
});

describe('TLV & mixed endianness', () => {
  it('decodes signed i8 temperature including sub-zero values', () => {
    expect(byteToI8(0x2e)).toBe(46);
    expect(byteToI8(0xfb)).toBe(-5);
    expect(byteToI8(0x80)).toBe(-128);
  });

  it('round-trips all 26 dynamic TLV tags with BE u32 electrical values', () => {
    const initial = createEmptyDynamicTelemetry();
    initial.temperatureC = -4;
    initial.chargingMode = ChargingMode.CUSTOM;
    initial.powerBankMode = 1;
    initial.capacityTotal = 27600;
    initial.capacityCurrent = 21000;
    initial.keepScreenOn = true;
    initial.ports.c1 = { key: 'c1', voltageV: 28.0, currentA: 4.5, powerW: 126.0, targetW: 140.0, enabled: true };
    initial.ports.c2 = { key: 'c2', voltageV: 20.0, currentA: 2.25, powerW: 45.0, targetW: 65.0, enabled: true };
    initial.ports.c3 = { key: 'c3', voltageV: 9.0, currentA: 1.5, powerW: 13.5, targetW: 20.0, enabled: true };
    initial.ports.a1 = { key: 'a1', voltageV: 0, currentA: 0, powerW: 0, targetW: 15.0, enabled: false };

    const encoded = encodeDynamicInfo(initial, ['c1', 'c2', 'c3', 'a1']);
    const decoded = decodeDynamicInfo(encoded);

    expect(decoded.temperatureC).toBe(-4);
    expect(decoded.chargingMode).toBe(ChargingMode.CUSTOM);
    expect(decoded.powerBankMode).toBe(1);
    expect(decoded.keepScreenOn).toBe(true);
    expect(decoded.capacityTotal).toBe(27600);
    expect(decoded.capacityCurrent).toBe(21000);
    expect(decoded.ports.c1.voltageV).toBeCloseTo(28.0, 2);
    expect(decoded.ports.c1.powerW).toBeCloseTo(126.0, 1);
    expect(decoded.ports.c3.powerW).toBeCloseTo(13.5, 1);
    expect(decoded.ports.a1.enabled).toBe(false);
  });

  it('encodes charging profile switching on Tag 0x01 (BleSetModeCmd) and target wattage in BE 0.1W units', () => {
    const turboTlv = encodeControlTlvs({ chargingMode: ChargingMode.TURBO });
    expect(Array.from(turboTlv)).toEqual([DynamicTag.DEVICE_MODE, 0x01, 0x01]);
    expect(bytesToHex(buildFrame(BleCommand.CONTROL, 0x01, turboTlv))).toBe(
      '55 AA 00 01 05 00 00 03 01 01 01 0B',
    );

    const tlvBytes = encodeControlTlvs({
      chargingMode: ChargingMode.TURBO,
      powerBankMode: 0,
      keepScreenOn: true,
      portTargetW: { c1: 140 },
      portSwitch: { c2: false },
    });
    const entries = decodeTlv(tlvBytes);
    expect(entries.find((e) => e.tag === DynamicTag.DEVICE_MODE)?.value).toEqual(
      new Uint8Array([ChargingMode.TURBO]),
    );
    expect(entries.find((e) => e.tag === DynamicTag.POWER_BANK_MODE)?.value).toEqual(
      new Uint8Array([0]),
    );
    const targetEntry = entries.find((e) => e.tag === DynamicTag.C1_TARGET_DW);
    expect(targetEntry).toBeDefined();
    // 140.0W -> 1400 (0x00000578) Big-Endian
    expect(Array.from(targetEntry!.value)).toEqual([0x00, 0x00, 0x05, 0x78]);
    expect(bytesToU32Be(targetEntry!.value)).toBe(1400);
    expect(Array.from(u32BeToBytes(0x01020304))).toEqual([0x01, 0x02, 0x03, 0x04]);
    expect(Array.from(u32LeToBytes(0x01020304))).toEqual([0x04, 0x03, 0x02, 0x01]);
  });
});

describe('OTA GIF checksum & 16-byte chunk padding', () => {
  it('appends 4-byte LE additive checksum only for GIF target', () => {
    const raw = new Uint8Array([0x10, 0x20, 0xff, 0x01]);
    const gifPlan = prepareOtaPayload(raw, 'GIF');
    expect(gifPlan.upgradeType).toBe(0x03);
    expect(gifPlan.sendData.length).toBe(8);
    expect(gifPlan.gifChecksum).toBe(0x130);
    expect(Array.from(gifPlan.sendData.slice(4))).toEqual([0x30, 0x01, 0x00, 0x00]);
    expect(computeGifChecksum(raw)).toBe(0x130);

    const mcuPlan = prepareOtaPayload(raw, 'MCU');
    expect(mcuPlan.upgradeType).toBe(0x02);
    expect(mcuPlan.gifChecksum).toBeNull();
    expect(mcuPlan.sendData.length).toBe(4);
    expect(UPGRADE_TARGETS.PD_C1.upgradeType).toBe(0x79);
    expect(UPGRADE_TARGETS.PD_C4.upgradeType).toBe(0x7c);
    expect(UPGRADE_TARGETS.PD_A1.upgradeType).toBe(0x6f);
    expect(UPGRADE_TARGETS.PD_A2.upgradeType).toBe(0x70);
  });

  it('pads 0x08 chunk payloads to 16-byte alignment with LE32 offset', () => {
    const startPayload = buildUpgradeStartPayload(0x03, 0x00010203);
    expect(startPayload[0]).toBe(0x03);
    expect(bytesToU32Le(startPayload, 1)).toBe(0x00010203);

    const p1 = buildUpgradeDataPayload(256, new Uint8Array([0xaa]));
    expect(bytesToU32Le(p1, 0)).toBe(256);
    expect(p1.length).toBe(4 + 16);
    expect(p1[4]).toBe(0xaa);
    expect(p1[19]).toBe(0x00);

    const p16 = buildUpgradeDataPayload(0, new Uint8Array(16).fill(0x55));
    expect(p16.length).toBe(4 + 16);

    const p17 = buildUpgradeDataPayload(128, new Uint8Array(17).fill(0x33));
    expect(p17.length).toBe(4 + 32);

    const fullChunk = buildUpgradeDataPayload(0, new Uint8Array(128).fill(0x11));
    expect(fullChunk.length).toBe(132);
    const frame = buildFrame(BleCommand.UPGRADE_DATA, 0, fullChunk);
    expect(frame.length).toBe(141);
    expect(computeFrameChecksum(frame, frame.length - 1)).toBe(frame[frame.length - 1]);

    // Verify O(1) totalPaddedPayloadBytes matches exact chunk sum across boundary lengths
    for (const len of [0, 1, 16, 17, 128, 129, 517]) {
      const plan = prepareOtaPayload(new Uint8Array(len), 'MCU');
      let expected = 0;
      for (let off = 0; off < plan.sendData.length; off += 128) {
        expected += buildUpgradeDataPayload(
          off,
          plan.sendData.subarray(off, Math.min(off + 128, plan.sendData.length)),
        ).length;
      }
      expect(plan.totalPaddedPayloadBytes).toBe(expected);
    }
  });
});

describe('SimulatedChargerTransport + AohiClient end-to-end', () => {
  it('completes handshake, control, GIF OTA flash, and factory reset over real 55 AA frames', async () => {
    const transport = new SimulatedChargerTransport('AOC-C025', 0);
    const client = new AohiClient(transport);
    await client.connect();

    const { moduleInfo: mod, mcuInfo: mcu, otherInfo: other, telemetry: dyn } =
      await client.readDeviceSnapshot();

    expect(mod.model).toBe('AOC-C025');
    expect(mcu.model).toBe('BAT32G139');
    expect(other.c3PdVersion).toContain('PD');
    expect(dyn.ports.c1.powerW).toBeGreaterThan(0);

    await client.sendControl({ chargingMode: ChargingMode.TURBO });
    const afterTurbo = await client.getDynamicInfo();
    expect(afterTurbo.chargingMode).toBe(ChargingMode.TURBO);
    expect(afterTurbo.powerBankMode).toBeNull();

    await expect(client.sendControl({ powerBankMode: 1 })).rejects.toThrow(/ERR_0x02/);

    await client.sendControl({ chargingMode: ChargingMode.CUSTOM });
    await client.sendControl({ portTargetW: { c1: 65 } });
    const afterCap = await client.getDynamicInfo();
    expect(afterCap.chargingMode).toBe(ChargingMode.CUSTOM);
    expect(afterCap.ports.c1.targetW).toBe(65);
    expect(afterCap.ports.c1.powerW).toBeLessThanOrEqual(65);

    const rx08Frames: number[] = [];
    client.onLog((entry) => {
      if (entry.direction === 'RX' && entry.cmd === BleCommand.UPGRADE_DATA) {
        rx08Frames.push(entry.seq);
      }
    });
    const phases: string[] = [];
    await client.flashOta(createSyntheticTestBin(517), 'GIF', (p) => phases.push(p.phase));
    expect(rx08Frames).toHaveLength(0);
    expect(phases).toContain('starting');
    expect(phases).toContain('streaming');
    expect(phases).toContain('verifying');
    expect(phases[phases.length - 1]).toBe('done');

    await client.factoryReset();
    const afterReset = await client.getDynamicInfo();
    expect(afterReset.chargingMode).toBe(ChargingMode.SMART);
    expect(afterReset.ports.c1.targetW).toBe(140);

    await client.disconnect();
  });

  it('aborts OTA streaming cleanly when AbortSignal fires mid-transfer', async () => {
    const transport = new SimulatedChargerTransport('AOC-C025', 0);
    const client = new AohiClient(transport);
    await client.connect();

    const controller = new AbortController();
    const phases: string[] = [];
    await expect(
      client.flashOta(
        createSyntheticTestBin(1024),
        'GIF',
        (p) => {
          phases.push(p.phase);
          if (p.phase === 'streaming' && p.chunkIndex === 2) controller.abort();
        },
        controller.signal,
      ),
    ).rejects.toThrow(/cancelled/);
    expect(phases[phases.length - 1]).toBe('aborted');

    await client.disconnect();
  });
});

describe('Live AOC-C025 captures and GIF89a validation', () => {
  const fromHex = (hex: string) =>
    new Uint8Array(
      hex
        .trim()
        .split(/\s+/)
        .map((b) => Number.parseInt(b, 16)),
    );

  it('decodes real AOC-C025 0x01/0x02/0x03/0x04 RX frames captured from hardware', () => {
    const modFrame = parseFrame(
      fromHex(
        '55 aa 00 00 01 00 00 31 01 08 49 4e 4a 4f 49 4e 49 43 02 08 41 4f 43 2d 43 30 32 35 03 05 30 2e 31 2e 34 04 0c 43 37 30 39 35 33 39 33 31 38 39 42 05 06 c7 09 53 93 18 9b 89',
      ),
    );
    const mod = decodeModuleInfo(modFrame.payload);
    expect(mod.manufacturer).toBe('INJOINIC');
    expect(mod.model).toBe('AOC-C025');
    expect(mod.version).toBe('0.1.4');

    const mcuFrame = parseFrame(
      fromHex('55 aa 00 00 02 00 00 14 01 07 4d 49 53 53 49 4f 4e 02 02 30 30 03 05 30 2e 31 2e 31 99'),
    );
    const mcu = decodeMcuInfo(mcuFrame.payload);
    expect(mcu.vendor).toBe('MISSION');
    expect(mcu.version).toBe('0.1.1');

    const otherFrame = parseFrame(
      fromHex(
        '55 aa 00 00 03 00 00 1c 01 05 30 2e 34 2e 32 02 05 30 2e 32 2e 39 03 05 30 2e 31 2e 37 04 05 30 2e 32 2e 35 0c',
      ),
    );
    const other = decodeOtherInfo(otherFrame.payload);
    expect(other).toEqual({
      c1PdVersion: '0.4.2',
      c2PdVersion: '0.2.9',
      a1PdVersion: '0.1.7',
      c3PdVersion: '0.2.5',
    });

    const dynFrame = parseFrame(
      fromHex(
        '55 aa 00 00 04 00 00 5a 01 01 02 02 01 1a 03 04 00 00 00 00 04 04 00 00 00 00 05 04 00 00 00 00 07 01 00 08 04 00 00 00 00 09 04 00 00 00 00 0a 04 00 00 00 00 0c 01 00 15 04 00 00 00 00 16 04 00 00 00 00 17 04 00 00 00 00 19 01 00 0d 04 00 00 00 00 0e 04 00 00 00 00 0f 04 00 00 00 00 11 01 00 82',
      ),
    );
    const dyn = decodeDynamicInfo(dynFrame.payload);
    expect(dyn.chargingMode).toBe(ChargingMode.SMART);
    expect(dyn.powerBankMode).toBeNull();
    expect(dyn.temperatureC).toBe(26);
    expect(dyn.ports.c1.powerW).toBe(0);

    // Live idle AOC-C025 empty 0x04 reply must preserve existing telemetry when base is passed
    const emptyDynFrame = parseFrame(fromHex('55 aa 00 00 04 00 00 00 03'));
    const preserved = decodeDynamicInfo(emptyDynFrame.payload, dyn);
    expect(preserved.temperatureC).toBe(26);
    expect(preserved.chargingMode).toBe(ChargingMode.SMART);
  });

  it('validates 190x190 GIF89a headers for AOC-C025/C024 animation uploads', () => {
    const valid = fromHex('47 49 46 38 39 61 be 00 be 00 f7 ff 00');
    const info = inspectGifHeader(valid);
    expect(info).toEqual({
      version: 'GIF89a',
      width: 190,
      height: 190,
      hasGlobalColorTable: true,
      globalColorCount: 256,
      matchesChargerCanvas: true,
    });

    const wrongSize = fromHex('47 49 46 38 39 61 f0 00 f0 00 f7 ff 00');
    expect(inspectGifHeader(wrongSize)?.matchesChargerCanvas).toBe(false);
    expect(inspectGifHeader(new Uint8Array([0x00, 0x01, 0x02]))).toBeNull();
  });

  it('matches live captured AOC-C025 0x07 and 0x09 OTA wire frames byte-for-byte', () => {
    const startFrame = buildFrame(
      BleCommand.UPGRADE_START,
      0x06,
      buildUpgradeStartPayload(0x03, 60370),
    );
    expect(bytesToHex(startFrame).toLowerCase()).toBe(
      '55 aa 00 06 07 00 00 05 03 d2 eb 00 00 d1',
    );

    const endFrame = buildFrame(BleCommand.UPGRADE_END, 0xdf, new Uint8Array(0));
    expect(bytesToHex(endFrame).toLowerCase()).toBe('55 aa 00 df 09 00 00 00 e7');
  });
});

describe('Anti-brick OTA validation and timeout scaling', () => {
  it('enforces valid 190x190 GIF89a with 0x3B trailer and size cap for UI Animation target', () => {
    const valid = createSyntheticTestBin(512);
    expect(validateOtaImage(valid, 'GIF')).toEqual({ ok: true, error: null });

    expect(validateOtaImage(new Uint8Array(0), 'GIF').ok).toBe(false);

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00, 0x00, 0x3b]);
    expect(validateOtaImage(png, 'GIF').ok).toBe(false);

    const wrongCanvas = createSyntheticTestBin(128);
    wrongCanvas[6] = 240;
    wrongCanvas[8] = 240;
    expect(validateOtaImage(wrongCanvas, 'GIF').ok).toBe(false);

    const truncated = createSyntheticTestBin(128);
    truncated[truncated.length - 1] = 0x00;
    expect(validateOtaImage(truncated, 'GIF').ok).toBe(false);

    const oversized = new Uint8Array(OTA_GIF_MAX_BYTES + 1);
    oversized.set(createSyntheticTestBin(32).subarray(0, 13), 0);
    oversized[oversized.length - 1] = 0x3b;
    expect(validateOtaImage(oversized, 'GIF').ok).toBe(false);
  });

  it('hard-blocks images, archives, documents, markup, and tiny files on firmware targets', () => {
    const gif = createSyntheticTestBin(1024);
    expect(validateOtaImage(gif, 'MCU').ok).toBe(false);
    expect(validateOtaImage(gif, 'MODULE').ok).toBe(false);
    expect(validateOtaImage(gif, 'PD_C1').ok).toBe(false);

    const png = new Uint8Array(512);
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    expect(validateOtaImage(png, 'MCU').ok).toBe(false);

    const zip = new Uint8Array(512);
    zip.set([0x50, 0x4b, 0x03, 0x04], 0);
    expect(validateOtaImage(zip, 'MODULE').ok).toBe(false);

    const html = new TextEncoder().encode('<!DOCTYPE html><html>' + 'x'.repeat(300) + '</html>');
    expect(validateOtaImage(html, 'PD_C1').ok).toBe(false);

    const tooSmall = new Uint8Array(128).fill(0x20);
    expect(validateOtaImage(tooSmall, 'MCU').ok).toBe(false);

    const rawFw = new Uint8Array(4096);
    rawFw[0] = 0x00;
    rawFw[1] = 0x20;
    rawFw[2] = 0x00;
    rawFw[3] = 0x20;
    expect(validateOtaImage(rawFw, 'MCU')).toEqual({ ok: true, error: null });
  });

  it('refuses to send 0x07 UPGRADE_START when an invalid image is passed to AohiClient.flashOta', async () => {
    const transport = new SimulatedChargerTransport('AOC-C025', 0);
    const client = new AohiClient(transport);
    await client.connect();

    const txFrames: number[] = [];
    client.onLog((entry) => {
      if (entry.direction === 'TX') txFrames.push(entry.cmd);
    });

    await expect(
      client.flashOta(createSyntheticTestBin(512), 'MCU', () => undefined),
    ).rejects.toThrow(/Blocked to prevent bricking/);
    expect(txFrames).toHaveLength(0);

    await client.disconnect();
  });

  it('scales 0x09 UPGRADE_END timeout for large BLE payloads while keeping base floor', () => {
    expect(computeOtaEndTimeoutMs(0)).toBe(OTA_END_TIMEOUT_MS);
    expect(computeOtaEndTimeoutMs(472)).toBeGreaterThanOrEqual(80_000);
    expect(computeOtaEndTimeoutMs(1838)).toBeGreaterThanOrEqual(190_000);
  });
});

describe('Web Bluetooth device filters and user-facing errors', () => {
  it('filters the browser chooser to AOHi services and model prefixes', () => {
    expect(AOHI_BLE_FILTERS).toEqual([
      { services: [AOHI_SERVICE_UUID] },
      { services: [AOHI_ALT_SERVICE_UUID] },
      { namePrefix: 'AOC-' },
      { namePrefix: 'AOHI' },
      { namePrefix: 'AOHi' },
    ]);
  });

  it('suppresses chooser cancellation and translates raw BLE errors into actionable guidance', () => {
    const cancel = new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError');
    expect(formatBluetoothError(cancel)).toBeNull();

    const globallyDisabled = new DOMException('Web Bluetooth API globally disabled.', 'NotFoundError');
    const disabledMsg = formatBluetoothError(globallyDisabled);
    expect(disabledMsg).toContain('brave://flags/#brave-web-bluetooth-api');
    expect(disabledMsg).toContain('enable-experimental-web-platform-features');

    const unsupported = new DOMException('Web Bluetooth is not supported', 'NotSupportedError');
    expect(formatBluetoothError(unsupported)).toContain('does not support Web Bluetooth');

    const gattNotSupported = new DOMException('GATT Error: Not supported.', 'NotSupportedError');
    expect(formatBluetoothError(gattNotSupported)).toContain('Close the AOHi app on your phone');

    const adapterOff = new DOMException('Bluetooth adapter not available.', 'NotFoundError');
    expect(formatBluetoothError(adapterOff)).toContain('Turn on Bluetooth');

    const denied = new DOMException('Bluetooth permission denied', 'SecurityError');
    expect(formatBluetoothError(denied)).toContain('Allow Bluetooth');

    const wrongDevice = new Error('AOHi GATT characteristics not found (need 07af and 1234).');
    expect(formatBluetoothError(wrongDevice)).toContain('AOHi 170W Smart Charger');

    const noServices = new DOMException('No Services found in device.', 'NotFoundError');
    expect(formatBluetoothError(noServices)).toContain('AOHi 170W Smart Charger');

    const disconnected = new DOMException('GATT Server is disconnected.', 'NetworkError');
    expect(formatBluetoothError(disconnected)).toContain('Close the AOHi app on your phone');

    const timeout = new Error('GET_DYNAMIC_INFO timed out after 5000 ms');
    expect(formatBluetoothError(timeout)).toContain('did not respond in time');

    const antiBrick = new Error('Blocked to prevent bricking: file is a GIF image, not MCU Firmware.');
    expect(formatBluetoothError(antiBrick)).toBe(antiBrick.message);
  });
});

describe('Firmware update manifest comparison', () => {
  const sampleManifest: FirmwareManifest = {
    schemaVersion: 1,
    updatedAt: '2026-12-29',
    models: {
      'AOC-C025': {
        MODULE: { version: '0.1.4' },
        MCU: { version: '0.1.2', notes: 'Display stability fix' },
        PD_C1: { version: '0.4.2' },
      },
      'AOC-C024': {},
    },
  };

  it('parses dotted versions with or without prefixes and suffixes', () => {
    expect(parseVersionTuple('0.1.4')).toEqual([0, 1, 4]);
    expect(parseVersionTuple('v1.8.4-BLE')).toEqual([1, 8, 4]);
    expect(parseVersionTuple('v2.4.18 · UI#1')).toEqual([2, 4, 18]);
    expect(parseVersionTuple('PD3.1-v1.12')).toEqual([1, 12]);
    expect(compareVersions('0.1.1', '0.1.2')).toBe(-1);
    expect(compareVersions('0.1.4', '0.1.4')).toBe(0);
    expect(compareVersions('0.2.0', '0.1.9')).toBe(1);
  });

  it('flags older firmware targets, reports up-to-date when equal, and marks unlisted models honestly', () => {
    const installedOlder = getInstalledFirmwareVersions(
      { manufacturer: 'INJOINIC', model: 'AOC-C025', version: '0.1.4', sn: 'SN1', mac: 'AA:BB' },
      { vendor: 'MISSION', model: '00', version: '0.1.1' },
      { c1PdVersion: '0.4.2', c2PdVersion: '0.2.9', c3PdVersion: '0.2.5', a1PdVersion: '0.1.7' },
    );
    const updateRes = evaluateFirmwareUpdates('AOC-C025', installedOlder, sampleManifest);
    expect(updateRes.status).toBe('update-available');
    expect(updateRes.updates).toHaveLength(1);
    expect(updateRes.updates[0]?.target).toBe('MCU');
    expect(updateRes.updates[0]?.latest).toBe('0.1.2');
    expect(formatFirmwareUpdates(updateRes.updates)).toBe('MCU Firmware 0.1.1 to 0.1.2');

    const upToDateRes = evaluateFirmwareUpdates(
      'AOC-C025',
      { MODULE: '0.1.4', MCU: '0.1.2', PD_C1: '0.4.2' },
      sampleManifest,
    );
    expect(upToDateRes.status).toBe('up-to-date');
    expect(upToDateRes.updates).toHaveLength(0);

    const unlistedRes = evaluateFirmwareUpdates('AOC-C024', { MODULE: '0.1.0' }, sampleManifest);
    expect(unlistedRes.status).toBe('unlisted');
    expect(unlistedRes.updates).toHaveLength(0);
  });
});
