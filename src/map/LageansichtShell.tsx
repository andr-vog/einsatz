"use client";

import {
  AppShell,
  Badge,
  Box,
  Button,
  Group,
  Menu,
  Modal,
  Popover,
  Text,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { IconLayoutDashboard, IconMap } from "@tabler/icons-react";
import Link from "next/link";
import { type ReactNode, useRef } from "react";
import type { ActionResult } from "@/app/action-result";
import { ColorSchemeMenuItems } from "@/app/ColorSchemeControl";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { IconButton } from "@/app/IconButton";
import { OpenServiceConfirmation } from "@/app/rahmeneinsaetze/FrameOperationLifecycleActions";
import {
  ArchiveMailDialog,
  type ArchiveMailInput,
  type ArchiveMailPresetView,
} from "@/frame-operations/ArchiveMailDialog";
import { ExerciseBadge } from "@/frame-operations/ExerciseBadge";
import { FrameOperationStatusBadge } from "@/frame-operations/FrameOperationStatusBadge";
import { PlannedStartForm } from "@/frame-operations/PlannedStartForm";
import { formatPlannedStart } from "@/frame-operations/planned-start";
import {
  RegistrationPanel,
  type RegistrationPanelProps,
} from "@/helfer/RegistrationPanel";
import {
  type FrameOperationLogItem,
  FrameOperationLogPanel,
} from "@/map/FrameOperationLogPanel";
import { HEADER_HEIGHT } from "@/map/lageansicht-sizes";
import { OfflineIndicator } from "@/map/OfflineIndicator";
import { useKeyboardOpen } from "@/map/useKeyboardOpen";
import {
  type CreateViewLinkResult,
  type ViewLinkItem,
  ViewLinkPanel,
} from "@/map/ViewLinkPanel";
import type {
  StartConflict,
  StartDecisions,
} from "@/server/frame-operations/frame-operation-lifecycle";
import type { FrameOperationStatus } from "@/server/frame-operations/frame-operations";

const FOOTER_HEIGHT = 56;
export function LageansichtShell({
  frameOperationName,
  frameOperationNumber = null,
  exercise = false,
  status,
  plannedStart = null,
  notConducted = false,
  archiveUrl = null,
  archiveOutdated = false,
  archiveMail = null,
  interimPdfUrl = null,
  patientsUrl = null,
  onOpenMapWindow = null,
  onOpenDashboardWindow = null,
  onOpenService = null,
  startConflicts = [],
  onChangePlannedStart = null,
  single = false,
  onExpand = null,
  connected = true,
  connecting = false,
  loadedAt,
  viewLinks,
  onCreateViewLink,
  onRevokeViewLink,
  frameOperationLog,
  onSetDefaultView,
  setDefaultViewDisabled,
  canShare = false,
  registration = null,
  navigation = null,
  help = null,
  children,
}: {
  frameOperationName: string;
  /** „2026-014“: die Nummer des Rahmeneinsatzes, vor dem Namen. */
  frameOperationNumber?: string | null;
  /** Übung/Test: deutlich gekennzeichnet, auf Desktop und Handy. */
  exercise?: boolean;
  status: FrameOperationStatus;
  /** Der geplante Beginn einer Vorbereitung (ISO), falls angegeben. */
  plannedStart?: string | null;
  /** Abgeschlossen, ohne je eröffnet worden zu sein. */
  notConducted?: boolean;
  /** Wo das Archiv-PDF eines abgeschlossenen liegt; ohne Archiv null. */
  archiveUrl?: string | null;
  /**
   * Nach dem neuesten Archiv kam noch ein Nachtrag: Der Download sagt es, bis
   * „Archiv erzeugen“ (Übersicht) die nächste Fassung gemacht hat.
   */
  archiveOutdated?: boolean;
  /**
   * „Archiv per E-Mail senden“ (Admin und Führung, SMTP eingerichtet, Archiv
   * vorhanden); sonst null.
   */
  archiveMail?: {
    preset: ArchiveMailPresetView;
    onSend: (mail: ArchiveMailInput) => Promise<ActionResult>;
  } | null;
  /** Wo das ETB eines laufenden als PDF (Zwischenstand) liegt; sonst null. */
  interimPdfUrl?: string | null;
  /** Wo die Patientenprotokolle liegen; ohne Patientenprotokoll null. */
  patientsUrl?: string | null;
  /**
   * Knopf „Karte“ (nur am Desktop): öffnet das Kartenfenster oder holt es nach
   * vorne. Ohne ihn (null) kein Knopf, etwa im Kartenfenster selbst.
   */
  onOpenMapWindow?: (() => void) | null;
  /** Knopf „Dashboard“ (nur am Desktop, Spezifikation 23), wie „Karte“. */
  onOpenDashboardWindow?: (() => void) | null;
  /** „Dienst eröffnen“ einer Vorbereitung; nur für Admin und Führung. */
  onOpenService?: ((decisions: StartDecisions) => Promise<ActionResult>) | null;
  /** Was beim „Dienst eröffnen“ noch in einem anderen laufenden Rahmeneinsatz steckt. */
  startConflicts?: StartConflict[];
  /** Ein Einzeleinsatz: ein Einsatz ohne Rahmeneinsatz. */
  single?: boolean;
  /** „Zum Rahmeneinsatz erweitern“ eines Einzeleinsatzes; nur für Admin und Führung. */
  onExpand?: (() => Promise<ActionResult>) | null;
  /** Ändert den geplanten Beginn einer Vorbereitung; nur für Admin und Führung. */
  onChangePlannedStart?:
    | ((plannedStart: string) => Promise<ActionResult>)
    | null;
  /** Ist die Live-Verbindung getrennt, zeigt die Kopfzeile ein Symbol dafür. */
  /** Die erste Live-Verbindung steht noch nicht. */
  connecting?: boolean;
  connected?: boolean;
  /** Wann die angezeigte Lage geladen wurde; ohne Verbindung ihr Stand. */
  loadedAt?: Date;
  viewLinks: ViewLinkItem[];
  onCreateViewLink: (
    label: string,
    validHours: number,
  ) => Promise<CreateViewLinkResult>;
  onRevokeViewLink: (id: string) => Promise<ActionResult>;
  /** Das technische Einsatzprotokoll, nur lesend; null für die Führungsassistenz. */
  frameOperationLog: FrameOperationLogItem[] | null;
  /** Macht den gerade gezeigten Kartenausschnitt zum Standard-Ausschnitt. */
  onSetDefaultView: () => Promise<ActionResult>;
  /** Am Handy unter ETB und Stärke: dann ist keine Karte zu sehen. */
  setDefaultViewDisabled: boolean;
  /** Ansichtslinks verwalten nur Admin und Führung. */
  canShare?: boolean;
  /** Registrierungs-QR und Anwesenheit der Helfer, nur für Admin und Führung. */
  registration?: RegistrationPanelProps | null;
  /** Die Hauptansichten-Leiste unten am Handy. */
  navigation?: ReactNode;
  /** Der Knopf „Kurzhilfe“ in der Kopfzeile. */
  help?: ReactNode;
  children: ReactNode;
}) {
  const [shareOpened, share] = useDisclosure(false);
  const [logOpened, log] = useDisclosure(false);
  const [registrationOpened, registrationDialog] = useDisclosure(false);
  const [openServiceOpened, openServiceConfirmation] = useDisclosure(false);
  const [plannedStartOpened, plannedStartDialog] = useDisclosure(false);
  const [expandOpened, expandConfirmation] = useDisclosure(false);
  const [archiveMailOpened, archiveMailDialog] = useDisclosure(false);
  const [setDefaultViewConfirmationOpened, setDefaultViewConfirmation] =
    useDisclosure(false);
  const keyboardOpen = useKeyboardOpen();
  // Der Menüeintrag, der einen Dialog geöffnet hat, ist beim Schließen schon
  // weg; den Fokus bekommt dann der ⋮-Knopf, über den er geöffnet wurde.
  const menuButton = useRef<HTMLButtonElement | null>(null);
  const focusMenuButton = () => menuButton.current?.focus();
  const statusBadge = (
    <>
      {single && (
        <Badge color="blue" variant="light" style={{ flexShrink: 0 }}>
          Einzeleinsatz
        </Badge>
      )}
      <FrameOperationStatusBadge status={status} notConducted={notConducted} />
    </>
  );
  const menu = (
    <Menu position="bottom-end">
      <Menu.Target>
        <IconButton
          variant="subtle"
          color="gray"
          label="Menü"
          onClick={(event) => {
            menuButton.current = event.currentTarget;
          }}
        >
          ⋮
        </IconButton>
      </Menu.Target>
      <Menu.Dropdown>
        {status === "planned" && onOpenService && (
          <Menu.Item onClick={openServiceConfirmation.open}>
            Dienst eröffnen
          </Menu.Item>
        )}
        {single && status === "active" && onExpand && (
          <Menu.Item onClick={expandConfirmation.open}>
            Zum Rahmeneinsatz erweitern
          </Menu.Item>
        )}
        {status === "planned" && onChangePlannedStart && (
          <Menu.Item onClick={plannedStartDialog.open}>
            Geplanten Beginn ändern
          </Menu.Item>
        )}
        {patientsUrl && (
          <Menu.Item component={Link} href={patientsUrl}>
            Patientenprotokolle
          </Menu.Item>
        )}
        {interimPdfUrl && (
          <Menu.Item component="a" href={interimPdfUrl} download>
            ETB als PDF (Zwischenstand)
          </Menu.Item>
        )}
        {archiveUrl && (
          <Menu.Item component="a" href={archiveUrl} download>
            {archiveOutdated
              ? "Archiv herunterladen (ohne letzten Nachtrag)"
              : "Archiv herunterladen (PDF/A)"}
          </Menu.Item>
        )}
        {archiveUrl && archiveMail && (
          <Menu.Item onClick={archiveMailDialog.open}>
            Archiv per E-Mail senden
          </Menu.Item>
        )}
        {canShare && <Menu.Item onClick={share.open}>Teilen</Menu.Item>}
        {registration && (
          <Menu.Item onClick={registrationDialog.open}>
            Helfer-Registrierung
          </Menu.Item>
        )}
        {status !== "closed" && (
          <Menu.Item
            disabled={setDefaultViewDisabled}
            onClick={setDefaultViewConfirmation.open}
          >
            Standard-Ausschnitt festlegen
          </Menu.Item>
        )}
        {frameOperationLog && (
          <Menu.Item onClick={log.open}>Technisches Protokoll</Menu.Item>
        )}
        <Menu.Item component={Link} href="/">
          Zur allgemeinen Lagekarte
        </Menu.Item>
        <Menu.Item component={Link} href="/uebersicht">
          Zur Lageführung
        </Menu.Item>
        <Menu.Divider />
        <ColorSchemeMenuItems />
      </Menu.Dropdown>
    </Menu>
  );

  return (
    <AppShell
      header={{ height: HEADER_HEIGHT }}
      // Bei offener Bildschirmtastatur weicht die Leiste: „collapsed" gibt der
      // Hauptansicht die Höhe zurück; ausgehängt ist sie auch nicht mehr per
      // Tab erreichbar.
      footer={{
        height: { base: FOOTER_HEIGHT, sm: 0 },
        collapsed: keyboardOpen,
      }}
      padding={0}
    >
      <AppShell.Header>
        <Group
          h="100%"
          px="md"
          justify="space-between"
          wrap="nowrap"
          visibleFrom="sm"
          data-testid="desktop-header"
        >
          <Group gap="xs" wrap="nowrap" style={{ minWidth: 0 }}>
            {frameOperationNumber && (
              <Text c="dimmed" fw={600} style={{ flexShrink: 0 }}>
                {frameOperationNumber}
              </Text>
            )}
            <Title order={4}>{frameOperationName}</Title>
            <ExerciseBadge exercise={exercise} />
          </Group>
          <Group gap="sm" wrap="nowrap">
            <OfflineIndicator
              connected={connected}
              connecting={connecting}
              loadedAt={loadedAt}
            />
            {onOpenMapWindow && (
              <Button
                size="xs"
                variant="default"
                leftSection={<IconMap size={16} />}
                onClick={onOpenMapWindow}
              >
                Karte
              </Button>
            )}
            {onOpenDashboardWindow && (
              <Button
                size="xs"
                variant="default"
                leftSection={<IconLayoutDashboard size={16} />}
                onClick={onOpenDashboardWindow}
              >
                Dashboard
              </Button>
            )}
            {status === "planned" && plannedStart && (
              <Text size="sm">Beginn {formatPlannedStart(plannedStart)}</Text>
            )}
            {help}
            {statusBadge}
            {menu}
          </Group>
        </Group>

        <Group
          h="100%"
          px="sm"
          gap="xs"
          wrap="nowrap"
          hiddenFrom="sm"
          data-testid="mobile-header"
        >
          <Title order={4} style={{ flex: 1, minWidth: 0 }}>
            <Popover
              position="bottom-start"
              withArrow
              width={280}
              styles={{ dropdown: { maxWidth: "calc(100vw - 24px)" } }}
            >
              <Popover.Target>
                <UnstyledButton style={{ display: "block", width: "100%" }}>
                  <Text
                    size="sm"
                    fw={600}
                    truncate
                    component="span"
                    style={{ display: "block" }}
                  >
                    {frameOperationName}
                  </Text>
                </UnstyledButton>
              </Popover.Target>
              <Popover.Dropdown>
                {frameOperationNumber && (
                  <Text size="sm" c="dimmed">
                    {frameOperationNumber}
                  </Text>
                )}
                <Text size="sm">{frameOperationName}</Text>
              </Popover.Dropdown>
            </Popover>
          </Title>
          <ExerciseBadge exercise={exercise} />
          <OfflineIndicator
            connected={connected}
            connecting={connecting}
            loadedAt={loadedAt}
            compact
          />
          {help}
          {statusBadge}
          {menu}
        </Group>
      </AppShell.Header>
      {!keyboardOpen && (
        <AppShell.Footer hiddenFrom="sm">{navigation}</AppShell.Footer>
      )}
      <AppShell.Main>
        <Box
          h={
            "calc(100dvh - var(--app-shell-header-offset, 0rem) - var(--app-shell-footer-offset, 0rem))"
          }
        >
          {children}
        </Box>
      </AppShell.Main>
      {onExpand && (
        <ConfirmationModal
          opened={expandOpened}
          onClose={() => {
            expandConfirmation.close();
            focusMenuButton();
          }}
          title="Zum Rahmeneinsatz erweitern"
          confirmLabel="Erweitern"
          confirmColor="blue"
          onConfirm={onExpand}
        >
          <Text>
            Der Einsatz läuft als „Einsatz 1“ unter dem Rahmeneinsatz „
            {frameOperationName}“ weiter; danach lassen sich Abschnitte und
            weitere Einsätze anlegen. Nicht umkehrbar.
          </Text>
        </ConfirmationModal>
      )}
      {onChangePlannedStart && (
        <Modal
          opened={plannedStartOpened}
          onClose={() => {
            plannedStartDialog.close();
            focusMenuButton();
          }}
          title="Geplanten Beginn ändern"
        >
          <PlannedStartForm
            plannedStart={plannedStart}
            onSave={onChangePlannedStart}
            onSaved={() => {
              plannedStartDialog.close();
              focusMenuButton();
            }}
          />
        </Modal>
      )}
      {onOpenService && (
        <OpenServiceConfirmation
          name={frameOperationName}
          opened={openServiceOpened}
          onClose={() => {
            openServiceConfirmation.close();
            focusMenuButton();
          }}
          onConfirm={onOpenService}
          conflicts={startConflicts}
        />
      )}
      <Modal.Stack>
        <Modal
          stackId="ansichtslinks-teilen"
          opened={shareOpened}
          onClose={share.close}
          returnFocus={false}
          onExitTransitionEnd={focusMenuButton}
          title="Ansichtslinks teilen"
        >
          <ViewLinkPanel
            links={viewLinks}
            onCreate={onCreateViewLink}
            onRevoke={onRevokeViewLink}
          />
        </Modal>
        {registration && (
          <Modal
            stackId="helfer-registrierung"
            opened={registrationOpened}
            onClose={registrationDialog.close}
            returnFocus={false}
            onExitTransitionEnd={focusMenuButton}
            title="Helfer-Registrierung"
          >
            <RegistrationPanel {...registration} />
          </Modal>
        )}
        <Modal
          stackId="technisches-einsatzprotokoll"
          opened={logOpened}
          onClose={log.close}
          returnFocus={false}
          onExitTransitionEnd={focusMenuButton}
          title="Technisches Einsatzprotokoll"
          size="lg"
        >
          <FrameOperationLogPanel entries={frameOperationLog ?? []} />
        </Modal>
      </Modal.Stack>
      <ConfirmationModal
        opened={setDefaultViewConfirmationOpened}
        onClose={setDefaultViewConfirmation.close}
        title="Standard-Ausschnitt festlegen"
        confirmLabel="Festlegen"
        confirmColor="blue"
        onConfirm={onSetDefaultView}
        onExited={focusMenuButton}
      >
        <Text>
          Der aktuelle Kartenausschnitt wird zum Standard-Ausschnitt dieses
          Rahmeneinsatzes.
        </Text>
      </ConfirmationModal>
      {archiveMail && (
        <ArchiveMailDialog
          opened={archiveMailOpened}
          onClose={archiveMailDialog.close}
          number={frameOperationNumber ?? ""}
          name={frameOperationName}
          preset={archiveMail.preset}
          onSend={archiveMail.onSend}
        />
      )}
    </AppShell>
  );
}
