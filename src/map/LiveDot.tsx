import "./live-dot.css";
import { type LiveState, liveStateText } from "./live-state";

/** Der Live-Punkt am Funkrufnamen in einer Liste; wie auf der Karte. */
export function LiveDot({ state }: { state: LiveState }) {
  return (
    <span
      className={`live-dot live-dot--${state}`}
      role="img"
      aria-label={liveStateText(state)}
    />
  );
}
