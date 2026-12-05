import { NextResponse } from "next/server";
import { currentSessionToken } from "@/server/auth/current-user";
import { hashSessionToken } from "@/server/auth/sessions";
import { getDb } from "@/server/db/pg";
import { subscribeFrameOperation } from "@/server/events/frame-operation-events";
import { openLiveConnection } from "@/server/events/live-connections";
import { frameOperationEventStream } from "@/server/events/sse";
import { noStore } from "@/server/http/no-store";
import { frameOperationForMobileSession } from "@/server/mobile/mobile-view";

const LIVE_CONNECTIONS_PER_SESSION = 10;

/**
 * SSE-Strom der Mobilansicht. Er endet, sobald die Sitzung abläuft oder der
 * Rahmeneinsatz aus der Mobilansicht fällt, und hält die Sitzung nicht am Leben.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const token = await currentSessionToken();
  const allowed = async () =>
    (await frameOperationForMobileSession(getDb(), token, id)) !== null;
  if (!token || !(await allowed())) {
    return noStore(new NextResponse("Kein Zugang", { status: 403 }));
  }
  const release = openLiveConnection(
    `mobile:${hashSessionToken(token)}`,
    LIVE_CONNECTIONS_PER_SESSION,
  );
  if (!release) {
    return noStore(
      new NextResponse("Zu viele Live-Verbindungen", { status: 429 }),
    );
  }
  return noStore(
    frameOperationEventStream({
      subscribe: (notify) => subscribeFrameOperation(id, notify),
      stillAllowed: allowed,
      onClose: release,
    }),
  );
}
