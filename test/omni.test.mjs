import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { project, SUM } from './project.mjs';

test('an empty project: the scan says "not known", and invents nothing', (t) => {
  const p = project(t);
  const { code, out } = p.omni('scan', '--try');
  assert.equal(code, 0, out);
  assert.match(out, /build: not known\ntest: not known/);
  assert.match(out, /none found/);
  assert.match(out, /there is no commit yet/);
});

test('the scan names the commands, the rules and the risky places, and what it tried', (t) => {
  const p = project(t, { ...SUM, 'AGENTS.md': 'x', 'db/migrations/1.sql': 'x', 'src/auth/login.js': 'x' });
  const { out } = p.omni('scan', '--try');
  assert.match(out, /test: npm run test, from package.json/);
  assert.match(out, /Rules already written: AGENTS.md/);
  assert.match(out, /- db\/migrations\/: stored data/);
  assert.match(out, /- src\/auth\/: who can/);
  assert.match(out, /ok +test: npm run test/);
  assert.equal(p.git('status', '--porcelain'), '');
});

test('the placeholder that npm writes is not a test', (t) => {
  const p = project(t, { 'package.json': '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"}}' });
  assert.match(p.omni('scan').out, /test: not known/);
});

test('set up and removed, a project is as it was', (t) => {
  const p = project(t, SUM), exclude = join(p.root, '.git/info/exclude');
  const seen = () => [readFileSync(exclude, 'utf8'), p.git('status', '--porcelain', '--ignored'), p.git('for-each-ref'), p.git('worktree', 'list'), readdirSync(p.root).join()];
  const before = seen();
  assert.equal(p.init().code, 0);
  assert.equal(p.git('status', '--porcelain'), '');
  p.build('left open', { 'a.txt': 'a' });
  p.omni('remember', 'decision', 'x');
  const asked = p.omni('remove');
  assert.equal(asked.code, 2);
  assert.match(asked.out, /1 memory entries.*not merged:\n- left open/s);
  assert.equal(p.omni('remove', '--yes').code, 0);
  assert.deepEqual(seen(), before);
});

test('the copy of a proof cut in the middle is removed too', (t) => {
  const p = project(t, SUM);
  p.init();
  const { id } = p.build('Add a file', { 'a.txt': 'a' });
  p.omni('set', 'test', `pwd > '${join(p.root, '.omni/where')}'; kill -9 $PPID`);
  assert.equal(p.omni('prove', id).code, null);
  const left = readFileSync(join(p.root, '.omni/where'), 'utf8').trim();
  assert.ok(existsSync(left));
  p.omni('remove', '--yes');
  assert.equal(existsSync(left), false);
  assert.equal(p.git('worktree', 'list').split('\n').length, 1);
});

test('a .omni folder that is not ours is never touched', (t) => {
  const p = project(t, { '.omni/mine.txt': 'mine' });
  assert.match(p.init().out, /not ours/);
  assert.equal(p.omni('remove', '--yes').code, 2);
  assert.equal(readFileSync(join(p.root, '.omni/mine.txt'), 'utf8'), 'mine');
});

test('nothing is set up before the person confirmed the list', (t) => {
  const p = project(t, SUM);
  assert.match(p.omni('init').out, /what the person confirmed/);
  assert.equal(existsSync(join(p.root, '.omni')), false);
});

test('from idea to merged: what lands is what was proven', (t) => {
  const p = project(t, SUM);
  p.init();
  const { id } = p.build('Add a product', { 'product.js': 'export const product = (a, b) => a * b;\n' });
  assert.match(p.omni('merge', id).out, /not proven[^]*not checked/);
  assert.match(p.omni('prove', id).out, /^PROVEN/);
  p.check(id);
  const { code, out } = p.omni('merge', id);
  assert.equal(code, 0, out);
  assert.match(out, /Target: 1 hour, met. Full test runs: 1/);
  assert.ok(existsSync(join(p.root, 'product.js')));
  assert.equal(p.git('status', '--porcelain'), '');
  assert.equal(p.git('branch', '--list', 'omni/*'), '');
  assert.match(p.omni('status').out, /You have nothing to do\.\nLanded:\n- Add a product/);
});

test('an empty project gets its first commit, and its first change brings its own test', (t) => {
  const p = project(t);
  p.init();
  const { id } = p.build('Say hello', SUM);
  assert.match(p.omni('prove', id).out, /no test command is known/);
  p.omni('set', 'test', 'npm test');
  assert.equal(p.omni('prove', id).code, 0);
  p.check(id);
  assert.equal(p.omni('merge', id).code, 0);
});

test('a builder that breaks a test, or claims a false success, is caught', (t) => {
  const p = project(t, SUM);
  p.init();
  const { id } = p.build('Make sum faster', { 'sum.js': 'export const sum = (a) => a;\n' });
  const proof = p.omni('prove', id);
  assert.equal(proof.code, 1);
  assert.match(proof.out, /NOT PROVEN[^]*sum is broken/);
  p.check(id); // the checker is fooled too
  assert.match(p.omni('merge', id).out, /the proof failed/);
  assert.match(readFileSync(join(p.root, 'sum.js'), 'utf8'), /a \+ b/);
});

test('files left beside the code do not help a proof', (t) => {
  const p = project(t, { ...SUM, '.gitignore': 'helper.js\n' });
  p.init();
  p.put({ 'helper.js': '' });
  const { id, copy } = p.build('Use a helper', { 'test.js': "import './helper.js';\n" });
  p.put({ 'helper.js': '' }, copy);
  assert.equal(p.omni('prove', id).code, 1);
});

test('a commit after the proof and the check needs both again', (t) => {
  const p = project(t, SUM);
  p.init();
  const { id, copy } = p.build('Add a file', { 'a.txt': 'a' });
  p.omni('prove', id);
  p.check(id);
  p.run('git', ['commit', '-q', '--allow-empty', '-m', 'more'], copy);
  assert.match(p.omni('merge', id).out, /not proven[^]*not checked/);
});

test('when main moved, the proof is made again', (t) => {
  const p = project(t, SUM);
  p.init();
  const { id } = p.build('Add a file', { 'a.txt': 'a' });
  p.omni('prove', id);
  p.check(id);
  p.git('commit', '-q', '--allow-empty', '-m', 'someone else');
  assert.match(p.omni('merge', id).out, /main moved since the proof/);
  p.omni('prove', id);
  assert.equal(p.omni('merge', id).code, 0);
});

test('a conflict with main is said, not guessed', (t) => {
  const p = project(t, SUM);
  p.init();
  const { id } = p.build('Change sum', { 'sum.js': 'export const sum = (a, b) => b + a;\n' });
  p.put({ 'sum.js': 'export const sum = (x, y) => x + y;\n' });
  p.git('commit', '-qam', 'someone else');
  assert.match(p.omni('prove', id).out, /conflicts with main/);
});

test('a failed check stops the merge until it is repaired and checked again', (t) => {
  const p = project(t, SUM);
  p.init();
  const { id } = p.build('Add a file', { 'a.txt': 'a' });
  p.omni('prove', id);
  p.check(id, 'fail');
  assert.match(p.omni('merge', id).out, /the checker said fail/);
});

test('a verdict needs what was seen, and a real check', (t) => {
  const p = project(t, SUM);
  p.init();
  const { id } = p.build('Add a file', { 'a.txt': 'a' });
  assert.match(p.omni('verdict', id, 'pass').out, /what you saw/);
  assert.match(p.omni('verdict', id, 'pass', '--saw', 'x').out, /nobody is checking it/);
});

test('a risky place waits for an answer or a reason, and other work goes on', (t) => {
  const p = project(t, { ...SUM, 'migrations/1.sql': 'create' });
  p.init();
  const { id } = p.build('Drop the old table', { 'migrations/2.sql': 'drop' });
  p.omni('prove', id);
  p.check(id);
  assert.match(p.omni('merge', id).out, /touches migrations\/2.sql/);
  const question = /Question: (\S+)/.exec(p.omni('ask', 'Delete the old table for good?', '--advice', 'Keep it a month.', '--work', id).out)[1];
  assert.match(p.omni('status').out, /^Needs you:\n- Delete the old table for good\? My advice: Keep it a month\./);
  assert.match(p.omni('merge', id).out, /waits for an answer/);
  const other = p.build('Add a file', { 'a.txt': 'a' });
  p.omni('prove', other.id);
  p.check(other.id);
  assert.equal(p.omni('merge', other.id).code, 0);
  assert.equal(p.omni('answer', question, 'Yes, delete it').code, 0);
  p.omni('prove', id);
  assert.equal(p.omni('merge', id).code, 0);
  assert.match(p.omni('start').out, /Delete the old table for good\? Answer: Yes, delete it \(person/);
});

test('a risky place with the checker\'s reason needs no person', (t) => {
  const p = project(t, { ...SUM, 'migrations/1.sql': 'create' });
  p.init();
  const { id } = p.build('Add a column', { 'migrations/2.sql': 'add' });
  p.omni('prove', id);
  p.check(id, 'pass', '--risk', 'It only adds an empty column.');
  assert.equal(p.omni('merge', id).code, 0);
});

test('a new session knows the handover, the corrections, the decisions and the work open', (t) => {
  const p = project(t, SUM);
  p.init();
  p.omni('remember', 'correction', 'Never use a pop-up.');
  p.omni('remember', 'decision', 'Prices are in euros.', '--by', 'person', '--why', 'we sell in Europe');
  p.omni('handover', 'The builder was half way.');
  const { id } = p.build('Add a file', { 'a.txt': 'a' });
  const { out } = p.omni('start');
  for (const said of ['The builder was half way.', 'Never use a pop-up.', 'Prices are in euros.', 'we sell in Europe', `omni prove ${id}`]) assert.ok(out.includes(said), said);
});

test('the memory refuses a password or a key', (t) => {
  const p = project(t, SUM);
  p.init();
  for (const secret of [`ghp_${'a'.repeat(36)}`, 'postgres://me:' + 'pass@host/db']) {
    assert.match(p.omni('remember', 'decision', `use ${secret}`).out, /password or a key/);
    assert.match(p.omni('handover', secret).out, /password or a key/);
  }
  assert.equal(existsSync(join(p.root, '.omni/memory')), false);
});

test('a project with a remote is told that landing there is not built yet', (t) => {
  const p = project(t, SUM);
  p.init();
  p.git('remote', 'add', 'origin', 'https://example.com/x.git');
  assert.match(p.omni('idea', 'x', '--done', 'y').out, /not built yet/);
});
