// Issue 3558: `/omni:bug-fix`'s stop rule 3 ended on `Outcome: already-fixed` for every reproduction that passed
// before the fix, both when the bug was proven gone and when the reproduction simply did not see it because the
// steps that show it were missing (which element, what triggers it, which browser). A runner job then read Done
// with no pull request, a silent success. With no merged pull request proven to have fixed the bug and the exact
// steps missing, the skill now asks for them, on the issue and, on a runner, through `omni runner ask`, and ends on
// `Outcome: need-human`, never `already-fixed`. The skill's text is held to that here, as plain functions of the
// text, so the broken copies at the end show each check failing.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const TEXT = readFileSync(new URL('../plugin/skills/bug-fix/SKILL.md', import.meta.url), 'utf8');

/** A text with each run of whitespace made one space: prose wraps its lines anywhere. */
const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The body of the `## ` section whose heading starts with `start`, flattened, a fenced block never ending one. */
function section(text: string, start: string): string {
  let fenced = false;
  let inside = false;
  const body: string[] = [];
  for (const line of text.split('\n')) {
    if (line.trim().startsWith('```')) fenced = !fenced;
    if (!fenced && line.startsWith('## ')) inside = line.slice(3).startsWith(start);
    else if (inside) body.push(line);
  }
  return flat(body.join('\n'));
}

/** The text of `body` from `from` up to the next bold paragraph lead (`**…**`), or to its end. */
function paragraph(body: string, from: string): string {
  const start = body.indexOf(from);
  if (start < 0) return '';
  const rest = body.slice(start + from.length);
  const next = rest.search(/ \*\*[A-Z][^*]*\.\*\* /);
  return from + (next < 0 ? rest : rest.slice(0, next));
}

/** Stop rule `n` of the skill, flattened: from `<n>. ` to the next rule or the end of the section. */
function stopRule(text: string, n: number): string {
  const rules = section(text, 'Stop rules');
  const start = rules.indexOf(` ${String(n)}. `);
  if (start < 0) return '';
  const end = rules.indexOf(` ${String(n + 1)}. `, start);
  return rules.slice(start, end < 0 ? undefined : end).trim();
}

/** The row of the outcome table whose word is `word`, flattened. */
const outcomeRow = (text: string, word: string) => /\| `[a-z-]+` \|[^|]*\|/g[Symbol.match](section(text, 'The outcome line'))?.find((row) => row.startsWith(`| \`${word}\``)) ?? '';

/** Whether `text` holds every one of `needles`. */
const has = (text: string, ...needles: string[]) => needles.every((needle) => text.includes(needle));

/** The parts of the skill a passing reproduction with missing steps goes through, each flattened. */
type Parts = { rule3: string; missing: string; asking: string; onRunner: string; resuming: string; afterSteps: string; never: string; text: string };

function partsOf(text: string): Parts {
  const asking = section(text, 'Asking on a runner');
  const resuming = section(text, 'Resuming with answers');
  return {
    rule3: stopRule(text, 3),
    missing: paragraph(section(text, '7. Prove red'), '**Missing steps.**'),
    asking,
    onRunner: paragraph(asking, '**Missing steps on a runner (stop rule 3).**'),
    resuming,
    afterSteps: paragraph(resuming, '**After missing steps.**'),
    never: section(text, 'Never'),
    text,
  };
}

/** Each check the skill's text must pass, by what it says. */
const CHECKS: readonly (readonly [string, (parts: Parts) => boolean])[] = [
  ['stop rule 3 ends on need-human when the steps are missing', (p) => has(p.rule3, '`Outcome: need-human`', '**Missing steps**')],
  ['stop rule 3 keeps already-fixed for the other passes', (p) => has(p.rule3, '`Outcome: already-fixed`')],
  ['the need-human row names stop rule 3 with missing steps', (p) => has(outcomeRow(p.text, 'need-human'), 'stop rule 3 when the steps are missing')],
  ['the already-fixed row asks for a proven pull request or the exact steps', (p) => has(outcomeRow(p.text, 'already-fixed'), 'proven', 'exact steps')],
  ['step 7 has a Missing steps paragraph', (p) => p.missing !== ''],
  ['it applies only with no proven pull request', (p) => has(p.missing, 'no proven candidate')],
  ['it names what missing steps are: where, what triggers it, in what', (p) => has(p.missing, 'where', 'what triggers it', 'browser')],
  ['it reads a level that lacks what the steps need as missing steps', (p) => has(p.missing, 'a component test for a bug the issue shows in a real browser')],
  ['it asks on the issue with its own marker', (p) => has(p.missing, '<!-- omni-bug:steps -->')],
  ['it ends on need-human and never already-fixed', (p) => has(p.missing, '`Outcome: need-human`', 'never `Outcome: already-fixed`')],
  ['on a runner it asks through omni runner ask', (p) => has(p.missing, '`OMNI_UNATTENDED`', '**Missing steps on a runner (stop rule 3)**')],
  ['in a terminal it asks in the chat and carries on from the steps given', (p) => has(p.missing, 'ask in the chat', '**After missing steps**')],
  ['asking on a runner covers stop rule 3', (p) => p.asking.startsWith('At **The stop** of step 4 and at stop rule 3 with missing steps')],
  ['the runner question asks for the steps, with no Design it first', (p) => has(p.onRunner, '`header` `Steps`', '`It no longer happens`', 'no `Design it first`')],
  ['the runner ask ends on need-human, gone through or not', (p) => has(p.onRunner, '`Outcome: need-human`', 'On any other exit')],
  ['a resume after missing steps goes on from step 7 with the steps given', (p) => has(p.resuming, 'stopped at step 4 or at stop rule 3 with missing steps') && has(p.afterSteps, 'go on from step 7')],
  ['a resume never asks for the steps twice', (p) => has(p.afterSteps, 'never asked twice', '`Outcome: already-fixed`')],
  ['the Never list forbids reporting a bug fixed on a pass with missing steps', (p) => has(p.never, 'Never report a bug already fixed on a pass that did not follow its exact steps')],
];

/** What `text`, a copy of the skill, lacks for a passing reproduction whose steps are missing. */
function missingStepsProblems(text: string): string[] {
  const parts = partsOf(text);
  return CHECKS.filter(([, ok]) => !ok(parts)).map(([what]) => what);
}

describe('a passing reproduction with the steps missing asks for them (issue 3558)', () => {
  it('ends on need-human, asking on the issue and on a runner, never on already-fixed', () => {
    expect(missingStepsProblems(TEXT)).toEqual([]);
  });

  it('keeps already-fixed with its Fixed by: line for a proven pull request', () => {
    const rule3 = stopRule(TEXT, 3);
    expect(rule3).toContain('`Fixed by: <PR URL>` for that proven pull request only');
    expect(rule3).toContain('Never close the issue');
  });

  it('fails the copy of the skill that ends every passing reproduction on already-fixed', () => {
    const old = '3. The reproduction passes before the fix (a unit-level pass alone never reaches this rule while the third reading applies): stop, comment on the issue, with `Fixed by #<n>` (or `Fixed by <PR URL>`) only for a pull request proven red at its merge\'s first parent and green at its merge (**Who fixed it**), else `Maybe:` lines. Never close the issue. The hand-off: `Outcome: already-fixed`, then `Fixed by: <PR URL>` for that proven pull request only.';
    const broken = TEXT.replace(/^3\. The reproduction passes before the fix.*$/m, old);
    expect(missingStepsProblems(broken)).toContain('stop rule 3 ends on need-human when the steps are missing');
  });

  it('fails a copy whose runner ask still offers Design it first for the steps', () => {
    const broken = TEXT.replace('no `Design it first`', 'a last option `Design it first`');
    expect(missingStepsProblems(broken)).toEqual(['the runner question asks for the steps, with no Design it first']);
  });

  it('fails a copy that asks for the steps again on a resume', () => {
    const broken = TEXT.replace('never asked twice', 'asked again');
    expect(missingStepsProblems(broken)).toEqual(['a resume never asks for the steps twice']);
  });
});
