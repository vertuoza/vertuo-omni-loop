'use client';
import { Field, Popover, Switch, Tabs } from '@omni/ui';
import Link from 'next/link';
import { BLOCKED_BY_BROWSER } from '../waiting/alerts';
import { useAlerts, useWaiting, type WaitingAlerts } from '../waiting/WaitingProvider';
import { countWords, foldersOf, problemsOf, unreadCounted, type FolderId } from './InboxScreen.model';

// The Inbox's folder row (PRD omni-loop-41 s2; before it, the tab header of PRD omni-loop-22 s5 and
// omni-loop-23 s4), on each of its folders: a visually hidden title (the top bar's trail names the page
// and its folder), then one toolbar row: the folders Open, Done and Workspace (src/inbox/InboxScreen.model.ts,
// foldersOf) with their counts, Open's the waiting list's total (the number the menu, the tab's title and
// its icon dot show; the page's one filled signal shape, named "12 wait on you"), and, at the row's end
// and no longer inside the folders' navigation, the Alerts icon button holding the Desktop alerts and
// Chime switches (kept by the waiting provider, src/waiting/alerts.ts).

/** The folder a page shows: the `FolderId` of the model, under the name the pages already pass. */
export type InboxTab = FolderId;

/** The Alerts icon button: a quiet button at the end of the folder row that opens the two switches. */
function Alerts({ desktop, chime, onDesktop, onChime }: WaitingAlerts) {
  const blocked = desktop === 'blocked';
  return (
    <Popover trigger="Alerts" title="Alerts" openOn="hover" triggerIcon="settings">
      <div className="inbox-alerts">
        <Field label="Desktop alerts" {...(blocked ? { hint: BLOCKED_BY_BROWSER } : {})}>
          <Switch checked={desktop === 'on'} disabled={blocked} onChange={(e) => { onDesktop(e.currentTarget.checked); }} />
        </Field>
        <Field label="Chime">
          <Switch checked={chime} onChange={(e) => { onChime(e.currentTarget.checked); }} />
        </Field>
        <p className="inbox-muted">The tab title and its dot show the same count as the Inbox.</p>
      </div>
    </Popover>
  );
}

/** The folder row as it draws a given count: what the render tests pin. No visible title: the top bar's trail names the page. */
export function InboxFoldersView({ tab, count, words, alerts }: { tab: InboxTab; count: number; words: string; alerts?: WaitingAlerts | undefined }) {
  const items = foldersOf({ open: count }).map((folder) => ({
    id: folder.id,
    label: folder.label,
    href: folder.href,
    ...(folder.count === null ? {} : { count: String(folder.count) }),
    ...(folder.id === 'open' && folder.count !== null ? { attention: true, countLabel: folder.count === 1 ? 'waits on you' : 'wait on you' } : {}),
  }));
  return (
    <div className="inbox-head">
      <h1 className="inbox-vh">Inbox</h1>
      {count === 0 && <p className="inbox-vh" role="status">{words}</p>}
      <div className="inbox-toolbar" data-folders="">
        <Tabs label="Inbox folders" items={items} current={tab} link={Link} filledCount />
        {alerts && <span className="inbox-toolbar-end"><span className="inbox-alerts-button"><Alerts {...alerts} /></span></span>}
      </div>
    </div>
  );
}

/** The folder row, live: the waiting list's total and the alert switches (none signed out). */
export function InboxFolders({ tab }: { tab: InboxTab }) {
  const { counts, unread, unreadPrds } = useWaiting();
  const alerts = useAlerts();
  return <InboxFoldersView tab={tab} count={counts.total} words={countWords(counts.total, unreadCounted(problemsOf(unread, unreadPrds)))} alerts={alerts} />;
}
