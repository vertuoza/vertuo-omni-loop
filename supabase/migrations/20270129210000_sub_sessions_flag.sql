-- Whether `/omni:ultra-yolo` builds each repository of a wave in its own sub-session (PRD omni-loop-36 s1).
--
-- - workspaces.sub_sessions: `off` or `on`, the workspace's default for every product, `off` when the
--   workspace is created.
-- - products.sub_sessions: `follow` (the workspace's default), `on` or `off`, `follow` by default.
-- - Only the workspace's owner switches either, through set_workspace_sub_sessions() and
--   set_product_sub_sessions(), built like set_repository_phase0() of 20261122090000_phase0_flag.sql:
--   security definer, run as the signed-in person, refusing anyone else with 42501. Members read both
--   columns with their rows, as before; nobody signed in writes them directly.
-- - product_sub_sessions() answers the kit (`GET /api/products/sub-sessions?repo=&product=`) the two
--   values for the product a terminal works on, picked as knowledge_product_for_repo() picks it (the
--   product named by name or key among the repository's products, else its only live one). The kit
--   resolves them (`kit/lib/sub-session/flag.ts`): a product's `on` or `off` wins, `follow` reads the
--   workspace's.
--
-- Proven by supabase/checks/sub_sessions.sql.
--
-- Rollback: a follow-up migration drops product_sub_sessions(), set_product_sub_sessions(),
-- set_workspace_sub_sessions(), products.sub_sessions and workspaces.sub_sessions. Every flag reads off
-- until an owner switches one, so nothing changes before that.

-- ── The flags ────────────────────────────────────────────────────────────────────

alter table public.workspaces
  add column sub_sessions text not null default 'off' check (sub_sessions in ('off', 'on'));

comment on column public.workspaces.sub_sessions is
  'PRD omni-loop-36: whether ultra-yolo builds each repository of a wave in its own sub-session, for every product that follows the workspace: off or on, off by default; only the workspace''s owner switches it, through set_workspace_sub_sessions().';

alter table public.products
  add column sub_sessions text not null default 'follow' check (sub_sessions in ('follow', 'on', 'off'));

comment on column public.products.sub_sessions is
  'PRD omni-loop-36: the product''s sub-sessions: follow (the workspace''s sub_sessions), on or off, follow by default; only the workspace''s owner switches it, through set_product_sub_sessions().';

-- ── Who may switch them ──────────────────────────────────────────────────────────

-- 42501 unless the signed-in person owns the workspace.
create function public.sub_sessions_owner_only(p_workspace uuid) returns void
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_workspace is null or not public.is_owner(p_workspace) then
    raise exception 'Only the workspace''s owner can switch sub-sessions.' using errcode = '42501';
  end if;
end;
$$;

-- Switches the workspace's default to `off` or `on`, answering the value now stored. The owner's only.
create function public.set_workspace_sub_sessions(p_workspace uuid, p_value text) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  stored text;
begin
  perform public.sub_sessions_owner_only(p_workspace);
  if p_value is null or p_value not in ('off', 'on') then
    raise exception 'Sub-sessions for every product: off or on.' using errcode = '22023', hint = 'sub_sessions';
  end if;
  update public.workspaces w set sub_sessions = p_value where w.id = p_workspace
  returning w.sub_sessions into stored;
  return stored;
end;
$$;

-- Switches a product's sub-sessions to `follow`, `on` or `off`, answering the value now stored. The
-- owner of the product's workspace only; P0002 for a product the caller cannot see.
create function public.set_product_sub_sessions(p_product uuid, p_value text) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  ws uuid;
  stored text;
begin
  select p.workspace_id into ws from public.products p where p.id = p_product;
  if ws is null or not public.is_member(ws) then
    if auth.uid() is null then
      raise exception 'Only the workspace''s owner can switch sub-sessions.' using errcode = '42501';
    end if;
    raise exception 'Product: no such product.' using errcode = 'P0002', hint = 'product';
  end if;
  perform public.sub_sessions_owner_only(ws);
  if p_value is null or p_value not in ('follow', 'on', 'off') then
    raise exception 'Sub-sessions: follow, on or off.' using errcode = '22023', hint = 'sub_sessions';
  end if;
  perform public.business_product(ws, p_product);
  update public.products p set sub_sessions = p_value where p.id = p_product
  returning p.sub_sessions into stored;
  return stored;
end;
$$;

-- ── What the kit calls ───────────────────────────────────────────────────────────

-- The two values for the product a terminal in `p_repo` works on: {name, key, workspace, product}.
-- The product is picked as knowledge_product_for_repo() picks it, with its refusals: 42501 not the
-- caller's repository, 21000 several products and none named, P0002 none or not one of its products.
create function public.product_sub_sessions(p_repo text, p_product text default null) returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  picked jsonb := public.knowledge_product_for_repo(p_repo, p_product);
  answer jsonb;
begin
  select jsonb_build_object('name', p.name, 'key', p.key, 'workspace', w.sub_sessions, 'product', p.sub_sessions)
    into answer
    from public.products p
    join public.workspaces w on w.id = p.workspace_id
   where p.id = (picked ->> 'id')::uuid;
  return answer;
end;
$$;

comment on function public.product_sub_sessions(text, text) is
  'PRD omni-loop-36: the sub-sessions values of the product a terminal in p_repo works on, as the caller: {name, key, workspace: off|on, product: follow|on|off}; the product picked and refused as knowledge_product_for_repo() does.';

revoke execute on function public.sub_sessions_owner_only(uuid) from public, anon, authenticated;
revoke execute on function public.set_workspace_sub_sessions(uuid, text) from public, anon;
grant execute on function public.set_workspace_sub_sessions(uuid, text) to authenticated;
revoke execute on function public.set_product_sub_sessions(uuid, text) from public, anon;
grant execute on function public.set_product_sub_sessions(uuid, text) to authenticated;
revoke execute on function public.product_sub_sessions(text, text) from public, anon;
grant execute on function public.product_sub_sessions(text, text) to authenticated;
