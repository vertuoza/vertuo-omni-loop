// PRD 3480, slice s5: on a runner (`OMNI_UNATTENDED` set) `/omni:bug-fix` parks where it would wait for CI: at step 7,
// on the reproduction's red, and at step 12 level B, on the fix's green. It ends on `Outcome: waiting-ci` and a
// `Waiting for CI:` line the runner reads into `ciWait`, and Omni resumes it with `--ci <job>`. The skill's text is
// held to that here; a person's terminal keeps `--wait 30`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { proofFaults } from '../lib/bug/proof-body.ts';
import { parseIssue, parsePr } from '../lib/ids.ts';
import { bugFixReading } from '../lib/runner/log.ts';

const TEXT = readFileSync(new URL('../plugin/skills/bug-fix/SKILL.md', import.meta.url), 'utf8');

/** A text with each run of whitespace made one space: prose wraps its lines anywhere. */
const flat = (text: string) => text.replace(/\s+/g, ' ').trim();

/** The body of the `## ` section whose heading starts with `start`, a fenced block never ending one. */
function section(text: string, start: string): string {
  const lines = text.split('\n');
  let fenced = false;
  let inside = false;
  const body: string[] = [];
  for (const line of lines) {
    if (line.trim().startsWith('```')) fenced = !fenced;
    if (!fenced && line.startsWith('## ')) inside = line.slice(3).startsWith(start);
    else if (inside) body.push(line);
  }
  return flat(body.join('\n'));
}

describe('the bug fix parks for CI (PRD 3480, s5)', () => {
  const step7 = section(TEXT, '7. Prove red');
  const step12 = section(TEXT, '12. Ship');
  const parking = section(TEXT, 'Parking for CI');
  const resuming = section(TEXT, 'Resuming after a park');

  it('AC-10: parks on the reproduction\'s red at step 7, on a runner, before any fix is written', () => {
    const park = step7.slice(step7.indexOf('**Park `red`, on a runner.**'), step7.indexOf('**The red on the reproduction counts no attempt.**'));
    expect(park).toContain('`OMNI_UNATTENDED` is set');
    expect(park).toContain('omni.mjs bug ci <n> --once --pr <pr> --reproduction <reproduction sha> --fix none');
    expect(park).toContain('Exit 3');
    expect(park).toContain('writes **no fix**');
    expect(park).toContain('`wait red`');
    expect(park).toContain('go on to step 8');
    expect(step7.indexOf('**Park `red`, on a runner.**')).toBeGreaterThan(step7.indexOf('gh pr create --draft'));
  });

  it('parks on the fix\'s green at step 12 level B, on a runner', () => {
    const park = step12.slice(step12.indexOf('**Park `green`, on a runner.**'), step12.indexOf('**Level C, the machine that made the fix.**'));
    expect(park).toContain('`OMNI_UNATTENDED` is set');
    expect(park).toContain('`--once`');
    expect(park).toContain('Exit 3');
    expect(park).toContain('`wait green`');
  });

  it('keeps a person\'s terminal on --wait 30, unchanged', () => {
    expect(step12).toContain('With `OMNI_UNATTENDED` unset, level B waits as written (`--wait`, 30 minutes), unchanged.');
    expect(step7).toContain('With `OMNI_UNATTENDED` unset, nothing here runs');
    expect(parking).toContain('A person in a terminal has it unset and nothing here applies');
    expect(flat(section(TEXT, 'Never'))).toContain('Never park unless `OMNI_UNATTENDED` is set');
  });

  it('never parks on gh failed: it is level B\'s reason and the ladder goes on', () => {
    expect(parking).toContain('**No park** on `gh failed: <its last line>`');
    expect(parking).toContain('the ladder goes on to C and D');
    expect(step12).toContain('`gh failed: <its last line>` is no park');
  });

  it('writes the two hand-off lines once, and the runner reads them back as the park', () => {
    const block = /```text\n(Outcome: waiting-ci\nWaiting for CI: .*)\n```/.exec(TEXT)?.[1];
    expect(block).toBeDefined();
    expect(parking).toContain('once, before the hand-off\'s closing line');
    const filled = (block ?? '')
      .replace('<owner/repo>#<pr>', 'demo-org/example#7')
      .replace('<red|green>', 'red')
      .replace('<sha>', 'abc1234')
      .replace('<sha|none>', 'none')
      .replace('<name>', 'it saves once')
      .replace('<k>', '0');
    const reading = bugFixReading(`${filled}\n`);
    expect(reading.outcome).toBe('waiting-ci');
    expect(reading.ciWait).toEqual({ repo: 'demo-org/example', pr: 7, wait: 'red', reproduction: 'abc1234', fix: null, test: 'it saves once', attempt: 0 });
    expect(parking).toContain('`## Still open` (step 11) says that the job parked and on what');
    expect(flat(section(TEXT, 'The outcome line'))).toContain('| `waiting-ci` |');
  });

  it('AC-11: a red CI cannot see sends step 12 straight to level C, and never parks twice', () => {
    const afterRed = resuming.slice(resuming.indexOf('**After `wait red`.**'), resuming.indexOf('**After `wait green`.**'));
    for (const reason of ['`job <name> skipped`', '`the named test did not run on <commit>`', '`every check passed on <commit>: the logs do not list the tests that passed`', '`the named test failed before its assertion on <commit>: <class>`', '`no known test runner in the failed log of <job>`', '`no failed log names <test>`', '`the runs did not finish within 120 minutes`']) expect(afterRed).toContain(reason);
    expect(afterRed).toContain('`the named test passed on <commit>` is **It passes**');
    expect(afterRed).toContain('go **straight to level C**');
    expect(afterRed).toContain('**Never park a second time on a red CI cannot see**');
    expect(afterRed).toContain('never on a second `waiting-ci`');
    expect(afterRed).toContain('Exit 0, red proven: go on to step 8, as written');
  });

  it('AC-13: in a terminal, a red only CI sees waits for CI before any fix, and reads the new lines as level B reasons or It passes', () => {
    const red = step7.slice(step7.indexOf('**A red only CI sees.**'), step7.indexOf('**The red on the reproduction counts no attempt.**'));
    expect(red).toContain('no fix is written before CI\'s red is read');
    expect(red).toContain('in a terminal, the same command without `--once` (it waits)');
    expect(red).not.toMatch(/bug ci [^`]*--once[^`]*in a terminal/);
    expect(red).toContain('`the named test failed before its assertion on <reproduction sha>: <class>` and `no known test runner in the failed log of <job>` are level B\'s reasons');
    expect(red).toContain('`the named test passed on <reproduction sha>` is **It passes**, never level B\'s reason');
    expect(red).not.toContain('every check passed on <reproduction sha>');
    expect(step12).toContain('a **Path** or **Handed cause** the merge-base does not hold');
    expect(step12).toContain('an **Open pull requests** line that misses an open pull request');
  });

  it('resumes with --ci <job> through omni runner ci, and stops on a park it cannot read', () => {
    expect(flat(section(TEXT, 'Input'))).toContain('`--ci <job>`');
    expect(resuming).toContain('Only with `--ci <job>`');
    expect(resuming).toContain('node .omni-loop/bin/omni.mjs runner ci <job>');
    expect(resuming).toContain('stop with the line it printed and touch nothing (stop rule 6)');
    expect(section(TEXT, 'Stop rules')).toContain('`--ci <job>` whose park `omni runner ci` cannot read');
  });

  it('bounds the attempts after a wait green: a red on a fix commit counts, one on the reproduction never does', () => {
    const afterGreen = resuming.slice(resuming.indexOf('**After `wait green`.**'));
    expect(afterGreen).toContain('one more attempt (stop rule 5)');
    expect(afterGreen).toContain('`attempt` + 1');
    expect(afterGreen).toContain('`limits.attempts`');
    expect(afterGreen).toContain('stop as stop rule 5 says');
    expect(afterGreen).toContain('A red on the reproduction commit is never an attempt');
    expect(afterGreen).toContain('the runs did not finish within 120 minutes');
  });
});

// Bug #3635: a park `green` ended its job before level C, and its continuation, a new job, held neither `red.txt`
// nor `green.txt`: a fix the runner saw red and green could stay a draft with no proof at all. The job now proves at
// level C before it parks, the continuation keeps or upgrades that proof and never degrades it, and a continuation
// without the files makes them again before it concludes `red not proven here`.
describe('a bug fix parked for CI always carries a proof (#3635)', () => {
  const step12 = section(TEXT, '12. Ship');
  const parking = section(TEXT, 'Parking for CI');
  const resuming = section(TEXT, 'Resuming after a park');
  const park = step12.slice(step12.indexOf('**Park `green`, on a runner.**'), step12.indexOf('**Level C, the machine that made the fix.**'));
  const before = park.slice(park.indexOf('**Level C before a park.**'));
  const afterRed = resuming.slice(resuming.indexOf('**After `wait red`.**'), resuming.indexOf('**After `wait green`.**'));
  const afterGreen = resuming.slice(resuming.indexOf('**After `wait green`.**'), resuming.indexOf('**The files again.**'));
  const again = resuming.slice(resuming.indexOf('**The files again.**'));

  it('proves at level C before the park green, and parks only then', () => {
    expect(park).toContain('**Level C before a park.**');
    expect(park).toContain('the job proves at level C first (**Level C before a park**, below), then ends on the hand-off of **Parking for CI** with `wait green`');
    for (const part of [
      'level A produced no proof',
      '`red.txt` and `green.txt`',
      'omni.mjs bug film <n>',
      'omni.mjs dossier push <n> --kind bug',
      'omni.mjs proof push --kind bug <n>',
      '`- proof: A: <its reason>; B: waiting; C: reached`',
      'Only then does the job park',
    ]) {
      expect(before, part).toContain(part);
    }
    expect(before.indexOf('omni.mjs proof push --kind bug <n>')).toBeLessThan(before.indexOf('Only then does the job park'));
    expect(parking).toContain('It proves at level C before it ends (**Level C before a park**, step 12)');
  });

  it('keeps the parked pull request a draft, and pushes nothing to its branch', () => {
    expect(before).toContain('the pull request stays a **draft** while parked: no `gh pr ready`');
    expect(before).toContain('A body edit, the status comment and a proof push are no push to the branch');
    expect(parking).toContain('A body edit, the status comment and a proof push are not pushes');
  });

  it('writes a parked body omni bug accepts: level C\'s proof, and one line saying CI is being read', () => {
    const ci = /`(- \*\*CI \(level B\):\*\* [^`]+)`/.exec(before)?.[1];
    expect(ci).toBeDefined();
    const fix = 'e646294aa0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5';
    const body = [
      'Closes #12',
      '',
      '## Proof',
      '',
      '![Before and after the fix](https://omni.example/api/proofs/9f0c1d2e/preview.gif)',
      '',
      '- **Proved on:** the machine that made the fix · reproduction test only, the screen was not filmed',
      '- **Before the fix** (red): `AssertionError: expected 2 to be 1`',
      `- **After the fix** (green, \`${fix.slice(0, 7)}\`): \`Tests 37 passed (37)\``,
      (ci ?? '').replace('<short fix sha>', fix.slice(0, 7)),
      '',
      '## Bug',
    ].join('\n');
    const head = { kind: 'read' as const, sha: fix, commits: ['066fc85d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b', fix], subject: "#34's head", of: '#34' };
    expect(proofFaults({ kind: 'pull-request', body, pr: parsePr(34), isDraft: true, head }, parseIssue(12))).toEqual([]);
  });

  it('upgrades after wait green: B\'s GIF replaces the level C proof the park left', () => {
    expect(afterGreen).toContain('B\'s GIF replaces the level C proof the park left');
    expect(afterGreen).toContain('one proof per pull request');
  });

  it('never degrades after wait green: a reason of B keeps the level C proof and is written in the status comment', () => {
    expect(afterGreen).toContain('**Keep or upgrade, never degrade.**');
    expect(afterGreen).toContain('the runs did not finish within 120 minutes');
    expect(afterGreen).toContain('it stays as it is');
    expect(afterGreen).toContain('`- proof: A: <its reason>; B: <its reason>; C: reached`');
    expect(afterGreen).toContain('Otherwise the ladder goes on to C, with the files made again (**The files again**)');
  });

  it('makes red.txt and green.txt again in a continuation, as steps 7 and 8 do, before it concludes red not proven here', () => {
    for (const part of [
      'the reproduction\'s test at the reproduction commit',
      'git worktree add --detach <worktrees>/<n>-red <reproduction>',
      '`red.txt`',
      'the same test at the head',
      '`green.txt`',
      '**On the user\'s path**',
      '`red not proven here — <why>`',
    ]) {
      expect(again, part).toContain(part);
    }
    expect(afterRed).toContain('run the reproduction here before any fix (**The files again**)');
    expect(afterRed.indexOf('(**The files again**)')).toBeLessThan(afterRed.indexOf('write the fix (steps 8 to 11)'));
  });

  it('lets level C film the files a continuation made again, and the status comment say C was reached before the park', () => {
    const levelC = step12.slice(step12.indexOf('**Level C, the machine that made the fix.**'), step12.indexOf('**Clips that fail make the GIF of the two outputs.**'));
    expect(levelC).toContain('or a continuation made them again (**The files again**, under **Resuming after a park**)');
    expect(step12).toContain('with `C: reached` when it proved at level C before parking');
  });
});

// #3641: an outage of the Omni app or GitHub parks the job instead of ending it blocked, and the continuation resumes it.
describe('a park on an outage (#3641)', () => {
  const parking = section(TEXT, 'Parking on an outage');

  it('runs every call that depends on a service through the guard, and parks on its exit 75', () => {
    expect(parking).toContain('omni.mjs outage guard --service <omni|github> --step');
    for (const call of ['git push', 'gh pr create', 'omni runner ci', 'omni proof push']) expect(parking).toContain(call);
    expect(parking).toContain('**Exit 75 parks.**');
  });

  it('writes a park line the runner reads into an outage ciWait', () => {
    const line = 'Waiting for outage: demo-org/widgets#42 · service github · step open the draft · since 2026-12-10T17:12:06Z · attempt 1';
    expect(parking).toContain('Waiting for outage: <owner/repo>[#<pr>] · service <omni|github> · step <step> · since');
    expect(bugFixReading(`Outcome: waiting-ci\n${line}\n`).ciWait).toMatchObject({ wait: 'outage', service: 'github', pr: 42 });
  });

  it('gives up after 24 hours on a blocked end that names the outage', () => {
    expect(parking).toContain('Blocked: outage: <service> since <since>, at <step>');
  });

  it('resumes an outage park at the step it names, and never stops on an Omni app out of reach', () => {
    expect(section(TEXT, 'Resuming after a park')).toContain('**After `wait outage`.** Go back to the step the park names');
    expect(section(TEXT, 'Stop rules')).toContain('An Omni app out of reach is no reason of this rule');
  });
});
