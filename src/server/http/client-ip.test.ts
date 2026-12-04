import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clientIp,
  clientIpFromForwardedFor,
  trustedProxyHops,
} from "./client-ip";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("clientIpFromForwardedFor", () => {
  it("returns the single forwarded IP", () => {
    expect(clientIpFromForwardedFor("203.0.113.7")).toBe("203.0.113.7");
  });

  it("takes the rightmost (proxy-appended) entry, not the client-controllable first", () => {
    expect(clientIpFromForwardedFor("1.2.3.4, 203.0.113.7")).toBe(
      "203.0.113.7",
    );
  });

  it("counts the trusted proxies from the right", () => {
    // Gateway hängt den Client an, Caddy dahinter das Gateway.
    const header = "6.6.6.6, 203.0.113.7, 10.0.0.2";
    expect(clientIpFromForwardedFor(header, 2)).toBe("203.0.113.7");
    expect(clientIpFromForwardedFor(header, 3)).toBe("6.6.6.6");
  });

  it('falls back to "local" when the header is missing, empty or shorter than the proxy chain', () => {
    expect(clientIpFromForwardedFor(null)).toBe("local");
    expect(clientIpFromForwardedFor("")).toBe("local");
    expect(clientIpFromForwardedFor("  ")).toBe("local");
    expect(clientIpFromForwardedFor("203.0.113.7", 2)).toBe("local");
  });
});

describe("trustedProxyHops", () => {
  it("is one proxy by default", () => {
    expect(trustedProxyHops({})).toBe(1);
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: "" })).toBe(1);
  });

  it("takes a small whole number", () => {
    expect(trustedProxyHops({ TRUSTED_PROXY_HOPS: "2" })).toBe(2);
  });

  it.each(["0", "-1", "1.5", "zwei", "11"])("refuses %s", (value) => {
    expect(() => trustedProxyHops({ TRUSTED_PROXY_HOPS: value })).toThrow(
      /TRUSTED_PROXY_HOPS/,
    );
  });
});

describe("clientIp", () => {
  it("reads the header with the configured number of proxies", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "2");
    const headers = new Headers({
      "x-forwarded-for": "203.0.113.7, 10.0.0.2",
    });
    expect(clientIp(headers)).toBe("203.0.113.7");
  });

  it("warns in production when no proxy set the header", () => {
    vi.stubEnv("NODE_ENV", "production");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(clientIp(new Headers())).toBe("local");
    expect(String(warn.mock.calls[0])).toMatch(/X-Forwarded-For/);
  });

  it("does not warn outside production", () => {
    vi.stubEnv("NODE_ENV", "development");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(clientIp(new Headers())).toBe("local");
    expect(warn).not.toHaveBeenCalled();
  });

  describe("with PROXY_SECRET", () => {
    const forwarded = { "x-forwarded-for": "203.0.113.7" };

    it("trusts the header only from the proxy that knows the secret", () => {
      vi.stubEnv("PROXY_SECRET", "s3cret-long-enough");
      expect(
        clientIp(
          new Headers({
            ...forwarded,
            "x-einsatz-proxy": "s3cret-long-enough",
          }),
        ),
      ).toBe("203.0.113.7");
    });

    it.each([
      ["no secret", {}],
      ["a wrong secret", { "x-einsatz-proxy": "guessed" }],
    ])("puts a request with %s into one shared bucket", (_, extra) => {
      vi.stubEnv("PROXY_SECRET", "s3cret-long-enough");
      expect(clientIp(new Headers({ ...forwarded, ...extra }))).toBe(
        "ohne-proxy",
      );
    });
  });
});
