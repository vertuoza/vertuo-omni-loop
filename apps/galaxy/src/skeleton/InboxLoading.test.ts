import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InboxLoading } from './InboxLoading';

// The Inbox's skeleton (PRD omni-loop-42 s3): list items in the list's shape, beside the reading pane's frame.

describe('the Inbox loading skeleton', () => {
  it('says what is loading and is busy for assistive technology', () => {
    const html = renderToStaticMarkup(h(InboxLoading, { what: 'the Done list' }));
    expect(html).toContain('Loading the Done list…');
    expect(html).toContain('aria-busy="true"');
  });

  it('draws one list item per row, each with a title and a facts line', () => {
    const html = renderToStaticMarkup(h(InboxLoading, { what: 'the Inbox', rows: 3 }));
    expect(html.match(/skel-inbox-item/g)).toHaveLength(3);
    expect(html.match(/skel-inbox-title/g)).toHaveLength(4);
  });

  it('keeps the reading pane frame drawn beside the list', () => {
    const html = renderToStaticMarkup(h(InboxLoading, { what: 'the Inbox' }));
    expect(html).toContain('skel-inbox-pane');
  });
});
