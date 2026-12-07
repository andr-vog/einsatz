import { functionLabel } from "@/helfer/assignment-functions";
import type { Queryable } from "@/server/db/db";
import { getNote } from "@/server/notes/frame-operation-notes";
import { type AssignedPerson, assignmentBoard } from "./assignments";
import { presenceOf } from "./registration";

/*
 * „Mein Dienst“ (Spezifikation 24): was ein Helfer von seinen Diensten sieht.
 * Je offenem Rahmeneinsatz, in dem er anwesend ist, seine Einteilung (wo und
 * als was), wer dort mit ihm eingeteilt ist und die Notiz der Führung
 * (Funkkanäle, Treffpunkt). Ohne Einteilung nur, dass er anwesend ist.
 * Mehr von der Lage sieht ein Helfer hier nicht.
 */

export interface MyServiceEntry {
  frameOperationId: string;
  frameOperationName: string;
  /** Anwesend seit. */
  since: Date;
  /** Null, solange die Führung ihn nicht eingeteilt hat. */
  assignment: {
    place: "fuehrung" | "fahrzeug" | "uhs" | "bereitstellungsraum";
    /** „RTW 1/83-1“, „UHS 1“, „Führung“. */
    placeName: string;
    /** „Fahrzeugführer“, „Truppführer“, „UHS-Helfer“ … */
    functionLabel: string;
    /** Wer dort sonst eingeteilt ist, Leitung zuerst. */
    colleagues: { name: string; functionLabel: string }[];
  } | null;
  /** Die Notiz des Rahmeneinsatzes, falls die Führung eine hinterlegt hat. */
  note: string | null;
}

export async function myService(
  db: Queryable,
  userId: string,
): Promise<MyServiceEntry[]> {
  const present = await presenceOf(db, userId);
  return Promise.all(
    present.map(async (p) => {
      const board = await assignmentBoard(db, p.id);
      const note = await getNote(db, p.id);
      return {
        frameOperationId: p.id,
        frameOperationName: p.name,
        since: p.since,
        assignment: assignmentOf(board, userId),
        note: note?.text.trim() ? note.text : null,
      };
    }),
  );
}

function assignmentOf(
  board: Awaited<ReturnType<typeof assignmentBoard>>,
  userId: string,
): MyServiceEntry["assignment"] {
  const pick = (
    place: NonNullable<MyServiceEntry["assignment"]>["place"],
    placeName: string,
    people: AssignedPerson[],
    trupp = false,
  ) => {
    const me = people.find((p) => p.userId === userId);
    if (!me) return null;
    return {
      place,
      placeName,
      functionLabel: functionLabel(me.function, { trupp }),
      colleagues: people
        .filter((p) => p.userId !== userId)
        .map((p) => ({
          name: p.displayName,
          functionLabel: functionLabel(p.function, { trupp }),
        })),
    };
  };
  const fuehrung = pick("fuehrung", "Führung", board.fuehrung);
  if (fuehrung) return fuehrung;
  for (const v of board.vehicles) {
    const found = pick("fahrzeug", v.callSign, v.people, v.trupp);
    if (found) return found;
  }
  for (const s of board.stations) {
    const found = pick(s.kind, s.name, s.people);
    if (found) return found;
  }
  return null;
}
