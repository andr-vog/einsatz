import type { Queryable } from "@/server/db/db";
import { requireFrameOperation } from "@/server/frame-operations/frame-operations";
import { trimmedName } from "@/server/validation";
import {
  assertKmlDocument,
  enforceKmlSizeLimit,
  fetchKmlFromUrl,
  resolveKmlNetworkLinks,
} from "./kml-fetch";
import { kmlFetchQuota } from "./kml-fetch-quota";
import { embedKmlIcons } from "./kml-icons";
import { createKmlOverlay } from "./kml-overlays";

/** Bindet eine hochgeladene KML-Datei als KML-Ebene des Rahmeneinsatzes ein; `name`
 *  ist ihr Dateiname. Was ihre Links abrufen, geht vom Kontingent von `userId` ab. */
export async function addKmlFile(
  db: Queryable,
  input: {
    frameOperationId: string;
    name: unknown;
    content: string;
    userId: string;
  },
): Promise<void> {
  const name = trimmedName(input.name, "Der Dateiname");
  enforceKmlSizeLimit(input.content);
  assertKmlDocument(input.content, "Die Datei ist keine KML- oder KMZ-Datei.");
  await requireFrameOperation(db, input.frameOperationId);
  // KMZ-Dateien aus Google „Meine Karten“ enthalten oft nur einen
  // NetworkLink; dessen Ziel serverseitig auflösen, damit Geometrie erscheint.
  await createKmlOverlay(db, {
    frameOperationId: input.frameOperationId,
    sourceType: "file",
    sourceUrl: null,
    name,
    content: await resolveKmlFile(input.content, input.userId),
  });
}

/** Lädt eine KML-URL zum Einbinden oder „Neu laden“, mit eigenem Budget aus
 *  dem Kontingent von `userId`, und bettet ihre Symbole ein. */
export async function loadKmlFromUrl(
  url: string,
  userId: string,
): Promise<string> {
  return kmlFetchQuota.run(userId, async (budget) =>
    embedKmlIcons(await fetchKmlFromUrl(url, budget), budget),
  );
}

/** Löst die NetworkLinks einer hochgeladenen KML-Datei auf, lehnt das Ergebnis
 *  über 20 MB ab und bettet dann die Symbole ein, mit eigenem Budget aus dem
 *  Kontingent von `userId`. */
export async function resolveKmlFile(
  content: string,
  userId: string,
): Promise<string> {
  return kmlFetchQuota.run(userId, async (budget) => {
    const resolved = await resolveKmlNetworkLinks(content, budget);
    enforceKmlSizeLimit(resolved);
    return embedKmlIcons(resolved, budget);
  });
}
