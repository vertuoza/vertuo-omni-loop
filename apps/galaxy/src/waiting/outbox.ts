import { poll, type VisibilityDoc } from '../ask/page/poll';
import { readRoute, type Fetch } from './route-read';
import type { WaitingOutbox } from './waiting';
import { isOneOf, propertyOf } from 'omni-loop/kit/lib/narrow.ts';
import { PrdNumberSchema } from 'omni-loop/kit/lib/ids.ts';

// The waiting list's Outbox part (PRD 499, s3): the open human-action and high outbox items of the PRDs
// the person opened, read by the browser from GET /api/waiting/outbox (src/outbox-waiting/), never by
// the page's render. Read once after load, then every 60 s while the tab is visible and at once when it
// shows again, but never twice within 60 s: the route's GitHub summaries are cached that long anyway. A
// failed read keeps the items the part last had and marks it unreadable; the next read that works
// clears the mark.

/** How often the Outbox part is read while the tab is visible, and the least time between two reads. */
export const OUTBOX_MS = 60_000;

export const OUTBOX_ROUTE = '/api/waiting/outbox';

/** The Outbox part: its items, whether its last read failed, and how many PRDs the route could not read. */
export type OutboxPart = { items: WaitingOutbox[]; unread: boolean; unreadPrds: number };

export const EMPTY_OUTBOX_PART: OutboxPart = { items: [], unread: false, unreadPrds: 0 };

/** One read of the route: its items and unread PRDs, or the kind of failure (logged once per kind). */
export type OutboxRead = { ok: true; items: WaitingOutbox[]; unreadPrds: number } | { ok: false; kind: string };

const RANKS: readonly WaitingOutbox['rank'][] = ['human-action', 'high'];

function itemOf(raw: unknown): WaitingOutbox | null {
  if (!raw || typeof raw !== 'object') return null;
  const [id, prd, prdId, dossierId, title, question, rank] = ['id', 'prd', 'prdId', 'dossierId', 'title', 'question', 'rank'].map((key) => propertyOf(raw, key));
  const number = PrdNumberSchema.safeParse(prd);
  if (typeof id !== 'string' || !number.success || typeof dossierId !== 'string' || typeof title !== 'string'
    || typeof question !== 'string' || !isOneOf(RANKS, rank) || (prdId !== undefined && typeof prdId !== 'string')) return null;
  return { kind: 'outbox', id, prd: number.data, ...(prdId === undefined ? {} : { prdId }), dossierId, title, rank, question };
}

/** Reads the route once. Never throws. */
export async function readOutbox(fetch: Fetch): Promise<OutboxRead> {
  const answer = await readRoute(fetch, OUTBOX_ROUTE);
  if (!answer.ok) return answer;
  const items = propertyOf(answer.body, 'items');
  const unread = propertyOf(answer.body, 'unread');
  if (!Array.isArray(items) || typeof unread !== 'number') return { ok: false, kind: 'shape' };
  const read = items.map(itemOf);
  const kept = read.filter((i): i is WaitingOutbox => i !== null);
  if (kept.length !== read.length) return { ok: false, kind: 'shape' };
  return { ok: true, items: kept, unreadPrds: unread };
}

/** The part after a read: a read that works replaces it; one that fails keeps its items, unreadable. */
export function outboxRead(part: OutboxPart, read: OutboxRead): OutboxPart {
  return read.ok ? { items: read.items, unread: false, unreadPrds: read.unreadPrds } : { ...part, unread: true };
}

/** Reads once now (when the tab is visible), then through `poll()` every `every` ms, skipping any read
 * that would come within `every` of the last one. Returns the stop function. */
export function pollOutbox(read: () => Promise<void>, doc: VisibilityDoc, clock: () => number, every = OUTBOX_MS): () => void {
  let last = -Infinity;
  const tick = async () => {
    const now = clock();
    if (now - last < every) return true;
    last = now;
    await read();
    return true;
  };
  const stop = poll(tick, doc, every);
  if (doc.visibilityState === 'visible') void tick();
  return stop;
}
