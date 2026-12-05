import { requireRight } from "@/server/auth/current-user";
import { isUuid } from "@/server/db/uuid";
import { disclosurePdf } from "@/server/patient-records/disclosure";
import { patientRecordsEnabled } from "@/server/patient-records/patient-db";
import {
  browserLabel,
  patientContext,
  sessionMaySeePatients,
} from "@/server/patient-records/patient-session";

/**
 * Die Auskunft über ein Patientenprotokoll als PDF: Inhalt und alle
 * Lesezugriffe. Nur Admin und Führung mit zweitem Faktor; der Abruf ist
 * selbst ein Lesezugriff.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; nr: string }> },
) {
  const { id, nr } = await params;
  const user = await requireRight("einsätze-führen");
  if (!(await sessionMaySeePatients())) {
    return new Response(null, { status: 403 });
  }
  if (!isUuid(id) || !/^\d{1,9}$/.test(nr) || !patientRecordsEnabled()) {
    return new Response(null, { status: 404 });
  }
  const result = await disclosurePdf(
    patientContext(),
    { user, browser: await browserLabel() },
    id,
    Number(nr),
  );
  if (!result) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(result.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${result.fileName}"; filename*=UTF-8''${encodeURIComponent(`Auskunft ${result.frameOperationName} – P ${nr}.pdf`)}`,
      "Content-Length": String(result.pdf.length),
      "Cache-Control": "private, no-store",
    },
  });
}
