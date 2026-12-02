/**
 * **Law checks** (PRD 3475): when each business law or Legal entry was verified against the running product,
 * on which setup and on which release. A product keeps them in one JSON file of its law home's knowledge
 * folder, `<knowledgeRoot>/product/law-checks.json`, beside `law-variants.json`, which a pack carries at the
 * same commit as the laws:
 *
 * ```json
 * {
 *   "version": 1,
 *   "staleAfterDays": 30,
 *   "checks": [
 *     { "id": "BL-INVOICING-3", "how": "live", "setup": { "country": "BE", "pack": "pro" },
 *       "on": "2026-11-30", "release": "v3.16.0", "reason": null, "note": null },
 *     { "id": "L-PRIVACY-2", "how": "untestable", "setup": {},
 *       "on": "2026-11-28", "release": null, "reason": "Only visible in the database", "note": null }
 *   ]
 * }
 * ```
 *
 * A record's `setup` names one value per dimension of `law-variants.json` (none without that file), inside
 * where the id holds. **Never checked is the absence of a record**: the file has no `unchecked`, so it never
 * claims a check nobody made. A law may hold several records, one per setup checked.
 *
 * {@link lawStatus} is the rule every surface shows: per value of each dimension marked `cover` that the law
 * holds in (one single slot when none is covered), the freshest record naming it decides; the law takes the
 * worst, and reads not testable only when every value is. {@link domainSummary} counts a domain's laws, and
 * reads complete when none is stale or never checked: nothing is stored for a sign-off.
 *
 * Every reader (the check, the terminal, the MCP, the page) goes through this module. All of it is pure: the
 * clock is always the caller's. A missing file is no checks, and a file that does not read is one note;
 * nothing here throws. A problem reads `<JSON path> — <what is wrong>`; the check puts the file's path before it.
 */
import { z } from 'zod';
import type { BusinessLaw } from './business-laws.ts';
import { LAW_VARIANTS_FILE, valuesHeldIn, type FieldChange, type LawVariants, type LawVariantsFound } from './law-variants.ts';
import { diskSource, LEGAL_ID_SHAPE, productDir, type KnowledgeCtx, type KnowledgeSource } from './registers.ts';

/** The file a product's law checks live in, in its knowledge folder's `product/`. */
export const LAW_CHECKS_FILE = 'law-checks.json';

/** Past this size the check warns: a pack leaves out a file over 1 MiB, so the page would never see it. */
export const LAW_CHECKS_WARN_BYTES = 512 * 1024;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The UTC day of a clock, `YYYY-MM-DD`. */
const dayOf = (date: Date): string => date.toISOString().slice(0, 10);

/** Whether `value` is a day of the calendar written `YYYY-MM-DD` (`2026-02-30` is none). */
const isCalendarDay = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && dayOf(new Date(`${value}T00:00:00Z`)) === value;

/** Whole days from `on` to the caller's `today`, both read as UTC days. */
const daysSince = (on: string, today: Date): number => Math.floor((Date.parse(`${dayOf(today)}T00:00:00Z`) - Date.parse(`${on}T00:00:00Z`)) / DAY_MS);

const nonEmpty = z.string().min(1);

const CheckSchema = z
  .strictObject({
    id: nonEmpty,
    how: z.enum(['live', 'code', 'untestable']),
    setup: z.record(z.string(), nonEmpty),
    on: z.string().refine(isCalendarDay, 'must be a real day, YYYY-MM-DD'),
    release: z.string().nullable().default(null),
    reason: z.string().nullable().default(null),
    note: z.string().nullable().default(null),
  })
  .superRefine(({ how, reason }, issues) => {
    const untestable = how === 'untestable';
    if (untestable && (reason === null || reason.trim() === '')) issues.addIssue({ code: 'custom', path: ['reason'], message: 'an untestable check needs its reason' });
    if (!untestable && reason !== null) issues.addIssue({ code: 'custom', path: ['reason'], message: 'only an untestable check carries a reason' });
  });

/** Version 1 of `law-checks.json`. */
const LawChecksSchema = z.strictObject({
  version: z.literal(1),
  about: z.string().refine((line) => !line.includes('\n'), 'must be one line').optional(),
  staleAfterDays: z.int().min(1).default(30),
  checks: z.array(CheckSchema),
});

export type LawChecks = z.output<typeof LawChecksSchema>;
export type LawCheck = LawChecks['checks'][number];

/** A file read: its checks, or why it does not read (at least one problem). */
export type LawChecksRead = { ok: true; value: LawChecks } | { ok: false; problems: string[] };

/** A JSON path in the problems' words: `checks[4].setup.country`. */
const jsonPath = (path: readonly PropertyKey[]): string =>
  path.map((key, at) => (typeof key === 'number' ? `[${String(key)}]` : at === 0 ? String(key) : `.${String(key)}`)).join('');

/** `<path> — <why>`; the why alone for the whole file. */
const at = (path: readonly PropertyKey[], why: string): string => (path.length === 0 ? why : `${jsonPath(path)} — ${why}`);

const KINDS: Record<string, string> = { string: 'text', number: 'a number', int: 'a whole number', array: 'a list', object: 'an object', record: 'an object', boolean: 'true or false' };

/** `"a"`, `"a" or "b"`, `"a", "b" or "c"`. */
const oneOf = (values: readonly unknown[]): string => {
  const words = values.map((value) => JSON.stringify(value));
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words.at(-1) ?? ''}`;
};

/** What a value of the wrong kind, or off its list, must be. */
const mustBe = (issue: z.core.$ZodIssueInvalidType | z.core.$ZodIssueInvalidValue): string =>
  `must be ${issue.code === 'invalid_type' ? (KINDS[issue.expected] ?? issue.expected) : oneOf(issue.values)}`;

/** Plain words for what one schema issue finds wrong at its path. */
function whyOf(issue: z.core.$ZodIssue): string {
  if (issue.code === 'invalid_type' || issue.code === 'invalid_value') return issue.input === undefined ? 'is missing' : mustBe(issue);
  if (issue.code === 'too_small') return issue.origin === 'string' ? 'must not be empty' : `must be ${String(issue.minimum)} or more`;
  return issue.message;
}

/** One schema issue as problems, one per unknown key. */
const problemsOf = (issue: z.core.$ZodIssue): string[] =>
  issue.code === 'unrecognized_keys' ? issue.keys.map((key) => at([...issue.path, key], 'not a known field')) : [at(issue.path, whyOf(issue))];

/** Reads `law-checks.json`'s text: its JSON and its schema, with what it leaves out defaulted. Never throws. */
export function parseLawChecks(source: string): LawChecksRead {
  let json: unknown;
  try {
    json = JSON.parse(source);
  } catch (error) {
    return { ok: false, problems: [`does not parse as JSON: ${error instanceof Error ? error.message : String(error)}`] };
  }
  const parsed = LawChecksSchema.safeParse(json, { reportInput: true });
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, problems: parsed.error.issues.flatMap(problemsOf) };
}

/** What a record's setup names that the variants do not allow: a dimension, a value, or a value outside where the id holds. */
function setupProblems(check: LawCheck, n: number, variants: LawVariantsFound): string[] {
  if (variants.state === 'unreadable') return [];
  return Object.entries(check.setup).flatMap(([key, value]) => {
    const path = ['checks', n, 'setup', key];
    if (variants.state === 'none') return [at(path, `not a declared dimension: there is no ${LAW_VARIANTS_FILE}`)];
    const dimension = variants.variants.dimensions.find(({ id }) => id === key);
    if (dimension === undefined) return [at(path, 'not a declared dimension')];
    if (!dimension.values.some(({ id }) => id === value)) return [at(path, `${value} is not a value of ${key}`)];
    const held = valuesHeldIn(variants.variants, check.id, key);
    return held.includes(value) ? [] : [at(path, `${value} is outside where ${check.id} holds: ${key} ${held.join(', ')}`)];
  });
}

/**
 * What a file that reads still gets wrong: an id that is none of `laws` (the folder's business-law ids;
 * `null` looks none up) nor shaped `L-<CODE>-<n>`; a setup naming a dimension or value `law-variants.json`
 * does not declare (any, when there is no such file), or a value outside where the id holds; and a day after
 * `today`. With `law-variants.json` unreadable, the setups are not graded: the check says so in a note.
 */
export function lawCheckProblems(file: LawChecks, { laws, variants, today }: { laws: readonly string[] | null; variants: LawVariantsFound; today: Date }): string[] {
  const known = laws === null ? null : new Set(laws);
  return file.checks.flatMap((check, n) => [
    ...(LEGAL_ID_SHAPE.test(check.id) || known === null || known.has(check.id)
      ? []
      : [at(['checks', n, 'id'], `${check.id} is none of this knowledge folder's business laws, nor shaped L-<CODE>-<n>`)]),
    ...setupProblems(check, n, variants),
    ...(check.on > dayOf(today) ? [at(['checks', n, 'on'], `${check.on} is after today, ${dayOf(today)}`)] : []),
  ]);
}

/** A law's status, or one value's: the order is the worst first. */
export type CheckState = 'never checked' | 'stale' | 'not testable' | 'verified';

/** A value of a covered dimension a verification must reach, labelled. */
export type CoveredValue = { dimension: string; value: string; label: string };

/** One value's status (`value` is `null` for the single slot of a product with no covered dimension), and the record that decided it. */
export type ValueStatus = { value: CoveredValue | null; state: CheckState; check: LawCheck | null; days: number | null };

/**
 * A law's status: the worst of its `values`, and `behind` it, the values that make it so (stale or never
 * checked; every value of a law not testable; none of a verified law).
 */
export type LawStatus = { id: string; state: CheckState; values: ValueStatus[]; behind: ValueStatus[] };

/** The values to cover: per covered dimension, the values `id` holds in; one single slot when nothing is covered. */
function valuesToCover(id: string, variants: LawVariants | null): (CoveredValue | null)[] {
  if (variants === null) return [null];
  const covered = variants.dimensions.filter(({ cover }) => cover);
  const values = covered.flatMap((dimension) =>
    valuesHeldIn(variants, id, dimension.id).map((value) => ({
      dimension: dimension.id,
      value,
      label: dimension.values.find((one) => one.id === value)?.label ?? value,
    })),
  );
  return values.length === 0 ? [null] : values;
}

/** The freshest of `records` by day, the later in the file on the same day. */
const freshest = (records: readonly LawCheck[]): LawCheck | null =>
  records.reduce<LawCheck | null>((best, record) => (best === null || record.on >= best.on ? record : best), null);

/** One value's status: what its freshest record says, aged against the file's limit (day `staleAfterDays` is still fresh). */
function valueStatus(value: CoveredValue | null, records: readonly LawCheck[], staleAfterDays: number, today: Date): ValueStatus {
  const check = freshest(value === null ? records : records.filter(({ setup }) => setup[value.dimension] === value.value));
  if (check === null) return { value, state: 'never checked', check: null, days: null };
  const days = daysSince(check.on, today);
  const state: CheckState = days > staleAfterDays ? 'stale' : check.how === 'untestable' ? 'not testable' : 'verified';
  return { value, state, check, days };
}

/** The law's state from its values': never checked, then stale; not testable only when every value is. */
function worstOf(values: readonly ValueStatus[]): CheckState {
  if (values.some(({ state }) => state === 'never checked')) return 'never checked';
  if (values.some(({ state }) => state === 'stale')) return 'stale';
  return values.every(({ state }) => state === 'not testable') ? 'not testable' : 'verified';
}

/**
 * The status of law or Legal entry `id` on the caller's clock: per value to cover (`variants` `null` when
 * there are none, or they do not read: one single slot), the freshest record of `id` whose setup has that
 * value decides; a `live` or `code` record within `staleAfterDays` days is verified, an `untestable` one not
 * testable, either older stale, and no record never checked.
 */
export function lawStatus(id: string, variants: LawVariants | null, checks: LawChecks, today: Date): LawStatus {
  const records = checks.checks.filter((check) => check.id === id);
  const values = valuesToCover(id, variants).map((value) => valueStatus(value, records, checks.staleAfterDays, today));
  const state = worstOf(values);
  const behind = state === 'verified' ? [] : state === 'not testable' ? values : values.filter((one) => one.state === 'never checked' || one.state === 'stale');
  return { id, state, values, behind };
}

/** A setup in words, each value by its label in the dimensions' order (a raw id when the variants cannot label it): `Belgium, Pro`. */
function setupText(setup: Readonly<Record<string, string>>, variants: LawVariants | null): string {
  const order = (variants?.dimensions ?? []).map(({ id }) => id);
  const rank = (key: string): number => (order.includes(key) ? order.indexOf(key) : order.length);
  return Object.entries(setup)
    .sort(([a], [b]) => rank(a) - rank(b))
    .map(([key, value]) => variants?.dimensions.find(({ id }) => id === key)?.values.find(({ id }) => id === value)?.label ?? value)
    .join(', ');
}

/** A record in words: `live 2026-11-30 · v3.16.0`. */
const recordText = ({ how, on, release }: LawCheck): string => (release === null ? `${how} ${on}` : `${how} ${on} · ${release}`);

/** What a value is called in a status: its label, or the setup of the record that decided the single slot. */
const nameOf = ({ value, check }: ValueStatus, variants: LawVariants | null): string => value?.label ?? (check === null ? '' : setupText(check.setup, variants));

/** `<state> — <names>`, or the state alone when there is nothing to name. */
const named = (state: string, names: readonly string[]): string => {
  const said = names.filter((name) => name !== '');
  return said.length === 0 ? state : `${state} — ${said.join(', ')}`;
};

/**
 * A status in words, as the terminal and the MCP print it after `Verified: `: `live 2026-11-30 · v3.16.0`
 * (the oldest record that keeps it verified), `stale — Belgium (live 2026-10-02 · v3.14.0)`,
 * `never checked — France`, `not testable — <reason>`; a never-checked law also names its stale values after
 * `; `.
 */
export function lawStatusText(status: LawStatus, variants: LawVariants | null): string {
  if (status.state === 'verified') {
    const oldest = status.values.filter(({ state }) => state === 'verified').reduce((a, b) => ((b.days ?? 0) > (a.days ?? 0) ? b : a));
    return oldest.check === null ? 'verified' : recordText(oldest.check);
  }
  if (status.state === 'not testable') return `not testable — ${[...new Set(status.values.map(({ check }) => check?.reason ?? ''))].join('; ')}`;
  const never = status.behind.filter(({ state }) => state === 'never checked');
  const stale = status.behind.filter(({ state }) => state === 'stale');
  return [
    ...(never.length === 0 ? [] : [named('never checked', never.map((one) => nameOf(one, variants)))]),
    ...(stale.length === 0
      ? []
      : [
          `stale${stale
            .map((one, n) => {
              const name = nameOf(one, variants);
              const record = one.check === null ? '' : ` (${recordText(one.check)})`;
              return `${n === 0 ? (name === '' ? '' : ' — ') : ', '}${name}${record}`;
            })
            .join('')}`,
        ]),
  ].join('; ');
}

/** The one `Verified:` line of `id`, printed only where `law-checks.json` exists: `Verified: never checked — France`. */
export function verifiedLines(id: string, variants: LawVariants | null, checks: LawChecks, today: Date): string[] {
  return [`Verified: ${lawStatusText(lawStatus(id, variants, checks, today), variants)}`];
}

/** What a domain summary reads of a law: its id and where it is listed. */
export type LawPlace = Pick<BusinessLaw, 'id' | 'scope' | 'domain' | 'also'>;

/** A domain's laws counted by status; `complete` when none is stale or never checked. */
export type DomainSummary = {
  domain: string;
  laws: number;
  verified: number;
  stale: number;
  notTestable: number;
  neverChecked: number;
  complete: boolean;
  statuses: LawStatus[];
};

/** Whether a law is listed under domain `key`, as the Business laws table lists it: its folder, an `Also:` key, or the whole product's. */
const listedIn = (law: LawPlace, key: string): boolean => law.scope === 'product' || law.domain === key || law.also.includes(key);

/** Domain `key`'s summary: each law listed in it (its folder, its `Also:` domains, and every law of the whole product) by status. */
export function domainSummary(key: string, laws: readonly LawPlace[], variants: LawVariants | null, checks: LawChecks, today: Date): DomainSummary {
  const statuses = laws.filter((law) => listedIn(law, key)).map(({ id }) => lawStatus(id, variants, checks, today));
  const count = (state: CheckState): number => statuses.filter((status) => status.state === state).length;
  return {
    domain: key,
    laws: statuses.length,
    verified: count('verified'),
    stale: count('stale'),
    notTestable: count('not testable'),
    neverChecked: count('never checked'),
    complete: count('stale') === 0 && count('never checked') === 0,
    statuses,
  };
}

/** A summary per domain the laws name (a folder or an `Also:` key), in the order they first name it; the product alone when it has only laws of its own. */
export function domainSummaries(laws: readonly LawPlace[], variants: LawVariants | null, checks: LawChecks, today: Date): DomainSummary[] {
  const keys = [...new Set(laws.flatMap((law) => (law.scope === 'product' ? [] : [law.domain, ...law.also])))];
  const domains = keys.length === 0 && laws.length > 0 ? ['product'] : keys;
  return domains.map((key) => domainSummary(key, laws, variants, checks, today));
}

/** A domain's line: `invoicing  12 laws · 9 verified · 1 stale · 1 not testable · 1 never checked`, ` · complete` when it is. */
export function domainSummaryLine(summary: DomainSummary): string {
  const counts = [
    `${String(summary.laws)} ${summary.laws === 1 ? 'law' : 'laws'}`,
    `${String(summary.verified)} verified`,
    `${String(summary.stale)} stale`,
    `${String(summary.notTestable)} not testable`,
    `${String(summary.neverChecked)} never checked`,
    ...(summary.complete ? ['complete'] : []),
  ];
  return `${summary.domain}  ${counts.join(' · ')}`;
}

/** What changed between two versions of the file: the records added, removed, and each changed one's fields. */
export type LawChecksDiff = {
  added: LawCheck[];
  removed: LawCheck[];
  changed: { id: string; setup: Record<string, string>; fields: FieldChange[] }[];
};

const NONE = '—';

/** A record's identity: its id and its setup, whatever the order of the setup's keys, and which of the records sharing both it is. */
function keyed(file: LawChecks | null): Map<string, LawCheck> {
  const seen = new Map<string, number>();
  return new Map(
    (file?.checks ?? []).map((check) => {
      const identity = `${check.id} ${JSON.stringify(Object.entries(check.setup).sort(([a], [b]) => a.localeCompare(b)))}`;
      const nth = seen.get(identity) ?? 0;
      seen.set(identity, nth + 1);
      return [`${identity} #${String(nth)}`, check];
    }),
  );
}

/** The fields of a record a change is printed for, in order. */
const FIELDS = ['how', 'on', 'release', 'reason', 'note'] as const;

/**
 * What changed from `base` to `head` (either `null` when the file is absent there): the records added and
 * removed (a record is its id and its setup), and per record on both sides each field that differs as
 * `old → new` (`on: 2026-11-01 → 2026-11-30`, a field left empty reading `—`). Nothing changed: three empty lists.
 */
export function lawChecksDiff(base: LawChecks | null, head: LawChecks | null): LawChecksDiff {
  const before = keyed(base);
  const after = keyed(head);
  const changed = [...after].flatMap(([key, check]) => {
    const old = before.get(key);
    if (old === undefined) return [];
    const fields = FIELDS.filter((field) => old[field] !== check[field]).map((field) => ({ field, from: old[field] ?? NONE, to: check[field] ?? NONE }));
    return fields.length === 0 ? [] : [{ id: check.id, setup: check.setup, fields }];
  });
  return {
    added: [...after].filter(([key]) => !before.has(key)).map(([, check]) => check),
    removed: [...before].filter(([key]) => !after.has(key)).map(([, check]) => check),
    changed,
  };
}

/** Where a product's checks were found: none, read, or a file that does not read, with the one note every reader shows. */
export type LawChecksFound =
  | { state: 'none' }
  | { state: 'read'; file: string; checks: LawChecks }
  | { state: 'unreadable'; file: string; problems: string[]; note: string };

/** The file at `path`, read: its checks, or its problems and the note naming the first. */
function foundAt(path: string, source: string): LawChecksFound {
  const read = parseLawChecks(source);
  if (read.ok) return { state: 'read', file: path, checks: read.value };
  return { state: 'unreadable', file: path, problems: read.problems, note: `law checks: ${path} does not read — ${read.problems[0] ?? 'no problem named'}` };
}

/** The checks of a knowledge pack's files (`knowledgeRoot` the folder its config names), as `lawVariantsOfPackFiles` reads its variants. */
export function lawChecksOfPackFiles(files: readonly { path: string; content: string }[], knowledgeRoot = '.omni-loop/knowledge'): LawChecksFound {
  const path = `${knowledgeRoot}/product/${LAW_CHECKS_FILE}`;
  const file = files.find((one) => one.path === path);
  return file === undefined ? { state: 'none' } : foundAt(path, file.content);
}

/** The checks of the knowledge folder at `ctx`, with the file's size in bytes when there is one. */
export function readLawChecks({ ctx, source = diskSource(ctx.root) }: { ctx: KnowledgeCtx; source?: KnowledgeSource }): LawChecksFound & { bytes?: number } {
  if (!source.files(productDir(ctx)).includes(LAW_CHECKS_FILE)) return { state: 'none' };
  const path = `${productDir(ctx)}/${LAW_CHECKS_FILE}`;
  const content = source.read(path);
  return { ...foundAt(path, content), bytes: new TextEncoder().encode(content).length };
}
