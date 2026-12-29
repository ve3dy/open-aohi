import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  Cable,
  CheckCircle2,
  Cpu,
  FileUp,
  Film,
  FlaskConical,
  Play,
  RefreshCw,
  Usb,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import {
  OTA_START_TIMEOUT_MS,
  UPGRADE_TARGETS,
  computeOtaEndTimeoutMs,
  type ModelSpec,
  type UpgradeTargetId,
} from '../protocol/constants';
import { inspectGifHeader, prepareOtaPayload, validateOtaImage } from '../protocol/ota';
import { createSyntheticTestBin } from '../protocol/simulator';
import type { OtaProgress } from '../protocol/transport';
import {
  formatFirmwareUpdates,
  type FirmwareCheckResult,
  type FirmwareComponentTarget,
} from '../protocol/updates';

interface OtaFlasherCardProps {
  spec: ModelSpec;
  connected: boolean;
  isSimulated: boolean;
  progress: OtaProgress | null;
  flashing: boolean;
  installedVersions: Partial<Record<FirmwareComponentTarget, string>>;
  firmwareCheck: FirmwareCheckResult | null;
  checkingUpdates: boolean;
  updateCheckError: string | null;
  onCheckUpdates: () => void;
  onFlash: (data: Uint8Array, target: UpgradeTargetId) => Promise<boolean>;
  onCancel: () => void;
}

const TARGET_ICONS: Record<UpgradeTargetId, LucideIcon> = {
  GIF: Film,
  MCU: Cpu,
  MODULE: Bluetooth,
  PD_C1: Cable,
  PD_C2: Cable,
  PD_C3: Cable,
  PD_C4: Cable,
  PD_A1: Usb,
  PD_A2: Usb,
  PD: Cpu,
};

const CHUNK_DOTS = 96;
const LAST_GIF_KEY = 'open-aohi:last-gif:';

interface FlashedGif {
  name: string;
  at: number;
  bytes: Uint8Array;
}

function loadFlashedGif(modelId: string): FlashedGif | null {
  try {
    const raw = localStorage.getItem(LAST_GIF_KEY + modelId);
    if (!raw) return null;
    const { name, at, b64 } = JSON.parse(raw) as { name: string; at: number; b64: string };
    return { name, at, bytes: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) };
  } catch {
    return null;
  }
}

function saveFlashedGif(modelId: string, gif: FlashedGif): void {
  let bin = '';
  for (let i = 0; i < gif.bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...gif.bytes.subarray(i, i + 0x8000));
  }
  try {
    localStorage.setItem(
      LAST_GIF_KEY + modelId,
      JSON.stringify({ name: gif.name, at: gif.at, b64: btoa(bin) }),
    );
  } catch {
    // Storage quota full: the preview just won't survive a reload
  }
}

const flashedAt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const hex = (n: number, width = 2) => `0x${n.toString(16).padStart(width, '0').toUpperCase()}`;
const bytes = (n: number) => n.toLocaleString('en-US');

export function OtaFlasherCard({
  spec,
  connected,
  isSimulated,
  progress,
  flashing,
  installedVersions,
  firmwareCheck,
  checkingUpdates,
  updateCheckError,
  onCheckUpdates,
  onFlash,
  onCancel,
}: OtaFlasherCardProps) {
  const [target, setTarget] = useState<UpgradeTargetId>('GIF');
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileBytes, setFileBytes] = useState<Uint8Array | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmedRisk, setConfirmedRisk] = useState(false);
  const [checkSpin, setCheckSpin] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [flashedGif, setFlashedGif] = useState<FlashedGif | null>(() =>
    isSimulated ? null : loadFlashedGif(spec.id),
  );
  const [previewFailed, setPreviewFailed] = useState(false);

  useEffect(() => {
    setFlashedGif(isSimulated ? null : loadFlashedGif(spec.id));
  }, [spec.id, isSimulated]);

  const targets: UpgradeTargetId[] = [
    'GIF',
    'MCU',
    'MODULE',
    'PD_C1',
    'PD_C2',
    ...(spec.ports.includes('c3') ? (['PD_C3'] as const) : []),
    'PD_A1',
  ];

  const targetSpec = UPGRADE_TARGETS[target];
  const plan = useMemo(
    () => (fileBytes ? prepareOtaPayload(fileBytes, target) : null),
    [fileBytes, target],
  );
  const gifInfo = useMemo(
    () => (target === 'GIF' && fileBytes ? inspectGifHeader(fileBytes) : null),
    [fileBytes, target],
  );
  const validation = useMemo(
    () => (fileBytes ? validateOtaImage(fileBytes, target) : null),
    [fileBytes, target],
  );
  const startTimeoutSec = Math.round(OTA_START_TIMEOUT_MS / 1000);
  const endTimeoutSec = Math.round(computeOtaEndTimeoutMs(plan?.chunkCount ?? 0) / 1000);

  const shownFlashed = !fileBytes && target === 'GIF' ? flashedGif : null;
  const previewBytes =
    target !== 'GIF' ? null : fileBytes ? (gifInfo ? fileBytes : null) : (flashedGif?.bytes ?? null);
  const previewUrl = useMemo(
    () => (previewBytes ? URL.createObjectURL(new Blob([previewBytes as Uint8Array<ArrayBuffer>], { type: 'image/gif' })) : null),
    [previewBytes],
  );
  useEffect(() => {
    setPreviewFailed(false);
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const loadBytes = (name: string, data: Uint8Array) => {
    setFileName(name);
    setFileBytes(data);
    setConfirmedRisk(false);
  };

  const loadFile = async (file: File) => loadBytes(file.name, new Uint8Array(await file.arrayBuffer()));

  const handleStartFlash = async () => {
    if (!fileBytes) return;
    const bytesToFlash = fileBytes;
    const nameToFlash = fileName;
    const targetToFlash = target;
    const ok = await onFlash(bytesToFlash, targetToFlash);
    if (ok && targetToFlash === 'GIF' && nameToFlash) {
      const gif = { name: nameToFlash, at: Date.now(), bytes: bytesToFlash };
      setFlashedGif(gif);
      if (!isSimulated) saveFlashedGif(spec.id, gif);
    }
  };

  const needsRiskAck = targetSpec.risk === 'firmware';
  const canStart =
    connected &&
    !flashing &&
    !!fileBytes?.length &&
    !!validation?.ok &&
    (!needsRiskAck || confirmedRisk);
  const failed = progress?.phase === 'error' || progress?.phase === 'aborted';
  const pct =
    progress && progress.totalBytes > 0
      ? Math.min(100, Math.round((progress.sentBytes / progress.totalBytes) * 100))
      : 0;
  const litDots = Math.round((pct / 100) * CHUNK_DOTS);
  const dotTone = failed ? 'dot dot-hot' : 'dot dot-sent';

  return (
    <div className="ota-view">
      <section className="panel" aria-label="Upgrade target">
        <div className="panel-head">
          <h2 className="panel-title">Target</h2>
          <span className="panel-meta">{spec.id}</span>
        </div>

        <div className="target-list well" role="radiogroup" aria-label="Upgrade target">
          {targets.map((id) => {
            const Icon = TARGET_ICONS[id];
            const item = UPGRADE_TARGETS[id];
            const installed = id !== 'GIF' ? installedVersions[id as FirmwareComponentTarget] : undefined;
            const shortInstalled = installed?.split(' · ')[0];
            const updateEntry = firmwareCheck?.entries.find((e) => e.target === id);
            const codeText = updateEntry?.updateAvailable && updateEntry.latest
              ? `${shortInstalled ?? updateEntry.installed} → ${updateEntry.latest}`
              : shortInstalled
                ? `${shortInstalled} · ${hex(item.upgradeType)}`
                : hex(item.upgradeType);
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={target === id}
                className="target-option"
                disabled={flashing}
                onClick={() => {
                  setTarget(id);
                  setConfirmedRisk(false);
                }}
              >
                <Icon size={16} strokeWidth={1.6} />
                <span className="target-name">{item.label}</span>
                <span className="target-code">{codeText}</span>
                <span className="radio-mark" aria-hidden="true" />
              </button>
            );
          })}
        </div>

        <p className="panel-note">{targetSpec.note}</p>

        <div className="fw-check">
          <div className="fw-check-head">
            <span className="fw-check-title">Firmware updates</span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!connected || flashing || checkingUpdates}
              onClick={() => {
                setCheckSpin((n) => n + 1);
                onCheckUpdates();
              }}
            >
              <RefreshCw
                key={checkSpin}
                size={14}
                strokeWidth={1.6}
                className={checkSpin > 0 ? 'spin-once' : undefined}
              />
              {checkingUpdates ? 'Checking…' : 'Check for updates'}
            </button>
          </div>
          <p className="fw-check-status" role="status" aria-live="polite">
            {updateCheckError
              ? updateCheckError
              : checkingUpdates
                ? 'Checking installed firmware against the Open AOHI manifest…'
                  : firmwareCheck?.status === 'update-available'
                    ? `Update listed: ${formatFirmwareUpdates(firmwareCheck.updates)}.`
                  : firmwareCheck?.status === 'up-to-date'
                    ? `Installed versions match the Open AOHI manifest (updated ${firmwareCheck.manifestUpdatedAt}).`
                    : firmwareCheck?.status === 'unlisted'
                      ? `No reference versions are listed for ${firmwareCheck.modelId} yet.`
                      : 'Checks installed BLE, MCU, and PD versions against the Open AOHI manifest.'}
          </p>
        </div>
      </section>

      <section className="panel" aria-label="Image upload">
        <div className="panel-head">
          <h2 className="panel-title">Image</h2>
          <span className="panel-meta">Opcodes 0x07 · 0x08 · 0x09</span>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept={target === 'GIF' ? '.gif,.bin,image/gif,application/octet-stream' : '.bin,application/octet-stream'}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void loadFile(f);
            e.target.value = '';
          }}
        />

        <button
          type="button"
          disabled={flashing}
          className={`dropzone well ${dragging ? 'dropzone-drag' : ''}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            if (!flashing) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f && !flashing) void loadFile(f);
          }}
        >
          {previewUrl ? (
            <span className="ota-preview">
              {previewFailed ? (
                <span className="ota-preview-note">No preview</span>
              ) : (
                <img
                  src={previewUrl}
                  alt={shownFlashed ? 'Animation on the charger' : 'Selected animation preview'}
                  width={190}
                  height={190}
                  onError={() => setPreviewFailed(true)}
                />
              )}
            </span>
          ) : (
            <FileUp size={16} strokeWidth={1.6} />
          )}
          <span className="dropzone-title">
            {fileName ??
              (shownFlashed
                ? shownFlashed.name
                : target === 'GIF'
                  ? 'Drop a 190 × 190 .gif or .bin here'
                  : 'Drop a .bin file here')}
          </span>
          <span className="dropzone-sub">
            {fileBytes
              ? `${bytes(fileBytes.length)} bytes · click to replace`
              : shownFlashed
                ? `On the charger since ${flashedAt.format(shownFlashed.at)} · drop a file to replace`
                : 'or click to choose a file'}
          </span>
        </button>

        <div className="chunk-map" aria-hidden="true">
          {Array.from({ length: CHUNK_DOTS }, (_, i) => (
            <span key={i} className={i < litDots ? dotTone : 'dot'} />
          ))}
        </div>

        {progress && (
          <div className="ota-progress" role="status" aria-live="polite">
            <div className="ota-progress-row">
              <span className="ota-message">
                {progress.phase === 'done' ? (
                  <CheckCircle2 size={16} strokeWidth={1.6} />
                ) : failed ? (
                  <AlertTriangle size={16} strokeWidth={1.6} className="tone-danger" />
                ) : null}
                {progress.message}
              </span>
              <span className="ota-pct">{pct}%</span>
            </div>
            <span className="ota-bytes">
              {bytes(progress.sentBytes)} / {bytes(progress.totalBytes)} bytes
            </span>
          </div>
        )}

        <dl className="facts">
          <div>
            <dt>Upgrade byte</dt>
            <dd>{hex(targetSpec.upgradeType)}</dd>
          </div>
          <div>
            <dt>Raw / wire</dt>
            <dd>{plan ? `${bytes(plan.rawSize)} / ${bytes(plan.sendData.length)} B` : '--'}</dd>
          </div>
          <div>
            <dt>Chunks</dt>
            <dd>{plan ? `${plan.chunkCount} × 128 B` : '--'}</dd>
          </div>
          <div>
            <dt>Checksum</dt>
            <dd>{plan?.gifChecksum != null ? hex(plan.gifChecksum, 8) : plan ? 'None' : '--'}</dd>
          </div>
          {target === 'GIF' && (
            <div>
              <dt>GIF header</dt>
              <dd>
                {!fileBytes
                  ? '190 × 190 GIF89a'
                  : gifInfo
                    ? `${gifInfo.version} · ${gifInfo.width} × ${gifInfo.height}${gifInfo.matchesChargerCanvas ? '' : ' (expected 190 × 190)'}`
                    : 'Not a GIF89a file'}
              </dd>
            </div>
          )}
          <div>
            <dt>Start / end timeout</dt>
            <dd>{`${startTimeoutSec} s / ${endTimeoutSec} s`}</dd>
          </div>
        </dl>

        {validation && !validation.ok && (
          <div className="guard-block" role="alert">
            <AlertTriangle size={16} strokeWidth={1.6} className="tone-danger" />
            <span>{validation.error}</span>
          </div>
        )}

        {needsRiskAck && (!validation || validation.ok) && (
          <label className="guard-check">
            <input
              type="checkbox"
              checked={confirmedRisk}
              disabled={flashing}
              onChange={(e) => setConfirmedRisk(e.target.checked)}
            />
            <span>
              Experimental firmware target ({targetSpec.label}). Only UI Animation (0x03) is
              verified on real AOC-C025 hardware. A wrong firmware binary can brick the charger.
              Keep power and Bluetooth steady until 0x09 verifies.
            </span>
          </label>
        )}

        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canStart}
            onClick={() => void handleStartFlash()}
          >
            <Play size={16} strokeWidth={1.6} />
            {flashing ? 'Flashing…' : 'Start flash'}
          </button>

          {flashing && (
            <button type="button" className="btn btn-danger" onClick={onCancel}>
              <XCircle size={16} strokeWidth={1.6} />
              Cancel
            </button>
          )}

          {!flashing && isSimulated && (
            <button
              type="button"
              className="btn"
              onClick={() => loadBytes('synthetic-ui-anim-test.bin', createSyntheticTestBin(2048))}
            >
              <FlaskConical size={16} strokeWidth={1.6} />
              Load test .bin
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
