import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  DEFAULT_DECLARATION_TEXTS,
  DEFAULT_TEMPLATES,
} from "@/patient-records/default-templates";
import {
  catalogBlock,
  DECLARATION_TEXT_LABELS,
  DECLARATION_TEXTS,
  type DeclarationText,
  isDeclarationText,
  isProtocolKind,
  PROTOCOL_KIND_LABELS,
  PROTOCOL_KINDS,
  type ProtocolKind,
} from "@/patient-records/field-catalog";
import {
  type PatientStatistics,
  renderDeclarationText,
  type TemplateContent,
  type TemplateSnapshot,
} from "@/patient-records/template";
import type { Db, Queryable } from "@/server/db/db";
import { appendSystemLogEntry } from "@/server/systemlog/system-log";
import { assertText, ValidationError } from "@/server/validation";
import { assertTemplateContent, hasAnyItem } from "./template-content";

/**
 * Protokollvorlagen und ihre gemeinsamen Einstellungen (Spezifikation 20,
 * „Protokollarten und Vorlagen“). Der Admin bearbeitet einen Entwurf und
 * veröffentlicht ihn als neue, unveränderbare Fassung; ein Protokoll behält
 * die Fassung, mit der es angelegt wurde. Eine Fassung hält auch die
 * Erklärungstexte mit eingesetzter Organisation und die Statistikwerte fest:
 * Ändert sich davon etwas, entsteht für jede betroffene Vorlage eine neue
 * Fassung mit demselben Inhalt.
 *
 * Später andockbar (Konfiguration je Rahmeneinsatz): Welche Protokollarten
 * ein Rahmeneinsatz anbietet und welche Felder er ergänzt, liegt dann je
 * Rahmeneinsatz und verweist auf eine Fassung von hier.
 */

/** Urheber der mitgelieferten Vorlagen und Texte. */
const SYSTEM = "System";

export const ORGANIZATION_MAX = 200;
export const TEXT_MAX = 4000;
const STATISTIC_VALUE_MAX = 120;
const STATISTIC_VALUES_MAX = 60;

export interface TemplateVersionInfo {
  version: number;
  publishedAt: Date;
  publishedBy: string;
}

export interface TemplateSummary extends TemplateVersionInfo {
  kind: ProtocolKind;
  label: string;
  /** Der Entwurf weicht von der veröffentlichten Fassung ab. */
  draftChanged: boolean;
}

export interface TemplateDetail extends TemplateSummary {
  draft: TemplateContent;
  draftUpdatedAt: Date;
  draftUpdatedBy: string;
  /** Alle Fassungen, die neueste zuerst. */
  versions: TemplateVersionInfo[];
}

/** Eine veröffentlichte Fassung, wie ein Protokoll sie liest. */
export interface TemplateVersion extends TemplateVersionInfo {
  id: string;
  kind: ProtocolKind;
  content: TemplateContent;
  snapshot: TemplateSnapshot;
}

export interface DeclarationTextVersion {
  version: number;
  body: string;
  createdAt: Date;
  createdBy: string;
}

export interface PatientRecordSettings {
  organization: string;
  statistics: PatientStatistics;
  texts: Record<DeclarationText, DeclarationTextVersion>;
}

interface VersionRow {
  id: string;
  kind: ProtocolKind;
  version: number;
  content: TemplateContent;
  snapshot: TemplateSnapshot;
  published_at: Date;
  published_by: string;
}

const toVersion = (row: VersionRow): TemplateVersion => ({
  id: row.id,
  kind: row.kind,
  version: row.version,
  content: row.content,
  snapshot: row.snapshot,
  publishedAt: new Date(row.published_at),
  publishedBy: row.published_by,
});

function assertKind(kind: unknown): asserts kind is ProtocolKind {
  if (!isProtocolKind(kind)) {
    throw new ValidationError("Unbekannte Protokollart.");
  }
}

/**
 * Legt die mitgelieferten Erklärungstexte und Vorlagen an, wo sie fehlen,
 * und veröffentlicht jede neue Vorlage als Fassung 1. Läuft vor jedem
 * Zugriff; parallele Aufrufe legen nichts doppelt an.
 */
export async function ensurePatientRecordTemplates(db: Db): Promise<void> {
  const { rows } = await db.query<{ templates: number; texts: number }>(
    `SELECT (SELECT count(*) FROM patient_record_templates)::int AS templates,
            (SELECT count(DISTINCT kind) FROM patient_record_texts)::int AS texts`,
  );
  if (
    rows[0].templates === PROTOCOL_KINDS.length &&
    rows[0].texts === DECLARATION_TEXTS.length
  ) {
    return;
  }
  await db.transaction(async (tx) => {
    for (const kind of DECLARATION_TEXTS) {
      await tx.query(
        `INSERT INTO patient_record_texts (kind, version, body, created_by)
         SELECT $1, 1, $2, $3
          WHERE NOT EXISTS (SELECT 1 FROM patient_record_texts WHERE kind = $1)
         ON CONFLICT DO NOTHING`,
        [kind, DEFAULT_DECLARATION_TEXTS[kind], SYSTEM],
      );
    }
    for (const kind of PROTOCOL_KINDS) {
      const content = DEFAULT_TEMPLATES[kind];
      const inserted = await tx.query<{ id: string }>(
        `INSERT INTO patient_record_templates (id, kind, draft, draft_updated_by)
         VALUES ($1, $2, $3::jsonb, $4)
         ON CONFLICT (kind) DO NOTHING RETURNING id`,
        [randomUUID(), kind, JSON.stringify(content), SYSTEM],
      );
      const id = inserted.rows[0]?.id;
      if (!id) continue;
      await insertVersion(tx, id, 1, content, SYSTEM);
    }
  });
}

async function insertVersion(
  q: Queryable,
  templateId: string,
  version: number,
  content: TemplateContent,
  actor: string,
  snapshot?: TemplateSnapshot,
): Promise<void> {
  await q.query(
    `INSERT INTO patient_record_template_versions
       (id, template_id, version, content, snapshot, published_by)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
    [
      randomUUID(),
      templateId,
      version,
      JSON.stringify(content),
      JSON.stringify(snapshot ?? (await snapshotFor(q, content))),
      actor,
    ],
  );
}

/** Was eine Fassung mit diesem Inhalt jetzt festhalten würde. */
async function snapshotFor(
  q: Queryable,
  content: TemplateContent,
): Promise<TemplateSnapshot> {
  const settings = await readSettings(q);
  const items = content.sections.flatMap((s) => s.items);
  const texts: TemplateSnapshot["texts"] = {};
  for (const item of items) {
    const text = item.kind === "block" ? catalogBlock(item.key)?.text : null;
    if (!text) continue;
    const { version, body } = settings.texts[text];
    texts[text] = {
      version,
      body: renderDeclarationText(body, settings.organization),
    };
  }
  const uses = (key: string) =>
    items.some((i) => i.kind === "field" && i.key === key);
  return {
    organization: settings.organization,
    texts,
    statistics: {
      einsatzart: uses("statistik.einsatzart")
        ? settings.statistics.einsatzart
        : [],
      einsatzkriterien: uses("statistik.einsatzkriterien")
        ? settings.statistics.einsatzkriterien
        : [],
    },
  };
}

const LATEST_VERSIONS = `
  SELECT DISTINCT ON (t.id) v.id, t.id AS template_id, t.kind, v.version,
         v.content, v.snapshot, v.published_at, v.published_by
    FROM patient_record_templates t
    JOIN patient_record_template_versions v ON v.template_id = t.id
   ORDER BY t.id, v.version DESC`;

/** Die Vorlagen in der Reihenfolge der Protokollarten. */
export async function listPatientRecordTemplates(
  db: Db,
): Promise<TemplateSummary[]> {
  await ensurePatientRecordTemplates(db);
  const { rows } = await db.query<VersionRow & { draft: TemplateContent }>(
    `SELECT l.*, t.draft FROM (${LATEST_VERSIONS}) l
       JOIN patient_record_templates t ON t.id = l.template_id`,
  );
  return PROTOCOL_KINDS.flatMap((kind) => {
    const row = rows.find((r) => r.kind === kind);
    if (!row) return [];
    return [
      {
        kind,
        label: PROTOCOL_KIND_LABELS[kind],
        version: row.version,
        publishedAt: new Date(row.published_at),
        publishedBy: row.published_by,
        draftChanged: !isDeepStrictEqual(row.draft, row.content),
      },
    ];
  });
}

/** Eine Vorlage mit Entwurf und allen Fassungen. */
export async function readPatientRecordTemplate(
  db: Db,
  kind: ProtocolKind,
): Promise<TemplateDetail> {
  assertKind(kind);
  await ensurePatientRecordTemplates(db);
  const { rows: templates } = await db.query<{
    draft: TemplateContent;
    draft_updated_at: Date;
    draft_updated_by: string;
  }>(
    `SELECT draft, draft_updated_at, draft_updated_by
       FROM patient_record_templates WHERE kind = $1`,
    [kind],
  );
  const { rows: versions } = await db.query<VersionRow>(
    `SELECT v.id, t.kind, v.version, v.content, v.snapshot,
            v.published_at, v.published_by
       FROM patient_record_template_versions v
       JOIN patient_record_templates t ON t.id = v.template_id
      WHERE t.kind = $1 ORDER BY v.version DESC`,
    [kind],
  );
  const [template] = templates;
  const latest = toVersion(versions[0]);
  return {
    kind,
    label: PROTOCOL_KIND_LABELS[kind],
    version: latest.version,
    publishedAt: latest.publishedAt,
    publishedBy: latest.publishedBy,
    draftChanged: !isDeepStrictEqual(template.draft, latest.content),
    draft: template.draft,
    draftUpdatedAt: new Date(template.draft_updated_at),
    draftUpdatedBy: template.draft_updated_by,
    versions: versions.map((row) => ({
      version: row.version,
      publishedAt: new Date(row.published_at),
      publishedBy: row.published_by,
    })),
  };
}

/** Die neueste Fassung einer Protokollart: mit ihr wird ein Protokoll angelegt. */
export async function readCurrentTemplateVersion(
  db: Db,
  kind: ProtocolKind,
): Promise<TemplateVersion> {
  assertKind(kind);
  await ensurePatientRecordTemplates(db);
  const { rows } = await db.query<VersionRow>(
    `SELECT * FROM (${LATEST_VERSIONS}) l WHERE l.kind = $1`,
    [kind],
  );
  return toVersion(rows[0]);
}

/** Eine Fassung nach ihrer Id, wie ein Protokoll sie festhält. */
export async function readTemplateVersion(
  db: Queryable,
  id: string,
): Promise<TemplateVersion | null> {
  const { rows } = await db.query<VersionRow>(
    `SELECT v.id, t.kind, v.version, v.content, v.snapshot,
            v.published_at, v.published_by
       FROM patient_record_template_versions v
       JOIN patient_record_templates t ON t.id = v.template_id
      WHERE v.id = $1`,
    [id],
  );
  return rows[0] ? toVersion(rows[0]) : null;
}

/** Speichert den Entwurf; veröffentlicht wird er erst mit {@link publishPatientRecordTemplate}. */
export async function savePatientRecordTemplateDraft(
  db: Db,
  kind: ProtocolKind,
  draft: unknown,
  actor: string,
): Promise<void> {
  assertKind(kind);
  const content = assertTemplateContent(draft);
  await ensurePatientRecordTemplates(db);
  await db.query(
    `UPDATE patient_record_templates
        SET draft = $2::jsonb, draft_updated_at = now(), draft_updated_by = $3
      WHERE kind = $1`,
    [kind, JSON.stringify(content), actor],
  );
}

/** Setzt den Entwurf auf die veröffentlichte Fassung zurück. */
export async function discardPatientRecordTemplateDraft(
  db: Db,
  kind: ProtocolKind,
  actor: string,
): Promise<void> {
  assertKind(kind);
  await ensurePatientRecordTemplates(db);
  await db.query(
    `UPDATE patient_record_templates t
        SET draft = l.content, draft_updated_at = now(), draft_updated_by = $2
       FROM (${LATEST_VERSIONS}) l
      WHERE l.template_id = t.id AND t.kind = $1`,
    [kind, actor],
  );
}

/**
 * Veröffentlicht den Entwurf als neue Fassung und gibt ihre Nummer zurück.
 * Ein Entwurf ohne Feld oder ohne Änderung wird nicht veröffentlicht.
 */
export async function publishPatientRecordTemplate(
  db: Db,
  kind: ProtocolKind,
  actor: string,
): Promise<number> {
  assertKind(kind);
  await ensurePatientRecordTemplates(db);
  return db.transaction(async (tx) => {
    const { rows } = await tx.query<{
      id: string;
      draft: TemplateContent;
    }>(
      `SELECT id, draft FROM patient_record_templates
        WHERE kind = $1 FOR UPDATE`,
      [kind],
    );
    const [template] = rows;
    const content = assertTemplateContent(template.draft);
    if (!hasAnyItem(content)) {
      throw new ValidationError(
        "Eine Vorlage ohne Feld lässt sich nicht veröffentlichen.",
      );
    }
    const latest = await latestVersion(tx, template.id);
    const snapshot = await snapshotFor(tx, content);
    if (
      isDeepStrictEqual(content, latest.content) &&
      isDeepStrictEqual(snapshot, latest.snapshot)
    ) {
      throw new ValidationError(
        "Der Entwurf entspricht der veröffentlichten Fassung.",
      );
    }
    const version = latest.version + 1;
    await insertVersion(tx, template.id, version, content, actor, snapshot);
    await appendSystemLogEntry(tx, {
      kind: "einstellung-geändert",
      actor,
      text: `Protokollvorlage „${PROTOCOL_KIND_LABELS[kind]}“ als Fassung ${version} veröffentlicht`,
    });
    return version;
  });
}

async function latestVersion(q: Queryable, templateId: string) {
  const { rows } = await q.query<{
    version: number;
    content: TemplateContent;
    snapshot: TemplateSnapshot;
  }>(
    `SELECT version, content, snapshot FROM patient_record_template_versions
      WHERE template_id = $1 ORDER BY version DESC LIMIT 1`,
    [templateId],
  );
  return rows[0];
}

/**
 * Veröffentlicht jede Vorlage, deren neueste Fassung andere Erklärungstexte,
 * eine andere Organisation oder andere Statistikwerte festhält als jetzt
 * gelten, mit unverändertem Inhalt neu.
 */
async function refreshSnapshots(
  q: Queryable,
  actor: string,
  reason: string,
): Promise<void> {
  const { rows } = await q.query<{ id: string; kind: ProtocolKind }>(
    "SELECT id, kind FROM patient_record_templates ORDER BY kind FOR UPDATE",
  );
  for (const template of rows) {
    const latest = await latestVersion(q, template.id);
    const snapshot = await snapshotFor(q, latest.content);
    if (isDeepStrictEqual(snapshot, latest.snapshot)) continue;
    const version = latest.version + 1;
    await insertVersion(
      q,
      template.id,
      version,
      latest.content,
      actor,
      snapshot,
    );
    await appendSystemLogEntry(q, {
      kind: "einstellung-geändert",
      actor,
      text: `Protokollvorlage „${PROTOCOL_KIND_LABELS[template.kind]}“ als Fassung ${version} veröffentlicht (${reason})`,
    });
  }
}

async function readSettings(q: Queryable): Promise<PatientRecordSettings> {
  const { rows: settings } = await q.query<{
    patient_organization: string;
    patient_statistics: PatientStatistics;
  }>("SELECT patient_organization, patient_statistics FROM app_settings");
  const { rows: texts } = await q.query<{
    kind: DeclarationText;
    version: number;
    body: string;
    created_at: Date;
    created_by: string;
  }>(
    `SELECT DISTINCT ON (kind) kind, version, body, created_at, created_by
       FROM patient_record_texts ORDER BY kind, version DESC`,
  );
  const byKind = Object.fromEntries(
    texts.map((row) => [
      row.kind,
      {
        version: row.version,
        body: row.body,
        createdAt: new Date(row.created_at),
        createdBy: row.created_by,
      },
    ]),
  ) as Record<DeclarationText, DeclarationTextVersion>;
  return {
    organization: settings[0].patient_organization,
    statistics: settings[0].patient_statistics,
    texts: byKind,
  };
}

/** Organisation, Statistikwerte und die neueste Fassung jedes Erklärungstexts. */
export async function readPatientRecordSettings(
  db: Db,
): Promise<PatientRecordSettings> {
  await ensurePatientRecordTemplates(db);
  return readSettings(db);
}

/** Sperrt die Einstellungen, damit Änderungen nacheinander Fassungen bilden. */
const lockSettings = (q: Queryable) =>
  q.query("SELECT 1 FROM app_settings FOR UPDATE");

/** Setzt den Organisationsnamen der Erklärungstexte. */
export async function setPatientOrganization(
  db: Db,
  name: unknown,
  actor: string,
): Promise<void> {
  assertText(name, "Der Name der Organisation", ORGANIZATION_MAX);
  const organization = name.trim();
  if (organization === "") {
    throw new ValidationError("Die Organisation braucht einen Namen.");
  }
  await ensurePatientRecordTemplates(db);
  await db.transaction(async (tx) => {
    await lockSettings(tx);
    const { rows } = await tx.query(
      `UPDATE app_settings SET patient_organization = $1
        WHERE patient_organization <> $1 RETURNING 1`,
      [organization],
    );
    if (rows.length === 0) return;
    await appendSystemLogEntry(tx, {
      kind: "einstellung-geändert",
      actor,
      text: `Einstellung „Organisation im Patientenprotokoll“ auf „${organization}“ gesetzt`,
    });
    await refreshSnapshots(tx, actor, "neue Organisation");
  });
}

/** Speichert einen Erklärungstext als neue Fassung. */
export async function savePatientRecordText(
  db: Db,
  kind: DeclarationText,
  body: unknown,
  actor: string,
): Promise<void> {
  if (!isDeclarationText(kind)) {
    throw new ValidationError("Unbekannter Erklärungstext.");
  }
  assertText(body, "Der Erklärungstext", TEXT_MAX);
  const text = body.trim();
  if (text === "") {
    throw new ValidationError("Der Erklärungstext darf nicht leer sein.");
  }
  await ensurePatientRecordTemplates(db);
  await db.transaction(async (tx) => {
    await lockSettings(tx);
    const current = (await readSettings(tx)).texts[kind];
    if (current.body === text) return;
    const version = current.version + 1;
    await tx.query(
      `INSERT INTO patient_record_texts (kind, version, body, created_by)
       VALUES ($1, $2, $3, $4)`,
      [kind, version, text, actor],
    );
    await appendSystemLogEntry(tx, {
      kind: "einstellung-geändert",
      actor,
      text: `Erklärungstext „${DECLARATION_TEXT_LABELS[kind]}“ als Fassung ${version} gespeichert`,
    });
    await refreshSnapshots(
      tx,
      actor,
      `neuer Erklärungstext „${DECLARATION_TEXT_LABELS[kind]}“`,
    );
  });
}

function statisticValues(value: unknown, what: string): string[] {
  if (!Array.isArray(value)) {
    throw new ValidationError(`${what}: Ungültige Werte.`);
  }
  if (value.length === 0) {
    throw new ValidationError(`${what} braucht mindestens einen Wert.`);
  }
  if (value.length > STATISTIC_VALUES_MAX) {
    throw new ValidationError(
      `${what}: Höchstens ${STATISTIC_VALUES_MAX} Werte.`,
    );
  }
  const seen = new Set<string>();
  return value.map((entry) => {
    if (typeof entry !== "string" || entry.trim() === "") {
      throw new ValidationError(`${what}: Ein Wert ist leer.`);
    }
    const text = entry.trim();
    if (text.length > STATISTIC_VALUE_MAX) {
      throw new ValidationError(
        `${what}: Ein Wert ist länger als ${STATISTIC_VALUE_MAX} Zeichen.`,
      );
    }
    if (seen.has(text)) {
      throw new ValidationError(`${what}: „${text}“ steht doppelt.`);
    }
    seen.add(text);
    return text;
  });
}

/** Setzt die Werte für Einsatzart und Einsatzkriterien. */
export async function setPatientStatistics(
  db: Db,
  statistics: unknown,
  actor: string,
): Promise<void> {
  if (typeof statistics !== "object" || statistics === null) {
    throw new ValidationError("Ungültige Statistikwerte.");
  }
  const raw = statistics as Record<string, unknown>;
  const values: PatientStatistics = {
    einsatzart: statisticValues(raw.einsatzart, "Einsatzart"),
    einsatzkriterien: statisticValues(raw.einsatzkriterien, "Einsatzkriterien"),
  };
  await ensurePatientRecordTemplates(db);
  await db.transaction(async (tx) => {
    await lockSettings(tx);
    const { rows } = await tx.query(
      `UPDATE app_settings SET patient_statistics = $1::jsonb
        WHERE patient_statistics <> $1::jsonb RETURNING 1`,
      [JSON.stringify(values)],
    );
    if (rows.length === 0) return;
    await appendSystemLogEntry(tx, {
      kind: "einstellung-geändert",
      actor,
      text: "Statistikwerte des Patientenprotokolls geändert",
    });
    await refreshSnapshots(tx, actor, "neue Statistikwerte");
  });
}
