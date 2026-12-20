"use client";

import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Group,
  Modal,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import Link from "next/link";
import { type ReactNode, useId, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { BackLink } from "@/app/BackLink";
import {
  ArchiveMailDialog,
  type ArchiveMailInput,
  type ArchiveMailPresetView,
} from "@/frame-operations/ArchiveMailDialog";
import { ExerciseBadge } from "@/frame-operations/ExerciseBadge";
import { FrameOperationStatusBadge } from "@/frame-operations/FrameOperationStatusBadge";
import { formatPlannedStart } from "@/frame-operations/planned-start";
import type { LocateResult } from "@/incidents/IncidentForm";
import {
  type NewSingleIncident,
  NewSingleIncidentForm,
} from "@/incidents/NewSingleIncidentForm";
import { confirmLogout } from "@/offline/service-worker";
import type {
  StartConflict,
  StartDecisions,
} from "@/server/frame-operations/frame-operation-lifecycle";
import type {
  FrameOperationKind,
  FrameOperationStatus,
} from "@/server/frame-operations/frame-operations";
import { FrameOperationLifecycleActions } from "./FrameOperationLifecycleActions";
import {
  type FrameOperationFormAction,
  NewFrameOperationForm,
} from "./NewFrameOperationForm";

export interface FrameOperationSummary {
  id: string;
  /** „2026-014“. */
  number: string;
  name: string;
  description: string | null;
  status: FrameOperationStatus;
  /** Ein Einzeleinsatz (`single`) oder ein Rahmeneinsatz. */
  kind?: FrameOperationKind;
  /** Übung/Test. */
  exercise?: boolean;
  /** Der geplante Beginn einer Vorbereitung (ISO), falls angegeben. */
  plannedStart?: string | null;
  /** Abgeschlossen, ohne je eröffnet worden zu sein. */
  notConducted?: boolean;
  /** Die offenen Einsätze („E 1 …“), die ein Abschluss mit abschließt. */
  openIncidents?: string[];
  /** Ob ein abgeschlossener sein Archiv-PDF hat. */
  hasArchive?: boolean;
  /** Wer die Live-Verbindung zuletzt verloren hat; der Abschluss nennt sie. */
  lostConnections?: { name: string; lostAt: string }[];
  /** Dem Archiv fehlt ein Nachtrag nach Abschluss. */
  archiveOutdated?: boolean;
  /** Was beim „Dienst eröffnen“ einer Vorbereitung noch anderswo läuft. */
  startConflicts?: StartConflict[];
}

/** Vorbereitungen nach geplantem Beginn, ohne Beginn zuletzt, dann nach Bezeichnung. */
const byPlannedStart = (a: FrameOperationSummary, b: FrameOperationSummary) =>
  (a.plannedStart ?? "\uffff").localeCompare(b.plannedStart ?? "\uffff") ||
  a.name.localeCompare(b.name, "de");

const noop = async () => {};
const succeed = async (): Promise<ActionResult> => ({});

export function FrameOperationsOverview({
  frameOperations,
  createAction,
  onCloseFrameOperation = succeed,
  onCreateArchive = succeed,
  onOpenService = succeed,
  onMarkNotConducted = succeed,
  prepareAction,
  createSingleAction,
  locateSite,
  onLogout = noop,
  isAdmin = false,
  canLead = false,
  patientDisclosure = false,
  traccarProblem = null,
  what3wordsProblem = null,
  mailProblem = null,
  archiveMail = null,
}: {
  frameOperations: FrameOperationSummary[];
  createAction: FrameOperationFormAction;
  onCloseFrameOperation?: (frameOperationId: string) => Promise<ActionResult>;
  /** „Archiv erzeugen“ eines abgeschlossenen ohne Archiv-PDF. */
  onCreateArchive?: (frameOperationId: string) => Promise<ActionResult>;
  /** „Dienst eröffnen“ einer Vorbereitung. */
  onOpenService?: (
    frameOperationId: string,
    decisions: StartDecisions,
  ) => Promise<ActionResult>;
  /** „Nicht durchgeführt“ einer Vorbereitung. */
  onMarkNotConducted?: (frameOperationId: string) => Promise<ActionResult>;
  /** „Dienst vorbereiten“; ohne gibt es den Knopf nicht. */
  prepareAction?: FrameOperationFormAction;
  /** „Einsatz anlegen“ (Einzeleinsatz); ohne gibt es den Knopf nicht. */
  createSingleAction?: (incident: NewSingleIncident) => Promise<ActionResult>;
  /** „Auf Karte suchen“ im Formular „Einsatz anlegen“. */
  locateSite?: (address: string) => Promise<LocateResult>;
  onLogout?: () => void | Promise<void>;
  isAdmin?: boolean;
  /** Rahmeneinsätze anlegen, abschließen und Stammdaten pflegen (Admin und Führung). */
  canLead?: boolean;
  /** Link zur Patientenauskunft (Admin und Führung, Patientenprotokoll eingerichtet). */
  patientDisclosure?: boolean;
  /** Was an der Traccar-Konfiguration nicht stimmt; nur Admins sehen es. */
  traccarProblem?: string | null;
  /** Dass What3Words nicht eingerichtet ist; nur Admins sehen es. */
  what3wordsProblem?: string | null;
  /** Was am SMTP-Zugang nicht stimmt; nur Admins sehen es. */
  mailProblem?: string | null;
  /**
   * Versand des Archivs per E-Mail (Admin und Führung, SMTP eingerichtet);
   * ohne fehlt er, und der Abschluss fragt nicht danach.
   */
  archiveMail?: {
    preset: ArchiveMailPresetView;
    onSend: (
      frameOperationId: string,
      mail: ArchiveMailInput,
    ) => Promise<ActionResult>;
  } | null;
}) {
  const [opened, { open, close }] = useDisclosure(false);
  // Der Rahmeneinsatz, dessen Archiv gerade verschickt wird. Der Dialog liegt
  // hier, nicht an der Karte: Die wandert beim Abschluss nach „Abgeschlossen“.
  const [mailing, setMailing] = useState<FrameOperationSummary | null>(null);
  const [mailOpened, mailDialog] = useDisclosure(false);
  const [prepareOpened, prepareDialog] = useDisclosure(false);
  const [singleOpened, singleDialog] = useDisclosure(false);
  const groups = [
    {
      title: "In Vorbereitung",
      items: frameOperations
        .filter((o) => o.status === "planned")
        .sort(byPlannedStart),
    },
    {
      title: "Aktiv",
      items: frameOperations.filter((o) => o.status === "active"),
    },
    {
      title: "Abgeschlossen",
      items: frameOperations.filter((o) => o.status === "closed"),
    },
  ].filter((group) => group.items.length > 0);
  const card = (frameOperation: FrameOperationSummary) => (
    <Card key={frameOperation.id} withBorder padding="md">
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <Anchor
          component={Link}
          href={`/rahmeneinsaetze/${frameOperation.id}`}
          underline="never"
          c="inherit"
          style={{ flex: 1, minWidth: 0 }}
        >
          <Group gap="xs" wrap="nowrap" align="baseline">
            <Text span c="dimmed" fw={600} style={{ flexShrink: 0 }}>
              {frameOperation.number}
            </Text>
            <Text fw={600} style={{ overflowWrap: "anywhere" }}>
              {frameOperation.name}
            </Text>
          </Group>
          {(frameOperation.kind === "single" || frameOperation.exercise) && (
            <Group gap="xs" mt={4}>
              <ExerciseBadge exercise={frameOperation.exercise} />
              {frameOperation.kind === "single" && (
                <Badge color="blue" variant="light">
                  Einzeleinsatz
                </Badge>
              )}
            </Group>
          )}
          {frameOperation.status === "planned" &&
            frameOperation.plannedStart && (
              <Text size="sm" mt={2}>
                Beginn {formatPlannedStart(frameOperation.plannedStart)}
              </Text>
            )}
          {frameOperation.description && (
            <Text
              c="dimmed"
              size="sm"
              mt={2}
              style={{ overflowWrap: "anywhere" }}
            >
              {frameOperation.description}
            </Text>
          )}
        </Anchor>
        {frameOperation.hasArchive && (
          <Anchor
            href={`/rahmeneinsaetze/${frameOperation.id}/archiv`}
            download
            size="sm"
            style={{ flexShrink: 0 }}
          >
            {frameOperation.archiveOutdated
              ? "Archiv (PDF/A, ohne letzten Nachtrag)"
              : "Archiv (PDF/A)"}
          </Anchor>
        )}
        <Group gap="xs" wrap="nowrap" style={{ flexShrink: 0 }}>
          <FrameOperationStatusBadge
            status={frameOperation.status}
            notConducted={frameOperation.notConducted}
          />
          {canLead && (
            <FrameOperationLifecycleActions
              name={frameOperation.name}
              status={frameOperation.status}
              notConducted={frameOperation.notConducted}
              openIncidents={frameOperation.openIncidents}
              hasArchive={frameOperation.hasArchive}
              lostConnections={frameOperation.lostConnections}
              archiveOutdated={frameOperation.archiveOutdated}
              onClose={() => onCloseFrameOperation(frameOperation.id)}
              onMailArchive={
                archiveMail
                  ? () => {
                      setMailing(frameOperation);
                      mailDialog.open();
                    }
                  : null
              }
              onCreateArchive={() => onCreateArchive(frameOperation.id)}
              onOpenService={(decisions) =>
                onOpenService(frameOperation.id, decisions)
              }
              startConflicts={frameOperation.startConflicts}
              onMarkNotConducted={() => onMarkNotConducted(frameOperation.id)}
            />
          )}
        </Group>
      </Group>
    </Card>
  );

  return (
    <Stack>
      <BackLink href="/uebersicht" label="Übersicht" />
      <Group justify="space-between">
        <Title order={1}>Rahmeneinsätze</Title>
        <Group gap="sm">
          {isAdmin ? (
            <Anchor component={Link} href="/admin" size="sm">
              Datenversorgung
            </Anchor>
          ) : (
            <>
              {canLead && (
                <Anchor component={Link} href="/admin/stammdaten" size="sm">
                  Stammdaten
                </Anchor>
              )}
              {canLead && (
                <Anchor component={Link} href="/admin/helfer" size="sm">
                  Helfer
                </Anchor>
              )}
              {canLead && patientDisclosure && (
                <Anchor component={Link} href="/patientenauskunft" size="sm">
                  Patientenauskunft
                </Anchor>
              )}
            </>
          )}
          <Anchor component={Link} href="/account" size="sm">
            Konto
          </Anchor>
          <Button
            variant="subtle"
            size="sm"
            onClick={() => {
              if (confirmLogout()) void onLogout();
            }}
          >
            Abmelden
          </Button>
          {canLead && createSingleAction && locateSite && (
            <Explained text="Ein einzelner Einsatz, sofort mit ETB">
              <Button variant="default" onClick={singleDialog.open}>
                Einsatz anlegen
              </Button>
            </Explained>
          )}
          {canLead && prepareAction && (
            <Explained text="Vorab planen, ETB ab der Eröffnung">
              <Button variant="default" onClick={prepareDialog.open}>
                Dienst vorbereiten
              </Button>
            </Explained>
          )}
          {canLead && (
            <Explained text="Sofort eröffnet, mit ETB">
              <Button onClick={open}>Neuer Rahmeneinsatz</Button>
            </Explained>
          )}
        </Group>
      </Group>

      {isAdmin && traccarProblem && (
        <Alert color="yellow" role="alert" title="Traccar">
          {traccarProblem}
        </Alert>
      )}

      {isAdmin && mailProblem && (
        <Alert color="yellow" role="alert" title="E-Mail">
          {mailProblem}
        </Alert>
      )}

      {isAdmin && what3wordsProblem && (
        <Alert color="gray" role="alert" title="What3Words">
          {what3wordsProblem}
        </Alert>
      )}

      {frameOperations.length === 0 ? (
        <Text c="dimmed">
          {canLead
            ? "Noch kein Rahmeneinsatz. Eröffne den ersten."
            : "Du bist noch keinem Rahmeneinsatz zugewiesen."}
        </Text>
      ) : (
        <Stack gap="lg">
          {groups.map((group) => (
            <FrameOperationGroup key={group.title} title={group.title}>
              {group.items.map(card)}
            </FrameOperationGroup>
          ))}
        </Stack>
      )}

      <Modal
        opened={opened}
        onClose={close}
        title="Neuen Rahmeneinsatz eröffnen"
      >
        <NewFrameOperationForm action={createAction} />
      </Modal>

      {createSingleAction && locateSite && (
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
      )}

      {prepareAction && (
        <Modal
          opened={prepareOpened}
          onClose={prepareDialog.close}
          title="Dienst vorbereiten"
        >
          <NewFrameOperationForm action={prepareAction} prepare />
        </Modal>
      )}

      {archiveMail && mailing && (
        <ArchiveMailDialog
          opened={mailOpened}
          onClose={mailDialog.close}
          number={mailing.number}
          name={mailing.name}
          preset={archiveMail.preset}
          onSend={(mail) => archiveMail.onSend(mailing.id, mail)}
        />
      )}
    </Stack>
  );
}

function FrameOperationGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <Stack component="section" aria-labelledby={id} gap="sm">
      <Title order={2} size="h4" id={id}>
        {title}
      </Title>
      {children}
    </Stack>
  );
}

/** Ein Anlege-Knopf mit einer Zeile darunter, was er anlegt (wie auf der Übersicht). */
function Explained({ text, children }: { text: string; children: ReactNode }) {
  return (
    <Stack gap={2} align="center">
      {children}
      <Text size="xs" c="dimmed">
        {text}
      </Text>
    </Stack>
  );
}
