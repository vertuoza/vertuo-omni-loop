/**
 * **A bug fix's pull request carries its proof** (PRD 2100, slice s2).
 *
 * `omni bug <n>` grades the body of the pull request a bug fix opens, because the pinned CLI is the
 * one piece a stale plugin cannot skip. The body comes from `--body-file <file>` (the body the skill
 * is about to open), else from the open pull request whose head is the current branch, read through
 * `gh pr view`; with neither there is nothing to check, and the verdict says how to proceed.
 *
 * Its `## Proof` section passes when it holds either of these:
 *
 * - a markdown image whose link starts with `https://`, a line starting `- **Before the fix**` and a
 *   line starting `- **After the fix**`;
 * - the line `GIF not produced - A: <why>; B: <why>; C: <why>`, a reason for each level of the proof
 *   ladder (PRD 2578), none of them empty. Level B's is a line `omni bug ci` prints, and level C's one
 *   of the few that stop it: red not seen in this session, a pinned omni too old, or the line
 *   `omni bug film` or `omni proof push` exits 1 with. Level C is reached whenever the red and green
 *   outputs exist, whatever the kind of bug, so any other reason (`reproduction test only`, which is
 *   the wording of its `Proved on` line) is refused.
 *
 * A produced proof also carries the line `- **Proved on:** <where>` (PRD 2578): `a preview
 * environment` (level A) with a `- **Preview:** <url> · <lifetime>` line; `CI` (level B) or `the
 * machine that made the fix` (level C) with `reproduction test only, the screen was not filmed`, or,
 * at level C, `the component filmed in Storybook` beside a `Clips:` line.
 *
 * Level A carries one proof, the repository's own: no image, an `- **Evidence:** <where>` line
 * pointing at what the `bug-fix.proof` hook added, its `Proved on` and `Preview` lines, and the
 * Before and After lines. The repository's evidence beside a GIF is two proofs, one fault.
 *
 * A level B or C proof of a change some `bug-fix.proof` hook applies to carries the line
 * `Level A not reached - <why>`: level A is never skipped in silence, and `<why>` is a reason the ladder
 * gives (#3648): `hook failed:` then the line `omni flow verdict` printed, so a hook never run is never a
 * hook that failed.
 *
 * A hook that failed still owes its evidence: the pull request passes only once its body has an Evidence
 * section with an `https://` link, whoever published it. An `Evidence` line of level A leads there too: it
 * holds the link, or the section it speaks of is in the body.
 *
 * A proof that was not produced belongs to a draft: read from an open pull request that is not one,
 * it is one more fault. A record with a `## Fixes` section is never checked here (the caller skips it).
 */
import { z } from 'zod';
import type { ExecText } from '../context.ts';
import { PrNumberSchema } from '../ids.ts';
import type { IssueNumber, PrNumber } from '../ids.ts';

/** The pull request body to check, and where it came from. */
export type ProofSource =
  | { kind: 'file'; body: string; head?: Head | undefined }
  | { kind: 'pull-request'; body: string; pr: PrNumber; isDraft: boolean; head?: Head | undefined }
  | { kind: 'none' };

/**
 * The commit a proof must have been taken at (PRD 2741): the head that merges. `commits` are the
 * pull request's commits, oldest first, to count how many follow the cited one; `subject` names the
 * head in a fault (`#34's head`, `the local HEAD`), `of` the whole (`#34`, `this branch`). A head
 * that could not be read is `unread`, one fault and never a pass (BL-GATE-1).
 */
export type Head =
  | { kind: 'read'; sha: string; commits: readonly string[]; subject: string; of: string }
  | { kind: 'unread'; label: string; why: string };

const PROOF_HEADING = /^##[ \t]+Proof[ \t]*#*[ \t]*$/;
const NEXT_HEADING = /^#{1,2}[ \t]/;
const IMAGE = /!\[[^\]]*\]\([ \t]*https:\/\/[^)\s]+/;
const BEFORE_LINE = /^[ \t]*- \*\*Before the fix\*\*/m;
const AFTER_LINE = /^[ \t]*- \*\*After the fix\*\*/m;
const NOT_PRODUCED = /^[ \t]*(?:- )?GIF not produced - (.*)$/gm;
const AFTER_CITES = /^[ \t]*- \*\*After the fix\*\*[^\n]*?\(green,[ \t]*`([0-9a-f]{7,40})`\)/im;
const RE_PROVED = /^[ \t]*- \*\*Re-proved\*\*[ \t]*\(green,[ \t]*`([0-9a-f]{7,40})`\)/gim;
const PROVED_ON = /^[ \t]*- \*\*Proved on:?\*\*:?[ \t]*(.*)$/m;
const PREVIEW_LINE = /^[ \t]*- \*\*Preview:?\*\*:?[ \t]*\S/m;
const CLIPS_LINE = /^[ \t]*Clips:[ \t]*\S/m;
const EVIDENCE_LINE = /^[ \t]*- \*\*Evidence:?\*\*:?[ \t]*(\S.*)$/m;
const EVIDENCE_TITLE = /\bevidence\b/i;
const HEADING = /^(#{2,6})[ \t]+(\S.*?)[ \t]*#*[ \t]*$/;
const COMMENT = /<!--[\s\S]*?-->/g;
const LINK = /https:\/\/[^\s)>\]]/;
const ANCHOR = /(?:^|[\s(])#([\p{L}\p{N}_-]+)/u;
const HOOK_FAILED = /^hook failed: /;
const A_NOT_REACHED = /^[ \t]*Level A not reached - [ \t]*(\S.*?)[ \t]*$/m;
/**
 * Level A's reasons while a `bug-fix.proof` hook applies (`/omni:bug-fix` step 12's table, #3648): a hook
 * that failed, as the line `omni flow verdict bug-fix.proof` printed on its output or the line
 * `omni flow show` failed with, or a hook that passed without its files or its `env:` line. A hook that
 * never ran has none of them: `no bug-fix.proof hook` contradicts the hook that applies.
 */
const LEVEL_A_REASONS = [/^hook failed: not ok bug-fix\.proof \S/, /^hook failed: omni flow show: \S/, /^no before\.\* or after\.\* in out$/, /^no env: line$/];
const LEVEL_A = 'a preview environment';
const LEVEL_BC = /^(CI|the machine that made the fix)/;
const NOT_FILMED = 'reproduction test only, the screen was not filmed';
const STORYBOOK = 'the component filmed in Storybook';
const LEVELS = ['A', 'B', 'C'] as const;
type Level = (typeof LEVELS)[number];
/** The reasons any level may give (`/omni:bug-fix` step 12's table): an old pinned omni, `omni bug film`'s or `omni proof push`'s line. */
const ANY_LEVEL = [/^the pinned omni is too old\b/, /^could not write \S/, /^proof push: \S/];
/** Level B's reasons: the lines `omni bug ci` exits 1 with. */
const LEVEL_B = [
  /^job .+ (skipped|did not run on \S+|did not pass on \S+)$/,
  /^no failed log names \S/,
  // A commit where every check passed (PRD 3606): the test did not run, or the logs list no tests. `the named test passed on <sha>` is no reason: it reads as It passes.
  /^the named test did not run on \S+$/,
  /^every check passed on \S+: the logs do not list the tests that passed$/,
  /^the reproduction run was cancelled$/,
  /^the runs did not finish within \d/,
  /^gh failed: \S/,
  // A red the runner reports before the test's assertion, or a log no runner reads (PRD 3606): level C runs the test here.
  /^the named test failed before its assertion on \S+: (suite did not load|missing symbol|fatal error|setup failed)$/,
  /^no known test runner in the failed log of \S/,
];
/** Level C's reason of its own: red not seen in this session. */
const LEVEL_C = [/^red not proven here\b/i];

/** The text of the body's `## Proof` section (the first), up to the next `#` or `##` heading, or `undefined`. */
export function proofSection(body: string): string | undefined {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((line) => PROOF_HEADING.test(line));
  if (start < 0) return undefined;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => NEXT_HEADING.test(line));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n');
}

/** The reasons of every `GIF not produced - <reason>` line of `section` whose reason is not empty. */
function notProducedReasons(section: string): string[] {
  return [...section.matchAll(NOT_PRODUCED)].map((match) => (match[1] ?? '').trim()).filter((reason) => reason !== '');
}

/**
 * Each level's reason in a not-produced `reason`: a `;`-separated part starting `X:` opens level X,
 * and a part naming no level belongs to the one before it (a reason may hold a `;`).
 */
function levelReasons(reason: string): Partial<Record<Level, string>> {
  const found: Partial<Record<Level, string>> = {};
  let current: Level | undefined;
  for (const part of reason.split(';').map((piece) => piece.trim())) {
    const level = LEVELS.find((name) => part.startsWith(`${name}:`));
    if (level !== undefined) {
      current = level;
      found[level] = part.slice(2).trim();
    } else if (current !== undefined) {
      found[current] = `${found[current] ?? ''}; ${part}`;
    }
  }
  return found;
}

/** The levels (A, B, C) a not-produced `reason` gives no reason for. */
function levelsWithoutReason(reason: string): string[] {
  const found = levelReasons(reason);
  return LEVELS.filter((level) => (found[level] ?? '') === '');
}

/** The faults of a not-produced `reason` that answers every level: a level B or C reason step 12's table does not give. */
function reasonFaults(reason: string): string[] {
  const { B = '', C = '' } = levelReasons(reason);
  const allowed = (why: string, own: RegExp[]) => [...own, ...ANY_LEVEL].some((pattern) => pattern.test(why));
  const faults: string[] = [];
  if (!allowed(B, LEVEL_B)) {
    faults.push(`## Proof's "GIF not produced" line gives level B a reason omni bug ci does not print ("${B}"): run omni bug ci on the draft and write its line`);
  }
  if (!allowed(C, LEVEL_C)) {
    faults.push(
      `## Proof's "GIF not produced" line gives level C a reason it does not have ("${C}"): ` +
        'level C is reached whenever red.txt and green.txt exist, so film them with omni bug film; ' +
        'its reasons are red not proven here, the pinned omni is too old: run omni update, or the line omni bug film or omni proof push exits 1 with',
    );
  }
  return faults;
}

/** The faults of a level B or C `Proved on` value: the not-filmed mention, or Storybook beside its `Clips:` line. */
function reproductionFaults(value: string, section: string): string[] {
  if (value.includes(STORYBOOK)) return CLIPS_LINE.test(section) ? [] : ['## Proof\'s "the component filmed in Storybook" line has no "Clips:" line'];
  return value.includes(NOT_FILMED) ? [] : [`## Proof's "Proved on" line has no "${NOT_FILMED}" mention`];
}

/** The faults of a produced proof's `Proved on` line, none when it says where the proof comes from. */
function provedOnFaults(section: string): string[] {
  const proved = PROVED_ON.exec(section);
  if (proved === null) return ['## Proof has no "Proved on" line'];
  const value = (proved[1] ?? '').trim();
  if (value.startsWith(LEVEL_A)) {
    return PREVIEW_LINE.test(section) ? [] : ['## Proof\'s "Proved on: a preview environment" has no "Preview" line'];
  }
  if (LEVEL_BC.test(value)) return reproductionFaults(value, section);
  return ['## Proof\'s "Proved on" line names no level: a preview environment, CI or the machine that made the fix'];
}

/** The anchor GitHub gives a heading: lower case, its punctuation and emoji dropped, its spaces hyphens. */
const anchorOf = (title: string): string => title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');

/** Whether a section of `body` titled Evidence, or the one `anchor` names, holds an `https://` link outside its comments. */
function holdsEvidence(body: string, anchor?: string): boolean {
  const lines = body.replace(COMMENT, '').split(/\r?\n/);
  return lines.some((line, at) => {
    const [, marks = '', title = ''] = HEADING.exec(line) ?? [];
    if (!EVIDENCE_TITLE.test(title) && (anchor === undefined || anchorOf(title) !== anchor)) return false;
    const rest = lines.slice(at + 1);
    const end = rest.findIndex((next) => (HEADING.exec(next)?.[1] ?? '#######').length <= marks.length);
    return LINK.test((end < 0 ? rest : rest.slice(0, end)).join('\n'));
  });
}

/** The fault of level A's `Evidence` line `where` when it leads to nothing: no link in it, and no such section in `body`. */
function evidenceLineFaults(where: string, body: string): string[] {
  if (LINK.test(where) || holdsEvidence(body, ANCHOR.exec(where)?.[1])) return [];
  return [
    '## Proof\'s "Evidence" line leads to no evidence: write the https:// link of what the hook published, ' +
      "or keep the Evidence section it added to the pull request's body",
  ];
}

/** `bug-fix.proof's hook (<path>)`, or its hooks. */
const namedHooks = (hooks: readonly string[]): string => `bug-fix.proof's ${hooks.length === 1 ? 'hook' : 'hooks'} (${hooks.join(', ')})`;

/**
 * The fault of level A's written reason `why` while `hooks` apply: one the ladder does not give (#3648), or a
 * hook that failed while `body` holds no evidence, since the repository's own evidence stays owed.
 */
function levelAReasonFaults(why: string, hooks: readonly string[], body: string): string[] {
  if (LEVEL_A_REASONS.some((pattern) => pattern.test(why))) {
    if (!HOOK_FAILED.test(why) || holdsEvidence(body)) return [];
    return [
      `the pull request holds no evidence: ${namedHooks(hooks)} ended "${why.replace(HOOK_FAILED, '')}". ` +
        'Run it again, the whole file, what it publishes and writes on the pull request included, until the body has an Evidence section with an https:// link; ' +
        "when it still cannot, end blocked with the hook's reason",
    ];
  }
  return [
    `## Proof's level A reason is not one the ladder gives: "${why}". A hook that never ran has not failed: ` +
      `run ${namedHooks(hooks)}, then write "hook failed: <the line omni flow verdict printed>", ` +
      '"no before.* or after.* in out" or "no env: line"',
  ];
}

/**
 * A level B or C proof while `bug-fix.proof` has hooks for the change: level A was skipped unless the
 * section says why it was not reached, with a reason the ladder gives (#3648), and `body` holds what a failed hook owes.
 */
function skippedLevelAFaults(section: string, hooks: readonly string[], body: string): string[] {
  if (hooks.length === 0) return [];
  const value = (PROVED_ON.exec(section)?.[1] ?? '').trim();
  if (!LEVEL_BC.test(value)) return [];
  const why = A_NOT_REACHED.exec(section)?.[1];
  if (why !== undefined) return levelAReasonFaults(why, hooks, body);
  const level = value.startsWith('CI') ? 'B' : 'C';
  return [
    `## Proof is level ${level} but bug-fix.proof has ${hooks.length === 1 ? 'a hook' : 'hooks'} for this change (${hooks.join(', ')}): ` +
      'run it for level A, or write "Level A not reached - <why>" under ## Proof',
  ];
}

/**
 * The commit the proof's newest green cites (PRD 2741): the last `Re-proved` line's, else the After
 * line's. An earlier line is never a fault, it stays as it was written; `undefined` when the After
 * line cites none.
 */
export function citedCommit(section: string): string | undefined {
  const after = AFTER_CITES.exec(section)?.[1];
  if (after === undefined) return undefined;
  const reproved = [...section.matchAll(RE_PROVED)].map((match) => match[1] ?? '');
  return reproved.at(-1) ?? after;
}

/** The faults of a produced proof's cited commit against `head`, none when it is the head. */
function headFaults(section: string, head: Head | undefined): string[] {
  const cited = citedCommit(section);
  if (cited === undefined) return ['## Proof\'s "After the fix" line cites no commit: write (green, <short sha>) of the head'];
  if (head === undefined) return [];
  if (head.kind === 'unread') return [`not judged: could not read the head of ${head.label}: ${head.why}`];
  const lower = cited.toLowerCase();
  if (head.sha.toLowerCase().startsWith(lower)) return [];
  const at = head.commits.findIndex((oid) => oid.toLowerCase().startsWith(lower));
  const why = at < 0 ? `${cited} is not a commit of ${head.of}` : `${head.commits.length - 1 - at} commits later`;
  const hint = 'run the reproduction again at the head and add a Re-proved line';
  return [`the proof cites green at ${cited}, but ${head.subject} is ${head.sha.slice(0, 7)} (${why}): ${hint}`];
}

/** The faults of a level A proof that is the repository's evidence: no GIF beside it, `Proved on` level A's. */
function repositoryProofFaults(section: string, hasImage: boolean, lines: boolean): string[] {
  const faults: string[] = [];
  if (hasImage) faults.push("## Proof carries the repository's evidence and a GIF: one proof only, drop the GIF");
  if (!lines) faults.push('## Proof\'s "Evidence" line has no "Before the fix" or "After the fix" line');
  const value = (PROVED_ON.exec(section)?.[1] ?? '').trim();
  if (value.startsWith(LEVEL_A)) faults.push(...provedOnFaults(section));
  else faults.push(`## Proof's "Evidence" line is level A's alone: its "Proved on" line is "${LEVEL_A}"`);
  return faults;
}

/** The faults of a body's `## Proof`, and whether the proof it holds is a produced one. */
function bodyFaults(body: string, head?: Head, proofHooks: readonly string[] = []): { faults: string[]; produced: boolean } {
  const section = proofSection(body);
  if (section === undefined) return { faults: ['no ## Proof section'], produced: false };
  const hasImage = IMAGE.test(section);
  const imageLines = BEFORE_LINE.test(section) && AFTER_LINE.test(section);
  const evidence = EVIDENCE_LINE.exec(section)?.[1];
  if (evidence !== undefined) {
    return { faults: [...repositoryProofFaults(section, hasImage, imageLines), ...evidenceLineFaults(evidence, body), ...headFaults(section, head)], produced: true };
  }
  if (hasImage && imageLines) {
    return { faults: [...provedOnFaults(section), ...skippedLevelAFaults(section, proofHooks, body), ...headFaults(section, head)], produced: true };
  }
  return { faults: notProducedFaults({ section, hasImage, proofHooks, body }), produced: false };
}

/** The faults of a `## Proof` that holds no produced proof: its `GIF not produced` line's, or what is missing. */
function notProducedFaults({ section, hasImage, proofHooks, body }: { section: string; hasImage: boolean; proofHooks: readonly string[]; body: string }): string[] {
  const reasons = notProducedReasons(section);
  if (reasons.length > 0) {
    const whole = reasons.find((reason) => levelsWithoutReason(reason).length === 0);
    if (whole !== undefined) {
      const levelA = proofHooks.length === 0 ? [] : levelAReasonFaults(levelReasons(whole).A ?? '', proofHooks, body);
      return [...levelA, ...reasonFaults(whole)];
    }
    return levelsWithoutReason(reasons[0] ?? '').map((level) => `## Proof's "GIF not produced" line has no reason for level ${level}`);
  }
  if (!hasImage) return ['## Proof has no image and no "GIF not produced - <reason>" line'];
  return ['## Proof\'s image has no "Before the fix" or "After the fix" line'];
}

/** What `omni bug <n>` says when it has no body to check, and how to get one. */
function noBody(issue: IssueNumber): string {
  return (
    'no pull request body to check: make the GIF ' +
    `(omni bug film ${issue} --before <red> --after <green>, then omni proof push --kind bug ${issue} <folder>), ` +
    'write the body with its ## Proof section to a file, ' +
    `and rerun omni bug ${issue} --body-file <file>; ` +
    'with no GIF, ## Proof is the line GIF not produced - <reason> and the pull request opens as a draft'
  );
}

/**
 * The verdict's lines for the proof of issue `issue`'s pull request, none when it carries one.
 * `proofHooks` are the `bug-fix.proof` hooks that apply to the change: with any, a level B or C
 * proof must say why level A was not reached, and a hook that failed still owes its evidence.
 */
export function proofFaults(source: ProofSource, issue: IssueNumber, { proofHooks = [] }: { proofHooks?: readonly string[] } = {}): string[] {
  if (source.kind === 'none') return [noBody(issue)];
  const { faults, produced } = bodyFaults(source.body, source.head, proofHooks);
  if (source.kind === 'pull-request' && faults.length === 0 && !produced && !source.isDraft) {
    return [`the proof was not produced but #${source.pr} is not a draft: gh pr ready ${source.pr} --undo`];
  }
  return faults;
}

const ViewedPullRequestSchema = z.object({
  body: z.string().nullable(),
  isDraft: z.boolean(),
  state: z.string(),
  number: PrNumberSchema,
  headRefOid: z.string().optional(),
  commits: z.array(z.object({ oid: z.string() })).optional(),
});

/**
 * The open pull request whose head is the branch checked out in `root`, read with `gh pr view`.
 * `none` when there is none: no pull request, a closed or merged one, no `gh`, no sign-in, or an
 * answer that is not a pull request.
 */
export function openPullRequest({ root, exec, repo }: { root: string; exec: ExecText; repo?: string | undefined }): ProofSource {
  try {
    const text = exec('gh', ['pr', 'view', '--json', 'body,isDraft,state,number,headRefOid,commits'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const viewed = ViewedPullRequestSchema.safeParse(JSON.parse(text));
    if (!viewed.success || viewed.data.state !== 'OPEN') return { kind: 'none' };
    const { number, headRefOid, commits } = viewed.data;
    const label = `${repo ?? ''}#${number}`;
    const head: Head =
      headRefOid === undefined || headRefOid === ''
        ? { kind: 'unread', label, why: 'gh gave no head commit' }
        : { kind: 'read', sha: headRefOid, commits: (commits ?? []).map((commit) => commit.oid), subject: `#${number}'s head`, of: `#${number}` };
    return { kind: 'pull-request', body: viewed.data.body ?? '', pr: number, isDraft: viewed.data.isDraft, head };
  } catch {
    return { kind: 'none' };
  }
}
