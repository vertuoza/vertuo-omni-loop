import { describe, expect, it } from 'vitest';
import type { ExecText } from '../context.ts';
import { parseIssue, parsePr } from '../ids.ts';
import { openPullRequest, proofFaults, proofSection } from './proof-body.ts';
import type { Head } from './proof-body.ts';
import type { ProofSource } from './proof-body.ts';

const ISSUE = parseIssue(12);
const PR = parsePr(34);
const IMAGE = '![Before and after the fix](https://omni.example/api/proofs/9f0c1d2e/preview.gif)';
const LINES = ['- **Before the fix** (red): `AssertionError`', '- **After the fix** (green, `a1b2c3d`): `✓ saves once`'];
const PROVED = '- **Proved on:** the machine that made the fix · reproduction test only, the screen was not filmed';
const PUBLISHED = ['', '## 🎥 Evidence', '', '![01 · Before the fix](https://omni.example/evidence/34/01-before.png)'];
const D = 'GIF not produced - A: no bug-fix.proof hook; B: job story skipped; C: red not proven here';
const file = (...lines: string[]): ProofSource => ({ kind: 'file', body: lines.join('\n') });
const faults = (...lines: string[]) => proofFaults(file(...lines), ISSUE);

describe('proofSection', () => {
  it('is the text between the ## Proof heading and the next # or ## heading', () => {
    expect(proofSection('## What\n\nx\n\n## Proof\n\nthe proof\n\n## Bug\n\ny\n')).toBe('\nthe proof\n');
  });

  it('runs to the end of the body, and keeps a ### inside it', () => {
    expect(proofSection('## Proof\n### GIF\nthe proof')).toBe('### GIF\nthe proof');
  });

  it('stops at a # heading too', () => {
    expect(proofSection('## Proof\nthe proof\n# Other\nnot it')).toBe('the proof');
  });

  it('reads CRLF line ends, trailing hashes and blanks after the heading', () => {
    expect(proofSection('## Proof ##  \r\nthe proof\r\n')).toBe('the proof\n');
  });

  it('is the first section when there are two, and undefined when there is none', () => {
    expect(proofSection('## Proof\none\n## Proof\ntwo')).toBe('one');
    expect(proofSection('## Proofs\nx\n### Proof\ny\nProof\n')).toBeUndefined();
    expect(proofSection('')).toBeUndefined();
  });
});

describe('proofFaults', () => {
  it('has none for an https image with its two lines', () => {
    expect(faults('## Proof', IMAGE, ...LINES, PROVED)).toEqual([]);
  });

  describe('Proved on', () => {
    const proof = (...lines: string[]) => faults('## Proof', IMAGE, ...LINES, ...lines);

    it('passes at level A with its Preview line', () => {
      expect(proof('- **Proved on:** a preview environment', '- **Preview:** https://pr-34.example · until the pull request closes')).toEqual([]);
    });

    it('passes at level B and at level C with the not-filmed mention', () => {
      expect(proof('- **Proved on:** CI · reproduction test only, the screen was not filmed')).toEqual([]);
      expect(proof(PROVED)).toEqual([]);
    });

    it('passes at level C for a component filmed in Storybook, beside its Clips line', () => {
      expect(
        proof('- **Proved on:** the machine that made the fix · the component filmed in Storybook', 'Clips: [before](https://omni.example/b.webm) · [after](https://omni.example/a.webm)'),
      ).toEqual([]);
    });

    it('refuses a GIF without a Proved on line', () => {
      expect(proof()).toEqual(['## Proof has no "Proved on" line']);
    });

    it('refuses a B or C line without the not-filmed mention', () => {
      const mention = '## Proof\'s "Proved on" line has no "reproduction test only, the screen was not filmed" mention';
      expect(proof('- **Proved on:** CI')).toEqual([mention]);
      expect(proof('- **Proved on:** the machine that made the fix')).toEqual([mention]);
    });

    it('refuses the Storybook line without a Clips line', () => {
      expect(proof('- **Proved on:** the machine that made the fix · the component filmed in Storybook')).toEqual([
        '## Proof\'s "the component filmed in Storybook" line has no "Clips:" line',
      ]);
    });

    it('refuses level A without its Preview line', () => {
      expect(proof('- **Proved on:** a preview environment')).toEqual(['## Proof\'s "Proved on: a preview environment" has no "Preview" line']);
    });

    it('refuses a Proved on line that names no level', () => {
      expect(proof('- **Proved on:** my laptop')).toEqual([
        '## Proof\'s "Proved on" line names no level: a preview environment, CI or the machine that made the fix',
      ]);
    });

    it('keeps the Before and After rules unchanged', () => {
      expect(faults('## Proof', IMAGE, PROVED)).toEqual(['## Proof\'s image has no "Before the fix" or "After the fix" line']);
    });
  });

  describe('level A skipped while a bug-fix.proof hook applies', () => {
    const HOOKS = ['.omni-loop/flow/bug-evidence-service.md'];
    const hooked = (...lines: string[]) => proofFaults(file('## Proof', IMAGE, ...LINES, ...lines), ISSUE, { proofHooks: HOOKS });
    const skipped =
      '## Proof is level C but bug-fix.proof has a hook for this change (.omni-loop/flow/bug-evidence-service.md): ' +
      'run it for level A, or write "Level A not reached - <why>" under ## Proof';

    it('refuses a level C proof that says nothing of level A', () => {
      expect(hooked(PROVED)).toEqual([skipped]);
    });

    it('refuses a level B proof the same way', () => {
      expect(hooked('- **Proved on:** CI · reproduction test only, the screen was not filmed')).toEqual([skipped.replace('level C', 'level B')]);
    });

    it("passes once level A's reason is written", () => {
      expect(hooked(PROVED, 'Level A not reached - no env: line')).toEqual([]);
    });

    it('refuses an empty reason', () => {
      expect(hooked(PROVED, 'Level A not reached - ')).toEqual([skipped]);
    });

    describe("level A's reason is one the ladder gives (#3648)", () => {
      const unread = (why: string) =>
        `## Proof's level A reason is not one the ladder gives: "${why}". A hook that never ran has not failed: ` +
        'run bug-fix.proof\'s hook (.omni-loop/flow/bug-evidence-service.md), then write "hook failed: <the line omni flow verdict printed>", ' +
        '"no before.* or after.* in out" or "no env: line"';

      it('refuses a hook failure omni flow verdict never printed, such as a stack the hook never tried to start (nimbus-backend-php#8579)', () => {
        const why = 'hook failed: the verify-kernel stack was not brought up on this runner';
        expect(hooked(PROVED, `Level A not reached - ${why}`)).toEqual([unread(why)]);
      });

      it('passes the line omni flow verdict or omni flow show printed, and the two reasons of a hook that passed', () => {
        for (const why of [
          'hook failed: not ok bug-fix.proof evidence not captured: docker is not running',
          'hook failed: not ok bug-fix.proof no verdict',
          'hook failed: omni flow show: bug-fix.proof is not a point of the catalog (plan.slice).',
          'no before.* or after.* in out',
          'no env: line',
        ]) {
          expect(hooked(PROVED, `Level A not reached - ${why}`, ...PUBLISHED), why).toEqual([]);
        }
      });

      it('refuses "no bug-fix.proof hook" while a hook applies, and a verdict line of another point', () => {
        for (const why of ['no bug-fix.proof hook', 'hook failed: not ok bug-fix.review no verdict', 'hook failed: not ok bug-fix.proof ', 'no env: line yet']) {
          expect(hooked(PROVED, `Level A not reached - ${why}`), why).toEqual([unread(why.trim())]);
        }
      });

      it('names every hook that applies, and reads the reason at level B too', () => {
        const two = ['.omni-loop/flow/a.md', '.omni-loop/flow/b.md'];
        const why = 'hook failed: the stack did not start';
        const body = file('## Proof', IMAGE, ...LINES, '- **Proved on:** CI · reproduction test only, the screen was not filmed', `Level A not reached - ${why}`);
        expect(proofFaults(body, ISSUE, { proofHooks: two })).toEqual([
          unread(why).replace("bug-fix.proof's hook (.omni-loop/flow/bug-evidence-service.md)", "bug-fix.proof's hooks (.omni-loop/flow/a.md, .omni-loop/flow/b.md)"),
        ]);
      });

      it('reads no reason at level A, nor with no hook for the change', () => {
        const why = 'Level A not reached - the stack was busy';
        expect(proofFaults(file('## Proof', IMAGE, ...LINES, PROVED, why), ISSUE, { proofHooks: [] })).toEqual([]);
      });
    });

    describe('a proof that was not produced owes level A the same (#3670)', () => {
      const without = (why: string, ...rest: string[]) =>
        proofFaults(file('## Proof', `GIF not produced - A: ${why}; B: job story skipped; C: red not proven here`, ...rest), ISSUE, { proofHooks: HOOKS });

      it('refuses "no hook applies" while a hook applies', () => {
        for (const why of ['no bug-fix.proof hook', 'no `bug-fix.proof` hook applies to this change']) {
          expect(without(why), why).toEqual([expect.stringContaining(`## Proof's level A reason is not one the ladder gives: "${why}"`)]);
        }
      });

      it('refuses a failed hook with no evidence, and takes one whose evidence was published', () => {
        const why = 'hook failed: not ok bug-fix.proof evidence not captured: docker is not running';
        expect(without(why)).toEqual([expect.stringContaining('the pull request holds no evidence')]);
        expect(without(why, ...PUBLISHED)).toEqual([]);
      });

      it('reads the line written as a list item, so its reason is the one refused', () => {
        const line = '- GIF not produced - A: no `bug-fix.proof` hook applies to this change; B: job story skipped; C: red not proven here';
        expect(proofFaults(file('## Proof', line), ISSUE, { proofHooks: HOOKS })).toEqual([expect.stringContaining("run bug-fix.proof's hook (.omni-loop/flow/bug-evidence-service.md)")]);
      });

      it('takes "no bug-fix.proof hook" when none applies', () => {
        expect(proofFaults(file('## Proof', D), ISSUE, { proofHooks: [] })).toEqual([]);
      });
    });

    describe('a hook that failed still owes its evidence', () => {
      const WHY = 'not ok bug-fix.proof evidence unpublished: the screens were not rendered or published';
      const FAILED = `Level A not reached - hook failed: ${WHY}`;
      const owed =
        `the pull request holds no evidence: bug-fix.proof's hook (.omni-loop/flow/bug-evidence-service.md) ended "${WHY}". ` +
        'Run it again, the whole file, what it publishes and writes on the pull request included, until the body has an Evidence section with an https:// link; ' +
        "when it still cannot, end blocked with the hook's reason";

      it('refuses a capture that was never published, though the reason is the line flow verdict printed', () => {
        expect(hooked(PROVED, FAILED)).toEqual([owed]);
      });

      it('refuses any other failure of the hook the same way, at level B too', () => {
        const why = 'not ok bug-fix.proof evidence not captured: the stack runs no mail gateway';
        expect(hooked('- **Proved on:** CI · reproduction test only, the screen was not filmed', `Level A not reached - hook failed: ${why}`)).toEqual([owed.replace(WHY, why)]);
      });

      it('passes once the evidence is on the pull request, whoever published it', () => {
        expect(hooked(PROVED, FAILED, ...PUBLISHED)).toEqual([]);
        expect(hooked(PROVED, FAILED, '', '### Evidence', '[the screens](https://omni.example/evidence/34)')).toEqual([]);
      });

      it('counts no empty Evidence section, no template comment, and no link of another section', () => {
        for (const rest of [
          ['## 🎥 Evidence', '_Not applicable._'],
          ['## 🎥 Evidence', '<!-- Drop screenshots here, as https://omni.example/a.png -->'],
          ['## 🎥 Evidence', '', '## Preview', 'https://pr-34.example'],
          ['## Preview', 'https://pr-34.example'],
        ]) {
          expect(hooked(PROVED, FAILED, '', ...rest), rest.join(' ')).toEqual([owed]);
        }
      });
    });

    it('passes at level A, and with no hook for the change', () => {
      expect(hooked('- **Proved on:** a preview environment', '- **Preview:** https://pr-34.example · until the pull request closes')).toEqual([]);
      expect(proofFaults(file('## Proof', IMAGE, ...LINES, PROVED), ISSUE, { proofHooks: [] })).toEqual([]);
    });
  });

  describe("level A, the repository's own evidence", () => {
    const A = '- **Proved on:** a preview environment';
    const PREVIEW = '- **Preview:** https://pr-34.example · until the pull request closes';
    const EVIDENCE = "- **Evidence:** [the repository's evidence](https://github.com/acme/app/pull/34#evidence)";

    it('passes with no GIF: the Evidence, Proved on, Preview, Before and After lines', () => {
      expect(faults('## Proof', EVIDENCE, A, PREVIEW, ...LINES)).toEqual([]);
    });

    it('counts as a produced proof, so a ready pull request keeps it', () => {
      const body = ['## Proof', EVIDENCE, A, PREVIEW, ...LINES].join('\n');
      expect(proofFaults({ kind: 'pull-request', body, pr: PR, isDraft: false }, ISSUE)).toEqual([]);
    });

    describe('the Evidence line leads to evidence', () => {
      const nowhere =
        '## Proof\'s "Evidence" line leads to no evidence: write the https:// link of what the hook published, ' +
        "or keep the Evidence section it added to the pull request's body";
      const proof = (evidence: string, ...rest: string[]) => faults('## Proof', `- **Evidence:** ${evidence}`, A, PREVIEW, ...LINES, ...rest);

      it('refuses words with no link, when the body holds no evidence', () => {
        expect(proof('the GraphQL answer before and after, from a disposable stack')).toEqual([nowhere]);
        expect(proof("the repository's evidence in this pull request")).toEqual([nowhere]);
        expect(proof('[Evidence](#-evidence)')).toEqual([nowhere]);
      });

      it('passes the same lines once the section they speak of is in the body', () => {
        expect(proof("the repository's evidence in this pull request", ...PUBLISHED)).toEqual([]);
        expect(proof('[Evidence](#-evidence)', ...PUBLISHED)).toEqual([]);
      });

      it('follows an anchor to a heading of any name, and to no other', () => {
        const recorded = ['', '## Before & after, recorded', '[the clips](https://omni.example/evidence/34)'];
        expect(proof('#before--after-recorded', ...recorded)).toEqual([]);
        expect(proof('#recorded', ...recorded)).toEqual([nowhere]);
      });
    });

    it('refuses a GIF beside it: one proof, never two', () => {
      expect(faults('## Proof', IMAGE, EVIDENCE, A, PREVIEW, ...LINES)).toEqual([
        "## Proof carries the repository's evidence and a GIF: one proof only, drop the GIF",
      ]);
    });

    it('refuses an Evidence line at level B or C, or with no Proved on line', () => {
      const alone = '## Proof\'s "Evidence" line is level A\'s alone: its "Proved on" line is "a preview environment"';
      expect(faults('## Proof', EVIDENCE, PROVED, ...LINES)).toEqual([alone]);
      expect(faults('## Proof', EVIDENCE, ...LINES)).toEqual([alone]);
    });

    it('still needs the Preview line and the Before and After lines', () => {
      expect(faults('## Proof', EVIDENCE, A, ...LINES)).toEqual(['## Proof\'s "Proved on: a preview environment" has no "Preview" line']);
      expect(faults('## Proof', EVIDENCE, A, PREVIEW, LINES[0] ?? '')).toEqual([
        '## Proof\'s "Evidence" line has no "Before the fix" or "After the fix" line',
        '## Proof\'s "After the fix" line cites no commit: write (green, <short sha>) of the head',
      ]);
    });

    it('checks the cited commit against the head', () => {
      const head: Head = { kind: 'read', sha: 'ffff000', commits: ['a1b2c3d', 'ffff000'], subject: "#34's head", of: '#34' };
      const body = ['## Proof', EVIDENCE, A, PREVIEW, ...LINES].join('\n');
      expect(proofFaults({ kind: 'file', body, head }, ISSUE)).toEqual([
        "the proof cites green at a1b2c3d, but #34's head is ffff000 (1 commits later): run the reproduction again at the head and add a Re-proved line",
      ]);
    });
  });

  describe('GIF not produced at level D', () => {
    it('refuses a level with no reason, each on its own line', () => {
      expect(faults('## Proof', 'GIF not produced - A: no hook; B: job story skipped')).toEqual(['## Proof\'s "GIF not produced" line has no reason for level C']);
      expect(faults('## Proof', 'GIF not produced - A: ; B: ; C: red not proven here')).toEqual([
        '## Proof\'s "GIF not produced" line has no reason for level A',
        '## Proof\'s "GIF not produced" line has no reason for level B',
      ]);
    });

    it('refuses a bare reason: every level answers', () => {
      expect(faults('## Proof', 'GIF not produced - ffmpeg not found')).toEqual([
        '## Proof\'s "GIF not produced" line has no reason for level A',
        '## Proof\'s "GIF not produced" line has no reason for level B',
        '## Proof\'s "GIF not produced" line has no reason for level C',
      ]);
    });

    it('allows a semicolon inside a reason', () => {
      expect(faults('## Proof', 'GIF not produced - A: none; still none; B: gh failed: x; y; C: red not proven here')).toEqual([]);
    });

    const B_FAULT = (why: string) =>
      `## Proof's "GIF not produced" line gives level B a reason omni bug ci does not print ("${why}"): run omni bug ci on the draft and write its line`;
    const C_FAULT = (why: string) =>
      `## Proof's "GIF not produced" line gives level C a reason it does not have ("${why}"): ` +
      'level C is reached whenever red.txt and green.txt exist, so film them with omni bug film; ' +
      'its reasons are red not proven here, the pinned omni is too old: run omni update, or the line omni bug film or omni proof push exits 1 with';

    it('takes every line omni bug ci exits 1 with as level B\'s reason', () => {
      for (const why of [
        'job e2e skipped',
        'job unit tests did not run on a1b2c3d',
        'job unit did not pass on a1b2c3d',
        'no failed log names saves once',
        'the named test did not run on a1b2c3d',
        'every check passed on a1b2c3d: the logs do not list the tests that passed',
        'the reproduction run was cancelled',
        'the runs did not finish within 30 minutes',
        'gh failed: HTTP 502',
      ]) {
        expect(faults('## Proof', `GIF not produced - A: no bug-fix.proof hook; B: ${why}; C: red not proven here`), why).toEqual([]);
      }
    });

    it('takes a red refused before its assertion, for each class, and a log no runner reads as level B\'s reason (part of AC-13)', () => {
      for (const why of [
        'the named test failed before its assertion on a1b2c3d: suite did not load',
        'the named test failed before its assertion on a1b2c3d: missing symbol',
        'the named test failed before its assertion on a1b2c3d: fatal error',
        'the named test failed before its assertion on a1b2c3d: setup failed',
        'no known test runner in the failed log of unit tests',
      ]) {
        expect(faults('## Proof', `GIF not produced - A: no bug-fix.proof hook; B: ${why}; C: red not proven here`), why).toEqual([]);
      }
    });

    it('refuses a reason near the two, which omni bug ci never prints (part of AC-13)', () => {
      for (const why of [
        'the named test failed before its assertion on a1b2c3d: timeout',
        'the named test failed before its assertion on a1b2c3d',
        'the named test failed before its assertion: missing symbol',
        'the named test failed on a1b2c3d: missing symbol',
        'no known test runner',
        'no known test runner in the failed log of',
        'no test runner in the failed log of unit',
      ]) {
        expect(faults('## Proof', `GIF not produced - A: no bug-fix.proof hook; B: ${why}; C: red not proven here`), why).toEqual([B_FAULT(why)]);
      }
    });

    it('takes red not proven here, an old omni, a film or a proof push line as level C\'s reason', () => {
      for (const why of [
        'red not proven here',
        'Red not proven here — the harness needs a database',
        'the pinned omni is too old: run omni update',
        'could not write /tmp/proof-bug-12/run',
        'proof push: no sign-in (omni signin)',
      ]) {
        expect(faults('## Proof', `GIF not produced - A: no bug-fix.proof hook; B: job e2e skipped; C: ${why}`), why).toEqual([]);
      }
    });

    it('refuses a level C reason that is the wording of its own Proved on line: C is reached whenever red and green exist', () => {
      const why = 'reproduction test only, nothing to film';
      expect(faults('## Proof', `GIF not produced - A: no bug-fix.proof hook; B: job e2e skipped; C: ${why}`)).toEqual([C_FAULT(why)]);
      expect(faults('## Proof', 'GIF not produced - A: no hook; B: job e2e skipped; C: not a component bug')).toEqual([C_FAULT('not a component bug')]);
      expect(faults('## Proof', 'GIF not produced - A: no hook; B: job e2e skipped; C: ffmpeg not found')).toEqual([C_FAULT('ffmpeg not found')]);
    });

    it('refuses a level B reason omni bug ci never prints, such as a reproduction pushed with the fix', () => {
      const why = 'the reproduction was pushed together with the fix, not alone on a draft';
      expect(faults('## Proof', `GIF not produced - A: no bug-fix.proof hook; B: ${why}; C: red not proven here`)).toEqual([B_FAULT(why)]);
      expect(faults('## Proof', `GIF not produced - A: no hook; B: ${why}; C: reproduction test only`)).toEqual([
        B_FAULT(why),
        C_FAULT('reproduction test only'),
      ]);
    });

    it('leaves level A\'s reason to its hook', () => {
      expect(faults('## Proof', 'GIF not produced - A: the hook timed out on a cold start; B: job e2e skipped; C: red not proven here')).toEqual([]);
    });

    it('asks no draft of a pull request whose level D line is refused: the line is mended first', () => {
      const body = { kind: 'pull-request' as const, body: '## Proof\nGIF not produced - A: no hook; B: job e2e skipped; C: nothing to film', pr: PR, isDraft: false };
      expect(proofFaults(body, ISSUE)).toEqual([C_FAULT('nothing to film')]);
    });
  });

  it('has none for a not-produced line with a reason, whatever else the section says', () => {
    expect(faults('## Proof', D)).toEqual([]);
    expect(faults('## Proof', `  ${D}`)).toEqual([]);
    expect(faults('## Proof', IMAGE, ...LINES, PROVED, D)).toEqual([]);
  });

  it('is no section when the heading is missing', () => {
    expect(faults('Closes #12', IMAGE, ...LINES, PROVED)).toEqual(['no ## Proof section']);
  });

  it('is no image and no not-produced line for prose, a bare dash, or an image that is not https', () => {
    const line = '## Proof has no image and no "GIF not produced - <reason>" line';
    expect(faults('## Proof', 'It works.')).toEqual([line]);
    expect(faults('## Proof', 'GIF not produced -')).toEqual([line]);
    expect(faults('## Proof', 'GIF not produced - ')).toEqual([line]);
    expect(faults('## Proof', 'GIF not produced')).toEqual([line]);
    expect(faults('## Proof', '![x](http://omni.example/a.gif)', ...LINES, PROVED)).toEqual([line]);
    expect(faults('## Proof', '[x](https://omni.example/a.gif)', ...LINES, PROVED)).toEqual([line]);
    expect(faults('## Proof', '')).toEqual([line]);
  });

  it('is an image with no Before or After line when either is missing', () => {
    const line = '## Proof\'s image has no "Before the fix" or "After the fix" line';
    expect(faults('## Proof', IMAGE)).toEqual([line]);
    expect(faults('## Proof', IMAGE, LINES[0] ?? '')).toEqual([line]);
    expect(faults('## Proof', IMAGE, LINES[1] ?? '')).toEqual([line]);
    expect(faults('## Proof', IMAGE, '* **Before the fix**', '* **After the fix**')).toEqual([line]);
  });

  it('reads an indented Before and After line', () => {
    expect(faults('## Proof', IMAGE, ...LINES.map((line) => `  ${line}`), PROVED)).toEqual([]);
  });

  it('says how to proceed, with the issue\'s number, when there is no body', () => {
    expect(proofFaults({ kind: 'none' }, ISSUE)).toEqual([
      'no pull request body to check: make the GIF (omni bug film 12 --before <red> --after <green>, then omni proof push --kind bug 12 <folder>), ' +
        'write the body with its ## Proof section to a file, and rerun omni bug 12 --body-file <file>; ' +
        'with no GIF, ## Proof is the line GIF not produced - <reason> and the pull request opens as a draft',
    ]);
  });

  describe('of an open pull request', () => {
    const pull = (isDraft: boolean, ...lines: string[]): ProofSource => ({ kind: 'pull-request', body: lines.join('\n'), pr: PR, isDraft });

    it('asks for a draft when the proof was not produced and the pull request is not one', () => {
      expect(proofFaults(pull(false, '## Proof', D), ISSUE)).toEqual([
        'the proof was not produced but #34 is not a draft: gh pr ready 34 --undo',
      ]);
    });

    it('is content with a draft that says so, and with a filmed proof on either', () => {
      expect(proofFaults(pull(true, '## Proof', D), ISSUE)).toEqual([]);
      expect(proofFaults(pull(false, '## Proof', IMAGE, ...LINES, PROVED), ISSUE)).toEqual([]);
      expect(proofFaults(pull(true, '## Proof', IMAGE, ...LINES, PROVED), ISSUE)).toEqual([]);
    });

    it('does not ask for a draft when the proof has a fault of its own, or when a filmed proof also carries the line', () => {
      expect(proofFaults(pull(false, '## Proof', 'GIF not produced -'), ISSUE)).toEqual([
        '## Proof has no image and no "GIF not produced - <reason>" line',
      ]);
      expect(proofFaults(pull(false, 'Closes #12'), ISSUE)).toEqual(['no ## Proof section']);
      expect(proofFaults(pull(false, '## Proof', IMAGE, ...LINES, PROVED, D), ISSUE)).toEqual([]);
    });

    it('asks nothing of a draft in a body read from a file', () => {
      expect(faults('## Proof', D)).toEqual([]);
    });
  });
});

describe('proofFaults at the head (PRD 2741)', () => {
  const head = (sha: string, commits: string[] = [sha]): Head => ({ kind: 'read', sha, commits, subject: "#7's head", of: '#7' });
  const at = (h: Head | undefined, ...lines: string[]) => proofFaults({ kind: 'file', body: ['## Proof', IMAGE, ...lines, PROVED].join('\n'), head: h }, ISSUE);
  const BEFORE = '- **Before the fix** (red): `boom`';
  const after = (sha: string) => `- **After the fix** (green, \`${sha}\`): \`ok\``;
  const reproved = (sha: string) => `- **Re-proved** (green, \`${sha}\`): \`ok\``;
  const FULL = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  const NO_COMMIT = '## Proof\'s "After the fix" line cites no commit: write (green, <short sha>) of the head';
  const later = (cited: string, n: number) =>
    `the proof cites green at ${cited}, but #7's head is a1b2c3d (${n} commits later): run the reproduction again at the head and add a Re-proved line`;

  it('reads the commit the After line cites, 7 to 40 hex characters', () => {
    expect(at(head(FULL), BEFORE, after('a1b2c3d'))).toEqual([]);
    expect(at(head(FULL), BEFORE, after(FULL))).toEqual([]);
    expect(at(head(FULL), BEFORE, after('A1B2C3D'))).toEqual([]);
  });

  it('is a fault of its own when a produced proof cites no commit, with or without a head', () => {
    expect(at(undefined, BEFORE, '- **After the fix** (green): `ok`')).toEqual([NO_COMMIT]);
    expect(at(head(FULL), BEFORE, '- **After the fix** (green, `a1b2c`): `ok`')).toEqual([NO_COMMIT]);
  });

  it('cites the last Re-proved line and leaves the older lines alone (BL-ASK-1)', () => {
    const commits = ['1111111aa', FULL];
    expect(at(head(FULL, commits), BEFORE, after('1111111'), reproved('a1b2c3d'))).toEqual([]);
    expect(at(head(FULL, commits), BEFORE, after('1111111'), reproved('a1b2c3d'), reproved('1111111'))).toEqual([later('1111111', 1)]);
  });

  it('counts the commits after the cited one, and names a commit that is not the pull request\'s', () => {
    const commits = ['1111111aa', '2222222bb', FULL];
    expect(at(head(FULL, commits), BEFORE, after('1111111'))).toEqual([later('1111111', 2)]);
    expect(at(head(FULL, commits), BEFORE, after('9999999'))).toEqual([
      'the proof cites green at 9999999, but #7\'s head is a1b2c3d (9999999 is not a commit of #7): run the reproduction again at the head and add a Re-proved line',
    ]);
  });

  it('is one fault, never a pass, when the head could not be read', () => {
    expect(at({ kind: 'unread', label: 'demo-org/api#7', why: 'no such pull request' }, BEFORE, after('a1b2c3d'))).toEqual([
      'not judged: could not read the head of demo-org/api#7: no such pull request',
    ]);
  });

  it('adds nothing to a proof that was not produced', () => {
    const body = '## Proof\nGIF not produced - A: no hook; B: job e2e skipped; C: red not proven here';
    expect(proofFaults({ kind: 'file', body, head: head(FULL) }, ISSUE)).toEqual([]);
  });
});

describe('openPullRequest', () => {
  type Call = { file: string; args: readonly string[]; cwd: unknown };

  /** An exec answering `gh` with `answer`, or throwing it, and recording what it was asked. */
  function exec(answer: string | Error) {
    const calls: Call[] = [];
    const run: ExecText = (file, args, options) => {
      calls.push({ file, args, cwd: options.cwd });
      if (answer instanceof Error) throw answer;
      return answer;
    };
    return { run, calls };
  }
  const read = (answer: string | Error) => openPullRequest({ root: '/repo', exec: exec(answer).run });
  const json = (over: Record<string, unknown> = {}) => JSON.stringify({ body: 'the body', isDraft: false, state: 'OPEN', number: 34, ...over });

  it('runs gh pr view for the checked-out branch, in the root, asking for body, isDraft, state, number, headRefOid and commits', () => {
    const fake = exec(json());
    openPullRequest({ root: '/repo', exec: fake.run });
    expect(fake.calls).toEqual([{ file: 'gh', args: ['pr', 'view', '--json', 'body,isDraft,state,number,headRefOid,commits'], cwd: '/repo' }]);
  });

  it('is the pull request an OPEN answer names, with its body, number and draft state', () => {
    expect(read(json())).toMatchObject({ kind: 'pull-request', body: 'the body', pr: PR, isDraft: false });
    expect(read(json({ isDraft: true }))).toMatchObject({ isDraft: true });
    expect(read(json({ body: null }))).toMatchObject({ body: '' });
  });

  it('carries the head and the commits of the pull request, oldest first', () => {
    const answer = json({ headRefOid: 'bbbbbbb1', commits: [{ oid: 'aaaaaaa1' }, { oid: 'bbbbbbb1' }] });
    expect(openPullRequest({ root: '/repo', exec: exec(answer).run, repo: 'demo-org/api' })).toMatchObject({
      head: { kind: 'read', sha: 'bbbbbbb1', commits: ['aaaaaaa1', 'bbbbbbb1'], subject: "#34's head", of: '#34' },
    });
  });

  it('names an unreadable head by repository and number', () => {
    expect(openPullRequest({ root: '/repo', exec: exec(json()).run, repo: 'demo-org/api' })).toMatchObject({
      head: { kind: 'unread', label: 'demo-org/api#34' },
    });
  });

  it.each([
    ['a closed pull request', json({ state: 'CLOSED' })],
    ['a merged pull request', json({ state: 'MERGED' })],
    ['a pull request number of zero', json({ number: 0 })],
    ['a pull request with no draft flag', json({ isDraft: undefined })],
    ['text that is not JSON', 'run gh auth login'],
    ['JSON that is not a pull request', '[]'],
    ['gh failing', new Error('no pull requests found for branch')],
  ])('is none for %s', (_name: string, answer: string | Error) => {
    expect(read(answer)).toEqual({ kind: 'none' });
  });
});
