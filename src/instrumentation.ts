/** Runs once when the server starts, in every runtime Next compiles for. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { refuseToStartWithBrokenTraccar, refuseToStartWithoutTiles } =
      await import("./startup-checks");
    refuseToStartWithoutTiles();
    refuseToStartWithBrokenTraccar();
    const { startTraccar } = await import("@/server/traccar/traccar");
    startTraccar();
  }
}
