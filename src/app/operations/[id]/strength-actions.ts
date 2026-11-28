"use server";

import type { ActionResult } from "@/app/action-result";
import {
  operationOfStation,
  operationOfStrengthReport,
} from "@/server/operations/operation-of";
import { createStation, renameStation } from "@/server/strength/stations";
import {
  annulStrengthReport,
  correctStrengthReport,
  recordStrengthReport,
} from "@/server/strength/strength-reports";
import { reportTotalStrength } from "@/server/strength/total-strength";
import type { StrengthValues } from "@/strength/strength";
import { operationAction } from "./operation-action";

export async function createStationAction(
  operationId: string,
  name: string,
): Promise<ActionResult> {
  return operationAction(
    { right: "einsätze-mitarbeiten", operation: operationId },
    async (db, user) => {
      await createStation(db, { operationId, name, author: user.username });
      return operationId;
    },
  );
}

export async function renameStationAction(
  stationId: string,
  name: string,
): Promise<ActionResult> {
  return operationAction(
    { right: "einsätze-mitarbeiten", operation: operationOfStation(stationId) },
    (db, user) => renameStation(db, { stationId, name, author: user.username }),
  );
}

export async function recordStrengthReportAction(
  stationId: string,
  values: StrengthValues,
): Promise<ActionResult> {
  return operationAction(
    { right: "einsätze-mitarbeiten", operation: operationOfStation(stationId) },
    (db, user) =>
      db.transaction((tx) =>
        recordStrengthReport(tx, { stationId, values, author: user.username }),
      ),
  );
}

export async function correctStrengthReportAction(
  reportId: string,
  stationId: string,
  values: StrengthValues,
): Promise<ActionResult> {
  return operationAction(
    {
      right: "einsätze-mitarbeiten",
      operation: operationOfStrengthReport(reportId),
    },
    (db, user) =>
      correctStrengthReport(db, {
        reportId,
        stationId,
        values,
        author: user.username,
      }),
  );
}

export async function annulStrengthReportAction(
  reportId: string,
): Promise<ActionResult> {
  return operationAction(
    {
      right: "einsätze-mitarbeiten",
      operation: operationOfStrengthReport(reportId),
    },
    (db) => annulStrengthReport(db, reportId),
  );
}

export async function reportTotalStrengthAction(
  operationId: string,
): Promise<ActionResult> {
  return operationAction(
    { right: "einsätze-mitarbeiten", operation: operationId },
    async (db, user) => {
      await reportTotalStrength(db, { operationId, author: user.username });
      return operationId;
    },
  );
}
