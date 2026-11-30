import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { NO_OPENER_ENV, pickOpener } from './opener.ts';
import { clearOpenerSetting, readOpenerSetting, settingFile, writeOpenerSetting } from './setting.ts';

const homes: string[] = [];
const home = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sub-session-home-'));
  homes.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the personal opener setting', () => {
  it('is kept in the person home, beside the sign-in, never in a repository', () => {
    const dir = home();
    expect(settingFile(dir)).toBe(join(dir, '.config', 'omni', 'sub-session.json'));
  });

  it('reads no setting until one is written, then the one written', () => {
    const dir = home();
    expect(readOpenerSetting({ home: dir })).toBeNull();
    writeOpenerSetting('warp', { home: dir });
    expect(readOpenerSetting({ home: dir })).toBe('warp');
    writeOpenerSetting('tmux', { home: dir });
    expect(readOpenerSetting({ home: dir })).toBe('tmux');
  });

  it('wins over where the lead runs once read', () => {
    const dir = home();
    writeOpenerSetting('headless', { home: dir });
    expect(pickOpener({ ...NO_OPENER_ENV, termProgram: 'WarpTerminal' }, readOpenerSetting({ home: dir }))).toBe('headless');
  });

  it('reads a broken or foreign file as no setting', () => {
    const dir = home();
    mkdirSync(dirname(settingFile(dir)), { recursive: true });
    writeFileSync(settingFile(dir), '{"opener": ');
    expect(readOpenerSetting({ home: dir })).toBeNull();
    writeFileSync(settingFile(dir), JSON.stringify({ opener: 'runner' }));
    expect(readOpenerSetting({ home: dir })).toBeNull();
  });

  it('refuses to keep an opener a person may not set', () => {
    // @ts-expect-error the runner is never a personal opener
    expect(() => { writeOpenerSetting('runner', { home: home() }); }).toThrow();
  });

  it('forgets the setting, saying whether there was one', () => {
    const dir = home();
    expect(clearOpenerSetting({ home: dir })).toBe(false);
    writeOpenerSetting('t3', { home: dir });
    expect(clearOpenerSetting({ home: dir })).toBe(true);
    expect(existsSync(settingFile(dir))).toBe(false);
    expect(readOpenerSetting({ home: dir })).toBeNull();
  });
});
