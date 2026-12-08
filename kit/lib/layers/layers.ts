// The words a repository and the Omni page share for what a file is and what a repository is for
// (PRD 2346): ten layers and ten roles, each with a one-line definition, and the alias tables that
// read the words in use before them. The guide's knowledge map page documents the same lists. Nine
// roles name a part of the product; `tool` (PRD 3594) names a repository the team builds or checks the
// product with, outside it, and `isOutsideProduct` is the one place that says so.

/** The ten canonical layers, each with what it covers. A file may be in several. */
export const CANONICAL_LAYERS: Readonly<Record<string, string>> = Object.freeze({
  ui: 'screens and components',
  api: 'REST or RPC routes and their payloads',
  schema: 'GraphQL or other typed contracts callers compile against',
  db: 'stored shapes, migrations, row-level security',
  auth: 'identity, sign-in, access',
  event: 'webhooks, queues, messages between services',
  cli: 'commands a person or an agent types',
  job: 'cron, workers, background runs',
  infra: 'deploy, environments, hosting',
  ci: 'pipelines, hooks, checks',
});

/** The ten canonical roles of a repository in a product, each with what it is. */
export const CANONICAL_ROLES: Readonly<Record<string, string>> = Object.freeze({
  api: 'serves routes, data and business rules to other repositories',
  web: 'a web application a person opens in a browser',
  mobile: 'a mobile application',
  ui: 'a shared set of screens, components or design tokens',
  library: 'code other repositories install and call',
  infra: 'deploy, environments and hosting for the product',
  plan: "holds the product's plans and delivery, and builds no feature itself",
  doc: 'documentation, guides and written knowledge',
  monorepo: 'several of the roles above in one repository',
  tool: 'a tool the team builds or checks the product with (a review bot, a CI bot, scripts); outside the product: never shipped to its users',
});

/** The layers a role usually holds: guidance only, never checked. */
export const ROLE_LAYERS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  api: ['api', 'schema', 'db', 'auth', 'event', 'job'],
  web: ['ui', 'auth', 'api'],
  mobile: ['ui', 'auth', 'api'],
  ui: ['ui'],
  library: ['api', 'cli'],
  infra: ['infra', 'ci'],
  plan: ['cli', 'ci'],
  doc: [],
  monorepo: ['ui', 'api', 'schema', 'db', 'auth', 'event', 'cli', 'job', 'infra', 'ci'],
  tool: ['cli', 'ci', 'job', 'event'],
});

/** Layer words in use before the list, read once as their canonical layer. */
export const LAYER_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  rest: 'api',
  graphql: 'schema',
  database: 'db',
  migration: 'db',
});

/** Role words in use before the list, read once as their canonical role. */
export const ROLE_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  'back-end': 'api',
  backend: 'api',
  'front-end': 'web',
  frontend: 'web',
  docs: 'doc',
  tooling: 'tool',
});

const has = (table: Readonly<Record<string, unknown>>, word: string): boolean => Object.hasOwn(table, word);

/** Whether `word` is one of the ten canonical layers. */
export const isLayer = (word: string): boolean => has(CANONICAL_LAYERS, word);

/** Whether `word` is one of the ten canonical roles. */
export const isRole = (word: string): boolean => has(CANONICAL_ROLES, word);

/** Whether `role` names a repository outside the product: `tool` alone. Every reader asks this rather than comparing words. */
export const isOutsideProduct = (role: string): boolean => role === 'tool';

/** `word` as its canonical layer when it is an alias; any other word unchanged. */
export function layerOf(word: string): string {
  return has(LAYER_ALIASES, word) ? (LAYER_ALIASES[word] ?? word) : word;
}

/** `word` as its canonical role when it is an alias; any other word unchanged. */
export function roleOf(word: string): string {
  return has(ROLE_ALIASES, word) ? (ROLE_ALIASES[word] ?? word) : word;
}

/** The ten layers, in order, as one line: `ui, api, schema, …`. */
export const layerList = (): string => Object.keys(CANONICAL_LAYERS).join(', ');

/** The ten roles, in order, as one line. */
export const roleList = (): string => Object.keys(CANONICAL_ROLES).join(', ');
