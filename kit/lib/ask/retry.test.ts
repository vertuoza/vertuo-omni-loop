// The tries again a command gives its calls to the Omni app (bug #3626): which tries pass, the budget the
// command shares, and that a call that gives no `retries` is sent once. The pauses are recorded, never slept.
import { describe, expect, it } from 'vitest';
import { APP_PAUSES_MS, appRetries, passingStatus, retrying } from './retry.ts';
import type { Tried } from './retry.ts';

/** Retries whose pauses go to `pauses`. */
function recorded(pausesMs?: readonly number[]) {
  const pauses: number[] = [];
  const sleep = (ms: number) => {
    pauses.push(ms);
    return Promise.resolve();
  };
  return { pauses, retries: appRetries(sleep, pausesMs) };
}

/** An attempt that gives each of `outcomes` in turn, an Error being thrown. */
function inTurn<T>(...outcomes: (T | Error)[]) {
  let tries = 0;
  const attempt = () => {
    const outcome = outcomes[Math.min(tries, outcomes.length - 1)];
    tries += 1;
    return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome as T);
  };
  return { attempt, tries: () => tries };
}

const failed = (tried: Tried<number>): boolean => 'error' in tried || tried.value >= 500;

describe('retrying', () => {
  it('passes 429 and every 5xx, and nothing else', () => {
    expect([200, 400, 401, 403, 404, 409, 429, 500, 502, 503, 504].filter(passingStatus)).toEqual([429, 500, 502, 503, 504]);
  });

  it('tries again after 1 s, then 2 s, and gives the try that passed', async () => {
    const { pauses, retries } = recorded();
    const { attempt, tries } = inTurn(new Error('down'), 503, 200);
    await expect(retrying(attempt, failed, retries)).resolves.toBe(200);
    expect({ tries: tries(), pauses }).toEqual({ tries: 3, pauses: [...APP_PAUSES_MS] });
  });

  it('gives the last try as it came once the budget is spent: its reply, or its error', async () => {
    const replied = recorded();
    await expect(retrying(inTurn(503).attempt, failed, replied.retries)).resolves.toBe(503);
    const thrown = recorded();
    await expect(retrying(inTurn<number>(new Error('down')).attempt, failed, thrown.retries)).rejects.toThrow('down');
    expect([replied.pauses, thrown.pauses]).toEqual([[1000, 2000], [1000, 2000]]);
  });

  it('never tries again a try that cannot pass', async () => {
    const { pauses, retries } = recorded();
    const { attempt, tries } = inTurn(404, 200);
    await expect(retrying(attempt, failed, retries)).resolves.toBe(404);
    expect({ tries: tries(), pauses }).toEqual({ tries: 1, pauses: [] });
  });

  it('sends once with no retries', async () => {
    const { attempt, tries } = inTurn(503, 200);
    await expect(retrying(attempt, failed, undefined)).resolves.toBe(503);
    expect(tries()).toBe(1);
  });

  it('shares one budget across every call of the command', async () => {
    const { pauses, retries } = recorded();
    const first = inTurn(503, 200);
    const second = inTurn(503, 503, 200);
    await expect(retrying(first.attempt, failed, retries)).resolves.toBe(200);
    await expect(retrying(second.attempt, failed, retries)).resolves.toBe(503);
    expect({ first: first.tries(), second: second.tries(), pauses }).toEqual({ first: 2, second: 2, pauses: [1000, 2000] });
  });
});
