import 'server-only';
import { cache } from 'react';
import { log } from 'omni-loop/kit/lib/log/log.ts';
import { lawOwnerParts, parseConfig } from 'omni-loop/kit/lib/config.ts';
import type { BusinessLaw } from 'omni-loop/kit/lib/knowledge/business-laws.ts';
import { lawChecksOfPackFiles, parseLawChecks, type LawChecks } from 'omni-loop/kit/lib/knowledge/law-checks.ts';
import { lawVariantsOfPackFiles, parseLawVariants, type LawVariants } from 'omni-loop/kit/lib/knowledge/law-variants.ts';
import { lawsOfPackFiles } from '../business-laws/law-home';
import { knowledgePacksRepository, type FileRow, type KnowledgePacksDb } from '../knowledge-packs/knowledge-packs.repository';
import { knowledgeReader } from './constituents/knowledge-reader';
import { lawCountOf, lawHomeOfRepositories, noHomeWhy, type LawsRead } from './business-laws-section';
import { lawVariantCountOf } from './law-variants-section';
import type { KnowledgeTabView } from './KnowledgeTab';
import { productRepositoriesOf } from './repositories/repositories.repository';

// What the Business laws section reads (PRD 2632 s6), as the signed-in person, so row-level security decides
// what each read returns (BR-PRODUCT-63): the product's repositories, then the newest knowledge pack of its
// law home (its plan repository, else its only repository). A pack is merged law only: a pull request's
// change to a law shows nothing here. The knowledge folder and the owners come from the config the pack holds.
// Nothing is written. A read that fails is `unreadable`, and the section says so.

const CONFIG_PATH = '.omni-loop/config.yml';

/** Where the pack's knowledge folder is and who owns the laws, from its config; the defaults when it has none or cannot be read. */
function configOf(files: readonly FileRow[], home: string): { knowledgeRoot: string | undefined; owners: string[] } {
  const config = files.find((file) => file.path === CONFIG_PATH);
  if (config === undefined) return { knowledgeRoot: undefined, owners: [] };
  try {
    const read = parseConfig(config.content, `${home}:${CONFIG_PATH}`, { ignoreUnknownKeys: true });
    return { knowledgeRoot: read.paths.knowledge.replace(/^\.\/+/, '').replace(/\/+$/, ''), owners: read.laws.owners.map((entry) => lawOwnerParts(entry).owner) };
  } catch {
    return { knowledgeRoot: undefined, owners: [] };
  }
}

/** The laws of `home`'s newest pack, as `db` reads it, with the law variants of the same files: a variants file that does not read leaves the laws read, its note in `variants`. */
export async function readLawsOf(db: KnowledgePacksDb, home: string): Promise<LawsRead> {
  const packs = knowledgePacksRepository(db);
  const pack = await packs.pack(home, null);
  if (!pack.ok) return { state: 'none', why: 'unreadable' };
  if (pack.value === null) return { state: 'none', why: 'no-pack' };
  const files = await packs.files(pack.value.id);
  if (!files.ok) return { state: 'none', why: 'unreadable' };
  const { knowledgeRoot, owners } = configOf(files.value, home);
  return { state: 'read', home, sha: pack.value.sha, laws: lawsOfPackFiles(files.value, knowledgeRoot), owners, variants: lawVariantsOfPackFiles(files.value, knowledgeRoot), checks: lawChecksOfPackFiles(files.value, knowledgeRoot), today: new Date() };
}

/** A fictional two-dimension variants file for the demo (PRD 3475): Country, which a verification covers, and Rollout group; one variant on a rollout, one law that holds only in Belgium. */
const DEMO_VARIANTS_FILE = {
  version: 2, about: 'What differs, and where, in the demo.', staleAfterDays: 30,
  dimensions: [
    { id: 'country', label: 'Country', cover: true, values: [{ id: 'FR', label: 'France' }, { id: 'BE', label: 'Belgium' }] },
    { id: 'rollout', label: 'Rollout group', values: [{ id: 'INTERNAL', label: 'Internal' }, { id: 'BETA', label: 'Beta' }, { id: 'GENERAL', label: 'General' }] },
  ],
  holds: { 'BL-INVOICING-2': { country: ['BE'] } },
  variants: [{
    id: 'zero-total-warning', condition: { kind: 'flag', key: 'zero-total-warning' }, feature: 'Warns before an empty invoice',
    on: 'Warns when the total is zero.', off: 'Refuses without saying why.',
    audiences: { rollout: { INTERNAL: 'on', BETA: 'on', GENERAL: 'off' } }, laws: ['BL-INVOICING-1'], legal: [],
    checked: { how: 'live', on: '2026-11-20', release: 'v1.4.0', note: null },
  }],
};

/** Fictional checks for the demo, a law of each status on the demo's day: verified, stale in Belgium, never checked, not testable. */
const DEMO_CHECKS_FILE = {
  version: 1, staleAfterDays: 30,
  checks: [
    { id: 'BL-INVOICING-1', how: 'live', setup: { country: 'FR' }, on: '2026-11-27', release: 'v1.4.0' },
    { id: 'BL-INVOICING-1', how: 'live', setup: { country: 'BE' }, on: '2026-11-20', release: 'v1.4.0' },
    { id: 'BL-INVOICING-2', how: 'code', setup: { country: 'BE' }, on: '2026-09-01' },
    { id: 'BL-INVOICING-4', how: 'untestable', setup: { country: 'FR' }, on: '2026-11-25', reason: 'Only visible in the database' },
    { id: 'BL-INVOICING-4', how: 'untestable', setup: { country: 'BE' }, on: '2026-11-25', reason: 'Only visible in the database' },
  ],
};

function demoVariants(): LawVariants {
  const read = parseLawVariants(JSON.stringify(DEMO_VARIANTS_FILE));
  if (!read.ok) throw new Error(`the demo's law variants do not read: ${read.problems.join('; ')}`);
  return read.value;
}

function demoChecks(): LawChecks {
  const read = parseLawChecks(JSON.stringify(DEMO_CHECKS_FILE));
  if (!read.ok) throw new Error(`the demo's law checks do not read: ${read.problems.join('; ')}`);
  return read.value;
}

const demoLaw = (n: number, statement: string, why: string): BusinessLaw => ({
  id: `BL-INVOICING-${String(n)}`, statement, why, also: [], scope: 'domain', domain: 'invoicing',
  file: '.omni-loop/knowledge/domains/invoicing/business-laws.md', problems: [],
});

/** Fictional laws for the demo, so the section can be seen without a database. */
const DEMO: LawsRead = {
  state: 'read',
  home: 'demo/widgets',
  sha: '0000000000000000000000000000000000000000',
  owners: ['anna'],
  variants: { state: 'read', file: '.omni-loop/knowledge/product/law-variants.json', variants: demoVariants() },
  checks: { state: 'read', file: '.omni-loop/knowledge/product/law-checks.json', checks: demoChecks() },
  today: new Date('2026-11-30T00:00:00Z'),
  laws: [
    demoLaw(1, 'An invoice can be sent only when its total including tax is above zero.', 'A customer who receives an empty invoice stops trusting the contractor.'),
    demoLaw(2, 'A Belgian invoice carries the contractor\'s company number.', 'The tax office refuses an invoice without it.'),
    demoLaw(3, 'An invoice number is never reused.', 'Two invoices with one number cannot both be booked.'),
    demoLaw(4, 'Sent invoices are kept for ten years.', 'The contractor must be able to show them to the tax office.'),
  ],
};

async function readLaws(product: string): Promise<LawsRead> {
  const reader = await knowledgeReader();
  if (reader.kind === 'demo') return DEMO;
  if (reader.kind !== 'database') return { state: 'none', why: 'unreadable' };
  try {
    const repositories = await productRepositoriesOf(reader.db, product);
    if (repositories === null) return { state: 'none', why: 'unreadable' };
    const home = lawHomeOfRepositories(repositories);
    return home === null ? { state: 'none', why: noHomeWhy(repositories) } : await readLawsOf(reader.db, home);
  } catch (error) {
    log.error({ event: 'product-knowledge-business-laws', outcome: 'failed', message: error instanceof Error ? error.message : String(error) });
    return { state: 'none', why: 'unreadable' };
  }
}

/** One read per request, whichever of the sub-menu, the section and a domain's page asks first. */
export const loadBusinessLaws = cache(readLaws);

/** A page's view with the number of business laws, and of law variants, put on its tab, once the product was read and its laws too. */
export async function loadLawCount(view: KnowledgeTabView): Promise<KnowledgeTabView> {
  if (view.kind !== 'tab') return view;
  const read = await loadBusinessLaws(view.tab.product.id);
  const [laws, variants] = [lawCountOf(read), lawVariantCountOf(read)];
  return laws === null ? view : { ...view, tab: { ...view.tab, businessLaws: laws, ...(variants === null ? {} : { lawVariants: variants }) } };
}
