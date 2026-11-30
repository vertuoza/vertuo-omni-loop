-- Who switches sub-sessions, and what the kit reads of them (PRD omni-loop-36 s1). The supabase workflow
-- runs it on every pull request, after `supabase db start` has applied the migrations:
--   psql <db> -v ON_ERROR_STOP=1 -f supabase/checks/sub_sessions.sql
-- Every flag starts off: a workspace `off`, a product `follow`. Only the workspace's owner switches the
-- workspace's default and a product's, through set_workspace_sub_sessions() and
-- set_product_sub_sessions(); a member who is not the owner, another workspace's owner and anyone signed
-- out are refused and the flag stays as it was (AC-9, the store half). Nobody signed in writes either
-- column directly. product_sub_sessions() answers a member the two values of the repository's product,
-- and refuses a stranger. One transaction, rolled back at the end. Any `FAIL:` stops the run.

begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000e00a1', 'owen@ss.test'),
  ('00000000-0000-4000-8000-0000000e00a2', 'ada@ss.test'),
  ('00000000-0000-4000-8000-0000000e00c1', 'carl@ss-other.test');
-- SS owns the GitHub organisation ss-org: Owen owns it, Ada is a member. Carl owns Other.
insert into public.workspaces (id, slug, name, github_org) values
  ('00000000-0000-4000-8000-0000000e0000', 'ss', 'SS', 'ss-org'),
  ('00000000-0000-4000-8000-0000000e0100', 'ss-other', 'Other', 'ss-other');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('00000000-0000-4000-8000-0000000e0000', '00000000-0000-4000-8000-0000000e00a1', 'owner'),
  ('00000000-0000-4000-8000-0000000e0000', '00000000-0000-4000-8000-0000000e00a2', 'member'),
  ('00000000-0000-4000-8000-0000000e0100', '00000000-0000-4000-8000-0000000e00c1', 'owner');
insert into public.businesses (id, workspace_id, name) values
  ('00000000-0000-4000-8000-0000000e0b00', '00000000-0000-4000-8000-0000000e0000', 'SS');
insert into public.products (id, workspace_id, business_id, name) values
  ('00000000-0000-4000-8000-0000000e0d01', '00000000-0000-4000-8000-0000000e0000', '00000000-0000-4000-8000-0000000e0b00', 'Mobile');
insert into public.repositories (workspace_id, full_name) values
  ('00000000-0000-4000-8000-0000000e0000', 'ss-org/mobile');
insert into public.product_repositories (product_id, workspace_id, repository, added_by) values
  ('00000000-0000-4000-8000-0000000e0d01', '00000000-0000-4000-8000-0000000e0000', 'ss-org/mobile', 'person');

create function pg_temp.sign_in(uid text, email text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'email', email, 'role', 'authenticated')::text, true);
$$;

-- What the two flags hold now, read as the database's owner.
create function pg_temp.flags() returns text language sql security definer as $$
  select w.sub_sessions || '/' || p.sub_sessions
    from public.workspaces w join public.products p on p.workspace_id = w.id
   where p.id = '00000000-0000-4000-8000-0000000e0d01';
$$;

-- ── Every flag starts off ──
do $$
begin
  if pg_temp.flags() <> 'off/follow' then raise exception 'FAIL: the flags started as %', pg_temp.flags(); end if;
end $$;

-- ── Signed out: nothing ──
set local role anon;
do $$
begin
  begin perform public.set_workspace_sub_sessions('00000000-0000-4000-8000-0000000e0000', 'on');
    raise exception 'FAIL: anon switched the workspace';
  exception when insufficient_privilege then null; end;
  begin perform public.set_product_sub_sessions('00000000-0000-4000-8000-0000000e0d01', 'on');
    raise exception 'FAIL: anon switched a product';
  exception when insufficient_privilege then null; end;
  begin perform public.product_sub_sessions('ss-org/mobile');
    raise exception 'FAIL: anon read the flags';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ── Ada, a member who is not the owner, switches nothing (AC-9) ──
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000e00a2', 'ada@ss.test');
do $$
declare
  read_back jsonb;
begin
  begin perform public.set_workspace_sub_sessions('00000000-0000-4000-8000-0000000e0000', 'on');
    raise exception 'FAIL: a member who is not the owner switched the workspace';
  exception when insufficient_privilege then null; end;
  begin perform public.set_product_sub_sessions('00000000-0000-4000-8000-0000000e0d01', 'on');
    raise exception 'FAIL: a member who is not the owner switched a product';
  exception when insufficient_privilege then null; end;
  begin update public.workspaces set sub_sessions = 'on' where id = '00000000-0000-4000-8000-0000000e0000';
    raise exception 'FAIL: a member wrote workspaces.sub_sessions directly';
  exception when insufficient_privilege then null; end;
  begin update public.products set sub_sessions = 'on' where id = '00000000-0000-4000-8000-0000000e0d01';
    raise exception 'FAIL: a member wrote products.sub_sessions directly';
  exception when insufficient_privilege then null; end;

  -- A member reads the flags as the kit does.
  read_back := public.product_sub_sessions('ss-org/mobile');
  if read_back <> jsonb_build_object('name', 'Mobile', 'key', null, 'workspace', 'off', 'product', 'follow') then
    raise exception 'FAIL: a member read %', read_back;
  end if;
  if (select sub_sessions from public.workspaces where id = '00000000-0000-4000-8000-0000000e0000') <> 'off' then
    raise exception 'FAIL: a member could not read the workspace''s flag';
  end if;
end $$;
reset role;
do $$
begin
  if pg_temp.flags() <> 'off/follow' then raise exception 'FAIL: a refusal changed the flags to %', pg_temp.flags(); end if;
end $$;

-- ── Carl, another workspace's owner, switches nothing and reads nothing ──
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000e00c1', 'carl@ss-other.test');
do $$
begin
  begin perform public.set_workspace_sub_sessions('00000000-0000-4000-8000-0000000e0000', 'on');
    raise exception 'FAIL: another workspace''s owner switched the workspace';
  exception when insufficient_privilege then null; end;
  begin perform public.set_product_sub_sessions('00000000-0000-4000-8000-0000000e0d01', 'on');
    raise exception 'FAIL: another workspace''s owner switched a product';
  exception when no_data_found then null; end;
  begin perform public.product_sub_sessions('ss-org/mobile');
    raise exception 'FAIL: another workspace''s owner read the flags';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$
begin
  if pg_temp.flags() <> 'off/follow' then raise exception 'FAIL: a refusal changed the flags to %', pg_temp.flags(); end if;
end $$;

-- ── Owen, the owner, switches both, and a value out of range is refused ──
set local role authenticated;
select pg_temp.sign_in('00000000-0000-4000-8000-0000000e00a1', 'owen@ss.test');
do $$
declare
  read_back jsonb;
begin
  if public.set_workspace_sub_sessions('00000000-0000-4000-8000-0000000e0000', 'on') <> 'on' then
    raise exception 'FAIL: the workspace did not switch on';
  end if;
  if public.set_product_sub_sessions('00000000-0000-4000-8000-0000000e0d01', 'off') <> 'off' then
    raise exception 'FAIL: the product did not switch off';
  end if;
  begin perform public.set_workspace_sub_sessions('00000000-0000-4000-8000-0000000e0000', 'follow');
    raise exception 'FAIL: the workspace took follow';
  exception when invalid_parameter_value then null; end;
  begin perform public.set_product_sub_sessions('00000000-0000-4000-8000-0000000e0d01', 'maybe');
    raise exception 'FAIL: the product took maybe';
  exception when invalid_parameter_value then null; end;
  read_back := public.product_sub_sessions('ss-org/mobile', 'Mobile');
  if read_back ->> 'workspace' <> 'on' or read_back ->> 'product' <> 'off' then
    raise exception 'FAIL: the owner read %', read_back;
  end if;
  if public.set_product_sub_sessions('00000000-0000-4000-8000-0000000e0d01', 'follow') <> 'follow' then
    raise exception 'FAIL: the product did not go back to follow';
  end if;
end $$;
reset role;
do $$
begin
  if pg_temp.flags() <> 'on/follow' then raise exception 'FAIL: the owner left the flags at %', pg_temp.flags(); end if;
end $$;

rollback;
