/** Runs once when the server starts, in every runtime Next compiles for. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const {
      refuseToStartWithoutAuthKey,
      refuseToStartWithoutTiles,
      warnWithoutWhat3Words,
    } = await import("./startup-checks");
    refuseToStartWithoutTiles();
    refuseToStartWithoutAuthKey();
    warnWithoutWhat3Words();
    const { startTraccar } = await import("@/server/traccar/traccar");
    startTraccar();
    const { startLoginLogPruning } = await import(
      "@/server/systemlog/login-log-pruning"
    );
    startLoginLogPruning();
  }
}
