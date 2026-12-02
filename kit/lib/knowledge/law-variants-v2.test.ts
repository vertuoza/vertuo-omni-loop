// PRD 3475, s1: version 2 of `product/law-variants.json` declares dimensions, where a law holds (`holds`) and
// which dimensions a verification covers (`cover`). A version 1 file reads into the same model, as one
// dimension `audience`, so every reader works on one shape. The version 1 tests (law-variants.test.ts) stay
// untouched: they guard that a version 1 file reads, prints and diffs as it did. Every law, pack, flag and
// country here is fictional. The clock is always passed in.
import { describe, expect, it } from 'vitest';
import {
  holdsLines,
  holdsOf,
  LAW_VARIANTS_FILE,
  lawVariantProblems,
  lawVariantsDiff,
  lawVariantsOfPackFiles,
  lawVariantsOfVersion1,
  LawVariantsSchema,
  parseLawVariants,
  valuesHeldIn,
  variantCell,
  variantLines,
  variantStateIn,
  type LawVariants,
} from './law-variants.ts';

const TODAY = new Date('2026-11-27T10:00:00Z');
const LAWS = ['BL-PLANNING-2', 'BL-INVOICING-3'];

/** The spec's version 2 example, as an object a test may change before it is written as text. */
const example = () => ({
  version: 2,
  staleAfterDays: 30,
  dimensions: [
    { id: 'country', label: 'Country', cover: true, values: [{ id: 'FR', label: 'France' }, { id: 'BE', label: 'Belgium' }] },
    {
      id: 'rollout', label: 'Rollout group',
      values: [{ id: 'INTERNAL', label: 'Internal' }, { id: 'BETA', label: 'Beta' }, { id: 'GENERAL', label: 'General' }, { id: 'FINAL', label: 'Final' }],
    },
    { id: 'pack', label: 'Pack', values: [{ id: 'starter', label: 'Starter' }, { id: 'pro', label: 'Pro' }, { id: 'enterprise', label: 'Enterprise' }] },
    {
      id: 'tenant', label: 'Tenant',
      values: [{ id: 'new', label: 'New tenants', note: 'created after the flag was turned on' }, { id: 'existing', label: 'Existing tenants' }],
    },
  ] as { id: string; label: string; cover?: unknown; values: { id: string; label: string; note?: string }[] }[],
  holds: { 'BL-INVOICING-3': { country: ['BE'] } } as Record<string, Record<string, string[]>>,
  variants: [
    {
      id: 'smart-planning',
      condition: { kind: 'flag', key: 'smart-planning' },
      feature: 'Planning suggests a crew',
      on: 'The planning proposes a crew for each new job',
      off: 'Crews are picked by hand',
      audiences: {
        rollout: { INTERNAL: 'on', BETA: 'on', GENERAL: 'off', FINAL: 'off' },
        pack: { starter: 'off', pro: 'off', enterprise: 'on' },
      } as Record<string, Record<string, string>>,
      laws: ['BL-PLANNING-2'],
      legal: [] as string[],
      checked: { how: 'live', on: '2026-11-27', release: 'v3.15.9', note: null } as Record<string, unknown>,
    },
  ],
});

type Example = ReturnType<typeof example>;

/** The version 1 example of PRD 3375, which every version 1 reader still reads. */
const exampleV1 = () => ({
  version: 1,
  about: 'What differs between user types in the Expert+ pack.',
  staleAfterDays: 30,
  audiences: [
    { id: 'INTERNAL', label: 'Internal' },
    { id: 'BETA', label: 'Beta' },
    { id: 'GENERAL', label: 'General' },
    { id: 'FINAL', label: 'Final' },
    { id: 'new-tenants', label: 'New tenants', note: 'tenants created after the flag was turned on' },
  ] as { id: string; label: string; note?: string }[],
  variants: [
    {
      id: 'remove-absences-sidebar-rh',
      condition: { kind: 'flag', key: 'remove-absences-sidebar-rh' },
      feature: 'Where Absences are recorded',
      on: 'HR shows Time Entries only; Absences are recorded from the planning by person',
      off: 'HR also has an Absences planning (V1) where Absences are recorded',
      audiences: { INTERNAL: 'on', BETA: 'off', GENERAL: 'off', FINAL: 'off', 'new-tenants': 'on' } as Record<string, 'on' | 'off'>,
      laws: ['BL-PLANNINGANDTIMETRACKING-1', 'BL-PLANNINGANDTIMETRACKING-6'],
      legal: [] as string[],
      checked: { how: 'live' as const, on: '2026-11-27' as string | null, release: 'v3.15.9' as string | null, note: null as string | null },
    },
  ],
});

/** Problems of a file given as an object: its parse's, else its cross-field ones. */
function problemsOf(file: unknown, { laws = LAWS, today = TODAY }: { laws?: string[] | null; today?: Date } = {}): string[] {
  const result = parseLawVariants(JSON.stringify(file));
  return result.ok ? lawVariantProblems(result.value, { laws, today }) : result.problems;
}

function read(file: unknown): LawVariants {
  const result = parseLawVariants(JSON.stringify(file));
  if (!result.ok) throw new Error(result.problems.join('\n'));
  return result.value;
}

/** The example with `change` applied to a fresh copy. */
function changed(change: (file: Example) => void): Example {
  const file = example();
  change(file);
  return file;
}

/** The first variant of an example, which every example has. */
function first(file: Example): Example['variants'][number] {
  const variant = file.variants[0];
  if (variant === undefined) throw new Error('no variant');
  return variant;
}

describe('parseLawVariants, version 2 (PRD 3475)', () => {
  it('reads the spec example with no problem: cover defaults to false, every dimension and hold kept', () => {
    expect(problemsOf(example())).toEqual([]);
    const value = read(example());
    expect(value.version).toBe(2);
    expect(value.dimensions.map(({ id, cover }) => [id, cover])).toEqual([['country', true], ['rollout', false], ['pack', false], ['tenant', false]]);
    expect(value.dimensions[3]?.values[0]).toEqual({ id: 'new', label: 'New tenants', note: 'created after the flag was turned on' });
    expect(value.holds).toEqual({ 'BL-INVOICING-3': { country: ['BE'] } });
    expect(value.variants[0]?.audiences).toEqual({ rollout: { INTERNAL: 'on', BETA: 'on', GENERAL: 'off', FINAL: 'off' }, pack: { starter: 'off', pro: 'off', enterprise: 'on' } });
  });

  it('reads a file with no holds as holding everywhere, and reads through the exported schema too', () => {
    expect(read(changed((f) => { Reflect.deleteProperty(f, 'holds'); })).holds).toEqual({});
    expect(LawVariantsSchema.parse(example())).toEqual(read(example()));
  });

  it('keeps BR-PRODUCT-179: a variant\'s check may leave out its day, release and note', () => {
    const file = changed((f) => { first(f).checked = { how: 'unchecked' }; });
    expect(read(file).variants[0]?.checked).toEqual({ how: 'unchecked', on: null, release: null, note: null });
  });

  it('refuses every field off the schema, naming each by its JSON path', () => {
    const file = changed((f) => {
      Object.assign(f, { version: 1, audiences: [] });
      Object.assign(f.dimensions[0] ?? {}, { cover: 'yes', lable: 'x' });
      Object.assign(f.dimensions[1] ?? {}, { values: [] });
      f.holds = { 'BL-INVOICING-3': {}, 'L-COOK-1': { country: [] } };
      first(f).audiences = { rollout: {}, pack: { pro: 'maybe' } };
    });
    expect(problemsOf(file)).toEqual([
      'version — must be 2',
      'dimensions[0].cover — must be true or false',
      'dimensions[0].lable — not a known field',
      'dimensions[1].values — must hold at least 1',
      'holds.BL-INVOICING-3 — must name at least one dimension',
      'holds.L-COOK-1.country — must hold at least 1',
      'variants[0].audiences.rollout — must map at least one value',
      'variants[0].audiences.pack.pro — must be "on" or "off"',
      'audiences — not a known field',
    ]);
  });

  it('refuses no dimension at all, and a variant naming none', () => {
    expect(problemsOf({ ...example(), dimensions: [] })).toEqual(['dimensions — must hold at least 1']);
    expect(problemsOf(changed((f) => { first(f).audiences = {}; }))).toEqual(['variants[0].audiences — must map at least one dimension']);
  });

  it('refuses an undeclared dimension or value, in a variant or in holds, and a duplicate id, by path (acceptance 2)', () => {
    const file = changed((f) => {
      first(f).audiences = { rollout: { INTERNAL: 'on', BETTA: 'off' }, region: { north: 'on' } };
      f.holds = { 'BL-INVOICING-3': { country: ['ES', 'BE'], region: ['north'] } };
      f.dimensions.push({ id: 'pack', label: 'Pack again', values: [{ id: 'x', label: 'X' }] });
      f.dimensions[0]?.values.push({ id: 'FR', label: 'France again' });
    });
    expect(problemsOf(file)).toEqual([
      'dimensions[0].values[2].id — FR is already declared at dimensions[0].values[0]',
      'dimensions[4].id — pack is already declared at dimensions[2]',
      'holds.BL-INVOICING-3.country[0] — ES is not a value of country',
      'holds.BL-INVOICING-3.region — not a declared dimension',
      'variants[0].audiences.rollout.BETTA — not a value of rollout',
      'variants[0].audiences.region — not a declared dimension',
    ]);
  });

  it('refuses a holds id that is none of the folder\'s laws nor shaped L-<CODE>-<n>, and looks none up when given no laws', () => {
    const file = changed((f) => { f.holds = { 'BL-QUOTES-9': { country: ['FR'] }, 'L-COOK-1': { country: ['FR'] }, 'BL-INVOICING-3': { country: ['BE'] } }; });
    expect(problemsOf(file)).toEqual(['holds.BL-QUOTES-9 — BL-QUOTES-9 is none of this knowledge folder\'s business laws, nor shaped L-<CODE>-<n>']);
    expect(problemsOf(file, { laws: null })).toEqual([]);
  });

  it('refuses a variant\'s law the folder does not hold and a day after today, as version 1 does', () => {
    const file = changed((f) => {
      first(f).laws = ['BL-QUOTES-9'];
      first(f).checked = { how: 'live', on: '2026-11-28', release: null, note: null };
    });
    expect(problemsOf(file)).toEqual([
      'variants[0].laws[0] — BL-QUOTES-9 is none of this knowledge folder\'s business laws',
      'variants[0].checked.on — 2026-11-28 is after today, 2026-11-27',
    ]);
  });
});

describe('a version 1 file in the version 2 model (PRD 3475)', () => {
  it('reads as one dimension audience, its values the audiences, each variant\'s map under it, no holds and nothing covered', () => {
    const value = read(exampleV1());
    expect(value.version).toBe(1);
    expect(value.dimensions).toEqual([{ id: 'audience', label: 'Audience', cover: false, values: exampleV1().audiences }]);
    expect(value.holds).toEqual({});
    expect(value.variants[0]?.audiences).toEqual({ audience: exampleV1().variants[0]?.audiences });
  });

  it('is the model lawVariantsOfVersion1 makes of a version 1 value, as a reader holding one builds it', () => {
    expect(lawVariantsOfVersion1({ ...exampleV1(), version: 1 })).toEqual(read(exampleV1()));
  });

  it('reads as version 1 any file that declares no dimensions, so its problems read as they did', () => {
    expect(problemsOf({ version: 2 })).toEqual(['version — must be 1', 'audiences — is missing', 'variants — is missing']);
  });
});

describe('variantLines and holdsLines, version 2 (PRD 3475)', () => {
  it('names each dimension a variant is on for, joined with ; (acceptance 3)', () => {
    expect(variantLines(read(example()), 'BL-PLANNING-2', TODAY)).toEqual([
      'Differs for: Rollout group Internal, Beta; Pack Enterprise — Planning suggests a crew (flag smart-planning) · checked live 2026-11-27 · v3.15.9',
    ]);
  });

  it('prints a one-dimension file exactly as version 1 did, and none when it is on for nobody', () => {
    const one = changed((f) => {
      f.dimensions = f.dimensions.filter(({ id }) => id === 'rollout');
      f.holds = {};
      first(f).audiences = { rollout: { INTERNAL: 'on', BETA: 'on', GENERAL: 'off' } };
    });
    expect(variantLines(read(one), 'BL-PLANNING-2', TODAY)).toEqual([
      'Differs for: Internal, Beta — Planning suggests a crew (flag smart-planning) · checked live 2026-11-27 · v3.15.9',
    ]);
    const nobody = changed((f) => { first(f).audiences = { rollout: { BETA: 'off' }, pack: { pro: 'off' } }; });
    expect(variantLines(read(nobody), 'BL-PLANNING-2', TODAY)).toEqual([
      'Differs for: none — Planning suggests a crew (flag smart-planning) · checked live 2026-11-27 · v3.15.9',
    ]);
  });

  it('says where a law holds when holds restricts it, dimensions joined with ; (acceptance 3)', () => {
    expect(holdsLines(read(example()), 'BL-INVOICING-3')).toEqual(['Holds in: Country Belgium']);
    expect(holdsLines(read(example()), 'BL-PLANNING-2')).toEqual([]);
    const two = changed((f) => { f.holds = { 'L-COOK-1': { pack: ['pro', 'enterprise'], country: ['FR', 'BE'] } }; });
    expect(holdsLines(read(two), 'L-COOK-1')).toEqual(['Holds in: Country France, Belgium; Pack Pro, Enterprise']);
    expect(holdsLines(read(exampleV1()), 'BL-PLANNINGANDTIMETRACKING-1')).toEqual([]);
  });

  it('gives what holds restricts as dimensions and values with their labels, and the values a law holds in on one dimension', () => {
    const file = read(example());
    expect(holdsOf(file, 'BL-INVOICING-3')).toEqual([{ dimension: { id: 'country', label: 'Country' }, values: [{ id: 'BE', label: 'Belgium' }] }]);
    expect(holdsOf(file, 'BL-PLANNING-2')).toEqual([]);
    expect(valuesHeldIn(file, 'BL-INVOICING-3', 'country')).toEqual(['BE']);
    expect(valuesHeldIn(file, 'BL-PLANNING-2', 'country')).toEqual(['FR', 'BE']);
    expect(valuesHeldIn(file, 'BL-INVOICING-3', 'pack')).toEqual(['starter', 'pro', 'enterprise']);
    expect(valuesHeldIn(file, 'BL-INVOICING-3', 'region')).toEqual([]);
  });
});

describe('a variant in a setup (PRD 3475)', () => {
  const variant = () => {
    const file = changed((f) => { first(f).audiences = { rollout: { INTERNAL: 'on', BETA: 'on', GENERAL: 'off' }, pack: { pro: 'off', enterprise: 'on' } }; });
    const value = read(file).variants[0];
    if (value === undefined) throw new Error('no variant');
    return value;
  };

  it('reads a cell on, off, unknown for a value left out, and any for a dimension it does not name', () => {
    expect(variantCell(variant(), 'rollout', 'BETA')).toBe('on');
    expect(variantCell(variant(), 'rollout', 'GENERAL')).toBe('off');
    expect(variantCell(variant(), 'rollout', 'FINAL')).toBe('unknown');
    expect(variantCell(variant(), 'country', 'FR')).toBe('any');
  });

  it('is on when every dimension it names is on, off when one is off, unknown otherwise', () => {
    expect(variantStateIn(variant(), { rollout: 'BETA', pack: 'enterprise', country: 'FR' })).toBe('on');
    expect(variantStateIn(variant(), { rollout: 'BETA', pack: 'pro' })).toBe('off');
    expect(variantStateIn(variant(), { rollout: 'FINAL', pack: 'pro' })).toBe('off');
    expect(variantStateIn(variant(), { rollout: 'FINAL', pack: 'enterprise' })).toBe('unknown');
    expect(variantStateIn(variant(), { rollout: 'BETA' })).toBe('unknown');
  });
});

describe('lawVariantsDiff across versions (PRD 3475)', () => {
  /** The version 1 example rewritten in version 2: its audiences split into rollout and tenant. */
  const rewrite = () => ({
    version: 2,
    about: exampleV1().about,
    staleAfterDays: 30,
    dimensions: [
      { id: 'rollout', label: 'Rollout group', values: exampleV1().audiences.slice(0, 4) },
      { id: 'tenant', label: 'Tenant', values: [{ id: 'new', label: 'New tenants' }, { id: 'existing', label: 'Existing tenants' }] },
    ],
    variants: exampleV1().variants.map((variant) => ({
      ...variant,
      audiences: { rollout: { INTERNAL: 'on', BETA: 'off', GENERAL: 'off', FINAL: 'off' }, tenant: { new: 'on' } },
    })),
  });

  it('lists dimension changes only for a version 1 file rewritten in version 2', () => {
    expect(lawVariantsDiff(read(exampleV1()), read(rewrite()))).toEqual({
      added: [],
      removed: [],
      changed: [{
        id: 'remove-absences-sidebar-rh',
        feature: 'Where Absences are recorded',
        fields: [
          { field: 'rollout.INTERNAL', from: '—', to: 'on' },
          { field: 'rollout.BETA', from: '—', to: 'off' },
          { field: 'rollout.GENERAL', from: '—', to: 'off' },
          { field: 'rollout.FINAL', from: '—', to: 'off' },
          { field: 'tenant.new', from: '—', to: 'on' },
          { field: 'INTERNAL', from: 'on', to: '—' },
          { field: 'BETA', from: 'off', to: '—' },
          { field: 'GENERAL', from: 'off', to: '—' },
          { field: 'FINAL', from: 'off', to: '—' },
          { field: 'new-tenants', from: 'on', to: '—' },
        ],
      }],
    });
  });

  it('finds no change when version 2 keeps the one dimension audience', () => {
    const same = {
      ...rewrite(),
      dimensions: [{ id: 'audience', label: 'Audience', values: exampleV1().audiences }],
      variants: exampleV1().variants.map((variant) => ({ ...variant, audiences: { audience: variant.audiences } })),
    };
    expect(lawVariantsDiff(read(exampleV1()), read(same))).toEqual({ added: [], removed: [], changed: [] });
  });
});

describe('lawVariantsOfPackFiles, version 2 (PRD 3475)', () => {
  it('reads a version 2 file of the pack into the model', () => {
    const path = `.omni-loop/knowledge/product/${LAW_VARIANTS_FILE}`;
    expect(lawVariantsOfPackFiles([{ path, content: JSON.stringify(example()) }])).toEqual({ state: 'read', file: path, variants: read(example()) });
  });
});
