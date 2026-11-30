// A planning sub-session's plan part (PRD omni-loop-37): what `/omni:plan --only <owner/repo> --brief
// <file>` writes in the lead's scratch folder before it ends, one per target repository, and what
// `omni plan merge` assembles into one `plan.md` (`./plan-merge.ts`). A part holds that repository's
// slices (territory as real paths, tests, done-when, tier, blockers within the repository and the
// rules line), its rows of the spec's `## Conventions`, the contracts it provides and needs from the
// other repositories, and its questions for the lead. It follows the sub-session result file
// (`./result.ts`): written checked against the schema, read back as the part, `missing` or `invalid`
// with why.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { PrdNumberSchema, ProductPrdIdSchema, SliceIdSchema } from '../ids.ts';
import type { SliceId } from '../ids.ts';
import { messageOf } from '../narrow.ts';

/** The part file's name, in the folder the lead gives each planning sub-session. */
export const PLAN_PART_FILE = 'part.json';

/** The rules line of a slice in a repository with no ADR and no law. */
export const NO_RULES = 'none in this repository';

const RepoSchema = z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'repo must be owner/name');
const text = z.string().trim().min(1);
/** A contract's name, as the spec's contracts name it: one word or more, no `|` (it lands in a table). */
const ContractSchema = z.string().trim().min(1).regex(/^[^|\n]+$/, 'a contract name holds no | and no line break');

const PartSliceSchema = z
  .object({
    id: SliceIdSchema,
    title: text.regex(/^[^|\n]+$/, 'a slice title holds no | and no line break'),
    territory: z.array(text.regex(/^[^`|\s]+$/, 'a territory entry is one path, with no backtick, | or space')).min(1),
    tests: z.array(text),
    doneWhen: z.array(text).min(1),
    tier: z.enum(['deep', 'build', 'light']).nullable(),
    blockedBy: z.array(SliceIdSchema),
    rules: text,
  })
  .strict();

const ConventionSchema = z.object({ layer: text, name: text, source: text }).strict();

type Fault = { path: (string | number)[]; message: string };
type Shape = {
  slices: readonly { id: SliceId; blockedBy: readonly SliceId[] }[];
  provides: readonly { contract: string; slice: SliceId }[];
  needs: readonly { slice: SliceId }[];
};

/** A slice id used twice. */
function duplicateFaults(ids: readonly string[]): Fault[] {
  return ids.flatMap((id, index) => (ids.indexOf(id) === index ? [] : [{ path: ['slices', index, 'id'], message: `${id} is used by more than one slice` }]));
}

/** A blocker naming itself or no slice of the part. */
function blockerFaults(slices: Shape['slices'], known: ReadonlySet<string>): Fault[] {
  return slices.flatMap((slice, index) =>
    slice.blockedBy.flatMap((blocker) => {
      if (blocker === slice.id) return [{ path: ['slices', index, 'blockedBy'], message: `${slice.id} is blocked by itself` }];
      return known.has(blocker) ? [] : [{ path: ['slices', index, 'blockedBy'], message: `${blocker} names no slice of this part` }];
    }),
  );
}

/** A contract provided or needed by no slice of the part, and a contract provided twice. */
function contractFaults({ provides, needs }: Shape, known: ReadonlySet<string>): Fault[] {
  const unknown = (field: 'provides' | 'needs', rows: Shape['needs']): Fault[] =>
    rows.flatMap(({ slice }, index) => (known.has(slice) ? [] : [{ path: [field, index, 'slice'], message: `${slice} names no slice of this part` }]));
  const contracts = provides.map(({ contract }) => contract);
  const twice = [...new Set(contracts.filter((contract, index) => contracts.indexOf(contract) !== index))];
  return [...unknown('provides', provides), ...unknown('needs', needs), ...twice.map((contract) => ({ path: ['provides'], message: `${contract} is provided more than once` }))];
}

/** What a part gets wrong across its fields, which the schema of each field cannot see. */
function partFaults(part: Shape): Fault[] {
  const ids = part.slices.map((slice) => slice.id);
  const known = new Set(ids);
  return [...duplicateFaults(ids), ...blockerFaults(part.slices, known), ...contractFaults(part, known)];
}

const PlanPartSchema = z
  .object({
    prd: z.union([PrdNumberSchema, ProductPrdIdSchema]),
    repo: RepoSchema,
    role: text,
    readAt: z.string().regex(/^[0-9a-f]{40}$/, 'readAt must be the full 40-character commit the checkout was read at'),
    knowledge: z.enum(['own', 'imported', 'none']),
    slices: z.array(PartSliceSchema).min(1),
    conventions: z.array(ConventionSchema),
    provides: z.array(z.object({ contract: ContractSchema, slice: SliceIdSchema }).strict()),
    needs: z.array(z.object({ contract: ContractSchema, slice: SliceIdSchema }).strict()),
    questions: z.array(z.object({ contract: ContractSchema.nullable(), question: text }).strict()),
  })
  .strict()
  .superRefine((part, ctx) => {
    for (const { path, message } of partFaults(part)) ctx.addIssue({ code: 'custom', path, message });
  });

/** One repository's plan part. */
export type PlanPart = z.infer<typeof PlanPartSchema>;

/** One slice of a plan part. */
export type PartSlice = PlanPart['slices'][number];

/** Where the planning sub-session of `repo` writes its part, under the lead's scratch folder `dir`. */
export function partPath(dir: string, repo: string): string {
  return join(dir, repo.replace('/', '__'), PLAN_PART_FILE);
}

/** Writes `part` to `file`, checked against the schema first (it throws, writing nothing, when it breaks it). */
export function writePart(file: string, part: PlanPart): void {
  const checked = PlanPartSchema.parse(part);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(checked, null, 2)}\n`);
}

/**
 * Every part under the lead's scratch folder `dir`, one per sub-folder in name order, and every
 * sub-folder whose part is missing or invalid, with why. Throws when `dir` cannot be read.
 */
export function readParts(dir: string): { parts: PlanPart[]; faults: string[] } {
  const parts: PlanPart[] = [];
  const faults: string[] = [];
  const folders = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const folder of folders) {
    const read = readPart(join(dir, folder, PLAN_PART_FILE));
    if ('part' in read) parts.push(read.part);
    else faults.push('missing' in read ? `${folder}: no ${PLAN_PART_FILE}` : `${folder}: invalid ${PLAN_PART_FILE} — ${read.invalid}`);
  }
  return { parts, faults };
}

/** The part in `file`; `missing` when there is none yet, `invalid` with why when it is not one. */
export function readPart(file: string): { part: PlanPart } | { missing: true } | { invalid: string } {
  let content: string;
  try {
    content = readFileSync(file, 'utf8');
  } catch {
    return { missing: true };
  }
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch (error) {
    return { invalid: `not JSON: ${messageOf(error)}` };
  }
  const parsed = PlanPartSchema.safeParse(value);
  if (parsed.success) return { part: parsed.data };
  return { invalid: parsed.error.issues.map((issue) => `${issue.path.join('.') || 'part'}: ${issue.message}`).join('; ') };
}
