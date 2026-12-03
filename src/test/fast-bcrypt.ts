import { vi } from "vitest";

// bcryptjs ist reines JS: Kostenfaktor 12 braucht je Hash ~1 s, unter Last
// mehr. Tests prüfen, *dass* gehasht und verglichen wird, nicht wie teuer –
// daher hier den Minimal-Kostenfaktor. Den produktiven Faktor 12 pinnt
// `password.test.ts` an dem Kostenfaktor, den `password.ts` übergibt.
const TEST_COST = 4;

vi.mock("bcryptjs", async (importOriginal) => {
  const { default: bcrypt } = await importOriginal<typeof import("bcryptjs")>();
  const fast = {
    ...bcrypt,
    hash: (password: string) => bcrypt.hash(password, TEST_COST),
    hashSync: (password: string) => bcrypt.hashSync(password, TEST_COST),
  };
  return { ...fast, default: fast };
});

// Passwort-Hashes rechnen zur Laufzeit in Worker-Threads, die den Mock oben
// nicht sehen; im Test rechnet der schnelle bcryptjs im selben Thread. Die
// echten Worker prüft `bcrypt-worker.test.ts`.
vi.mock("@/server/auth/bcrypt-worker", async () => {
  const { default: bcrypt } = await import("bcryptjs");
  return {
    bcryptHash: vi.fn((password: string, cost: number) =>
      bcrypt.hash(password, cost),
    ),
    bcryptCompare: vi.fn((password: string, hash: string) =>
      bcrypt.compare(password, hash),
    ),
  };
});
