"use client";

import { useRef } from "react";

/** Wie weit eine Pfeiltaste die Höhe ändert, in px. */
const KEY_STEP = 24;

/**
 * Ein waagrechter Trenner über einer Zeile, deren Höhe er verstellt: nach oben
 * gezogen wird die Zeile darunter höher, nach unten niedriger. Mit Pfeil hoch
 * und runter auch ohne Maus.
 */
export function RowSplitter({
  label,
  height,
  min,
  max,
  onChange,
}: {
  label: string;
  /** Die Höhe der Zeile darunter, in px. */
  height: number;
  min: number;
  max: number;
  onChange: (height: number) => void;
}) {
  const drag = useRef<{ startY: number; startHeight: number } | null>(null);
  const clamp = (value: number) => Math.min(max, Math.max(min, value));

  return (
    // biome-ignore lint/a11y/useSemanticElements: ein verschiebbarer Trenner ist kein <hr>
    <div
      className="row-splitter"
      role="separator"
      aria-label={label}
      aria-orientation="horizontal"
      aria-valuenow={height}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={(e) => {
        drag.current = { startY: e.clientY, startHeight: height };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const { startY, startHeight } = drag.current;
        onChange(clamp(startHeight + startY - e.clientY));
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowUp") onChange(clamp(height + KEY_STEP));
        else if (e.key === "ArrowDown") onChange(clamp(height - KEY_STEP));
        else return;
        e.preventDefault();
      }}
    />
  );
}
