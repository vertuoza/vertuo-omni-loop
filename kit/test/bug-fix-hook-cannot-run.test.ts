// Issue 3523: on a runner, a git hook refused the fix's push because the runner could not run its check (a tool
// at the wrong version, a registry that refused it). `/omni:bug-fix` had no stop rule for it: the job ended
// `blocked`, the fix on the runner's disk only, its decision in the log's prose, and no one was asked. The skill's
// text is held here to the rule it lacked: never pass a hook's escape hatch alone, ask the person on the job, and
// resume from their answer on what the remote holds.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const TEXT = readFileSync(new URL('../plugin/skills/bug-fix/SKILL.md', import.meta.url), 'utf8');

/** A text with each run of whitespace made one space: prose wraps its lines anywhere. */
const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The body of the `## ` section whose heading starts with `start`, a fenced block never ending one. */
function section(text: string, start: string): string {
  let fenced = false;
  let inside = false;
  const body: string[] = [];
  for (const line of text.split('\n')) {
    if (line.trim().startsWith('```')) fenced = !fenced;
    if (!fenced && line.startsWith('## ')) inside = line.slice(3).startsWith(start);
    else if (inside) body.push(line);
  }
  return body.join('\n');
}

/** The numbered item `n.` of a list, up to the next numbered item or the first blank line. */
function item(text: string, n: number): string {
  const found = new RegExp(`^${String(n)}\\. [\\s\\S]*?(?=^\\d+\\. |\\n\\s*\\n)`, 'm').exec(text);
  return flat(found?.[0] ?? '');
}

describe('/omni:bug-fix stops and asks when a hook cannot run its check on this machine (issue 3523)', () => {
  const rules = section(TEXT, 'Stop rules');
  const asking = flat(section(TEXT, 'Asking on a runner'));
  const resuming = flat(section(TEXT, 'Resuming with answers'));
  const outcomes = flat(section(TEXT, 'The outcome line'));

  it('has a stop rule for a hook that refuses because this machine cannot run its check', () => {
    const rule8 = item(rules, 8);
    expect(rule8).toContain('this machine cannot run its check');
    expect(rule8).toContain('never pass its escape hatch on your own');
    expect(rule8).toContain('fix the cause');
    expect(rule8).toContain('**Asking on a runner**');
    expect(rule8).toContain('`Outcome: blocked`');
    expect(rule8).toContain('`Outcome: need-human` on a runner whose `omni runner ask` exited 0');
  });

  it('names stop rule 8 in the outcome table, for both of its words', () => {
    expect(outcomes).toContain('| `need-human` | at stop rule 2, at stop rule 3 when the steps are missing (**Missing steps**), or at stop rule 4 or 8 on a runner whose `omni runner ask` exited 0 |');
    expect(outcomes).toContain('| `blocked` | at stop rule 6 or 7, or at stop rule 8 when no one was asked |');
  });

  it('asks on a runner at stop rule 8 too, with its own question and no Design it first', () => {
    expect(asking).toContain('At **The stop** of step 4, at stop rule 3 with missing steps and at stop rule 8, and only there');
    expect(asking).toContain('**A hook this machine cannot run (stop rule 8).**');
    expect(asking).toContain('`Check on the runner`');
    expect(asking).toContain('`Push without this check`');
    expect(asking).toContain('`Runner fixed, run the check`');
    expect(asking).toContain('no `Design it first`');
    expect(asking).toContain('the escape hatch the hook names');
  });

  it('resumes from the step that stopped, on what the remote holds, and passes the escape hatch only when told', () => {
    expect(resuming).toContain('stopped at step 4, at stop rule 3 with missing steps or at stop rule 8');
    expect(resuming).toContain('**After stop rule 8.**');
    expect(resuming).toContain('go on from the step that stopped, on what `<remote>` holds');
    expect(resuming).toContain('stayed on the stopped job\'s runner');
    expect(resuming).toContain('passes the escape hatch the hook names, once');
    expect(resuming).toContain('the pull request body says so');
    expect(resuming).toContain('it is never asked twice');
  });

  it('never passes a hook\'s escape hatch without an answer', () => {
    expect(flat(section(TEXT, 'Never'))).toContain('**Never pass a hook\'s escape hatch on your own**');
  });
});
