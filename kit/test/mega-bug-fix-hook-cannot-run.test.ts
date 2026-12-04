// Issue 3569: `/omni:bug-fix` stops and asks when a git hook refuses because the machine cannot run its check
// (stop rule 8, issue 3523), but `/omni:mega-bug-fix` never took that rule. A runner job whose target's hook needs a
// tool the runner lacks ended `blocked`, its decision in the log's prose, and no one was asked. The skill's text is
// held here to the rule it lacked, per target repository: never pass a hook's escape hatch alone, push nothing to
// any later target, ask the person on the job, and resume that target from their answer on what its remote holds.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const TEXT = readFileSync(new URL('../plugin/skills/mega-bug-fix/SKILL.md', import.meta.url), 'utf8');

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

/** The paragraph of `text` that starts with `start`, flattened, or an empty text. */
function paragraph(text: string, start: string): string {
  return text.split(/\n\s*\n/).map(flat).find((each) => each.startsWith(start)) ?? '';
}

describe('/omni:mega-bug-fix stops and asks when a target\'s hook cannot run its check on this machine (issue 3569)', () => {
  const outcome = paragraph(TEXT, '**The outcome line**');
  const target = flat(section(TEXT, '7. Each target'));
  const asking = flat(section(TEXT, 'Asking on a runner'));
  const resuming = flat(section(TEXT, 'Resuming with answers'));

  it('names stop rule 8 in its outcome line, for both of its words', () => {
    expect(outcome).toContain('or at step 6\'s stop or stop rule 8 on a runner whose `omni runner ask` exited 0');
    expect(outcome).toContain('at stop rule 6 or 7, at stop rule 8 when no one was asked');
  });

  it('holds stop rule 8 in each target: never the escape hatch alone, nothing pushed to a later target', () => {
    expect(target).toContain('**A hook a target\'s machine cannot run (stop rule 8).**');
    expect(target).toContain('this machine cannot run its check');
    expect(target).toContain('never pass its escape hatch on your own');
    expect(target).toContain('fix the cause');
    expect(target).toContain('push nothing to any target after it in the plan');
    expect(target).toContain('the plan repository\'s issue');
    expect(target).toContain('that target\'s draft pull request');
    expect(target).toContain('the record commit in the plan repository');
    expect(target).toContain('`Outcome: blocked`');
    expect(target).toContain('`Outcome: need-human` on a runner whose `omni runner ask` exited 0');
  });

  it('asks on a runner at stop rule 8 too, with bug-fix\'s own question naming the target, and no Design it first', () => {
    expect(asking).toContain('at step 6\'s stop and at stop rule 8');
    expect(asking).toContain('**A hook a target\'s machine cannot run (stop rule 8).**');
    expect(asking).toContain('`Check on the runner`');
    expect(asking).toContain('`Push without this check`');
    expect(asking).toContain('`Runner fixed, run the check`');
    expect(asking).toContain('no `Design it first`');
    expect(asking).toContain('names the target');
    expect(asking).toContain('the escape hatch the hook names');
    expect(asking).toContain('`Outcome: need-human`');
    expect(asking).toContain('`Outcome: blocked`');
  });

  it('resumes the target that stopped on what its remote holds, and passes the escape hatch only there, once', () => {
    expect(resuming).toContain('**After stop rule 8.**');
    expect(resuming).toContain('**Resuming a stopped fix**');
    expect(resuming).toContain('what its remote holds');
    expect(resuming).toContain('passes the escape hatch the hook names, once');
    expect(resuming).toContain('in the target that stopped only');
    expect(resuming).toContain('`Skipped on the runner:');
    expect(resuming).toContain('it is never asked twice');
  });

  it('never passes a hook\'s escape hatch without an answer, in any repository', () => {
    expect(flat(section(TEXT, 'Never'))).toContain('**Never pass a hook\'s escape hatch on your own,** in any repository');
  });
});
