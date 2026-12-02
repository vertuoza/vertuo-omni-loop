-- A runner's bug fix parked for CI (PRD 3480 s2, AC-8), run after `supabase db start` has applied the migrations:
--   psql <db> -v ON_ERROR_STOP=1 -f supabase/checks/runner_jobs_ci_wait.sql
-- runner_jobs.ci_wait is there; the runner API (the service role) stores a done job with the outcome waiting-ci and its ci_wait;
-- a ci_wait with another outcome, or none, is refused, and so is waiting-ci without a ci_wait or with one that does not hold the
-- seven fields; a park once written is never changed; a member signed in reads the park and writes neither the outcome nor the
-- park. Any `FAIL:` stops the run.

begin;

-- ── The cast ──
-- Pia owns the workspace Parks, with one runner and one running bug fix, and another running one to refuse things on.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000034800a1', 'pia@parks.test');
insert into public.workspaces (id, slug, name, github_org) values
  ('00000000-0000-4000-8000-000003480001', 'parks-check', 'Parks', 'parks-check');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-4000-8000-000003480001', '00000000-0000-4000-8000-0000034800a1', 'owner');
insert into public.runners (id, workspace_id, owner, name, slots, repos, github_app) values
  ('00000000-0000-4000-8000-0000034800c1', '00000000-0000-4000-8000-000003480001', '00000000-0000-4000-8000-0000034800a1', 'box-1', 2,
   '{parks-check/widgets}', true);
insert into public.runner_jobs (id, workspace_id, line, repo, sent_by, status, runner_id, claimed_at, running_at, queued_at) values
  ('00000000-0000-4000-8000-0000034800d1', '00000000-0000-4000-8000-000003480001', '/omni:bug-fix #42', 'parks-check/widgets',
   '00000000-0000-4000-8000-0000034800a1', 'running', '00000000-0000-4000-8000-0000034800c1', now() - interval '20 minutes', now() - interval '20 minutes', now() - interval '21 minutes'),
  ('00000000-0000-4000-8000-0000034800d2', '00000000-0000-4000-8000-000003480001', '/omni:bug-fix #43', 'parks-check/widgets',
   '00000000-0000-4000-8000-0000034800a1', 'running', '00000000-0000-4000-8000-0000034800c1', now() - interval '10 minutes', now() - interval '10 minutes', now() - interval '11 minutes');

create function pg_temp.sign_in(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- ── The column and the word ──
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'runner_jobs' and column_name = 'ci_wait' and data_type = 'jsonb') then
    raise exception 'FAIL: runner_jobs.ci_wait is not a jsonb column';
  end if;
  if (select count(*) from public.runner_jobs where ci_wait is not null) <> 0 then
    raise exception 'FAIL: a job other than a park holds a ci_wait';
  end if;
end $$;

-- ── As the runner API: a park is stored, and only a park ──
set local role service_role;
do $$
declare
  parked constant uuid := '00000000-0000-4000-8000-0000034800d1';
  other  constant uuid := '00000000-0000-4000-8000-0000034800d2';
  park   constant jsonb := '{"repo": "parks-check/widgets", "pr": 42, "wait": "red", "reproduction": "1a2b3c4", "fix": null, "test": "parses an empty basket", "attempt": 0}';
  row_   public.runner_jobs%rowtype;
begin
  update public.runner_jobs set status = 'done', ended_at = now(), exit_code = 0, outcome = 'waiting-ci', ci_wait = park where id = parked;
  select * into row_ from public.runner_jobs where id = parked;
  if row_.status <> 'done' or row_.outcome <> 'waiting-ci' or row_.ci_wait <> park then
    raise exception 'FAIL: the done job did not hold waiting-ci and its ci_wait: % %', row_.outcome, row_.ci_wait;
  end if;

  -- A ci_wait with another outcome, or with none.
  begin
    update public.runner_jobs set status = 'done', ended_at = now(), outcome = 'blocked', ci_wait = park where id = other;
    raise exception 'FAIL: a ci_wait was stored with the outcome blocked';
  exception when check_violation then null; end;
  begin
    update public.runner_jobs set ci_wait = park where id = other;
    raise exception 'FAIL: a ci_wait was stored on a job with no outcome';
  exception when check_violation then null; end;

  -- waiting-ci without a ci_wait, or with one that does not hold the seven fields.
  begin
    update public.runner_jobs set status = 'done', ended_at = now(), outcome = 'waiting-ci' where id = other;
    raise exception 'FAIL: waiting-ci was stored without a ci_wait';
  exception when check_violation then null; end;
  begin
    update public.runner_jobs set status = 'done', ended_at = now(), outcome = 'waiting-ci', ci_wait = park - 'test' where id = other;
    raise exception 'FAIL: a ci_wait missing its test was stored';
  exception when check_violation then null; end;
  begin
    update public.runner_jobs set status = 'done', ended_at = now(), outcome = 'waiting-ci', ci_wait = jsonb_set(park, '{wait}', '"amber"') where id = other;
    raise exception 'FAIL: a ci_wait waiting on neither red nor green was stored';
  exception when check_violation then null; end;
  begin
    update public.runner_jobs set status = 'done', ended_at = now(), outcome = 'waiting-ci', ci_wait = '["parks-check/widgets", 42]' where id = other;
    raise exception 'FAIL: a ci_wait that is no object was stored';
  exception when check_violation then null; end;

  -- A park once written is never changed, nor taken off, nor its outcome changed under it.
  begin
    update public.runner_jobs set ci_wait = jsonb_set(park, '{attempt}', '1') where id = parked;
    raise exception 'FAIL: a park was changed after it was written';
  exception when insufficient_privilege then null; end;
  begin
    update public.runner_jobs set ci_wait = null, outcome = 'blocked' where id = parked;
    raise exception 'FAIL: a park was taken off after it was written';
  exception when insufficient_privilege then null; end;
  begin
    update public.runner_jobs set outcome = 'expired' where id = parked;
    raise exception 'FAIL: a park''s outcome was changed under it';
  exception when check_violation then null; end;

  if (select ci_wait from public.runner_jobs where id = parked) <> park then
    raise exception 'FAIL: the park did not stay as written';
  end if;
  if (select outcome from public.runner_jobs where id = other) is not null then
    raise exception 'FAIL: a refused write left an outcome on the other job';
  end if;
end $$;
reset role;

-- ── A member signed in reads the park, and writes neither ──
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000034800a1');
do $$
begin
  if (select ci_wait ->> 'test' from public.runner_jobs where id = '00000000-0000-4000-8000-0000034800d1') is distinct from 'parses an empty basket' then
    raise exception 'FAIL: the owner did not read the park';
  end if;
  begin
    update public.runner_jobs set ci_wait = '{"repo": "parks-check/widgets", "pr": 43, "wait": "green", "reproduction": "1a2b3c4", "fix": "9f8e7d6", "test": "t", "attempt": 1}', outcome = 'waiting-ci'
     where id = '00000000-0000-4000-8000-0000034800d2';
    raise exception 'FAIL: a member wrote a park';
  exception when insufficient_privilege then null; end;
  begin
    update public.runner_jobs set outcome = 'waiting-ci' where id = '00000000-0000-4000-8000-0000034800d1';
    raise exception 'FAIL: a member wrote an outcome';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

rollback;

select 'runner_jobs_ci_wait: every check passed' as result;
