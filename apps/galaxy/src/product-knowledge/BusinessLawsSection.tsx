import Link from 'next/link';
import type { BusinessLaw } from 'omni-loop/kit/lib/knowledge/business-laws.ts';
import type { Query } from '../nav/query';
import {
  LAWS_NONE_TEXT, NO_BUSINESS_LAWS, checksNote, domainSummaryFor, domainsOfLaw, hasDiffersColumn, hasVerifiedColumn, holdsFor, lawDomainFilterOf, lawFileHref, lawsOfDomain, ownersLine, variantsFor, verifiedFor,
  type LawsRead, type VariantView,
} from './business-laws-section';
import { itemHref, sectionHref } from './knowledge-sections';
import { Section } from './KnowledgeLists';
import type { KnowledgeTab } from './product-knowledge.contract';

// The Business laws section of the Knowledge home and a domain's list of them (PRD 2632 s6): read-only, each law's
// statement, Why, domains and owner, a link to its file on GitHub, filtered by ?domain=<key>. There is no
// edit control anywhere: a law changes in its file, through a pull request its owner approves.

type ReadLaws = Extract<LawsRead, { state: 'read' }>;

/** A line of the Differs for column: who it is on for, the feature linking to its row, the condition key and the check. */
export function VariantLine({ variant }: { variant: VariantView }) {
  return (
    <div className="kn-differs" data-variant={variant.id}>
      {variant.groups.length === 0
        ? variant.audiences.map((label) => <span key={label} className="kn-level" data-audience>{label}</span>)
        : variant.groups.map(({ dimension, labels }) => (
          <span key={dimension} className="kn-dimension" data-dimension={dimension}>
            <span className="ask-muted">{dimension}</span>{' '}
            {labels.map((label, i) => <span key={label}>{i > 0 && ' · '}<span className="kn-level" data-audience>{label}</span></span>)}
          </span>
        ))}
      <Link href={variant.href}>{variant.feature}</Link>
      <code>{variant.condition}</code>
      <span className="kn-check" data-check={variant.check.tone}>{variant.check.text}</span>
    </div>
  );
}

/** A domain's summary above its laws (PRD 3475 s5): its counts, and Complete when none of its laws is stale or never checked. */
function DomainSummaryLine({ read, domain }: { read: ReadLaws; domain: string }) {
  const summary = domainSummaryFor(read, domain);
  if (summary === null) return null;
  return (
    <p className="kn-summary" data-domain-summary={domain} data-complete={summary.complete}>
      {summary.text}
      {summary.complete && <> · <strong>Complete</strong></>}
    </p>
  );
}

/** A law's Verified cell: its way and age, or the setup that is stale or never checked, the whole status in its title. */
function VerifiedCell({ read, lawId }: { read: ReadLaws; lawId: string }) {
  const verified = verifiedFor(read, lawId);
  return verified === null ? <>—</> : <span className="kn-check" data-check={verified.tone} data-verified={verified.tone} title={verified.title}>{verified.text}</span>;
}

/** The laws as a table: statement, Why, domains, owner, what differs for whom, when it was verified and a link to the file. */
function LawsTable({ product, read, laws }: { product: string; read: ReadLaws; laws: readonly BusinessLaw[] }) {
  const differs = hasDiffersColumn(read);
  const verified = hasVerifiedColumn(read);
  return (
    <div className="kn-scroll">
      <table className="kn-table">
        <thead>
          <tr><th scope="col">Law</th><th scope="col">Statement</th><th scope="col">Why</th><th scope="col">Domains</th>{differs && <th scope="col">Differs for</th>}{verified && <th scope="col">Verified</th>}<th scope="col">Owner</th></tr>
        </thead>
        <tbody>
          {laws.map((law) => {
            const domains = domainsOfLaw(law);
            const variants = variantsFor(read, law.id, product);
            const holds = holdsFor(read, law.id);
            return (
              <tr key={`${law.file}#${law.id}`} data-law={law.id}>
                <th scope="row"><a href={lawFileHref(read.home, read.sha, law.file)} rel="noreferrer">{law.id}</a>
                  {holds !== null && <span className="kn-level kn-holds-chip" data-holds-in title={holds.title}>{holds.chip}</span>}
                </th>
                <td className="kn-text">{law.statement}</td>
                <td className="kn-text">{law.why ?? '—'}</td>
                <td className="kn-text" data-domains>
                  {domains.length === 0 ? 'Everywhere' : domains.map((key, i) => (
                    <span key={key}>
                      {i > 0 && ', '}
                      <Link href={itemHref(product, 'domains', key)}>{key}</Link>
                    </span>
                  ))}
                </td>
                {differs && <td data-differs>{variants.length === 0 ? '—' : variants.map((variant) => <VariantLine key={variant.id} variant={variant} />)}</td>}
                {verified && <td data-verified-cell><VerifiedCell read={read} lawId={law.id} /></td>}
                <td>{ownersLine(read.owners)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Laws({ product, read, domain, path }: { product: string; read: ReadLaws; domain: string | null; path: string }) {
  const laws = lawsOfDomain(read.laws, domain);
  const note = checksNote(read);
  return (
    <>
      {note !== null && <div className="kn-notice" data-checks-note><p className="kn-problem">{note}</p></div>}
      <p className="ask-muted">
        Read from <a href={`https://github.com/${read.home}`} rel="noreferrer">{read.home}</a> · newest merge
        {domain !== null && <span data-domain-filter={domain}> Laws of {domain} · <Link href={path}>All domains</Link></span>}
      </p>
      {domain !== null && laws.length > 0 && <DomainSummaryLine read={read} domain={domain} />}
      {laws.length === 0
        ? <p className="products-empty">{domain === null ? NO_BUSINESS_LAWS : `No business law names ${domain}.`}</p>
        : <LawsTable product={product} read={read} laws={laws} />}
    </>
  );
}

/** The section's page, once the laws were read. */
export function BusinessLawsSection({ tab, read, query }: { tab: KnowledgeTab; read: LawsRead; query: Query }) {
  const product = tab.product.id;
  const path = sectionHref(product, 'business-laws');
  const domain = lawDomainFilterOf(query);
  return (
    <Section
      id="business-laws-title" title="Business laws"
      lede="The rules of the product, each with the reason it exists. Every repository of the product is judged by the same ones, and they change in their file, through a pull request their owner approves."
    >
      {read.state === 'none'
        ? <p className="products-empty" data-laws-none={read.why}>{LAWS_NONE_TEXT[read.why]}</p>
        : <Laws product={product} read={read} domain={domain} path={path} />}
    </Section>
  );
}

/** A domain's page lists the laws of that domain; says why when there are none to read. */
export function DomainLaws({ product, domain, read }: { product: string; domain: string; read: LawsRead }) {
  if (read.state === 'none') return <p className="ask-muted" data-laws-none={read.why}>{LAWS_NONE_TEXT[read.why]}</p>;
  const laws = lawsOfDomain(read.laws, domain);
  if (laws.length === 0) return <p className="ask-muted">{NO_BUSINESS_LAWS}</p>;
  return (
    <>
      <DomainSummaryLine read={read} domain={domain} />
      <LawsTable product={product} read={read} laws={laws} />
    </>
  );
}
