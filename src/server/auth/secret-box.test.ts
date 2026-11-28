import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  authEncryptionKey,
  derivedKey,
  openSecret,
  sealSecret,
} from "./secret-box";

const KEY = randomBytes(32).toString("base64");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("sealSecret and openSecret", () => {
  it("encrypt and decrypt with AUTH_ENCRYPTION_KEY, differently each time", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", KEY);
    const a = sealSecret("JBSWY3DPEHPK3PXP");
    const b = sealSecret("JBSWY3DPEHPK3PXP");
    expect(a).toMatch(/^v1:/);
    expect(a).not.toContain("JBSWY3DPEHPK3PXP");
    expect(a).not.toBe(b);
    expect(openSecret(a)).toBe("JBSWY3DPEHPK3PXP");
  });

  it("refuses a sealed secret that was changed or sealed with another key", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", KEY);
    const sealed = sealSecret("JBSWY3DPEHPK3PXP");
    const [v, iv, tag, data] = sealed.split(":");
    const flipped = Buffer.from(data, "base64");
    flipped[0] ^= 1;
    expect(() =>
      openSecret([v, iv, tag, flipped.toString("base64")].join(":")),
    ).toThrow();

    vi.stubEnv("AUTH_ENCRYPTION_KEY", randomBytes(32).toString("base64"));
    expect(() => openSecret(sealed)).toThrow();
    expect(() => openSecret("v2:a:b:c")).toThrow(/Unbekanntes Format/);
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
