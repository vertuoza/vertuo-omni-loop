-- The Reviewer's round 3, after a round-1 pass (bug #3439, decided by pierrederval on 2026-12-01). It runs after
-- 20270129140000_mission_plan_tech.sql, which last set a mission key's shape and mission_job_role(), and
-- 20270125160000_qa_turn.sql, which last set the heroes' defaults.
--
-- - runner_jobs.mission_key: a run's step also takes `…:review:3` (and its resume): the Reviewer's round 3, which reviews the
--   fix of round 2's findings once round 1 passed and a moved head sent round 2. Unique, so a replay sends it once; a fourth
--   round has no key.
-- - mission_job_role(): `…:review:3` is the Reviewer's, as rounds 1 and 2 are.
-- - virtual_hero_roles(): the Reviewer's last limit becomes `It asks for changes in two rounds at most.` (it said `It reviews
--   two rounds at most.`): the list kit/lib/virtual-fleet/roles.ts holds (apps/galaxy/src/virtual-fleets/roles-sql.test.ts
--   holds the two equal). A Reviewer whose limits are still the six it was made with takes the new one; a hero a person
--   changed keeps what they made of it.
--
-- Laws kept: no membership, ask session, AI key, agent link, answer or ledger row is read or written (BR-PRODUCT-12, 28, 29, 39,
-- 59, 63, 64); no mission event is written (N-PRODUCT-16).
--
-- Every statement can run twice. Nobody's grants change.
-- Proven by supabase/checks/mission_product_prd.sql.
-- Rollback: once no row holds a `:review:3` key, a follow-up migration restores runner_jobs_mission_key_shape and
-- mission_job_role() of 20270129140000_mission_plan_tech.sql, and virtual_hero_roles() of 20270125160000_qa_turn.sql. A
-- Reviewer keeps its limits until a person changes them.

-- ── A step takes round 3 ────────────────────────────────────────────────────────

alter table public.runner_jobs drop constraint if exists runner_jobs_mission_key_shape;
alter table public.runner_jobs add constraint runner_jobs_mission_key_shape check (
  mission_key is null
  or mission_key ~ '^mission:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:(prd:([1-9][0-9]*|[a-z][a-z0-9]*(-[a-z][a-z0-9]*)*-[1-9][0-9]{0,9}):(run:[1-9][0-9]*(:review:[123]|:fix:1|:qa:[12]|:qa-fix:1:[1-5])?(:resume:([1-9]|10))?|approve:[1-9][0-9]*(:resume:([1-9]|10))?|repair:[1-9][0-9]*)|prd:[a-z][a-z0-9]*(-[a-z][a-z0-9]*)*-[1-9][0-9]{0,9}:tech:[1-9][0-9]*(:resume:([1-9]|10))?|pm:[1-9][0-9]*(:resume:([1-9]|10))?|stuck:[1-9][0-9]*|retro:([1-9][0-9]*|mission)|bug:[1-9][0-9]*:run:[1-9][0-9]*)$');

comment on column public.runner_jobs.mission_key is
  'The step of its mission a job is (PRD 2842 and on): `mission:<id>:prd:<n>:run:<k>` and its review (rounds 1 to 3, round 3 after a round-1 pass, bug #3439), fix, QA and QA-fix steps, `…:approve:<k>` a committee''s, `…:repair:<k>` a repair''s, `mission:<id>:prd:<product id>:tech:<k>` the Architect''s review of a product PRD (PRD omni-loop-26), `mission:<id>:pm:<k>` the PM''s, `…:stuck:<k>` a stuck repair''s, `…:retro:<milestone>` a milestone retro''s, `…:bug:<issue>:run:<k>` a bug-fix job''s; a step''s, a committee''s, a tech review''s or a PM''s resume ends `:resume:<k>` (PRD omni-loop-21), and `<n>` is a repository PRD''s number or a product PRD''s id (`omni-loop-15`, PRD omni-loop-21 s3b). Unique: a replay sends each once.';

-- As 20270129140000_mission_plan_tech.sql, round 3 read as the Reviewer's. Nothing else changes.
create or replace function public.mission_job_role(p_key text) returns text
language sql immutable
set search_path = ''
as $$
  select case
    when s.key ~ ':review:[123]$' then 'reviewer'
    when s.key ~ ':qa:[12]$' then 'qa'
    when s.key ~ ':approve:[0-9]+$' or s.key ~ ':tech:[0-9]+$' then 'architect'
    when s.key ~ ':pm:[0-9]+$' then 'pm'
    when s.key ~ ':run:[0-9]+$' or s.key ~ ':fix:1$' or s.key ~ ':qa-fix:1:[1-5]$' then 'engineer'
    else 'supervisor'
  end
  from (select regexp_replace(p_key, ':resume:([1-9]|10)$', '') as key) s
$$;

revoke execute on function public.mission_job_role(text) from public, anon;
grant execute on function public.mission_job_role(text) to authenticated, service_role;

-- ── The Reviewer asks for changes in two rounds at most ─────────────────────────

-- As 20270125160000_qa_turn.sql, the Reviewer's last limit changed: the list of kit/lib/virtual-fleet/roles.ts › ROLES, as one JSON
-- array between the $json$ markers.
create or replace function public.virtual_hero_roles() returns jsonb
language sql immutable
set search_path = ''
as $$
  select $json$[
    {"role": "engineer", "name": "Engineer", "skills": ["yolo", "yolo-fix", "wave", "do-work", "pr-care", "bug-fix", "mega-bug-fix", "ultra-yolo", "ultra-yolo-fix", "ultra-wave", "mega-pr-care", "drive", "mega-drive", "repair"], "agent": "claude", "model": "sonnet", "limits": ["It never merges into the default branch.", "It never answers for a person.", "It waits for a person wherever one is needed."]},
    {"role": "qa", "name": "QA", "skills": ["qa", "prove", "bug-fix", "validate-e2e"], "agent": "claude", "model": "sonnet", "limits": ["It never merges into the default branch.", "It never answers for a person.", "It never writes the branch.", "It reports bugs to the Engineer.", "It reports five bugs at most.", "It checks two rounds at most."]},
    {"role": "reviewer", "name": "Reviewer", "skills": ["review", "tech-review"], "agent": "claude", "model": "opus", "limits": ["It never merges into the default branch.", "It never answers for a person.", "It never approves on GitHub.", "It marks ready on its pass only.", "It raises five findings at most.", "It asks for changes in two rounds at most."]},
    {"role": "pm", "name": "PM", "skills": ["pitch", "plan", "brainstorm", "roadmap", "mega-brainstorm", "mega-roadmap", "mission"], "agent": "claude", "model": "opus", "limits": ["It never merges into the default branch.", "It never answers for a person.", "It never approves a PRD it wrote, nor one outside a mission's committee."]},
    {"role": "architect", "name": "Architect", "skills": ["plan", "tech-review"], "agent": "claude", "model": "opus", "limits": ["It never merges into the default branch.", "It never answers for a person.", "It never approves a plan."]},
    {"role": "designer", "name": "Designer", "skills": ["visual-fix", "pixel-perfect", "think-big"], "agent": "claude", "model": "opus", "limits": ["It never merges into the default branch.", "It never answers for a person.", "It never locks a screen: a person does."]}
  ]$json$::jsonb
$$;

-- A Reviewer's limits take the new one while they are still the six it was made with: a hero a person changed keeps what they
-- made of it.
update public.virtual_heroes h
   set limits = array(select jsonb_array_elements_text(d.value -> 'limits')),
       updated_at = now()
  from jsonb_array_elements(public.virtual_hero_roles()) as d (value)
 where d.value ->> 'role' = 'reviewer'
   and h.role = 'reviewer'
   and h.limits = array['It never merges into the default branch.', 'It never answers for a person.', 'It never approves on GitHub.',
                        'It marks ready on its pass only.', 'It raises five findings at most.', 'It reviews two rounds at most.'];
