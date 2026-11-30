// PRD omni-loop-36, slice s11: `/omni:ultra-yolo` reads the sub-sessions flag once and, on, builds each wave through
// `omni session wave`, then relays, adopts and ticks; `/omni:ultra-wave --only <owner/repo> --cap <k>` builds one
// repository's part of a wave and writes its result file, relaying, adopting and ticking nothing. Off, both read as
// before (AC-2). The result file's path and the record lines a runner child prints are checked against the kit's own
// `waveResultDir`, `resultPath` and `resultRecordLines`, so the prose cannot drift from what the lead reads.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ProductPrdIdSchema, SliceIdSchema } from '../lib/ids.ts';
import { waveResultDir } from '../lib/sub-session/lead.ts';
import { firstMessage } from '../lib/sub-session/opener.ts';
import { resultRecordLines } from '../lib/sub-session/openers/runner.ts';
import { resultPath } from '../lib/sub-session/result.ts';
import type { SubSessionResult } from '../lib/sub-session/result.ts';

const read = (name: string) => readFileSync(new URL(`../plugin/skills/${name}/SKILL.md`, import.meta.url), 'utf8');

/** A text with each run of whitespace made one space: prose wraps its lines anywhere. */
const flat = (text: string) => text.replace(/\s+/g, ' ');

const YOLO = read('ultra-yolo');
const WAVE = read('ultra-wave');

/** The part of `text` from `start` up to the next `## ` heading. */
function block(text: string, start: string): string {
  const from = text.indexOf(start);
  if (from < 0) return '';
  const rest = text.slice(from);
  const end = rest.slice(1).search(/\n## /);
  return end < 0 ? rest : rest.slice(0, end + 1);
}

describe('/omni:ultra-yolo with sub-sessions (PRD omni-loop-36 s11)', () => {
  it('AC-2: with the flag off, it runs as written, with no sub-session anywhere', () => {
    expect(flat(YOLO)).toContain('Anything else, `sub-sessions: off (…)` or `sub-sessions: off · <why>` (a page it could not read), and the run is as written, with no sub-session anywhere.');
    // Every sub-session step sits under the flag's own paragraph: off, step 3 runs /omni:ultra-wave <n> as before.
    expect(flat(YOLO)).toContain('As `/omni:yolo` step 3, with `/omni:ultra-wave <n>` in place of `/omni:wave <n>`');
    const steps = block(YOLO, '## 3. Loop the waves');
    expect(steps.indexOf('**With sub-sessions on**')).toBeGreaterThan(steps.indexOf('As `/omni:yolo` step 3'));
    expect(flat(YOLO).match(/omni session wave/g)?.length).toBe(flat(steps).match(/omni session wave/g)?.length);
  });

  it('reads the flag once at start, for a product with --product, and the opener once', () => {
    const start = flat(block(YOLO, '## Step 0'));
    expect(start).toContain('`node .omni-loop/bin/omni.mjs session flag`');
    expect(start).toContain('`node .omni-loop/bin/omni.mjs session flag --product <key>`');
    expect(start).toContain('keep what it said for the whole run, never reading it again');
    expect(start).toContain('`node .omni-loop/bin/omni.mjs session opener` once');
  });

  it('builds each wave through omni session wave, then relays, adopts and ticks as ultra-wave step 4 item 6 onward', () => {
    const steps = flat(block(YOLO, '## 3. Loop the waves'));
    expect(steps).toContain('`node .omni-loop/bin/omni.mjs session wave <n> --wave <w>`, adding `--plan <file>` for a product PRD');
    expect(steps).toContain('It ends on `wave result: <file>`.');
    expect(steps).toContain('once every sub-session of the wave has written its result');
    expect(steps).toContain('As `/omni:ultra-wave` step 4 item 6 onward: relay each merged slice\'s `out` (`omni item relay <out> --prd <n>`), then its step 5');
  });

  it('keeps the take-over rule, the failures and the fallback', () => {
    const steps = flat(block(YOLO, '## 3. Loop the waves'));
    expect(steps).toContain('It then has no time limit, and nothing is merged or relayed for it until it writes its result.');
    expect(steps).toContain('never close a thread, tab or window a sub-session opened');
    expect(steps).toContain('past `limits.claimStaleMinutes`, fails: its slices count as failed slices');
    expect(steps).toContain('is built in this same wave by the lead as written above');
  });

  it('lets a sub-session merge only into its target\'s feature branch (N-PRODUCT-15)', () => {
    expect(flat(YOLO)).toContain('A sub-session merges a sub-PR only into its target\'s feature branch (N-PRODUCT-15).');
    expect(flat(YOLO)).toContain('one whose base is not that feature branch is never ticked, and the run is **stuck** on it');
  });
});

describe('/omni:ultra-wave --only --cap (PRD omni-loop-36 s11)', () => {
  const part = flat(block(WAVE, '## One repository\'s part'));
  let scratch: string | null = null;
  afterEach(() => {
    if (scratch !== null) rmSync(scratch, { recursive: true, force: true });
    scratch = null;
  });

  it('AC-2: without --only, nothing of it applies and every step runs as written', () => {
    expect(flat(WAVE)).toContain('Without `--only`, that section does not apply and every step runs as written.');
  });

  it('is the line the lead\'s first message names', () => {
    const prd = ProductPrdIdSchema.parse('omni-loop-36');
    const message = firstMessage({ prd, wave: 2, repo: 'acme/api', slices: [SliceIdSchema.parse('s3')], cap: 2, folder: '/c', checkout: '/c', kit: '/k' });
    expect(message).toContain('/omni:ultra-wave omni-loop-36 --only acme/api --cap 2');
    expect(flat(WAVE)).toContain('With `--only <owner/repo> --cap <k>`, sent by `/omni:ultra-yolo`\'s lead to a sub-session');
  });

  it('runs inside its own repository, at most k agents at once, and relays, adopts and ticks nothing', () => {
    expect(part).toContain('never the plan repository nor a folder above several repositories');
    expect(part).toContain('`omni` is `node "$OMNI_KIT"` when `OMNI_KIT` is set');
    expect(part).toContain('starts at most `<k>` slice agents at once');
    expect(part).toContain('Item 6, the relay, does not run');
    expect(part).toContain('**Step 5 does not run:**');
    expect(part).toContain('a sub-PR merges only into `<owner/repo>`\'s feature branch');
  });

  it('writes its result where the lead reads it', () => {
    const prd = ProductPrdIdSchema.parse('omni-loop-36');
    const written = '<tmp>/omni-sub-sessions/<prd>/wave-<w>/<owner>__<name>/result.json'.replace('<tmp>', '/t').replace('<prd>', prd).replace('<w>', '2').replace('<owner>', 'acme').replace('<name>', 'api');
    expect(part).toContain('The file is `<tmp>/omni-sub-sessions/<prd>/wave-<w>/<owner>__<name>/result.json`');
    expect(written).toBe(resultPath(waveResultDir(prd, 2, '/t'), 'acme/api'));
    expect(part).toContain('`node -p "require(\'node:os\').tmpdir()"`');
  });

  it('prints, on a runner, exactly the record lines the runner opener reads', () => {
    const command = /```bash\n\s*(node -e .+) <result file>\n/.exec(WAVE)?.[1];
    expect(command).toBeDefined();
    const result: SubSessionResult = {
      prd: ProductPrdIdSchema.parse('omni-loop-36'),
      wave: 2,
      repo: 'acme/api',
      slices: Array.from({ length: 12 }, (_, index) => ({ slice: SliceIdSchema.parse(`s${String(index + 1)}`), status: 'open' as const, reason: `gate: held for a reason long enough ${String(index)}`, out: `/tmp/out-${String(index)}` })),
    };
    scratch = mkdtempSync(join(tmpdir(), 'omni-s11-'));
    const file = join(scratch, 'result.json');
    writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
    const script = (command ?? '').replace(/^node -e '/, '').replace(/'$/, '');
    const printed = execFileSync(process.execPath, ['-e', script, file], { encoding: 'utf8' }).trimEnd().split('\n');
    expect(printed.length).toBeGreaterThan(1);
    expect(printed).toEqual(resultRecordLines(result));
  });
});
