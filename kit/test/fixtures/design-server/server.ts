// A fictional design system's tool server, for the design doctor's probe (PRD omni-loop-38). It
// speaks MCP over stdio, one JSON message a line, and behaves as its first argument says:
//   answer  answers initialize and tools/list
//   hang    answers initialize, then never answers tools/list
//   exit    writes an error and exits 3 before answering
// A second argument names a file the server writes its process id to, so a test can see it stopped.
// ACME_UI_MODE, when set, wins over the first argument: a test proves the probe passes the entry's env.
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const mode = process.env.ACME_UI_MODE ?? process.argv[2] ?? 'answer';
const pidFile = process.argv[3];
if (pidFile !== undefined) writeFileSync(pidFile, String(process.pid));

if (mode === 'exit') {
  process.stderr.write('acme-ui: cannot find the design tokens\n');
  process.exit(3);
}

const send = (message: unknown): void => {
  process.stdout.write(`${JSON.stringify(message)}\n`);
};

const tools = [
  { name: 'acme_component', description: 'One component of the acme design system', inputSchema: { type: 'object' } },
  { name: 'acme_tokens', description: 'The acme design tokens', inputSchema: { type: 'object' } },
];

// Noise a real server may print first: the probe reads past any line that is no message.
process.stdout.write('acme-ui server starting\n');

/** The result a request gets, by its method; undefined when it gets none (a notification, or tools/list while hanging). */
const results: Record<string, unknown> = {
  initialize: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'acme-ui', version: '1.0.0' } },
  'tools/list': mode === 'answer' ? { tools } : undefined,
};

createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line) as { id?: unknown; method?: string };
  const result = message.id === undefined ? undefined : results[message.method ?? ''];
  if (result !== undefined) send({ jsonrpc: '2.0', id: message.id, result });
});
