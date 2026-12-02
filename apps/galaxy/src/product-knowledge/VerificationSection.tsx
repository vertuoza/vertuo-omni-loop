import { Table } from '@omni/ui';
import Link from 'next/link';
import { LAWS_NONE_TEXT, NO_BUSINESS_LAWS, type LawsRead } from './business-laws-section';
import { loadBusinessLaws } from './business-laws-load';
import type { KnowledgeTab } from './product-knowledge.contract';
import { LAW_CHECKS_FILE_HINT, NO_CHECK, shortSha, verificationViewOf, type DomainRow, type VerificationView } from './verification-section';

// The Verification section of the Knowledge home (PRD 3475 s7), read-only: a row per domain with its counts and
// Complete or what blocks it, then the laws still to verify with the setup behind each. A check changes in its
// file, through a pull request: there is no control here, and no sign-off is stored.

type TableView = Extract<VerificationView, { state: 'table' }>;

const Home = ({ home }: { home: string }) => <a href={`https://github.com/${home}`} rel="noreferrer">{home}</a>;

const StatusCell = ({ row }: { row: DomainRow }) =>
  row.complete
    ? <strong className="kn-check" data-check="complete" data-domain-status="complete">Complete</strong>
    : <span className="kn-check" data-check={row.stale > 0 ? 'stale' : 'never'} data-domain-status="blocked">{row.blocks}</span>;

function DomainsTable({ domains }: { domains: TableView['domains'] }) {
  const columns = [
    { id: 'domain', label: 'Domain' }, { id: 'laws', label: 'Laws' }, { id: 'verified', label: 'Verified' }, { id: 'stale', label: 'Stale' },
    { id: 'notTestable', label: 'Not testable' }, { id: 'neverChecked', label: 'Never checked' }, { id: 'status', label: 'Status' },
  ];
  const rows = domains.map((row) => ({
    id: row.domain,
    cells: {
      domain: <span data-domain-row={row.domain}><Link href={row.href}>{row.domain}</Link></span>,
      laws: String(row.laws), verified: String(row.verified), stale: String(row.stale), notTestable: String(row.notTestable), neverChecked: String(row.neverChecked),
      status: <StatusCell row={row} />,
    },
  }));
  return <div className="kn-scroll"><Table caption="Domains" columns={columns} rows={rows} /></div>;
}

function ToVerify({ rows }: { rows: TableView['toVerify'] }) {
  if (rows.length === 0) return null;
  const columns = [{ id: 'law', label: 'Law' }, { id: 'status', label: 'Status' }, { id: 'setup', label: 'Setup to check' }];
  const body = rows.map((row) => ({
    id: row.id,
    cells: {
      law: <span data-to-verify={row.id}><Link href={row.href}>{row.id}</Link></span>,
      status: <span className="kn-check" data-check={row.tone}>{row.state}</span>,
      setup: row.setup,
    },
  }));
  return (
    <>
      <h3>To verify</h3>
      <div className="kn-scroll"><Table caption="To verify" columns={columns} rows={body} /></div>
    </>
  );
}

function Body({ view }: { view: VerificationView }) {
  switch (view.state) {
    case 'none':
      return <p className="products-empty" data-verification-none={view.why}>{LAWS_NONE_TEXT[view.why]}</p>;
    case 'no-file':
      return (
        <>
          <p className="products-empty" data-verification="none">{NO_CHECK}</p>
          <p className="ask-muted">Add <code>{LAW_CHECKS_FILE_HINT}</code> in <Home home={view.home} />.</p>
        </>
      );
    case 'unreadable':
      return (
        <>
          <div className="kn-notice" role="alert" data-verification="unreadable">
            <p><code>law-checks.json</code> does not read at <code>{shortSha(view.sha)}</code>.</p>
            <p className="kn-problem">{view.problem}</p>
          </div>
          <p><a className="kn-open" data-primary href={view.fileHref} rel="noreferrer">Open the file on GitHub</a></p>
        </>
      );
    case 'table':
      return (
        <>
          {view.domains.length === 0 ? <p className="products-empty">{NO_BUSINESS_LAWS}</p> : <DomainsTable domains={view.domains} />}
          <ToVerify rows={view.toVerify} />
          <p><a className="kn-open" data-primary href={view.fileHref} rel="noreferrer">Open the file on GitHub</a></p>
        </>
      );
  }
}

/** The section's page, once the laws and their checks were read. */
export function VerificationSection({ tab, read }: { tab: KnowledgeTab; read: LawsRead }) {
  const view = verificationViewOf(read, tab.product.id);
  return (
    <section className="ask-card products-section" aria-labelledby="verification-title">
      <h2 id="verification-title">Verification</h2>
      {view.state !== 'none' && <p className="ask-muted">Read from <Home home={view.home} /> · newest merge</p>}
      <Body view={view} />
    </section>
  );
}

/** The section's page: the product's laws and checks read as the signed-in person, one read shared with the sub-menu. */
export async function VerificationRegion({ tab }: { tab: KnowledgeTab }) {
  return <VerificationSection tab={tab} read={await loadBusinessLaws(tab.product.id)} />;
}
