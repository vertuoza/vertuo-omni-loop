// `omni session plan <prd> --briefs <dir>` (PRD omni-loop-37 s3), through `main()` on a fixture plan
// repository: the flag read from a stubbed Omni page, a fake opener that writes each planner's part as
// it opens, and real git clones under the worktrees folder, detached at their default branch.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeRepo } from '../../test/fixture.ts';
import { main } from '../../bin/omni.ts';
import type { Tokens } from '../ask/schema.ts';
import { parseProductPrdId, parseSliceId } from '../ids.ts';
import { firstMessage } from './opener.ts';
import type { Opener, OpenerKind, SubSessionStart } from './opener.ts';
import { answerPath, briefPath, readExchange, writeExchange } from './plan-lead.ts';
import { NO_RULES, partPath, writePart } from './plan-part.ts';

const PRD = 'omni-loop-37';
const HOST = 'omni.test';

function io() {
  const out: string[] = [];
  return { out: () => out.join(''), stdout: { write: (s: string) => out.push(s) }, stderr: { write: () => undefined } };
}

const tokens = () => {
  const entries: Record<string, Tokens> = { [HOST]: { access_token: 'a', refresh_token: 'r' } };
  return { read: (host: string) => entries[host] ?? null, write: (host: string, value: Tokens) => { entries[host] = value; } };
};

/** The Omni page's flag route, answering the workspace's and the product's values. */
const flagRoute = (workspace: 'on' | 'off', product: 'follow' | 'on' | 'off' = 'follow') => () =>
  Promise.resolve(new Response(JSON.stringify({ name: 'Omni', key: 'omni-loop', workspace, product }), { status: 200 }));

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** A plan repository, a clone per target detached at its default branch, and a brief per target. */
function planRepo(targets: string[], { clones = targets.map((repo) => repo.split('/')[1] ?? repo) } = {}) {
  const { root } = makeRepo({
    git: true,
    files: { '.omni-loop/config.yml': `kit: 1\nrepo:\n  slug: acme/plan\nask:\n  url: https://${HOST}\nlimits:\n  parallelSteps: 3\n  claimStaleMinutes: 30\n  attempts: 2\n` },
  });
  for (const name of clones) {
    const clone = join(root, '.claude/worktrees/targets', `${name}@${PRD}`);
    mkdirSync(clone, { recursive: true });
    git(clone, 'init', '-q', '-b', 'main');
    git(clone, '-c', 'user.email=a@b.c', '-c', 'user.name=a', 'commit', '-q', '--allow-empty', '-m', 'one');
    git(clone, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
    git(clone, 'remote', 'add', 'origin', `https://example.invalid/acme/${name}.git`);
    git(clone, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    git(clone, 'switch', '-q', '--detach', 'origin/main');
  }
  const briefs = mkdtempSync(join(tmpdir(), 'omni-briefs-'));
  for (const repo of targets) {
    mkdirSync(join(briefPath(briefs, repo), '..'), { recursive: true });
    writeFileSync(briefPath(briefs, repo), `# ${repo}\n`);
  }
  return { root, briefs };
}

/** An opener that records each start and writes the planner's part at once. */
function partWriter(briefs: string, kind: OpenerKind = 'tmux') {
  const starts: SubSessionStart[] = [];
  const opener: Opener = {
    kind,
    open(start) {
      starts.push(start);
      writePart(partPath(briefs, start.repo), {
        prd: parseProductPrdId(PRD),
        repo: start.repo,
        role: 'app',
        readAt: 'b'.repeat(40),
        knowledge: 'own',
        slices: [{ id: parseSliceId('s1'), title: 'one', territory: ['src/a.ts'], tests: [], doneWhen: ['done'], tier: 'build', blockedBy: [], rules: NO_RULES }],
        conventions: [],
        provides: [],
        needs: [],
        questions: [],
      });
      return Promise.resolve({ id: start.repo, opener: kind, folder: start.folder });
    },
    transcript: () => Promise.resolve([]),
    sent: () => Promise.resolve(true),
  };
  return { opener, starts };
}

async function run(args: string[], { root, fetch, openers, env = { TMUX: '/tmp/tmux,1,0' } }: { root: string; fetch: unknown; openers: (kind: OpenerKind) => Opener | null; env?: Record<string, string> }) {
  const s = io();
  const kinds: OpenerKind[] = [];
  const factory = (kind: OpenerKind) => (kinds.push(kind), openers(kind));
  const code = await main(['session', 'plan', PRD, ...args], { cwd: root, ...s, env, tokens: tokens(), fetch, openers: factory, home: mkdtempSync(join(tmpdir(), 'omni-home-')), sleep: () => Promise.resolve(), script: '/lead/omni.mjs' });
  return { code, out: s.out(), kinds };
}

describe('omni session plan', () => {
  it('AC-1: with the flag on and two targets, opens one planner per target in the lead’s clone and ends once both parts are in', async () => {
    const { root, briefs } = planRepo(['acme/api', 'acme/web']);
    const fake = partWriter(briefs);
    const { code, out } = await run(['--briefs', briefs], { root, fetch: flagRoute('on'), openers: () => fake.opener });
    expect(out).toBe(
      [
        'planning · acme/api: planner opened in tmux',
        'planning · acme/web: planner opened in tmux',
        'acme/api: part in',
        'acme/web: part in',
        `parts: ${briefs}`,
        'lead plans: none',
        '',
      ].join('\n'),
    );
    expect(code).toBe(0);
    expect(fake.starts.map(({ repo, cap }) => [repo, cap])).toEqual([['acme/api', 2], ['acme/web', 1]]);
    expect(fake.starts.map((start) => start.folder.endsWith(join('.claude', 'worktrees', 'targets', `${start.repo.split('/')[1] ?? ''}@${PRD}`)))).toEqual([true, true]);
    expect(fake.starts.map((start) => start.kit)).toEqual(['/lead/omni.mjs', '/lead/omni.mjs']);
    expect(firstMessage(fake.starts[0] ?? ({} as SubSessionStart)).split('\n')[1]).toBe(`/omni:plan --only acme/api --brief ${briefPath(briefs, 'acme/api')}`);
  });

  it('AC-2: with the flag off, opens no planner and the lead plans every repository', async () => {
    const { root, briefs } = planRepo(['acme/api', 'acme/web']);
    const fake = partWriter(briefs);
    const { code, out } = await run(['--briefs', briefs], { root, fetch: flagRoute('on', 'off'), openers: () => fake.opener });
    expect(out).toBe('planners: none · sub-sessions off (product) — the lead plans every repository as today\nlead plans: acme/api, acme/web\n');
    expect(code).toBe(0);
    expect(fake.starts).toEqual([]);
  });

  it('AC-2: with one target, opens no planner', async () => {
    const { root, briefs } = planRepo(['acme/api']);
    const fake = partWriter(briefs);
    const { out } = await run(['--briefs', briefs], { root, fetch: flagRoute('on'), openers: () => fake.opener });
    expect(out).toBe('planners: none · 1 target repository: planners open from two — the lead plans every repository as today\nlead plans: acme/api\n');
    expect(fake.starts).toEqual([]);
  });

  it('refuses a clone not detached at its base, the lead planning that one, and opens the other', async () => {
    const { root, briefs } = planRepo(['acme/api', 'acme/web']);
    const api = join(realpathSync(root), '.claude/worktrees/targets', `api@${PRD}`);
    git(api, 'switch', '-q', 'main');
    const fake = partWriter(briefs);
    const { code, out } = await run(['--briefs', briefs], { root, fetch: flagRoute('on'), openers: () => fake.opener });
    expect(code).toBe(0);
    expect(out.split('\n')[0]).toBe(`acme/api: the lead plans it · ${api} is on main, not detached at origin/main: run git -C ${api} switch --detach origin/main`);
    expect(fake.starts.map((start) => [start.repo, start.cap])).toEqual([['acme/web', 3]]);
    expect(out).toContain('lead plans: acme/api\n');
  });

  it('reads the base a --base-of names for a target', async () => {
    const { root, briefs } = planRepo(['acme/api', 'acme/web']);
    const fake = partWriter(briefs);
    const { out } = await run(['--briefs', briefs, '--base-of', 'acme/web=mission/7'], { root, fetch: flagRoute('on'), openers: () => fake.opener });
    const web = join(realpathSync(root), '.claude/worktrees/targets', `web@${PRD}`);
    expect(out).toContain(`acme/web: the lead plans it · origin/mission/7 is not fetched in ${web}: run git -C ${web} fetch origin mission/7`);
    expect(fake.starts.map((start) => start.repo)).toEqual(['acme/api']);
  });

  it('AC-5: --reopen opens only that planner with the lead’s answer, then the lead decides past the attempts limit', async () => {
    const { root, briefs } = planRepo(['acme/api', 'acme/web']);
    writeFileSync(answerPath(briefs, 'acme/web'), 'no pagination\n');
    const fake = partWriter(briefs);
    const first = await run(['--briefs', briefs, '--reopen', 'acme/web'], { root, fetch: flagRoute('on'), openers: () => fake.opener });
    expect(first.code).toBe(0);
    expect(fake.starts.map((start) => [start.repo, start.cap])).toEqual([['acme/web', 3]]);
    expect(firstMessage(fake.starts[0] ?? ({} as SubSessionStart))).toContain(`exchange 1 of 2`);
    expect(first.out).toContain('lead plans: none\n');
    expect(readExchange(briefs, 'acme/web')).toBe(1);

    writeExchange(briefs, 'acme/web', 2);
    const past = await run(['--briefs', briefs, '--reopen', 'acme/web'], { root, fetch: flagRoute('on'), openers: () => fake.opener });
    expect(past.out).toBe('acme/web: no agreement after 2 exchanges · the lead decides and records it as a high outbox item (hardToRevert: true)\nlead decides: acme/web\n');
    expect(fake.starts).toHaveLength(1);
  });

  it('--reopen with no answer written opens nothing and exits 1', async () => {
    const { root, briefs } = planRepo(['acme/api', 'acme/web']);
    const fake = partWriter(briefs);
    const { code, out } = await run(['--briefs', briefs, '--reopen', 'acme/web'], { root, fetch: flagRoute('on'), openers: () => fake.opener });
    expect(code).toBe(1);
    expect(out).toBe(`acme/web: no answer at ${answerPath(briefs, 'acme/web')}: write the lead's answer there first\n`);
    expect(fake.starts).toEqual([]);
  });

  it('a runner lead opens no planner yet', async () => {
    const { root, briefs } = planRepo(['acme/api', 'acme/web']);
    const fake = partWriter(briefs, 'runner');
    const { out, kinds } = await run(['--briefs', briefs], { root, fetch: flagRoute('on'), openers: () => fake.opener, env: { OMNI_JOB: 'job-1' } });
    expect(kinds).toEqual([]);
    expect(out).toBe('planners: none · a runner lead: planners are child jobs once the runner clone folder is fixed (omni-loop-36/s11-01) — the lead plans every repository as today\nlead plans: acme/api, acme/web\n');
    expect(fake.starts).toEqual([]);
  });

  it('with no brief, says so and exits 1', async () => {
    const { root } = planRepo([]);
    const empty = mkdtempSync(join(tmpdir(), 'omni-briefs-'));
    const { code, out } = await run(['--briefs', empty], { root, fetch: flagRoute('on'), openers: () => null });
    expect(code).toBe(1);
    expect(out).toBe(`planning: no brief in ${empty}\n`);
  });
});
