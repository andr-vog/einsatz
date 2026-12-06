import {
  PatientCodeInvalid,
  PatientSignIn,
} from "@/patient-records/DevicePages";
import { getDb } from "@/server/db/pg";
import { patientCodeInfo } from "@/server/patient-records/patient-devices";
import { redeemPatientCodeAction } from "./actions";

/**
 * Die Seite hinter dem QR-Code eines UHS- oder Helfergeräts: nennt UHS und
 * Rahmeneinsatz und meldet das Gerät erst auf Knopfdruck an.
 */
export default async function PatientenAnmeldenPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const info = await patientCodeInfo(getDb(), code);
  if (!info) return <PatientCodeInvalid />;
  return (
    <PatientSignIn
      kind={info.kind}
      stationName={info.stationName}
      vehicleCallSign={info.vehicleCallSign}
      frameOperationName={info.frameOperationName}
      onSignIn={redeemPatientCodeAction.bind(null, code)}
    />
  );
}
