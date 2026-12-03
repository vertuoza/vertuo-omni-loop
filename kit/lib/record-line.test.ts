// A record line as its readers read it (bug #3524): a time stamp and one code span around the whole line are taken off, nothing else.
import { describe, expect, it } from 'vitest';
import { recordText } from './record-line.ts';

const LINE = 'omni plan: {"v":1,"prd":"acme-39","plan":"x","outcome":"approved"}';

describe('recordText', () => {
  it('reads a line as it is, trimmed, its time stamp dropped', () => {
    expect(recordText(LINE)).toBe(LINE);
    expect(recordText(`  12:00:00 ${LINE}  `)).toBe(LINE);
  });

  it('takes off the one pair of backticks around a whole line, a time stamp before it or not', () => {
    expect(recordText(`\`${LINE}\``)).toBe(LINE);
    expect(recordText(`12:00:00 \`${LINE}\``)).toBe(LINE);
    expect(recordText(' `x` ')).toBe('x');
  });

  it('keeps a line that only mentions a record, a span followed by words, or a doubled pair', () => {
    for (const line of [`the line \`${LINE}\` is what the app reads`, `\`${LINE}\` is the record`, `\`\`${LINE}\`\``, `\`\`${LINE}\``, `\`${LINE}\`\``, '`', '``']) {
      expect(recordText(line), line).toBe(line);
    }
  });
});
