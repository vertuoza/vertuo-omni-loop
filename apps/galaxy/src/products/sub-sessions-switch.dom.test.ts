// @vitest-environment happy-dom
// The sub-sessions switches, clicked (PRD omni-loop-36 s9): the owner's pick is written through the
// database's owner-only setter, and a refused write leaves the switch as it was and says who may change it.
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const refresh = vi.fn();
const write = vi.fn<(source: unknown, target: unknown) => Promise<boolean>>();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('./sub-sessions-switch.port', () => ({ switchSubSessions: (source: unknown, target: unknown) => write(source, target) }));

const { ProductSubSessionsSwitch, WorkspaceSubSessionsSwitch } = await import('./sub-sessions-switch');

afterEach(() => { cleanup(); write.mockReset(); refresh.mockReset(); });

const SOURCE = { kind: 'database', url: 'https://db.example', key: 'publishable' } as const;

describe('the sub-sessions switches, clicked', () => {
  it('writes the workspace\'s new default and moves the switch', async () => {
    write.mockResolvedValue(true);
    render(createElement(WorkspaceSubSessionsSwitch, { view: { workspace: 'w-1', value: 'off', owner: true, source: SOURCE } }));
    await userEvent.setup().click(screen.getByRole('radio', { name: 'On' }));
    expect(write).toHaveBeenCalledWith(SOURCE, { scope: 'workspace', workspace: 'w-1', value: 'on' });
    expect(screen.getByRole('radio', { name: 'On' }).getAttribute('aria-checked')).toBe('true');
    expect(refresh).toHaveBeenCalled();
  });

  it('AC-9: a refused write leaves the product\'s switch as it was and says who may change it', async () => {
    write.mockResolvedValue(false);
    render(createElement(ProductSubSessionsSwitch, { view: { product: 'p-1', value: 'follow', workspaceValue: 'off', owner: true, source: SOURCE } }));
    await userEvent.setup().click(screen.getByRole('radio', { name: 'Off' }));
    expect(write).toHaveBeenCalledWith(SOURCE, { scope: 'product', product: 'p-1', value: 'off' });
    expect(screen.getByRole('radio', { name: 'Follow the workspace' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Only the workspace’s owner can change this.');
    expect(refresh).not.toHaveBeenCalled();
  });
});
