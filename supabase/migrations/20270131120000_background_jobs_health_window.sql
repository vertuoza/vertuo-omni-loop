-- A failed job turns /api/health `late` for 24 hours, no longer until its ledger row is forgotten. A failure with no
-- later done job of the same kind and repository counted for 90 days, so one-off failures kept the health red long
-- after anyone could act on them: on 2026-12-28 it still counted pull request checks failed in November. The health
-- says what is broken now; the failed jobs stay in the ledger, to read and replay.
--
-- A schedule that stops finishing is still `late` whatever the age of its failures: `scheduled` counts it after three
-- periods with no done job. A job due for over an hour counts as before.
--
-- background_jobs_health() is the function of 20270116090000_background_job_later.sql with that one condition added;
-- replaced in place, it keeps its grants (the service role alone).
--
-- Proven by supabase/checks/background_jobs.sql.
-- Rollback: a follow-up migration replaces the function without the condition.

-- {state: ok | late, late: <jobs due for over an hour>, failed: <jobs failed in the last 24 hours with no later done
-- job of the same kind and subject>, scheduled: <schedules whose kind has had no done job for three periods>}; late
-- when any count is above zero. p_kinds and p_periods are the App's schedules, a kind and its period in seconds at the
-- same place; a kind with no period, or a period not above zero, is not counted. Counts only: no repository, no
-- error. A claim that ran out over an hour ago counts as due.
create or replace function public.background_jobs_health(p_kinds text[] default '{}', p_periods integer[] default '{}') returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with schedules as (
    select s.kind, s.period
      from unnest(coalesce(p_kinds, '{}'::text[]), coalesce(p_periods, '{}'::integer[])) as s (kind, period)
     where s.kind is not null and s.period > 0
  ),
  counts as (
    select
      (select count(*) from public.background_jobs j
        where (j.state = 'queued' and j.run_after < now() - interval '1 hour')
           or (j.state = 'running' and j.claimed_until < now() - interval '1 hour'))::integer as late,
      (select count(*) from public.background_jobs f
        where f.state = 'failed'
          and f.finished_at > now() - interval '24 hours'
          and not exists (select 1 from public.background_jobs d
                           where d.state = 'done' and d.kind = f.kind and d.subject = f.subject
                             and d.finished_at > f.finished_at))::integer as failed,
      (select count(*) from schedules s
        where not exists (select 1 from public.background_jobs d
                           where d.state = 'done' and d.kind = s.kind
                             and d.finished_at > now() - make_interval(secs => 3 * s.period)))::integer as scheduled
  )
  select jsonb_build_object('state', case when c.late > 0 or c.failed > 0 or c.scheduled > 0 then 'late' else 'ok' end,
                            'late', c.late, 'failed', c.failed, 'scheduled', c.scheduled)
    from counts c;
$$;
