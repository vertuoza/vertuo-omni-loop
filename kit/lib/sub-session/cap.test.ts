import { describe, expect, it } from 'vitest';
import { splitCap } from './cap.ts';

const REPOS = ['acme/api', 'acme/web', 'acme/mobile', 'acme/docs'];

describe('splitCap', () => {
  it('never opens more than the cap, gives each opened sub-session at least 1, and keeps the rest waiting', () => {
    for (let count = 1; count <= 4; count += 1) {
      for (let cap = 1; cap <= 4; cap += 1) {
        const repos = REPOS.slice(0, count);
        const split = splitCap(repos, cap);
        const total = split.open.reduce((sum, entry) => sum + entry.cap, 0);
        expect(total).toBeLessThanOrEqual(cap);
        expect(split.open.every((entry) => entry.cap >= 1)).toBe(true);
        expect(split.open).toHaveLength(Math.min(count, cap));
        expect([...split.open.map((entry) => entry.repo), ...split.waiting]).toEqual(repos);
      }
    }
  });

  it('uses the whole cap, the remainder going to the first repositories in order', () => {
    expect(splitCap(['acme/api'], 3)).toEqual({ open: [{ repo: 'acme/api', cap: 3 }], waiting: [] });
    expect(splitCap(['acme/api', 'acme/web'], 3)).toEqual({ open: [{ repo: 'acme/api', cap: 2 }, { repo: 'acme/web', cap: 1 }], waiting: [] });
    expect(splitCap(['acme/api', 'acme/web'], 4).open.map((entry) => entry.cap)).toEqual([2, 2]);
  });

  it('opens as many as the cap allows, one agent each, when there are more repositories than the cap', () => {
    expect(splitCap(REPOS, 2)).toEqual({ open: [{ repo: 'acme/api', cap: 1 }, { repo: 'acme/web', cap: 1 }], waiting: ['acme/mobile', 'acme/docs'] });
  });

  it('opens nothing for no repository', () => {
    expect(splitCap([], 3)).toEqual({ open: [], waiting: [] });
  });

  it('refuses a cap that is not a positive integer', () => {
    for (const cap of [0, -1, 1.5, Number.NaN]) expect(() => splitCap(['acme/api'], cap)).toThrow(/cap must be a positive integer/);
  });
});
