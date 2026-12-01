import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseProductPrdId, parseSliceId } from '../ids.ts';
import { NO_RULES, PLAN_PART_FILE, partPath, readPart, writePart } from './plan-part.ts';
import type { PlanPart } from './plan-part.ts';

const s = parseSliceId;

const API_PART: PlanPart = {
  prd: parseProductPrdId('omni-loop-37'),
  repo: 'acme/api',
  role: 'back-end',
  readAt: 'a'.repeat(40),
  knowledge: 'own',
  slices: [
    {
      id: s('s1'),
      title: 'the gantt endpoint',
      territory: ['src/gantt/', 'test/gantt.test.ts'],
      tests: ['test/gantt.test.ts: returns the bars'],
      doneWhen: ['GET /gantt returns every bar'],
      tier: 'build',
      blockedBy: [],
      rules: 'ADR-0012 tenant data in its schema · BR-GANTT-3 default color names',
    },
    { id: s('s2'), title: 'the colors', territory: ['src/colors.ts'], tests: [], doneWhen: ['colors are named'], tier: null, blockedBy: [s('s1')], rules: NO_RULES },
  ],
  conventions: [{ layer: 'api', name: '`GET /gantt`', source: 'docs/api.md' }],
  provides: [{ contract: 'gantt api', slice: s('s1') }],
  needs: [],
  questions: [{ contract: 'gantt api', question: 'paginate the bars?' }],
};

const dirs: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'plan-part-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the plan part', () => {
  it('round-trips a part: its slices with territory, tests, done-when, tier, blockers and rules, its conventions, contracts and questions', () => {
    const file = partPath(scratch(), 'acme/api');
    expect(file.endsWith(join('acme__api', PLAN_PART_FILE))).toBe(true);
    writePart(file, API_PART);
    expect(readPart(file)).toEqual({ part: API_PART });
  });

  it('reads a missing part as missing', () => {
    expect(readPart(join(scratch(), PLAN_PART_FILE))).toEqual({ missing: true });
  });

  it('reads a part that is not JSON as invalid, with why', () => {
    const file = join(scratch(), PLAN_PART_FILE);
    writeFileSync(file, '{ nope');
    const read = readPart(file);
    expect('invalid' in read && read.invalid.startsWith('not JSON:')).toBe(true);
  });

  it.each([
    ['a slice with no rules line', { ...API_PART, slices: [{ ...API_PART.slices[1], rules: '' }] }, 'slices.0.rules'],
    ['a slice with no territory', { ...API_PART, slices: [{ ...API_PART.slices[0], territory: [] }] }, 'slices.0.territory'],
    ['a blocker naming no slice of the part', { ...API_PART, slices: [{ ...API_PART.slices[1], blockedBy: ['s9'] }] }, 's9 names no slice of this part'],
    ['a slice id used twice', { ...API_PART, slices: [API_PART.slices[0], API_PART.slices[0]] }, 's1 is used by more than one slice'],
    ['a contract provided by no slice of the part', { ...API_PART, provides: [{ contract: 'x', slice: 's7' }] }, 'provides.0.slice'],
    ['a short readAt', { ...API_PART, readAt: 'abc' }, 'readAt'],
    ['an unknown field', { ...API_PART, extra: true }, 'extra'],
  ])('reads %s as invalid, naming the field', (_name, value, expected) => {
    const file = join(scratch(), PLAN_PART_FILE);
    writeFileSync(file, JSON.stringify(value));
    const read = readPart(file);
    expect('invalid' in read ? read.invalid : '').toContain(expected);
  });

  it('refuses to write an invalid part, writing nothing', () => {
    const file = partPath(scratch(), 'acme/api');
    expect(() => {
      writePart(file, { ...API_PART, repo: 'no-slash' });
    }).toThrow(/owner\/name/);
    expect(readPart(file)).toEqual({ missing: true });
  });
});
