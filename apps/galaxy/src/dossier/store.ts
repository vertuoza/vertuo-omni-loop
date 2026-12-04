// The dossiers (supabase/migrations/20260928090000_dossiers.sql), written as the caller: the client
// carries their access token, and the two security-definer functions the migration writes check who
// calls. Nobody writes the tables directly: dossier_open() opens a draft, dossier_push() finds the
// dossier (the draft named, else the one keyed by workspace, repository and PRD, else a new one),
// numbers a draft, and adds a version of each kind only when the hash of its content, computed by the
// database, differs from the latest. A member of the workspace reads a dossier and its versions.
// Since PRD 627 a dossier has a kind — a PRD's, a visual fix's or a bug fix's — keyed with the repository
// and the number (supabase/migrations/20261011090000_fix_dossiers.sql), each kind taking its own versions.
// Since PRD 1272 a concept is a kind too (supabase/migrations/20261119090000_concept_dossiers.sql),
// numbered by its issue, with its record, its vision tour, a board per round and its debate.
// Since PRD 2842 a mission is a kind too (supabase/migrations/20270122093000_missions.sql), numbered by its
// issue, with its mission.md and its mission.html: its push goes to mission_push(), which also keeps the
// mission's row, its brief read from mission.md with the kit's schema. Since PRD omni-loop-44 a new mission
// has no number yet: its push carries a one-time key instead, mission_push() gives it the repository's next
// number, and the push answers that number.
// Since PRD 1548 a product PRD (`mobile-12`) is a dossier keyed by its product and its number, with no
// home repository (supabase/migrations/20261203100000_product_prd_ids.sql): dossier_push() creates or
// pushes to one by its product's key, and dossier_approval() finds one by it, as every RPC does.
import type { SupabaseClient } from '@supabase/supabase-js';
import { isOneOf, propertyOf } from 'omni-loop/kit/lib/narrow.ts';
import { type IssueNumber, parseIssue, type PrdNumber } from 'omni-loop/kit/lib/ids.ts';
import { parseBrief, parseNewBrief } from 'omni-loop/kit/lib/mission/brief.ts';
import type { Brief } from 'omni-loop/kit/lib/mission/brief.ts';
import { type Outcome, StoreError } from '../data/store-error';

/** The three artifacts of a PRD's folder, in the order a push sends them. */
export const DOSSIER_KINDS = ['spec', 'plan', 'before-after'] as const;
export type DossierKind = (typeof DOSSIER_KINDS)[number];

/** The kinds of version the pages read (PRD 627): a PRD's three and, since PRD 822, its personas'
 * voice (supabase/migrations/20261024090000_customer_voice.sql), a visual fix's rounds of variations,
 * and a bug fix's record. */
export const ARTIFACT_KINDS = ['spec', 'plan', 'before-after', 'variations', 'bug-record', 'voice'] as const;
export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

/** What a dossier the pages read is of (PRD 627, supabase/migrations/20261011090000_fix_dossiers.sql): a
 * PRD, a visual fix or a bug fix. A fix is numbered by its issue, and is never a draft. */
export const WORK_KINDS = ['prd', 'visual', 'bug'] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

/** A concept's versions (PRD 1272, supabase/migrations/20261119090000_concept_dossiers.sql): its
 * concept.md, its vision tour, a board per round and its debate. */
const CONCEPT_ARTIFACT_KINDS = ['concept-record', 'vision', 'board', 'debate'] as const;

/** A mission's versions (PRD 2842, supabase/migrations/20270122093000_missions.sql): its mission.md and
 * its mission.html. */
const MISSION_ARTIFACT_KINDS = ['mission-record', 'brief'] as const;

/** Every kind of version a push may send: the pages' kinds and, since PRD 1272, a concept's four; since
 * PRD 2842, a mission's two. The pages learn a concept's and a mission's with their own pages. */
export const PUSHED_ARTIFACT_KINDS = [...ARTIFACT_KINDS, ...CONCEPT_ARTIFACT_KINDS, ...MISSION_ARTIFACT_KINDS] as const;
export type PushedArtifactKind = (typeof PUSHED_ARTIFACT_KINDS)[number];

/** Every kind of dossier a push or a lookup may name: the pages' kinds and, since PRD 1272, a concept,
 * numbered by its issue and never a draft; since PRD 2842, a mission, numbered the same way. */
export const PUSH_KINDS = [...WORK_KINDS, 'concept', 'mission'] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

/** The kinds a PRD's page watches (its change check): its three artifacts and, since PRD 822, its voice. */
export const PULSE_KINDS = [...DOSSIER_KINDS, 'voice'] as const;
export type PulseKind = (typeof PULSE_KINDS)[number];

/** The versions each kind of dossier takes: the database refuses any other pairing. */
export const KIND_ARTIFACTS: Readonly<Record<PushKind, readonly PushedArtifactKind[]>> = {
  prd: PULSE_KINDS,
  visual: ['before-after', 'variations'],
  bug: ['bug-record'],
  concept: CONCEPT_ARTIFACT_KINDS,
  mission: MISSION_ARTIFACT_KINDS,
};

/** The kinds a push may send more than once, a round each, oldest first. */
const ROUND_KINDS: readonly PushedArtifactKind[] = ['variations', 'board'];
/** Whether a push may send `kind` more than once. */
export const isRoundKind = (kind: PushedArtifactKind): boolean => ROUND_KINDS.includes(kind);

/** The largest artifact a version holds (the table's own check). */
export const ARTIFACT_MAX_BYTES = 512 * 1024;
/** The longest title a dossier takes. */
export const TITLE_MAX = 200;

export const isPulseKind = (value: unknown): value is PulseKind => isOneOf(PULSE_KINDS, value);
export const isArtifactKind = (value: unknown): value is ArtifactKind => isOneOf(ARTIFACT_KINDS, value);
export const isPushedArtifactKind = (value: unknown): value is PushedArtifactKind => isOneOf(PUSHED_ARTIFACT_KINDS, value);
export const isPushKind = (value: unknown): value is PushKind => isOneOf(PUSH_KINDS, value);

export type DossierArtifact = { kind: PushedArtifactKind; content: string };

export type DossierPush = {
  repo: string;
  /** A PRD's number; a fix's dossier is keyed by its issue's (PRD 627), so either fits. */
  prd: PrdNumber | IssueNumber;
  /** What the dossier is of; a PRD's when not given. */
  kind?: PushKind;
  title: string;
  /** The draft to number, or null: the dossier keyed by repo, kind and number, or a new one. */
  draftId: string | null;
  /** Each kind once, but variations and boards: a round each, oldest first. */
  artifacts: DossierArtifact[];
  /** PRD 1364: the product a PRD's first push names, by name, for a repository in several products; the
   * database applies the birth rule (supabase/migrations/20261129100000_prd_product.sql). */
  product?: string | null;
};

/** A dossier's product, as the database names it (PRD 1364), or null when it has none. */
export type DossierProduct = { id: string; name: string } | null;

/** What a push did: every kind it received is either added (with its new version) or unchanged, and the
 * dossier's product after it (PRD 1364). */
export type DossierPushed = {
  id: string; added: Array<{ kind: PushedArtifactKind; version: number }>; unchanged: PushedArtifactKind[]; product: DossierProduct;
  /** A mission's fleet, read from its mission.md (bug #3190): its page is that fleet's Missions tab. */
  fleet?: string;
  /** A mission's number, as mission_push() answered it (PRD omni-loop-44): a new mission's is the one Omni gave. */
  mission?: IssueNumber;
};

/** A new mission's push (PRD omni-loop-44): no number, the one-time key that makes a retry the same mission. */
type NewMissionPush = { repo: string; newKey: string; title: string; artifacts: DossierArtifact[] };

/** A product as an answer carries it, `{id, name}`, or null when it is not one. */
function productOf(value: unknown): DossierProduct {
  const id = propertyOf(value, 'id'), name = propertyOf(value, 'name');
  return typeof id === 'string' && typeof name === 'string' ? { id, name } : null;
}

/**
 * The database refused or failed; `code` is Postgres's: 42501 the caller belongs to no workspace,
 * P0002 no such draft for them, 22023 a draft of another repository or already another PRD, 54000 an
 * artifact over the cap.
 */
export class DossierStoreError extends StoreError {}

function settle<T>(what: string, { data, error }: Outcome<T>): T | null {
  if (error) throw new DossierStoreError(what, error.code, error.message);
  return data;
}

export function dossierStore(db: Pick<SupabaseClient, 'rpc'>) {
  return {
    /** Opens a draft for `repo` in the caller's workspace for it; the id of the new draft. */
    async open({ title, repo, claudeSessionId }: { title: string; repo: string; claudeSessionId: string | null }): Promise<{ id: string }> {
      const id = settle<string>('open the draft', await db.rpc('dossier_open', {
        p_title: title, p_repo: repo, p_claude_session_id: claudeSessionId,
      }));
      if (typeof id !== 'string') throw new DossierStoreError('open the draft', undefined, 'no id came back');
      return { id };
    },

    /** Sends a PRD folder's artifacts; the dossier they went to and which versions were added. A mission's
     * goes to mission_push() (PRD 2842), its brief read from its mission.md. */
    async push({ repo, prd, kind = 'prd', title, draftId, artifacts, product = null }: DossierPush): Promise<DossierPushed> {
      if (kind === 'mission') return pushMission(db, { repo, mission: prd, newKey: null, title, artifacts });
      // A PRD's push names no kind, as before PRD 627: the function reads a missing one as prd. It names
      // a product only when one was sent (PRD 1364): the function reads a missing one as none.
      const pushed = settle<Partial<Omit<DossierPushed, 'product'>> & { product?: unknown }>('push the dossier', await db.rpc('dossier_push', {
        p_repo: repo, p_prd: prd, p_title: title, p_draft: draftId, p_artifacts: artifacts, ...(kind === 'prd' ? {} : { p_kind: kind }),
        ...(product === null ? {} : { p_product: product }),
      }));
      if (!pushed || typeof pushed.id !== 'string') throw new DossierStoreError('push the dossier', undefined, 'no dossier came back');
      return { id: pushed.id, added: pushed.added ?? [], unchanged: pushed.unchanged ?? [], product: productOf(pushed.product) };
    },

    /** PRD omni-loop-44: a new mission, numbered by mission_push(), whose mission.md names no number; a second
     * push with the same key answers the mission the first made. */
    pushNewMission({ repo, newKey, title, artifacts }: NewMissionPush): Promise<DossierPushed> {
      return pushMission(db, { repo, mission: null, newKey, title, artifacts });
    },

    /** PRD 1548: sends a product PRD's artifacts — to the product's next PRD, created, when `seq` is null,
     * else to PRD `<key>-<seq>`. `repo`, when given, only says which workspace holds the key when two of
     * the caller's do (supabase/migrations/20261203100000_product_prd_ids.sql). */
    async pushProduct({ key, seq, repo, title, artifacts }: ProductPush): Promise<DossierPushed & { prdId: string }> {
      const pushed = settle<Partial<Omit<DossierPushed, 'product'>> & { product?: unknown; prdId?: unknown }>('push the product PRD', await db.rpc('dossier_push', {
        p_repo: repo, p_prd: seq, p_title: title, p_draft: null, p_artifacts: artifacts, p_product_key: key,
      }));
      if (!pushed || typeof pushed.id !== 'string' || typeof pushed.prdId !== 'string') {
        throw new DossierStoreError('push the product PRD', undefined, 'no product PRD came back');
      }
      return { id: pushed.id, added: pushed.added ?? [], unchanged: pushed.unchanged ?? [], product: productOf(pushed.product), prdId: pushed.prdId };
    },
  };
}

/** The brief's fields as mission_push() takes them, from the push's mission.md, or the refusal that names
 * what is wrong: no mission.md, one the kit's schema refuses, or one naming another mission. A new mission's
 * (`mission` null, PRD omni-loop-44) names no number, and is refused when it names one; any other names its own. */
function briefOf(mission: IssueNumber | null, artifacts: readonly DossierArtifact[]): Omit<Brief, 'mission' | 'title'> {
  const record = artifacts.find((artifact) => artifact.kind === 'mission-record');
  const refuse = (reason: string) => new DossierStoreError('push the mission', '22023', reason);
  if (!record) throw refuse('A mission push carries its mission.md, as mission-record.');
  const parsed = mission === null ? parseNewBrief(record.content) : parseBrief(record.content);
  if (!parsed.ok) throw refuse(`mission.md does not read: ${parsed.errors.join(' ')}`);
  const named = 'mission' in parsed.brief ? Number(parsed.brief.mission) : null;
  if (named !== mission) throw refuse(`mission.md is mission #${String(named)}, not #${String(mission)}.`);
  // The brief's kind travels too (bug #3104): an Omni Loop bug team (`omni-bugs`, PRD 3088) takes no scope,
  // and mission_push() reads the kind to allow it; a brief with none is read as `prds`.
  // A brief from the New mission box names its request (PRD omni-loop-24): mission_push() starts that mission as the request's
  // person, once, when the request is of the same workspace, fleet and repository; any other request is ignored there.
  const { kind = 'prds', fleet, goal, measures, scope, mandate, request } = parsed.brief;
  return { kind, fleet, goal, measures, scope, mandate, ...(request === undefined ? {} : { request }) };
}

/** The mission's number as mission_push() answers it (`mission.number`), or null when it carries none. */
function numberOf(mission: unknown): IssueNumber | null {
  const number = propertyOf(mission, 'number');
  return typeof number === 'number' && Number.isInteger(number) && number > 0 ? parseIssue(number) : null;
}

/** PRD 2842: a mission's page and its row, through mission_push(); the page's id, which versions were added and
 * the mission's number. A new mission (`mission` null) sends its one-time key instead of a number (PRD omni-loop-44);
 * a numbered one sends no key, as before. */
async function pushMission(
  db: Pick<SupabaseClient, 'rpc'>,
  { repo, mission, newKey, title, artifacts }: { repo: string; mission: IssueNumber | null; newKey: string | null; title: string; artifacts: DossierArtifact[] },
): Promise<DossierPushed> {
  const brief = briefOf(mission, artifacts);
  const pushed = settle<Partial<Omit<DossierPushed, 'product' | 'mission'>> & { mission?: unknown }>('push the mission', await db.rpc('mission_push', {
    p_repo: repo, p_mission: mission, p_title: title, p_brief: brief, p_artifacts: artifacts, ...(newKey === null ? {} : { p_new_key: newKey }),
  }));
  if (!pushed || typeof pushed.id !== 'string') throw new DossierStoreError('push the mission', undefined, 'no mission came back');
  const number = numberOf(pushed.mission);
  return {
    id: pushed.id, added: pushed.added ?? [], unchanged: pushed.unchanged ?? [], product: null, fleet: brief.fleet, ...(number === null ? {} : { mission: number }),
  };
}

/** A push to a product PRD (PRD 1548): its product's key, its number (null: the next, created), the
 * repository the kit runs from (or null), its title and its artifacts. */
type ProductPush = { key: string; seq: number | null; repo: string | null; title: string; artifacts: DossierArtifact[] };

/** PRD 1548: the dossier of product PRD `<key>-<seq>` as the caller reads it, found as every RPC finds
 * one (prd_dossier(), through dossier_approval()); null when there is no such PRD the caller reads. */
export async function productPrdOf(
  db: Pick<SupabaseClient, 'rpc'>, { key, seq, repo }: { key: string; seq: number; repo: string | null },
): Promise<string | null> {
  const found = settle<unknown>('find the product PRD', await db.rpc('dossier_approval', { p_repo: repo, p_prd: seq, p_product: key }));
  const dossier = propertyOf(found, 'dossier');
  return typeof dossier === 'string' ? dossier : null;
}

/** Bug #2758: the dossier of product roadmap `<key>-R<seq>` (PRD 2011) as the caller reads it, or null. Row-level
 * security keeps it to the caller's workspaces; of two products of theirs keyed `key`, the oldest's comes first. */
export async function productRoadmapOf(db: Pick<SupabaseClient, 'from'>, { key, seq }: { key: string; seq: number }): Promise<string | null> {
  const products = settle<Array<{ id: string }>>('read the products', await db.from('products').select('id').eq('key', key)
    .order('created_at', { ascending: true })) ?? [];
  for (const { id } of products) {
    const found = settle<{ id: string }>('find the product roadmap', await db.from('dossiers').select('id')
      .eq('product_id', id).eq('kind', 'roadmap').eq('product_seq', seq).maybeSingle());
    if (found) return found.id;
  }
  return null;
}

export type DossierStore = ReturnType<typeof dossierStore>;

// ── Reading, as a member (PRD 216's page to share) ──────────────────────────────
// The page reads with the viewer's own session, so row-level security decides: a dossier of another
// workspace reads as missing, exactly like one that never was. Only the columns the migration grants
// the signed-in are asked for. The opener deletes their own draft through the table's delete policy;
// nobody deletes a numbered dossier, and a delete the policy refuses deletes nothing.

/** A dossier as its members read it. */
export type DossierRow = {
  id: string;
  workspace_id: string;
  home_repo: string;
  /** Null while a draft. For a fix, its issue's number. */
  prd: PrdNumber | null;
  /** What it is of (PRD 627); a row read without it is a PRD's. */
  kind?: WorkKind | undefined;
  title: string;
  /** Null when the fallback created it, or its opener's account is gone. */
  opened_by: string | null;
  created_at: string;
  numbered_at: string | null;
  /** Where its phase 0 is approved (PRD 1299): `server` (◆, on its page) or `repo` (◇, by its phase-0 PR), set
   * once by its first spec; null before, and on a fix or a concept. A row read without it is unknown. */
  birthplace?: Birthplace | null | undefined;
};

/** Where a PRD's phase 0 is approved (PRD 1299, supabase/migrations/20261123090000_approvals.sql). */
export type Birthplace = 'server' | 'repo';

/** A version without its content: what the version picker lists. */
export type DossierVersionRow = {
  id: string;
  dossier_id: string;
  /** A PRD's spec, plan or before-after; a visual fix's before-after or a round of variations; a bug
   * fix's record (PRD 627). */
  kind: ArtifactKind;
  bytes: number;
  source: 'kit' | 'github';
  uploaded_by: string | null;
  commit_sha: string | null;
  created_at: string;
  /** PRD 2401 s3: a plan version's slice count, stored as it was added
   * (supabase/migrations/20261231090000_dossier_light_reads.sql); 0 when the plan declares no slice the
   * kit reads; null for every other kind and for a plan added before it. A row read without it is unknown. */
  slices?: number | null | undefined;
};

/** A version read whole (PRD 1548): what `omni dossier get` writes to a scratch file. */
type LatestContent = { id: string; version: number; sha256: string; content: string; created_at: string };

export const DOSSIER_COLUMNS ='id, workspace_id, home_repo, prd, kind, title, opened_by, created_at, numbered_at, birthplace';
export const VERSION_COLUMNS = 'id, dossier_id, kind, bytes, source, uploaded_by, commit_sha, created_at, slices';

export function dossierReader(db: Pick<SupabaseClient, 'from'>) {
  return {
    /** The dossier, or null when there is none the caller may read. */
    async dossier(id: string): Promise<DossierRow | null> {
      return settle<DossierRow>('read the dossier', await db.from('dossiers').select(DOSSIER_COLUMNS).eq('id', id).maybeSingle());
    },

    /** Every version of the dossier, oldest first: a version's number is its place among its kind's. */
    async versions(dossierId: string): Promise<DossierVersionRow[]> {
      return settle<DossierVersionRow[]>('read the versions', await db.from('dossier_versions').select(VERSION_COLUMNS)
        .eq('dossier_id', dossierId).order('created_at', { ascending: true }).order('id', { ascending: true })) ?? [];
    },

    /** PRD 1548: the latest version of `kind` of the dossier, whole — its id, its number among its kind's,
     * its hash, its content and when it was added — or null when it has none the caller may read. */
    async latest(dossierId: string, kind: ArtifactKind | 'roadmap'): Promise<LatestContent | null> {
      const ofKind = settle<Array<{ id: string; sha256: string; created_at: string }>>('read the versions', await db.from('dossier_versions')
        .select('id, sha256, created_at').eq('dossier_id', dossierId).eq('kind', kind)
        .order('created_at', { ascending: true }).order('id', { ascending: true })) ?? [];
      const last = ofKind.at(-1);
      if (!last) return null;
      const row = settle<{ content: string }>('read the version', await db.from('dossier_versions').select('content').eq('id', last.id).maybeSingle());
      return row ? { ...last, version: ofKind.length, content: row.content } : null;
    },

    /** One version's content, or null when the caller may not read it. */
    async content(versionId: string): Promise<string | null> {
      const row = settle<{ content: string }>('read the version', await db.from('dossier_versions').select('content').eq('id', versionId).maybeSingle());
      return row?.content ?? null;
    },

    /** The id of dossier `prd` of `kind` (a PRD's when not given) in `repo` (compared lower-cased, as the
     * table keeps it), or null when the caller may read none. Two workspaces of the caller may each hold
     * one: the most recently numbered is the answer. */
    async numbered(repo: string, prd: PrdNumber | IssueNumber, kind: PushKind = 'prd'): Promise<string | null> {
      const rows = settle<Array<{ id: string }>>('find the dossier', await db.from('dossiers').select('id')
        .eq('home_repo', repo.toLowerCase()).eq('kind', kind).eq('prd', prd)
        .order('numbered_at', { ascending: false, nullsFirst: false }).order('id', { ascending: true }).limit(1));
      return rows?.[0]?.id ?? null;
    },

    /** The product of dossier `id` (PRD 1364), `{id, name}`, or null when it has none or the caller may
     * read neither it nor its product. */
    async product(id: string): Promise<DossierProduct> {
      const row = settle<{ product_id: string | null }>('read the dossier\'s product', await db.from('dossiers').select('product_id').eq('id', id).maybeSingle());
      if (!row?.product_id) return null;
      const named = settle<{ id: string; name: string }>('read the product', await db.from('products').select('id, name').eq('id', row.product_id).maybeSingle());
      return productOf(named);
    },

    /** Deletes a draft: true when it went, false when the caller is not its opener, it is numbered, or
     * it was gone already. Its versions go with it. */
    async deleteDraft(id: string): Promise<boolean> {
      const gone = settle<Array<{ id: string }>>('delete the draft', await db.from('dossiers').delete().eq('id', id).select('id'));
      return (gone ?? []).length > 0;
    },
  };
}

export type DossierReader = ReturnType<typeof dossierReader>;

// ── The questions that shaped it (PRD 216, step 3) ──────────────────────────────
// dossier_rounds() (supabase/migrations/20260928100000_dossier_rounds.sql) finds a dossier's rounds
// when it is read, by two rules — brainstorm (its Claude session, from its opening to that session's
// next dossier) and delivery (its PRD number in its home repository) — in its own workspace. It runs as
// the caller, so PRD 144's access rules decide: someone who cannot read the dossier gets no round.

/** Which rule brought a round to a dossier. A round both rules match is brainstorm. */
export type RoundRule = 'brainstorm' | 'delivery';

/** A round of a dossier, as dossier_rounds() returns it: the round as PRD 144 keeps it, its rule, and
 * its ask session's owner (who asked), repository and branch. */
export type DossierRoundRow = {
  rule: RoundRule;
  round_id: string;
  session_id: string;
  asked_by: string;
  repo: string | null;
  branch: string | null;
  /** AskUserQuestion's questions, exactly as the tool took them. */
  questions: unknown;
  /** Question text → the answer, once answered. */
  answers: Record<string, string> | null;
  status: 'open' | 'answered' | 'abandoned';
  answered_via: 'page' | 'terminal' | null;
  answered_by: string | null;
  category: string | null;
  category_by: string | null;
  prd: PrdNumber | null;
  skill: string | null;
  created_at: string;
  answered_at: string | null;
};

/** The columns dossier_rounds() returns, in its order. */
export const ROUND_FIELDS = [
  'rule', 'round_id', 'session_id', 'asked_by', 'repo', 'branch', 'questions', 'answers', 'status', 'answered_via',
  'answered_by', 'category', 'category_by', 'prd', 'skill', 'created_at', 'answered_at',
] as const satisfies ReadonlyArray<keyof DossierRoundRow>;

/** The dossier's rounds, in the order they were asked; none when the caller may not read it. */
export async function dossierRounds(db: Pick<SupabaseClient, 'rpc'>, dossierId: string): Promise<DossierRoundRow[]> {
  return settle<DossierRoundRow[]>('read the questions', await db.rpc('dossier_rounds', { p_dossier: dossierId })) ?? [];
}

// ── The history (PRD 216, step 4) ───────────────────────────────────────────────
// dossier_list() (supabase/migrations/20260928110000_dossier_list.sql) returns each dossier of the
// caller's workspaces with what /prd lists and the planet's DOSSIER tab reads: its repositories (the
// home repository first, then its questions' and, for a PRD of the plan repository, its planet's
// regions, in lower case), its latest version of each kind, its question counts (rounds, as the
// Questions tab counts them) and its last activity, newest first. It runs as the caller, so row-level
// security decides: a member of another workspace lists nothing of it.

/** An artifact's latest version: its number is how many versions of its kind there are. */
export type LatestVersion = { id: string; version: number; source: 'kit' | 'github'; created_at: string };

/** The latest version of each of `kinds` among `versions`, oldest first; a kind with none is left out. */
export function latestVersions<K extends string>(
  versions: ReadonlyArray<{ id: string; kind: string; source: 'kit' | 'github'; created_at: string }>,
  kinds: readonly K[],
): Partial<Record<K, LatestVersion>> {
  const latest: Partial<Record<K, LatestVersion>> = {};
  for (const kind of kinds) {
    const ofKind = versions.filter((v) => v.kind === kind);
    const last = ofKind.at(-1);
    if (last) latest[kind] = { id: last.id, version: ofKind.length, source: last.source, created_at: last.created_at };
  }
  return latest;
}

/** A dossier as the history lists it. */
export type DossierListRow = DossierRow & {
  /** The home repository first, then the others in order, each once, in lower case. */
  repos: string[];
  /** The latest version of each kind it has; a kind with none is left out. */
  latest: Partial<Record<ArtifactKind, LatestVersion>>;
  /** Its rounds (dossier_rounds()), and those answered. */
  asked: number;
  answered: number;
  /** The latest of its opening, its numbering, its versions and its rounds, asked or answered. */
  last_activity: string;
};

/** The columns dossier_list() returns, in its order. */
export const LIST_FIELDS = [
  'id', 'workspace_id', 'home_repo', 'prd', 'kind', 'title', 'opened_by', 'created_at', 'numbered_at', 'repos', 'latest', 'asked', 'answered',
  'last_activity',
] as const satisfies ReadonlyArray<keyof DossierListRow>;

/** Every dossier the caller may read, newest activity first; or only `dossierId`'s, when given; and
 * only those of `kind`, filtered by the database (PRD 2401 s3), when given. */
export async function dossierList(
  db: Pick<SupabaseClient, 'rpc'>, dossierId: string | null = null, kind: PushKind | null = null,
): Promise<DossierListRow[]> {
  // A call without a kind names none, as before PRD 2401: the function reads a missing one as every kind.
  const args = kind === null ? { p_dossier: dossierId } : { p_dossier: dossierId, p_kind: kind };
  return settle<DossierListRow[]>('read the history', await db.rpc('dossier_list', args)) ?? [];
}

// ── One dossier's repositories (PRD 2401 s3) ────────────────────────────────────
// dossier_repos() (supabase/migrations/20261231090000_dossier_light_reads.sql) gives one dossier's
// repositories, as dossier_list() gives them, its rounds asked and answered, and how many versions it
// has of each kind, without numbering every version: what a page's chips and its change check read. It
// runs as the caller, so row-level security decides: a dossier they may not read gives no row.

/** One dossier's repositories and pulse, as dossier_repos() returns them. */
export type DossierReposRow = {
  id: string;
  /** The home repository first, then the others in order, each once, in lower case. */
  repos: string[];
  /** How many versions it has of each kind: the latest's number. */
  latest: Partial<Record<ArtifactKind, number>>;
  asked: number;
  answered: number;
};

/** The columns dossier_repos() returns, in its order. */
export const REPOS_FIELDS = ['id', 'repos', 'latest', 'asked', 'answered'] as const satisfies ReadonlyArray<keyof DossierReposRow>;

/** The dossier's repositories and pulse, or null when the caller may not read it, or it is gone. */
export async function dossierRepos(db: Pick<SupabaseClient, 'rpc'>, dossierId: string): Promise<DossierReposRow | null> {
  return (settle<DossierReposRow[]>('read the repositories', await db.rpc('dossier_repos', { p_dossier: dossierId })) ?? [])[0] ?? null;
}

// ── The change check (PRD 384, part 5) ──────────────────────────────────────────
// The open page asks every 2 s whether anything changed: how many rounds, how many answered, and the
// latest version number of each artifact. dossier_repos() answers exactly that in one row, as the
// caller, so the page's own access rule decides (PRD 2401 s3: before it, dossier_list() with the
// dossier named, which numbered every version of it).

/** What the change check compares: counts, never rows; the latest version of a PRD's kinds, its voice's
 * included (PRD 822), so a new voice.json version refreshes the page. */
export type DossierPulse = { asked: number; answered: number; latest: Partial<Record<PulseKind, number>> };

/** The dossier's pulse, or null when the caller may not read it, or it is gone. */
export async function dossierPulse(db: Pick<SupabaseClient, 'rpc'>, dossierId: string): Promise<DossierPulse | null> {
  // dossier_repos()'s row as it came, unparsed: each field read is checked.
  const row: Partial<Pick<DossierReposRow, 'asked' | 'answered'>> & { latest?: unknown } | null = await dossierRepos(db, dossierId);
  if (!row) return null;
  const latest: Partial<Record<PulseKind, number>> = {};
  for (const kind of PULSE_KINDS) {
    const version = propertyOf(row.latest, kind);
    if (typeof version === 'number') latest[kind] = version;
  }
  return { asked: row.asked ?? 0, answered: row.answered ?? 0, latest };
}
