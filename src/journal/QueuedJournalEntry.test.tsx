import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import type { QueuedEntry } from "./offline-queue";
import { QueuedJournalEntry } from "./QueuedJournalEntry";

const queued = (over: Partial<QueuedEntry> = {}): QueuedEntry => ({
  journalId: "op-1",
  content: {
    text: "Pegel 4,20 m",
    sender: "UHSt 2",
    recipient: "EAL",
    channel: "Funk",
  },
  device: { id: "d1", recordedAt: "2026-12-06T13:32:00.000Z", author: "anna" },
  ...over,
});

describe("QueuedJournalEntry", () => {
  it("shows a waiting entry without number, with when it was recorded and by whom", () => {
    render(<QueuedJournalEntry entry={queued()} onDiscard={vi.fn()} />);

    expect(screen.getByText("wartet auf Verbindung")).toBeInTheDocument();
    expect(screen.getByText("erfasst 06.12.26, 14:32")).toBeInTheDocument();
    expect(screen.getByText("anna")).toBeInTheDocument();
    expect(screen.getByText("Von UHSt 2 an EAL")).toBeInTheDocument();
    expect(screen.getByText("Pegel 4,20 m")).toBeInTheDocument();
    expect(screen.queryByText(/#/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Verwerfen" }),
    ).not.toBeInTheDocument();
  });

  it("shows why a refused entry was not taken, lets its text be copied and the entry discarded", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const onDiscard = vi.fn();
    render(
      <QueuedJournalEntry
        entry={queued({ error: "Der Rahmeneinsatz ist abgeschlossen." })}
        onDiscard={onDiscard}
      />,
    );

    expect(screen.getByText("nicht übertragen")).toBeInTheDocument();
    expect(
      screen.getByText("Der Rahmeneinsatz ist abgeschlossen."),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Text kopieren" }),
    );
    expect(writeText).toHaveBeenCalledWith("Pegel 4,20 m");
    expect(
      await screen.findByRole("button", { name: "Kopiert" }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
    expect(onDiscard).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Abbrechen" }));
    await userEvent.click(screen.getByRole("button", { name: "Verwerfen" }));
    await userEvent.click(
      screen.getByRole("button", { name: "Ja, verwerfen" }),
    );
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it("marks an entry that keeps failing, lets its text be copied, but not discarded", () => {
    render(
      <QueuedJournalEntry
        entry={queued({ failures: 3 })}
        onDiscard={vi.fn()}
      />,
    );

    expect(
      screen.getByText("Übertragung scheitert wiederholt"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Text kopieren" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Verwerfen" })).toBeNull();
  });

  it("names the ETB it was recorded for, if asked", () => {
    render(
      <QueuedJournalEntry
        entry={queued({
          target: { kind: "einsatz", id: "e1", label: "E 3 Brand" },
        })}
        onDiscard={vi.fn()}
        showTarget
      />,
    );

    expect(screen.getByText("für E 3 Brand")).toBeInTheDocument();
  });

  it("says whose sign-in an entry written under another name waits for", () => {
    render(
      <QueuedJournalEntry
        entry={queued()}
        signedIn="bernd"
        onDiscard={vi.fn()}
      />,
    );

    expect(
      screen.getByText("wartet auf Anmeldung von anna"),
    ).toBeInTheDocument();
    expect(screen.queryByText("wartet auf Verbindung")).toBeNull();
  });
});
