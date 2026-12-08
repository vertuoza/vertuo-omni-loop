import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CANONICAL_LAYERS, CANONICAL_ROLES, LAYER_ALIASES, ROLE_ALIASES, ROLE_LAYERS, isLayer, isOutsideProduct, isRole, layerList, layerOf, roleList, roleOf } from './layers.ts';

describe('the canonical words', () => {
  it('holds ten layers and ten roles, each with a one-line definition', () => {
    expect(Object.keys(CANONICAL_LAYERS)).toEqual(['ui', 'api', 'schema', 'db', 'auth', 'event', 'cli', 'job', 'infra', 'ci']);
    expect(Object.keys(CANONICAL_ROLES)).toEqual(['api', 'web', 'mobile', 'ui', 'library', 'infra', 'plan', 'doc', 'monorepo', 'tool']);
    for (const line of [...Object.values(CANONICAL_LAYERS), ...Object.values(CANONICAL_ROLES)]) {
      expect(line).not.toBe('');
      expect(line).not.toContain('\n');
    }
  });

  it('holds the spec alias tables, every alias pointing at a canonical word', () => {
    expect(LAYER_ALIASES).toEqual({ rest: 'api', graphql: 'schema', database: 'db', migration: 'db' });
    expect(ROLE_ALIASES).toEqual({ 'back-end': 'api', backend: 'api', 'front-end': 'web', frontend: 'web', docs: 'doc', tooling: 'tool' });
    for (const target of Object.values(LAYER_ALIASES)) expect(isLayer(target)).toBe(true);
    for (const target of Object.values(ROLE_ALIASES)) expect(isRole(target)).toBe(true);
  });

  it('reads an alias as its word and keeps any other word', () => {
    expect(layerOf('rest')).toBe('api');
    expect(layerOf('db')).toBe('db');
    expect(layerOf('eventz')).toBe('eventz');
    expect(layerOf('constructor')).toBe('constructor');
    expect(roleOf('back-end')).toBe('api');
    expect(roleOf('web')).toBe('web');
    expect(roleOf('toString')).toBe('toString');
  });

  it("names a role's usual layers from the canonical layers only", () => {
    expect(Object.keys(ROLE_LAYERS)).toEqual(Object.keys(CANONICAL_ROLES));
    expect(ROLE_LAYERS['api']).toEqual(['api', 'schema', 'db', 'auth', 'event', 'job']);
    expect(ROLE_LAYERS['tool']).toEqual(['cli', 'ci', 'job', 'event']);
    for (const layers of Object.values(ROLE_LAYERS)) for (const layer of layers) expect(isLayer(layer)).toBe(true);
  });

  it('lists the words in order', () => {
    expect(layerList().startsWith('ui, api, schema')).toBe(true);
    expect(roleList().endsWith('doc, monorepo, tool')).toBe(true);
    expect(isLayer('database')).toBe(false);
    expect(isRole('back-end')).toBe(false);
  });
});

describe('the tool role (PRD 3594)', () => {
  it('AC-1: tool is a role outside the product, tooling reads tool, and the nine others are the product', () => {
    expect(isRole('tool')).toBe(true);
    expect(roleOf('tooling')).toBe('tool');
    expect(isRole('tooling')).toBe(false);
    expect(isOutsideProduct('tool')).toBe(true);
    const others = Object.keys(CANONICAL_ROLES).filter((role) => role !== 'tool');
    expect(others).toHaveLength(9);
    for (const role of others) expect(isOutsideProduct(role)).toBe(false);
    expect(isOutsideProduct('tooling')).toBe(false);
    expect(isOutsideProduct('toString')).toBe(false);
    expect(roleList().split(', ')).toHaveLength(10);
  });
});

/** The rows of the guide's roles table, `| \`word\` | what it is | usually holds |`, in order. */
function guideRoles(): [string, string][] {
  const guide = readFileSync(fileURLToPath(new URL('../../../docs/guide/knowledge.md', import.meta.url)), 'utf8');
  const start = guide.indexOf('### The roles');
  const section = guide.slice(start, guide.indexOf('\n### ', start + 1));
  const rows: [string, string][] = [];
  for (const match of section.matchAll(/^\| `([a-z]+)` \| (.+?) \| .+? \|$/gm)) rows.push([match[1] ?? '', match[2] ?? '']);
  return rows;
}

describe("the guide's roles table", () => {
  it('AC-8: lists the same ten roles as the kit, tool among them, with the same definitions', () => {
    expect(guideRoles()).toEqual(Object.entries(CANONICAL_ROLES));
  });
});
