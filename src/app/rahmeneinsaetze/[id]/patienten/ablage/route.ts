import { zipSync } from "fflate";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { isUuid } from "@/server/db/uuid";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import {
  browserLabel,
  patientContext,
  sessionMaySeePatients,
} from "@/server/patient-records/patient-session";
import { readAllRecordArchives } from "@/server/patient-records/record-archives";

/**
 * Alle PDF/A der Patientenprotokolle eines abgeschlossenen Rahmeneinsatzes
 * als ZIP, mit einer Liste der SHA-256-Prüfsummen, zur Ablage durch Admin
 * oder Führung (Entscheidung 19). Nur mit zweitem Faktor; jedes Protokoll
 * steht im Lesezugriffs-Protokoll.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const user = await requireFrameOperationRight("einsätze-mitarbeiten", id);
  if (!(await sessionMaySeePatients())) {
    return new Response(null, { status: 403 });
  }
  if (!isUuid(id) || !patientRecordsEnabled()) {
    return new Response(null, { status: 404 });
  }
  const archives = await readAllRecordArchives(patientContext(), {
    kind: "user",
    user,
    frameOperationId: id,
    browser: await browserLabel(),
  });
  if (!archives || archives.length === 0) {
    return new Response(null, { status: 404 });
  }
  const files: Record<string, Uint8Array> = {};
  for (const archive of archives) {
    files[archive.fileName] = new Uint8Array(archive.pdf);
  }
  files["SHA256SUMS.txt"] = new TextEncoder().encode(
    archives.map((a) => `${a.sha256}  ${a.fileName}\n`).join(""),
  );
  // PDF/A sind schon komprimiert; ohne erneutes Packen.
  const zip = zipSync(files, { level: 0 });
  const name = archives[0].fileName.replace(/ - P \d+\.pdf$/, "");
  const display = archives[0].frameOperationName;
  return new Response(zip, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${name} - Patientenprotokolle.zip"; filename*=UTF-8''${encodeURIComponent(`${display} – Patientenprotokolle.zip`)}`,
      "Content-Length": String(zip.length),
      "Cache-Control": "private, no-store",
    },
  });
}
