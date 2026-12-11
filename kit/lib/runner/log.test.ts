// A job's log as the runner reads it (PRD 1830): the tail it sends, the pull request it links, and
// the `--timeout` it is held to.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseIssue, parsePrd } from '../ids.ts';
import { BUG_FIX_OUTCOMES, CI_WAIT_TEST_MAX, WAITING_CI, fixIssueOf, fixOutcome, handOffPrd, LINE_CHARS, PRS_MAX, bugFixReading, lastPullRequest, linesAfter, logTail, parseDuration, reportBatch, runOutcome, REPORT_BYTES, REPORT_LINES, TAIL_BYTES, TAIL_LINES } from './log.ts';

describe('logTail', () => {
  it('keeps the last 200 lines', () => {
    const log = Array.from({ length: 250 }, (_, index) => `line ${String(index + 1)}`).join('\n') + '\n';
    const tail = logTail(log).split('\n');
    expect(tail).toHaveLength(TAIL_LINES);
    expect(tail[0]).toBe('line 51');
    expect(tail.at(-1)).toBe('line 250');
  });

  it('cuts long lines to 16 KB from the front, on a whole line', () => {
    const log = Array.from({ length: 100 }, (_, index) => `${String(index)} ${'x'.repeat(500)}`).join('\n');
    const tail = logTail(log);
    expect(Buffer.byteLength(tail)).toBeLessThanOrEqual(TAIL_BYTES);
    expect(tail.split('\n')[0]).toMatch(/^\d+ x+$/);
    expect(tail.endsWith(`99 ${'x'.repeat(500)}`)).toBe(true);
  });

  it('keeps a short log whole', () => {
    expect(logTail('a\nb\n')).toBe('a\nb');
    expect(logTail('')).toBe('');
  });
});

describe('lastPullRequest', () => {
  it("reads the last PR line of the job's repository, and no other repository's", () => {
    const log = [
      '10:00:00 PR: https://github.com/acme/widgets/pull/12',
      '10:00:01 › see https://github.com/acme/widgets/pull/99',
      'PR: https://github.com/acme/widgets/pull/14',
      '10:00:03 PR: https://github.com/acme/other/pull/15',
      '10:00:04 PR: https://github.com/acme/widgets-two/pull/7',
    ].join('\n');
    expect(lastPullRequest(log, 'acme/widgets')).toBe('https://github.com/acme/widgets/pull/14');
    expect(lastPullRequest('opened https://github.com/acme/widgets/pull/12', 'acme/widgets')).toBeNull();
    expect(lastPullRequest('nothing here', 'acme/widgets')).toBeNull();
  });

  it('reads the first pull request of the hand-off, the lines after the last Done line, before any PR line', () => {
    const log = [
      '10:00:00 PR: https://github.com/acme/widgets/pull/12',
      '10:00:01 PR: https://github.com/acme/widgets/pull/14',
      '10:00:02 Done: ok · 3 turns · $0.10 · 4s',
      '10:00:02 See https://github.com/acme/other/pull/3',
      '10:00:02 1. Review the change: https://github.com/acme/widgets/pull/12#issuecomment-9',
      '10:00:02 2. Then https://github.com/acme/widgets/pull/14',
    ].join('\n');
    expect(lastPullRequest(log, 'acme/widgets')).toBe('https://github.com/acme/widgets/pull/12');
    const plain = ['10:00:00 PR: https://github.com/acme/widgets/pull/12', 'Done: error · 1 turns · $0.00 · 1s', 'nothing to review'].join('\n');
    expect(lastPullRequest(plain, 'acme/widgets')).toBe('https://github.com/acme/widgets/pull/12');
  });
});

describe('parseDuration', () => {
  it('reads seconds, minutes and hours, and refuses anything else', () => {
    expect(parseDuration('3h')).toBe(3 * 3_600_000);
    expect(parseDuration('45m')).toBe(45 * 60_000);
    expect(parseDuration('90s')).toBe(90_000);
    for (const text of ['0h', '3', 'h', '1.5h', '3d', '-1h', ' 3h']) expect(parseDuration(text)).toBeNull();
  });
});

describe('linesAfter (PRD 1904)', () => {
  const log = 'one\ntwo\nthree\nfour';

  it('answers the whole lines after the cursor, never the line still being written', () => {
    expect(linesAfter(log, 0, { ended: false })).toEqual(['one', 'two', 'three']);
    expect(linesAfter(log, 2, { ended: false })).toEqual(['three']);
    expect(linesAfter(log, 3, { ended: false })).toEqual([]);
    expect(linesAfter('', 0, { ended: false })).toEqual([]);
  });

  it('answers the last line too once the job has ended', () => {
    expect(linesAfter(log, 2, { ended: true })).toEqual(['three', 'four']);
    expect(linesAfter(`${log}\n`, 2, { ended: true })).toEqual(['three', 'four']);
    expect(linesAfter('', 0, { ended: true })).toEqual([]);
  });

  it(`cuts a line longer than ${String(LINE_CHARS)} characters, so the app never refuses the report`, () => {
    const [line = ''] = linesAfter(`${'x'.repeat(LINE_CHARS + 50)}\n`, 0, { ended: false });
    expect(line).toHaveLength(LINE_CHARS);
    const [emoji = ''] = linesAfter(`${'x'.repeat(LINE_CHARS - 1)}😀\n`, 0, { ended: false });
    expect(emoji.length).toBeLessThanOrEqual(LINE_CHARS);
    expect(emoji.endsWith('x')).toBe(true);
  });
});

describe('reportBatch (PRD 1904)', () => {
  it(`takes at most ${String(REPORT_LINES)} lines`, () => {
    const lines = Array.from({ length: 4500 }, (_, index) => String(index + 1));
    expect(reportBatch(lines)).toHaveLength(REPORT_LINES);
    expect(reportBatch(lines.slice(4000))).toHaveLength(500);
    expect(reportBatch([])).toEqual([]);
  });

  it('takes at most 256 KB of lines', () => {
    const lines = Array.from({ length: 2000 }, () => 'é'.repeat(LINE_CHARS));
    const batch = reportBatch(lines);
    expect(batch.length).toBeGreaterThan(0);
    expect(batch.length).toBeLessThan(2000);
    expect(Buffer.byteLength(JSON.stringify(batch))).toBeLessThanOrEqual(REPORT_BYTES);
    expect(Buffer.byteLength(JSON.stringify(lines.slice(0, batch.length + 1)))).toBeGreaterThan(REPORT_BYTES);
  });
});

describe('runOutcome (PRD 2223)', () => {
  const prd = parsePrd(2223);

  it('reads the last non-empty line: yolo-fix is answers, yolo held, pr-care ready', () => {
    expect(runOutcome('Done: ok\n/omni:yolo-fix 2223\n', prd)).toBe('answers');
    expect(runOutcome('Done: ok\n/omni:yolo 2223', prd)).toBe('held');
    expect(runOutcome('Done: ok\n/omni:pr-care 2223\n', prd)).toBe('ready');
  });

  it('skips trailing blank lines and the runner\'s time stamp', () => {
    expect(runOutcome('x\n14:03:09 /omni:yolo-fix 2223\n\n  \n', prd)).toBe('answers');
  });

  it('skips the lines claude prints once a session hook fails after the hand-off (#2388)', () => {
    const hook = 'SessionEnd hook [node "$CLAUDE_PROJECT_DIR/.omni-loop/bin/omni.mjs" heartbeat --end || true] failed: Hook cancelled';
    expect(runOutcome(`09:36:39 /omni:yolo 2223\n${hook}\n`, prd)).toBe('held');
    expect(runOutcome(`09:36:39 /omni:yolo 2223\nStop hook [x] failed: exit 1\n${hook}\n`, prd)).toBe('held');
  });

  it('is null for another PRD, another line, a line that only mentions one, or no final message', () => {
    expect(runOutcome('/omni:yolo-fix 2224\n', prd)).toBeNull();
    expect(runOutcome('/omni:yolo-fix 22230\n', prd)).toBeNull();
    expect(runOutcome('/omni:plan 2223\n', prd)).toBeNull();
    expect(runOutcome('then run /omni:yolo-fix 2223 later\n', prd)).toBeNull();
    expect(runOutcome('/omni:yolo-fix 2223\nDone\n', prd)).toBeNull();
    expect(runOutcome('', prd)).toBeNull();
    expect(runOutcome('\n\n', prd)).toBeNull();
  });
});

describe('runOutcome of a yolo job (PRD 2375)', () => {
  const prd = parsePrd(2375);

  it.each(['yolo', 'yolo-fix'] as const)('is stopped for a %s job whose last line is no hand-off for its PRD', (skill) => {
    expect(runOutcome('built two sub-PRs\nDone\n', prd, skill)).toBe('stopped');
    expect(runOutcome('/omni:yolo-fix 2374\n', prd, skill)).toBe('stopped');
    expect(runOutcome('/omni:plan 2375\n', prd, skill)).toBe('stopped');
    expect(runOutcome('', prd, skill)).toBe('stopped');
  });

  it('keeps the hand-off of a yolo job, and stays null for any other job', () => {
    expect(runOutcome('/omni:yolo-fix 2375\n', prd, 'yolo')).toBe('answers');
    expect(runOutcome('/omni:yolo 2375\n', prd, 'yolo-fix')).toBe('held');
    expect(runOutcome('/omni:pr-care 2375\n', prd, 'yolo')).toBe('ready');
    expect(runOutcome('Done\n', prd)).toBeNull();
  });
});

// The Reviewer's hand-offs (PRD 2871 s3): a build or a fix sent `--for-review` ends on the Reviewer's line,
// `review`; the Reviewer ends on the fix's line, `changes`, or on `/omni:pr-care <n>`, `ready`, once it
// marked the PR ready on its pass.
describe('runOutcome of the Reviewer\'s hand-offs (PRD 2871)', () => {
  const prd = parsePrd(2871);

  it('reads /omni:review <n> as review: the PR waits for the Reviewer', () => {
    expect(runOutcome('Done: ok\n/omni:review 2871\n', prd)).toBe('review');
    expect(runOutcome('14:03:09 /omni:review 2871\n', prd, 'yolo')).toBe('review');
    expect(runOutcome('/omni:review 2871\n', prd, 'yolo-fix')).toBe('review');
  });

  it('reads the fix sent for review, one or several repositories, as changes', () => {
    expect(runOutcome('Done: ok\n/omni:yolo-fix 2871 --for-review\n', prd, 'review')).toBe('changes');
    expect(runOutcome('/omni:ultra-yolo-fix 2871 --for-review\n', prd, 'review')).toBe('changes');
    expect(runOutcome('/omni:yolo-fix 2871 --for-review\n', prd)).toBe('changes');
  });

  it('keeps a pass the Reviewer marked ready as ready, and the fix without the flag as answers', () => {
    expect(runOutcome('/omni:pr-care 2871\n', prd, 'review')).toBe('ready');
    expect(runOutcome('/omni:yolo-fix 2871\n', prd, 'review')).toBe('answers');
  });

  it('is stopped for a Reviewer job that ended on no hand-off for its PRD, held when its last answer says so', () => {
    expect(runOutcome('GitHub refused the review\nDone\n', prd, 'review')).toBe('stopped');
    expect(runOutcome('/omni:review 2870\n', prd, 'review')).toBe('stopped');
    expect(runOutcome('/omni:yolo-fix 2870 --for-review\n', prd, 'review')).toBe('stopped');
    expect(runOutcome('Done: ok\nserver unreachable · held, not failed\n', prd, 'review')).toBe('held');
  });

  it('reads no other flag, and no flag on a line that takes none', () => {
    expect(runOutcome('/omni:yolo-fix 2871 --for-reviews\n', prd)).toBeNull();
    expect(runOutcome('/omni:yolo-fix 2871 --once\n', prd)).toBeNull();
    expect(runOutcome('/omni:review 2871 --for-review\n', prd)).toBeNull();
    expect(runOutcome('/omni:yolo 2871 --for-review\n', prd)).toBeNull();
    expect(runOutcome('/omni:pr-care 2871 --for-review\n', prd)).toBeNull();
    expect(runOutcome('/omni:ultra-yolo-fix 2871\n', prd)).toBeNull();
  });
});

describe('handOffPrd (PRD 2871)', () => {
  it('reads the PRD of a job\'s arguments, bare or sent for review', () => {
    expect(handOffPrd('2871')).toBe(2871);
    expect(handOffPrd(' 2871 --for-review ')).toBe(2871);
    expect(handOffPrd('2871 --for-review --base mission/12-faster-quotes')).toBe(2871);
    expect(handOffPrd('2871 --base mission/12-q')).toBe(2871);
  });

  it('is null for any other arguments', () => {
    for (const args of ['', '0', '2871 --once', '2871 s3', '--for-review 2871', '2871 --for-review --once', 'abc', '2871 --base', '2871 --base /x', '2871 --base a b', '2871 --base -x']) expect(handOffPrd(args), args).toBeNull();
  });
});

// A yolo job whose PRD waits for approval ends on the line `omni wait approval` printed when it gave up
// (#2581), then the agent's own words under it: it is held, never stopped mid-way.
describe('runOutcome of a yolo job held on its approval (#2581)', () => {
  const prd = parsePrd(2375);
  const hook = 'SessionEnd hook [node "$CLAUDE_PROJECT_DIR/.omni-loop/bin/omni.mjs" heartbeat --end || true] failed: Hook cancelled';
  const ended = (held: string) => [
    '10:49:55 Bash: node .omni-loop/bin/omni.mjs wait approval 2375 2>&1; echo "exit=$?"',
    '10:50:09 Done: ok · 13 turns · $0.57 · 2m 2s',
    '10:50:09 The run waits for `server unreachable · held, not failed` to clear.',
    '11:50:11 Bash: node .omni-loop/bin/omni.mjs prd 2375 | head -5',
    `11:50:11 › ${held}`,
    '11:50:11 Done: ok · 3 turns · $0.85 · 15s',
    `11:50:11 ${held}`,
    '11:50:11 ',
    '11:50:11 Nothing was built. Once Ada or Lin approves the PRD on its page, run `/omni:yolo 2375` again.',
    hook,
    '',
  ].join('\n');

  it.each([
    'held: still waiting for Ada or Lin after 60 min',
    'no sign-in (omni signin) · held',
    'server unreachable · held, not failed',
  ])('is held when its last answer says %s', (held) => {
    expect(runOutcome(ended(held), prd, 'yolo')).toBe('held');
  });

  it('is stopped when the held line came in an earlier answer and the run went on', () => {
    const log = `${ended('held: still waiting for Ada or Lin after 60 min')}12:10:00 Bash: omni board 2375\n12:30:00 Done: ok · 40 turns\n12:30:00 Built one slice of three.\n`;
    expect(runOutcome(log, prd, 'yolo')).toBe('stopped');
  });

  it('is stopped when the last answer only quotes a held line in its words', () => {
    expect(runOutcome('Done: ok\nThe wait printed `server unreachable · held, not failed`, then went on.\n', prd, 'yolo')).toBe('stopped');
  });
});

// What a bug fix's log says of how it ended (PRD 2425, s2): its `Outcome:` line, the `Fixed by:` line of the
// pull request it proved, and every `PR:` line, whichever repository it names.
describe('bugFixReading (PRD 2425)', () => {
  const pr = (repo: string, n: number): string => `https://github.com/${repo}/pull/${String(n)}`;

  it.each([
    ['pr-opened'], ['already-fixed'], ['need-human'], ['needs-brainstorm'], ['not-a-bug'], ['stuck'], ['blocked'],
  ] as const)('reads %s from the hand-off\'s Outcome line, stamped or not', (word) => {
    expect(bugFixReading(`10:00:02 Done: ok · 3 turns · $0.10 · 4s\n10:00:02 Outcome: ${word}\n10:00:02 > Review the PR`).outcome).toBe(word);
    expect(bugFixReading(`Outcome: ${word}\n`).outcome).toBe(word);
  });

  it('knows exactly the seven words of the skills\' stop rules', () => {
    expect([...BUG_FIX_OUTCOMES]).toEqual(['pr-opened', 'already-fixed', 'need-human', 'needs-brainstorm', 'not-a-bug', 'stuck', 'blocked']);
  });

  it('lets the last Outcome line win', () => {
    expect(bugFixReading('10:00:00 Outcome: stuck\n10:00:09 Outcome: pr-opened\n').outcome).toBe('pr-opened');
    expect(bugFixReading('10:00:00 Outcome: pr-opened\n10:00:09 Outcome: blocked\n').outcome).toBe('blocked');
  });

  it('reads the last Blocked line as the reason of a blocked end, and no reason beside any other end', () => {
    const blocked = '10:00:09 Outcome: blocked\n10:00:09 Blocked: Stop rule 7: no test reaches the send scripts and commands.smoke is null\n';
    expect(bugFixReading(blocked).blocked).toBe('Stop rule 7: no test reaches the send scripts and commands.smoke is null');
    expect(bugFixReading('Outcome: blocked\nBlocked: first\nBlocked:   second  \n').blocked).toBe('second');
    expect(bugFixReading('Outcome: blocked\n').blocked).toBeNull();
    expect(bugFixReading('Outcome: blocked\nBlocked:   \n').blocked).toBeNull();
    expect(bugFixReading('Outcome: pr-opened\nBlocked: not this one\n').blocked).toBeNull();
    expect(bugFixReading(`Outcome: blocked\nBlocked: ${'x'.repeat(900)}\n`).blocked).toHaveLength(500);
  });

  it('gives no outcome for an unknown word, a last line that is unknown, or no line at all', () => {
    expect(bugFixReading('10:00:00 Outcome: shrugged\n').outcome).toBeNull();
    expect(bugFixReading('10:00:00 Outcome: pr-opened\n10:00:09 Outcome: shrugged\n').outcome).toBeNull();
    expect(bugFixReading('10:00:00 Outcome: PR-OPENED\n').outcome).toBeNull();
    expect(bugFixReading('10:00:00 Outcome:\n').outcome).toBeNull();
    expect(bugFixReading('Done: ok · 1 turns · $0.00 · 1s\nnothing else').outcome).toBeNull();
    expect(bugFixReading('').outcome).toBeNull();
  });

  it('reads an Outcome only when it is a line of its own, never one quoted or formatted in a sentence', () => {
    for (const line of ['› Outcome: pr-opened', '- Outcome: pr-opened', '**Outcome:** pr-opened', 'the Outcome: pr-opened', '10:00:00   Outcome: pr-opened', 'Outcome: pr-opened and more']) {
      expect(bugFixReading(line).outcome).toBeNull();
    }
  });

  it('reads the Fixed by line as the pull request\'s URL, the last one winning, and nothing else', () => {
    expect(bugFixReading(`10:00:02 Fixed by: ${pr('acme/widgets', 12)}\n`).fixedBy).toBe(pr('acme/widgets', 12));
    expect(bugFixReading(`Fixed by: ${pr('acme/widgets', 12)}\nFixed by: ${pr('acme/api', 7)}\n`).fixedBy).toBe(pr('acme/api', 7));
    for (const line of ['Fixed by #12', 'Fixed by: #12', 'Fixed by: https://github.com/acme/widgets/issues/12', 'Fixed by: soon', '- Fixed by: https://github.com/acme/widgets/pull/12', 'Maybe: https://github.com/acme/widgets/pull/12']) {
      expect(bugFixReading(line).fixedBy).toBeNull();
    }
    expect(bugFixReading('').fixedBy).toBeNull();
  });

  it('reads every PR line of any repository, in order, once each', () => {
    const log = [
      `10:00:00 PR: ${pr('acme/api', 3)}`,
      `10:00:01 PR: ${pr('acme/widgets', 12)}`,
      `10:00:02 PR: ${pr('acme/api', 3)}`,
      `PR: ${pr('acme/plan', 40)}`,
    ].join('\n');
    expect(bugFixReading(log).prs).toEqual([pr('acme/api', 3), pr('acme/widgets', 12), pr('acme/plan', 40)]);
    expect(bugFixReading('').prs).toEqual([]);
  });

  it('never counts a link the job only read, or a PR line that names no pull request', () => {
    const log = [
      `10:00:00 › see ${pr('acme/widgets', 99)}`,
      `10:00:01 Read: ${pr('acme/widgets', 98)}`,
      `10:00:02 PR: ${pr('acme/widgets', 12)}`,
      `10:00:03 PR: https://github.com/acme/widgets/issues/5`,
      '10:00:04 PR: n/a',
      `10:00:05 PR: ${pr('acme/widgets', 13)} and more`,
      `10:00:06 the PR: ${pr('acme/widgets', 14)}`,
    ].join('\n');
    expect(bugFixReading(log).prs).toEqual([pr('acme/widgets', 12)]);
  });

  it(`keeps the first ${String(PRS_MAX)} pull requests`, () => {
    const log = Array.from({ length: 60 }, (_, index) => `PR: ${pr('acme/widgets', index + 1)}`).join('\n');
    const { prs } = bugFixReading(log);
    expect(prs).toHaveLength(PRS_MAX);
    expect(prs[0]).toBe(pr('acme/widgets', 1));
    expect(prs.at(-1)).toBe(pr('acme/widgets', PRS_MAX));
  });

  it('leaves the pull request it proved out of the ones it opened, since it opened none of them', () => {
    const log = [`10:00:00 Outcome: already-fixed`, `10:00:00 Fixed by: ${pr('acme/widgets', 12)}`, `10:00:00 PR: ${pr('acme/widgets', 12)}`, `10:00:00 PR: ${pr('acme/widgets', 20)}`].join('\n');
    expect(bugFixReading(log)).toEqual({ outcome: 'already-fixed', fixedBy: pr('acme/widgets', 12), prs: [pr('acme/widgets', 20)], followUps: [], blocked: null });
  });

  it('reads all three from one log, as a runner meets it', () => {
    const log = [
      `10:00:00 PR: ${pr('acme/widgets', 31)}`,
      '10:00:09 Done: ok · 40 turns · $2.10 · 12m 3s',
      '10:00:09 Fix: the total is right again',
      '10:00:09 Outcome: pr-opened',
      '10:00:09 > Review the PR and merge it if it is right.',
    ].join('\n');
    expect(bugFixReading(log)).toEqual({ outcome: 'pr-opened', fixedBy: null, prs: [pr('acme/widgets', 31)], followUps: [], blocked: null });
  });

  describe('follow-ups (PRD 2508)', () => {
    const line = 'Follow-up: demo-org/nimbus-backend-php · The Peppol check sends company data the service rejects (4,110 times).';
    const first = { repos: ['demo-org/nimbus-backend-php'], summary: 'The Peppol check sends company data the service rejects (4,110 times).' };

    it('reads a valid line', () => {
      expect(bugFixReading(`${line}\n`).followUps).toEqual([first]);
    });

    it('reads two lines in order, and several repositories of one', () => {
      const second = { repos: ['demo-org/api', 'demo-org/web'], summary: 'A second thing.' };
      expect(bugFixReading(`${line}\nFollow-up: demo-org/api,demo-org/web · A second thing.\n`).followUps).toEqual([first, second]);
    });

    it('reads a timestamped line', () => {
      expect(bugFixReading(`10:00:09 ${line}\n`).followUps).toEqual([first]);
    });

    it('skips each line that does not read', () => {
      const eleven = Array.from({ length: 11 }, (_, index) => `demo-org/r${String(index)}`).join(',');
      for (const bad of [
        'Follow-up: demo-org/api no separator',
        'Follow-up: api · not owner/name',
        'Follow-up: demo-org/api, demo-org/web · a space after the comma',
        `Follow-up: ${eleven} · too many repositories`,
        'Follow-up: demo-org/api · ',
        'Follow-up:  · demo-org/api',
        '- Follow-up: demo-org/api · bulleted',
        '**Follow-up:** demo-org/api · bold',
      ]) expect(bugFixReading(`${bad}\n`).followUps).toEqual([]);
    });

    it('keeps ten repositories', () => {
      const ten = Array.from({ length: 10 }, (_, index) => `demo-org/r${String(index)}`);
      expect(bugFixReading(`Follow-up: ${ten.join(',')} · ok\n`).followUps).toEqual([{ repos: ten, summary: 'ok' }]);
    });

    it('cuts a summary over 300 characters to 300', () => {
      const [only] = bugFixReading(`Follow-up: demo-org/api · ${'x'.repeat(400)}\n`).followUps;
      expect(only?.summary).toBe('x'.repeat(300));
    });

    it('keeps a summary seen twice once, the first', () => {
      expect(bugFixReading(`${line}\nFollow-up: demo-org/other · ${first.summary}\n`).followUps).toEqual([first]);
    });

    it('keeps the first five of six lines', () => {
      const log = Array.from({ length: 6 }, (_, index) => `Follow-up: demo-org/api · problem ${String(index)}`).join('\n');
      expect(bugFixReading(log).followUps.map((each) => each.summary)).toEqual(['problem 0', 'problem 1', 'problem 2', 'problem 3', 'problem 4']);
    });

    it('leaves outcome, fixedBy and prs as they were', () => {
      const log = `Outcome: pr-opened\n${line}\nPR: ${pr('acme/widgets', 3)}\n`;
      expect(bugFixReading(log)).toEqual({ outcome: 'pr-opened', fixedBy: null, prs: [pr('acme/widgets', 3)], followUps: [first], blocked: null });
    });
  });
});

describe('a bug fix parked for CI (PRD 3480)', () => {
  const waiting = 'Waiting for CI: demo-org/widgets#42 · wait red · reproduction 1a2b3c4 · fix none · test parses an empty basket · attempt 0';
  const parked = { repo: 'demo-org/widgets', pr: 42, wait: 'red', reproduction: '1a2b3c4', fix: null, test: 'parses an empty basket', attempt: 0 };

  it('AC-3: reads Outcome: waiting-ci and the Waiting for CI line into the outcome and its ciWait', () => {
    const log = `10:00:00 Done: ok · 9 turns · $0.40 · 6m\n10:00:01 Outcome: waiting-ci\n10:00:01 ${waiting}\n10:00:01 > Omni continues it once CI has run.\n`;
    expect(bugFixReading(log)).toEqual({ outcome: WAITING_CI, fixedBy: null, prs: [], followUps: [], blocked: null, ciWait: parked });
  });

  it('AC-3: reads a green wait on both commits, the fix commit a sha, and the attempt it counts', () => {
    const line = 'Waiting for CI: demo-org/widgets#42 · wait green · reproduction 1a2b3c4 · fix 9f8e7d6c5b4a39281706f5e4d3c2b1a098765432 · test Basket · totals stay exact · attempt 2';
    expect(bugFixReading(`Outcome: waiting-ci\n${line}\n`).ciWait).toEqual({
      repo: 'demo-org/widgets', pr: 42, wait: 'green', reproduction: '1a2b3c4', fix: '9f8e7d6c5b4a39281706f5e4d3c2b1a098765432', test: 'Basket · totals stay exact', attempt: 2,
    });
  });

  it('lets the last Waiting for CI line win, as the last Outcome line does', () => {
    const later = waiting.replace('attempt 0', 'attempt 1');
    expect(bugFixReading(`Outcome: waiting-ci\n${waiting}\n${later}\n`).ciWait?.attempt).toBe(1);
  });

  it(`cuts a test name over ${String(CI_WAIT_TEST_MAX)} characters to ${String(CI_WAIT_TEST_MAX)}`, () => {
    const long = waiting.replace('parses an empty basket', 'x'.repeat(CI_WAIT_TEST_MAX + 50));
    const park = bugFixReading(`Outcome: waiting-ci\n${long}\n`).ciWait;
    expect(park?.wait !== 'outage' && park?.test).toHaveLength(CI_WAIT_TEST_MAX);
  });

  it('AC-4: reads a Waiting for CI line missing its test as blocked, with no ciWait', () => {
    const broken = waiting.replace(' · test parses an empty basket', '');
    const reading = bugFixReading(`Outcome: waiting-ci\n${broken}\n`);
    expect(reading.outcome).toBe('blocked');
    expect(reading.ciWait).toBeUndefined();
  });

  it.each([
    ['no Waiting for CI line', ''],
    ['no pull request', waiting.replace('#42', '')],
    ['pull request 0, which no pull request is', waiting.replace('#42', '#0')],
    ['a repository that is no owner/name', waiting.replace('demo-org/widgets', 'widgets')],
    ['a wait that is neither red nor green', waiting.replace('wait red', 'wait amber')],
    ['a reproduction that is no commit', waiting.replace('reproduction 1a2b3c4', 'reproduction HEAD')],
    ['a fix that is neither a commit nor none', waiting.replace('fix none', 'fix later')],
    ['an empty test', waiting.replace('test parses an empty basket', 'test ')],
    ['no attempt', waiting.replace(' · attempt 0', '')],
    ['an attempt that is no count', waiting.replace('attempt 0', 'attempt -1')],
    ['the line quoted in a sentence', `- ${waiting}`],
  ])('AC-4: reads waiting-ci as blocked with no ciWait when the line has %s', (_, line) => {
    const reading = bugFixReading(`Outcome: waiting-ci\n${line}\n`);
    expect(reading.outcome).toBe('blocked');
    expect(reading).not.toHaveProperty('ciWait');
  });

  it('reads a Waiting for CI line only beside the outcome waiting-ci', () => {
    for (const word of BUG_FIX_OUTCOMES) {
      expect(bugFixReading(`Outcome: ${word}\n${waiting}\n`)).toEqual({ outcome: word, fixedBy: null, prs: [], followUps: [], blocked: null });
    }
    expect(bugFixReading(`${waiting}\n`)).toEqual({ outcome: null, fixedBy: null, prs: [], followUps: [], blocked: null });
  });

  it('keeps waiting-ci out of the skills\' stop-rule words', () => {
    expect(BUG_FIX_OUTCOMES).not.toContain(WAITING_CI);
    expect(WAITING_CI).toBe('waiting-ci');
  });
});

describe('a bug fix parked on an outage (#3641)', () => {
  const end = (...lines: string[]) => `10:00:00 Done: ok · 9 turns · $0.40 · 6m\n10:00:01 Outcome: waiting-ci\n${lines.map((line) => `10:00:01 ${line}`).join('\n')}\n`;

  it('reads a Waiting for outage line before any pull request, its pull request null', () => {
    const log = end('Waiting for outage: demo-org/widgets · service github · step open the draft · since 2026-12-10T17:12:06Z · attempt 1');
    expect(bugFixReading(log).ciWait).toEqual({ repo: 'demo-org/widgets', pr: null, wait: 'outage', service: 'github', step: 'open the draft', since: '2026-12-10T17:12:06Z', attempt: 1 });
    expect(bugFixReading(log).outcome).toBe(WAITING_CI);
  });

  it('reads one with its pull request, an Omni outage interrupting a CI park: the last park line wins', () => {
    const log = end(
      'Waiting for CI: demo-org/widgets#42 · wait red · reproduction 1a2b3c4 · fix none · test parses an empty basket · attempt 0',
      'Waiting for outage: demo-org/widgets#42 · service omni · step push the proof · since 2026-12-10T13:17:36Z · attempt 3',
    );
    expect(bugFixReading(log).ciWait).toEqual({ repo: 'demo-org/widgets', pr: 42, wait: 'outage', service: 'omni', step: 'push the proof', since: '2026-12-10T13:17:36Z', attempt: 3 });
  });

  it('reads a line that does not read as blocked, with no ciWait: an unknown service, no since, attempt 0', () => {
    for (const line of [
      'Waiting for outage: demo-org/widgets · service jira · step open the draft · since 2026-12-10T17:12:06Z · attempt 1',
      'Waiting for outage: demo-org/widgets · service github · step open the draft · attempt 1',
      'Waiting for outage: demo-org/widgets · service github · step open the draft · since 2026-12-10T17:12:06Z · attempt 0',
    ]) {
      const reading = bugFixReading(end(line));
      expect(reading.outcome).toBe('blocked');
      expect(reading.ciWait).toBeUndefined();
    }
  });
});

describe('a mega bug fix that a rerun can finish', () => {
  const issue = parseIssue(381);

  it('reads the issue a job names, by number or URL, and none for a description', () => {
    expect(fixIssueOf('381')).toBe(381);
    expect(fixIssueOf('#381')).toBe(381);
    expect(fixIssueOf(' https://github.com/acme/plan/issues/381 ')).toBe(381);
    expect(fixIssueOf('https://github.com/acme/plan/pull/381')).toBeNull();
    expect(fixIssueOf('https://github.com/acme/plan/issues/381#issuecomment-1')).toBeNull();
    expect(fixIssueOf('the total is wrong on 381 invoices')).toBeNull();
    expect(fixIssueOf('#0')).toBeNull();
  });

  it('is stopped when the hand-off ends on the line that resumes the issue, the stamp and a failed hook after it ignored', () => {
    expect(fixOutcome('The fix stopped short.\n\n/omni:mega-bug-fix #381\n', issue)).toBe('stopped');
    expect(fixOutcome('x\n17:28:28 /omni:mega-bug-fix #381\nStop hook [x] failed: exit 1\n', issue)).toBe('stopped');
  });

  it('stays null for a fix that ended, another issue, or the line said in passing', () => {
    expect(fixOutcome('> Review the PRs and merge them in this order, the record PR last.\n', issue)).toBeNull();
    expect(fixOutcome('/omni:mega-bug-fix #382\n', issue)).toBeNull();
    expect(fixOutcome('/omni:mega-bug-fix #3810\n', issue)).toBeNull();
    expect(fixOutcome('/omni:mega-brainstorm the total is wrong\n', issue)).toBeNull();
    expect(fixOutcome('resume with /omni:mega-bug-fix #381 later\n', issue)).toBeNull();
    expect(fixOutcome('/omni:mega-bug-fix #381\nNothing was merged.\n', issue)).toBeNull();
    expect(fixOutcome('', issue)).toBeNull();
  });
});

describe('the yolo hand-off\'s last lines (PRD 2223)', () => {
  it('are the three lines runOutcome reads, so a change in the skill fails here', () => {
    const skill = readFileSync(new URL('../../plugin/skills/yolo/SKILL.md', import.meta.url), 'utf8');
    for (const [line, outcome] of [['/omni:pr-care <n>', 'ready'], ['/omni:yolo-fix <n>', 'answers'], ['/omni:yolo <n>', 'held']] as const) {
      expect(skill).toContain(`\n${line}\n`);
      expect(runOutcome(line.replace('<n>', '9'), parsePrd(9))).toBe(outcome);
    }
    expect(skill).toContain('`/omni:pr-care <n>`, `/omni:yolo-fix <n>` or `/omni:yolo <n>`');
  });
});
