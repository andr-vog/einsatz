/*
 * Die Arten ortsfester Geräte (Funktionskonten, Spezifikation 24): Was ein
 * Gerät tut, legt seine Art fest.
 */

/** Was ein ortsfestes Gerät tut. */
export type DeviceKind = "anzeige" | "uhs" | "bereitstellungsraum";

/** Die Arten, die sich heute anlegen lassen. */
export const DEVICE_KINDS = [
  "anzeige",
  "uhs",
  "bereitstellungsraum",
] as const satisfies DeviceKind[];

const DEVICE_KIND_LABELS: Record<DeviceKind, string> = {
  anzeige: "Anzeige",
  uhs: "UHS-Tablet",
  bereitstellungsraum: "BR-Tablet",
};

export const deviceKindLabel = (kind: DeviceKind): string =>
  DEVICE_KIND_LABELS[kind];

export const isDeviceKind = (value: unknown): value is DeviceKind =>
  typeof value === "string" &&
  (DEVICE_KINDS as readonly string[]).includes(value);

/**
 * Die Art Stelle, an der ein Gerät dieser Art arbeitet: ein UHS-Tablet in
 * einer UHS, ein BR-Tablet in einem Bereitstellungsraum; eine Anzeige an
 * keiner.
 */
export const stationKindOf = (
  kind: DeviceKind,
): "uhs" | "bereitstellungsraum" | null => (kind === "anzeige" ? null : kind);
