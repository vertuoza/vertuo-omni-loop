// One length for a constituent, wherever it is checked (bug #3643): the terminal's add and edit
// (POST /api/knowledge/changes), the panel's own limits and the database's newest constituent_text()
// and table check. A Never line once took 400 characters at the terminal's edit and 200 in the
// database; any two of them drifting apart again turns this red.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CHANGES } from '../knowledge-api/knowledge-api.contract';
import { NEVER_MAX, STATEMENT_MAX } from './model';

const DIR = fileURLToPath(new URL('../../../../supabase/migrations/', import.meta.url));
const MIGRATIONS = readdirSync(DIR).filter((name) => name.endsWith('.sql')).sort();
const oneLine = (name: string) => readFileSync(DIR + name, 'utf8').replace(/\s+/g, ' ');
/** The newest migration that holds `needle`, on one line. */
const newestWith = (needle: string) => {
  const name = MIGRATIONS.filter((m) => oneLine(m).includes(needle)).at(-1);
  if (!name) throw new Error(`no migration holds ${needle}`);
  return oneLine(name);
};

const where = { repo: 'acme/widgets' };
const ok = (kind: 'add' | 'edit', body: object) => CHANGES.constituent[kind].safeParse({ ...where, kind: 'constituent', action: kind, ...body }).success;

describe('a constituent\'s length, the same everywhere (bug #3643)', () => {
  it('a Never line and a Statement both hold 400 characters', () => {
    expect([STATEMENT_MAX, NEVER_MAX]).toEqual([400, 400]);
  });

  it('the database\'s newest constituent_text() and table check take that length, and no more', () => {
    expect(newestWith('function public.constituent_text(')).toContain(`most constant integer := ${NEVER_MAX};`);
    expect(newestWith('constituents_body_check')).toContain(`add constraint constituents_body_check check (char_length(body) between 1 and ${NEVER_MAX});`);
  });

  it('the terminal\'s add and edit take a line of that length and refuse one longer', () => {
    expect(ok('add', { fields: { never: 'n'.repeat(NEVER_MAX) } })).toBe(true);
    expect(ok('add', { fields: { never: 'n'.repeat(NEVER_MAX + 1) } })).toBe(false);
    expect(ok('add', { fields: { statement: 's'.repeat(STATEMENT_MAX) } })).toBe(true);
    expect(ok('add', { fields: { statement: 's'.repeat(STATEMENT_MAX + 1) } })).toBe(false);
    expect(ok('edit', { entry: 'never#1', fields: { text: 'n'.repeat(NEVER_MAX) } })).toBe(true);
    expect(ok('edit', { entry: 'never#1', fields: { text: 'n'.repeat(NEVER_MAX + 1) } })).toBe(false);
  });
});
