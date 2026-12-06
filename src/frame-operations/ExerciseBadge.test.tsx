import { describe, expect, it } from "vitest";
import { render, screen } from "@/test/render";
import { ExerciseBadge } from "./ExerciseBadge";

describe("ExerciseBadge", () => {
  it("marks an exercise", () => {
    render(<ExerciseBadge exercise />);
    expect(screen.getByText("Übung").closest("[title]")).toHaveAttribute(
      "title",
      "Übung/Test: zählt nicht als echter Einsatz und lässt sich löschen",
    );
  });

  it("shows nothing for a real Rahmeneinsatz", () => {
    render(<ExerciseBadge exercise={false} />);
    expect(screen.queryByText("Übung")).toBeNull();
  });
});
