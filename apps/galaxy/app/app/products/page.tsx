import type { Metadata } from 'next';
import '../../../src/products/products.css';
import { memberSession } from '../../../src/data/member-session';
import { LIVE_PRODUCTS_HOME, productsHomeViewOf } from '../../../src/products/products.controller';
import { ProductsHome } from '../../../src/products/ProductsHome';
import { loadWorkspaceSubSessions } from '../../../src/products/sub-sessions-switch.load';

// /app/products (PRD 1364 s8): Products in the sidebar, the workspace's products as cards with their
// repositories, PRD counts and what waits on the reader, and the repositories in no product below,
// under the app's shared top bar (app/app/layout.tsx). Rendered per request, as the signed-in person,
// so row-level security decides what the reads return. In development (or OMNI_LOOP_DEMO=1), the demo.
// Above the list, the workspace's sub-sessions switch (PRD omni-loop-36 s9), read once the list is.

export const metadata: Metadata = { title: 'Products · OMNI LOOP' };

export default async function ProductsHomeRoute() {
  const session = await memberSession();
  const view = await productsHomeViewOf(session, LIVE_PRODUCTS_HOME);
  const subSessions = view.kind === 'products' ? await loadWorkspaceSubSessions(session, view.list.owner) : null;
  return <ProductsHome view={view} subSessions={subSessions} />;
}
