import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, notificationArea, render, screen } from "@/test/render";
import {
  type FrameOperationFormAction,
  NewFrameOperationForm,
} from "./NewFrameOperationForm";

describe("NewFrameOperationForm", () => {
  it("renders a required Bezeichnung field and a submit button", () => {
    render(<NewFrameOperationForm action={async () => ({})} />);
    expect(screen.getByLabelText(/Bezeichnung/)).toBeRequired();
    expect(
      screen.getByRole("button", { name: "Rahmeneinsatz eröffnen" }),
    ).toBeInTheDocument();
  });

  it("submits the entered Bezeichnung and Beschreibung", async () => {
    const action = vi.fn<FrameOperationFormAction>(async () => ({}));
    render(<NewFrameOperationForm action={action} />);

    fireEvent.change(screen.getByLabelText(/Bezeichnung/), {
      target: { value: "Hochwasser" },
    });
    fireEvent.change(screen.getByLabelText(/Beschreibung/), {
      target: { value: "Deich Nord" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Rahmeneinsatz eröffnen" }),
    );

    expect(action).toHaveBeenCalled();
    const formData = action.mock.calls[0][1];
    expect(formData.get("name")).toBe("Hochwasser");
    expect(formData.get("description")).toBe("Deich Nord");
    expect(formData.get("exercise")).toBeNull();
  });

  it("submits Übung/Test when ticked", async () => {
    const action = vi.fn<FrameOperationFormAction>(async () => ({}));
    render(<NewFrameOperationForm action={action} />);
    fireEvent.change(screen.getByLabelText(/Bezeichnung/), {
      target: { value: "Übung Hochwasser" },
    });
    await userEvent.click(
      screen.getByRole("checkbox", { name: /Übung\/Test/ }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Rahmeneinsatz eröffnen" }),
    );
    expect(action.mock.calls[0][1].get("exercise")).toBe("on");
  });

  it("shows the validation error the action returns in the form", async () => {
    const action = vi.fn<FrameOperationFormAction>(async () => ({
      error: "Die Bezeichnung darf nicht leer sein.",
    }));
    render(<NewFrameOperationForm action={action} />);

    fireEvent.change(screen.getByLabelText(/Bezeichnung/), {
      target: { value: "Hochwasser" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Rahmeneinsatz eröffnen" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Die Bezeichnung darf nicht leer sein.");
    expect(notificationArea()).not.toContainElement(alert);
  });

  it("keeps the entered Bezeichnung and Beschreibung when the action refuses them", async () => {
    render(
      <NewFrameOperationForm
        action={async () => ({
          error: "Die Beschreibung darf höchstens 2.000 Zeichen lang sein.",
        })}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Bezeichnung/), {
      target: { value: "Hochwasser" },
    });
    fireEvent.change(screen.getByLabelText(/Beschreibung/), {
      target: { value: "Deich Nord" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Rahmeneinsatz eröffnen" }),
    );

    await screen.findByRole("alert");
    expect(screen.getByLabelText(/Bezeichnung/)).toHaveValue("Hochwasser");
    expect(screen.getByLabelText(/Beschreibung/)).toHaveValue("Deich Nord");
  });

  describe("for „Dienst vorbereiten“", () => {
    it("asks for a geplanter Beginn and submits it", async () => {
      const action = vi.fn<FrameOperationFormAction>(async () => ({}));
      render(<NewFrameOperationForm action={action} prepare />);

      fireEvent.change(screen.getByLabelText(/Bezeichnung/), {
        target: { value: "Weihnachtsmarkt" },
      });
      const plannedStart = screen.getByLabelText(/Geplanter Beginn/);
      expect(plannedStart).toHaveAttribute("type", "datetime-local");
      expect(plannedStart).not.toBeRequired();
      fireEvent.change(plannedStart, {
        target: { value: "2026-12-05T08:00" },
      });
      await userEvent.click(
        screen.getByRole("button", { name: "Dienst vorbereiten" }),
      );

      const formData = action.mock.calls[0][1];
      expect(formData.get("name")).toBe("Weihnachtsmarkt");
      expect(formData.get("plannedStart")).toBe("2026-12-05T08:00");
    });
  });

  it("asks for no geplanter Beginn for a new Rahmeneinsatz", () => {
    render(<NewFrameOperationForm action={async () => ({})} />);
    expect(screen.queryByLabelText(/Geplanter Beginn/)).toBeNull();
  });
});
