// PRD omni-loop-37, slice s6: `/omni:mega-brainstorm` (and its `--plan-only`) stays the lead and plans
// each target repository in a planning sub-session when sub-sessions are on and the design touches two
// target repositories or more: it writes the briefs, runs `omni session plan`, plans itself the
// repositories the lead keeps, settles the exchange (agreement, else the lead's final word as a high
// item), then `omni plan merge` and `omni plan check`. With the flag off, or one target, the skill reads
// as before (AC-2, the skill half). The help and the guide say the flag now covers planning. The paths
// the prose names are checked against the kit's own `briefPath`, `answerPath` and `partPath`, and the
// lines it reads against the command's usage, so the prose cannot drift from what the lead runs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ENTRIES } from '../lib/help/entries.ts';
import { answerPath, briefPath } from '../lib/sub-session/plan-lead.ts';
import { PLAN_PART_FILE, partPath } from '../lib/sub-session/plan-part.ts';
import { PLANNED_LINE } from '../lib/sub-session/plan-merge.ts';
import { assertDefined } from './assert.ts';

const TEXT = readFileSync(new URL('../plugin/skills/mega-brainstorm/SKILL.md', import.meta.url), 'utf8');
const GUIDE = readFileSync(new URL('../../docs/guide/several-repositories.md', import.meta.url), 'utf8');

/** A text with each run of whitespace made one space: prose wraps its lines anywhere. */
const flat = (text: string) => text.replace(/\s+/g, ' ');

/** The part of `text` from the heading `start` (`## …` or `### …`) up to the next heading of that level or above. */
function section(text: string, start: string) {
  const from = text.indexOf(`\n${start}`);
  if (from < 0) return '';
  const hashes = start.slice(0, start.indexOf(' '));
  const rest = text.slice(from + 1);
  const end = rest.slice(1).search(new RegExp(`\\n#{1,${String(hashes.length)}} `));
  return end < 0 ? rest : rest.slice(0, end + 1);
}

/** Whether `phrases` appear in `text` in that order: the first one missing, or null. */
function inOrder(text: string, phrases: string[]) {
  let at = 0;
  for (const phrase of phrases) {
    const found = text.indexOf(phrase, at);
    if (found < 0) return phrase;
    at = found + phrase.length;
  }
  return null;
}

const named = (name: string) => {
  const found = ENTRIES.find((entry) => entry.name === name);
  assertDefined(found, name);
  return found;
};

const STEP3 = flat(section(TEXT, '## 3. Clones'));
const STEP8 = section(TEXT, '## 8. Plan it');
const SUB = flat(section(TEXT, '### With planning sub-sessions'));
const PLAN_ONLY = flat(section(TEXT, '## Plan only'));

describe('/omni:mega-brainstorm with planning sub-sessions (PRD omni-loop-37 s6)', () => {
  it('reads the flag once, at step 3, for a product with --product, and the opener once', () => {
    expect(STEP3).toContain('`node .omni-loop/bin/omni.mjs session flag`');
    expect(STEP3).toContain('`node .omni-loop/bin/omni.mjs session flag --product <key>`');
    expect(STEP3).toContain('keep what it said for the rest of the run, never reading it again');
    expect(STEP3).toContain('`node .omni-loop/bin/omni.mjs session opener` once');
    expect(STEP3).toContain('two or more target repositories');
  });

  it('AC-2: with the flag off or one target, the run is as written, and every sub-session step sits in its own block', () => {
    expect(STEP3).toContain('with no planning sub-session anywhere: these clones and step 8 plan exactly as today');
    // Off, step 8 follows /omni:plan <n> as before; the sub-session block comes after it, and holds every omni session plan.
    const step8 = flat(STEP8);
    expect(inOrder(step8, ['As `/omni:brainstorm` step 8: follow `/omni:plan <n>`', '### With planning sub-sessions'])).toBeNull();
    const all = flat(TEXT).match(/omni\.mjs session plan/g)?.length ?? 0;
    expect(all).toBeGreaterThan(0);
    expect(SUB.match(/omni\.mjs session plan/g)?.length).toBe(all);
    expect(SUB).toContain('`planners: none · <why>`');
    expect(SUB).toContain('plan every repository as the steps above say, as today');
  });

});

describe('/omni:mega-brainstorm, its planning round (PRD omni-loop-37 s6)', () => {
  it('makes each planner\'s folder the lead\'s clone, detached at its base', () => {
    expect(SUB).toContain('`<worktrees>/targets/<name>@<prd>`');
    expect(SUB).toContain('`git -C <clone> switch --detach origin/<base>`');
    expect(SUB).toContain('`--base-of <owner/repo>=<branch>,…`');
    expect(SUB).toContain('never a person\'s own checkout');
  });

  it('writes one brief per target where omni session plan reads it', () => {
    expect(SUB).toContain('`<briefs>/<owner>__<name>/brief.md`');
    expect(briefPath('<briefs>', '<owner>/<name>')).toBe('<briefs>/<owner>__<name>/brief.md');
    for (const what of ['the approved design', 'contracts it provides and needs', 'the PRD\'s id']) expect(SUB).toContain(what);
  });

  it('AC-1: runs omni session plan, prints each line, and merges only once every part is in', () => {
    expect(
      inOrder(SUB, [
        '`node .omni-loop/bin/omni.mjs session plan <n> --briefs <briefs>`',
        '`parts: <dir>`',
        '`lead plans: <repos | none>`',
        '`node .omni-loop/bin/omni.mjs plan merge <n> --parts <briefs>',
        '`node .omni-loop/bin/omni.mjs plan check <n>`',
      ]),
    ).toBeNull();
    expect(SUB).toContain('only once every repository has its part');
    expect(SUB).toContain(`\`${PLANNED_LINE}\``);
  });

  it('AC-6: plans itself each repository the lead keeps, writing its part in the planner\'s shape', () => {
    expect(SUB).toContain('`<briefs>/<owner>__<name>/part.json`');
    expect(partPath('<briefs>', '<owner>/<name>')).toBe(`<briefs>/<owner>__<name>/${PLAN_PART_FILE}`);
    expect(SUB).toContain('`/omni:plan`\'s **One repository\'s part**');
    expect(SUB).toContain('the rules line');
    expect(SUB).toContain('`<repo>: the lead plans it · <why>`');
    expect(SUB).toContain('no time limit');
  });

});

describe('/omni:mega-brainstorm, the exchange and --plan-only (PRD omni-loop-37 s6)', () => {
  it('AC-5: settles each question in the exchange, reopening only that planner; past the limit, the lead\'s word is a high item', () => {
    expect(SUB).toContain('`<briefs>/<owner>__<name>/answer.md`');
    expect(answerPath('<briefs>', '<owner>/<name>')).toBe('<briefs>/<owner>__<name>/answer.md');
    expect(SUB).toContain('`node .omni-loop/bin/omni.mjs session plan <n> --briefs <briefs> --reopen <owner/repo>`');
    expect(SUB).toContain('`lead decides: <repo>`');
    expect(SUB).toContain('`hardToRevert: true`');
    expect(SUB).toContain('node .omni-loop/bin/omni.mjs item new --prd <n>');
    expect(SUB).toContain('only that repository\'s planner');
  });

  it('sends a part naming an id its repository does not hold back to its planner once', () => {
    expect(SUB).toContain('back to its planner once');
  });

  it('is what --plan-only does too, writing the merged plan into the PRD folder', () => {
    expect(PLAN_ONLY).toContain('**With planning sub-sessions**');
    expect(PLAN_ONLY).toContain('`--out <prd folder>/plan.md`');
    expect(PLAN_ONLY).toContain('`--product <key>`');
  });

  it('says it in its description', () => {
    const description = /^description: (.*)$/m.exec(TEXT)?.[1] ?? '';
    expect(description).toContain('omni session plan');
    expect(description).toContain('omni plan merge');
  });
});

describe('the help and the guide name planning sub-sessions and the rules line (PRD omni-loop-37 s6)', () => {
  it('omni help session names omni session plan, its lines and the exchange', () => {
    const session = named('session');
    expect(session.usage).toEqual(
      expect.arrayContaining([
        'omni session plan <prd> --briefs <dir> [--product <key>]',
        'omni session plan <prd> --briefs <dir> --reopen <owner/repo>',
        'omni session plan <prd> --briefs <dir> --base-of <owner/repo>=<branch>,…',
      ]),
    );
    for (const line of ['planners: none · <why>', 'lead plans: <repos | none>', 'lead decides: <repo>', 'parts: <dir>']) expect(session.detail).toContain(line);
    expect(session.detail).toContain('/omni:plan --only <owner/repo> --brief <file>');
  });

  it('omni help plan names omni plan merge and the rules line', () => {
    const plan = named('plan');
    expect(plan.usage).toContain('omni plan merge <prd> --parts <dir> [--out <file>] [--title <text>]');
    expect(plan.detail).toContain(PLANNED_LINE);
    expect(plan.detail).toContain('rules:');
  });

  it('/omni:mega-brainstorm\'s help names its planning sub-sessions', () => {
    expect(named('mega-brainstorm').detail).toMatch(/planning sub-session/);
  });

  it('the guide says the flag now covers planning, and names the rules line and Rules kept', () => {
    const planning = flat(section(GUIDE, '### Planning sub-sessions'));
    expect(planning).toContain('`omni session plan`');
    expect(planning).toContain('`omni plan merge`');
    expect(planning).toContain('- rules:');
    expect(planning).toContain('**Rules kept**');
    expect(planning).toContain('two or more target repositories');
    expect(flat(section(GUIDE, '### Sub-sessions: one session per repository'))).toContain('plans');
  });
});
