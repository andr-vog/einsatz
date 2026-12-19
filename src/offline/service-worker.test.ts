import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enqueue } from "@/journal/offline-queue";
import {
  clearOfflineData,
  confirmLogout,
  registerServiceWorker,
  SERVICE_WORKER_SCOPE,
} from "./service-worker";

const ORIGIN = "https://einsatz.example";
const OP = "/rahmeneinsaetze/0b7f6c1e-6c55-4a51-9d0e-0f3c2b1a9e01";

/** Ein CacheStorage im Speicher, mit Schlüsseln als URL-Text. */
function fakeCaches() {
  const stores = new Map<string, Map<string, Response>>();
  /** Speicher voll: jedes Ablegen scheitert. */
  const state = { full: false };
  const keyOf = (r: Request | string) => (typeof r === "string" ? r : r.url);
  const open = async (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name) as Map<string, Response>;
    return {
      match: async (r: Request | string) => store.get(keyOf(r))?.clone(),
      put: async (r: Request | string, response: Response) => {
        if (state.full) throw new DOMException("voll", "QuotaExceededError");
        store.set(keyOf(r), response);
      },
      keys: async () => [...store.keys()].map((url) => new Request(url)),
      delete: async (r: Request | string) => store.delete(keyOf(r)),
    };
  };
  return {
    stores,
    state,
    open,
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
}

/** Lädt `public/sw.js` in eine nachgebaute Service-Worker-Umgebung. */
function loadServiceWorker(network: (request: Request) => Promise<Response>) {
  const listeners = new Map<string, (event: unknown) => void>();
  const caches = fakeCaches();
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: (event: unknown) => void) =>
      listeners.set(type, listener),
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn(async () => {}) },
  };
  const source = readFileSync(join(process.cwd(), "public", "sw.js"), "utf8");
  new Function("self", "caches", "fetch", source)(self, caches, network);

  /** Schickt eine Anfrage durch den Service Worker; null, wenn er sie durchlässt. */
  const request = async (
    path: string,
    init: { method?: string; navigate?: boolean } = {},
  ): Promise<Response | null> => {
    const req = new Request(`${ORIGIN}${path}`, { method: init.method });
    Object.defineProperty(req, "mode", {
      value: init.navigate ? "navigate" : "cors",
    });
    let answer: Promise<Response> | null = null;
    listeners.get("fetch")?.({
      request: req,
      respondWith: (r: Promise<Response>) => {
        answer = r;
      },
    });
    return answer;
  };
  const message = async (data: unknown) => {
    let done: Promise<unknown> = Promise.resolve();
    listeners.get("message")?.({
      data,
      waitUntil: (p: Promise<unknown>) => {
        done = p;
      },
    });
    await done;
  };
  return { request, message, caches };
}

const html = (body: string) =>
  new Response(body, { headers: { "Content-Type": "text/html" } });
const offline = async (): Promise<Response> => {
  throw new TypeError("Failed to fetch");
};

describe("the service worker (public/sw.js)", () => {
  it("shows the last loaded Lageansicht of a Rahmeneinsatz when the network is gone", async () => {
    let network: (r: Request) => Promise<Response> = async () =>
      html("Lage 14:00");
    const sw = loadServiceWorker((r) => network(r));

    expect(await (await sw.request(OP, { navigate: true }))?.text()).toBe(
      "Lage 14:00",
    );
    network = offline;

    expect(
      await (await sw.request(`${OP}?ansicht=etb`, { navigate: true }))?.text(),
    ).toBe("Lage 14:00");
  });

  it("says plainly that a page never opened on this device needs a connection", async () => {
    const sw = loadServiceWorker(offline);

    const response = await sw.request(`${OP}/karte`, { navigate: true });

    expect(response?.status).toBe(503);
    expect(await response?.text()).toContain("Keine Verbindung");
  });

  it("never keeps a redirect to the login as a Lageansicht", async () => {
    let network: (r: Request) => Promise<Response> = async () => {
      const response = html("Anmelden");
      Object.defineProperty(response, "redirected", { value: true });
      return response;
    };
    const sw = loadServiceWorker((r) => network(r));
    await sw.request(OP, { navigate: true });
    network = offline;

    expect((await sw.request(OP, { navigate: true }))?.status).toBe(503);
  });

  it("leaves the Patientenprotokoll, downloads, the live stream and server actions to the network, untouched", async () => {
    const sw = loadServiceWorker(async () => html("x"));

    for (const path of [
      `${OP}/patienten`,
      `${OP}/archiv`,
      `${OP}/zwischenstand`,
      `${OP}/events`,
      "/patienten",
      "/m/abc",
    ]) {
      expect(await sw.request(path, { navigate: true }), path).toBeNull();
    }
    expect(await sw.request(OP, { method: "POST" })).toBeNull();
    expect(sw.caches.stores.get("einsatz-seiten-v1")?.size ?? 0).toBe(0);
  });

  it("serves program files and tiles it once had from storage, the stocked tiles first", async () => {
    const network = vi.fn(async (r: Request) => new Response(`net ${r.url}`));
    const sw = loadServiceWorker(network);
    const tile = "/kacheln/basemap/15/17000/11000.png";
    const stocked = "/kacheln/luftbild/16/34000/22000.png";
    await (await sw.caches.open("einsatz-kachelvorrat-v1")).put(
      `${ORIGIN}${stocked}`,
      new Response("vorrat"),
    );

    await sw.request("/_next/static/chunks/app.js");
    await sw.request(tile);
    network.mockClear();

    expect(
      await (await sw.request("/_next/static/chunks/app.js"))?.text(),
    ).toBe(`net ${ORIGIN}/_next/static/chunks/app.js`);
    expect(await (await sw.request(tile))?.text()).toBe(`net ${ORIGIN}${tile}`);
    expect(await (await sw.request(stocked))?.text()).toBe("vorrat");
    expect(network).not.toHaveBeenCalled();
  });

  it("delivers what the network sent when storing it fails (storage full), never an older stored copy", async () => {
    let network: (r: Request) => Promise<Response> = async (r) =>
      r.mode === "navigate" ? html("Lage 14:00") : new Response(`alt ${r.url}`);
    const sw = loadServiceWorker((r) => network(r));
    const tile = "/kacheln/basemap/15/1/1.png";
    await sw.request(OP, { navigate: true });
    sw.caches.state.full = true;
    network = async (r) =>
      r.mode === "navigate" ? html("Lage 15:00") : new Response(`neu ${r.url}`);

    expect(await (await sw.request(OP, { navigate: true }))?.text()).toBe(
      "Lage 15:00",
    );
    expect(await (await sw.request(tile))?.text()).toBe(`neu ${ORIGIN}${tile}`);
    expect(
      await (await sw.request("/_next/static/chunks/app.js"))?.text(),
    ).toBe(`neu ${ORIGIN}/_next/static/chunks/app.js`);
  });

  it("does not keep a tile the proxy refused", async () => {
    const network = vi.fn(async () => new Response(null, { status: 429 }));
    const sw = loadServiceWorker(network);

    await sw.request("/kacheln/basemap/15/1/1.png");
    await sw.request("/kacheln/basemap/15/1/1.png");

    expect(network).toHaveBeenCalledTimes(2);
  });

  it("empties every store of the offline mode on clear", async () => {
    const sw = loadServiceWorker(async () => html("Lage"));
    await sw.request(OP, { navigate: true });
    await sw.request("/kacheln/basemap/15/1/1.png");

    await sw.message("clear");

    expect(await sw.caches.keys()).toEqual([]);
  });
});

describe("registerServiceWorker", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("registers the service worker for the Rahmeneinsätze only", async () => {
    const register = vi.fn(async () => ({}));
    vi.stubGlobal("navigator", { serviceWorker: { register } });

    await registerServiceWorker();

    expect(SERVICE_WORKER_SCOPE).toBe("/rahmeneinsaetze/");
    expect(register).toHaveBeenCalledWith("/sw.js", {
      scope: "/rahmeneinsaetze/",
      updateViaCache: "none",
    });
  });

  it("does without, where the browser has no service workers or refuses", async () => {
    vi.stubGlobal("navigator", {});
    await expect(registerServiceWorker()).resolves.toBeUndefined();

    vi.stubGlobal("navigator", {
      serviceWorker: {
        register: async () => {
          throw new Error("SecurityError");
        },
      },
    });
    await expect(registerServiceWorker()).resolves.toBeUndefined();
  });
});

describe("clearOfflineData", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("deletes waiting entries, stored pages and tiles, and the service worker", async () => {
    const caches = fakeCaches();
    await caches.open("einsatz-seiten-v1");
    await caches.open("einsatz-kachelvorrat-v1");
    await caches.open("fremd");
    const unregister = vi.fn(async () => true);
    vi.stubGlobal("caches", caches);
    vi.stubGlobal("navigator", {
      serviceWorker: { getRegistrations: async () => [{ unregister }] },
    });
    localStorage.setItem("einsatz:etb-warteschlange", "[{}]");

    await clearOfflineData();

    expect(await caches.keys()).toEqual(["fremd"]);
    expect(unregister).toHaveBeenCalled();
    expect(localStorage.getItem("einsatz:etb-warteschlange")).toBeNull();
  });
});

describe("confirmLogout", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("logs out without asking while nothing waits", () => {
    const ask = vi.fn(() => false);
    expect(confirmLogout(ask)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks first when entries still wait on the device", () => {
    enqueue({
      journalId: "op-1",
      content: { text: "Pegel", sender: null, recipient: null, channel: null },
      device: { id: "a", recordedAt: "2026-12-06T13:00:00Z", author: "anna" },
    });
    const ask = vi.fn(() => false);

    expect(confirmLogout(ask)).toBe(false);
    expect(ask).toHaveBeenCalledWith(
      "1 ETB-Eintrag wurde noch nicht übertragen und geht beim Abmelden verloren. Trotzdem abmelden?",
    );
  });
});
