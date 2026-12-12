-- A Never line holds up to 400 characters, as the Statement does (bug #3643). 20261029090000_constituents.sql
-- capped it at 200, in the table's check and in constituent_text(), while the terminal's edit
-- (POST /api/knowledge/changes, PRD 2268) already took 400: a 201 to 400 character line passed the
-- terminal and the database refused it. The owner decided 400. constituent_add() and constituent_edit()
-- both check through constituent_text(), so replacing it changes both. Nothing is rewritten: every line
-- kept so far is 200 characters at most.
--
-- Rollback: a follow-up migration restores the check and constituent_text() below with 200 for a Never
-- line, once no live or removed Never line is longer than 200 characters.

-- The old check reads `kind` too, so Postgres named it after the table, not the column: it is found by
-- its definition and dropped, and the new one is named.
do $$
declare
  old_check text;
begin
  for old_check in
    select con.conname from pg_constraint con
     where con.conrelid = 'public.constituents'::regclass and con.contype = 'c'
       and pg_get_constraintdef(con.oid) like '%char_length(body)%'
  loop
    execute format('alter table public.constituents drop constraint %I', old_check);
  end loop;
end;
$$;
alter table public.constituents add constraint constituents_body_check check (char_length(body) between 1 and 400);

-- A constituent's text as an owner gave it: trimmed, on one line, 1 to 400 characters for a Statement
-- and a Never line alike, or 22023 naming `text`.
create or replace function public.constituent_text(p_text text, p_kind text) returns text
language plpgsql immutable
set search_path = ''
as $$
declare
  v text := btrim(coalesce(p_text, ''));
  most constant integer := 400;
begin
  if char_length(v) not between 1 and most or v ~ '[\r\n\t]' then
    raise exception 'Text: 1 to % characters, on one line.', most using errcode = '22023', hint = 'text';
  end if;
  return v;
end;
$$;

revoke execute on function public.constituent_text(text, text) from public, anon, authenticated;
