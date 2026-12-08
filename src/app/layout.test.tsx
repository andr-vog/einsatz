import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import RootLayout, { metadata } from "./layout";

describe("root layout metadata", () => {
  it("keeps every page out of search engines", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-nonce": "n0nce" }),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

describe("root layout", () => {
  it("folgt ohne Wahl am Gerät dem Farbschema des Geräts", async () => {
    const html = renderToStaticMarkup(
      await RootLayout({ children: <p>Inhalt</p> }),
    );

    // Ohne gespeicherte Wahl nimmt das Skript im <head> den Standard „auto“.
    expect(html).toMatch(/\? _colorScheme : "auto";/);
  });
});
