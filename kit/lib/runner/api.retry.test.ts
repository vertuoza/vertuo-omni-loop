// Bug #3626: a runner job's commands (`omni runner ci`, `answers`, `ask`) gave up on one failed call to the Omni
// app, and a failed renewal of the kit token was reported as `<host> is unreachable` whatever the app answered.
// `jobQuestionsApi()` given `appRetries()` tries a call that may pass (no reply, a timeout, a 5xx, a 429) again,
// two more times at most for the whole command, and gives up with a line that names what happened.
import { describe, expect, it } from 'vitest';
import { appRetries } from '../ask/retry.ts';
import type { Tokens } from '../ask/schema.ts';
import { parseIssue } from '../ids.ts';
import { jobQuestionsApi, RunnerRefused, RunnerUnreachable, runnerApi } from './api.ts';

/** A kit token, built at runtime so no token-shaped text is committed. */
const KIT_TOKEN = ['omni', 'kit', 'a'.repeat(24)].join('_');

type Answer = (url: string, init: RequestInit) => Response | Promise<Response>;

const json = (code: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status: code });
const timeout = () => Promise.reject(Object.assign(new Error('aborted'), { name: 'TimeoutError' }));
const down = () => Promise.reject(new TypeError('fetch failed'));

/** Answers each call with the next of `answers`, the last one again once they run out. */
function inTurn(...answers: Answer[]): Answer {
  let next = 0;
  return (url, init) => {
    const answer = answers[Math.min(next, answers.length - 1)];
    next += 1;
    if (!answer) throw new Error('no answer');
    return answer(url, init);
  };
}

/**
 * The questions client of a job, as `omni runner` builds it: `app` answers the job's routes and `exchange` the kit
 * token's (`POST /api/ask/token`). `held` is the access token the store holds, none to trade first.
 */
function jobApi({ app, exchange = () => json(200, { access_token: 'access-2' }), held = 'access-1', retried = true }: {
  app: Answer; exchange?: Answer; held?: string | null; retried?: boolean;
}) {
  const calls: string[] = [];
  const pauses: number[] = [];
  const store: Record<string, Tokens> = held === null ? {} : { 'omni.test': { access_token: held } };
  const wiring = {
    askUrl: 'https://omni.test/',
    tokens: { read: (host: string) => store[host] ?? null, write: (host: string, tokens: Tokens) => { store[host] = tokens; }, omniToken: KIT_TOKEN },
    fetch: async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      calls.push(`${init.method ?? 'GET'} ${path}`);
      return path === '/api/ask/token' ? exchange(url, init) : app(url, init);
    },
    ...(retried ? { retries: appRetries((ms) => {
      pauses.push(ms);
      return Promise.resolve();
    }) } : {}),
  };
  return { client: jobQuestionsApi(wiring), runner: runnerApi(wiring), calls, pauses };
}

const PARK = { job: 'job-7', ciWait: { repo: 'acme/widgets', pr: 42, wait: 'red' }, minutes: 14 };
const CI = 'GET /api/runners/jobs/job-7/ci-wait';
const ASKED = { issue: parseIssue(314), lead: 'Why the fix stopped.', questions: [] };

describe('a job command tries a failed call to the app again (bug #3626)', () => {
  it('reads the park once a 503, a timeout and a network error pass, pausing 1 s then 2 s', async () => {
    for (const first of [() => json(503, { error: 'down' }), timeout, down, () => json(429, { error: 'slow down' })]) {
      const { client, calls, pauses } = jobApi({ app: inTurn(first, () => json(200, PARK)) });
      await expect(client.ciWait('job-7')).resolves.toEqual(PARK);
      expect(calls).toEqual([CI, CI]);
      expect(pauses).toEqual([1000]);
    }
  });

  it('gives up after three tries in all, naming the call and what happened', async () => {
    const failed = jobApi({ app: () => json(503, { error: 'down' }) });
    await expect(failed.client.ciWait('job-7')).rejects.toThrow(new RunnerUnreachable(`${CI}: 503`));
    expect(failed.calls).toEqual([CI, CI, CI]);
    expect(failed.pauses).toEqual([1000, 2000]);
    const slow = jobApi({ app: timeout });
    await expect(slow.client.answers('job-7')).rejects.toThrow(new RunnerUnreachable('GET /api/runners/jobs/job-7/questions: timed out'));
    expect(slow.calls).toHaveLength(3);
  });

  it('asks the questions again after a 503', async () => {
    const { client, calls } = jobApi({ app: inTurn(() => json(503), () => json(200, { ok: true })) });
    await expect(client.ask('job-7', ASKED)).resolves.toBeUndefined();
    expect(calls).toEqual(['POST /api/runners/jobs/job-7/questions', 'POST /api/runners/jobs/job-7/questions']);
  });

  it('never tries a refusal again: a 403, a 404 or a 409 is answered at once', async () => {
    for (const [code, words] of [[403, 'This job runs on another runner.'], [404, 'This job did not park for CI.'], [409, 'This job already asked.']] as const) {
      const { client, calls, pauses } = jobApi({ app: () => json(code, { error: words }) });
      await expect(client.ciWait('job-7')).rejects.toThrow(new RunnerRefused(words));
      expect(calls).toEqual([CI]);
      expect(pauses).toEqual([]);
    }
  });

  it('spends two tries again at most for the whole command, the renewal of its sign-in included', async () => {
    const { client, calls, pauses } = jobApi({ held: null, exchange: inTurn(() => json(503), () => json(200, { access_token: 'access-2' })), app: () => json(503) });
    await expect(client.ciWait('job-7')).rejects.toThrow(new RunnerUnreachable(`${CI}: 503`));
    expect(calls).toEqual(['POST /api/ask/token', 'POST /api/ask/token', CI, CI]);
    expect(pauses).toEqual([1000, 2000]);
  });

  it('sends a call of the runner itself once: it has its own backoff', async () => {
    const { runner, calls } = jobApi({ app: () => json(503), retried: false });
    await expect(runner.lines('job-7', 0)).rejects.toThrow(RunnerUnreachable);
    expect(calls).toHaveLength(1);
  });
});

describe('a failed renewal of the kit token names what the app answered (bug #3626)', () => {
  const expired = () => json(401, { error: 'expired' });

  it('trades the kit token again once the exchange passes, and reads the park', async () => {
    const { client, calls } = jobApi({ app: inTurn(expired, () => json(200, PARK)), exchange: inTurn(timeout, () => json(200, { access_token: 'access-2' })) });
    await expect(client.ciWait('job-7')).resolves.toEqual(PARK);
    expect(calls).toEqual([CI, 'POST /api/ask/token', 'POST /api/ask/token', CI]);
  });

  it('names the status and the reason of an exchange that kept failing, never `unreachable`', async () => {
    const { client } = jobApi({ app: expired, exchange: () => json(503, { error: 'database down' }) });
    const failure = client.ciWait('job-7');
    await expect(failure).rejects.toThrow(RunnerUnreachable);
    await expect(failure).rejects.toThrow('OMNI_TOKEN: omni.test answered 503: database down');
  });

  it('names an exchange that timed out as timed out, with the call', async () => {
    const { client } = jobApi({ app: expired, exchange: timeout });
    await expect(client.ciWait('job-7')).rejects.toThrow('OMNI_TOKEN: POST /api/ask/token on omni.test timed out');
  });

  it('names a 4xx with its reason, and a reply with no access token, at once and in their own words', async () => {
    const refused = jobApi({ app: expired, exchange: () => json(400, { error: 'omni_token is malformed' }) });
    await expect(refused.client.ciWait('job-7')).rejects.toThrow('OMNI_TOKEN: omni.test answered 400: omni_token is malformed');
    expect(refused.calls).toEqual([CI, 'POST /api/ask/token']);
    const empty = jobApi({ app: expired, exchange: () => json(200, {}) });
    await expect(empty.client.ciWait('job-7')).rejects.toThrow('OMNI_TOKEN: omni.test answered with no access token');
  });

  it('names the failure in its own words for the runner itself too, which tries nothing again', async () => {
    const { runner } = jobApi({ app: expired, exchange: () => json(502), retried: false });
    await expect(runner.lines('job-7', 0)).rejects.toThrow(new RunnerUnreachable('OMNI_TOKEN: omni.test answered 502'));
  });

  it('still stops on a refused kit token, at once', async () => {
    const { client, calls } = jobApi({ app: expired, exchange: () => json(401, { error: 'revoked', reason: 'revoked' }) });
    await expect(client.ciWait('job-7')).rejects.toThrow(new RunnerRefused('no sign-in (omni setup-token)'));
    expect(calls).toEqual([CI, 'POST /api/ask/token']);
  });
});
