// The dossier half of the contract (PRD 216's spec, "The contract"; ADR-0002), as plain functions of
// a Request, so they are tested with a stubbed Supabase client and the routes under app/api/dossiers/
// stay one line each:
//
//   POST /api/dossiers       {title, repo, claudeSessionId?}                         → 201 {id, url}
//   GET  /api/dossiers?repo=<owner/name>&prd=<n>[&kind=prd|visual|bug|concept]        → 200 {id, url, product}
//   POST /api/dossiers/push  {repo, prd | new: true + newKey, kind?, title, draftId?, product?, artifacts: [{kind, content}]}
//                                             → 200 {id, url, added: [{kind, version}], unchanged: [kind], product, mission?}
//
// Since PRD 627 a dossier has a kind: a PRD's (`prd`, the kind of every call that sends none, so an older
// kit pushes and finds as before), a visual fix's (`visual`) or a bug fix's (`bug`), numbered by its issue.
// Each kind takes its own artifacts — a PRD spec, plan, before-after and (PRD 822) voice; a visual fix before-after and
// variations, a round each, oldest first; a bug fix bug-record — and each is sent once but the rounds. A
// fix is never a draft. The link goes to the kind's own page: /prd/<id>, /visual/<id> or /bugs/<id>.
// Since PRD 1272 a concept is a kind too (`concept`), numbered by its issue and never a draft: it takes
// its record, its vision tour, a board per round, oldest first, and its debate, linked under
// /concepts/<id>. A push carries 4 MiB at most, so a concept's tour and boards go together.
//
// The kit calls both with the terminal's sign-in. A push finds the dossier (the draft named, else the
// one keyed by workspace, repository and PRD, else a new one), numbers a draft — merging it into a
// dossier already keyed the same — and adds a version of each kind only when the hash of its content
// differs from the latest. The database computes the hash, from the content: a hash in the request
// is never read. Each kind it received comes back, added or unchanged. A lookup (PRD 413) only reads:
// the dossier of that repository (lower-cased) and PRD the caller may read, the most recently numbered
// when two of their workspaces hold one, or 404 when there is none.
//
// Refusals follow ADR-0029, each `{error}` in plain words: 400 a malformed body or query (or a draft of
// another repository, or one already another PRD), 401 no valid bearer token, 403 the database's refusal
// by workspace membership (PRD 459: its reason as it wrote it, and the App's install link after its install
// hint; any signed-in account is let through to it, whatever its address), 404 a draft the caller cannot read (or no dossier for a lookup), 409 a
// state the push cannot change (55000: a mission number with no mission), 413 a body over its cap or an artifact over
// 512 KiB, 503 no database here or the sign-in service down; 500 the database failed.
//
// Since PRD 1322 a PRD push that changed a file an approval in force pinned voids that approval, in the
// database, in the push's own transaction. Once the versions landed, the push hands the dossier to
// `tellVoids` (src/approvals/void.service.ts), which tells the approver; telling never fails a push.
//
// Since PRD 1364 a PRD has a product, or none. A PRD's push may name one, `product`, by its name: on the
// dossier's first push, in a repository of several products, the one of them it names becomes its
// product, and the database applies the rest of the birth rule (one product: that one; none: none;
// supabase/migrations/20261129100000_prd_product.sql). A fix's or a concept's push naming one is refused
// 400. A push and a lookup each answer the dossier's product by its name, or null when it has none.
//
// Since PRD omni-loop-44 Omni numbers a new mission: its push sends `new: true` and `newKey` (a uuid, the
// folder's one-time key) instead of `prd`, and mission_push() gives it the repository's next number; the same
// key again answers the mission it made. A mission's push answers its number, `mission`, beside `url`. Only a
// mission is pushed new; `newKey` goes with `new` alone. A number with no mission is refused 409, in the
// database's words (`a new mission takes --new`, 55000), which the kit prints as `refused (409): …`.
import type { SupabaseClient } from '@supabase/supabase-js';
import { authenticate, callerOrigin as origin, withInstallLink, type TokenCheck } from '../ask/auth';
import {
  ARTIFACT_MAX_BYTES, dossierReader, dossierStore, DossierStoreError, isPulseKind, isPushedArtifactKind, isPushKind, isRoundKind, KIND_ARTIFACTS,
  productPrdOf, productRoadmapOf, PUSH_KINDS, PUSHED_ARTIFACT_KINDS, TITLE_MAX, type DossierArtifact, type DossierProduct, type PushKind,
} from './store';
import { type PrdNumber, PrdNumberSchema, ProductPrdIdSchema } from 'omni-loop/kit/lib/ids.ts';

/** The largest push: seven artifacts of 512 KiB and their JSON (PRD 1272: a concept's vision tour and
 * boards together). */
export const MAX_PUSH_BYTES = 4 * 1024 * 1024;
/** The largest draft to open: a title, a repository and a session id. */
export const MAX_OPEN_BYTES = 64 * 1024;

/** A Supabase client acting as one access token: the Auth server's check, the functions and the tables. */
export type DossierClient = TokenCheck & Pick<SupabaseClient, 'rpc' | 'from'>;

export type DossierDeps = {
  /** A client acting as the given access token, or null when no database is configured. */
  connect: ((token: string) => DossierClient) | null;
  /** The App's install link, put after the database's install hint; null or missing: the hint alone. */
  installLink?: string | null;
  /** Tells the approver whose approval the caller's push of `dossier` voided, as the caller's `db`;
   * `origin` is where the caller reached this app. Never throws. Missing: nobody is told. */
  tellVoids?: (db: DossierClient, dossier: string, origin: string) => Promise<void>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REPO = /^[\w.-]+\/[\w.-]+$/;
const PRD_MAX = 2 ** 31 - 1;
/** A PRD's number: a whole number from 1 to the database's largest integer. */
function isPrdNumber(value: unknown): value is PrdNumber {
  const parsed = PrdNumberSchema.safeParse(value);
  return parsed.success && parsed.data <= PRD_MAX;
}

const reply = (status: number, body: unknown) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const refuse = (status: number, error: string) => reply(status, { error });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const bytesOf = (text: string) => new TextEncoder().encode(text).length;

/** Where each kind of dossier is read. */
/** Where each kind's page is served, at /<route>/<id>; a mission has no such page: its link is its fleet's Missions tab (bug #3190). */
export const PAGE_ROUTES: Record<Exclude<PushKind, 'mission'>, string> = { prd: 'prd', visual: 'visual', bug: 'bugs', concept: 'concepts' };

const linkTo = (request: Request, id: string, kind: PushKind = 'prd') => kind === 'mission' ? `${origin(request)}/app/fleet?tab=missions` : `${origin(request)}/${PAGE_ROUTES[kind]}/${id}`;

/** A pushed page's link: a mission's is its fleet's Missions tab, which lists it and starts it (bug #3190);
 * the app serves no /missions/<id>. */
const pushedLink = (request: Request, pushed: { id: string; fleet?: string | undefined }, kind: PushKind) =>
  kind === 'mission' && pushed.fleet ? `${origin(request)}/app/fleet?fleet=${encodeURIComponent(pushed.fleet)}&tab=missions` : linkTo(request, pushed.id, kind);

const KIND_PROBLEM = `\`kind\`, when sent, is one of ${PUSH_KINDS.join(', ')}.`;

/** A client acting as the caller, or the Response that refuses them. */
async function signIn(request: Request, deps: DossierDeps): Promise<DossierClient | Response> {
  if (!deps.connect) return refuse(503, 'Dossiers are not available here: this deployment has no database.');
  const auth = await authenticate(request.headers.get('authorization'), deps.connect);
  if (!auth.ok) return refuse(auth.status, auth.error);
  return deps.connect(auth.caller.token);
}

/** The database's refusal as the contract's answer; a failure is a 500, never a guess. */
function refusal(error: DossierStoreError, deps: DossierDeps): Response {
  if (error.code === '42501') return refuse(403, withInstallLink(error.reason, deps.installLink));
  if (error.code === 'P0002') return refuse(404, 'No such draft dossier.');
  if (error.code === '54000') return refuse(413, `An artifact holds ${ARTIFACT_MAX_BYTES / 1024} KiB at most.`);
  if (error.code === '22023' || error.code === '23514') return refuse(400, error.reason);
  if (error.code === '55000') return refuse(409, error.reason);
  console.error(`dossier: ${error.message}`);
  return refuse(500, 'The dossier database could not answer. Try again.');
}

/** Runs a handler as the signed-in caller, turning the database's refusals into the contract's. */
async function handle(request: Request, deps: DossierDeps, run: (client: DossierClient) => Promise<Response>): Promise<Response> {
  try {
    const client = await signIn(request, deps);
    return client instanceof Response ? client : await run(client);
  } catch (error) {
    if (!(error instanceof DossierStoreError)) throw error;
    return refusal(error, deps);
  }
}

/** The JSON object a call sent, or the Response that refuses it (400, or 413 past `max` bytes). */
async function body(request: Request, max: number): Promise<Record<string, unknown> | Response> {
  const tooLarge = () => refuse(413, `This call carries ${max / 1024 / 1024 >= 1 ? `${max / 1024 / 1024} MiB` : `${max / 1024} KiB`} at most.`);
  if (Number(request.headers.get('content-length') ?? 0) > max) return tooLarge();
  const text = await request.text();
  if (bytesOf(text) > max) return tooLarge();
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : refuse(400, 'The body must be a JSON object.');
  } catch {
    return refuse(400, 'The body must be a JSON object.');
  }
}

/** A title of 1 to 200 characters, trimmed, or null. */
function titleOf(value: unknown): string | null {
  const title = typeof value === 'string' ? value.trim() : '';
  return title.length >= 1 && title.length <= TITLE_MAX ? title : null;
}

const repoOf = (value: unknown): string | null => (typeof value === 'string' && value.length <= 200 && REPO.test(value) ? value : null);

/** A PRD's number as a query sends it: digits only, 1 to 2³¹−1; or null. */
const prdOf = (value: string | null): PrdNumber | null => {
  if (value === null || !/^\d{1,10}$/.test(value)) return null;
  const prd = Number(value);
  return isPrdNumber(prd) ? prd : null;
};

/** Where PRD n of a repository lives: its dossier's id and link, as the caller may read it. Since PRD 1548,
 * with `product`, product PRD `<key>-<n>`'s: its title, its product and its approval in force too. */
export function findDossier(request: Request, deps: DossierDeps): Promise<Response> {
  return handle(request, deps, async (client) => {
    const query = new URL(request.url).searchParams;
    if (query.has('product')) return findProductPrd(request, client, query);
    const repo = repoOf(query.get('repo'));
    if (!repo) return refuse(400, 'A lookup names its repository as owner/name.');
    const prd = prdOf(query.get('prd'));
    if (prd === null) return refuse(400, '`prd` is the PRD\'s number.');
    const kind = query.get('kind') ?? 'prd';
    if (!isPushKind(kind)) return refuse(400, KIND_PROBLEM);
    const reader = dossierReader(client);
    const id = await reader.numbered(repo, prd, kind);
    if (!id) return refuse(404, `No ${kind === 'prd' ? 'dossier for PRD' : `${kind} dossier for`} #${prd} of ${repo.toLowerCase()}.`);
    return reply(200, { id, url: linkTo(request, id, kind), product: nameOf(await reader.product(id)) });
  });
}

export function openDossier(request: Request, deps: DossierDeps): Promise<Response> {
  return handle(request, deps, async (client) => {
    const store = dossierStore(client);
    const sent = await body(request, MAX_OPEN_BYTES);
    if (sent instanceof Response) return sent;
    const title = titleOf(sent.title);
    if (!title) return refuse(400, `A dossier needs a title of 1 to ${TITLE_MAX} characters.`);
    const repo = repoOf(sent.repo);
    if (!repo) return refuse(400, 'A dossier needs its repository as owner/name.');
    const session = sent.claudeSessionId ?? null;
    if (!(session === null || (typeof session === 'string' && session.length >= 1 && session.length <= 200))) {
      return refuse(400, '`claudeSessionId`, when sent, is a text of 1 to 200 characters.');
    }
    const { id } = await store.open({ title, repo, claudeSessionId: session });
    return reply(201, { id, url: linkTo(request, id) });
  });
}

/** The artifacts a push of `kind` carries, or why they are refused: `status` 400 or 413. */
function artifactsOf(value: unknown, kind: PushKind): { artifacts: DossierArtifact[] } | { status: 400 | 413; problem: string } {
  const malformed = (problem: string) => ({ status: 400 as const, problem });
  if (!Array.isArray(value)) return malformed('`artifacts` must be a list of {kind, content}.');
  const artifacts: DossierArtifact[] = [];
  for (const item of value) {
    if (!isRecord(item) || !isPushedArtifactKind(item.kind) || typeof item.content !== 'string') {
      return malformed(`Each artifact is {kind, content}, its kind one of ${PUSHED_ARTIFACT_KINDS.join(', ')}.`);
    }
    if (!KIND_ARTIFACTS[kind].includes(item.kind)) {
      return malformed(`A ${kind} dossier takes ${KIND_ARTIFACTS[kind].join(', ')}, not ${item.kind}.`);
    }
    if (!isRoundKind(item.kind) && artifacts.some((a) => a.kind === item.kind)) {
      return malformed(`Each kind is sent once: ${item.kind} came twice.`);
    }
    // Only the kind and the content go on: a hash the caller sent is never read.
    artifacts.push({ kind: item.kind, content: item.content });
  }
  const large = artifacts.find((a) => bytesOf(a.content) > ARTIFACT_MAX_BYTES);
  if (large) return { status: 413, problem: `An artifact holds ${ARTIFACT_MAX_BYTES / 1024} KiB at most: ${large.kind} is larger.` };
  return { artifacts };
}

/** The longest name a product takes (the products table's own check). */
const PRODUCT_MAX = 80;

/** A product as an answer names it: its name, or null for none. */
const nameOf = (product: DossierProduct): string | null => product?.name ?? null;

/** The product a push names, trimmed, or null when it names none; or why it is refused: only a PRD's
 * push names one, as a text of 1 to 80 characters. */
function productOfPush(sent: Record<string, unknown>, kind: PushKind): { product: string | null } | { problem: string } {
  const named = sent.product ?? null;
  if (named === null) return { product: null };
  const product = typeof named === 'string' ? named.trim() : '';
  if (product.length < 1 || product.length > PRODUCT_MAX) return { problem: `\`product\`, when sent, is a product's name of 1 to ${PRODUCT_MAX} characters.` };
  if (kind !== 'prd') return { problem: `A ${kind} dossier has no product to name: only a PRD's push names one.` };
  return { product };
}

/** A push's kind (a PRD's when it sends none) and the draft it names, or why they are refused: a fix or
 * a concept never names a draft. */
function kindAndDraftOf(sent: Record<string, unknown>): { kind: PushKind; draftId: string | null } | { problem: string } {
  const kind = sent.kind ?? 'prd';
  if (!isPushKind(kind)) return { problem: KIND_PROBLEM };
  const draftId = sent.draftId ?? null;
  if (!(draftId === null || (typeof draftId === 'string' && UUID.test(draftId)))) {
    return { problem: '`draftId`, when sent, is the id of a draft dossier.' };
  }
  if (draftId !== null && kind !== 'prd') return { problem: `A ${kind} dossier has no draft: push it by its number alone.` };
  return { kind, draftId };
}

/** A push's kind, the draft it names and the product it names (PRD 1364), or why one is refused. */
function namedBy(sent: Record<string, unknown>): { kind: PushKind; draftId: string | null; product: string | null } | { problem: string } {
  const which = kindAndDraftOf(sent);
  if ('problem' in which) return which;
  const named = productOfPush(sent, which.kind);
  return 'problem' in named ? named : { ...which, product: named.product };
}

const NEW_KEY_PROBLEM = '`newKey` is a new mission\'s one-time key, a uuid.';

/** A push's number, or a new mission's one-time key (PRD omni-loop-44). */
type Numbered = { prd: PrdNumber; newKey: null } | { prd: null; newKey: string };

/** What a push is numbered by: its number, or a new mission's one-time key (PRD omni-loop-44); or why it is refused. */
function numberedBy(sent: Record<string, unknown>): Numbered | { problem: string } {
  if (sent.new === undefined) {
    if (sent.newKey !== undefined) return { problem: '`newKey` goes with `new: true`: only a new mission carries one.' };
    return isPrdNumber(sent.prd) ? { prd: sent.prd, newKey: null } : { problem: '`prd` is the PRD\'s number.' };
  }
  if (sent.new !== true) return { problem: '`new`, when sent, is true.' };
  if (sent.prd !== undefined) return { problem: 'A new mission names no number: send `new: true` with its `newKey`, or `prd`, not both.' };
  return typeof sent.newKey === 'string' && UUID.test(sent.newKey) ? { prd: null, newKey: sent.newKey } : { problem: NEW_KEY_PROBLEM };
}

/** Where a push goes — its repository, its number or new mission's key, its title, its kind, the draft and the
 * product it names — or why it is refused. */
function pushOf(sent: Record<string, unknown>): {
  repo: string; numbered: Numbered; title: string; kind: PushKind; draftId: string | null; product: string | null;
} | { problem: string } {
  const repo = repoOf(sent.repo);
  if (!repo) return { problem: 'A push names its repository as owner/name.' };
  const numbered = numberedBy(sent);
  if ('problem' in numbered) return numbered;
  const title = titleOf(sent.title);
  if (!title) return { problem: `A push carries a title of 1 to ${TITLE_MAX} characters.` };
  const which = namedBy(sent);
  if ('problem' in which) return which;
  if (numbered.newKey !== null && which.kind !== 'mission') return { problem: `Only a mission is pushed new: a ${which.kind} dossier names its number.` };
  return { repo, numbered, title, ...which };
}

/** Hands a PRD push that added a version to `tellVoids`: only such a push can void an approval. */
async function tellVoidsOf(deps: DossierDeps, client: DossierClient, request: Request, kind: PushKind, pushed: { id: string; added: unknown[] }) {
  if (kind !== 'prd' || pushed.added.length === 0 || !deps.tellVoids) return;
  await deps.tellVoids(client, pushed.id, origin(request));
}

export function pushDossier(request: Request, deps: DossierDeps): Promise<Response> {
  return handle(request, deps, async (client) => {
    const store = dossierStore(client);
    const sent = await body(request, MAX_PUSH_BYTES);
    if (sent instanceof Response) return sent;
    if (sent.productKey !== undefined) return pushProduct(request, deps, client, sent);
    const to = pushOf(sent);
    if ('problem' in to) return refuse(400, to.problem);
    const { repo, numbered, title, kind, draftId, product } = to;
    const read = artifactsOf(sent.artifacts, kind);
    if ('problem' in read) return refuse(read.status, read.problem);
    const pushed = numbered.prd === null
      ? await store.pushNewMission({ repo, newKey: numbered.newKey, title, artifacts: read.artifacts })
      : await store.push({ repo, prd: numbered.prd, kind, title, draftId, artifacts: read.artifacts, product });
    await tellVoidsOf(deps, client, request, kind, pushed);
    return reply(200, {
      id: pushed.id, url: pushedLink(request, pushed, kind), added: pushed.added, unchanged: pushed.unchanged, product: nameOf(pushed.product),
      ...(pushed.mission === undefined ? {} : { mission: pushed.mission }),
    });
  });
}

// ── A product PRD (PRD 1548) ────────────────────────────────────────────────────
// A product PRD has no home repository: it is keyed by its product's key and its number on that product,
// `mobile-12` (supabase/migrations/20261203100000_product_prd_ids.sql). Its calls:
//
//   POST /api/dossiers/push  {productKey, new: true | prd, repo?, title, artifacts}
//                                      → 200 {id, prdId, url, added, unchanged, product}
//   GET  /api/dossiers?product=<key>&prd=<n>[&repo=]   → 200 {id, url, prdId, title, product}
//   GET  /api/dossiers/get?product=<key>&prd=<n>&kind=<kind>[&repo=]
//                                      → 200 {id, prdId, url, kind, version, sha256, content, createdAt}
//
// `new: true` creates the product's next PRD; `prd` pushes to the one of that number. `repo`, the
// repository the kit runs from, only chooses between two of the caller's workspaces holding the key
// (settled item s1-02). A push names no draft, no kind and no product name: 400. A key no product of the
// caller's workspaces has, or a PRD there is none of, is 404. The approval in force is the approval
// route's to answer (`GET /api/dossiers/approval?prd=<key>-<n>`, src/approval/approval-api.ts); the get
// answers the latest version of one of a PRD's kinds (spec, plan, before-after, voice) whole.

/** A product's key as a call sends it: one a product PRD's id can carry (`mobile`, `field-app`), or null. */
const productKeyOf = (value: unknown): string | null =>
  (typeof value === 'string' && ProductPrdIdSchema.safeParse(`${value}-1`).success ? value : null);

const KEY_PROBLEM = 'is a product\'s key: lowercase kebab-case, as mobile or field-app.';

/** What a product PRD's push may not name. */
const NOT_ON_A_PRODUCT_PRD = ['draftId', 'kind', 'product'] as const;

/** The number a product PRD's push goes to (null: create the next), or why it is refused. */
function seqOfPush(sent: Record<string, unknown>): { seq: PrdNumber | null } | { problem: string } {
  if (sent.new !== undefined && sent.new !== true) return { problem: '`new`, when sent, is true.' };
  const seq = sent.prd ?? null;
  if ((sent.new === true) === (seq !== null)) {
    return { problem: 'A product PRD\'s push sends `new: true` to create one, or `prd`, its number, to push to it: one of the two.' };
  }
  if (seq !== null && !isPrdNumber(seq)) return { problem: '`prd` is the PRD\'s number on its product.' };
  return { seq };
}

/** The repository a product PRD's call runs from, or null when it names none; undefined when out of shape. */
const runsFrom = (value: unknown): string | null | undefined => (value === undefined || value === null ? null : repoOf(value) ?? undefined);

const REPO_PROBLEM = '`repo`, when sent, is the repository as owner/name.';

/** The product PRD a push goes to — its product's key, its number (null: the next) and the repository it
 * runs from — or why the push is refused. */
function productPushOf(sent: Record<string, unknown>): { key: string; seq: PrdNumber | null; repo: string | null } | { problem: string } {
  const key = productKeyOf(sent.productKey);
  if (!key) return { problem: `\`productKey\` ${KEY_PROBLEM}` };
  const named = NOT_ON_A_PRODUCT_PRD.find((field) => sent[field] !== undefined && sent[field] !== null);
  if (named) return { problem: `A product PRD's push names no ${named}: it is a PRD of its product alone.` };
  const which = seqOfPush(sent);
  if ('problem' in which) return which;
  const repo = runsFrom(sent.repo);
  return repo === undefined ? { problem: REPO_PROBLEM } : { key, seq: which.seq, repo };
}

async function pushProduct(request: Request, deps: DossierDeps, client: DossierClient, sent: Record<string, unknown>): Promise<Response> {
  const to = productPushOf(sent);
  if ('problem' in to) return refuse(400, to.problem);
  const title = titleOf(sent.title);
  if (!title) return refuse(400, `A push carries a title of 1 to ${TITLE_MAX} characters.`);
  const read = artifactsOf(sent.artifacts, 'prd');
  if ('problem' in read) return refuse(read.status, read.problem);
  let pushed;
  try {
    pushed = await dossierStore(client).pushProduct({ ...to, title, artifacts: read.artifacts });
  } catch (error) {
    if (error instanceof DossierStoreError && error.code === 'P0002') return refuse(404, error.reason);
    throw error;
  }
  await tellVoidsOf(deps, client, request, 'prd', pushed);
  return reply(200, {
    id: pushed.id, prdId: pushed.prdId, url: linkTo(request, pushed.id), added: pushed.added, unchanged: pushed.unchanged, product: nameOf(pushed.product),
  });
}

/** Product PRD `<key>-<n>` as a query names it, with the repository it runs from; or the Response that
 * refuses the query. */
function productQuery(query: URLSearchParams): { key: string; seq: PrdNumber; repo: string | null; prdId: string } | Response {
  const key = productKeyOf(query.get('product'));
  if (!key) return refuse(400, `\`product\` ${KEY_PROBLEM}`);
  const seq = prdOf(query.get('prd'));
  if (seq === null) return refuse(400, '`prd` is the PRD\'s number on its product.');
  const repo = runsFrom(query.get('repo') ?? undefined);
  if (repo === undefined) return refuse(400, REPO_PROBLEM);
  return { key, seq, repo, prdId: `${key}-${String(seq)}` };
}

async function findProductPrd(request: Request, client: DossierClient, query: URLSearchParams): Promise<Response> {
  const named = productQuery(query);
  if (named instanceof Response) return named;
  const found = await productPrdOf(client, named);
  if (!found) return refuse(404, `No PRD ${named.prdId}.`);
  const reader = dossierReader(client);
  const dossier = await reader.dossier(found);
  return reply(200, {
    id: found, url: linkTo(request, found), prdId: named.prdId, title: dossier?.title ?? null,
    product: nameOf(await reader.product(found)),
  });
}

/** Bug #2758: product roadmap `<key>-R<n>`'s latest roadmap.md (PRD 2011), whole, for `omni dossier get <key>-R<n>
 * roadmap`; its url is the roadmap's page. */
async function getRoadmap(request: Request, client: DossierClient, query: URLSearchParams): Promise<Response> {
  const key = productKeyOf(query.get('product'));
  if (!key) return refuse(400, `\`product\` ${KEY_PROBLEM}`);
  const seq = prdOf(query.get('roadmap'));
  if (seq === null) return refuse(400, '`roadmap` is the roadmap\'s number on its product.');
  if (query.get('kind') !== 'roadmap') return refuse(400, 'A roadmap\'s `kind` is roadmap.');
  const roadmap = `${key}-R${String(seq)}`;
  const found = await productRoadmapOf(client, { key, seq });
  if (!found) return refuse(404, `No roadmap ${roadmap}.`);
  const latest = await dossierReader(client).latest(found, 'roadmap');
  if (!latest) return refuse(404, `Roadmap ${roadmap} has no roadmap.md yet.`);
  return reply(200, {
    id: found, roadmap, url: `${origin(request)}/roadmaps/${found}`, kind: 'roadmap', version: latest.version,
    sha256: latest.sha256, content: latest.content, createdAt: latest.created_at,
  });
}

/** PRD 1548: the latest version of one of a product PRD's kinds, whole, for `omni dossier get`; since bug #2758, a
 * product roadmap's roadmap.md when the query names `roadmap` instead of `prd`. */
export function getDossier(request: Request, deps: DossierDeps): Promise<Response> {
  return handle(request, deps, async (client) => {
    const query = new URL(request.url).searchParams;
    if (query.has('roadmap')) return getRoadmap(request, client, query);
    const kind = query.get('kind');
    if (!isPulseKind(kind)) return refuse(400, `\`kind\` is one of a PRD's: ${KIND_ARTIFACTS.prd.join(', ')}.`);
    const named = productQuery(query);
    if (named instanceof Response) return named;
    const found = await productPrdOf(client, named);
    if (!found) return refuse(404, `No PRD ${named.prdId}.`);
    const latest = await dossierReader(client).latest(found, kind);
    if (!latest) return refuse(404, `PRD ${named.prdId} has no ${kind} yet.`);
    return reply(200, {
      id: found, prdId: named.prdId, url: linkTo(request, found), kind, version: latest.version,
      sha256: latest.sha256, content: latest.content, createdAt: latest.created_at,
    });
  });
}
