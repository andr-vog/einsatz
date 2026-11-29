import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { publishFrameOperationChanged } from "@/server/events/frame-operation-events";
import { liveEventsFor } from "./live-events";

describe("liveEventsFor", () => {
  it("returns what the act returned and the live events of the Rahmeneinsatz meanwhile", async () => {
    const frameOperationId = randomUUID();

    expect(
      await liveEventsFor(frameOperationId, async () => {
        publishFrameOperationChanged(frameOperationId);
        publishFrameOperationChanged(randomUUID());
        return "done";
      }),
    ).toEqual({ result: "done", events: 1 });
  });
});
