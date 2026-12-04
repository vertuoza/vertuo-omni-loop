import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { BRIEF_CSP, serveMissionBrief, type BriefDeps } from './brief.controller';
import { missionBriefReader } from './missions.repository';

// The Brief link's page (PRD omni-loop-44): GET /app/missions/<id>/brief serves the mission's latest
// mission.html, sandboxed, to a member of its workspace, and not found to anyone else (L-GDPR-1). The
// route is tested through its controller on a database in memory that shows a workspace's missions and
// pages to its members alone, as row-level security does; the repository's own reads on a fake client.

const ACME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const M3509 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const NO_BRIEF = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ADA = 'ada';
const DAN = 'dan';
const FIRST = '<!doctype html><title>Quotes by text message</title><p>first</p>\n';
const LATEST = '<!doctype html><title>Quotes by text message</title><p>latest</p>\n';

/** The rows in memory: mission M3509 of acme with two brief versions, one of acme with none; Ada is acme's, Dan another workspace's. */
function memory() {
  const missions = new Map([[M3509, { workspace: ACME, briefs: [FIRST, LATEST] }], [NO_BRIEF, { workspace: ACME, briefs: [] as string[] }]]);
  const members = new Map([[ADA, [ACME]], [DAN, [OTHER]]]);
  return {
    /** What `person` reads: a mission of their workspace's alone, its latest brief, as row-level security shows it. */
    reader: (person: string) => ({
      latest: (id: string) => {
        const mission = missions.get(id);
        return Promise.resolve(mission && members.get(person)?.includes(mission.workspace) ? mission.briefs.at(-1) ?? null : null);
      },
    }),
  };
}

const logged: string[] = [];
const deps = (person: string | null, over: Partial<BriefDeps> = {}): BriefDeps => ({
  reader: () => Promise.resolve(person === null ? null : memory().reader(person)),
  log: (line) => { logged.push(line); },
  ...over,
});

describe('GET /app/missions/<id>/brief', () => {
  it('AC-8: a member reads the latest mission.html with scripts blocked; a person outside the workspace gets not found', async () => {
    const member = await serveMissionBrief(M3509, deps(ADA));
    expect(member.status).toBe(200);
    expect(await member.text()).toBe(LATEST);
    expect(member.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(member.headers.get('content-security-policy')).toBe(BRIEF_CSP);
    expect(member.headers.get('x-content-type-options')).toBe('nosniff');
    expect(member.headers.get('cache-control')).toBe('private, no-store');

    const outsider = await serveMissionBrief(M3509, deps(DAN));
    expect(outsider.status).toBe(404);
    expect(await outsider.text()).not.toContain('Quotes');
  });

  it('serves it under a sandbox policy that lets no script run and reaches nothing on the network', () => {
    const directives = BRIEF_CSP.split(';').map((one) => one.trim());
    expect(directives[0]).toBe('sandbox');
    expect(BRIEF_CSP).not.toContain('allow-');
    expect(directives).toContain("default-src 'none'");
    expect(BRIEF_CSP).not.toMatch(/script-src/);
  });

  it('is not found signed out, with no database, for an id that is no mission\'s, and for a mission whose page holds no brief', async () => {
    const statuses = await Promise.all([
      serveMissionBrief(M3509, deps(null)),
      serveMissionBrief(M3509, deps(ADA, { reader: null })),
      serveMissionBrief('3509', deps(ADA)),
      serveMissionBrief('dddddddd-dddd-4ddd-8ddd-dddddddddddd', deps(ADA)),
      serveMissionBrief(NO_BRIEF, deps(ADA)),
    ]);
    expect(statuses.map((res) => res.status)).toEqual([404, 404, 404, 404, 404]);
    expect(statuses.every((res) => res.headers.get('cache-control') === 'private, no-store')).toBe(true);
  });

  it('answers 500 and logs the cause when the database fails, and shows nothing of the brief', async () => {
    logged.length = 0;
    const res = await serveMissionBrief(M3509, deps(ADA, { reader: () => Promise.resolve({ latest: () => Promise.reject(new Error('Supabase: down')) }) }));
    expect(res.status).toBe(500);
    expect(await res.text()).toBe('The brief could not be read. Try again.');
    expect(logged).toEqual(['mission brief: Supabase: down']);
  });
});

type Answer = { data: unknown; error: { message: string } | null };

/** A client that records each query's chain and answers them in order. */
function fakeDb(answers: Answer[]) {
  const lines: string[] = [];
  const next = () => answers.shift() ?? { data: null, error: { message: 'no answer left' } };
  const chain = (line: string[]): unknown => new Proxy({}, {
    get(_, key: string) {
      if (key === 'then') {
        const answer = next();
        lines.push(line.join('.'));
        return (resolve: (value: Answer) => unknown) => resolve(answer);
      }
      return (...args: unknown[]) => chain([...line, `${key}(${args.map((a) => JSON.stringify(a)).join(',')})`]);
    },
  });
  const db = { from: (table: string) => chain([`from(${JSON.stringify(table)})`]), rpc: () => chain(['rpc']) } as unknown as Pick<SupabaseClient, 'from' | 'rpc'>;
  return { db, lines };
}

const MISSION_ROW = { data: { id: M3509, workspace_id: ACME, repo: 'acme/app', status: 'running', number: 3509, title: 'Quotes by text message', mandate: {}, paused_by: null, waiting_on: null }, error: null };

describe('missionBriefReader', () => {
  it('reads the mission as the caller, then its page, then the newest brief version of it', async () => {
    const { db, lines } = fakeDb([MISSION_ROW, { data: { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' }, error: null }, { data: [{ content: LATEST }], error: null }]);
    expect(await missionBriefReader(db).latest(M3509)).toBe(LATEST);
    expect(lines).toEqual([
      `from("missions").select("id, workspace_id, repo, status, number, title, mandate, paused_by, waiting_on").eq("id","${M3509}").maybeSingle()`,
      `from("dossiers").select("id").eq("workspace_id","${ACME}").eq("home_repo","acme/app").eq("kind","mission").eq("prd",3509).maybeSingle()`,
      'from("dossier_versions").select("content").eq("dossier_id","eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee").eq("kind","brief").order("created_at",{"ascending":false}).limit(1)',
    ]);
  });

  it('is null when the caller sees no such mission, its page is none, or the page holds no brief', async () => {
    expect(await missionBriefReader(fakeDb([{ data: null, error: null }]).db).latest(M3509)).toBeNull();
    expect(await missionBriefReader(fakeDb([MISSION_ROW, { data: null, error: null }]).db).latest(M3509)).toBeNull();
    expect(await missionBriefReader(fakeDb([MISSION_ROW, { data: { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' }, error: null }, { data: [], error: null }]).db).latest(M3509)).toBeNull();
  });

  it('throws when a read fails', async () => {
    await expect(missionBriefReader(fakeDb([MISSION_ROW, { data: null, error: { message: 'down' } }]).db).latest(M3509)).rejects.toThrow('could not read the mission\'s page (down)');
  });
});
