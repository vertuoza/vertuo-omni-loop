import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { chromium } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import { themeCss } from '../../ask/theme-tokens';
import { McpServerCard } from './McpServerCard';
import { ProductKeyCard } from './ProductKeyCard';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));

// The buttons of Product settings' Product key and MCP server cards (bug 3477). A card (`ask-card`) is a grid,
// and its buttons sit in a `links-actions` row, whose `margin-left: auto` right-aligns the actions at the end
// of a form's flex row. As a grid item of the card it sent the whole row to the card's far right edge: on a
// full-width page an owner saw the key field, an empty gap, then "Set once. It never changes.", and no Set key.
// The row starts at the card's left edge, under the field it acts on. Fictional product only.

const sheet = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
// The stylesheets the settings page loads: the app layout's (ask.css, home.css, dashboard.css), then the route's.
const CSS = [
  '../../ask/ask.css', '../../switch/home.css', '../../dashboard/dashboard.css',
  '../../products/products.css', '../../product-home/product-home.css', '../knowledge.css', '../../business/business.css',
].map(sheet).join('\n');

const keyCard = createElement(ProductKeyCard, {
  card: { name: 'Acme Data Intelligence', key: null, owner: true, archived: false }, product: 'p-1', source: { kind: 'demo' },
});
const mcpCard = createElement(McpServerCard, {
  card: { key: 'acme', on: true, owner: true, archived: false, origin: 'https://omni.example', missing: [] }, product: 'p-1', source: { kind: 'demo' },
});

/** The cards inside the app shell and the knowledge screen's column, as the settings page nests them. */
const page = (cards: ReactElement[]) =>
  `<!doctype html><html><head><style>${themeCss()}\n${CSS}</style></head><body>` +
  `<div class="ask app-shell"><main class="ask-main"><div class="ask-col products product-home">` +
  `${cards.map((card) => renderToStaticMarkup(card)).join('')}</div></main></div></body></html>`;

const browserHere = (() => {
  try {
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
})();

/** The declarations of the rules whose selector list holds `selector`, in the order the page reads them. */
const declarations = (selector: string): string[] =>
  [...CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter(([, selectors = '']) => selectors.split(',').some((s) => s.trim().replace(/\s+/g, ' ') === selector))
    .map(([, , body = '']) => body);

describe('the settings cards\' buttons (bug 3477)', () => {
  it('keeps a card\'s own row of buttons at the card\'s left edge, wherever a form\'s row is right-aligned', () => {
    expect(declarations('.links-actions').join(';')).toMatch(/margin-left:\s*auto/);
    expect(declarations('.ask-card > .links-actions').join(';')).toMatch(/margin-left:\s*0\s*(;|$)/);
  });
});

describe.skipIf(!browserHere)('the settings cards\' buttons in a browser (bug 3477)', () => {
  it('draws each row of buttons at the card\'s left edge, under what it acts on, at 1440 px', async () => {
    const browser = await chromium.launch();
    try {
      const tab = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await tab.setContent(page([keyCard, mcpCard]));
      const rows = await tab.locator('section.ask-card').evaluateAll((cards) => cards.flatMap((card) => {
        const left = card.getBoundingClientRect().left + card.clientLeft + parseFloat(getComputedStyle(card).paddingLeft);
        return [...card.querySelectorAll(':scope > .links-actions')].map((row) => ({
          buttons: [...row.querySelectorAll('button')].map((b) => b.textContent),
          offset: Math.round(row.getBoundingClientRect().left - left),
        }));
      }));
      expect(rows).toEqual([
        { buttons: ['Set key'], offset: 0 },
        { buttons: ['Copy', 'Copy for Claude Code', 'Copy for Cursor'], offset: 0 },
        { buttons: ['Turn off'], offset: 0 },
      ]);
    } finally {
      await browser.close();
    }
  }, 60_000);
});
