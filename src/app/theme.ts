import {
  type CSSVariablesResolver,
  createTheme,
  type MantineColorsTuple,
} from "@mantine/core";

// DRK-Rot als Akzentfarbe (unabhängig von den Organisationsfarben der taktischen Zeichen).
const drk: MantineColorsTuple = [
  "#ffe8ea",
  "#ffcfd3",
  "#f89ba2",
  "#f2666f",
  "#ed3a45",
  "#eb1f2c",
  "#ea1120",
  "#d10010",
  "#bb000b",
  "#a30003",
];

const PRIMARY_SHADE = 6;

/** Die effektive Akzentfarbe (DRK-Rot) – Quelle für Theme und Manifest. */
export const PRIMARY_COLOR = drk[PRIMARY_SHADE];

export const theme = createTheme({
  primaryColor: "drk",
  primaryShade: PRIMARY_SHADE,
  colors: { drk },
  // Gefüllte Flächen in hellen Farben (grünes „aktiv“-Badge) bekommen dunkle
  // statt weißer Schrift: weiß auf Grün hat nur 2,4:1 Kontrast.
  autoContrast: true,
  // Ein schlichtes Objekt statt `Modal.extend`: Das Theme wird auch in Server
  // Components geladen, und dort ist `Modal` nur eine Client-Referenz ohne
  // `extend` – jede Seite antwortete dann mit 500.
  components: {
    // Etiketten wie „Aktiv“ oder „Laufend“ in normaler Schreibung: liest sich schneller als Großbuchstaben.
    Badge: { styles: { root: { textTransform: "none" } } },
    Modal: {
      styles: {
        header: { alignItems: "flex-start" },
        title: {
          fontWeight: 600,
          lineHeight: 1.35,
          minWidth: 0,
          overflowWrap: "anywhere",
        },
      },
    },
  },
});

/** Farben, die als Text (`c="red"`) Warnungen und Hinweise tragen. */
const TEXT_COLORS = ["red", "orange", "green", "blue"] as const;

/**
 * Gedimmter Text (Erklärzeilen, Zeitstempel, Fußzeile) muss WCAG AA (4,5:1)
 * schaffen, auch auf Karten: Mantines Standard liegt hell bei 3,3:1 und
 * dunkel bei 3,5:1.
 */
const DIMMED = { light: "#5c636a", dark: "#a8a8a8" };

/**
 * Text in Signalfarben muss auf beiden Hintergründen lesbar sein
 * (Spezifikation 25, WCAG AA): hell die dunkle Stufe 8 statt Mantines Stufe 6.
 * Dunkel nimmt Mantine ohnehin die helle Stufe 4.
 */
export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    ...Object.fromEntries(
      TEXT_COLORS.map((color) => [
        `--mantine-color-${color}-text`,
        `var(--mantine-color-${color}-8)`,
      ]),
    ),
    "--mantine-color-dimmed": DIMMED.light,
  },
  dark: {
    "--mantine-color-dimmed": DIMMED.dark,
    // Links in DRK-Rot Stufe 4 haben auf dunklem Grund nur 3,4–3,9:1.
    "--mantine-color-anchor": "var(--mantine-color-drk-2)",
  },
});
