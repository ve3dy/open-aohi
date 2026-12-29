import {
  OTA_ALIGN_BYTES,
  OTA_CHUNK_SIZE,
  OTA_FIRMWARE_MAX_BYTES,
  OTA_FIRMWARE_MIN_BYTES,
  OTA_GIF_MAX_BYTES,
  UPGRADE_TARGETS,
  type UpgradeTargetId,
} from './constants';
import { u32LeToBytes } from './codec';

export interface PreparedOta {
  target: UpgradeTargetId;
  upgradeType: number;
  rawSize: number;
  sendData: Uint8Array;
  gifChecksum: number | null;
  chunkCount: number;
  totalPaddedPayloadBytes: number;
}

export interface GifHeaderInfo {
  version: 'GIF89a' | 'GIF87a';
  width: number;
  height: number;
  hasGlobalColorTable: boolean;
  globalColorCount: number;
  matchesChargerCanvas: boolean;
}

export interface OtaValidationResult {
  ok: boolean;
  error: string | null;
}

interface BinarySignature {
  kind: string;
  minLength: number;
  checks: ReadonlyArray<{ offset: number; bytes: readonly number[] }>;
}

const NON_FIRMWARE_SIGNATURES: readonly BinarySignature[] = [
  {
    kind: 'a PNG image',
    minLength: 8,
    checks: [{ offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }],
  },
  {
    kind: 'a JPEG image',
    minLength: 3,
    checks: [{ offset: 0, bytes: [0xff, 0xd8, 0xff] }],
  },
  {
    kind: 'a WebP image',
    minLength: 12,
    checks: [
      { offset: 0, bytes: [0x52, 0x49, 0x46, 0x46] },
      { offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] },
    ],
  },
  {
    kind: 'a ZIP archive',
    minLength: 4,
    checks: [{ offset: 0, bytes: [0x50, 0x4b, 0x03, 0x04] }],
  },
  {
    kind: 'a PDF document',
    minLength: 5,
    checks: [{ offset: 0, bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] }],
  },
];

const asciiDecoder = new TextDecoder('ascii');

function matchesSignature(raw: Uint8Array, sig: BinarySignature): boolean {
  if (raw.length < sig.minLength) return false;
  return sig.checks.every(({ offset, bytes }) =>
    bytes.every((b, idx) => raw[offset + idx] === b),
  );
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

function detectNonFirmwareKind(raw: Uint8Array): string | null {
  if (inspectGifHeader(raw)) return 'a GIF image';
  const matched = NON_FIRMWARE_SIGNATURES.find((sig) => matchesSignature(raw, sig));
  if (matched) return matched.kind;

  const probeLen = Math.min(raw.length, 64);
  if (probeLen < 8) return null;
  for (let i = 0; i < probeLen; i += 1) {
    const b = raw[i];
    if (b !== 0x09 && b !== 0x0a && b !== 0x0d && (b < 0x20 || b > 0x7e)) {
      return null;
    }
  }
  const head = asciiDecoder.decode(raw.subarray(0, probeLen)).trimStart();
  return /^(<!DOCTYPE|<html|<svg|<\?xml|\{)/i.test(head) ? 'markup or JSON text' : null;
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
      return { ok: false, error: 'Blocked: file does not have a valid GIF89a header.' };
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
      return { ok: false, error: 'Blocked: GIF is truncated or missing the 0x3B trailer byte.' };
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
  if (sendData.length > 0) {
    const fullChunks = Math.floor(sendData.length / OTA_CHUNK_SIZE);
    const tailLen = sendData.length % OTA_CHUNK_SIZE;
    const tailPad = tailLen > 0 ? (OTA_ALIGN_BYTES - (tailLen & 0x0f)) & 0x0f : 0;
    totalPaddedPayloadBytes =
      fullChunks * (4 + OTA_CHUNK_SIZE) + (tailLen > 0 ? 4 + tailLen + tailPad : 0);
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
