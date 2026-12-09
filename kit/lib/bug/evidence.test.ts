import { describe, expect, it } from 'vitest';
import { causeFaults, evidenceFaults, lastName, pathFaults } from './evidence.ts';

const FILES: Record<string, string> = { 'src/cart.ts': 'export class Cart {\n  total() {}\n  total_cents() {}\n}\n' };
const read = (file: string) => FILES[file];
const input = (body: string) => ({ body, base: 'origin/main', read, settings: {} });
const path = (symbol: string, file: string) => `- **Path:** the reproduction enters at \`${symbol}\` (\`${file}\`), on origin/main before the fix`;

describe('lastName (PRD 3606)', () => {
  it.each([['Cart.total', 'total'], ['Cart::total', 'total'], ['Cart#total', 'total'], ['App\\Cart\\total', 'total'], ['total()', 'total'], ['total', 'total']])('reads %s as %s', (symbol, name) => {
    expect(lastName(symbol)).toBe(name);
  });
});

describe('pathFaults (PRD 3606)', () => {
  it('passes a symbol whose last name is a whole word in a production file of the base', () => {
    expect(pathFaults(input(path('Cart.total', 'src/cart.ts')))).toEqual([]);
  });

  it('refuses a name that is only part of a word there', () => {
    expect(pathFaults(input(path('Cart.tot', 'src/cart.ts')))).toHaveLength(1);
  });

  it('refuses a missing file, a test file and a body with no line', () => {
    expect(pathFaults(input(path('Cart.total', 'src/none.ts')))).toHaveLength(1);
    expect(pathFaults({ ...input(path('Cart.total', 'src/cart.test.ts')), read: () => 'total' })).toHaveLength(1);
    expect(pathFaults(input('## Bug\n'))).toEqual(['the body has no **Path** line']);
  });

  it('refuses a line that names no symbol and file', () => {
    expect(pathFaults(input('- **Path:** unknown'))).toHaveLength(1);
  });
});

describe('causeFaults (PRD 3606)', () => {
  it('passes an agrees line that points inside the file, and reads nothing of the other readings', () => {
    expect(causeFaults(input('- **Handed cause:** agrees — src/cart.ts:4'))).toEqual([]);
    expect(causeFaults(input('- **Handed cause:** differs — elsewhere'))).toEqual([]);
  });

  it('refuses a line past the end of the file, and a missing file', () => {
    expect(causeFaults(input('- **Handed cause:** agrees — src/cart.ts:5'))).toHaveLength(1);
    expect(causeFaults(input('- **Handed cause:** agrees — src/none.ts:1'))).toHaveLength(1);
  });

  it('is part of every fault of the evidence', () => {
    expect(evidenceFaults(input(`${path('Cart.total', 'src/cart.ts')}\n- **Handed cause:** agrees — src/cart.ts:9`))).toHaveLength(1);
  });
});
