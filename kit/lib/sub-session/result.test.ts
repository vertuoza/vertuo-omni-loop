import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parseProductPrdId, parseSliceId } from '../ids.ts';
import { failedResult, mergeResults, readResult, RESULT_FILE, resultPath, writeResult } from './result.ts';
import type { SubSessionResult } from './result.ts';

const prd = parseProductPrdId('omni-loop-36');
const s = parseSliceId;

const api: SubSessionResult = {
  prd,
  wave: 2,
  repo: 'acme/api',
  slices: [
    { slice: s('s3'), status: 'merged', reason: null, out: '/tmp/out-s3' },
    { slice: s('s4'), status: 'open', reason: 'gate', out: '/tmp/out-s4' },
    { slice: s('s5'), status: 'failed', reason: 'preflight red', out: null },
  ],
};

const web: SubSessionResult = { prd, wave: 2, repo: 'acme/web', slices: [{ slice: s('s6'), status: 'merged', reason: null, out: '/tmp/out-s6' }] };

const dirs: string[] = [];
const scratch = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sub-session-result-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the result file', () => {
  it('round-trips merged, left open with its reason, and failed slices, each with its out folder', () => {
    const file = join(scratch(), RESULT_FILE);
    writeResult(file, api);
    expect(readResult(file)).toEqual({ result: api });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ repo: 'acme/api', wave: 2 });
  });

  it('reads a missing file as missing, and a broken one as invalid, saying why', () => {
    const dir = scratch();
    expect(readResult(join(dir, 'none.json'))).toEqual({ missing: true });
    writeFileSync(join(dir, 'half.json'), '{"prd": "omni-loop-36", ');
    expect(readResult(join(dir, 'half.json'))).toMatchObject({ invalid: expect.stringMatching(/not JSON/) as unknown });
    writeFileSync(join(dir, 'shape.json'), JSON.stringify({ ...api, repo: 'not a repo' }));
    expect(readResult(join(dir, 'shape.json'))).toMatchObject({ invalid: expect.stringMatching(/repo/) as unknown });
  });

  it('refuses a slice left open or failed with no reason, and a merged one with a reason', () => {
    const dir = scratch();
    const bad = (slice: object): void => {
      writeFileSync(join(dir, 'r.json'), JSON.stringify({ ...web, slices: [slice] }));
      expect(readResult(join(dir, 'r.json'))).toHaveProperty('invalid');
    };
    bad({ slice: 's6', status: 'open', reason: null, out: null });
    bad({ slice: 's6', status: 'failed', reason: '  ', out: null });
    bad({ slice: 's6', status: 'merged', reason: 'why', out: null });
    bad({ slice: 's6', status: 'done', reason: null, out: null });
  });

  it('refuses to write a result that breaks its own schema', () => {
    expect(() => {
      writeResult(join(scratch(), RESULT_FILE), { ...web, wave: 0 });
    }).toThrow();
  });

  it('lives in the scratch folder the lead names, one file per repository', () => {
    expect(resultPath('/tmp/wave-2', 'acme/api')).toBe(join('/tmp/wave-2', 'acme__api', RESULT_FILE));
  });
});

describe('failedResult', () => {
  it('fails every slice of a sub-session that left no result, with the same reason', () => {
    expect(failedResult({ prd, wave: 2, repo: 'acme/web', slices: [s('s6'), s('s7')] }, 'no result file')).toEqual({
      prd,
      wave: 2,
      repo: 'acme/web',
      slices: [
        { slice: 's6', status: 'failed', reason: 'no result file', out: null },
        { slice: 's7', status: 'failed', reason: 'no result file', out: null },
      ],
    });
  });
});

describe('mergeResults', () => {
  it('merges several sub-sessions into one wave result, slices grouped by outcome with their repository', () => {
    expect(mergeResults({ prd, wave: 2 }, [api, web])).toEqual({
      prd,
      wave: 2,
      repos: ['acme/api', 'acme/web'],
      merged: [
        { repo: 'acme/api', slice: 's3', reason: null, out: '/tmp/out-s3' },
        { repo: 'acme/web', slice: 's6', reason: null, out: '/tmp/out-s6' },
      ],
      open: [{ repo: 'acme/api', slice: 's4', reason: 'gate', out: '/tmp/out-s4' }],
      failed: [{ repo: 'acme/api', slice: 's5', reason: 'preflight red', out: null }],
    });
  });

  it('refuses a result of another PRD or wave, and a repository given twice', () => {
    expect(() => mergeResults({ prd, wave: 3 }, [api])).toThrow(/wave 2/);
    expect(() => mergeResults({ prd: parseProductPrdId('omni-loop-7'), wave: 2 }, [api])).toThrow(/omni-loop-36/);
    expect(() => mergeResults({ prd, wave: 2 }, [api, api])).toThrow(/acme\/api.*twice/);
  });

  it('merges no sub-session into an empty wave result', () => {
    expect(mergeResults({ prd, wave: 1 }, [])).toEqual({ prd, wave: 1, repos: [], merged: [], open: [], failed: [] });
  });
});
