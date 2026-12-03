import { getDb } from "@/server/db/pg";
import { roomOfCode } from "@/server/staging/room-devices";
import { RoomCodeInvalid, RoomSignIn } from "@/staging/RoomDevicePages";
import { redeemRoomCodeAction } from "./actions";

/**
 * Die Seite hinter dem QR-Code eines Raumgeräts: nennt den Raum und meldet
 * das Gerät erst auf Knopfdruck an.
 */
export default async function RaumAnmeldenPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const roomName = await roomOfCode(getDb(), code);
  if (!roomName) return <RoomCodeInvalid />;
  return (
    <RoomSignIn
      roomName={roomName}
      onSignIn={redeemRoomCodeAction.bind(null, code)}
    />
  );
}
