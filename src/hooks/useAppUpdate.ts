import { useCallback, useEffect, useRef, useState } from 'react';

const UPDATE_CHECK_INTERVAL_MS = 30 * 60_000;

export interface AppUpdateState {
  visible: boolean;
  apply: () => void;
  dismiss: () => void;
}

export function useAppUpdate(canReload: () => boolean): AppUpdateState {
  const [ready, setReady] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const canReloadRef = useRef(canReload);
  canReloadRef.current = canReload;
  const applyRef = useRef<(() => void) | null>(null);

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
      applyRef.current = () => {
        if (!canReloadRef.current()) return;
        userRequestedReload = true;
        if (worker.state === 'activated' || worker.state === 'redundant') {
          reloadOnce();
          return;
        }
        worker.postMessage({ type: 'SKIP_WAITING' });
      };
      setDismissed(false);
      setReady(true);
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
      if (userRequestedReload) reloadOnce();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible' || !registration) return;
      const now = Date.now();
      if (now - lastCheckedAt < UPDATE_CHECK_INTERVAL_MS) return;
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

  const apply = useCallback(() => {
    applyRef.current?.();
  }, []);

  const dismiss = useCallback(() => {
    setDismissed(true);
  }, []);

  return {
    visible: ready && !dismissed,
    apply,
    dismiss,
  };
}
