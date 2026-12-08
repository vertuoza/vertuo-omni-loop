-- A tool role and a description for a repository in a product (PRD 3594). A tenth role, `tool`, names a
-- repository the team builds or checks the product with (a review bot, a CI bot, scripts): outside the
-- product, never shipped to its users (kit/lib/layers/layers.ts, docs/guide/knowledge.md).
--
-- - product_repositories.description: one line about what the repository does, at most 200 characters,
--   no line break, or null. Every member reads it as they read the role.
-- - product_repository_link() accepts `tool` among the ten roles and takes p_description: a blank one
--   reads null, a line break or more than 200 characters is refused, and a `tool` link with no
--   description is refused (22023, hint `description`). Saving a link sets its description to what the
--   call names, as it sets every other field. Everything else is as 20261224090000_canonical_roles.sql.
-- - The function's old signature is dropped here, so there is never an overload: galaxy names its
--   parameters, and p_description has a default, so a galaxy deploy behind this migration still works.
-- - No row changes: a link gains `tool` and a description only when an owner sets them.
--
-- Rolled back by a follow-up migration that restores 20261224090000_canonical_roles.sql's function (its
-- signature, grants and nine roles) and drops the column; a link saved as `tool` then reads flagged
-- ("not a role") until an owner picks another role.

alter table public.product_repositories
  add column description text
  check (description is null or (char_length(description) between 1 and 200 and description !~ '[\r\n]'));

comment on column public.product_repositories.description is 'What the repository does, in one line of at most 200 characters, or null. Required for a tool (PRD 3594).';
comment on column public.product_repositories.role is 'One of api, web, mobile, ui, library, infra, plan, doc, monorepo, tool, or null until someone sets it. A row saved before PRD 2346 may hold another word until an owner changes it.';

drop function public.product_repository_link(uuid, text, text, text, text, boolean, text[]);

create function public.product_repository_link(
  p_product     uuid,
  p_repository  text,
  p_role        text default null,
  p_knowledge   text default 'own',
  p_read_at     text default null,
  p_read_only   boolean default false,
  p_consumes    text[] default '{}',
  p_description text default null
) returns public.product_repositories
language plpgsql
security definer
set search_path = ''
as $$
declare
  owned    public.products;
  repo     text := lower(btrim(coalesce(p_repository, '')));
  v_role   text := nullif(btrim(coalesce(p_role, '')), '');
  v_read   text := nullif(lower(btrim(coalesce(p_read_at, ''))), '');
  v_desc   text := nullif(btrim(coalesce(p_description, '')), '');
  v_uses   text[];
  made     public.product_repositories;
begin
  owned := public.product_repository_owned(p_product);
  if not exists (select 1 from public.repositories r
                  where r.workspace_id = owned.workspace_id and r.full_name = repo and r.removed_at is null) then
    raise exception 'Repository: no repository % in this workspace.', p_repository using errcode = 'P0002', hint = 'repository';
  end if;
  if v_role is not null
     and v_role not in ('api', 'web', 'mobile', 'ui', 'library', 'infra', 'plan', 'doc', 'monorepo', 'tool')
     and not exists (select 1 from public.product_repositories l
                      where l.product_id = owned.id and l.repository = repo and l.role = v_role) then
    raise exception 'Role: % is not a role: api, web, mobile, ui, library, infra, plan, doc, monorepo or tool.', v_role
      using errcode = '22023', hint = 'role';
  end if;
  if v_desc is not null and v_desc ~ '[\r\n]' then
    raise exception 'Description: one line, with no line break.' using errcode = '22023', hint = 'description';
  end if;
  if v_desc is not null and char_length(v_desc) > 200 then
    raise exception 'Description: at most 200 characters, not %.', char_length(v_desc) using errcode = '22023', hint = 'description';
  end if;
  if v_role = 'tool' and v_desc is null then
    raise exception 'Description: a tool says what it does, in one line.' using errcode = '22023', hint = 'description';
  end if;
  if p_knowledge is null or p_knowledge not in ('own', 'imported', 'none') then
    raise exception 'Knowledge: own, imported or none.' using errcode = '22023', hint = 'knowledge';
  end if;
  if p_knowledge = 'imported' and v_read is null then
    raise exception 'Read at: an imported knowledge base names the commit it was read at.' using errcode = '22023', hint = 'read_at';
  end if;
  if p_knowledge <> 'imported' and v_read is not null then
    raise exception 'Read at: only an imported knowledge base is read at a commit.' using errcode = '22023', hint = 'read_at';
  end if;
  if v_read is not null and v_read !~ '^[0-9a-f]{40}$' then
    raise exception 'Read at: % is not a 40-hex commit.', p_read_at using errcode = '22023', hint = 'read_at';
  end if;
  select coalesce(array_agg(distinct u order by u), '{}') into v_uses
    from (select lower(btrim(c)) u from unnest(coalesce(p_consumes, '{}')) c where nullif(btrim(c), '') is not null) x;
  if repo = any (v_uses) then
    raise exception 'Consumes: % cannot consume itself.', repo using errcode = '22023', hint = 'consumes';
  end if;

  insert into public.product_repositories (product_id, workspace_id, repository, role, description, knowledge, read_at, read_only, consumes, added_by)
  values (owned.id, owned.workspace_id, repo, v_role, v_desc, p_knowledge, v_read, coalesce(p_read_only, false), v_uses, 'person')
  on conflict (product_id, repository) do update
    set role = excluded.role, description = excluded.description, knowledge = excluded.knowledge, read_at = excluded.read_at,
        read_only = excluded.read_only, consumes = excluded.consumes
  returning * into made;
  return made;
end;
$$;

revoke execute on function public.product_repository_link(uuid, text, text, text, text, boolean, text[], text) from public, anon;
grant execute on function public.product_repository_link(uuid, text, text, text, text, boolean, text[], text) to authenticated;
