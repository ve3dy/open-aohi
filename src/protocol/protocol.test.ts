import { describe, expect, it } from 'vitest';
import {
  BleCommand,
  ChargingMode,
  DynamicTag,
  UPGRADE_TARGETS,
} from './constants';
import {
  FrameStreamAssembler,
  buildFrame,
  buildUpgradeDataPayload,
  buildUpgradeStartPayload,
  byteToI8,
  bytesToU32Be,
  bytesToU32Le,
  computeFrameChecksum,
  computeGifChecksum,
  createEmptyDynamicTelemetry,
  decodeDynamicInfo,
  decodeTlv,
  encodeControlTlvs,
  encodeDynamicInfo,
  parseFrame,
  prepareOtaPayload,
  u32BeToBytes,
  u32LeToBytes,
} from './codec';
import { AohiClient } from './transport';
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
    initial.deviceMode = 2;
    initial.temperatureC = -4;
    initial.chargingMode = ChargingMode.CUSTOM;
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
    expect(decoded.keepScreenOn).toBe(true);
    expect(decoded.capacityTotal).toBe(27600);
    expect(decoded.capacityCurrent).toBe(21000);
    expect(decoded.ports.c1.voltageV).toBeCloseTo(28.0, 2);
    expect(decoded.ports.c1.powerW).toBeCloseTo(126.0, 1);
    expect(decoded.ports.c3.powerW).toBeCloseTo(13.5, 1);
    expect(decoded.ports.a1.enabled).toBe(false);
  });

  it('encodes 0x05 control TLVs in Big-Endian for target wattage (0.1W units)', () => {
    const tlvBytes = encodeControlTlvs({
      chargingMode: ChargingMode.TURBO,
      keepScreenOn: true,
      portTargetW: { c1: 140 },
      portSwitch: { c2: false },
    });
    const entries = decodeTlv(tlvBytes);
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
  });
});

describe('SimulatedChargerTransport + AohiClient end-to-end', () => {
  it('completes handshake, control, GIF OTA flash, and factory reset over real 55 AA frames', async () => {
    const transport = new SimulatedChargerTransport('AOC-C025', 0);
    const client = new AohiClient(transport);
    await client.connect();

    const mod = await client.getModuleInfo();
    const mcu = await client.getMcuInfo();
    const other = await client.getOtherInfo();
    const dyn = await client.getDynamicInfo();

    expect(mod.model).toBe('AOC-C025');
    expect(mcu.model).toBe('BAT32G139');
    expect(other.c3PdVersion).toContain('PD');
    expect(dyn.ports.c1.powerW).toBeGreaterThan(0);

    await client.sendControl({ chargingMode: ChargingMode.CUSTOM, portTargetW: { c1: 65 } });
    const afterCap = await client.getDynamicInfo();
    expect(afterCap.chargingMode).toBe(ChargingMode.CUSTOM);
    expect(afterCap.ports.c1.targetW).toBe(65);
    expect(afterCap.ports.c1.powerW).toBeLessThanOrEqual(65);

    const phases: string[] = [];
    await client.flashOta(createSyntheticTestBin(517), 'GIF', (p) => phases.push(p.phase));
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
});
