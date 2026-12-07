"use client";

import {
  ActionIcon,
  Badge,
  Button,
  Group,
  Menu,
  Modal,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import {
  IconCopy,
  IconMaximize,
  IconMoon,
  IconPencil,
  IconPlus,
  IconSun,
  IconZoomIn,
} from "@tabler/icons-react";
import { useRouter } from "next/navigation";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { ErrorAlert } from "@/app/ErrorAlert";
import { useActionRunner } from "@/app/useActionRunner";
import { useOnline } from "@/app/useOnline";
import {
  type LiveConnection,
  useFrameOperationEvents,
} from "@/map/useFrameOperationEvents";
import { useWindowLink } from "@/map/useWindowLink";
import { berlinTimeOfDay } from "@/strength/strength";
import { DashboardGrid } from "./DashboardGrid";
import { WidgetContent } from "./DashboardWidgets";
import type { DashboardData } from "./data";
import { useDeviceSettings, ZOOM_STEPS } from "./device-settings";
import {
  addWidget,
  type DashboardLayout,
  removeWidget,
  updateSettings,
  WIDGET_INFO,
  WIDGET_KINDS,
  type Widget,
} from "./layout";
import { useScreenWakeLock } from "./useScreenWakeLock";
import { WidgetSettingsModal } from "./WidgetSettingsModal";
import "./dashboard.css";

export interface DashboardChoice {
  id: string;
  name: string;
  standard: boolean;
  layout: DashboardLayout;
}

export interface DashboardViewProps {
  data: DashboardData;
  dashboards: DashboardChoice[];
  /** Admin und Führung legen Dashboards an und ändern sie (Entscheidung 4). */
  canEdit: boolean;
  onCreate: (
    name: string,
    copyOf: string | null,
  ) => Promise<ActionResult & { id?: string }>;
  onSave: (id: string, name: string, layout: unknown) => Promise<ActionResult>;
  onDelete: (id: string) => Promise<ActionResult>;
  /** Ändert die Notiz des Rahmeneinsatzes (Baustein „Notiz“); nur mit `canEdit`. */
  onSaveNote?: (
    frameOperationId: string,
    text: string,
  ) => Promise<ActionResult>;
  /**
   * Eine Anzeige (Funktionskonto) lädt so oft neu: Endet ihre Zuteilung,
   * schickt der Server sie dabei auf ihre Startseite.
   */
  lookAgainMs?: number;
  /** Für Tests austauschbar: Live-Strom und Uhr. */
  eventsHook?: (url: string, onChanged: () => void) => LiveConnection;
  clock?: () => number;
}

interface Draft {
  name: string;
  widgets: Widget[];
}

/** Die Uhr des Dashboards: tickt jede Sekunde, für Uhr und Alter. */
function useNow(clock: () => number): number {
  const [now, setNow] = useState(clock);
  useEffect(() => {
    const timer = setInterval(() => setNow(clock()), 1000);
    return () => clearInterval(timer);
  }, [clock]);
  return now;
}

const realClock = () => Date.now();

/**
 * Das Dashboard-Fenster eines Rahmeneinsatzes (Spezifikation 23): zeigt die
 * Bausteine des Dashboards, das dieses Gerät gewählt hat, folgt dem
 * Hauptfenster desselben Rechners und öffnet Einsätze dort. Bearbeiten nur
 * Admin und Führung.
 */
export function DashboardView({
  data,
  dashboards,
  canEdit,
  onCreate,
  onSave,
  onDelete,
  onSaveNote,
  lookAgainMs,
  eventsHook = useFrameOperationEvents,
  clock = realClock,
}: DashboardViewProps) {
  const router = useRouter();
  const frameOperationId = data.frameOperation.id;
  const [settings, changeSettings] = useDeviceSettings();
  const now = useNow(clock);
  useScreenWakeLock();

  // Live wie die Lageansicht; ohne Verbindung bleibt der letzte Stand stehen.
  const { connected } = eventsHook(
    `/rahmeneinsaetze/${frameOperationId}/events`,
    () => router.refresh(),
  );
  const online = useOnline() && connected;
  useEffect(() => {
    if (!lookAgainMs) return;
    const timer = setInterval(() => router.refresh(), lookAgainMs);
    return () => clearInterval(timer);
  }, [lookAgainMs, router]);
  const [loadedAt, setLoadedAt] = useState(() => clock());
  // biome-ignore lint/correctness/useExhaustiveDependencies: neue Daten heißen neuer Stand
  useEffect(() => setLoadedAt(clock()), [data, clock]);

  // Dem Hauptfenster folgen; Einsätze dort öffnen.
  const { peer, send } = useWindowLink({ role: "dashboard", frameOperationId });
  const followed = peer.open ? peer.frameOperationId : null;
  useEffect(() => {
    if (followed && followed !== frameOperationId) {
      router.replace(`/rahmeneinsaetze/${followed}/dashboard`);
    }
  }, [followed, frameOperationId, router]);
  const openIncident = (number: number) =>
    send({ kind: "open-incident", frameOperationId, number });

  const current =
    dashboards.find((d) => d.id === settings.dashboardId) ??
    dashboards.find((d) => d.standard) ??
    dashboards[0];

  const [draft, setDraft] = useState<Draft | null>(null);
  const [settingsOf, setSettingsOf] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const runner = useActionRunner();
  const root = useRef<HTMLDivElement>(null);

  // Gespeichertes zeigen, bis der Server es mit neuen Daten bestätigt.
  const [saved, setSaved] = useState<(Draft & { id: string }) | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: neue Liste vom Server ersetzt das Gespeicherte
  useEffect(() => setSaved(null), [dashboards]);
  const shownSaved = saved && saved.id === current?.id ? saved : null;

  const widgets =
    draft?.widgets ?? shownSaved?.widgets ?? current?.layout.widgets ?? [];
  const editingWidget = widgets.find((w) => w.id === settingsOf) ?? null;
  const change = (next: Widget[]) =>
    setDraft((d) => (d ? { ...d, widgets: next } : d));

  const startEditing = () => {
    if (!current) return;
    runner.setError(null);
    setDraft({ name: current.name, widgets: current.layout.widgets });
  };

  const save = async () => {
    if (!current || !draft) return;
    const result = await runner.run(() =>
      onSave(current.id, draft.name, { widgets: draft.widgets }),
    );
    if (result && !result.error) {
      setSaved({ id: current.id, ...draft });
      setDraft(null);
      router.refresh();
    }
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void root.current?.requestFullscreen?.().catch(() => {});
  };

  return (
    <div
      ref={root}
      className={`dashboard${online ? "" : " dashboard--stale"}`}
      data-dark={settings.dark ? "" : undefined}
      style={{ "--dashboard-zoom": settings.zoom / 100 } as CSSProperties}
    >
      <header className="dashboard__head">
        <Group gap="sm" wrap="nowrap" className="dashboard__title">
          <Text fw={700} truncate>
            {data.frameOperation.number} · {data.frameOperation.name}
          </Text>
          {data.frameOperation.exercise && (
            <Badge color="grape" variant="light">
              Übung
            </Badge>
          )}
          {data.frameOperation.status === "closed" && (
            <Badge color="gray">abgeschlossen</Badge>
          )}
          {!online && (
            <Badge color="orange" variant="filled" role="status">
              Stand {berlinTimeOfDay(new Date(loadedAt))} · keine Verbindung
            </Badge>
          )}
        </Group>
        {draft ? (
          <Group gap="xs" wrap="wrap" justify="flex-end">
            <TextInput
              aria-label="Name des Dashboards"
              value={draft.name}
              onChange={(e) => {
                const name = e.currentTarget.value;
                setDraft((d) => (d ? { ...d, name } : d));
              }}
              size="xs"
              maxLength={60}
            />
            <Menu position="bottom-end">
              <Menu.Target>
                <Button
                  size="xs"
                  variant="default"
                  leftSection={<IconPlus size={14} />}
                >
                  Baustein
                </Button>
              </Menu.Target>
              <Menu.Dropdown>
                {WIDGET_KINDS.map((kind) => (
                  <Menu.Item
                    key={kind}
                    onClick={() => change(addWidget(widgets, kind))}
                  >
                    <Text size="sm">{WIDGET_INFO[kind].label}</Text>
                    <Text size="xs" c="dimmed">
                      {WIDGET_INFO[kind].description}
                    </Text>
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
            {current && !current.standard && (
              <Button
                size="xs"
                variant="subtle"
                color="red"
                onClick={() => setDeleting(true)}
              >
                Dashboard löschen
              </Button>
            )}
            <Button
              size="xs"
              variant="default"
              onClick={() => {
                runner.setError(null);
                setDraft(null);
              }}
            >
              Abbrechen
            </Button>
            <Button size="xs" color="blue" loading={runner.busy} onClick={save}>
              Fertig
            </Button>
          </Group>
        ) : (
          <Group gap="xs" wrap="nowrap">
            {dashboards.length > 1 && (
              <Select
                aria-label="Dashboard"
                size="xs"
                data={dashboards.map((d) => ({ value: d.id, label: d.name }))}
                value={current?.id ?? null}
                onChange={(id) => changeSettings({ dashboardId: id })}
                allowDeselect={false}
              />
            )}
            {canEdit && (
              <>
                <Tooltip label="Dashboard bearbeiten">
                  <ActionIcon
                    variant="default"
                    aria-label="Dashboard bearbeiten"
                    onClick={startEditing}
                  >
                    <IconPencil size={16} />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label="Neues Dashboard als Kopie">
                  <ActionIcon
                    variant="default"
                    aria-label="Neues Dashboard als Kopie"
                    onClick={() => setCreating(true)}
                  >
                    <IconCopy size={16} />
                  </ActionIcon>
                </Tooltip>
              </>
            )}
            <Menu position="bottom-end">
              <Menu.Target>
                <ActionIcon variant="default" aria-label="Zoom">
                  <IconZoomIn size={16} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                {ZOOM_STEPS.map((zoom) => (
                  <Menu.Item
                    key={zoom}
                    onClick={() => changeSettings({ zoom })}
                    fw={zoom === settings.zoom ? 700 : undefined}
                  >
                    {zoom} %
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
            <ActionIcon
              variant="default"
              aria-label={settings.dark ? "Helles Design" : "Dunkles Design"}
              onClick={() => changeSettings({ dark: !settings.dark })}
            >
              {settings.dark ? <IconSun size={16} /> : <IconMoon size={16} />}
            </ActionIcon>
            <ActionIcon
              variant="default"
              aria-label="Vollbild"
              onClick={toggleFullscreen}
            >
              <IconMaximize size={16} />
            </ActionIcon>
          </Group>
        )}
      </header>
      {runner.error && (
        <div className="dashboard__error">
          <ErrorAlert
            error={runner.error}
            onClose={() => runner.setError(null)}
          />
        </div>
      )}
      <main className="dashboard__body">
        {widgets.length === 0 ? (
          <Stack align="center" mt="xl">
            <Text c="dimmed">Dieses Dashboard hat noch keine Bausteine.</Text>
            {canEdit && !draft && (
              <Button onClick={startEditing}>Bausteine hinzufügen</Button>
            )}
          </Stack>
        ) : (
          <DashboardGrid
            widgets={widgets}
            editing={draft !== null}
            onChange={change}
            onEditSettings={setSettingsOf}
            onRemove={(id) => change(removeWidget(widgets, id))}
            renderContent={(widget) => (
              <WidgetContent
                widget={widget}
                data={data}
                now={now}
                onOpenIncident={openIncident}
                onSaveNote={
                  canEdit && onSaveNote
                    ? (text) => onSaveNote(frameOperationId, text)
                    : undefined
                }
              />
            )}
          />
        )}
      </main>
      {editingWidget && (
        <WidgetSettingsModal
          widget={editingWidget}
          data={data}
          onSave={(s) => change(updateSettings(widgets, editingWidget.id, s))}
          onClose={() => setSettingsOf(null)}
        />
      )}
      {creating && current && (
        <NewDashboardModal
          copyOf={current}
          onCreate={onCreate}
          onCreated={(id) => {
            setCreating(false);
            changeSettings({ dashboardId: id });
            router.refresh();
          }}
          onClose={() => setCreating(false)}
        />
      )}
      {current && (
        <ConfirmationModal
          opened={deleting}
          onClose={() => setDeleting(false)}
          title="Dashboard löschen"
          confirmLabel="Löschen"
          onConfirm={async () => {
            const result = await onDelete(current.id);
            if (!result.error) {
              setDraft(null);
              changeSettings({ dashboardId: null });
              router.refresh();
            }
            return result;
          }}
        >
          „{current.name}“ wird für alle Geräte gelöscht. Geräte, die es zeigen,
          zeigen danach „Standard“.
        </ConfirmationModal>
      )}
    </div>
  );
}

function NewDashboardModal({
  copyOf,
  onCreate,
  onCreated,
  onClose,
}: {
  copyOf: DashboardChoice;
  onCreate: DashboardViewProps["onCreate"];
  onCreated: (id: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const runner = useActionRunner();
  const create = async () => {
    let id: string | undefined;
    const result = await runner.run(async () => {
      const created = await onCreate(name, copyOf.id);
      id = created.id;
      return created;
    });
    if (result && !result.error && id) onCreated(id);
  };
  return (
    <Modal opened onClose={onClose} title="Neues Dashboard">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <Stack>
          <Text size="sm">
            Als Kopie von „{copyOf.name}“. Danach zeigt dieses Gerät das neue
            Dashboard.
          </Text>
          <TextInput
            label="Name"
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            maxLength={60}
            data-autofocus
          />
          <ErrorAlert
            error={runner.error}
            onClose={() => runner.setError(null)}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Abbrechen
            </Button>
            <Button type="submit" color="blue" loading={runner.busy}>
              Anlegen
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
