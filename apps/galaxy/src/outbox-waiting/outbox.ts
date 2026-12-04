// The outbox part of the waiting list (PRD 499, s2): GET /api/waiting/outbox. For the signed-in person,
// the numbered dossiers they opened (row-level security keeps them to their workspaces), newest first,
// at most MAX_DOSSIERS; for each, the open outbox items ranked human-action or high while the PRD's
// feature PR is open. PRD 657 (s5): those are read from prd_outbox, where the stages sync, the stage
// events and the sends store them, in one read per workspace, so the route makes no GitHub request.
// `unread` counts the dossiers whose workspace's outboxes could not be read. It reads as the person
// (their cookie session), never with a service key (ADR-0032). PRD 1794 (s5): it adds, from every PRD of
// the person's workspaces, the waiting items whose escalation record asks their GitHub login (`asked`,
// ../stages/outbox/escalation.ts), each under its PRD's dossier, so a delegate or a leader sees a PRD
// they did not open; a PRD with no dossier gets the GitHub mention only. Bug #3551: it adds, after them, the
// open human-action and high items of every product PRD of the person's workspaces (outbox_items), a
// mission's fleet's questions among them, which /ask/outbox listed before it became the Inbox's Outbox chip.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { parseRows } from '../data/parse-rows';
import type { AskingRecord, OutboxCounts, PrdOutboxStore } from '../stages/outbox/store';
import { prdKey } from '../stages/store';
import { type PrdNumber, PrdNumberSchema } from 'omni-loop/kit/lib/ids.ts';
import { log } from 'omni-loop/kit/lib/log/log.ts';
import { parseOutboxItem } from 'omni-loop/kit/lib/outbox/outbox.ts';

/** The most dossiers one call reads. */
export const MAX_DOSSIERS = 30;

/** An outbox item waiting on the person. `id` is the dossier's id and the item's own, joined by `:`, so
 * two PRDs' items never share one; `title` is the PRD's. A product PRD's item (bug #3551) carries its number
 * in its product as `prd` and its id (`omni-loop-40`) as `prdId`, when its product has a key. */
export type WaitingOutboxItem = {
  id: string;
  prd: PrdNumber;
  prdId?: string;
  dossierId: string;
  title: string;
  rank: 'human-action' | 'high';
  question: string;
};

export type WaitingOutbox = { items: WaitingOutboxItem[]; unread: number };

/** What the route needs of a dossier. */
export type WaitingDossier = { id: string; workspace_id: string; home_repo: string; prd: PrdNumber; title: string };

/** The dossiers' columns the route reads, as the database answers them. */
export const DOSSIER_COLUMNS = 'id, workspace_id, home_repo, prd, title';
export const WaitingDossierRow = z.object({ id: z.string(), workspace_id: z.string(), home_repo: z.string(), prd: PrdNumberSchema.nullable(), title: z.string() });

/** What the route reads of the signed-in person: their id, and the identities their GitHub login is in. */
export type WaitingUser = {
  id: string;
  identities?: ReadonlyArray<{ provider: string; identity_data?: Record<string, unknown> }>;
};

/** What the route needs of the Supabase client: who is signed in, and the dossiers table. */
export type WaitingDb = {
  auth: { getUser(): Promise<{ data: { user: WaitingUser | null } }> };
  from: SupabaseClient['from'];
};

export type WaitingDeps = {
  /** The client acting as the signed-in person; throws when there is no database. */
  db: () => Promise<WaitingDb>;
  /** The stored outboxes, read through the person's client; null when there is none. */
  outbox: (db: WaitingDb) => (Pick<PrdOutboxStore, 'countsOf'> & Partial<Pick<PrdOutboxStore, 'asking'>>) | null;
  /** The person's GitHub login; null when they did not sign in with GitHub. Left out, nothing asks them. */
  login?: (user: WaitingUser) => string | null;
};

/** A dossier's waiting items from its stored counts, in the stored order; none without counts. */
export function waitingItems(dossier: Pick<WaitingDossier, 'id' | 'prd' | 'title'>, counts: OutboxCounts | undefined): WaitingOutboxItem[] {
  return (counts?.waiting ?? []).map((item) => ({
    id: `${dossier.id}:${item.id}`,
    prd: dossier.prd,
    dossierId: dossier.id,
    title: dossier.title,
    rank: item.rank,
    question: item.question,
  }));
}

/** A dossier whose outbox could not be read starts with no items. */
const noItems = (): WaitingOutboxItem[] => [];

const json = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

async function signedIn(deps: WaitingDeps): Promise<{ db: WaitingDb; user: string; login: string | null } | null> {
  try {
    const db = await deps.db();
    const { data: { user } } = await db.auth.getUser();
    return user ? { db, user: user.id, login: deps.login?.(user) ?? null } : null;
  } catch (error) {
    console.error(`Waiting outbox: nobody can sign in: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** A PRD of a workspace, as one key. */
const workspaceKey = (workspace: string, repository: string, prd: PrdNumber) => `${workspace} ${prdKey({ repository, prd })}`;

/** The newest numbered dossier of each PRD of `records`, keyed by `workspaceKey`; throws when they cannot be read. */
async function dossiersOf(db: WaitingDb, records: readonly AskingRecord[]): Promise<Map<string, WaitingDossier>> {
  const { data, error } = await db.from('dossiers').select(DOSSIER_COLUMNS)
    .in('workspace_id', [...new Set(records.map((r) => r.workspace_id))]).in('prd', [...new Set(records.map((r) => r.prd))])
    .order('created_at', { ascending: false });
  if (error) throw new Error(`the dossiers could not be read: ${error.message}`);
  const rows = parseRows(WaitingDossierRow, data, 'outbox-waiting: dossiers');
  if (!rows.ok) throw new Error('the dossiers could not be read');
  const byKey = new Map<string, WaitingDossier>();
  for (const { prd, ...dossier } of rows.value) {
    if (prd === null) continue;
    const key = workspaceKey(dossier.workspace_id, dossier.home_repo, prd);
    if (!byKey.has(key)) byKey.set(key, { ...dossier, prd });
  }
  return byKey;
}

/** One read of a dossier and its items. */
type DossierItems = { dossier: WaitingDossier; items: WaitingOutboxItem[] };

/**
 * The items that ask `login` on PRDs whose dossier is not among `own`, each under its PRD's newest
 * dossier, read as the person (row-level security keeps both reads to their workspaces); none when
 * nothing asks them. A failed read is logged and gives none: the person's own items still answer.
 */
async function askedItems(db: WaitingDb, asking: PrdOutboxStore['asking'], login: string, own: readonly WaitingDossier[]): Promise<DossierItems[]> {
  try {
    const mine = new Set(own.map((d) => workspaceKey(d.workspace_id, d.home_repo, d.prd)));
    const others = (await asking(login)).filter((r) => !mine.has(workspaceKey(r.workspace_id, r.repository, r.prd)));
    if (others.length === 0) return [];
    const dossierOf = await dossiersOf(db, others);
    return others.flatMap((r): DossierItems[] => {
      const dossier = dossierOf.get(workspaceKey(r.workspace_id, r.repository, r.prd));
      return dossier ? [{ dossier, items: waitingItems(dossier, { open_questions: 0, waiting: r.waiting }) }] : [];
    });
  } catch (error) {
    log.error({ event: 'waiting-outbox', outcome: 'failed', message: 'what asks the person could not be read', error });
    return [];
  }
}

const RANKS = ['human-action', 'high'] as const;

/** The product PRDs' items the route reads (bug #3551): open while they have no settlement. */
const PRODUCT_ITEM_COLUMNS = 'dossier_id, item, rank, body, outbox_settlements(id)';
export const ProductItemRow = z.object({
  dossier_id: z.string(), item: z.string(), rank: z.enum(RANKS), body: z.string(), outbox_settlements: z.array(z.object({ id: z.string() })),
});
export const PRODUCT_PRD_COLUMNS = 'id, title, product_id, product_seq';
export const ProductPrdRow = z.object({ id: z.string(), title: z.string(), product_id: z.string().nullable(), product_seq: PrdNumberSchema });
export const PRODUCT_KEY_COLUMNS = 'id, key';
export const ProductKeyRow = z.object({ id: z.string(), key: z.string().nullable() });

/** The open human-action and high items of the product PRDs of the person's workspaces, read as the person. */
export const productItemsOf = (db: Pick<WaitingDb, 'from'>) =>
  db.from('outbox_items').select(PRODUCT_ITEM_COLUMNS).in('rank', [...RANKS]).order('raised_at', { ascending: true }).order('item', { ascending: true });

/** A read that failed or came back out of shape. */
async function rowsOf<T>(schema: z.ZodType<T>, read: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T[]> {
  const { data, error } = await read;
  if (error) throw new Error(`${what} could not be read: ${error.message}`);
  const rows = parseRows(schema, data, `outbox-waiting: ${what}`);
  if (!rows.ok) throw new Error(`${what} could not be read`);
  return rows.value;
}

/**
 * The open human-action and high items of every product PRD of the person's workspaces (bug #3551), in the
 * order they were raised: a product PRD keeps its outbox on the server (outbox_items), has no repository PRD
 * number, and in a mission is opened by the fleet's agent, so neither the person's own dossiers nor the
 * escalation records reach it. They are what /ask/outbox listed before it became the Inbox's Outbox chip
 * (PRD omni-loop-22). Row-level security keeps the reads to the person's workspaces. A failed read is logged
 * and gives none: the repository PRDs' items still answer.
 */
async function productItems(db: WaitingDb): Promise<WaitingOutboxItem[]> {
  try {
    const open = (await rowsOf(ProductItemRow, productItemsOf(db), 'the product PRDs\' items')).filter((i) => i.outbox_settlements.length === 0);
    if (open.length === 0) return [];
    const prds = await rowsOf(ProductPrdRow, db.from('dossiers').select(PRODUCT_PRD_COLUMNS).not('product_seq', 'is', null)
      .in('id', [...new Set(open.map((i) => i.dossier_id))]), 'the product PRDs');
    const productIds = [...new Set(prds.flatMap((p) => (p.product_id === null ? [] : [p.product_id])))];
    const keys = productIds.length === 0 ? [] : await rowsOf(ProductKeyRow, db.from('products').select(PRODUCT_KEY_COLUMNS).in('id', productIds), 'the products');
    const keyOf = new Map(keys.map((k) => [k.id, k.key]));
    const prdOf = new Map(prds.map((p) => [p.id, p]));
    return open.flatMap((item): WaitingOutboxItem[] => {
      const prd = prdOf.get(item.dossier_id);
      if (prd === undefined) return [];
      const key = prd.product_id === null ? null : keyOf.get(prd.product_id) ?? null;
      const parsed = parseOutboxItem(item.body);
      return [{
        id: `${prd.id}:${item.item}`, prd: prd.product_seq, ...(key === null ? {} : { prdId: `${key}-${String(prd.product_seq)}` }),
        dossierId: prd.id, title: prd.title, rank: item.rank, question: (parsed.ok ? parsed.item.sections.questionPlain : undefined) ?? item.item,
      }];
    });
  } catch (error) {
    log.error({ event: 'waiting-outbox', outcome: 'failed', message: 'the product PRDs\' items could not be read', error });
    return [];
  }
}

/** GET /api/waiting/outbox → 200 WaitingOutbox, or 401 { error } signed out. */
export async function waitingOutbox(deps: WaitingDeps): Promise<Response> {
  const who = await signedIn(deps);
  if (!who) return json(401, { error: 'Sign in to see what waits for you.' });

  const { data, error } = await who.db.from('dossiers').select(DOSSIER_COLUMNS)
    .eq('opened_by', who.user).not('prd', 'is', null)
    .order('created_at', { ascending: false }).limit(MAX_DOSSIERS);
  if (error) {
    console.error(`Waiting outbox: the dossiers could not be read: ${error.message}`);
    return json(500, { error: 'The dossiers could not be read.' });
  }
  const rows = parseRows(WaitingDossierRow, data, 'outbox-waiting: dossiers');
  if (!rows.ok) return json(500, { error: 'The dossiers could not be read.' });
  const dossiers = rows.value.flatMap(({ prd, ...dossier }): WaitingDossier[] => (prd === null ? [] : [{ ...dossier, prd }]));

  const products = await productItems(who.db);
  const store = deps.outbox(who.db);
  if (!store) return json(200, { items: products, unread: dossiers.length } satisfies WaitingOutbox);

  const byWorkspace = new Map<string, WaitingDossier[]>();
  for (const dossier of dossiers) byWorkspace.set(dossier.workspace_id, [...(byWorkspace.get(dossier.workspace_id) ?? []), dossier]);
  const read = (await Promise.all([...byWorkspace].map(async ([workspace, own]) => {
    try {
      const counts = await store.countsOf(workspace, own.map((d) => ({ repository: d.home_repo, prd: d.prd })));
      return own.map((dossier) => ({ dossier, items: waitingItems(dossier, counts.get(prdKey({ repository: dossier.home_repo, prd: dossier.prd }))), unread: false }));
    } catch (error) {
      console.error(`Waiting outbox: the outboxes of workspace ${workspace} could not be read: ${error instanceof Error ? error.message : String(error)}`);
      return own.map((dossier) => ({ dossier, items: noItems(), unread: true }));
    }
  }))).flat();
  const asked = who.login !== null && store.asking ? await askedItems(who.db, store.asking.bind(store), who.login, dossiers) : [];

  const byPrd = [...read, ...asked].sort((a, b) => a.dossier.prd - b.dossier.prd || a.dossier.home_repo.localeCompare(b.dossier.home_repo));
  const answer: WaitingOutbox = {
    items: [...byPrd.flatMap((r) => r.items), ...products],
    unread: read.filter((r) => r.unread).length,
  };
  return json(200, answer);
}
