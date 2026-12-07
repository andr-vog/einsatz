"use server";

import type { ActionResult } from "@/app/action-result";
import { actorName } from "@/server/auth/users";
import {
  frameOperationOfStation,
  frameOperationOfStrengthReport,
} from "@/server/frame-operations/frame-operation-of";
import {
  createStation,
  linkStationSymbol,
  renameStation,
} from "@/server/strength/stations";
import {
  annulStrengthReport,
  correctStrengthReport,
  recordStrengthReport,
} from "@/server/strength/strength-reports";
import { reportTotalStrength } from "@/server/strength/total-strength";
import type { StationKind, StrengthValues } from "@/strength/strength";
import { frameOperationAction } from "./frame-operation-action";

export async function createStationAction(
  frameOperationId: string,
  name: string,
  kind?: StationKind,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db, user) => {
      await createStation(db, {
        frameOperationId,
        name,
        kind,
        author: actorName(user),
      });
      return frameOperationId;
    },
  );
}

export async function renameStationAction(
  stationId: string,
  name: string,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfStation(stationId),
    },
    (db, user) =>
      renameStation(db, { stationId, name, author: actorName(user) }),
  );
}

/** Verknüpft die Stelle mit einem Kartenzeichen; `null` löst die Verknüpfung. */
export async function linkStationSymbolAction(
  stationId: string,
  mapSymbolId: string | null,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfStation(stationId),
    },
    (db, user) =>
      linkStationSymbol(db, { stationId, mapSymbolId, actor: actorName(user) }),
  );
}

export async function recordStrengthReportAction(
  stationId: string,
  values: StrengthValues,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfStation(stationId),
    },
    (db, user) =>
      db.transaction((tx) =>
        recordStrengthReport(tx, {
          stationId,
          values,
          author: actorName(user),
        }),
      ),
  );
}

export async function correctStrengthReportAction(
  reportId: string,
  stationId: string,
  values: StrengthValues,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfStrengthReport(reportId),
    },
    (db, user) =>
      correctStrengthReport(db, {
        reportId,
        stationId,
        values,
        author: actorName(user),
      }),
  );
}

export async function annulStrengthReportAction(
  reportId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    {
      right: "einsätze-mitarbeiten",
      frameOperation: frameOperationOfStrengthReport(reportId),
    },
    (db, user) => annulStrengthReport(db, reportId, actorName(user)),
  );
}

export async function reportTotalStrengthAction(
  frameOperationId: string,
): Promise<ActionResult> {
  return frameOperationAction(
    { right: "einsätze-mitarbeiten", frameOperation: frameOperationId },
    async (db, user) => {
      await reportTotalStrength(db, {
        frameOperationId,
        author: actorName(user),
      });
      return frameOperationId;
    },
  );
}
