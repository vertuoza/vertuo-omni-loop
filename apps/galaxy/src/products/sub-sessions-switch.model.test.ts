import { describe, expect, it } from 'vitest';
import {
  effectiveOf, followLine, PRODUCT_OPTIONS, productValueOf, stateLabel, tileNote, WORKSPACE_OPTIONS, workspaceValueOf,
} from './sub-sessions-switch.model';

// The sub-sessions switches as pure data (PRD omni-loop-36 s9): their options in the before/after page's
// order, a product following its workspace unless it says On or Off, the line under the product's switch,
// and the note on a tile.

describe('the sub-sessions switches', () => {
  it('offers Off, On for the workspace and Follow the workspace, On, Off for a product', () => {
    expect(WORKSPACE_OPTIONS.map((o) => o.label)).toEqual(['Off', 'On']);
    expect(PRODUCT_OPTIONS.map((o) => o.label)).toEqual(['Follow the workspace', 'On', 'Off']);
  });

  it('a product follows the workspace unless it says On or Off', () => {
    expect(effectiveOf('on', 'follow')).toBe('on');
    expect(effectiveOf('off', 'follow')).toBe('off');
    expect(effectiveOf('on', 'off')).toBe('off');
    expect(effectiveOf('off', 'on')).toBe('on');
  });

  it('reads an unknown stored value as Off for the workspace and Follow for a product', () => {
    expect(workspaceValueOf('on')).toBe('on');
    expect(workspaceValueOf('maybe')).toBe('off');
    expect(workspaceValueOf(null)).toBe('off');
    expect(productValueOf('on')).toBe('on');
    expect(productValueOf('off')).toBe('off');
    expect(productValueOf('follow')).toBe('follow');
    expect(productValueOf(undefined)).toBe('follow');
  });

  it('says what the workspace says under the product switch, and the state beside the workspace one', () => {
    expect(followLine('off')).toBe('The workspace says Off.');
    expect(followLine('on')).toBe('The workspace says On.');
    expect(stateLabel('off')).toBe('Off');
    expect(stateLabel('on')).toBe('On');
  });

  it('notes a tile only when its product reads On', () => {
    expect(tileNote('off', 'on')).toBe('sub-sessions on');
    expect(tileNote('on', undefined)).toBe('sub-sessions on');
    expect(tileNote('on', 'off')).toBeNull();
    expect(tileNote('off', 'follow')).toBeNull();
  });
});
