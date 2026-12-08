import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isServerActionModule, nonAsyncExports } from "./server-action-modules";
import { repositoryFiles } from "./test-files";

describe("isServerActionModule", () => {
  it.each([
    ["double quotes", '"use server";\nexport async function a() {}'],
    ["single quotes", "'use server';\nexport async function c() {}"],
    ["a line comment above", '// Aktionen\n"use server";'],
    ["a block comment above", '/**\n * Aktionen\n */\n\n"use server";'],
  ])("finds the directive as first statement, with %s", (_, source) => {
    expect(isServerActionModule(source)).toBe(true);
  });

  it.each([
    ["a client module", '"use client";'],
    ["a directive further down", 'import x from "y";\n"use server";'],
    ["an empty file", ""],
  ])("skips %s", (_, source) => {
    expect(isServerActionModule(source)).toBe(false);
  });
});

describe("nonAsyncExports", () => {
  it("accepts async functions, types and interfaces", () => {
    const source = [
      '"use server";',
      "export async function a() {}",
      "export default async function b() {}",
      "export type T = string;",
      "export interface I {}",
      'export type { U } from "./u";',
    ].join("\n");
    expect(nonAsyncExports(source)).toEqual([]);
  });

  it("names every other export with its line, as next build refuses them", () => {
    const source = [
      '"use server";',
      'export const A = "a";',
      "export function b() {}",
      "export let c = 1;",
      "export class D {}",
      "export { e };",
    ].join("\n");
    expect(nonAsyncExports(source)).toEqual([
      '2: export const A = "a";',
      "3: export function b() {}",
      "4: export let c = 1;",
      "5: export class D {}",
      "6: export { e };",
    ]);
  });
});

describe("the repository", () => {
  it('exports only async functions from "use server" modules, as next build requires', () => {
    const offending = repositoryFiles(process.cwd())
      .filter((file) => /^src\/.*\.tsx?$/.test(file))
      .flatMap((file) => {
        const source = readFileSync(file, "utf8");
        if (!isServerActionModule(source)) return [];
        return nonAsyncExports(source).map(
          (line) =>
            `${file}:${line} - move it into a module without "use server"`,
        );
      });
    expect(offending).toEqual([]);
  });
});
