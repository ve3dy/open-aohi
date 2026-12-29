import { UPGRADE_TARGETS, type SupportedModelId, type UpgradeTargetId } from './constants';
import type { McuInfo, ModuleInfo, OtherInfo } from './codec';

export type FirmwareComponentTarget = Exclude<UpgradeTargetId, 'GIF' | 'PD' | 'PD_C4' | 'PD_A2'>;

export interface ManifestFirmwareEntry {
  version: string;
  notes?: string;
  downloadUrl?: string;
  sha256?: string;
}

export interface FirmwareManifest {
  schemaVersion: number;
  updatedAt: string;
  models: Partial<Record<SupportedModelId, Partial<Record<FirmwareComponentTarget, ManifestFirmwareEntry>>>>;
}

export interface FirmwareCheckEntry {
  target: FirmwareComponentTarget;
  label: string;
  installed: string;
  latest: string | null;
  updateAvailable: boolean;
  notes?: string;
  downloadUrl?: string;
}

export interface FirmwareCheckResult {
  status: 'update-available' | 'up-to-date' | 'unlisted';
  modelId: SupportedModelId;
  checkedAt: number;
  manifestUpdatedAt: string;
  entries: FirmwareCheckEntry[];
  updates: FirmwareCheckEntry[];
}

const CHECK_ORDER: FirmwareComponentTarget[] = ['MODULE', 'MCU', 'PD_C1', 'PD_C2', 'PD_C3', 'PD_A1'];

export function parseVersionTuple(raw: string): number[] | null {
  const explicit = raw.match(/\bv(\d+(?:\.\d+)+)\b/i);
  const match = explicit ?? raw.match(/\b(\d+(?:\.\d+)+)\b/);
  if (!match) return null;
  const parts = match[1].split('.').map((n) => Number.parseInt(n, 10));
  return parts.every((n) => Number.isFinite(n)) ? parts : null;
}

export function compareVersions(installed: string, latest: string): number | null {
  const a = parseVersionTuple(installed);
  const b = parseVersionTuple(latest);
  if (!a || !b) return null;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av < bv ? -1 : 1;
  }
  return 0;
}

export function getInstalledFirmwareVersions(
  moduleInfo: ModuleInfo | null,
  mcuInfo: McuInfo | null,
  otherInfo: OtherInfo | null,
): Partial<Record<FirmwareComponentTarget, string>> {
  const versions: Partial<Record<FirmwareComponentTarget, string>> = {};
  if (moduleInfo?.version) versions.MODULE = moduleInfo.version;
  if (mcuInfo?.version) versions.MCU = mcuInfo.version;
  if (otherInfo?.c1PdVersion) versions.PD_C1 = otherInfo.c1PdVersion;
  if (otherInfo?.c2PdVersion) versions.PD_C2 = otherInfo.c2PdVersion;
  if (otherInfo?.c3PdVersion) versions.PD_C3 = otherInfo.c3PdVersion;
  if (otherInfo?.a1PdVersion) versions.PD_A1 = otherInfo.a1PdVersion;
  return versions;
}

export function evaluateFirmwareUpdates(
  modelId: SupportedModelId,
  installed: Partial<Record<FirmwareComponentTarget, string>>,
  manifest: FirmwareManifest,
  now = Date.now(),
): FirmwareCheckResult {
  const modelCatalog = manifest.models[modelId] ?? {};
  const hasReferenceEntries = Object.keys(modelCatalog).length > 0;
  const entries: FirmwareCheckEntry[] = [];

  for (const target of CHECK_ORDER) {
    const current = installed[target];
    if (!current) continue;
    const ref = modelCatalog[target];
    const cmp = ref ? compareVersions(current, ref.version) : null;
    entries.push({
      target,
      label: UPGRADE_TARGETS[target].label,
      installed: current,
      latest: ref?.version ?? null,
      updateAvailable: cmp !== null && cmp < 0,
      notes: ref?.notes,
      downloadUrl: ref?.downloadUrl,
    });
  }

  const updates = entries.filter((e) => e.updateAvailable);
  const status = !hasReferenceEntries
    ? 'unlisted'
    : updates.length > 0
      ? 'update-available'
      : 'up-to-date';

  return {
    status,
    modelId,
    checkedAt: now,
    manifestUpdatedAt: manifest.updatedAt,
    entries,
    updates,
  };
}

export function formatFirmwareUpdates(updates: readonly FirmwareCheckEntry[]): string {
  return updates.map((u) => `${u.label} ${u.installed} to ${u.latest}`).join(', ');
}

export async function fetchFirmwareManifest(
  url = './firmware-manifest.json',
): Promise<FirmwareManifest> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error('Could not load the firmware manifest. Check your connection and try again.');
  }
  const data = (await res.json()) as Partial<FirmwareManifest>;
  if (!data || typeof data.updatedAt !== 'string' || !data.models || typeof data.models !== 'object') {
    throw new Error('Firmware manifest has an unexpected format.');
  }
  return data as FirmwareManifest;
}
