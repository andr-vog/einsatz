import { describe, expect, it } from "vitest";
import { noStore } from "./no-store";

describe("noStore", () => {
  it("forbids every cache to keep the response, status and body unchanged", async () => {
    const response = noStore(
      new Response("Kachel", {
        status: 203,
        headers: {
          "Cache-Control": "private, max-age=86400",
          "Content-Type": "image/png",
        },
      }),
    );
    expect(response.status).toBe(203);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(await response.text()).toBe("Kachel");
  });

  it("keeps no-transform, which a live connection needs behind a proxy", () => {
    const response = noStore(
      new Response(null, {
        headers: { "Cache-Control": "no-cache, no-transform" },
      }),
    );
    expect(response.headers.get("cache-control")).toBe(
      "no-store, no-transform",
    );
  });

  it("works on a response with immutable headers", () => {
    const fetched = Response.redirect("http://localhost/m", 307);
    expect(noStore(fetched).headers.get("cache-control")).toBe("no-store");
  });
});
