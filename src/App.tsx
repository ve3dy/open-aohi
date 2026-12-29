import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpCircle,
  BluetoothOff,
  LayoutGrid,
  LogOut,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Terminal,
  UploadCloud,
  X,
  Zap,
} from 'lucide-react';
import {
  MODEL_SPECS,
  SUPPORTED_MODEL_IDS,
  type SupportedModelId,
} from './protocol/constants';
import { formatFirmwareUpdates } from './protocol/updates';
import { useAppUpdate } from './hooks/useAppUpdate';
import { useChargerSession } from './hooks/useChargerSession';
import { OverviewStage } from './components/OverviewStage';
import { PortsStage } from './components/PortsStage';
import { OtaFlasherCard } from './components/OtaFlasherCard';
import { ConsoleCard } from './components/ConsoleCard';
import { ConnectStage } from './components/ConnectStage';
import { useSlidingIndicator } from './components/useSlidingIndicator';

type NavView = 'overview' | 'ports' | 'ota' | 'inspector';

const NAV_ITEMS: Array<{ id: NavView; label: string; icon: typeof LayoutGrid }> = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'ports', label: 'Ports', icon: SlidersHorizontal },
  { id: 'ota', label: 'OTA Flash', icon: UploadCloud },
  { id: 'inspector', label: 'Inspector', icon: Terminal },
];

const PAGE_TITLES: Record<NavView, string> = {
  overview: 'Power monitor',
  ports: 'Port control',
  ota: 'Firmware & UI',
  inspector: 'Protocol inspector',
};

export function App() {
  const [view, setView] = useState<NavView>('overview');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [pollSpin, setPollSpin] = useState(0);
  const [themeSwaps, setThemeSwaps] = useState(0);
  const navRef = useRef<HTMLElement | null>(null);

  const session = useChargerSession();
  const appUpdate = useAppUpdate(() => !session.flashing);
  const navPill = useSlidingIndicator(
    navRef,
    session.connected ? view : 'disconnected',
    '[aria-current="page"]',
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <div className="app-frame">
      <header className="topbar">
        <button
          type="button"
          className="brand-mark"
          aria-label="Open AOHI overview"
          title="Open AOHI"
          onClick={() => setView('overview')}
        >
          <Zap size={18} strokeWidth={1.6} />
        </button>

        {session.connected && (
          <nav
            ref={navRef}
            className="top-nav"
            aria-label="Primary navigation"
            data-pill-ready={navPill.ready ? 'true' : undefined}
          >
            {navPill.ready && (
              <span
                className={`sliding-indicator ${navPill.animate ? 'sliding-indicator-animated' : ''}`}
                aria-hidden="true"
                style={{ width: `${navPill.width}px`, transform: `translateX(${navPill.x}px)` }}
              />
            )}
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                aria-current={view === id ? 'page' : undefined}
                className="nav-item"
                onClick={() => setView(id)}
              >
                <Icon size={16} strokeWidth={1.6} />
                {label}
              </button>
            ))}
          </nav>
        )}

        <div className="topbar-right">
          {session.connected && (
            <div className="device-summary">
              <span className="device-name">
                <span className={`status-pip status-pip-${session.connMode}`} aria-hidden="true" />
                {session.spec.id}
              </span>
              <span className="device-meta">
                {session.connMode === 'ble' ? 'Live' : 'Simulated'}
                {session.mcuInfo?.version ? ` · ${session.mcuInfo.version}` : ''}
              </span>
            </div>
          )}

          <button
            type="button"
            className="icon-btn"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
            onClick={() => {
              setThemeSwaps((n) => n + 1);
              setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
            }}
          >
            {theme === 'dark' ? (
              <Sun
                key={`sun-${themeSwaps}`}
                size={16}
                strokeWidth={1.6}
                className={themeSwaps > 0 ? 'icon-swap' : undefined}
              />
            ) : (
              <Moon
                key={`moon-${themeSwaps}`}
                size={16}
                strokeWidth={1.6}
                className={themeSwaps > 0 ? 'icon-swap' : undefined}
              />
            )}
          </button>

          {session.connMode === 'ble' && (
            <button
              type="button"
              className="btn btn-danger"
              disabled={session.flashing}
              onClick={() => void session.disconnect()}
            >
              <BluetoothOff size={16} strokeWidth={1.6} />
              Disconnect
            </button>
          )}
          {session.connMode === 'simulated' && (
            <button
              type="button"
              className="btn"
              disabled={session.flashing}
              onClick={() => void session.disconnect()}
            >
              <LogOut size={16} strokeWidth={1.6} />
              Exit simulator
            </button>
          )}
        </div>
      </header>

      <main className="main-stage">
        {appUpdate.visible && (
          <div className="notice notice-info" role="status">
            <ArrowUpCircle size={16} strokeWidth={1.6} />
            <span className="notice-text">A new version of Open AOHI is ready.</span>
            <div className="notice-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={session.flashing}
                onClick={appUpdate.apply}
              >
                Reload to update
              </button>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label="Dismiss update notice"
                onClick={appUpdate.dismiss}
              >
                <X size={16} strokeWidth={1.6} />
              </button>
            </div>
          </div>
        )}

        {session.firmwareNoticeVisible && session.firmwareCheck && (
          <div className="notice notice-info" role="status">
            <ArrowUpCircle size={16} strokeWidth={1.6} />
            <span className="notice-text">
              Firmware update listed for {session.firmwareCheck.modelId}:{' '}
              {formatFirmwareUpdates(session.firmwareCheck.updates)}.
            </span>
            <div className="notice-actions">
              {view !== 'ota' && (
                <button type="button" className="btn btn-sm" onClick={() => setView('ota')}>
                  Open OTA Flash
                </button>
              )}
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label="Dismiss firmware notice"
                onClick={session.dismissFirmwareNotice}
              >
                <X size={16} strokeWidth={1.6} />
              </button>
            </div>
          </div>
        )}

        {session.errorMsg && (
          <div className="notice" role="alert">
            <AlertTriangle size={16} strokeWidth={1.6} />
            <span className="notice-text">{session.errorMsg}</span>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label="Dismiss alert"
              onClick={session.clearError}
            >
              <X size={16} strokeWidth={1.6} />
            </button>
          </div>
        )}

        {!session.connected ? (
          <ConnectStage
            connecting={session.connecting}
            onConnect={() => void session.connectBle(false)}
            onConnectAll={() => void session.connectBle(true)}
            onStartSimulator={(model) => void session.startSimulator(model)}
          />
        ) : (
          <>
            <div className="stage-header">
              <h1 className="stage-title">{PAGE_TITLES[view]}</h1>

              <div className="stage-controls">
                {session.connMode === 'simulated' ? (
                  <label className="control control-select">
                    <span className="control-label">Model</span>
                    <select
                      aria-label="Simulated charger model"
                      value={session.simModel}
                      disabled={session.flashing || session.connecting}
                      onChange={(e) =>
                        void session.startSimulator(e.target.value as SupportedModelId)
                      }
                    >
                      {SUPPORTED_MODEL_IDS.map((id) => (
                        <option key={id} value={id}>
                          AOHi {MODEL_SPECS[id].name} ({id})
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <span className="control">
                    <span className="control-label">Model</span>
                    {session.spec.id}
                  </span>
                )}

                <button
                  type="button"
                  className="control"
                  aria-pressed={session.telemetry.keepScreenOn}
                  disabled={!session.connected || session.flashing}
                  onClick={() => void session.setKeepScreenOn(!session.telemetry.keepScreenOn)}
                >
                  <span className="control-label">Screen</span>
                  {session.telemetry.keepScreenOn ? 'Always on' : 'Auto sleep'}
                </button>

                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Poll telemetry now"
                  title="Poll now"
                  disabled={session.flashing}
                  onClick={() => {
                    setPollSpin((n) => n + 1);
                    void session.pollNow();
                  }}
                >
                  <RefreshCw
                    key={pollSpin}
                    size={16}
                    strokeWidth={1.6}
                    className={pollSpin > 0 ? 'spin-once' : undefined}
                  />
                </button>

                <button
                  type="button"
                  className="icon-btn"
                  aria-pressed={session.autoPoll}
                  aria-label="Poll telemetry every second"
                  title={session.autoPoll ? 'Polling every second' : 'Polling paused'}
                  disabled={!session.connected}
                  onClick={session.toggleAutoPoll}
                >
                  <Activity size={16} strokeWidth={1.6} />
                </button>
              </div>
            </div>

            {view === 'overview' && (
              <OverviewStage
                spec={session.spec}
                telemetry={session.telemetry}
                history={session.history}
                disabled={!session.connected || session.flashing}
                onOpenPorts={() => setView('ports')}
                onSetChargingMode={(mode) => void session.setChargingMode(mode)}
                onTogglePort={(port, enabled) => void session.togglePort(port, enabled)}
                onSetTargetW={session.setTargetW}
              />
            )}

            {view === 'ports' && (
              <PortsStage
                spec={session.spec}
                telemetry={session.telemetry}
                disabled={!session.connected || session.flashing}
                onTogglePort={(port, enabled) => void session.togglePort(port, enabled)}
                onSetTargetW={session.setTargetW}
                onSetChargingMode={(mode) => void session.setChargingMode(mode)}
              />
            )}

            {view === 'ota' && (
              <OtaFlasherCard
                spec={session.spec}
                connected={session.connected}
                isSimulated={session.connMode === 'simulated'}
                progress={session.otaProgress}
                flashing={session.flashing}
                installedVersions={session.installedVersions}
                firmwareCheck={session.firmwareCheck}
                checkingUpdates={session.checkingUpdates}
                updateCheckError={session.updateCheckError}
                onCheckUpdates={() => void session.checkFirmwareUpdates()}
                onFlash={session.flashOta}
                onCancel={session.cancelOta}
              />
            )}

            {view === 'inspector' && (
              <ConsoleCard
                spec={session.spec}
                logs={session.logs}
                moduleInfo={session.moduleInfo}
                mcuInfo={session.mcuInfo}
                otherInfo={session.otherInfo}
                connected={session.connected}
                onClearLogs={session.clearLogs}
                onFactoryReset={session.factoryReset}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
