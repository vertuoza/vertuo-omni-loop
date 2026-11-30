import { describe, expect, it } from 'vitest';
import { productHomeRepository, type ProductHomeDb } from './product-home.repository';

// The product home's storage (PRD 1364 s9), on a stubbed client (no test calls Supabase): each read's
// table, columns and filters, what it answers parsed, nothing read for no PRD, and a refusal or an answer
// out of shape thrown.

type Answer = { data?: unknown; error?: { code?: string; message: string } | null };

function stub(answers: Record<string, Answer>) {
  const calls: unknown[][] = [];
  const query = (table: string) => {
    const answer = answers[table] ?? { data: [] };
    const q: Record<string, unknown> = {
      then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
        Promise.resolve({ data: answer.data ?? null, error: answer.error ?? null }).then(ok, ko),
    };
    for (const verb of ['select', 'eq', 'neq', 'not', 'in', 'is', 'like', 'order']) {
      q[verb] = (...a: unknown[]) => { calls.push([table, verb, ...a]); return q; };
    }
    return q;
  };
  const db = {
    from: (table: string) => query(table),
    rpc: (fn: string, args?: unknown) => { calls.push(args === undefined ? [fn, 'rpc'] : [fn, 'rpc', args]); return query(fn); },
  };
  return { calls, repo: productHomeRepository(db as unknown as ProductHomeDb) };
}

describe('the product home\'s storage', () => {
  it('reads the workspace\'s product by its id, with when and by whom it was archived, or none', async () => {
    const row = { id: 'p-1', name: 'Mobile', key: 'mobile', archived_at: null, archived_by: null };
    const { calls, repo } = stub({ products: { data: [row] } });
    expect(await repo.product('ws-1', 'p-1')).toEqual(row);
    expect(calls).toEqual([['products', 'select', 'id, name, key, archived_at, archived_by'], ['products', 'eq', 'workspace_id', 'ws-1'], ['products', 'eq', 'id', 'p-1']]);
    expect(await stub({ products: { data: [] } }).repo.product('ws-1', 'p-x')).toBeNull();
    const archived = { ...row, archived_at: '2026-10-18T09:00:00Z', archived_by: 'u-olga' };
    expect(await stub({ products: { data: [archived] } }).repo.product('ws-1', 'p-1')).toEqual(archived);
  });

  it('reads whether the caller owns the workspace (PRD 2232 s1), and throws on a refusal', async () => {
    const { calls, repo } = stub({ is_owner: { data: true } });
    expect(await repo.owner('ws-1')).toBe(true);
    expect(calls).toEqual([['is_owner', 'rpc', { workspace: 'ws-1' }]]);
    expect(await stub({ is_owner: { data: false } }).repo.owner('ws-1')).toBe(false);
    await expect(stub({ is_owner: { error: { message: 'boom' } } }).repo.owner('ws-1')).rejects.toThrow('could not read your role (boom)');
  });

  it('archives and restores the product through product_archive() and product_restore(), answering the database\'s refusal in its words', async () => {
    const archived = { id: 'p-1', name: 'Mobile', archivedAt: '2026-10-20T09:00:00Z' };
    const { calls, repo } = stub({ product_archive: { data: archived }, product_restore: { data: { ...archived, archivedAt: null } } });
    expect(await repo.archive('p-1')).toEqual({ ok: true, answer: archived });
    expect(await repo.restore('p-1')).toEqual({ ok: true, answer: { ...archived, archivedAt: null } });
    expect(calls).toEqual([['product_archive', 'rpc', { p_product: 'p-1' }], ['product_restore', 'rpc', { p_product: 'p-1' }]]);
    const refused = await stub({ product_archive: { error: { code: '42501', message: 'Only an owner of the workspace archives Mobile.' } } }).repo.archive('p-1');
    expect(refused).toEqual({ ok: false, code: '42501', message: 'Only an owner of the workspace archives Mobile.' });
    await expect(stub({ product_restore: { data: { id: 'p-1' } } }).repo.restore('p-1')).rejects.toThrow();
  });

  it('reads the product\'s product PRDs, newest first, their outbox items with their settlements, and the authors\' logins (PRD 1548 s9)', async () => {
    const prd = { id: 'd-m12', product_seq: 12, title: 'Quotes', opened_by: 'u-1', created_at: '2026-10-01T00:00:00Z' };
    const item = { dossier_id: 'd-m12', item: 's2-01-quote-totals', rank: 'high', repository: 'demo-org/nimbus-api', body: '---', raised_at: '2026-10-11T09:00:00Z', outbox_settlements: [] };
    const { calls, repo } = stub({ dossiers: { data: [prd] }, outbox_items: { data: [item] }, players: { data: [{ user_id: 'u-1', github_login: 'paul' }] } });
    expect(await repo.productPrds('ws-1', 'p-1')).toEqual([prd]);
    expect(await repo.items(['d-m12'])).toEqual([item]);
    expect(await repo.players('ws-1', ['u-1'])).toEqual([{ user_id: 'u-1', github_login: 'paul' }]);
    expect(calls).toEqual([
      ['dossiers', 'select', 'id, product_seq, title, opened_by, created_at'], ['dossiers', 'eq', 'kind', 'prd'], ['dossiers', 'not', 'product_seq', 'is', null],
      ['dossiers', 'eq', 'workspace_id', 'ws-1'], ['dossiers', 'eq', 'product_id', 'p-1'], ['dossiers', 'order', 'created_at', { ascending: false }],
      ['outbox_items', 'select', 'dossier_id, item, rank, repository, body, raised_at, outbox_settlements(id)'], ['outbox_items', 'in', 'dossier_id', ['d-m12']],
      ['outbox_items', 'order', 'raised_at'],
      ['players', 'select', 'user_id, github_login'], ['players', 'eq', 'workspace_id', 'ws-1'], ['players', 'in', 'user_id', ['u-1']],
    ]);
  });

  it('reads no item and no player for none asked, and throws on a refused read or an item out of shape', async () => {
    const { calls, repo } = stub({});
    expect(await repo.items([])).toEqual([]);
    expect(await repo.players('ws-1', [])).toEqual([]);
    expect(calls).toEqual([]);
    await expect(stub({ dossiers: { error: { message: 'boom' } } }).repo.productPrds('ws-1', 'p-1')).rejects.toThrow('could not read the product\'s PRDs on the server (boom)');
    await expect(stub({ outbox_items: { error: { message: 'boom' } } }).repo.items(['d-1'])).rejects.toThrow('could not read the PRDs\' outbox items (boom)');
    await expect(stub({ players: { error: { message: 'boom' } } }).repo.players('ws-1', ['u-1'])).rejects.toThrow('could not read the PRDs\' authors (boom)');
    await expect(stub({ outbox_items: { data: [{ item: 'x', rank: 'urgent' }] } }).repo.items(['d-1'])).rejects.toThrow();
  });

  it('reads the product\'s numbered PRDs, newest first', async () => {
    const row = { id: 'd-1', home_repo: 'vertuo/api', prd: 7, title: 'T', birthplace: 'server', opened_by: 'u-1', created_at: '2026-10-01T00:00:00Z' };
    const { calls, repo } = stub({ dossiers: { data: [row] } });
    expect(await repo.prds('ws-1', 'p-1')).toEqual([row]);
    expect(calls).toEqual([
      ['dossiers', 'select', 'id, home_repo, prd, title, birthplace, opened_by, created_at'], ['dossiers', 'eq', 'kind', 'prd'],
      ['dossiers', 'not', 'prd', 'is', null], ['dossiers', 'not', 'product_id', 'is', null],
      ['dossiers', 'eq', 'workspace_id', 'ws-1'], ['dossiers', 'eq', 'product_id', 'p-1'], ['dossiers', 'order', 'created_at', { ascending: false }],
    ]);
  });

  it('reads the stages, outboxes and topics of the workspace\'s PRDs in the repositories given', async () => {
    const { calls, repo } = stub({
      prd_stages: { data: [{ repository: 'vertuo/api', prd: 7, stage: 'building' }] },
      prd_outbox: { data: [{ repository: 'vertuo/api', prd: 7, waiting: [{ id: 's1-01', rank: 'high', question: 'Q?' }] }] },
      prd_topics: { data: [{ repository: 'vertuo/api', prd: 7, topic: 'invoices' }] },
    });
    expect(await repo.stages('ws-1', ['vertuo/api'])).toEqual([{ repository: 'vertuo/api', prd: 7, stage: 'building' }]);
    expect(await repo.outbox('ws-1', ['vertuo/api'])).toEqual([{ repository: 'vertuo/api', prd: 7, waiting: [{ id: 's1-01', rank: 'high', question: 'Q?' }] }]);
    expect(await repo.topics('ws-1', ['vertuo/api'])).toEqual([{ repository: 'vertuo/api', prd: 7, topic: 'invoices' }]);
    expect(calls).toEqual([
      ['prd_stages', 'select', 'repository, prd, stage'], ['prd_stages', 'eq', 'workspace_id', 'ws-1'], ['prd_stages', 'in', 'repository', ['vertuo/api']],
      ['prd_outbox', 'select', 'repository, prd, waiting'], ['prd_outbox', 'eq', 'workspace_id', 'ws-1'], ['prd_outbox', 'in', 'repository', ['vertuo/api']],
      ['prd_topics', 'select', 'repository, prd, topic'], ['prd_topics', 'eq', 'workspace_id', 'ws-1'], ['prd_topics', 'in', 'repository', ['vertuo/api']],
    ]);
  });

  it('reads the approvals and voids of the dossiers given, and what waits on the caller', async () => {
    const { calls, repo } = stub({
      approvals: { data: [{ id: 'a-1', dossier_id: 'd-1', approved_at: '2026-10-01T00:00:00Z' }] },
      approval_voids: { data: [{ approval_id: 'a-1', dossier_id: 'd-1' }] },
      approval_requests_waiting: { data: [{ id: 'r-1', dossier: 'd-1', repo: 'vertuo/api', prd: 7, title: 'T', askedAt: '2026-10-01T00:00:00Z' }] },
    });
    expect(await repo.approvals(['d-1'])).toEqual([{ id: 'a-1', dossier_id: 'd-1', approved_at: '2026-10-01T00:00:00Z' }]);
    expect(await repo.voids(['d-1'])).toEqual([{ approval_id: 'a-1', dossier_id: 'd-1' }]);
    expect(await repo.waitingOnMe()).toEqual(['d-1']);
    expect(calls).toEqual([
      ['approvals', 'select', 'id, dossier_id, approved_at'], ['approvals', 'eq', 'approval_kind', 'product'], ['approvals', 'in', 'dossier_id', ['d-1']],
      ['approval_voids', 'select', 'approval_id, dossier_id'], ['approval_voids', 'in', 'dossier_id', ['d-1']],
      ['approval_requests_waiting', 'rpc'],
    ]);
  });

  it('reads the workspace\'s open pull requests on a feature branch', async () => {
    const { calls, repo } = stub({ pull_requests: { data: [{ repo: 'vertuo/api', number: 447, head: 'feat/invoices' }] } });
    expect(await repo.featurePulls('ws-1')).toEqual([{ repo: 'vertuo/api', number: 447, head: 'feat/invoices' }]);
    expect(calls).toEqual([
      ['pull_requests', 'select', 'repo, number, head'], ['pull_requests', 'is', 'closed_at', null], ['pull_requests', 'is', 'merged_at', null],
      ['pull_requests', 'like', 'head', 'feat/%'], ['pull_requests', 'eq', 'workspace_id', 'ws-1'],
    ]);
  });

  it('reads the workspace\'s open pull requests on a phase-0 branch, and throws on an answer out of shape (PRD 2129 s3)', async () => {
    const row = { repo: 'a/web', number: 31, head: 'docs/phase-0-reminders' };
    const { calls, repo } = stub({ pull_requests: { data: [row] } });
    expect(await repo.phase0Pulls('ws-1')).toEqual([row]);
    expect(calls).toEqual([
      ['pull_requests', 'select', 'repo, number, head'], ['pull_requests', 'is', 'closed_at', null], ['pull_requests', 'is', 'merged_at', null],
      ['pull_requests', 'like', 'head', 'docs/phase-0-%'], ['pull_requests', 'eq', 'workspace_id', 'ws-1'],
    ]);
    await expect(stub({ pull_requests: { error: { message: 'boom' } } }).repo.phase0Pulls('ws-1')).rejects.toThrow('phase-0 pull requests (boom)');
    await expect(stub({ pull_requests: { data: [{ repo: 'a/web', number: 'x', head: 'h' }] } }).repo.phase0Pulls('ws-1')).rejects.toThrow();
  });

  it('reads the product\'s ideas still on the board, newest first (PRD 1364 s10)', async () => {
    const row = { id: 'i-1', repo: 'vertuo/api', title: 'Calmer gate', pitch: 'Fewer pings.', lane: 'now', prd: null, created_at: '2026-10-01T00:00:00Z' };
    const { calls, repo } = stub({ ideas: { data: [row] } });
    expect(await repo.ideas('ws-1', 'p-1')).toEqual([row]);
    expect(calls).toEqual([
      ['ideas', 'select', 'id, repo, title, pitch, lane, prd, created_at'], ['ideas', 'eq', 'archived', false],
      ['ideas', 'not', 'product_id', 'is', null], ['ideas', 'eq', 'workspace_id', 'ws-1'], ['ideas', 'eq', 'product_id', 'p-1'],
      ['ideas', 'order', 'created_at', { ascending: false }],
    ]);
  });

  it('reads the product\'s roadmaps, newest first (PRD 1364 s10)', async () => {
    const row = { id: 'r-1', number: 3, repo: 'vertuo/api', title: 'Spring', milestone: 'Beta', target_date: '2026-12-01', created_at: '2026-10-01T00:00:00Z' };
    const { calls, repo } = stub({ roadmaps: { data: [row] } });
    expect(await repo.roadmaps('ws-1', 'p-1')).toEqual([row]);
    expect(calls).toEqual([
      ['roadmaps', 'select', 'id, number, repo, title, milestone, target_date, created_at'], ['roadmaps', 'not', 'product_id', 'is', null],
      ['roadmaps', 'eq', 'workspace_id', 'ws-1'], ['roadmaps', 'eq', 'product_id', 'p-1'], ['roadmaps', 'order', 'created_at', { ascending: false }],
    ]);
  });

  it('reads the product\'s bug and visual fixes, newest first (PRD 1364 s10)', async () => {
    const rows = [
      { id: 'd-b', kind: 'bug', home_repo: 'vertuo/api', title: 'Crash on save', created_at: '2026-10-02T00:00:00Z' },
      { id: 'd-v', kind: 'visual', home_repo: 'vertuo/web', title: 'Darker sidebar', created_at: '2026-10-01T00:00:00Z' },
    ];
    const { calls, repo } = stub({ dossiers: { data: rows } });
    expect(await repo.fixes('ws-1', 'p-1')).toEqual(rows);
    expect(calls).toEqual([
      ['dossiers', 'select', 'id, kind, home_repo, title, created_at'], ['dossiers', 'in', 'kind', ['bug', 'visual']],
      ['dossiers', 'not', 'product_id', 'is', null], ['dossiers', 'eq', 'workspace_id', 'ws-1'], ['dossiers', 'eq', 'product_id', 'p-1'],
      ['dossiers', 'order', 'created_at', { ascending: false }],
    ]);
  });

  it('reads a product roadmap born on the Omni page, which has no number and no repository (bug 2722)', async () => {
    // A roadmap made on the Omni page for a product (PRD 2011) is numbered by its product (mobile-R3),
    // not by an issue: its roadmaps row holds no number and no repository.
    const row = { id: 'r-2', number: null, repo: null, title: 'Mobile launch', milestone: 'Store', target_date: null, created_at: '2026-11-09T09:00:00Z' };
    const { repo } = stub({ roadmaps: { data: [row] } });
    expect(await repo.roadmaps('ws-1', 'p-1')).toEqual([row]);
  });

  it('reads a product-level fix, which has no home repository (bug 3396)', async () => {
    // A bug or visual fix of the product itself (PRD 2014) is numbered by its product, not by a
    // repository: its dossiers row holds no home_repo, and the product home still opens.
    const row = { id: 'd-p', kind: 'bug', home_repo: null, title: 'Missions stall on QA', created_at: '2026-11-30T09:00:00Z' };
    const { repo } = stub({ dossiers: { data: [row] } });
    expect(await repo.fixes('ws-1', 'p-1')).toEqual([row]);
  });

  it('throws on a refused or out-of-shape read of the ideas, roadmaps or fixes', async () => {
    await expect(stub({ ideas: { error: { message: 'down' } } }).repo.ideas('ws-1', 'p-1')).rejects.toThrow('could not read the product\'s ideas (down)');
    await expect(stub({ roadmaps: { error: { message: 'down' } } }).repo.roadmaps('ws-1', 'p-1')).rejects.toThrow('could not read the product\'s roadmaps (down)');
    await expect(stub({ dossiers: { error: { message: 'down' } } }).repo.fixes('ws-1', 'p-1')).rejects.toThrow('could not read the product\'s fixes (down)');
    await expect(stub({ dossiers: { data: [{ id: 'd-1', kind: 'prd', home_repo: 'a/b', title: 'T', created_at: 'x' }] } }).repo.fixes('ws-1', 'p-1')).rejects.toThrow();
  });

  it('reads nothing for no repository and no dossier', async () => {
    const { calls, repo } = stub({});
    expect(await repo.stages('ws-1', [])).toEqual([]);
    expect(await repo.outbox('ws-1', [])).toEqual([]);
    expect(await repo.topics('ws-1', [])).toEqual([]);
    expect(await repo.approvals([])).toEqual([]);
    expect(await repo.voids([])).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('throws on a refusal, naming the read', async () => {
    const { repo } = stub({ approval_requests_waiting: { error: { message: 'permission denied' } } });
    await expect(repo.waitingOnMe()).rejects.toThrow('could not read the approvals waiting on you (permission denied)');
    await expect(stub({ products: { error: { message: 'down' } } }).repo.product('ws-1', 'p-1')).rejects.toThrow('could not read the product (down)');
  });

  it('throws on an answer out of shape', async () => {
    const { repo } = stub({ dossiers: { data: [{ id: 'd-1', home_repo: 'vertuo/api', prd: null }] } });
    await expect(repo.prds('ws-1', 'p-1')).rejects.toThrow();
  });

  it('reads the product\'s links, the other products\' links to them and the repositories\' phase 0 (PRD 2129)', async () => {
    const link = { repository: 'a/api', role: 'api', consumes: [] };
    const other = { repository: 'a/api', products: { name: 'Web' } };
    const flag = { full_name: 'a/api', phase0: 'pr' };
    const { calls, repo } = stub({ product_repositories: { data: [link] }, repositories: { data: [flag] } });
    expect(await repo.links('ws-1', 'p-1')).toEqual([link]);
    expect(await stub({ product_repositories: { data: [other] } }).repo.otherLinks('ws-1', 'p-1', ['a/api'])).toEqual([other]);
    expect(await repo.phase0('ws-1', ['a/api'])).toEqual([flag]);
    expect(calls).toEqual([
      ['product_repositories', 'select', 'repository, role, consumes'], ['product_repositories', 'eq', 'workspace_id', 'ws-1'],
      ['product_repositories', 'eq', 'product_id', 'p-1'], ['product_repositories', 'order', 'repository'],
      ['repositories', 'select', 'full_name, phase0'], ['repositories', 'eq', 'workspace_id', 'ws-1'], ['repositories', 'is', 'removed_at', null], ['repositories', 'in', 'full_name', ['a/api']],
    ]);
  });

  it('leaves out another product\'s link when the reader cannot read that product, as a member an archived one (#3115)', async () => {
    const live = { repository: 'a/api', products: { name: 'Web' } };
    const hidden = { repository: 'a/api', products: null };
    expect(await stub({ product_repositories: { data: [hidden, live] } }).repo.otherLinks('ws-1', 'p-1', ['a/api'])).toEqual([live]);
  });

  it('reads the targets of the PRDs given, none for no PRD, and throws on a refusal or an answer out of shape (PRD 2174 s3)', async () => {
    const row = { dossier_id: 'd-1', repository: 'a/api' };
    const { calls, repo } = stub({ prd_targets: { data: [row] } });
    expect(await repo.targets(['d-1', 'd-2'])).toEqual([row]);
    expect(await repo.targets([])).toEqual([]);
    expect(calls).toEqual([['prd_targets', 'select', 'dossier_id, repository'], ['prd_targets', 'in', 'dossier_id', ['d-1', 'd-2']]]);
    await expect(stub({ prd_targets: { error: { message: 'boom' } } }).repo.targets(['d-1'])).rejects.toThrow('could not read the PRDs\' targets (boom)');
    await expect(stub({ prd_targets: { data: [{ dossier_id: 'd-1' }] } }).repo.targets(['d-1'])).rejects.toThrow();
  });

  it('reads no other link and no phase 0 for no repository, and throws on a refused read or an answer out of shape', async () => {
    const { calls, repo } = stub({});
    expect(await repo.otherLinks('ws-1', 'p-1', [])).toEqual([]);
    expect(await repo.phase0('ws-1', [])).toEqual([]);
    expect(calls).toEqual([]);
    await expect(stub({ product_repositories: { error: { message: 'boom' } } }).repo.links('ws-1', 'p-1')).rejects.toThrow('could not read the product\'s repositories (boom)');
    await expect(stub({ product_repositories: { error: { message: 'boom' } } }).repo.otherLinks('ws-1', 'p-1', ['a/api'])).rejects.toThrow('other products (boom)');
    await expect(stub({ repositories: { error: { message: 'boom' } } }).repo.phase0('ws-1', ['a/api'])).rejects.toThrow('phase 0 (boom)');
    await expect(stub({ product_repositories: { data: [{ repository: 'a/api' }] } }).repo.links('ws-1', 'p-1')).rejects.toThrow();
    await expect(stub({ repositories: { data: [{ full_name: 'a/api', phase0: 'maybe' }] } }).repo.phase0('ws-1', ['a/api'])).rejects.toThrow();
  });
});
