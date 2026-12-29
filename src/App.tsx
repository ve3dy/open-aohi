import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bluetooth,
  BluetoothOff,
  LayoutGrid,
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
  ChargingMode,
  MODEL_SPECS,
  resolveModelSpec,
  type ChargingModeValue,
  type PortKey,
  type SupportedModelId,
  type UpgradeTargetId,
} from './protocol/constants';
import {
  createEmptyDynamicTelemetry,
  decodeDynamicInfo,
  type DynamicTelemetry,
  type McuInfo,
  type ModuleInfo,
  type OtherInfo,
} from './protocol/codec';
import {
  AohiClient,
  WebBluetoothTransport,
  isWebBluetoothAvailable,
  type FrameLogEntry,
  type OtaProgress,
} from './protocol/transport';
import { SimulatedChargerTransport } from './protocol/simulator';
import { OverviewStage, type TelemetrySample } from './components/OverviewStage';
import { PortsStage } from './components/PortsStage';
import { OtaFlasherCard } from './components/OtaFlasherCard';
import { ConsoleCard } from './components/ConsoleCard';

type NavView = 'overview' | 'ports' | 'ota' | 'inspector';

const MAX_HISTORY_SAMPLES = 60;
const MAX_LOG_ENTRIES = 200;

function extractSample(dyn: DynamicTelemetry, modelName?: string): TelemetrySample {
  const activeSpec = resolveModelSpec(modelName);
  const c1W = Number(dyn.ports.c1.powerW.toFixed(1));
  const totalW = Number(
    activeSpec.ports.reduce((sum, key) => sum + dyn.ports[key].powerW, 0).toFixed(1),
  );
  const secondaryW = Number(Math.max(0, totalW - c1W).toFixed(1));
  return { totalW, c1W, secondaryW, tempC: dyn.temperatureC };
}

function buildSimulatedBaseline(initial: TelemetrySample, maxTotalW: number): TelemetrySample[] {
  const offsets = [-14, -9, -4, 6, 11, 3, -6, 9, 14, 5, -3, 2, -1, 0];
  return offsets.map((delta, i) => {
    const factor = 1 + delta / 140;
    const c1W = Number(Math.max(0, Math.min(maxTotalW, initial.c1W * factor)).toFixed(1));
    const secFactor = 1 + ((i % 3) - 1) * 0.08;
    const secondaryW = Number(Math.max(0, initial.secondaryW * secFactor).toFixed(1));
    const totalW = Number(Math.min(maxTotalW, c1W + secondaryW).toFixed(1));
    const tempC = Math.max(28, initial.tempC + (delta > 6 ? 1 : delta < -8 ? -1 : 0));
    return { totalW, c1W, secondaryW, tempC };
  });
}

export function App() {
  const clientRef = useRef<AohiClient | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const otaAbortRef = useRef<AbortController | null>(null);
  const connectEpochRef = useRef(0);

  const [view, setView] = useState<NavView>('overview');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [connMode, setConnMode] = useState<'disconnected' | 'simulated' | 'ble'>('disconnected');
  const [simModel, setSimModel] = useState<SupportedModelId>('AOC-C025');
  const [connecting, setConnecting] = useState(false);
  const [autoPoll, setAutoPoll] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [moduleInfo, setModuleInfo] = useState<ModuleInfo | null>(null);
  const [mcuInfo, setMcuInfo] = useState<McuInfo | null>(null);
  const [otherInfo, setOtherInfo] = useState<OtherInfo | null>(null);
  const [telemetry, setTelemetry] = useState<DynamicTelemetry>(() => createEmptyDynamicTelemetry());
  const telemetryRef = useRef<DynamicTelemetry>(telemetry);
  telemetryRef.current = telemetry;
  const [history, setHistory] = useState<TelemetrySample[]>([]);
  const [logs, setLogs] = useState<FrameLogEntry[]>([]);
  const [otaProgress, setOtaProgress] = useState<OtaProgress | null>(null);
  const [flashing, setFlashing] = useState(false);
  const flashingRef = useRef(false);
  flashingRef.current = flashing;
  const pollInFlightRef = useRef(false);

  const spec = resolveModelSpec(moduleInfo?.model ?? (connMode === 'simulated' ? simModel : 'AOC-C025'));
  const connected = connMode !== 'disconnected';

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      globalThis.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const teardownClient = useCallback(async () => {
    connectEpochRef.current += 1;
    stopPolling();
    otaAbortRef.current?.abort();
    otaAbortRef.current = null;
    const prev = clientRef.current;
    clientRef.current = null;
    if (prev) {
      try {
        await prev.disconnect();
      } catch {
        // Ignore disconnect cleanup error
      }
    }
    setConnMode('disconnected');
    setFlashing(false);
  }, [stopPolling]);

  const recordSample = useCallback((next: DynamicTelemetry, modelName?: string) => {
    const sample = extractSample(next, modelName);
    setHistory((prev) => {
      const updated = [...prev, sample];
      return updated.length > MAX_HISTORY_SAMPLES
        ? updated.slice(updated.length - MAX_HISTORY_SAMPLES)
        : updated;
    });
  }, []);

  const pollOnce = useCallback(async () => {
    const client = clientRef.current;
    if (!client || flashingRef.current || pollInFlightRef.current) return;
    pollInFlightRef.current = true;
    try {
      const next = await client.getDynamicInfo(telemetryRef.current);
      telemetryRef.current = next;
      setTelemetry(next);
      recordSample(next, moduleInfo?.model);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      pollInFlightRef.current = false;
    }
  }, [moduleInfo?.model, recordSample]);

  const attachClient = useCallback(
    async (client: AohiClient, mode: 'ble' | 'simulated') => {
      await teardownClient();
      const epoch = ++connectEpochRef.current;
      setErrorMsg(null);
      setOtaProgress(null);
      setHistory([]);
      setLogs([]);
      setConnecting(true);

      client.onLog((entry) => {
        if (connectEpochRef.current !== epoch) return;
        setLogs((prev) => {
          const next = [entry, ...prev];
          return next.length > MAX_LOG_ENTRIES ? next.slice(0, MAX_LOG_ENTRIES) : next;
        });
      });

      client.onDynamicNotify((payload) => {
        if (connectEpochRef.current !== epoch) return;
        setTelemetry((prev) => {
          const decoded = decodeDynamicInfo(payload, prev);
          telemetryRef.current = decoded;
          recordSample(decoded);
          return decoded;
        });
      });

      client.onDisconnect(() => {
        if (connectEpochRef.current !== epoch) return;
        stopPolling();
        setConnMode('disconnected');
        setErrorMsg('Charger disconnected');
      });

      try {
        await client.connect();
        if (connectEpochRef.current !== epoch) {
          await client.disconnect().catch(() => undefined);
          return;
        }
        clientRef.current = client;
        setConnMode(mode);

        const mod = await client.getModuleInfo();
        const mcu = await client.getMcuInfo();
        const other = await client.getOtherInfo();
        const dyn = await client.getDynamicInfo();

        if (connectEpochRef.current !== epoch) {
          await client.disconnect().catch(() => undefined);
          return;
        }
        setModuleInfo(mod);
        setMcuInfo(mcu);
        setOtherInfo(other);
        telemetryRef.current = dyn;
        setTelemetry(dyn);

        const firstSample = extractSample(dyn, mod.model);
        if (mode === 'simulated') {
          const activeSpec = resolveModelSpec(mod.model);
          setHistory(buildSimulatedBaseline(firstSample, activeSpec.maxTotalW));
        } else {
          setHistory([firstSample]);
        }
      } catch (err) {
        await client.disconnect().catch(() => undefined);
        if (connectEpochRef.current === epoch) {
          clientRef.current = null;
          setConnMode('disconnected');
          setErrorMsg(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (connectEpochRef.current === epoch) {
          setConnecting(false);
        }
      }
    },
    [recordSample, stopPolling, teardownClient],
  );

  const connectBle = async () => {
    await attachClient(new AohiClient(new WebBluetoothTransport()), 'ble');
  };

  const startSimulator = useCallback(
    async (model: SupportedModelId) => {
      setSimModel(model);
      await attachClient(new AohiClient(new SimulatedChargerTransport(model)), 'simulated');
    },
    [attachClient],
  );

  useEffect(() => {
    void startSimulator('AOC-C025');
    return () => {
      void teardownClient();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    stopPolling();
    if (!connected || !autoPoll || flashing) return;
    pollTimerRef.current = globalThis.setInterval(() => {
      void pollOnce();
    }, 1000) as unknown as number;
    return stopPolling;
  }, [connected, autoPoll, flashing, pollOnce, stopPolling]);

  const handleSetChargingMode = async (mode: ChargingModeValue) => {
    const client = clientRef.current;
    if (!client || flashingRef.current) return;
    setErrorMsg(null);
    try {
      await client.sendControl({ chargingMode: mode });
      const dyn = await client.getDynamicInfo(telemetryRef.current);
      telemetryRef.current = dyn;
      setTelemetry(dyn);
      recordSample(dyn, moduleInfo?.model);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleKeepScreenOn = async (enabled: boolean) => {
    const client = clientRef.current;
    if (!client || flashingRef.current) return;
    setErrorMsg(null);
    try {
      await client.sendControl({ keepScreenOn: enabled });
      setTelemetry((prev) => {
        const next = { ...prev, keepScreenOn: enabled };
        telemetryRef.current = next;
        return next;
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTogglePort = async (port: PortKey, enabled: boolean) => {
    const client = clientRef.current;
    if (!client || flashingRef.current) return;
    setErrorMsg(null);
    try {
      await client.sendControl({ portSwitch: { [port]: enabled } });
      const dyn = await client.getDynamicInfo(telemetryRef.current);
      telemetryRef.current = dyn;
      setTelemetry(dyn);
      recordSample(dyn, moduleInfo?.model);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSetTargetW = async (port: PortKey, watts: number) => {
    const client = clientRef.current;
    if (!client || flashingRef.current) return;
    setErrorMsg(null);
    try {
      const patch =
        telemetryRef.current.chargingMode === ChargingMode.CUSTOM
          ? { portTargetW: { [port]: watts } }
          : { chargingMode: ChargingMode.CUSTOM, portTargetW: { [port]: watts } };
      await client.sendControl(patch);
      const dyn = await client.getDynamicInfo(telemetryRef.current);
      telemetryRef.current = dyn;
      setTelemetry(dyn);
      recordSample(dyn, moduleInfo?.model);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleFlashOta = async (rawData: Uint8Array, target: UpgradeTargetId) => {
    const client = clientRef.current;
    if (!client || flashingRef.current) return;
    flashingRef.current = true;
    stopPolling();
    setErrorMsg(null);
    setFlashing(true);
    const controller = new AbortController();
    otaAbortRef.current = controller;

    try {
      await client.flashOta(rawData, target, setOtaProgress, controller.signal);
      const mod = await client.getModuleInfo();
      const mcu = await client.getMcuInfo();
      const other = await client.getOtherInfo();
      const dyn = await client.getDynamicInfo(telemetryRef.current);
      setModuleInfo(mod);
      setMcuInfo(mcu);
      setOtherInfo(other);
      telemetryRef.current = dyn;
      setTelemetry(dyn);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!controller.signal.aborted) {
        setErrorMsg(msg);
        setOtaProgress((prev) => ({
          phase: 'error',
          sentBytes: prev?.sentBytes ?? 0,
          totalBytes: prev?.totalBytes ?? rawData.length,
          chunkIndex: prev?.chunkIndex ?? 0,
          chunkCount: prev?.chunkCount ?? 1,
          retries: prev?.retries ?? 0,
          message: msg,
        }));
      }
    } finally {
      otaAbortRef.current = null;
      flashingRef.current = false;
      setFlashing(false);
    }
  };

  const handleFactoryReset = async () => {
    const client = clientRef.current;
    if (!client || flashingRef.current) return;
    setErrorMsg(null);
    try {
      await client.factoryReset();
      const dyn = await client.getDynamicInfo(telemetryRef.current);
      telemetryRef.current = dyn;
      setTelemetry(dyn);
      recordSample(dyn, moduleInfo?.model);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const navItems: Array<{ id: NavView; label: string; icon: typeof LayoutGrid }> = [
    { id: 'overview', label: 'Overview', icon: LayoutGrid },
    { id: 'ports', label: 'Ports', icon: SlidersHorizontal },
    { id: 'ota', label: 'OTA Flash', icon: UploadCloud },
    { id: 'inspector', label: 'Inspector', icon: Terminal },
  ];

  const pageTitles: Record<NavView, string> = {
    overview: 'Power monitor',
    ports: 'Port control',
    ota: 'Firmware & UI',
    inspector: 'Protocol inspector',
  };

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

        <nav className="top-nav" aria-label="Primary navigation">
          {navItems.map(({ id, label, icon: Icon }) => (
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

        <div className="topbar-right">
          <div className="device-summary">
            <span className="device-name">
              <span className={`status-pip status-pip-${connMode}`} aria-hidden="true" />
              {spec.id}
            </span>
            <span className="device-meta">
              {connMode === 'ble' ? 'Live' : connMode === 'simulated' ? 'Simulated' : 'Offline'}
              {mcuInfo?.version ? ` · ${mcuInfo.version}` : ''}
            </span>
          </div>

          <button
            type="button"
            className="icon-btn"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
            onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          >
            {theme === 'dark' ? <Sun size={16} strokeWidth={1.6} /> : <Moon size={16} strokeWidth={1.6} />}
          </button>

          {connMode === 'ble' ? (
            <button
              type="button"
              className="btn btn-danger"
              disabled={flashing}
              onClick={() => void teardownClient()}
            >
              <BluetoothOff size={16} strokeWidth={1.6} />
              Disconnect
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={connecting || flashing}
              onClick={() => void connectBle()}
              title={
                isWebBluetoothAvailable()
                  ? 'Pair an AOHi charger over Web Bluetooth'
                  : 'Web Bluetooth needs Chromium on desktop or Android, or Bluefy on iOS'
              }
            >
              <Bluetooth size={16} strokeWidth={1.6} />
              {connecting ? 'Pairing…' : 'Connect'}
            </button>
          )}
        </div>
      </header>

      <main className="main-stage">
        <div className="stage-header">
          <h1 className="stage-title">{pageTitles[view]}</h1>

          <div className="stage-controls">
            {connMode === 'simulated' ? (
              <label className="control control-select">
                <span className="control-label">Model</span>
                <select
                  aria-label="Simulated charger model"
                  value={simModel}
                  disabled={flashing || connecting}
                  onChange={(e) => void startSimulator(e.target.value as SupportedModelId)}
                >
                  {(Object.keys(MODEL_SPECS) as SupportedModelId[]).map((id) => (
                    <option key={id} value={id}>
                      {id} · {MODEL_SPECS[id].maxTotalW} W
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="control">
                <span className="control-label">Model</span>
                {spec.id}
              </span>
            )}

            <button
              type="button"
              className="control"
              aria-pressed={telemetry.keepScreenOn}
              disabled={!connected || flashing}
              onClick={() => void handleKeepScreenOn(!telemetry.keepScreenOn)}
            >
              <span className="control-label">Screen</span>
              {telemetry.keepScreenOn ? 'Always on' : 'Auto sleep'}
            </button>

            <button
              type="button"
              className="icon-btn"
              aria-label={connected ? 'Poll telemetry now' : 'Start simulated charger'}
              title={connected ? 'Poll now' : 'Start simulator'}
              disabled={flashing}
              onClick={() => void (connected ? pollOnce() : startSimulator(simModel))}
            >
              <RefreshCw size={16} strokeWidth={1.6} />
            </button>

            <button
              type="button"
              className="icon-btn"
              aria-pressed={autoPoll}
              aria-label="Poll telemetry every second"
              title={autoPoll ? 'Polling every second' : 'Polling paused'}
              disabled={!connected}
              onClick={() => setAutoPoll((v) => !v)}
            >
              <Activity size={16} strokeWidth={1.6} />
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="notice" role="alert">
            <AlertTriangle size={16} strokeWidth={1.6} />
            <span className="notice-text">{errorMsg}</span>
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label="Dismiss alert"
              onClick={() => setErrorMsg(null)}
            >
              <X size={16} strokeWidth={1.6} />
            </button>
          </div>
        )}

          {view === 'overview' && (
            <OverviewStage
              spec={spec}
              telemetry={telemetry}
              history={history}
              disabled={!connected || flashing}
              onOpenPorts={() => setView('ports')}
              onSetChargingMode={(mode) => void handleSetChargingMode(mode)}
              onTogglePort={(port, enabled) => void handleTogglePort(port, enabled)}
              onSetTargetW={handleSetTargetW}
            />
          )}

          {view === 'ports' && (
            <PortsStage
              spec={spec}
              telemetry={telemetry}
              disabled={!connected || flashing}
              onTogglePort={(port, enabled) => void handleTogglePort(port, enabled)}
              onSetTargetW={handleSetTargetW}
              onSetChargingMode={(mode) => void handleSetChargingMode(mode)}
            />
          )}

          {view === 'ota' && (
            <OtaFlasherCard
              spec={spec}
              connected={connected}
              isSimulated={connMode === 'simulated'}
              progress={otaProgress}
              flashing={flashing}
              onFlash={handleFlashOta}
              onCancel={() => otaAbortRef.current?.abort()}
            />
          )}

          {view === 'inspector' && (
            <ConsoleCard
              spec={spec}
              logs={logs}
              moduleInfo={moduleInfo}
              mcuInfo={mcuInfo}
              otherInfo={otherInfo}
              connected={connected}
              onClearLogs={() => setLogs([])}
              onFactoryReset={handleFactoryReset}
            />
          )}
      </main>
    </div>
  );
}

export default App;
