import { MobileFrameOperationList } from "@/mobile/MobileFrameOperationList";
import { SessionEndReload } from "@/mobile/SessionEndReload";
import {
  currentSessionEnd,
  requireEinsatzleiterMobil,
} from "@/server/auth/current-user";
import { getDb } from "@/server/db/pg";
import { listMobileFrameOperations } from "@/server/mobile/mobile-view";
import { logoutAction } from "../account/actions";

/** Startseite der Mobilansicht (Spezifikation 05), nur für Einsatzleiter mobil. */
export default async function MobilePage() {
  const user = await requireEinsatzleiterMobil();
  return (
    <>
      <SessionEndReload endsAt={await currentSessionEnd()} />
      <MobileFrameOperationList
        username={user.username}
        frameOperations={await listMobileFrameOperations(getDb())}
        logout={logoutAction}
      />
    </>
  );
}
