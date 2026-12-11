import { describe, expect, it } from 'vitest';
import { guard, OUTAGE_EXIT, transient, type Tried } from './outage.ts';

describe('transient', () => {
  it('reads the outages of 2026-12-10 as transient', () => {
    expect(transient('GraphQL: Something went wrong while executing your query. (createPullRequest)')).toBe(true);
    expect(transient('unexpected end of JSON input')).toBe(true);
    expect(transient('omni runner: www.omni-loop.xyz is unreachable')).toBe(true);
    expect(transient('POST /api/ask/token: timed out')).toBe(true);
    expect(transient('gh: HTTP 502: Bad Gateway')).toBe(true);
    expect(transient('fatal: unable to access: Could not resolve host: github.com')).toBe(true);
  });

  it('reads a failure of the call itself as not transient', () => {
    expect(transient('pull request create failed: GraphQL: No commits between develop and fix/1 (createPullRequest)')).toBe(false);
    expect(transient('HTTP 404: Not Found')).toBe(false);
    expect(transient('HTTP 422: Validation Failed')).toBe(false);
    expect(transient('! [rejected] fix/1 -> fix/1 (non-fast-forward)')).toBe(false);
    expect(transient('omni runner: job abc did not park')).toBe(false);
  });
});

describe('guard', () => {
  const clock = () => {
    let at = 0;
    return { now: () => at, sleep: (ms: number) => { at += ms; return Promise.resolve(); } };
  };
  const calls = (...tries: Tried[]) => {
    let index = 0;
    return () => tries[Math.min(index++, tries.length - 1)] ?? { exit: 0, output: '' };
  };
  const down: Tried = { exit: 1, output: 'GraphQL: Something went wrong' };

  it('passes on the try that passes, after transient failures', async () => {
    const ended = await guard(calls(down, down, { exit: 0, output: 'https://github.com/o/r/pull/9' }), { minutes: 5, ...clock() });
    expect(ended).toEqual({ exit: 0, output: 'https://github.com/o/r/pull/9', tries: 3, outage: false });
  });

  it('passes a failure of its own through at once, its exit unchanged', async () => {
    const ended = await guard(calls({ exit: 4, output: 'HTTP 422: Validation Failed' }), { minutes: 5, ...clock() });
    expect(ended).toEqual({ exit: 4, output: 'HTTP 422: Validation Failed', tries: 1, outage: false });
  });

  it('ends on the outage exit once the minutes are spent, never waiting past them', async () => {
    const time = clock();
    const ended = await guard(calls(down), { minutes: 5, ...time });
    expect(ended.exit).toBe(OUTAGE_EXIT);
    expect(ended.outage).toBe(true);
    expect(time.now()).toBeLessThanOrEqual(5 * 60_000);
    expect(ended.tries).toBe(5);
  });
});
