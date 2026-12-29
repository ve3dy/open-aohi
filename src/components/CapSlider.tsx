import { useState } from 'react';

interface CapSliderProps {
  label: string;
  maxW: number;
  valueW: number;
  disabled: boolean;
  onCommit: (watts: number) => Promise<void>;
}

const COMMIT_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

export function CapSlider({ label, maxW, valueW, disabled, onCommit }: CapSliderProps) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? valueW;

  // Hold the committed value until the charger's refreshed reading replaces it, so quick repeated
  // key presses step from the new cap instead of the stale one.
  const commit = (watts: number) => {
    setDraft(watts);
    void onCommit(watts).finally(() => setDraft((d) => (d === watts ? null : d)));
  };

  return (
    <div className="cap-row">
      <span className="cap-label">Cap</span>
      <input
        type="range"
        className="cap-slider"
        aria-label={`${label} power cap in watts`}
        min={5}
        max={maxW}
        step={5}
        value={Math.min(maxW, Math.max(5, Math.round(shown / 5) * 5))}
        disabled={disabled}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={() => draft !== null && commit(draft)}
        onKeyUp={(e) => COMMIT_KEYS.has(e.key) && commit(Number(e.currentTarget.value))}
      />
      <span className="cap-value">{shown.toFixed(0)} W</span>
    </div>
  );
}
