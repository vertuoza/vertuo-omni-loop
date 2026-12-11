import { describe, expect, it } from 'vitest';
import { parsePr } from 'omni-loop/kit/lib/ids.ts';
import type { CiRunWait, OutageWait } from 'omni-loop/kit/lib/runner/log.ts';
import { checkLine } from './runners.contract';
import { awaitedCommit, CI_PARK_MS, ciLine, commitToRead, issueOf, parkExpired, shouldContinueCi, type CiChecks, type CiPull, type ParkedJob } from './continue-ci';
import { jobRow, T0 } from './fixtures/store.fake';

// PRD 3480 s3: whether Omni continues a bug fix parked for CI, each condition failing alone, the clock injected.

const REPRODUCTION = '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b';
const FIX = '0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e';
const after = (ms: number) => new Date(T0.getTime() + ms);
const MINUTE = 60_000;

const waiting = (more: Partial<CiRunWait> = {}): CiRunWait => ({
  repo: 'demo-org/app', pr: parsePr(77), wait: 'red', reproduction: REPRODUCTION, fix: null, test: 'planning refuses another tenant', attempt: 1, ...more,
});
/** A bug fix that parked waiting red on pull request 77, ended at T0. */
const parked = (more: Partial<ParkedJob> = {}): ParkedJob =>
  jobRow({ line: '/omni:bug-fix #612', status: 'done', outcome: 'waiting-ci', ci_wait: waiting(), ended_at: T0.toISOString(), ...more });
const OPEN: CiPull = { state: 'open', merged: false, head: 'fix/612-tenant-guard', body: 'Closes #612\n\nThe reproduction, red.' };
const COMPLETED: CiChecks = { total: 3, completed: 3 };

/** What a park that is continued now is decided on: every condition holds, ten minutes after it ended. */
const holding = (more: Partial<Parameters<typeof shouldContinueCi>[0]> = {}) =>
  ({ job: parked(), continuedBy: null, pull: OPEN, checks: COMPLETED, now: after(10 * MINUTE), ...more });

describe('shouldContinueCi', () => {
  it('continues a parked job whose pull request is open once every check run of the awaited commit completed', () => {
    expect(shouldContinueCi(holding())).toEqual({ continue: true, expired: false });
  });

  it('AC-6: answers no once a job continues it, naming that job', () => {
    expect(shouldContinueCi(holding({ continuedBy: 'job-2' }))).toEqual({ continue: false, why: expect.stringContaining('was continued already, by job job-2') as unknown });
  });

  it('AC-6: answers no once its cancel was asked (BR-PRODUCT-134)', () => {
    const job = parked({ cancel_requested: true });
    expect(shouldContinueCi(holding({ job }))).toEqual({ continue: false, why: `job ${job.id} was asked to cancel` });
  });

  it('AC-6: answers no once its pull request is closed, or merged', () => {
    expect(shouldContinueCi(holding({ pull: { ...OPEN, state: 'closed' } }))).toEqual({ continue: false, why: 'pull request demo-org/app#77 is closed' });
    expect(shouldContinueCi(holding({ pull: { ...OPEN, state: 'closed', merged: true } }))).toEqual({ continue: false, why: 'pull request demo-org/app#77 was merged' });
  });

  it('AC-6: answers no while a check run of the awaited commit is still running, before two hours', () => {
    expect(shouldContinueCi(holding({ checks: { total: 3, completed: 2 } }))).toEqual({ continue: false, why: '1 of 3 check runs of 1a2b3c4 are still running' });
    expect(shouldContinueCi(holding({ checks: { total: 3, completed: 2 }, now: after(CI_PARK_MS - 1) }))).toMatchObject({ continue: false });
  });

  it('answers no for a job that is not done, did not park, or holds no ci_wait', () => {
    for (const job of [parked({ status: 'running' }), parked({ outcome: 'blocked' }), parked({ ci_wait: null }), parked({ ci_wait: undefined })]) {
      expect(shouldContinueCi(holding({ job }))).toEqual({ continue: false, why: `job ${job.id} is not parked for CI` });
    }
  });

  it('answers no for a park on another repository than the job\'s own (BR-PRODUCT-63), in any case the same one', () => {
    const elsewhere = parked({ ci_wait: waiting({ repo: 'other-org/app' }) });
    expect(shouldContinueCi(holding({ job: elsewhere }))).toEqual({ continue: false, why: `job ${elsewhere.id} waits on other-org/app, not on its own repository demo-org/app` });
    expect(shouldContinueCi(holding({ job: parked({ ci_wait: waiting({ repo: 'Demo-Org/App' }) }) }))).toEqual({ continue: true, expired: false });
  });

  it('answers no while its pull request or its check runs could not be read, or before the awaited commit has a run', () => {
    expect(shouldContinueCi(holding({ pull: null }))).toEqual({ continue: false, why: 'pull request demo-org/app#77 could not be read' });
    expect(shouldContinueCi(holding({ checks: null }))).toEqual({ continue: false, why: 'the check runs of 1a2b3c4 could not be read' });
    expect(shouldContinueCi(holding({ checks: { total: 0, completed: 0 } }))).toEqual({ continue: false, why: 'no check run of 1a2b3c4 has started' });
  });

  it('answers no for a park waiting green on no fix commit, before two hours', () => {
    const job = parked({ ci_wait: waiting({ wait: 'green', fix: null }) });
    expect(shouldContinueCi(holding({ job }))).toEqual({ continue: false, why: `job ${job.id} waits green on no fix commit` });
  });

  it('continues once two hours have passed since the job ended, its runs still running, unread or none', () => {
    const expired = after(CI_PARK_MS);
    for (const checks of [{ total: 3, completed: 1 }, null, { total: 0, completed: 0 }]) {
      expect(shouldContinueCi(holding({ checks, now: expired }))).toEqual({ continue: true, expired: true });
    }
    // Two hours never open a closed pull request, a cancel, or a continued job.
    expect(shouldContinueCi(holding({ now: expired, pull: { ...OPEN, state: 'closed' } }))).toMatchObject({ continue: false });
    expect(shouldContinueCi(holding({ now: expired, job: parked({ cancel_requested: true }) }))).toMatchObject({ continue: false });
    expect(shouldContinueCi(holding({ now: expired, continuedBy: 'job-2' }))).toMatchObject({ continue: false });
  });
});

describe('the park\'s clock', () => {
  it('expires two hours after the job ended, not a millisecond before', () => {
    expect(parkExpired(parked(), after(CI_PARK_MS - 1))).toBe(false);
    expect(parkExpired(parked(), after(CI_PARK_MS))).toBe(true);
  });

  it('never expires for a job with no end, or one out of shape', () => {
    expect(parkExpired(parked({ ended_at: null }), after(10 * CI_PARK_MS))).toBe(false);
    expect(parkExpired(parked({ ended_at: 'yesterday' }), after(10 * CI_PARK_MS))).toBe(false);
  });
});

describe('the awaited commit', () => {
  it('is the reproduction\'s when the park waits red, the fix\'s when it waits green', () => {
    expect(awaitedCommit(waiting({ wait: 'red', fix: FIX }))).toBe(REPRODUCTION);
    expect(awaitedCommit(waiting({ wait: 'green', fix: FIX }))).toBe(FIX);
    expect(awaitedCommit(waiting({ wait: 'green', fix: null }))).toBeNull();
  });

  it('is read only while its runs can still hold the park back: an open pull request, before two hours', () => {
    const now = after(10 * MINUTE);
    expect(commitToRead(parked(), OPEN, now)).toBe(REPRODUCTION);
    expect(commitToRead(parked(), null, now)).toBeNull();
    expect(commitToRead(parked(), { ...OPEN, state: 'closed' }, now)).toBeNull();
    expect(commitToRead(parked(), { ...OPEN, merged: true }, now)).toBeNull();
    expect(commitToRead(parked(), OPEN, after(CI_PARK_MS))).toBeNull();
    expect(commitToRead(parked({ ci_wait: null }), OPEN, now)).toBeNull();
    expect(commitToRead(parked({ ci_wait: waiting({ wait: 'green', fix: null }) }), OPEN, now)).toBeNull();
  });
});

describe('the continuation\'s line', () => {
  it('names the issue its line names, then the one its pull request closes, then its fix branch\'s', () => {
    const none = { head: 'main', body: '' };
    expect(issueOf('/omni:bug-fix #612', none)).toBe(612);
    expect(issueOf('/omni:bug-fix 612', none)).toBe(612);
    expect(issueOf('/omni:bug-fix #612 --ci 00000000-0000-4000-8000-000000000001', none)).toBe(612);
    expect(issueOf('/omni:bug-fix the planning query fails', { head: 'fix/614-planning', body: 'Closes #613' })).toBe(613);
    expect(issueOf('/omni:bug-fix the planning query fails', { head: 'fix/614-planning', body: 'A body' })).toBe(614);
    expect(issueOf('/omni:bug-fix the planning query fails', none)).toBeNull();
  });

  it('is /omni:bug-fix #<issue> --ci <job>, a line Send accepts', () => {
    const line = ciLine(issueOf('/omni:bug-fix #612', OPEN) ?? 0 as never, '00000000-0000-4000-8000-000000000001');
    expect(line).toBe('/omni:bug-fix #612 --ci 00000000-0000-4000-8000-000000000001');
    expect(checkLine(line).ok).toBe(true);
  });
});

describe('a park on an outage (#3641)', () => {
  const outage = (more: Partial<OutageWait> = {}): OutageWait => ({
    repo: 'demo-org/app', pr: null, wait: 'outage', service: 'github', step: 'open the draft', since: T0.toISOString(), attempt: 1, ...more,
  });
  const onOutage = (wait: OutageWait, more: Partial<ParkedJob> = {}) => parked({ line: '/omni:bug-fix https://github.com/demo-org/app/issues/612', ci_wait: wait, ...more });

  it('continues once its pause has passed, 15 minutes then 30 then every hour, reading no check run', () => {
    expect(shouldContinueCi({ job: onOutage(outage()), continuedBy: null, pull: null, checks: null, now: after(14 * MINUTE) }))
      .toEqual({ continue: false, why: expect.stringContaining('waits on github: continued in 1 min') as unknown });
    expect(shouldContinueCi({ job: onOutage(outage()), continuedBy: null, pull: null, checks: null, now: after(15 * MINUTE) })).toEqual({ continue: true, expired: false });
    expect(shouldContinueCi({ job: onOutage(outage({ attempt: 2 })), continuedBy: null, pull: null, checks: null, now: after(29 * MINUTE) }).continue).toBe(false);
    expect(shouldContinueCi({ job: onOutage(outage({ attempt: 5 })), continuedBy: null, pull: null, checks: null, now: after(60 * MINUTE) }).continue).toBe(true);
  });

  it('answers no once the pull request it holds is closed or merged, and reads none when it holds none', () => {
    const job = onOutage(outage({ pr: parsePr(77), service: 'omni', step: 'push the proof' }));
    const now = after(2 * 60 * MINUTE);
    expect(shouldContinueCi({ job, continuedBy: null, pull: { ...OPEN, merged: true }, checks: null, now }).continue).toBe(false);
    expect(shouldContinueCi({ job, continuedBy: null, pull: { ...OPEN, state: 'closed' }, checks: null, now }).continue).toBe(false);
    expect(shouldContinueCi({ job, continuedBy: null, pull: OPEN, checks: null, now }).continue).toBe(true);
    expect(commitToRead(job, OPEN, now)).toBeNull();
  });

  it('still answers no once continued, or once its cancel was asked', () => {
    const now = after(60 * MINUTE);
    expect(shouldContinueCi({ job: onOutage(outage()), continuedBy: 'job-2', pull: null, checks: null, now }).continue).toBe(false);
    expect(shouldContinueCi({ job: onOutage(outage(), { cancel_requested: true }), continuedBy: null, pull: null, checks: null, now }).continue).toBe(false);
  });

  it('continues the issue its line names by its link, with no pull request to read', () => {
    expect(issueOf('/omni:bug-fix https://github.com/demo-org/app/issues/612', null)).toBe(612);
    expect(issueOf('/omni:bug-fix fix the basket', null)).toBeNull();
  });
});
