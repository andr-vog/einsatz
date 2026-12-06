import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@/test/render";
import { RegistrationForm } from "./RegistrationForm";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const UNITS = [{ id: "u1", name: "OV Steinheim", abbreviation: "STM" }];

async function fillIn() {
  await userEvent.type(
    screen.getByRole("textbox", { name: "Vorname" }),
    "Vico",
  );
  await userEvent.type(
    screen.getByRole("textbox", { name: "Nachname" }),
    "Vogelgesang",
  );
  await userEvent.click(
    screen.getByRole("combobox", { name: "Ortsverein / Gliederung" }),
  );
  await userEvent.click(
    await screen.findByRole("option", { name: "OV Steinheim (STM)" }),
  );
  await userEvent.type(
    screen.getByLabelText(/^Passwort\s*\*?$/),
    "ein-gutes-passwort",
  );
  await userEvent.type(
    screen.getByLabelText(/Passwort wiederholen/),
    "ein-gutes-passwort",
  );
  await userEvent.click(screen.getByRole("button", { name: "Registrieren" }));
}

describe("RegistrationForm", () => {
  it("registers with name, unit and password", async () => {
    const onRegister = vi.fn(async () => ({}));
    render(
      <RegistrationForm
        mode="register"
        frameOperation="Stadtlauf"
        units={UNITS}
        onRegister={onRegister}
      />,
    );
    await fillIn();
    expect(onRegister).toHaveBeenCalledWith({
      firstName: "Vico",
      lastName: "Vogelgesang",
      organizationalUnitId: "u1",
      password: "ein-gutes-passwort",
    });
  });

  it("tells a pre-created Helfer to wait and names the user name", async () => {
    render(
      <RegistrationForm
        mode="register"
        frameOperation="Stadtlauf"
        units={UNITS}
        onRegister={async () => ({ waiting: "STMVicoVogelgesang" })}
      />,
    );
    await fillIn();
    expect(await screen.findByText("STMVicoVogelgesang")).toBeVisible();
    expect(screen.getByText(/Die Führung bestätigt/)).toBeVisible();
  });

  it("reports a signed-in Helfer present and opens Mein Dienst", async () => {
    const onPresent = vi.fn(async () => ({}));
    render(
      <RegistrationForm
        mode="present"
        frameOperation="Stadtlauf"
        displayName="Vico Vogelgesang (STM)"
        onPresent={onPresent}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Ich bin da" }));
    expect(onPresent).toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith("/h");
  });

  it("says when the code is not valid", () => {
    render(<RegistrationForm mode="invalid" />);
    expect(screen.getByText(/gilt nicht \(mehr\)/)).toBeVisible();
  });
});
