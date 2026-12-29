export const AOHI_SERVICE_UUID = '0000ffff-0000-1000-8000-00805f9b34fb';
export const AOHI_ALT_SERVICE_UUID = '0000faf0-0000-1000-8000-00805f9b34fb';
export const AOHI_WRITE_CHAR_UUID = '07af27a5-9c22-11ea-9afe-02fcdc4e7412';
export const AOHI_NOTIFY_CHAR_UUID = '00001234-0000-1000-8000-00805f9b34fb';

export const AOHI_BLE_FILTERS: BluetoothLEScanFilter[] = [
  { services: [AOHI_SERVICE_UUID] },
  { services: [AOHI_ALT_SERVICE_UUID] },
  { namePrefix: 'AOC-' },
  { namePrefix: 'AOHI' },
  { namePrefix: 'AOHi' },
];

export const FRAME_MAGIC_0 = 0x55;
export const FRAME_MAGIC_1 = 0xaa;
export const FRAME_VERSION_BLE_CONTROL = 0x00;
export const FRAME_MIN_LENGTH = 9;

export const BleCommand = {
  GET_MODULE_INFO: 0x01,
  GET_MCU_INFO: 0x02,
  GET_OTHER_INFO: 0x03,
  GET_DYNAMIC_INFO: 0x04,
  CONTROL: 0x05,
  DYNAMIC_CHANGE_NOTIFY: 0x06,
  UPGRADE_START: 0x07,
  UPGRADE_DATA: 0x08,
  UPGRADE_END: 0x09,
  FACTORY_RESET: 0x0a,
} as const;

export type BleCommandId = (typeof BleCommand)[keyof typeof BleCommand];

export const COMMAND_NAMES: Record<number, string> = {
  [BleCommand.GET_MODULE_INFO]: 'GET_MODULE_INFO',
  [BleCommand.GET_MCU_INFO]: 'GET_MCU_INFO',
  [BleCommand.GET_OTHER_INFO]: 'GET_OTHER_INFO',
  [BleCommand.GET_DYNAMIC_INFO]: 'GET_DYNAMIC_INFO',
  [BleCommand.CONTROL]: 'CONTROL',
  [BleCommand.DYNAMIC_CHANGE_NOTIFY]: 'DYNAMIC_NOTIFY',
  [BleCommand.UPGRADE_START]: 'UPGRADE_START',
  [BleCommand.UPGRADE_DATA]: 'UPGRADE_DATA',
  [BleCommand.UPGRADE_END]: 'UPGRADE_END',
  [BleCommand.FACTORY_RESET]: 'FACTORY_RESET',
};

export const DynamicTag = {
  DEVICE_MODE: 0x01,
  TEMPERATURE_C: 0x02,
  C1_VOLTAGE_MV: 0x03,
  C1_CURRENT_MA: 0x04,
  C1_POWER_DW: 0x05,
  C1_TARGET_DW: 0x06,
  C1_SWITCH: 0x07,
  C2_VOLTAGE_MV: 0x08,
  C2_CURRENT_MA: 0x09,
  C2_POWER_DW: 0x0a,
  C2_TARGET_DW: 0x0b,
  C2_SWITCH: 0x0c,
  A1_VOLTAGE_MV: 0x0d,
  A1_CURRENT_MA: 0x0e,
  A1_POWER_DW: 0x0f,
  A1_TARGET_DW: 0x10,
  A1_SWITCH: 0x11,
  POWER_BANK_MODE: 0x12,
  CAPACITY_TOTAL: 0x13,
  CAPACITY_CURRENT: 0x14,
  C3_VOLTAGE_MV: 0x15,
  C3_CURRENT_MA: 0x16,
  C3_POWER_DW: 0x17,
  C3_TARGET_DW: 0x18,
  C3_SWITCH: 0x19,
  KEEP_SCREEN_ON: 0x1a,
} as const;

export const ChargingMode = {
  TURBO: 1,
  SMART: 2,
  CUSTOM: 3,
} as const;

export type ChargingModeValue = (typeof ChargingMode)[keyof typeof ChargingMode];

export const CHARGING_MODES: readonly ChargingModeValue[] = [
  ChargingMode.TURBO,
  ChargingMode.SMART,
  ChargingMode.CUSTOM,
];

export const CHARGING_MODE_META: Record<
  ChargingModeValue,
  { id: ChargingModeValue; name: string; subtitle: string; code: string }
> = {
  [ChargingMode.TURBO]: {
    id: ChargingMode.TURBO,
    name: 'Turbo',
    subtitle: 'Peak priority on primary USB-C',
    code: 'TAG 0x01 = 1',
  },
  [ChargingMode.SMART]: {
    id: ChargingMode.SMART,
    name: 'Smart',
    subtitle: 'Dynamic AI load balancing across ports',
    code: 'TAG 0x01 = 2',
  },
  [ChargingMode.CUSTOM]: {
    id: ChargingMode.CUSTOM,
    name: 'Custom',
    subtitle: 'Manual per-port wattage budgets',
    code: 'TAG 0x01 = 3',
  },
};

export type PortKey = 'c1' | 'c2' | 'c3' | 'a1';

export interface PortTagSet {
  key: PortKey;
  label: string;
  connector: 'usb-c' | 'usb-a';
  voltageTag: number;
  currentTag: number;
  powerTag: number;
  targetTag: number;
  switchTag: number;
}

export const PORT_TAGS: Record<PortKey, PortTagSet> = {
  c1: {
    key: 'c1',
    label: 'USB-C1',
    connector: 'usb-c',
    voltageTag: DynamicTag.C1_VOLTAGE_MV,
    currentTag: DynamicTag.C1_CURRENT_MA,
    powerTag: DynamicTag.C1_POWER_DW,
    targetTag: DynamicTag.C1_TARGET_DW,
    switchTag: DynamicTag.C1_SWITCH,
  },
  c2: {
    key: 'c2',
    label: 'USB-C2',
    connector: 'usb-c',
    voltageTag: DynamicTag.C2_VOLTAGE_MV,
    currentTag: DynamicTag.C2_CURRENT_MA,
    powerTag: DynamicTag.C2_POWER_DW,
    targetTag: DynamicTag.C2_TARGET_DW,
    switchTag: DynamicTag.C2_SWITCH,
  },
  c3: {
    key: 'c3',
    label: 'USB-C3',
    connector: 'usb-c',
    voltageTag: DynamicTag.C3_VOLTAGE_MV,
    currentTag: DynamicTag.C3_CURRENT_MA,
    powerTag: DynamicTag.C3_POWER_DW,
    targetTag: DynamicTag.C3_TARGET_DW,
    switchTag: DynamicTag.C3_SWITCH,
  },
  a1: {
    key: 'a1',
    label: 'USB-A1',
    connector: 'usb-a',
    voltageTag: DynamicTag.A1_VOLTAGE_MV,
    currentTag: DynamicTag.A1_CURRENT_MA,
    powerTag: DynamicTag.A1_POWER_DW,
    targetTag: DynamicTag.A1_TARGET_DW,
    switchTag: DynamicTag.A1_SWITCH,
  },
};

export type SupportedModelId = 'AOC-C025' | 'AOC-C024' | 'AOC-P017';

export interface ModelSpec {
  id: SupportedModelId;
  name: string;
  shortLabel: string;
  maxTotalW: number;
  ports: PortKey[];
  portMaxW: Record<PortKey, number>;
  defaultTargetsW: Record<PortKey, number>;
  hasBatteryCapacity: boolean;
}

export const SUPPORTED_MODEL_IDS: readonly SupportedModelId[] = [
  'AOC-C025',
  'AOC-C024',
  'AOC-P017',
];

export const MODEL_SPECS: Record<SupportedModelId, ModelSpec> = {
  'AOC-C025': {
    id: 'AOC-C025',
    name: '240W Smart Charger',
    shortLabel: '240W · 3C1A',
    maxTotalW: 240,
    ports: ['c1', 'c2', 'c3', 'a1'],
    portMaxW: { c1: 140, c2: 140, c3: 100, a1: 30 },
    defaultTargetsW: { c1: 140, c2: 65, c3: 20, a1: 15 },
    hasBatteryCapacity: false,
  },
  'AOC-C024': {
    id: 'AOC-C024',
    name: '170W Smart Charger',
    shortLabel: '170W · 2C1A',
    maxTotalW: 170,
    ports: ['c1', 'c2', 'a1'],
    portMaxW: { c1: 140, c2: 100, c3: 0, a1: 30 },
    defaultTargetsW: { c1: 100, c2: 45, c3: 0, a1: 25 },
    hasBatteryCapacity: false,
  },
  'AOC-P017': {
    id: 'AOC-P017',
    name: '170W Smart 2in1',
    shortLabel: '170W · 2C1A',
    maxTotalW: 170,
    ports: ['c1', 'c2', 'a1'],
    portMaxW: { c1: 140, c2: 100, c3: 0, a1: 30 },
    defaultTargetsW: { c1: 100, c2: 45, c3: 0, a1: 25 },
    hasBatteryCapacity: true,
  },
};

export function resolveModelSpec(rawModel?: string | null): ModelSpec {
  const normalized = (rawModel ?? '').trim().toUpperCase();
  if (normalized.includes('C024')) return MODEL_SPECS['AOC-C024'];
  if (normalized.includes('P017')) return MODEL_SPECS['AOC-P017'];
  return MODEL_SPECS['AOC-C025'];
}

export type UpgradeTargetId =
  | 'GIF'
  | 'MCU'
  | 'MODULE'
  | 'PD_C1'
  | 'PD_C2'
  | 'PD_C3'
  | 'PD_C4'
  | 'PD_A1'
  | 'PD_A2'
  | 'PD';

export interface UpgradeTargetSpec {
  id: UpgradeTargetId;
  label: string;
  upgradeType: number;
  appendsGifChecksum: boolean;
  risk: 'safe' | 'firmware';
  note: string;
}

export const UPGRADE_TARGETS: Record<UpgradeTargetId, UpgradeTargetSpec> = {
  GIF: {
    id: 'GIF',
    label: 'UI Animation (.gif / .bin)',
    upgradeType: 0x03,
    appendsGifChecksum: true,
    risk: 'safe',
    note: '190 × 190 GIF89a, auto-appends 4-byte LE additive checksum',
  },
  MCU: {
    id: 'MCU',
    label: 'MCU Firmware',
    upgradeType: 0x02,
    appendsGifChecksum: false,
    risk: 'firmware',
    note: 'Main display & power controller firmware (raw .bin)',
  },
  MODULE: {
    id: 'MODULE',
    label: 'BLE Module Firmware',
    upgradeType: 0x01,
    appendsGifChecksum: false,
    risk: 'firmware',
    note: 'Bluetooth radio module firmware (raw .bin)',
  },
  PD_C1: {
    id: 'PD_C1',
    label: 'PD Controller · C1',
    upgradeType: 0x79,
    appendsGifChecksum: false,
    risk: 'firmware',
    note: 'USB-C1 PD protocol controller (0x78 + 1)',
  },
  PD_C2: {
    id: 'PD_C2',
    label: 'PD Controller · C2',
    upgradeType: 0x7a,
    appendsGifChecksum: false,
    risk: 'firmware',
    note: 'USB-C2 PD protocol controller (0x78 + 2)',
  },
  PD_C3: {
    id: 'PD_C3',
    label: 'PD Controller · C3',
    upgradeType: 0x7b,
    appendsGifChecksum: false,
    risk: 'firmware',
    note: 'USB-C3 PD protocol controller (0x78 + 3)',
  },
  PD_C4: {
    id: 'PD_C4',
    label: 'PD Controller · C4',
    upgradeType: 0x7c,
    appendsGifChecksum: false,
    risk: 'firmware',
    note: 'USB-C4 PD protocol controller (0x78 + 4)',
  },
  PD_A1: {
    id: 'PD_A1',
    label: 'PD Controller · A1',
    upgradeType: 0x6f,
    appendsGifChecksum: false,
    risk: 'firmware',
    note: 'USB-A1 controller (0x6E + 1)',
  },
  PD_A2: {
    id: 'PD_A2',
    label: 'PD Controller · A2',
    upgradeType: 0x70,
    appendsGifChecksum: false,
    risk: 'firmware',
    note: 'USB-A2 controller (0x6E + 2)',
  },
  PD: {
    id: 'PD',
    label: 'PD Generic (Fallback)',
    upgradeType: 0x03,
    appendsGifChecksum: false,
    risk: 'firmware',
    note: 'Generic PD controller fallback (0x03, no GIF trailer)',
  },
};

export const OTA_CHUNK_SIZE = 128;
export const OTA_ALIGN_BYTES = 16;
export const OTA_CHUNK_PACE_MS = 18;
export const OTA_CHUNK_PACE_LINUX_MS = 55;
export const OTA_END_SETTLE_MS = 500;
export const OTA_MAX_RETRIES = 3;
export const OTA_RETRY_DELAY_MS = 500;
export const OTA_START_TIMEOUT_MS = 45_000;
export const OTA_END_TIMEOUT_MS = 45_000;
export const OTA_END_PER_CHUNK_MS = 80;
export const OTA_GIF_MAX_BYTES = 1_572_864; // 1.5 MiB ceiling (largest official GIF is ~1.12 MiB)
export const OTA_FIRMWARE_MIN_BYTES = 256;
export const OTA_FIRMWARE_MAX_BYTES = 2_097_152; // 2 MiB ceiling
export const COMMAND_DEFAULT_TIMEOUT_MS = 5_000;

export function computeOtaEndTimeoutMs(chunkCount: number): number {
  const safeChunks = Math.max(0, Math.floor(chunkCount));
  return Math.max(OTA_END_TIMEOUT_MS, safeChunks * OTA_END_PER_CHUNK_MS + OTA_END_TIMEOUT_MS);
}

export function resolveBleChunkPaceMs(): number {
  if (typeof navigator === 'undefined') return OTA_CHUNK_PACE_MS;
  const ua = navigator.userAgent ?? '';
  const platform = navigator.platform ?? '';
  const isLinuxDesktop = /Linux/i.test(`${ua} ${platform}`) && !/Android/i.test(ua);
  return isLinuxDesktop ? OTA_CHUNK_PACE_LINUX_MS : OTA_CHUNK_PACE_MS;
}

export function formatErrorStatus(status: number): string {
  if (status === 0x00) return 'OK';
  if (status === 0x01) return 'ERR_NONE (0x01)';
  if (status === 0x05) return 'OVERHEATING (0x05)';
  return `ERR_0x${status.toString(16).padStart(2, '0').toUpperCase()}`;
}
