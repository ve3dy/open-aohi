import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Pause, Play, RotateCcw, Trash2 } from 'lucide-react';
import {
  AOHI_NOTIFY_CHAR_UUID,
  AOHI_SERVICE_UUID,
  AOHI_WRITE_CHAR_UUID,
  type ModelSpec,
} from '../protocol/constants';
import type { McuInfo, ModuleInfo, OtherInfo } from '../protocol/codec';
import { isWebBluetoothAvailable, type FrameLogEntry } from '../protocol/transport';

interface ConsoleCardProps {
  spec: ModelSpec;
  logs: FrameLogEntry[];
  moduleInfo: ModuleInfo | null;
  mcuInfo: McuInfo | null;
  otherInfo: OtherInfo | null;
  connected: boolean;
  onClearLogs: () => void;
  onFactoryReset: () => Promise<void>;
}

const FILTERS = [
  { id: 'ALL', label: 'All frames' },
  { id: 'TX', label: 'Sent' },
  { id: 'RX', label: 'Received' },
] as const;

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-GB', { hour12: false });
}

const seqHex = (seq: number) => seq.toString(16).padStart(2, '0').toUpperCase();

export function ConsoleCard({
  spec,
  logs,
  moduleInfo,
  mcuInfo,
  otherInfo,
  connected,
  onClearLogs,
  onFactoryReset,
}: ConsoleCardProps) {
  const [filter, setFilter] = useState<'ALL' | 'TX' | 'RX'>('ALL');
  const [frozenLogs, setFrozenLogs] = useState<FrameLogEntry[] | null>(null);
  const [pauseSwaps, setPauseSwaps] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [resetInput, setResetInput] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(copyTimerRef.current), []);

  const source = frozenLogs ?? logs;
  const filteredLogs = filter === 'ALL' ? source : source.filter((l) => l.direction === filter);
  const resetArmed = connected && !resetBusy && resetInput.trim().toUpperCase() === 'RESET';

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 1400);
    } catch {
      // Clipboard is blocked outside secure contexts
    }
  };

  const handleReset = async () => {
    if (!resetArmed) return;
    setResetBusy(true);
    try {
      await onFactoryReset();
      setResetInput('');
    } finally {
      setResetBusy(false);
    }
  };

  const pdVersions = otherInfo
    ? [
        otherInfo.c1PdVersion,
        otherInfo.c2PdVersion,
        spec.ports.includes('c3') ? otherInfo.c3PdVersion : null,
        otherInfo.a1PdVersion,
      ].filter(Boolean)
    : [];

  return (
    <div className="inspector-view">
      <section className="panel stream-panel" aria-label="55 AA frame stream">
        <div className="panel-head">
          <div className="text-tabs" role="group" aria-label="Filter frames by direction">
            {FILTERS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                className="text-tab"
                onClick={() => setFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="action-row">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setPauseSwaps((n) => n + 1);
                setFrozenLogs((cur) => (cur ? null : logs));
              }}
            >
              {frozenLogs ? (
                <Play key={`play-${pauseSwaps}`} size={16} strokeWidth={1.6} className={pauseSwaps > 0 ? 'icon-swap' : undefined} />
              ) : (
                <Pause key={`pause-${pauseSwaps}`} size={16} strokeWidth={1.6} className={pauseSwaps > 0 ? 'icon-swap' : undefined} />
              )}
              {frozenLogs ? 'Resume' : 'Pause'}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={filteredLogs.length === 0}
              onClick={() =>
                void copyText(
                  'logs',
                  filteredLogs
                    .map((l) => `${formatTime(l.timestamp)} ${l.direction} #${seqHex(l.seq)} ${l.summary} | ${l.hex}`)
                    .join('\n'),
                )
              }
            >
              {copiedId === 'logs' ? (
                <Check key="check" size={16} strokeWidth={1.6} className="icon-swap" />
              ) : (
                <Copy key="copy" size={16} strokeWidth={1.6} />
              )}
              Copy
            </button>
            <button type="button" className="btn btn-sm" disabled={logs.length === 0} onClick={onClearLogs}>
              <Trash2 size={16} strokeWidth={1.6} />
              Clear
            </button>
          </div>
        </div>

        <div className="log" role="log" aria-label="Raw 55 AA Bluetooth frames">
          <div className="log-row log-head" aria-hidden="true">
            <span>Time</span>
            <span>Dir</span>
            <span>Seq</span>
            <span>Command</span>
            <span>Frame</span>
          </div>
          {filteredLogs.length === 0 ? (
            <p className="log-empty">No frames captured yet</p>
          ) : (
            filteredLogs.map((entry) => (
              <div key={entry.id} className="log-row">
                <span className="log-dim">{formatTime(entry.timestamp)}</span>
                <span className={`dir-tag ${entry.status !== 0 ? 'dir-err' : ''}`}>{entry.direction}</span>
                <span className="log-dim">{seqHex(entry.seq)}</span>
                <span className="log-summary" title={entry.summary}>
                  {entry.summary}
                </span>
                <span className="log-hex" title={entry.hex}>
                  {entry.hex}
                </span>
              </div>
            ))
          )}
        </div>
        <span className="panel-meta">
          {filteredLogs.length} of {logs.length} frames{frozenLogs ? ' · paused' : ''}
        </span>
      </section>

      <div className="inspector-side">
        <section className="panel" aria-label="Hardware identification">
          <div className="panel-head">
            <h2 className="panel-title">Hardware</h2>
            <span className="panel-meta">Opcodes 0x01 · 0x02 · 0x03</span>
          </div>

          <dl className="spec-list">
            <div className="spec-row">
              <dt>Model</dt>
              <dd>{moduleInfo?.model || spec.id}</dd>
            </div>
            <div className="spec-row">
              <dt>MCU</dt>
              <dd>{mcuInfo?.model ? `${mcuInfo.model} · ${mcuInfo.version}` : '--'}</dd>
            </div>
            <div className="spec-row">
              <dt>Bluetooth module</dt>
              <dd>{moduleInfo?.version || '--'}</dd>
            </div>
            <div className="spec-row">
              <dt>PD controllers</dt>
              <dd>{pdVersions.length ? pdVersions.join(' · ') : '--'}</dd>
            </div>
            <div className="spec-row">
              <dt>Serial</dt>
              <dd>{moduleInfo?.sn || '--'}</dd>
            </div>
            <div className="spec-row">
              <dt>MAC</dt>
              <dd>{moduleInfo?.mac || '--'}</dd>
            </div>
            {[
              { id: 'svc', label: 'GATT service', uuid: AOHI_SERVICE_UUID },
              { id: 'tx', label: 'Write UUID', uuid: AOHI_WRITE_CHAR_UUID },
              { id: 'rx', label: 'Notify UUID', uuid: AOHI_NOTIFY_CHAR_UUID },
            ].map((item) => (
              <div key={item.id} className="spec-row">
                <dt>{item.label}</dt>
                <dd className="spec-copy">
                  <span title={item.uuid}>{item.uuid.slice(0, 8)}…</span>
                  <button
                    type="button"
                    className="icon-btn icon-btn-sm"
                    aria-label={`Copy ${item.label}`}
                    title={`Copy ${item.uuid}`}
                    onClick={() => void copyText(item.id, item.uuid)}
                  >
                    {copiedId === item.id ? (
                      <Check key="check" size={16} strokeWidth={1.6} className="icon-swap" />
                    ) : (
                      <Copy key="copy" size={16} strokeWidth={1.6} />
                    )}
                  </button>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="panel" aria-label="Factory reset">
          <div className="panel-head">
            <h2 className="panel-title">Factory reset</h2>
            <span className="panel-meta">Opcode 0x0A</span>
          </div>
          <p className="panel-note">
            Restores the Smart profile and every port cap. Type RESET to unlock.
            {isWebBluetoothAvailable() ? '' : ' Live chargers need Chromium or Bluefy.'}
          </p>
          <div className="reset-row">
            <input
              type="text"
              className="text-input"
              aria-label="Type RESET to confirm factory reset"
              placeholder="RESET"
              value={resetInput}
              disabled={!connected || resetBusy}
              onChange={(e) => setResetInput(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-danger"
              disabled={!resetArmed}
              onClick={() => void handleReset()}
            >
              <RotateCcw size={16} strokeWidth={1.6} />
              {resetBusy ? 'Resetting…' : 'Reset charger'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
