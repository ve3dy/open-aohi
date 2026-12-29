import {
  BleCommand,
  COMMAND_NAMES,
  ChargingMode,
  DynamicTag,
  FRAME_MAGIC_0,
  FRAME_MAGIC_1,
  FRAME_MIN_LENGTH,
  FRAME_VERSION_BLE_CONTROL,
  OTA_ALIGN_BYTES,
  OTA_CHUNK_SIZE,
  OTA_FIRMWARE_MAX_BYTES,
  OTA_FIRMWARE_MIN_BYTES,
  OTA_GIF_MAX_BYTES,
  PORT_TAGS,
  UPGRADE_TARGETS,
  formatErrorStatus,
  type ChargingModeValue,
  type PortKey,
  type UpgradeTargetId,
} from './constants';

const textDecoder = new TextDecoder('utf-8');
const textEncoder = new TextEncoder();

export interface ParsedFrame {
  version: number;
  seq: number;
  cmd: number;
  status: number;
  payload: Uint8Array;
  checksum: number;
  raw: Uint8Array;
}

export interface TlvEntry {
  tag: number;
  value: Uint8Array;
}

export interface ModuleInfo {
  manufacturer: string;
  model: string;
  version: string;
  sn: string;
  mac: string;
}

export interface McuInfo {
  vendor: string;
  model: string;
  version: string;
}

export interface OtherInfo {
  c1PdVersion: string;
  c2PdVersion: string;
  a1PdVersion: string;
  c3PdVersion: string;
}

export interface PortTelemetry {
  key: PortKey;
  voltageV: number;
  currentA: number;
  powerW: number;
  targetW: number;
  enabled: boolean;
}

export interface DynamicTelemetry {
  deviceMode: number;
  temperatureC: number;
  chargingMode: ChargingModeValue;
  capacityTotal: number;
  capacityCurrent: number;
  keepScreenOn: boolean;
  ports: Record<PortKey, PortTelemetry>;
}

export interface ControlPatch {
  deviceMode?: number;
  chargingMode?: ChargingModeValue;
  keepScreenOn?: boolean;
  portTargetW?: Partial<Record<PortKey, number>>;
  portSwitch?: Partial<Record<PortKey, boolean>>;
}

export interface PreparedOta {
  target: UpgradeTargetId;
  upgradeType: number;
  rawSize: number;
  sendData: Uint8Array;
  gifChecksum: number | null;
  chunkCount: number;
  totalPaddedPayloadBytes: number;
}

export function u32BeToBytes(value: number): Uint8Array {
  const v = value >>> 0;
  return new Uint8Array([(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff]);
}

export function bytesToU32Be(bytes: Uint8Array, offset = 0): number {
  if (bytes.length < offset + 4) {
    throw new Error(`Expected 4 bytes for u32 BE, got ${bytes.length - offset}`);
  }
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

export function u32LeToBytes(value: number): Uint8Array {
  const v = value >>> 0;
  return new Uint8Array([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);
}

export function bytesToU32Le(bytes: Uint8Array, offset = 0): number {
  if (bytes.length < offset + 4) {
    throw new Error(`Expected 4 bytes for u32 LE, got ${bytes.length - offset}`);
  }
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

export function byteToI8(byte: number): number {
  const b = byte & 0xff;
  return b >= 0x80 ? b - 0x100 : b;
}

export function i8ToByte(value: number): number {
  const clamped = Math.max(-128, Math.min(127, Math.round(value)));
  return clamped < 0 ? 0x100 + clamped : clamped;
}

export function computeFrameChecksum(bytes: Uint8Array, endExclusive = bytes.length): number {
  let sum = 0;
  for (let i = 0; i < endExclusive; i += 1) {
    sum = (sum + bytes[i]) & 0xff;
  }
  return sum;
}

export function buildFrame(
  cmd: number,
  seq: number,
  payload: Uint8Array = new Uint8Array(0),
  status = 0x00,
  version = FRAME_VERSION_BLE_CONTROL,
): Uint8Array {
  const len = payload.length;
  if (len > 0xffff) {
    throw new Error(`Payload length ${len} exceeds 16-bit frame limit`);
  }
  const frame = new Uint8Array(FRAME_MIN_LENGTH + len);
  frame[0] = FRAME_MAGIC_0;
  frame[1] = FRAME_MAGIC_1;
  frame[2] = version & 0xff;
  frame[3] = seq & 0xff;
  frame[4] = cmd & 0xff;
  frame[5] = status & 0xff;
  frame[6] = (len >>> 8) & 0xff; // 16-bit Big-Endian length
  frame[7] = len & 0xff;
  if (len > 0) {
    frame.set(payload, 8);
  }
  frame[8 + len] = computeFrameChecksum(frame, 8 + len);
  return frame;
}

export function parseFrame(raw: Uint8Array): ParsedFrame {
  if (raw.length < FRAME_MIN_LENGTH) {
    throw new Error(`Frame too short (${raw.length} B, min ${FRAME_MIN_LENGTH} B)`);
  }
  if (raw[0] !== FRAME_MAGIC_0 || raw[1] !== FRAME_MAGIC_1) {
    throw new Error(
      `Invalid frame magic 0x${raw[0].toString(16).padStart(2, '0')} 0x${raw[1].toString(16).padStart(2, '0')}`,
    );
  }
  const payloadLen = (raw[6] << 8) | raw[7];
  const expectedLen = FRAME_MIN_LENGTH + payloadLen;
  if (raw.length !== expectedLen) {
    throw new Error(`Frame length mismatch: expected ${expectedLen} B, got ${raw.length} B`);
  }
  const expectedChecksum = computeFrameChecksum(raw, expectedLen - 1);
  const actualChecksum = raw[expectedLen - 1];
  if (expectedChecksum !== actualChecksum) {
    throw new Error(
      `Checksum mismatch: expected 0x${expectedChecksum.toString(16).padStart(2, '0')}, got 0x${actualChecksum.toString(16).padStart(2, '0')}`,
    );
  }
  return {
    version: raw[2],
    seq: raw[3],
    cmd: raw[4],
    status: raw[5],
    payload: raw.slice(8, 8 + payloadLen),
    checksum: actualChecksum,
    raw: raw.slice(),
  };
}

/**
 * Reassembles 55 AA frames across fragmented or coalesced BLE notifications.
 */
export class FrameStreamAssembler {
  private buffer: number[] = [];

  push(chunk: Uint8Array): ParsedFrame[] {
    for (let i = 0; i < chunk.length; i += 1) {
      this.buffer.push(chunk[i]);
    }
    const frames: ParsedFrame[] = [];

    while (this.buffer.length >= FRAME_MIN_LENGTH) {
      // Align to 55 AA magic header
      if (this.buffer[0] !== FRAME_MAGIC_0 || this.buffer[1] !== FRAME_MAGIC_1) {
        this.buffer.shift();
        continue;
      }
      const payloadLen = (this.buffer[6] << 8) | this.buffer[7];
      const totalLen = FRAME_MIN_LENGTH + payloadLen;
      if (this.buffer.length < totalLen) {
        break;
      }
      const candidate = new Uint8Array(this.buffer.slice(0, totalLen));
      const expectedChecksum = computeFrameChecksum(candidate, totalLen - 1);
      if (candidate[totalLen - 1] !== expectedChecksum) {
        // False header sync inside stream; advance 1 byte and resync
        this.buffer.shift();
        continue;
      }
      this.buffer.splice(0, totalLen);
      frames.push(parseFrame(candidate));
    }

    if (this.buffer.length > 4096) {
      this.buffer.length = 0;
    }
    return frames;
  }

  reset(): void {
    this.buffer.length = 0;
  }
}

export function encodeTlv(entries: TlvEntry[]): Uint8Array {
  let total = 0;
  for (const e of entries) {
    if (e.value.length > 0xff) {
      throw new Error(`TLV tag 0x${e.tag.toString(16)} exceeds 255-byte length`);
    }
    total += 2 + e.value.length;
  }
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const e of entries) {
    out[cursor] = e.tag & 0xff;
    out[cursor + 1] = e.value.length & 0xff;
    out.set(e.value, cursor + 2);
    cursor += 2 + e.value.length;
  }
  return out;
}

export function decodeTlv(payload: Uint8Array): TlvEntry[] {
  const entries: TlvEntry[] = [];
  let cursor = 0;
  while (cursor + 2 <= payload.length) {
    const tag = payload[cursor];
    const len = payload[cursor + 1];
    cursor += 2;
    if (cursor + len > payload.length) {
      break;
    }
    entries.push({ tag, value: payload.slice(cursor, cursor + len) });
    cursor += len;
  }
  return entries;
}

export function encodeUtf8Tlv(tag: number, text: string): TlvEntry {
  return { tag, value: textEncoder.encode(text) };
}

function formatMac(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(':');
}

export function decodeModuleInfo(payload: Uint8Array): ModuleInfo {
  const info: ModuleInfo = {
    manufacturer: '',
    model: '',
    version: '',
    sn: '',
    mac: '',
  };
  for (const { tag, value } of decodeTlv(payload)) {
    if (tag === 1) info.manufacturer = textDecoder.decode(value);
    else if (tag === 2) info.model = textDecoder.decode(value);
    else if (tag === 3) info.version = textDecoder.decode(value);
    else if (tag === 4) info.sn = textDecoder.decode(value);
    else if (tag === 5) info.mac = formatMac(value);
  }
  return info;
}

export function decodeMcuInfo(payload: Uint8Array): McuInfo {
  const info: McuInfo = { vendor: '', model: '', version: '' };
  for (const { tag, value } of decodeTlv(payload)) {
    if (tag === 1) info.vendor = textDecoder.decode(value);
    else if (tag === 2) info.model = textDecoder.decode(value);
    else if (tag === 3) info.version = textDecoder.decode(value);
  }
  return info;
}

export function decodeOtherInfo(payload: Uint8Array): OtherInfo {
  const info: OtherInfo = {
    c1PdVersion: '',
    c2PdVersion: '',
    a1PdVersion: '',
    c3PdVersion: '',
  };
  for (const { tag, value } of decodeTlv(payload)) {
    if (tag === 1) info.c1PdVersion = textDecoder.decode(value);
    else if (tag === 2) info.c2PdVersion = textDecoder.decode(value);
    else if (tag === 3) info.a1PdVersion = textDecoder.decode(value);
    else if (tag === 4) info.c3PdVersion = textDecoder.decode(value);
  }
  return info;
}

export function createEmptyDynamicTelemetry(): DynamicTelemetry {
  const makePort = (key: PortKey): PortTelemetry => ({
    key,
    voltageV: 0,
    currentA: 0,
    powerW: 0,
    targetW: 0,
    enabled: true,
  });
  return {
    deviceMode: 0,
    temperatureC: 0,
    chargingMode: ChargingMode.SMART,
    capacityTotal: 0,
    capacityCurrent: 0,
    keepScreenOn: false,
    ports: {
      c1: makePort('c1'),
      c2: makePort('c2'),
      c3: makePort('c3'),
      a1: makePort('a1'),
    },
  };
}

export function decodeDynamicInfo(
  payload: Uint8Array,
  base: DynamicTelemetry = createEmptyDynamicTelemetry(),
): DynamicTelemetry {
  const next: DynamicTelemetry = {
    ...base,
    ports: {
      c1: { ...base.ports.c1 },
      c2: { ...base.ports.c2 },
      c3: { ...base.ports.c3 },
      a1: { ...base.ports.a1 },
    },
  };

  for (const { tag, value } of decodeTlv(payload)) {
    switch (tag) {
      case DynamicTag.DEVICE_MODE:
        if (value.length >= 1) next.deviceMode = value[0];
        break;
      case DynamicTag.TEMPERATURE_C:
        if (value.length >= 1) next.temperatureC = byteToI8(value[0]);
        break;
      case DynamicTag.C1_VOLTAGE_MV:
        if (value.length >= 4) next.ports.c1.voltageV = bytesToU32Be(value) / 1000;
        break;
      case DynamicTag.C1_CURRENT_MA:
        if (value.length >= 4) next.ports.c1.currentA = bytesToU32Be(value) / 1000;
        break;
      case DynamicTag.C1_POWER_DW:
        if (value.length >= 4) next.ports.c1.powerW = bytesToU32Be(value) / 10;
        break;
      case DynamicTag.C1_TARGET_DW:
        if (value.length >= 4) next.ports.c1.targetW = bytesToU32Be(value) / 10;
        break;
      case DynamicTag.C1_SWITCH:
        if (value.length >= 1) next.ports.c1.enabled = value[0] !== 0;
        break;
      case DynamicTag.C2_VOLTAGE_MV:
        if (value.length >= 4) next.ports.c2.voltageV = bytesToU32Be(value) / 1000;
        break;
      case DynamicTag.C2_CURRENT_MA:
        if (value.length >= 4) next.ports.c2.currentA = bytesToU32Be(value) / 1000;
        break;
      case DynamicTag.C2_POWER_DW:
        if (value.length >= 4) next.ports.c2.powerW = bytesToU32Be(value) / 10;
        break;
      case DynamicTag.C2_TARGET_DW:
        if (value.length >= 4) next.ports.c2.targetW = bytesToU32Be(value) / 10;
        break;
      case DynamicTag.C2_SWITCH:
        if (value.length >= 1) next.ports.c2.enabled = value[0] !== 0;
        break;
      case DynamicTag.A1_VOLTAGE_MV:
        if (value.length >= 4) next.ports.a1.voltageV = bytesToU32Be(value) / 1000;
        break;
      case DynamicTag.A1_CURRENT_MA:
        if (value.length >= 4) next.ports.a1.currentA = bytesToU32Be(value) / 1000;
        break;
      case DynamicTag.A1_POWER_DW:
        if (value.length >= 4) next.ports.a1.powerW = bytesToU32Be(value) / 10;
        break;
      case DynamicTag.A1_TARGET_DW:
        if (value.length >= 4) next.ports.a1.targetW = bytesToU32Be(value) / 10;
        break;
      case DynamicTag.A1_SWITCH:
        if (value.length >= 1) next.ports.a1.enabled = value[0] !== 0;
        break;
      case DynamicTag.CHARGING_MODE:
        if (value.length >= 1 && (value[0] === 1 || value[0] === 2 || value[0] === 3)) {
          next.chargingMode = value[0];
        }
        break;
      case DynamicTag.CAPACITY_TOTAL:
        if (value.length >= 4) next.capacityTotal = bytesToU32Be(value);
        break;
      case DynamicTag.CAPACITY_CURRENT:
        if (value.length >= 4) next.capacityCurrent = bytesToU32Be(value);
        break;
      case DynamicTag.C3_VOLTAGE_MV:
        if (value.length >= 4) next.ports.c3.voltageV = bytesToU32Be(value) / 1000;
        break;
      case DynamicTag.C3_CURRENT_MA:
        if (value.length >= 4) next.ports.c3.currentA = bytesToU32Be(value) / 1000;
        break;
      case DynamicTag.C3_POWER_DW:
        if (value.length >= 4) next.ports.c3.powerW = bytesToU32Be(value) / 10;
        break;
      case DynamicTag.C3_TARGET_DW:
        if (value.length >= 4) next.ports.c3.targetW = bytesToU32Be(value) / 10;
        break;
      case DynamicTag.C3_SWITCH:
        if (value.length >= 1) next.ports.c3.enabled = value[0] !== 0;
        break;
      case DynamicTag.KEEP_SCREEN_ON:
        if (value.length >= 1) next.keepScreenOn = value[0] !== 0;
        break;
      default:
        break;
    }
  }
  return next;
}

export function encodeDynamicInfo(telemetry: DynamicTelemetry, ports: PortKey[]): Uint8Array {
  const entries: TlvEntry[] = [
    { tag: DynamicTag.DEVICE_MODE, value: new Uint8Array([telemetry.deviceMode & 0xff]) },
    { tag: DynamicTag.TEMPERATURE_C, value: new Uint8Array([i8ToByte(telemetry.temperatureC)]) },
    { tag: DynamicTag.CHARGING_MODE, value: new Uint8Array([telemetry.chargingMode & 0xff]) },
    { tag: DynamicTag.CAPACITY_TOTAL, value: u32BeToBytes(telemetry.capacityTotal) },
    { tag: DynamicTag.CAPACITY_CURRENT, value: u32BeToBytes(telemetry.capacityCurrent) },
    { tag: DynamicTag.KEEP_SCREEN_ON, value: new Uint8Array([telemetry.keepScreenOn ? 1 : 0]) },
  ];

  for (const key of ports) {
    const tags = PORT_TAGS[key];
    const p = telemetry.ports[key];
    entries.push(
      { tag: tags.voltageTag, value: u32BeToBytes(Math.round(p.voltageV * 1000)) },
      { tag: tags.currentTag, value: u32BeToBytes(Math.round(p.currentA * 1000)) },
      { tag: tags.powerTag, value: u32BeToBytes(Math.round(p.powerW * 10)) },
      { tag: tags.targetTag, value: u32BeToBytes(Math.round(p.targetW * 10)) },
      { tag: tags.switchTag, value: new Uint8Array([p.enabled ? 1 : 0]) },
    );
  }
  return encodeTlv(entries);
}

export function encodeControlTlvs(patch: ControlPatch): Uint8Array {
  const entries: TlvEntry[] = [];
  if (patch.deviceMode !== undefined) {
    entries.push({ tag: DynamicTag.DEVICE_MODE, value: new Uint8Array([patch.deviceMode & 0xff]) });
  }
  if (patch.chargingMode !== undefined) {
    entries.push({
      tag: DynamicTag.CHARGING_MODE,
      value: new Uint8Array([patch.chargingMode & 0xff]),
    });
  }
  if (patch.keepScreenOn !== undefined) {
    entries.push({
      tag: DynamicTag.KEEP_SCREEN_ON,
      value: new Uint8Array([patch.keepScreenOn ? 1 : 0]),
    });
  }
  if (patch.portTargetW) {
    for (const key of Object.keys(patch.portTargetW) as PortKey[]) {
      const watts = patch.portTargetW[key];
      if (watts === undefined) continue;
      entries.push({
        tag: PORT_TAGS[key].targetTag,
        value: u32BeToBytes(Math.max(0, Math.round(watts * 10))),
      });
    }
  }
  if (patch.portSwitch) {
    for (const key of Object.keys(patch.portSwitch) as PortKey[]) {
      const enabled = patch.portSwitch[key];
      if (enabled === undefined) continue;
      entries.push({
        tag: PORT_TAGS[key].switchTag,
        value: new Uint8Array([enabled ? 1 : 0]),
      });
    }
  }
  return encodeTlv(entries);
}

export interface GifHeaderInfo {
  version: 'GIF89a' | 'GIF87a';
  width: number;
  height: number;
  hasGlobalColorTable: boolean;
  globalColorCount: number;
  matchesChargerCanvas: boolean;
}

export function inspectGifHeader(raw: Uint8Array): GifHeaderInfo | null {
  if (raw.length < 13) return null;
  const sig = String.fromCharCode(raw[0], raw[1], raw[2], raw[3], raw[4], raw[5]);
  if (sig !== 'GIF89a' && sig !== 'GIF87a') return null;
  const width = raw[6] | (raw[7] << 8);
  const height = raw[8] | (raw[9] << 8);
  const packed = raw[10];
  const hasGlobalColorTable = (packed & 0x80) !== 0;
  const globalColorCount = hasGlobalColorTable ? 1 << ((packed & 0x07) + 1) : 0;
  return {
    version: sig,
    width,
    height,
    hasGlobalColorTable,
    globalColorCount,
    matchesChargerCanvas: sig === 'GIF89a' && width === 190 && height === 190,
  };
}

export interface OtaValidationResult {
  ok: boolean;
  error: string | null;
}

function detectNonFirmwareKind(raw: Uint8Array): string | null {
  if (inspectGifHeader(raw)) return 'a GIF image';
  if (
    raw.length >= 8 &&
    raw[0] === 0x89 &&
    raw[1] === 0x50 &&
    raw[2] === 0x4e &&
    raw[3] === 0x47 &&
    raw[4] === 0x0d &&
    raw[5] === 0x0a &&
    raw[6] === 0x1a &&
    raw[7] === 0x0a
  ) {
    return 'a PNG image';
  }
  if (raw.length >= 3 && raw[0] === 0xff && raw[1] === 0xd8 && raw[2] === 0xff) {
    return 'a JPEG image';
  }
  if (
    raw.length >= 12 &&
    raw[0] === 0x52 &&
    raw[1] === 0x49 &&
    raw[2] === 0x46 &&
    raw[3] === 0x46 &&
    raw[8] === 0x57 &&
    raw[9] === 0x45 &&
    raw[10] === 0x42 &&
    raw[11] === 0x50
  ) {
    return 'a WebP image';
  }
  if (raw.length >= 4 && raw[0] === 0x50 && raw[1] === 0x4b && raw[2] === 0x03 && raw[3] === 0x04) {
    return 'a ZIP archive';
  }
  if (
    raw.length >= 5 &&
    raw[0] === 0x25 &&
    raw[1] === 0x50 &&
    raw[2] === 0x44 &&
    raw[3] === 0x46 &&
    raw[4] === 0x2d
  ) {
    return 'a PDF document';
  }
  const probeLen = Math.min(raw.length, 64);
  if (probeLen >= 8) {
    let allText = true;
    for (let i = 0; i < probeLen; i += 1) {
      const b = raw[i];
      const okText = b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b <= 0x7e);
      if (!okText) {
        allText = false;
        break;
      }
    }
    if (allText) {
      const head = new TextDecoder('ascii').decode(raw.subarray(0, probeLen)).trimStart();
      if (/^(<!DOCTYPE|<html|<svg|<\?xml|\{)/i.test(head)) {
        return 'markup or JSON text';
      }
    }
  }
  return null;
}

export function validateOtaImage(raw: Uint8Array, target: UpgradeTargetId): OtaValidationResult {
  if (raw.length === 0) {
    return { ok: false, error: 'File is empty.' };
  }

  if (target === 'GIF') {
    if (raw.length > OTA_GIF_MAX_BYTES) {
      return {
        ok: false,
        error: `Image is ${raw.length.toLocaleString('en-US')} B, above the ${(OTA_GIF_MAX_BYTES / 1024).toFixed(0)} KiB safety limit.`,
      };
    }
    const gif = inspectGifHeader(raw);
    if (!gif) {
      return {
        ok: false,
        error: 'Blocked: file does not have a valid GIF89a header.',
      };
    }
    if (gif.version !== 'GIF89a') {
      return {
        ok: false,
        error: `Blocked: found ${gif.version}, but the charger expects GIF89a.`,
      };
    }
    if (!gif.matchesChargerCanvas) {
      return {
        ok: false,
        error: `Blocked: GIF dimensions are ${gif.width} × ${gif.height}, expected 190 × 190.`,
      };
    }
    if (raw[raw.length - 1] !== 0x3b) {
      return {
        ok: false,
        error: 'Blocked: GIF is truncated or missing the 0x3B trailer byte.',
      };
    }
    return { ok: true, error: null };
  }

  const badKind = detectNonFirmwareKind(raw);
  if (badKind) {
    return {
      ok: false,
      error: `Blocked to prevent bricking: file is ${badKind}, not ${UPGRADE_TARGETS[target].label}.`,
    };
  }
  if (raw.length < OTA_FIRMWARE_MIN_BYTES) {
    return {
      ok: false,
      error: `Blocked: firmware image is too small (${raw.length} B, minimum ${OTA_FIRMWARE_MIN_BYTES} B).`,
    };
  }
  if (raw.length > OTA_FIRMWARE_MAX_BYTES) {
    return {
      ok: false,
      error: `Blocked: firmware image exceeds the ${(OTA_FIRMWARE_MAX_BYTES / (1024 * 1024)).toFixed(0)} MiB safety limit.`,
    };
  }
  return { ok: true, error: null };
}

export function computeGifChecksum(raw: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < raw.length; i += 1) {
    sum = (sum + raw[i]) >>> 0;
  }
  return sum >>> 0;
}

export function prepareOtaPayload(raw: Uint8Array, target: UpgradeTargetId): PreparedOta {
  const spec = UPGRADE_TARGETS[target];
  let sendData: Uint8Array;
  let gifChecksum: number | null = null;

  if (spec.appendsGifChecksum) {
    gifChecksum = computeGifChecksum(raw);
    sendData = new Uint8Array(raw.length + 4);
    sendData.set(raw, 0);
    sendData.set(u32LeToBytes(gifChecksum), raw.length);
  } else {
    sendData = raw.slice();
  }

  const chunkCount = Math.max(1, Math.ceil(sendData.length / OTA_CHUNK_SIZE));
  let totalPaddedPayloadBytes = 0;
  for (let offset = 0; offset < sendData.length; offset += OTA_CHUNK_SIZE) {
    const chunkLen = Math.min(OTA_CHUNK_SIZE, sendData.length - offset);
    const pad = (OTA_ALIGN_BYTES - (chunkLen & 0x0f)) & 0x0f;
    totalPaddedPayloadBytes += 4 + chunkLen + pad;
  }

  return {
    target,
    upgradeType: spec.upgradeType,
    rawSize: raw.length,
    sendData,
    gifChecksum,
    chunkCount,
    totalPaddedPayloadBytes,
  };
}

export function buildUpgradeStartPayload(upgradeType: number, totalSize: number): Uint8Array {
  const out = new Uint8Array(5);
  out[0] = upgradeType & 0xff;
  out.set(u32LeToBytes(totalSize), 1);
  return out;
}

export function buildUpgradeDataPayload(offset: number, chunk: Uint8Array): Uint8Array {
  const pad = (OTA_ALIGN_BYTES - (chunk.length & 0x0f)) & 0x0f;
  const out = new Uint8Array(4 + chunk.length + pad);
  out.set(u32LeToBytes(offset), 0);
  out.set(chunk, 4);
  return out;
}

export function bytesToHex(bytes: Uint8Array, maxBytes?: number): string {
  const limit = maxBytes !== undefined ? Math.min(bytes.length, maxBytes) : bytes.length;
  const parts: string[] = [];
  for (let i = 0; i < limit; i += 1) {
    parts.push(bytes[i].toString(16).padStart(2, '0').toUpperCase());
  }
  return maxBytes !== undefined && bytes.length > maxBytes
    ? `${parts.join(' ')} … (+${bytes.length - maxBytes}B)`
    : parts.join(' ');
}

export function describeFrame(frame: ParsedFrame, direction: 'TX' | 'RX'): string {
  const name = COMMAND_NAMES[frame.cmd] ?? `CMD_0x${frame.cmd.toString(16).padStart(2, '0')}`;
  if (direction === 'RX' && frame.status !== 0) {
    return `${name} · ${formatErrorStatus(frame.status)}`;
  }
  if (frame.cmd === BleCommand.CONTROL && direction === 'TX') {
    const tlvs = decodeTlv(frame.payload);
    const summary = tlvs
      .map((t) => `T0x${t.tag.toString(16).padStart(2, '0')}=${bytesToHex(t.value)}`)
      .join(', ');
    return `${name} · ${summary || 'empty'}`;
  }
  if (frame.cmd === BleCommand.UPGRADE_START && direction === 'TX' && frame.payload.length >= 5) {
    const type = frame.payload[0];
    const size = bytesToU32Le(frame.payload, 1);
    return `${name} · type=0x${type.toString(16).padStart(2, '0')} size=${size}B`;
  }
  if (frame.cmd === BleCommand.UPGRADE_DATA && direction === 'TX' && frame.payload.length >= 4) {
    const offset = bytesToU32Le(frame.payload, 0);
    return `${name} · off=${offset} (${frame.payload.length - 4}B aligned)`;
  }
  if (frame.cmd === BleCommand.UPGRADE_END && direction === 'RX') {
    const ok = frame.payload.length > 0 && frame.payload[0] === 0x01;
    return `${name} · ${ok ? 'VERIFIED (0x01)' : `FAIL (0x${(frame.payload[0] ?? 0).toString(16)})`}`;
  }
  return `${name} · ${frame.payload.length}B`;
}
