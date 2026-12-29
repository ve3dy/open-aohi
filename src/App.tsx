import { useCallback, useEffect, useRef, useState } from 'react';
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
  formatBluetoothError,
  type FrameLogEntry,
  type OtaProgress,
} from './protocol/transport';
import {
  evaluateFirmwareUpdates,
  fetchFirmwareManifest,
  getInstalledFirmwareVersions,
  type FirmwareCheckResult,
} from './protocol/updates';
import { SimulatedChargerTransport } from './protocol/simulator';
import { OverviewStage, type TelemetrySample } from './components/OverviewStage';
import { PortsStage } from './components/PortsStage';
import { OtaFlasherCard } from './components/OtaFlasherCard';
import { ConsoleCard } from './components/ConsoleCard';
import { ConnectStage } from './components/ConnectStage';
import { useSlidingIndicator } from './components/useSlidingIndicator';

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
  const [pollSpin, setPollSpin] = useState(0);
  const [themeSwaps, setThemeSwaps] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const navRef = useRef<HTMLElement | null>(null);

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

  const [appUpdateReady, setAppUpdateReady] = useState(false);
  const [appUpdateDismissed, setAppUpdateDismissed] = useState(false);
  const applyAppUpdateRef = useRef<(() => void) | null>(null);

  const [firmwareCheck, setFirmwareCheck] = useState<FirmwareCheckResult | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateCheckError, setUpdateCheckError] = useState<string | null>(null);
  const [firmwareNoticeDismissed, setFirmwareNoticeDismissed] = useState(false);

  const spec = resolveModelSpec(moduleInfo?.model ?? (connMode === 'simulated' ? simModel : 'AOC-C025'));
  const connected = connMode !== 'disconnected';
  const installedVersions = getInstalledFirmwareVersions(moduleInfo, mcuInfo, otherInfo);
  const navPill = useSlidingIndicator(navRef, connected ? view : 'disconnected', '[aria-current="page"]');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
    let active = true;
    let reloading = false;
    let userRequestedReload = false;
    let lastCheckedAt = Date.now();
    let registration: ServiceWorkerRegistration | null = null;

    const reloadOnce = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };

    const markReady = (worker: ServiceWorker) => {
      if (!active) return;
      applyAppUpdateRef.current = () => {
        if (flashingRef.current) return;
        userRequestedReload = true;
        if (worker.state === 'activated' || worker.state === 'redundant') {
          reloadOnce();
          return;
        }
        worker.postMessage({ type: 'SKIP_WAITING' });
      };
      setAppUpdateDismissed(false);
      setAppUpdateReady(true);
    };

    const watchInstalling = (worker: ServiceWorker | null) => {
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          markReady(worker);
        }
      });
    };

    const onControllerChange = () => {
      if (!userRequestedReload) return;
      reloadOnce();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible' || !registration) return;
      const now = Date.now();
      if (now - lastCheckedAt < 30 * 60_000) return;
      lastCheckedAt = now;
      void registration.update().catch(() => undefined);
    };

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    document.addEventListener('visibilitychange', onVisibilityChange);

    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        if (!active) return;
        registration = reg;
        if (reg.waiting) markReady(reg.waiting);
        reg.addEventListener('updatefound', () => watchInstalling(reg.installing));
      })
      .catch(() => undefined);

    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  const runFirmwareCheck = useCallback(
    async (
      modelId: SupportedModelId,
      mod: ModuleInfo | null,
      mcu: McuInfo | null,
      other: OtherInfo | null,
      silent = false,
    ) => {
      const epoch = connectEpochRef.current;
      setCheckingUpdates(true);
      setUpdateCheckError(null);
      try {
        const manifest = await fetchFirmwareManifest();
        if (connectEpochRef.current !== epoch) return;
        const result = evaluateFirmwareUpdates(
          modelId,
          getInstalledFirmwareVersions(mod, mcu, other),
          manifest,
        );
        setFirmwareCheck(result);
        if (!silent) setFirmwareNoticeDismissed(false);
      } catch (err) {
        if (connectEpochRef.current !== epoch) return;
        if (!silent) {
          setUpdateCheckError(
            err instanceof Error
              ? err.message
              : 'Could not check for firmware updates. Check your connection and try again.',
          );
        }
      } finally {
        if (connectEpochRef.current === epoch) {
          setCheckingUpdates(false);
        }
      }
    },
    [],
  );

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
      setErrorMsg(formatBluetoothError(err));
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
      setFirmwareCheck(null);
      setUpdateCheckError(null);
      setFirmwareNoticeDismissed(false);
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
        setErrorMsg('Charger disconnected. Select Connect charger to reconnect.');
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

        const activeSpec = resolveModelSpec(mod.model);
        const firstSample = extractSample(dyn, mod.model);
        if (mode === 'simulated') {
          setHistory(buildSimulatedBaseline(firstSample, activeSpec.maxTotalW));
        } else {
          setHistory([firstSample]);
        }
        void runFirmwareCheck(activeSpec.id, mod, mcu, other, true);
      } catch (err) {
        await client.disconnect().catch(() => undefined);
        if (connectEpochRef.current === epoch) {
          clientRef.current = null;
          setConnMode('disconnected');
          setErrorMsg(formatBluetoothError(err));
        }
      } finally {
        if (connectEpochRef.current === epoch) {
          setConnecting(false);
        }
      }
    },
    [recordSample, runFirmwareCheck, stopPolling, teardownClient],
  );

  const connectBle = async (showAllDevices = false) => {
    await attachClient(new AohiClient(new WebBluetoothTransport({ showAllDevices })), 'ble');
  };

  const startSimulator = useCallback(
    async (model: SupportedModelId) => {
      setSimModel(model);
      await attachClient(new AohiClient(new SimulatedChargerTransport(model)), 'simulated');
    },
    [attachClient],
  );

  useEffect(() => {
    return () => {
      void teardownClient();
    };
  }, [teardownClient]);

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
      setErrorMsg(formatBluetoothError(err));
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
      setErrorMsg(formatBluetoothError(err));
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
      setErrorMsg(formatBluetoothError(err));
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
      setErrorMsg(formatBluetoothError(err));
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
      const msg = formatBluetoothError(err) ?? 'Transfer interrupted. Check the charger connection and try again.';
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
      setErrorMsg(formatBluetoothError(err));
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

        {connected && (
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
        )}

        <div className="topbar-right">
          {connected && (
            <div className="device-summary">
              <span className="device-name">
                <span className={`status-pip status-pip-${connMode}`} aria-hidden="true" />
                {spec.id}
              </span>
              <span className="device-meta">
                {connMode === 'ble' ? 'Live' : 'Simulated'}
                {mcuInfo?.version ? ` · ${mcuInfo.version}` : ''}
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
              <Sun key={`sun-${themeSwaps}`} size={16} strokeWidth={1.6} className={themeSwaps > 0 ? 'icon-swap' : undefined} />
            ) : (
              <Moon key={`moon-${themeSwaps}`} size={16} strokeWidth={1.6} className={themeSwaps > 0 ? 'icon-swap' : undefined} />
            )}
          </button>

          {connMode === 'ble' && (
            <button
              type="button"
              className="btn btn-danger"
              disabled={flashing}
              onClick={() => void teardownClient()}
            >
              <BluetoothOff size={16} strokeWidth={1.6} />
              Disconnect
            </button>
          )}
          {connMode === 'simulated' && (
            <button
              type="button"
              className="btn"
              disabled={flashing}
              onClick={() => void teardownClient()}
            >
              <LogOut size={16} strokeWidth={1.6} />
              Exit simulator
            </button>
          )}
        </div>
      </header>

      <main className="main-stage">
        {appUpdateReady && !appUpdateDismissed && (
          <div className="notice notice-info" role="status">
            <ArrowUpCircle size={16} strokeWidth={1.6} />
            <span className="notice-text">A new version of Open AOHI is ready.</span>
            <div className="notice-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={flashing}
                onClick={() => applyAppUpdateRef.current?.()}
              >
                Reload to update
              </button>
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label="Dismiss update notice"
                onClick={() => setAppUpdateDismissed(true)}
              >
                <X size={16} strokeWidth={1.6} />
              </button>
            </div>
          </div>
        )}

        {connected && firmwareCheck?.status === 'update-available' && !firmwareNoticeDismissed && (
          <div className="notice notice-info" role="status">
            <ArrowUpCircle size={16} strokeWidth={1.6} />
            <span className="notice-text">
              Firmware update listed for {firmwareCheck.modelId}:{' '}
              {firmwareCheck.updates.map((u) => `${u.label} ${u.installed} to ${u.latest}`).join(', ')}.
            </span>
            <div className="notice-actions">
              {view !== 'ota' && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setView('ota')}
                >
                  Open OTA Flash
                </button>
              )}
              <button
                type="button"
                className="icon-btn icon-btn-sm"
                aria-label="Dismiss firmware notice"
                onClick={() => setFirmwareNoticeDismissed(true)}
              >
                <X size={16} strokeWidth={1.6} />
              </button>
            </div>
          </div>
        )}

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

        {!connected ? (
          <ConnectStage
            connecting={connecting}
            onConnect={() => void connectBle(false)}
            onConnectAll={() => void connectBle(true)}
            onStartSimulator={(model) => void startSimulator(model)}
          />
        ) : (
          <>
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
                      AOHi {MODEL_SPECS[id].name} ({id})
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
              aria-label="Poll telemetry now"
              title="Poll now"
              disabled={flashing}
              onClick={() => {
                setPollSpin((n) => n + 1);
                void pollOnce();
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
              installedVersions={installedVersions}
              firmwareCheck={firmwareCheck}
              checkingUpdates={checkingUpdates}
              updateCheckError={updateCheckError}
              onCheckUpdates={() =>
                void runFirmwareCheck(spec.id, moduleInfo, mcuInfo, otherInfo, false)
              }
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
          </>
        )}
      </main>
    </div>
  );
}

export default App;
