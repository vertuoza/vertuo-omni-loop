/**
 * **Law variants** (PRD 3375): for whom a business law plays out differently. A product keeps them in one
 * JSON file of its law home's knowledge folder, `<knowledgeRoot>/product/law-variants.json`, which a pack
 * carries as it carries the laws, at the same commit:
 *
 * ```json
 * {
 *   "version": 1,
 *   "staleAfterDays": 30,
 *   "audiences": [{ "id": "BETA", "label": "Beta" }],
 *   "variants": [{
 *     "id": "new-planning", "condition": { "kind": "flag", "key": "new-planning" },
 *     "feature": "Where Absences are recorded", "on": "…", "off": "…",
 *     "audiences": { "BETA": "on" }, "laws": ["BL-PLANNING-1"], "legal": [],
 *     "checked": { "how": "live", "on": "2026-11-27", "release": "v3.15.9", "note": null }
 *   }]
 * }
 * ```
 *
 * **Version 2** (PRD 3475) declares `dimensions` (country, rollout group, pack…) in place of one flat list of
 * audiences, maps each variant dimension by dimension, says where a law or Legal entry holds (`holds`), and
 * marks the dimensions a verification must cover (`cover`):
 *
 * ```json
 * {
 *   "version": 2,
 *   "dimensions": [{ "id": "country", "label": "Country", "cover": true, "values": [{ "id": "BE", "label": "Belgium" }] }],
 *   "holds": { "BL-INVOICING-3": { "country": ["BE"] } },
 *   "variants": [{ …, "audiences": { "rollout": { "BETA": "on" }, "pack": { "enterprise": "on" } }, … }]
 * }
 * ```
 *
 * Both versions read into one model, version 2's: a version 1 file is one dimension `audience` whose values
 * are its audiences, no `holds`, nothing covered ({@link lawVariantsOfVersion1}). The model keeps the version
 * the file was written in, so a problem names the path the file has. A file declaring `dimensions` is read as
 * version 2; any other as version 1, so a version 1 file reads, fails and prints as it did.
 *
 * Every reader (the check, the terminal, the MCP, the page) goes through this module, as every reader of a
 * law goes through `business-laws.ts`. All of it is pure: the clock is always the caller's. A missing file
 * is no variants, and a file that does not read is one note; nothing here throws.
 *
 * {@link parseLawVariants} grades the file alone (its JSON, its schema, unknown keys refused, so a typo never
 * passes as data); {@link lawVariantProblems} what needs more than one field, or the folder's laws, or today.
 * A problem reads `<JSON path> — <what is wrong>`; the check puts the file's path before it.
 */
import { z } from 'zod';
import { diskSource, LEGAL_ID_SHAPE, productDir, type KnowledgeCtx, type KnowledgeSource } from './registers.ts';

/** The file a product's law variants live in, in its knowledge folder's `product/`. */
export const LAW_VARIANTS_FILE = 'law-variants.json';

/** Past this size the check warns: a pack leaves out a file over 1 MiB, so the page would never see it. */
export const LAW_VARIANTS_WARN_BYTES = 512 * 1024;

const DEFAULT_STALE_AFTER_DAYS = 30;
const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whether `value` is a day of the calendar written `YYYY-MM-DD` (`2026-02-30` is none). */
function isRealDay(value: string): boolean {
  if (!DAY_SHAPE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** The UTC day of a clock, `YYYY-MM-DD`. */
const dayOf = (date: Date): string => date.toISOString().slice(0, 10);

const text = z.string().min(1);
const day = z.string().refine(isRealDay, 'must be a real day, YYYY-MM-DD');
const legalId = z.string().refine((id) => LEGAL_ID_SHAPE.test(id), { error: (issue) => `${String(issue.input)} is not shaped L-<CODE>-<n>` });

const CheckedSchema = z
  .strictObject({
    how: z.enum(['live', 'code', 'unchecked']),
    on: day.nullable().default(null),
    release: z.string().nullable().default(null),
    note: z.string().nullable().default(null),
  })
  .superRefine((checked, issues) => {
    if (checked.how !== 'unchecked' && checked.on === null) issues.addIssue({ code: 'custom', path: ['on'], message: 'a live or code check needs its day' });
  });

/** An audience of version 1, and a value of a dimension of version 2: the same shape. */
const ValueSchema = z.strictObject({ id: text, label: text, note: z.string().optional() });
const onOff = z.enum(['on', 'off']);
const nonEmpty = (map: Record<string, unknown>): boolean => Object.keys(map).length > 0;
const about = z.string().refine((line) => !line.includes('\n'), 'must be one line').optional();
const staleAfterDays = z.int().min(1).default(DEFAULT_STALE_AFTER_DAYS);

/** A variant, its `audiences` as each version maps them: by audience (version 1), or by dimension then value (version 2). */
const variantSchema = <A extends z.ZodType>(audiences: A) =>
  z.strictObject({
    id: text,
    condition: z.strictObject({ kind: text, key: text }),
    feature: text,
    on: text,
    off: text,
    audiences,
    laws: z.array(text),
    legal: z.array(legalId),
    checked: CheckedSchema,
  });

/** Version 1 of `law-variants.json` (PRD 3375): one flat list of audiences. */
const LawVariantsVersion1Schema = z.strictObject({
  version: z.literal(1),
  about,
  staleAfterDays,
  audiences: z.array(ValueSchema).min(1),
  variants: z.array(variantSchema(z.record(z.string(), onOff).refine(nonEmpty, 'must map at least one audience'))),
});

const DimensionSchema = z.strictObject({ id: text, label: text, cover: z.boolean().default(false), values: z.array(ValueSchema).min(1) });

/** Version 2 of `law-variants.json` (PRD 3475): dimensions, where each law holds, and a variant mapped dimension by dimension. */
const LawVariantsVersion2Schema = z.strictObject({
  version: z.literal(2),
  about,
  staleAfterDays,
  dimensions: z.array(DimensionSchema).min(1),
  holds: z.record(z.string(), z.record(z.string(), z.array(text).min(1)).refine(nonEmpty, 'must name at least one dimension')).default({}),
  variants: z.array(
    variantSchema(z.record(z.string(), z.record(z.string(), onOff).refine(nonEmpty, 'must map at least one value')).refine(nonEmpty, 'must map at least one dimension')),
  ),
});

export type LawVariantsVersion1 = z.output<typeof LawVariantsVersion1Schema>;

/**
 * The law variants every reader works on, whichever version the file was written in: version 2's shape, with
 * `version` the one the file says (a version 1 file is one dimension, {@link VERSION_1_DIMENSION}).
 */
export type LawVariants = Omit<z.output<typeof LawVariantsVersion2Schema>, 'version'> & { version: 1 | 2 };
export type LawVariant = LawVariants['variants'][number];
export type LawVariantCheck = LawVariant['checked'];
export type LawVariantDimension = LawVariants['dimensions'][number];

/** The one dimension a version 1 file reads into: its audiences are its values. */
const VERSION_1_DIMENSION = 'audience';

/** A version 1 file in the model: one dimension `audience` whose values are its audiences, each variant's map under it, no `holds`, nothing covered. */
export function lawVariantsOfVersion1(file: LawVariantsVersion1): LawVariants {
  const { audiences, variants, ...rest } = file;
  return {
    ...rest,
    dimensions: [{ id: VERSION_1_DIMENSION, label: 'Audience', cover: false, values: audiences }],
    holds: {},
    variants: variants.map(({ audiences: map, ...variant }) => ({ ...variant, audiences: { [VERSION_1_DIMENSION]: map } })),
  };
}

/** Either version of `law-variants.json`, read into the model. */
export const LawVariantsSchema = z.union([LawVariantsVersion2Schema, LawVariantsVersion1Schema.transform(lawVariantsOfVersion1)]);

/** A file read: its variants, or why it does not read (at least one problem). */
export type LawVariantsRead = { ok: true; value: LawVariants } | { ok: false; problems: string[] };

/** A JSON path as the problems write it: `variants[0].audiences.BETA`. */
function pathText(path: readonly PropertyKey[]): string {
  return path.reduce<string>((at, key) => (typeof key === 'number' ? `${at}[${String(key)}]` : at === '' ? String(key) : `${at}.${String(key)}`), '');
}

/** A problem as every reader prints it: the path, then what is wrong; what is wrong alone for the whole file. */
const problem = (path: readonly PropertyKey[], why: string): string => (path.length === 0 ? why : `${pathText(path)} — ${why}`);

const KIND_WORDS: Record<string, string> = { string: 'text', number: 'a number', int: 'a whole number', array: 'a list', object: 'an object', record: 'an object', boolean: 'true or false' };

/** `"a"`, `"a" or "b"`, `"a", "b" or "c"`. */
function choices(values: readonly unknown[]): string {
  const quoted = values.map((value) => JSON.stringify(value));
  return quoted.length < 2 ? quoted.join('') : `${quoted.slice(0, -1).join(', ')} or ${quoted.at(-1) ?? ''}`;
}

/** What a value under its minimum lacks: text that is empty, a list too short, a number too small. */
function tooSmall({ origin, minimum }: { origin: string; minimum: number | bigint }): string {
  if (origin === 'string') return 'must not be empty';
  return origin === 'array' ? `must hold at least ${String(minimum)}` : `must be ${String(minimum)} or more`;
}

/** Plain words for what one schema issue finds wrong at its path. */
function whyOf(issue: z.core.$ZodIssue): string {
  if (issue.code === 'invalid_type') return issue.input === undefined ? 'is missing' : `must be ${KIND_WORDS[issue.expected] ?? issue.expected}`;
  if (issue.code === 'too_small') return tooSmall(issue);
  if (issue.code === 'invalid_value') return `must be ${choices(issue.values)}`;
  return issue.message;
}

/** One schema issue as problems: an unknown key is one problem per key. */
function issueProblems(issue: z.core.$ZodIssue): string[] {
  if (issue.code === 'unrecognized_keys') return issue.keys.map((key) => problem([...issue.path, key], 'not a known field'));
  return [problem(issue.path, whyOf(issue))];
}

/** A schema's verdict as a read: the model, or each issue as problems. */
function readWith<T>(parsed: z.ZodSafeParseResult<T>, model: (value: T) => LawVariants): LawVariantsRead {
  return parsed.success ? { ok: true, value: model(parsed.data) } : { ok: false, problems: parsed.error.issues.flatMap(issueProblems) };
}

/** Whether a file is read as version 2: it declares `dimensions`. Any other is read as version 1, as it always was. */
const declaresDimensions = (json: unknown): boolean => typeof json === 'object' && json !== null && !Array.isArray(json) && 'dimensions' in json;

/** Reads `law-variants.json`'s text, either version, into the model: its JSON and its schema, with what it leaves out defaulted. Never throws. */
export function parseLawVariants(source: string): LawVariantsRead {
  let json: unknown;
  try {
    json = JSON.parse(source);
  } catch (error) {
    return { ok: false, problems: [`does not parse as JSON: ${error instanceof Error ? error.message : String(error)}`] };
  }
  return declaresDimensions(json)
    ? readWith(LawVariantsVersion2Schema.safeParse(json, { reportInput: true }), (value) => value)
    : readWith(LawVariantsVersion1Schema.safeParse(json, { reportInput: true }), lawVariantsOfVersion1);
}

/** Where each id is first used in a list: a later use of it is a duplicate. */
function firstIndexes(ids: readonly string[]): Map<string, number> {
  const first = new Map<string, number>();
  ids.forEach((id, at) => {
    if (!first.has(id)) first.set(id, at);
  });
  return first;
}

/** The problem of the item at `at` of the list at `list` whose `id` an earlier item already uses; none for its first use. */
function duplicateAt(first: ReadonlyMap<string, number>, list: readonly PropertyKey[], id: string, at: number, said: (earlier: string) => string): string[] {
  const seen = first.get(id) ?? at;
  return seen === at ? [] : [problem([...list, at, 'id'], said(pathText([...list, seen])))];
}

const declaredAt = (id: string) => (earlier: string): string => `${id} is already declared at ${earlier}`;

/** Each item's `id` used twice in the list at `list`. */
function duplicates(items: readonly { id: string }[], list: readonly PropertyKey[]): string[] {
  const first = firstIndexes(items.map(({ id }) => id));
  return items.flatMap(({ id }, at) => duplicateAt(first, list, id, at, declaredAt(id)));
}

/** The file's dimensions by id, the first declared of an id used twice. */
function dimensionsById(file: LawVariants): Map<string, LawVariantDimension> {
  const byId = new Map<string, LawVariantDimension>();
  for (const dimension of file.dimensions) if (!byId.has(dimension.id)) byId.set(dimension.id, dimension);
  return byId;
}

const hasValue = (dimension: LawVariantDimension, value: string): boolean => dimension.values.some(({ id }) => id === value);

/** A dimension or a value id used twice: a version 1 file's audiences, or each dimension and its values. */
function declarationProblems(file: LawVariants): string[] {
  if (file.version === 1) return file.dimensions.flatMap(({ values }) => duplicates(values, ['audiences']));
  const firstDimension = firstIndexes(file.dimensions.map(({ id }) => id));
  return file.dimensions.flatMap(({ id, values }, at) => [
    ...duplicateAt(firstDimension, ['dimensions'], id, at, declaredAt(id)),
    ...duplicates(values, ['dimensions', at, 'values']),
  ]);
}

/** A `holds` id that is none of the known laws nor a Legal id, and a dimension or value it names that is not declared. */
function holdsProblems(file: LawVariants, known: ReadonlySet<string> | null): string[] {
  const byId = dimensionsById(file);
  return Object.entries(file.holds).flatMap(([id, restriction]) => [
    ...(LEGAL_ID_SHAPE.test(id) || known === null || known.has(id) ? [] : [problem(['holds', id], `${id} is none of this knowledge folder's business laws, nor shaped L-<CODE>-<n>`)]),
    ...Object.entries(restriction).flatMap(([key, values]) => {
      const dimension = byId.get(key);
      if (dimension === undefined) return [problem(['holds', id, key], 'not a declared dimension')];
      return values.flatMap((value, n) => (hasValue(dimension, value) ? [] : [problem(['holds', id, key, n], `${value} is not a value of ${key}`)]));
    }),
  ]);
}

/** What a variant maps that the file does not declare: an audience (version 1), a dimension or one of its values (version 2). */
function audienceProblems(file: LawVariants, variant: LawVariant, at: number): string[] {
  const byId = dimensionsById(file);
  return Object.entries(variant.audiences).flatMap(([key, map]) => {
    const dimension = byId.get(key);
    const undeclared = Object.keys(map).filter((value) => dimension === undefined || !hasValue(dimension, value));
    if (file.version === 1) return undeclared.map((value) => problem(['variants', at, 'audiences', value], 'not a declared audience'));
    if (dimension === undefined) return [problem(['variants', at, 'audiences', key], 'not a declared dimension')];
    return undeclared.map((value) => problem(['variants', at, 'audiences', key, value], `not a value of ${key}`));
  });
}

/**
 * What a file that reads still gets wrong: a dimension, a value (an audience, in version 1) or a variant id
 * used twice; a `holds` id that is none of `laws` nor a Legal id, or a dimension or value it names that the
 * file does not declare; a dimension or value a variant maps that the file does not declare; a law that is
 * none of `laws` (the folder's business-law ids; `null` looks none up); and a check dated after `today`.
 */
export function lawVariantProblems(file: LawVariants, { laws, today }: { laws: readonly string[] | null; today: Date }): string[] {
  const known = laws === null ? null : new Set(laws);
  const firstVariant = firstIndexes(file.variants.map(({ id }) => id));
  const ofVariant = (variant: LawVariant, at: number): string[] => [
    ...duplicateAt(firstVariant, ['variants'], variant.id, at, (earlier) => `${variant.id} is already the id of ${earlier}`),
    ...audienceProblems(file, variant, at),
    ...variant.laws.flatMap((id, n) => (known === null || known.has(id) ? [] : [problem(['variants', at, 'laws', n], `${id} is none of this knowledge folder's business laws`)])),
    ...(variant.checked.on !== null && variant.checked.on > dayOf(today) ? [problem(['variants', at, 'checked', 'on'], `${variant.checked.on} is after today, ${dayOf(today)}`)] : []),
  ];
  return [...declarationProblems(file), ...holdsProblems(file, known), ...file.variants.flatMap(ofVariant)];
}

/** What a variant says for one value of one dimension: `any` when it names no such dimension, `unknown` when it leaves the value out. */
export type VariantCell = 'on' | 'off' | 'unknown' | 'any';

/** A variant's cell for `value` of `dimension`. */
export function variantCell(variant: LawVariant, dimension: string, value: string): VariantCell {
  const map = variant.audiences[dimension];
  return map === undefined ? 'any' : (map[value] ?? 'unknown');
}

/** Whether a variant is on in a setup (one value per dimension): on when every dimension it names maps the setup's value `on`, off when one maps it `off`, unknown otherwise. */
export type VariantState = 'on' | 'off' | 'unknown';

/** A variant's state in `setup`; a dimension it does not name allows any value, a dimension the setup leaves out is unknown. */
export function variantStateIn(variant: LawVariant, setup: Readonly<Record<string, string>>): VariantState {
  const cells = Object.entries(variant.audiences).map(([dimension, map]) => {
    const value = setup[dimension];
    return value === undefined ? 'unknown' : (map[value] ?? 'unknown');
  });
  if (cells.includes('off')) return 'off';
  return cells.every((cell) => cell === 'on') ? 'on' : 'unknown';
}

/** How recent a variant's check is: unchecked, or its age in whole days and whether that is past the file's limit. */
export type Freshness = { state: 'unchecked' } | { state: 'fresh' | 'stale'; days: number };

/** A check's freshness on the caller's clock: day `staleAfterDays` is still fresh, the day after is stale. */
export function freshnessOf(checked: LawVariantCheck, staleAfterDays: number, today: Date): Freshness {
  if (checked.how === 'unchecked' || checked.on === null) return { state: 'unchecked' };
  const days = Math.floor((Date.parse(`${dayOf(today)}T00:00:00Z`) - Date.parse(`${checked.on}T00:00:00Z`)) / DAY_MS);
  return { state: days > staleAfterDays ? 'stale' : 'fresh', days };
}

/** The values of one dimension a variant's cell reads one way, labelled. */
export type AudienceGroup = { dimension: LawVariantDimension; labels: string[] };

/**
 * The values whose cell reads `state` (`on`, `off`, or `unknown`: left out), labelled, per dimension the
 * variant names, both in the file's order; a dimension with none is left out.
 */
export function audiencesIn(file: LawVariants, variant: LawVariant, state: Exclude<VariantCell, 'any'>): AudienceGroup[] {
  return file.dimensions
    .filter(({ id }) => variant.audiences[id] !== undefined)
    .map((dimension) => ({ dimension, labels: dimension.values.filter(({ id }) => variantCell(variant, dimension.id, id) === state).map(({ label }) => label) }))
    .filter(({ labels }) => labels.length > 0);
}

/**
 * {@link audiencesIn} in words, empty when there is none: `Internal, New tenants` in a file of one dimension
 * (every version 1 file reads as it did), `Rollout group Internal, Beta; Pack Enterprise` in one of several.
 */
export function audiencesText(file: LawVariants, variant: LawVariant, state: Exclude<VariantCell, 'any'>): string {
  const groups = audiencesIn(file, variant, state);
  if (file.dimensions.length === 1) return groups.flatMap(({ labels }) => labels).join(', ');
  return groups.map(({ dimension, labels }) => `${dimension.label} ${labels.join(', ')}`).join('; ');
}

/** A check in words: `checked live 2026-11-27 · v3.15.9`, `· stale` past the limit; `not checked` when none was made. */
function checkText(file: LawVariants, checked: LawVariantCheck, today: Date): string {
  const freshness = freshnessOf(checked, file.staleAfterDays, today);
  if (freshness.state === 'unchecked') return 'not checked';
  return [`checked ${checked.how} ${checked.on ?? ''}`, checked.release, freshness.state === 'stale' ? 'stale' : null].filter((part) => part !== null).join(' · ');
}

/**
 * One `Differs for:` line per variant naming `id` (a business law in its `laws`, or a Legal entry in its
 * `legal`), in the file's order: `Differs for: Internal, New tenants — Where Absences are recorded (flag
 * remove-absences-sidebar-rh) · checked live 2026-11-27 · v3.15.9`, or with several dimensions `Differs for:
 * Rollout group Internal, Beta; Pack Enterprise — …`. The terminal indents it; the MCP and the page show it
 * as it is.
 */
export function variantLines(file: LawVariants, id: string, today: Date): string[] {
  return file.variants
    .filter((variant) => variant.laws.includes(id) || variant.legal.includes(id))
    .map((variant) => {
      const who = audiencesText(file, variant, 'on') || 'none';
      return `Differs for: ${who} — ${variant.feature} (${variant.condition.kind} ${variant.condition.key}) · ${checkText(file, variant.checked, today)}`;
    });
}

/** Where a law or Legal entry holds on one dimension: the dimension and the values, labelled. */
export type HoldsGroup = { dimension: { id: string; label: string }; values: { id: string; label: string }[] };

/**
 * Where `id` holds, as `holds` restricts it: per declared dimension it names, in the file's order, the values
 * as listed (an undeclared one by its id). None when `holds` leaves it out: it holds everywhere.
 */
export function holdsOf(file: LawVariants, id: string): HoldsGroup[] {
  const restriction = file.holds[id];
  if (restriction === undefined) return [];
  return file.dimensions.flatMap((dimension) => {
    const values = restriction[dimension.id];
    if (values === undefined) return [];
    const labelOf = (value: string): string => dimension.values.find((one) => one.id === value)?.label ?? value;
    return [{ dimension: { id: dimension.id, label: dimension.label }, values: values.map((value) => ({ id: value, label: labelOf(value) })) }];
  });
}

/** One `Holds in:` line when `holds` restricts `id`, dimensions joined with `; `: `Holds in: Country Belgium`; none otherwise. */
export function holdsLines(file: LawVariants, id: string): string[] {
  const groups = holdsOf(file, id);
  if (groups.length === 0) return [];
  return [`Holds in: ${groups.map(({ dimension, values }) => `${dimension.label} ${values.map(({ label }) => label).join(', ')}`).join('; ')}`];
}

/** The values of `dimension` that `id` holds in, in the file's order: those `holds` lists, or every one when it does not restrict that dimension; none for an undeclared dimension. */
export function valuesHeldIn(file: LawVariants, id: string, dimension: string): string[] {
  const declared = file.dimensions.find((one) => one.id === dimension);
  if (declared === undefined) return [];
  const listed = file.holds[id]?.[dimension];
  return declared.values.map((value) => value.id).filter((value) => listed === undefined || listed.includes(value));
}

/** One field that changed in a variant, in words. */
export type FieldChange = { field: string; from: string; to: string };

/** What changed between two versions of the file: the variants added, removed, and each changed one's fields. */
export type LawVariantsDiff = {
  added: LawVariant[];
  removed: LawVariant[];
  changed: { id: string; feature: string; fields: FieldChange[] }[];
};

const NOTHING = '—';
const listText = (ids: readonly string[]): string => (ids.length === 0 ? NOTHING : ids.join(', '));
const checkedText = ({ how, on }: LawVariantCheck): string => (on === null ? how : `${how} ${on}`);

/** One cell a diff compares: a value of a dimension. */
type Cell = { dimension: string; value: string };

/** How a diff names a cell: `rollout.BETA`; one of the dimension a version 1 file reads into by its value alone, `BETA`, as version 1 always did. */
const cellField = ({ dimension, value }: Cell): string => (dimension === VERSION_1_DIMENSION ? value : `${dimension}.${value}`);

/** Every field of one variant in words, in the order a change is printed; each cell as {@link cellField} names it. */
function fieldsOf(variant: LawVariant, cells: readonly Cell[]): [string, string][] {
  return [
    ['feature', variant.feature],
    ['condition', `${variant.condition.kind} ${variant.condition.key}`],
    ['on', variant.on],
    ['off', variant.off],
    ...cells.map((cell): [string, string] => [cellField(cell), variant.audiences[cell.dimension]?.[cell.value] ?? NOTHING]),
    ['laws', listText(variant.laws)],
    ['legal', listText(variant.legal)],
    ['checked', checkedText(variant.checked)],
    ['checked.release', variant.checked.release ?? NOTHING],
    ['checked.note', variant.checked.note ?? NOTHING],
  ];
}

/** Every cell either side declares or maps, the head's declared order first, each once. */
function cellsOf(base: LawVariants | null, head: LawVariants | null): Cell[] {
  const declared = [head, base].flatMap((file) => file?.dimensions.flatMap(({ id, values }) => values.map(({ id: value }) => ({ dimension: id, value }))) ?? []);
  const mapped = [head, base].flatMap(
    (file) => file?.variants.flatMap((variant) => Object.entries(variant.audiences).flatMap(([dimension, map]) => Object.keys(map).map((value) => ({ dimension, value })))) ?? [],
  );
  return [...new Map([...declared, ...mapped].map((cell) => [cellField(cell), cell])).values()];
}

/**
 * What changed from `base` to `head` (either `null` when the file is absent there), either version: the
 * variants added and removed, by id, and per variant on both sides each field that differs as `old → new`
 * (`BETA: off → on`, `rollout.BETA: — → on`, a value left out reading `—`). A version 1 file rewritten in
 * version 2 reads as cell changes only. Nothing changed: three empty lists.
 */
export function lawVariantsDiff(base: LawVariants | null, head: LawVariants | null): LawVariantsDiff {
  const before = new Map((base?.variants ?? []).map((variant) => [variant.id, variant]));
  const after = new Map((head?.variants ?? []).map((variant) => [variant.id, variant]));
  const audiences = cellsOf(base, head);
  const changed = [...after.values()].flatMap((variant) => {
    const old = before.get(variant.id);
    if (old === undefined) return [];
    const was = new Map(fieldsOf(old, audiences));
    const fields = fieldsOf(variant, audiences)
      .filter(([field, to]) => was.get(field) !== to)
      .map(([field, to]) => ({ field, from: was.get(field) ?? NOTHING, to }));
    return fields.length === 0 ? [] : [{ id: variant.id, feature: variant.feature, fields }];
  });
  return {
    added: [...after.values()].filter(({ id }) => !before.has(id)),
    removed: [...before.values()].filter(({ id }) => !after.has(id)),
    changed,
  };
}

/** Where a product's variants were found: none, read, or a file that does not read, with the one note every reader shows. */
export type LawVariantsFound =
  | { state: 'none' }
  | { state: 'read'; file: string; variants: LawVariants }
  | { state: 'unreadable'; file: string; problems: string[]; note: string };

/** The file at `path`, read: its variants, or its problems and the note naming the first. */
function found(path: string, source: string): LawVariantsFound {
  const read = parseLawVariants(source);
  if (read.ok) return { state: 'read', file: path, variants: read.value };
  return { state: 'unreadable', file: path, problems: read.problems, note: `law variants: ${path} does not read — ${read.problems[0] ?? 'no problem named'}` };
}

/** Where a knowledge folder keeps its variants. */
const lawVariantsPath = (knowledgeRoot: string): string => `${knowledgeRoot}/product/${LAW_VARIANTS_FILE}`;

/** The variants of a knowledge pack's files (`knowledgeRoot` the folder its config names), as `lawsOfPackFiles` reads its laws. */
export function lawVariantsOfPackFiles(files: readonly { path: string; content: string }[], knowledgeRoot = '.omni-loop/knowledge'): LawVariantsFound {
  const path = lawVariantsPath(knowledgeRoot);
  const file = files.find((one) => one.path === path);
  return file === undefined ? { state: 'none' } : found(path, file.content);
}

/** The variants of the knowledge folder at `ctx`, with the file's size in bytes when there is one. */
export function readLawVariants({ ctx, source = diskSource(ctx.root) }: { ctx: KnowledgeCtx; source?: KnowledgeSource }): LawVariantsFound & { bytes?: number } {
  if (!source.files(productDir(ctx)).includes(LAW_VARIANTS_FILE)) return { state: 'none' };
  const path = `${productDir(ctx)}/${LAW_VARIANTS_FILE}`;
  const content = source.read(path);
  return { ...found(path, content), bytes: new TextEncoder().encode(content).length };
}
