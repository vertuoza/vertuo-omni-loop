-- A runner's bug fix parks for CI (PRD 3480 s2, spec in .omni-loop/delivery/inbox/3480-bug-fix-parks-for-ci/spec.md, Solution 3
-- and 4, criterion AC-8). It runs after 20270129240000_reviewer_merge_review.sql, and builds on 20261207100000_runners.sql
-- (runner_jobs) and 20270129200000_runner_jobs_expire.sql, which last set runner_jobs_outcome_check.
--
-- It only adds: no column, row or table is dropped, and no row is rewritten.
--
-- - runner_jobs.outcome: also accepts `waiting-ci`, a bug fix that ended on a run CI had not finished, which Omni continues once
--   CI has run (s3). Its status stays `done` (a job's status only moves forward, DC-PRODUCT-5).
-- - runner_jobs.ci_wait: what a parked bug fix waits on, read by the runner from its `Waiting for CI:` line: `{ repo, pr, wait,
--   reproduction, fix, test, attempt }`, an object holding the seven, `wait` red or green. Null for every other job.
--   runner_jobs_ci_wait_only_parked holds it to the outcome both ways: set only with `waiting-ci`, and `waiting-ci` only with it,
--   so a park Omni cannot continue is never stored as one. runner_jobs_ci_wait_guard refuses any change once it is set (42501):
--   written with the job's end, never changed after. Nobody signed in writes runner_jobs (20261207100000_runners.sql), so only
--   the runner API, as the service role, sets it.
--
-- Laws kept: a park names a repository of the job's own workspace, read by members of that workspace alone, as every column of
-- the job (BR-PRODUCT-63, L-GDPR-1); no membership, ask session, AI key, agent link, answer or ledger row is read or written
-- (BR-PRODUCT-12, 28, 29, 39, 59, 64, N-PRODUCT-16). ci_wait holds a repository, a pull request, two commit shas and a test
-- name, never a token (L-GDPR-2); it lives on its job's row and goes with it (L-GDPR-4).
--
-- Every statement can run twice.
-- Proven by supabase/checks/runner_jobs_ci_wait.sql.
-- Rollback: a follow-up migration drops runner_jobs_ci_wait_guard and its function, runner_jobs_ci_wait_only_parked and
-- runner_jobs.ci_wait, then, once no row holds `waiting-ci` as an outcome, restores runner_jobs_outcome_check of
-- 20270129200000_runner_jobs_expire.sql. A job parked when it lands is never continued: it reads Done.

-- ── A job's end: waiting-ci ─────────────────────────────────────────────────────

alter table public.runner_jobs drop constraint if exists runner_jobs_outcome_check;
alter table public.runner_jobs add constraint runner_jobs_outcome_check check (outcome in (
  'answers', 'held', 'ready', 'human', 'stopped',
  'pr-opened', 'already-fixed', 'needs-brainstorm', 'not-a-bug', 'stuck', 'blocked',
  'review', 'changes', 'expired', 'waiting-ci'));

comment on column public.runner_jobs.outcome is
  'What a done job ended on: answers, held, ready or stopped (a yolo hand-off, PRDs 2223 and 2375), human (PRD 2255: it ended with its questions open), pr-opened, already-fixed, needs-brainstorm, not-a-bug, stuck or blocked (PRD 2425: a bug fix''s ending), review or changes (PRD 2871: the PR waits for the Reviewer, or the Reviewer asked for changes), expired (PRD omni-loop-35: it ended answers, held or human and nobody continued it in 48 h), or waiting-ci (PRD 3480: a bug fix parked for CI, what it waits on in ci_wait). Null for any other job.';

-- ── What a parked job waits on ──────────────────────────────────────────────────

alter table public.runner_jobs add column if not exists ci_wait jsonb;

alter table public.runner_jobs drop constraint if exists runner_jobs_ci_wait_only_parked;
alter table public.runner_jobs add constraint runner_jobs_ci_wait_only_parked check (
  case
    when ci_wait is null then outcome is distinct from 'waiting-ci'
    else outcome is not distinct from 'waiting-ci'
         and jsonb_typeof(ci_wait) = 'object'
         and ci_wait ?& array['repo', 'pr', 'wait', 'reproduction', 'fix', 'test', 'attempt']
         and ci_wait ->> 'wait' in ('red', 'green')
  end);

comment on column public.runner_jobs.ci_wait is
  'PRD 3480: what a bug fix parked for CI waits on, from its Waiting for CI: line: {repo, pr, wait (red|green), reproduction, fix (a sha or null), test, attempt}. Set only with the outcome waiting-ci, and always with it; written by the runner API with the job''s end, never changed after. Null for every other job.';

-- A park is written once, with the job's end: 42501 for any change of a ci_wait already set.
create or replace function public.runner_jobs_ci_wait_guard() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.ci_wait is not null and new.ci_wait is distinct from old.ci_wait then
    raise exception 'A job''s park is written with its end, never changed after.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists runner_jobs_ci_wait_guard on public.runner_jobs;
create trigger runner_jobs_ci_wait_guard
  before update of ci_wait on public.runner_jobs
  for each row execute function public.runner_jobs_ci_wait_guard();

revoke execute on function public.runner_jobs_ci_wait_guard() from public, anon, authenticated;
