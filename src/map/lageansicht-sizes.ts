/** Höhe der Kopfleiste der Lageansicht; sie wechselt bei Mantines `sm` (48 em). */
export const HEADER_HEIGHT = { base: 40, sm: 56 };

/** Breite der Seitenleiste am Desktop, wie in `src/map/situation-workspace.css`. */
export const SIDEBAR_WIDTH = 360;

/** Breite der Seitenleiste mit geöffnetem Einsatz neben der Einsatzliste. */
export const WIDE_SIDEBAR_WIDTH = 720;

/**
 * Die CSS-Variable am Dokument mit der aktuellen Breite der Seitenleiste;
 * die Lageansicht setzt sie, die Benachrichtigungen (im Root-Layout) richten
 * sich danach. Ohne sie gilt {@link SIDEBAR_WIDTH}.
 */
export const SIDEBAR_WIDTH_VARIABLE = "--lageansicht-sidebar-width";
