import { readFileSync } from "node:fs";
import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";
import nextConfig from "./next.config";

describe("security headers from next.config.ts", () => {
  it.each([
    ["a page", "/rahmeneinsaetze"],
    ["a route handler", "/device/x/position"],
    ["a static asset", "/_next/static/x.js"],
  ])("are on every response, here %s", async (_kind, path) => {
    const response = await unstable_getResponseFromNextConfig({
      url: `http://localhost${path}`,
      nextConfig,
    });
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "strict-transport-security": "max-age=31536000; includeSubDomains",
      "permissions-policy": "geolocation=(self)",
      "x-frame-options": "DENY",
      "x-robots-tag": "noindex, nofollow",
      "cross-origin-opener-policy": "same-origin",
      "cross-origin-resource-policy": "same-origin",
    });
  });

  it("asks crawlers to stay out, since tokens stand in some paths", () => {
    expect(readFileSync("public/robots.txt", "utf8")).toBe(
      "User-agent: *\nDisallow: /\n",
    );
  });

  it("does not announce the framework with X-Powered-By", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});

describe("caching of the mobile view from next.config.ts", () => {
  it.each([["/m"], ["/m/abc"], ["/m/abc/kacheln/1/0/0.png"]])(
    "forbids every cache to keep %s",
    async (path) => {
      const response = await unstable_getResponseFromNextConfig({
        url: `http://localhost${path}`,
        nextConfig,
      });
      expect(response.headers.get("cache-control")).toBe("no-store");
    },
  );

  it("leaves other paths to Next", async () => {
    const response = await unstable_getResponseFromNextConfig({
      url: "http://localhost/mitarbeit",
      nextConfig,
    });
    expect(response.headers.get("cache-control")).toBeNull();
  });
});

describe("the service worker of the offline mode from next.config.ts", () => {
  it("makes the browser ask for a new version of /sw.js every time", async () => {
    const response = await unstable_getResponseFromNextConfig({
      url: "http://localhost/sw.js",
      nextConfig,
    });
    expect(response.headers.get("cache-control")).toBe("no-cache");
  });
});

describe("request body limits from next.config.ts", () => {
  it("leaves server actions at Next's 1 MB and lets the proxy buffer at most 1 MB", () => {
    expect(
      nextConfig.experimental?.serverActions?.bodySizeLimit,
    ).toBeUndefined();
    expect(nextConfig.experimental?.proxyClientMaxBodySize).toBe("1mb");
  });
});

describe("redirects from next.config.ts", () => {
  it.each([
    ["/operations", "/rahmeneinsaetze"],
    ["/operations/abc", "/rahmeneinsaetze/abc"],
    ["/operations/abc/events", "/rahmeneinsaetze/abc/events"],
    [
      "/operations/abc/overlays/def?v=1",
      "/rahmeneinsaetze/abc/overlays/def?v=1",
    ],
  ])("send %s permanently to %s, keeping the method", async (from, to) => {
    const response = await unstable_getResponseFromNextConfig({
      url: `http://localhost${from}`,
      nextConfig,
    });
    expect(response.status).toBe(308);
    expect(
      new URL(response.headers.get("location") ?? "", "http://localhost"),
    ).toMatchObject(new URL(to, "http://localhost"));
  });

  it("leaves the read-only view links alone", async () => {
    const response = await unstable_getResponseFromNextConfig({
      url: "http://localhost/view/token",
      nextConfig,
    });
    expect(response.headers.get("location")).toBeNull();
  });
});
