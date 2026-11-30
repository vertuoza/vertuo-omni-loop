// The plan parts merged into one `plan.md` (PRD omni-loop-37), as `omni plan merge <prd> --parts <dir>`
// writes it: the `## Repositories` table (each target's `read at` the commit its planner's checkout
// was read at), every part's slices numbered across the plan, the blockers across repositories (a
// slice that needs a contract waits for the slice that provides it), the waves, and the line
// `planned: sub-sessions` that tells `omni plan check` how the plan was made. Pure: it takes parts
// already read and returns Markdown; reading the folder and writing the file is the command's job.
//
// The waves are computed, never copied from a part: each slice sits in the first wave after all its
// blockers, that holds fewer than `cap` slices (`limits.parallelSteps`, the agent cap), and in which
// no slice of its repository shares its territory. A part's questions are returned for the lead to
// print; they are settled in the exchange, not in the plan.
import type { PrdNumber, ProductPrdId } from '../ids.ts';
import { sharedGround } from '../inbox/territory.ts';
import type { PartSlice, PlanPart } from './plan-part.ts';

/** How a merge names repositories and which one is the plan repository itself. */
export type MergeOptions = {
  prd: PrdNumber | ProductPrdId;
  /** The plan's title, after `# Plan: `. */
  title: string;
  /** At most this many slices in one wave: `limits.parallelSteps`. */
  cap: number;
  /** `short` writes `name` in the `repo` column (a plan repository's own PRD), `slug` writes `owner/name` (a product PRD). */
  names: 'short' | 'slug';
  /** The plan repository's own `owner/name`, whose `## Repositories` row reads `—`; `null` when it holds no slice. */
  planSlug: string | null;
};

/** A question a part asks the lead, with the repository that asks it. */
export type PartQuestion = { repo: string; contract: string | null; question: string };

/** The merged plan: its Markdown, its slice count, its waves and the parts' questions. */
export type MergedPlan = { markdown: string; slices: number; waves: number[]; questions: PartQuestion[] };

/** The line a plan made with planning sub-sessions carries. */
export const PLANNED_LINE = 'planned: sub-sessions';

type Merged = { id: string; repo: string; slice: PartSlice; blockedBy: string[]; wave: number };

function shortName(slug: string): string {
  return slug.slice(slug.indexOf('/') + 1);
}

type Global = (repo: string, local: string) => string;

/** A reader of each slice's plan-wide id (`s1`… in part order), by its repository and its id in its part. */
function planIds(parts: readonly PlanPart[]): Global {
  const idOf = new Map<string, string>();
  let next = 1;
  for (const part of parts) for (const slice of part.slices) idOf.set(`${part.repo}#${slice.id}`, `s${String(next++)}`);
  return (repo, local) => idOf.get(`${repo}#${local}`) ?? local;
}

/** Each contract with the repository and the plan-wide id of the slice that provides it. */
function providers(parts: readonly PlanPart[], global: Global): Map<string, { repo: string; id: string }> {
  const provider = new Map<string, { repo: string; id: string }>();
  for (const part of parts) {
    for (const { contract, slice } of part.provides) {
      const already = provider.get(contract);
      if (already !== undefined) throw new Error(`contract "${contract}" is provided by both ${already.repo} and ${part.repo}`);
      provider.set(contract, { repo: part.repo, id: global(part.repo, slice) });
    }
  }
  return provider;
}

/** Each slice of every part with its plan-wide id, its blockers mapped, and the provider of each contract it needs. */
function numbered(parts: readonly PlanPart[]): Merged[] {
  const global = planIds(parts);
  const provider = providers(parts, global);
  return parts.flatMap((part) =>
    part.slices.map((slice) => {
      const id = global(part.repo, slice.id);
      const needed = part.needs
        .filter((need) => need.slice === slice.id)
        .map((need) => {
          const from = provider.get(need.contract);
          if (from === undefined) throw new Error(`${part.repo} ${slice.id} needs contract "${need.contract}", which no part provides`);
          return from.id;
        });
      const blockers = [...slice.blockedBy.map((local) => global(part.repo, local)), ...needed].filter((blocker) => blocker !== id);
      return { id, repo: part.repo, slice, blockedBy: [...new Set(blockers)], wave: 0 };
    }),
  );
}

/** The slices in an order where each comes after its blockers, the plan's order kept otherwise. */
function ordered(slices: readonly Merged[]): Merged[] {
  const done = new Set<string>();
  const out: Merged[] = [];
  let left = [...slices];
  while (left.length > 0) {
    const ready = left.filter((slice) => slice.blockedBy.every((blocker) => done.has(blocker)));
    if (ready.length === 0) throw new Error(`the blockers form a cycle: ${left.map((slice) => `${slice.id} (${slice.repo} ${slice.slice.id})`).join(', ')}`);
    const first = ready[0] as Merged;
    out.push(first);
    done.add(first.id);
    left = left.filter((slice) => slice !== first);
  }
  return out;
}

/** Each slice's wave: after its blockers, within the cap, never beside a slice of its repository on shared ground. */
function placeWaves(slices: readonly Merged[], cap: number): void {
  const waveOf = new Map<string, number>();
  const byWave = new Map<number, Merged[]>();
  for (const slice of ordered(slices)) {
    let wave = 1 + Math.max(0, ...slice.blockedBy.map((blocker) => waveOf.get(blocker) ?? 0));
    for (;;) {
      const members = byWave.get(wave) ?? [];
      const clash = members.some((other) => other.repo === slice.repo && sharedGround(other.slice, slice.slice).length > 0);
      if (members.length < cap && !clash) break;
      wave += 1;
    }
    slice.wave = wave;
    waveOf.set(slice.id, wave);
    byWave.set(wave, [...(byWave.get(wave) ?? []), slice]);
  }
}

/**
 * Merges `parts` (each repository once, all of PRD `prd`) into one plan. Throws, naming the part, when
 * one belongs to another PRD, a repository is given twice, a contract is provided twice or needed and
 * provided by none, or the blockers form a cycle.
 */
export function mergeParts(parts: readonly PlanPart[], options: MergeOptions): MergedPlan {
  if (!Number.isInteger(options.cap) || options.cap < 1) throw new RangeError(`the cap must be a positive integer, not ${String(options.cap)}`);
  if (parts.length === 0) throw new Error('there is no part to merge');
  const seen = new Set<string>();
  for (const part of parts) {
    if (part.prd !== options.prd) throw new Error(`${part.repo}: its part is PRD ${String(part.prd)}, not PRD ${String(options.prd)}`);
    if (seen.has(part.repo)) throw new Error(`${part.repo}: its part was given twice`);
    seen.add(part.repo);
  }
  const slices = numbered(parts);
  placeWaves(slices, options.cap);

  const name = (repo: string) => (options.names === 'short' ? shortName(repo) : repo);
  const code = (value: string) => `\`${value}\``;
  const waves = [...new Set(slices.map((slice) => slice.wave))].sort((a, b) => a - b);
  const lines = [
    `# Plan: ${options.title}`,
    '',
    `PRD ${String(options.prd)}, its spec beside this plan (\`spec.md\`). Each repository was planned in its own planning sub-session, inside its checkout, and its part merged here by \`omni plan merge\`.`,
    '',
    PLANNED_LINE,
    '',
    '## Repositories',
    '',
    '| repo | role | read at | knowledge |',
    '| --- | --- | --- | --- |',
    ...parts.map((part) => `| ${name(part.repo)} | ${part.role} | ${part.repo === options.planSlug ? '—' : part.readAt} | ${part.knowledge} |`),
    '',
    '## Slices',
    '',
    '| id | repo | slice | territory | blocked by | wave | tier |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...slices.map(
      ({ id, repo, slice, blockedBy, wave }) =>
        `| ${id} | ${name(repo)} | ${slice.title} | ${slice.territory.map(code).join(' ')} | ${blockedBy.length === 0 ? '—' : blockedBy.join(', ')} | ${String(wave)} | ${slice.tier ?? '—'} |`,
    ),
    '',
    `Waves hold at most ${String(options.cap)} slice(s) (\`limits.parallelSteps\`).`,
    '',
  ];
  const conventions = parts.flatMap((part) => part.conventions.map((row) => `| ${name(part.repo)} | ${row.layer} | ${row.name} | ${row.source} |`));
  if (conventions.length > 0) lines.push('## Conventions', '', '| repo | layer | name | source |', '|---|---|---|---|', ...conventions, '');
  lines.push('## Per slice: done when', '');
  for (const { id, slice } of slices) {
    lines.push(`### ${id}`, '', `- rules: ${slice.rules}`, ...slice.tests.map((test) => `- test: ${test}`), ...slice.doneWhen.map((line) => `- ${line}`), '');
  }
  const questions = parts.flatMap((part) => part.questions.map(({ contract, question }) => ({ repo: part.repo, contract, question })));
  return { markdown: lines.join('\n'), slices: slices.length, waves, questions };
}
