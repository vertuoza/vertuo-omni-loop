// The canonical roles of a repository in a product, read from the migrations as text. PRD 2346 mapped the
// alias table of its day once, left a role the table does not hold alone, and made
// product_repository_link() refuse a new role outside the nine while still accepting null and a row's
// own unchanged old role. PRD 3594 adds `tool` (ten roles), a link's one-line `description`, required
// for a tool, and drops the function's old signature in the same file, so there is never an overload.
// What the database does with it is supabase/checks/product_repositories.sql's to prove.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CANONICAL_ROLES } from 'omni-loop/kit/lib/layers/layers.ts';
import { describe, expect, it } from 'vitest';

const read = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../../../../supabase/migrations/${name}`, import.meta.url)), 'utf8').replace(/\s+/g, ' ');

/** The aliases PRD 2346's migration mapped, as they were then: a later alias is the kit's to read, never mapped in the table. */
const ALIASES_2346: Readonly<Record<string, string>> = { 'back-end': 'api', backend: 'api', 'front-end': 'web', frontend: 'web', docs: 'doc' };

describe('the canonical roles migration (PRD 2346)', () => {
  const sql = read('20261224090000_canonical_roles.sql');

  it('maps every alias of its table to its role, and only those rows', () => {
    for (const [old, role] of Object.entries(ALIASES_2346)) expect(sql).toContain(`when '${old}' then '${role}'`);
    const list = Object.keys(ALIASES_2346).map((a) => `'${a}'`).join(', ');
    expect(sql).toContain(`where role in (${list});`);
    expect(sql).not.toContain('else role');
  });
});

describe('the tool role migration (PRD 3594)', () => {
  const sql = read('20270130120000_target_tool_role.sql');

  it('refuses a new role outside the ten (22023, hint role), keeping null and a row\'s own old role', () => {
    const ten = Object.keys(CANONICAL_ROLES).map((r) => `'${r}'`).join(', ');
    expect(Object.keys(CANONICAL_ROLES)).toHaveLength(10);
    expect(sql).toContain(`v_role not in (${ten})`);
    expect(sql).toContain('and not exists (select 1 from public.product_repositories l where l.product_id = owned.id and l.repository = repo and l.role = v_role)');
    expect(sql).toContain("using errcode = '22023', hint = 'role'");
    expect(sql).toContain('if v_role is not null and');
    expect(sql).toContain("One of api, web, mobile, ui, library, infra, plan, doc, monorepo, tool, or null");
  });

  it('AC-6: adds a one-line description of at most 200 characters, saves a tool with it, and refuses a tool without one (22023, hint description)', () => {
    expect(sql).toContain('add column description text');
    expect(sql).toContain("char_length(description) between 1 and 200 and description !~ '[\\r\\n]'");
    expect(sql).toContain('p_description text default null');
    expect(sql).toContain("if v_role = 'tool' and v_desc is null then");
    expect(sql).toContain("using errcode = '22023', hint = 'description'");
    expect(sql).toContain('set role = excluded.role, description = excluded.description,');
    expect(sql).not.toContain('update public.product_repositories');
  });

  it('drops the old signature and grants the new one to signed-in callers only', () => {
    const old = 'public.product_repository_link(uuid, text, text, text, text, boolean, text[])';
    const now = 'public.product_repository_link(uuid, text, text, text, text, boolean, text[], text)';
    expect(sql).toContain(`drop function ${old};`);
    expect(sql).toContain(`create function public.product_repository_link(`);
    expect(sql).toContain(`revoke execute on function ${now} from public, anon;`);
    expect(sql).toContain(`grant execute on function ${now} to authenticated;`);
  });
});
