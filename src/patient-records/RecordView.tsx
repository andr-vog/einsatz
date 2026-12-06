"use client";

import {
  Badge,
  Box,
  Button,
  Group,
  Image,
  Paper,
  Stack,
  Table,
  Text,
  Textarea,
  Title,
} from "@mantine/core";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import type { ActionResult } from "@/app/action-result";
import { ErrorAlert } from "@/app/ErrorAlert";
import {
  bodyMapOf,
  declarationOf,
  GCS,
  gcsSum,
  measuresOf,
  SAMPLER,
  samplerOf,
  VITAL_SIGNS,
  vitalsColumns,
  vitalsOf,
  XABCDE,
  type XabcdeAssessment,
  xabcdeOf,
} from "./blocks";
import { CLOSURE_LABELS, recordLabel } from "./closures";
import { BodyOutline } from "./RecordBlocks";
import type { RecordData } from "./record-data";
import { ageOn, formatDateTime, formatValue, timeOfDay } from "./record-format";
import { isEmptyValue, isSignature, itemKey, itemType } from "./record-values";
import type { TemplateBlockItem, TemplateItem } from "./template";
import { renderDeclarationText } from "./template";

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** Je Messwert der zuletzt gemessene, mit Uhrzeit: „HF 84 /min (13:39)“. */
function latestVitals(data: RecordData): string[] {
  const xabcde = xabcdeOf(data.values.xabcde);
  const vitals = vitalsOf(data.values.messwerte);
  const columns = vitalsColumns(vitals, xabcde).reverse();
  return VITAL_SIGNS.flatMap((v) => {
    for (const column of columns) {
      const value = column.fromAssessment
        ? (xabcde.assessments.find((a) => a.id === column.id)?.vitals?.[v.id] ??
          "")
        : (vitals.cells[v.id]?.[column.id] ?? "");
      if (value.trim()) {
        return [`${v.label} ${value} ${v.unit} (${timeOfDay(column.at)})`];
      }
    }
    return [];
  });
}

/** Alle Maßnahmen mit Zeit: aus der Maßnahmenliste und den xABCDE-Beurteilungen. */
function allMeasures(data: RecordData): { at: string; text: string }[] {
  const list = measuresOf(data.values.massnahmen).items.map((m) => ({
    at: m.at,
    text: m.text,
  }));
  for (const a of xabcdeOf(data.values.xabcde).assessments) {
    for (const items of Object.values(a.measures ?? {})) {
      for (const m of items ?? []) list.push({ at: a.at, text: m });
    }
  }
  return list.sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * Die Kurzübersicht für die Übergabe an den Rettungsdienst: wer, was, die
 * letzten Messwerte und was getan wurde.
 */
export function HandoverSummary({
  data,
  now,
}: {
  data: RecordData;
  now: Date;
}) {
  const v = data.values;
  const age = ageOn(text(v["personalien.geburtsdatum"]), now);
  const name = [text(v["personalien.vorname"]), text(v["personalien.nachname"])]
    .filter(Boolean)
    .join(" ");
  const person = [
    name,
    text(v["personalien.geschlecht"]),
    age !== null ? `${age} Jahre` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const vitals = latestVitals(data);
  const measures = allMeasures(data);
  const lastAssessment = xabcdeOf(v.xabcde).assessments.at(-1);
  const gcs = lastAssessment ? gcsSum(lastAssessment.gcs ?? {}) : null;
  return (
    <Paper withBorder p="md">
      <Stack gap="xs">
        <Title order={2} size="h4">
          Kurzübersicht
        </Title>
        {person && <SummaryLine label="Patient">{person}</SummaryLine>}
        {text(v["befund.verdachtsdiagnose"]) && (
          <SummaryLine label="Verdachtsdiagnose">
            {text(v["befund.verdachtsdiagnose"])}
          </SummaryLine>
        )}
        {text(v["befund.notfallsituation"]) && (
          <SummaryLine label="Notfallsituation">
            {text(v["befund.notfallsituation"])}
          </SummaryLine>
        )}
        {(vitals.length > 0 || gcs !== null) && (
          <SummaryLine label="Letzte Messwerte">
            {vitals.join(" · ")}
            {gcs !== null ? ` · GCS ${gcs}` : ""}
          </SummaryLine>
        )}
        {measures.length > 0 && (
          <SummaryLine label="Maßnahmen">
            {measures.map((m) => `${timeOfDay(m.at)} ${m.text}`).join(" · ")}
          </SummaryLine>
        )}
        {text(v["befund.naca"]) && (
          <SummaryLine label="NACA">{text(v["befund.naca"])}</SummaryLine>
        )}
      </Stack>
    </Paper>
  );
}

function SummaryLine({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <Group gap="xs" align="flex-start" wrap="nowrap">
      <Text size="sm" c="dimmed" w={150} style={{ flexShrink: 0 }}>
        {label}
      </Text>
      <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
        {children}
      </Text>
    </Group>
  );
}

export interface RecordViewProps {
  data: RecordData;
  /** „übergabe“ zeigt die Kurzübersicht oben und lässt die Statistik weg. */
  variant: "voll" | "übergabe";
  now: Date;
  /** Unter der Ansicht, z. B. das Formular für einen Nachtrag. */
  children?: ReactNode;
}

/**
 * Ein Protokoll zum Lesen und Drucken: nur ausgefüllte Felder,
 * Unterschriften als Bild, die Kette der Übergaben, Nachträge und der
 * Änderungsverlauf.
 */
export function RecordView({ data, variant, now, children }: RecordViewProps) {
  const sections = data.content.sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        const key = itemKey(item);
        if (variant === "übergabe" && key.startsWith("statistik."))
          return false;
        return !isEmptyValue(data.values[key]);
      }),
    }))
    .filter((s) => s.items.length > 0);
  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-start">
        <Box>
          <Title order={1} size="h3">
            {recordLabel(data.number)} · {data.kindLabel}
          </Title>
          <Text size="sm" c="dimmed">
            angelegt {formatDateTime(data.createdAt)} von {data.createdBy}
            {data.incident
              ? ` · E ${data.incident.number} ${data.incident.title}`
              : ""}
          </Text>
          <Text size="sm" c="dimmed">
            {data.status === "offen"
              ? `offen bei ${data.holder}`
              : `abgeschlossen ${data.closedAt ? formatDateTime(data.closedAt) : ""}${
                  data.closure ? ` · ${CLOSURE_LABELS[data.closure]}` : ""
                }${data.closedBy ? ` · ${data.closedBy}` : ""}`}
          </Text>
        </Box>
        <Group gap="xs" className="no-print">
          {data.lateEntry && <Badge variant="light">nacherfasst</Badge>}
          <Button variant="default" onClick={() => window.print()}>
            Drucken
          </Button>
        </Group>
      </Group>
      {data.confidentialHidden && (
        <Text size="sm" c="dimmed">
          Erhöhte Vertraulichkeit: Name und Anschrift sieht nur die versorgende
          Stelle und die Führung.
        </Text>
      )}
      {variant === "übergabe" && <HandoverSummary data={data} now={now} />}
      {sections.map((section) => (
        <Paper
          key={section.id}
          withBorder
          p="md"
          style={{ breakInside: "avoid" }}
        >
          <Stack gap="sm">
            <Title order={2} size="h4">
              {section.title}
            </Title>
            {section.items.map((item) => (
              <ItemView
                key={itemKey(item)}
                item={item}
                data={data}
                sectionTitle={section.title}
              />
            ))}
          </Stack>
        </Paper>
      ))}
      {data.addenda.length > 0 && (
        <Paper withBorder p="md">
          <Stack gap="xs">
            <Title order={2} size="h4">
              Nachträge
            </Title>
            {data.addenda.map((a) => (
              <Box key={`${a.createdAt}-${a.createdBy}`}>
                <Text size="xs" c="dimmed">
                  {formatDateTime(a.createdAt)} · {a.createdBy}
                </Text>
                <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
                  {a.text}
                </Text>
              </Box>
            ))}
          </Stack>
        </Paper>
      )}
      {children}
      {variant === "voll" && <HolderChain data={data} />}
      {variant === "voll" && <History data={data} />}
    </Stack>
  );
}

/** Wer das Protokoll wann führte. */
export function HolderChain({ data }: { data: RecordData }) {
  return (
    <Stack gap={2}>
      <Text size="sm" fw={600}>
        Geführt von
      </Text>
      {data.holders.map((h) => (
        <Text key={h.since} size="sm">
          {h.holder}: {formatDateTime(h.since)}
          {h.until ? ` bis ${formatDateTime(h.until)}` : ""}
        </Text>
      ))}
      {data.placements.length > 0 && (
        <>
          <Text size="sm" fw={600} mt="xs">
            Bereiche
          </Text>
          {data.placements.map((p) => (
            <Text key={p.since} size="sm">
              {p.section}: {formatDateTime(p.since)}
              {p.until ? ` bis ${formatDateTime(p.until)}` : ""}
            </Text>
          ))}
        </>
      )}
    </Stack>
  );
}

/** Der Änderungsverlauf: wer was wann eintrug, ohne die Werte selbst. */
export function History({ data }: { data: RecordData }) {
  if (data.history.length === 0) return null;
  return (
    <details>
      <summary>
        <Text component="span" size="sm" fw={600}>
          Verlauf ({data.history.length} Änderungen)
        </Text>
      </summary>
      <Stack gap={2} mt="xs">
        {[...data.history].reverse().map((h) => (
          <Text key={`${h.changedAt}-${h.key}`} size="xs">
            {formatDateTime(h.changedAt)} · {h.changedBy} · {h.label}
          </Text>
        ))}
      </Stack>
    </details>
  );
}

function ItemView({
  item,
  data,
  sectionTitle,
}: {
  item: TemplateItem;
  data: RecordData;
  sectionTitle: string;
}) {
  const key = itemKey(item);
  const value = data.values[key];
  if (item.kind === "block") {
    return (
      <BlockView
        item={item}
        data={data}
        label={item.label === sectionTitle ? null : item.label}
      />
    );
  }
  if (isSignature(value)) {
    return (
      <Box>
        <Text size="sm" c="dimmed">
          {item.label}
        </Text>
        <SignatureImage image={value.image} label={item.label} />
      </Box>
    );
  }
  return (
    <Group gap="xs" align="flex-start" wrap="nowrap">
      <Text size="sm" c="dimmed" w={200} style={{ flexShrink: 0 }}>
        {item.label}
      </Text>
      <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
        {formatValue(itemType(item), value)}
      </Text>
    </Group>
  );
}

function SignatureImage({ image, label }: { image: string; label: string }) {
  return (
    <Box
      bg="white"
      style={{
        border: "1px solid #ccc",
        borderRadius: 4,
        display: "inline-block",
      }}
    >
      <Image
        src={image}
        alt={`Unterschrift: ${label}`}
        h={70}
        w="auto"
        fit="contain"
      />
    </Box>
  );
}

function BlockView({
  item,
  data,
  label,
}: {
  item: TemplateBlockItem;
  data: RecordData;
  /** Die Überschrift; null, wenn der Abschnitt schon so heißt. */
  label: string | null;
}) {
  const value = data.values[item.key];
  switch (item.key) {
    case "xabcde":
      return (
        <Stack gap="sm">
          {label && <Text fw={600}>{label}</Text>}
          {xabcdeOf(value).assessments.map((a) => (
            <AssessmentView key={a.id} assessment={a} />
          ))}
        </Stack>
      );
    case "messwerte":
      return <VitalsView label={label} data={data} />;
    case "sampler": {
      const sampler = samplerOf(value);
      return (
        <Stack gap={4}>
          {label && <Text fw={600}>{label}</Text>}
          {SAMPLER.map((area) => {
            const chosen = area.groups.flatMap(
              (g) => sampler.choices[g.id] ?? [],
            );
            const note = sampler.notes[area.letter] ?? "";
            if (chosen.length === 0 && !note.trim()) return null;
            return (
              <Text key={area.letter} size="sm">
                <b>{area.letter.toUpperCase()}</b> {area.title}:{" "}
                {[chosen.join(", "), note].filter(Boolean).join(" – ")}
              </Text>
            );
          })}
        </Stack>
      );
    }
    case "massnahmen":
      return (
        <Stack gap={2}>
          {label && <Text fw={600}>{label}</Text>}
          {measuresOf(value).items.map((m) => (
            <Text key={m.id} size="sm">
              {timeOfDay(m.at)} {m.text}
            </Text>
          ))}
        </Stack>
      );
    case "koerperskizze": {
      const marks = bodyMapOf(value).marks;
      return (
        <Stack gap="xs">
          {label && <Text fw={600}>{label}</Text>}
          <Group gap="xl">
            {(["vorn", "hinten"] as const).map((side) => (
              <BodyOutline
                key={side}
                side={side}
                marks={marks.filter((m) => m.side === side)}
              />
            ))}
          </Group>
          {marks.map((m, i) => (
            <Text key={m.id} size="sm">
              {i + 1} ({m.side}): {m.note}
            </Text>
          ))}
        </Stack>
      );
    }
    case "verweigerung":
    case "einwilligung":
    case "aufklaerung": {
      const declaration = declarationOf(value);
      const body = data.snapshot.texts[item.key]?.body ?? "";
      return (
        <Stack gap="xs">
          {label && <Text fw={600}>{label}</Text>}
          <Text size="xs" style={{ whiteSpace: "pre-wrap" }}>
            {renderDeclarationText(body, data.snapshot.organization)}
          </Text>
          {declaration.consent && (
            <Text size="sm">Einwilligung: {declaration.consent}</Text>
          )}
          {declaration.unable && (
            <Text size="sm">
              Patient ist nicht in der Lage zuzustimmen oder abzulehnen.
            </Text>
          )}
          {declaration.understood && (
            <Text size="sm">Hinweise verstanden.</Text>
          )}
          {declaration.signature && isSignature(declaration.signature) && (
            <SignatureImage
              image={declaration.signature.image}
              label={item.label}
            />
          )}
        </Stack>
      );
    }
    default:
      return null;
  }
}

function AssessmentView({ assessment: a }: { assessment: XabcdeAssessment }) {
  const gcs = gcsSum(a.gcs ?? {});
  return (
    <Box>
      <Text size="sm" fw={600}>
        Beurteilung {timeOfDay(a.at)}
      </Text>
      {XABCDE.map((area) => {
        const findings = area.findings.flatMap((g) =>
          (a.findings?.[g.id] ?? []).map((f) => `${g.label}: ${f}`),
        );
        const vitals = area.vitals
          .map((v) =>
            a.vitals?.[v.id] ? `${v.label} ${a.vitals[v.id]} ${v.unit}` : "",
          )
          .filter(Boolean);
        const measures = a.measures?.[area.letter] ?? [];
        const note = a.notes?.[area.letter] ?? "";
        const parts = [...findings, ...vitals];
        if (area.letter === "d" && gcs !== null) {
          parts.push(`GCS ${gcs} (${GCS.map((g) => a.gcs[g.id]).join("/")})`);
        }
        if (measures.length > 0)
          parts.push(`Maßnahmen: ${measures.join(", ")}`);
        if (note.trim()) parts.push(note);
        if (parts.length === 0) return null;
        return (
          <Text key={area.letter} size="sm">
            <b>{area.letter.toUpperCase()}</b> {parts.join(" · ")}
          </Text>
        );
      })}
    </Box>
  );
}

function VitalsView({
  label,
  data,
}: {
  label: string | null;
  data: RecordData;
}) {
  const vitals = vitalsOf(data.values.messwerte);
  const xabcde = xabcdeOf(data.values.xabcde);
  const columns = vitalsColumns(vitals, xabcde);
  const rows = [
    ...VITAL_SIGNS.map((v) => ({ id: v.id, label: `${v.label} (${v.unit})` })),
    ...vitals.rows,
  ];
  const cell = (rowId: string, column: (typeof columns)[number]) =>
    column.fromAssessment
      ? (xabcde.assessments.find((a) => a.id === column.id)?.vitals?.[rowId] ??
        "")
      : (vitals.cells[rowId]?.[column.id] ?? "");
  const filled = rows.filter((r) =>
    columns.some((c) => cell(r.id, c).trim() !== ""),
  );
  if (filled.length === 0) return null;
  return (
    <Stack gap={4}>
      {label && <Text fw={600}>{label}</Text>}
      <Box style={{ overflowX: "auto" }}>
        <Table withTableBorder withColumnBorders fz="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th />
              {columns.map((c) => (
                <Table.Th key={c.id}>
                  {timeOfDay(c.at)}
                  {c.fromAssessment ? " (ABCDE)" : ""}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {filled.map((r) => (
              <Table.Tr key={r.id}>
                <Table.Td>{r.label}</Table.Td>
                {columns.map((c) => (
                  <Table.Td key={c.id}>{cell(r.id, c)}</Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Box>
    </Stack>
  );
}

/**
 * Ein Nachtrag an ein abgeschlossenes Protokoll: Das Protokoll selbst bleibt
 * unverändert, der Nachtrag steht mit Zeit und Urheber darunter.
 */
export function AddendumForm({
  recordId,
  onAdd,
}: {
  recordId: string;
  onAdd: (recordId: string, text: string) => Promise<ActionResult>;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Paper withBorder p="md" className="no-print">
      <Stack gap="xs">
        <Textarea
          label="Nachtrag"
          description="Das abgeschlossene Protokoll bleibt, wie es ist; der Nachtrag steht darunter."
          autosize
          minRows={2}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
        />
        <ErrorAlert error={error} onClose={() => setError(null)} />
        <Group justify="flex-end">
          <Button
            disabled={!text.trim()}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const result = await onAdd(recordId, text);
                if (result.error) {
                  setError(result.error);
                  return;
                }
                setText("");
                router.refresh();
              } finally {
                setBusy(false);
              }
            }}
          >
            Nachtrag speichern
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}
