import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ProductsHome } from './ProductsHome';
import type { ProductsList } from './products.service';
import { ProductSubSessionsSwitch, WorkspaceSubSessionsSwitch, type ProductSwitchView, type WorkspaceSwitchView } from './sub-sessions-switch';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }));

// The two sub-sessions switches as the server draws them (PRD omni-loop-36 s9; the screens products and
// product-knowledge-settings of the before/after page): the workspace's above the Products list, a
// product's in its Settings; the owner switches both, any other member reads them. Fictional product only.

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, '\'').replace(/\s+/g, ' ').trim();
const radios = (html: string) => [...html.matchAll(/<button[^>]*role="radio"[^>]*aria-checked="(true|false)"[^>]*>([^<]*)<\/button>/g)].map((m) => [m[2], m[1] === 'true']);

const WORKSPACE: WorkspaceSwitchView = { workspace: 'w-1', value: 'off', owner: true, source: { kind: 'demo' } };
const PRODUCT: ProductSwitchView = { product: 'p-1', value: 'follow', workspaceValue: 'off', owner: true, source: { kind: 'demo' } };
const drawWorkspace = (view: Partial<WorkspaceSwitchView>) => renderToStaticMarkup(createElement(WorkspaceSubSessionsSwitch, { view: { ...WORKSPACE, ...view } }));
const drawProduct = (view: Partial<ProductSwitchView>) => renderToStaticMarkup(createElement(ProductSubSessionsSwitch, { view: { ...PRODUCT, ...view } }));

describe('the workspace switch', () => {
  it('AC-9: the owner switches Sub-sessions for every product, Off at first', () => {
    const html = drawWorkspace({});
    expect(text(html)).toContain('Sub-sessions for every product Off');
    expect(text(html)).toContain('Builds each repository in its own session.');
    expect(radios(html)).toEqual([['Off', true], ['On', false]]);
  });

  it('AC-9: a member who is not the owner reads it, with no switch', () => {
    const html = drawWorkspace({ owner: false, value: 'on' });
    expect(text(html)).toContain('Sub-sessions for every product On');
    expect(radios(html)).toEqual([]);
    expect(text(html)).toContain('On. Only the workspace’s owner switches this.');
  });
});

describe('the product switch', () => {
  it('AC-9: the owner switches Sub-sessions: Follow the workspace, On, Off, under what the workspace says', () => {
    const html = drawProduct({});
    expect(text(html)).toContain('Sub-sessions The workspace says Off.');
    expect(radios(html)).toEqual([['Follow the workspace', true], ['On', false], ['Off', false]]);
  });

  it('AC-9: a member who is not the owner reads it, with no switch', () => {
    const html = drawProduct({ owner: false, value: 'on', workspaceValue: 'on' });
    expect(text(html)).toContain('The workspace says On.');
    expect(radios(html)).toEqual([]);
    expect(text(html)).toContain('On. Only the workspace’s owner switches this.');
  });
});

describe('the Products page', () => {
  const LIST: ProductsList = {
    products: [
      { id: 'p-omni', name: 'Omni', repositories: [{ repo: 'acme/a', shared: false }], prds: 2, waiting: 0 },
      { id: 'p-mobile', name: 'Mobile', repositories: [], prds: 0, waiting: 0 },
    ],
    unlinked: [],
    archived: [],
    owner: true,
  };
  const draw = (subSessions?: Parameters<typeof ProductsHome>[0]['subSessions']) =>
    renderToStaticMarkup(createElement(ProductsHome, { view: { kind: 'products', list: LIST }, now: 0, ...(subSessions === undefined ? {} : { subSessions }) }));

  it('draws the workspace switch above the list, and notes the tiles that read On', () => {
    const html = draw({ view: WORKSPACE, products: { 'p-omni': 'on', 'p-mobile': 'follow' } });
    expect(html.indexOf('Sub-sessions for every product')).toBeGreaterThan(html.indexOf('<h1'));
    expect(html.indexOf('Sub-sessions for every product')).toBeLessThan(html.indexOf('data-product="p-omni"'));
    expect(text(/<li[^>]*data-product="p-omni"[^>]*>([\s\S]*?)<\/li>/.exec(html)?.[1] ?? '')).toContain('2 PRDs · 1 repository · sub-sessions on');
    expect(text(/<li[^>]*data-product="p-mobile"[^>]*>([\s\S]*?)<\/li>/.exec(html)?.[1] ?? '')).not.toContain('sub-sessions on');
  });

  it('leaves the switch out when it could not be read', () => {
    expect(draw()).not.toContain('Sub-sessions');
    expect(draw(null)).not.toContain('Sub-sessions');
  });
});
