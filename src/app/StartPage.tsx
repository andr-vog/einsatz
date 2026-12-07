"use client";

import {
  Anchor,
  Button,
  Card,
  Group,
  Modal,
  SimpleGrid,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import {
  IconAlertTriangle,
  IconCalendarEvent,
  IconDatabase,
  IconExternalLink,
  IconListDetails,
  IconUsers,
} from "@tabler/icons-react";
import Link from "next/link";
import { type ReactNode, useEffect, useId } from "react";
import type { ActionResult } from "@/app/action-result";
import { ExerciseBadge } from "@/frame-operations/ExerciseBadge";
import { FrameOperationStatusBadge } from "@/frame-operations/FrameOperationStatusBadge";
import { formatPlannedStart } from "@/frame-operations/planned-start";
import type { LocateResult } from "@/incidents/IncidentForm";
import {
  type NewSingleIncident,
  NewSingleIncidentForm,
} from "@/incidents/NewSingleIncidentForm";
import { openDashboardWindow, openMapWindow } from "@/map/window-link";
import type {
  FrameOperationKind,
  FrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import { AdminNotices, type AdminNoticesView } from "./AdminNotices";
import {
  type FrameOperationFormAction,
  NewFrameOperationForm,
} from "./rahmeneinsaetze/NewFrameOperationForm";
import { markStartChosen } from "./start-choice";

/** Ein laufender Einzel- oder Rahmeneinsatz oder eine Vorbereitung. */
export interface RunningFrameOperation {
  id: string;
  name: string;
  status: FrameOperationStatus;
  kind: FrameOperationKind;
  /** Übung/Test. */
  exercise?: boolean;
  /** Der geplante Beginn einer Vorbereitung (ISO), falls angegeben. */
  plannedStart?: string | null;
}

export interface StartPageProps {
  /** Einsatz anlegen und Dienst vorbereiten nur Admin und Führung. */
  canLead: boolean;
  running: RunningFrameOperation[];
  createSingleAction: (incident: NewSingleIncident) => Promise<ActionResult>;
  locateSite: (address: string) => Promise<LocateResult>;
  prepareAction: FrameOperationFormAction;
  /** Hinweise nur für Admins: gesperrte Konten, fehlender eigener Passkey. */
  adminNotices?: AdminNoticesView | null;
  /** „Datenversorgung öffnen“ nur für Admins. */
  isAdmin?: boolean;
  /**
   * „Mein Dienst“: für Helfer in der Führung eines Rahmeneinsatzes statt der
   * Lagekarte (zurück dorthin), für Admin und Führung dazu (Einteilung und
   * Benachrichtigungen).
   */
  myService?: "instead" | "also";
}

/**
 * Die Übersicht: große Kacheln für das, was die Rolle beginnen darf, und
 * darunter, was gerade läuft oder vorbereitet ist.
 */
export function StartPage({
  canLead,
  running,
  createSingleAction,
  locateSite,
  prepareAction,
  adminNotices,
  isAdmin = false,
  myService,
}: StartPageProps) {
  // Wer hier ist, hat seinen Start; „Lagekarte“ führt danach auf die Karte.
  useEffect(markStartChosen, []);
  const [singleOpened, singleDialog] = useDisclosure(false);
  const [prepareOpened, prepareDialog] = useDisclosure(false);
  const active = running.filter((o) => o.status === "active");
  const planned = running
    .filter((o) => o.status === "planned")
    .sort((a, b) =>
      (a.plannedStart ?? "￿").localeCompare(b.plannedStart ?? "￿"),
    );

  return (
    <Stack gap="xl">
      <Group justify="space-between">
        <Title order={1}>Lageführung</Title>
        <Group gap="md">
          <Button
            visibleFrom="sm"
            size="xs"
            leftSection={<IconExternalLink size={14} />}
            onClick={() => openMapWindow(null)}
          >
            Lagekarte in zweitem Fenster
          </Button>
          <Button
            visibleFrom="sm"
            size="xs"
            variant="default"
            leftSection={<IconExternalLink size={14} />}
            onClick={() => openDashboardWindow(null)}
          >
            Dashboard in weiterem Fenster
          </Button>
          {myService !== "instead" && (
            <Anchor component={Link} href="/" size="sm">
              Lagekarte
            </Anchor>
          )}
          {myService && (
            <Anchor component={Link} href="/h" size="sm">
              Mein Dienst
            </Anchor>
          )}
          <Anchor component={Link} href="/account" size="sm">
            Konto
          </Anchor>
        </Group>
      </Group>

      {adminNotices && <AdminNotices notices={adminNotices} />}

      <SimpleGrid
        component="nav"
        aria-label="Schnellstart"
        cols={{ base: 1, sm: canLead ? 3 : 1 }}
        spacing="md"
      >
        {canLead && (
          <Tile
            icon={<IconAlertTriangle size={32} />}
            title="Einsatz anlegen"
            text="Ein einzelner Einsatz, sofort mit ETB"
            onClick={singleDialog.open}
          />
        )}
        {canLead && (
          <Tile
            icon={<IconCalendarEvent size={32} />}
            title="Dienst vorbereiten"
            text="Vorab planen, ETB ab der Eröffnung"
            onClick={prepareDialog.open}
          />
        )}
        <Tile
          icon={<IconListDetails size={32} />}
          title="Rahmeneinsätze"
          text="Alle Einsätze, Dienste und Rahmeneinsätze"
          href="/rahmeneinsaetze"
        />
      </SimpleGrid>

      {(isAdmin || canLead) && (
        <Group>
          {isAdmin && (
            <Button
              component={Link}
              href="/admin"
              variant="default"
              size="xs"
              leftSection={<IconDatabase size={14} />}
            >
              Datenversorgung öffnen
            </Button>
          )}
          {canLead && (
            <Button
              component={Link}
              href="/admin/helfer"
              variant="default"
              size="xs"
              leftSection={<IconUsers size={14} />}
            >
              Helfer
            </Button>
          )}
        </Group>
      )}

      {running.length === 0 ? (
        <Text c="dimmed">Gerade läuft kein Einsatz.</Text>
      ) : (
        <Stack gap="lg">
          {active.length > 0 && <RunningGroup title="Laufend" items={active} />}
          {planned.length > 0 && (
            <RunningGroup title="In Vorbereitung" items={planned} />
          )}
        </Stack>
      )}

      <Modal
        opened={singleOpened}
        onClose={singleDialog.close}
        title="Einsatz anlegen"
      >
        <NewSingleIncidentForm
          onCreate={createSingleAction}
          onLocate={locateSite}
          onCancel={singleDialog.close}
        />
      </Modal>
      <Modal
        opened={prepareOpened}
        onClose={prepareDialog.close}
        title="Dienst vorbereiten"
      >
        <NewFrameOperationForm action={prepareAction} prepare />
      </Modal>
    </Stack>
  );
}

/** Eine große Kachel, auf dem Handy über die ganze Breite. */
function Tile({
  icon,
  title,
  text,
  onClick,
  href,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  onClick?: () => void;
  href?: string;
}) {
  const content = (
    <Card withBorder padding="lg" mih={120} h="100%">
      <Stack gap={6}>
        <Text c="red.7">{icon}</Text>
        <Text fw={700} size="lg">
          {title}
        </Text>
        <Text size="sm" c="dimmed">
          {text}
        </Text>
      </Stack>
    </Card>
  );
  return href ? (
    <UnstyledButton component={Link} href={href}>
      {content}
    </UnstyledButton>
  ) : (
    <UnstyledButton onClick={onClick}>{content}</UnstyledButton>
  );
}

function RunningGroup({
  title,
  items,
}: {
  title: string;
  items: RunningFrameOperation[];
}) {
  const id = useId();
  return (
    <Stack component="section" aria-labelledby={id} gap="sm">
      <Title order={2} size="h4" id={id}>
        {title}
      </Title>
      {items.map((o) => (
        <Anchor
          key={o.id}
          component={Link}
          href={`/rahmeneinsaetze/${o.id}`}
          underline="never"
          c="inherit"
        >
          <Card withBorder padding="md">
            <Group justify="space-between" wrap="nowrap" align="flex-start">
              <Stack gap={4} style={{ minWidth: 0 }}>
                <Text fw={600} style={{ overflowWrap: "anywhere" }}>
                  {o.name}
                </Text>
                {o.status === "planned" && o.plannedStart && (
                  <Text size="sm">
                    Beginn {formatPlannedStart(o.plannedStart)}
                  </Text>
                )}
              </Stack>
              <Group gap="xs" wrap="nowrap">
                <ExerciseBadge exercise={o.exercise} />
                {o.kind === "single" && (
                  <Text size="xs" fw={700} c="blue.7" tt="uppercase">
                    Einzeleinsatz
                  </Text>
                )}
                <FrameOperationStatusBadge status={o.status} />
              </Group>
            </Group>
          </Card>
        </Anchor>
      ))}
    </Stack>
  );
}
