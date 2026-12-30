import {
  AOHI_ALT_SERVICE_UUID,
  AOHI_BLE_FILTERS,
  AOHI_NOTIFY_CHAR_UUID,
  AOHI_SERVICE_UUID,
  AOHI_WRITE_CHAR_UUID,
  BleCommand,
  COMMAND_DEFAULT_TIMEOUT_MS,
  COMMAND_NAMES,
  OTA_CHUNK_SIZE,
  OTA_END_SETTLE_MS,
  OTA_END_TIMEOUT_MS,
  OTA_MAX_RETRIES,
  OTA_RETRY_DELAY_MS,
  OTA_START_TIMEOUT_MS,
  computeOtaEndTimeoutMs,
  formatErrorStatus,
  resolveBleChunkPaceMs,
  type UpgradeTargetId,
} from './constants';
import {
  FrameStreamAssembler,
  buildParsedFrame,
  bytesToHex,
  decodeDynamicInfo,
  decodeMcuInfo,
  decodeModuleInfo,
  decodeOtherInfo,
  describeFrame,
  encodeControlTlvs,
  type ControlPatch,
  type DynamicTelemetry,
  type McuInfo,
  type ModuleInfo,
  type OtherInfo,
  type ParsedFrame,
} from './codec';
import {
  buildUpgradeDataPayload,
  buildUpgradeStartPayload,
  prepareOtaPayload,
  validateOtaImage,
} from './ota';

export interface ChargerTransport {
  readonly mode: 'ble' | 'simulated';
  readonly label: string;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  sendRaw(frame: Uint8Array): Promise<void>;
  onFrame(cb: (frame: ParsedFrame) => void): () => void;
  onDisconnect(cb: () => void): () => void;
}

export interface FrameLogEntry {
  id: number;
  timestamp: number;
  direction: 'TX' | 'RX';
  seq: number;
  cmd: number;
  cmdName: string;
  status: number;
  hex: string;
  byteCount: number;
  summary: string;
}

export interface OtaProgress {
  phase: 'starting' | 'streaming' | 'verifying' | 'done' | 'error' | 'aborted';
  sentBytes: number;
  totalBytes: number;
  chunkIndex: number;
  chunkCount: number;
  retries: number;
  message: string;
}

export interface DeviceSnapshot {
  moduleInfo: ModuleInfo;
  mcuInfo: McuInfo;
  otherInfo: OtherInfo;
  telemetry: DynamicTelemetry;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function isWebBluetoothAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator && !!navigator.bluetooth;
}

export function formatBluetoothError(err: unknown): string | null {
  const name = err instanceof Error ? err.name : '';
  const raw = (err instanceof Error ? err.message : String(err ?? '')).trim();

  if (/globally disabled|web bluetooth.*disabled/i.test(raw)) {
    return 'Web Bluetooth is disabled in this browser. Enable Web Bluetooth in browser flags (Brave: brave://flags/#brave-web-bluetooth-api, Linux Chromium: chrome://flags/#enable-experimental-web-platform-features) and relaunch, or open this page in Chrome, Edge, or Samsung Internet.';
  }

  if (
    /web bluetooth.*not supported/i.test(raw) ||
    (name === 'NotSupportedError' && !/GATT|characteristic|descriptor|service/i.test(raw))
  ) {
    return 'This browser does not support Web Bluetooth pairing. Open this page in Chrome, Edge, or Samsung Internet, or in Bluefy on iOS.';
  }

  if (/adapter not available|powered off|bluetooth.*unavailable/i.test(raw)) {
    return 'Bluetooth is turned off or unavailable. Turn on Bluetooth on this device (and allow Nearby devices if prompted) and try again.';
  }

  if (
    /no GATT server|AOHi GATT characteristics not found|No Services.*found|No Characteristics.*found/i.test(
      raw,
    )
  ) {
    return 'That device is not a supported AOHi charger. Pick your AOHi charger (for example, AOHi 170W Smart Charger appears as AOC-C024) and try again.';
  }

  if (
    name === 'NotFoundError' ||
    name === 'AbortError' ||
    /cancel(l)?ed|requestDevice\(\)\s*chooser|no device selected/i.test(raw)
  ) {
    return null;
  }

  if (
    name === 'NotAllowedError' ||
    name === 'SecurityError' ||
    /permission|not allowed|denied/i.test(raw)
  ) {
    return 'Browser blocked Bluetooth access. Allow Bluetooth for this site in your browser settings and try again.';
  }

  if (
    name === 'NetworkError' ||
    /GATT Server is disconnected|Connection attempt failed|GATT operation failed|GATT Error|not connected|Device disconnected/i.test(
      raw,
    )
  ) {
    return 'Could not reach the charger over Bluetooth. Close the AOHi app on your phone, wake the charger screen, and try again.';
  }

  if (/timed out after/i.test(raw)) {
    return 'The charger did not respond in time. Wake its screen, check that it is nearby, and try again.';
  }

  if (/overheating/i.test(raw)) {
    return 'Charger reported overheating. Unplug heavy loads, let it cool down, and try again.';
  }

  return raw || 'Unable to reach the charger. Check Bluetooth and try again.';
}

export interface WebBluetoothTransportOptions {
  showAllDevices?: boolean;
}

export class WebBluetoothTransport implements ChargerTransport {
  readonly mode = 'ble' as const;
  private readonly showAllDevices: boolean;
  private device: BluetoothDevice | null = null;
  private server: BluetoothRemoteGATTServer | null = null;
  private writeChar: BluetoothRemoteGATTCharacteristic | null = null;
  private notifyChar: BluetoothRemoteGATTCharacteristic | null = null;
  private readonly assembler = new FrameStreamAssembler();
  private readonly frameListeners = new Set<(frame: ParsedFrame) => void>();
  private readonly disconnectListeners = new Set<() => void>();
  private writeChain: Promise<void> = Promise.resolve();

  constructor(options: WebBluetoothTransportOptions = {}) {
    this.showAllDevices = options.showAllDevices ?? false;
  }

  get label(): string {
    return this.device?.name || 'AOHi BLE Charger';
  }

  private readonly handleNotify = (event: Event): void => {
    const target = event.target as BluetoothRemoteGATTCharacteristic | null;
    const value = target?.value;
    if (!value) return;
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    const frames = this.assembler.push(bytes);
    for (const frame of frames) {
      for (const listener of this.frameListeners) {
        listener(frame);
      }
    }
  };

  private readonly handleGattDisconnected = (): void => {
    this.cleanupHandles();
    for (const listener of this.disconnectListeners) {
      listener();
    }
  };

  async connect(): Promise<void> {
    if (!isWebBluetoothAvailable()) {
      throw new Error(
        'This browser does not support Web Bluetooth. Open Open AOHI in Chrome or Edge on desktop or Android, or in Bluefy on iOS.',
      );
    }

    const optionalServices = [AOHI_SERVICE_UUID, AOHI_ALT_SERVICE_UUID];
    const requestOptions: RequestDeviceOptions = this.showAllDevices
      ? {
          acceptAllDevices: true,
          optionalServices,
        }
      : {
          filters: AOHI_BLE_FILTERS,
          optionalServices,
        };

    const device = await navigator.bluetooth.requestDevice(requestOptions);

    this.device = device;
    device.addEventListener('gattserverdisconnected', this.handleGattDisconnected);

    if (!device.gatt) {
      throw new Error('Selected BLE device exposes no GATT server.');
    }
    const server = await device.gatt.connect();
    this.server = server;

    const services = await server.getPrimaryServices();
    let foundWrite: BluetoothRemoteGATTCharacteristic | null = null;
    let foundNotify: BluetoothRemoteGATTCharacteristic | null = null;

    for (const service of services) {
      const chars = await service.getCharacteristics();
      for (const ch of chars) {
        const uuid = ch.uuid.toLowerCase();
        if (uuid === AOHI_WRITE_CHAR_UUID) foundWrite = ch;
        if (uuid === AOHI_NOTIFY_CHAR_UUID) foundNotify = ch;
      }
    }

    if (!foundWrite || !foundNotify) {
      server.disconnect();
      throw new Error(
        `AOHi GATT characteristics not found (need ${AOHI_WRITE_CHAR_UUID} and ${AOHI_NOTIFY_CHAR_UUID}).`,
      );
    }

    this.writeChar = foundWrite;
    this.notifyChar = foundNotify;
    this.assembler.reset();

    await foundNotify.startNotifications();
    foundNotify.addEventListener('characteristicvaluechanged', this.handleNotify);
  }

  async disconnect(): Promise<void> {
    if (this.notifyChar) {
      this.notifyChar.removeEventListener('characteristicvaluechanged', this.handleNotify);
      try {
        await this.notifyChar.stopNotifications();
      } catch {
        // Device may already be disconnected
      }
    }
    if (this.device) {
      this.device.removeEventListener('gattserverdisconnected', this.handleGattDisconnected);
    }
    if (this.server?.connected) {
      this.server.disconnect();
    }
    this.cleanupHandles();
  }

  private cleanupHandles(): void {
    this.writeChar = null;
    this.notifyChar = null;
    this.server = null;
    this.assembler.reset();
  }

  sendRaw(frame: Uint8Array): Promise<void> {
    const task = this.writeChain.then(async () => {
      if (!this.writeChar) {
        throw new Error('BLE charger is not connected.');
      }
      const copy = new Uint8Array(frame);
      if (!this.writeChar.properties.write && this.writeChar.properties.writeWithoutResponse) {
        await this.writeChar.writeValueWithoutResponse(copy);
      } else {
        await this.writeChar.writeValueWithResponse(copy);
      }
    });
    this.writeChain = task.catch(() => undefined);
    return task;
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

interface PendingRequest {
  cmd: number;
  seq: number;
  resolve: (frame: ParsedFrame) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

let globalLogSeq = 0;

export class AohiClient {
  private readonly transport: ChargerTransport;
  private seq = 0;
  private isConnected = false;
  private otaStreamError: Error | null = null;
  private readonly pending: PendingRequest[] = [];
  private readonly unsubFrame: () => void;
  private readonly unsubDisconnect: () => void;
  private readonly logListeners = new Set<(entry: FrameLogEntry) => void>();
  private readonly notifyListeners = new Set<(payload: Uint8Array) => void>();
  private readonly disconnectListeners = new Set<() => void>();

  constructor(transport: ChargerTransport) {
    this.transport = transport;
    this.unsubFrame = transport.onFrame((frame) => this.handleIncoming(frame));
    this.unsubDisconnect = transport.onDisconnect(() => {
      this.isConnected = false;
      this.otaStreamError = new Error('Charger disconnected during transfer');
      this.rejectAllPending(new Error('Charger disconnected'));
      for (const cb of this.disconnectListeners) cb();
    });
  }

  get mode(): 'ble' | 'simulated' {
    return this.transport.mode;
  }

  get label(): string {
    return this.transport.label;
  }

  onLog(cb: (entry: FrameLogEntry) => void): () => void {
    this.logListeners.add(cb);
    return () => this.logListeners.delete(cb);
  }

  onDynamicNotify(cb: (payload: Uint8Array) => void): () => void {
    this.notifyListeners.add(cb);
    return () => this.notifyListeners.delete(cb);
  }

  onDisconnect(cb: () => void): () => void {
    this.disconnectListeners.add(cb);
    return () => this.disconnectListeners.delete(cb);
  }

  async connect(): Promise<void> {
    await this.transport.connect();
    this.isConnected = true;
  }

  async disconnect(): Promise<void> {
    this.isConnected = false;
    this.rejectAllPending(new Error('Disconnected by user'));
    this.unsubFrame();
    this.unsubDisconnect();
    await this.transport.disconnect();
  }

  private emitLog(frame: ParsedFrame, direction: 'TX' | 'RX'): void {
    const entry: FrameLogEntry = {
      id: ++globalLogSeq,
      timestamp: Date.now(),
      direction,
      seq: frame.seq,
      cmd: frame.cmd,
      cmdName: COMMAND_NAMES[frame.cmd] ?? `0x${frame.cmd.toString(16).padStart(2, '0')}`,
      status: frame.status,
      hex: bytesToHex(frame.raw, 48),
      byteCount: frame.raw.length,
      summary: describeFrame(frame, direction),
    };
    for (const cb of this.logListeners) cb(entry);
  }

  private handleIncoming(frame: ParsedFrame): void {
    this.emitLog(frame, 'RX');

    if (frame.cmd === BleCommand.DYNAMIC_CHANGE_NOTIFY) {
      for (const cb of this.notifyListeners) cb(frame.payload);
      return;
    }

    if (frame.cmd === BleCommand.UPGRADE_DATA && frame.status !== 0x00) {
      this.otaStreamError = new Error(
        `UPGRADE_DATA failed: ${formatErrorStatus(frame.status)}`,
      );
      return;
    }

    let idx = this.pending.findIndex((p) => p.cmd === frame.cmd && p.seq === frame.seq);
    if (idx === -1) {
      idx = this.pending.findIndex((p) => p.cmd === frame.cmd);
    }
    if (idx === -1) return;

    const [req] = this.pending.splice(idx, 1);
    clearTimeout(req.timer);

    if (frame.status !== 0x00) {
      req.reject(
        new Error(
          `${COMMAND_NAMES[frame.cmd] ?? `0x${frame.cmd.toString(16)}`} failed: ${formatErrorStatus(frame.status)}`,
        ),
      );
      return;
    }
    req.resolve(frame);
  }

  private rejectAllPending(err: Error): void {
    while (this.pending.length > 0) {
      const req = this.pending.shift();
      if (req) {
        clearTimeout(req.timer);
        req.reject(err);
      }
    }
  }

  private nextTxFrame(cmd: number, payload: Uint8Array): ParsedFrame {
    const seq = this.seq & 0xff;
    this.seq = (this.seq + 1) & 0xff;
    const frame = buildParsedFrame(cmd, seq, payload);
    this.emitLog(frame, 'TX');
    return frame;
  }

  async sendCommand(
    cmd: number,
    payload: Uint8Array = new Uint8Array(0),
    timeoutMs = COMMAND_DEFAULT_TIMEOUT_MS,
  ): Promise<ParsedFrame> {
    const tx = this.nextTxFrame(cmd, payload);
    const { seq, raw } = tx;

    const { promise, resolve, reject } = Promise.withResolvers<ParsedFrame>();
    const timer = setTimeout(() => {
      const idx = this.pending.findIndex((p) => p.cmd === cmd && p.seq === seq);
      if (idx !== -1) this.pending.splice(idx, 1);
      reject(
        new Error(
          `${COMMAND_NAMES[cmd] ?? `0x${cmd.toString(16)}`} timed out after ${timeoutMs} ms`,
        ),
      );
    }, timeoutMs);

    this.pending.push({ cmd, seq, resolve, reject, timer });

    this.transport.sendRaw(raw).catch((err: unknown) => {
      const idx = this.pending.findIndex((p) => p.cmd === cmd && p.seq === seq);
      if (idx !== -1) {
        this.pending.splice(idx, 1);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });

    return promise;
  }

  private async sendFrameNoReply(
    cmd: number,
    payload: Uint8Array = new Uint8Array(0),
  ): Promise<void> {
    const tx = this.nextTxFrame(cmd, payload);
    await this.transport.sendRaw(tx.raw);
  }

  async getModuleInfo(): Promise<ModuleInfo> {
    const res = await this.sendCommand(BleCommand.GET_MODULE_INFO);
    return decodeModuleInfo(res.payload);
  }

  async getMcuInfo(): Promise<McuInfo> {
    const res = await this.sendCommand(BleCommand.GET_MCU_INFO);
    return decodeMcuInfo(res.payload);
  }

  async getOtherInfo(): Promise<OtherInfo> {
    const res = await this.sendCommand(BleCommand.GET_OTHER_INFO);
    return decodeOtherInfo(res.payload);
  }

  async getDynamicInfo(base?: DynamicTelemetry): Promise<DynamicTelemetry> {
    const res = await this.sendCommand(BleCommand.GET_DYNAMIC_INFO);
    return decodeDynamicInfo(res.payload, base);
  }

  async readDeviceSnapshot(base?: DynamicTelemetry): Promise<DeviceSnapshot> {
    const moduleInfo = await this.getModuleInfo();
    const mcuInfo = await this.getMcuInfo();
    const otherInfo = await this.getOtherInfo();
    const telemetry = await this.getDynamicInfo(base);
    return { moduleInfo, mcuInfo, otherInfo, telemetry };
  }

  async sendControl(patch: ControlPatch): Promise<void> {
    const payload = encodeControlTlvs(patch);
    if (payload.length === 0) return;
    await this.sendCommand(BleCommand.CONTROL, payload);
  }

  async factoryReset(): Promise<void> {
    await this.sendCommand(BleCommand.FACTORY_RESET);
  }

  async flashOta(
    raw: Uint8Array,
    target: UpgradeTargetId,
    onProgress: (progress: OtaProgress) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const validation = validateOtaImage(raw, target);
    if (!validation.ok) {
      throw new Error(validation.error ?? 'Invalid OTA image');
    }
    const plan = prepareOtaPayload(raw, target);
    const paceMs = resolveBleChunkPaceMs();
    let retries = 0;
    this.otaStreamError = null;

    onProgress({
      phase: 'starting',
      sentBytes: 0,
      totalBytes: plan.sendData.length,
      chunkIndex: 0,
      chunkCount: plan.chunkCount,
      retries: 0,
      message: `Erasing flash via 0x07 UPGRADE_START (${plan.sendData.length} B, type 0x${plan.upgradeType.toString(16).padStart(2, '0')})…`,
    });

    const startPayload = buildUpgradeStartPayload(plan.upgradeType, plan.sendData.length);
    await this.sendCommand(BleCommand.UPGRADE_START, startPayload, OTA_START_TIMEOUT_MS);

    const checkAbortOrStreamError = (sentBytes: number, chunkIndex: number) => {
      if (signal?.aborted) {
        onProgress({
          phase: 'aborted',
          sentBytes,
          totalBytes: plan.sendData.length,
          chunkIndex,
          chunkCount: plan.chunkCount,
          retries,
          message: 'Transfer cancelled by operator.',
        });
        throw new Error('OTA transfer cancelled');
      }
      if (this.otaStreamError) {
        throw this.otaStreamError;
      }
    };

    let chunkIndex = 0;
    for (let offset = 0; offset < plan.sendData.length; offset += OTA_CHUNK_SIZE) {
      checkAbortOrStreamError(offset, chunkIndex);

      const slice = plan.sendData.subarray(
        offset,
        Math.min(offset + OTA_CHUNK_SIZE, plan.sendData.length),
      );
      const chunkPayload = buildUpgradeDataPayload(offset, slice);

      let attempt = 0;
      while (true) {
        try {
          await this.sendFrameNoReply(BleCommand.UPGRADE_DATA, chunkPayload);
          break;
        } catch (err) {
          if (!this.isConnected || signal?.aborted) {
            throw err;
          }
          attempt += 1;
          retries += 1;
          if (attempt > OTA_MAX_RETRIES) {
            throw err;
          }
          onProgress({
            phase: 'streaming',
            sentBytes: offset,
            totalBytes: plan.sendData.length,
            chunkIndex,
            chunkCount: plan.chunkCount,
            retries,
            message: `Chunk ${chunkIndex + 1}/${plan.chunkCount} retry ${attempt}/${OTA_MAX_RETRIES}…`,
          });
          await sleep(OTA_RETRY_DELAY_MS, signal);
          checkAbortOrStreamError(offset, chunkIndex);
        }
      }

      chunkIndex += 1;
      const sentBytes = Math.min(offset + slice.length, plan.sendData.length);
      onProgress({
        phase: 'streaming',
        sentBytes,
        totalBytes: plan.sendData.length,
        chunkIndex,
        chunkCount: plan.chunkCount,
        retries,
        message: `Streaming chunk ${chunkIndex}/${plan.chunkCount} (${sentBytes}/${plan.sendData.length} B)`,
      });

      if (this.transport.mode === 'ble' && sentBytes < plan.sendData.length) {
        await sleep(paceMs, signal);
      }
    }
    checkAbortOrStreamError(plan.sendData.length, chunkIndex);

    if (this.transport.mode === 'ble') {
      await sleep(OTA_END_SETTLE_MS, signal);
      checkAbortOrStreamError(plan.sendData.length, chunkIndex);
    }

    onProgress({
      phase: 'verifying',
      sentBytes: plan.sendData.length,
      totalBytes: plan.sendData.length,
      chunkIndex: plan.chunkCount,
      chunkCount: plan.chunkCount,
      retries,
      message: 'Awaiting 0x09 UPGRADE_END verification…',
    });

    const endTimeoutMs =
      this.transport.mode === 'ble'
        ? computeOtaEndTimeoutMs(plan.chunkCount)
        : OTA_END_TIMEOUT_MS;
    const endRes = await this.sendCommand(
      BleCommand.UPGRADE_END,
      new Uint8Array(0),
      endTimeoutMs,
    );
    const verified = endRes.payload.length > 0 && endRes.payload[0] === 0x01;
    if (!verified) {
      throw new Error(
        `Charger rejected OTA image in 0x09 UPGRADE_END (result 0x${(endRes.payload[0] ?? 0).toString(16).padStart(2, '0')})`,
      );
    }

    onProgress({
      phase: 'done',
      sentBytes: plan.sendData.length,
      totalBytes: plan.sendData.length,
      chunkIndex: plan.chunkCount,
      chunkCount: plan.chunkCount,
      retries,
      message: 'Verified by charger (0x09 = 0x01). Config refreshed.',
    });
  }
}

