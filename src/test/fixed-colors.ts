/**
 * Feste helle oder dunkle Grautöne, die das dunkle Design brechen
 * (Spezifikation 25): dunkle Schrift auf dunklem Grund oder weiße Kästen im
 * dunklen Schema. Statt ihrer gehören Mantines Variablen her, die beiden
 * Schemata folgen (`--mantine-color-text`, `c="dimmed"`,
 * `--mantine-color-default-hover`, `light-dark(…)`). Signalfarben (FMS,
 * Sichtung, Nadeln) und Kartenzeichen sind keine Grautöne und bleiben erlaubt.
 */
const FIXED_GREY = [
  // Mantine-Props: c="dark.9", bg="gray.0", c="black", bg="white"
  /\b(?:c|bg)="(?:dark|gray)\.\d"/,
  /\b(?:c|bg)="(?:black|white)"/,
  // Mantines feste Grautöne als Variable, außerhalb von light-dark()
  /var\(--mantine-color-(?:gray|dark)-\d\)/,
];

/**
 * Stellen, an denen ein fester Grauton gewollt ist. Je Datei ein Grund.
 */
export const FIXED_COLOR_EXCEPTIONS: Record<string, string> = {
  // Unterschrift wie auf Papier: weißes Feld, schwarzer Strich (Entscheidung 6).
  "src/patient-records/SignaturePad.tsx": "Unterschriftenfeld",
  "src/patient-records/RecordView.tsx": "Unterschrift",
  // Ein QR-Code braucht einen hellen Rand zum Scannen.
  "src/app/login/2fa-einrichten/EnrollmentForm.tsx": "QR-Code",
  // Weiße Schrift auf dem farbigen Modusband und dem Sperrbildschirm.
  "src/map/ModeBand.tsx": "Modusband",
  "src/map/WipeLock.tsx": "Sperrbildschirm",
  // Grau als FMS-Statusfarbe im Dashboard.
  "src/dashboard/dashboard.css": "Statusfarben",
};

/** Ob `file` Code der App ist, den die Prüfung ansieht. */
function isAppSource(file: string): boolean {
  return (
    file.startsWith("src/") &&
    /\.(tsx|css)$/.test(file) &&
    !/\.test\.tsx$/.test(file) &&
    !file.startsWith("src/test/")
  );
}

/**
 * Meldet je Fund „Datei:Zeile“ mit der Zeile; Dateien aus
 * {@link FIXED_COLOR_EXCEPTIONS} und Zeilen mit `light-dark(` zählen nicht.
 */
export function findFixedColors(
  files: string[],
  read: (file: string) => string,
): string[] {
  return files
    .filter((file) => isAppSource(file) && !(file in FIXED_COLOR_EXCEPTIONS))
    .flatMap((file) =>
      read(file)
        .split("\n")
        .flatMap((line, index) =>
          !line.includes("light-dark(") &&
          FIXED_GREY.some((pattern) => pattern.test(line))
            ? [`${file}:${index + 1}: ${line.trim()}`]
            : [],
        ),
    );
}
