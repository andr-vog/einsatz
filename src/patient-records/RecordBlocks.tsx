"use client";

import {
  Accordion,
  ActionIcon,
  Box,
  Button,
  Checkbox,
  Group,
  NativeSelect,
  Paper,
  Radio,
  ScrollArea,
  Stack,
  Table,
  Tabs,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { useState } from "react";
import {
  type BodyMapValue,
  type BodyMark,
  COMMON_MEASURES,
  type DeclarationValue,
  GCS,
  type GcsArea,
  gcsSum,
  type MeasuresValue,
  SAMPLER,
  type SamplerValue,
  VITAL_SIGNS,
  type VitalsValue,
  XABCDE,
  type XabcdeAssessment,
  type XabcdeValue,
} from "./blocks";
import { catalogBlock } from "./field-catalog";
import { ChoiceChips } from "./RecordFields";
import { fromLocalInput, timeOfDay, toLocalInput } from "./record-format";
import { SignatureField } from "./SignaturePad";
import type { TemplateBlockItem, TemplateSnapshot } from "./template";

/** Eine neue Kennung für eine Zeile eines Bausteins. */
export function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Werte eines Bausteins, auch wenn noch nichts oder Unbrauchbares gespeichert ist. */
export function xabcdeOf(value: unknown): XabcdeValue {
  const list =
    isObject(value) && Array.isArray(value.assessments)
      ? value.assessments
      : [];
  return { assessments: list as XabcdeAssessment[] };
}

export function vitalsOf(value: unknown): VitalsValue {
  const v = isObject(value) ? value : {};
  return {
    columns: Array.isArray(v.columns)
      ? (v.columns as VitalsValue["columns"])
      : [],
    rows: Array.isArray(v.rows) ? (v.rows as VitalsValue["rows"]) : [],
    cells: isObject(v.cells) ? (v.cells as VitalsValue["cells"]) : {},
  };
}

export function samplerOf(value: unknown): SamplerValue {
  const v = isObject(value) ? value : {};
  return {
    choices: isObject(v.choices) ? (v.choices as SamplerValue["choices"]) : {},
    notes: isObject(v.notes) ? (v.notes as SamplerValue["notes"]) : {},
  };
}

export function measuresOf(value: unknown): MeasuresValue {
  const v = isObject(value) ? value : {};
  return {
    items: Array.isArray(v.items) ? (v.items as MeasuresValue["items"]) : [],
  };
}

export function bodyMapOf(value: unknown): BodyMapValue {
  const v = isObject(value) ? value : {};
  return { marks: Array.isArray(v.marks) ? (v.marks as BodyMark[]) : [] };
}

export function declarationOf(value: unknown): DeclarationValue {
  return isObject(value) ? (value as DeclarationValue) : {};
}

export interface BlockInputProps {
  item: TemplateBlockItem;
  snapshot: TemplateSnapshot;
  /** Alle aktuellen Werte; die Messwerttabelle zeigt auch die der xABCDE-Beurteilungen. */
  values: Record<string, unknown>;
  setValue: (key: string, value: unknown) => void;
  offerNow: boolean;
  disabled?: boolean;
}

/** Ein fest eingebauter Fachbaustein in der Erfassung. */
export function BlockInput(props: BlockInputProps) {
  const { item, values, setValue } = props;
  const value = values[item.key];
  const set = (next: unknown) => setValue(item.key, next);
  switch (item.key) {
    case "xabcde":
      return <XabcdeInput {...props} value={xabcdeOf(value)} onChange={set} />;
    case "messwerte":
      return <VitalsInput {...props} value={vitalsOf(value)} onChange={set} />;
    case "sampler":
      return (
        <SamplerInput
          value={samplerOf(value)}
          onChange={set}
          disabled={props.disabled}
        />
      );
    case "massnahmen":
      return (
        <MeasuresInput
          value={measuresOf(value)}
          onChange={set}
          disabled={props.disabled}
        />
      );
    case "koerperskizze":
      return (
        <BodyMapInput
          value={bodyMapOf(value)}
          onChange={set}
          disabled={props.disabled}
        />
      );
    case "verweigerung":
    case "einwilligung":
    case "aufklaerung":
      return (
        <DeclarationInput
          kind={item.key}
          label={item.label}
          text={props.snapshot.texts[item.key]?.body ?? ""}
          value={declarationOf(value)}
          onChange={set}
          disabled={props.disabled}
        />
      );
    default:
      return (
        <Text c="dimmed">{catalogBlock(item.key)?.label ?? item.key}</Text>
      );
  }
}

function XabcdeInput(
  props: BlockInputProps & {
    value: XabcdeValue;
    onChange: (value: XabcdeValue) => void;
  },
) {
  const { assessments } = props.value;
  const [active, setActive] = useState<string | null>(
    assessments.at(-1)?.id ?? null,
  );
  const current =
    assessments.find((a) => a.id === active) ?? assessments.at(-1);
  const update = (changed: XabcdeAssessment) =>
    props.onChange({
      assessments: assessments.map((a) => (a.id === changed.id ? changed : a)),
    });
  const add = () => {
    const assessment: XabcdeAssessment = {
      id: newId(),
      at: new Date().toISOString(),
      findings: {},
      measures: {},
      notes: {},
      vitals: {},
      gcs: {},
    };
    props.onChange({ assessments: [...assessments, assessment] });
    setActive(assessment.id);
  };
  return (
    <Stack gap="sm">
      <Group gap="xs">
        <Tabs value={current?.id ?? null} onChange={setActive} variant="pills">
          <Tabs.List>
            {assessments.map((a) => (
              <Tabs.Tab key={a.id} value={a.id}>
                {timeOfDay(a.at)}
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>
        <Button
          size="xs"
          variant="light"
          onClick={add}
          disabled={props.disabled}
        >
          + Beurteilung
        </Button>
      </Group>
      {!current && <Text c="dimmed">Noch keine Beurteilung.</Text>}
      {current && (
        <Stack gap="sm">
          <TextInput
            label="Zeitpunkt"
            type="datetime-local"
            value={toLocalInput(current.at)}
            onChange={(e) => {
              const at = fromLocalInput(e.currentTarget.value);
              if (at) update({ ...current, at });
            }}
            disabled={props.disabled}
            w={240}
          />
          <Accordion
            multiple
            variant="separated"
            defaultValue={["x", "a", "b", "c", "d", "e"]}
          >
            {XABCDE.map((area) => (
              <Accordion.Item key={area.letter} value={area.letter}>
                <Accordion.Control>
                  <Text fw={600}>
                    {area.letter.toUpperCase()} –{" "}
                    {area.title.split(" – ")[1] ?? area.title}
                  </Text>
                </Accordion.Control>
                <Accordion.Panel>
                  <Stack gap="sm">
                    {area.findings.map((group) => (
                      <Stack key={group.id} gap={4}>
                        <Text size="sm" fw={500}>
                          {group.label}
                        </Text>
                        <ChoiceChips
                          choices={group.choices}
                          value={current.findings[group.id] ?? []}
                          multiple={!group.single}
                          disabled={props.disabled}
                          onChange={(next) =>
                            update({
                              ...current,
                              findings: {
                                ...current.findings,
                                [group.id]: next,
                              },
                            })
                          }
                        />
                      </Stack>
                    ))}
                    {area.letter === "d" && (
                      <Group gap="sm" align="flex-end">
                        {GCS.map((g) => (
                          <NativeSelect
                            key={g.id}
                            label={g.label}
                            value={String(current.gcs[g.id as GcsArea] ?? "")}
                            disabled={props.disabled}
                            data={[
                              { value: "", label: "–" },
                              ...g.points.map(([p, text]) => ({
                                value: String(p),
                                label: `${p} – ${text}`,
                              })),
                            ]}
                            onChange={(e) => {
                              const gcs = { ...current.gcs };
                              if (e.currentTarget.value) {
                                gcs[g.id as GcsArea] = Number(
                                  e.currentTarget.value,
                                );
                              } else {
                                delete gcs[g.id as GcsArea];
                              }
                              update({ ...current, gcs });
                            }}
                          />
                        ))}
                        <Text fw={600}>GCS {gcsSum(current.gcs) ?? "–"}</Text>
                      </Group>
                    )}
                    {area.vitals.length > 0 && (
                      <Group gap="sm">
                        {area.vitals.map((v) => (
                          <TextInput
                            key={v.id}
                            label={`${v.label} (${v.unit})`}
                            inputMode={v.id === "rr" ? "text" : "decimal"}
                            w={140}
                            value={current.vitals[v.id] ?? ""}
                            disabled={props.disabled}
                            onChange={(e) =>
                              update({
                                ...current,
                                vitals: {
                                  ...current.vitals,
                                  [v.id]: e.currentTarget.value,
                                },
                              })
                            }
                          />
                        ))}
                      </Group>
                    )}
                    {area.measures.length > 0 && (
                      <Stack gap={4}>
                        <Text size="sm" fw={500}>
                          Maßnahmen
                        </Text>
                        <ChoiceChips
                          choices={area.measures}
                          value={current.measures[area.letter] ?? []}
                          multiple
                          disabled={props.disabled}
                          onChange={(next) =>
                            update({
                              ...current,
                              measures: {
                                ...current.measures,
                                [area.letter]: next,
                              },
                            })
                          }
                        />
                      </Stack>
                    )}
                    <Textarea
                      placeholder="Freitext"
                      autosize
                      minRows={1}
                      value={current.notes[area.letter] ?? ""}
                      disabled={props.disabled}
                      onChange={(e) =>
                        update({
                          ...current,
                          notes: {
                            ...current.notes,
                            [area.letter]: e.currentTarget.value,
                          },
                        })
                      }
                    />
                  </Stack>
                </Accordion.Panel>
              </Accordion.Item>
            ))}
          </Accordion>
        </Stack>
      )}
    </Stack>
  );
}

/** Eine Spalte der Tabelle: eigene Messung oder eine xABCDE-Beurteilung. */
export interface VitalsTableColumn {
  id: string;
  at: string;
  fromAssessment: boolean;
}

/** Die Spalten der Messwerttabelle nach der Zeit, mit denen der Beurteilungen. */
export function vitalsColumns(
  vitals: VitalsValue,
  xabcde: XabcdeValue,
): VitalsTableColumn[] {
  return [
    ...vitals.columns.map((c) => ({ ...c, fromAssessment: false })),
    ...xabcde.assessments.map((a) => ({
      id: a.id,
      at: a.at,
      fromAssessment: true,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));
}

function VitalsInput(
  props: BlockInputProps & {
    value: VitalsValue;
    onChange: (value: VitalsValue) => void;
  },
) {
  const { value, values, setValue, onChange, disabled } = props;
  const xabcde = xabcdeOf(values.xabcde);
  const columns = vitalsColumns(value, xabcde);
  const rows = [
    ...VITAL_SIGNS.map((v) => ({ id: v.id, label: `${v.label} (${v.unit})` })),
    ...value.rows,
  ];
  const [newRow, setNewRow] = useState("");
  const cell = (rowId: string, column: VitalsTableColumn) =>
    column.fromAssessment
      ? (xabcde.assessments.find((a) => a.id === column.id)?.vitals[rowId] ??
        "")
      : (value.cells[rowId]?.[column.id] ?? "");
  const setCell = (rowId: string, column: VitalsTableColumn, text: string) => {
    if (column.fromAssessment) {
      setValue("xabcde", {
        assessments: xabcde.assessments.map((a) =>
          a.id === column.id
            ? { ...a, vitals: { ...a.vitals, [rowId]: text } }
            : a,
        ),
      });
      return;
    }
    onChange({
      ...value,
      cells: {
        ...value.cells,
        [rowId]: { ...value.cells[rowId], [column.id]: text },
      },
    });
  };
  return (
    <Stack gap="sm">
      <ScrollArea type="auto">
        <Table withTableBorder withColumnBorders miw={300}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Messwert</Table.Th>
              {columns.map((c) => (
                <Table.Th key={c.id} style={{ whiteSpace: "nowrap" }}>
                  {timeOfDay(c.at)}
                  {c.fromAssessment ? " (ABCDE)" : ""}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((row) => (
              <Table.Tr key={row.id}>
                <Table.Td style={{ whiteSpace: "nowrap" }}>
                  {row.label}
                </Table.Td>
                {columns.map((c) => (
                  <Table.Td key={c.id} p={2}>
                    <TextInput
                      size="sm"
                      w={88}
                      aria-label={`${row.label} ${timeOfDay(c.at)}`}
                      value={cell(row.id, c)}
                      disabled={disabled}
                      onChange={(e) =>
                        setCell(row.id, c, e.currentTarget.value)
                      }
                    />
                  </Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </ScrollArea>
      <Group gap="xs">
        <Button
          variant="light"
          disabled={disabled}
          onClick={() =>
            onChange({
              ...value,
              columns: [
                ...value.columns,
                { id: newId(), at: new Date().toISOString() },
              ],
            })
          }
        >
          + Messung
        </Button>
        <TextInput
          placeholder="Weitere Zeile, z. B. Schmerz"
          value={newRow}
          disabled={disabled}
          onChange={(e) => setNewRow(e.currentTarget.value)}
        />
        <Button
          variant="default"
          disabled={disabled || !newRow.trim()}
          onClick={() => {
            onChange({
              ...value,
              rows: [...value.rows, { id: newId(), label: newRow.trim() }],
            });
            setNewRow("");
          }}
        >
          Zeile hinzufügen
        </Button>
      </Group>
    </Stack>
  );
}

function SamplerInput({
  value,
  onChange,
  disabled,
}: {
  value: SamplerValue;
  onChange: (value: SamplerValue) => void;
  disabled?: boolean;
}) {
  return (
    <Accordion multiple variant="separated">
      {SAMPLER.map((area) => (
        <Accordion.Item key={area.letter} value={area.letter}>
          <Accordion.Control>
            <Text fw={600}>
              {area.letter.toUpperCase()} – {area.title}
            </Text>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap="sm">
              {area.groups.map((group) => (
                <Stack key={group.id} gap={4}>
                  <Text size="sm" fw={500}>
                    {group.label}
                  </Text>
                  <ChoiceChips
                    choices={group.choices}
                    value={value.choices[group.id] ?? []}
                    multiple={!group.single}
                    disabled={disabled}
                    onChange={(next) =>
                      onChange({
                        ...value,
                        choices: { ...value.choices, [group.id]: next },
                      })
                    }
                  />
                </Stack>
              ))}
              <Textarea
                placeholder="Freitext"
                autosize
                minRows={1}
                value={value.notes[area.letter] ?? ""}
                disabled={disabled}
                onChange={(e) =>
                  onChange({
                    ...value,
                    notes: {
                      ...value.notes,
                      [area.letter]: e.currentTarget.value,
                    },
                  })
                }
              />
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
      ))}
    </Accordion>
  );
}

function MeasuresInput({
  value,
  onChange,
  disabled,
}: {
  value: MeasuresValue;
  onChange: (value: MeasuresValue) => void;
  disabled?: boolean;
}) {
  const [text, setText] = useState("");
  const add = (measure: string) =>
    onChange({
      items: [
        ...value.items,
        { id: newId(), at: new Date().toISOString(), text: measure },
      ],
    });
  return (
    <Stack gap="sm">
      {value.items.map((item) => (
        <Group key={item.id} gap="xs" wrap="nowrap" align="flex-end">
          <TextInput
            type="datetime-local"
            aria-label="Zeit der Maßnahme"
            value={toLocalInput(item.at)}
            disabled={disabled}
            w={210}
            onChange={(e) => {
              const at = fromLocalInput(e.currentTarget.value);
              if (!at) return;
              onChange({
                items: value.items.map((i) =>
                  i.id === item.id ? { ...i, at } : i,
                ),
              });
            }}
          />
          <TextInput
            aria-label="Maßnahme"
            value={item.text}
            disabled={disabled}
            style={{ flex: 1 }}
            onChange={(e) => {
              const changed = e.currentTarget.value;
              onChange({
                items: value.items.map((i) =>
                  i.id === item.id ? { ...i, text: changed } : i,
                ),
              });
            }}
          />
          <ActionIcon
            variant="subtle"
            color="gray"
            size="lg"
            aria-label="Maßnahme entfernen"
            disabled={disabled}
            onClick={() =>
              onChange({ items: value.items.filter((i) => i.id !== item.id) })
            }
          >
            ✕
          </ActionIcon>
        </Group>
      ))}
      <Group gap={6}>
        {COMMON_MEASURES.map((m) => (
          <Button
            key={m}
            size="compact-md"
            variant="default"
            disabled={disabled}
            onClick={() => add(m)}
          >
            {m}
          </Button>
        ))}
      </Group>
      <Group gap="xs">
        <TextInput
          placeholder="Weitere Maßnahme"
          value={text}
          disabled={disabled}
          style={{ flex: 1 }}
          onChange={(e) => setText(e.currentTarget.value)}
        />
        <Button
          variant="light"
          disabled={disabled || !text.trim()}
          onClick={() => {
            add(text.trim());
            setText("");
          }}
        >
          + jetzt
        </Button>
      </Group>
    </Stack>
  );
}

/** Ein schlichter Körperumriss; Markierungen liegen in Anteilen darauf. */
export function BodyOutline({
  side,
  marks,
  onTap,
}: {
  side: "vorn" | "hinten";
  marks: BodyMark[];
  onTap?: (x: number, y: number) => void;
}) {
  return (
    <Box style={{ textAlign: "center" }}>
      <Text size="sm" c="dimmed">
        {side}
      </Text>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Eine Stelle am Körper lässt sich nur zeigen; die Beschreibung jeder Markierung ist ein Textfeld. */}
      <svg
        viewBox="0 0 100 220"
        width={120}
        height={264}
        role="img"
        aria-label={`Körperskizze ${side}`}
        style={{
          cursor: onTap ? "crosshair" : undefined,
          touchAction: "manipulation",
        }}
        onClick={(event) => {
          if (!onTap) return;
          const rect = event.currentTarget.getBoundingClientRect();
          onTap(
            (event.clientX - rect.left) / rect.width,
            (event.clientY - rect.top) / rect.height,
          );
        }}
      >
        <g fill="none" stroke="currentColor" strokeWidth={1.5} opacity={0.6}>
          <circle cx={50} cy={18} r={12} />
          <path d="M38 32 h24 l14 10 l10 60 h-9 l-9 -48 v70 l6 86 h-12 l-12 -80 l-12 80 h-12 l6 -86 v-70 l-9 48 h-9 l10 -60 z" />
        </g>
        {marks.map((m, i) => (
          <g key={m.id}>
            <circle cx={m.x * 100} cy={m.y * 220} r={5} fill="#c92a2a" />
            <text
              x={m.x * 100}
              y={m.y * 220 + 3}
              fontSize={7}
              textAnchor="middle"
              fill="#fff"
            >
              {i + 1}
            </text>
          </g>
        ))}
      </svg>
    </Box>
  );
}

function BodyMapInput({
  value,
  onChange,
  disabled,
}: {
  value: BodyMapValue;
  onChange: (value: BodyMapValue) => void;
  disabled?: boolean;
}) {
  const numbered = value.marks.map((m, i) => ({ ...m, n: i + 1 }));
  const tap = (side: "vorn" | "hinten") => (x: number, y: number) => {
    if (disabled) return;
    onChange({
      marks: [...value.marks, { id: newId(), side, x, y, note: "" }],
    });
  };
  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed">
        Auf die Stelle tippen, dann beschreiben.
      </Text>
      <Group justify="center" gap="xl">
        {(["vorn", "hinten"] as const).map((side) => (
          <BodyOutline
            key={side}
            side={side}
            marks={value.marks.filter((m) => m.side === side)}
            onTap={tap(side)}
          />
        ))}
      </Group>
      {numbered.map((m) => (
        <Group key={m.id} gap="xs" wrap="nowrap">
          <Text fw={600} w={60}>
            {m.n} ({m.side})
          </Text>
          <TextInput
            aria-label={`Markierung ${m.n}`}
            placeholder="z. B. Schürfwunde"
            value={m.note}
            disabled={disabled}
            style={{ flex: 1 }}
            onChange={(e) => {
              const note = e.currentTarget.value;
              onChange({
                marks: value.marks.map((x) =>
                  x.id === m.id ? { ...x, note } : x,
                ),
              });
            }}
          />
          <ActionIcon
            variant="subtle"
            color="gray"
            size="lg"
            aria-label={`Markierung ${m.n} entfernen`}
            disabled={disabled}
            onClick={() =>
              onChange({ marks: value.marks.filter((x) => x.id !== m.id) })
            }
          >
            ✕
          </ActionIcon>
        </Group>
      ))}
    </Stack>
  );
}

function DeclarationInput({
  kind,
  label,
  text,
  value,
  onChange,
  disabled,
}: {
  kind: "verweigerung" | "einwilligung" | "aufklaerung";
  label: string;
  text: string;
  value: DeclarationValue;
  onChange: (value: DeclarationValue) => void;
  disabled?: boolean;
}) {
  return (
    <Stack gap="sm">
      <Paper withBorder p="sm" bg="var(--mantine-color-default-hover)">
        <Text size="sm" style={{ whiteSpace: "pre-wrap" }}>
          {text}
        </Text>
      </Paper>
      {kind === "einwilligung" && (
        <>
          <Radio.Group
            value={value.consent ?? ""}
            onChange={(consent) =>
              onChange({ ...value, consent: consent as "ja" | "nein" })
            }
          >
            <Group gap="lg">
              <Radio
                value="ja"
                label="Ja, ich willige ein"
                disabled={disabled}
                size="md"
              />
              <Radio value="nein" label="Nein" disabled={disabled} size="md" />
            </Group>
          </Radio.Group>
          <Checkbox
            label="Patient ist nicht in der Lage zuzustimmen oder abzulehnen"
            checked={value.unable === true}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...value, unable: e.currentTarget.checked })
            }
          />
        </>
      )}
      {kind === "aufklaerung" && (
        <Checkbox
          label="Hinweise verstanden"
          checked={value.understood === true}
          disabled={disabled}
          onChange={(e) =>
            onChange({ ...value, understood: e.currentTarget.checked })
          }
        />
      )}
      <SignatureField
        label={label}
        value={value.signature ?? null}
        disabled={disabled}
        onChange={(signature) => {
          const next = { ...value };
          if (signature) next.signature = signature;
          else delete next.signature;
          onChange(next);
        }}
      />
    </Stack>
  );
}
