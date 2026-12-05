import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { PatientKeyStore } from "./key-store";

const IV_BYTES = 12;
const TAG_BYTES = 16;
const FORMAT = "pp1";

/** Der Kontext (AAD): Rahmeneinsatz und Feld, etwa Spalte und Protokoll-ID. */
const aad = (frameOperationId: string, context: string) =>
  Buffer.from(`${frameOperationId}|${context}`, "utf8");

/**
 * Verschlüsselt Inhalte eines Patientenprotokolls mit dem aktuellen Schlüssel
 * seines Rahmeneinsatzes (AES-256-GCM, Spezifikation 20, Voraussetzung 2).
 * Das Ergebnis `pp1:<Version>:<IV>:<Tag>:<Daten>` nennt die Schlüsselversion.
 * Rahmeneinsatz und `context` gehen als authentisierte Angabe ein: Wer in die
 * Datenbank schreiben kann, kann einen Wert nicht in ein anderes Feld, ein
 * anderes Protokoll oder einen anderen Rahmeneinsatz kopieren.
 */
export async function sealPatientData(
  store: PatientKeyStore,
  frameOperationId: string,
  plain: string,
  context: string,
): Promise<string> {
  const { version, key } = await store.current(frameOperationId);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv, {
    authTagLength: TAG_BYTES,
  });
  cipher.setAAD(aad(frameOperationId, context));
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [FORMAT, String(version), iv, cipher.getAuthTag(), data]
    .map((part) => (typeof part === "string" ? part : part.toString("base64")))
    .join(":");
}

/**
 * Entschlüsselt, was {@link sealPatientData} für denselben Rahmeneinsatz und
 * `context` verschlüsselt hat, mit der Version, die der Wert nennt. Wirft bei
 * Manipulation, anderem Kontext oder vernichtetem Schlüssel.
 */
export async function openPatientData(
  store: PatientKeyStore,
  frameOperationId: string,
  sealed: string,
  context: string,
): Promise<string> {
  const [format, version, iv, tag, data, ...rest] = sealed.split(":");
  if (
    format !== FORMAT ||
    !/^[1-9][0-9]*$/.test(version ?? "") ||
    !iv ||
    !tag ||
    data === undefined ||
    rest.length > 0
  ) {
    throw new Error("Unbekanntes Format verschlüsselter Patientendaten.");
  }
  const key = await store.get(frameOperationId, Number(version));
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(iv, "base64"),
    { authTagLength: TAG_BYTES },
  );
  decipher.setAAD(aad(frameOperationId, context));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64")),
    decipher.final(),
  ]).toString("utf8");
}
