// `omni mission push --new --from <dir>` (PRD omni-loop-44, s2): a mission whose number Omni gives. Through `main()` on a fixture
// repository, against a stubbed fetch that follows the dossier push's contract (`POST /api/dossiers/push`, kind `mission`, `new`
// and `newKey` in place of `prd`, the reply's `mission` the number). Nothing real is read or written.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { missionArg } from '../bin/args.ts';
import { main } from '../bin/omni.ts';
import { parseBrief, parseNewBrief } from '../lib/mission/brief.ts';
import type { Tokens } from '../lib/ask/schema.ts';
import { makeRepo } from './fixture.ts';
import type { FetchInit } from './fixture.ts';

const BASE = 'https://omni.example';
const HOST = 'omni.example';
const RECORD = [
  '---', 'title: Every quote can be paid online', 'fleet: night-shift',
  'goal: Every quote can be paid online, for every customer.', 'scope:', '  prds: [2803]', '---', '',
  '# Every quote can be paid online', '',
].join('\n');
const PAGE = '<!doctype html>\n<title>Every quote can be paid online</title>\n';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const config = `kit: 1\nrepo:\n  slug: acme/widgets\nask:\n  url: ${BASE}\ndossier:\n  enabled: true\n`;

const signedIn = (): { read: (host: string) => Tokens | null; write: () => void } => {
  const tokens: Tokens = { access_token: 'access-1', refresh_token: 'refresh-1' };
  return { read: (host) => (host === HOST ? tokens : null), write: () => undefined };
};

/** A folder outside the repository, holding the two files of a new mission (`record` overridable). */
function scratch(record: string = RECORD): string {
  const dir = mkdtempSync(join(tmpdir(), 'mission-new-'));
  writeFileSync(join(dir, 'mission.md'), record);
  writeFileSync(join(dir, 'mission.html'), PAGE);
  return dir;
}

function recordingFetch(reply: () => Response) {
  const calls: { url: string; method?: string | undefined; body: Record<string, unknown> }[] = [];
  const fetch = (url: string, init: FetchInit) => {
    calls.push({ url, method: init.method, body: init.body === undefined ? {} : (JSON.parse(init.body) as Record<string, unknown>) });
    return new Promise<Response>((resolve) => {
      resolve(reply());
    });
  };
  return { calls, fetch };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const created = (mission: number) => json(200, { id: 'd-1', url: `${BASE}/missions/d-1`, mission, added: [{ kind: 'mission-record', version: 1 }, { kind: 'brief', version: 1 }], unchanged: [] });

async function run(args: string[], fetch: unknown) {
  const { root } = makeRepo({ git: true, files: { '.omni-loop/config.yml': config } });
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(['mission', ...args], { cwd: root, tokens: signedIn(), env: {}, fetch, stdout: { write: (s) => out.push(s) }, stderr: { write: (s) => err.push(s) } });
  return { code, out: out.join(''), err: err.join('') };
}

describe('omni mission push --new', () => {
  it('AC-6: prints the link, mission M<n> and the versions, and writes the number into mission.md', async () => {
    const dir = scratch();
    const { calls, fetch } = recordingFetch(() => created(3509));
    expect(await run(['push', '--new', '--from', dir], fetch)).toEqual({
      code: 0, out: `${BASE}/missions/d-1\nmission M3509\nadded: mission-record v1, brief v1\n`, err: '',
    });
    expect(readFileSync(join(dir, 'mission.md'), 'utf8')).toBe(RECORD.replace('---\n', '---\nmission: 3509\n'));
    expect(parseBrief(readFileSync(join(dir, 'mission.md'), 'utf8'))).toMatchObject({ ok: true, brief: { mission: 3509 } });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`${BASE}/api/dossiers/push`);
    expect(calls[0]?.body).toMatchObject({ repo: 'acme/widgets', kind: 'mission', new: true, title: 'Every quote can be paid online' });
    expect(calls[0]?.body).not.toHaveProperty('prd');
    expect(calls[0]?.body['newKey']).toMatch(UUID);
  });

  it('sends the same key again for the same folder, after a push whose reply was lost', async () => {
    const dir = scratch();
    const lost = recordingFetch(() => json(502, { error: 'bad gateway' }));
    expect((await run(['push', '--new', '--from', dir], lost.fetch)).code).toBe(1);
    expect(readFileSync(join(dir, 'mission.md'), 'utf8')).toBe(RECORD);
    const key = readFileSync(join(dir, '.mission-key'), 'utf8').trim();
    expect(key).toMatch(UUID);
    const retry = recordingFetch(() => created(3509));
    expect((await run(['push', '--new', '--from', dir], retry.fetch)).code).toBe(0);
    expect(lost.calls[0]?.body['newKey']).toBe(key);
    expect(retry.calls[0]?.body['newKey']).toBe(key);
  });

  it('refuses a mission.md with a mission line, and sends nothing', async () => {
    const dir = scratch(RECORD.replace('---\n', '---\nmission: 3508\n'));
    const { calls, fetch } = recordingFetch(() => created(3509));
    const done = await run(['push', '--new', '--from', dir], fetch);
    expect(done.code).toBe(1);
    expect(done.err).toBe(`invalid mission: ${dir}/mission.md: mission: a new mission has no number yet: Omni gives it, so leave this line out.\n`);
    expect(calls).toEqual([]);
  });

  it('refuses push <n> on a mission.md with no mission line, and sends nothing', async () => {
    const dir = scratch();
    const { calls, fetch } = recordingFetch(() => created(3509));
    const done = await run(['push', '3508', '--from', dir], fetch);
    expect(done.code).toBe(1);
    expect(done.err).toBe(`invalid mission: ${dir}/mission.md: mission: missing.\n`);
    expect(calls).toEqual([]);
  });

  it('is a usage error with no --from, with a number, on another verb, or on a folder that is none', async () => {
    const { calls, fetch } = recordingFetch(() => created(3509));
    const dir = scratch();
    for (const args of [['push', '--new'], ['push', '3508', '--new', '--from', dir], ['get', '3508', '--new'], ['drop', '12', '7', '--new']]) {
      expect((await run(args, fetch)).code, args.join(' ')).toBe(2);
    }
    expect((await run(['push', '--new', '--from', join(dir, 'nope')], fetch)).code).toBe(2);
    expect(calls).toEqual([]);
  });

  it('says why the app refused, and answers no mission written when the reply carries no number', async () => {
    const dir = scratch();
    const refused = await run(['push', '--new', '--from', dir], recordingFetch(() => json(409, { error: 'a new mission takes --new' })).fetch);
    expect(refused).toEqual({ code: 1, out: '', err: 'refused (409): a new mission takes --new\n' });
    const numberless = await run(['push', '--new', '--from', dir], recordingFetch(() => json(200, { id: 'd-1', url: `${BASE}/missions/d-1`, added: [], unchanged: [] })).fetch);
    expect(numberless).toEqual({ code: 1, out: '', err: 'refused (no mission number in the reply)\n' });
    expect(readFileSync(join(dir, 'mission.md'), 'utf8')).toBe(RECORD);
  });

  it('reads mission M3508 with get, and lines name the mission M<n>', async () => {
    const { calls, fetch } = recordingFetch(() => json(404, {}));
    expect(await run(['get', 'M3508'], fetch)).toEqual({ code: 1, out: '', err: 'no mission M3508 on the page\n' });
    expect(calls[0]?.url).toBe(`${BASE}/api/missions/brief?repo=acme%2Fwidgets&mission=3508`);
  });
});

describe('the brief of a new mission', () => {
  it('reads with no mission line and refuses one', () => {
    const read = parseNewBrief(RECORD);
    expect(read).toMatchObject({ ok: true, brief: { title: 'Every quote can be paid online', fleet: 'night-shift' } });
    expect(read.ok && 'mission' in read.brief).toBe(false);
    expect(parseNewBrief(RECORD.replace('---\n', '---\nmission: 5\n'))).toEqual({ ok: false, errors: ['mission: a new mission has no number yet: Omni gives it, so leave this line out.'] });
    expect(parseNewBrief(RECORD.replace('fleet: night-shift\n', ''))).toEqual({ ok: false, errors: ['fleet: missing.'] });
    expect(parseNewBrief('no fence')).toMatchObject({ ok: false });
  });

  it('is still required of a mission with a number', () => {
    expect(parseBrief(RECORD)).toEqual({ ok: false, errors: ['mission: missing.'] });
  });
});

describe('a mission written M<n>', () => {
  it('reads as its number, with M or m, and refuses anything else', () => {
    expect(missionArg('mission get', '<n>', '3508')).toBe(3508);
    expect(missionArg('mission get', '<n>', 'M3508')).toBe(3508);
    expect(missionArg('mission get', '<n>', 'm3508')).toBe(3508);
    for (const bad of ['M', 'MM3', 'M-3', 'M0', 'x3508', undefined]) expect(() => missionArg('mission get', '<n>', bad), String(bad)).toThrow(/positive number/);
  });
});
