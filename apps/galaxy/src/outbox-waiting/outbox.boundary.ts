import type { Boundary } from '../data/parse-rows';
import {
  DOSSIER_COLUMNS, MAX_DOSSIERS, PRODUCT_KEY_COLUMNS, PRODUCT_PRD_COLUMNS, ProductItemRow, ProductKeyRow, ProductPrdRow, productItemsOf,
  WaitingDossierRow,
} from './outbox';

// GET /api/waiting/outbox's own reads (PRD 1030), for `pnpm schemas:verify`: the newest numbered
// dossiers, whoever opened them; bug #3551: the product PRDs' human-action and high items, their PRDs and
// their products' keys.
export const boundaries: Boundary[] = [
  {
    name: 'outbox-waiting: dossiers',
    read: (db) => db.from('dossiers').select(DOSSIER_COLUMNS).not('prd', 'is', null).order('created_at', { ascending: false }).limit(MAX_DOSSIERS),
    schema: WaitingDossierRow,
    shape: 'rows',
  },
  { name: 'outbox-waiting: the product PRDs\' items', read: (db) => productItemsOf(db), schema: ProductItemRow, shape: 'rows' },
  {
    name: 'outbox-waiting: the product PRDs',
    read: (db) => db.from('dossiers').select(PRODUCT_PRD_COLUMNS).not('product_seq', 'is', null),
    schema: ProductPrdRow,
    shape: 'rows',
  },
  { name: 'outbox-waiting: the products', read: (db) => db.from('products').select(PRODUCT_KEY_COLUMNS), schema: ProductKeyRow, shape: 'rows' },
];
