import { promisify } from "node:util";

/**
 * Merkt sich, was über `setTimeout` und `requestAnimationFrame` geplant
 * wird. Die zurückgegebene Funktion sagt alles ab, was davon noch aussteht,
 * und stellt die ursprünglichen Funktionen wieder her.
 *
 * Wozu: Mantine plant für jeden Übergang zwei Animation-Frames und einen
 * Timer, auch unter env="test", etwa für den Ladekringel eines Buttons.
 * Wechselt der Zustand währenddessen noch einmal, bleibt mitunter ein Timer
 * übrig, den auch das Aushängen der Komponente nicht mehr absagt. Er feuert
 * nach dem letzten Test der Datei in die schon abgebaute Umgebung („window is
 * not defined“), und der Lauf schlägt fehl, obwohl jeder Test bestanden hat.
 * `setup.ts` sagt deshalb am Ende jeder Testdatei ab, was noch geplant ist.
 */
export function trackPendingTimers(): () => void {
  const real = {
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
  };
  const timeouts = new Set<NodeJS.Timeout>();
  const frames = new Set<number>();

  const tracked = {
    setTimeout(
      callback: (...args: unknown[]) => void,
      delay?: number,
      ...args: unknown[]
    ) {
      const timeout = real.setTimeout(() => {
        timeouts.delete(timeout);
        callback(...args);
      }, delay);
      timeouts.add(timeout);
      return timeout;
    },
    clearTimeout(timeout?: NodeJS.Timeout | string | number) {
      timeouts.delete(timeout as NodeJS.Timeout);
      real.clearTimeout(timeout);
    },
    requestAnimationFrame(callback: FrameRequestCallback) {
      const frame = real.requestAnimationFrame((time) => {
        frames.delete(frame);
        callback(time);
      });
      frames.add(frame);
      return frame;
    },
    cancelAnimationFrame(frame: number) {
      frames.delete(frame);
      real.cancelAnimationFrame(frame);
    },
  };
  // util.promisify(setTimeout) fragt danach.
  Object.defineProperty(tracked.setTimeout, promisify.custom, {
    value: Reflect.get(real.setTimeout, promisify.custom),
  });
  Object.assign(globalThis, tracked);

  return () => {
    for (const frame of frames) real.cancelAnimationFrame(frame);
    for (const timeout of timeouts) real.clearTimeout(timeout);
    frames.clear();
    timeouts.clear();
    for (const name of Object.keys(tracked) as (keyof typeof tracked)[]) {
      // Was ein Test inzwischen selbst ersetzt hat (vi.stubGlobal,
      // vi.useFakeTimers), bleibt, wie es ist.
      if (globalThis[name] === tracked[name]) {
        Object.assign(globalThis, { [name]: real[name] });
      }
    }
  };
}
