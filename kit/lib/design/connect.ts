// What `omni design connect` decides (PRD omni-loop-38), apart from the files it reads and writes:
// the install line of a repository's package manager, the registry lines a scoped package needs,
// and the config text with `design.system` written in place. Nothing here reads a file or runs a
// process, so the bin layer hands it what it read and writes what it returns.
import { isDeepStrictEqual } from 'node:util';
import { parseDocument } from 'yaml';
import { propertyOf } from '../narrow.ts';
import type { Declaration } from './system.ts';

/** The lockfiles that name a package manager, in the order they are looked for. */
const MANAGERS = [
  { lockfiles: ['pnpm-lock.yaml'], add: (pkg: string) => `pnpm add -D ${pkg}` },
  { lockfiles: ['yarn.lock'], add: (pkg: string) => `yarn add -D ${pkg}` },
  { lockfiles: ['bun.lock', 'bun.lockb'], add: (pkg: string) => `bun add -d ${pkg}` },
  { lockfiles: ['package-lock.json', 'npm-shrinkwrap.json'], add: (pkg: string) => `npm install --save-dev ${pkg}` },
] as const;

/** The line that installs `pkg` with the package manager whose lockfile the repository holds (npm without one). */
export function installLineOf(pkg: string, hasFile: (name: string) => boolean): string {
  const manager = MANAGERS.find(({ lockfiles }) => lockfiles.some(hasFile));
  return manager ? manager.add(pkg) : `npm install --save-dev ${pkg}`;
}

/** `@scope` of a scoped package name, or null for an unscoped one. */
export function scopeOf(pkg: string): string | null {
  return pkg.startsWith('@') && pkg.includes('/') ? pkg.slice(0, pkg.indexOf('/')) : null;
}

/** The registry a scope is served from in an `.npmrc`, and how its token is given. */
export interface NpmrcRegistry {
  readonly scope: string;
  readonly url: string;
  readonly registryLine: string;
  /** The `_authToken` line for the registry's host, as written; null when the file has none. */
  readonly tokenLine: string | null;
  /** The variable that line reads its token from; null when it has none, or holds the token itself. */
  readonly tokenVar: string | null;
  /** The token itself when the line holds it in clear: a secret to mask. */
  readonly literalToken: string | null;
}

/** The registry `.npmrc` serves `scope` from, with its token line; null when it names none. */
export function npmrcRegistry(npmrc: string, scope: string): NpmrcRegistry | null {
  const lines = npmrc.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('#') && !line.startsWith(';'));
  const registryLine = lines.find((line) => line.startsWith(`${scope}:registry=`));
  if (registryLine === undefined) return null;
  const url = registryLine.slice(registryLine.indexOf('=') + 1).trim();
  const host = url.replace(/^[a-z]+:/i, '').replace(/\/+$/, '');
  const tokenLine = lines.find((line) => line.startsWith(`${host}/:_authToken=`) || line.startsWith(`${host}:_authToken=`)) ?? null;
  const value = tokenLine === null ? null : tokenLine.slice(tokenLine.indexOf('=') + 1).trim();
  const variable = value === null ? null : (/^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(value)?.[1] ?? null);
  return { scope, url, registryLine, tokenLine, tokenVar: variable, literalToken: value !== null && variable === null && value !== '' ? value : null };
}

/** The words after an install line: the `.npmrc` lines a scoped package needs and the token it must read. */
export function registryAdvice(pkg: string, registry: NpmrcRegistry | null): string[] {
  const scope = scopeOf(pkg);
  if (scope === null) return [];
  if (registry === null) {
    return [
      `.npmrc has no line for ${scope}: when a private registry serves it, add`,
      `  ${scope}:registry=<the registry's url>`,
      "  //<the registry's host>/:_authToken=${NPM_TOKEN}",
      'and give NPM_TOKEN a token that can read the package',
    ];
  }
  const variable = registry.tokenVar ?? 'NPM_TOKEN';
  const github = registry.url.includes('npm.pkg.github.com');
  return [
    '.npmrc needs these lines:',
    `  ${registry.registryLine}`,
    ...(registry.tokenVar !== null || registry.tokenLine === null ? [`  //${registry.url.replace(/^[a-z]+:\/\//i, '').replace(/\/+$/, '')}/:_authToken=\${${variable}}`] : []),
    `and ${variable} set to a token${github ? ' with read:packages' : ''} that reads ${registry.url}`,
  ];
}

/** The `design.system` block as the config holds it, in the order a person reads it. */
export function systemBlock(declaration: Declaration, pkg: string, fleet: 'allow' | 'off'): Record<string, string> {
  return {
    name: declaration.name,
    package: pkg,
    setup: declaration.setup,
    check: declaration.check,
    mcp: declaration.mcp,
    manifest: declaration.manifest,
    fleet,
  };
}

/**
 * The config text with `design.system` and `design.enabled: true` written, editing the YAML in place so
 * its comments stay; `design.manifest` is set to the system's when the config names none. `null` when
 * the config already holds all three, so a second run writes nothing.
 */
export function connectedConfigText(text: string, block: Record<string, string>): string | null {
  const doc = parseDocument(text);
  const design: unknown = propertyOf(doc.toJS(), 'design');
  const manifest = propertyOf(design, 'manifest');
  const wantManifest = manifest === undefined || manifest === null || manifest === '';
  if (isDeepStrictEqual(propertyOf(design, 'system'), block) && propertyOf(design, 'enabled') === true && !wantManifest) return null;
  if (doc.get('design') === undefined || doc.get('design') === null) doc.set('design', doc.createNode({}));
  doc.setIn(['design', 'enabled'], true);
  if (wantManifest) doc.setIn(['design', 'manifest'], block.manifest);
  doc.setIn(['design', 'system'], doc.createNode(block));
  return doc.toString();
}
