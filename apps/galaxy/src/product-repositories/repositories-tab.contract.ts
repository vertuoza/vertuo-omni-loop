// What the product home's Repositories & approvers tab sends and reads (PRD 1364 s11; ADR-0095), as zod
// schemas both sides share: the controller (repositories-tab.controller.ts) answers these shapes, and
// the browser's client (repositories-tab.client.ts) parses every answer with them. Browser-safe: zod,
// the approvers' pure model and the kit's role list (a plain table) only.
//
//   POST   /app/products/<id>/repositories/links {repo, role, knowledge, readAt, readOnly, consumes, description}
//          → 200 { link }                 an owner adds a repository, or sets every field of its link
//   DELETE /app/products/<id>/repositories/links?repo=<owner/name>
//          → 200 { repo, removed }        an owner takes a repository out of the product
//   POST   /app/products/<id>/repositories/approvers {member, state}
//          → 200 { member, state }        an owner lists a member as asked or skipped
//   DELETE /app/products/<id>/repositories/approvers?member=<id>
//          → 200 { member, removed }      an owner takes a member off the list
//   POST   /app/products/<id>/repositories/plan {repo}
//          → 200 { plan }                 an owner names the product's plan repository, or none (repo null)
//
// A refusal is `{ error }` in plain words (ADR-0029): 400 a malformed request, 401 signed out, 403 not an
// owner, 404 no such product the caller reads, 422 a field or a repository the database refuses (in its
// words), 500 the database failed.
import { CANONICAL_ROLES } from 'omni-loop/kit/lib/layers/layers.ts';
import { z } from 'zod';
import { ApproverState, type Approvers } from '../products/approvers';

export const KNOWLEDGE = ['own', 'imported', 'none'] as const;

/** The ten roles a repository can have in a product (PRD 2346, `tool` PRD 3594): the kit's list, kit/lib/layers/layers.ts. */
export const ROLES: readonly string[] = Object.keys(CANONICAL_ROLES);
const KnowledgeSchema = z.enum(KNOWLEDGE);
export type Knowledge = z.infer<typeof KnowledgeSchema>;

const RepoSchema = z.string().trim().min(3).max(200).regex(/^[\w.-]+\/[\w.-]+$/);

/** One repository of the product, as the tab shows it. */
const LinkSchema = z.object({
  repo: z.string(),
  role: z.string().nullable(),
  knowledge: KnowledgeSchema,
  readAt: z.string().nullable(),
  readOnly: z.boolean(),
  consumes: z.array(z.string()),
  /** One line about what the repository does, or null; a `tool` always has one (PRD 3594). */
  description: z.string().nullable(),
  addedBy: z.enum(['prd', 'person']),
  /** The rollout ladder step the repository is at in this product, 1 to 5 (PRD 2011). */
  ladderStep: z.number().int().min(1).max(5),
});
export type Link = z.infer<typeof LinkSchema>;

/** A link as an owner writes it: every field, set to what it names. */
export const LinkWriteSchema = z.strictObject({
  repo: RepoSchema,
  role: z.string().trim().max(40).nullable(),
  knowledge: KnowledgeSchema,
  readAt: z.string().trim().max(40).nullable(),
  readOnly: z.boolean(),
  consumes: z.array(RepoSchema).max(100),
  description: z.string().trim().max(200).nullable(),
});
export type LinkWrite = z.infer<typeof LinkWriteSchema>;

export const LinkSavedSchema = z.object({ link: LinkSchema });
export const LinkRemovedSchema = z.object({ repo: z.string(), removed: z.boolean() });
export const RepoQuerySchema = RepoSchema;

const MemberSchema = z.string().trim().min(1).max(100);
export const ApproverWriteSchema = z.strictObject({ member: MemberSchema, state: ApproverState });
export const ApproverSavedSchema = z.object({ member: z.string(), state: ApproverState });
export const ApproverRemovedSchema = z.object({ member: z.string(), removed: z.boolean() });
export const MemberQuerySchema = MemberSchema;

/** What still holds the plan repository: what it is, and why (`step 3`, `in git`). */
const HoldSchema = z.object({
  /** `nimbus-web`, `roadmap 0412`, `bug 1210`, `PRD 2011`. */
  name: z.string(),
  /** `step 3` for a repository below step 5, `in git` for a record still open that was born there. */
  why: z.string(),
});
export type Hold = z.infer<typeof HoldSchema>;

/** The product's plan repository and what is still in it (PRD 2011 s17). */
const PlanRepositorySchema = z.object({
  /** The plan repository, owner/name. */
  repository: z.string(),
  /** What is still in it: repositories below step 5, and records born in git still open. */
  holds: z.array(HoldSchema),
});
export type PlanRepository = z.infer<typeof PlanRepositorySchema>;

/** The plan repository as an owner names it: one of the workspace's repositories, or null for none. */
export const PlanWriteSchema = z.strictObject({ repo: RepoSchema.nullable() });
export const PlanSavedSchema = z.object({ plan: PlanRepositorySchema.nullable() });

/** What the tab shows (repositories-tab.service.ts reads it; the page draws it). */
export interface RepositoriesTab {
  product: { id: string; name: string };
  /** Whether the reader owns the workspace: only then are the controls drawn. */
  owner: boolean;
  links: Link[];
  /** The workspace's repositories not in the product yet, by name. */
  addable: string[];
  /** The workspace's repositories, by name: what the plan repository can be. */
  repositories: string[];
  /** The Approvers list, or null when it could not be read. */
  approvers: Approvers | null;
  /** The plan repository and what still lives in it; null while the product names no plan repository. */
  plan: PlanRepository | null;
}

/** Every refusal. */
export const TabErrorSchema = z.object({ error: z.string() });

/** Why a change was refused, each with its status. */
export const TAB_REFUSALS = { malformed: 400, 'signed-out': 401, 'not-owner': 403, missing: 404, refused: 422, database: 500 } as const;
export type TabRefusal = keyof typeof TAB_REFUSALS;

/** The tab's page, under the product home. */
export const repositoriesTabHref = (product: string) => `/app/products/${encodeURIComponent(product)}/repositories`;
/** Where the links are written. */
export const linksRoute = (product: string) => `${repositoriesTabHref(product)}/links`;
/** Where the approvers are written. */
export const approversRoute = (product: string) => `${repositoriesTabHref(product)}/approvers`;
/** Where the plan repository is written. */
export const planRoute = (product: string) => `${repositoriesTabHref(product)}/plan`;
