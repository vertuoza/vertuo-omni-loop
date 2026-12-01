/**
 * **The Reviewer's reviews a pull request already carries** (PRD 2871, s1), read back by the marker
 * each one opens on (`./verdict.ts`): a round is posted once, and the latest round is the one a
 * mission and the next round act on. A review without the marker (a person's) is never one of them.
 * A merge review (bug #3445) keeps the round of the pass it follows and counts no round: it never
 * posts a round, yet it is the latest review once posted after that round.
 *
 * Pure: it reads the reviews it is handed, as GitHub lists them.
 */
import { readReviewMarker } from './verdict.ts';
import type { VerdictName } from './verdict.ts';

/** One review of a pull request, the fields read here. */
export type ListedReview = { id: number; body?: string | null | undefined; html_url?: string | null | undefined; commit_id?: string | null | undefined };

/** A review the Reviewer posted: its round, its verdict, whether it is a merge review, its link and the commit it is on. */
export type PostedReview = { round: number; verdict: VerdictName; merge: boolean; url: string | null; commit: string | null };

/** Every review of `reviews` that carries the marker, in GitHub's order. */
function postedReviews(reviews: readonly ListedReview[]): PostedReview[] {
  return reviews.flatMap((review) => {
    const marker = readReviewMarker(review.body);
    return marker ? [{ ...marker, url: review.html_url ?? null, commit: review.commit_id ?? null }] : [];
  });
}

/** The review that already posted `round`, or `null`: a merge review posts no round (bug #3445). */
export function postedRound(reviews: readonly ListedReview[], round: number): PostedReview | null {
  return postedReviews(reviews).find((review) => review.round === round && !review.merge) ?? null;
}

/** How many of the Reviewer's reviews asked for changes, rounds and merge reviews alike (bug #3445): the second leaves no fix. */
export const askedFor = (reviews: readonly ListedReview[]): number => postedReviews(reviews).filter((review) => review.verdict === 'changes').length;

/** The latest round posted: the highest, the last listed of it when posted twice; `null` when none was. */
export function latestReview(reviews: readonly ListedReview[]): PostedReview | null {
  let latest: PostedReview | null = null;
  for (const review of postedReviews(reviews)) if (!latest || review.round >= latest.round) latest = review;
  return latest;
}
