import { subscribeFrameOperation } from "@/server/events/frame-operation-events";

/**
 * Runs `act` and returns what it returned, with how many live events the
 * Führungsansichten of `frameOperationId` received meanwhile.
 */
export async function liveEventsFor<T>(
  frameOperationId: string,
  act: () => Promise<T>,
): Promise<{ result: T; events: number }> {
  let events = 0;
  const unsubscribe = subscribeFrameOperation(frameOperationId, () => {
    events += 1;
  });
  try {
    const result = await act();
    return { result, events };
  } finally {
    unsubscribe();
  }
}
