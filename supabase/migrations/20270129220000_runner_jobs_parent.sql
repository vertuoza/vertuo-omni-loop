-- Child runner jobs (PRD omni-loop-36 s4, spec on the PRD's page, Solution, "On a runner"): a lead job (`/omni:ultra-yolo`) sends
-- one child job per target repository per wave (`/omni:ultra-wave <key>-<n> --only <owner/repo> --cap <k>`), each linked to it.
-- It runs after 20270129210000_sub_sessions_flag.sql, and builds on 20261207100000_runners.sql (runner_jobs) and
-- 20270129100000_mission_product_prd.sql, which last set runner_claim().
--
-- It only adds: no column, row or table is dropped, and no row is rewritten.
--
-- - runner_jobs.parent_job_id: the lead job a child job belongs to, null for every other job. It is a job of the same workspace
--   (a foreign key on (parent_job_id, workspace_id), BR-PRODUCT-63: a child job reads only its lead's workspace), never the job
--   itself, set when the job is queued and never changed after. Nobody signed in writes runner_jobs (20261207100000_runners.sql),
--   so only the runner API, as the service role, sets it. A child is queued only under a lead that has neither ended nor been
--   asked to stop.
-- - runner_claim(): a free slot takes a queued child job before any other queued job, a resume or a repair included; children
--   among themselves, and every other job, keep the order runner_claim() of 20270129100000_mission_product_prd.sql gives them.
--   A lead waiting on its children can therefore never starve them on a box whose slots it fills.
-- - runner_jobs_stop_children: a lead asked to stop (cancel_requested set) or cancelled stops its children in the same
--   transaction: a queued or claimed child ends cancelled at once, a running one is asked to stop, as the page's Cancel does
--   (apps/galaxy/src/runners/runners.service.ts, stop()). A child's own children follow, as the trigger fires on them too. Every
--   cancel path takes it: the Runners page, an API key, a mission stopped or paused.
--
-- Laws kept: a child's lead is always of its own workspace (BR-PRODUCT-63); no membership, ask session, AI key, agent link,
-- answer or ledger row is read or written (BR-PRODUCT-12, 28, 29, 39, 59, 64, N-PRODUCT-16).
--
-- Proven by supabase/checks/runner_jobs_parent.sql.
-- Rollback: a follow-up migration restores runner_claim() of 20270129100000_mission_product_prd.sql, drops the two triggers and
-- their functions, then runner_jobs.parent_job_id and runner_jobs_id_workspace_key. Nothing else reads them.

-- ── The link ─────────────────────────────────────────────────────────────────────

alter table public.runner_jobs add constraint runner_jobs_id_workspace_key unique (id, workspace_id);

alter table public.runner_jobs add column parent_job_id uuid;

alter table public.runner_jobs
  add constraint runner_jobs_parent_same_workspace foreign key (parent_job_id, workspace_id)
    references public.runner_jobs (id, workspace_id) on delete set null (parent_job_id),
  add constraint runner_jobs_parent_not_self check (parent_job_id is null or parent_job_id <> id);

create index runner_jobs_parent_idx on public.runner_jobs (parent_job_id) where parent_job_id is not null;

comment on column public.runner_jobs.parent_job_id is
  'PRD omni-loop-36: the lead job this child job belongs to (one child per target repository per wave of an ultra-yolo lead), a job of the same workspace; null for every other job. Set by the runner API when the job is queued, never changed after.';

-- A child's lead is set once, when it is queued, under a lead still running its course: 55000 for a lead that ended or was asked to
-- stop, 42501 for a change after the insert.
create function public.runner_jobs_parent_guard() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  lead public.runner_jobs%rowtype;
begin
  if tg_op = 'UPDATE' then
    if new.parent_job_id is distinct from old.parent_job_id then
      raise exception 'A job''s lead is set when it is queued, never changed after.' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.parent_job_id is null then
    return new;
  end if;
  select j.* into lead from public.runner_jobs j where j.id = new.parent_job_id and j.workspace_id = new.workspace_id;
  if found and (lead.status in ('done', 'failed', 'cancelled') or lead.cancel_requested) then
    raise exception 'Lead job % has ended or was asked to stop: it takes no child job.', lead.id using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger runner_jobs_parent_guard
  before insert or update of parent_job_id on public.runner_jobs
  for each row execute function public.runner_jobs_parent_guard();

-- ── A stopped lead stops its children ────────────────────────────────────────────

create function public.runner_jobs_stop_children() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not ((new.cancel_requested and not old.cancel_requested) or (new.status = 'cancelled' and old.status <> 'cancelled')) then
    return null;
  end if;
  update public.runner_jobs c
     set status = 'cancelled', cancel_requested = true, ended_at = now()
   where c.parent_job_id = new.id and c.status in ('queued', 'claimed');
  update public.runner_jobs c
     set cancel_requested = true
   where c.parent_job_id = new.id and c.status = 'running' and not c.cancel_requested;
  return null;
end;
$$;

create trigger runner_jobs_stop_children
  after update of cancel_requested, status on public.runner_jobs
  for each row execute function public.runner_jobs_stop_children();

revoke execute on function public.runner_jobs_parent_guard() from public, anon, authenticated;
revoke execute on function public.runner_jobs_stop_children() from public, anon, authenticated;

-- ── The claim: a child first ─────────────────────────────────────────────────────

-- runner_claim() of 20270129100000_mission_product_prd.sql, its order alone changed: a queued child job comes before every other.
create or replace function public.runner_claim(p_runner uuid, p_registered_at timestamptz default null) returns setof public.runner_jobs
language plpgsql
set search_path = ''
as $$
declare
  r    public.runners;
  busy integer;
begin
  select * into r from public.runners where id = p_runner for update;
  if r.id is null or not r.github_app or (p_registered_at is not null and r.registered_at <> p_registered_at) then
    return;
  end if;
  select count(*) into busy from public.runner_jobs j where j.runner_id = r.id and j.status in ('claimed', 'running');
  if busy >= r.slots then
    return;
  end if;
  -- A runner whose fresh health reports every account out until a time to come is handed nothing: it would fail the job.
  -- Each step is its own test, so no cast runs on a value that does not read as a time.
  if jsonb_typeof(r.health -> 'accounts') = 'array' and pg_catalog.pg_input_is_valid(r.health ->> 'at', 'timestamptz') then
    if (r.health ->> 'at')::timestamptz > now() - interval '2 minutes' and jsonb_array_length(r.health -> 'accounts') > 0
       and not exists (
         select 1 from jsonb_array_elements(r.health -> 'accounts') a
          where case when a ->> 'state' = 'out' and pg_catalog.pg_input_is_valid(a ->> 'resetsAt', 'timestamptz')
                     then (a ->> 'resetsAt')::timestamptz <= now() else true end) then
      return;
    end if;
  end if;
  return query
  update public.runner_jobs j
     set status = 'claimed', runner_id = r.id, claimed_at = now()
   where j.id = (
     select q.id from public.runner_jobs q
      where q.workspace_id = r.workspace_id
        and q.status = 'queued'
        and not q.cancel_requested
        and (q.resume_after is null or q.resume_after <= now())
        and q.repo = any (r.repos)
        and (q.to_runner = r.id
             or (q.to_runner is null and q.to_fleet is not null and q.to_fleet = r.fleet)
             or (q.to_runner is null and q.to_fleet is null and r.fleet is null))
        -- A resume whose chain's newest local save is kept by another runner, online and able to take it, waits for it.
        and not exists (
          select 1
            from (with recursive chain (id, depth) as (
                    select q.resumes, 1 where q.resumes is not null
                    union all
                    select b.resumes, chain.depth + 1 from chain join public.runner_jobs b on b.id = chain.id
                     where b.resumes is not null and chain.depth < 20)
                  select c.runner_id
                    from chain
                    join public.runner_checkpoints c on c.job_id = chain.id
                   where c.kind = 'local' and c.deleted_at is null and c.keep_until > now()
                   order by chain.depth, c.updated_at desc
                   limit 1) keeper
            join public.runners k on k.id = keeper.runner_id
           where k.id <> r.id
             and k.workspace_id = q.workspace_id
             and k.github_app
             and k.last_seen_at > now() - interval '90 seconds'
             and q.repo = any (k.repos)
             and (q.to_runner = k.id
                  or (q.to_runner is null and q.to_fleet is not null and q.to_fleet = k.fleet)
                  or (q.to_runner is null and q.to_fleet is null and k.fleet is null)))
      -- A child job first (PRD omni-loop-36): its lead holds a slot waiting on it.
      -- Then recovery first: every resume and every mission's repair, a PRD's (a number or a product's id) or a stuck one, before any
      -- fresh job, a resume by when the first job of its chain was queued, a repair by its own queued time.
      order by q.parent_job_id is null,
               q.resumes is null and (q.mission_key is null or q.mission_key !~ ':(prd:[^:]+:repair|stuck):[1-9][0-9]*$'),
               coalesce((with recursive chain (id, resumes, queued_at, depth) as (
                  select b.id, b.resumes, b.queued_at, 1 from public.runner_jobs b where b.id = q.resumes
                  union all
                  select b.id, b.resumes, b.queued_at, chain.depth + 1 from chain join public.runner_jobs b on b.id = chain.resumes
                   where chain.depth < 20)
                select min(chain.queued_at) from chain), q.queued_at),
               q.queued_at, q.id
      limit 1
      for update skip locked)
     and j.status = 'queued'
  returning j.*;
end;
$$;
revoke execute on function public.runner_claim(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.runner_claim(uuid, timestamptz) to service_role;
