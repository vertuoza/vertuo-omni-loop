-- A runner's bug fix parked on an outage (#3641), run after `supabase db start` has applied the migrations:
--   psql <db> -v ON_ERROR_STOP=1 -f supabase/checks/runner_jobs_outage_wait.sql
-- The runner API (the service role) stores a done job with the outcome waiting-ci and an outage park, with or without its pull
-- request; an outage park naming another service, or missing its step, is refused; a CI park still reads. Any `FAIL:` stops the run.

begin;

insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000036410a1', 'olga@outages.test');
insert into public.workspaces (id, slug, name, github_org) values
  ('00000000-0000-4000-8000-000003641001', 'outages-check', 'Outages', 'outages-check');
insert into public.workspace_members (workspace_id, user_id, role) values ('00000000-0000-4000-8000-000003641001', '00000000-0000-4000-8000-0000036410a1', 'owner');
insert into public.runners (id, workspace_id, owner, name, slots, repos, github_app) values
  ('00000000-0000-4000-8000-0000036410c1', '00000000-0000-4000-8000-000003641001', '00000000-0000-4000-8000-0000036410a1', 'box-1', 3, '{outages-check/widgets}', true);
insert into public.runner_jobs (id, workspace_id, line, repo, sent_by, status, runner_id, claimed_at, running_at, queued_at) values
  ('00000000-0000-4000-8000-0000036410d1', '00000000-0000-4000-8000-000003641001', '/omni:bug-fix #42', 'outages-check/widgets',
   '00000000-0000-4000-8000-0000036410a1', 'running', '00000000-0000-4000-8000-0000036410c1', now() - interval '20 minutes', now() - interval '20 minutes', now() - interval '21 minutes'),
  ('00000000-0000-4000-8000-0000036410d2', '00000000-0000-4000-8000-000003641001', '/omni:bug-fix #43', 'outages-check/widgets',
   '00000000-0000-4000-8000-0000036410a1', 'running', '00000000-0000-4000-8000-0000036410c1', now() - interval '20 minutes', now() - interval '20 minutes', now() - interval '21 minutes'),
  ('00000000-0000-4000-8000-0000036410d3', '00000000-0000-4000-8000-000003641001', '/omni:bug-fix #44', 'outages-check/widgets',
   '00000000-0000-4000-8000-0000036410a1', 'running', '00000000-0000-4000-8000-0000036410c1', now() - interval '20 minutes', now() - interval '20 minutes', now() - interval '21 minutes');

do $$
declare
  before_pr constant jsonb := '{"repo": "outages-check/widgets", "pr": null, "wait": "outage", "service": "github", "step": "open the draft", "since": "2026-12-10T17:12:06Z", "attempt": 1}';
  with_pr   constant jsonb := '{"repo": "outages-check/widgets", "pr": 42, "wait": "outage", "service": "omni", "step": "push the proof", "since": "2026-12-10T13:17:36Z", "attempt": 2}';
begin
  update public.runner_jobs set status = 'done', ended_at = now(), exit_code = 0, outcome = 'waiting-ci', ci_wait = before_pr
   where id = '00000000-0000-4000-8000-0000036410d1';
  update public.runner_jobs set status = 'done', ended_at = now(), exit_code = 0, outcome = 'waiting-ci', ci_wait = with_pr
   where id = '00000000-0000-4000-8000-0000036410d2';
  if (select count(*) from public.runner_jobs where ci_wait ->> 'wait' = 'outage') <> 2 then
    raise exception 'FAIL: the two outage parks were not stored';
  end if;

  begin
    update public.runner_jobs set status = 'done', ended_at = now(), exit_code = 0, outcome = 'waiting-ci',
           ci_wait = jsonb_set(before_pr, '{service}', '"jira"') where id = '00000000-0000-4000-8000-0000036410d3';
    raise exception 'FAIL: an outage park naming another service was stored';
  exception when check_violation then null;
  end;

  begin
    update public.runner_jobs set status = 'done', ended_at = now(), exit_code = 0, outcome = 'waiting-ci',
           ci_wait = before_pr - 'step' where id = '00000000-0000-4000-8000-0000036410d3';
    raise exception 'FAIL: an outage park with no step was stored';
  exception when check_violation then null;
  end;

  update public.runner_jobs set status = 'done', ended_at = now(), exit_code = 0, outcome = 'waiting-ci',
         ci_wait = '{"repo": "outages-check/widgets", "pr": 44, "wait": "red", "reproduction": "1a2b3c4", "fix": null, "test": "t", "attempt": 0}'
   where id = '00000000-0000-4000-8000-0000036410d3';
end;
$$;

rollback;
