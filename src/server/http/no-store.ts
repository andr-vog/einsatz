/**
 * Die Antwort, die kein Cache behalten darf, weder Browser noch Proxy
 * (Mobilansicht, Spezifikation 05). `no-transform` bleibt, wo es stand.
 */
export function noStore(response: Response): Response {
  const headers = new Headers(response.headers);
  const transform = /\bno-transform\b/.test(headers.get("cache-control") ?? "");
  headers.set(
    "Cache-Control",
    transform ? "no-store, no-transform" : "no-store",
  );
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
