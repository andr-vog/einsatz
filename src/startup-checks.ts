import { mapTileConfig } from "@/map/tiles";
import { authEncryptionKey } from "@/server/auth/secret-box";

/**
 * Stops the server where the Lagekarte would have no tiles it may load, rather
 * than letting it fail on the first map.
 */
export function refuseToStartWithoutTiles() {
  try {
    mapTileConfig();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/**
 * Stops the server in production without a valid AUTH_ENCRYPTION_KEY, rather
 * than letting the first TOTP setup fail.
 */
export function refuseToStartWithoutAuthKey() {
  try {
    authEncryptionKey();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
