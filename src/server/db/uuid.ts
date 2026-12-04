const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Ob `value` eine UUID in der Schreibweise mit Bindestrichen ist, gleich in
 * welcher Groß- und Kleinschreibung. Was das nicht ist, lässt Postgres beim
 * Vergleich mit einer `uuid`-Spalte werfen oder kommt in der App nicht vor.
 * Was kein String ist, ist keine UUID: `RegExp.test` machte etwa aus einer
 * Liste mit einer UUID still deren Text.
 */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}
