-- A bug fix parked on an outage (#3641). A job whose call to the Omni app or to GitHub still fails on an outage after
-- `omni outage guard`'s minutes parks, as on CI, with the outcome waiting-ci, and Omni continues it once its pause has
-- passed (15 minutes, 30, then every hour; apps/galaxy/src/runners/continue-ci.ts). Its park, read by the runner from its
-- `Waiting for outage:` line, is a third kind of ci_wait: {repo, pr (null before one was opened), wait: outage, service
-- (omni|github), step, since, attempt}. Only the check on ci_wait's shape changes; the outcome, the column, its guard and
-- its policies are 20270130090000_runner_jobs_ci_wait.sql's.
--
-- Proven by supabase/checks/runner_jobs_outage_wait.sql.
-- Rollback: once no row holds an outage park, a follow-up migration restores the check of 20270130090000.

alter table public.runner_jobs drop constraint if exists runner_jobs_ci_wait_only_parked;
alter table public.runner_jobs add constraint runner_jobs_ci_wait_only_parked check (
  case
    when ci_wait is null then outcome is distinct from 'waiting-ci'
    else outcome is not distinct from 'waiting-ci'
         and jsonb_typeof(ci_wait) = 'object'
         and (
           (ci_wait ?& array['repo', 'pr', 'wait', 'reproduction', 'fix', 'test', 'attempt']
            and ci_wait ->> 'wait' in ('red', 'green'))
           or
           (ci_wait ?& array['repo', 'pr', 'wait', 'service', 'step', 'since', 'attempt']
            and ci_wait ->> 'wait' = 'outage'
            and ci_wait ->> 'service' in ('omni', 'github'))
         )
  end);

comment on column public.runner_jobs.ci_wait is
  'What a parked bug fix waits on: on CI (PRD 3480), from its Waiting for CI: line, {repo, pr, wait (red|green), reproduction, fix (a sha or null), test, attempt}; on an outage (#3641), from its Waiting for outage: line, {repo, pr (or null), wait (outage), service (omni|github), step, since, attempt}. Set only with the outcome waiting-ci, and always with it; written by the runner API with the job''s end, never changed after. Null for every other job.';
