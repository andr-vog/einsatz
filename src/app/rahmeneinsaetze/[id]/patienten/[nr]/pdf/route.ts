import { recordLabel } from "@/patient-records/closures";
import { requireFrameOperationRight } from "@/server/auth/current-user";
import { isUuid } from "@/server/db/uuid";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import {
  browserLabel,
  patientContext,
  sessionMaySeePatients,
} from "@/server/patient-records/patient-session";
import { readRecordArchive } from "@/server/patient-records/record-archives";

/**
 * Das PDF/A eines Patientenprotokolls zur Ablage (Spezifikation 20,
 * Entscheidung 19): für Admin und Führung nach dem Ende des Rahmeneinsatzes,
 * nur mit zweitem Faktor; jeder Abruf steht im Lesezugriffs-Protokoll.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; nr: string }> },
) {
  const { id, nr } = await params;
  const user = await requireFrameOperationRight("einsätze-mitarbeiten", id);
  if (!(await sessionMaySeePatients())) {
    return new Response(null, { status: 403 });
  }
  if (!isUuid(id) || !/^\d{1,9}$/.test(nr) || !patientRecordsEnabled()) {
    return new Response(null, { status: 404 });
  }
  const archive = await readRecordArchive(
    patientContext(),
    { kind: "user", user, frameOperationId: id, browser: await browserLabel() },
    Number(nr),
  );
  if (!archive) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(archive.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${archive.fileName}"; filename*=UTF-8''${encodeURIComponent(`${archive.frameOperationName} – ${recordLabel(archive.number)}.pdf`)}`,
      "Content-Length": String(archive.pdf.length),
      "Cache-Control": "private, no-store",
      "X-Content-SHA256": archive.sha256,
    },
  });
}
