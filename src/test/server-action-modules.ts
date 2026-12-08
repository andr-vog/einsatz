/** Ob `source` ein `"use server"`-Modul ist: die Direktive ist seine erste Anweisung. */
export function isServerActionModule(source: string): boolean {
  return USE_SERVER_FIRST.test(source);
}

/** Die Direktive, davor nur Leerraum und Kommentare. */
const USE_SERVER_FIRST =
  /^(?:\s|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*["']use server["']/;

/**
 * The exports of a `"use server"` module that `next build` refuses: anything
 * but an async function, a type or an interface. `vitest` and `tsc` accept
 * them, so only this check catches them before the build. Each as
 * `line: text`.
 */
export function nonAsyncExports(source: string): string[] {
  return source
    .split("\n")
    .map((text, index) => ({ text, line: index + 1 }))
    .filter(({ text }) => /^export\b/.test(text) && !ALLOWED_EXPORT.test(text))
    .map(({ text, line }) => `${line}: ${text}`);
}

const ALLOWED_EXPORT =
  /^export\s+(?:default\s+)?async\s+function\b|^export\s+(?:type|interface)\b/;
