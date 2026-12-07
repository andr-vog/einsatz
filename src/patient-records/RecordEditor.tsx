"use client";

import {
  Badge,
  Box,
  Button,
  Group,
  Modal,
  NativeSelect,
  Paper,
  Radio,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { ActionResult } from "@/app/action-result";
import { ConfirmationModal } from "@/app/ConfirmationModal";
import { ErrorAlert } from "@/app/ErrorAlert";
import {
  CLOSURE_LABELS,
  CLOSURES,
  type Closure,
  recordLabel,
} from "./closures";
import { BlockInput } from "./RecordBlocks";
import { FieldInput } from "./RecordFields";
import { History, HolderChain } from "./RecordView";
import type { RecordData } from "./record-data";
import { formatDateTime } from "./record-format";
import { itemKey, itemType } from "./record-values";

/** Wie lange nach der letzten Eingabe gespeichert wird. */
const AUTOSAVE_MS = 2_000;

export interface RecordEditorProps {
  data: RecordData;
  /** Offene Einsätze zum Verknüpfen. */
  incidents: { id: string; label: string }[];
  /** Die UHS, an die übergeben werden kann. */
  stations: { id: string; name: string }[];
  onSave: (
    recordId: string,
    changes: { key: string; value: unknown; base: string | null }[],
  ) => Promise<ActionResult & { versions?: Record<string, string> }>;
  onClose: (
    recordId: string,
    input: { closure: string; callSign?: string; destination?: string },
  ) => Promise<FinishResult>;
  onHandOver: (recordId: string, stationId: string) => Promise<FinishResult>;
  /**
   * Schließt den Einsatz ab, nach dem das Gerät nach Abschluss oder Übergabe
   * fragt; ohne fragt es nicht.
   */
  onCloseIncident?: (incidentId: string) => Promise<ActionResult>;
  onLinkIncident: (
    recordId: string,
    incidentId: string | null,
  ) => Promise<ActionResult>;
  /** Steht unter dem Kopf, etwa „An UHS ankündigen“ am Helfergerät. */
  header?: ReactNode;
}

/** Abschluss oder Übergabe; mit dem Einsatz, nach dessen Abschluss gefragt wird. */
export type FinishResult = ActionResult & {
  incidentToClose?: { id: string; label: string };
};

interface Edit {
  value: unknown;
  /** Der Stand des Felds, den das Gerät vor der Änderung kannte. */
  base: string | null;
}

/**
 * Die Erfassung eines offenen Protokolls am Gerät: die Abschnitte der
 * Vorlage mit großen Auswahlknöpfen und Bausteinen; gespeichert wird kurz
 * nach der Eingabe und mit „Speichern“. Jede Änderung nennt den Stand, den
 * das Gerät kannte – hat ein anderes Gerät das Feld inzwischen geändert,
 * lehnt der Server ab, statt still zu überschreiben.
 */
export function RecordEditor(props: RecordEditorProps) {
  const { data } = props;
  const router = useRouter();
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  // Nach Abschluss oder Übergabe: ob auch der Einsatz abgeschlossen wird.
  const [askIncident, setAskIncident] = useState<{
    id: string;
    label: string;
    then: () => void;
  } | null>(null);
  // Gespeichertes, bis der Server das Protokoll neu liefert: sonst sprängen
  // Felder kurz auf den alten Wert zurück, und die nächste Änderung nennte
  // einen veralteten Stand.
  const [saved, setSaved] = useState<{
    data: RecordData;
    values: Record<string, { value: unknown; version: string }>;
  } | null>(null);
  const editsRef = useRef(edits);
  editsRef.current = edits;
  const dataRef = useRef(data);
  dataRef.current = data;
  const savingRef = useRef(false);

  const overlay = saved?.data === data ? saved.values : {};
  const values: Record<string, unknown> = { ...data.values };
  for (const [key, entry] of Object.entries(overlay)) values[key] = entry.value;
  for (const [key, edit] of Object.entries(edits)) values[key] = edit.value;
  const dirty = Object.keys(edits).length > 0;

  const setValue = (key: string, value: unknown) => {
    setEdits((current) => ({
      ...current,
      [key]: {
        value,
        base:
          key in current
            ? current[key].base
            : (overlay[key]?.version ?? data.versions[key] ?? null),
      },
    }));
  };

  const save = useCallback(async (): Promise<boolean> => {
    if (savingRef.current) return false;
    const pending = editsRef.current;
    const changes = Object.entries(pending).map(([key, edit]) => ({
      key,
      value: edit.value,
      base: edit.base,
    }));
    if (changes.length === 0) return true;
    savingRef.current = true;
    setSaving(true);
    const before = dataRef.current;
    try {
      const result = await props.onSave(before.id, changes);
      if (result.error || !result.versions) {
        setError(result.error ?? "Das Speichern hat nicht geklappt.");
        return false;
      }
      const versions = result.versions;
      setSaved((current) => {
        const kept = current?.data === before ? current.values : {};
        const next = { ...kept };
        for (const change of changes) {
          const version = versions[change.key];
          if (version) next[change.key] = { value: change.value, version };
        }
        return { data: before, values: next };
      });
      // Was seit dem Absenden erneut geändert wurde, bleibt offen, nun auf
      // dem eben gespeicherten Stand.
      setEdits((current) => {
        const next: Record<string, Edit> = {};
        for (const [key, edit] of Object.entries(current)) {
          if (edit.value === pending[key]?.value) continue;
          next[key] = { value: edit.value, base: versions[key] ?? edit.base };
        }
        return next;
      });
      setError(null);
      setSavedAt(new Date().toISOString());
      router.refresh();
      return true;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [props.onSave, router]);

  // Jede Eingabe schiebt das Speichern auf.
  useEffect(() => {
    if (Object.keys(edits).length === 0 || error) return;
    const timer = setTimeout(() => void save(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [edits, error, save]);

  // Wer das Protokoll verlässt („Übersicht“), bevor das Speichern nach der
  // Eingabe greift, verliert nichts: Offenes geht beim Verlassen noch raus.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(
    () => () => {
      if (Object.keys(editsRef.current).length > 0) void saveRef.current();
    },
    [],
  );

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const people = [...new Set(data.history.map((h) => h.changedBy))];
  const offerNow = !data.lateEntry;

  return (
    <Stack gap="md" pb={80}>
      <Group justify="space-between" align="flex-start">
        <Box>
          <Title order={1} size="h3">
            {recordLabel(data.number)} · {data.kindLabel}
          </Title>
          <Text size="sm" c="dimmed">
            {`angelegt ${formatDateTime(data.createdAt)} von ${data.createdBy} · bei ${data.holder}`}
          </Text>
        </Box>
        <Group gap="xs">
          {data.lateEntry && <Badge variant="light">nacherfasst</Badge>}
          <Button
            variant="default"
            component={Link}
            href={`/patienten/${data.number}/uebergabe`}
          >
            Übergabe-Ansicht
          </Button>
        </Group>
      </Group>

      {props.header}

      {props.incidents.length > 0 || data.incident ? (
        <NativeSelect
          label="Einsatz"
          value={data.incident?.id ?? ""}
          onChange={async (e) => {
            const result = await props.onLinkIncident(
              data.id,
              e.currentTarget.value || null,
            );
            if (result.error) setError(result.error);
            else router.refresh();
          }}
          data={[
            { value: "", label: "ohne Einsatz" },
            ...(data.incident &&
            !props.incidents.some((i) => i.id === data.incident?.id)
              ? [
                  {
                    value: data.incident.id,
                    label: `E ${data.incident.number} ${data.incident.title}`,
                  },
                ]
              : []),
            ...props.incidents.map((i) => ({ value: i.id, label: i.label })),
          ]}
        />
      ) : null}

      <ErrorAlert error={error} onClose={() => setError(null)} />

      {data.content.sections.map((section) => (
        <Paper key={section.id} withBorder p="md">
          <Stack gap="md">
            <Title order={2} size="h4">
              {section.title}
            </Title>
            {section.items.map((item) => {
              const key = itemKey(item);
              if (item.kind === "block") {
                return (
                  <Stack key={key} gap="xs">
                    {item.label !== section.title && (
                      <Text fw={600}>{item.label}</Text>
                    )}
                    <BlockInput
                      item={item}
                      snapshot={data.snapshot}
                      values={values}
                      setValue={setValue}
                      offerNow={offerNow}
                    />
                  </Stack>
                );
              }
              const type = itemType(item);
              if (!type) return null;
              return (
                <FieldInput
                  key={key}
                  item={item}
                  type={type}
                  snapshot={data.snapshot}
                  value={values[key]}
                  onChange={(value) => setValue(key, value)}
                  people={people}
                  offerNow={offerNow}
                />
              );
            })}
          </Stack>
        </Paper>
      ))}

      <HolderChain data={data} />
      <History data={data} />

      <Box
        pos="sticky"
        bottom={0}
        py="sm"
        bg="var(--mantine-color-body)"
        style={{
          borderTop: "1px solid var(--mantine-color-default-border)",
          zIndex: 5,
        }}
      >
        <Group justify="space-between" wrap="nowrap">
          <Text size="sm" c="dimmed">
            {saving
              ? "speichert …"
              : dirty
                ? "nicht gespeichert"
                : savedAt
                  ? "gespeichert"
                  : ""}
          </Text>
          <Group gap="xs" wrap="nowrap">
            <Button variant="default" onClick={() => setClosing(true)}>
              Abschließen
            </Button>
            <Button
              onClick={() => void save()}
              loading={saving}
              disabled={!dirty}
            >
              Speichern
            </Button>
          </Group>
        </Group>
      </Box>

      <CloseModal
        opened={closing}
        stations={props.stations}
        onCancel={() => setClosing(false)}
        onConfirm={async (input) => {
          if (!(await save())) return { error: "Erst speichern." };
          const result =
            "handOverTo" in input
              ? await props.onHandOver(data.id, input.handOverTo)
              : await props.onClose(data.id, input);
          if (!result.error) {
            setClosing(false);
            const then =
              "handOverTo" in input
                ? () => router.push("/patienten")
                : () => router.refresh();
            if (result.incidentToClose && props.onCloseIncident) {
              setAskIncident({ ...result.incidentToClose, then });
            } else {
              then();
            }
          }
          return result;
        }}
      />
      <ConfirmationModal
        opened={askIncident !== null}
        title="Einsatz auch abschließen?"
        confirmLabel="Einsatz abschließen"
        cancelLabel="Einsatz bleibt offen"
        onClose={() => {
          askIncident?.then();
          setAskIncident(null);
        }}
        onConfirm={async () => {
          if (!askIncident || !props.onCloseIncident) return {};
          return props.onCloseIncident(askIncident.id);
        }}
      >
        <Text size="sm">
          {askIncident?.label} abschließen? Das Fahrzeug ist dann wieder frei.
        </Text>
      </ConfirmationModal>
    </Stack>
  );
}

/** Wie die Versorgung am Gerät endet: ein Abschluss oder die Übergabe an eine UHS. */
type End =
  | { closure: Closure; callSign?: string; destination?: string }
  | { handOverTo: string };

const UHS_PREFIX = "uhs:";

function CloseModal({
  opened,
  stations,
  onCancel,
  onConfirm,
}: {
  opened: boolean;
  /** Die UHS, an die sich übergeben lässt („Übergabe an UHS 1“). */
  stations: { id: string; name: string }[];
  onCancel: () => void;
  onConfirm: (end: End) => Promise<ActionResult>;
}) {
  const [choice, setChoice] = useState("");
  const [callSign, setCallSign] = useState("");
  const [destination, setDestination] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handOver = choice.startsWith(UHS_PREFIX);
  const closure = handOver ? null : (choice as Closure | "");
  return (
    <Modal opened={opened} onClose={onCancel} title="Protokoll abschließen">
      <Stack gap="sm">
        <Radio.Group
          label="Wie endet die Versorgung?"
          value={choice}
          onChange={setChoice}
        >
          <Stack gap="xs" mt="xs">
            {CLOSURES.map((c) => (
              <Radio key={c} value={c} label={CLOSURE_LABELS[c]} size="md" />
            ))}
            {stations.map((s) => (
              <Radio
                key={s.id}
                value={`${UHS_PREFIX}${s.id}`}
                label={`Übergabe an ${s.name}`}
                size="md"
              />
            ))}
          </Stack>
        </Radio.Group>
        <Text size="sm" c="dimmed">
          {handOver
            ? "Die UHS führt das Protokoll weiter."
            : "Danach lässt sich nichts mehr ändern, nur noch ein Nachtrag schreiben."}
        </Text>
        {closure === "rettungsdienst" && (
          <>
            <TextInput
              label="Funkrufname"
              placeholder="z. B. RTW 1/83-1"
              value={callSign}
              onChange={(e) => setCallSign(e.currentTarget.value)}
            />
            <TextInput
              label="Transportziel"
              value={destination}
              onChange={(e) => setDestination(e.currentTarget.value)}
            />
          </>
        )}
        <ErrorAlert error={error} onClose={() => setError(null)} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onCancel}>
            Abbrechen
          </Button>
          <Button
            disabled={!choice}
            loading={busy}
            onClick={async () => {
              if (!choice) return;
              setBusy(true);
              try {
                const result = await onConfirm(
                  handOver
                    ? { handOverTo: choice.slice(UHS_PREFIX.length) }
                    : {
                        closure: choice as Closure,
                        ...(closure === "rettungsdienst"
                          ? { callSign, destination }
                          : {}),
                      },
                );
                setError(result.error ?? null);
              } finally {
                setBusy(false);
              }
            }}
          >
            {handOver ? "Übergeben" : "Abschließen"}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
