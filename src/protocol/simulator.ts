import {
  BleCommand,
  ChargingMode,
  DynamicTag,
  MODEL_SPECS,
  type ChargingModeValue,
  type PortKey,
  type SupportedModelId,
} from './constants';
import {
  buildFrame,
  bytesToU32Le,
  createEmptyDynamicTelemetry,
  decodeDynamicInfo,
  decodeTlv,
  encodeDynamicInfo,
  encodeTlv,
  encodeUtf8Tlv,
  parseFrame,
  type DynamicTelemetry,
  type ParsedFrame,
} from './codec';
import { computeGifChecksum } from './ota';
import type { ChargerTransport } from './transport';

interface SimDevicePreset {
  voltageV: number;
  baseDemandW: number;
  connected: boolean;
}

interface SimOtaState {
  upgradeType: number;
  expectedSize: number;
  buffer: Uint8Array;
  receivedBytes: number;
}

const DEFAULT_LOADS: Record<SupportedModelId, Record<PortKey, SimDevicePreset>> = {
  'AOC-C025': {
    c1: { voltageV: 28.0, baseDemandW: 118.4, connected: true },
    c2: { voltageV: 20.0, baseDemandW: 44.2, connected: true },
    c3: { voltageV: 9.0, baseDemandW: 14.8, connected: true },
    a1: { voltageV: 5.1, baseDemandW: 0, connected: false },
  },
  'AOC-C024': {
    c1: { voltageV: 20.0, baseDemandW: 86.5, connected: true },
    c2: { voltageV: 9.0, baseDemandW: 24.4, connected: true },
    c3: { voltageV: 0, baseDemandW: 0, connected: false },
    a1: { voltageV: 5.0, baseDemandW: 9.2, connected: true },
  },
  'AOC-P017': {
    c1: { voltageV: 20.0, baseDemandW: 62.0, connected: true },
    c2: { voltageV: 9.0, baseDemandW: 18.6, connected: true },
    c3: { voltageV: 0, baseDemandW: 0, connected: false },
    a1: { voltageV: 5.0, baseDemandW: 0, connected: false },
  },
};

export class SimulatedChargerTransport implements ChargerTransport {
  readonly mode = 'simulated' as const;
  private readonly modelId: SupportedModelId;
  private readonly latencyMs: number;
  private readonly frameListeners = new Set<(frame: ParsedFrame) => void>();
  private readonly disconnectListeners = new Set<() => void>();
  private telemetry: DynamicTelemetry;
  private connected = false;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private tickCount = 0;
  private ota: SimOtaState | null = null;
  private mcuVersion = 'v2.4.18';
  private uiAssetCounter = 1;

  constructor(modelId: SupportedModelId = 'AOC-C025', latencyMs = 24) {
    this.modelId = modelId;
    this.latencyMs = latencyMs;
    this.telemetry = this.buildInitialTelemetry(modelId);
  }

  get label(): string {
    return `${this.modelId} (Simulated)`;
  }

  private buildInitialTelemetry(modelId: SupportedModelId): DynamicTelemetry {
    const spec = MODEL_SPECS[modelId];
    const t = createEmptyDynamicTelemetry();
    t.chargingMode = ChargingMode.SMART;
    t.powerBankMode = spec.hasBatteryCapacity ? 1 : null;
    t.keepScreenOn = true;
    t.capacityTotal = spec.hasBatteryCapacity ? 27600 : 0;
    t.capacityCurrent = spec.hasBatteryCapacity ? 23180 : 0;
    t.temperatureC = 43;

    for (const key of spec.ports) {
      t.ports[key].targetW = spec.defaultTargetsW[key];
      t.ports[key].enabled = true;
    }
    this.recomputeElectricals(t, 0);
    return t;
  }

  private recomputeElectricals(t: DynamicTelemetry, tick: number): void {
    const spec = MODEL_SPECS[this.modelId];
    const loads = DEFAULT_LOADS[this.modelId];
    let totalW = 0;

    for (const key of spec.ports) {
      const port = t.ports[key];
      const preset = loads[key];
      if (!port.enabled || !preset.connected) {
        port.voltageV = 0;
        port.currentA = 0;
        port.powerW = 0;
        continue;
      }

      const modeCap = this.effectiveCapW(key, t.chargingMode, port.targetW);
      const ripple = Math.sin((tick + key.charCodeAt(0)) * 0.45) * 0.6;
      const rawW = Math.min(preset.baseDemandW, modeCap) + ripple;
      const clampedW = Math.max(0.5, Math.min(modeCap, rawW));
      const v = preset.voltageV + Math.sin(tick * 0.25) * 0.04;
      const a = v > 0 ? clampedW / v : 0;

      port.voltageV = Number(v.toFixed(2));
      port.currentA = Number(a.toFixed(2));
      port.powerW = Number(clampedW.toFixed(1));
      totalW += port.powerW;
    }

    if (totalW > spec.maxTotalW) {
      const scale = spec.maxTotalW / totalW;
      totalW = 0;
      for (const key of spec.ports) {
        const port = t.ports[key];
        if (port.powerW > 0) {
          port.powerW = Number((port.powerW * scale).toFixed(1));
          port.currentA = port.voltageV > 0 ? Number((port.powerW / port.voltageV).toFixed(2)) : 0;
          totalW += port.powerW;
        }
      }
    }

    const targetTemp = Math.round(28 + (totalW / spec.maxTotalW) * 28);
    if (t.temperatureC < targetTemp) t.temperatureC += 1;
    else if (t.temperatureC > targetTemp) t.temperatureC -= 1;
  }

  private effectiveCapW(key: PortKey, mode: ChargingModeValue, customTargetW: number): number {
    const spec = MODEL_SPECS[this.modelId];
    const hwMax = spec.portMaxW[key];
    if (mode === ChargingMode.CUSTOM) {
      return Math.min(hwMax, Math.max(5, customTargetW));
    }
    if (mode === ChargingMode.TURBO) {
      if (key === 'c1') return hwMax;
      if (key === 'c2') return Math.min(hwMax, 65);
      if (key === 'c3') return Math.min(hwMax, 20);
      return Math.min(hwMax, 15);
    }
    return spec.defaultTargetsW[key];
  }

  async connect(): Promise<void> {
    this.connected = true;
    this.tickTimer = setInterval(() => {
      if (!this.connected) return;
      this.tickCount += 1;
      this.recomputeElectricals(this.telemetry, this.tickCount);
    }, 1000);
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private emitRaw(raw: Uint8Array): void {
    const parsed = parseFrame(raw);
    for (const cb of this.frameListeners) {
      cb(parsed);
    }
  }

  async sendRaw(frameBytes: Uint8Array): Promise<void> {
    if (!this.connected) {
      throw new Error('Simulated charger not connected');
    }
    const req = parseFrame(frameBytes);

    const delayMs = req.cmd === BleCommand.UPGRADE_DATA ? Math.min(12, this.latencyMs) : this.latencyMs;
    if (delayMs > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    }
    if (!this.connected) return;

    const spec = MODEL_SPECS[this.modelId];

    switch (req.cmd) {
      case BleCommand.GET_MODULE_INFO: {
        const mac =
          this.modelId === 'AOC-C025'
            ? new Uint8Array([0xac, 0x02, 0x5f, 0x24, 0x00, 0x25])
            : this.modelId === 'AOC-C024'
              ? new Uint8Array([0xac, 0x02, 0x4f, 0x17, 0x00, 0x24])
              : new Uint8Array([0xac, 0x01, 0x7f, 0x17, 0x00, 0x17]);
        const payload = encodeTlv([
          encodeUtf8Tlv(1, 'AOHi'),
          encodeUtf8Tlv(2, this.modelId),
          encodeUtf8Tlv(3, 'v1.8.4-BLE'),
          encodeUtf8Tlv(4, `SIM-${this.modelId.replace('AOC-', '')}-0421`),
          { tag: 5, value: mac },
        ]);
        this.emitRaw(buildFrame(req.cmd, req.seq, payload, 0x00));
        break;
      }
      case BleCommand.GET_MCU_INFO: {
        const payload = encodeTlv([
          encodeUtf8Tlv(1, 'Cmsemicon'),
          encodeUtf8Tlv(2, 'BAT32G139'),
          encodeUtf8Tlv(3, `${this.mcuVersion} · UI#${this.uiAssetCounter}`),
        ]);
        this.emitRaw(buildFrame(req.cmd, req.seq, payload, 0x00));
        break;
      }
      case BleCommand.GET_OTHER_INFO: {
        const entries = [
          encodeUtf8Tlv(1, 'PD3.1-v1.12'),
          encodeUtf8Tlv(2, 'PD3.1-v1.12'),
          encodeUtf8Tlv(3, 'QC4-v1.04'),
        ];
        if (spec.ports.includes('c3')) {
          entries.push(encodeUtf8Tlv(4, 'PD3.0-v1.09'));
        }
        this.emitRaw(buildFrame(req.cmd, req.seq, encodeTlv(entries), 0x00));
        break;
      }
      case BleCommand.GET_DYNAMIC_INFO: {
        const payload = encodeDynamicInfo(this.telemetry, spec.ports);
        this.emitRaw(buildFrame(req.cmd, req.seq, payload, 0x00));
        break;
      }
      case BleCommand.CONTROL: {
        if (
          !spec.hasBatteryCapacity &&
          decodeTlv(req.payload).some((entry) => entry.tag === DynamicTag.POWER_BANK_MODE)
        ) {
          this.emitRaw(buildFrame(req.cmd, req.seq, new Uint8Array(0), 0x02));
          break;
        }
        this.telemetry = decodeDynamicInfo(req.payload, this.telemetry);
        this.recomputeElectricals(this.telemetry, this.tickCount);
        this.emitRaw(buildFrame(req.cmd, req.seq, new Uint8Array(0), 0x00));
        const notifyPayload = encodeDynamicInfo(this.telemetry, spec.ports);
        this.emitRaw(buildFrame(BleCommand.DYNAMIC_CHANGE_NOTIFY, 0x00, notifyPayload, 0x00));
        break;
      }
      case BleCommand.UPGRADE_START: {
        if (req.payload.length < 5) {
          this.emitRaw(buildFrame(req.cmd, req.seq, new Uint8Array(0), 0x01));
          return;
        }
        const upgradeType = req.payload[0];
        const expectedSize = bytesToU32Le(req.payload, 1);
        this.ota = {
          upgradeType,
          expectedSize,
          buffer: new Uint8Array(expectedSize),
          receivedBytes: 0,
        };
        this.emitRaw(buildFrame(req.cmd, req.seq, new Uint8Array(0), 0x00));
        break;
      }
      case BleCommand.UPGRADE_DATA: {
        if (!this.ota || req.payload.length < 4) {
          this.emitRaw(buildFrame(req.cmd, req.seq, new Uint8Array(0), 0x01));
          return;
        }
        const offset = bytesToU32Le(req.payload, 0);
        const alignedData = req.payload.slice(4);
        const copyLen = Math.min(alignedData.length, Math.max(0, this.ota.expectedSize - offset));
        if (copyLen > 0) {
          this.ota.buffer.set(alignedData.slice(0, copyLen), offset);
          this.ota.receivedBytes = Math.max(this.ota.receivedBytes, offset + copyLen);
        }
        // Real AOC-C025 hardware sends no RX notification for valid 0x08 data chunks.
        break;
      }
      case BleCommand.UPGRADE_END: {
        let verified = false;
        if (this.ota && this.ota.receivedBytes >= this.ota.expectedSize) {
          if (this.ota.upgradeType === 0x03 && this.ota.expectedSize > 4) {
            const body = this.ota.buffer.slice(0, this.ota.expectedSize - 4);
            const trailer = bytesToU32Le(this.ota.buffer, this.ota.expectedSize - 4);
            verified = computeGifChecksum(body) === trailer;
            if (verified) this.uiAssetCounter += 1;
          } else {
            verified = this.ota.expectedSize > 0;
            if (verified && this.ota.upgradeType === 0x02) {
              this.mcuVersion = 'v2.4.19-ota';
            }
          }
        }
        this.ota = null;
        this.emitRaw(buildFrame(req.cmd, req.seq, new Uint8Array([verified ? 0x01 : 0x00]), 0x00));
        break;
      }
      case BleCommand.FACTORY_RESET: {
        this.telemetry = this.buildInitialTelemetry(this.modelId);
        this.emitRaw(buildFrame(req.cmd, req.seq, new Uint8Array(0), 0x00));
        const notifyPayload = encodeDynamicInfo(this.telemetry, spec.ports);
        this.emitRaw(buildFrame(BleCommand.DYNAMIC_CHANGE_NOTIFY, 0x00, notifyPayload, 0x00));
        break;
      }
      default: {
        this.emitRaw(buildFrame(req.cmd, req.seq, new Uint8Array(0), 0x01));
      }
    }
  }

  onFrame(cb: (frame: ParsedFrame) => void): () => void {
    this.frameListeners.add(cb);
    return () => this.frameListeners.delete(cb);
  }

  onDisconnect(cb: () => void): () => void {
    this.disconnectListeners.add(cb);
    return () => this.disconnectListeners.delete(cb);
  }
}

export function createSyntheticTestBin(sizeBytes = 2048): Uint8Array {
  const len = Math.max(32, sizeBytes);
  const bytes = new Uint8Array(len);
  // Valid 190x190 GIF89a header + 0x3B trailer so synthetic simulator assets pass GIF validation
  const header = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0xbe, 0x00, 0xbe, 0x00, 0xf7, 0x00, 0x00];
  bytes.set(header, 0);
  for (let i = header.length; i < len - 1; i += 1) {
    bytes[i] = (i * 37 + 0x5a) & 0xff;
  }
  bytes[len - 1] = 0x3b;
  return bytes;
}
