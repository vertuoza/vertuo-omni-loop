import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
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

test('set up by the first version and removed by this one, a project is as it was', (t) => {
  const p = project(t, SUM), file = join(p.root, '.omni/settings.json'), before = p.git('for-each-ref');
  p.init();
  const { id } = p.build('Add a file', { 'a.js': '1\n' });
  const { hidden, seenPlaces, ...first } = JSON.parse(readFileSync(file, 'utf8'));
  p.put({ '.omni/settings.json': JSON.stringify(first) });
  p.git('update-ref', `refs/omni/${id}`, 'main');
  assert.equal(p.omni('remove', '--yes').code, 0);
  assert.equal(p.git('for-each-ref'), before);
  assert.doesNotMatch(readFileSync(join(p.root, '.git/info/exclude'), 'utf8'), /omni/);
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
  assert.equal(p.omni('answer', question, 'yes', 'Yes, delete it').code, 0);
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
  const seen = /A risky place, let through on the checker's reason: migrations\/2.sql: It only adds an empty column\./;
  assert.match(p.omni('status').out, seen);
  const { code, out } = p.omni('merge', id);
  assert.equal(code, 0, out);
  assert.match(out, seen);
  assert.match(p.omni('status').out, seen);
});

test('the .omni folder is never in a change', (t) => {
  const p = project(t, SUM);
  p.init();
  const { id, copy } = p.build('Add a file', { 'a.txt': 'a' });
  p.put({ '.omni/handover.md': 'x' }, copy);
  p.run('git', ['add', '-f', '.omni'], copy);
  p.run('git', ['commit', '-qm', 'oops'], copy);
  assert.match(p.omni('built', id).out, /never leaves this machine.*\.omni\/handover\.md/);
  p.run('git', ['rm', '-q', '--cached', '.omni/handover.md'], copy);
  p.run('git', ['commit', '-qm', 'taken out'], copy);
  assert.match(p.omni('built', id).out, /never leaves this machine/, 'it is still in an earlier commit');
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

test('a risky place is known however it is written, and when it is new', (t) => {
  for (const risky of [['--risky', './migrations/**'], ['--risky', 'Migrations'], []]) {
    const p = project(t, risky.length ? { ...SUM, 'migrations/1.sql': 'x' } : SUM);
    p.init(...risky);
    const { id } = p.build('Drop it', { 'migrations/2.sql': 'drop' });
    p.omni('prove', id);
    p.check(id);
    assert.match(p.omni('merge', id).out, /it touches migrations\/2\.sql/, risky.join(' '));
  }
});

test('folders, files and unfinished work of the person are never lost', (t) => {
  const p = project(t, { ...SUM, '.gitignore': 'local.cfg\n' }), own = join(p.root, '../', `omni-own-${p.root.slice(-6)}`);
  t.after(() => rmSync(own, { recursive: true, force: true }));
  p.git('worktree', 'add', '-q', '--detach', join(own, 'copy'));
  p.put({ 'notes.txt': 'mine' }, own);
  p.init();
  const { id, copy } = p.build('Add settings', { 'local.cfg': 'theirs' });
  p.run('git', ['add', '-f', 'local.cfg'], copy); p.run('git', ['commit', '-qm', 'x'], copy);
  p.omni('built', id); p.omni('prove', id); p.check(id);
  p.put({ 'local.cfg': 'mine' });
  assert.equal(p.omni('merge', id).code, 2);
  assert.equal(readFileSync(join(p.root, 'local.cfg'), 'utf8'), 'mine');
  p.put({ 'draft.js': 'x' }, copy);
  assert.match(p.omni('merge', id).out, /landing would delete it/);
  const last = /git branch <name> (\w+)/.exec(p.omni('drop', id).out)[1];
  assert.equal(p.git('show', `${last}:draft.js`), 'x');
  assert.equal(p.omni('remove', '--yes').code, 0);
  assert.equal(readFileSync(join(own, 'notes.txt'), 'utf8'), 'mine');
  assert.ok(existsSync(join(own, 'copy/sum.js')));
});

test('a proof made with other commands is no proof', (t) => {
  const p = project(t, SUM);
  p.init('--test', 'true');
  const { id } = p.build('Break it', { 'sum.js': 'broken' });
  p.omni('prove', id); p.check(id);
  p.omni('set', 'test', 'node test.js');
  assert.match(p.omni('merge', id).out, /the commands changed since the proof/);
});

test('when main is open in another folder, that folder follows', (t) => {
  const p = project(t, SUM), other = `${p.root}-hub`;
  p.git('checkout', '-q', '-b', 'mine');
  p.git('worktree', 'add', '-q', other, 'main');
  p.init();
  const { id } = p.build('Add a file', { 'a.js': '1\n' });
  p.omni('prove', id); p.check(id);
  assert.equal(p.omni('merge', id).code, 0);
  assert.equal(p.run('git', ['status', '--porcelain'], other).out, '');
  assert.ok(existsSync(join(other, 'a.js')));
});

test('commits made beside the branch are not lost', (t) => {
  const p = project(t, SUM);
  p.init();
  const { id, copy } = p.build('Add a file', { 'a.js': '1\n' });
  p.omni('prove', id); p.check(id);
  p.run('git', ['checkout', '-q', '--detach'], copy);
  p.put({ 'b.js': '2\n' }, copy);
  p.run('git', ['add', '-A'], copy); p.run('git', ['commit', '-qm', 'beside'], copy);
  assert.match(p.omni('merge', id).out, /commits that are not on its branch/);
  const beside = p.run('git', ['rev-parse', '--short=10', 'HEAD'], copy).out;
  assert.ok(p.omni('drop', id).out.includes(`git branch <name> ${beside}`));
});

test('unsaved changes of the person are not moved aside by git', (t) => {
  const p = project(t, SUM);
  p.git('config', 'merge.autostash', 'true');
  p.init();
  const { id } = p.build('Change the sum', { 'sum.js': 'export const sum = (a, b) => b + a;\n' });
  p.omni('prove', id); p.check(id);
  p.put({ 'sum.js': 'mine' });
  assert.equal(p.omni('merge', id).code, 2);
  assert.equal(readFileSync(join(p.root, 'sum.js'), 'utf8'), 'mine');
});

test('taken out, it leaves the branches the person made', (t) => {
  const p = project(t, SUM);
  p.init();
  const { id } = p.build('Add a file', { 'a.js': '1\n' });
  p.omni('prove', id); p.check(id); p.omni('merge', id);
  p.git('branch', `omni/${id}`);
  p.put({ '.omni/running/empty': '' });
  assert.equal(p.omni('remove', '--yes').code, 0);
  assert.match(p.git('branch', '--list', `omni/${id}`), /omni/);
});

test('every shape of key that we know is seen, and ordinary words are not', (t) => {
  const p = project(t), long = 'a1B2c3D4e5'.repeat(4);
  p.init();
  const keys = [`ghp_${long}`, `github_pat_${long}`, `AKIA${'A'.repeat(16)}`, `sk-${long}`, `sk_live_${long}`, `xoxb-${long}`, `AIza${long.slice(0, 35)}`, `glpat-${long}`, `npm_${long.slice(0, 36)}`, '-----BEGIN PRIVATE KEY', 'https://me:word@example.com'];
  for (const key of keys) assert.match(p.omni('remember', 'decision', `use ${key} here`).out, /looks like a password or a key/, key.slice(0, 11));
  for (const words of ['the task-list and the ask-me page', 'see https://example.com:8080/a', 'npm_config_cache']) assert.equal(p.omni('remember', 'decision', words).code, 0, words);
});

test('scan finds the tests written for node itself, with or without a package.json', (t) => {
  const file = { 'sum.test.js': "import test from 'node:test';\ntest('x', () => {});\n" };
  assert.match(project(t, file).omni('scan').out, /node --test/);
  assert.match(project(t, { ...file, 'package.json': '{"type":"module"}' }).omni('scan').out, /node --test/);
  assert.doesNotMatch(project(t, { 'sum.test.js': "import { test } from 'vitest';\n" }).omni('scan').out, /node --test/);
});
