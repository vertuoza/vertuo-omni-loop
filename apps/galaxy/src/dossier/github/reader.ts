// The only code in galaxy that reads a repository (PRD 426, part 1): for a numbered dossier, its
// home repository's PRD on GitHub, as the Omni Loop App. It finds the App's installation on the
// repository (not the workspace's stored one, so a workspace made before PRD 359 works too), creates
// an installation token and keeps it in server memory until a minute before it expires, reads the
// repository's own `.omni-loop` config for its branch shapes and delivery path (no branch name or
// path is written here), finds the PRD's folder and topic, then reads the issue, the most recent
// pull request on each of the phase-0, feature and retro branches, and the sub-PRs merged into the
// feature branch, the outbox (the feature branch's open items and settled.md before shipping, the
// shipped folder's after; items parsed by the kit's own reader) and the feature PR's outbox comment,
// found by its marker (s2), and the retro's retro.md (./retro.ts, s3). From the feature PR's comments it
// also keeps the outbox comment's numbering and the answers nobody has settled yet (PRD 251, s9,
// ./replies.ts), and from settled.md the adopted mediums, each read back as its item. While the feature PR
// is open, one GraphQL read gives its care state (PRD 790, s2, ./care.ts). Each of those
// reads fails on its own (`UNREAD`); the App not installed, or no config, and the whole summary is null. Every answer, null included, is cached 60 s per dossier.
// Concurrent reads of one dossier share one promise, and a repository's config is read once per
// 60-second window whatever the number of its PRDs (PRD 657, s6).
// Every call made with the installation token goes through the shared, budget-aware client
// (packages/github, PRD 902, s1): a page's read is `interactive`, a recount's `background`. A read the
// budget refused (deferred or paused) is said once by the client, never per part, and is not kept, so
// the next caller asks again.
// The token never leaves this module: the summary holds only numbers, states and github.com links.
import { parseConfig } from 'omni-loop/kit/lib/config.ts';
import { defined, group } from 'omni-loop/kit/lib/narrow.ts';
import { parseFolderName } from 'omni-loop/kit/lib/layout.ts';
import { makeMarkers } from 'omni-loop/kit/lib/markers.ts';
import { parseOutboxItem, SETTLED_FILE } from 'omni-loop/kit/lib/outbox/outbox.ts';
import { ADOPTED_VERDICT, parseSettledEntries } from 'omni-loop/kit/lib/outbox/settle.ts';
import { githubClient, type GithubStore, type Priority } from '@omni/github';
import { z } from 'zod';
import { orThrow, parseRow } from '../../data/parse-rows';
import { CARE_QUERY, parseCare, type CareState } from './care';
import { readConceptFacts, readFix, type ConceptFacts, type FixSummary } from './fix';
import { outboxReplies, type KitAdopted, type KitItem, type PrComment } from './replies';
import { readRetro } from './retro';
import { githubApp, REPO, type AppCredentials, type InstallationToken } from '../../signup/github-app';
import { ownsRepository, type AccountOf } from '../../signup/owns-repository';
import { isBudgetRefusal, readPart, UNREAD, type GithubSummary, type IssueRef, type Outbox, type OutboxDetails, type OutboxItem, type OutboxReplies, type PullRef, type Read, type SettledItem } from './summary';
import { CommentIdSchema, type IssueNumber, IssueNumberSchema, type PrdNumber, type PrNumber, PrNumberSchema } from 'omni-loop/kit/lib/ids.ts';

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const GITHUB = 'https://api.github.com';
/** How long a summary is kept per dossier. */
export const SUMMARY_TTL_MS = 60_000;
/** A token is renewed this long before it expires. */
export const TOKEN_MARGIN_MS = 60_000;
const CONFIG_PATH = '.omni-loop/config.yml';
const TOPIC = '([a-z0-9]+(?:-[a-z0-9]+)*)';

/** What the reader needs of a dossier: its id (the cache key), its workspace (whose GitHub account must own the home repository
 * for the App to read it: ../../signup/owns-repository.ts), its home repository and its PRD. */
export type DossierRef = { id: string; workspace_id: string; home_repo: string; prd: PrdNumber };

/** A fix (PRD 627, s5): its issue's number is its `prd`. */
export type FixRef = { id: string; workspace_id: string; home_repo: string; prd: IssueNumber };

/** What the reader takes from the repository's config. */
type RepoConfig = {
  defaultBranch: string;
  branches: { feature: string; phase0: string; retro: string };
  delivery: string;
  links: { feature: string; phase0: string };
  markers: ReturnType<typeof makeMarkers>;
  /** A fix's branch shape and the labels its list row reads (PRD 627, s5). */
  fix: { branch: string; risk: string[]; regression: string };
  /** A concept's branch shape (PRD 1272, s4). */
  concept: string;
};

const Pull = z.object({
  number: PrNumberSchema,
  html_url: z.url(),
  state: z.enum(['open', 'closed']),
  draft: z.boolean().optional().default(false),
  merged_at: z.string().nullable().optional().default(null),
  created_at: z.string(),
  head: z.object({ ref: z.string() }),
  body: z.string().nullable().optional().default(null),
});
type Pull = z.infer<typeof Pull>;
const Pulls = z.array(Pull);
const Issue = z.object({ number: IssueNumberSchema, html_url: z.url(), state: z.enum(['open', 'closed']) });
const Entries = z.array(z.object({ name: z.string(), type: z.string() }));
const Comments = z.array(z.object({
  id: CommentIdSchema,
  html_url: z.url(),
  body: z.string().nullable().optional().default(null),
  created_at: z.string().optional(),
  user: z.object({ login: z.string() }).nullable().optional(),
  author_association: z.string().optional(),
}));

/** The pull request a branch counts: the most recent open or merged one; a closed, unmerged one is absent. */
export function latestPull(pulls: readonly Pull[]): PullRef | null {
  const counted = pulls.filter((p) => p.state === 'open' || p.merged_at !== null)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.number - a.number);
  const [pull] = counted;
  return pull
    ? { number: pull.number, url: pull.html_url, state: pull.state === 'open' ? 'open' : 'merged', draft: pull.draft, mergedAt: pull.merged_at }
    : null;
}

const fill = (shape: string, values: Record<string, string>) =>
  shape.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const path = (p: string) => p.split('/').map(encodeURIComponent).join('/');

function repoConfig(text: string): RepoConfig {
  const config = parseConfig(text, CONFIG_PATH);
  return {
    defaultBranch: config.repo.defaultBranch,
    branches: { feature: config.branches.feature, phase0: config.branches.phase0, retro: config.branches.retro },
    delivery: config.paths.delivery.replace(/\/+$/, ''),
    links: { feature: config.prLinks.feature, phase0: config.prLinks.phase0 },
    markers: makeMarkers(config.markers.prefix),
    fix: {
      branch: config.branches.fix,
      risk: [config.labels.riskCritical, config.labels.riskHigh, config.labels.riskMedium, config.labels.riskLow],
      regression: config.labels.regression,
    },
    concept: config.branches.concept,
  };
}

type ParsedItem = KitItem & { rank: OutboxItem['rank']; bearsOn: string };

/** An item as the kit's parser reads it; null, said on the server's log, when it is not well formed. */
function parsedItem(text: string, file: string | null): ParsedItem | null {
  const parsed = parseOutboxItem(text, { file });
  if (parsed.ok) return parsed.item;
  console.error(`PRD page: an outbox item could not be read: ${parsed.errors.join('; ')}`);
  return null;
}

const DETAIL_FIELDS = [
  ['decide', 'whatIHadToDecide'], ['meanwhile', 'whatIDidMeanwhile'], ['cost', 'whatItCostsToChangeLater'], ['unknown', 'whatICouldNotKnow'],
] as const;

/** An item's options, as the kit's parser writes them; anything else shows none. */
const ItemOptions = z.array(z.object({ letter: z.string(), text: z.string() }));

/** A GraphQL answer: its data, or the errors that say why it has none. */
const GraphqlAnswer = z.object({ data: z.unknown().optional(), errors: z.array(z.object({ message: z.string().optional() })).optional() }).nullable();

/** An item as the Outbox tab shows it. */
function outboxItem({ id, rank, bearsOn, sections }: ParsedItem): OutboxItem {
  const text_ = (key: string) => {
    const value = sections[key];
    return typeof value === 'string' ? value : null;
  };
  const details: OutboxDetails = {};
  for (const [key, field] of DETAIL_FIELDS) {
    const text = text_(field);
    if (text !== null) details[key] = text;
  }
  return {
    id,
    rank,
    question: text_('questionPlain') ?? text_('whatIHadToDecide') ?? id,
    decision: text_('decisionPlain') ?? text_('whatIDidMeanwhile'),
    options: ItemOptions.safeParse(sections.options).data ?? [],
    personSteps: text_('personSteps'),
    bearsOn,
    intro: text_('introFun'),
    punchline: text_('punchlineFun'),
    details,
  };
}

/** A settled entry as the kit's ledger reader gives it (the latest per id). */
type LedgerEntry = { id: string; verdict?: string | undefined; answerText: string; itemText: string; fields: Record<string, string | undefined> };

/** The settled entries, in the order settled.md holds them (the latest per id). */
function settledItems(entries: LedgerEntry[]): SettledItem[] {
  return entries.map((entry) => {
    const parsed = parseOutboxItem(entry.itemText);
    const question = parsed.ok ? parsed.item.sections.questionPlain : undefined;
    const field = (name: string) => entry.fields[name]?.trim() || null;
    return {
      id: entry.id, title: typeof question === 'string' ? question : entry.id, verdict: entry.verdict ?? 'settled', answer: entry.answerText,
      by: field('Approved by'), at: field('Approved at'), url: field('Channel URL'),
    };
  });
}

/** An outbox as the tab shows it, and what the kit's reply reader needs of it. */
type OutboxRead = { outbox: Outbox; items: KitItem[]; adopted: KitAdopted[] };

/** Who waits on a read: a person (`interactive`, the default) or nobody (`background`: a recount, the sync). */
export type ReadOptions = { priority?: Priority };

export type GithubReader = {
  summary(dossier: DossierRef, options?: ReadOptions): Promise<GithubSummary | null>;
  /** Drops the dossier's cached summary, so the next read is fresh (PRD 251, s11: a send reads the
   * outbox fresh, and clears it once posted so the answer shows at once). */
  forget(dossierId: string): void;
};

/** The same reader, for a fix (PRD 627, s5). */
export type FixReader = {
  /** What GitHub says of a fix (./fix.ts), through the same 60-second cache; null when the App is not
   * installed on its repository, or its config could not be read. */
  fix(ref: FixRef, options?: ReadOptions): Promise<FixSummary | null>;
};

/** The same reader, for a concept (PRD 1272, s4): numbered by its issue, as a fix is. */
export type ConceptReader = {
  /** What GitHub says of a concept (./fix.ts), through its own 60-second cache; null when the App is not
   * installed on its repository, or its config could not be read. */
  concept(ref: FixRef, options?: ReadOptions): Promise<ConceptFacts | null>;
};

/** `accountOf` names each workspace's GitHub account: the App reads a dossier's repository only when its workspace's account owns
 * it. `store` is the budget's store (github_etags, github_budget); without one, the client still reads the pause and floor of
 * nothing, and every call goes out plain. */
export function githubReader(
  creds: AppCredentials, accountOf: AccountOf, fetchImpl: Fetch = fetch, clock: () => number = Date.now, store: GithubStore | null = null,
): GithubReader & FixReader & ConceptReader {
  const app = githubApp(creds, fetchImpl, clock);
  const github = githubClient({ store, fetch: fetchImpl, clock });
  const tokens = new Map<string, InstallationToken & { installation: number }>();
  const summaries = keptFor<GithubSummary | null>(clock);
  const fixes = keptFor<FixSummary | null>(clock);
  const concepts = keptFor<ConceptFacts | null>(clock);
  const configs = keptFor<RepoConfig>(clock);

  /** A token for the dossier's repository and its installation, reused until a minute before it expires; null when the App is
   * not installed there, and, asking GitHub nothing, when the dossier's workspace's account does not own it. Ownership is checked
   * before the kept tokens, so a token kept for the repository's own workspace never serves another's dossier. */
  async function tokenFor({ workspace_id: workspace, home_repo: repo }: Pick<DossierRef, 'workspace_id' | 'home_repo'>): Promise<{ token: string; installation: number } | null> {
    const account = await accountOf(workspace);
    if (!ownsRepository(account, repo)) return null;
    const kept = tokens.get(repo);
    if (kept && clock() < kept.expiresAt - TOKEN_MARGIN_MS) return kept;
    const installation = await app.repoInstallation(repo, account);
    if (!installation) return null;
    const token = { ...(await app.installationToken(installation.id)), installation: installation.id };
    tokens.set(repo, token);
    return token;
  }

  function read(repo: string, { token, installation }: { token: string; installation: number }, priority: Priority) {
    const call = (url: string, init: RequestInit) => github.fetch(url, { ...init, installation, priority });
    /** A GitHub answer as JSON; null on 404. Throws on any other error. */
    async function json(route: string, accept = 'application/vnd.github+json'): Promise<unknown> {
      const res = await call(`${GITHUB}/repos/${repo}${route}`, {
        headers: { authorization: `Bearer ${token}`, accept, 'x-github-api-version': '2022-11-28' },
        cache: 'no-store',
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`GitHub answered ${res.status} to ${route}`);
      return accept.includes('raw') ? res.text() : res.json();
    }
    const contents = (file: string, ref: string, raw: boolean) =>
      json(`/contents/${path(file)}?ref=${encodeURIComponent(ref)}`, raw ? 'application/vnd.github.raw+json' : undefined);
    const pulls = async (query: Record<string, string>) =>
      Pulls.parse((await json(`/pulls?${new URLSearchParams({ state: 'all', per_page: '100', ...query })}`)) ?? []);
    const [owner, name] = repo.split('/');
    return {
      /** The pull request's care state (PRD 790, s2): one GraphQL read; null when it is not there. */
      async care(pr: PrNumber, statusMarker: string): Promise<CareState | null> {
        const res = await call(`${GITHUB}/graphql`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'content-type': 'application/json' },
          body: JSON.stringify({ query: CARE_QUERY, variables: { owner, name, number: pr } }),
          cache: 'no-store',
        });
        if (!res.ok) throw new Error(`GitHub answered ${res.status} to the care query`);
        const body = orThrow(parseRow(GraphqlAnswer, await res.json(), 'dossier/github: the care query'));
        if (!body?.data) throw new Error(`GitHub's care answer holds no data${body?.errors?.[0]?.message ? `: ${body.errors[0].message}` : ''}`);
        return parseCare(body.data, statusMarker);
      },
      /** The repository's config, read once per cache window for all its dossiers; a failed read is not kept. */
      config(): Promise<RepoConfig> {
        return configs.get(repo, async () => {
          const text = await json(`/contents/${path(CONFIG_PATH)}`, 'application/vnd.github.raw+json');
          if (typeof text !== 'string') throw new Error(`${repo} has no ${CONFIG_PATH}`);
          return repoConfig(text);
        });
      },
      /** The PRD's folder under `dir` on `ref`; null when there is none. */
      async folderIn(dir: string, ref: string, prd: PrdNumber): Promise<string | null> {
        const listed = await contents(dir, ref, false);
        if (listed === null || !Array.isArray(listed)) return null;
        return Entries.parse(listed).find((e) => e.type === 'dir' && parseFolderName(e.name)?.prd === prd)?.name ?? null;
      },
      /** A topic from a recent phase-0 or feature pull request whose body carries the PRD's link line. */
      async topicFromPulls(config: RepoConfig, prd: PrdNumber): Promise<string | null> {
        const kinds = (['phase0', 'feature'] as const).map((kind) => ({
          head: new RegExp(`^${escape(fill(config.branches[kind], { topic: '\u0000' })).replace('\u0000', TOPIC)}$`),
          link: new RegExp(`${escape(fill(config.links[kind], { prd: String(prd) }))}(?!\\d)`),
        }));
        for (const pull of await pulls({ sort: 'created', direction: 'desc' })) {
          for (const { head, link } of kinds) {
            const match = head.exec(pull.head.ref);
            if (match && link.test(pull.body ?? '')) return group(match, 1);
          }
        }
        return null;
      },
      async issue(prd: PrdNumber): Promise<IssueRef | null> {
        const answer = await json(`/issues/${prd}`);
        if (answer === null) return null;
        const issue = Issue.parse(answer);
        return { number: issue.number, url: issue.html_url, state: issue.state };
      },
      async pullOn(branch: string): Promise<PullRef | null> {
        return latestPull(await pulls({ head: `${owner}:${branch}`, sort: 'created', direction: 'desc' }));
      },
      /** The outbox under `dir` on `ref`: its open items in file order, settled.md and the adopted items; null when there is none. */
      async outbox(dir: string, ref: string, markers: RepoConfig['markers']): Promise<OutboxRead | null> {
        const listed = await contents(dir, ref, false);
        if (listed === null || !Array.isArray(listed)) return null;
        const files = Entries.parse(listed).filter((e) => e.type === 'file' && e.name.endsWith('.md'));
        const raw = async (name: string) => {
          const text = await contents(`${dir}/${name}`, ref, true);
          if (typeof text !== 'string') throw new Error(`${dir}/${name} vanished while it was read`);
          return text;
        };
        const parsed = await Promise.all(files.filter((f) => f.name !== SETTLED_FILE).map(async (f) => parsedItem(await raw(f.name), f.name)));
        const items = parsed.filter((i): i is ParsedItem => i !== null);
        const ledger = files.some((f) => f.name === SETTLED_FILE)
          ? parseSettledEntries(await raw(SETTLED_FILE), markers) : [];
        const adopted = ledger.filter((entry) => entry.verdict === ADOPTED_VERDICT);
        const adoptedItems = adopted.map((entry) => parsedItem(entry.itemText, null)).filter((i): i is ParsedItem => i !== null);
        return {
          outbox: { open: items.map(outboxItem), settled: settledItems(ledger), adopted: adoptedItems.map(outboxItem) },
          items,
          adopted,
        };
      },
      /** The pull request's comments: at most the first 100, as GitHub lists them. */
      async comments(pr: PrNumber): Promise<PrComment[]> {
        return Comments.parse((await json(`/issues/${pr}/comments?per_page=100`)) ?? []);
      },
      /** A file's text on `ref`; null when it is not there. */
      async raw(file: string, ref: string): Promise<string | null> {
        const text = await contents(file, ref, true);
        return typeof text === 'string' ? text : null;
      },
      /** Any route of the repository, as JSON; null on 404 (./fix.ts reads through it). */
      json,
      async mergedInto(branch: string): Promise<number> {
        return (await pulls({ base: branch, state: 'closed' })).filter((p) => p.merged_at !== null).length;
      },
    };
  }

  /** A summary read fresh, and whether the budget refused any of its reads (then it is not kept). */
  async function fresh(dossier: DossierRef, priority: Priority): Promise<{ summary: GithubSummary | null; refused: boolean }> {
    const { home_repo: repo, prd } = dossier;
    let refused = false;
    /** One read on its own: its answer, or UNREAD when it failed. */
    const part = <T,>(what: string, run: () => Promise<T>) => readPart('PRD page', what, async () => {
      try {
        return await run();
      } catch (error) {
        if (isBudgetRefusal(error)) refused = true;
        throw error;
      }
    });
    if (!REPO.test(repo)) return { summary: null, refused };
    const token = await tokenFor(dossier);
    if (!token) return { summary: null, refused };
    const gh = read(repo, token, priority);
    const config = await gh.config();
    const main = config.defaultBranch;
    const orNull = <T,>(value: Read<T | null>) => (value === UNREAD ? null : value);
    const shipped = orNull(await part('the shipped folder', () => gh.folderIn(`${config.delivery}/shipped`, main, prd)));
    let folder = shipped ?? orNull(await part('the inbox folder', () => gh.folderIn(`${config.delivery}/inbox`, main, prd)));
    const topic = folder ? defined(parseFolderName(folder), 'the PRD folder\'s name').topic : orNull(await part('the pull requests', () => gh.topicFromPulls(config, prd)));
    const branch = (shape: string) => fill(shape, { topic: topic ?? '' });
    if (!folder && topic) {
      folder = orNull(await part('the inbox folder on the feature branch', () => gh.folderIn(`${config.delivery}/inbox`, branch(config.branches.feature), prd)));
    }
    const none = () => Promise.resolve(null);
    const [issue, phase0, feature, retro, mergedSlices] = await Promise.all([
      part('the issue', () => gh.issue(prd)),
      part('the phase-0 PR', topic ? () => gh.pullOn(branch(config.branches.phase0)) : none),
      part('the feature PR', topic ? () => gh.pullOn(branch(config.branches.feature)) : none),
      part('the retro PR', topic ? () => gh.pullOn(branch(config.branches.retro)) : none),
      part('the merged sub-PRs', topic ? () => gh.mergedInto(branch(config.branches.feature)) : () => Promise.resolve(0)),
    ]);
    // The outbox: the feature branch's while the PRD is not shipped, the shipped folder's once it is.
    const outboxRead = shipped
      ? () => gh.outbox(`${config.delivery}/shipped/${shipped}/outbox`, main, config.markers)
      : folder && topic ? () => gh.outbox(`${config.delivery}/outbox/${folder}`, branch(config.branches.feature), config.markers) : none;
    const retroWhere = { delivery: config.delivery, folder: shipped ?? folder, defaultBranch: main, retroBranch: branch(config.branches.retro) };
    const openFeature = feature !== UNREAD && feature?.state === 'open' ? feature : null;
    const [outboxRead_, comments, retroText, careRead] = await Promise.all([
      part('the outbox', outboxRead),
      part('the outbox comment', feature !== UNREAD && feature ? () => gh.comments(feature.number) : none),
      part('the retro', retro !== UNREAD && retro ? () => readRetro(retro, retroWhere, (file, ref) => gh.raw(file, ref)) : none),
      part('the feature PR\'s care state', openFeature ? () => gh.care(openFeature.number, config.markers.status) : none),
    ]);
    // The care state is unknown, not absent, when the feature PR itself could not be read.
    const care = feature === UNREAD ? UNREAD : careRead;
    const outbox = outboxRead_ === UNREAD ? UNREAD : outboxRead_?.outbox ?? null;
    const find = (list: PrComment[], marker: string) => list.find((c) => c.body?.includes(marker))?.html_url ?? null;
    const outboxComment = comments === UNREAD ? UNREAD
      : comments ? find(comments, config.markers.prComment) ?? find(comments, config.markers.comment) : null;
    // The pending answers are read against the outbox's items: unread when either read failed.
    let replies: Read<OutboxReplies | null> = null;
    if (comments === UNREAD || (comments && outboxRead_ === UNREAD)) replies = UNREAD;
    else if (comments && outboxRead_ !== UNREAD) {
      const kit = outboxRead_ ?? { items: [], adopted: [] };
      replies = await part('the pending answers', () => Promise.resolve(outboxReplies({ comments, items: kit.items, adopted: kit.adopted, markers: config.markers })));
    }
    return { summary: { repo, prd, folder, topic, issue, phase0, feature, retro, mergedSlices, outbox, outboxComment, replies, retroText, care }, refused };
  }

  /** Logs a failed read, unless the budget refused it: the client has said so once already. */
  const failed = (page: string, repo: string, error: unknown) => {
    if (!isBudgetRefusal(error)) console.error(`${page}: GitHub could not be read for ${repo}: ${error instanceof Error ? error.message : String(error)}`);
  };

  /** A fix's or a concept's read (`what` names it in the log), through `cache`: null when the App is not
   * installed on its repository, or a read failed; a read the budget refused is not kept. */
  function numbered<T>(
    cache: ReturnType<typeof keptFor<T | null>>, what: string, ref: FixRef, priority: Priority,
    run: (json: (route: string) => Promise<unknown>, config: RepoConfig) => Promise<T>,
  ): Promise<T | null> {
    return cache.get(ref.id, async () => {
      let refused = false;
      try {
        const token = REPO.test(ref.home_repo) ? await tokenFor(ref) : null;
        if (!token) return null;
        const gh = read(ref.home_repo, token, priority);
        const config = await gh.config();
        const json = (route: string) => gh.json(route).catch((error: unknown) => {
          if (isBudgetRefusal(error)) refused = true;
          throw error;
        });
        return await run(json, config);
      } catch (error) {
        failed(what, ref.home_repo, error);
        if (isBudgetRefusal(error)) refused = true;
        return null;
      } finally {
        if (refused) cache.forget(ref.id);
      }
    });
  }

  return {
    summary(dossier, { priority = 'interactive' } = {}) {
      return summaries.get(dossier.id, async () => {
        try {
          const { summary, refused } = await fresh(dossier, priority);
          if (refused) summaries.forget(dossier.id);
          return summary;
        } catch (error) {
          failed('PRD page', dossier.home_repo, error);
          if (isBudgetRefusal(error)) summaries.forget(dossier.id);
          return null;
        }
      });
    },
    forget(dossierId) {
      summaries.forget(dossierId);
    },
    fix(ref, { priority = 'interactive' } = {}) {
      return numbered(fixes, 'Fix page', ref, priority, (json, { fix }) => readFix(json, ref.prd, fix.branch, { risk: fix.risk, regression: fix.regression }));
    },
    concept(ref, { priority = 'interactive' } = {}) {
      return numbered(concepts, 'Concept page', ref, priority, (json, { concept }) => readConceptFacts(json, ref.prd, concept));
    },
  };
}

/** Answers kept per key for SUMMARY_TTL_MS from when they were asked. Concurrent callers of one key
 * share one promise; a rejected one is dropped at once, and a forgotten key's pending answer is never
 * kept, so the next read is fresh: a load that forgets its own key (a read the budget refused) keeps its
 * answer from the callers after it. */
function keptFor<T>(clock: () => number) {
  const kept = new Map<string, { at: number; value: Promise<T> }>();
  return {
    get(key: string, load: () => Promise<T>): Promise<T> {
      const hit = kept.get(key);
      if (hit && clock() - hit.at < SUMMARY_TTL_MS) return hit.value;
      const entry = { at: clock(), value: load() };
      kept.set(key, entry);
      entry.value.catch(() => {
        if (kept.get(key) === entry) kept.delete(key);
      });
      return entry.value;
    },
    forget(key: string) {
      kept.delete(key);
    },
  };
}
