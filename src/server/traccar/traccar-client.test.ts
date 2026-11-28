import { describe, expect, it, vi } from "vitest";
import { createTraccarClient, parsePositions } from "./traccar-client";

const TOKEN_CONFIG = {
  url: "https://traccar.example",
  credentials: { token: "t0k" },
};

const json = (body: unknown, status = 200, cookie?: string) => {
  const headers = new Headers({ "content-type": "application/json" });
  if (cookie) headers.append("set-cookie", `${cookie}; Path=/; HttpOnly`);
  return new Response(JSON.stringify(body), { status, headers });
};

type Call = { url: string; init?: RequestInit };

function fakeTraccar(answer: (call: Call) => Response) {
  const calls: Call[] = [];
  const fetchImpl = vi.fn(
    async (url: string | URL | Request, init?: RequestInit) => {
      const call = { url: String(url), init };
      calls.push(call);
      return answer(call);
    },
  );
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}

const cookieOf = (call: Call) => new Headers(call.init?.headers).get("cookie");

describe("createTraccarClient", () => {
  it("logs in with the token once and sends the session cookie", async () => {
    const { calls, fetchImpl } = fakeTraccar(({ url }) =>
      url.includes("/api/session")
        ? json({ id: 1 }, 200, "JSESSIONID=s1")
        : json([]),
    );
    const client = createTraccarClient(TOKEN_CONFIG, fetchImpl);

    await client.devices();
    await client.positions();

    expect(calls.map((c) => c.url)).toEqual([
      "https://traccar.example/api/session?token=t0k",
      "https://traccar.example/api/devices",
      "https://traccar.example/api/positions",
    ]);
    expect(cookieOf(calls[1])).toBe("JSESSIONID=s1");
    expect(cookieOf(calls[2])).toBe("JSESSIONID=s1");
  });

  it("logs in with user and password as a form", async () => {
    const { calls, fetchImpl } = fakeTraccar(({ url }) =>
      url.includes("/api/session")
        ? json({ id: 1 }, 200, "JSESSIONID=s1")
        : json([]),
    );
    const client = createTraccarClient(
      {
        url: "http://traccar:8082",
        credentials: { user: "lagefuehrung", password: "ge heim" },
      },
      fetchImpl,
    );

    await client.devices();

    expect(calls[0].url).toBe("http://traccar:8082/api/session");
    expect(calls[0].init?.method).toBe("POST");
    expect(String(calls[0].init?.body)).toBe(
      "email=lagefuehrung&password=ge+heim",
    );
  });

  it("logs in again once when the session has expired", async () => {
    let session = 0;
    let devicesAsked = 0;
    const { fetchImpl } = fakeTraccar(({ url }) => {
      if (url.includes("/api/session")) {
        session += 1;
        return json({}, 200, `JSESSIONID=s${session}`);
      }
      devicesAsked += 1;
      return devicesAsked === 1 ? json({}, 401) : json([]);
    });
    const client = createTraccarClient(TOKEN_CONFIG, fetchImpl);

    await expect(client.devices()).resolves.toEqual([]);
    expect(session).toBe(2);
    expect(await client.sessionCookie()).toBe("JSESSIONID=s2");
  });

  it("fails when the login is refused", async () => {
    const { fetchImpl } = fakeTraccar(() => json({}, 401));
    const client = createTraccarClient(TOKEN_CONFIG, fetchImpl);
    await expect(client.devices()).rejects.toThrow(
      "Traccar-Anmeldung abgelehnt (401).",
    );
  });

  it("fails on any other error answer", async () => {
    const { fetchImpl } = fakeTraccar(({ url }) =>
      url.includes("/api/session")
        ? json({}, 200, "JSESSIONID=s1")
        : json({}, 500),
    );
    const client = createTraccarClient(TOKEN_CONFIG, fetchImpl);
    await expect(client.positions()).rejects.toThrow(
      "Traccar antwortet 500 auf /api/positions.",
    );
  });

  it("reads devices with id, name, status and last contact, skipping broken ones", async () => {
    const { fetchImpl } = fakeTraccar(({ url }) =>
      url.includes("/api/session")
        ? json({}, 200, "JSESSIONID=s1")
        : json([
            {
              id: 7,
              name: "GPS RTW",
              status: "online",
              lastUpdate: "2026-07-01T10:00:00.000+00:00",
              uniqueId: "123",
            },
            { id: 8, name: "Neu", status: "unknown", lastUpdate: null },
            { id: "9", name: "kaputt" },
            null,
          ]),
    );
    const client = createTraccarClient(TOKEN_CONFIG, fetchImpl);

    expect(await client.devices()).toEqual([
      {
        id: 7,
        name: "GPS RTW",
        status: "online",
        lastUpdate: new Date("2026-07-01T10:00:00Z"),
      },
      { id: 8, name: "Neu", status: "unknown", lastUpdate: null },
    ]);
  });
});

describe("parsePositions", () => {
  it("reads device, coordinates and fix time, skipping broken ones", () => {
    expect(
      parsePositions([
        {
          id: 1,
          deviceId: 7,
          latitude: 53.5,
          longitude: 10,
          fixTime: "2026-07-01T10:00:00.000+00:00",
          speed: 0,
        },
        { deviceId: 8, latitude: "53", longitude: 10, fixTime: "x" },
        { deviceId: 9, latitude: 53, longitude: 10 },
        "kaputt",
      ]),
    ).toEqual([
      {
        deviceId: 7,
        lat: 53.5,
        lng: 10,
        fixTime: new Date("2026-07-01T10:00:00Z"),
      },
    ]);
  });

  it("reads nothing from something that is not a list", () => {
    expect(parsePositions({ positions: [] })).toEqual([]);
  });
});
