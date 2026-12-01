import { SettingsHeader, SettingsSection } from '@omni/ui';
import { Streamed } from '../skeleton/Streamed';
import { ListSkeleton } from '../skeleton/Skeleton';
import { Notice } from '../ask/page/Notice';
import { APP_HOME } from '../switch/switch';
import type { Claim, Product } from './model';
import { faceOf } from '../people/face';
import { BusinessPage, type BusinessPageProps } from './BusinessPage';
import type { Constituents } from './constituents-panel';
import type { Persona } from './personas';
import { ConnectAgent, type ConnectAgentProps } from '../agent-connect/tokens/ConnectAgent';
import type { AgentToken } from '../agent-connect/tokens/model';
import { AgentQuestions, type AgentQuestionsProps } from '../agent-connect/questions/AgentQuestions';
import type { AgentQuestion } from '../agent-connect/questions/model';

// Settings → Business in each situation (PRD 748 s2), decided once by the page: no database here;
// signed out (sign in on /app, then come back); an account in no workspace; the business that could
// not be read; or the business itself, any member's to pick and confirm. Every situation starts with
// the Settings tabs, Fleets · Repositories · Business.
//
// Since PRD 2240 s6 the page keeps only "+ Add a product" (BusinessPage part `products`): Region, the picks,
// the claim lists, To check and the draft are the product's Knowledge › Settings.
//
// PRD omni-loop-30 s2: the page is a SettingsHeader and SettingsSections, each with one help line. "What you sell"
// holds Add a product; "Who for and where" and "Against whom" are not drawn, their controls being on the product's
// Knowledge › Settings (an empty section would say nothing); Agents holds Connect an agent and the questions.
//
// Each of the two may be a read still pending (omni-loop-29 s2): it then streams in its own Suspense, a
// skeleton in its place, and the claims never wait for it.
//
// Below the business, Connect an agent (PRD 855 s1, ../agent-connect/tokens/): a member's read-only
// links for their editors' agents, shown once made, and the workspace's list, when the page has it.
// Above it, the questions agents couldn't answer (PRD 855 s3, ../agent-connect/questions/), when the
// page has them: each answered once as a confirmed claim, or dismissed.

export type BusinessScreenView =
  | { kind: 'closed' }
  | { kind: 'sign-in' }
  | { kind: 'no-workspace' }
  | { kind: 'unreadable' }
  | ({ kind: 'business'; agents?: ConnectAgentProps | Promise<ConnectAgentProps>; questions?: AgentQuestionsProps | Promise<AgentQuestionsProps> } & BusinessPageProps);

/** The demo's sample claims: a filled business, some of it cited. No real company is named. */
export const DEMO_CLAIMS: Claim[] = [
  { id: 'demo-1', seq: 1, kind: 'offering', value: 'ERP', source: 'pick', state: 'confirmed', cited: 3, lastBy: 'think-big concept #9' },
  { id: 'demo-2', seq: 2, kind: 'size', value: '2-50', source: 'pick', state: 'confirmed', cited: 3, lastBy: 'think-big concept #9' },
  { id: 'demo-3', seq: 3, kind: 'trade', value: 'construction', source: 'pick', state: 'confirmed', cited: 2, lastBy: 'think-big concept #9' },
  { id: 'demo-4', seq: 4, kind: 'rival', value: 'Acme Build', source: 'pick', state: 'confirmed', cited: 1, lastBy: 'think-big concept #9' },
  { id: 'demo-5', seq: 5, kind: 'region', value: 'Belgium', source: 'pick', state: 'confirmed', cited: 0, lastBy: null },
];

/** The demo's account: the owner, so every control of the Constituents panel can be tried. */
const DEMO_ME = 'demo-you';

/** The demo's constituents (PRD 871 s2): none yet, as in every new workspace; what the demo's owner
 * adds stays in the page, history included. */
export const DEMO_CONSTITUENTS: Constituents = {
  constituents: [], events: [], owner: true, me: DEMO_ME,
  people: { [DEMO_ME]: { name: 'You', face: faceOf({ name: 'You' }) } },
};

/** The demo's one product (PRD 748 s4): "+ Add a product" adds a second, in the page only. */
export const DEMO_PRODUCTS: Product[] = [{ id: 'demo-product-1', name: 'Acme ERP' }];

/** The demo's sample personas (PRD 799 s3): a small cast of kinds of customer, naming no real company
 * or person. */
export const DEMO_PERSONAS: Persona[] = [
  {
    id: 'demo-persona-1', product: 'demo-product-1', ordinal: 1, name: 'Marc', stance: 'skeptical', trade: 'plumber',
    avatar: { v: 1, skin: 1, hair: 5, hairColor: 1, outfit: 0, accessory: 1 },
    who: 'Plumber, runs his own company of 5 plumbers. Does his quotes at night on his phone.',
    usage: 'Mostly the quotes and the dashboard.',
  },
  {
    id: 'demo-persona-2', product: 'demo-product-1', ordinal: 2, name: 'Sofia', stance: 'enthusiastic', trade: 'office',
    avatar: { v: 1, skin: 3, hair: 3, hairColor: 0, outfit: 0, accessory: 2 },
    who: 'Keeps a 20-person renovation company running: invoices, planning, suppliers.',
    usage: 'Invoices, planning and supplier orders, every day.',
  },
  {
    id: 'demo-persona-3', product: 'demo-product-1', ordinal: 3, name: 'Yves', stance: 'neutral', trade: 'electrician',
    avatar: { v: 1, skin: 0, hair: 0, hairColor: 3, outfit: 1, accessory: 3 },
    who: 'Two-person electrical company, works mostly for other builders.',
    usage: 'Quotes and time on site.',
  },
];

/** The demo's sample link (PRD 855 s1): one of the viewer's own, made in the demo, never used. */
export const DEMO_TOKENS: AgentToken[] = [
  {
    id: 'demo-token-1', name: 'My editor', lastFour: 'x7Qe', createdAt: '2026-09-28T09:00:00.000Z', lastUsedAt: null,
    maker: { id: 'demo-me', login: 'you', name: 'You' }, mine: true, canRevoke: true, working: true,
  },
];

/** The demo's sample questions (PRD 855 s3): one asked twice by the demo's link, one asked once. */
export const DEMO_QUESTIONS: AgentQuestion[] = [
  {
    id: 'demo-question-1', question: 'Do we sell in Luxembourg?', asked: 2, askedBy: 'My editor', repo: 'acme/erp',
    file: 'src/quotes/NewQuoteForm.tsx', firstAskedAt: '2026-09-29T14:00:00.000Z', lastAskedAt: '2026-09-30T10:00:00.000Z',
    product: 'demo-product-1',
  },
  {
    id: 'demo-question-2', question: 'Do our customers invoice in several currencies?', asked: 1, askedBy: 'My editor', repo: null,
    file: null, firstAskedAt: '2026-09-28T16:00:00.000Z', lastAskedAt: '2026-09-28T16:00:00.000Z', product: 'demo-product-1',
  },
];

export function BusinessScreen({ view }: { view: BusinessScreenView }) {
  return <BusinessBody view={view} />;
}

function BusinessBody({ view }: { view: BusinessScreenView }) {
  switch (view.kind) {
    case 'closed':
      return (
        <Notice title="The business is not open here">
          <p className="ask-muted">This deployment has no database, so it holds no workspace’s business.</p>
        </Notice>
      );
    case 'sign-in':
      return (
        <Notice title="Sign in to see your business">
          <p className="ask-muted">Your workspace’s business is for its members. <a href={APP_HOME}>Sign in on your dashboard</a>, then come back.</p>
        </Notice>
      );
    case 'no-workspace':
      return (
        <Notice title="Your account is not in a workspace">
          <p className="ask-muted">A business belongs to a workspace. Sign in with your GitHub account to see yours.</p>
        </Notice>
      );
    case 'unreadable':
      return (
        <Notice title="Couldn’t load your business" tone="error">
          <p className="ask-muted">Reload in a moment.</p>
        </Notice>
      );
    case 'business': {
      const { agents, questions, ...props } = view;
      return (
        <div className="ask-col business">
          <SettingsHeader
            title="Business"
            description="What agents read about each product (its picks, claims, constituents, personas and pitch) is on that product’s Knowledge tab."
          />
          <SettingsSection title="What you sell" description="Add each product you sell; its offering, customers and rivals are on its Knowledge tab.">
            <BusinessPage {...props} part="products" />
          </SettingsSection>
          <SettingsSection title="Agents" description="Links for your editors’ agents, and the questions they could not answer from what is written.">
            <AgentSections questions={questions} agents={agents} />
          </SettingsSection>
        </div>
      );
    }
  }
}

/** The agents' two sections below the claims: drawn as given, or streamed in when their read is pending. */
function AgentSections({ questions, agents }: { questions: AgentQuestionsProps | Promise<AgentQuestionsProps> | undefined; agents: ConnectAgentProps | Promise<ConnectAgentProps> | undefined }) {
  return (
    <>
      {questions && (
        <div className="business-agents">
          {questions instanceof Promise
            ? <Streamed read={questions} skeleton={<ListSkeleton what="the agents’ questions" rows={2} />}>{(value) => <AgentQuestions {...value} />}</Streamed>
            : <AgentQuestions {...questions} />}
        </div>
      )}
      {agents && (
        <div className="business-agents">
          {agents instanceof Promise
            ? <Streamed read={agents} skeleton={<ListSkeleton what="your agent links" rows={2} />}>{(value) => <ConnectAgent {...value} />}</Streamed>
            : <ConnectAgent {...agents} />}
        </div>
      )}
    </>
  );
}
