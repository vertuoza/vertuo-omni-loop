-- Child runner jobs (PRD omni-loop-36 s4), run after `supabase db start` has applied the migrations:
--   psql <db> -v ON_ERROR_STOP=1 -f supabase/checks/runner_jobs_parent.sql
-- A free slot takes a queued child job before an older fresh job and an older resume (the child-first claim); a child's lead is a
-- job of its own workspace (BR-PRODUCT-63), never itself, never a lead that ended or was asked to stop, and is never changed once
-- set; nobody signed in sets or changes it, only the service role (the runner API) does. A lead asked to stop ends its queued
-- and claimed children cancelled at once and asks its running ones to stop, its ended ones untouched, and its children's own
-- children follow; a lead cancelled while queued cancels its queued child. Any `FAIL:` stops the run.

begin;

-- ── The cast ──
-- Olga owns the workspace Parents, Mo is a member of it; Eve owns another workspace.
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000036004a1', 'olga@parents.test'),
  ('00000000-0000-4000-8000-0000036004b1', 'mo@parents.test'),
  ('00000000-0000-4000-8000-0000036004e1', 'eve@elsewhere.test');
insert into public.workspaces (id, slug, name, github_org) values
  ('00000000-0000-4000-8000-000003600401', 'parents-check', 'Parents', 'parents-check'),
  ('00000000-0000-4000-8000-000003600402', 'parents-elsewhere', 'Elsewhere', 'parents-elsewhere');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-4000-8000-000003600401', '00000000-0000-4000-8000-0000036004a1', 'owner'),
  ('00000000-0000-4000-8000-000003600401', '00000000-0000-4000-8000-0000036004b1', 'member'),
  ('00000000-0000-4000-8000-000003600402', '00000000-0000-4000-8000-0000036004e1', 'owner');

-- box-1 holds the plan and the app, with two slots; the lead runs on it.
insert into public.runners (id, workspace_id, owner, name, slots, repos, github_app) values
  ('00000000-0000-4000-8000-0000036004c1', '00000000-0000-4000-8000-000003600401', '00000000-0000-4000-8000-0000036004a1', 'box-1', 2,
   '{parents-check/plan,parents-check/app}', true);

-- The jobs:
--   L  the lead, running on box-1 since 30 minutes
--   X  a job lost 2 h ago; R its resume, queued 2 h ago (a resume, claimed first before this PRD)
--   F  a fresh job queued 1 h ago
--   C  L's child, queued 1 minute ago                       → claimed first
--   E  Eve's job in another workspace
insert into public.runner_jobs (id, workspace_id, line, repo, sent_by, status, runner_id, claimed_at, running_at, ended_at, reason, queued_at, resumes, attempt, parent_job_id) values
  ('00000000-0000-4000-8000-0000036004d1', '00000000-0000-4000-8000-000003600401', '/omni:ultra-yolo parents-1', 'parents-check/plan', '00000000-0000-4000-8000-0000036004a1',
   'running', '00000000-0000-4000-8000-0000036004c1', now() - interval '30 minutes', now() - interval '30 minutes', null, null, now() - interval '31 minutes', null, 1, null),
  ('00000000-0000-4000-8000-0000036004d2', '00000000-0000-4000-8000-000003600401', '/omni:yolo 3602', 'parents-check/app', '00000000-0000-4000-8000-0000036004b1',
   'failed', '00000000-0000-4000-8000-0000036004c1', now() - interval '3 hours', now() - interval '3 hours', now() - interval '2 hours', 'runner lost', now() - interval '3 hours', null, 1, null),
  ('00000000-0000-4000-8000-0000036004d3', '00000000-0000-4000-8000-000003600401', '/omni:yolo 3602', 'parents-check/app', '00000000-0000-4000-8000-0000036004b1',
   'queued', null, null, null, null, null, now() - interval '2 hours', '00000000-0000-4000-8000-0000036004d2', 2, null),
  ('00000000-0000-4000-8000-0000036004d4', '00000000-0000-4000-8000-000003600401', '/omni:yolo 3604', 'parents-check/app', '00000000-0000-4000-8000-0000036004b1',
   'queued', null, null, null, null, null, now() - interval '1 hour', null, 1, null),
  ('00000000-0000-4000-8000-0000036004d5', '00000000-0000-4000-8000-000003600401', '/omni:ultra-wave parents-1 --only parents-check/app --cap 2', 'parents-check/app', '00000000-0000-4000-8000-0000036004a1',
   'queued', null, null, null, null, null, now() - interval '1 minute', null, 1, '00000000-0000-4000-8000-0000036004d1'),
  ('00000000-0000-4000-8000-0000036004d9', '00000000-0000-4000-8000-000003600402', '/omni:yolo 3609', 'parents-elsewhere/app', '00000000-0000-4000-8000-0000036004e1',
   'queued', null, null, null, null, null, now() - interval '1 minute', null, 1, null);

create function pg_temp.sign_in(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- ── Nobody signed in sets or changes a lead ──
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000036004a1');
do $$
begin
  if (select parent_job_id from public.runner_jobs where id = '00000000-0000-4000-8000-0000036004d5') <> '00000000-0000-4000-8000-0000036004d1' then
    raise exception 'FAIL: the owner did not read the child''s lead';
  end if;
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by, parent_job_id)
    values ('00000000-0000-4000-8000-000003600401', '/omni:ultra-wave parents-1 --only parents-check/app --cap 1', 'parents-check/app',
            '00000000-0000-4000-8000-0000036004a1', '00000000-0000-4000-8000-0000036004d1');
    raise exception 'FAIL: the owner queued a child job directly';
  exception when insufficient_privilege then null; end;
  begin
    update public.runner_jobs set parent_job_id = '00000000-0000-4000-8000-0000036004d1' where id = '00000000-0000-4000-8000-0000036004d4';
    raise exception 'FAIL: the owner set a job''s lead directly';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ── As the service role: the claim, then the link's rules ──
set local role service_role;
do $$
declare
  box  constant uuid := '00000000-0000-4000-8000-0000036004c1';
  lead constant uuid := '00000000-0000-4000-8000-0000036004d1';
  got  public.runner_jobs;
begin
  -- The lead holds one of box-1's two slots: the one left takes the child, though a resume and a fresh job are older.
  select * into got from public.runner_claim(box);
  if got.id is distinct from '00000000-0000-4000-8000-0000036004d5' then
    raise exception 'FAIL: box-1 claimed %, not the lead''s child queued after an older resume and an older fresh job', got.id;
  end if;
  if exists (select 1 from public.runner_claim(box)) then
    raise exception 'FAIL: box-1 claimed a job with no free slot';
  end if;
  -- Without a child waiting, the order is as before: the resume, then the fresh job.
  update public.runner_jobs set status = 'done', running_at = now(), ended_at = now() where id = '00000000-0000-4000-8000-0000036004d5';
  select * into got from public.runner_claim(box);
  if got.id is distinct from '00000000-0000-4000-8000-0000036004d3' then
    raise exception 'FAIL: with no child waiting, box-1 claimed %, not the older resume', got.id;
  end if;

  -- A lead of another workspace is refused.
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by, parent_job_id)
    values ('00000000-0000-4000-8000-000003600402', '/omni:yolo 3610', 'parents-elsewhere/app', '00000000-0000-4000-8000-0000036004e1', lead);
    raise exception 'FAIL: a job took a lead of another workspace';
  exception when foreign_key_violation then null; end;
  -- A job is never its own lead.
  begin
    insert into public.runner_jobs (id, workspace_id, line, repo, sent_by, parent_job_id)
    values ('00000000-0000-4000-8000-0000036004f1', '00000000-0000-4000-8000-000003600401', '/omni:yolo 3611', 'parents-check/app',
            '00000000-0000-4000-8000-0000036004a1', '00000000-0000-4000-8000-0000036004f1');
    raise exception 'FAIL: a job was its own lead';
  exception when check_violation or foreign_key_violation then null; end;
  -- A lead that ended, or was asked to stop, takes no child.
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by, parent_job_id)
    values ('00000000-0000-4000-8000-000003600401', '/omni:yolo 3612', 'parents-check/app', '00000000-0000-4000-8000-0000036004a1',
            '00000000-0000-4000-8000-0000036004d2');
    raise exception 'FAIL: a lead that ended took a child';
  exception when object_not_in_prerequisite_state then null; end;
  -- A lead, once set, never changes; nor is one added to a job queued without.
  begin
    update public.runner_jobs set parent_job_id = null where id = '00000000-0000-4000-8000-0000036004d5';
    raise exception 'FAIL: a child''s lead was cleared';
  exception when insufficient_privilege then null; end;
  begin
    update public.runner_jobs set parent_job_id = lead where id = '00000000-0000-4000-8000-0000036004d4';
    raise exception 'FAIL: a lead was added to a job queued without one';
  exception when insufficient_privilege then null; end;
end $$;

-- ── A stopped lead stops its children ──
-- M is a running lead with four children: queued, claimed, running (itself the lead of a queued grandchild) and done.
-- Q is a queued lead with a queued child.
insert into public.runner_jobs (id, workspace_id, line, repo, sent_by, status, runner_id, claimed_at, running_at, ended_at, queued_at) values
  ('00000000-0000-4000-8000-0000036005a1', '00000000-0000-4000-8000-000003600401', '/omni:ultra-yolo parents-2', 'parents-check/plan', '00000000-0000-4000-8000-0000036004a1',
   'running', '00000000-0000-4000-8000-0000036004c1', now() - interval '20 minutes', now() - interval '20 minutes', null, now() - interval '21 minutes'),
  ('00000000-0000-4000-8000-0000036005b1', '00000000-0000-4000-8000-000003600401', '/omni:ultra-yolo parents-3', 'parents-check/plan', '00000000-0000-4000-8000-0000036004a1',
   'queued', null, null, null, null, now() - interval '5 minutes');
insert into public.runner_jobs (id, workspace_id, line, repo, sent_by, status, runner_id, claimed_at, running_at, ended_at, queued_at, parent_job_id) values
  ('00000000-0000-4000-8000-0000036005a2', '00000000-0000-4000-8000-000003600401', '/omni:ultra-wave parents-2 --only parents-check/app --cap 1', 'parents-check/app', '00000000-0000-4000-8000-0000036004a1',
   'queued', null, null, null, null, now() - interval '10 minutes', '00000000-0000-4000-8000-0000036005a1'),
  ('00000000-0000-4000-8000-0000036005a3', '00000000-0000-4000-8000-000003600401', '/omni:ultra-wave parents-2 --only parents-check/app --cap 1', 'parents-check/app', '00000000-0000-4000-8000-0000036004a1',
   'claimed', '00000000-0000-4000-8000-0000036004c1', now() - interval '9 minutes', null, null, now() - interval '10 minutes', '00000000-0000-4000-8000-0000036005a1'),
  ('00000000-0000-4000-8000-0000036005a4', '00000000-0000-4000-8000-000003600401', '/omni:ultra-wave parents-2 --only parents-check/app --cap 1', 'parents-check/app', '00000000-0000-4000-8000-0000036004a1',
   'running', '00000000-0000-4000-8000-0000036004c1', now() - interval '9 minutes', now() - interval '8 minutes', null, now() - interval '10 minutes', '00000000-0000-4000-8000-0000036005a1'),
  ('00000000-0000-4000-8000-0000036005a5', '00000000-0000-4000-8000-000003600401', '/omni:ultra-wave parents-2 --only parents-check/app --cap 1', 'parents-check/app', '00000000-0000-4000-8000-0000036004a1',
   'done', '00000000-0000-4000-8000-0000036004c1', now() - interval '9 minutes', now() - interval '8 minutes', now() - interval '2 minutes', now() - interval '10 minutes', '00000000-0000-4000-8000-0000036005a1'),
  ('00000000-0000-4000-8000-0000036005b2', '00000000-0000-4000-8000-000003600401', '/omni:ultra-wave parents-3 --only parents-check/app --cap 1', 'parents-check/app', '00000000-0000-4000-8000-0000036004a1',
   'queued', null, null, null, null, now() - interval '4 minutes', '00000000-0000-4000-8000-0000036005b1');
insert into public.runner_jobs (id, workspace_id, line, repo, sent_by, queued_at, parent_job_id) values
  ('00000000-0000-4000-8000-0000036005a6', '00000000-0000-4000-8000-000003600401', '/omni:do-work parents-2 s1', 'parents-check/app', '00000000-0000-4000-8000-0000036004a1',
   now() - interval '7 minutes', '00000000-0000-4000-8000-0000036005a4');

do $$
declare
  row public.runner_jobs;
begin
  -- The running lead is asked to stop, as the page's Cancel asks a running job.
  update public.runner_jobs set cancel_requested = true where id = '00000000-0000-4000-8000-0000036005a1';
  for row in select * from public.runner_jobs where id in ('00000000-0000-4000-8000-0000036005a2', '00000000-0000-4000-8000-0000036005a3') loop
    if row.status <> 'cancelled' or not row.cancel_requested or row.ended_at is null then
      raise exception 'FAIL: the stopped lead''s % child % reads %, not cancelled at once', row.line, row.id, row.status;
    end if;
  end loop;
  select * into row from public.runner_jobs where id = '00000000-0000-4000-8000-0000036005a4';
  if row.status <> 'running' or not row.cancel_requested then
    raise exception 'FAIL: the stopped lead''s running child reads % (cancel asked: %), not running and asked to stop', row.status, row.cancel_requested;
  end if;
  select * into row from public.runner_jobs where id = '00000000-0000-4000-8000-0000036005a5';
  if row.status <> 'done' or row.cancel_requested then
    raise exception 'FAIL: the stopped lead''s ended child changed: %', row.status;
  end if;
  select * into row from public.runner_jobs where id = '00000000-0000-4000-8000-0000036005a6';
  if row.status <> 'cancelled' then
    raise exception 'FAIL: the running child''s own queued child reads %, not cancelled', row.status;
  end if;
  -- Nothing else of the workspace moved.
  if (select status from public.runner_jobs where id = '00000000-0000-4000-8000-0000036004d4') <> 'queued' then
    raise exception 'FAIL: a job of no stopped lead was cancelled';
  end if;
  -- A stopped lead takes no new child.
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by, parent_job_id)
    values ('00000000-0000-4000-8000-000003600401', '/omni:yolo 3613', 'parents-check/app', '00000000-0000-4000-8000-0000036004a1',
            '00000000-0000-4000-8000-0000036005a1');
    raise exception 'FAIL: a lead asked to stop took a child';
  exception when object_not_in_prerequisite_state then null; end;

  -- A queued lead cancelled at once cancels its queued child.
  update public.runner_jobs set status = 'cancelled', cancel_requested = true, ended_at = now() where id = '00000000-0000-4000-8000-0000036005b1';
  if (select status from public.runner_jobs where id = '00000000-0000-4000-8000-0000036005b2') <> 'cancelled' then
    raise exception 'FAIL: the cancelled queued lead''s child was not cancelled';
  end if;
end $$;
reset role;

rollback;

select 'runner_jobs_parent: every check passed' as result;
