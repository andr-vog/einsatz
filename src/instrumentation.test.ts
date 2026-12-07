import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { register } from "./instrumentation";

const traccar = vi.hoisted(() => ({ startTraccar: vi.fn() }));
vi.mock("@/server/traccar/traccar", () => traccar);
const pruning = vi.hoisted(() => ({ startLoginLogPruning: vi.fn() }));
vi.mock("@/server/systemlog/login-log-pruning", () => pruning);
const retention = vi.hoisted(() => ({ startPatientRetention: vi.fn() }));
vi.mock("@/server/patient-records/retention", () => retention);
const push = vi.hoisted(() => ({ startPushDelivery: vi.fn() }));
vi.mock("@/server/push/push-delivery", () => push);
// Was die Datenbank über die Rollen der App sagt, gibt der Test vor.
const database = vi.hoisted(() => ({ roleRights: vi.fn() }));
vi.mock("@/server/db/role-rights", () => database);
vi.mock("@/server/db/pg", () => ({ getDb: () => ({}) }));
// Die im Admin hinterlegten Schlüssel; was geladen wird, prüft service-keys.test.ts.
const keys = vi.hoisted(() => ({ loadServiceKeys: vi.fn() }));
vi.mock("@/server/settings/service-keys", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadServiceKeys: keys.loadServiceKeys,
}));
vi.mock("@/server/patient-records/patient-db", () => ({
  getPatientDb: () => ({}),
}));

let exit: ReturnType<typeof vi.spyOn>;
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("AUTH_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"));
  vi.stubEnv("W3W_API_KEY", "TESTKEY9");
  vi.stubEnv("WEBAUTHN_RP_ID", "einsatz.example.org");
  vi.stubEnv("PROXY_SECRET", "test-proxy-secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  traccar.startTraccar.mockClear();
  pruning.startLoginLogPruning.mockClear();
  retention.startPatientRetention.mockClear();
  push.startPushDelivery.mockClear();
  database.roleRights.mockReset();
  keys.loadServiceKeys.mockReset();
});

describe("server start-up", () => {
  it("stops in production without AUTH_ENCRYPTION_KEY", async () => {
    vi.stubEnv("AUTH_ENCRYPTION_KEY", "");
    await register();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("stops on passkey settings that do not fit together", async () => {
    vi.stubEnv("WEBAUTHN_ORIGINS", "https://elsewhere.example");
    await register();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("stops on a malformed TRUSTED_PROXY_HOPS", async () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "0");
    await register();
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("warns without PROXY_SECRET", async () => {
    vi.stubEnv("PROXY_SECRET", "");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    await register();
    expect(warned.mock.calls.join("\n")).toMatch(/PROXY_SECRET fehlt/);
  });

  it("warns about a database reached without TLS", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://app:x@db/einsatz");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    await register();
    expect(warned.mock.calls.join("\n")).toMatch(/DATABASE_URL nutzt kein TLS/);
  });

  it("warns when the server's own environment holds the owner's URL of the database", async () => {
    vi.stubEnv("DATABASE_URL", "postgres://einsatz_app:x@localhost/einsatz");
    vi.stubEnv(
      "MIGRATION_DATABASE_URL",
      "postgres://einsatz:x@localhost/einsatz",
    );
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    await register();
    expect(warned.mock.calls.join("\n")).toMatch(
      /MIGRATION_DATABASE_URL steht in der Umgebung des Servers/,
    );
    expect(exit).not.toHaveBeenCalled();
  });

  it("stops when the database shows that a role of the Patientenprotokoll is not separated", async () => {
    const keyDir = mkdtempSync(join(tmpdir(), "einsatz-patient-keys-"));
    onTestFinished(() => rmSync(keyDir, { recursive: true, force: true }));
    vi.stubEnv("PATIENT_KEY_DIR", keyDir);
    vi.stubEnv("DATABASE_URL", "postgres://einsatz_app:x@localhost/einsatz");
    vi.stubEnv(
      "PATIENT_DATABASE_URL",
      "postgres://einsatz_patient:x@localhost/einsatz",
    );
    database.roleRights.mockResolvedValue({
      role: "einsatz_app",
      superuser: false,
      owner: true,
      patientSchema: true,
    });
    await register();
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(logged.mock.calls[0])).toMatch(
      /„einsatz_app“ ist Eigentümer/,
    );
  });

  it("starts the Traccar feed in Node.js", async () => {
    await register();
    expect(traccar.startTraccar).toHaveBeenCalled();
  });

  it("loads the keys stored in the Einstellungen before Traccar starts", async () => {
    await register();
    expect(keys.loadServiceKeys).toHaveBeenCalled();
    expect(keys.loadServiceKeys.mock.invocationCallOrder[0]).toBeLessThan(
      traccar.startTraccar.mock.invocationCallOrder[0],
    );
  });

  it("starts the daily pruning of login entries in Node.js", async () => {
    await register();
    expect(pruning.startLoginLogPruning).toHaveBeenCalled();
  });

  it("starts the daily deletion of Patientenprotokolle past their retention in Node.js", async () => {
    await register();
    expect(retention.startPatientRetention).toHaveBeenCalled();
  });

  it("starts the delivery of Benachrichtigungen in Node.js", async () => {
    await register();
    expect(push.startPushDelivery).toHaveBeenCalled();
  });

  it("starts without W3W_API_KEY and warns that What3Words stays off", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("W3W_API_KEY", "");
    await register();
    expect(exit).not.toHaveBeenCalled();
    expect(warned.mock.calls.join("\n")).toMatch(/What3Words/);
  });

  it("starts with half a Traccar configuration; Traccar itself stays off", async () => {
    vi.stubEnv("TRACCAR_URL", "https://traccar.example");
    vi.stubEnv("TRACCAR_TOKEN", "");
    vi.stubEnv("TRACCAR_USER", "");
    vi.stubEnv("TRACCAR_PASSWORD", "");
    await register();
    expect(exit).not.toHaveBeenCalled();
    expect(traccar.startTraccar).toHaveBeenCalled();
  });

  it("starts with half an SMTP configuration and warns that mailing stays off", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("SMTP_HOST", "mail.example.org");
    vi.stubEnv("SMTP_FROM", "");
    await register();
    expect(exit).not.toHaveBeenCalled();
    expect(warned.mock.calls.join("\n")).toMatch(/E-Mail.*SMTP_FROM/);
  });

  it("leaves runtimes other than Node.js alone, where process.exit does not exist", async () => {
    vi.stubEnv("NEXT_RUNTIME", "edge");
    vi.stubEnv("AUTH_ENCRYPTION_KEY", "");
    await register();
    expect(exit).not.toHaveBeenCalled();
    expect(traccar.startTraccar).not.toHaveBeenCalled();
  });
});
