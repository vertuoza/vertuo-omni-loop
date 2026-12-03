// A repository on Omni Loop with a fictional design system installed, for the tests of `omni design
// connect` and `omni design doctor` (PRD omni-loop-38). The package is `kit/test/fixtures/design-package/`
// copied into the repository's `node_modules` with the fixture tool server, and every name in it is
// made up (never#11).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { main } from '../../../bin/omni.ts';
import { makeRepo } from '../../fixture.ts';

const HERE = import.meta.dirname;
const read = (file: string): string => readFileSync(file, 'utf8');
const PACKAGE_DIR = 'node_modules/@acme/ui-cli';

/** The package's setup, a script node runs in the repository: it writes the manifest and the tool server's entry. */
const SETUP = String.raw`// A fictional design system's setup: wires the repository it runs in, as the system's own CLI would.
// It writes the design manifest and adds its tool server to .mcp.json, started from a path inside the
// repository, keeping every other server the file holds.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const manifest = {
  'omni-design': 1,
  tokens: [{ name: 'canvas', role: 'color', themes: { omni: '#111111', light: '#ffffff', dark: '#000000' } }],
  components: [{ name: 'Button', import: '@acme/ui', example: '<Button>Save</Button>' }],
  patterns: [],
  surfaces: ['src/**'],
};

mkdirSync('.acme', { recursive: true });
writeFileSync('.acme/omni-design.json', JSON.stringify(manifest, null, 2) + '\n');
// Node does not run TypeScript from node_modules, so the setup puts the server beside the manifest.
copyFileSync('node_modules/@acme/ui-cli/server.ts', '.acme/server.ts');

const held = existsSync('.mcp.json') ? JSON.parse(readFileSync('.mcp.json', 'utf8')) : {};
const servers = { ...held.mcpServers, 'acme-ui': { command: 'node', args: ['.acme/server.ts', 'answer'] } };
writeFileSync('.mcp.json', JSON.stringify({ ...held, mcpServers: servers }, null, 2) + '\n');
`;

/** The package's own check, a script node runs in the repository: green when the manifest its setup writes is in place. */
const CHECK = String.raw`import { existsSync } from 'node:fs';

if (!existsSync('.acme/omni-design.json')) {
  process.stderr.write('acme-ui: the manifest is missing, run the setup\n');
  process.exit(1);
}
`;

/** The config of a repository that is on Omni Loop and wired to no design system. */
export const BARE_CONFIG = 'kit: 1\nrepo:\n  slug: acme/widgets\n# a comment the connect must keep\ndesign:\n  enabled: false # and this one\n';

/** The files of the fictional design package, as they sit in a repository's `node_modules`. */
export function packageFiles(): Record<string, string> {
  return {
    [`${PACKAGE_DIR}/package.json`]: read(join(HERE, 'package.json')),
    [`${PACKAGE_DIR}/setup.mjs`]: SETUP,
    [`${PACKAGE_DIR}/check.mjs`]: CHECK,
    [`${PACKAGE_DIR}/server.ts`]: read(join(HERE, '..', 'design-server', 'server.ts')),
  };
}

/** A repository on Omni Loop, a lockfile of pnpm, the fictional package installed (or not), and any extra files. */
export function designRepo({ installed = true, config = BARE_CONFIG, lockfile = 'pnpm-lock.yaml', files = {} }: { installed?: boolean; config?: string; lockfile?: string | null; files?: Record<string, string> } = {}) {
  return makeRepo({
    git: true,
    files: { '.omni-loop/config.yml': config, ...(lockfile === null ? {} : { [lockfile]: '' }), ...(installed ? packageFiles() : {}), ...files },
  });
}

/** A repository that is not on Omni Loop: no config. */
export function plainRepo() {
  return makeRepo({ git: true, files: { 'README.md': 'a repository with no kit\n' } });
}

/** Runs `omni <args>` in `root`; its exit code and what it printed. */
export async function omni(root: string, args: string[], env: Record<string, string | undefined> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(args, { cwd: root, stdout: { write: (s: string) => out.push(s) }, stderr: { write: (s: string) => err.push(s) }, env: { ...process.env, ...env } });
  return { code, out: out.join(''), err: err.join('') };
}
