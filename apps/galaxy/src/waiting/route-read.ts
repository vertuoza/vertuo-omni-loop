// One read of a waiting list route by the browser (the Outbox and Approvals parts): the answer's JSON body,
// or the kind of failure each part logs once: `network`, `status <n>` or `shape` (a body that is not JSON).

export type Fetch = (url: string, init: { cache: 'no-store' }) => Promise<Response>;

export type RouteRead = { ok: true; body: unknown } | { ok: false; kind: string };

/** Reads `route` once. Never throws. */
export async function readRoute(fetch: Fetch, route: string): Promise<RouteRead> {
  let response: Response;
  try {
    response = await fetch(route, { cache: 'no-store' });
  } catch {
    return { ok: false, kind: 'network' };
  }
  if (response.status !== 200) return { ok: false, kind: `status ${response.status}` };
  try {
    return { ok: true, body: await response.json() };
  } catch {
    return { ok: false, kind: 'shape' };
  }
}
