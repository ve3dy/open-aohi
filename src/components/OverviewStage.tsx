import { ArrowUpRight } from 'lucide-react';
import type { DynamicTelemetry } from '../protocol/codec';
import {
  CHARGING_MODE_META,
  ChargingMode,
  PORT_TAGS,
  type ChargingModeValue,
  type ModelSpec,
  type PortKey,
} from '../protocol/constants';
import { CapSlider } from './CapSlider';

export interface TelemetrySample {
  totalW: number;
  c1W: number;
  secondaryW: number;
  tempC: number;
}

interface OverviewStageProps {
  spec: ModelSpec;
  telemetry: DynamicTelemetry;
  history: TelemetrySample[];
  disabled: boolean;
  onOpenPorts: () => void;
  onSetChargingMode: (mode: ChargingModeValue) => void;
  onTogglePort: (port: PortKey, enabled: boolean) => void;
  onSetTargetW: (port: PortKey, watts: number) => Promise<void>;
}

const MODES: ChargingModeValue[] = [ChargingMode.TURBO, ChargingMode.SMART, ChargingMode.CUSTOM];
const DOT_COLUMNS = 14;
const DOT_ROWS = 6;
const SPECTRUM_COLUMNS = 9;

/** Pads a rolling window on the left so the newest sample always sits in the last column. */
function lastN<T>(items: T[], n: number): Array<T | null> {
  const slice = items.slice(-n);
  return [...Array<null>(n - slice.length).fill(null), ...slice];
}

export function OverviewStage({
  spec,
  telemetry,
  history,
  disabled,
  onOpenPorts,
  onSetChargingMode,
  onTogglePort,
  onSetTargetW,
}: OverviewStageProps) {
  const totalW = spec.ports.reduce((sum, key) => sum + telemetry.ports[key].powerW, 0);
  const headroomW = Math.max(0, spec.maxTotalW - totalW);
  const loadPct = Math.min(100, (totalW / spec.maxTotalW) * 100);
  const activePorts = spec.ports.filter((key) => telemetry.ports[key].powerW >= 0.5).length;
  const hot = telemetry.temperatureC >= 65;

  const hasBattery = telemetry.capacityTotal > 0;
  const batteryPct = hasBattery
    ? Math.round((telemetry.capacityCurrent / telemetry.capacityTotal) * 100)
    : 0;

  const dots = lastN(history, DOT_COLUMNS);
  const spectrum = lastN(history, SPECTRUM_COLUMNS);
  const peakW = Math.max(totalW, ...history.map((h) => h.totalW));
  const secondaryMaxW = Math.max(spec.maxTotalW - spec.portMaxW.c1, 60);

  const scaleW = Math.max(...spec.ports.map((k) => spec.portMaxW[k]));
  const axisStep = scaleW >= 140 ? 28 : 20;
  const axisMarks = [0, 1, 2, 3, 4, 5].map((n) => n * axisStep);

  return (
    <div className="overview-grid">
      <div className="overview-left">
        <div className="kpi-pair-grid">
          <section className="panel display-panel" aria-label="Charger display">
            <div className="oled">
              <div className="oled-head">
                <span>Power</span>
                <button
                  type="button"
                  className="oled-link"
                  aria-label="Open port controls"
                  title="Open port controls"
                  onClick={onOpenPorts}
                >
                  <ArrowUpRight size={16} strokeWidth={1.6} />
                </button>
              </div>

              <div className="gauge">
                <svg viewBox="0 0 220 116" aria-hidden="true">
                  <path className="gauge-track" d="M 14 108 A 96 96 0 0 1 206 108" pathLength={100} />
                  <path
                    className="gauge-value"
                    d="M 14 108 A 96 96 0 0 1 206 108"
                    pathLength={100}
                    strokeDasharray={`${loadPct.toFixed(1)} 100`}
                  />
                </svg>
                <div className="gauge-readout">
                  {totalW.toFixed(1)}
                  <span className="unit">W</span>
                </div>
              </div>

              <p className="oled-sub">
                {headroomW.toFixed(0)} W free of {spec.maxTotalW} W
              </p>

              <div className="oled-modes" role="radiogroup" aria-label="Charging profile">
                {MODES.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={telemetry.chargingMode === mode}
                    className="oled-mode"
                    disabled={disabled}
                    onClick={() => onSetChargingMode(mode)}
                  >
                    {CHARGING_MODE_META[mode].name}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="panel" aria-label="Thermal and bus status">
            <div className="panel-head">
              <h2 className="panel-title">Thermal &amp; bus</h2>
              <span className="panel-meta">{spec.maxTotalW} W max</span>
            </div>

            <div className="kpi-pair">
              <div className="kpi">
                <div className={`kpi-figure ${hot ? 'kpi-figure-hot' : ''}`}>
                  {telemetry.temperatureC}
                  <span className="unit">°C</span>
                </div>
                <span className="kpi-caption">{hot ? 'Chassis hot' : 'Chassis temp'}</span>
              </div>
              <div className="kpi">
                <div className="kpi-figure">
                  {hasBattery ? batteryPct : activePorts}
                  <span className="unit">{hasBattery ? '%' : `/${spec.ports.length}`}</span>
                </div>
                <span className="kpi-caption">{hasBattery ? 'Battery pack' : 'Active ports'}</span>
              </div>
            </div>

            <div className="dot-matrix" aria-hidden="true">
              {dots.map((sample, col) => {
                const lit = sample
                  ? Math.max(1, Math.round(Math.min(1, sample.totalW / spec.maxTotalW) * DOT_ROWS))
                  : 0;
                const tone = col === DOT_COLUMNS - 1 ? 'dot-now' : 'dot-past';
                return (
                  <div key={col} className="dot-col">
                    {Array.from({ length: DOT_ROWS }, (_, row) => (
                      <span
                        key={row}
                        className={`dot ${
                          row >= lit ? '' : sample && sample.tempC >= 60 && row === lit - 1 ? 'dot-hot' : tone
                        }`}
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <section className="panel" aria-label="Load spectrum">
          <div className="panel-head">
            <h2 className="panel-title">Load spectrum</h2>
            <span className="panel-meta">Last {SPECTRUM_COLUMNS} samples</span>
          </div>

          <div className="spectrum">
            {spectrum.map((sample, idx) => {
              const now = idx === SPECTRUM_COLUMNS - 1;
              return (
                <div key={idx} className={`spectrum-col ${now ? 'spectrum-col-now' : ''}`}>
                  <div
                    className="capsule capsule-primary"
                    style={{ height: sample ? 40 + Math.min(1, sample.c1W / spec.portMaxW.c1) * 64 : 40 }}
                    title={sample ? `USB-C1 ${sample.c1W.toFixed(1)} W` : undefined}
                  >
                    {sample ? Math.round(sample.c1W) : ''}
                  </div>
                  <span className="spectrum-pivot" aria-hidden="true" />
                  <div
                    className="capsule capsule-secondary"
                    style={{ height: sample ? 36 + Math.min(1, sample.secondaryW / secondaryMaxW) * 56 : 36 }}
                    title={sample ? `Other ports ${sample.secondaryW.toFixed(1)} W` : undefined}
                  >
                    {sample ? Math.round(sample.secondaryW) : ''}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="legend">
            <div className="legend-items">
              <span className="legend-item">
                <span className="legend-ring legend-ring-primary" aria-hidden="true" />
                USB-C1
              </span>
              <span className="legend-item">
                <span className="legend-ring legend-ring-secondary" aria-hidden="true" />
                Other ports
              </span>
            </div>
            <span className="legend-total">
              Peak <strong>{peakW.toFixed(1)} W</strong>
            </span>
          </div>
        </section>
      </div>

      <section className="panel allocation" aria-label="Port allocation">
        <div className="panel-head">
          <h2 className="panel-title">Port allocation</h2>
          <span className="panel-meta">{CHARGING_MODE_META[telemetry.chargingMode].name} profile</span>
        </div>

        <div className="allocation-canvas">
          <div className="allocation-grid" aria-hidden="true">
            {axisMarks.slice(1).map((mark) => (
              <span key={mark} />
            ))}
          </div>

          <div className="allocation-rows">
            {spec.ports.map((key) => {
              const p = telemetry.ports[key];
              const label = PORT_TAGS[key].label;
              const maxW = spec.portMaxW[key];
              const capW = p.targetW > 0 ? p.targetW : maxW;
              const live = p.enabled && p.powerW >= 0.5;
              const fillPct = Math.min(100, (p.powerW / scaleW) * 100);

              return (
                <div key={key} className="channel">
                  <div className="channel-line">
                    <div className="channel-label">
                      <span className="channel-id">{label}</span>
                      <span className="channel-va">
                        {p.voltageV.toFixed(1)} V · {p.currentA.toFixed(1)} A
                      </span>
                    </div>

                    <div className="channel-track">
                      <span
                        className="channel-cap"
                        style={{ left: `${Math.min(100, (capW / scaleW) * 100).toFixed(1)}%` }}
                        title={`Cap ${capW.toFixed(0)} W`}
                      />
                      <div
                        className={`channel-bar ${live ? '' : 'channel-bar-idle'}`}
                        style={{ width: live ? `max(80px, ${fillPct.toFixed(1)}%)` : '80px' }}
                      >
                        {p.enabled ? `${p.powerW.toFixed(1)} W` : 'Off'}
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={p.enabled}
                      aria-label={`${label} output`}
                      className="switch"
                      disabled={disabled}
                      onClick={() => onTogglePort(key, !p.enabled)}
                    />
                  </div>

                  <CapSlider
                    label={label}
                    maxW={maxW}
                    valueW={capW}
                    disabled={disabled || !p.enabled}
                    onCommit={(watts) => onSetTargetW(key, watts)}
                  />
                </div>
              );
            })}
          </div>

          <div className="allocation-axis" aria-hidden="true">
            {axisMarks.map((mark) => (
              <span key={mark}>{mark}</span>
            ))}
          </div>
        </div>

        <div className="legend">
          <div className="legend-items">
            <span className="legend-item">
              <span className="legend-ring legend-ring-primary" aria-hidden="true" />
              Load
            </span>
            <span className="legend-item">
              <span className="legend-tick" aria-hidden="true" />
              Cap
            </span>
          </div>
          <span className="legend-total">
            Budget <strong>{spec.maxTotalW} W</strong>
          </span>
        </div>
      </section>
    </div>
  );
}
