// The rule books a plan made with sub-sessions is graded against (PRD omni-loop-37, `./plan-rules.ts`):
// what ADRs and laws each repository holds, read from where `omni plan check` already reads that
// repository's flow.
//
// - The repository that runs the check reads its own knowledge: its decision records
//   (`paths.adr`, `ADR-<nnnn>`), every entry of its registers (`paths.knowledge`: rules, invariants,
//   principles, contracts) and its business laws (`BL-<CODE>-<n>`). It holds ADRs or laws when it
//   has a decision record, a locked law or a business law.
// - In a plan repository, a target is read where `targetFlows` (`../plan-repo/copy-flow.ts`) reads
//   its flow: its newest fetched knowledge pack (the target's own knowledge folder at one commit, at
//   the paths its committed config names), else its imported copy under `<paths.knowledge>/repos/<name>/`.
//   A target with neither has no rule book: its lines are checked for their form alone.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { mainCheckout } from '../dossier/local.ts';
import { readBusinessLaws } from '../knowledge/business-laws.ts';
import { newestPack } from '../knowledge/packs/store.ts';
import { isLaw, readKnowledge } from '../knowledge/registers.ts';
import { copyFolder } from '../plan-repo/copy-flow.ts';
import { targetsOf } from '../plan-repo/target-list.ts';
import { readDecisions } from '../playbook/decisions.ts';
import type { Config } from '../types.ts';
import type { RuleBook } from './plan-rules.ts';

/** Where a repository's knowledge sits, relative to `root`. */
export type KnowledgeAt = { root: string; knowledge: string; adr: string };

/** The kit's default knowledge paths, as a config without `paths` reads them. */
const DEFAULT_KNOWLEDGE = '.omni-loop/knowledge';
const DEFAULT_ADR = '.omni-loop/knowledge/adr';

/** The folders, under a knowledge folder, that hold its registers. */
const REGISTERS = ['product', 'domains', 'cross-domain'];

/** The rule book of the knowledge at `at`; `null` when it holds no register folder and no ADR folder
 * (a copy holding only a target's flow says nothing of its rules). */
export function ruleBookAt(at: KnowledgeAt): RuleBook | null {
  const folders = [...REGISTERS.map((name) => join(at.knowledge, name)), at.adr];
  if (!folders.some((folder) => existsSync(join(at.root, folder)))) return null;
  const records = readDecisions({ ctx: { root: at.root, layout: { adrDir: at.adr } } }).records;
  const ctx = { root: at.root, layout: { knowledgeRoot: at.knowledge } };
  const { entries } = readKnowledge({ ctx });
  const businessLaws = readBusinessLaws({ ctx });
  return {
    holds: records.length > 0 || entries.some(isLaw) || businessLaws.length > 0,
    ids: new Set([...records.map((record) => `ADR-${record.number}`), ...entries.map((entry) => entry.id), ...businessLaws.map((law) => law.id)]),
  };
}

/** The part of an `owner/name` slug after the `/`: the name a plan's `repo` column uses. */
const shortName = (slug: string): string => slug.slice(slug.indexOf('/') + 1);

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** The knowledge and ADR paths a committed config's text names, the kit's defaults where it names none. */
function pathsOf(source: string | null): { knowledge: string; adr: string } {
  let raw: unknown = null;
  try {
    raw = source === null ? null : parse(source);
  } catch {
    // a config the pack cannot parse names nothing: the defaults stand
  }
  const paths = isRecord(raw) && isRecord(raw.paths) ? raw.paths : {};
  return {
    knowledge: typeof paths.knowledge === 'string' ? paths.knowledge : DEFAULT_KNOWLEDGE,
    adr: typeof paths.adr === 'string' ? paths.adr : DEFAULT_ADR,
  };
}

/** `repo`'s rule book from its newest fetched pack, in this checkout or the main one; `null` with none. */
function packRuleBook(repo: string, root: string): RuleBook | null {
  const main = mainCheckout(root);
  for (const where of main === null || main === root ? [root] : [root, main]) {
    const pack = newestPack(where, repo);
    if (pack === null) continue;
    const config = join(where, pack.folder, '.omni-loop/config.yml');
    const { knowledge, adr } = pathsOf(existsSync(config) ? readFileSync(config, 'utf8') : null);
    return ruleBookAt({ root: where, knowledge: join(pack.folder, knowledge), adr: join(pack.folder, adr) });
  }
  return null;
}

/**
 * Each repository's rule book, by the short name a plan's `repo` column uses (see the module note):
 * this repository's under `null` and its own short name, then each target's that a pack or a copy
 * holds. A repository whose knowledge cannot be found is absent.
 */
export function ruleBooks({ root, config }: { root: string; config: Config }): Map<string | null, RuleBook> {
  const books = new Map<string | null, RuleBook>();
  const own = ruleBookAt({ root, knowledge: config.paths.knowledge, adr: config.paths.adr });
  if (own !== null) {
    books.set(null, own);
    if (config.repo.slug !== null) books.set(shortName(config.repo.slug), own);
  }
  for (const { repo } of targetsOf({ config }) ?? []) {
    const folder = copyFolder(repo, { ctx: { config } });
    const book = packRuleBook(repo, root) ?? ruleBookAt({ root, knowledge: folder, adr: join(folder, 'adr') });
    if (book !== null) books.set(shortName(repo), book);
  }
  return books;
}
