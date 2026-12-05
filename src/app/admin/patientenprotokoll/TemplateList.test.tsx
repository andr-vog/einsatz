import { describe, expect, it } from "vitest";
import { render, screen } from "@/test/render";
import { TemplateList } from "./TemplateList";

describe("TemplateList", () => {
  it("links every template and marks an unpublished draft", () => {
    render(
      <TemplateList
        templates={[
          {
            kind: "patientenprotokoll",
            label: "Patientenprotokoll",
            version: 3,
            publishedAt: new Date("2026-12-05T10:00:00Z"),
            publishedBy: "chef",
            draftChanged: true,
          },
          {
            kind: "einfaches-ereignis",
            label: "Einfaches Ereignis",
            version: 1,
            publishedAt: new Date("2026-12-05T10:00:00Z"),
            publishedBy: "System",
            draftChanged: false,
          },
        ]}
      />,
    );
    expect(
      screen.getByRole("link", { name: "Patientenprotokoll" }),
    ).toHaveAttribute("href", "/admin/patientenprotokoll/patientenprotokoll");
    expect(
      screen.getByText("Fassung 3 · 05.12.26, 11:00 · chef"),
    ).toBeVisible();
    expect(screen.getAllByText("Entwurf")).toHaveLength(1);
  });
});
