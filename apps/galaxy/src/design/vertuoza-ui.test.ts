import type { ComponentProps } from 'react';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { Card } from '@vertuoza/ui/card';
import { InboxDecision, InboxReader } from '@vertuoza/ui/inbox';
import { PartNote } from '@vertuoza/ui/part-note';
import { PropertyList } from '@vertuoza/ui/property-list';
import { ToolLayout } from '@vertuoza/ui/tool-layout';

// The arcade imports Vertuoza's design system (never#11 allows @vertuoza/ui as the one Vertuoza item
// in the code base). The parts the reading pages are built from resolve at the import paths the
// design catalogue lists (.vui/omni-design.json), their types included: `pnpm typecheck` reads this
// file, and the run below loads each part's module.
const PARTS = { Card, InboxDecision, InboxReader, PartNote, PropertyList, ToolLayout };

describe('@vertuoza/ui in the arcade', () => {
  it('loads every part the reading pages are built from', () => {
    for (const [name, part] of Object.entries(PARTS)) {
      expect(typeof part, name).toBe('function');
    }
  });

  it('types each part as a component with its own props', () => {
    expectTypeOf(PropertyList).parameter(0).toEqualTypeOf<ComponentProps<typeof PropertyList>>();
    expectTypeOf<ComponentProps<typeof PropertyList>>().toHaveProperty('items');
    expectTypeOf<ComponentProps<typeof InboxReader>>().not.toBeAny();
    expectTypeOf<ComponentProps<typeof InboxDecision>>().not.toBeAny();
    expectTypeOf<ComponentProps<typeof PartNote>>().not.toBeAny();
    expectTypeOf<ComponentProps<typeof ToolLayout>>().not.toBeAny();
    expectTypeOf<ComponentProps<typeof Card>>().not.toBeAny();
  });
});
