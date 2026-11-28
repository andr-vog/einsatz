import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  authEncryptionKey,
  derivedKey,
  openSecret,
  sealSecret,
} from "./secret-box";

const KEY = randomBytes(32).toString("base64");
const CTX = "users.totp_secret:00000000-0000-0000-0000-000000000001";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("sealSecret and openSecret", () => {
  it("encrypt and decrypt with AUTH_ENCRYPTION_KEY, differently each time", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", KEY);
    const a = sealSecret("JBSWY3DPEHPK3PXP", CTX);
    const b = sealSecret("JBSWY3DPEHPK3PXP", CTX);
    expect(a).toMatch(/^v2:/);
    expect(a).not.toContain("JBSWY3DPEHPK3PXP");
    expect(a).not.toBe(b);
    expect(openSecret(a, CTX)).toBe("JBSWY3DPEHPK3PXP");
  });

  it("refuses a sealed secret that was changed or sealed with another key", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", KEY);
    const sealed = sealSecret("JBSWY3DPEHPK3PXP", CTX);
    const [v, iv, tag, data] = sealed.split(":");
    const flipped = Buffer.from(data, "base64");
    flipped[0] ^= 1;
    expect(() =>
      openSecret([v, iv, tag, flipped.toString("base64")].join(":"), CTX),
    ).toThrow();

    vi.stubEnv("AUTH_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    expect(() => openSecret(sealed, CTX)).toThrow();
    expect(() => openSecret("v9:a:b:c", CTX)).toThrow(/Unbekanntes Format/);
  });
});

describe("sealSecret and openSecret, hardened", () => {
  it("bind a secret to its context, so it cannot be copied to another row or column", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", KEY);
    const sealed = sealSecret("JBSWY3DPEHPK3PXP", CTX);
    expect(() =>
      openSecret(
        sealed,
        "users.totp_secret:00000000-0000-0000-0000-000000000002",
      ),
    ).toThrow();
    expect(() =>
      openSecret(
        sealed,
        "sessions.totp_pending_secret:00000000-0000-0000-0000-000000000001",
      ),
    ).toThrow();
  });

  it("refuse a shortened authentication tag", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", KEY);
    const [v, iv, tag, data] = sealSecret("JBSWY3DPEHPK3PXP", CTX).split(":");
    const short = Buffer.from(tag, "base64").subarray(0, 4).toString("base64");
    expect(() => openSecret([v, iv, short, data].join(":"), CTX)).toThrow();
  });

  it("refuse the earlier format without context", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", KEY);
    const [, iv, tag, data] = sealSecret("JBSWY3DPEHPK3PXP", CTX).split(":");
    expect(() => openSecret(["v1", iv, tag, data].join(":"), CTX)).toThrow(
      /Unbekanntes Format/,
    );
  });
});

describe("authEncryptionKey", () => {
  it("is required in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_ENCRYPTION_KEY", "");
    expect(() => authEncryptionKey()).toThrow(/AUTH_ENCRYPTION_KEY/);
  });

  it("refuses a key that is not 32 bytes in Base64, anywhere", () => {
    for (const env of ["production", "development"]) {
      vi.stubEnv("NODE_ENV", env);
      vi.stubEnv("AUTH_ENCRYPTION_KEY", Buffer.alloc(16).toString("base64"));
      expect(() => authEncryptionKey()).toThrow(/32 Byte/);
    }
  });

  it("falls back to a fixed development key outside production, with a warning", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("AUTH_ENCRYPTION_KEY", "");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const key = authEncryptionKey();
    expect(key).toHaveLength(32);
    expect(authEncryptionKey()).toEqual(key);
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/AUTH_ENCRYPTION_KEY fehlt.*Entwicklungsschlüssel/),
    );
  });
});

describe("derivedKey", () => {
  it("derives a distinct 32-byte key per purpose from AUTH_ENCRYPTION_KEY, never the key itself", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", KEY);
    const a = derivedKey("zweck-a");
    expect(a).toHaveLength(32);
    expect(derivedKey("zweck-a")).toEqual(a);
    expect(derivedKey("zweck-b")).not.toEqual(a);
    expect(a).not.toEqual(Buffer.from(KEY, "base64"));
    vi.stubEnv("AUTH_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    expect(derivedKey("zweck-a")).not.toEqual(a);
  });
});
