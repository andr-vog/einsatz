import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { entry } from "@/journal/JournalEntry.fixtures";
import { clearOfflineQueue, enqueue } from "@/journal/offline-queue";
import { report } from "@/strength/StrengthPanel.fixtures";
import { dataTransfer } from "@/test/data-transfer";
import { stubMatchMedia } from "@/test/match-media";
import {
  act,
  fireEvent,
  Providers,
  render,
  routerRefresh,
  routerReplace,
  screen,
  waitFor,
  within,
} from "@/test/render";
import type { MarkerSpec } from "./adapter";
import { fakeMapAdapterFactory } from "./adapter.fixtures";
import { aKmlUrlOverlay, anImageOverlay, SYMBOL } from "./map-objects.fixtures";
import {
  NO_MAIN_WINDOW,
  SituationWorkspace,
  type SituationWorkspaceProps,
} from "./SituationWorkspace";
import {
  addJournalEntry,
  annulJournalEntry,
  annulStrengthReport,
  anyMapPanel,
  buildProps,
  chooseMenuItem,
  correctJournalEntry,
  correctStrengthReport,
  createStation,
  createViewLink,
  defaultViewMenuItem,
  headerMenu,
  mapPanel,
  openPanel,
  PANEL_CONTENT,
  pane,
  recordStrengthReport,
  renameStation,
  renderWorkspace,
  reportTotalStrength,
  returnButton,
  revokeViewLink,
  selectMainView,
  setDefaultView,
} from "./SituationWorkspace.fixtures";
import { aSymbol } from "./symbol.fixtures";
import { ALONE_AFTER_MS } from "./useBoundToMainWindow";
import { CHANNEL_NAME, openWindowLink } from "./window-link";

afterEach(() => {
  vi.unstubAllGlobals();
});

const shortHelp = async (testId = "desktop-header") => {
  await userEvent.click(
    within(screen.getByTestId(testId)).getByRole("button", {
      name: "Kurzhilfe",
    }),
  );
  const dialog = within(
    await screen.findByRole("dialog", { name: "Kurzhilfe" }),
  );
  return dialog
    .getAllByRole("button")
    .filter((b) => b.hasAttribute("aria-expanded"))
    .map(
      (b) =>
        `${b.textContent}${b.getAttribute("aria-expanded") === "true" ? " (offen)" : ""}`,
    );
};

describe("SituationWorkspace", () => {
  it("registers the service worker of the offline mode for the Rahmeneinsätze", async () => {
    const register = vi.fn(async () => ({}));
    Object.defineProperty(navigator, "serviceWorker", {
      value: { register },
      configurable: true,
    });
    try {
      renderWorkspace();
      await waitFor(() =>
        expect(register).toHaveBeenCalledWith("/sw.js", {
          scope: "/rahmeneinsaetze/",
          updateViaCache: "none",
        }),
      );
    } finally {
      Reflect.deleteProperty(navigator, "serviceWorker");
    }
  });

  it("shows the ETB of a closed Rahmeneinsatz read-only", () => {
    renderWorkspace({ status: "closed" });

    expect(within(pane("etb")).queryByLabelText("Neuer Eintrag")).toBeNull();
  });

  it("sends entries waiting on the device to their own ETB, whichever Rahmeneinsatz is open", async () => {
    enqueue({
      journalId: "op-other",
      target: { kind: "einsatz", id: "inc-1" },
      content: { text: "Pegel", sender: null, recipient: null, channel: null },
      device: {
        id: "d-1",
        recordedAt: "2026-12-19T10:00:00.000Z",
        author: "anna",
      },
    });
    const { props } = buildProps();
    render(<SituationWorkspace {...props} />);

    await waitFor(() =>
      expect(props.onSendQueuedEntry).toHaveBeenCalledWith(
        { kind: "einsatz", id: "inc-1" },
        expect.objectContaining({ text: "Pegel" }),
        expect.objectContaining({ id: "d-1", author: "anna" }),
      ),
    );
    act(() => clearOfflineQueue());
  });

  it("reloads a Lageansicht that comes from the offline store, and shows when it was loaded", () => {
    routerRefresh.mockClear();
    renderWorkspace({
      loadedAt: new Date(Date.now() - 3_600_000).toISOString(),
      eventsHook: vi.fn(() => ({ connected: true, connecting: false })),
    });

    expect(routerRefresh).toHaveBeenCalledTimes(1);
    expect(
      within(screen.getByTestId("desktop-header")).getByLabelText(
        /^Live verbunden, zuletzt geladen /,
      ),
    ).toBeInTheDocument();
  });

  it("hands the shell the frame operation, its view links and the live connection", async () => {
    let fire: () => void = () => {};
    const eventsHook = vi.fn((_url: string, onChanged: () => void) => {
      fire = onChanged;
      return { connected: false };
    });
    renderWorkspace({
      frameOperationName: "Cyclassics 2026",
      status: "closed",
      viewLinks: PANEL_CONTENT.viewLinks,
      eventsHook,
    });

    const header = within(screen.getByTestId("desktop-header"));
    expect(
      header.getByRole("heading", { name: "Cyclassics 2026" }),
    ).toBeInTheDocument();
    expect(header.getByText("abgeschlossen")).toBeInTheDocument();
    expect(
      header.getByLabelText(
        "Verbindung getrennt – wird automatisch wiederhergestellt",
        { selector: "button" },
      ),
    ).toBeInTheDocument();
    await headerMenu("desktop-header");
    await chooseMenuItem("Teilen");
    expect(await screen.findByText("Leitstelle")).toBeInTheDocument();

    expect(eventsHook).toHaveBeenCalledWith(
      "/rahmeneinsaetze/op-x/events",
      expect.any(Function),
    );
    routerRefresh.mockClear();
    fire();
    expect(routerRefresh).toHaveBeenCalled();
  });

  it("says the connection is being set up until the live stream stands", () => {
    renderWorkspace({
      eventsHook: vi.fn(() => ({ connected: true, connecting: true })),
    });
    const header = within(screen.getByTestId("desktop-header"));
    expect(header.getByText("Verbindung wird aufgebaut")).toBeInTheDocument();
    expect(header.queryByText(/^Live/)).toBeNull();
  });

  describe("in an Einzeleinsatz", () => {
    it("has no main view „Einsätze“ and offers adding a vehicle to the Einsatz", async () => {
      const { props } = buildProps({ single: true });
      props.vehicles.deployable = [
        {
          id: "v1",
          callSign: "RK 83/1",
          vehicleType: "RTW",
          organizationalUnitName: null,
          deployedIn: [],
          blocked: false,
        },
      ];
      render(<SituationWorkspace {...props} />);

      expect(screen.queryByText("Einsätze")).toBeNull();
      await selectMainView("Fahrzeuge");
      expect(
        within(pane("vehicles")).getByRole("button", {
          name: "Fahrzeug hinzufügen",
        }),
      ).toBeInTheDocument();
    });

    it("hands the shell the kind and „Zum Rahmeneinsatz erweitern“", async () => {
      const onExpand = vi.fn(async () => ({}));
      renderWorkspace({ single: true, onExpand });
      expect(
        within(screen.getByTestId("desktop-header")).getByText("Einzeleinsatz"),
      ).toBeInTheDocument();
      await headerMenu("desktop-header");
      await chooseMenuItem("Zum Rahmeneinsatz erweitern");
      const dialog = await screen.findByRole("dialog", {
        name: "Zum Rahmeneinsatz erweitern",
      });
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Erweitern" }),
      );
      expect(onExpand).toHaveBeenCalled();
    });
  });

  describe("in Vorbereitung", () => {
    it("shows that ETB and Stärkemeldungen begin with „Dienst eröffnen“, while Stellen can be created", async () => {
      renderWorkspace({ status: "planned", ...PANEL_CONTENT });

      expect(pane("etb")).toHaveTextContent(
        "Der Dienst ist in Vorbereitung. Das ETB beginnt mit „Dienst eröffnen“.",
      );
      expect(within(pane("etb")).queryByLabelText("Neuer Eintrag")).toBeNull();
      await selectMainView("Stärke");
      expect(pane("strength")).toHaveTextContent(
        "Stärkemeldungen beginnen mit „Dienst eröffnen“.",
      );
      expect(
        within(pane("strength")).getByRole("button", { name: "+ Stelle" }),
      ).toBeInTheDocument();
      expect(
        within(pane("strength")).queryByRole("region", { name: "Summe" }),
      ).toBeNull();
    });

    it("offers Abschnitte but no Neuer Einsatz", async () => {
      renderWorkspace({ status: "planned" });
      await selectMainView("Einsätze");

      const incidents = within(pane("incidents"));
      expect(
        incidents.getByRole("button", { name: "Abschnitte …" }),
      ).toBeInTheDocument();
      expect(
        incidents.queryByRole("button", { name: "Neuer Einsatz" }),
      ).toBeNull();
      expect(pane("incidents")).toHaveTextContent(
        "Einsätze lassen sich erst nach „Dienst eröffnen“ anlegen.",
      );
    });

    it("lets Admin and Führung deploy vehicles", async () => {
      const { props } = buildProps({ status: "planned" });
      props.vehicles.deployable = [
        {
          id: "v1",
          callSign: "RK 83/1",
          vehicleType: "RTW",
          organizationalUnitName: null,
          deployedIn: [],
          blocked: false,
        },
      ];
      render(<SituationWorkspace {...props} />);
      await selectMainView("Fahrzeuge");
      expect(
        within(pane("vehicles")).getByRole("button", { name: /einsetzen/i }),
      ).toBeInTheDocument();
    });

    it("hands the shell the geplanter Beginn and „Dienst eröffnen“", async () => {
      const onOpenService = vi.fn(async () => ({}));
      renderWorkspace({
        status: "planned",
        plannedStart: "2026-12-05T07:00:00.000Z",
        onOpenService,
      });
      const header = within(screen.getByTestId("desktop-header"));
      expect(header.getByText("in Vorbereitung")).toBeInTheDocument();
      expect(
        header.getByText("Beginn Sa., 05.12.2026, 08:00"),
      ).toBeInTheDocument();
      await headerMenu("desktop-header");
      await chooseMenuItem("Dienst eröffnen");
      const dialog = await screen.findByRole("dialog", {
        name: "Dienst „Hochwasser“ eröffnen",
      });
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Dienst eröffnen" }),
      );
      expect(onOpenService).toHaveBeenCalled();
    });
  });

  describe("its notifications when the Lageansicht is left", () => {
    const failing = (onReloadKml: SituationWorkspaceProps["onReloadKml"]) =>
      buildProps({
        kmlOverlays: [aKmlUrlOverlay],
        onReloadKml,
      }).props;
    const reloadKml = async () => {
      await openPanel("Ebenen");
      await userEvent.click(
        within(mapPanel("Ebenen")).getByRole("button", { name: "Neu laden" }),
      );
    };

    it("are closed", async () => {
      const props = failing(vi.fn(async () => ({ error: "404" })));
      const { rerender } = render(<SituationWorkspace {...props} />);
      await reloadKml();
      expect(await screen.findByRole("alert")).toHaveTextContent("404");

      rerender(<p>Rahmeneinsätze</p>);

      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    });

    it("are not shown for an action that fails afterwards", async () => {
      let fail = (_result: { error: string }) => {};
      const props = failing(
        vi.fn(() => new Promise<{ error: string }>((r) => (fail = r))),
      );
      const { rerender } = render(<SituationWorkspace {...props} />);
      await reloadKml();

      rerender(<p>Rahmeneinsätze</p>);
      fail({ error: "404" });

      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  describe("the main views", () => {
    it("shows only the pane of the chosen main view, starting on the ETB", async () => {
      renderWorkspace();
      expect(pane("etb").style.display).toBe("");
      expect(pane("strength").style.display).toBe("none");

      await selectMainView("Stärke");

      expect(pane("strength").style.display).toBe("");
      expect(pane("etb").style.display).toBe("none");
      expect(pane("map").style.display).toBe("none");
    });

    it("offers the Kurzhilfe for the main views, the current one first and unfolded", async () => {
      renderWorkspace();
      await selectMainView("Stärke");

      expect(await shortHelp()).toEqual([
        "Stärke (offen)",
        "Lagekarte",
        "ETB",
        "Fahrzeuge",
        "Einsätze",
      ]);
    });

    it("shows the vehicles of the Rahmeneinsatz under „Fahrzeuge“, with the Stellen beside them", async () => {
      const { props } = buildProps({
        stations: PANEL_CONTENT.stations,
        symbols: [
          {
            id: "s1",
            lat: 50,
            lng: 8,
            composition: { text: "85-1" },
            positionSource: "manual",
            reportedAt: null,
            traccarDeviceId: null,
          },
        ],
      });
      props.vehicles.vehicles = [
        {
          id: "ov1",
          callSign: "RK 83/1",
          vehicleType: "RTW",
          organizationalUnitName: null,
          crew: { leaders: 0, subLeaders: 1, crew: 2 },
          status: 3,
          statusChangedAt: "2026-11-29T09:15:00Z",
          speechRequest: null,
          mapSymbolId: "s1",
        },
      ];
      render(<SituationWorkspace {...props} />);
      expect(pane("vehicles").style.display).toBe("none");

      await selectMainView("Fahrzeuge");

      expect(pane("vehicles").style.display).toBe("");
      const vehicles = within(pane("vehicles"));
      expect(
        vehicles.getByRole("listitem", { name: "RK 83/1" }),
      ).toHaveTextContent("Kartenzeichen „85-1“");
      expect(
        vehicles.getByRole("region", { name: "Summen" }),
      ).toHaveTextContent(/Stellen: 1 \(/);
      // Manuell verortet: der Live-Punkt ist grau.
      expect(
        within(vehicles.getByRole("listitem", { name: "RK 83/1" })).getByRole(
          "img",
          { name: "ohne Ortung" },
        ),
      ).toBeVisible();
    });

    it("creates a vehicle's Kartenzeichen in the middle of the Rahmeneinsatz's standard view", async () => {
      const { props } = buildProps({
        frameOperationDefaultView: { lat: 53.5, lng: 10, zoom: 14 },
      });
      props.vehicles.vehicles = [
        {
          id: "ov1",
          callSign: "RK 83/1",
          vehicleType: "RTW",
          organizationalUnitName: null,
          crew: { leaders: 0, subLeaders: 1, crew: 2 },
          status: 2,
          statusChangedAt: "2026-11-29T09:15:00Z",
          speechRequest: null,
          mapSymbolId: null,
        },
      ];
      render(<SituationWorkspace {...props} />);
      await selectMainView("Fahrzeuge");
      await userEvent.click(
        within(pane("vehicles")).getByRole("button", {
          name: "Aktionen für RK 83/1",
        }),
      );
      await userEvent.click(
        screen.getByRole("menuitem", { name: "Kartenzeichen anlegen" }),
      );
      expect(props.vehicles.onCreateSymbol).toHaveBeenCalledWith(
        "ov1",
        expect.any(Number),
        expect.any(Number),
      );
    });

    it("puts a new Kartenzeichen of a vehicle beside one already in the middle, not on top of it", async () => {
      const view = { lat: 53.5, lng: 10, zoom: 14 };
      const { props } = buildProps({
        factory: fakeMapAdapterFactory(view).factory,
        frameOperationDefaultView: view,
        symbols: [aSymbol({ id: "s0", lat: 53.5, lng: 10 })],
      });
      props.vehicles.vehicles = [
        {
          id: "ov1",
          callSign: "RK 83/1",
          vehicleType: "RTW",
          organizationalUnitName: null,
          crew: { leaders: 0, subLeaders: 1, crew: 2 },
          status: 2,
          statusChangedAt: "2026-11-29T09:15:00Z",
          speechRequest: null,
          mapSymbolId: null,
        },
      ];
      render(<SituationWorkspace {...props} />);
      await selectMainView("Fahrzeuge");
      await userEvent.click(
        within(pane("vehicles")).getByRole("button", {
          name: "Aktionen für RK 83/1",
        }),
      );
      await userEvent.click(
        screen.getByRole("menuitem", { name: "Kartenzeichen anlegen" }),
      );
      const [, lat, lng] = vi.mocked(props.vehicles.onCreateSymbol).mock
        .calls[0];
      expect(lat).toBeLessThan(53.5);
      expect(lng).toBeCloseTo(10, 6);
    });

    it("offers unlabelled Kartenzeichen for linking told apart by sign and position", async () => {
      const { props } = buildProps({
        symbols: [
          aSymbol({
            id: "a",
            lat: 48.9,
            lng: 9.19,
            composition: { grundzeichen: "taktische-formation" },
          }),
          aSymbol({ id: "b", lat: 48.91, lng: 9.2, composition: {} }),
        ],
      });
      props.vehicles.vehicles = [
        {
          id: "ov1",
          callSign: "RK 83/1",
          vehicleType: "RTW",
          organizationalUnitName: null,
          crew: { leaders: 0, subLeaders: 1, crew: 2 },
          status: 2,
          statusChangedAt: "2026-11-29T09:15:00Z",
          speechRequest: null,
          mapSymbolId: null,
        },
      ];
      render(<SituationWorkspace {...props} />);
      await selectMainView("Fahrzeuge");
      await userEvent.click(
        within(pane("vehicles")).getByRole("button", {
          name: "Aktionen für RK 83/1",
        }),
      );
      await userEvent.click(
        screen.getByRole("menuitem", { name: "Mit Kartenzeichen verknüpfen" }),
      );
      await userEvent.click(
        screen.getByRole("combobox", { name: "Kartenzeichen" }),
      );
      expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
        "Ohne Bezeichnung · Taktische Formation · 48.9000, 9.1900",
        "Ohne Bezeichnung · ohne taktisches Zeichen · 48.9100, 9.2000",
      ]);
    });

    it("shows the ETB and leaves the Lagekarte to CSS in the server-rendered markup", () => {
      const container = document.createElement("div");
      container.innerHTML = renderToString(
        <Providers>
          <SituationWorkspace {...buildProps().props} />
        </Providers>,
      );
      const serverPane = (view: string) =>
        container.querySelector(`[data-view="${view}"]`) as HTMLElement;
      expect(serverPane("etb").style.display).toBe("");
      expect(serverPane("map").style.display).toBe("");
      expect(serverPane("strength").style.display).toBe("none");
      // Hides the map on a phone until the width is known (situation-workspace.css).
      expect(
        serverPane("map").closest('[data-layout="unknown"]'),
      ).not.toBeNull();
    });

    it("keeps a started ETB entry and a half-filled Stärkemeldung across the Lagekarte", async () => {
      renderWorkspace({
        stations: [{ id: "st1", name: "UHSt 3", reports: [] }],
      });
      fireEvent.change(screen.getByLabelText("Neuer Eintrag"), {
        target: { value: "Deich gesichert" },
      });
      await selectMainView("Stärke");
      await userEvent.click(screen.getByRole("button", { name: "UHSt 3" }));
      await userEvent.type(screen.getByRole("textbox", { name: "EK" }), "6");

      await selectMainView("Lagekarte");
      await selectMainView("Stärke");
      expect(screen.getByRole("textbox", { name: "EK" })).toHaveValue("6");
      await selectMainView("ETB");
      expect(screen.getByLabelText("Neuer Eintrag")).toHaveValue(
        "Deich gesichert",
      );
    });

    it("does not recreate the map when switching views or crossing 768 px", async () => {
      const { fireChange } = stubMatchMedia(true);
      const { factory, adapter } = renderWorkspace();

      await selectMainView("Lagekarte");
      await selectMainView("ETB");
      act(() => fireChange(false));
      act(() => fireChange(true));

      expect(factory.create).toHaveBeenCalledTimes(1);
      expect(adapter.destroy).not.toHaveBeenCalled();
    });

    it("switches from the phone bar and the sidebar, each counting new ETB entries", async () => {
      const { props } = buildProps({ journalEntries: [entry()] });
      const { rerender } = render(<SituationWorkspace {...props} />);
      const phoneBar = within(screen.getByRole("contentinfo"));
      const sidebarBar = within(screen.getByRole("main"));

      await userEvent.click(phoneBar.getByRole("button", { name: "Stärke" }));
      expect(
        sidebarBar.getByRole("button", { name: "Stärke" }),
      ).toHaveAttribute("aria-current", "page");
      await userEvent.click(
        sidebarBar.getByRole("button", { name: "Lagekarte" }),
      );
      expect(
        phoneBar.getByRole("button", { name: "Lagekarte" }),
      ).toHaveAttribute("aria-current", "page");

      rerender(
        <SituationWorkspace
          {...props}
          journalEntries={[
            entry(),
            entry({ id: "e2", number: 2, author: "ben" }),
            entry({ id: "e3", number: 3, author: "anna" }),
          ]}
        />,
      );
      for (const bar of [phoneBar, sidebarBar]) {
        expect(bar.getByText("ETB").closest("button")).toHaveAccessibleName(
          "ETB 1 neuer Eintrag",
        );
      }
    });

    it("puts the cursor into Neuer Eintrag when ETB is chosen on the desktop", async () => {
      stubMatchMedia(true);
      renderWorkspace();
      await selectMainView("Lagekarte");

      await selectMainView("ETB");

      expect(screen.getByLabelText("Neuer Eintrag")).toHaveFocus();
    });

    it("shows the latest ETB entry when the ETB is chosen", async () => {
      const scrollIntoView = vi.spyOn(Element.prototype, "scrollIntoView");
      try {
        renderWorkspace();
        await selectMainView("Lagekarte");
        scrollIntoView.mockClear();

        await selectMainView("ETB");

        expect(scrollIntoView).toHaveBeenCalledWith({ block: "end" });
      } finally {
        scrollIntoView.mockRestore();
      }
    });
  });

  describe("the Lagekarte", () => {
    it("is shown on a phone only under Lagekarte, as is the Standard-Ausschnitt festlegen", async () => {
      stubMatchMedia(false);
      renderWorkspace();
      expect(returnButton()).not.toBeVisible();
      expect(
        screen.queryByRole("group", { name: "Kartenpanels", hidden: true }),
      ).toBeNull();
      expect(await defaultViewMenuItem()).toBeDisabled();
      await userEvent.keyboard("{Escape}");

      await selectMainView("Lagekarte");

      expect(returnButton()).toBeVisible();
      expect(await defaultViewMenuItem()).toBeEnabled();
    });

    it("opens, switches and closes map sheets on a phone", async () => {
      stubMatchMedia(false);
      renderWorkspace();
      await selectMainView("Lagekarte");
      expect(anyMapPanel()).toBeNull();

      await openPanel("Bereiche");
      expect(mapPanel("Bereiche")).toBeVisible();
      await userEvent.click(
        within(mapPanel("Bereiche")).getByLabelText("Schließen", {
          selector: "button",
        }),
      );

      expect(anyMapPanel()).toBeNull();
    });

    it("shows Kartenzeichen in the sidebar on the desktop, without Schließen", async () => {
      stubMatchMedia(true);
      renderWorkspace();
      await selectMainView("Lagekarte");

      expect(mapPanel("Kartenzeichen")).toBeVisible();
      expect(
        within(mapPanel("Kartenzeichen")).queryByLabelText("Schließen", {
          selector: "button",
        }),
      ).toBeNull();
    });

    it.each([
      ["closes the sheet on a phone", false],
      ["keeps the panel in the sidebar on the desktop", true],
    ])("%s when editing a Bild-Overlay starts", async (_, desktop) => {
      stubMatchMedia(desktop);
      renderWorkspace({ imageOverlays: [anImageOverlay] });
      await openPanel("Ebenen");

      await userEvent.click(await screen.findByText("Bearbeiten"));

      expect(
        screen.getByRole("toolbar", { name: "Bild-Overlay bearbeiten" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Ebenen" }) !== null).toBe(
        desktop,
      );
    });
  });

  describe("Einsatz hier anlegen", () => {
    const POINT = { lat: 0.01, lng: 0.02 };

    async function clickMap(over: Partial<SituationWorkspaceProps> = {}) {
      const built = renderWorkspace(over);
      await selectMainView("Lagekarte");
      await waitFor(() => expect(built.captured.options).toBeDefined());
      act(() => built.captured.options!.onBareMapClick!(POINT));
      await waitFor(() => expect(built.drawn.location).not.toBeNull());
      return built;
    }

    it("opens „Neuer Einsatz“ at the clicked point and puts the Einsatzstelle exactly there", async () => {
      const { props, drawn } = await clickMap();

      await userEvent.click(
        within(drawn.location!.content).getByRole("button", {
          name: "Einsatz hier anlegen",
        }),
      );

      const dialog = await screen.findByRole("dialog", {
        name: "Neuer Einsatz",
      });
      expect(drawn.location).toBeNull();
      expect(within(dialog).getByLabelText("Ort")).toHaveValue(
        "0.01000, 0.02000",
      );
      await userEvent.type(
        within(dialog).getByLabelText(/Bezeichnung/),
        "Läufer",
      );
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Einsatz eröffnen" }),
      );

      expect(props.incidents.onCreate).toHaveBeenCalledWith(
        expect.objectContaining({ address: "0.01000, 0.02000", site: POINT }),
      );
      expect(props.onGeocode).not.toHaveBeenCalled();
    });

    it.each<[string, Partial<SituationWorkspaceProps>]>([
      ["in a Rahmeneinsatz in Vorbereitung", { status: "planned" }],
      ["in a closed Rahmeneinsatz", { status: "closed" }],
      ["for an Einzeleinsatz", { single: true }],
    ])("is not offered %s", async (_, over) => {
      const { drawn } = await clickMap(over);
      expect(
        within(drawn.location!.content).queryByRole("button", {
          name: "Einsatz hier anlegen",
        }),
      ).toBeNull();
    });
  });

  describe("Mehrfensterbetrieb (Spezifikation 17)", () => {
    type Built = ReturnType<typeof buildProps>;

    /**
     * „Neuer Einsatz“ mit Ort aus der Karte ausfüllen und eröffnen: als
     * Dialog, im Raster des Hauptfensters in der Einsatzmaske.
     */
    async function submitNewIncident(role: "dialog" | "region" = "dialog") {
      const dialog = await screen.findByRole(role, {
        name: "Neuer Einsatz",
      });
      await userEvent.type(
        within(dialog).getByLabelText(/Bezeichnung/),
        "Läufer",
      );
      await userEvent.click(
        within(dialog).getByRole("button", { name: "Einsatz eröffnen" }),
      );
    }

    /** „Einsatz hier anlegen“ an `point` auf der eigenen Karte, dann eröffnen. */
    async function createIncidentAt(
      built: Built,
      point: { lat: number; lng: number },
    ) {
      await waitFor(() => expect(built.captured.options).toBeDefined());
      act(() => built.captured.options!.onBareMapClick!(point));
      await waitFor(() => expect(built.drawn.location).not.toBeNull());
      await userEvent.click(
        within(built.drawn.location!.content).getByRole("button", {
          name: "Einsatz hier anlegen",
        }),
      );
      await submitNewIncident();
    }

    /** Das andere Fenster dieses Rechners, wie es über den Kanal spricht. */
    function otherWindow(role: "main" | "map", frameOperationId = "op-x") {
      const received: unknown[] = [];
      const channel = new BroadcastChannel(CHANNEL_NAME);
      channel.addEventListener("message", (e) => received.push(e.data));
      const link = openWindowLink({ role, frameOperationId, channel });
      return { link, received };
    }

    it("shows only the map with its panel in the map window, without the main views and without „Karte“", async () => {
      stubMatchMedia(true);
      renderWorkspace({ windowRole: "map" });

      expect(pane("map")).toBeInTheDocument();
      expect(mapPanel("Kartenzeichen")).toBeVisible();
      expect(pane("etb")).toBeNull();
      expect(pane("incidents")).toBeNull();
      expect(screen.queryByRole("button", { name: "ETB" })).toBeNull();
      expect(
        within(screen.getByTestId("desktop-header")).queryByRole("button", {
          name: "Karte",
        }),
      ).toBeNull();
    });

    it("opens the map window from „Karte“ in the main window, only on click", async () => {
      stubMatchMedia(true);
      const created = { location: { href: "about:blank" }, focus: vi.fn() };
      const open = vi.fn(() => created);
      vi.stubGlobal("open", open);
      renderWorkspace();
      expect(open).not.toHaveBeenCalled();

      await userEvent.click(
        within(screen.getByTestId("desktop-header")).getByRole("button", {
          name: "Karte",
        }),
      );

      expect(open).toHaveBeenCalledWith("", "einsatz-karte");
      expect(created.location.href).toBe("/rahmeneinsaetze/op-x/karte");
    });

    it("opens the Dashboard-Fenster from „Dashboard“ in the main window, only on click", async () => {
      stubMatchMedia(true);
      const created = { location: { href: "about:blank" }, focus: vi.fn() };
      const open = vi.fn(() => created);
      vi.stubGlobal("open", open);
      renderWorkspace();
      expect(open).not.toHaveBeenCalled();

      await userEvent.click(
        within(screen.getByTestId("desktop-header")).getByRole("button", {
          name: "Dashboard",
        }),
      );

      expect(open).toHaveBeenCalledWith("", "einsatz-dashboard");
      expect(created.location.href).toBe("/rahmeneinsaetze/op-x/dashboard");
    });

    it("offers no „Dashboard“ in the map window", () => {
      stubMatchMedia(true);
      renderWorkspace({ windowRole: "map" });
      expect(
        within(screen.getByTestId("desktop-header")).queryByRole("button", {
          name: "Dashboard",
        }),
      ).toBeNull();
    });

    it("hides its own map and „Lagekarte“ in the main window while a map window is open", async () => {
      stubMatchMedia(true);
      renderWorkspace();
      expect(pane("map")).toBeInTheDocument();

      const map = otherWindow("map");

      await waitFor(() => expect(pane("map")).toBeNull());
      expect(screen.queryByRole("button", { name: "Lagekarte" })).toBeNull();
      expect(pane("etb")).toBeVisible();
      map.link.close();
    });

    it("keeps its map on a phone even with a map window", async () => {
      stubMatchMedia(false);
      renderWorkspace();
      const map = otherWindow("map");
      await waitFor(() => expect(map.link.peer().open).toBe(true));

      expect(pane("map")).toBeInTheDocument();
      map.link.close();
    });

    it("opens „Neuer Einsatz“ in the Einsatzmaske of the main window when the map window asks for an Einsatz there", async () => {
      stubMatchMedia(true);
      renderWorkspace();
      const map = otherWindow("map");
      await waitFor(() => expect(pane("map")).toBeNull());

      act(() =>
        map.link.send({
          kind: "create-incident-at",
          frameOperationId: "op-x",
          lat: 0.01,
          lng: 0.02,
        }),
      );

      const form = await screen.findByRole("region", {
        name: "Neuer Einsatz",
      });
      expect(within(form).getByLabelText("Ort")).toHaveValue(
        "0.01000, 0.02000",
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      map.link.close();
    });

    it("sends „Einsatz hier anlegen“ from the map window to the main window", async () => {
      stubMatchMedia(true);
      const main = otherWindow("main");
      const built = renderWorkspace({ windowRole: "map" });
      await waitFor(() => expect(main.link.peer().open).toBe(true));
      await waitFor(() => expect(built.captured.options).toBeDefined());
      act(() =>
        built.captured.options!.onBareMapClick!({ lat: 0.01, lng: 0.02 }),
      );
      await waitFor(() => expect(built.drawn.location).not.toBeNull());

      await userEvent.click(
        within(built.drawn.location!.content).getByRole("button", {
          name: "Einsatz hier anlegen",
        }),
      );

      await waitFor(() =>
        expect(main.received).toContainEqual({
          kind: "create-incident-at",
          frameOperationId: "op-x",
          lat: 0.01,
          lng: 0.02,
        }),
      );
      expect(
        screen.queryByRole("dialog", { name: "Neuer Einsatz" }),
      ).toBeNull();
      main.link.close();
    });

    it("says so in the map window when there is no main window to send to", async () => {
      stubMatchMedia(true);
      const built = renderWorkspace({ windowRole: "map" });
      await waitFor(() => expect(built.captured.options).toBeDefined());
      act(() =>
        built.captured.options!.onBareMapClick!({ lat: 0.01, lng: 0.02 }),
      );
      await waitFor(() => expect(built.drawn.location).not.toBeNull());

      await userEvent.click(
        within(built.drawn.location!.content).getByRole("button", {
          name: "Einsatz hier anlegen",
        }),
      );

      expect(await screen.findByText(NO_MAIN_WINDOW)).toBeInTheDocument();
    });

    it("brings the Einsatzstelle of an Einsatz opened in the main window into view in the map window", async () => {
      stubMatchMedia(true);
      const { props } = buildProps({
        symbols: [aSymbol({ id: "s1", lat: 48.98, lng: 9.29 })],
      });
      props.incidents.incidents = [
        {
          id: "i1",
          number: 1,
          title: "Läufer km 23",
          keyword: null,
          address: null,
          mapSymbolId: "s1",
          sectionId: null,
          reporter: null,
          reportedAt: "2026-11-30T10:00:00.000Z",
          openedAt: "2026-11-30T10:00:00.000Z",
          closedAt: null,
          closed: false,
          entries: [],
        },
      ];
      render(<SituationWorkspace {...props} />);
      const map = otherWindow("map");
      await waitFor(() => expect(pane("map")).toBeNull());

      await userEvent.click(
        within(pane("incidents")).getByRole("button", { name: /^E 1 / }),
      );

      await waitFor(() =>
        expect(map.received).toContainEqual({
          kind: "show",
          frameOperationId: "op-x",
          lat: 48.98,
          lng: 9.29,
        }),
      );
      map.link.close();
    });

    it("jumps in the map window to what the main window shows", async () => {
      stubMatchMedia(true);
      const built = renderWorkspace({ windowRole: "map" });
      const main = otherWindow("main");
      await waitFor(() => expect(built.captured.options).toBeDefined());

      act(() =>
        main.link.send({
          kind: "show",
          frameOperationId: "op-x",
          lat: 48.98,
          lng: 9.29,
        }),
      );

      await waitFor(() =>
        expect(built.adapter.setView).toHaveBeenCalledWith(
          expect.objectContaining({ lat: 48.98, lng: 9.29 }),
        ),
      );
      main.link.close();
    });

    it("jumps the own map to a new Einsatzstelle created here", async () => {
      stubMatchMedia(true);
      const built = renderWorkspace();
      await createIncidentAt(built, { lat: 48.98, lng: 9.29 });

      await waitFor(() =>
        expect(built.adapter.setView).toHaveBeenCalledWith(
          expect.objectContaining({ lat: 48.98, lng: 9.29 }),
        ),
      );
    });

    it("sends a new Einsatzstelle created here to the map window of this computer", async () => {
      stubMatchMedia(true);
      const built = renderWorkspace();
      const map = otherWindow("map");
      await waitFor(() => expect(pane("map")).toBeNull());
      act(() =>
        map.link.send({
          kind: "create-incident-at",
          frameOperationId: "op-x",
          lat: 48.98,
          lng: 9.29,
        }),
      );
      await submitNewIncident("region");

      expect(built.props.incidents.onCreate).toHaveBeenCalled();
      await waitFor(() =>
        expect(map.received).toContainEqual({
          kind: "show",
          frameOperationId: "op-x",
          lat: 48.98,
          lng: 9.29,
        }),
      );
      map.link.close();
    });

    it("does not jump when creating the Einsatz failed", async () => {
      stubMatchMedia(true);
      const built = buildProps();
      built.props.incidents.onCreate = vi.fn(async () => ({ error: "Nein." }));
      render(<SituationWorkspace {...built.props} />);

      await createIncidentAt(built, { lat: 48.98, lng: 9.29 });

      expect(built.adapter.setView).not.toHaveBeenCalledWith(
        expect.objectContaining({ lat: 48.98, lng: 9.29 }),
      );
    });

    it("stays where it is with the lock closed, and jumps again when opened", async () => {
      stubMatchMedia(true);
      const built = renderWorkspace({ windowRole: "map" });
      const main = otherWindow("main");
      await waitFor(() => expect(built.captured.options).toBeDefined());
      await userEvent.click(
        screen.getByRole("button", { name: "Karte sperren" }),
      );
      built.adapter.setView.mockClear();

      const show = (lat: number) =>
        act(() =>
          main.link.send({
            kind: "show",
            frameOperationId: "op-x",
            lat,
            lng: 9.29,
          }),
        );
      show(48.98);
      await act(() => new Promise((r) => setTimeout(r, 20)));
      expect(built.adapter.setView).not.toHaveBeenCalled();

      await userEvent.click(
        screen.getByRole("button", { name: "Karte entsperren" }),
      );
      show(48.97);
      await waitFor(() =>
        expect(built.adapter.setView).toHaveBeenCalledWith(
          expect.objectContaining({ lat: 48.97 }),
        ),
      );
      main.link.close();
    });

    it("waits with a jump while a Kartenzeichen is being placed", async () => {
      stubMatchMedia(true);
      const built = renderWorkspace({ windowRole: "map" });
      const main = otherWindow("main");
      await waitFor(() => expect(built.captured.options).toBeDefined());
      const quick = within(mapPanel("Kartenzeichen")).getByRole("button", {
        name: "KTW",
      });
      await userEvent.click(quick);
      built.adapter.setView.mockClear();

      act(() =>
        main.link.send({
          kind: "show",
          frameOperationId: "op-x",
          lat: 48.98,
          lng: 9.29,
        }),
      );
      await act(() => new Promise((r) => setTimeout(r, 20)));
      expect(built.adapter.setView).not.toHaveBeenCalled();

      await userEvent.click(quick);
      await waitFor(() =>
        expect(built.adapter.setView).toHaveBeenCalledWith(
          expect.objectContaining({ lat: 48.98, lng: 9.29 }),
        ),
      );
      main.link.close();
    });

    it("covers the map window when it has no main window", async () => {
      stubMatchMedia(true);
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        renderWorkspace({ windowRole: "map" });
        expect(
          screen.queryByRole("dialog", { name: "Kein Hauptfenster" }),
        ).toBeNull();

        await act(() => vi.advanceTimersByTimeAsync(ALONE_AFTER_MS));

        expect(
          screen.getByRole("dialog", { name: "Kein Hauptfenster" }),
        ).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });

    it("asks before the main window of a running Rahmeneinsatz is closed or reloaded", () => {
      renderWorkspace();
      const leave = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(leave);
      expect(leave.defaultPrevented).toBe(true);
    });

    it("lets the map window and a closed Rahmeneinsatz go without asking", () => {
      const map = buildProps({ windowRole: "map" });
      const { unmount } = render(<SituationWorkspace {...map.props} />);
      const fromMap = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(fromMap);
      expect(fromMap.defaultPrevented).toBe(false);
      unmount();

      renderWorkspace({ status: "closed" });
      const fromClosed = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(fromClosed);
      expect(fromClosed.defaultPrevented).toBe(false);
    });

    it("follows the main window to another Rahmeneinsatz", async () => {
      stubMatchMedia(true);
      renderWorkspace({ windowRole: "map" });
      const replace = vi.mocked(routerReplace);
      replace.mockClear();

      const main = otherWindow("main", "op-y");

      await waitFor(() =>
        expect(replace).toHaveBeenCalledWith("/rahmeneinsaetze/op-y/karte"),
      );
      main.link.close();
    });
  });

  describe("Raster im Hauptfenster (Spezifikation 18)", () => {
    const anIncident = {
      id: "i1",
      number: 1,
      title: "Läufer km 23",
      keyword: null,
      address: null,
      mapSymbolId: null,
      sectionId: null,
      reporter: null,
      reportedAt: "2026-11-30T10:00:00.000Z",
      openedAt: "2026-11-30T10:00:00.000Z",
      closedAt: null,
      closed: false,
      entries: [],
    };

    /** Das Hauptfenster mit offenem Kartenfenster daneben. */
    async function renderBesideMapWindow(
      over: Partial<SituationWorkspaceProps> = {},
    ) {
      stubMatchMedia(true);
      const { props } = buildProps(over);
      props.incidents.incidents = [anIncident];
      props.vehicles.vehicles = [
        {
          id: "v1",
          callSign: "RK 83/1",
          vehicleType: "RTW",
          organizationalUnitName: null,
          crew: { leaders: 0, subLeaders: 1, crew: 2 },
          status: 2,
          statusChangedAt: "2026-11-30T10:00:00.000Z",
          speechRequest: null,
          mapSymbolId: null,
          incidentId: null,
        },
      ];
      render(<SituationWorkspace {...props} />);
      const channel = new BroadcastChannel(CHANNEL_NAME);
      const map = openWindowLink({
        role: "map",
        frameOperationId: "op-x",
        channel,
      });
      await waitFor(() => expect(pane("map")).toBeNull());
      return Object.assign(map, { props });
    }

    const mask = () =>
      document.querySelector('[data-view="mask"]') as HTMLElement;

    it("shows Einsatzmaske, Fahrzeuge, ETB and the Einsätze side by side while a map window is open", async () => {
      const map = await renderBesideMapWindow();

      expect(
        within(mask()).getByRole("region", { name: "Rahmeneinsatz" }),
      ).toBeVisible();
      expect(pane("vehicles")).toBeVisible();
      expect(pane("etb")).toBeVisible();
      expect(pane("incidents")).toBeVisible();
      expect(
        within(pane("incidents")).getByRole("button", { name: /^E 1 / }),
      ).toBeVisible();
      map.close();
    });

    it("switches the right column between ETB and Stärke and offers no other view there", async () => {
      const map = await renderBesideMapWindow();

      expect(
        screen
          .getAllByRole("button", { name: /^(ETB|Stärke|Fahrzeuge|Einsätze)$/ })
          .map((b) => b.textContent),
      ).toEqual(["ETB", "Stärke"]);
      await selectMainView("Stärke");

      expect(pane("strength")).toBeVisible();
      expect(pane("etb")).not.toBeVisible();
      expect(pane("vehicles")).toBeVisible();
      map.close();
    });

    it("opens a chosen Einsatz in the Einsatzmaske and returns to the Rahmeneinsatz", async () => {
      const map = await renderBesideMapWindow();

      await userEvent.click(
        within(pane("incidents")).getByRole("button", { name: /^E 1 / }),
      );

      expect(
        within(mask()).getByRole("region", { name: "E 1 Läufer km 23" }),
      ).toBeVisible();
      expect(pane("incidents")).toBeVisible();
      await userEvent.click(
        within(mask()).getByRole("button", { name: "Rahmeneinsatz" }),
      );
      expect(
        within(mask()).getByRole("region", { name: "Rahmeneinsatz" }),
      ).toBeVisible();
      map.close();
    });

    it("creates a new Einsatz from the Einsatzmaske", async () => {
      const map = await renderBesideMapWindow();

      await userEvent.click(
        within(mask()).getByRole("button", { name: "Neuer Einsatz" }),
      );
      const form = within(mask()).getByRole("region", {
        name: "Neuer Einsatz",
      });
      await userEvent.type(within(form).getByLabelText(/Bezeichnung/), "Sturz");
      await userEvent.click(
        within(form).getByRole("button", { name: "Einsatz eröffnen" }),
      );

      expect(
        within(mask()).getByRole("region", { name: "Rahmeneinsatz" }),
      ).toBeVisible();
      expect(map.props.incidents.onCreate).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Sturz" }),
      );
      map.close();
    });

    it("assigns a vehicle dragged from the Rahmeneinsatz onto the chosen Einsatz", async () => {
      const map = await renderBesideMapWindow();
      const dispatch = (name: string) =>
        within(pane("vehicles")).getByRole("region", { name });
      expect(dispatch("Aktueller Einsatz")).toHaveTextContent(
        "Einsatz in der Einsatzleiste wählen.",
      );

      await userEvent.click(
        within(pane("incidents")).getByRole("button", { name: /^E 1 / }),
      );
      const transfer = dataTransfer();
      fireEvent.dragStart(
        within(dispatch("Rahmeneinsatz")).getByRole("listitem", {
          name: "RK 83/1",
        }),
        { dataTransfer: transfer },
      );
      fireEvent.dragOver(dispatch("Aktueller Einsatz"), {
        dataTransfer: transfer,
      });
      fireEvent.drop(dispatch("Aktueller Einsatz"), { dataTransfer: transfer });

      await waitFor(() =>
        expect(map.props.incidents.onAssign).toHaveBeenCalledWith("v1", "i1"),
      );
      map.close();
    });

    it("assigns a vehicle dropped onto an Einsatz in the Einsatzleiste", async () => {
      const map = await renderBesideMapWindow();
      const transfer = dataTransfer();
      fireEvent.dragStart(
        within(pane("vehicles")).getByRole("listitem", { name: "RK 83/1" }),
        { dataTransfer: transfer },
      );
      const row = within(pane("incidents"))
        .getByRole("button", { name: /^E 1 / })
        .closest("li") as HTMLElement;
      fireEvent.dragOver(row, { dataTransfer: transfer });
      fireEvent.drop(row, { dataTransfer: transfer });

      await waitFor(() =>
        expect(map.props.incidents.onAssign).toHaveBeenCalledWith("v1", "i1"),
      );
      map.close();
    });

    it("explains the Aufteilung first in the Kurzhilfe", async () => {
      const map = await renderBesideMapWindow();

      expect(await shortHelp()).toEqual([
        "Aufteilung (offen)",
        "ETB",
        "Stärke",
        "Fahrzeuge",
        "Einsätze",
      ]);
      map.close();
    });

    it("offers the tab Bereitstellung only while there is a Bereitstellungsraum", async () => {
      const map = await renderBesideMapWindow();
      expect(
        screen.queryByRole("button", { name: "Bereitstellung" }),
      ).toBeNull();
      map.close();
    });

    it("shows the Bereitstellungsräume in their tab", async () => {
      const map = await renderBesideMapWindow({
        staging: {
          rooms: [{ id: "r1", name: "BR Nord" }],
          stays: [],
          vehicleTypes: [],
          knownVehicles: [],
          organizationalUnitNames: [],
          onAccept: vi.fn(async () => ({})),
          onDepart: vi.fn(async () => ({})),
        },
      });

      await userEvent.click(
        screen.getByRole("button", { name: "Bereitstellung" }),
      );

      expect(pane("staging")).toBeVisible();
      expect(
        within(pane("staging")).getByRole("region", { name: "BR Nord" }),
      ).toHaveTextContent("0 Fahrzeuge im Raum");
      expect(pane("etb")).not.toBeVisible();
      map.close();
    });

    it("keeps the single views without a map window", () => {
      stubMatchMedia(true);
      renderWorkspace();

      expect(mask()).toBeNull();
      expect(
        screen.getAllByRole("button", { name: "Einsätze" })[0],
      ).toBeVisible();
    });

    it("keeps the single views in an Einzeleinsatz even with a map window", async () => {
      stubMatchMedia(true);
      renderWorkspace({ single: true });
      const channel = new BroadcastChannel(CHANNEL_NAME);
      const map = openWindowLink({
        role: "map",
        frameOperationId: "op-x",
        channel,
      });
      await waitFor(() => expect(pane("map")).toBeNull());

      expect(mask()).toBeNull();
      expect(
        screen.getAllByRole("button", { name: "Fahrzeuge" })[0],
      ).toBeVisible();
      map.close();
    });
  });

  describe("Standard-Ausschnitt festlegen", () => {
    it("saves the current map view as the default", async () => {
      const onSetDefaultView = vi.fn(async () => ({}));
      const { adapter, captured } = renderWorkspace({ onSetDefaultView });
      await selectMainView("Lagekarte");
      await waitFor(() => expect(captured.options).toBeDefined());
      adapter.getView = () => ({ lat: 53.5, lng: 9.9, zoom: 14 });

      await setDefaultView();

      expect(onSetDefaultView).toHaveBeenCalledWith({
        lat: 53.5,
        lng: 9.9,
        zoom: 14,
      });
    });

    it("saves nothing and asks to try again before the map has loaded", async () => {
      // Der echte Leaflet-Adapter wird dynamisch geladen; hängt das Laden, gibt es
      // noch keine Karte und damit keinen Ausschnitt.
      vi.doMock("./leaflet-adapter", () => new Promise(() => {}));
      try {
        const onSetDefaultView = vi.fn(async () => ({}));
        renderWorkspace({ onSetDefaultView, factory: undefined });
        await selectMainView("Lagekarte");

        const dialog = await setDefaultView();

        expect(within(dialog).getByRole("alert")).toHaveTextContent(
          "Die Karte lädt noch. Bitte erneut versuchen.",
        );
        expect(onSetDefaultView).not.toHaveBeenCalled();
      } finally {
        vi.doUnmock("./leaflet-adapter");
      }
    });
  });

  it("hands the map its uploads to the Rahmeneinsatz's routes", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    renderWorkspace();
    await openPanel("Ebenen");

    await userEvent.upload(
      screen.getByLabelText("KML-/KMZ-Datei einbinden"),
      new File(["<kml/>"], "abschnitte.kml"),
    );

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/rahmeneinsaetze/op-x/kml",
        expect.objectContaining({ method: "POST" }),
      ),
    );
  });

  it.each<[keyof SituationWorkspaceProps, () => Promise<void>, unknown[]]>([
    [
      "onAddJournalEntry",
      addJournalEntry,
      [
        expect.objectContaining({ text: "Deich", sender: "EAL" }),
        // Gerätedaten des Offline-Modus, unter dem angemeldeten Namen.
        expect.objectContaining({ recordedAt: null, author: "anna" }),
      ],
    ],
    [
      "onCorrectJournalEntry",
      correctJournalEntry,
      ["e1", expect.objectContaining({ text: "Deich hält" })],
    ],
    ["onAnnulJournalEntry", annulJournalEntry, ["e1"]],
    ["onCreateStation", createStation, ["Ziel", "stelle"]],
    ["onRenameStation", renameStation, ["st1", "UHSt 3 Nord"]],
    [
      "onRecordStrengthReport",
      recordStrengthReport,
      ["st1", expect.objectContaining({ crew: 6 })],
    ],
    ["onReportTotalStrength", reportTotalStrength, []],
    [
      "onCorrectStrengthReport",
      correctStrengthReport,
      ["r1", "st1", expect.objectContaining({ crew: 6 })],
    ],
    ["onAnnulStrengthReport", annulStrengthReport, ["r1"]],
    ["onCreateViewLink", createViewLink, ["Lagezentrum", 168]],
    ["onRevokeViewLink", revokeViewLink, ["1"]],
  ])("passes %s on to its panel", async (handler, perform, args) => {
    const spy = vi.fn(async () => ({}));
    renderWorkspace({ ...PANEL_CONTENT, [handler]: spy });

    await perform();

    await waitFor(() => expect(spy).toHaveBeenCalledWith(...args));
  });

  it("links a Bereitstellungsraum with a Kartenzeichen of the map", async () => {
    const onLinkStationSymbol = vi.fn(async () => ({}));
    renderWorkspace({
      stations: [
        {
          id: "br1",
          name: "BR Nord",
          kind: "bereitstellungsraum",
          reports: [],
        },
      ],
      symbols: [
        aSymbol({
          id: "sy1",
          composition: { grundzeichen: "stelle", text: "BR N" },
        }),
        aSymbol({
          id: "sy2",
          composition: { grundzeichen: "anlass", text: "E 1" },
          incident: {
            number: 1,
            title: "Sturz",
            closed: false,
            assigned: false,
            ownsSite: true,
            callSigns: [],
          },
        }),
        aSymbol({
          id: "sy3",
          composition: { grundzeichen: "stelle", text: "RTW 1" },
          vehicle: { status: 2, speechRequest: null },
        }),
      ],
      onLinkStationSymbol,
    });
    await selectMainView("Stärke");

    await userEvent.click(
      screen.getByRole("button", { name: "Kartenzeichen von BR Nord ändern" }),
    );
    await userEvent.click(
      screen.getByRole("combobox", { name: "Kartenzeichen" }),
    );
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent),
    ).toEqual(["BR N"]);
    await userEvent.click(await screen.findByRole("option", { name: "BR N" }));
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));

    await waitFor(() =>
      expect(onLinkStationSymbol).toHaveBeenCalledWith("br1", "sy1"),
    );
  });

  it("grays a Traccar symbol and marks a Stärkemeldung going stale while the view stays open", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const minutesAgo = (minutes: number) =>
        new Date(Date.now() - minutes * 60_000);
      const { adapter } = renderWorkspace({
        symbols: [
          aSymbol({
            id: "dev",
            positionSource: "traccar",
            reportedAt: minutesAgo(1),
          }),
        ],
        stations: [
          {
            id: "st1",
            name: "UHSt 3",
            reports: [report({ reportedAt: minutesAgo(58).toISOString() })],
          },
        ],
      });
      await selectMainView("Stärke");
      const lastMarker = () =>
        adapter.setMarker.mock.calls
          .filter((call) => call[0] === "dev")
          .at(-1)?.[1] as MarkerSpec | undefined;
      await vi.waitFor(() => expect(lastMarker()).toBeDefined());
      expect(lastMarker()?.opacity ?? 1).toBe(1);
      const oldest = () => screen.getByText(/^älteste Meldung/);
      expect(oldest()).not.toHaveAttribute("data-stale");

      await act(() => vi.advanceTimersByTimeAsync(4 * 60_000));

      expect(lastMarker()?.opacity).toBeLessThan(1);
      expect(oldest()).toHaveAttribute("data-stale");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows open Einsatzstellen with their Einsatz and leaves the own ones of closed Einsätze off the map", async () => {
    const incident = {
      number: 1,
      title: "Verletzter Läufer",
      callSigns: ["RK 83/1"],
      assigned: true,
      closed: false,
      ownsSite: true,
    };
    const { adapter } = renderWorkspace({
      symbols: [
        aSymbol({
          id: "open",
          composition: { grundzeichen: "anlass", text: "E 1" },
          incident,
        }),
        aSymbol({
          id: "closed",
          composition: { grundzeichen: "anlass", text: "E 2" },
          incident: { ...incident, number: 2, closed: true },
        }),
      ],
    });
    await vi.waitFor(() =>
      expect(adapter.setMarker).toHaveBeenCalledWith(
        "open",
        expect.objectContaining({
          label: "E 1 Verletzter Läufer",
          detail: "RK 83/1",
        }),
      ),
    );
    expect(adapter.setMarker.mock.calls.map((c) => c[0])).not.toContain(
      "closed",
    );
  });

  describe("the Einsätze", () => {
    const anIncident = {
      id: "i1",
      number: 1,
      title: "Verletzter Läufer",
      keyword: null,
      address: null,
      mapSymbolId: null,
      sectionId: null,
      reporter: null,
      reportedAt: "2026-11-29T13:05:00.000Z",
      openedAt: "2026-11-29T13:05:00.000Z",
      closedAt: null,
      closed: false,
      entries: [],
    };

    /** Öffnet das Formular „Neuer Einsatz“ mit Bezeichnung und Ort. */
    async function newIncidentForm(address: string) {
      await selectMainView("Einsätze");
      await userEvent.click(
        within(pane("incidents")).getByRole("button", {
          name: "Neuer Einsatz",
        }),
      );
      const dialog = await screen.findByRole("dialog", {
        name: "Neuer Einsatz",
      });
      await userEvent.type(
        within(dialog).getByLabelText(/Bezeichnung/),
        "Läufer",
      );
      await userEvent.type(within(dialog).getByLabelText("Ort"), address);
      return dialog;
    }
    const open = (dialog: HTMLElement) =>
      userEvent.click(
        within(dialog).getByRole("button", { name: "Einsatz eröffnen" }),
      );

    it("puts a new Einsatzstelle in the middle of the map and searches nothing without „Auf Karte suchen“", async () => {
      const { props } = buildProps();
      render(<SituationWorkspace {...props} />);
      const dialog = await newIncidentForm("Hauptstraße 23");
      await userEvent.click(
        within(dialog).getByRole("combobox", {
          name: "Einsatzstelle auf der Karte",
        }),
      );
      await userEvent.click(
        screen.getByRole("option", {
          name: "Neues Zeichen in der Kartenmitte",
        }),
      );

      await open(dialog);

      expect(props.onGeocode).not.toHaveBeenCalled();
      expect(props.incidents.onCreate).toHaveBeenCalledWith(
        expect.objectContaining({ site: { lat: 0, lng: 0 } }),
      );
    });

    it("searches near the map centre on request and takes the first hit within 25 km exactly, even on another Kartenzeichen", async () => {
      const { props } = buildProps({
        // Ein Kartenzeichen genau dort: kein Versatz zur Seite.
        symbols: [aSymbol({ id: "da", lat: 0.05, lng: 0.05 })],
        onGeocode: vi.fn(async () => [
          { label: "Hauptstraße 23, weit weg", lat: 1, lng: 1 },
          { label: "Hauptstraße 23, nah", lat: 0.05, lng: 0.05 },
        ]),
      });
      render(<SituationWorkspace {...props} />);
      const dialog = await newIncidentForm("Hauptstraße 23");

      await userEvent.click(
        within(dialog).getByRole("button", { name: "Auf Karte suchen" }),
      );
      expect(
        await within(dialog).findByText("Gefunden: Hauptstraße 23, nah"),
      ).toBeVisible();
      await open(dialog);

      expect(props.onGeocode).toHaveBeenCalledWith("Hauptstraße 23", {
        lat: 0,
        lng: 0,
      });
      expect(props.incidents.onCreate).toHaveBeenCalledWith(
        expect.objectContaining({ site: { lat: 0.05, lng: 0.05 } }),
      );
    });

    it.each([
      [
        "finds only hits farther than 25 km",
        vi.fn(async () => [{ label: "Weit", lat: 1, lng: 1 }]),
      ],
      ["finds nothing", vi.fn(async () => [])],
      [
        "fails",
        vi.fn(async () => {
          throw new Error("Photon nicht erreichbar");
        }),
      ],
    ])("says so in the form when the search %s", async (_, onGeocode) => {
      const { props } = buildProps({ onGeocode });
      render(<SituationWorkspace {...props} />);
      const dialog = await newIncidentForm("Nirgendwo 1");

      await userEvent.click(
        within(dialog).getByRole("button", { name: "Auf Karte suchen" }),
      );

      expect(
        await within(dialog).findByText(
          "„Nirgendwo 1“ nicht im Umkreis von 25 km um die Kartenmitte gefunden.",
        ),
      ).toBeVisible();
      expect(
        within(dialog).getByRole("combobox", {
          name: "Einsatzstelle auf der Karte",
        }),
      ).toHaveValue("Keine");
    });

    it("resolves a What3Words address over the services of the map, only on request", async () => {
      const positionOf = vi.fn(async () => ({
        words: "gefüllt.kleiner.nachmittag",
        nearestPlace: "Hamburg",
        lat: 0.01,
        lng: 0.02,
      }));
      const nearestAddress = vi.fn(async () => ({
        label: "Plan 1, 20095 Hamburg",
        lat: 0.01,
        lng: 0.02,
      }));
      const { props } = buildProps({
        locationServices: {
          what3words: { positionOf, wordsAt: vi.fn() },
          nearestAddress,
        },
      });
      render(<SituationWorkspace {...props} />);
      const dialog = await newIncidentForm("///gefüllt.kleiner.nachmittag");
      expect(positionOf).not.toHaveBeenCalled();

      await userEvent.click(
        within(dialog).getByRole("button", { name: "Auf Karte suchen" }),
      );
      await within(dialog).findByText(
        "What3Words: ///gefüllt.kleiner.nachmittag",
      );
      await open(dialog);

      expect(positionOf).toHaveBeenCalledWith("///gefüllt.kleiner.nachmittag");
      expect(nearestAddress).toHaveBeenCalledWith({ lat: 0.01, lng: 0.02 });
      expect(props.onGeocode).not.toHaveBeenCalled();
      expect(props.incidents.onCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          address: "Plan 1, 20095 Hamburg (///gefüllt.kleiner.nachmittag)",
          site: { lat: 0.01, lng: 0.02 },
        }),
      );
    });

    it("says that What3Words is not set up, without asking", async () => {
      const { props } = buildProps();
      render(<SituationWorkspace {...props} />);
      const dialog = await newIncidentForm("///gefüllt.kleiner.nachmittag");

      await userEvent.click(
        within(dialog).getByRole("button", { name: "Auf Karte suchen" }),
      );

      expect(
        await within(dialog).findByText("What3Words ist nicht eingerichtet."),
      ).toBeVisible();
      expect(props.onGeocode).not.toHaveBeenCalled();
    });

    it("names the Abschnitt beside the Einsatz in the vehicle overview", async () => {
      const { props } = buildProps();
      props.incidents.sections = [{ id: "a1", name: "Nord" }];
      props.incidents.incidents = [{ ...anIncident, sectionId: "a1" }];
      props.vehicles.vehicles = [
        {
          id: "ov1",
          callSign: "RK 83/1",
          vehicleType: "RTW",
          organizationalUnitName: null,
          crew: { leaders: 0, subLeaders: 1, crew: 2 },
          status: 3,
          statusChangedAt: "2026-11-29T09:15:00Z",
          speechRequest: null,
          mapSymbolId: null,
          incidentId: "i1",
        },
      ];
      render(<SituationWorkspace {...props} />);
      await selectMainView("Fahrzeuge");

      expect(
        within(
          within(pane("vehicles")).getByRole("listitem", { name: "RK 83/1" }),
        ).getByText(/^E 1 ·/),
      ).toHaveTextContent("E 1 · Nord");
    });

    it("widens the sidebar for an opened Einsatz", async () => {
      const { props } = buildProps();
      props.incidents.incidents = [anIncident];
      const { container } = render(<SituationWorkspace {...props} />);
      await selectMainView("Einsätze");
      const workspace = container.querySelector(".situation-workspace");
      expect(workspace).not.toHaveAttribute("data-incident-detail");

      await userEvent.click(
        within(pane("incidents")).getByRole("button", {
          name: "E 1 Verletzter Läufer",
        }),
      );

      expect(workspace).toHaveAttribute("data-incident-detail");
    });

    it("tells the notifications the wide sidebar, and forgets it when the Einsatz is closed or the view left", async () => {
      const { props } = buildProps();
      props.incidents.incidents = [anIncident];
      const { unmount } = render(<SituationWorkspace {...props} />);
      const width = () =>
        document.documentElement.style.getPropertyValue(
          "--lageansicht-sidebar-width",
        );
      await selectMainView("Einsätze");
      expect(width()).toBe("");

      await userEvent.click(
        within(pane("incidents")).getByRole("button", {
          name: "E 1 Verletzter Läufer",
        }),
      );
      expect(width()).toBe("720px");

      await selectMainView("ETB");
      expect(width()).toBe("");
      await selectMainView("Einsätze");
      expect(width()).toBe("720px");
      unmount();
      expect(width()).toBe("");
    });

    it("opens the Einsatz when its pin is clicked instead of the Kartenzeichen detail", async () => {
      const { adapter, props } = buildProps({
        symbols: [
          aSymbol({
            id: "site",
            composition: { grundzeichen: "anlass", text: "E 1" },
            incident: {
              number: 1,
              title: "Verletzter Läufer",
              callSigns: [],
              assigned: false,
              closed: false,
              ownsSite: true,
            },
          }),
        ],
      });
      props.incidents.incidents = [anIncident];
      const { container } = render(<SituationWorkspace {...props} />);
      await vi.waitFor(() =>
        expect(adapter.setMarker).toHaveBeenCalledWith(
          "site",
          expect.objectContaining({ pin: "unerledigt" }),
        ),
      );
      const spec = adapter.setMarker.mock.calls
        .filter((c) => c[0] === "site")
        .at(-1)?.[1];

      act(() => spec.onClick());

      await vi.waitFor(() =>
        expect(container.querySelector(".situation-workspace")).toHaveAttribute(
          "data-incident-detail",
        ),
      );
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("shows the own Einsatzstelle of a closed Einsatz again with „Abgeschlossene zeigen“", async () => {
      const { adapter, props } = buildProps({
        symbols: [
          aSymbol({
            id: "closed",
            composition: { grundzeichen: "anlass", text: "E 1" },
            incident: {
              number: 1,
              title: "Verletzter Läufer",
              callSigns: [],
              assigned: false,
              closed: true,
              ownsSite: true,
            },
          }),
        ],
      });
      props.incidents.incidents = [{ ...anIncident, closed: true }];
      render(<SituationWorkspace {...props} />);
      await selectMainView("Einsätze");
      expect(adapter.setMarker.mock.calls.map((c) => c[0])).not.toContain(
        "closed",
      );

      await userEvent.click(
        within(pane("incidents")).getByRole("switch", {
          name: "Abgeschlossene zeigen",
        }),
      );

      await vi.waitFor(() =>
        expect(adapter.setMarker.mock.calls.map((c) => c[0])).toContain(
          "closed",
        ),
      );
    });
  });

  describe("working beside the Lagekarte on the desktop", () => {
    it.each([
      [
        "adds an ETB entry",
        async () => {
          await userEvent.type(screen.getByLabelText("Neuer Eintrag"), "Deich");
          await userEvent.keyboard("{Control>}{Enter}{/Control}");
          expect(screen.getByLabelText("Neuer Eintrag")).toBeVisible();
        },
      ],
      [
        "records a Stärkemeldung and returns to the Stellen",
        async () => {
          await selectMainView("Stärke");
          await userEvent.click(screen.getByRole("button", { name: "UHSt 3" }));
          await userEvent.click(screen.getByRole("button", { name: "Melden" }));
          expect(
            await screen.findByRole("button", { name: "UHSt 3" }),
          ).toBeVisible();
        },
      ],
    ])("%s and keeps the map untouched and clickable", async (_, work) => {
      stubMatchMedia(true);
      const { adapter } = renderWorkspace({
        symbols: [SYMBOL],
        stations: [{ id: "st1", name: "UHSt 3", reports: [report()] }],
      });
      await waitFor(() => expect(adapter.setMarker).toHaveBeenCalled());
      adapter.setView.mockClear();

      await work();

      expect(returnButton()).toBeVisible();
      expect(adapter.setView).not.toHaveBeenCalled();
      expect(screen.queryByRole("toolbar")).toBeNull();
      const spec = adapter.setMarker.mock.calls.at(-1)?.[1] as MarkerSpec;
      act(() => spec.onClick?.());
      expect(
        await screen.findByRole("dialog", { name: "Kartenzeichen" }),
      ).toBeInTheDocument();
    });
  });
});
