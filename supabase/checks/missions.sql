-- Who may read and write the missions (PRD 2842 s2). The supabase workflow runs it on every pull request,
-- after `supabase db start` has applied the migrations and the demo seed:
--   psql <db> -v ON_ERROR_STOP=1 -f supabase/checks/missions.sql
-- Accounts each with its own JWT. mission_push() files mission 2850 of initech/nimbus-plan in the
-- workspace its repository belongs to for the caller: its page, a dossier of kind mission with its
-- mission.md and mission.html as versions, and its row in draft for one of the workspace's Virtual
-- Fleets. A second push of the same files adds nothing; a push by another member that changes the goal
-- updates it and leaves the status as it was. A players' fleet, an unknown or retired one, and a
-- malformed brief or file are refused naming their field; an account of another workspace, of none,
-- or signed out, nothing. A member reads the missions and their events; anyone else nothing; nobody
-- signed in writes the tables directly. The service role writes them; an event is never updated or
-- deleted, but goes with its mission. A runner job's mission_key is unique and keeps its shape; the
-- general dossier push takes no mission. The Reviewer (PRD 2871): an event may be `reviewed`, a job may end
-- `review` or `changes`, under a key of a review round (1 to 3, round 3 after a round-1 pass, bug #3439; never 4) or of the fix after round 1; a
-- member reads them and writes none. A PRD joining its mission's branch (PRD 2896 s4): an event may be `prd-joined`, written by
-- the service role, signed `supervisor` and `agent`, linking the pull request; a member reads it and writes none. A drop (PRD 2896 s7): an event may be `drop-asked`,
-- `drop-asked-keep` or `prd-dropped`, read by a member who writes none. Numbered by its page (PRD omni-loop-44): a push
-- with no number and a one-time key creates the repository's next mission, from a counter seeded at its highest number and
-- never handed out twice, even once that mission is deleted; the same key again answers that mission and creates nothing; a
-- number with no mission is refused `a new mission takes --new`; a mission numbered by its issue updates as before; no signed-in
-- person reads or writes the counter. The missions below are created that way, the counter set first where a number matters. One
-- transaction, rolled back at the end. Any `FAIL:` stops the run.

begin;

-- The checks' own workspace, Initech, with its fleets, sectors and repositories (PRD 2305).
\ir fixtures/initech.sql

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000028a1', 'ada@example.com'),
  ('00000000-0000-4000-8000-0000000028b1', 'bob@example.com'),
  ('00000000-0000-4000-8000-0000000028c1', 'carl@acme.test'),
  ('00000000-0000-4000-8000-0000000028e1', 'eve@example.com');
-- Ada and Bob belong to Initech; Carl to Acme, which owns the GitHub organisation acme-missions; Eve to none.
insert into public.workspaces (slug, name, github_org) values ('acme-missions', 'Acme', 'acme-missions');
insert into public.workspace_members (workspace_id, user_id)
select w.id, m.user_id
  from (values
         ('initech',       '00000000-0000-4000-8000-0000000028a1'::uuid),
         ('initech',       '00000000-0000-4000-8000-0000000028b1'::uuid),
         ('acme-missions', '00000000-0000-4000-8000-0000000028c1'::uuid)
       ) as m (slug, user_id)
  join public.workspaces w on w.slug = m.slug;
-- Initech's Virtual Fleet NIGHT SHIFT, and a retired one; its players' fleets are the fixture's.
insert into public.teams (workspace_id, name, label, color, sort, kind, retired_at)
select w.id, f.name, f.label, '#8bd450', f.sort, 'virtual', f.retired_at
  from public.workspaces w,
       (values ('night-shift', 'NIGHT SHIFT', 100, null::timestamptz), ('old-shift', 'OLD SHIFT', 110, now())) as f (name, label, sort, retired_at)
 where w.slug = 'initech';
-- Acme's own Virtual Fleet, which Initech's missions may not name.
insert into public.teams (workspace_id, name, label, color, sort, kind)
select w.id, 'acme-shift', 'ACME SHIFT', '#8bd450', 10, 'virtual' from public.workspaces w where w.slug = 'acme-missions';

create function pg_temp.sign_in(uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
$$;

-- Mission 2850's brief, its fields overridden by `extra`.
create function pg_temp.brief(extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select jsonb_build_object(
    'fleet', 'night-shift', 'goal', 'Every quote can be paid online, for every customer.',
    'measures', jsonb_build_array(jsonb_build_object('sign', 'Quotes paid online', 'read', 'the payments report, weekly', 'target', 'three in ten')),
    'scope', jsonb_build_object('prds', jsonb_build_array(2803, 2804), 'roadmaps', jsonb_build_array(12)),
    'mandate', jsonb_build_object('parallel', 2)
  ) || extra;
$$;
-- Mission 2850's two files.
create function pg_temp.files(record text default E'---\nmission: 2850\n---\n') returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('kind', 'mission-record', 'content', record),
                           jsonb_build_object('kind', 'brief', 'content', '<!doctype html><title>Paid online</title>'));
$$;
-- Runs a push that must be refused for its field: SQLSTATE 22023 and the field as its hint.
create function pg_temp.refused_for(brief jsonb, files jsonb, field text) returns void language plpgsql as $$
declare
  h text;
begin
  perform public.mission_push('initech/nimbus-plan', 2850, 'Paid online', brief, files);
  raise exception 'FAIL: a push was not refused for its %: %', field, brief;
exception when invalid_parameter_value then
  get stacked diagnostics h = pg_exception_hint;
  if h is distinct from field then
    raise exception 'FAIL: a push was refused for % instead of its %', h, field;
  end if;
end;
$$;

-- A new mission's one-time key, the same for the same name (PRD omni-loop-44).
create function pg_temp.key(name text) returns uuid language sql immutable as $$
  select md5('mission-key:' || name)::uuid;
$$;
-- Sets Initech's counter of `repo` so that its next new mission is `number`, as only the tables' owner can.
create function pg_temp.next_is(p_repo text, p_number integer) returns void language sql as $$
  insert into public.mission_counters as c (workspace_id, repo, last_number)
  select w.id, p_repo, p_number - 1 from public.workspaces w where w.slug = 'initech'
  on conflict (workspace_id, repo) do update set last_number = excluded.last_number;
$$;

create table pg_temp.ids (name text primary key, id uuid);
grant all on pg_temp.ids to authenticated, service_role;

-- ── Signed out: nothing ──
set local role anon;
do $$
begin
  begin perform 1 from public.missions limit 1; raise exception 'FAIL: anon read the missions';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.mission_events limit 1; raise exception 'FAIL: anon read the mission events';
  exception when insufficient_privilege then null; end;
  begin
    perform public.mission_push('initech/nimbus-plan', 2850, 'Paid online', pg_temp.brief(), pg_temp.files());
    raise exception 'FAIL: anon pushed a mission';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ── A member pushes the mission: its page and its row, in draft ──
select pg_temp.next_is('initech/nimbus-plan', 2850);
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028a1');
do $$
declare
  got jsonb;
  m public.missions;
begin
  got := public.mission_push('Initech/Nimbus-Plan', null, '  Paid online ', pg_temp.brief(), pg_temp.files(), pg_temp.key('2850'));
  if got -> 'added' <> '[{"kind": "mission-record", "version": 1}, {"kind": "brief", "version": 1}]'::jsonb or got -> 'unchanged' <> '[]'::jsonb then
    raise exception 'FAIL: the first push did not add both files: %', got;
  end if;
  if (got #>> '{mission,status}') <> 'draft' or (got #>> '{mission,created}') <> 'true' or (got #>> '{mission,number}') <> '2850' then
    raise exception 'FAIL: the first push did not create mission 2850 in draft: %', got;
  end if;
  select * into m from public.missions where number = 2850;
  if m.id is null or m.id <> (got #>> '{mission,id}')::uuid then raise exception 'FAIL: the member does not read the mission pushed'; end if;
  if (m.repo, m.fleet, m.title, m.goal, m.status, m.waiting_on, m.started_by, m.next_wake_at)
       is distinct from ('initech/nimbus-plan'::text, 'night-shift'::text, 'Paid online'::text,
                         'Every quote can be paid online, for every customer.'::text, 'draft'::text, null::text, null::uuid, null::timestamptz) then
    raise exception 'FAIL: the mission is not as pushed: %', row(m.*);
  end if;
  if m.measures <> pg_temp.brief() -> 'measures' or m.scope <> pg_temp.brief() -> 'scope' or m.mandate <> '{"parallel": 2, "level": "with-you"}'::jsonb then
    raise exception 'FAIL: the mission''s measures, scope or mandate are not as pushed: %', row(m.*);
  end if;
  if not exists (select 1 from public.dossiers d
                  where d.id = (got ->> 'id')::uuid and d.kind = 'mission' and d.prd = 2850 and d.home_repo = 'initech/nimbus-plan'
                    and d.title = 'Paid online' and d.workspace_id = m.workspace_id and d.numbered_at is not null) then
    raise exception 'FAIL: the mission''s page is not a numbered dossier of kind mission';
  end if;
  if (select array_agg(v.kind order by v.kind) from public.dossier_versions v where v.dossier_id = (got ->> 'id')::uuid)
       <> array['brief', 'mission-record'] then
    raise exception 'FAIL: the mission''s page does not hold its two files';
  end if;
  insert into pg_temp.ids values ('dossier', (got ->> 'id')::uuid), ('mission', m.id);
end $$;

-- ── The same files again: nothing added, nothing changed ──
do $$
declare
  got jsonb;
  before timestamptz := (select updated_at from public.missions where number = 2850);
begin
  got := public.mission_push('initech/nimbus-plan', 2850, 'Paid online', pg_temp.brief(), pg_temp.files());
  if got -> 'added' <> '[]'::jsonb or got -> 'unchanged' <> '["mission-record", "brief"]'::jsonb or (got #>> '{mission,created}') <> 'false' then
    raise exception 'FAIL: a second push of the same files added something: %', got;
  end if;
  if (select count(*) from public.dossier_versions v where v.dossier_id = (select id from pg_temp.ids where name = 'dossier')) <> 2 then
    raise exception 'FAIL: a second push of the same files added a version';
  end if;
  if (select updated_at from public.missions where number = 2850) <> before then
    raise exception 'FAIL: a second push of the same brief touched the mission';
  end if;
end $$;
reset role;

-- The supervisor's state, as the service role writes it: a push leaves it alone.
set local role service_role;
update public.missions set status = 'running', started_by = '00000000-0000-4000-8000-0000000028a1',
       next_wake_at = now() + interval '1 minute' where number = 2850;
reset role;

-- ── Another member changes the goal: the brief moves, the status stays ──
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028b1');
do $$
declare
  got jsonb;
  m public.missions;
begin
  got := public.mission_push('initech/nimbus-plan', 2850, 'Paid online', pg_temp.brief('{"goal": "Every quote is paid online."}'),
                             pg_temp.files(E'---\nmission: 2850\ngoal: Every quote is paid online.\n---\n'));
  if got -> 'added' <> '[{"kind": "mission-record", "version": 2}]'::jsonb or (got ->> 'id')::uuid <> (select id from pg_temp.ids where name = 'dossier') then
    raise exception 'FAIL: a changed mission.md was not added to the same page: %', got;
  end if;
  select * into m from public.missions where number = 2850;
  if m.goal <> 'Every quote is paid online.' or m.status <> 'running' or m.started_by is null or m.next_wake_at is null then
    raise exception 'FAIL: a push did not update the goal alone: %', row(m.*);
  end if;
  -- No measure yet, and the default mandate: a one-line mission's brief. The next new mission is 2851.
  got := public.mission_push('initech/nimbus-plan', null, 'Dark mode', jsonb_build_object('fleet', 'night-shift', 'goal', 'Dark mode for quotes on site.',
                             'scope', jsonb_build_object('prds', jsonb_build_array(2803), 'roadmaps', jsonb_build_array())), pg_temp.files(), pg_temp.key('2851'));
  if (got #>> '{mission,number}') <> '2851' then raise exception 'FAIL: the next new mission is not 2851: %', got; end if;
  if (select (measures, mandate) from public.missions where number = 2851) is distinct from ('[]'::jsonb, '{"parallel": 2, "level": "with-you"}'::jsonb) then
    raise exception 'FAIL: a brief with no measure and no mandate did not read as none and the default';
  end if;
end $$;

-- ── A wrong fleet, brief or file: refused for its field, nothing written ──
do $$
declare
  versions integer := (select count(*) from public.dossier_versions);
  missions integer := (select count(*) from public.missions);
begin
  perform pg_temp.refused_for(pg_temp.brief('{"fleet": "beaver"}'), pg_temp.files(), 'fleet');
  perform pg_temp.refused_for(pg_temp.brief('{"fleet": "old-shift"}'), pg_temp.files(), 'fleet');
  perform pg_temp.refused_for(pg_temp.brief('{"fleet": "acme-shift"}'), pg_temp.files(), 'fleet');
  perform pg_temp.refused_for(pg_temp.brief() - 'fleet', pg_temp.files(), 'fleet');
  perform pg_temp.refused_for(pg_temp.brief('{"goal": " "}'), pg_temp.files(), 'goal');
  perform pg_temp.refused_for(pg_temp.brief(jsonb_build_object('measures', (select jsonb_agg(pg_temp.brief() #> '{measures,0}') from generate_series(1, 6)))),
                              pg_temp.files(), 'measures');
  perform pg_temp.refused_for(pg_temp.brief('{"measures": [{"sign": "Paid", "read": "weekly"}]}'), pg_temp.files(), 'measures');
  perform pg_temp.refused_for(pg_temp.brief('{"measures": [{"sign": "Paid", "read": "weekly", "target": ""}]}'), pg_temp.files(), 'measures');
  perform pg_temp.refused_for(pg_temp.brief('{"scope": {"prds": [], "roadmaps": []}}'), pg_temp.files(), 'scope');
  perform pg_temp.refused_for(pg_temp.brief('{"scope": {"prds": [2803, 2803], "roadmaps": []}}'), pg_temp.files(), 'scope');
  perform pg_temp.refused_for(pg_temp.brief('{"scope": {"prds": [0], "roadmaps": []}}'), pg_temp.files(), 'scope');
  perform pg_temp.refused_for(pg_temp.brief('{"scope": {"prds": ["2803"], "roadmaps": []}}'), pg_temp.files(), 'scope');
  perform pg_temp.refused_for(pg_temp.brief('{"scope": {"prds": [2803]}}'), pg_temp.files(), 'scope');
  perform pg_temp.refused_for(pg_temp.brief('{"mandate": {"parallel": 5}}'), pg_temp.files(), 'mandate');
  perform pg_temp.refused_for(pg_temp.brief('{"mandate": {}}'), pg_temp.files(), 'mandate');
  -- The level and its two bounds (PRD 2896): each value outside its range, and any other key, is refused.
  perform pg_temp.refused_for(pg_temp.brief('{"mandate": {"parallel": 2, "level": "sometimes"}}'), pg_temp.files(), 'mandate');
  perform pg_temp.refused_for(pg_temp.brief('{"mandate": {"parallel": 2, "hardToRevert": 1.5}}'), pg_temp.files(), 'mandate');
  perform pg_temp.refused_for(pg_temp.brief('{"mandate": {"parallel": 2, "hardToRevert": "high"}}'), pg_temp.files(), 'mandate');
  perform pg_temp.refused_for(pg_temp.brief('{"mandate": {"parallel": 2, "ownPrds": 11}}'), pg_temp.files(), 'mandate');
  perform pg_temp.refused_for(pg_temp.brief('{"mandate": {"parallel": 2, "ownPrds": 1.5}}'), pg_temp.files(), 'mandate');
  perform pg_temp.refused_for(pg_temp.brief('{"mandate": {"parallel": 2, "merge": true}}'), pg_temp.files(), 'mandate');
  perform pg_temp.refused_for(pg_temp.brief('{"mandate": {"level": "alone"}}'), pg_temp.files(), 'mandate');
  perform pg_temp.refused_for(pg_temp.brief(), '[{"kind": "brief", "content": "<p>"}]'::jsonb, 'artifacts');
  perform pg_temp.refused_for(pg_temp.brief(), pg_temp.files() || '[{"kind": "spec", "content": "# Spec"}]'::jsonb, 'artifacts');
  perform pg_temp.refused_for(pg_temp.brief(), pg_temp.files() || pg_temp.files(), 'artifacts');
  if (select count(*) from public.dossier_versions) <> versions or (select count(*) from public.missions) <> missions then
    raise exception 'FAIL: a refused push wrote something';
  end if;
  -- The general push takes no mission: its page is mission_push()'s alone.
  begin
    perform public.dossier_push('initech/nimbus-plan', 2852, 'Another', null, pg_temp.files(), 'mission');
    raise exception 'FAIL: dossier_push() made a mission''s page';
  exception when invalid_parameter_value then null; end;
end $$;

-- ── Nobody signed in writes the tables directly ──
do $$
begin
  begin
    insert into public.missions (workspace_id, repo, fleet, number, title, goal, scope)
    select workspace_id, repo, fleet, 2899, 'x', 'x', scope from public.missions where number = 2850;
    raise exception 'FAIL: a member inserted a mission';
  exception when insufficient_privilege then null; end;
  begin
    update public.missions set status = 'delivered' where number = 2850;
    raise exception 'FAIL: a member updated a mission';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.missions where number = 2850;
    raise exception 'FAIL: a member deleted a mission';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.mission_events (mission_id, role, actor, kind, sentence)
    values ((select id from pg_temp.ids where name = 'mission'), 'supervisor', 'agent', 'started', 'Started.');
    raise exception 'FAIL: a member inserted a mission event';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.mission_events (mission_id, role, actor, kind, prd, sentence)
    values ((select id from pg_temp.ids where name = 'mission'), 'reviewer', 'agent', 'reviewed', 2803, 'Passed, round 1 of 2: marked ready.');
    raise exception 'FAIL: a member inserted a Reviewer''s verdict';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ── The service role records events; none is ever changed or deleted ──
set local role service_role;
do $$
declare
  mission uuid := (select id from pg_temp.ids where name = 'mission');
begin
  insert into public.mission_events (mission_id, role, actor, kind, prd, sentence) values
    (mission, 'pm', '00000000ada', 'started', null, 'Started by a member.'),
    (mission, 'supervisor', 'agent', 'dispatched', 2803, 'Sent /omni:yolo 2803 to NIGHT SHIFT.');
  -- The Reviewer's verdict (PRD 2871), linking its review.
  insert into public.mission_events (mission_id, role, actor, kind, prd, link, sentence) values
    (mission, 'reviewer', 'agent', 'reviewed', 2803, 'https://github.com/initech/nimbus-plan/pull/2817#pullrequestreview-1', 'Changes asked: 2 findings, round 1/2.');
  -- A PRD joined the mission branch (PRD 2896 s4), linking its feature pull request.
  insert into public.mission_events (mission_id, role, actor, kind, prd, link, sentence) values
    (mission, 'supervisor', 'agent', 'prd-joined', 2803, 'https://github.com/initech/nimbus-plan/pull/2817', 'PRD 2803 joined mission/2850-paid-online: #2817 squash-merged.');
  -- A member asked for it to be dropped, then the App dropped it (PRD 2896 s7).
  insert into public.mission_events (mission_id, role, actor, kind, prd, sentence) values
    (mission, 'supervisor', '00000000ada', 'drop-asked', 2803, 'ada asked to drop PRD 2803 from mission/2850-paid-online.'),
    (mission, 'supervisor', '00000000ada', 'drop-asked-keep', 2803, 'ada asked to drop only PRD 2803 from mission/2850-paid-online.');
  insert into public.mission_events (mission_id, role, actor, kind, prd, link, sentence) values
    (mission, 'supervisor', 'agent', 'prd-dropped', 2803, 'https://github.com/initech/nimbus-plan/pull/2818', 'PRD 2803 was dropped from mission/2850-paid-online: its commit is off the branch, #2818 reopened.');
  -- A member overturned a decision the fleet carried (PRD 2896 s11): added beside it, signed with their login.
  insert into public.mission_events (mission_id, role, actor, kind, prd, sentence) values
    (mission, 'supervisor', '00000000ada', 'overturned', 2803, 'ada overturned fleet decision 2803: the spec is not what we meant.');
  begin
    update public.mission_events set sentence = 'Rewritten.' where mission_id = mission;
    raise exception 'FAIL: the service role updated a mission event';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.mission_events (mission_id, role, actor, kind, sentence) values (mission, 'lead', 'agent', 'started', 'x');
    raise exception 'FAIL: an event took a role that is none of the six';
  exception when check_violation then null; end;
  begin
    insert into public.mission_events (mission_id, role, actor, kind, sentence) values (mission, 'supervisor', 'agent', 'merged', 'x');
    raise exception 'FAIL: an event took a kind that is none of the sixteen';
  exception when check_violation then null; end;
  begin
    insert into public.mission_events (mission_id, role, actor, kind, sentence) values (mission, 'supervisor', 'Ada Lovelace', 'started', 'x');
    raise exception 'FAIL: an event was signed by neither an agent nor a login';
  exception when check_violation then null; end;
  begin
    insert into public.missions (workspace_id, repo, fleet, number, title, goal, scope, mandate)
    select workspace_id, repo, fleet, 2898, 'x', 'x', scope, '{}'::jsonb from public.missions where number = 2850;
    raise exception 'FAIL: a mission took an empty mandate';
  exception when check_violation then null; end;
  begin
    update public.missions set status = 'lost' where id = mission;
    raise exception 'FAIL: a mission took a status that is none of the six';
  exception when check_violation then null; end;
end $$;

-- ── The jobs a mission sent: one per key, a key of its shape ──
do $$
declare
  mission uuid := (select id from pg_temp.ids where name = 'mission');
  ws uuid := (select workspace_id from public.missions where id = mission);
  key text := format('mission:%s:prd:2803:run:1', mission);
begin
  insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, to_fleet, mission_id, mission_key)
  values (ws, '/omni:yolo 2803', 'initech/nimbus-plan', 'omni-app', 'night-shift', mission, key);
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, to_fleet, mission_id, mission_key)
    values (ws, '/omni:yolo 2803', 'initech/nimbus-plan', 'omni-app', 'night-shift', mission, key);
    raise exception 'FAIL: a second job took the same mission_key';
  exception when unique_violation then null; end;
  insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, to_fleet, mission_id, mission_key)
  values (ws, '/omni:yolo 2803', 'initech/nimbus-plan', 'omni-app', 'night-shift', mission, format('mission:%s:prd:2803:run:2', mission));
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, mission_id, mission_key)
    values (ws, '/omni:yolo 2804', 'initech/nimbus-plan', 'omni-app', mission, 'run-2804');
    raise exception 'FAIL: a job took a mission_key out of its shape';
  exception when check_violation then null; end;

  -- The Reviewer (PRD 2871): round 1 asks for changes, the fix leaves the PR for round 2, round 2 passes.
  -- The outcome is the column a done job's report writes; nothing ties it to the status.
  insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, to_fleet, mission_id, mission_key, outcome)
  values (ws, '/omni:review 2803', 'initech/nimbus-plan', 'omni-app', 'night-shift', mission, key || ':review:1', 'changes'),
         (ws, '/omni:yolo-fix 2803 --for-review', 'initech/nimbus-plan', 'omni-app', 'night-shift', mission, key || ':fix:1', 'review'),
         (ws, '/omni:review 2803', 'initech/nimbus-plan', 'omni-app', 'night-shift', mission, key || ':review:2', 'ready');
  if (select array_agg(j.outcome order by j.mission_key) from public.runner_jobs j where j.mission_key like key || ':%')
     is distinct from array['review', 'changes', 'ready'] then
    raise exception 'FAIL: the Reviewer''s jobs did not keep their outcomes';
  end if;
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, to_fleet, mission_id, mission_key)
    values (ws, '/omni:review 2803', 'initech/nimbus-plan', 'omni-app', 'night-shift', mission, key || ':review:1');
    raise exception 'FAIL: a second Reviewer job took the same round''s key';
  exception when unique_violation then null; end;
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, mission_id, mission_key)
    values (ws, '/omni:review 2803', 'initech/nimbus-plan', 'omni-app', mission, key || ':review:4');
    raise exception 'FAIL: a job took the key of a fourth review round';
  exception when check_violation then null; end;
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, mission_id, mission_key)
    values (ws, '/omni:yolo-fix 2803 --for-review', 'initech/nimbus-plan', 'omni-app', mission, key || ':fix:2');
    raise exception 'FAIL: a job took the key of a second fix';
  exception when check_violation then null; end;
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, mission_id, mission_key)
    values (ws, '/omni:review 2803', 'initech/nimbus-plan', 'omni-app', mission, key || ':review:1:fix:1');
    raise exception 'FAIL: a job took a key with two steps';
  exception when check_violation then null; end;
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, mission_id, outcome)
    values (ws, '/omni:review 2803', 'initech/nimbus-plan', 'omni-app', mission, 'reviewed');
    raise exception 'FAIL: a job took an outcome that is none of the words';
  exception when check_violation then null; end;
end $$;
reset role;

-- ── A member reads the events; another workspace, or none, reads nothing and pushes nothing ──
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028b1');
do $$
begin
  if (select count(*) from public.mission_events) <> 8 then raise exception 'FAIL: a member does not read the mission''s events'; end if;
  if not exists (select 1 from public.mission_events where kind = 'prd-joined' and role = 'supervisor' and actor = 'agent' and prd = 2803) then
    raise exception 'FAIL: a member does not read a PRD''s join of the mission branch';
  end if;
  if not exists (select 1 from public.mission_events where kind = 'reviewed' and role = 'reviewer' and actor = 'agent') then
    raise exception 'FAIL: a member does not read the Reviewer''s verdict';
  end if;
  if not exists (select 1 from public.mission_events where kind = 'prd-dropped' and role = 'supervisor' and actor = 'agent' and prd = 2803)
     or (select count(*) from public.mission_events where kind in ('drop-asked', 'drop-asked-keep')) <> 2 then
    raise exception 'FAIL: a member does not read a PRD''s drop from the mission branch';
  end if;
  if not exists (select 1 from public.mission_events where kind = 'overturned' and role = 'supervisor' and actor = '00000000ada' and prd = 2803) then
    raise exception 'FAIL: a member does not read a person''s overturn of a decision';
  end if;
  if (select count(*) from public.runner_jobs where mission_id is not null) <> 5 then raise exception 'FAIL: a member does not read the mission''s jobs'; end if;
  if (select count(*) from public.runner_jobs where outcome in ('review', 'changes')) <> 2 then
    raise exception 'FAIL: a member does not read the Reviewer''s job ends';
  end if;
  begin
    update public.runner_jobs set outcome = 'review' where mission_id is not null;
    raise exception 'FAIL: a member set a job''s outcome';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028c1');
do $$
begin
  if exists (select 1 from public.missions) or exists (select 1 from public.mission_events) then
    raise exception 'FAIL: an account of another workspace read Initech''s missions';
  end if;
  begin
    perform public.mission_push('initech/nimbus-plan', 2850, 'Paid online', pg_temp.brief(), pg_temp.files());
    raise exception 'FAIL: an account of another workspace pushed to Initech''s mission';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028e1');
do $$
begin
  if exists (select 1 from public.missions) or exists (select 1 from public.mission_events) then
    raise exception 'FAIL: an account of no workspace read the missions';
  end if;
  begin
    perform public.mission_push('initech/nimbus-plan', 2850, 'Paid online', pg_temp.brief(), pg_temp.files());
    raise exception 'FAIL: an account of no workspace pushed a mission';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ── A mission's level (PRD 2896): inherited from its fleet, raised only by an owner ──
-- Bob is made an owner; Ada stays a member. NIGHT SHIFT reads with-you; a second fleet, set to own-branch by
-- the service role, is the one a mission inherits a level from.
select set_config('request.jwt.claims', '', true);
update public.workspace_members set role = 'owner' where user_id = '00000000-0000-4000-8000-0000000028b1';
insert into public.teams (workspace_id, name, label, color, sort, kind, level)
select w.id, 'branchy', 'BRANCHY', '#8bd450', 120, 'virtual', 'own-branch' from public.workspaces w where w.slug = 'initech';
select pg_temp.next_is('initech/nimbus-plan', 2860);

set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028a1');
do $$
declare
  m public.missions;
begin
  -- A brief naming no level takes its fleet's; one that names a level the fleet already has is a member's to write.
  perform public.mission_push('initech/nimbus-plan', null, 'Inherits', pg_temp.brief('{"fleet": "branchy"}'), pg_temp.files(), pg_temp.key('2860'));
  if (select mandate from public.missions where number = 2860) <> '{"parallel": 2, "level": "own-branch"}'::jsonb then
    raise exception 'FAIL: a mission did not inherit its fleet''s level: %', (select mandate from public.missions where number = 2860);
  end if;
  perform public.mission_push('initech/nimbus-plan', null, 'Explicit', pg_temp.brief('{"fleet": "branchy", "mandate": {"parallel": 3, "level": "own-branch", "hardToRevert": 0.7, "ownPrds": 3}}'), pg_temp.files(), pg_temp.key('2861'));
  if (select mandate from public.missions where number = 2861) <> '{"parallel": 3, "level": "own-branch", "hardToRevert": 0.7, "ownPrds": 3}'::jsonb then
    raise exception 'FAIL: a mission did not keep the level and the bounds its brief named';
  end if;
  -- A member who is not an owner cannot write a level above the fleet's, in a brief or through the change.
  begin
    perform public.mission_push('initech/nimbus-plan', null, 'Above', pg_temp.brief('{"mandate": {"parallel": 2, "level": "own-branch"}}'), pg_temp.files(), pg_temp.key('2862'));
    raise exception 'FAIL: a member pushed a mission above its fleet''s level';
  exception when insufficient_privilege then null; end;
  if exists (select 1 from public.missions where number = 2862) then raise exception 'FAIL: a refused level left a mission behind'; end if;
  -- A re-push of the same brief keeps the level the mission has.
  perform public.mission_push('initech/nimbus-plan', 2860, 'Inherits', pg_temp.brief('{"fleet": "branchy"}'), pg_temp.files());
  if (select mandate ->> 'level' from public.missions where number = 2860) <> 'own-branch' then
    raise exception 'FAIL: a second push changed the mission''s level';
  end if;
  -- Change for this mission: a member lowers it, and raises it only up to the fleet's own.
  m := public.set_mission_level((select id from public.missions where number = 2860), 'with-you');
  if m.mandate ->> 'level' <> 'with-you' or m.mandate ->> 'parallel' <> '2' then raise exception 'FAIL: a member could not lower a mission''s level: %', row(m.*); end if;
  m := public.set_mission_level(m.id, 'own-branch');
  if m.mandate ->> 'level' <> 'own-branch' then raise exception 'FAIL: a member could not raise a mission to its fleet''s level'; end if;
  begin
    perform public.set_mission_level(m.id, 'alone');
    raise exception 'FAIL: a member raised a mission above its fleet''s level';
  exception when insufficient_privilege then null; end;
  begin
    perform public.set_mission_level(m.id, 'sometimes');
    raise exception 'FAIL: a level that is none was taken';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;

set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028b1');
do $$
begin
  -- An owner raises a mission above its fleet's level.
  if (public.set_mission_level((select id from public.missions where number = 2860), 'alone')).mandate ->> 'level' <> 'alone' then
    raise exception 'FAIL: an owner could not raise a mission above its fleet''s level';
  end if;
end $$;
reset role;

-- A delivered or stopped mission keeps its level; another workspace's member and anon change nothing.
update public.missions set status = 'delivered' where number = 2861;
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028a1');
do $$
begin
  begin
    perform public.set_mission_level((select id from public.missions where number = 2861), 'with-you');
    raise exception 'FAIL: a delivered mission''s level was changed';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028c1');
do $$
begin
  begin
    perform public.set_mission_level((select id from public.missions where number = 2860), 'with-you');
    raise exception 'FAIL: a member of another workspace changed a mission''s level';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$
begin
  begin
    perform public.set_mission_level((select id from public.missions where number = 2860), 'with-you');
    raise exception 'FAIL: anon changed a mission''s level';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ── An event is never changed or deleted, even by the tables' owner; its mission's deletion takes it ──
do $$
declare
  mission uuid := (select id from pg_temp.ids where name = 'mission');
begin
  begin
    update public.mission_events set sentence = 'Rewritten.' where mission_id = mission;
    raise exception 'FAIL: a mission event was updated';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.mission_events where mission_id = mission;
    raise exception 'FAIL: a mission event was deleted';
  exception when insufficient_privilege then null; end;
  delete from public.missions where id = mission;
  if exists (select 1 from public.mission_events where mission_id = mission) then
    raise exception 'FAIL: a deleted mission left its events';
  end if;
  if exists (select 1 from public.runner_jobs where mission_id = mission) or (select count(*) from public.runner_jobs where mission_key like 'mission:%') <> 5 then
    raise exception 'FAIL: a deleted mission did not let go of its jobs, or took them';
  end if;
end $$;

-- ── The committee approves a mission's PRD at `alone` (PRD 2896 s9) ──
-- Mission 2870 of NIGHT SHIFT runs at alone; PRD 2805 is born on the server with its spec, plan and before/after, PRD 2806
-- in the repository. The service role records each committee job's decision once, through mission_decide_approval() alone:
-- carried, it approves the PRD in the fleet's name (`fleet night-shift`, for that mission, its approver read as a member
-- while the fleet lives); escalated, by the App or by what the function reads itself (a phase-0 PRD, a file changed since
-- the committee read it), it approves nothing. A member reads the decisions and writes none; nobody signed in runs the
-- function; a decision is never changed or deleted.
select set_config('request.jwt.claims', '', true);
do $$
declare
  ws uuid := (select id from public.workspaces where slug = 'initech');
  mission uuid;
  server uuid;
  repo uuid;
begin
  insert into public.missions (workspace_id, repo, fleet, number, title, goal, scope, mandate, status)
  values (ws, 'initech/nimbus-plan', 'night-shift', 2870, 'Alone', 'The fleet works alone.', '{"prds": [2805, 2806], "roadmaps": []}',
          '{"parallel": 1, "level": "alone"}', 'running')
  returning id into mission;
  insert into public.dossiers (workspace_id, home_repo, prd, kind, title, numbered_at) values (ws, 'initech/nimbus-plan', 2805, 'prd', 'Server', now())
  returning id into server;
  insert into public.dossiers (workspace_id, home_repo, prd, kind, title, numbered_at) values (ws, 'initech/nimbus-plan', 2806, 'prd', 'Repo', now())
  returning id into repo;
  insert into public.dossier_versions (dossier_id, kind, content, sha256, bytes, source, created_at) values
    (server, 'spec', E'---\nprd: 2805\nphase0: server\n---\n', repeat('a', 64), 30, 'kit', now() - interval '3 minutes'),
    (server, 'plan', 'plan', repeat('b', 64), 4, 'kit', now() - interval '3 minutes'),
    (server, 'before-after', '<html>', repeat('c', 64), 6, 'kit', now() - interval '3 minutes'),
    (repo, 'spec', E'---\nprd: 2806\n---\n', repeat('d', 64), 20, 'kit', now() - interval '3 minutes'),
    (repo, 'plan', 'plan', repeat('e', 64), 4, 'kit', now() - interval '3 minutes'),
    (repo, 'before-after', '<html>', repeat('f', 64), 6, 'kit', now() - interval '3 minutes');
  insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, to_fleet, mission_id, mission_key) values
    (ws, '/omni:committee 2805 --approve', 'initech/nimbus-plan', 'omni-app', 'night-shift', mission, format('mission:%s:prd:2805:approve:1', mission)),
    (ws, '/omni:committee 2805 --approve', 'initech/nimbus-plan', 'omni-app', 'night-shift', mission, format('mission:%s:prd:2805:approve:2', mission)),
    (ws, '/omni:committee 2806 --approve', 'initech/nimbus-plan', 'omni-app', 'night-shift', mission, format('mission:%s:prd:2806:approve:1', mission)),
    (ws, '/omni:committee 2805 --approve', 'initech/nimbus-plan', 'omni-app', 'night-shift', mission, format('mission:%s:prd:2805:approve:3', mission));
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, mission_id, mission_key)
    values (ws, '/omni:committee 2805 --approve', 'initech/nimbus-plan', 'omni-app', mission, format('mission:%s:prd:2805:approve:0', mission));
    raise exception 'FAIL: a committee job took the key of its 0th round';
  exception when check_violation then null; end;
  insert into pg_temp.ids values ('alone', mission), ('server', server), ('repo', repo);
end $$;

-- The record a committee job read: the three files at their hashes, three yes.
create function pg_temp.record(spec text default repeat('a', 64)) returns jsonb language sql as $$
  select jsonb_build_object(
    'author', null,
    'read', jsonb_build_array(jsonb_build_object('kind', 'spec', 'sha256', spec), jsonb_build_object('kind', 'plan', 'sha256', repeat('b', 64)),
                              jsonb_build_object('kind', 'before-after', 'sha256', repeat('c', 64))),
    'verdicts', jsonb_build_array(jsonb_build_object('role', 'pm', 'answer', 'yes', 'sentence', 'In scope.'),
                                  jsonb_build_object('role', 'architect', 'answer', 'yes', 'sentence', 'Reversible.'),
                                  jsonb_build_object('role', 'reviewer', 'answer', 'yes', 'sentence', 'Tested.')));
$$;
create function pg_temp.job(prd int, k int) returns uuid language sql as $$
  select j.id from public.runner_jobs j where j.mission_key = format('mission:%s:prd:%s:approve:%s', (select id from pg_temp.ids where name = 'alone'), prd, k);
$$;
grant execute on function pg_temp.record(text), pg_temp.job(int, int) to authenticated, service_role;

-- Nobody signed in records a decision, nor writes the table.
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028a1');
do $$
begin
  begin
    perform public.mission_decide_approval((select id from pg_temp.ids where name = 'alone'), 2805, pg_temp.job(2805, 1), pg_temp.record(), 'carried', '[]');
    raise exception 'FAIL: a member recorded a committee decision';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.mission_decisions (mission_id, prd, kind, job_id, verdicts, outcome)
    values ((select id from pg_temp.ids where name = 'alone'), 2805, 'approve', gen_random_uuid(), '[]', 'carried');
    raise exception 'FAIL: a member inserted a committee decision';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

set local role service_role;
do $$
declare
  mission uuid := (select id from pg_temp.ids where name = 'alone');
  got jsonb;
  again jsonb;
  a public.approvals;
begin
  -- Three yes on the files as they stand: carried, and the PRD approved by the fleet for this mission.
  got := public.mission_decide_approval(mission, 2805, pg_temp.job(2805, 1), pg_temp.record(), 'carried', '[]');
  if got ->> 'outcome' <> 'carried' or got ->> 'approval' is null then raise exception 'FAIL: three yes did not carry: %', got; end if;
  select * into a from public.approvals where id = (got ->> 'approval')::uuid;
  if (a.approver_login, a.fleet, a.mission_id, a.approved_by, a.approval_kind) is distinct from ('fleet night-shift'::text, 'night-shift'::text, mission, mission, 'product'::text)
     or jsonb_array_length(a.files) <> 3 then
    raise exception 'FAIL: the fleet''s approval is not the fleet''s, for its mission, pinning the three files: %', row(a.*);
  end if;
  -- A replay records nothing more and answers the same decision, whatever it is given.
  again := public.mission_decide_approval(mission, 2805, pg_temp.job(2805, 1), jsonb_set(pg_temp.record(), '{verdicts,0,answer}', '"maybe"'), 'escalated', '["late"]');
  if again <> got or (select count(*) from public.mission_decisions where job_id = pg_temp.job(2805, 1)) <> 1 then
    raise exception 'FAIL: a replayed committee job recorded a second decision: %', again;
  end if;
  -- Escalated by the App: nothing approved, its reasons kept.
  got := public.mission_decide_approval(mission, 2805, pg_temp.job(2805, 2), pg_temp.record(), 'escalated', '["the Reviewer answered no: Out of scope."]');
  if got ->> 'outcome' <> 'escalated' or got ->> 'approval' is not null or got -> 'why' <> '["the Reviewer answered no: Out of scope."]'::jsonb then
    raise exception 'FAIL: an escalated decision approved, or lost its reason: %', got;
  end if;
  -- A PRD whose phase-0 pull request approves it is never approved by the fleet, three yes or not.
  got := public.mission_decide_approval(mission, 2806, pg_temp.job(2806, 1), pg_temp.record(repeat('d', 64)), 'carried', '[]');
  if got ->> 'outcome' <> 'escalated' or got -> 'why' ->> 0 not like '%phase-0 pull request%' or got ->> 'approval' is not null then
    raise exception 'FAIL: the fleet approved a PRD born in the repository: %', got;
  end if;
  -- A file read at a hash that is no longer its latest: escalated, naming it.
  got := public.mission_decide_approval(mission, 2805, pg_temp.job(2805, 3), pg_temp.record(repeat('9', 64)), 'carried', '[]');
  if got ->> 'outcome' <> 'escalated' or got -> 'why' ->> 0 <> 'the spec changed after the committee read it' then
    raise exception 'FAIL: a decision on files that changed since was carried: %', got;
  end if;
  begin
    perform public.mission_decide_approval(mission, 2805, gen_random_uuid(), pg_temp.record(), 'carried', '[]');
    raise exception 'FAIL: a decision was recorded for a job that is no committee job of the mission';
  exception when no_data_found then null; end;
  begin
    insert into public.mission_decisions (mission_id, prd, kind, job_id, verdicts, outcome)
    values (mission, 2805, 'approve', gen_random_uuid(), '[]', 'carried');
    raise exception 'FAIL: the service role wrote a decision beside the function';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- The fleet's approval reads as a member's for the kit while the fleet lives; a member reads the decisions, writes none.
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028a1');
do $$
declare
  got jsonb := public.dossier_approval('initech/nimbus-plan', 2805);
begin
  if got #>> '{approval,approver,login}' <> 'fleet night-shift' or (got #>> '{approval,approver,member}')::boolean is not true then
    raise exception 'FAIL: the kit does not read the fleet''s approval as in force: %', got;
  end if;
  if (select count(*) from public.mission_decisions) <> 4 or (select count(*) from public.mission_decisions where outcome = 'carried') <> 1 then
    raise exception 'FAIL: a member does not read the committee''s decisions';
  end if;
  begin
    update public.mission_decisions set outcome = 'escalated';
    raise exception 'FAIL: a member changed a committee decision';
  exception when insufficient_privilege then null; end;
end $$;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028c1');
do $$
begin
  if exists (select 1 from public.mission_decisions) then raise exception 'FAIL: an account of another workspace read Initech''s committee decisions'; end if;
end $$;
reset role;


-- ── The PM writes the mission's own PRDs (PRD 2896 s12) ──
-- The PM's job takes a key of its own, mission:<id>:pm:<k>, once; a PRD it wrote is recorded `prd-added`, a row the cap left
-- `not-written`, both by the service role, role pm and actor agent; a member writes neither. The runners' fixed skills hold the
-- PM's four, so no repository allows its own skill under one of their names; a new PM hero reads the PM's new limit.
do $$
declare
  ws uuid := (select id from public.workspaces where slug = 'initech');
  mission uuid := (select id from pg_temp.ids where name = 'alone');
begin
  insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, to_fleet, mission_id, mission_key)
  values (ws, '/omni:roadmap --mission 2870 --cap 2', 'initech/nimbus-plan', 'omni-app', 'night-shift', mission, format('mission:%s:pm:1', mission));
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, mission_id, mission_key)
    values (ws, '/omni:roadmap --mission 2870 --cap 2', 'initech/nimbus-plan', 'omni-app', mission, format('mission:%s:pm:1', mission));
    raise exception 'FAIL: a PM job was sent twice under one key';
  exception when unique_violation then null; end;
  begin
    insert into public.runner_jobs (workspace_id, line, repo, sent_by_app, mission_id, mission_key)
    values (ws, '/omni:roadmap --mission 2870 --cap 2', 'initech/nimbus-plan', 'omni-app', mission, format('mission:%s:pm:0', mission));
    raise exception 'FAIL: a PM job took the key of its 0th round';
  exception when check_violation then null; end;
  insert into public.mission_events (mission_id, role, actor, kind, prd, sentence) values
    (mission, 'pm', 'agent', 'prd-added', 2807, 'PRD 2807 added by the fleet.'),
    (mission, 'pm', 'agent', 'not-written', null, 'Refunds by card: not written: the cap is 2.');
  if (select count(*) from public.mission_events where mission_id = mission and kind in ('prd-added', 'not-written')) <> 2 then
    raise exception 'FAIL: the PM''s events were not recorded';
  end if;
  if not (public.virtual_hero_roles() @> '[{"role": "pm", "limits": ["It never approves a PRD it wrote, nor one outside a mission''s committee."]}]'::jsonb) then
    raise exception 'FAIL: a new PM hero does not read its new limit';
  end if;
  if pg_get_functiondef('public.set_repository_runner_skill(uuid, text, text, boolean)'::regprocedure) !~ '''mega-roadmap''' then
    raise exception 'FAIL: the runners'' fixed skills lack the PM''s';
  end if;
end $$;
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028a1');
do $$
begin
  if not exists (select 1 from public.mission_events where kind = 'prd-added' and prd = 2807) then
    raise exception 'FAIL: a member does not read the PRDs the fleet added';
  end if;
  begin
    insert into public.mission_events (mission_id, role, actor, kind, prd, sentence)
    values ((select id from public.missions where number = 2870), 'pm', 'agent', 'prd-added', 2808, 'PRD 2808 added by the fleet.');
    raise exception 'FAIL: a member recorded a PRD the fleet added';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ── Mission requests (PRD omni-loop-24 s3) ──
-- Oona owns Initech, Pete is a member; NIGHT SHIFT stays at with-you, DAY SHIFT works alone. NIGHT SHIFT's runner holds
-- nimbus-apps (phase 0 on the server), DAY SHIFT's holds nimbus-apps and nimbus-brain; nimbus-plan keeps phase 0 on a pull request.
select set_config('request.jwt.claims', '', true);
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000024f1', 'oona@example.com'),
  ('00000000-0000-4000-8000-0000000024f2', 'pete@example.com');
insert into public.workspace_members (workspace_id, user_id, role)
select w.id, m.user_id, m.role
  from (values ('00000000-0000-4000-8000-0000000024f1'::uuid, 'owner'), ('00000000-0000-4000-8000-0000000024f2'::uuid, 'member')) as m (user_id, role)
  join public.workspaces w on w.slug = 'initech';
insert into public.players (workspace_id, user_id, display_name, hero, github_login)
select w.id, p.user_id, p.name, '{"v":1,"body":"girl","skin":0,"hair":0,"suit":0,"cape":0}', p.login
  from (values ('00000000-0000-4000-8000-0000000024f1'::uuid, 'OONA', 'oona-gh'), ('00000000-0000-4000-8000-0000000024f2'::uuid, 'PETE', 'pete-gh')) as p (user_id, name, login)
  join public.workspaces w on w.slug = 'initech';
-- Its PM, Architect and Reviewer are no matter here: the fleet's own guard is set aside for this one row.
alter table public.teams disable trigger teams_level_guard;
insert into public.teams (workspace_id, name, label, color, sort, kind, level)
select w.id, 'day-shift', 'DAY SHIFT', '#8bd450', 120, 'virtual', 'alone' from public.workspaces w where w.slug = 'initech';
alter table public.teams enable trigger teams_level_guard;
update public.repositories set phase0 = 'server' where full_name in ('initech/nimbus-apps', 'initech/nimbus-brain');
insert into public.runners (workspace_id, owner, name, fleet, repos)
select w.id, '00000000-0000-4000-8000-0000000024f2', r.name, r.fleet, r.repos
  from public.workspaces w,
       (values ('night-box', 'night-shift', '{initech/nimbus-apps}'::text[]), ('day-box', 'day-shift', '{initech/nimbus-apps,initech/nimbus-brain}'::text[])) as r (name, fleet, repos)
 where w.slug = 'initech';

-- Runs a request that must be refused with `state` (and `field` as its hint, when one), and checks nothing was kept.
create function pg_temp.request_refused(fleet text, goal text, repo text, state text, field text default null) returns void language plpgsql as $$
declare
  s text;
  h text;
begin
  perform public.mission_request_make((select id from public.workspaces where slug = 'initech'), fleet, goal, repo);
  raise exception 'FAIL: a request was not refused (%): % on %', state, goal, fleet;
exception when others then
  get stacked diagnostics s = returned_sqlstate, h = pg_exception_hint;
  if s like 'FAIL%' or s = 'P0001' then raise; end if;
  if s is distinct from state or (field is not null and h is distinct from field) then
    raise exception 'FAIL: a request was refused with % (%) instead of % (%)', s, h, state, field;
  end if;
end;
$$;
grant execute on function pg_temp.request_refused(text, text, text, text, text) to authenticated;

set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000024f2');
do $$
begin
  -- A member who is no owner, on a fleet below alone, is refused before anything is kept.
  perform pg_temp.request_refused('night-shift', 'Dark mode for quotes.', null, '42501', 'level');
  -- Several repositories held, none named; a goal blank, too long or over two lines; a fleet that is none.
  perform pg_temp.request_refused('day-shift', 'Dark mode for quotes.', null, '22023', 'repo');
  perform pg_temp.request_refused('day-shift', '   ', 'initech/nimbus-apps', '22023', 'goal');
  perform pg_temp.request_refused('day-shift', repeat('a', 301), 'initech/nimbus-apps', '22023', 'goal');
  perform pg_temp.request_refused('day-shift', E'Dark mode\nfor quotes.', 'initech/nimbus-apps', '22023', 'goal');
  perform pg_temp.request_refused('acme-shift', 'Dark mode for quotes.', null, 'P0002', 'fleet');
  -- A member writes no request and no job directly.
  begin
    insert into public.mission_requests (workspace_id, repo, fleet_key, goal, requested_login)
    select id, 'initech/nimbus-apps', 'day-shift', 'Sneaky.', 'pete-gh' from public.workspaces where slug = 'initech';
    raise exception 'FAIL: a member wrote a mission request directly';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
begin
  if exists (select 1 from public.mission_requests) or exists (select 1 from public.runner_jobs where line like '/omni:mission%') then
    raise exception 'FAIL: a refused request kept a row';
  end if;
end $$;

set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000024f1');
do $$
declare
  made jsonb;
  job  public.runner_jobs%rowtype;
begin
  -- The owner: on a repository whose phase 0 is a pull request, refused; on NIGHT SHIFT, the one repository its runner holds.
  perform pg_temp.request_refused('night-shift', 'Dark mode for quotes.', 'initech/nimbus-plan', '22023', 'phase0');
  made := public.mission_request_make((select id from public.workspaces where slug = 'initech'), 'night-shift', ' Dark mode for quotes — à l''écran ', null);
  if made ->> 'repo' is distinct from 'initech/nimbus-apps' or made ->> 'goal' is distinct from ' Dark mode for quotes — à l''écran ' then
    raise exception 'FAIL: the request was not kept word for word on the fleet''s repository: %', made;
  end if;
  select j.* into job from public.runner_jobs j where j.id = (made ->> 'job')::uuid;
  if job.line is distinct from '/omni:mission --request ' || (made ->> 'id') or job.to_fleet is distinct from 'night-shift'
     or job.repo is distinct from 'initech/nimbus-apps' or job.sent_by is distinct from '00000000-0000-4000-8000-0000000024f1' or job.status <> 'queued' then
    raise exception 'FAIL: the request''s job is not /omni:mission --request <id> for the fleet, sent by the owner: %', row_to_json(job);
  end if;
  if (select r.requested_login || ' ' || r.job_id::text from public.mission_requests r where r.id = (made ->> 'id')::uuid)
     is distinct from 'oona-gh ' || (made ->> 'job') then
    raise exception 'FAIL: the owner does not read the request with their login and its job';
  end if;
end $$;
reset role;

-- A member of DAY SHIFT at alone starts one on the repository they name; Carl, of Acme, reads none.
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000024f2');
select public.mission_request_make((select id from public.workspaces where slug = 'initech'), 'day-shift', 'Invoices in every region.', 'initech/nimbus-brain');
do $$
begin
  if (select count(*) from public.mission_requests) <> 2 then
    raise exception 'FAIL: a member does not read their workspace''s two requests';
  end if;
end $$;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028c1');
do $$
begin
  if exists (select 1 from public.mission_requests) then
    raise exception 'FAIL: a member of another workspace read a mission request';
  end if;
end $$;
reset role;

-- A request is never changed, but for its mission's number, filled once.
do $$
begin
  begin
    update public.mission_requests set goal = 'Something else.';
    raise exception 'FAIL: a request''s goal was changed';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.mission_requests;
    raise exception 'FAIL: a request was deleted';
  exception when insufficient_privilege then null; end;
end $$;

-- The runner, as Pete (no owner), pushes the goal-only brief of Oona's request: mission 2901 starts as Oona's, at alone above
-- NIGHT SHIFT's level, its job due on the App's ledger, the request taking its number. A second push starts nothing more.
create function pg_temp.goal_brief(fleet text, request text, extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select jsonb_build_object('kind', 'prds', 'fleet', fleet, 'goal', 'Dark mode for quotes.', 'measures', '[]'::jsonb,
    'scope', jsonb_build_object('prds', '[]'::jsonb, 'roadmaps', '[]'::jsonb),
    'mandate', jsonb_build_object('parallel', 2, 'level', 'alone', 'hardToRevert', 0.6, 'ownPrds', 10, 'resumes', 3))
    || case when request is null then '{}'::jsonb else jsonb_build_object('request', request) end || extra;
$$;
grant execute on function pg_temp.goal_brief(text, text, jsonb) to authenticated;
create temporary table asked_ids on commit drop as select r.id, r.fleet_key from public.mission_requests r;
grant select on asked_ids to authenticated;
-- Pushed new (PRD omni-loop-44): the next mission of nimbus-apps is 2901, its number the server's.
select pg_temp.next_is('initech/nimbus-apps', 2901);

set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000024f2');
do $$
declare
  asked uuid := (select id from asked_ids where fleet_key = 'night-shift');
  done  jsonb;
  files jsonb := jsonb_build_array(jsonb_build_object('kind', 'mission-record', 'content', E'---\ngoal: Dark mode for quotes.\n---\n'));
  h     text;
begin
  -- Without its request, Pete cannot file a mission at alone above NIGHT SHIFT's level.
  begin
    perform public.mission_push('initech/nimbus-apps', null, 'Dark mode', pg_temp.goal_brief('night-shift', null), files, pg_temp.key('2901'));
    raise exception 'FAIL: a member filed a goal-only mission above the fleet''s level';
  exception when insufficient_privilege then null; end;
  -- A goal-only brief below alone, or with no PRD for the PM to write, is refused for its scope.
  begin
    perform public.mission_push('initech/nimbus-apps', null, 'Dark mode', pg_temp.goal_brief('day-shift', null, '{"mandate": {"parallel": 2, "level": "with-you", "ownPrds": 10}}'), files, pg_temp.key('2901'));
    raise exception 'FAIL: a goal-only mission was filed below alone';
  exception when invalid_parameter_value then
    get stacked diagnostics h = pg_exception_hint;
    if h is distinct from 'scope' then raise exception 'FAIL: a goal-only mission below alone was refused for %', h; end if;
  end;
  begin
    perform public.mission_push('initech/nimbus-apps', null, 'Dark mode', pg_temp.goal_brief('day-shift', null, '{"mandate": {"parallel": 2, "level": "alone", "ownPrds": 0}}'), files, pg_temp.key('2901'));
    raise exception 'FAIL: a goal-only mission was filed with ownPrds 0';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.mission_push('initech/nimbus-apps', null, 'Dark mode', pg_temp.goal_brief('night-shift', 'not-a-uuid'), files, pg_temp.key('2901'));
    raise exception 'FAIL: a request that is no uuid was taken';
  exception when invalid_parameter_value then null; end;

  -- Pushed new, the request's mission takes the next number, and starts as its person's (AC-7); the refused pushes above
  -- took no number and left no key behind.
  done := public.mission_push('initech/nimbus-apps', null, 'Dark mode', pg_temp.goal_brief('night-shift', asked::text), files, pg_temp.key('2901'));
  if done #>> '{mission,status}' is distinct from 'running' or (done #>> '{mission,started}')::boolean is not true
     or done #>> '{mission,number}' is distinct from '2901' then
    raise exception 'FAIL: the request''s mission did not start as 2901: %', done;
  end if;
  -- The same push again, its key the same: the same mission, started once.
  done := public.mission_push('initech/nimbus-apps', null, 'Dark mode', pg_temp.goal_brief('night-shift', asked::text), files, pg_temp.key('2901'));
  if (done #>> '{mission,started}')::boolean is not false or (done #>> '{mission,created}')::boolean is not false
     or done #>> '{mission,number}' is distinct from '2901' then
    raise exception 'FAIL: a second push of the same key started or made a mission again: %', done;
  end if;

  -- DAY SHIFT's request names nimbus-brain: pushed from nimbus-apps, it is ignored, and the mission stays a draft.
  done := public.mission_push('initech/nimbus-apps', null, 'Invoices', pg_temp.goal_brief('day-shift', (select id from asked_ids where fleet_key = 'day-shift')::text),
                              files, pg_temp.key('2902'));
  if done #>> '{mission,status}' is distinct from 'draft' or done #>> '{mission,number}' is distinct from '2902' then
    raise exception 'FAIL: a request of another repository started a mission: %', done;
  end if;
  -- A request that is none (of another workspace, say) is ignored too.
  done := public.mission_push('initech/nimbus-apps', null, 'Elsewhere', pg_temp.goal_brief('day-shift', '3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f'),
                              files, pg_temp.key('2903'));
  if done #>> '{mission,status}' is distinct from 'draft' or done #>> '{mission,number}' is distinct from '2903' then
    raise exception 'FAIL: an unknown request started a mission: %', done;
  end if;
end $$;
reset role;
do $$
declare
  m public.missions%rowtype;
begin
  select x.* into m from public.missions x where x.repo = 'initech/nimbus-apps' and x.number = 2901;
  if m.started_by is distinct from '00000000-0000-4000-8000-0000000024f1' or m.mandate ->> 'level' <> 'alone' or m.next_wake_at is null then
    raise exception 'FAIL: the request''s mission is not started by Oona at alone: %', row_to_json(m);
  end if;
  if (select string_agg(e.actor || ': ' || e.sentence, ' | ') from public.mission_events e where e.mission_id = m.id and e.kind = 'started')
     is distinct from 'oona-gh: oona-gh started the mission.' then
    raise exception 'FAIL: the started event is not Oona''s, once';
  end if;
  if (select r.mission_number from public.mission_requests r join asked_ids a on a.id = r.id where a.fleet_key = 'night-shift') is distinct from 2901
     or exists (select 1 from public.mission_requests r join asked_ids a on a.id = r.id where a.fleet_key = 'day-shift' and r.mission_number is not null) then
    raise exception 'FAIL: the requests'' mission numbers are not what the pushes started';
  end if;
  if not exists (select 1 from public.background_jobs j where j.kind = 'mission' and j.key = 'mission:' || m.id::text) then
    raise exception 'FAIL: the started mission has no job on the App''s ledger';
  end if;
  -- Its number is filled once.
  begin
    update public.mission_requests r set mission_number = 2999 from asked_ids a where a.id = r.id and a.fleet_key = 'night-shift';
    raise exception 'FAIL: a request''s mission number was changed';
  exception when insufficient_privilege then null; end;
  -- A goal-only mission never goes below alone.
  begin
    update public.missions set mandate = mandate || '{"level": "with-you"}' where id = m.id;
    raise exception 'FAIL: a goal-only mission went below alone';
  exception when check_violation then null; end;
end $$;

-- ── Numbered by its page (PRD omni-loop-44) ──
-- nimbus-brain's highest mission is 3508, made from its issue before the counter was: its migration, run again, seeds the
-- counter there, and never lowers one it already holds.
insert into public.missions (workspace_id, repo, fleet, number, title, goal, scope)
select w.id, 'initech/nimbus-brain', 'night-shift', 3508, 'The inbox', 'The inbox, built on the design system.', '{"prds": [2803], "roadmaps": []}'::jsonb
  from public.workspaces w where w.slug = 'initech';
\ir ../migrations/20270130110000_mission_numbered_by_page.sql
create function pg_temp.counter(p_repo text) returns integer language sql as $$
  select c.last_number from public.mission_counters c join public.workspaces w on w.id = c.workspace_id
   where w.slug = 'initech' and c.repo = p_repo;
$$;
do $$
begin
  if pg_temp.counter('initech/nimbus-brain') is distinct from 3508 then
    raise exception 'FAIL: the counter is not seeded at the repository''s highest mission: %', pg_temp.counter('initech/nimbus-brain');
  end if;
  if pg_temp.counter('initech/nimbus-apps') is distinct from 2903 then
    raise exception 'FAIL: the migration run again moved a counter: %', pg_temp.counter('initech/nimbus-apps');
  end if;
end $$;

-- A push that must be refused for its mission's number or key: SQLSTATE 22023 and `mission` as its hint.
create function pg_temp.number_refused(mission integer, new_key uuid, why text) returns void language plpgsql as $$
declare
  h text;
begin
  perform public.mission_push('initech/nimbus-brain', mission, 'Paid online', pg_temp.brief(), pg_temp.files(), new_key);
  raise exception 'FAIL: % was not refused', why;
exception when invalid_parameter_value then
  get stacked diagnostics h = pg_exception_hint;
  if h is distinct from 'mission' then raise exception 'FAIL: % was refused for % instead of its mission', why, h; end if;
end;
$$;

set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028a1');
do $$
declare
  got    jsonb;
  before integer := (select count(*) from public.missions);
  m      text;
begin
  -- AC-1: no number and a new key, the next mission, in draft, its number in the reply.
  got := public.mission_push('initech/nimbus-brain', null, 'Paid online', pg_temp.brief(), pg_temp.files(), pg_temp.key('brain-1'));
  if got #>> '{mission,number}' is distinct from '3509' or got #>> '{mission,status}' is distinct from 'draft'
     or (got #>> '{mission,created}')::boolean is not true then
    raise exception 'FAIL: a new mission is not 3509 in draft: %', got;
  end if;
  if not exists (select 1 from public.missions x where x.repo = 'initech/nimbus-brain' and x.number = 3509 and x.status = 'draft'
                                                and x.id = (got #>> '{mission,id}')::uuid)
     or not exists (select 1 from public.dossiers d where d.id = (got ->> 'id')::uuid and d.kind = 'mission' and d.prd = 3509
                                                   and d.home_repo = 'initech/nimbus-brain') then
    raise exception 'FAIL: mission 3509 has no row or no page of its number';
  end if;
  -- AC-2: the same key again, the same mission, nothing created.
  got := public.mission_push('initech/nimbus-brain', null, 'Paid online', pg_temp.brief(), pg_temp.files(), pg_temp.key('brain-1'));
  if got #>> '{mission,number}' is distinct from '3509' or (got #>> '{mission,created}')::boolean is not false
     or got -> 'added' <> '[]'::jsonb or (select count(*) from public.missions) <> before + 1 then
    raise exception 'FAIL: the same key made a second mission: %', got;
  end if;
  -- AC-3: a number with no mission is refused, nothing created.
  begin
    perform public.mission_push('initech/nimbus-brain', 4000, 'Paid online', pg_temp.brief(), pg_temp.files());
    raise exception 'FAIL: a number with no mission was taken';
  exception when object_not_in_prerequisite_state then
    get stacked diagnostics m = message_text;
    if m is distinct from 'a new mission takes --new' then raise exception 'FAIL: a number with no mission was refused with: %', m; end if;
  end;
  if exists (select 1 from public.missions x where x.number = 4000) or exists (select 1 from public.dossiers d where d.kind = 'mission' and d.prd = 4000) then
    raise exception 'FAIL: a refused number left a mission or a page behind';
  end if;
  -- AC-4: mission 3508, made from its issue, updates as before and keeps its number.
  got := public.mission_push('initech/nimbus-brain', 3508, 'The inbox', pg_temp.brief('{"goal": "The inbox, built on the design system, for every member."}'),
                             pg_temp.files(E'---\nmission: 3508\n---\n'));
  if got #>> '{mission,number}' is distinct from '3508' or (got #>> '{mission,created}')::boolean is not false
     or (select x.goal from public.missions x where x.repo = 'initech/nimbus-brain' and x.number = 3508) <> 'The inbox, built on the design system, for every member.' then
    raise exception 'FAIL: mission 3508 did not update as before: %', got;
  end if;
  -- No number and no key; a number and a key; a key another repository's mission took: refused, nothing taken.
  perform pg_temp.number_refused(null, null, 'a push with no number and no key');
  perform pg_temp.number_refused(3508, pg_temp.key('brain-9'), 'a push with a number and a key');
  perform pg_temp.number_refused(null, pg_temp.key('2860'), 'a key of another repository''s mission');
  if (select count(*) from public.missions) <> before + 1 then raise exception 'FAIL: a refused push made a mission'; end if;
  -- The next new mission is 3510.
  got := public.mission_push('initech/nimbus-brain', null, 'Invoices', pg_temp.brief(), pg_temp.files(), pg_temp.key('brain-2'));
  if got #>> '{mission,number}' is distinct from '3510' then raise exception 'FAIL: the next new mission is not 3510: %', got; end if;
end $$;
reset role;

-- AC-5: the last mission, 3510, is deleted with its page; its number is never given again.
delete from public.missions where repo = 'initech/nimbus-brain' and number = 3510;
delete from public.dossiers where kind = 'mission' and home_repo = 'initech/nimbus-brain' and prd = 3510;
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028a1');
do $$
declare
  got jsonb;
begin
  got := public.mission_push('initech/nimbus-brain', null, 'Invoices', pg_temp.brief(), pg_temp.files(), pg_temp.key('brain-3'));
  if got #>> '{mission,number}' is distinct from '3511' then raise exception 'FAIL: a deleted mission''s number was given again: %', got; end if;
  -- No signed-in person reads or writes the counter.
  begin perform 1 from public.mission_counters limit 1; raise exception 'FAIL: a member read the mission counters';
  exception when insufficient_privilege then null; end;
  begin update public.mission_counters set last_number = 1; raise exception 'FAIL: a member set a mission counter';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.mission_counters (workspace_id, repo, last_number) select id, 'initech/nimbus-apps', 1 from public.workspaces where slug = 'initech';
    raise exception 'FAIL: a member wrote a mission counter';
  exception when insufficient_privilege then null; end;
  begin delete from public.mission_counters; raise exception 'FAIL: a member deleted a mission counter';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$
begin
  begin perform 1 from public.mission_counters limit 1; raise exception 'FAIL: anon read the mission counters';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- A decision is never changed or deleted, even by the table's owner; a retired fleet's approval no longer reads as a member's.
do $$
begin
  begin
    update public.mission_decisions set outcome = 'escalated';
    raise exception 'FAIL: a committee decision was updated';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.mission_decisions;
    raise exception 'FAIL: a committee decision was deleted';
  exception when insufficient_privilege then null; end;
  update public.teams set retired_at = now() where name = 'night-shift';
end $$;
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000028a1');
do $$
begin
  if (public.dossier_approval('initech/nimbus-plan', 2805) #>> '{approval,approver,member}')::boolean is not false then
    raise exception 'FAIL: a retired fleet''s approval still reads as a member''s';
  end if;
end $$;
reset role;

rollback;
