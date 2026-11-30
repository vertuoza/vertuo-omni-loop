// `omni plan merge <prd> --parts <dir>` (PRD omni-loop-37 s1), through `main()` on a fixture plan
// repository, with parts written by `writePart` the way planning sub-sessions write them.
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeRepo } from '../../test/fixture.ts';
import { main } from '../../bin/omni.ts';
import { parseProductPrdId, parseSliceId } from '../ids.ts';
import { PLANNED_LINE } from './plan-merge.ts';
import { NO_RULES, partPath, writePart } from './plan-part.ts';
import type { PlanPart } from './plan-part.ts';

const s = parseSliceId;
const prd = parseProductPrdId('omni-loop-37');

function part(repo: string, extra: Partial<PlanPart> = {}): PlanPart {
  return {
    prd,
    repo,
    role: 'app',
    readAt: 'c'.repeat(40),
    knowledge: 'own',
    slices: [{ id: s('s1'), title: `${repo} slice`, territory: ['src/'], tests: [], doneWhen: ['done'], tier: 'build', blockedBy: [], rules: NO_RULES }],
    conventions: [],
    provides: [],
    needs: [],
    questions: [],
    ...extra,
  };
}

function io() {
  const out: string[] = [];
  const err: string[] = [];
  return { out: () => out.join(''), err: () => err.join(''), stdout: { write: (text: string) => out.push(text) }, stderr: { write: (text: string) => err.push(text) } };
}

async function run(args: string[], root: string) {
  const streams = io();
  const code = await main(['plan', 'merge', ...args], { cwd: root, ...streams, env: {}, home: mkdtempSync(join(tmpdir(), 'omni-home-')) });
  return { code, out: streams.out(), err: streams.err() };
}

function fixture() {
  const { root } = makeRepo({ git: true, files: { '.omni-loop/config.yml': 'kit: 1\nrepo:\n  slug: acme/plan\nlimits:\n  parallelSteps: 3\n' } });
  const parts = mkdtempSync(join(tmpdir(), 'omni-parts-'));
  return { root, parts };
}

describe('omni plan merge', () => {
  it('writes one plan from the parts to --out, saying how many slices, parts and waves, and each question', async () => {
    const { root, parts } = fixture();
    writePart(partPath(parts, 'acme/api'), part('acme/api', { provides: [{ contract: 'api', slice: s('s1') }] }));
    writePart(partPath(parts, 'acme/web'), part('acme/web', { needs: [{ contract: 'api', slice: s('s1') }], questions: [{ contract: 'api', question: 'paginate?' }] }));
    const out = join(mkdtempSync(join(tmpdir(), 'omni-out-')), 'plan.md');
    const result = await run(['omni-loop-37', '--parts', parts, '--out', out, '--title', 'gantt'], root);
    expect(result.out).toBe(
      [`omni plan merge — PRD omni-loop-37: 2 slice(s) from 2 part(s) across wave(s) 1, 2 → ${out}.`, '  question acme/web (api): paginate?', ''].join('\n'),
    );
    expect(result.code).toBe(0);
    const plan = readFileSync(out, 'utf8');
    expect(plan.startsWith('# Plan: gantt\n')).toBe(true);
    expect(plan).toContain(`\n${PLANNED_LINE}\n`);
    expect(plan).toContain('| s2 | acme/web | acme/web slice | `src/` | s1 | 2 | build |');
  });

  it('refuses a missing or invalid part, naming its folder, and writes nothing', async () => {
    const { root, parts } = fixture();
    writePart(partPath(parts, 'acme/api'), part('acme/api'));
    mkdirSync(join(parts, 'acme__web'));
    const out = join(mkdtempSync(join(tmpdir(), 'omni-out-')), 'plan.md');
    const result = await run(['omni-loop-37', '--parts', parts, '--out', out], root);
    expect(result.code).toBe(1);
    expect(result.out).toBe('omni plan merge — PRD omni-loop-37: wrote nothing:\n  acme__web: no part.json\n');
    expect(existsSync(out)).toBe(false);
  });

  it('refuses parts that cannot merge, with the reason', async () => {
    const { root, parts } = fixture();
    writePart(partPath(parts, 'acme/web'), part('acme/web', { needs: [{ contract: 'api', slice: s('s1') }] }));
    const out = join(mkdtempSync(join(tmpdir(), 'omni-out-')), 'plan.md');
    const result = await run(['omni-loop-37', '--parts', parts, '--out', out], root);
    expect(result.code).toBe(1);
    expect(result.out).toBe('omni plan merge — PRD omni-loop-37: wrote nothing:\n  acme/web s1 needs contract "api", which no part provides\n');
  });

  it('asks for --out for a product PRD, which has no folder, and for --parts always', async () => {
    const { root, parts } = fixture();
    expect((await run(['omni-loop-37', '--parts', parts], root)).code).toBe(2);
    expect((await run(['omni-loop-37'], root)).code).toBe(2);
  });
});
