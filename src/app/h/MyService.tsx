"use client";

import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Container,
  Group,
  List,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { LogoutButton } from "@/app/account/LogoutButton";
import { BackLink } from "@/app/BackLink";
import {
  dequeue,
  isStuck,
  noQueuedEntries,
  queuedEntries,
  subscribeQueue,
} from "@/journal/offline-queue";
import { QueuedJournalEntry } from "@/journal/QueuedJournalEntry";
import { type SendQueuedEntry, useOfflineSync } from "@/journal/useOfflineSync";
import { useFrameOperationEvents } from "@/map/useFrameOperationEvents";
import { formatBerlinShort } from "@/time/berlin-clock";
import { PushSettings, type PushSettingsProps } from "./PushSettings";
import { StepUp, type StepUpProps } from "./StepUp";

/** Wie oft „Mein Dienst“ ohne Live-Verbindung nachsieht, ob sich die Einteilung geändert hat. */
const REFRESH_MS = 30_000;

export interface MyServiceEntryProps {
  frameOperationId: string;
  frameOperationName: string;
  since: string;
  assignment: {
    place: "fuehrung" | "fahrzeug" | "uhs" | "bereitstellungsraum";
    placeName: string;
    functionLabel: string;
    colleagues: { name: string; functionLabel: string }[];
  } | null;
  note: string | null;
}

export interface MyServiceProps {
  /** „Vico Vogelgesang (STM)“. */
  displayName: string;
  username: string;
  /** Offene Rahmeneinsätze, in denen der Helfer anwesend ist. */
  entries: MyServiceEntryProps[];
  /**
   * Auf einem Fahrzeug oder Trupp: Patienten erfassen und die eigenen
   * Protokolle, im Dienst `frameOperationId`.
   */
  patients?: { frameOperationId: string; node: ReactNode };
  /**
   * In einer UHS: ob die Belegungstafel offen ist; als UHS-Leitung erst nach
   * dem Schritt nach oben zum zweiten Faktor.
   */
  /**
   * In einer UHS: ob die Belegungstafel offen ist und ob dort ein UHS-Tablet
   * arbeitet, für das diese Person noch keine Tablet-PIN hat.
   */
  uhs?: { frameOperationId: string; open: boolean; needsTabletPin: boolean };
  stepUp: StepUpProps;
  /** Für Admin und Führung: der Weg zurück zur Übersicht. */
  backToLead?: boolean;
  /** Benachrichtigungen auf diesem Gerät (Spezifikation 24, Etappe 4). */
  push?: PushSettingsProps;
  logout: () => Promise<void>;
  /**
   * ETB-Einträge, die dieses Gerät offline geschrieben hat, gehen auch von
   * hier nach: Nach dem Abschluss endet die Einteilung in der Führung, und
   * die Lageansicht ist dann nicht mehr erreichbar (Nachtrag nach Abschluss).
   */
  offlineJournal?: { author: string; send: SendQueuedEntry };
  /** Für Tests: ersetzt die Live-Verbindung. */
  eventsHook?: typeof useFrameOperationEvents;
}

/**
 * „Mein Dienst“ (Spezifikation 24): bewusst schlank und fürs Handy. Bis die
 * Führung einteilt, sieht der Helfer nur, wo er anwesend ist; danach seine
 * Stelle, Funktion und Kollegen, die Notiz der Führung und auf einem
 * Fahrzeug oder Trupp zuerst das Erfassen von Patienten. Die Seite folgt
 * Änderungen von selbst.
 */
export function MyService(props: MyServiceProps) {
  const reachable = useRefreshWhileReachable();

  return (
    <Container size="xs" px="sm" py="md">
      {props.patients && <LiveRefresh eventsHook={props.eventsHook} />}
      <Stack gap="md">
        {!reachable && (
          <Alert color="orange">
            <Text size="sm">
              Keine Verbindung zum Server. Die Seite aktualisiert sich, sobald
              das Netz zurück ist. Patienten bis dahin auf Papier erfassen.
            </Text>
          </Alert>
        )}
        {props.offlineJournal && <QueuedEntries {...props.offlineJournal} />}
        {props.backToLead && <BackLink href="/uebersicht" label="Übersicht" />}
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <Stack gap={0} style={{ minWidth: 0 }}>
            <Title order={1} size="h3">
              Mein Dienst
            </Title>
            <Text size="sm" c="dimmed" truncate>
              {props.displayName}
            </Text>
          </Stack>
          <LogoutButton action={props.logout} />
        </Group>
        {props.entries.length === 0 ? (
          <Card withBorder>
            <Stack gap="xs">
              <Text fw={700}>Du bist gerade in keinem Dienst.</Text>
              {props.backToLead ? (
                <Text size="sm">
                  Wirst du in einem Rahmeneinsatz eingeteilt, etwa auf ein
                  Fahrzeug oder in eine UHS, steht es hier.
                </Text>
              ) : (
                <Text size="sm">
                  Vor Ort zeigt die Führung einen Registrierungs-QR. Scanne ihn
                  mit diesem Handy, dann bist du als anwesend gemeldet.
                </Text>
              )}
            </Stack>
          </Card>
        ) : (
          props.entries.map((entry) => (
            <Entry
              key={entry.frameOperationId}
              entry={entry}
              patients={
                props.patients?.frameOperationId === entry.frameOperationId
                  ? props.patients.node
                  : undefined
              }
              uhs={
                props.uhs?.frameOperationId === entry.frameOperationId
                  ? props.uhs
                  : undefined
              }
              stepUp={props.stepUp}
            />
          ))
        )}
        {props.push && <PushSettings {...props.push} />}
        <Anchor component={Link} href="/account" size="sm">
          Konto: Passwort, Passkey, Tablet-PIN ({props.username})
        </Anchor>
      </Stack>
    </Container>
  );
}

function Entry({
  entry,
  patients,
  uhs,
  stepUp,
}: {
  entry: MyServiceEntryProps;
  patients?: ReactNode;
  uhs?: { open: boolean; needsTabletPin: boolean };
  stepUp: StepUpProps;
}) {
  const { assignment } = entry;
  if (!assignment) {
    return (
      <Card withBorder>
        <Stack gap="xs">
          <Text fw={700}>{entry.frameOperationName}</Text>
          <Text size="sm">
            Anwesend seit {formatBerlinShort(entry.since)}. Die Führung teilt
            dich ein; danach siehst du hier deine Aufgabe.
          </Text>
        </Stack>
      </Card>
    );
  }
  return (
    <Stack gap="md">
      <Text size="sm">
        {entry.frameOperationName}: <b>{assignment.functionLabel}</b>{" "}
        {PLACE_PREPOSITION[assignment.place]} <b>{assignment.placeName}</b>
      </Text>
      {patients}
      {!patients && (
        <Card withBorder>
          <Group justify="space-between" wrap="nowrap">
            <Title order={2} size="h4">
              {assignment.placeName}
            </Title>
            <Badge variant="light">{assignment.functionLabel}</Badge>
          </Group>
          {assignment.place === "fuehrung" && (
            <Button
              component={Link}
              href={`/rahmeneinsaetze/${entry.frameOperationId}`}
              size="xl"
              h={80}
              fullWidth
              mt="sm"
            >
              Lage öffnen
            </Button>
          )}
          {assignment.place === "fuehrung" && (
            <Anchor
              component={Link}
              href={`/m/${entry.frameOperationId}`}
              size="sm"
              ta="center"
              display="block"
              mt="xs"
            >
              Nur ansehen: Lageüberblick fürs Handy
            </Anchor>
          )}
          {uhs?.open && (
            <Button
              component={Link}
              href="/patienten"
              size="xl"
              h={80}
              fullWidth
              mt="sm"
            >
              Belegungstafel öffnen
            </Button>
          )}
          {uhs?.needsTabletPin && (
            <Alert color="orange" mt="sm" p="sm">
              <Text size="sm">
                In deiner UHS steht ein UHS-Tablet. Entsperrt wird es mit deinem
                Namen und deiner Tablet-PIN, die du einmal setzt.
              </Text>
              <Anchor component={Link} href="/account" size="sm" fw={700}>
                Tablet-PIN setzen
              </Anchor>
            </Alert>
          )}
          {uhs && !uhs.open && (
            <Stack gap="sm" mt="sm">
              <Text size="sm">
                Als UHS-Leitung siehst du alle Protokolle der UHS. Dafür
                bestätigst du dich einmal mit deinem zweiten Faktor.
              </Text>
              <StepUp {...stepUp} />
            </Stack>
          )}
        </Card>
      )}
      <Colleagues assignment={assignment} />
      {entry.note && (
        <Card withBorder>
          <Text fw={700} size="sm" mb={4}>
            Hinweis der Führung
          </Text>
          <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
            {entry.note}
          </Text>
        </Card>
      )}
    </Stack>
  );
}

const PLACE_PREPOSITION: Record<
  NonNullable<MyServiceEntryProps["assignment"]>["place"],
  string
> = {
  fuehrung: "in der",
  fahrzeug: "auf",
  uhs: "in",
  bereitstellungsraum: "im",
};

function Colleagues({
  assignment,
}: {
  assignment: NonNullable<MyServiceEntryProps["assignment"]>;
}) {
  const title =
    assignment.place === "fahrzeug"
      ? "Besatzung"
      : `Mit dir ${PLACE_PREPOSITION[assignment.place]} ${assignment.placeName}`;
  return (
    <Card withBorder>
      <Text fw={700} size="sm" mb={4}>
        {title}
      </Text>
      {assignment.colleagues.length === 0 ? (
        <Text size="sm" c="dimmed">
          Außer dir ist hier niemand eingeteilt.
        </Text>
      ) : (
        <List size="sm" spacing={2} listStyleType="none">
          {assignment.colleagues.map((c) => (
            <List.Item key={`${c.name}-${c.functionLabel}`}>
              {c.name}{" "}
              <Text span c="dimmed" size="sm">
                · {c.functionLabel}
              </Text>
            </List.Item>
          ))}
        </List>
      )}
    </Card>
  );
}

/**
 * Lädt die Seite alle {@link REFRESH_MS} neu, aber nur, wenn der Server
 * antwortet: Ohne Netz fiele `router.refresh` auf eine volle Navigation
 * zurück, und das Handy zeigte die Fehlerseite des Browsers. Meldet das
 * Gerät sein Netz zurück, sieht es gleich nach. Liefert, ob der Server
 * zuletzt erreichbar war.
 */
function useRefreshWhileReachable(): boolean {
  const router = useRouter();
  const [reachable, setReachable] = useState(true);
  useEffect(() => {
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      const ok = await serverAnswers();
      setReachable(ok);
      if (ok) router.refresh();
    };
    const timer = setInterval(() => void check(), REFRESH_MS);
    const onOnline = () => void check();
    window.addEventListener("online", onOnline);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", onOnline);
    };
  }, [router]);
  return reachable;
}

/** Ob der Server antwortet, über die Gesundheitsprüfung ohne Anmeldung. */
async function serverAnswers(): Promise<boolean> {
  try {
    return (await fetch("/gesund", { cache: "no-store" })).ok;
  } catch {
    return false;
  }
}

/** Auf einem Fahrzeug: Alarm und Protokolle kommen live wie am Helfergerät. */
function LiveRefresh(props: { eventsHook?: typeof useFrameOperationEvents }) {
  const router = useRouter();
  const eventsHook = props.eventsHook ?? useFrameOperationEvents;
  eventsHook("/patienten/events", () => router.refresh());
  return null;
}

const etbEntries = (n: number) =>
  n === 1 ? "1 ETB-Eintrag" : `${n} ETB-Einträge`;

/**
 * Sendet die wartenden ETB-Einträge dieses Geräts nach und sagt, wie viele es
 * sind. Abgewiesene und wiederholt scheiternde stehen einzeln da, mit Zeit,
 * ETB und Text zum Kopieren: Die Lageansicht ist nach dem Ende der Einteilung
 * oft nicht mehr erreichbar, und außer diesem Gerät hat niemand den Text.
 * Nur die unter dem eigenen Namen geschriebenen.
 */
function QueuedEntries({
  author,
  send,
}: {
  author: string;
  send: SendQueuedEntry;
}) {
  useOfflineSync(author, send);
  const own = useSyncExternalStore(
    subscribeQueue,
    queuedEntries,
    noQueuedEntries,
  ).filter((e) => e.device.author === author);
  const troubled = own.filter((e) => e.error !== undefined || isStuck(e));
  const refused = own.filter((e) => e.error !== undefined).length;
  const waiting = own.length - refused;
  if (own.length === 0) return null;
  return (
    <Stack gap="xs">
      <Alert color={troubled.length > 0 ? "red" : "blue"}>
        {waiting > 0 && (
          <Text size="sm">
            {etbEntries(waiting)} dieses Geräts{" "}
            {waiting === 1 ? "wird" : "werden"} übertragen.
          </Text>
        )}
        {refused > 0 && (
          <Text size="sm">
            {etbEntries(refused)} dieses Geräts nicht übertragen. Bitte den Text
            kopieren und der Führung geben; erst danach verwerfen.
          </Text>
        )}
      </Alert>
      {troubled.map((entry) => (
        <QueuedJournalEntry
          key={entry.device.id}
          entry={entry}
          showTarget
          onDiscard={() => dequeue(entry.device.id)}
        />
      ))}
    </Stack>
  );
}
