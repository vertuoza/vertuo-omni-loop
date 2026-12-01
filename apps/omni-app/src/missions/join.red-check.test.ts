// Bug #3452: what the mission reads of a target pull request whose check failed, so the fleet takes it before a person: the checks
// that ended `failure` on its head (never a cancelled, neutral or skipped one: BL-GATE-1), and when that head was committed, so the
// fleet goes once per head.
import { describe, expect, it } from 'vitest';
import { parsePr } from 'omni-loop/kit/lib/ids.ts';
import { reviewMarker } from 'omni-loop/kit/lib/review/verdict.ts';
import type { GitHubClient } from '../outbox-check/github-schema.ts';
import { failedChecks, type CheckRun, type PullRead } from './gate.ts';
import { joinProduct, missionJoins, type MissionJoins } from './join.ts';

const HEAD = 'a'.repeat(40);
const BRANCH = 'mission/12-faster-quotes';

const run = (id: number, name: string, conclusion: string | null): CheckRun => ({ id, name, status: conclusion === null ? 'in_progress' : 'completed', conclusion, title: null });

describe('failedChecks: the checks that ended failure on the head', () => {
  it('names each check whose judged run ended failure, and only those', () => {
    expect(failedChecks([run(1, 'test', 'success'), run(2, 'check', 'failure'), run(3, 'lint', 'failure')])).toEqual(['check', 'lint']);
  });

  it('never names a check that ended cancelled, neutral, skipped, timed out or not yet', () => {
    expect(failedChecks([run(1, 'a', 'cancelled'), run(2, 'b', 'neutral'), run(3, 'c', 'skipped'), run(4, 'd', 'timed_out'), run(5, 'e', null)])).toEqual([]);
  });

  it('reads the run its check is judged by: a re-run that passed clears it, a failure after a pass names it', () => {
    expect(failedChecks([run(1, 'check', 'failure'), run(2, 'check', 'success')])).toEqual([]);
    expect(failedChecks([run(1, 'check', 'success'), run(2, 'check', 'failure')])).toEqual(['check']);
    expect(failedChecks([run(1, 'check', 'failure'), run(2, 'check', null)])).toEqual([]);
  });
});

describe('joinProduct: a target pull request whose check failed (bug #3452)', () => {
  const passed = { body: `${reviewMarker(1, 'pass')}\n**Round 1 of 2: pass**`, commit: HEAD };
  const targets = [{ repo: 'acme/api', pr: parsePr(12) }, { repo: 'acme/mobile', pr: parsePr(34) }];

  /** Joins whose pull requests read green and passed, `acme/mobile`'s checks `runs`. */
  function joins(runs: CheckRun[]): MissionJoins {
    return {
      read: (at) =>
        Promise.resolve<PullRead>({
          number: at.pr, url: `https://github.com/${at.repo}/pull/${String(at.pr)}`, title: 'Part of omni-loop-15', state: 'open', draft: false, merged: false,
          base: BRANCH, defaultBranch: 'main', head: HEAD, runs: at.repo === 'acme/mobile' ? runs : [run(1, 'test', 'success')], statuses: [], reviews: [passed], items: { ranks: [] },
        }),
      merge: () => Promise.resolve({ ok: true }),
    };
  }

  it('names the target, its head and its failed checks, and merges nothing', async () => {
    const read = await joinProduct(joins([run(1, 'test', 'success'), run(2, 'check', 'failure')]), { installation: 7, targets, branch: BRANCH, items: { ranks: [] } });
    expect(read).toEqual({ joined: false, pulls: [], lacks: ['acme/mobile #34: check failed'], failed: { target: { repo: 'acme/mobile', pr: 34 }, head: HEAD, checks: ['check'] } });
  });

  it('names none for a check that ended cancelled: it waits as before (BL-GATE-1)', async () => {
    const read = await joinProduct(joins([run(2, 'check', 'cancelled')]), { installation: 7, targets, branch: BRANCH, items: { ranks: [] } });
    expect(read).toEqual({ joined: false, pulls: [], lacks: ['acme/mobile #34: check not judged: cancelled'] });
  });
});

describe('missionJoins.committedAt: when a target pull request\'s head was committed (bug #3452)', () => {
  it("reads the commit's committer time", async () => {
    const calls: [string, unknown][] = [];
    const octokit = {
      request(route: string, params: Record<string, unknown>) {
        calls.push([route, params.ref]);
        if (route === 'GET /repos/{owner}/{repo}/commits/{ref}') return Promise.resolve({ data: { commit: { committer: { date: '2027-01-31T08:10:00Z' } } } });
        return Promise.reject(new Error(`unexpected ${route}`));
      },
    } as unknown as GitHubClient;
    const read = missionJoins({ octokitFor: () => octokit }).committedAt;
    expect(await read?.({ installation: 7, repo: 'acme/widgets', ref: HEAD })).toBe('2027-01-31T08:10:00Z');
    expect(calls).toEqual([['GET /repos/{owner}/{repo}/commits/{ref}', HEAD]]);
  });
});
