import { Button, EmptyState } from '@omni/ui';
import { SignInCard } from '../ask/page/SignInCard';
import { HISTORY_CALLBACK } from '../ask/page/sign-in';
import { WorkspaceHistory } from '../ask/page/WorkspaceHistory';
import type { DoneView } from './inbox.controller';

// The Inbox's Done tab (PRD omni-loop-22, s5): today's Questions history, newest first, with its filters
// and search (src/ask/page/WorkspaceHistory.tsx), or why it could not be read.

/** A history that could not be read (UX-11): nothing was lost, and Try again reads the page again. */
function DoneUnreadable() {
  return (
    <div role="status" aria-live="polite">
      <EmptyState title="The history couldn’t be read" action={<Button variant="quiet" href="/app/inbox/done">Try again</Button>}>
        Nothing was lost. Try again to read it.
      </EmptyState>
    </div>
  );
}

/** A deployment with no database: nothing to read here, so no Try again. */
function DoneNotOpen() {
  return (
    <div role="status" aria-live="polite">
      <EmptyState title="Ask mode is not open here">This deployment has no database, so it cannot show the agent’s questions.</EmptyState>
    </div>
  );
}

const UNREAD = { unavailable: DoneNotOpen, unreachable: DoneUnreadable } as const;

export function InboxDone({ view, signinError }: { view: DoneView; signinError: string | null }) {
  if (view.kind === 'history') {
    return (
      <WorkspaceHistory
        items={view.items} choices={view.choices} filters={view.filters} categories={view.categories}
        all={view.all} matched={view.matched ?? view.all} next={view.next ?? null} now={view.now}
      />
    );
  }
  if (view.kind === 'signed-out') return <SignInCard supabase={view.supabase} returnPath={HISTORY_CALLBACK} error={signinError} />;
  const Unread = UNREAD[view.kind];
  return <Unread />;
}
