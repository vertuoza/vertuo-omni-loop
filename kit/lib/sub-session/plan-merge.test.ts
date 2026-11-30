import { describe, expect, it } from 'vitest';
import { parseConfig } from '../config.ts';
import { parseProductPrdId, parseSliceId } from '../ids.ts';
import { gradePlan } from '../inbox/plan-grade.ts';
import { parsePlanRepositories, parsePlanSlices } from '../inbox/territory.ts';
import { mergeParts, PLANNED_LINE } from './plan-merge.ts';
import type { MergeOptions } from './plan-merge.ts';
import { NO_RULES } from './plan-part.ts';
import type { PartSlice, PlanPart } from './plan-part.ts';

const s = parseSliceId;
const prd = parseProductPrdId('omni-loop-37');

function slice(id: string, territory: string, extra: Partial<PartSlice> = {}): PartSlice {
  return { id: s(id), title: `slice ${id}`, territory: [territory], tests: [], doneWhen: [`${id} done`], tier: 'build', blockedBy: [], rules: NO_RULES, ...extra };
}

function part(repo: string, slices: PartSlice[], extra: Partial<PlanPart> = {}): PlanPart {
  return { prd, repo, role: 'app', readAt: 'b'.repeat(40), knowledge: 'own', slices, conventions: [], provides: [], needs: [], questions: [], ...extra };
}

const API = part('acme/api', [slice('s1', 'src/gantt/', { rules: 'ADR-0012 tenant data in its schema' }), slice('s2', 'src/colors.ts', { blockedBy: [s('s1')] })], {
  role: 'back-end',
  readAt: 'a'.repeat(40),
  provides: [{ contract: 'gantt api', slice: s('s1') }],
  conventions: [{ layer: 'api', name: '`GET /gantt`', source: 'docs/api.md' }],
});
const WEB = part('acme/web', [slice('s1', 'app/gantt/', { tests: ['app/gantt.test.tsx: draws the bars'] })], {
  role: 'front-end',
  needs: [{ contract: 'gantt api', slice: s('s1') }],
  questions: [{ contract: 'gantt api', question: 'paginate the bars?' }],
});

const OPTIONS: MergeOptions = { prd, title: 'gantt across repositories', cap: 3, names: 'short', planSlug: 'acme/plan' };

const PLAN_REPO = parseConfig(
  'kit: 1\nrepo:\n  slug: acme/plan\nplan:\n  targets:\n    - repo: acme/api\n      role: back-end\n      knowledge: own\n    - repo: acme/web\n      role: front-end\n      knowledge: own\n',
);

describe('omni plan merge: the parts merged into one plan', () => {
  it('merges two parts: a consumer waits for its provider in a later wave, the header says planned: sub-sessions, and omni plan check passes it', () => {
    const merged = mergeParts([API, WEB], OPTIONS);
    expect(merged.markdown.split('\n')).toContain(PLANNED_LINE);
    const slices = parsePlanSlices(merged.markdown);
    expect(slices.map(({ id, repo, blockedBy, wave, tier }) => ({ id, repo, blockedBy, wave, tier }))).toEqual([
      { id: 's1', repo: 'api', blockedBy: [], wave: 1, tier: 'build' },
      { id: 's2', repo: 'api', blockedBy: ['s1'], wave: 2, tier: 'build' },
      { id: 's3', repo: 'web', blockedBy: ['s1'], wave: 2, tier: 'build' },
    ]);
    expect(parsePlanRepositories(merged.markdown)).toEqual([
      { repo: 'api', role: 'back-end', readAt: 'a'.repeat(40), knowledge: 'own' },
      { repo: 'web', role: 'front-end', readAt: 'b'.repeat(40), knowledge: 'own' },
    ]);
    expect(merged.slices).toBe(3);
    expect(merged.waves).toEqual([1, 2]);
    expect(merged.questions).toEqual([{ repo: 'acme/web', contract: 'gantt api', question: 'paginate the bars?' }]);
    expect(gradePlan(merged.markdown, { config: PLAN_REPO }).violations).toEqual([]);
  });

  it('writes each slice its rules line, tests and done-when under its plan-wide id, and the conventions with their repository', () => {
    const { markdown } = mergeParts([API, WEB], OPTIONS);
    expect(markdown).toContain('### s1\n\n- rules: ADR-0012 tenant data in its schema\n- s1 done\n');
    expect(markdown).toContain(`### s3\n\n- rules: ${NO_RULES}\n- test: app/gantt.test.tsx: draws the bars\n- s1 done\n`);
    expect(markdown).toContain('| api | api | `GET /gantt` | docs/api.md |');
  });

  it('keeps every wave within the cap', () => {
    const wide = part('acme/api', ['s1', 's2', 's3', 's4', 's5'].map((id) => slice(id, `src/${id}.ts`)));
    const merged = mergeParts([wide], { ...OPTIONS, cap: 2 });
    const waves = parsePlanSlices(merged.markdown).map((one) => one.wave);
    expect(waves).toEqual([1, 1, 2, 2, 3]);
    expect(gradePlan(merged.markdown, { config: parseConfig('kit: 1\nrepo:\n  slug: acme/plan\nplan:\n  targets:\n    - repo: acme/api\n      role: app\n      knowledge: own\n') }).violations).toEqual([]);
  });

  it('never puts two slices of one repository on shared ground in one wave, and lets two repositories share a path', () => {
    const api = part('acme/api', [slice('s1', 'src/'), slice('s2', 'src/a.ts')]);
    const web = part('acme/web', [slice('s1', 'src/')]);
    const waves = parsePlanSlices(mergeParts([api, web], OPTIONS).markdown).map(({ id, wave }) => `${id}:${String(wave)}`);
    expect(waves).toEqual(['s1:1', 's2:2', 's3:1']);
  });

  it('writes owner/name and every read at for a product PRD with no plan repository slice', () => {
    const { markdown } = mergeParts([API], { ...OPTIONS, names: 'slug', planSlug: null });
    expect(parsePlanSlices(markdown)[0]?.repo).toBe('acme/api');
    expect(parsePlanRepositories(markdown)[0]?.readAt).toBe('a'.repeat(40));
  });

  it("writes — as the plan repository's own read at", () => {
    const own = part('acme/plan', [slice('s1', 'kit/')]);
    expect(parsePlanRepositories(mergeParts([own], OPTIONS).markdown)[0]?.readAt).toBe('—');
  });

  it.each([
    ['a part of another PRD', [{ ...API, prd: parseProductPrdId('omni-loop-1') }], 'acme/api: its part is PRD omni-loop-1, not PRD omni-loop-37'],
    ['a repository given twice', [API, API], 'acme/api: its part was given twice'],
    ['a contract provided twice', [API, { ...WEB, provides: [{ contract: 'gantt api', slice: s('s1') }], needs: [] }], 'contract "gantt api" is provided by both acme/api and acme/web'],
    ['a contract needed and provided by none', [WEB], 'acme/web s1 needs contract "gantt api", which no part provides'],
    ['no part', [], 'there is no part to merge'],
  ])('refuses %s', (_name, parts, message) => {
    expect(() => mergeParts(parts, OPTIONS)).toThrow(message);
  });

  it('refuses blockers that form a cycle across repositories', () => {
    const api = { ...API, needs: [{ contract: 'web api', slice: s('s1') }] };
    const web = { ...WEB, provides: [{ contract: 'web api', slice: s('s1') }] };
    expect(() => mergeParts([api, web], OPTIONS)).toThrow(/the blockers form a cycle/);
  });

  it('refuses a cap that is not a positive integer', () => {
    expect(() => mergeParts([API], { ...OPTIONS, cap: 0 })).toThrow(RangeError);
  });
});
