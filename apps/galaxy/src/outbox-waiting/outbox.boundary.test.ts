import { describe, expect, it } from 'vitest';
import { boundaries } from './outbox.boundary';
import { ProductItemRow, ProductKeyRow, ProductPrdRow, WaitingDossierRow } from './outbox';

// The dossiers GET /api/waiting/outbox reads, parsed where they come in (PRD 1030).

const row = { id: 'd1', workspace_id: 'w-acme', home_repo: 'acme/widgets', prd: 1, title: 'PRD 1 title' };

describe('a waiting dossier, as the database answers it', () => {
  it('parses the row the read answers, an extra column left out', () => {
    expect(WaitingDossierRow.parse({ ...row, opened_by: 'me', created_at: '2026-09-01T00:01:00Z' })).toEqual(row);
    expect(WaitingDossierRow.parse({ ...row, prd: null })).toEqual({ ...row, prd: null });
  });

  it('refuses a missing column, a wrong type and a forbidden null', () => {
    expect(WaitingDossierRow.safeParse({ id: 'd1', workspace_id: 'w-acme', prd: 1, title: 'PRD 1 title' }).success).toBe(false);
    expect(WaitingDossierRow.safeParse({ ...row, prd: '1' }).success).toBe(false);
    expect(WaitingDossierRow.safeParse({ ...row, title: null }).success).toBe(false);
  });

  it('is registered for schemas:verify with the schema the route parses with', () => {
    expect(boundaries.map((b) => [b.name, b.schema, b.shape])).toEqual([
      ['outbox-waiting: dossiers', WaitingDossierRow, 'rows'],
      ['outbox-waiting: the product PRDs\' items', ProductItemRow, 'rows'],
      ['outbox-waiting: the product PRDs', ProductPrdRow, 'rows'],
      ['outbox-waiting: the products', ProductKeyRow, 'rows'],
    ]);
  });
});

// Bug #3551: the product PRDs' open items, their PRDs and their products' keys, read as the person.
describe('a product PRD\'s item, its PRD and its product, as the database answers them', () => {
  const item = { dossier_id: 'd40', item: 's1-02-reader-parts-missing', rank: 'human-action', body: '---\n', outbox_settlements: [] };

  it('parses the rows the reads answer', () => {
    expect(ProductItemRow.parse(item)).toEqual(item);
    expect(ProductPrdRow.parse({ id: 'd40', title: 'The reader', product_id: 'p1', product_seq: 40 })).toEqual({ id: 'd40', title: 'The reader', product_id: 'p1', product_seq: 40 });
    expect(ProductKeyRow.parse({ id: 'p1', key: null })).toEqual({ id: 'p1', key: null });
  });

  it('refuses a medium item, a PRD with no number in its product, and a missing key', () => {
    expect(ProductItemRow.safeParse({ ...item, rank: 'medium' }).success).toBe(false);
    expect(ProductPrdRow.safeParse({ id: 'd40', title: 'The reader', product_id: 'p1', product_seq: null }).success).toBe(false);
    expect(ProductKeyRow.safeParse({ id: 'p1' }).success).toBe(false);
  });
});
