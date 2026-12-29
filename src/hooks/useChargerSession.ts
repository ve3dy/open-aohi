import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChargingMode,
  resolveModelSpec,
  type ChargingModeValue,
  type ModelSpec,
  type PortKey,
  type SupportedModelId,
  type UpgradeTargetId,
} from '../protocol/constants';
import {
  createEmptyDynamicTelemetry,
  decodeDynamicInfo,
  type DynamicTelemetry,
  type McuInfo,
  type ModuleInfo,
  type OtherInfo,
} from '../protocol/codec';
import {
  AohiClient,
  WebBluetoothTransport,
  formatBluetoothError,
  type FrameLogEntry,
  type OtaProgress,
} from '../protocol/transport';
import {
  evaluateFirmwareUpdates,
  fetchFirmwareManifest,
  getInstalledFirmwareVersions,
  type FirmwareCheckResult,
  type FirmwareComponentTarget,
} from '../protocol/updates';
import { SimulatedChargerTransport } from '../protocol/simulator';
import type { TelemetrySample } from '../components/OverviewStage';

export type ConnectionMode = 'disconnected' | 'simulated' | 'ble';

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

export interface ChargerSession {
  connMode: ConnectionMode;
  connected: boolean;
  connecting: boolean;
  simModel: SupportedModelId;
  spec: ModelSpec;
  autoPoll: boolean;
  errorMsg: string | null;
  moduleInfo: ModuleInfo | null;
  mcuInfo: McuInfo | null;
  otherInfo: OtherInfo | null;
  installedVersions: Partial<Record<FirmwareComponentTarget, string>>;
  telemetry: DynamicTelemetry;
  history: TelemetrySample[];
  logs: FrameLogEntry[];
  otaProgress: OtaProgress | null;
  flashing: boolean;
  firmwareCheck: FirmwareCheckResult | null;
  checkingUpdates: boolean;
  updateCheckError: string | null;
  firmwareNoticeVisible: boolean;
  connectBle: (showAllDevices?: boolean) => Promise<void>;
  startSimulator: (model: SupportedModelId) => Promise<void>;
  disconnect: () => Promise<void>;
  pollNow: () => Promise<void>;
  toggleAutoPoll: () => void;
  clearError: () => void;
  clearLogs: () => void;
  dismissFirmwareNotice: () => void;
  checkFirmwareUpdates: () => Promise<void>;
  setChargingMode: (mode: ChargingModeValue) => Promise<void>;
  setKeepScreenOn: (enabled: boolean) => Promise<void>;
  togglePort: (port: PortKey, enabled: boolean) => Promise<void>;
  setTargetW: (port: PortKey, watts: number) => Promise<void>;
  flashOta: (rawData: Uint8Array, target: UpgradeTargetId) => Promise<boolean>;
  cancelOta: () => void;
  factoryReset: () => Promise<void>;
}

export function useChargerSession(): ChargerSession {
  const clientRef = useRef<AohiClient | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const otaAbortRef = useRef<AbortController | null>(null);
  const connectEpochRef = useRef(0);
  const pollInFlightRef = useRef(false);
  const modelNameRef = useRef<string>('AOC-C025');

  const [connMode, setConnMode] = useState<ConnectionMode>('disconnected');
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

  const [firmwareCheck, setFirmwareCheck] = useState<FirmwareCheckResult | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateCheckError, setUpdateCheckError] = useState<string | null>(null);
  const [firmwareNoticeDismissed, setFirmwareNoticeDismissed] = useState(false);

  const spec = resolveModelSpec(moduleInfo?.model ?? (connMode === 'simulated' ? simModel : 'AOC-C025'));
  const connected = connMode !== 'disconnected';
  const installedVersions = getInstalledFirmwareVersions(moduleInfo, mcuInfo, otherInfo);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const commitTelemetry = useCallback((next: DynamicTelemetry, record = true) => {
    telemetryRef.current = next;
    setTelemetry(next);
    if (!record) return;
    const sample = extractSample(next, modelNameRef.current);
    setHistory((prev) => {
      const updated = [...prev, sample];
      return updated.length > MAX_HISTORY_SAMPLES
        ? updated.slice(updated.length - MAX_HISTORY_SAMPLES)
        : updated;
    });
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

  const disconnect = useCallback(async () => {
    connectEpochRef.current += 1;
    stopPolling();
    otaAbortRef.current?.abort();
    otaAbortRef.current = null;
    const prev = clientRef.current;
    clientRef.current = null;
    if (prev) {
      await prev.disconnect().catch(() => undefined);
    }
    setConnMode('disconnected');
    setFlashing(false);
  }, [stopPolling]);

  const pollNow = useCallback(async () => {
    const client = clientRef.current;
    if (!client || flashingRef.current || pollInFlightRef.current) return;
    pollInFlightRef.current = true;
    try {
      const next = await client.getDynamicInfo(telemetryRef.current);
      commitTelemetry(next);
    } catch (err) {
      setErrorMsg(formatBluetoothError(err));
    } finally {
      pollInFlightRef.current = false;
    }
  }, [commitTelemetry]);

  const attachClient = useCallback(
    async (client: AohiClient, mode: 'ble' | 'simulated') => {
      await disconnect();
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
        commitTelemetry(decodeDynamicInfo(payload, telemetryRef.current));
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

        const snap = await client.readDeviceSnapshot();
        if (connectEpochRef.current !== epoch) {
          await client.disconnect().catch(() => undefined);
          return;
        }

        const activeSpec = resolveModelSpec(snap.moduleInfo.model);
        modelNameRef.current = snap.moduleInfo.model || activeSpec.id;
        setModuleInfo(snap.moduleInfo);
        setMcuInfo(snap.mcuInfo);
        setOtherInfo(snap.otherInfo);
        commitTelemetry(snap.telemetry, false);

        const firstSample = extractSample(snap.telemetry, modelNameRef.current);
        setHistory(
          mode === 'simulated'
            ? buildSimulatedBaseline(firstSample, activeSpec.maxTotalW)
            : [firstSample],
        );
        void runFirmwareCheck(activeSpec.id, snap.moduleInfo, snap.mcuInfo, snap.otherInfo, true);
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
    [commitTelemetry, disconnect, runFirmwareCheck, stopPolling],
  );

  const connectBle = useCallback(
    async (showAllDevices = false) => {
      await attachClient(new AohiClient(new WebBluetoothTransport({ showAllDevices })), 'ble');
    },
    [attachClient],
  );

  const startSimulator = useCallback(
    async (model: SupportedModelId) => {
      setSimModel(model);
      modelNameRef.current = model;
      await attachClient(new AohiClient(new SimulatedChargerTransport(model)), 'simulated');
    },
    [attachClient],
  );

  useEffect(() => {
    return () => {
      void disconnect();
    };
  }, [disconnect]);

  useEffect(() => {
    stopPolling();
    if (!connected || !autoPoll || flashing) return;
    pollTimerRef.current = setInterval(() => {
      void pollNow();
    }, 1000);
    return stopPolling;
  }, [connected, autoPoll, flashing, pollNow, stopPolling]);

  const runControl = useCallback(
    async (
      action: (client: AohiClient) => Promise<void>,
      applyAcked: (prev: DynamicTelemetry) => DynamicTelemetry,
      refreshAfter = true,
    ) => {
      const client = clientRef.current;
      if (!client || flashingRef.current) return;
      setErrorMsg(null);
      try {
        await action(client);
        const acked = applyAcked(telemetryRef.current);
        if (refreshAfter) {
          commitTelemetry(await client.getDynamicInfo(acked));
        } else {
          commitTelemetry(acked, false);
        }
      } catch (err) {
        setErrorMsg(formatBluetoothError(err));
      }
    },
    [commitTelemetry],
  );

  const setChargingMode = useCallback(
    (mode: ChargingModeValue) =>
      runControl(
        (client) => client.sendControl({ chargingMode: mode }),
        (prev) => ({ ...prev, chargingMode: mode }),
      ),
    [runControl],
  );

  const setKeepScreenOn = useCallback(
    (enabled: boolean) =>
      runControl(
        (client) => client.sendControl({ keepScreenOn: enabled }),
        (prev) => ({ ...prev, keepScreenOn: enabled }),
        false,
      ),
    [runControl],
  );

  const togglePort = useCallback(
    (port: PortKey, enabled: boolean) =>
      runControl(
        (client) => client.sendControl({ portSwitch: { [port]: enabled } }),
        (prev) => ({
          ...prev,
          ports: { ...prev.ports, [port]: { ...prev.ports[port], enabled } },
        }),
      ),
    [runControl],
  );

  const setTargetW = useCallback(
    (port: PortKey, watts: number) =>
      runControl(
        async (client) => {
          if (telemetryRef.current.chargingMode !== ChargingMode.CUSTOM) {
            await client.sendControl({ chargingMode: ChargingMode.CUSTOM });
          }
          await client.sendControl({ portTargetW: { [port]: watts } });
        },
        (prev) => ({
          ...prev,
          chargingMode: ChargingMode.CUSTOM,
          ports: { ...prev.ports, [port]: { ...prev.ports[port], targetW: watts } },
        }),
      ),
    [runControl],
  );

  const factoryReset = useCallback(
    () => runControl((client) => client.factoryReset(), (prev) => prev),
    [runControl],
  );

  const flashOta = useCallback(
    async (rawData: Uint8Array, target: UpgradeTargetId): Promise<boolean> => {
      const client = clientRef.current;
      if (!client || flashingRef.current) return false;
      const epoch = connectEpochRef.current;
      flashingRef.current = true;
      stopPolling();
      setErrorMsg(null);
      setFlashing(true);
      const controller = new AbortController();
      otaAbortRef.current = controller;

      try {
        await client.flashOta(rawData, target, setOtaProgress, controller.signal);
        const snap = await client.readDeviceSnapshot(telemetryRef.current);
        if (connectEpochRef.current !== epoch) return false;
        modelNameRef.current = snap.moduleInfo.model || modelNameRef.current;
        setModuleInfo(snap.moduleInfo);
        setMcuInfo(snap.mcuInfo);
        setOtherInfo(snap.otherInfo);
        commitTelemetry(snap.telemetry, false);
        return true;
      } catch (err) {
        const msg =
          formatBluetoothError(err) ??
          'Transfer interrupted. Check the charger connection and try again.';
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
        return false;
      } finally {
        otaAbortRef.current = null;
        flashingRef.current = false;
        setFlashing(false);
      }
    },
    [commitTelemetry, stopPolling],
  );

  const checkFirmwareUpdates = useCallback(
    () => runFirmwareCheck(spec.id, moduleInfo, mcuInfo, otherInfo, false),
    [mcuInfo, moduleInfo, otherInfo, runFirmwareCheck, spec.id],
  );

  return {
    connMode,
    connected,
    connecting,
    simModel,
    spec,
    autoPoll,
    errorMsg,
    moduleInfo,
    mcuInfo,
    otherInfo,
    installedVersions,
    telemetry,
    history,
    logs,
    otaProgress,
    flashing,
    firmwareCheck,
    checkingUpdates,
    updateCheckError,
    firmwareNoticeVisible:
      connected && firmwareCheck?.status === 'update-available' && !firmwareNoticeDismissed,
    connectBle,
    startSimulator,
    disconnect,
    pollNow,
    toggleAutoPoll: () => setAutoPoll((v) => !v),
    clearError: () => setErrorMsg(null),
    clearLogs: () => setLogs([]),
    dismissFirmwareNotice: () => setFirmwareNoticeDismissed(true),
    checkFirmwareUpdates,
    setChargingMode,
    setKeepScreenOn,
    togglePort,
    setTargetW,
    flashOta,
    cancelOta: () => otaAbortRef.current?.abort(),
    factoryReset,
  };
}
