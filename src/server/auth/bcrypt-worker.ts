import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";

/**
 * bcrypt in Worker-Threads: bcryptjs ist reines JavaScript, und eine Prüfung
 * mit Kostenfaktor 12 rechnet rund eine Sekunde. Im Hauptthread hielte das bei
 * parallelen Anmeldeversuchen die Live-Lage auf. Die Worker laden bcryptjs aus
 * `node_modules` (im Image vorhanden), nicht aus den Next-Bündeln; deshalb ist
 * ihr Code hier ein String.
 */
const WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
const bcrypt = require(workerData.bcryptPath);
parentPort.on("message", ({ id, op, password, hashOrCost }) => {
  const run = op === "hash"
    ? bcrypt.hash(password, hashOrCost)
    : bcrypt.compare(password, hashOrCost);
  run.then(
    (result) => parentPort.postMessage({ id, result }),
    (error) => parentPort.postMessage({ id, error: String(error && error.message || error) }),
  );
});
`;

interface Job {
  resolve: (value: string | boolean) => void;
  reject: (error: Error) => void;
}

interface PoolWorker {
  worker: Worker;
  jobs: Map<number, Job>;
}

/** Zwei Worker genügen für gleichzeitige Anmeldungen, ohne die Maschine zu belegen. */
const POOL_SIZE = Math.max(1, Math.min(2, availableParallelism() - 1));

const globalForPool = globalThis as unknown as {
  einsatzBcryptPool?: (PoolWorker | null)[];
};

let nextId = 0;

function bcryptPath(): string {
  return createRequire(join(process.cwd(), "package.json")).resolve("bcryptjs");
}

function spawn(slot: number, pool: (PoolWorker | null)[]): PoolWorker {
  const worker = new Worker(WORKER_SOURCE, {
    eval: true,
    workerData: { bcryptPath: bcryptPath() },
  });
  const entry: PoolWorker = { worker, jobs: new Map() };
  worker.on("message", ({ id, result, error }) => {
    const job = entry.jobs.get(id);
    if (!job) return;
    entry.jobs.delete(id);
    if (entry.jobs.size === 0) worker.unref();
    if (error !== undefined) job.reject(new Error(error));
    else job.resolve(result);
  });
  const fail = (error: Error) => {
    for (const job of entry.jobs.values()) job.reject(error);
    entry.jobs.clear();
    if (pool[slot] === entry) pool[slot] = null;
  };
  worker.on("error", fail);
  worker.on("exit", (code) =>
    fail(new Error(`bcrypt-Worker beendet (${code}).`)),
  );
  // Ein Worker ohne Auftrag hält den Prozess nicht am Leben, sonst endet
  // etwa `npm run db:seed` nie. Erst nach `on("message")`: Das Anmelden des
  // Listeners hält den Kanal sonst wieder fest.
  worker.unref();
  return entry;
}

/** Der Worker mit den wenigsten offenen Aufträgen; ein ausgefallener wird neu gestartet. */
function pickWorker(): PoolWorker {
  globalForPool.einsatzBcryptPool ??= Array(POOL_SIZE).fill(null);
  const pool = globalForPool.einsatzBcryptPool;
  for (let slot = 0; slot < pool.length; slot++) {
    pool[slot] ??= spawn(slot, pool);
  }
  return (pool as PoolWorker[]).reduce((a, b) =>
    b.jobs.size < a.jobs.size ? b : a,
  );
}

function run(
  op: "hash" | "compare",
  password: string,
  hashOrCost: string | number,
): Promise<string | boolean> {
  const entry = pickWorker();
  const id = nextId++;
  return new Promise((resolve, reject) => {
    // Solange ein Auftrag rechnet, darf der Prozess nicht enden.
    if (entry.jobs.size === 0) entry.worker.ref();
    entry.jobs.set(id, { resolve, reject });
    entry.worker.postMessage({ id, op, password, hashOrCost });
  });
}

/** bcrypt-Hash mit Kostenfaktor `cost`, in einem Worker gerechnet. */
export async function bcryptHash(
  password: string,
  cost: number,
): Promise<string> {
  return (await run("hash", password, cost)) as string;
}

/** Ob `password` zu `hash` passt, in einem Worker geprüft. */
export async function bcryptCompare(
  password: string,
  hash: string,
): Promise<boolean> {
  return (await run("compare", password, hash)) as boolean;
}
