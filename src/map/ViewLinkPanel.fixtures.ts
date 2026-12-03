import type { ViewLinkItem } from "./ViewLinkPanel";

/** Ein gültiger Ansichtslink für Tests; Token nur, wenn eben erzeugt. */
export function viewLinkItem(over: Partial<ViewLinkItem> = {}): ViewLinkItem {
  return {
    id: "1",
    label: "Leitstelle",
    createdBy: "anna",
    expiresAt: "2099-12-31T23:00:00.000Z",
    revokedAt: null,
    revokedBy: null,
    ...over,
  };
}
