import { MobileFrameOperationList } from "@/mobile/MobileFrameOperationList";
import { SessionEndReload } from "@/mobile/SessionEndReload";
import {
  currentSessionEnd,
  requireMobileView,
} from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { listMobileFrameOperationsOf } from "@/server/mobile/mobile-view";
import { logoutAction } from "../account/actions";

/**
 * Startseite der Mobilansicht (Spezifikation 05), der Handy-Ansicht der Lage:
 * die Rahmeneinsätze, die der Nutzer sieht.
 */
export default async function MobilePage() {
  const user = await requireMobileView();
  return (
    <>
      <SessionEndReload endsAt={await currentSessionEnd()} />
      <MobileFrameOperationList
        username={user.username}
        frameOperations={await listMobileFrameOperationsOf(getDb(), user)}
        logout={logoutAction}
        home={
          user.role === "einsatzleiter_mobil"
            ? undefined
            : user.role === "helfer"
              ? { href: "/h", label: "Zu Mein Dienst" }
              : { href: "/uebersicht", label: "Zur Lageführung" }
        }
      />
    </>
  );
}
