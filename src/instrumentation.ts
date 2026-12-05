/** Runs once when the server starts, in every runtime Next compiles for. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const {
      checkPasskeySettings,
      checkProxySettings,
      refuseInvalidPatientSettings,
      refuseToStartWithoutAuthKey,
      refuseToStartWithoutTiles,
      refuseUnseparatedRoles,
      warnAboutOwnerUrl,
      warnAboutPlainDatabase,
      warnAboutPlainTraccar,
      warnWithoutProxySecret,
      warnWithoutWhat3Words,
    } = await import("./startup-checks");
    refuseToStartWithoutTiles();
    refuseToStartWithoutAuthKey();
    checkPasskeySettings();
    checkProxySettings();
    warnWithoutWhat3Words();
    warnAboutPlainTraccar();
    warnWithoutProxySecret();
    warnAboutPlainDatabase();
    warnAboutOwnerUrl();
    refuseInvalidPatientSettings();
    await refuseUnseparatedRoles();
    const { startTraccar } = await import("@/server/traccar/traccar");
    startTraccar();
    const { startLoginLogPruning } = await import(
      "@/server/systemlog/login-log-pruning"
    );
    startLoginLogPruning();
    const { startPatientRetention } = await import(
      "@/server/patient-records/retention"
    );
    startPatientRetention();
  }
}
