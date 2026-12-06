import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/server/db/db";

const state = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/server/db/pg", () => ({ getDb: () => state.db }));

import { freshDb } from "@/test/db";
import { expectPublicRoute } from "@/test/route-checks";
import * as route from "./route";
import { GET } from "./route";

beforeEach(async () => {
  state.db = await freshDb();
});

expectPublicRoute(route, { GET: { send: () => GET() } });

describe("GET /gesund", () => {
  it("answers ok when the database answers, and nothing more", async () => {
    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 503 when the database does not, without saying why", async () => {
    const db = state.db as Db;
    vi.spyOn(db, "query").mockRejectedValue(
      new Error("connect ECONNREFUSED 10.0.0.5:5432"),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.text()).toBe("nicht bereit");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("answers 503 when the database hangs", async () => {
    vi.useFakeTimers();
    try {
      const db = state.db as Db;
      vi.spyOn(db, "query").mockReturnValue(new Promise(() => {}));
      vi.spyOn(console, "error").mockImplementation(() => {});

      const answer = GET();
      await vi.advanceTimersByTimeAsync(5_000);

      expect((await answer).status).toBe(503);
    } finally {
      vi.useRealTimers();
    }
  });
});
