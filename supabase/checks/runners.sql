-- Who may read and write the runners, and how a runner claims a job (PRD 1830). The supabase workflow
-- runs it on every pull request, after `supabase db start` has applied the migrations:
--   psql <db> -v ON_ERROR_STOP=1 -f supabase/checks/runners.sql
-- A member of the workspace reads its runners and jobs; an account of another workspace, or signed
-- out, nothing; nobody signed in writes either table or calls runner_claim() or runners_mark_lost().
-- As the service role: a runner claims the oldest queued job it may run, addressed to it, to its
-- fleet, or, for a runner with no fleet only, to any runner, for a repository it holds, while it has a
-- free slot; a runner silent for over the cutoff leaves its claimed and running jobs failed, reason
-- `runner lost`, and a runner still in time keeps its own. Then two runners claim one job at once, in
-- two sessions through dblink: exactly one takes it. Any `FAIL:` stops the run.

begin;

-- ── The cast ──
-- Olga owns the workspace Runners, Mo is a member of it; Eve belongs to another workspace.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000018300a1', 'olga@runners.test'),
  ('00000000-0000-4000-8000-0000018300b1', 'mo@runners.test'),
  ('00000000-0000-4000-8000-0000018300e1', 'eve@elsewhere.test');
insert into public.workspaces (id, slug, name, github_org) values
  ('00000000-0000-4000-8000-000001830001', 'runners-check', 'Runners', 'runners-check'),
  ('00000000-0000-4000-8000-000001830002', 'runners-elsewhere', 'Elsewhere', 'runners-elsewhere');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-4000-8000-000001830001', '00000000-0000-4000-8000-0000018300a1', 'owner'),
  ('00000000-0000-4000-8000-000001830001', '00000000-0000-4000-8000-0000018300b1', 'member'),
  ('00000000-0000-4000-8000-000001830002', '00000000-0000-4000-8000-0000018300e1', 'owner');
insert into public.teams (workspace_id, name, label, color) values
  ('00000000-0000-4000-8000-000001830001', 'cia', 'CIA', '#123456'),
  ('00000000-0000-4000-8000-000001830001', 'pirates', 'PIRATES', '#654321');

-- Three runners of Olga's: a shared one with one slot, one of the fleet cia, and one that holds
-- another repository only.
insert into public.runners (id, workspace_id, owner, name, fleet, slots, repos, github_app) values
  ('00000000-0000-4000-8000-0000018301a1', '00000000-0000-4000-8000-000001830001', '00000000-0000-4000-8000-0000018300a1', 'shared', null, 1, '{runners-check/app}', true),
  ('00000000-0000-4000-8000-0000018301b1', '00000000-0000-4000-8000-000001830001', '00000000-0000-4000-8000-0000018300a1', 'cia-box', 'cia', 4, '{runners-check/app}', true),
  ('00000000-0000-4000-8000-0000018301c1', '00000000-0000-4000-8000-000001830001', '00000000-0000-4000-8000-0000018300a1', 'other', null, 4, '{runners-check/other}', true),
  -- An old kit: registered without github_app, so it claims nothing, whatever it holds.
  ('00000000-0000-4000-8000-0000018301d1', '00000000-0000-4000-8000-000001830001', '00000000-0000-4000-8000-0000018300a1', 'old-kit', null, 4, '{runners-check/app}', false);

-- Queued in this order: to any runner, to the fleet cia, to the runner `other` on a repository it
-- does not hold, to the fleet pirates, and a second one to any runner.
insert into public.runner_jobs (id, workspace_id, line, repo, to_runner, to_fleet, sent_by, queued_at) values
  ('00000000-0000-4000-8000-0000018302a1', '00000000-0000-4000-8000-000001830001', '/omni:yolo 1', 'runners-check/app', null, null, '00000000-0000-4000-8000-0000018300b1', now() - interval '5 minutes'),
  ('00000000-0000-4000-8000-0000018302b1', '00000000-0000-4000-8000-000001830001', '/omni:yolo 2', 'runners-check/app', null, 'cia', '00000000-0000-4000-8000-0000018300b1', now() - interval '4 minutes'),
  ('00000000-0000-4000-8000-0000018302c1', '00000000-0000-4000-8000-000001830001', '/omni:yolo 3', 'runners-check/app', '00000000-0000-4000-8000-0000018301c1', null, '00000000-0000-4000-8000-0000018300b1', now() - interval '3 minutes'),
  ('00000000-0000-4000-8000-0000018302d1', '00000000-0000-4000-8000-000001830001', '/omni:yolo 4', 'runners-check/app', null, 'pirates', '00000000-0000-4000-8000-0000018300b1', now() - interval '2 minutes'),
  ('00000000-0000-4000-8000-0000018302e1', '00000000-0000-4000-8000-000001830001', '/omni:yolo 5', 'runners-check/app', null, null, '00000000-0000-4000-8000-0000018300b1', now() - interval '1 minute');

create function pg_temp.sign_in(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- ── Signed out: nothing ──
set local role anon;
do $$
begin
  begin perform 1 from public.runners limit 1; raise exception 'FAIL: anon read the runners';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.runner_jobs limit 1; raise exception 'FAIL: anon read the runner jobs';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ── A member reads; nobody signed in writes ──
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000018300b1');
do $$
begin
  if (select count(*) from public.runners where workspace_id = '00000000-0000-4000-8000-000001830001') <> 4 then
    raise exception 'FAIL: a member did not read the workspace''s four runners';
  end if;
  if (select count(*) from public.runner_jobs where workspace_id = '00000000-0000-4000-8000-000001830001') <> 5 then
    raise exception 'FAIL: a member did not read the workspace''s five jobs';
  end if;
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by)
    values ('00000000-0000-4000-8000-000001830001', '/omni:yolo 9', 'runners-check/app', '00000000-0000-4000-8000-0000018300b1');
    raise exception 'FAIL: a member queued a job directly';
  exception when insufficient_privilege then null; end;
  begin
    update public.runners set fleet = null where workspace_id = '00000000-0000-4000-8000-000001830001';
    raise exception 'FAIL: a member changed a runner directly';
  exception when insufficient_privilege then null; end;
  begin
    perform public.runner_claim('00000000-0000-4000-8000-0000018301a1');
    raise exception 'FAIL: a member claimed a job';
  exception when insufficient_privilege then null; end;
  begin
    perform public.runners_mark_lost(now());
    raise exception 'FAIL: a member marked jobs lost';
  exception when insufficient_privilege then null; end;
end $$;

-- An account of another workspace reads nothing.
select pg_temp.sign_in('00000000-0000-4000-8000-0000018300e1');
do $$
begin
  if exists (select 1 from public.runners where workspace_id = '00000000-0000-4000-8000-000001830001')
     or exists (select 1 from public.runner_jobs where workspace_id = '00000000-0000-4000-8000-000001830001') then
    raise exception 'FAIL: another workspace read the runners or their jobs';
  end if;
end $$;
reset role;

-- ── The claim, as the service role ──
set local role service_role;
do $$
declare
  shared constant uuid := '00000000-0000-4000-8000-0000018301a1';
  cia    constant uuid := '00000000-0000-4000-8000-0000018301b1';
  other  constant uuid := '00000000-0000-4000-8000-0000018301c1';
  got    public.runner_jobs;
begin
  -- The fleet's runner skips the jobs sent to any runner, and takes the one sent to its fleet.
  select * into got from public.runner_claim(cia);
  if got.id is distinct from '00000000-0000-4000-8000-0000018302b1' or got.status <> 'claimed' or got.runner_id <> cia or got.claimed_at is null then
    raise exception 'FAIL: the fleet''s runner claimed %, not the job sent to its fleet', got.id;
  end if;
  -- It takes nothing else: the rest go to any runner, to another fleet, or to another runner.
  if exists (select 1 from public.runner_claim(cia)) then
    raise exception 'FAIL: the fleet''s runner claimed a job sent to any runner, to another fleet or to another runner';
  end if;
  -- A runner never takes a job for a repository it does not hold, even one sent to it.
  if exists (select 1 from public.runner_claim(other)) then
    raise exception 'FAIL: a runner claimed a job for a repository it does not hold';
  end if;
  -- A check-in begun under an earlier registration of the runner claims nothing (bug #2593)…
  if exists (select 1 from public.runner_claim(shared, '2000-01-01 00:00:00+00')) then
    raise exception 'FAIL: a check-in of an earlier registration claimed a job';
  end if;
  -- …while one begun under its registration claims as before.
  -- The shared runner takes the oldest job sent to any runner, then, its one slot full, nothing.
  select * into got from public.runner_claim(shared, (select registered_at from public.runners where id = shared));
  if got.id is distinct from '00000000-0000-4000-8000-0000018302a1' then
    raise exception 'FAIL: the shared runner claimed %, not the oldest job sent to any runner', got.id;
  end if;
  if exists (select 1 from public.runner_claim(shared)) then
    raise exception 'FAIL: a runner with no free slot claimed a job';
  end if;
  -- A runner registered without github_app (an old kit) claims nothing, though it is free and holds the repository
  -- and a job sits in the queue for it (PRD 2573); once it registers github_app it claims as any runner.
  if exists (select 1 from public.runner_claim('00000000-0000-4000-8000-0000018301d1')) then
    raise exception 'FAIL: a runner without github_app claimed a job';
  end if;
  update public.runners set github_app = true where id = '00000000-0000-4000-8000-0000018301d1';
  select * into got from public.runner_claim('00000000-0000-4000-8000-0000018301d1');
  if got.id is distinct from '00000000-0000-4000-8000-0000018302e1' then
    raise exception 'FAIL: the runner with github_app claimed %, not the queued job', got.id;
  end if;
  update public.runner_jobs set status = 'queued', runner_id = null, claimed_at = null where id = got.id;
  update public.runners set github_app = false where id = '00000000-0000-4000-8000-0000018301d1';
  -- An unknown runner claims nothing.
  if exists (select 1 from public.runner_claim('00000000-0000-4000-8000-000001830fff')) then
    raise exception 'FAIL: an unknown runner claimed a job';
  end if;

  -- A lost runner: the fleet's, silent 91 seconds, loses its job; the shared one, 89, keeps its own.
  update public.runners set last_seen_at = now() - interval '91 seconds' where id = cia;
  update public.runners set last_seen_at = now() - interval '89 seconds' where id = shared;
  update public.runner_jobs set status = 'running', running_at = now() where id = '00000000-0000-4000-8000-0000018302a1';
  if public.runners_mark_lost(now() - interval '90 seconds') <> 1 then
    raise exception 'FAIL: marking the lost runners did not end exactly one job';
  end if;
  select * into got from public.runner_jobs where id = '00000000-0000-4000-8000-0000018302b1';
  if got.status <> 'failed' or got.reason <> 'runner lost' or got.ended_at is null then
    raise exception 'FAIL: the silent runner''s job is %/%, not failed with runner lost', got.status, got.reason;
  end if;
  if (select status from public.runner_jobs where id = '00000000-0000-4000-8000-0000018302a1') <> 'running' then
    raise exception 'FAIL: a runner still in time lost its job';
  end if;
  -- A failed job is never claimed again.
  update public.runners set last_seen_at = now() where id = cia;
  if exists (select 1 from public.runner_claim(cia) where id = '00000000-0000-4000-8000-0000018302b1') then
    raise exception 'FAIL: a lost job was claimed again';
  end if;
end $$;
reset role;

rollback;

-- ── Two runners, one job, at once ──
-- Two sessions through dblink each take a runner of the same workspace and claim. The first holds its
-- claim uncommitted; the second runs while it does, and skips the locked job: exactly one runner takes
-- it. The setup is committed through a third session, for the other two to see, and deleted at the end.
begin;
create extension if not exists dblink schema extensions;
do $$
declare
  link     constant text := 'host=db port=5432 dbname=postgres user=postgres password=postgres';
  setup    constant text := $s$
    delete from public.workspaces where id = '00000000-0000-4000-8000-000001830003';
    delete from auth.users where id = '00000000-0000-4000-8000-0000018303a1';
    insert into auth.users (id, email) values ('00000000-0000-4000-8000-0000018303a1', 'race@runners.test');
    insert into public.workspaces (id, slug, name, github_org) values ('00000000-0000-4000-8000-000001830003', 'runners-race', 'Race', 'runners-race');
    insert into public.workspace_members (workspace_id, user_id, role) values ('00000000-0000-4000-8000-000001830003', '00000000-0000-4000-8000-0000018303a1', 'owner');
    insert into public.runners (id, workspace_id, owner, name, repos, github_app) values
      ('00000000-0000-4000-8000-0000018303b1', '00000000-0000-4000-8000-000001830003', '00000000-0000-4000-8000-0000018303a1', 'one', '{runners-race/app}', true),
      ('00000000-0000-4000-8000-0000018303b2', '00000000-0000-4000-8000-000001830003', '00000000-0000-4000-8000-0000018303a1', 'two', '{runners-race/app}', true);
    insert into public.runner_jobs (id, workspace_id, line, repo, sent_by) values
      ('00000000-0000-4000-8000-0000018303c1', '00000000-0000-4000-8000-000001830003', '/omni:yolo 1', 'runners-race/app', '00000000-0000-4000-8000-0000018303a1');
  $s$;
  teardown constant text := $s$
    delete from public.workspaces where id = '00000000-0000-4000-8000-000001830003';
    delete from auth.users where id = '00000000-0000-4000-8000-0000018303a1';
  $s$;
  claim_one constant text := $s$select coalesce((select id::text from public.runner_claim('00000000-0000-4000-8000-0000018303b1')), 'none')$s$;
  claim_two constant text := $s$select coalesce((select id::text from public.runner_claim('00000000-0000-4000-8000-0000018303b2')), 'none')$s$;
  first    text;
  second   text;
  claimed  integer;
begin
  perform extensions.dblink_connect('rn_setup', link);
  perform extensions.dblink_exec('rn_setup', setup);
  perform extensions.dblink_connect('rn_one', link);
  perform extensions.dblink_connect('rn_two', link);
  begin
    perform extensions.dblink_exec('rn_one', 'begin; set local role service_role');
    perform extensions.dblink_exec('rn_two', 'begin; set local role service_role');
    select r into first from extensions.dblink('rn_one', claim_one) as t (r text);
    select r into second from extensions.dblink('rn_two', claim_two) as t (r text);
    perform extensions.dblink_exec('rn_one', 'commit');
    perform extensions.dblink_exec('rn_two', 'commit');
    if first <> '00000000-0000-4000-8000-0000018303c1' or second <> 'none' then
      raise exception 'FAIL: two runners at once claimed % and %, not the job and nothing', first, second;
    end if;
    select n into claimed from extensions.dblink('rn_setup',
      $s$select count(*)::integer from public.runner_jobs where id = '00000000-0000-4000-8000-0000018303c1' and status = 'claimed' and runner_id = '00000000-0000-4000-8000-0000018303b1'$s$) as t (n integer);
    if claimed <> 1 then
      raise exception 'FAIL: the job is not claimed by the first runner alone';
    end if;
  exception when others then
    perform extensions.dblink_disconnect('rn_one');
    perform extensions.dblink_disconnect('rn_two');
    perform extensions.dblink_exec('rn_setup', teardown);
    perform extensions.dblink_disconnect('rn_setup');
    raise;
  end;
  perform extensions.dblink_disconnect('rn_one');
  perform extensions.dblink_disconnect('rn_two');
  perform extensions.dblink_exec('rn_setup', teardown);
  perform extensions.dblink_disconnect('rn_setup');
end $$;
rollback;

-- ── A runner's design holds (PRD omni-loop-38 s2) ──
-- A runner whose design doctor is red for a repository it holds reports a design hold on it with its health; runner_report_health()
-- stores it in runners.design_holds, and a report without it clears it. runner_claim() hands the held runner none of that
-- repository's jobs, though it is the oldest: they stay queued, and another runner without the hold claims them; the held runner
-- still takes its other repositories' jobs. Once a report lifts the hold, the held runner claims the repository's queued job. A
-- resume does not wait for a keeper of its local save that holds its repository back. design_holds is a list of 50 at most, and
-- a member of the workspace reads it with the runner.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000038000a1', 'olga@holds.test'),
  ('00000000-0000-4000-8000-0000038000b1', 'mo@holds.test');
insert into public.workspaces (id, slug, name, github_org) values
  ('00000000-0000-4000-8000-000003800001', 'holds-check', 'Holds', 'holds-check');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-4000-8000-000003800001', '00000000-0000-4000-8000-0000038000a1', 'owner'),
  ('00000000-0000-4000-8000-000003800001', '00000000-0000-4000-8000-0000038000b1', 'member');

-- atlas-01 and atlas-02 hold holds-check/web and holds-check/api, four slots each, any runner's jobs.
insert into public.runners (id, workspace_id, owner, name, fleet, slots, repos, github_app) values
  ('00000000-0000-4000-8000-0000038001a1', '00000000-0000-4000-8000-000003800001', '00000000-0000-4000-8000-0000038000a1', 'atlas-01', null, 4,
   '{holds-check/web,holds-check/api}', true),
  ('00000000-0000-4000-8000-0000038001a2', '00000000-0000-4000-8000-000003800001', '00000000-0000-4000-8000-0000038000a1', 'atlas-02', null, 4,
   '{holds-check/web,holds-check/api}', true);

-- W1, a job of web queued 2 h ago (the oldest); A1, a job of api queued 1 h ago; W2, a job of web queued 1 minute ago.
insert into public.runner_jobs (id, workspace_id, line, repo, sent_by, queued_at) values
  ('00000000-0000-4000-8000-0000038002a1', '00000000-0000-4000-8000-000003800001', '/omni:yolo 3801', 'holds-check/web', '00000000-0000-4000-8000-0000038000a1', now() - interval '2 hours'),
  ('00000000-0000-4000-8000-0000038002a2', '00000000-0000-4000-8000-000003800001', '/omni:yolo 3802', 'holds-check/api', '00000000-0000-4000-8000-0000038000a1', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-0000038002a3', '00000000-0000-4000-8000-000003800001', '/omni:yolo 3803', 'holds-check/web', '00000000-0000-4000-8000-0000038000a1', now() - interval '1 minute');

set local role service_role;
do $$
declare
  atlas1 constant uuid := '00000000-0000-4000-8000-0000038001a1';
  atlas2 constant uuid := '00000000-0000-4000-8000-0000038001a2';
  olga   constant uuid := '00000000-0000-4000-8000-0000038000a1';
  hold   constant jsonb := jsonb_build_array(jsonb_build_object(
    'repo', 'holds-check/web', 'check', 'tool server acme-ui did not answer in 10 s', 'fix', 'run the setup from the installed package'));
  got    uuid;
begin
  if (select design_holds from public.runners where id = atlas1) <> '[]'::jsonb then
    raise exception 'FAIL: a runner that never reported starts with design holds';
  end if;

  -- atlas-01's report holds web back: stored beside its health.
  if public.runner_report_health(atlas1, olga, now(), jsonb_build_object('cpu', 1, 'designHolds', hold), '{}', now() - interval '90 seconds', now() - interval '1 hour') <> 'ok' then
    raise exception 'FAIL: atlas-01''s report with a design hold was not taken';
  end if;
  if (select design_holds from public.runners where id = atlas1) <> hold then
    raise exception 'FAIL: atlas-01''s design hold was not stored, it reads %', (select design_holds from public.runners where id = atlas1);
  end if;

  -- AC-6: atlas-01 is handed A1, not W1 though it is older, then nothing more: both web jobs stay queued.
  got := (select id from public.runner_claim(atlas1));
  if got is distinct from '00000000-0000-4000-8000-0000038002a2' then
    raise exception 'FAIL: atlas-01, holding web back, claimed %, not A1', got;
  end if;
  if exists (select 1 from public.runner_claim(atlas1)) then
    raise exception 'FAIL: atlas-01 claimed a job of web, a repository it holds back';
  end if;
  if (select count(*) from public.runner_jobs where repo = 'holds-check/web' and status = 'queued') <> 2 then
    raise exception 'FAIL: a job of the held repository left the queue';
  end if;

  -- AC-6: atlas-02, without the hold, claims W1.
  got := (select id from public.runner_claim(atlas2));
  if got is distinct from '00000000-0000-4000-8000-0000038002a1' then
    raise exception 'FAIL: atlas-02, without a hold, claimed %, not W1', got;
  end if;

  -- A report whose designHolds is not a list stores none; one that holds web back again puts the hold back.
  perform public.runner_report_health(atlas1, olga, now(), jsonb_build_object('cpu', 1, 'designHolds', 'web'), '{}', now() - interval '90 seconds', now() - interval '1 hour');
  if (select design_holds from public.runners where id = atlas1) <> '[]'::jsonb then
    raise exception 'FAIL: a designHolds that is not a list was stored';
  end if;
  perform public.runner_report_health(atlas1, olga, now(), jsonb_build_object('cpu', 1, 'designHolds', hold), '{}', now() - interval '90 seconds', now() - interval '1 hour');
  if exists (select 1 from public.runner_claim(atlas1)) then
    raise exception 'FAIL: atlas-01 claimed W2 while it holds web back';
  end if;

  -- AC-7: the next report leaves the hold out (an older kit's, or a green doctor's): it is gone, and atlas-01 claims W2.
  perform public.runner_report_health(atlas1, olga, now(), '{"cpu": 1}', '{}', now() - interval '90 seconds', now() - interval '1 hour');
  if (select design_holds from public.runners where id = atlas1) <> '[]'::jsonb then
    raise exception 'FAIL: a report without designHolds left the hold in place';
  end if;
  got := (select id from public.runner_claim(atlas1));
  if got is distinct from '00000000-0000-4000-8000-0000038002a3' then
    raise exception 'FAIL: atlas-01, its hold lifted, claimed %, not W2', got;
  end if;

  -- design_holds is a list of 50 at most.
  begin
    update public.runners set design_holds = (select jsonb_agg(hold -> 0) from generate_series(1, 51)) where id = atlas2;
    raise exception 'FAIL: 51 design holds were stored';
  exception when check_violation then null; end;
  begin
    update public.runners set design_holds = '{"repo": "holds-check/web"}' where id = atlas2;
    raise exception 'FAIL: design holds that are not a list were stored';
  exception when check_violation then null; end;
  update public.runners set design_holds = (select jsonb_agg(hold -> 0) from generate_series(1, 50)) where id = atlas2;
end $$;
reset role;

-- A member of the workspace reads a runner's design holds.
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000038000b1', 'role', 'authenticated')::text, true);
do $$
begin
  if (select jsonb_array_length(design_holds) from public.runners where id = '00000000-0000-4000-8000-0000038001a2') is distinct from 50 then
    raise exception 'FAIL: a member did not read atlas-02''s design holds';
  end if;
end $$;
reset role;

-- A resume whose chain's local save atlas-01 keeps: it waits for atlas-01 while atlas-01 may take it, and not once atlas-01 holds
-- its repository back. X1 was lost on atlas-01 an hour ago; R1, its resume, is queued.
update public.runners set design_holds = '[]', last_seen_at = now() where id in ('00000000-0000-4000-8000-0000038001a1', '00000000-0000-4000-8000-0000038001a2');
insert into public.runner_jobs (id, workspace_id, line, repo, sent_by, runner_id, status, reason, resumes, attempt, queued_at, ended_at) values
  ('00000000-0000-4000-8000-0000038003a1', '00000000-0000-4000-8000-000003800001', '/omni:wave 3804', 'holds-check/web', '00000000-0000-4000-8000-0000038000a1',
   '00000000-0000-4000-8000-0000038001a1', 'failed', 'runner lost', null, 1, now() - interval '2 hours', now() - interval '1 hour'),
  ('00000000-0000-4000-8000-0000038003a2', '00000000-0000-4000-8000-000003800001', '/omni:wave 3804', 'holds-check/web', '00000000-0000-4000-8000-0000038000a1',
   null, 'queued', null, '00000000-0000-4000-8000-0000038003a1', 2, now() - interval '1 hour', null);
insert into public.runner_checkpoints (job_id, workspace_id, runner_id, kind, manifest, bytes, keep_until) values
  ('00000000-0000-4000-8000-0000038003a1', '00000000-0000-4000-8000-000003800001', '00000000-0000-4000-8000-0000038001a1', 'local',
   '{"job": "00000000-0000-4000-8000-0000038003a1", "kind": "local"}', 4096, now() + interval '7 days');

set local role service_role;
do $$
declare
  got uuid;
begin
  if exists (select 1 from public.runner_claim('00000000-0000-4000-8000-0000038001a2')) then
    raise exception 'FAIL: atlas-02 claimed R1, whose chain''s local save atlas-01 keeps and may take';
  end if;
  update public.runners set design_holds = jsonb_build_array(jsonb_build_object('repo', 'holds-check/web', 'check', 'check-page exited 1', 'fix', 'run check-page'))
   where id = '00000000-0000-4000-8000-0000038001a1';
  got := (select id from public.runner_claim('00000000-0000-4000-8000-0000038001a2'));
  if got is distinct from '00000000-0000-4000-8000-0000038003a2' then
    raise exception 'FAIL: atlas-02 claimed %, not R1, whose keeper atlas-01 holds web back', got;
  end if;
end $$;
reset role;

rollback;

select 'runners: every check passed' as result;
