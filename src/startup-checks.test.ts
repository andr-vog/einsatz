import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkPasskeySettings,
  checkProxySettings,
  refuseInvalidPatientSettings,
  refuseToStartWithoutAuthKey,
  refuseToStartWithoutTiles,
  warnAboutPlainDatabase,
  warnAboutPlainTraccar,
  warnWithoutProxySecret,
  warnWithoutWhat3Words,
} from "./startup-checks";

let exit: ReturnType<typeof vi.spyOn>;
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("NODE_ENV", "production");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("refuseToStartWithoutTiles", () => {
  it("stops in production without a MapTiler key and logs why", () => {
    vi.stubEnv("MAPTILER_API_KEY", "");
    refuseToStartWithoutTiles();
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(logged.mock.calls[0])).toMatch(/MAPTILER_API_KEY/);
  });

  it("starts in production with a MapTiler key", () => {
    vi.stubEnv("MAPTILER_API_KEY", "test-key");
    refuseToStartWithoutTiles();
    expect(exit).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("refuseToStartWithoutAuthKey", () => {
  it("stops in production without AUTH_ENCRYPTION_KEY and logs why", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", "");
    refuseToStartWithoutAuthKey();
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(logged.mock.calls[0])).toMatch(/AUTH_ENCRYPTION_KEY/);
  });

  it("stops with a key of the wrong length", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", "kurz");
    refuseToStartWithoutAuthKey();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("starts in production with a key of 32 bytes", () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
    refuseToStartWithoutAuthKey();
    expect(exit).not.toHaveBeenCalled();
  });
});

describe("checkPasskeySettings", () => {
  it("starts without WEBAUTHN_RP_ID and warns that passkeys stay off", () => {
    vi.stubEnv("WEBAUTHN_RP_ID", "");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    checkPasskeySettings();
    expect(exit).not.toHaveBeenCalled();
    expect(String(warned.mock.calls[0])).toMatch(/Passkey ist aus/);
  });

  it("stops on an origin outside the RP ID and logs why", () => {
    vi.stubEnv("WEBAUTHN_RP_ID", "einsatz.example.org");
    vi.stubEnv("WEBAUTHN_ORIGINS", "https://other.example.org");
    checkPasskeySettings();
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(logged.mock.calls[0])).toMatch(/WEBAUTHN_ORIGINS/);
  });

  it("starts quietly with a valid RP ID", () => {
    vi.stubEnv("WEBAUTHN_RP_ID", "einsatz.example.org");
    vi.stubEnv("WEBAUTHN_ORIGINS", "");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    checkPasskeySettings();
    expect(exit).not.toHaveBeenCalled();
    expect(warned).not.toHaveBeenCalled();
  });
});

describe("warnWithoutWhat3Words", () => {
  it("starts without W3W_API_KEY and warns that What3Words stays off", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("W3W_API_KEY", "");
    warnWithoutWhat3Words();
    expect(exit).not.toHaveBeenCalled();
    expect(String(warned.mock.calls[0])).toMatch(/W3W_API_KEY/);
  });

  it("says nothing with a key, so the key is never logged", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("W3W_API_KEY", "SECRET42");
    warnWithoutWhat3Words();
    expect(warned).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });
});

describe("checkProxySettings", () => {
  it("starts with the default of one proxy", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "");
    checkProxySettings();
    expect(exit).not.toHaveBeenCalled();
  });

  it("stops on a malformed TRUSTED_PROXY_HOPS and logs why", () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "zwei");
    checkProxySettings();
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(logged.mock.calls[0])).toMatch(/TRUSTED_PROXY_HOPS/);
  });
});

describe("warnAboutPlainTraccar", () => {
  function traccarAt(url: string) {
    vi.stubEnv("TRACCAR_URL", url);
    vi.stubEnv("TRACCAR_TOKEN", "SECRET42");
    vi.stubEnv("TRACCAR_USER", "");
    vi.stubEnv("TRACCAR_PASSWORD", "");
    vi.stubEnv("TRACCAR_ALLOW_HTTP", "true");
  }

  it("warns in production about a Traccar reached over http://, without the token", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    traccarAt("http://traccar:8082");
    warnAboutPlainTraccar();
    expect(exit).not.toHaveBeenCalled();
    expect(String(warned.mock.calls[0])).toMatch(/TRACCAR_URL/);
    expect(String(warned.mock.calls[0])).not.toMatch(/SECRET42/);
  });

  it.each([
    ["over https://", "production", "https://traccar.example"],
    ["in development", "development", "http://traccar:8082"],
    ["without Traccar", "production", ""],
  ])("says nothing %s", (_, nodeEnv, url) => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", nodeEnv);
    traccarAt(url);
    if (!url) vi.stubEnv("TRACCAR_TOKEN", "");
    warnAboutPlainTraccar();
    expect(warned).not.toHaveBeenCalled();
  });

  it("leaves a broken configuration to the Traccar start, which reports it", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    traccarAt("kaputt");
    warnAboutPlainTraccar();
    expect(exit).not.toHaveBeenCalled();
    expect(warned).not.toHaveBeenCalled();
  });
});

describe("warnWithoutProxySecret", () => {
  it("warns in production without PROXY_SECRET", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("PROXY_SECRET", "");
    warnWithoutProxySecret();
    expect(String(warned.mock.calls[0])).toMatch(/PROXY_SECRET/);
  });

  it("says nothing with it, so the secret is never logged", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("PROXY_SECRET", "geheim");
    warnWithoutProxySecret();
    expect(warned).not.toHaveBeenCalled();
  });
});

describe("warnAboutPlainDatabase", () => {
  it.each([
    ["DATABASE_URL", "postgres://app:geheim@db:5432/einsatz"],
    ["DATABASE_URL", "postgres://app:geheim@db:5432/einsatz?sslmode=disable"],
    ["DATABASE_URL", "postgres://app:geheim@db:5432/einsatz?sslmode=prefer"],
    ["MIGRATION_DATABASE_URL", "postgres://owner:geheim@db/einsatz"],
  ])(
    "warns in production about %s without TLS, without the password",
    (name, url) => {
      const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.stubEnv("DATABASE_URL", "postgres://localhost/einsatz");
      vi.stubEnv("MIGRATION_DATABASE_URL", "");
      vi.stubEnv(name, url);
      warnAboutPlainDatabase();
      expect(String(warned.mock.calls[0])).toMatch(
        new RegExp(`${name}.*sslmode=verify-full`),
      );
      // node-postgres liest das CA-Zertifikat nur aus der URL, nicht aus PGSSLROOTCERT.
      expect(String(warned.mock.calls[0])).toMatch(
        /sslrootcert=\/etc\/einsatz\/db-ca\/ca\.crt/,
      );
      expect(String(warned.mock.calls[0])).not.toMatch(/PGSSLROOTCERT/);
      expect(String(warned.mock.calls[0])).not.toMatch(/geheim/);
      expect(exit).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      "TLS with verification",
      "postgres://app:x@db/einsatz?sslmode=verify-full",
    ],
    ["TLS", "postgres://app:x@db/einsatz?sslmode=require"],
    ["the same machine", "postgres://app:x@localhost:5432/einsatz"],
    ["a Unix socket", "postgres://app:x@/einsatz?host=/run/postgresql"],
    ["no URL", ""],
  ])("says nothing with %s", (_, url) => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("DATABASE_URL", url);
    vi.stubEnv("MIGRATION_DATABASE_URL", "");
    warnAboutPlainDatabase();
    expect(warned).not.toHaveBeenCalled();
  });

  it("says nothing outside production", () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DATABASE_URL", "postgres://app:x@db/einsatz");
    warnAboutPlainDatabase();
    expect(warned).not.toHaveBeenCalled();
  });
});

describe("refuseInvalidPatientSettings (Spezifikation 20)", () => {
  let keyDir: string;
  beforeEach(() => {
    keyDir = mkdtempSync(join(tmpdir(), "einsatz-patient-keys-"));
    vi.stubEnv("PATIENT_KEY_DIR", keyDir);
  });
  afterEach(() => {
    rmSync(keyDir, { recursive: true, force: true });
  });

  const separated = {
    DATABASE_URL: "postgres://einsatz_app:pw@localhost:5432/einsatz",
    MIGRATION_DATABASE_URL: "postgres://einsatz:geheim@localhost:5432/einsatz",
    PATIENT_DATABASE_URL:
      "postgres://einsatz_patient:geheim2@localhost:5432/einsatz",
  };
  const stub = (env: Record<string, string>) => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  };

  it("does nothing while the Patientenprotokoll is off", () => {
    stub({ DATABASE_URL: "postgres://einsatz:pw@db/einsatz" });
    vi.stubEnv("PATIENT_DATABASE_URL", "");
    refuseInvalidPatientSettings();
    expect(exit).not.toHaveBeenCalled();
  });

  it("starts with separate roles on one database", () => {
    stub(separated);
    refuseInvalidPatientSettings();
    expect(exit).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });

  it("stops when the runtime role is also the owner", () => {
    stub({ ...separated, MIGRATION_DATABASE_URL: "" });
    vi.stubEnv("DATABASE_URL", "postgres://einsatz:pw@localhost/einsatz");
    refuseInvalidPatientSettings();
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(logged.mock.calls[0])).toMatch(/MIGRATION_DATABASE_URL/);
  });

  it.each([
    "DATABASE_URL",
    "MIGRATION_DATABASE_URL",
    "PATIENT_DATABASE_URL",
  ] as const)(
    "stops in production when %s goes over the network without TLS, without logging the password",
    (name) => {
      const remote = Object.fromEntries(
        Object.entries(separated).map(([key, url]) => [
          key,
          `${url.replace("localhost", "db")}?sslmode=verify-full`,
        ]),
      );
      stub(remote);
      vi.stubEnv(name, separated[name].replace("localhost", "db"));
      refuseInvalidPatientSettings();
      expect(exit).toHaveBeenCalledWith(1);
      expect(String(logged.mock.calls[0])).toMatch(new RegExp(`${name}.*TLS`));
      expect(String(logged.mock.calls[0])).not.toMatch(/geheim|pw/);
    },
  );

  it("creates a missing key directory, readable only by the owner", () => {
    stub(separated);
    const missing = join(keyDir, "fehlt");
    vi.stubEnv("PATIENT_KEY_DIR", missing);
    refuseInvalidPatientSettings();
    expect(exit).not.toHaveBeenCalled();
    expect(statSync(missing).mode & 0o077).toBe(0);
  });

  it("stops when the key directory cannot be written", () => {
    stub(separated);
    const file = join(keyDir, "datei");
    writeFileSync(file, "");
    vi.stubEnv("PATIENT_KEY_DIR", file);
    refuseInvalidPatientSettings();
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(logged.mock.calls[0])).toMatch(/PATIENT_KEY_DIR/);
  });

  it.each([
    "DATABASE_URL",
    "MIGRATION_DATABASE_URL",
    "PATIENT_DATABASE_URL",
  ] as const)(
    "warns in production when %s encrypts without checking the server's certificate",
    (name) => {
      const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
      const remote = Object.fromEntries(
        Object.entries(separated).map(([key, url]) => [
          key,
          `${url.replace("localhost", "db")}?sslmode=verify-full`,
        ]),
      );
      stub(remote);
      vi.stubEnv(
        name,
        `${separated[name].replace("localhost", "db")}?sslmode=no-verify`,
      );
      refuseInvalidPatientSettings();
      expect(exit).not.toHaveBeenCalled();
      expect(warned).toHaveBeenCalledTimes(1);
      expect(String(warned.mock.calls[0])).toMatch(
        new RegExp(`${name}.*no-verify.*verify-full`),
      );
      expect(String(warned.mock.calls[0])).not.toMatch(/geheim|pw/);
    },
  );

  it("starts in production with TLS to a remote database", () => {
    stub(
      Object.fromEntries(
        Object.entries(separated).map(([key, url]) => [
          key,
          `${url.replace("localhost", "db")}?sslmode=verify-full`,
        ]),
      ),
    );
    refuseInvalidPatientSettings();
    expect(exit).not.toHaveBeenCalled();
  });
});
