import { describe, expect, it } from 'vitest';
import { fakePrdOutboxStore } from '../stages/outbox/store.fake';
import { waitingOutbox, type WaitingDb, type WaitingDeps } from './outbox';

// Bug #3551: a question a mission's fleet waits on never reached the Inbox. A product PRD (`omni-loop-40`) keeps
// its outbox items on the server (outbox_items), its dossier has no repository PRD number, and a mission's PRD is
// opened by the fleet's agent, not by a person. The waiting list's Outbox part read only the stored outboxes of
// repository PRDs the person opened, so the fleet's open questions, which /ask/outbox listed before it became the
// Inbox's Outbox chip (PRD omni-loop-22), were shown to nobody.

const ME = 'user-me';
const FLEET_AGENT = 'player-fleet-agent';
const WORKSPACE = 'w-acme';
const PRODUCT = '11111111-1111-4111-8111-111111111111';

const body = (id: string, rank: string, question: string) => `---
id: ${id}
prd: omni-loop-40
slice: s1
rank: ${rank}
bears-on: none
raised: 2026-12-03
wave: 1
---

## The question, in plain words

${question}

## The decision, in plain words

Waited for a person.

## The intro, for fun

The reader is short of parts.

## The punchline, for fun

So the fleet waits.

## The options, in plain words

A. Add the parts.
B. Leave them out.

## What I had to decide

Nothing yet.

## What I did meanwhile

Waited.

## What it costs to change later

Nothing.

## What I could not know

(author) Which parts a person wants.
`;

type Row = Record<string, unknown>;

/** A fake Supabase client: `ME` signed in, each table holding its rows, filtered the way the query asks. */
function fakeDb(tables: Record<string, Row[]>): WaitingDb {
  return {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: ME } } }) },
    from(table: string) {
      let result: Row[] = [...(tables[table] ?? [])];
      const query = {
        select: () => query,
        eq(column: string, value: unknown) { result = result.filter((r) => r[column] === value); return query; },
        neq(column: string, value: unknown) { result = result.filter((r) => r[column] !== value); return query; },
        not(column: string) { result = result.filter((r) => r[column] !== null && r[column] !== undefined); return query; },
        is(column: string) { result = result.filter((r) => r[column] === null || r[column] === undefined); return query; },
        in(column: string, values: unknown[]) { result = result.filter((r) => values.includes(r[column])); return query; },
        order: () => query,
        limit(n: number) { result = result.slice(0, n); return query; },
        then(resolve: (value: { data: Row[]; error: null }) => unknown) { return Promise.resolve({ data: result, error: null }).then(resolve); },
      };
      return query as unknown as ReturnType<WaitingDb['from']>;
    },
  };
}

/** The mission's product PRD, opened by the fleet's agent, with no repository PRD number. */
const missionPrd: Row = {
  id: 'd-mission', kind: 'prd', workspace_id: WORKSPACE, home_repo: null, prd: null, title: 'The reader', product_id: PRODUCT,
  product_seq: 40, opened_by: FLEET_AGENT, created_at: '2026-12-03T14:38:39Z',
};

const item = (id: string, rank: string, question: string, settled = false): Row => ({
  id: `i-${id}`, dossier_id: 'd-mission', item: id, rank, repository: 'acme/widgets', body: body(id, rank, question), raised_at: '2026-12-03T19:49:00Z',
  outbox_settlements: settled ? [{ id: `s-${id}` }] : [],
});

const deps = (db: WaitingDb): WaitingDeps => ({ db: () => Promise.resolve(db), outbox: () => fakePrdOutboxStore(), login: () => null });

const itemsOf = async (res: Response) => ((await res.json()) as { items: Array<Record<string, unknown>> }).items;

describe('GET /api/waiting/outbox: the open questions of a product PRD a mission\'s fleet opened (bug #3551)', () => {
  const db = fakeDb({
    dossiers: [missionPrd],
    products: [{ id: PRODUCT, name: 'Omni Loop', key: 'omni-loop' }],
    outbox_items: [
      item('s1-02-reader-parts-missing', 'human-action', 'Which parts should the reader show?'),
      item('s1-03-reader-colours', 'high', 'Should the reader keep its colours?'),
      item('s1-01-q3-decisions', 'high', 'Was this settled already?', true),
      item('s2-02-panel-styles', 'medium', 'Do the panel styles stay?'),
    ],
  });

  it('lists the fleet\'s open human-action and high questions for a person who did not open the PRD', async () => {
    const items = await itemsOf(await waitingOutbox(deps(db)));
    expect(items).toEqual([
      expect.objectContaining({ dossierId: 'd-mission', rank: 'human-action', question: 'Which parts should the reader show?' }),
      expect.objectContaining({ dossierId: 'd-mission', rank: 'high', question: 'Should the reader keep its colours?' }),
    ]);
  });
});
