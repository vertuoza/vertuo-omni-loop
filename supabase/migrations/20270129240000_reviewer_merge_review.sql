-- The Reviewer's merge review (bug #3445, decided by pierrederval on 2026-12-01: "conflict merge and review from it should not
-- count as 'round' otherwise we will quickly run out of it"). It runs after 20270129230000_reviewer_round_three.sql, which last set
-- a mission key's shape and mission_job_role().
--
-- - runner_jobs.mission_key: a run's step also takes `…:review:<r>:merge:<j>` (and its resume): the Reviewer's j-th review of a head
--   the fleet's conflict merge moved past its pass in round r. It counts no round. Unique, so a replay sends each once.
--   `…:review:3` stays: a product PRD whose round 2 was posted on such a head before this keeps its round 3 (bug #3439).
-- - mission_job_role(): a merge review is the Reviewer's, as its rounds are.
--
-- Laws kept: no membership, ask session, AI key, agent link, answer or ledger row is read or written (BR-PRODUCT-12, 28, 29, 39,
-- 59, 63, 64); no mission event is written (N-PRODUCT-16).
--
-- Every statement can run twice. Nobody's grants change.
-- Proven by supabase/checks/mission_product_prd.sql.
-- Rollback: once no row holds a `:merge:` key, a follow-up migration restores runner_jobs_mission_key_shape and mission_job_role()
-- of 20270129230000_reviewer_round_three.sql.

-- ── A step takes a merge review ─────────────────────────────────────────────────

alter table public.runner_jobs drop constraint if exists runner_jobs_mission_key_shape;
alter table public.runner_jobs add constraint runner_jobs_mission_key_shape check (
  mission_key is null
  or mission_key ~ '^mission:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:(prd:([1-9][0-9]*|[a-z][a-z0-9]*(-[a-z][a-z0-9]*)*-[1-9][0-9]{0,9}):(run:[1-9][0-9]*(:review:[123](:merge:[1-9][0-9]*)?|:fix:1|:qa:[12]|:qa-fix:1:[1-5])?(:resume:([1-9]|10))?|approve:[1-9][0-9]*(:resume:([1-9]|10))?|repair:[1-9][0-9]*)|prd:[a-z][a-z0-9]*(-[a-z][a-z0-9]*)*-[1-9][0-9]{0,9}:tech:[1-9][0-9]*(:resume:([1-9]|10))?|pm:[1-9][0-9]*(:resume:([1-9]|10))?|stuck:[1-9][0-9]*|retro:([1-9][0-9]*|mission)|bug:[1-9][0-9]*:run:[1-9][0-9]*)$');

comment on column public.runner_jobs.mission_key is
  'The step of its mission a job is (PRD 2842 and on): `mission:<id>:prd:<n>:run:<k>` and its review (rounds 1 to 3, round 3 after a round 2 posted on a head moved past a round-1 pass, bug #3439; `…:review:<r>:merge:<j>` a merge review, which counts no round, bug #3445), fix, QA and QA-fix steps, `…:approve:<k>` a committee''s, `…:repair:<k>` a repair''s, `mission:<id>:prd:<product id>:tech:<k>` the Architect''s review of a product PRD (PRD omni-loop-26), `mission:<id>:pm:<k>` the PM''s, `…:stuck:<k>` a stuck repair''s, `…:retro:<milestone>` a milestone retro''s, `…:bug:<issue>:run:<k>` a bug-fix job''s; a step''s, a committee''s, a tech review''s or a PM''s resume ends `:resume:<k>` (PRD omni-loop-21), and `<n>` is a repository PRD''s number or a product PRD''s id (`omni-loop-15`, PRD omni-loop-21 s3b). Unique: a replay sends each once.';

-- As 20270129230000_reviewer_round_three.sql, a merge review read as the Reviewer's. Nothing else changes.
create or replace function public.mission_job_role(p_key text) returns text
language sql immutable
set search_path = ''
as $$
  select case
    when s.key ~ ':review:[123](:merge:[1-9][0-9]*)?$' then 'reviewer'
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
