import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findFixedColors } from "./fixed-colors";
import { repositoryFiles } from "./test-files";

function check(tree: Record<string, string>): string[] {
  return findFixedColors(Object.keys(tree), (file) => tree[file]);
}

describe("the repository", () => {
  it("uses no fixed greys that break the dark design", () => {
    const files = repositoryFiles(process.cwd());

    expect(
      findFixedColors(files, (file) => readFileSync(file, "utf8")),
    ).toEqual([]);
  });
});

describe("findFixedColors", () => {
  it.each([
    ['<Text c="dark.9">Name</Text>'],
    ['<Paper bg="gray.0">'],
    ['<Box bg="white">'],
    ['<Text c="black">'],
    ['<Paper bg="var(--mantine-color-gray-0)">'],
  ])("meldet %s mit Datei und Zeile", (line) => {
    expect(check({ "src/a/Foo.tsx": `x\n${line}` })).toEqual([
      `src/a/Foo.tsx:2: ${line}`,
    ]);
  });

  it("meldet feste Grautöne auch in CSS", () => {
    expect(
      check({
        "src/a/foo.css": ".x {\n  background: var(--mantine-color-gray-1);\n}",
      }),
    ).toEqual(["src/a/foo.css:2: background: var(--mantine-color-gray-1);"]);
  });

  it.each([
    ['<Text c="dimmed">'],
    ['<Text c="red">'],
    ['<Badge color="gray">'],
    [
      "  background: light-dark(var(--mantine-color-gray-1), var(--mantine-color-dark-8));",
    ],
    ['<Paper bg="var(--mantine-color-default-hover)">'],
  ])("lässt %s durch", (line) => {
    expect(check({ "src/a/Foo.tsx": line })).toEqual([]);
  });

  it("sieht keine Tests, keine Testhilfen und keine Ausnahmen an", () => {
    expect(
      check({
        "src/a/Foo.test.tsx": '<Box bg="white">',
        "src/test/render.tsx": '<Box bg="white">',
        "src/patient-records/SignaturePad.tsx": '<Box bg="white">',
        "src/server/x.ts": '"white"',
      }),
    ).toEqual([]);
  });
});
