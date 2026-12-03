import { Table } from '@omni/ui';
import Link from 'next/link';
import { LAWS_NONE_TEXT } from './business-laws-section';
import { loadBusinessLaws } from './business-laws-load';
import { LAW_VARIANTS_FILE_HINT, NO_LAW_VARIANTS, lawVariantsViewOf, shortSha, type HoldsRow, type Ref, type VariantRow, type LawVariantsView } from './law-variants-section';
import type { LawsRead } from './business-laws-section';
import type { KnowledgeTab } from './product-knowledge.contract';

// The Law variants section of the Knowledge home (PRD 3375 s5), read-only: a matrix of every condition against
// every audience the law home's file declares, each row with the laws and Legal entries it touches, its check
// and, under its feature, what is on and what is off. A variant changes in its file, through a pull request:
// there is no control here.

function Refs({ refs }: { refs: readonly Ref[] }) {
  if (refs.length === 0) return <>—</>;
  return (
    <>
      {refs.map(({ id, href }, i) => (
        <span key={id}>
          {i > 0 && ', '}
          {href === null ? <code>{id}</code> : <Link href={href}>{id}</Link>}
        </span>
      ))}
    </>
  );
}

/** A variant's heading cell: its anchor, its feature with the condition under it, and the disclosure with what is on and off. */
function VariantCell({ row }: { row: VariantRow }) {
  return (
    <>
      <span id={row.id} data-variant={row.id} />
      <strong>{row.feature}</strong>
      <small className="kn-condition">{row.conditionKind} <code>{row.conditionKey}</code></small>
      <details data-variant-detail={row.id}>
        <summary>On and off</summary>
        <p><strong>On</strong> {row.on}</p>
        <p><strong>Off</strong> {row.off}</p>
        {row.note !== null && <p className="ask-muted">{row.note}</p>}
      </details>
    </>
  );
}

const CheckedCell = ({ row }: { row: VariantRow }) => (
  <>
    <span className="kn-check" data-check={row.check.tone}>{row.check.text}</span>
    {row.checkedOn !== null && <small className="kn-condition">{row.checkedOn}{row.release !== null && ` · ${row.release}`}</small>}
  </>
);

/** The audience's column id, apart from the fixed columns whatever the file calls it. */
const audienceColumn = (id: string): string => `audience:${id}`;

type MatrixView = Extract<LawVariantsView, { state: 'matrix' }>;

/** The cell of one value: what the variant says, `any` muted when it names no such dimension. */
const StateCell = ({ state }: { state: string }) => <span className="kn-cell" data-cell={state}>{state}</span>;

/** Under the matrix, where each restricted law or Legal entry holds: a row per id of `holds`. */
function HoldsTable({ holds }: { holds: readonly HoldsRow[] }) {
  if (holds.length === 0) return null;
  const columns = [{ id: 'id', label: 'Law or entry' }, { id: 'holds', label: 'Holds in' }];
  const rows = holds.map(({ ref, groups }) => ({
    id: ref.id,
    cells: {
      id: <Refs refs={[ref]} />,
      holds: <span data-holds={ref.id}>{groups.map(({ dimension, values }) => <span key={dimension} className="kn-holds">{dimension} {values.join(', ')}</span>)}</span>,
    },
  }));
  return <div className="kn-scroll"><Table caption="Holds in" columns={columns} rows={rows} /></div>;
}

/**
 * The value columns, one header group per dimension. @omni/ui's Table has one header row, so a file of several
 * dimensions names the dimension in a first line of each of its columns' headers (beside its first column, and
 * blank over the rest) with the value under it; a file of one dimension keeps its single line.
 */
function valueColumns(view: MatrixView) {
  const several = view.groups.length > 1;
  return view.groups.flatMap((group) => group.columns.map(({ id, label, note }, i) => {
    const value = note === null ? label : <span title={note}>{label}</span>;
    const header = several ? <><span className="kn-group" data-dimension={group.id} data-group-start={i === 0}>{i === 0 ? group.label : ' '}</span>{value}</> : value;
    return { id: audienceColumn(id), label: header };
  }));
}

function Matrix({ view }: { view: MatrixView }) {
  const columns = [
    { id: 'variant', label: 'Variant' },
    ...valueColumns(view),
    { id: 'laws', label: 'Laws' },
    { id: 'legal', label: 'Legal' },
    { id: 'checked', label: 'Checked' },
  ];
  const rows = view.rows.map((row) => ({
    id: row.id,
    cells: {
      variant: <VariantCell row={row} />,
      ...Object.fromEntries(view.audiences.map(({ id }, i) => [audienceColumn(id), <StateCell key={id} state={row.cells[i] ?? '—'} />])),
      laws: <span data-laws><Refs refs={row.laws} /></span>,
      legal: <span data-legal><Refs refs={row.legal} /></span>,
      checked: <CheckedCell row={row} />,
    },
  }));
  return (
    <>
      <div className="kn-scroll"><Table caption="Conditions by audience" columns={columns} rows={rows} /></div>
      <HoldsTable holds={view.holds} />
      <p><a className="kn-open" data-primary href={view.fileHref} rel="noreferrer">Open the file on GitHub</a></p>
    </>
  );
}

const Home = ({ home }: { home: string }) => <a href={`https://github.com/${home}`} rel="noreferrer">{home}</a>;

function Body({ view }: { view: LawVariantsView }) {
  switch (view.state) {
    case 'none':
      return <p className="products-empty" data-law-variants-none={view.why}>{LAWS_NONE_TEXT[view.why]}</p>;
    case 'no-file':
      return (
        <>
          <p className="products-empty" data-law-variants="none">{NO_LAW_VARIANTS}</p>
          <p className="ask-muted">Add <code>{LAW_VARIANTS_FILE_HINT}</code> in <Home home={view.home} />.</p>
        </>
      );
    case 'no-variant':
      return (
        <>
          <p className="products-empty" data-law-variants="none">{NO_LAW_VARIANTS}</p>
          <p className="ask-muted">Add one to <code>{view.file}</code>.</p>
        </>
      );
    case 'unreadable':
      return (
        <div className="kn-notice" role="alert" data-law-variants="unreadable">
          <p><code>law-variants.json</code> does not read at <code>{shortSha(view.sha)}</code>.</p>
          <p className="kn-problem">{view.problem}</p>
        </div>
      );
    case 'matrix':
      return <Matrix view={view} />;
  }
}

/** The section's page, once the laws and their variants were read. */
export function LawVariantsSection({ tab, read }: { tab: KnowledgeTab; read: LawsRead }) {
  const legalIds = tab.legal.entries.filter((entry) => entry.retiredAt === null).map((entry) => entry.id);
  const view = lawVariantsViewOf(read, tab.product.id, legalIds);
  return (
    <section className="ask-card products-section" aria-labelledby="law-variants-title">
      <h2 id="law-variants-title">Law variants</h2>
      {view.state !== 'none' && <p className="ask-muted">Read from <Home home={view.home} /> · newest merge</p>}
      <Body view={view} />
    </section>
  );
}

/** The section's page: the product's laws read as the signed-in person, one read shared with the sub-menu's count. */
export async function LawVariantsRegion({ tab }: { tab: KnowledgeTab }) {
  return <LawVariantsSection tab={tab} read={await loadBusinessLaws(tab.product.id)} />;
}
