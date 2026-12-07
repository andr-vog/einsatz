/** Runs once when the server starts, in every runtime Next compiles for. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const {
      checkPasskeySettings,
      checkProxySettings,
      loadStoredServiceKeys,
      refuseInvalidPatientSettings,
      refuseToStartWithoutAuthKey,
      refuseUnseparatedRoles,
      warnAboutOwnerUrl,
      warnAboutPlainDatabase,
      warnAboutBrokenMail,
      warnAboutPlainTraccar,
      warnWithoutProxySecret,
      warnWithoutWhat3Words,
    } = await import("./startup-checks");
    refuseToStartWithoutAuthKey();
    checkPasskeySettings();
    checkProxySettings();
    warnWithoutProxySecret();
    warnAboutPlainDatabase();
    warnAboutOwnerUrl();
    refuseInvalidPatientSettings();
    await refuseUnseparatedRoles();
    await loadStoredServiceKeys();
    warnWithoutWhat3Words();
    warnAboutPlainTraccar();
    warnAboutBrokenMail();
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
    const { startPushDelivery } = await import("@/server/push/push-delivery");
    startPushDelivery();
  }
}
