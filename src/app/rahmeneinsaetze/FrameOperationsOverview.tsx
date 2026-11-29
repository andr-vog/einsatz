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
import type { ActionResult } from "@/app/action-result";
import { FrameOperationLifecycleActions } from "./FrameOperationLifecycleActions";
import {
  type FrameOperationFormAction,
  NewFrameOperationForm,
} from "./NewFrameOperationForm";

export interface FrameOperationSummary {
  id: string;
  name: string;
  description: string | null;
  status: "active" | "closed";
  /** Die offenen Einsätze („E 1 …“), die ein Abschluss mit abschließt. */
  openIncidents?: string[];
}

const noop = async () => {};
const succeed = async (): Promise<ActionResult> => ({});

export function FrameOperationsOverview({
  frameOperations,
  createAction,
  onCloseFrameOperation = succeed,
  onReopenFrameOperation = succeed,
  onLogout = noop,
  isAdmin = false,
  canLead = false,
  traccarProblem = null,
}: {
  frameOperations: FrameOperationSummary[];
  createAction: FrameOperationFormAction;
  onCloseFrameOperation?: (frameOperationId: string) => Promise<ActionResult>;
  onReopenFrameOperation?: (frameOperationId: string) => Promise<ActionResult>;
  onLogout?: () => void | Promise<void>;
  isAdmin?: boolean;
  /** Rahmeneinsätze anlegen, abschließen, wieder öffnen und Stammdaten pflegen (Admin und Führung). */
  canLead?: boolean;
  /** Was an der Traccar-Konfiguration nicht stimmt; nur Admins sehen es. */
  traccarProblem?: string | null;
}) {
  const [opened, { open, close }] = useDisclosure(false);

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={1}>Rahmeneinsätze</Title>
        <Group gap="sm">
          {isAdmin && (
            <>
              <Anchor component={Link} href="/admin/users" size="sm">
                Nutzerverwaltung
              </Anchor>
              <Anchor component={Link} href="/admin/systemprotokoll" size="sm">
                Systemprotokoll
              </Anchor>
              <Anchor component={Link} href="/admin/einstellungen" size="sm">
                Einstellungen
              </Anchor>
            </>
          )}
          {canLead && (
            <Anchor component={Link} href="/admin/stammdaten" size="sm">
              Stammdaten
            </Anchor>
          )}
          <Anchor component={Link} href="/account" size="sm">
            Konto
          </Anchor>
          <Button variant="subtle" size="sm" onClick={() => onLogout()}>
            Abmelden
          </Button>
          {canLead && <Button onClick={open}>Neuer Rahmeneinsatz</Button>}
        </Group>
      </Group>

      {isAdmin && traccarProblem && (
        <Alert color="yellow" role="alert" title="Traccar">
          {traccarProblem}
        </Alert>
      )}

      {frameOperations.length === 0 ? (
        <Text c="dimmed">
          {canLead
            ? "Noch kein Rahmeneinsatz. Eröffne den ersten."
            : "Du bist noch keinem Rahmeneinsatz zugewiesen."}
        </Text>
      ) : (
        <Stack>
          {frameOperations.map((frameOperation) => (
            <Card key={frameOperation.id} withBorder padding="md">
              <Group justify="space-between" wrap="nowrap" align="flex-start">
                <Anchor
                  component={Link}
                  href={`/rahmeneinsaetze/${frameOperation.id}`}
                  underline="never"
                  c="inherit"
                  style={{ flex: 1, minWidth: 0 }}
                >
                  <Text fw={600} style={{ overflowWrap: "anywhere" }}>
                    {frameOperation.name}
                  </Text>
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
                <Group gap="xs" wrap="nowrap" style={{ flexShrink: 0 }}>
                  <Badge
                    color={
                      frameOperation.status === "active" ? "green" : "gray"
                    }
                  >
                    {frameOperation.status === "active"
                      ? "aktiv"
                      : "abgeschlossen"}
                  </Badge>
                  {canLead && (
                    <FrameOperationLifecycleActions
                      name={frameOperation.name}
                      status={frameOperation.status}
                      openIncidents={frameOperation.openIncidents}
                      onClose={() => onCloseFrameOperation(frameOperation.id)}
                      onReopen={() => onReopenFrameOperation(frameOperation.id)}
                    />
                  )}
                </Group>
              </Group>
            </Card>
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
    </Stack>
  );
}
