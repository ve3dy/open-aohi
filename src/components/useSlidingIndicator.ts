import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

export interface SlidingIndicatorState {
  x: number;
  width: number;
  ready: boolean;
  animate: boolean;
}

/**
 * Tracks the active item inside a horizontal segmented bar or nav rail so a single
 * background pill can glide between options without reflowing siblings.
 */
export function useSlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  activeKey: string | number,
  activeSelector: string,
): SlidingIndicatorState {
  const [state, setState] = useState<SlidingIndicatorState>({
    x: 0,
    width: 0,
    ready: false,
    animate: false,
  });
  const prevKeyRef = useRef(activeKey);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) {
      prevKeyRef.current = activeKey;
      setState((prev) => (prev.ready ? { x: 0, width: 0, ready: false, animate: false } : prev));
      return;
    }

    const measure = (shouldAnimate: boolean) => {
      const activeEl = container.querySelector<HTMLElement>(activeSelector);
      if (!activeEl) return;
      const x = activeEl.offsetLeft;
      const width = activeEl.offsetWidth;
      if (width <= 0) return;
      setState((prev) => {
        if (prev.ready && prev.x === x && prev.width === width) {
          return prev;
        }
        return { x, width, ready: true, animate: shouldAnimate && prev.ready };
      });
    };

    const keyChanged = prevKeyRef.current !== activeKey;
    prevKeyRef.current = activeKey;
    measure(keyChanged);

    const ro = new ResizeObserver(() => measure(false));
    ro.observe(container);
    Array.from(container.children).forEach((child) => {
      if (child instanceof HTMLElement && !child.hasAttribute('aria-hidden')) {
        ro.observe(child);
      }
    });

    let alive = true;
    if (document.fonts && document.fonts.status !== 'loaded') {
      document.fonts.ready.then(() => {
        if (alive) measure(false);
      });
    }

    return () => {
      alive = false;
      ro.disconnect();
    };
  }, [containerRef, activeKey, activeSelector]);

  return state;
}
