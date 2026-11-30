// Bug #3383: missionJoins.targets, what the supervisor asks GitHub for a product PRD's target pull requests into the
// mission branch, on #3303's shape: /omni:ultra-yolo opens each one with the line `Part of <prd> · <page link>`.
import { describe, expect, it } from 'vitest';
import { parseProductPrdId } from 'omni-loop/kit/lib/ids.ts';
import type { GitHubClient } from '../outbox-check/github-schema.ts';
import { missionJoins } from './join.ts';

const BRANCH = 'mission/19-settings';

const BODIES: Record<number, string> = {
  303: 'Part of demo-28 · https://example.test/prd/165379cf-499e-467f-a57f-7a87326bb952\n\n## Summary',
  304: 'Part of demo-2',
  305: 'Part of demo-2 · https://example.test/prd/2',
  306: 'Part of demo-280 · https://example.test/prd/280',
  307: 'Mission #19',
};

/** A GitHub whose pull requests into the mission branch are BODIES. */
function targets(prd: string) {
  const octokit = {
    request(route: string, params: Record<string, unknown>) {
      if (route === 'GET /repos/{owner}/{repo}/pulls' && params.base === BRANCH) {
        const page = Number(params.page);
        return Promise.resolve({ data: page === 1 ? Object.entries(BODIES).map(([number, body]) => ({ number: Number(number), body })) : [] });
      }
      return Promise.reject(new Error(`unexpected ${route}`));
    },
  } as unknown as GitHubClient;
  const read = missionJoins({ octokitFor: () => octokit }).targets;
  if (read === undefined) throw new Error('no targets');
  return read({ installation: 7, repos: ['demo-org/widgets'], prd: parseProductPrdId(prd), branch: BRANCH });
}

describe('missionJoins.targets (bug #3383)', () => {
  it('finds a target pull request whose line carries the PRD page link, as /omni:ultra-yolo writes it', async () => {
    expect(await targets('demo-28')).toEqual([{ repo: 'demo-org/widgets', pr: 303 }]);
  });

  it('finds the line alone or with its link, and never takes a longer id for a shorter one', async () => {
    expect(await targets('demo-2')).toEqual([
      { repo: 'demo-org/widgets', pr: 304 },
      { repo: 'demo-org/widgets', pr: 305 },
    ]);
  });
});
