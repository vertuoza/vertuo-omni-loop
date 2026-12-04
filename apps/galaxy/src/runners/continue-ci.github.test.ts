import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { parsePr } from 'omni-loop/kit/lib/ids.ts';
import { settled } from '../stages/settled';
import { ciReader, countChecks } from './continue-ci.github';

vi.mock('server-only', () => ({}));

// PRD 3480 s3: what the CI continuation reads of GitHub, against a stubbed `fetch`: never GitHub itself.

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const CREDS = { appId: '123456', privateKey: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString() };
const NOW = Date.parse('2026-10-15T12:00:00Z');
const SHA = '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b';
// The installation token the stub mints, built at runtime.
const TOKEN = ['ghs', 'continue', 'ci'].join('_');

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const PULL = { state: 'open', merged: false, merged_at: null, head: { ref: 'fix/612-tenant-guard' }, body: 'Closes #612' };
const RUNS = { total_count: 3, check_runs: [{ id: 1, name: 'test', status: 'completed' }, { id: 2, name: 'lint', status: 'in_progress' }, { id: 3, name: 'test', status: 'queued' }] };

type Answers = { installed?: boolean; pull?: unknown; runs?: unknown; status?: number };

function fakeGithub({ installed = true, pull = PULL, runs = RUNS, status = 200 }: Answers = {}) {
  const calls: string[] = [];
  const fetchImpl = vi.fn((href: string, init: RequestInit) => settled(() => {
    const url = new URL(href);
    calls.push(`${init.method ?? 'GET'} ${url.pathname}${url.search}`);
    if (url.pathname === '/repos/acme/widgets/installation') return installed ? json({ id: 11, account: { login: 'acme', type: 'Organization' } }) : json({}, 404);
    if (url.pathname === '/app/installations/11/access_tokens') return json({ token: TOKEN, expires_at: new Date(NOW + 3_600_000).toISOString() }, 201);
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${TOKEN}`);
    if (status !== 200) return json({ message: 'boom' }, status);
    if (url.pathname === '/repos/acme/widgets/pulls/77') return json(pull);
    if (url.pathname === `/repos/acme/widgets/commits/${SHA}/check-runs`) return json(runs);
    throw new Error(`unexpected GitHub call ${href}`);
  }));
  return { fetchImpl, calls };
}

const read = (gh: ReturnType<typeof fakeGithub>) => ciReader(CREDS, gh.fetchImpl, () => NOW);
const PR = parsePr(77);

describe('what the CI continuation reads of GitHub', () => {
  it('reads the pull request and the check runs of the commit, finding the installation and its token once', async () => {
    const gh = fakeGithub();
    const reader = read(gh);
    expect(await reader.pull('acme/widgets', PR, 'acme')).toEqual({ state: 'open', merged: false, head: 'fix/612-tenant-guard', body: 'Closes #612' });
    expect(await reader.checks('acme/widgets', SHA, 'acme')).toEqual({ total: 2, completed: 0 });
    expect(gh.calls).toEqual([
      'GET /repos/acme/widgets/installation',
      'POST /app/installations/11/access_tokens',
      'GET /repos/acme/widgets/pulls/77',
      `GET /repos/acme/widgets/commits/${SHA}/check-runs?per_page=100`,
    ]);
  });

  it('reads a merged pull request as merged, and a body of none as empty', async () => {
    const merged = { ...PULL, state: 'closed', merged: null, merged_at: '2026-10-15T11:00:00Z', body: null };
    expect(await read(fakeGithub({ pull: merged })).pull('acme/widgets', PR, 'acme')).toEqual({ state: 'closed', merged: true, head: 'fix/612-tenant-guard', body: '' });
  });

  it('is null, asking GitHub nothing, on a repository the workspace\'s account does not own: even once read for its own', async () => {
    const gh = fakeGithub();
    const reader = read(gh);
    expect(await reader.pull('acme/widgets', PR, 'acme')).not.toBeNull();
    const before = gh.calls.length;
    expect(await reader.pull('acme/widgets', PR, 'other')).toBeNull();
    expect(await reader.checks('acme/widgets', SHA, null)).toBeNull();
    expect(gh.calls).toHaveLength(before);
  });

  it('is null for what GitHub does not find, or a repository without the App', async () => {
    expect(await read(fakeGithub({ status: 404 })).pull('acme/widgets', PR, 'acme')).toBeNull();
    expect(await read(fakeGithub({ status: 404 })).checks('acme/widgets', SHA, 'acme')).toBeNull();
    const absent = fakeGithub({ installed: false });
    expect(await read(absent).pull('acme/widgets', PR, 'acme')).toBeNull();
    expect(absent.calls).toEqual(['GET /repos/acme/widgets/installation']);
  });

  it('throws on any other answer, on a name that is no repository, and on a commit that is no commit', async () => {
    await expect(read(fakeGithub({ status: 502 })).pull('acme/widgets', PR, 'acme')).rejects.toThrow('GitHub answered 502 to /pulls/77');
    await expect(read(fakeGithub()).pull('not a repo', PR, 'acme')).rejects.toThrow('is not a repository name');
    await expect(read(fakeGithub()).checks('acme/widgets', '../../x', 'acme')).rejects.toThrow('is not a commit');
  });
});

describe('the check runs counted', () => {
  it('keeps the newest run of each check, a re-run replacing the run it re-ran', () => {
    expect(countChecks([{ id: 4, name: 'test', status: 'completed' }, { id: 2, name: 'test', status: 'in_progress' }, { id: 3, name: 'lint', status: 'completed' }])).toEqual({ total: 2, completed: 2 });
    expect(countChecks([])).toEqual({ total: 0, completed: 0 });
  });
});
