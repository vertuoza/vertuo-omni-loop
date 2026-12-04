-- A mission is numbered by its page on Omni, not by a GitHub issue (PRD omni-loop-44 s1, docs: the PRD's spec on its page,
-- Solution). It runs after 20270129130000_mission_requests.sql, which last set mission_push().
--
-- - mission_counters: one row per workspace and repository, the last mission number given there. Seeded at each repository's
--   highest mission number (its missions' and its mission pages'), so the next mission of a repository whose highest is 3508
--   is 3509, and a number is never given twice, even once its mission is deleted. Nobody signed in reads or writes it:
--   mission_push() does, as its owner.
-- - missions.new_key: the one-time key of the push that created the mission (`omni mission push --new`), unique, so the same
--   push sent again after a lost reply makes no second mission. Null for a mission numbered by its issue.
-- - mission_push() takes `p_new_key`, and `p_mission` may be null:
--   - no number: a new mission. Under its counter's row lock (two pushes at once never get the same number) the push answers
--     the mission its key already made, or takes the next number above the counter and the repository's highest mission, then
--     creates the page and the row in draft as before, the key stored on the row. No number and no key is refused (22023), as
--     is a key another repository's mission holds;
--   - a number: the push only updates a mission that already exists in the repository; a number with no mission is refused
--     (55000) `a new mission takes --new`. A number and a key together are refused (22023). Missions numbered by their issue
--     keep working as before;
--   - a brief's `request` is linked to the number the push resolved; the reply's `mission` adds `number`.
--   Its old five-argument signature is dropped: a call naming the five arguments reaches the new one, `p_new_key` null.
--
-- Laws kept: only a person merges (N-PRODUCT-15): nothing here merges; a member reaches their own workspace's missions only
-- (BR-PRODUCT-63, never#5): the workspace is still repo_workspace()'s, and the counter is read by nobody signed in; no
-- membership, ask session, AI key, agent link or game ledger row is read or written beyond membership checks (BR-PRODUCT-28,
-- 29, 39, 59, 64, N-PRODUCT-16); a person's words are never reworded (BL-ASK-1): the brief is stored as pushed.
--
-- Every statement can run twice: run again, the seed only raises a counter. Nobody's grants change on an existing table.
-- Proven by supabase/checks/missions.sql (its Numbered by its page section) and supabase/checks/omni_bug_team.sql.
-- Rollback: a follow-up migration drops mission_push(text, integer, text, jsonb, jsonb, uuid), restores mission_push() of
-- 20270129130000_mission_requests.sql with its grants, and drops missions.new_key and mission_counters; the missions made
-- meanwhile keep their numbers.

-- ── The counter ─────────────────────────────────────────────────────────────────

create table if not exists public.mission_counters (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  repo         text not null constraint mission_counters_repo_shape check (repo ~ '^[a-z0-9_.-]+/[a-z0-9_.-]+$' and char_length(repo) <= 200),
  last_number  integer not null constraint mission_counters_last_number_shape check (last_number >= 0),
  primary key (workspace_id, repo)
);

comment on table public.mission_counters is
  'PRD omni-loop-44: the last mission number given in each workspace''s repository. Written by mission_push() alone, under its row''s lock; read by nobody signed in.';
comment on column public.mission_counters.repo is 'owner/name, in lower case: the repository the missions are numbered in (missions.repo).';
comment on column public.mission_counters.last_number is 'The last number given there; the next new mission takes the one above it, and above the repository''s highest mission.';

alter table public.mission_counters enable row level security;
revoke all on public.mission_counters from public, anon, authenticated, service_role;

-- Each repository's highest mission number, its missions' and its mission pages' (a deleted mission may leave its page).
insert into public.mission_counters as c (workspace_id, repo, last_number)
select h.workspace_id, h.repo, max(h.number)
  from (select m.workspace_id, m.repo, m.number from public.missions m
        union all
        select d.workspace_id, d.home_repo, d.prd from public.dossiers d
         where d.kind = 'mission' and d.home_repo is not null and d.prd is not null) h
 group by h.workspace_id, h.repo
on conflict (workspace_id, repo) do update set last_number = greatest(c.last_number, excluded.last_number);

-- ── The one-time key ────────────────────────────────────────────────────────────

alter table public.missions add column if not exists new_key uuid constraint missions_new_key_key unique;

comment on column public.missions.new_key is
  'The one-time key of the push that created it (omni mission push --new, PRD omni-loop-44): the same push again answers this mission. Null for a mission numbered by its issue.';
comment on column public.missions.number is
  'Its number in the repository: given by the server (mission_counters) since PRD omni-loop-44, its issue''s before.';

-- ── The push ────────────────────────────────────────────────────────────────────

drop function if exists public.mission_push(text, integer, text, jsonb, jsonb);

-- As 20270129130000_mission_requests.sql, with a new mission's number taken from the counter, and a number with no mission refused.
-- Answers {id, added, unchanged, mission: {id, number, status, created, started}}.
create or replace function public.mission_push(p_repo text, p_mission integer, p_title text, p_brief jsonb, p_artifacts jsonb,
                                               p_new_key uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller    uuid := (select auth.uid());
  v_repo    text := lower(btrim(coalesce(p_repo, '')));
  v_title   text := btrim(coalesce(p_title, ''));
  brief     jsonb := coalesce(p_brief, 'null'::jsonb);
  v_kind    text;
  v_scope   jsonb;
  v_fleet   text;
  v_goal    text;
  pick      record;
  target    public.dossiers%rowtype;
  item      jsonb;
  kinds     text[] := '{}';
  v_version integer;
  added     jsonb := '[]'::jsonb;
  unchanged jsonb := '[]'::jsonb;
  made      public.missions%rowtype;
  v_created boolean;
  was       text;
  asked     public.mission_requests%rowtype;
  v_started boolean := false;
  v_number  integer := p_mission;
  keyed     public.missions%rowtype;
  v_last    integer;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if v_repo !~ '^[a-z0-9_.-]+/[a-z0-9_.-]+$' or char_length(v_repo) > 200 then
    raise exception 'A push names its repository as owner/name.' using errcode = '22023', hint = 'repo';
  end if;
  if p_mission is null and p_new_key is null then
    raise exception 'A push names its mission''s number, or carries a new mission''s one-time key.' using errcode = '22023', hint = 'mission';
  end if;
  if p_mission is not null and p_new_key is not null then
    raise exception 'A push names its mission''s number or a new mission''s key, not both.' using errcode = '22023', hint = 'mission';
  end if;
  if p_mission is not null and p_mission <= 0 then
    raise exception 'A mission''s number is a positive whole number.' using errcode = '22023', hint = 'mission';
  end if;
  if char_length(v_title) not between 1 and 200 then
    raise exception 'A push carries a title of 1 to 200 characters.' using errcode = '22023', hint = 'title';
  end if;
  if jsonb_typeof(brief) is distinct from 'object' then
    raise exception 'A mission push carries its brief as an object.' using errcode = '22023', hint = 'brief';
  end if;
  -- One test at a time: a kind that is no text is refused before it is read as one.
  if brief ? 'kind' and jsonb_typeof(brief -> 'kind') is distinct from 'string' then
    raise exception 'kind: prds or omni-bugs.' using errcode = '22023', hint = 'kind';
  end if;
  v_kind := coalesce(brief ->> 'kind', 'prds');
  if v_kind not in ('prds', 'omni-bugs') then
    raise exception 'kind: prds or omni-bugs.' using errcode = '22023', hint = 'kind';
  end if;
  v_fleet := btrim(coalesce(brief ->> 'fleet', ''));
  v_goal := btrim(coalesce(brief ->> 'goal', ''));
  if char_length(v_goal) not between 1 and 500 then
    raise exception 'goal: one sentence of 1 to 500 characters.' using errcode = '22023', hint = 'goal';
  end if;
  if not public.mission_measures_ok(coalesce(brief -> 'measures', '[]'::jsonb)) then
    raise exception 'measures: 0 to 5, each a sign, how it is read and a target.' using errcode = '22023', hint = 'measures';
  end if;
  if v_kind = 'omni-bugs' then
    v_scope := coalesce(brief -> 'scope', '{"prds": [], "roadmaps": []}'::jsonb);
    if v_scope <> '{"prds": [], "roadmaps": []}'::jsonb then
      raise exception 'scope: an omni-bugs mission takes the reported bugs, no PRD and no roadmap.' using errcode = '22023', hint = 'scope';
    end if;
  else
    -- A goal-only brief (PRD omni-loop-24) names nothing: its PM writes the PRDs, at alone only.
    v_scope := coalesce(brief -> 'scope', '{"prds": [], "roadmaps": []}'::jsonb);
    if v_scope = '{"prds": [], "roadmaps": []}'::jsonb then
      if not public.mission_goal_only_ok(v_scope, brief -> 'mandate') then
        raise exception 'scope: a goal-only mission works alone, its PM writing 1 to 10 PRDs (ownPrds).' using errcode = '22023', hint = 'scope';
      end if;
    elsif not public.mission_scope_ok(v_scope) then
      raise exception 'scope: PRDs and roadmaps of the repository, one at least.' using errcode = '22023', hint = 'scope';
    end if;
  end if;
  if not public.mission_mandate_ok(coalesce(brief -> 'mandate', '{"parallel": 2}'::jsonb)) then
    raise exception 'mandate: parallel is 1 to 4.' using errcode = '22023', hint = 'mandate';
  end if;
  if brief ? 'request' and not (jsonb_typeof(brief -> 'request') = 'string'
                                and (brief ->> 'request') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'request: a mission request''s id, a uuid.' using errcode = '22023', hint = 'request';
  end if;
  if p_artifacts is null or jsonb_typeof(p_artifacts) <> 'array' then
    raise exception 'The artifacts are a list of {kind, content}.' using errcode = '22023', hint = 'artifacts';
  end if;
  for item in select value from jsonb_array_elements(p_artifacts) loop
    if jsonb_typeof(item) <> 'object' or not public.dossier_takes('mission', coalesce(item ->> 'kind', ''))
       or jsonb_typeof(item -> 'content') is distinct from 'string' then
      raise exception 'Each artifact is {kind, content}, its kind mission-record or brief.' using errcode = '22023', hint = 'artifacts';
    end if;
    if (item ->> 'kind') = any (kinds) then
      raise exception 'Each kind is sent once: % came twice.', item ->> 'kind' using errcode = '22023', hint = 'artifacts';
    end if;
    kinds := kinds || (item ->> 'kind');
  end loop;
  if not ('mission-record' = any (kinds)) then
    raise exception 'A mission push carries its mission.md, as mission-record.' using errcode = '22023', hint = 'artifacts';
  end if;

  select * into pick from public.repo_workspace(caller, v_repo);
  if pick.workspace_id is null then
    raise exception '%', pick.refusal using errcode = '42501';
  end if;
  if not exists (select 1 from public.teams t
                  where t.workspace_id = pick.workspace_id and t.name = v_fleet and t.kind = 'virtual' and t.retired_at is null) then
    raise exception 'fleet: % is no Virtual Fleet of this workspace.', coalesce(nullif(v_fleet, ''), 'none') using errcode = '22023', hint = 'fleet';
  end if;

  -- Its number (PRD omni-loop-44). A new mission's comes from the counter, under its row's lock, so two pushes at once never
  -- take the same one: the second waits, then finds the first's key, or takes the number after it.
  if p_new_key is not null then
    insert into public.mission_counters (workspace_id, repo, last_number) values (pick.workspace_id, v_repo, 0)
    on conflict (workspace_id, repo) do nothing;
    select c.last_number into v_last from public.mission_counters c
     where c.workspace_id = pick.workspace_id and c.repo = v_repo
       for update;
    select m.* into keyed from public.missions m where m.new_key = p_new_key;
    if keyed.id is not null and (keyed.workspace_id, keyed.repo) is distinct from (pick.workspace_id, v_repo) then
      raise exception 'This key is another mission''s: a new mission takes a key of its own.' using errcode = '22023', hint = 'mission';
    end if;
    if keyed.id is not null then
      v_number := keyed.number;
    else
      -- Above the counter and above any number the repository holds, so a mission numbered by its issue is never met again.
      select greatest(v_last,
                      coalesce((select max(m.number) from public.missions m where m.workspace_id = pick.workspace_id and m.repo = v_repo), 0),
                      coalesce((select max(d.prd) from public.dossiers d
                                 where d.workspace_id = pick.workspace_id and d.home_repo = v_repo and d.kind = 'mission'), 0)) + 1
        into v_number;
      update public.mission_counters c set last_number = v_number
       where c.workspace_id = pick.workspace_id and c.repo = v_repo;
    end if;
  elsif not exists (select 1 from public.missions m
                     where m.workspace_id = pick.workspace_id and m.repo = v_repo and m.number = p_mission) then
    raise exception 'a new mission takes --new' using errcode = '55000', hint = 'mission';
  end if;

  -- A mission's kind is its first push's.
  select m.kind into was from public.missions m
   where m.workspace_id = pick.workspace_id and m.repo = v_repo and m.number = v_number;
  if was is not null and was <> v_kind then
    raise exception 'kind: mission #% is of kind %, which a push never changes.', v_number, was using errcode = '22023', hint = 'kind';
  end if;

  -- The request it came from (PRD omni-loop-24): one of this workspace, repository and fleet that no other mission took, whose
  -- person is still a member, and an owner or on a fleet at alone. Any other is ignored. A later push of the same mission finds
  -- it again, so the level stays checked against the request's person, but starts nothing more.
  if brief ? 'request' then
    select r.* into asked from public.mission_requests r
     where r.id = (brief ->> 'request')::uuid and r.workspace_id = pick.workspace_id and r.repo = v_repo and r.fleet_key = v_fleet
       and (r.mission_number is null or r.mission_number = v_number) and r.requested_by is not null
       and exists (select 1 from public.workspace_members m
                    where m.workspace_id = pick.workspace_id and m.user_id = r.requested_by
                      and (m.role = 'owner' or exists (select 1 from public.teams t
                                                        where t.workspace_id = pick.workspace_id and t.name = v_fleet and t.level = 'alone')))
       for update;
  end if;

  -- Its page: the dossier keyed by the workspace, the repository and the mission's number.
  insert into public.dossiers (workspace_id, home_repo, kind, prd, title, opened_by, numbered_at)
  values (pick.workspace_id, v_repo, 'mission', v_number, v_title, caller, now())
  on conflict (workspace_id, home_repo, kind, prd) do nothing;
  select d.* into target from public.dossiers d
   where d.workspace_id = pick.workspace_id and d.home_repo = v_repo and d.kind = 'mission' and d.prd = v_number
     for update;
  update public.dossiers d set title = v_title where d.id = target.id and d.title is distinct from v_title;

  for item in select value from jsonb_array_elements(p_artifacts) loop
    v_version := public.dossier_add_version(target.id, item ->> 'kind', item ->> 'content', 'kit', caller);
    if v_version is null then
      unchanged := unchanged || to_jsonb(item ->> 'kind');
    else
      added := added || jsonb_build_object('kind', item ->> 'kind', 'version', v_version);
    end if;
  end loop;

  -- Its row: created in draft, with its key; a later push changes the brief's fields only when one changed, never the
  -- status, the kind, the key, who started it or when it wakes. For a request's mission, the level is checked against the
  -- request's person.
  if asked.id is not null then
    perform set_config('omni.mission_request_by', asked.requested_by::text, true);
  end if;
  v_created := was is null;
  insert into public.missions as m (workspace_id, repo, fleet, number, title, goal, measures, scope, mandate, kind, new_key)
  values (pick.workspace_id, v_repo, v_fleet, v_number, v_title, v_goal, coalesce(brief -> 'measures', '[]'::jsonb),
          v_scope, coalesce(brief -> 'mandate', '{"parallel": 2}'::jsonb), v_kind, p_new_key)
  on conflict (workspace_id, repo, number) do update
     set fleet = excluded.fleet, title = excluded.title, goal = excluded.goal, measures = excluded.measures,
         scope = excluded.scope, mandate = excluded.mandate, updated_at = now()
   where (m.fleet, m.title, m.goal, m.measures, m.scope, m.mandate)
         is distinct from (excluded.fleet, excluded.title, excluded.goal, excluded.measures, excluded.scope, excluded.mandate);
  perform set_config('omni.mission_request_by', '', true);
  select m.* into made from public.missions m
   where m.workspace_id = pick.workspace_id and m.repo = v_repo and m.number = v_number;

  -- The request's mission starts as its person's own Start, once: their id, their login on the event, its job due at once.
  if asked.id is not null and asked.mission_number is null and made.status = 'draft' then
    update public.missions m set status = 'running', started_by = asked.requested_by, next_wake_at = now(), updated_at = now()
     where m.id = made.id and m.status = 'draft';
    insert into public.mission_events (mission_id, at, role, actor, kind, sentence)
    values (made.id, now(), 'supervisor', asked.requested_login, 'started', asked.requested_login || ' started the mission.');
    update public.mission_requests r set mission_number = v_number where r.id = asked.id;
    perform public.background_job_refresh('mission', 'mission:' || made.id::text, v_repo, jsonb_build_object('mission', made.id), 0,
                                          'mission:' || made.id::text);
    v_started := true;
    select m.* into made from public.missions m where m.id = made.id;
  end if;

  return jsonb_build_object('id', target.id, 'added', added, 'unchanged', unchanged,
    'mission', jsonb_build_object('id', made.id, 'number', made.number, 'status', made.status, 'created', v_created, 'started', v_started));
end;
$$;

revoke execute on function public.mission_push(text, integer, text, jsonb, jsonb, uuid) from public, anon;
grant execute on function public.mission_push(text, integer, text, jsonb, jsonb, uuid) to authenticated;
