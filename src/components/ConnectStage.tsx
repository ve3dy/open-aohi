import { useState } from 'react';
import { AlertTriangle, Bluetooth, FlaskConical } from 'lucide-react';
import { MODEL_SPECS, type SupportedModelId } from '../protocol/constants';
import { isWebBluetoothAvailable } from '../protocol/transport';

interface ConnectStageProps {
  connecting: boolean;
  onConnect: () => void;
  onConnectAll: () => void;
  onStartSimulator: (model: SupportedModelId) => void;
}

const MODEL_IDS = Object.keys(MODEL_SPECS) as SupportedModelId[];

export function ConnectStage({
  connecting,
  onConnect,
  onConnectAll,
  onStartSimulator,
}: ConnectStageProps) {
  const [simModel, setSimModel] = useState<SupportedModelId>('AOC-C025');
  const bleAvailable = isWebBluetoothAvailable();

  return (
    <div className="connect-stage">
      <section className="panel connect-panel" aria-labelledby="connect-title">
        <div className="connect-copy">
          <h1 id="connect-title" className="connect-title">
            Connect your charger
          </h1>
          <p className="connect-lede">
            Open AOHI talks to AOHi smart chargers directly over Bluetooth. No account, no cloud, and
            nothing leaves this browser.
          </p>

          <ol className="connect-steps">
            <li>Plug in the charger and wake its screen.</li>
            <li>Disconnect it from the AOHi app on your phone.</li>
            <li>
              Select Connect charger, then pick your charger from the browser list (for example,
              AOHi 170W Smart Charger appears as AOC-C024).
            </li>
          </ol>

          {!bleAvailable && (
            <p className="connect-warning">
              <AlertTriangle size={16} strokeWidth={1.6} aria-hidden="true" />
              This browser does not support Web Bluetooth. Open this page in Chrome or Edge on
              desktop or Android, or in Bluefy on iOS.
            </p>
          )}

          <div className="connect-actions">
            <button
              type="button"
              className="btn btn-primary btn-lg"
              disabled={!bleAvailable || connecting}
              onClick={onConnect}
            >
              <Bluetooth size={18} strokeWidth={1.6} />
              {connecting ? 'Pairing…' : 'Connect charger'}
            </button>
            <button
              type="button"
              className="connect-fallback"
              disabled={!bleAvailable || connecting}
              onClick={onConnectAll}
            >
              Show all Bluetooth devices
            </button>
          </div>
        </div>

        <div className="connect-sim">
          <p className="connect-sim-text">No charger nearby? Explore every view with sample data.</p>
          <label className="control control-select">
            <span className="control-label">Model</span>
            <select
              aria-label="Simulator model"
              value={simModel}
              disabled={connecting}
              onChange={(e) => setSimModel(e.target.value as SupportedModelId)}
            >
              {MODEL_IDS.map((id) => (
                <option key={id} value={id}>
                  AOHi {MODEL_SPECS[id].name} ({id})
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="btn connect-sim-btn"
            disabled={connecting}
            onClick={() => onStartSimulator(simModel)}
          >
            <FlaskConical size={16} strokeWidth={1.6} />
            Start simulator
          </button>
        </div>
      </section>

      <section className="panel display-panel connect-display" aria-label="Supported chargers">
        <div className="oled connect-oled">
          <div className="oled-head">
            <span>Charger display</span>
            <span>Offline</span>
          </div>

          <div className="connect-gauge">
            <div className="gauge">
              <svg viewBox="0 0 220 116" aria-hidden="true">
                <path className="gauge-track" d="M 14 108 A 96 96 0 0 1 206 108" />
              </svg>
              <div className="gauge-readout connect-readout">Not paired</div>
            </div>
          </div>

          <ul className="connect-models">
            {MODEL_IDS.map((id) => (
              <li key={id}>
                <span className="connect-model-id">{id}</span>
                <span className="connect-model-name">{MODEL_SPECS[id].name}</span>
                <span className="connect-model-spec">{MODEL_SPECS[id].shortLabel}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}
