// Child runner jobs (PRD omni-loop-36 s4): a lead job (`/omni:ultra-yolo`) sends one child job per target repository per wave
// (`/omni:ultra-wave <key>-<n> --only <owner/repo> --cap <k>`), each naming it as its parent. The send route takes the parent
// beside the line, the repository and the target; these are the rules the service applies to it, pure, over the rows it reads.
//
// - The lead is a job of the workspace the child's repository belongs to (BR-PRODUCT-63): a job of another workspace, or none,
//   reads as no such lead, never as someone else's. A lead that ended, or was asked to stop, takes no child.
// - An ultra line runs from a product's plan repository only (PRD 2873). A child's line runs on its target instead: it is allowed
//   there when it is `/omni:ultra-wave` with `--only` naming the child's own repository, and its lead runs in the plan repository of
//   a live product that holds that repository.
//
// The database holds the same link (supabase/migrations/20270129220000_runner_jobs_parent.sql): the lead of the same workspace,
// set once, a child claimed first, and a lead asked to stop stopping its children.
import { z } from 'zod';
import { SendRequestSchema } from './runners.contract';
import type { JobRow } from './runners.repository';

/** POST /api/runners/jobs: a Send, and for a child job its lead's id. */
export const ChildSendRequestSchema = SendRequestSchema.extend({ parent: z.uuid().optional() }).strict();
export type ChildSendRequest = z.infer<typeof ChildSendRequestSchema>;

/** What the rules read of a lead job. */
export type Lead = Pick<JobRow, 'id' | 'workspace_id' | 'repo' | 'status' | 'cancel_requested'>;

/** Why a lead takes no child, as the route answers it. */
export type LeadRefusal = { kind: 'missing' | 'conflict'; error: string };

const ENDED: readonly JobRow['status'][] = ['done', 'failed', 'cancelled'];

/** Why `lead` takes no child queued in `workspaceId`, or null when it does. */
export function leadRefusal(lead: Lead | null, workspaceId: string): LeadRefusal | null {
  if (lead?.workspace_id !== workspaceId) return { kind: 'missing', error: 'No such lead job in this workspace.' };
  if (ENDED.includes(lead.status)) return { kind: 'conflict', error: `Lead job ${lead.id} has ended (${lead.status}): it takes no child job.` };
  if (lead.cancel_requested) return { kind: 'conflict', error: `Lead job ${lead.id} was asked to stop: it takes no child job.` };
  return null;
}

/** The repository a line's `--only` names, lower case; null when it names none. */
export function onlyOf(args: string): string | null {
  return /(?:^| )--only ([^ ]+)(?= |$)/.exec(args)?.[1]?.toLowerCase() ?? null;
}

/** A live product as the ultra skills read it: its plan repository and its repositories, lower case. */
export type ProductPlan = { plan: string | null; repos: readonly string[] };

/** Whether a child's ultra line may run on `repo`, its target: `/omni:ultra-wave` whose `--only` is `repo`, under a lead that runs in
 * the plan repository of a product holding `repo`. */
export function childFromPlan(input: { skill: string; args: string; repo: string; leadRepo: string; plans: readonly ProductPlan[] }): boolean {
  const repo = input.repo.toLowerCase();
  const leadRepo = input.leadRepo.toLowerCase();
  if (input.skill !== 'ultra-wave' || onlyOf(input.args) !== repo) return false;
  return input.plans.some((product) => product.plan === leadRepo && product.repos.includes(repo));
}
