// Bug #3471: a mission at `alone` sends `/omni:pr-care --pr <n> --once` for a red check on its mission pull request (its mission
// branch into the default branch), which belongs to no PRD: `omni care state --pr <n>` reads it with no PRD. Kept apart from
// ./care.test.ts, which proves BR-PRODUCT-72.
import { describe, expect, it } from 'vitest';
import { makeRepo } from '../test/fixture.ts';
import { parseCommentId, parsePr } from '../lib/ids.ts';
import { aChange, fakeLoopReads } from '../lib/loop-reads/fake.ts';
import { dig } from './dig.ts';
import { main } from './omni.ts';

const NOW = new Date().toISOString();

/** The mission pull request #60: one failed check, a conflict with main, a review thread a person wrote. */
const reads = () =>
  fakeLoopReads({
    changes: { 'acme/widgets': [aChange({ number: parsePr(60), head: 'mission/12-faster-quotes', base: 'main', state: 'open', updatedAt: NOW })] },
    details: {
      'acme/widgets#60': {
        review: {
          checks: [{ name: 'budgets', state: 'failure' }],
          mergeable: false,
          threads: [{ id: 'T1', resolved: false, path: 'a/x.mjs', line: 2, comments: [{ author: 'rev', body: 'Why this?', createdAt: NOW }] }],
        },
      },
    },
    comments: { 'acme/widgets#60': [{ id: parseCommentId(5), author: 'bot', body: '<!-- omni-outbox-status -->\n- PR care: watching since 10:00 · last round 10:05', createdAt: NOW, updatedAt: NOW }] },
  });

async function state(argv: readonly string[], loop: ReturnType<typeof reads>) {
  const root = makeRepo({ git: true, files: { '.omni-loop/config.yml': 'kit: 1\nrepo:\n  slug: acme/widgets\n' } }).root;
  const out: string[] = [];
  const exec = (file: string) => {
    if (file === 'git') return `${root}\n`;
    throw new Error(`unexpected ${file}`);
  };
  const code = await main(argv, { cwd: root, exec, reads: loop, stdout: { write: (s: string) => out.push(s) }, stderr: { write: () => undefined } });
  return { code, out: out.join('') };
}

describe('omni care state --pr <n> with no PRD: a mission pull request (bug #3471)', () => {
  it('reads that pull request alone, its round its CI and its status: no merge-base, no thread, no board', async () => {
    const loop = reads();
    const { code, out } = await state(['care', 'state', '--pr', '60'], loop);
    expect(code).toBe(0);
    const read: unknown = JSON.parse(out);
    expect(dig(read, 'prd')).toBeNull();
    expect(dig(read, 'pr')).toMatchObject({ number: 60, head: 'mission/12-faster-quotes' });
    expect(dig(read, 'wave')).toEqual({ holdsClaims: false, claimed: [] });
    expect(dig(read, 'round')).toEqual({ mode: 'act', actions: [{ kind: 'fix-ci', failed: [{ name: 'budgets', url: null }] }, { kind: 'status' }] });
    expect(loop.reads.some((one) => one.read === 'changes')).toBe(false);
  });

  it('still refuses no PRD and no --pr', async () => {
    expect((await state(['care', 'state'], reads())).code).toBe(2);
  });
});
