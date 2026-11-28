import { NextResponse } from "next/server";
import {
  currentSessionToken,
  requireOperationRight,
} from "@/server/auth/current-user";
import { mayWorkInOperation } from "@/server/auth/permissions";
import { findUserBySessionToken } from "@/server/auth/sessions";
import { getDb } from "@/server/db/pg";
import { openLiveConnection } from "@/server/events/live-connections";
import { subscribeOperation } from "@/server/events/operation-events";
import { operationEventStream } from "@/server/events/sse";
import { getOperation } from "@/server/operations/operations";

const LIVE_CONNECTIONS_PER_USER = 10;

/** SSE-Strom: signalisiert dem angemeldeten Client Änderungen an diesem Einsatz. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const user = await requireOperationRight("einsätze-mitarbeiten", id);
  const token = await currentSessionToken();
  if (!(await getOperation(getDb(), id))) {
    return new NextResponse("Einsatz nicht gefunden", { status: 404 });
  }
  const release = openLiveConnection(
    `user:${user.id}`,
    LIVE_CONNECTIONS_PER_USER,
  );
  if (!release) {
    return new NextResponse("Zu viele Live-Verbindungen", { status: 429 });
  }
  return operationEventStream({
    subscribe: (notify) => subscribeOperation(id, notify),
    // Direkt über die Session, nicht getCurrentUser: der Strom zählt nicht als
    // Nutzung und hält die Sitzung nicht am Leben.
    stillAllowed: async () => {
      const db = getDb();
      const current = token ? await findUserBySessionToken(db, token) : null;
      return (
        current?.id === user.id &&
        (await mayWorkInOperation(db, current, id)) &&
        (await getOperation(db, id)) !== null
      );
    },
    onClose: release,
  });
}
