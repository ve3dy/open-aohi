import { useRef } from 'react';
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
import { useSlidingIndicator } from './useSlidingIndicator';

interface PortsStageProps {
  spec: ModelSpec;
  telemetry: DynamicTelemetry;
  disabled: boolean;
  onTogglePort: (port: PortKey, enabled: boolean) => void;
  onSetTargetW: (port: PortKey, watts: number) => Promise<void>;
  onSetChargingMode: (mode: ChargingModeValue) => void;
}

const MODES: ChargingModeValue[] = [ChargingMode.TURBO, ChargingMode.SMART, ChargingMode.CUSTOM];
const CELLS = 28;

export function PortsStage({
  spec,
  telemetry,
  disabled,
  onTogglePort,
  onSetTargetW,
  onSetChargingMode,
}: PortsStageProps) {
  const segRef = useRef<HTMLDivElement | null>(null);
  const segPill = useSlidingIndicator(segRef, telemetry.chargingMode, '[aria-checked="true"]');

  // The port drawing the most power is the one figure on this screen that gets the accent.
  const leadKey = spec.ports.reduce<PortKey | null>((lead, key) => {
    const p = telemetry.ports[key];
    if (!p.enabled || p.powerW < 0.5) return lead;
    return lead && telemetry.ports[lead].powerW >= p.powerW ? lead : key;
  }, null);

  return (
    <div className="ports-view">
      <div className="ports-toolbar">
        <div
          ref={segRef}
          className="segmented"
          role="radiogroup"
          aria-label="Charging profile"
          data-pill-ready={segPill.ready ? 'true' : undefined}
        >
          {segPill.ready && (
            <span
              className={`sliding-indicator ${segPill.animate ? 'sliding-indicator-animated' : ''}`}
              aria-hidden="true"
              style={{ width: `${segPill.width}px`, transform: `translateX(${segPill.x}px)` }}
            />
          )}
          {MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={telemetry.chargingMode === mode}
              className="seg-btn"
              disabled={disabled}
              onClick={() => onSetChargingMode(mode)}
            >
              {CHARGING_MODE_META[mode].name}
            </button>
          ))}
        </div>
        <p className="ports-mode-note">{CHARGING_MODE_META[telemetry.chargingMode].subtitle}</p>
      </div>

      <div className="ports-grid">
        {spec.ports.map((key) => {
          const p = telemetry.ports[key];
          const label = PORT_TAGS[key].label;
          const maxW = spec.portMaxW[key];
          const lit = Math.round(Math.min(1, p.powerW / maxW) * CELLS);
          const litClass = key === leadKey ? 'cell cell-lead' : 'cell cell-lit';

          return (
            <article key={key} className={`panel port-card ${p.enabled ? '' : 'port-card-off'}`}>
              <div className="panel-head">
                <h2 className="panel-title">{label}</h2>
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

              <div>
                <div className="port-figure">
                  {p.powerW.toFixed(1)}
                  <span className="unit">W</span>
                </div>
                <div className="port-va">
                  {p.voltageV.toFixed(2)} V · {p.currentA.toFixed(2)} A
                </div>
              </div>

              <div className="port-meter">
                <div className="port-cells" aria-hidden="true">
                  {Array.from({ length: CELLS }, (_, i) => (
                    <span key={i} className={i < lit ? litClass : 'cell'} />
                  ))}
                </div>
                <span className="port-rated">{maxW} W</span>
              </div>

              <CapSlider
                label={label}
                maxW={maxW}
                valueW={p.targetW > 0 ? p.targetW : maxW}
                disabled={disabled || !p.enabled}
                onCommit={(watts) => onSetTargetW(key, watts)}
              />
            </article>
          );
        })}
      </div>
    </div>
  );
}
