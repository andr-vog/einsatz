import { type StrengthFigureCounts, sumOf } from "./strength";

/** Die Stärke F/UF/E/G in der Ansicht: „0/1/6/7" mit unterstrichenem G. */
export function StrengthFigures({ counts }: { counts: StrengthFigureCounts }) {
  return (
    <>
      {`${counts.leaders}/${counts.subLeaders}/${counts.crew}/`}
      <u>{sumOf(counts)}</u>
    </>
  );
}
