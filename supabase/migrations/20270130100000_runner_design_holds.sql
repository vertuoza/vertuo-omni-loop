-- A runner's design holds (PRD omni-loop-38 s2, spec on the PRD's page, Solution 6 and 7): a runner whose design doctor is red
-- for a repository it holds keeps holding it, but reports a design hold on it in its health report, and takes none of its jobs.
-- The jobs stay queued, never failed, and another runner that is design-ready may take them. The hold lifts with the next
-- health report that leaves it out, and the queued jobs are taken without anyone acting.
-- It runs after 20270129240000_reviewer_merge_review.sql, and builds on 20261207100000_runners.sql (runners),
-- 20270105090000_runner_report_health.sql, which set runner_report_health(), and 20270129220000_runner_jobs_parent.sql, which
-- last set runner_claim().
--
-- It only adds: no column, row or table is dropped, and no row is rewritten.
--
-- - runners.design_holds: the repositories the runner holds back, each {repo, check, fix} as its last health report sent them
--   (`designHolds`, apps/galaxy/src/runners/runners.contract.ts: 50 at most, each text 160 characters at most, secrets masked by
--   the runner); '[]' for a runner that holds none back, an older runner's included. A member of the workspace reads it with the
--   rest of the runner, as they read its health (L-GDPR-1: only the workspace's members); only the service role writes it.
-- - runner_report_health(): stores the report's `designHolds` in runners.design_holds beside the last health, and a report
--   without it (an older kit, or a runner that holds nothing back) clears them. Nothing else it does changes.
-- - runner_claim(): a runner takes no job of a repository it holds back, nor waits a resume for a runner that holds its
--   repository back (that runner could not take it). Every other rule and the order of 20270129220000_runner_jobs_parent.sql
--   stay as they were. An empty list changes nothing, so it is safe before any runner sends one.
--
-- Laws kept: a runner still claims only its own workspace's jobs (BR-PRODUCT-63); no membership, ask session, AI key, agent link,
-- answer or ledger row is read or written (BR-PRODUCT-12, 28, 29, 39, 59, 64, N-PRODUCT-16).
--
-- Proven by supabase/checks/runners.sql (its design holds block).
-- Rollback: a follow-up migration restores runner_claim() of 20270129220000_runner_jobs_parent.sql and runner_report_health() of
-- 20270105090000_runner_report_health.sql, then drops runners.design_holds. Nothing else reads it.

-- ── The holds ────────────────────────────────────────────────────────────────────

alter table public.runners add column design_holds jsonb not null default '[]'::jsonb;

alter table public.runners add constraint runners_design_holds_shape
  check (case when jsonb_typeof(design_holds) = 'array' then jsonb_array_length(design_holds) <= 50 else false end);

comment on column public.runners.design_holds is
  'PRD omni-loop-38: the repositories the runner holds back because its design doctor is red there, each {repo, check, fix}, 50 at most, as its last health report sent them; runner_claim() hands it none of their jobs. Written by runner_report_health(), [] when the report has none.';

-- ── The report stores them ───────────────────────────────────────────────────────

-- runner_report_health() of 20270105090000_runner_report_health.sql, its update alone changed: it also writes design_holds.
create or replace function public.runner_report_health(
  p_runner uuid, p_owner uuid, p_at timestamptz, p_health jsonb, p_sample jsonb, p_lost_cutoff timestamptz, p_kept_since timestamptz
) returns text
language plpgsql
set search_path = ''
as $$
declare
  v_runner public.runners;
begin
  select * into v_runner from public.runners where id = p_runner;
  if v_runner.id is null then return 'missing'; end if;
  if v_runner.owner <> p_owner then return 'forbidden'; end if;
  perform public.runners_mark_lost(p_lost_cutoff);
  update public.runners
     set health = p_health, last_seen_at = p_at,
         design_holds = case when jsonb_typeof(p_health -> 'designHolds') = 'array' then p_health -> 'designHolds' else '[]'::jsonb end
   where id = p_runner;
  insert into public.runner_samples (runner_id, workspace_id, at, cpu, mem_used, mem_total, disk_free, tokens_5h)
  select p_runner, v_runner.workspace_id, p_at, s.cpu, s.mem_used, s.mem_total, s.disk_free, s.tokens_5h
    from jsonb_populate_record(null::public.runner_samples, p_sample) s
  on conflict (runner_id, at) do nothing;
  delete from public.runner_samples where runner_id = p_runner and at < p_kept_since;
  return 'ok';
end;
$$;

revoke execute on function public.runner_report_health(uuid, uuid, timestamptz, jsonb, jsonb, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.runner_report_health(uuid, uuid, timestamptz, jsonb, jsonb, timestamptz, timestamptz) to service_role;

-- ── The claim skips a held repository ────────────────────────────────────────────

-- runner_claim() of 20270129220000_runner_jobs_parent.sql, two tests added: the claiming runner holds no design hold on the job's
-- repository, and a resume waits only for a keeper that holds none on it either.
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
        -- A repository the runner holds back (PRD omni-loop-38): its design doctor is red there, so its jobs stay queued.
        and not exists (select 1 from jsonb_array_elements(r.design_holds) h where h ->> 'repo' = q.repo)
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
             -- A keeper that holds the repository back (PRD omni-loop-38) could not take the resume: it is not waited for.
             and not exists (select 1 from jsonb_array_elements(k.design_holds) h where h ->> 'repo' = q.repo)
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
