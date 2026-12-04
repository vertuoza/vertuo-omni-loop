// The store and the migration agree: the store calls each function with exactly the parameters the
// migration declares, and the kinds and the cap it checks are the table's own. The rules themselves
// are proved by api.test.ts on the fake (which writes them as the migration does) and by
// supabase/checks/dossiers.sql on the database. The page's reads ask only for the columns the
// migration grants.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { assertDefined } from 'omni-loop/kit/test/assert.ts';
import {
  ARTIFACT_KINDS, ARTIFACT_MAX_BYTES, DOSSIER_COLUMNS, DOSSIER_KINDS, dossierList, dossierPulse, dossierReader, dossierRepos, dossierRounds, dossierStore, DossierStoreError, KIND_ARTIFACTS,
  LIST_FIELDS, PUSH_KINDS, PUSHED_ARTIFACT_KINDS, REPOS_FIELDS, ROUND_FIELDS, TITLE_MAX, VERSION_COLUMNS, WORK_KINDS,
} from './store';
import { parseIssue, parsePrd } from 'omni-loop/kit/lib/ids.ts';

const MIGRATION = readFileSync(fileURLToPath(new URL('../../../../supabase/migrations/20260928090000_dossiers.sql', import.meta.url)), 'utf8');
// PRD 627: the kind of a dossier, its new version kinds and dossier_push() taking the kind.
const FIX_MIGRATION = readFileSync(fileURLToPath(new URL('../../../../supabase/migrations/20261011090000_fix_dossiers.sql', import.meta.url)), 'utf8');
// PRD 822: the voice artifact, on a PRD's dossier only.
const VOICE_MIGRATION = readFileSync(fileURLToPath(new URL('../../../../supabase/migrations/20261024090000_customer_voice.sql', import.meta.url)), 'utf8');
// PRD 1272: the concept kind and its four version kinds.
const CONCEPT_MIGRATION = readFileSync(fileURLToPath(new URL('../../../../supabase/migrations/20261119090000_concept_dossiers.sql', import.meta.url)), 'utf8');
// PRD 2842 s2: the mission kind, its two version kinds and mission_push().
const MISSIONS_MIGRATION = readFileSync(fileURLToPath(new URL('../../../../supabase/migrations/20270122093000_missions.sql', import.meta.url)), 'utf8');
// PRD 1299 s2: a PRD dossier's birthplace, granted to the signed-in.
const APPROVALS_MIGRATION = readFileSync(fileURLToPath(new URL('../../../../supabase/migrations/20261123090000_approvals.sql', import.meta.url)), 'utf8');
// PRD 1364 s2: a PRD's product, dossier_push() taking it by name, and dossiers.product_id granted.
const PRODUCT_MIGRATION = readFileSync(fileURLToPath(new URL('../../../../supabase/migrations/20261129100000_prd_product.sql', import.meta.url)), 'utf8');
// PRD 2401 s3: dossier_list() taking p_kind, dossier_repos(), and a plan version's slice count, granted.
const LIGHT_MIGRATION = readFileSync(fileURLToPath(new URL('../../../../supabase/migrations/20261231090000_dossier_light_reads.sql', import.meta.url)), 'utf8');

/** The parameter names `create function public.<name>(…)` declares, in order. */
function parameters(name: string, migration = MIGRATION): string[] {
  const match = new RegExp(`create function public\\.${name}\\(([^)]*)\\)`).exec(migration);
  if (!match) throw new Error(`the migration declares no ${name}()`);
  const list = match[1];
  assertDefined(list, `${name}()'s parameters`);
  return list.split(',').map((part) => {
    const [word] = part.trim().split(/\s+/);
    assertDefined(word, `a parameter of ${name}()`);
    return word;
  });
}

/** The arguments of the first rpc call recorded. */
function firstArgs(calls: ReadonlyArray<{ args: Record<string, unknown> }>): Record<string, unknown> {
  const [call] = calls;
  assertDefined(call, 'a recorded rpc call');
  return call.args;
}

/** A client that records each rpc call and answers `answer`. */
function recording(answer: { data: unknown; error: { code?: string; message: string } | null }) {
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const rpc = (name: string, args: Record<string, unknown>) => {
    calls.push({ name, args });
    return Promise.resolve(answer);
  };
  return { calls, db: { rpc } as never };
}

describe('the dossier store', () => {
  it('opens a draft through dossier_open(), with the migration\'s parameters', async () => {
    const { calls, db } = recording({ data: '00000000-0000-4000-8000-000000000001', error: null });
    expect(await dossierStore(db).open({ title: 'An idea', repo: 'acme/widgets', claudeSessionId: null })).toEqual({ id: '00000000-0000-4000-8000-000000000001' });
    expect(calls).toEqual([{ name: 'dossier_open', args: { p_title: 'An idea', p_repo: 'acme/widgets', p_claude_session_id: null } }]);
    expect(Object.keys(firstArgs(calls))).toEqual(parameters('dossier_open'));
  });

  it('pushes through dossier_push(), with the migration\'s parameters, and hands back what it did', async () => {
    const pushed = { id: '00000000-0000-4000-8000-000000000002', added: [{ kind: 'spec', version: 2 }], unchanged: ['plan'] };
    const { calls, db } = recording({ data: pushed, error: null });
    const push = { repo: 'acme/widgets', prd: parsePrd(7), title: 'Team inbox', draftId: null, artifacts: [{ kind: 'spec' as const, content: 'x' }] };
    expect(await dossierStore(db).push(push)).toEqual({ ...pushed, product: null });
    // A PRD's push names no kind: the function's last parameter defaults to prd.
    expect(Object.keys(firstArgs(calls))).toEqual(parameters('dossier_push', FIX_MIGRATION).slice(0, -1));
    expect(calls[0]).toEqual({
      name: 'dossier_push',
      args: { p_repo: 'acme/widgets', p_prd: 7, p_title: 'Team inbox', p_draft: null, p_artifacts: [{ kind: 'spec', content: 'x' }] },
    });
    expect(FIX_MIGRATION).toContain("p_kind text default 'prd'");
  });

  it('pushes a fix with its kind, as the last of the migration\'s parameters', async () => {
    const { calls, db } = recording({ data: { id: 'd9', added: [], unchanged: [] }, error: null });
    await dossierStore(db).push({ repo: 'acme/widgets', prd: parsePrd(548), kind: 'visual', title: 'Links', draftId: null, artifacts: [{ kind: 'variations', content: 'r1' }] });
    expect(Object.keys(firstArgs(calls))).toEqual(parameters('dossier_push', FIX_MIGRATION));
    expect(firstArgs(calls).p_kind).toBe('visual');
  });

  it('pushes a PRD naming its product as p_product, one of the migration\'s parameters, and hands back the product (PRD 1364)', async () => {
    const product = { id: '00000000-0000-4000-8000-0000000000aa', name: 'Mobile' };
    const { calls, db } = recording({ data: { id: 'd1', added: [], unchanged: [], product }, error: null });
    const pushed = await dossierStore(db).push({ repo: 'acme/widgets', prd: parsePrd(7), title: 'Team inbox', draftId: null, artifacts: [], product: 'Mobile' });
    expect(pushed.product).toEqual(product);
    expect(firstArgs(calls).p_product).toBe('Mobile');
    const declared = parameters('dossier_push', PRODUCT_MIGRATION);
    for (const name of Object.keys(firstArgs(calls))) expect(declared).toContain(name);
    expect(PRODUCT_MIGRATION).toContain('p_product text default null');
  });

  it('names no product when none is sent, and reads a reply with no product, or a malformed one, as none', async () => {
    const { calls, db } = recording({ data: { id: 'd1', added: [], unchanged: [], product: { id: 7 } }, error: null });
    const pushed = await dossierStore(db).push({ repo: 'acme/widgets', prd: parsePrd(7), title: 'Team inbox', draftId: null, artifacts: [] });
    expect(pushed.product).toBeNull();
    expect(firstArgs(calls)).not.toHaveProperty('p_product');
  });

  it('turns a refusal into a DossierStoreError carrying Postgres\'s code and reason', async () => {
    const { db } = recording({ data: null, error: { code: 'P0002', message: 'No such draft dossier.' } });
    const error = await dossierStore(db).push({ repo: 'a/b', prd: parsePrd(1), title: 't', draftId: null, artifacts: [] }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DossierStoreError);
    expect(error).toMatchObject({ code: 'P0002', reason: 'No such draft dossier.' });
  });

  it('checks the kinds, the cap and the title the table checks', () => {
    expect(MIGRATION).toContain(`kind in (${DOSSIER_KINDS.map((k) => `'${k}'`).join(', ')})`);
    expect(MIGRATION).toContain(`bytes between 0 and ${ARTIFACT_MAX_BYTES}`);
    expect(MIGRATION).toContain(`char_length(title) between 1 and ${TITLE_MAX}`);
    expect(VOICE_MIGRATION).toContain(`kind in (${ARTIFACT_KINDS.map((k) => `'${k}'`).join(', ')})`);
    for (const kind of WORK_KINDS) {
      const takes = KIND_ARTIFACTS[kind];
      expect(VOICE_MIGRATION).toContain(takes.length === 1 ? `when '${kind}' then p_version_kind = '${takes[0]}'` : `when '${kind}' then p_version_kind in (${takes.map((k) => `'${k}'`).join(', ')})`);
    }
    expect(FIX_MIGRATION).toContain(`kind in (${WORK_KINDS.map((k) => `'${k}'`).join(', ')})`);
  });

  it('checks the concept kind and its versions the concept migration adds (PRD 1272)', () => {
    const quoted = (kinds: readonly string[]) => kinds.map((k) => `'${k}'`).join(', ');
    const before = PUSH_KINDS.filter((kind) => kind !== 'mission');
    expect(CONCEPT_MIGRATION).toContain(`kind in (${quoted(before)})`);
    expect(CONCEPT_MIGRATION).toContain(`kind in (${quoted(PUSHED_ARTIFACT_KINDS.filter((kind) => !KIND_ARTIFACTS.mission.includes(kind)))})`);
    for (const kind of before) {
      const takes = KIND_ARTIFACTS[kind];
      expect(CONCEPT_MIGRATION).toContain(takes.length === 1 ? `when '${kind}' then p_version_kind = '${takes[0]}'` : `when '${kind}' then p_version_kind in (${quoted(takes)})`);
    }
  });
});

describe('a mission\'s page (PRD 2842 s2)', () => {
  const RECORD = '---\nmission: 2850\ntitle: Paid online\nfleet: night-shift\ngoal: Every quote is paid online.\nscope:\n  prds: [2803]\n---\n';
  const files = (record = RECORD) => [{ kind: 'mission-record' as const, content: record }, { kind: 'brief' as const, content: '<p>brief</p>' }];
  const push = (artifacts = files()) => ({ repo: 'acme/widgets', prd: parseIssue(2850), kind: 'mission' as const, title: 'Paid online', draftId: null, artifacts });

  it('pushes through mission_push(), with the migration\'s parameters and the brief read from mission.md', async () => {
    const pushed = { id: 'd-1', added: [{ kind: 'mission-record', version: 1 }], unchanged: ['brief'], mission: { id: 'm-1', status: 'draft', created: true } };
    const { calls, db } = recording({ data: pushed, error: null });
    expect(await dossierStore(db).push(push())).toEqual({ id: 'd-1', added: pushed.added, unchanged: ['brief'], product: null, fleet: 'night-shift' });
    expect(calls).toEqual([{
      name: 'mission_push',
      args: {
        p_repo: 'acme/widgets', p_mission: 2850, p_title: 'Paid online',
        p_brief: { kind: 'prds', fleet: 'night-shift', goal: 'Every quote is paid online.', measures: [], scope: { prds: [2803], roadmaps: [] }, mandate: { parallel: 2, level: 'with-you', hardToRevert: 0.6, ownPrds: 0, resumes: 3 } },
        p_artifacts: files(),
      },
    }]);
    expect(Object.keys(firstArgs(calls))).toEqual(parameters('mission_push', MISSIONS_MIGRATION));
  });

  it('sends the brief\'s kind, so an Omni Loop bug team with no scope reaches mission_push() as omni-bugs (bug #3104)', async () => {
    const { calls, db } = recording({ data: { id: 'd-2', added: [], unchanged: [] }, error: null });
    const team = '---\nmission: 2850\ntitle: Omni Loop bugs\nkind: omni-bugs\nfleet: night-shift\ngoal: Fix the Omni Loop bugs missions report.\n---\n';
    await dossierStore(db).push(push(files(team)));
    expect(firstArgs(calls).p_brief).toMatchObject({ kind: 'omni-bugs', fleet: 'night-shift' });
  });

  it('sends a goal-only brief whole, with the mission request it came from, so mission_push() starts it as that request\'s person (PRD omni-loop-24)', async () => {
    const { calls, db } = recording({ data: { id: 'd-3', added: [], unchanged: [] }, error: null });
    const request = '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f';
    const goal = `---\nmission: 2850\ntitle: Dark mode\nfleet: night-shift\ngoal: Dark mode for quotes.\nrequest: ${request}\nmandate:\n  level: alone\n---\n`;
    await dossierStore(db).push(push(files(goal)));
    expect(firstArgs(calls).p_brief).toEqual({
      kind: 'prds', fleet: 'night-shift', goal: 'Dark mode for quotes.', measures: [], scope: { prds: [], roadmaps: [] },
      mandate: { parallel: 2, level: 'alone', hardToRevert: 0.6, ownPrds: 10, resumes: 3 }, request,
    });
  });

  it('sends no request when the brief names none', async () => {
    const { calls, db } = recording({ data: { id: 'd-1', added: [], unchanged: [] }, error: null });
    await dossierStore(db).push(push());
    expect(firstArgs(calls).p_brief).not.toHaveProperty('request');
  });

  it('refuses, before the database is asked, a push with no mission.md, one that does not read, or one naming another mission', async () => {
    const { calls, db } = recording({ data: { id: 'd-1' }, error: null });
    const refusal = (artifacts: Parameters<typeof push>[0]) => dossierStore(db).push(push(artifacts)).catch((e: unknown) => e);
    expect(await refusal(files().slice(1))).toMatchObject({ code: '22023', reason: 'A mission push carries its mission.md, as mission-record.' });
    expect(await refusal(files(RECORD.replace('fleet: night-shift\n', '')))).toMatchObject({ code: '22023', reason: 'mission.md does not read: fleet: missing.' });
    expect(await refusal(files(RECORD.replace('mission: 2850', 'mission: 2851')))).toMatchObject({ code: '22023', reason: 'mission.md is mission #2851, not #2850.' });
    expect(await refusal(files())).not.toBeInstanceOf(DossierStoreError);
    expect(calls.map((call) => call.name)).toEqual(['mission_push']);
  });

  it('turns a refusal of the database into a DossierStoreError carrying its code and reason', async () => {
    const { db } = recording({ data: null, error: { code: '22023', message: 'fleet: night-shift is no Virtual Fleet of this workspace.' } });
    expect(await dossierStore(db).push(push()).catch((e: unknown) => e)).toMatchObject({ code: '22023', reason: 'fleet: night-shift is no Virtual Fleet of this workspace.' });
  });

  it('checks the mission kind and its two versions the missions migration adds', () => {
    const quoted = (kinds: readonly string[]) => kinds.map((k) => `'${k}'`).join(', ');
    expect(KIND_ARTIFACTS.mission).toEqual(['mission-record', 'brief']);
    expect(MISSIONS_MIGRATION).toContain(`check (kind in (${quoted([...PUSH_KINDS.filter((kind) => kind !== 'mission'), 'roadmap', 'mission'])}))`);
    for (const kind of PUSHED_ARTIFACT_KINDS) expect(MISSIONS_MIGRATION).toMatch(new RegExp(`dossier_versions_kind_check[\\s\\S]*'${kind}'[\\s\\S]*create or replace function public.dossier_takes`));
    expect(MISSIONS_MIGRATION).toContain(`when 'mission' then p_version_kind in (${quoted(KIND_ARTIFACTS.mission)})`);
  });
});

describe('a new mission, numbered by Omni (PRD omni-loop-44 s3)', () => {
  // The migration that made p_mission optional for a new mission and added p_new_key.
  const NUMBERED_BY_PAGE = readFileSync(fileURLToPath(new URL('../../../../supabase/migrations/20270130110000_mission_numbered_by_page.sql', import.meta.url)), 'utf8');
  // A fake one-time key, built at runtime so no scanner reads it as a secret (.gitleaks.toml).
  const KEY = ['7c9e6679', '7425', '40de', '944b', 'e07fc1f90ae7'].join('-');
  const NEW_RECORD = '---\ntitle: Paid online\nfleet: night-shift\ngoal: Every quote is paid online.\nscope:\n  prds: [2803]\n---\n';
  const NUMBERED_RECORD = `---\nmission: 2850\n${NEW_RECORD.slice(4)}`;
  const files = (record: string) => [{ kind: 'mission-record' as const, content: record }, { kind: 'brief' as const, content: '<p>brief</p>' }];
  const pushNew = (record = NEW_RECORD) => ({ repo: 'acme/widgets', newKey: KEY, title: 'Paid online', artifacts: files(record) });
  const answered = (number: number) => ({ id: 'd-9', added: [{ kind: 'mission-record', version: 1 }], unchanged: [], mission: { id: 'm-9', number, status: 'draft', created: true } });

  /** mission_push()'s parameters as the newest migration declares them. */
  const declared = () => {
    const match = /create or replace function public\.mission_push\(([^)]*)\)/.exec(NUMBERED_BY_PAGE);
    assertDefined(match?.[1], 'mission_push()\'s parameters');
    return match[1].split(',').map((part) => part.trim().split(/\s+/)[0]);
  };

  it('pushes a new mission through mission_push() with no number and its one-time key, and answers the number Omni gave', async () => {
    const { calls, db } = recording({ data: answered(3509), error: null });
    expect(await dossierStore(db).pushNewMission(pushNew())).toEqual({
      id: 'd-9', added: [{ kind: 'mission-record', version: 1 }], unchanged: [], product: null, fleet: 'night-shift', mission: 3509,
    });
    expect(calls).toEqual([{
      name: 'mission_push',
      args: {
        p_repo: 'acme/widgets', p_mission: null, p_title: 'Paid online',
        p_brief: { kind: 'prds', fleet: 'night-shift', goal: 'Every quote is paid online.', measures: [], scope: { prds: [2803], roadmaps: [] }, mandate: { parallel: 2, level: 'with-you', hardToRevert: 0.6, ownPrds: 0, resumes: 3 } },
        p_artifacts: files(NEW_RECORD), p_new_key: KEY,
      },
    }]);
    expect(Object.keys(firstArgs(calls))).toEqual(declared());
  });

  it('refuses, before the database is asked, a new mission whose mission.md names a number', async () => {
    const { calls, db } = recording({ data: answered(3509), error: null });
    expect(await dossierStore(db).pushNewMission(pushNew(NUMBERED_RECORD)).catch((e: unknown) => e)).toMatchObject({
      code: '22023', reason: 'mission.md does not read: mission: a new mission has no number yet: Omni gives it, so leave this line out.',
    });
    expect(calls).toEqual([]);
  });

  it('still requires the mission: line of a mission pushed by its number', async () => {
    const { calls, db } = recording({ data: answered(2850), error: null });
    const push = { repo: 'acme/widgets', prd: parseIssue(2850), kind: 'mission' as const, title: 'Paid online', draftId: null, artifacts: files(NEW_RECORD) };
    expect(await dossierStore(db).push(push).catch((e: unknown) => e)).toMatchObject({ code: '22023', reason: expect.stringMatching(/^mission\.md does not read: mission: /) as unknown });
    expect(calls).toEqual([]);
  });

  it('answers the number of a mission pushed by its number too, and sends it no key', async () => {
    const { calls, db } = recording({ data: answered(2850), error: null });
    const push = { repo: 'acme/widgets', prd: parseIssue(2850), kind: 'mission' as const, title: 'Paid online', draftId: null, artifacts: files(NUMBERED_RECORD) };
    expect(await dossierStore(db).push(push)).toMatchObject({ id: 'd-9', mission: 2850 });
    expect(firstArgs(calls)).not.toHaveProperty('p_new_key');
  });

  it('turns the refusal of a number with no mission into a DossierStoreError carrying 55000', async () => {
    const { db } = recording({ data: null, error: { code: '55000', message: 'a new mission takes --new' } });
    const push = { repo: 'acme/widgets', prd: parseIssue(4000), kind: 'mission' as const, title: 'Paid online', draftId: null, artifacts: files(NUMBERED_RECORD.replace('2850', '4000')) };
    expect(await dossierStore(db).push(push).catch((e: unknown) => e)).toMatchObject({ code: '55000', reason: 'a new mission takes --new' });
  });
});

/** The columns `grant select (…) on public.<table> to authenticated` names. */
function granted(table: string): string[] {
  const pattern = new RegExp(`grant select \\(([^)]*)\\)\\s+on public\\.${table} to authenticated`, 'g');
  const columns = [MIGRATION, FIX_MIGRATION, APPROVALS_MIGRATION, LIGHT_MIGRATION].flatMap((migration) => [...migration.matchAll(pattern)].flatMap((m) => {
    const list = m[1];
    assertDefined(list, `the columns granted on ${table}`);
    return list.split(',').map((c) => c.trim());
  }));
  if (!columns.length) throw new Error(`the migrations grant no columns of ${table}`);
  return columns;
}

/** A client that records each query built on it and answers `answer`. */
function querying(answer: { data: unknown; error: { code?: string; message: string } | null }) {
  const calls: Array<[string, ...unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const step of ['select', 'eq', 'order', 'limit', 'delete']) {
    builder[step] = (...args: unknown[]) => { calls.push([step, ...args]); return builder; };
  }
  builder.maybeSingle = () => { calls.push(['maybeSingle']); return Promise.resolve(answer); };
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(answer).then(resolve);
  const from = (table: string) => { calls.push(['from', table]); return builder; };
  return { calls, db: { from } as never };
}

describe('reading a dossier as its members do (the page to share)', () => {
  it('reads only the columns the migration grants the signed-in', () => {
    const dossiers = granted('dossiers');
    for (const column of DOSSIER_COLUMNS.split(', ')) expect(dossiers).toContain(column);
    const versions = granted('dossier_versions');
    for (const column of VERSION_COLUMNS.split(', ')) expect(versions).toContain(column);
    expect(versions).toContain('content');
  });

  it('reads a dossier by its id, or null when row-level security hides it', async () => {
    const { calls, db } = querying({ data: null, error: null });
    expect(await dossierReader(db).dossier('d1')).toBeNull();
    expect(calls).toEqual([['from', 'dossiers'], ['select', DOSSIER_COLUMNS], ['eq', 'id', 'd1'], ['maybeSingle']]);
  });

  it('reads the versions without their content, oldest first, as the version rule numbers them', async () => {
    const { calls, db } = querying({ data: [], error: null });
    expect(await dossierReader(db).versions('d1')).toEqual([]);
    expect(calls).toEqual([
      ['from', 'dossier_versions'], ['select', VERSION_COLUMNS], ['eq', 'dossier_id', 'd1'],
      ['order', 'created_at', { ascending: true }], ['order', 'id', { ascending: true }],
    ]);
    expect(VERSION_COLUMNS).not.toContain('content');
  });

  it('reads a plan version\'s stored slice count with the versions, so a count reads no body (PRD 2401 s3)', () => {
    expect(VERSION_COLUMNS.split(', ')).toContain('slices');
    expect(LIGHT_MIGRATION).toContain('new.slices := case when new.kind = \'plan\' then public.plan_slice_count(new.content) end;');
  });

  it('reads one version\'s content on its own', async () => {
    const { calls, db } = querying({ data: { content: '# Spec' }, error: null });
    expect(await dossierReader(db).content('v1')).toBe('# Spec');
    expect(calls).toEqual([['from', 'dossier_versions'], ['select', 'content'], ['eq', 'id', 'v1'], ['maybeSingle']]);
  });

  it('deletes a draft, and says whether anything went: row-level security decides who may', async () => {
    expect(await dossierReader(querying({ data: [{ id: 'd1' }], error: null }).db).deleteDraft('d1')).toBe(true);
    const refused = querying({ data: [], error: null });
    expect(await dossierReader(refused.db).deleteDraft('d1')).toBe(false);
    expect(refused.calls).toEqual([['from', 'dossiers'], ['delete'], ['eq', 'id', 'd1'], ['select', 'id']]);
  });

  it('finds a PRD\'s dossier by its repository, lower-cased, and its number: the most recently numbered first', async () => {
    const { calls, db } = querying({ data: [{ id: 'd2' }], error: null });
    expect(await dossierReader(db).numbered('Acme/Widgets', parsePrd(7))).toBe('d2');
    expect(calls).toEqual([
      ['from', 'dossiers'], ['select', 'id'], ['eq', 'home_repo', 'acme/widgets'], ['eq', 'kind', 'prd'], ['eq', 'prd', 7],
      ['order', 'numbered_at', { ascending: false, nullsFirst: false }], ['order', 'id', { ascending: true }], ['limit', 1],
    ]);
  });

  it('reads a dossier\'s product: its product_id, granted to the signed-in, then that product\'s name (PRD 1364)', async () => {
    const answers = [{ data: { product_id: 'p1' }, error: null }, { data: { id: 'p1', name: 'Mobile' }, error: null }];
    const calls: unknown[][] = [];
    const from = (table: string) => {
      calls.push(['from', table]);
      const answer = answers.shift();
      const builder = {
        select: (columns: string) => { calls.push(['select', columns]); return builder; },
        eq: (column: string, value: unknown) => { calls.push(['eq', column, value]); return builder; },
        maybeSingle: () => Promise.resolve(answer),
      };
      return builder;
    };
    expect(await dossierReader({ from } as never).product('d1')).toEqual({ id: 'p1', name: 'Mobile' });
    expect(calls).toEqual([['from', 'dossiers'], ['select', 'product_id'], ['eq', 'id', 'd1'], ['from', 'products'], ['select', 'id, name'], ['eq', 'id', 'p1']]);
    expect(PRODUCT_MIGRATION).toContain('grant select (product_id) on public.dossiers to authenticated');
  });

  it('reads no product for a dossier with none, or one the caller may not read', async () => {
    expect(await dossierReader(querying({ data: { product_id: null }, error: null }).db).product('d1')).toBeNull();
    const hidden = querying({ data: null, error: null });
    expect(await dossierReader(hidden.db).product('d1')).toBeNull();
    expect(hidden.calls.filter(([step]) => step === 'from')).toEqual([['from', 'dossiers']]);
  });

  it('finds a fix\'s dossier by its kind (PRD 627)', async () => {
    const { calls, db } = querying({ data: [{ id: 'd3' }], error: null });
    expect(await dossierReader(db).numbered('acme/widgets', parsePrd(571), 'bug')).toBe('d3');
    expect(calls).toContainEqual(['eq', 'kind', 'bug']);
  });

  it('finds no dossier when row-level security hides every row, or there is none', async () => {
    expect(await dossierReader(querying({ data: [], error: null }).db).numbered('acme/widgets', parsePrd(7))).toBeNull();
    expect(await dossierReader(querying({ data: null, error: null }).db).numbered('acme/widgets', parsePrd(7))).toBeNull();
  });

  it('turns a failed read into a DossierStoreError', async () => {
    const error = await dossierReader(querying({ data: null, error: { code: '42501', message: 'permission denied' } }).db).dossier('d1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DossierStoreError);
    expect(error).toMatchObject({ code: '42501' });
  });
});

// ── The questions that shaped it (PRD 216, step 3) ──────────────────────────────

const ROUNDS_MIGRATION = readFileSync(fileURLToPath(new URL('../../../../supabase/migrations/20260928100000_dossier_rounds.sql', import.meta.url)), 'utf8');

describe('reading a dossier\'s rounds', () => {
  it('calls dossier_rounds() with the migration\'s parameter, and hands back its rows', async () => {
    const row = { rule: 'brainstorm', round_id: 'r1' };
    const { calls, db } = recording({ data: [row], error: null });
    expect(await dossierRounds(db, 'd1')).toEqual([row]);
    expect(calls).toEqual([{ name: 'dossier_rounds', args: { p_dossier: 'd1' } }]);
    const declared = /create function public\.dossier_rounds\(([^)]*)\)/.exec(ROUNDS_MIGRATION)?.[1]?.split(',').map((p) => p.trim().split(/\s+/)[0]);
    expect(Object.keys(firstArgs(calls))).toEqual(declared);
  });

  it('expects exactly the columns the function returns', () => {
    const table = /returns table \(([\s\S]*?)\)\s*language/.exec(ROUNDS_MIGRATION)?.[1] ?? '';
    const returned = table.split(',').map((line) => line.trim().split(/\s+/)[0]).filter(Boolean);
    expect([...ROUND_FIELDS]).toEqual(returned);
    expect(ROUNDS_MIGRATION).toContain('security invoker');
  });

  it('reads no rows as none, and turns a failure into a DossierStoreError', async () => {
    expect(await dossierRounds(recording({ data: null, error: null }).db, 'd1')).toEqual([]);
    const error = await dossierRounds(recording({ data: null, error: { code: '42883', message: 'no such function' } }).db, 'd1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DossierStoreError);
    expect(error).toMatchObject({ code: '42883' });
  });
});

// ── The history (PRD 216, step 4) ───────────────────────────────────────────────

// dossier_list() as PRD 627 wrote it: with each dossier's kind, counting dossier_rounds()' rounds.
const LIST_MIGRATION = FIX_MIGRATION;

/** The parameter names `create function public.<name>(…)` of `migration` declares, in order. */
const declaredBy = (migration: string, name: string) =>
  new RegExp(`create function public\\.${name}\\(([^)]*)\\)`).exec(migration)?.[1]?.split(',').map((p) => p.trim().split(/\s+/)[0]) ?? [];

/** The columns `create function public.<name>(…) returns table (…)` of `migration` returns, in order. */
const returnedBy = (migration: string, name: string) =>
  (new RegExp(`create function public\\.${name}\\([^)]*\\)\\s*returns table \\(([\\s\\S]*?)\\)\\s*language`).exec(migration)?.[1] ?? '')
    .split(',').map((line) => line.trim().split(/\s+/)[0]).filter(Boolean);

describe('reading the history', () => {
  it('calls dossier_list() with the migration\'s parameters: every dossier, one, or only one kind (PRD 2401 s3)', async () => {
    const row = { id: 'd1', repos: ['acme/widgets'] };
    const { calls, db } = recording({ data: [row], error: null });
    expect(await dossierList(db)).toEqual([row]);
    expect(await dossierList(db, 'd1')).toEqual([row]);
    expect(await dossierList(db, null, 'prd')).toEqual([row]);
    expect(calls).toEqual([
      { name: 'dossier_list', args: { p_dossier: null } },
      { name: 'dossier_list', args: { p_dossier: 'd1' } },
      { name: 'dossier_list', args: { p_dossier: null, p_kind: 'prd' } },
    ]);
    const declared = declaredBy(LIGHT_MIGRATION, 'dossier_list');
    expect(declared).toEqual(['p_dossier', 'p_workspace', 'p_kind']);
    for (const call of calls) for (const name of Object.keys(call.args)) expect(declared).toContain(name);
  });

  it('expects exactly the columns the function returns, and it runs as its caller', () => {
    expect([...LIST_FIELDS]).toEqual(returnedBy(LIST_MIGRATION, 'dossier_list'));
    expect([...LIST_FIELDS]).toEqual(returnedBy(LIGHT_MIGRATION, 'dossier_list'));
    expect(LIST_MIGRATION).toContain('security invoker');
    expect(LIST_MIGRATION).toContain('public.dossier_rounds(d.id)');
    expect(LIGHT_MIGRATION).not.toContain('security definer');
    expect(LIGHT_MIGRATION).toContain('and (p_kind is null or d.kind = p_kind)');
  });

  it('reads no rows as none, and turns a failure into a DossierStoreError', async () => {
    expect(await dossierList(recording({ data: null, error: null }).db)).toEqual([]);
    const error = await dossierList(recording({ data: null, error: { code: '42501', message: 'permission denied' } }).db).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DossierStoreError);
    expect(error).toMatchObject({ code: '42501' });
  });
});

// ── The change check (PRD 384, part 5) ──────────────────────────────────────────

// ── One dossier's repositories and pulse (PRD 2401 s3) ──────────────────────────

describe('reading one dossier\'s repositories', () => {
  it('calls dossier_repos() with the migration\'s parameter, and hands back its row', async () => {
    const row = { id: 'd1', repos: ['acme/widgets', 'acme/core'], latest: { spec: 2 }, asked: 1, answered: 0 };
    const { calls, db } = recording({ data: [row], error: null });
    expect(await dossierRepos(db, 'd1')).toEqual(row);
    expect(calls).toEqual([{ name: 'dossier_repos', args: { p_dossier: 'd1' } }]);
    expect(Object.keys(firstArgs(calls))).toEqual(declaredBy(LIGHT_MIGRATION, 'dossier_repos'));
  });

  it('expects exactly the columns the function returns, and it runs as its caller', () => {
    expect([...REPOS_FIELDS]).toEqual(returnedBy(LIGHT_MIGRATION, 'dossier_repos'));
    expect(LIGHT_MIGRATION).toContain('grant execute on function public.dossier_repos(uuid) to authenticated');
  });

  it('reads a dossier the caller may not read as null, and turns a failure into a DossierStoreError', async () => {
    expect(await dossierRepos(recording({ data: [], error: null }).db, 'd1')).toBeNull();
    expect(await dossierRepos(recording({ data: null, error: null }).db, 'd1')).toBeNull();
    const error = await dossierRepos(recording({ data: null, error: { code: '57014', message: 'timeout' } }).db, 'd1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DossierStoreError);
    expect(error).toMatchObject({ code: '57014' });
  });
});

describe('reading the change check', () => {
  it('reads one dossier\'s counts and latest version numbers in one dossier_repos() call (PRD 2401 s3)', async () => {
    const row = { id: 'd1', repos: ['acme/widgets'], asked: 3, answered: 2, latest: { spec: 2, 'before-after': 1 } };
    const { calls, db } = recording({ data: [row], error: null });
    expect(await dossierPulse(db, 'd1')).toEqual({ asked: 3, answered: 2, latest: { spec: 2, 'before-after': 1 } });
    expect(calls).toEqual([{ name: 'dossier_repos', args: { p_dossier: 'd1' } }]);
  });

  it('reads the User voice\'s latest version too, and no fix\'s rounds (PRD 822)', async () => {
    const row = { id: 'd1', repos: ['acme/widgets'], asked: 0, answered: 0, latest: { spec: 1, voice: 3, variations: 2 } };
    expect(await dossierPulse(recording({ data: [row], error: null }).db, 'd1')).toEqual({ asked: 0, answered: 0, latest: { spec: 1, voice: 3 } });
  });

  it('reads no version count that is not a number', async () => {
    const row = { id: 'd1', repos: ['acme/widgets'], asked: 0, answered: 0, latest: { spec: '2', plan: null } };
    expect(await dossierPulse(recording({ data: [row], error: null }).db, 'd1')).toEqual({ asked: 0, answered: 0, latest: {} });
  });

  it('reads a dossier the caller may not read as null, and turns a failure into a DossierStoreError', async () => {
    expect(await dossierPulse(recording({ data: [], error: null }).db, 'd1')).toBeNull();
    const error = await dossierPulse(recording({ data: null, error: { message: 'down' } }).db, 'd1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DossierStoreError);
  });
});
