// Read over ten merged or open pull requests `/omni:bug-fix` wrote, its reproductions mostly called code the
// fix itself added or failed on their own setup, so their red proved nothing on the user's path; the fixes
// changed a function without reading its other callers (one broke other views, one added a function nothing
// called); two runs opened a second pull request on a defect an open one already fixed; and a cause the issue
// offered as a guess was taken as the diagnosis. The skill's text is held here to the rules that close each
// gap, one check per rule, as plain functions of the text, so the broken copy at the end shows a check failing.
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

/** Stop rule `n` of the skill, flattened: from `<n>. ` to the next rule or the end of the section. */
function stopRule(text: string, n: number): string {
  const rules = section(text, 'Stop rules');
  const start = rules.indexOf(` ${String(n)}. `);
  if (start < 0) return '';
  const end = rules.indexOf(` ${String(n + 1)}. `, start);
  return rules.slice(start, end < 0 ? undefined : end).trim();
}

/** The phrases of `needles` that `text` lacks. */
const lacks = (text: string, ...needles: string[]) => needles.filter((needle) => !text.includes(needle));

/** The command of **Open fixes** (bug #3627): the search is one `omni` command, never `gh` written in prose. */
const OPEN_FIXES = 'node .omni-loop/bin/omni.mjs bug open-fixes <n>';

/**
 * What `text` lacks of the search before the branch and before the push (bug #3627): step 3 runs
 * `omni bug open-fixes` and no `gh pr list --state open` of its own, step 5 cuts no branch before it, and
 * step 12 runs it again on the fix's files before the push.
 */
function openFixesCommand(text: string): string[] {
  const triage = section(text, '3. Triage');
  const branch = section(text, '5. Branch');
  const ship = section(text, '12. Ship');
  const push = ship.slice(ship.indexOf('**Push**'), ship.indexOf('git push'));
  return [
    ...lacks(triage, `${OPEN_FIXES} <suspect file>`, '`none`, exit 0', 'Exit 1 prints one `#<m> — <title> — <why>` line per hit', '`not judged: <why>`', 'is never `none`', 'Read each hit\'s body and its patch of the suspect files only'),
    ...(triage.includes('gh pr list --state open') ? ['no gh pr list --state open in step 3'] : []),
    ...lacks(branch, '**Open fixes** (step 3) printed `none`'),
    ...lacks(push, `${OPEN_FIXES} <each file the fix changed>`),
  ];
}

/** What `text`, a copy of the skill, lacks of each rule, by the rule's name. */
function problems(text: string): Record<string, string[]> {
  const triage = section(text, '3. Triage');
  const prove = section(text, '7. Prove red');
  const ship = section(text, '12. Ship');
  return {
    'handed cause': lacks(triage, '**Handed cause:** only when the issue offers a cause as a guess', 'It is a lead, never the triage', 'reach your own diagnosis from the code', 'follow the code, not the lead', '- **Handed cause:** <agrees — <file>:<line> | differs'),
    'open fixes': lacks(triage, '**Open fixes.** Before the branch', 'Stop rule 9 is a hit', 'open no branch and no pull request'),
    'open fixes, one command': openFixesCommand(text),
    'stop rule 9': lacks(stopRule(text, 9) + section(text, 'The outcome line'), '**Open fixes**', '`Outcome: blocked`', '| `blocked` | at stop rule 9: another open pull request is already on this defect |'),
    'the open-fix comment': [
      ...lacks(triage, '**The open-fix comment.**', '<!-- omni-bug:open-fix -->', 'Another open pull request already fixes this defect: <full pull request URL>', 'never shortened to `#<m>`'),
      ...lacks(stopRule(text, 9), '**The open-fix comment**', '`Blocked: open pull request <full pull request URL> already fixes this defect`'),
    ],
    "on the user's path": lacks(prove, "**On the user's path.**", 'never calls a function, class, file or parameter the fix will add', 'its commit holds test files only', "is no red, here or in CI's `red.txt`"),
    'stop rules 5 and 7 on the path': lacks(stopRule(text, 5) + stopRule(text, 7), "mends of a reproduction whose red is not yet the issue's", "no test the repository runs reaches the bug's path"),
    'a red only CI sees': lacks(prove, '**A red only CI sees.**', "no fix is written before CI's red is read", 'in a terminal, the same command without `--once` (it waits)', 'is **It passes**, never level B\'s reason'),
    'callers and writers': lacks(section(text, '8. Fix'), '**Who else reads and writes it.**', 'search the other callers and writers', 'A function, method or class the fix adds is called from the diff'),
    'the body lines': lacks(ship, '**Handed cause:**', '**Path:** the reproduction enters at', '**Callers and writers:** one line per search', '**Open pull requests:**'),
    'never': lacks(section(text, 'Never'), '**Never reproduce through code the fix adds**'),
  };
}

describe("/omni:bug-fix proves its red on the user's path, traces callers and looks for an open fix first", () => {
  const found = problems(TEXT);

  it('compares a handed cause with its own diagnosis, never taking it as the triage', () => {
    expect(found['handed cause']).toEqual([]);
  });

  it('looks for an open pull request on the defect before the branch and before the fix is pushed', () => {
    expect(found['open fixes']).toEqual([]);
  });

  it('searches with omni bug open-fixes before the branch and again before the push, never with gh in prose (#3627)', () => {
    expect(found['open fixes, one command']).toEqual([]);
  });

  it('stops at rule 9, blocked, when another open pull request is on this defect', () => {
    expect(found['stop rule 9']).toEqual([]);
  });

  it('names the open fix the same way at every stop, with a marker and its full link, for the app that waits on it', () => {
    expect(found['the open-fix comment']).toEqual([]);
  });

  it("reproduces through code already on the base that the user's request runs, never through the fix's", () => {
    expect(found["on the user's path"]).toEqual([]);
  });

  it('counts the mends at stop rule 5 and stops at rule 7 when no test reaches the path', () => {
    expect(found['stop rules 5 and 7 on the path']).toEqual([]);
  });

  it("writes no fix before CI's red is read when red was not proven here, in a terminal too", () => {
    expect(found['a red only CI sees']).toEqual([]);
  });

  it('searches the other callers and writers of what it changes, and calls what it adds', () => {
    expect(found['callers and writers']).toEqual([]);
  });

  it('shows the handed cause, the path, the callers and the open pull requests in the body', () => {
    expect(found['the body lines']).toEqual([]);
  });

  it('never reproduces through code the fix adds', () => {
    expect(found.never).toEqual([]);
  });

  it('fails the copy of the skill that searches with gh in prose, or makes the branch first', () => {
    const prose = TEXT.replace(`${OPEN_FIXES} <suspect file>`, 'gh pr list --state open --search "<n>"');
    expect(problems(prose)['open fixes, one command']).toEqual([`${OPEN_FIXES} <suspect file>`, 'no gh pr list --state open in step 3']);
    const branchFirst = TEXT.replace('**Open fixes** (step 3) printed `none`', 'the triage is posted');
    expect(problems(branchFirst)['open fixes, one command']).toEqual(['**Open fixes** (step 3) printed `none`']);
  });

  it('fails the copy of the skill with no open-fixes stop', () => {
    const broken = TEXT.replace(/^9\. Another open pull request.*$/m, '');
    expect(problems(broken)['stop rule 9']).toEqual(['**Open fixes**', '`Outcome: blocked`']);
  });

  it('fails the copy of the skill that leaves the open-fix comment unmarked', () => {
    const broken = TEXT.replace('<!-- omni-bug:open-fix -->', '');
    expect(problems(broken)['the open-fix comment']).toEqual(['<!-- omni-bug:open-fix -->']);
  });
});
