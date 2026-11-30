// The plan grading `omni plan check <prd>` prints, as a pure function of a plan's Markdown and the
// repository's config (PRD 675): no file read, no print, no exit code. The omni-loop App grades a
// phase-0 PR's plan with it, and the command calls it.
//
// It runs `parsePlanSlices`, `sameWaveCollisions` and `collisionRows` (`./territory.ts`) over the
// slice table, then three checks that module does not carry: every `blocked by` id must name a slice
// in this same plan, no slice may be blocked by one in its own wave or a later one, and no id may be
// used twice. In a plan repository (a config with a `plan` section, PRD 549) each slice names the
// repository it lands in, in a `repo` column, and a `## Repositories` table records each one: this
// grades both, every refusal naming its field first, and gives the collision matrix per repository.
// Outside one, either table is refused. There a target's reach is graded too (PRD 1162): no slice may
// land in a `readOnly` target, and no slice in a target may be blocked by one in a target it `consumes`.
//
// A plan may deliver its PRD in several landings: a `landing` column puts each slice in one, and a
// `## Landings` table may name each landing and say what must be true before it is merged. Waves
// are counted within a landing, a slice is never blocked by a slice of another landing (the landing
// order carries that), and landing numbers run from 1 with no gap. A plan with no `landing` column
// has one landing and grades as it always did.
//
// A `tier` column (PRD 1934) advises the model tier each slice runs on: a cell names `deep`, `build`
// or `light`, or is blank or an em dash; any other value is refused, naming the slice and the value.
// A plan with no `tier` column grades as it always did.
//
// Then the `rules.plan` of the repository's flow (PRD 1089, `../flow/plan-rules.ts`): per area,
// `slice.alone`, `slice.maxFiles`, `wave: first`, `blocks: all` and `landing: alone`, and a slice
// meeting two `merge` methods or two `replace` hooks. `landings.alone` patterns read as an area that
// lands alone: a slice touching a path one of them matches touches nothing else, and a landing
// holding such a slice holds only such slices, so a migration reaches the default branch in a pull
// request of its own. With no `flow` and no `landings.alone`, nothing more is refused.
//
// In a plan repository (PRD 1089, s6) each repository's rows are graded together, against that
// repository's flow: the plan repository's own for its rows, a target's imported copy
// (`targets`, read by `../plan-repo/copy-flow.ts`) for that target's rows, and the kit's defaults for a
// target with no copied flow. So the same path meets different rules in two repositories, and a rule
// across slices (`wave: first`, `blocks: all`, `landing: alone`) reads the slices of one repository.
//
// Last, each slice's `contract` cell (PRD 1870): wherever it sits, `none` beside a kind is refused.
// The repository that receives the slice asks for the rest: outside a plan repository, the config's
// own `contracts`; in one, each target's copied `contracts` (`targets`), never the plan repository's.
// Where it asks (`declare` on), a slice that declares nothing is refused, and so is a word outside its
// `kinds`. A target whose copy asks nothing, or that has no readable copy, is checked for form alone.
//
// A declared kind must also show on the PRD's before/after page (`beforeAfter`, the page's HTML, or
// `null` when the folder has none): where the receiving repository asks, each kind a slice declares
// needs a block marked `data-contract="<kind>"` there, and one missing is refused naming the slice
// and the kind. A caller that gives no page (`undefined`) grades the plan's Markdown alone.
//
// A plan made with sub-sessions (its header says `planned: sub-sessions`, PRD omni-loop-37) has its
// slices' `- rules:` lines graded too (`./plan-rules.ts`), against each repository's rule book
// (`rules`); a repository whose book is not given has its lines checked for their form alone. A plan
// without that line is graded as it always was.
import { planRuleViolations } from '../flow/plan-rules.ts';
import { resolveFlow } from '../flow/resolve.ts';
import { NO_FLOW } from '../plan-repo/copy-flow.ts';
import type { FlowConfig, TargetFlow } from '../plan-repo/copy-flow.ts';
import { defined, messageOf } from '../narrow.ts';
import type { Config, Slice } from '../types.ts';
import { rulesViolations, type RuleBooks } from './plan-rules.ts';
import { collisionRows, parsePlanLandings, parsePlanRepositories, parsePlanSlices, sameWaveCollisions, unknownTiers } from './territory.ts';
import type { Collision, PlanLanding, PlanRepository } from './territory.ts';

/** What the grading reads of a config: its `plan` section, when it is a plan repository, its slug,
 * the paths that land alone, its flow (`pr` for the flow's aliases), its generated outputs
 * (PRD 1138), whose ground keeps no two slices apart, and whether its plans declare their contracts,
 * with its own kinds (PRD 1870). */
export type GradeConfig = Pick<Config, 'plan' | 'repo' | 'landings' | 'flow' | 'pr' | 'generated' | 'contracts'>;

/** One repository's collision matrix: `repo` is `null` for an ordinary plan. */
export type CollisionMatrix = { repo: string | null; rows: ReturnType<typeof collisionRows> };

/** One landing of a plan, as the grading reads it: its number, its name (`landing-<n>` when the
 * plan has no `## Landings` row for it), what must be true before it is merged (`null` when nothing
 * says), the ids of its slices in plan order, and its waves. */
export type GradedLanding = { landing: number; name: string; mergeWhen: string | null; slices: string[]; waves: (number | null)[] };

/** A plan's grading, as `gradePlan` returns it. */
export type PlanGrade = {
  slices: Slice[];
  repositories: PlanRepository[];
  /** Every landing in order: one, landing 1, for a plan with no `landing` column. */
  landings: GradedLanding[];
  waves: (number | null)[];
  multi: boolean;
  collisions: (Collision & { wave: number | null | undefined })[];
  matrices: CollisionMatrix[];
  violations: string[];
  parseError: string | null;
};

type Owners = Map<string, string[]>;

/** A full 40-character commit, as a target's `read at` must be. */
const COMMIT = /^[0-9a-f]{40}$/;
/** The plan repository's own `read at`: nothing, an em dash. */
const NO_COMMIT = /^[—–-]$/;

/** Every id used by more than one slice row, each reported once. */
function duplicateIds(slices: readonly Slice[]): string[] {
  const counts = new Map<string, number>();
  for (const slice of slices) counts.set(slice.id, (counts.get(slice.id) ?? 0) + 1);
  return [...counts.entries()].filter(([, count]) => count > 1).map(([id]) => id);
}

/** Every `blocked by` violation: an id naming no slice in this plan, a blocker in another landing,
 * or a blocker in the same wave or a later one than the slice it blocks. A blocker may sit in another
 * repository. */
function blockedByViolations(slices: readonly Slice[]): string[] {
  const waveOf = new Map(slices.map((slice) => [slice.id, slice.wave]));
  const landingOf = new Map(slices.map((slice) => [slice.id, slice.landing]));
  const violations: string[] = [];
  for (const slice of slices) {
    for (const blocker of slice.blockedBy) {
      if (!waveOf.has(blocker)) {
        violations.push(`${slice.id} is blocked by "${blocker}", which names no slice in this plan.`);
        continue;
      }
      const blockerLanding = landingOf.get(blocker);
      if (blockerLanding !== slice.landing) {
        violations.push(
          `blocked by: ${slice.id} (landing ${slice.landing}) is blocked by ${blocker} (landing ${blockerLanding}) — a landing waits for the one before it by its order alone, never by a blocker.`,
        );
        continue;
      }
      const blockerWave = waveOf.get(blocker);
      // `Number` keeps JavaScript's comparison: a `null` wave reads as 0, an unreadable one as NaN.
      if (Number(blockerWave) >= Number(slice.wave)) {
        violations.push(
          `${slice.id} (wave ${slice.wave}) is blocked by ${blocker} (wave ${blockerWave}) — a blocker must sit in an earlier wave.`,
        );
      }
    }
  }
  return violations;
}

/** A landing number a plan may use: a whole number from 1. */
function isLandingNumber(value: number): boolean {
  return Number.isInteger(value) && value >= 1;
}

/** A landing's name: one kebab-case word or more, as a branch and a title carry it. */
const LANDING_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** What a plan gets wrong about its landings, each line naming its field first: a `landing` cell
 * that is no whole number from 1, a gap in the numbers, and a `## Landings` table that does not name
 * exactly the landings the slice table uses. */
function landingViolations(slices: readonly Slice[], rows: readonly PlanLanding[]): string[] {
  const used = [...new Set(slices.map((slice) => slice.landing).filter(isLandingNumber))].sort((a, b) => a - b);
  return [
    ...slices
      .filter((slice) => !isLandingNumber(slice.landing))
      .map((slice) => `landing: ${slice.id} reads "${slice.landing}", not a whole number from 1.`),
    ...gapViolations(used),
    ...(rows.length === 0 ? [] : landingTableViolations(rows, used)),
  ];
}

/** Each landing number missing below the highest one the slice table uses. */
function gapViolations(used: readonly number[]): string[] {
  const missing = Array.from({ length: used.at(-1) ?? 0 }, (_, index) => index + 1).filter((landing) => !used.includes(landing));
  return missing.map((landing) => `landing: no slice sits in landing ${landing} — landings run from 1 with no gap, and this plan uses ${used.join(', ')}.`);
}

/** What a `## Landings` table gets wrong against the landings the slice table uses. */
function landingTableViolations(rows: readonly PlanLanding[], used: readonly number[]): string[] {
  const violations: string[] = [];
  const seen = new Set<number>();
  for (const row of rows) {
    if (!isLandingNumber(row.landing)) {
      violations.push(`## Landings: a row reads "${row.landing}", not a whole number from 1.`);
      continue;
    }
    if (seen.has(row.landing)) violations.push(`## Landings: landing ${row.landing} has more than one row.`);
    seen.add(row.landing);
    if (!used.includes(row.landing)) violations.push(`## Landings: landing ${row.landing} has a row and holds no slice.`);
    if (!LANDING_NAME.test(row.name)) violations.push(`## Landings: landing ${row.landing} is named "${row.name}", not one kebab-case name.`);
  }
  return [...violations, ...used.filter((landing) => !seen.has(landing)).map((landing) => `## Landings: landing ${landing} holds slices and has no row.`)];
}

/** The distinct waves of `slices`, in order. */
function wavesOf(slices: readonly Slice[]): (number | null)[] {
  return [...new Set(slices.map((slice) => slice.wave))].sort((a, b) => Number(a) - Number(b));
}

/** Every landing the slice table uses, in order, with its row's name and merge condition. Exported
 * for the board, which reads a plan's landings without grading it. */
export function gradedLandings(slices: readonly Slice[], rows: readonly PlanLanding[]): GradedLanding[] {
  const numbers = [...new Set(slices.map((slice) => slice.landing))].sort((a, b) => a - b);
  return numbers.map((landing) => {
    const row = rows.find((candidate) => candidate.landing === landing);
    const members = slices.filter((slice) => slice.landing === landing);
    return {
      landing,
      name: row?.name || `landing-${landing}`,
      mergeWhen: row?.mergeWhen || null,
      slices: members.map((slice) => slice.id),
      waves: wavesOf(members),
    };
  });
}

/**
 * The flow's plan rules in a plan repository: each repository's rows against its own flow (see the
 * module note), every line naming the repository after its field. A target whose copied flow cannot
 * be read is refused once, and its rows meet the kit's defaults.
 */
function repositoryFlowViolations(
  slices: readonly Slice[],
  { config, targets }: { config: GradeConfig; targets: ReadonlyMap<string, TargetFlow> },
): string[] {
  const planName = config.repo.slug === null ? null : shortName(config.repo.slug);
  return [...byRepository(slices)].flatMap(([repo, group]) => {
    const found = repo === null ? undefined : targets.get(repo);
    const unreadable = found !== undefined && !found.ok ? [`flow: ${repo}'s imported flow at ${found.file} cannot be read — ${found.reason}`] : [];
    const own: FlowConfig = repo === planName ? config : found?.ok ? found.config : NO_FLOW;
    const named = planRuleViolations(group, resolveFlow(own)).map((line) => line.replace(/^(\w+): /, `$1 (${repo}): `));
    return [...unreadable, ...named];
  });
}

/** The part of an `owner/name` slug after the `/`: the name a plan's `repo` column uses. */
function shortName(slug: string): string {
  return slug.slice(slug.indexOf('/') + 1);
}

/**
 * What a plan repository's plan gets wrong about its repositories, each line naming its field
 * first. `planSlug` is the plan repository's own slug, `targets` its config's `plan.targets`.
 */
function repositoryViolations(
  slices: readonly Slice[],
  repositories: readonly PlanRepository[],
  { planSlug, targets }: { planSlug: string; targets: readonly { repo: string }[] },
): string[] {
  if (slices.every((slice) => slice.repo === null)) {
    return ['repo: the slice table has no repo column — in a plan repository each slice names the repository it lands in.'];
  }
  const owners = ownersByShortName([...targets.map((target) => target.repo), planSlug]);
  return [
    ...shortNameClashes(owners),
    ...unknownRepoViolations(slices, owners),
    ...missingRowViolations(slices, repositories, owners),
    ...repositoryRowViolations(slices, repositories, { owners, planName: shortName(planSlug) }),
  ];
}

/** Each short name, with the slugs that share it. */
function ownersByShortName(slugs: readonly string[]): Owners {
  const owners: Owners = new Map();
  for (const slug of slugs) {
    const name = shortName(slug);
    owners.set(name, [...(owners.get(name) ?? []), slug]);
  }
  return owners;
}

function shortNameClashes(owners: Owners): string[] {
  return [...owners]
    .filter(([, slugs]) => slugs.length > 1)
    .map(([name, slugs]) => `repo: "${name}" is the short name of ${slugs.join(' and ')} — a slice could not say which.`);
}

function unknownRepoViolations(slices: readonly Slice[], owners: Owners): string[] {
  return slices
    .filter((slice) => slice.repo === null || !owners.has(slice.repo))
    .map(
      (slice) =>
        `repo: ${slice.id} names "${slice.repo}", which is neither a target nor this plan repository (${[...owners.keys()].join(', ')}).`,
    );
}

function missingRowViolations(slices: readonly Slice[], repositories: readonly PlanRepository[], owners: Owners): string[] {
  const rows = new Set(repositories.map((row) => row.repo));
  const named = new Set(slices.map((slice) => slice.repo).filter((name): name is string => name !== null && owners.has(name)));
  return [...named].filter((repo) => !rows.has(repo)).map((repo) => `## Repositories: ${repo} holds slices and has no row.`);
}

function repositoryRowViolations(
  slices: readonly Slice[],
  repositories: readonly PlanRepository[],
  { owners, planName }: { owners: Owners; planName: string },
): string[] {
  const violations: string[] = [];
  for (const row of repositories) {
    const violation = rowViolation(row, slices, { owners, planName });
    if (violation) violations.push(violation);
  }
  return violations;
}

/** One `## Repositories` row's fault, or null. */
function rowViolation(
  row: PlanRepository,
  slices: readonly Slice[],
  { owners, planName }: { owners: Owners; planName: string },
): string | null {
  if (!slices.some((slice) => slice.repo === row.repo)) {
    return `## Repositories: the row ${row.repo} names no slice's repository.`;
  }
  if (row.repo === planName) {
    return NO_COMMIT.test(row.readAt) ? null : `read at: ${row.repo} is the plan repository and reads "${row.readAt}", not —.`;
  }
  if (owners.has(row.repo) && !COMMIT.test(row.readAt)) {
    return `read at: ${row.repo} reads "${row.readAt}", not the full 40-character commit its clone was read at.`;
  }
  return null;
}

/** A target as the PRD 1162 rules read it: its slug, whether it is read-only, what it consumes. */
type TargetReach = { repo: string; readOnly?: boolean | undefined; consumes?: string[] | undefined };

/**
 * What a plan repository's plan gets wrong about its targets' reach (PRD 1162), each line naming its
 * field first: a slice landing in a `readOnly` target, and a slice in a consumer target blocked by a
 * slice in a target it `consumes` — the consumer installs what the provider publishes from its
 * default branch, so that change cannot reach it before it merges and is an earlier PRD of its own.
 */
function targetReachViolations(slices: readonly Slice[], targets: readonly TargetReach[]): string[] {
  const readOnly = new Set(targets.filter((target) => target.readOnly === true).map((target) => shortName(target.repo)));
  const consumes = new Map(targets.map((target) => [shortName(target.repo), new Set(target.consumes ?? [])]));
  const repoOf = new Map(slices.map((slice) => [slice.id, slice.repo]));
  const violations = slices
    .filter((slice) => slice.repo !== null && readOnly.has(slice.repo))
    .map((slice) => `readOnly: ${slice.id} lands in ${slice.repo}, a read-only target — no slice may name it.`);
  for (const slice of slices) {
    const provided = slice.repo === null ? undefined : consumes.get(slice.repo);
    for (const blocker of slice.blockedBy) {
      const provider = repoOf.get(blocker);
      if (provider === undefined || provider === null || provided?.has(provider) !== true) continue;
      violations.push(
        `consumes: ${slice.id} (${slice.repo}) is blocked by ${blocker} (${provider}), and ${slice.repo} consumes ${provider} — ${slice.repo} installs what ${provider} publishes from its default branch, so the change it waits on is an earlier PRD of its own.`,
      );
    }
  }
  return violations;
}

/**
 * The `contracts` of the repository that receives `slice` when it asks for the declaration, `null`
 * when it asks nothing (see the module note).
 */
function contractAsk(
  slice: Slice,
  { config, multi, targets }: { config: GradeConfig; multi: boolean; targets: ReadonlyMap<string, TargetFlow> },
): { kinds: readonly string[] } | null {
  if (config.plan === undefined) return config.contracts.declare ? config.contracts : null;
  const found = multi && slice.repo !== null ? targets.get(slice.repo) : undefined;
  return found?.ok === true && found.config.contracts.declare ? found.config.contracts : null;
}

/**
 * What a slice's `contract` cell gets wrong (PRD 1870), each line naming the slice, then its field.
 * `asks` is the receiving repository's `contracts` when it asks for the declaration, `null` when it
 * asks nothing: then the cell is checked for its form alone, `none` beside a kind.
 */
function contractViolations(slice: Slice, asks: { kinds: readonly string[] } | null): string[] {
  const { contract } = slice;
  const words = contract === null || contract === 'none' ? [] : contract.kinds;
  const beside = words.includes('none') ? [`${slice.id}: contract: "none" beside a kind — one or the other`] : [];
  if (asks === null) return beside;
  const choices = `${asks.kinds.join(', ')} or none`;
  if (contract === null) return [`${slice.id}: contract: declares nothing — ${choices}`];
  const strangers = words.filter((word) => word !== 'none' && !asks.kinds.includes(word));
  return [...strangers.map((word) => `${slice.id}: contract: "${word}" is no kind of this repository — ${choices}`), ...beside];
}

/**
 * The kinds `slice` declares that `page`, the PRD's before/after page, does not carry as a
 * `data-contract="<kind>"` block, each a line naming the slice and the kind; `page` is `null` when
 * the folder has no page, and then every declared kind is missing. Nothing where the receiving
 * repository asks nothing (`asks` is `null`), as `contractViolations` reads it.
 */
function contractPageViolations(slice: Slice, asks: { kinds: readonly string[] } | null, page: string | null): string[] {
  const { contract } = slice;
  if (asks === null || contract === null || contract === 'none') return [];
  return contract.kinds
    .filter((kind) => kind !== 'none' && (page === null || !carriesContractBlock(page, kind)))
    .map((kind) =>
      page === null
        ? `${slice.id}: contract: ${kind} — the folder has no before-after.html to carry its data-contract="${kind}" block`
        : `${slice.id}: contract: ${kind} — before-after.html has no data-contract="${kind}" block`,
    );
}

/** Whether `page` marks a block with `data-contract="<kind>"` (single or double quotes). */
function carriesContractBlock(page: string, kind: string): boolean {
  return page.includes(`data-contract="${kind}"`) || page.includes(`data-contract='${kind}'`);
}

/** What an ordinary repository's plan may not carry: either table of a plan repository. */
function notPlanRepositoryViolations(slices: readonly Slice[], repositories: readonly PlanRepository[]): string[] {
  const violations: string[] = [];
  if (slices.some((slice) => slice.repo !== null)) violations.push('repo: a repo column needs a plan repository.');
  if (repositories.length > 0) violations.push('## Repositories: a Repositories table needs a plan repository.');
  return violations;
}

/** The slices grouped by repository, in the order each repository first appears. */
function byRepository(slices: readonly Slice[]): Map<string | null, Slice[]> {
  const groups = new Map<string | null, Slice[]>();
  for (const slice of slices) groups.set(slice.repo, [...(groups.get(slice.repo) ?? []), slice]);
  return groups;
}

/**
 * Grades one plan. Returns `{ slices, repositories, landings, waves, multi, collisions, matrices, violations,
 * parseError }`: `parseError` is `null`, or the reason the slice table could not be read, which is
 * then the only violation. Never throws on a plan's content.
 *
 * @param {string} markdown   the plan's `plan.md`
 * @param {{ config: object, targets?: Map, beforeAfter?: string | null }} options   the parsed config
 *   (`plan`, `repo.slug`, `landings.alone` and `flow` are read), in a plan repository each target's
 *   copied flow by its short name (`targetFlows`): a target absent from it meets the kit's defaults,
 *   and the PRD's `before-after.html` (`null` when the folder has none), whose `data-contract`
 *   blocks each declared kind must have where the repository asks; left out, the page is not graded;
 *   and each repository's rule book (`rules`), for a plan made with sub-sessions
 */
export function gradePlan(
  markdown: string,
  {
    config,
    targets = new Map(),
    beforeAfter,
    rules,
  }: { config: GradeConfig; targets?: ReadonlyMap<string, TargetFlow>; beforeAfter?: string | null; rules?: RuleBooks },
): PlanGrade {
  let slices: Slice[];
  try {
    slices = parsePlanSlices(markdown);
  } catch (error) {
    return {
      slices: [],
      repositories: [],
      landings: [],
      waves: [],
      multi: false,
      collisions: [],
      matrices: [],
      violations: [messageOf(error)],
      parseError: messageOf(error),
    };
  }
  const repositories = parsePlanRepositories(markdown);
  const landingRows = parsePlanLandings(markdown);
  const planSection = config.plan ?? null;
  const multi = planSection !== null && slices.some((slice) => slice.repo !== null);
  const repoOf = new Map(slices.map((slice) => [slice.id, slice.repo]));
  // The config's generated outputs are this repository's: a target's slices meet none of them.
  const generated = multi ? [] : (config.generated ?? []);
  const collisions = sameWaveCollisions(slices, generated);
  const landings = gradedLandings(slices, landingRows);
  const ofLanding = (id: string) => (landings.length > 1 ? ` of landing ${slices.find((slice) => slice.id === id)?.landing}` : '');

  const violations = [
    ...(planSection === null
      ? notPlanRepositoryViolations(slices, repositories)
      : repositoryViolations(slices, repositories, { planSlug: defined(config.repo.slug, "the plan repository's repo.slug"), targets: planSection.targets })), // a plan repository with no repo.slug throws here, as it always has (PRD 725 outbox item s10-01-plan-repo-without-slug-still-crashes)
    ...(multi ? targetReachViolations(slices, planSection.targets) : []),
    ...duplicateIds(slices).map((id) => `id "${id}" is used by more than one slice row.`),
    ...landingViolations(slices, landingRows),
    ...unknownTiers(markdown).map(({ slice, value }) => `tier: ${slice} reads "${value}", not deep, build, light, a blank or —.`),
    ...(multi ? repositoryFlowViolations(slices, { config, targets }) : planRuleViolations(slices, resolveFlow(config))),
    ...blockedByViolations(slices),
    ...rulesViolations(markdown, slices, rules),
    ...slices.flatMap((slice) => {
      const asks = contractAsk(slice, { config, multi, targets });
      return [...contractViolations(slice, asks), ...(beforeAfter === undefined ? [] : contractPageViolations(slice, asks, beforeAfter))];
    }),
    ...collisions.map(
      (collision) =>
        `${collision.left} and ${collision.right} share ${collision.shared.join(', ')} and both sit in wave ${collision.wave}${ofLanding(collision.left)}${multi ? ` of ${repoOf.get(collision.left)}` : ''} — two slices in one wave may never share territory.`,
    ),
  ];

  const waves = wavesOf(slices);
  const matrices = multi
    ? [...byRepository(slices)].map(([repo, group]) => ({ repo, rows: collisionRows(group) }))
    : [{ repo: null, rows: collisionRows(slices, generated) }];
  return { slices, repositories, landings, waves, multi, collisions, matrices, violations, parseError: null };
}
