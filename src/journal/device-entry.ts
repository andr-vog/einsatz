/**
 * Was das Gerät zu einem neuen ETB-Eintrag mitschickt (Offline-Modus): eine
 * eigene Kennung, damit ein zweiter Versand nichts verdoppelt, wann der
 * Eintrag offline erfasst wurde (null, wenn er gleich ankam), und unter
 * welchem Namen er geschrieben wurde. Client-sicher, weil das Gerät ihn baut.
 */
export interface DeviceEntryInput {
  id: string;
  /** ISO-Zeit der Geräteuhr; null, wenn der Eintrag nicht warten musste. */
  recordedAt: string | null;
  /** Der Name, unter dem der Eintrag geschrieben wurde. */
  author: string;
}
