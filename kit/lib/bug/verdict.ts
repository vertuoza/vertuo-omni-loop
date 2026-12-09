/**
 * **A bug fix can be proven** (PRD #556, slice s1).
 *
 * What `omni bug <n>` grades on a fix branch, as one function a test can hold open. A bug fix has no
 * PRD, spec or plan: its whole record is one folder `<paths.delivery>/bugs/<nnnn>-<slug>/` holding
 * `bug.md`, where `<nnnn>` is the issue number zero-padded to four digits. The checks, each failing
 * with one line a person can act on:
 *
 * 1. Exactly one such folder exists for the issue, and it holds `bug.md`.
 * 2. `bug.md` has the five sections — Triage, Reproduction, Fix, Guard, Mutation — none empty. An
 *    optional `## Still open` follows `## Mutation`.
 * 3. Triage names a risk that is one of the four levels.
 * 4. Reproduction has a **File:** line naming a file that exists and that the branch changes, and a
 *    non-empty **Red:** line.
 *    A record with a `## Fixes` section (PRD 1118) is checked by its rows instead
 *    (`kit/lib/bug/fixes.ts`): its reproductions live in the target repositories.
 * 5. A range that changes a law (PRD 1342) has an item ranked high for it in the folder's
 *    `outbox/`, and an account naming it: the lines `laws` gives for the folder.
 * 6. Every commit of the branch carries the trailer `omni sign trailer` prints, unless the config
 *    says `signature: null`.
 * 7. A `## Still open` section (PRD 2739), when there is one, has a follow-up file for each bullet.
 * 8. When given a way to grade it (PRD 2100), the pull request's body carries its proof
 *    (`./proof-body.ts`), one more line per fault. A record with a `## Fixes` section is graded the
 *    same way (PRD 2578): its pull request carries the one proof of a mega bug fix.
 *
 * 9. When given a way to find it (PRD 3606), the reproduction commit, the oldest of the range that adds or
 *    changes the reproduction file, changes test paths only (`./test-paths.ts`); the record's own
 *    folder is not code, and a commit may carry it.
 *
 * It runs no test: the reproduction going green is CI's job.
 */
import { readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize } from 'node:path';
import { fixVerdict, issuePrefix, numberedFolders } from '../fix-verdict.ts';
import { boldField, fixesViolations } from './fixes.ts';
import { stillOpenViolations } from './still-open.ts';
import { isTestPath } from './test-paths.ts';
import type { TestPathSettings } from './test-paths.ts';
import type { FixesConfig } from './fixes.ts';
import type { Commit } from '../fix-verdict.ts';
import type { TrailerSignature } from '../signature.ts';
import type { IssueNumber } from '../ids.ts';

/** What a bug verdict reads of the context: the root, where deliveries live and the signature. */
type BugContext = { root: string; config: FixesConfig & { paths: { delivery: string }; signature: TrailerSignature | null } };

/** The commit that first adds or changes the reproduction file (PRD 3606): its short sha and every path it changes. */
type ReproductionCommit ={ sha: string; paths: readonly string[] };

/** What the reproduction commit is graded with: how to find it, and the test-path settings. */
type ReproductionCheck = { find: (file: string) => ReproductionCommit | undefined; settings: TestPathSettings };

const RECORD = 'bug.md';

/** The sections a record holds, in order. */
export const SECTIONS: readonly string[] = ['Triage', 'Reproduction', 'Fix', 'Guard', 'Mutation'];

/** The risk levels a triage may name. */
export const RISK_LEVELS: readonly string[] = ['critical', 'high', 'medium', 'low'];

/** Where every bug fix's folder lives. */
export function bugRoot(ctx: { config: { paths: { delivery: string } } }): string {
  return `${ctx.config.paths.delivery}/bugs`;
}

/** The record's `## ` sections, as a map from heading to body text (first heading wins). */
export function parseSections(text: string): Map<string, string> {
  const sections = new Map<string, string[]>();
  let current: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    const name = heading?.[1];
    if (name !== undefined && !line.startsWith('###')) {
      current = sections.has(name) ? null : name;
      if (current !== null) sections.set(current, []);
    } else if (/^#\s/.test(line)) {
      current = null;
    } else if (current !== null) {
      sections.get(current)?.push(line);
    }
  }
  return new Map([...sections].map(([name, lines]) => [name, lines.join('\n').trim()]));
}

function isFile(ctx: { root: string }, path: string): boolean {
  try {
    return statSync(join(ctx.root, path)).isFile();
  } catch {
    return false;
  }
}

function triageViolations(record: string, body: string): string[] {
  const risk = boldField(body, 'Risk');
  if (risk === undefined || risk === '') return [`${record}: the Triage has no **Risk:** line.`];
  const level = (risk.split(/[\s—–-]/)[0] ?? '').replace(/[^a-z]/gi, '').toLowerCase();
  if (RISK_LEVELS.includes(level)) return [];
  return [`${record}: the Triage names risk "${risk.split(/\s/)[0]}"; it is one of critical, high, medium or low.`];
}

/** The paths the reproduction commit changes that are production code, one fault each (PRD 3606). */
function reproductionCommitViolations(check: ReproductionCheck | undefined, path: string, record: string): string[] {
  const commit = check?.find(path);
  if (check === undefined || commit === undefined) return [];
  return commit.paths
    .filter((changed) => !changed.startsWith(`${dirname(record)}/`) && !isTestPath(changed, check.settings))
    .map((changed) => `the reproduction commit ${commit.sha} changes ${changed}, which is not a test file: commit the reproduction alone, then the fix`);
}

function reproductionViolations(ctx: { root: string }, record: string, body: string, changed: Set<string> | undefined, check: ReproductionCheck | undefined): string[] {
  const violations: string[] = [];
  const file = boldField(body, 'File');
  if (file === undefined || file === '') {
    violations.push(`${record}: the Reproduction has no **File:** line naming the test or scenario.`);
  } else {
    const path = normalize(file.replace(/^`+|`+$/g, '').trim());
    if (isAbsolute(path) || path.startsWith('..') || !isFile(ctx, path)) {
      violations.push(`${record}: the reproduction ${path} does not exist.`);
    } else if (changed !== undefined && !changed.has(path)) {
      violations.push(`${record}: the reproduction ${path} is not changed on this branch.`);
    } else {
      violations.push(...reproductionCommitViolations(check, path, record));
    }
  }
  const red = boldField(body, 'Red');
  if (red === undefined) violations.push(`${record}: the Reproduction has no **Red:** line.`);
  else if (red === '') violations.push(`${record}: the Reproduction has an empty **Red:** line.`);
  return violations;
}

function sectionViolations(record: string, sections: ReadonlyMap<string, string>): string[] {
  return SECTIONS.flatMap((name) => {
    if (!sections.has(name)) return [`${record}: no "## ${name}" section.`];
    return sections.get(name) === '' ? [`${record}: the "## ${name}" section is empty.`] : [];
  });
}

/**
 * The reproduction's failures. A record with `## Fixes` (PRD 1118) keeps its reproductions in the
 * targets, so its rows are checked instead of a **File:** this branch changes.
 */
function reproductionsViolations(ctx: BugContext, record: string, sections: ReadonlyMap<string, string>, changed: Set<string> | undefined, check: ReproductionCheck | undefined): string[] {
  const fixes = sections.get('Fixes');
  if (fixes !== undefined) return fixesViolations(ctx.config, sections, fixes).map((line) => `${record}: ${line}`);
  const reproduction = sections.get('Reproduction');
  return reproduction ? reproductionViolations(ctx, record, reproduction, changed, check) : [];
}

/** The record's sections, or `undefined` when the file is not there. */
function recordSections(ctx: { root: string }, record: string): ReadonlyMap<string, string> | undefined {
  return isFile(ctx, record) ? parseSections(readFileSync(join(ctx.root, record), 'utf8')) : undefined;
}

function recordViolations(ctx: BugContext, record: string, changed: Set<string> | undefined, issue: IssueNumber, check: ReproductionCheck | undefined): string[] {
  const sections = recordSections(ctx, record);
  if (sections === undefined) return [`${record}: missing.`];
  const triage = sections.get('Triage');
  return [
    ...sectionViolations(record, sections),
    ...(triage ? triageViolations(record, triage) : []),
    ...reproductionsViolations(ctx, record, sections, changed, check),
    ...stillOpenViolations({
      record, body: sections.get('Still open'), source: `bug #${issue}`, deliveryDir: join(ctx.root, ctx.config.paths.delivery),
    }),
  ];
}

/**
 * Grades one issue's bug fix on the working tree, the branch's changed files and its commits when
 * given.
 */
export function bugVerdict({ ctx, issue, changed, commits, laws, proof, reproduction }: {
  ctx: BugContext;
  issue: IssueNumber;
  changed?: Iterable<string> | undefined;
  commits?: readonly Commit[] | undefined;
  /** The changes to a law the range has not answered in the folder (PRD 1342), one line each. */
  laws?: ((folder: string) => string[]) | undefined;
  /** The faults of the pull request's proof (PRD 2100), one line each; a `## Fixes` record's included (PRD 2578). */
  proof?: ((record: { fixes: boolean }) => readonly string[]) | undefined;
  /** PRD 3606: finds the reproduction commit of a file; the commit is refused when it changes a production path. */
  reproduction?: ReproductionCheck | undefined;
}): { ok: boolean; folder: string | null; failures: string[] } {
  const changedSet = changed === undefined ? undefined : new Set([...changed].map((path) => normalize(path)));
  const verdict = fixVerdict({
    ctx, number: issue, commits, root: bugRoot(ctx), prefix: issuePrefix(issue), folders: numberedFolders(ctx, bugRoot(ctx), issuePrefix(issue)),
    grade: (folder) => [...recordViolations(ctx, `${folder}/${RECORD}`, changedSet, issue, reproduction), ...(laws?.(folder) ?? [])],
  });
  const fixes = verdict.folder !== null && recordSections(ctx, `${verdict.folder}/${RECORD}`)?.has('Fixes') === true;
  const failures = proof === undefined ? verdict.failures : [...verdict.failures, ...proof({ fixes })];
  return { ok: failures.length === 0, folder: verdict.folder, failures };
}
