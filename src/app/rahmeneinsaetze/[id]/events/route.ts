import { NextResponse } from "next/server";
import {
  currentSessionToken,
  requireFrameOperationRight,
} from "@/server/auth/current-user";
import { mayWorkInFrameOperation } from "@/server/auth/permissions";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { getDb } from "@/server/db/pg";
import { subscribeFrameOperation } from "@/server/events/frame-operation-events";
import { openLiveConnection } from "@/server/events/live-connections";
import { frameOperationEventStream } from "@/server/events/sse";
import { getFrameOperation } from "@/server/frame-operations/frame-operations";

const LIVE_CONNECTIONS_PER_USER = 10;

/** SSE-Strom: signalisiert dem angemeldeten Client Änderungen an diesem Rahmeneinsatz. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const user = await requireFrameOperationRight("einsätze-mitarbeiten", id);
  const token = await currentSessionToken();
  if (!(await getFrameOperation(getDb(), id))) {
    return new NextResponse("Rahmeneinsatz nicht gefunden", { status: 404 });
  }
  const release = openLiveConnection(
    `user:${user.id}`,
    LIVE_CONNECTIONS_PER_USER,
  );
  if (!release) {
    return new NextResponse("Zu viele Live-Verbindungen", { status: 429 });
  }
  return frameOperationEventStream({
    subscribe: (notify) => subscribeFrameOperation(id, notify),
    // Direkt über die Session, nicht getCurrentUser: der Strom zählt nicht als
    // Nutzung und hält die Sitzung nicht am Leben.
    stillAllowed: async () => {
      const db = getDb();
      const current = token ? await findUserBySessionToken(db, token) : null;
      return (
        current?.id === user.id &&
        (await mayWorkInFrameOperation(db, current, id)) &&
        (await getFrameOperation(db, id)) !== null
      );
    },
    onClose: release,
  });
}
