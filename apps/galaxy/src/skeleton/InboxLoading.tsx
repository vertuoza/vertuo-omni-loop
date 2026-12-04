import { Skeleton } from '@vertuoza/ui/skeleton';
import './skeleton.css';

// What the Inbox's three folders draw while their page starts (PRD omni-loop-42, s3): the list's shape,
// one row per item (a title line and a facts line), beside the reading pane's frame, which stays drawn
// at its place while the page arrives. The bones are @vertuoza/ui's Skeleton; the frame is the reader's
// box (PRD omni-loop-40), so nothing moves when the list fills in. Busy for assistive technology, and it
// says what is loading.

/** The Inbox's list and reading pane, as it loads: `rows` list items, then the pane's frame. */
export function InboxLoading({ what, rows = 5 }: { what: string; rows?: number }) {
  return (
    <div className="skel-inbox" aria-busy="true">
      <span className="ask-sr">{`Loading ${what}…`}</span>
      <ul className="skel-list">
        {Array.from({ length: rows }, (_, i) => (
          <li key={i} className="skel-box skel-inbox-item">
            <Skeleton className="skel-inbox-bone skel-inbox-title" />
            <Skeleton className="skel-inbox-bone skel-inbox-facts" />
          </li>
        ))}
      </ul>
      <div className="skel-box skel-inbox-pane">
        <Skeleton className="skel-inbox-bone skel-inbox-title" />
        <Skeleton className="skel-inbox-bone skel-inbox-line" />
        <Skeleton className="skel-inbox-bone skel-inbox-facts" />
      </div>
    </div>
  );
}
