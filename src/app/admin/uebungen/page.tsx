import { Container, Stack, Title } from "@mantine/core";
import { BackLink } from "@/app/BackLink";
import { currentSessionToken, requireRight } from "@/server/auth/current-user";
import { sessionHasSecondFactor } from "@/server/auth/sessions";
import { getDb } from "@/server/db/pg";
import { listExercises } from "@/server/frame-operations/exercises";
import type { FrameOperation } from "@/server/frame-operations/frame-operations";
import { deleteExerciseAction, markAsExerciseAction } from "./actions";
import { type ExerciseRow, ExercisesPanel } from "./ExercisesPanel";

const toRow = (o: FrameOperation): ExerciseRow => ({
  id: o.id,
  number: o.number,
  name: o.name,
  status: o.status,
  notConducted: o.notConducted,
  exercise: o.exercise,
});

/** Übungen der Datenversorgung, nur für Admins. */
export default async function ExercisesPage() {
  await requireRight("einstellungen-ändern");
  const db = getDb();
  const { exercises, candidates } = await listExercises(db);
  const token = await currentSessionToken();
  const mayEdit = token ? await sessionHasSecondFactor(db, token) : false;
  return (
    <Container size="md" py="lg">
      <Stack>
        <BackLink href="/admin" label="Datenversorgung" />
        <Title order={2}>Übungen</Title>
        <ExercisesPanel
          exercises={exercises.map(toRow)}
          candidates={candidates.map(toRow)}
          mayEdit={mayEdit}
          onDelete={deleteExerciseAction}
          onMark={markAsExerciseAction}
        />
      </Stack>
    </Container>
  );
}
