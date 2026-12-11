import { spritePixels } from '@omni/design';
import { Notice } from '../../ask/page/Notice';
import { MemberGate } from '../../dashboard/MemberGate';
import { pixelSvg } from '../../design/pixel-svg';
import { CopyCommand } from '../../roadmap/page/CopyCommand';
import type { Board, Job, Runner } from '../runners.contract';
import { CancelButton, CopyFixButton, FixWithAnswersButton, FleetPicker, Refresh, ResumeButton, SendAgainButton, SendToAnyButton, ShowFleetButton } from './actions';
import { cannotRunFix } from './cannot-run-fix';
import {
  afterAnswersWords, answeredOf, parkOf, type Park, bucketCounts, bucketsOf, cancelledByWords, canAnswer, canCancel, canResume, canSendAgain, cannotRunReason, cannotRunTitle, DOCTOR_COMMAND, expiredWhy, failedWhy, fixLineOf, fleetCell, JOB_TABS, jobTabOf, lastJobWords, madeByWords, prdLineOf, prdPageLink, prWords, releaseNotes, repoName, retroLineOf, senderWords, slicesWords, START_COMMAND, stateWords, statusTone, statusWords, targetOf, whereWords,
  type Answered, type Fleet, type JobBucket, type JobTab, type PrdTitles, type ReleaseNote, type RetroPrds, type RunnersPageView,
} from './model';
import { accountChips, asOfWords, designHoldWords, gaugesOf, jobTokensWords, kitBlocks, OLD_RUNNER_WORDS, slotFleets, stateTone, summaryWords, UPDATE_COMMAND, waitingWords, type Gauge } from './health';
import { listedAnswer } from './need-human';
import { NeedHumanButton, NeedHumanProvider, type NeedJob } from './NeedHuman';
import { cameBackWords, keepsWords, lossOf, lostThrice, resumeWords, type Loss } from './loss';
import { jobAgentWords, partLines } from './parts';
import { ReposButton, RepositoriesProvider } from './ReposDrawer';
import { repositoryRows, reposWords, type RepoRow, type RunnerRepos } from './repositories';
import { runnerJob, terminalOf } from './terminal-model';
import { TerminalButton, TerminalProvider, type TerminalJob } from './Terminal';
import { childrenOf, leadOf } from './children';
import { holdsSeat, keptSlots, keptWords, moveTargets, seatStrip, type SeatOnPage } from './seat';
import { MoveSeatButton, PlaceSeatButton } from './SeatActions';
import '../../dashboard/board/board.css';
import './runners.css';

// /app/runners in each situation (PRD 1830 s3), decided once by the page, as /app/loop decides its own:
// closed, signed out and in no workspace through the shared gate; a read that failed; then the
// workspace's runners and jobs, as the `runners` screen draws them. A runner shows its state, its fleet
// (a picker for a workspace owner, text for everyone else), slots used out of slots, its repositories
// and its kit version. The jobs come queued and running first, then the last 50 that ended; a done one
// links its pull request, Cancel shows on a queued or running job and Send again on a failed or
// cancelled one, the first of them the page's one primary action. Each job and each runner has a
// Terminal button opening the job's live log over the page (PRD 1904 s4, ./Terminal.tsx; a runner's
// opens its running job, else its last). With no runner, the page says how to start one. The controls,
// the panel and the 5 s refresh run in the browser (./actions.tsx, ./Terminal.tsx); the rest is drawn on
// the server, so a refresh draws it again with the new rows, the open panel kept. A job whose runner
// released its claims once it ended lists them under its status, each linked, or says why it could not
// (PRD 2175). A done job that ended with questions open reads Need human, filled, with a Need human button
// opening the drawer that answers them (PRD 2255 s3, ./NeedHuman.tsx); `?answer=<job id>` opens it too. Once
// answered or dismissed it reads Done and carries no button. A job that waited on answers reads Answered ·
// fixing and Answered · fixed once they are in, linking the fix job, which reads `after answers · job <id>`
// linking back; with every asked item answered and no fix queued it reads Answered with Fix with answers,
// the row's one primary action (PRD 2270 s2). A job an API key sent names the key as its sender, with `made by
// @<login>` under it and ` · for <acting_for>` when the app said whom it acted for; a job a key cancelled reads
// Cancelled with `by API key <name>` under it (PRD 2425 s5). A bug fix that stopped for a person reads Blocked or
// Stuck under Needs you (bug #3559); its other ends read Done. The runner that
// holds the Supervisor's seat keeps one slot for it, its last pip in cyan with `+1 Supervisor`, and a seat strip with
// Move for an owner; while the workspace has no seat an owner's cards each offer `Place the Supervisor`, and the
// subtitle counts the kept slot out (PRD omni-loop-34 s8, ./seat.ts).

type Supabase = { url: string; key: string };

export interface RunnersPageProps {
  view: RunnersPageView;
  supabase: Supabase | null;
  signinError: string | null;
  /** The job whose Terminal panel the URL opens (`?terminal=<job id>`), if any. */
  terminal?: string | null;
  /** The job whose Need human drawer the URL opens (`?answer=<job id>`), if any (PRD 2255). */
  answer?: string | null;
  /** The jobs tab the URL names (`?jobs=running|cannot|failed|done|all`, PRD 3232); any other value reads Running. */
  jobs?: string | null;
  /** The runner whose repositories drawer the URL opens (`?repos=<runner name>`, PRD 3232); an unknown name opens nothing. */
  repos?: string | null;
}

function Closed() {
  return (
    <Notice title="The Runners page is not open here">
      <p className="ask-muted">This deployment has no database, so it has no runners to show.</p>
    </Notice>
  );
}

function GaugeView({ gauge }: { gauge: Gauge }) {
  return (
    <div className={`runners-gauge${gauge.over ? ' is-over' : ''}`} data-gauge={gauge.key}>
      <div className="runners-gauge-k">{gauge.label}</div>
      <div className="runners-gauge-v" data-content {...(gauge.title === null ? {} : { title: gauge.title })}>{gauge.over && <i className="runners-icon" aria-hidden="true">▲ </i>}{gauge.value}</div>
      {gauge.fill !== null && (
        <div className="runners-gauge-fill">
          <i style={{ width: `${String(Math.round(gauge.fill))}%` }} />
          {gauge.limit !== null && <b className="runners-gauge-limit" title="This runner's limit" style={{ left: `${String(Math.round(gauge.limit))}%` }} />}
        </div>
      )}
      {gauge.spark !== null && (
        <svg viewBox="0 0 100 18" preserveAspectRatio="none" aria-hidden="true"><polyline points={gauge.spark} /></svg>
      )}
    </div>
  );
}

/** A runner's accounts (PRD 2537): one chip each in the file's order, its state in its colour. */
function AccountChips({ runner }: { runner: Runner }) {
  const chips = accountChips(runner);
  if (chips.length === 0) return null;
  return (
    <div className="runners-accounts">
      {chips.map((chip) => <span key={chip.id} className={`runners-chip is-${chip.tone}`} title={chip.title} data-content>{chip.id}</span>)}
    </div>
  );
}

/** A runner card's health, in the spec's order (PRD 3232): its accounts and tokens, then CPU, Memory and Disk with their limit ticks. */
function HealthLine({ runner, now }: { runner: Runner; now: Date }) {
  const gauges = gaugesOf(runner);
  if (gauges === null) {
    return (
      <div className="runners-health runners-old">
        <p className="runners-muted">{OLD_RUNNER_WORDS}</p>
        <CopyCommand command={UPDATE_COMMAND} id={`runners-update-${runner.id}`} />
      </div>
    );
  }
  const asOf = asOfWords(runner, now);
  return (
    <div className={`runners-health${asOf === null ? '' : ' is-grey'}`}>
      <AccountChips runner={runner} />
      {gauges.filter((gauge) => gauge.key === 'tokens').map((gauge) => <GaugeView key={gauge.key} gauge={gauge} />)}
      {gauges.filter((gauge) => gauge.key !== 'tokens').map((gauge) => <GaugeView key={gauge.key} gauge={gauge} />)}
      {asOf !== null && <span className="runners-asof">{asOf}</span>}
    </div>
  );
}

/** Can the runner take work: its state, one pip per slot (a busy one titled with the fleet of the job using it), how many are used, and who uses them. */
function SlotsLine({ runner, board, fleets, now, kept }: { runner: Runner; board: Board; fleets: readonly Fleet[]; now: Date; kept: number }) {
  const used = slotFleets(runner, board.jobs, board.runners, fleets);
  const tone = stateTone(runner);
  const slots = runner.slots - kept;
  return (
    <div className="runners-can">
      <span className={`runners-state is-${tone}`}><i className="runners-dot" aria-hidden="true" />{tone === 'paused' && <i className="runners-icon" aria-hidden="true">▲ </i>}{stateWords(runner, now)}</span>
      <span className="runners-pips" aria-hidden="true">
        {Array.from({ length: slots }, (_, at) => <i key={at} className={`runners-pip${at < runner.used ? ' is-used' : ''}`} {...(at < runner.used && used[at] !== undefined ? { title: used[at] } : {})} />)}
        {kept > 0 && <i className="runners-pip is-seat" title="Kept for the Supervisor" />}
      </span>
      <span data-content>{runner.used} of {slots} {slots === 1 ? 'slot' : 'slots'}</span>
      {kept > 0 && <span className="runners-seat-pill" data-content>+1 Supervisor</span>}
      {used.length > 0 && <span className="runners-muted runners-used-by" data-content>Used by {[...new Set(used)].join(', ')}</span>}
    </div>
  );
}

/** Under a runner's state, the repositories it holds back because its design system is unreachable (PRD omni-loop-38), with the doctor to copy. */
function DesignHoldLine({ runner }: { runner: Runner }) {
  const hold = designHoldWords(runner);
  if (hold === null) return null;
  return (
    <div className="runners-design-hold">
      <span className="runners-why" title={hold.title} data-content>{hold.text}</span>
      <CopyCommand command={DOCTOR_COMMAND} id={`runners-doctor-${runner.id}`} />
    </div>
  );
}

/** The foot of a runner card: its repositories, then its kit, in red with what it blocks only when a queued job waits on it. */
function CardFoot({ runner, blocks, rows }: { runner: Runner; blocks: number; rows: readonly RepoRow[] }) {
  return (
    <div className="runners-card-foot">
      <ReposButton runner={runner.name} words={reposWords(rows)} />
      <span className={`runners-kit${blocks > 0 ? ' is-blocking' : ' runners-muted'}`} data-content>
        {blocks > 0 && <i className="runners-icon" aria-hidden="true">▲ </i>}{runner.version}{blocks > 0 && ` · blocks ${String(blocks)} ${blocks === 1 ? 'job' : 'jobs'}`}
      </span>
    </div>
  );
}

/** The head of a runner card: its name, its fleet (a picker for a workspace owner, text for everyone else) and its Terminal. */
function CardHead({ runner, board, fleets }: { runner: Runner; board: Board; fleets: readonly Fleet[] }) {
  const fleet = fleetCell(runner, board.viewer, fleets);
  const keeps = keepsWords(runner.name, board.saves ?? []);
  return (
    <div className="runners-card-head">
      <span className="runners-name" data-content>{runner.name}{keeps !== null && <small className="runners-keeps runners-muted">{keeps}</small>}</span>
      {fleet.kind === 'picker'
        ? <FleetPicker runner={runner.id} name={runner.name} value={fleet.value} options={fleet.options} />
        : <span data-content>{fleet.label}</span>}
      <TerminalButton job={runnerJob(runner, board.jobs)?.id ?? null} />
    </div>
  );
}

/** The seat strip of the runner that holds the Supervisor's seat: its state, last look, tokens and account, with Move for an owner. */
function SeatStrip({ runner, board, supervisor, now }: { runner: Runner; board: Board; supervisor: SeatOnPage; now: Date }) {
  const { seat } = supervisor;
  if (seat === null || !holdsSeat(runner, seat)) return null;
  const strip = seatStrip(seat, runner, now.toISOString());
  return (
    <div className={`runners-seat is-${strip.state}`}>
      <span className="runners-seat-face" aria-hidden="true" dangerouslySetInnerHTML={{ __html: pixelSvg(spritePixels('menu-supervisor'), { scale: 1, title: '' }) }} />
      <span className="runners-seat-words" data-content>
        <b>{strip.title}</b> <span className="runners-muted">{strip.look} · {strip.tokens}{strip.account !== null && ` · ${strip.account}`}</span>
      </span>
      {board.viewer.owner && <MoveSeatButton workspace={supervisor.workspace} targets={moveTargets(board.runners, seat).map(({ id, name }) => ({ id, name }))} />}
    </div>
  );
}

function RunnerRow({ runner, board, fleets, now, supervisor }: { runner: Runner; board: Board; fleets: readonly Fleet[]; now: Date; supervisor: SeatOnPage | null }) {
  const rows = repositoryRows(runner, board, fleets, now);
  return (
    <div className="runners-row runners-card">
      <CardHead runner={runner} board={board} fleets={fleets} />
      <SlotsLine runner={runner} board={board} fleets={fleets} now={now} kept={keptSlots(runner, supervisor?.seat)} />
      <DesignHoldLine runner={runner} />
      {supervisor !== null && <SeatStrip runner={runner} board={board} supervisor={supervisor} now={now} />}
      {supervisor?.seat === null && board.viewer.owner && <PlaceSeatButton workspace={supervisor.workspace} runner={runner.id} />}
      <HealthLine runner={runner} now={now} />
      <CardFoot runner={runner} blocks={kitBlocks(runner, board.jobs, board.runners, fleets)} rows={rows} />
    </div>
  );
}

/** A done job's button about its answers: Fix with answers once they are in (PRD 2270), Need human while its questions are open (PRD 2255). */
function AnswersButton({ job, primary, answered }: { job: Job; primary: boolean; answered: Answered | null }) {
  if (answered?.button === true && fixLineOf(job) !== null) return <FixWithAnswersButton job={job.id} primary={primary} />;
  return canAnswer(job) ? <NeedHumanButton job={job.id} /> : null;
}

/** Under Lost · resuming, who went silent and which attempt comes next, linking the resume (PRD 2809); under Lost 3 times, the losses' times. */
function LossLine({ loss }: { loss: Loss | null }) {
  if (loss === null) return null;
  return <span className="runners-why" data-content>{loss.resume === null ? loss.why : <a href={`#job-${loss.resume}`}>{loss.why}</a>}</span>;
}

/** Under Failed, why the job failed in its runner's words; a lost job says it in its Lost words instead. */
function FailedWhy({ job, lost }: { job: Job; lost: boolean }) {
  const why = lost ? null : failedWhy(job);
  return why === null ? null : <span className="runners-why" data-content>{why}</span>;
}

/** Under Expired, why it expired, muted as the ended job it is (PRD omni-loop-35): `nobody continued it in 48 h`. */
function ExpiredWhy({ job }: { job: Job }) {
  const why = expiredWhy(job);
  return why === null ? null : <span className="runners-by" data-content>{why}</span>;
}

/** Under the fix job that continues a job that waited on answers: `after answers · job <id>`, linking back (PRD 2270). */
function AfterAnswers({ job }: { job: Job }) {
  const after = afterAnswersWords(job);
  return after !== null && job.continues ? <span className="runners-why"><a href={`#job-${job.continues}`} data-content>{after}</a></span> : null;
}

/** A job that is resuming has its resume queued, so sending it again would run the line twice: nothing to press. Lost 3 times has none, and Resume is its one action. */
function LostAction({ job, primary, loss }: { job: Job; primary: boolean; loss: Loss }) {
  return loss.resume === null ? <ResumeButton line={job.line} repo={job.repo} target={targetOf(job)} primary={primary} /> : null;
}

/** Under a resume's status, in order: the job it came after, its attempt, and what came back once it started (PRD 2809). */
function ResumeLines({ job, board }: { job: Job; board: Board }) {
  const resumed = resumeWords(job);
  const came = cameBackWords(job, board.jobs, board.saves ?? [], board.runners);
  if (resumed === null) return null;
  return (
    <>
      <span className="runners-why"><a href={`#job-${job.resumes ?? ''}`} data-content>{resumed.after}</a></span>
      <span className="runners-why" data-content>{resumed.attempt}</span>
      {came !== null && <span className="runners-came runners-muted" data-content>{came}</span>}
    </>
  );
}

/** Beside Cancel on a Cannot run job, the one fix its reason calls for (PRD 3232). */
function CannotRunFixButton({ job, board, reason }: { job: Job; board: Board; reason: string | null }) {
  const fix = cannotRunFix(job, reason, board.runners, board.viewer);
  if (fix === null) return null;
  if (fix.kind === 'copy') return <CopyFixButton label={fix.label} command={fix.command} />;
  if (fix.kind === 'fleet') return <ShowFleetButton runner={fix.runner} />;
  return <SendToAnyButton line={job.line} repo={job.repo} />;
}

function Action({ job, primary, answered, loss, board, cannotRun }: { job: Job; primary: boolean; answered: Answered | null; loss: Loss | null; board: Board; cannotRun: string | null }) {
  if (canCancel(job)) return <><CancelButton job={job.id} /><CannotRunFixButton job={job} board={board} reason={cannotRun} /></>;
  if (loss !== null) return <LostAction job={job} primary={primary} loss={loss} />;
  if (canSendAgain(job) && job.status !== 'done') return <SendAgainButton line={job.line} repo={job.repo} target={targetOf(job)} primary={primary} />;
  return <DoneActions job={job} primary={primary} answered={answered} />;
}

/** A done job's actions: Send again once it expired (PRD omni-loop-35), its answers' button, Resume, its pull request and its PRD page. */
function DoneActions({ job, primary, answered }: { job: Job; primary: boolean; answered: Answered | null }) {
  const page = prdPageLink(job);
  return (
    <>
      {canSendAgain(job) && <SendAgainButton line={job.line} repo={job.repo} target={targetOf(job)} primary={primary} />}
      <AnswersButton job={job} primary={primary} answered={answered} />
      {canResume(job) && <ResumeButton line={job.line} repo={job.repo} target={targetOf(job)} primary={primary} />}
      {job.status === 'done' && job.prUrl && <a href={job.prUrl}>{prWords(job.prUrl)}</a>}
      {page !== null && <a href={page}>PRD page</a>}
    </>
  );
}

/** One line under a job's status about its claims: the sub-PRs released, each linked, or why the release failed. */
function ReleaseLine({ note }: { note: ReleaseNote }) {
  if (note.kind === 'failed') return <span className="runners-why" data-content>{note.text}</span>;
  return (
    <span className="runners-why">
      Released{' '}
      {note.prs.map((pr, i) => (
        <span key={pr.number}>{i > 0 && ', '}<a href={pr.url} data-content>#{pr.number}</a></span>
      ))}
    </span>
  );
}

/** A job's status: its words, or Lost · resuming and Lost 3 times (PRD 2809), or Answered · fixing / fixed linking the fix, or Answered (PRD 2270). */
function StatusWords({ job, now, answered, cannotRun, loss, park }: { job: Job; now: Date; answered: Answered | null; cannotRun: boolean; loss: Loss | null; park: Park | null }) {
  // A parked job that was continued, or that Omni will not continue, reads Done (PRD 3480).
  const shown = job.outcome === 'waiting-ci' && park === null ? { ...job, outcome: null } : job;
  const words = loss !== null ? loss.words : answered === null ? statusWords(shown, now, cannotRun) : answered.fix === null ? answered.words : <a href={`#job-${answered.fix}`}>{answered.words}</a>;
  return <span className={`runners-status is-${answered?.tone ?? statusTone(shown.status, shown.outcome, cannotRun)}${canAnswer(job) ? ' is-human' : ''}`}>{words}</span>;
}

/** Under Waiting for CI (PRD 3480 s4): when it parked, its pull request and when it continues at the latest; nothing for any other job. */
function ParkLines({ park }: { park: Park | null }) {
  if (park === null) return null;
  return (
    <>
      {park.parked !== null && <span className="runners-why" data-content>{park.parked}</span>}
      <span className="runners-why">{park.pr !== null && <><a href={park.pr.url} data-content>PR #{park.pr.number}</a><span data-content> · </span></>}<span data-content>{park.words === 'Waiting for CI' ? '' : `${park.words} · `}{park.until}</span></span>
    </>
  );
}

/** Under Cancelled, which API key cancelled the job (PRD 2425); nothing for any other job. */
function CancelledBy({ job }: { job: Job }) {
  const words = cancelledByWords(job);
  return words === null ? null : <span className="runners-by" data-content>{words}</span>;
}

/** Under Cannot run, why no runner can take the job (PRD 2482); nothing for any other job. */
function CannotRunWhy({ reason, title }: { reason: string | null; title: string | null }) {
  return reason === null ? null : <span className="runners-why" {...(title === null ? {} : { title })} data-content>{reason}</span>;
}

/** Under a job that turned over to another account, one line per part (PRD 2537); nothing for a job that ran on one. */
function Parts({ job }: { job: Job }) {
  const lines = partLines(job);
  if (lines.length === 0) return null;
  return <span className="runners-parts">{lines.map((line, at) => <span key={at} className="runners-part" title={line.title ?? undefined} data-content>{line.text}</span>)}</span>;
}

/** Beside a job's status, its tokens (PRD 2102) and the agent and model it runs on, then its parts (PRD 2537); each once its runner reported it. */
function RunWords({ job }: { job: Job }) {
  const tokens = jobTokensWords(job);
  const agent = jobAgentWords(job);
  return (
    <>
      {tokens !== null && <span className="runners-tokens" title={tokens.title}>{tokens.text}</span>}
      {agent !== null && <span className="runners-agent" data-content>{agent}</span>}
      <Parts job={job} />
    </>
  );
}

/** Under Queued, why the runners that could take the job are paused (PRD 2102); nothing for any other job. */
function WaitingWhy({ words }: { words: string | null }) {
  return words === null ? null : <span className="runners-why">{words}</span>;
}

function JobRow({ job, board, fleets, prds, retros, now, primary, answeredIds, band = false }: { job: Job; board: Board; fleets: readonly Fleet[]; prds: PrdTitles; retros: RetroPrds; now: Date; primary: boolean; answeredIds: readonly string[]; band?: boolean }) {
  const cannotRun = cannotRunReason(job, board.runners, fleets);
  const waiting = cannotRun === null ? waitingWords(job, board.runners) : null;
  const prd = prdLineOf(job, prds);
  const retro = retroLineOf(job, retros);
  const answered = answeredOf(job, board.jobs, answeredIds);
  const loss = lossOf(job, board.jobs, board.runners, now);
  const park = parkOf(job, board.jobs, now);
  return (
    <div className="runners-row runners-job" id={band ? `need-${job.id}` : `job-${job.id}`}>
      <span className="runners-line">
        <code data-content>{job.line}</code>
        {prd !== null && <span className="runners-prd"><a href={prd.href}>PRD {prd.number}</a><span className="runners-muted" data-content> · {prd.title}</span></span>}
      </span>
      <span className="runners-muted" data-content title={job.repo}>{repoName(job.repo)}</span>
      <span data-content>{senderWords(job)}{madeByWords(job) !== null && <small className="runners-muted runners-made-by"> {madeByWords(job)}</small>}{retro !== null && <small className="runners-muted runners-made-by"> <a href={retro.href}>{retro.words}</a></small>}</span>
      <span data-content>{whereWords(job, board.runners, fleets)}</span>
      <span>
        <StatusWords job={job} now={now} answered={answered} cannotRun={cannotRun !== null} loss={loss} park={park} />
        <ParkLines park={park} />
        <LossLine loss={loss} />
        <CannotRunWhy reason={cannotRun} title={cannotRunTitle(job, board.runners)} />
        <FailedWhy job={job} lost={loss !== null} />
        <ExpiredWhy job={job} />
        <CancelledBy job={job} />
        <AfterAnswers job={job} />
        <ResumeLines job={job} board={board} />
        {slicesWords(job) !== null && <span className="runners-why" data-content>{slicesWords(job)}</span>}
        <RunWords job={job} />
        <WaitingWhy words={waiting} />
        {releaseNotes(job).map((note) => <ReleaseLine key={note.kind} note={note} />)}
      </span>
      <span className="runners-actions"><TerminalButton job={job.id} /><Action job={job} primary={primary} answered={answered} loss={loss} board={board} cannotRun={cannotRun} /></span>
    </div>
  );
}

const TAB_WORDS: Readonly<Record<JobTab, string>> = { running: 'Running', cannot: 'Cannot run', failed: 'Failed', done: 'Done', all: 'All' };

/** The jobs' tabs (PRD 3232): links with their counts, so they work without script; Cannot run and Failed in `--ask-red` with an icon when above zero. */
function Tabs({ tab, counts }: { tab: JobTab; counts: Record<JobBucket | 'all', number> }) {
  return (
    <nav className="runners-tabs" aria-label="Jobs">
      {JOB_TABS.map((key) => {
        const red = (key === 'cannot' || key === 'failed') && counts[key] > 0;
        return (
          <a key={key} href={`?jobs=${key}`} className={`runners-tab${key === tab ? ' is-selected' : ''}${red ? ' is-red' : ''}`} {...(key === tab ? { 'aria-current': 'page' as const } : {})}>
            {red && <i className="runners-icon" aria-hidden="true">▲</i>}
            {TAB_WORDS[key]} <b>{counts[key]}</b>
          </a>
        );
      })}
    </nav>
  );
}

/** An empty tab says so: Running names the last job that ended and links the tabs with jobs; any other says `No job here.` */
function EmptyTab({ tab, board, counts, now }: { tab: JobTab; board: Board; counts: Record<JobBucket | 'all', number>; now: Date }) {
  if (tab !== 'running') return <div className="runners-empty"><p><strong>No job here.</strong></p><p className="runners-muted">Nothing here in the last 50.</p></div>;
  const last = lastJobWords(board.jobs, now);
  const others = JOB_TABS.filter((key) => key !== 'running' && key !== 'all' && counts[key] > 0);
  return (
    <div className="runners-empty">
      <p><strong>Nothing running.</strong></p>
      {last !== null && <p className="runners-muted">{last}</p>}
      {others.length > 0 && <p className="runners-muted">{others.map((key, at) => <span key={key}>{at > 0 && ' · '}<a href={`?jobs=${key}`}>{TAB_WORDS[key]} {counts[key]}</a></span>)}</p>}
    </div>
  );
}

function Jobs({ board, fleets, prds, retros, now, answered, tab }: { board: Board; fleets: readonly Fleet[]; prds: PrdTitles; retros: RetroPrds; now: Date; answered: readonly string[]; tab: JobTab }) {
  if (board.jobs.length === 0) return <p className="runners-muted">No job yet.</p>;
  const buckets = bucketsOf(board, fleets, answered, now);
  const counts = bucketCounts(buckets);
  const needs = board.jobs.filter((job) => buckets.get(job.id) === 'needs');
  const shown = board.jobs.filter((job) => tab === 'all' || buckets.get(job.id) === tab);
  // A job that is resuming offers nothing to press (PRD 2809): it never takes the page's primary action. The one primary action is
  // chosen among the jobs on screen: the band first, then the open tab.
  const resuming = (job: Job) => lossOf(job, board.jobs, board.runners, now)?.resume != null;
  const onScreen = [...needs, ...shown];
  const primary = (onScreen.find(canResume) ?? onScreen.find(lostThrice) ?? onScreen.find((job) => canSendAgain(job) && !resuming(job)))?.id
    ?? answered.find((id) => onScreen.some((job) => job.id === id)) ?? null;
  const head = <div className="runners-row runners-head"><span>Line</span><span>Repository</span><span>Sent by</span><span>Where</span><span>Status</span><span /></div>;
  // On All a Needs you job is listed twice, in the band and in the table: only its band row takes the primary action.
  const row = (job: Job, band: boolean) => <JobRow key={job.id} job={job} board={board} fleets={fleets} prds={prds} retros={retros} now={now} primary={job.id === primary && (band || !needs.includes(job))} answeredIds={answered} band={band} />;
  return (
    <>
      {needs.length > 0 && (
        <section className="runners-needs" aria-label="Needs you">
          <h3>Needs you <b>{needs.length}</b></h3>
          <div className="runners-table runners-jobs">{head}{needs.map((job) => row(job, true))}</div>
        </section>
      )}
      <Tabs tab={tab} counts={counts} />
      {shown.length === 0 ? <EmptyTab tab={tab} board={board} counts={counts} now={now} /> : <div className="runners-table runners-jobs">{head}{shown.map((job) => row(job, false))}</div>}
    </>
  );
}

function Start() {
  return (
    <section className="board-card runners-start">
      <h2>No runner yet</h2>
      <p className="runners-muted">Start one on a machine:</p>
      <CopyCommand command={START_COMMAND} id="runners-start-command" />
    </section>
  );
}

function Board({ board, fleets, prds, retros, now, answered, tab, supervisor }: { board: Board; fleets: readonly Fleet[]; prds: PrdTitles; retros: RetroPrds; now: Date; answered: readonly string[]; tab: JobTab; supervisor: SeatOnPage | null }) {
  const seat = supervisor?.seat;
  const kept = keptWords(board.runners, seat);
  return (
    <div className="dash runners" data-screen="runners">
      <header>
        <h1 className="dash-name">Runners</h1>
        {board.runners.length > 0 && <p className="runners-muted runners-summary" data-content>{summaryWords(board.runners.map((runner) => ({ ...runner, slots: runner.slots - keptSlots(runner, seat) })))}{kept !== null && ` · ${kept}`}</p>}
      </header>
      {board.runners.length === 0 ? <Start /> : (
        <>
          <section className="runners-section" aria-label="Runners">
            <div className="runners-cards">
              {board.runners.map((runner) => <RunnerRow key={runner.id} runner={runner} board={board} fleets={fleets} now={now} supervisor={supervisor} />)}
            </div>
          </section>
          <section className="runners-section">
            <h2>Jobs</h2>
            <Jobs board={board} fleets={fleets} prds={prds} retros={retros} now={now} answered={answered} tab={tab} />
          </section>
        </>
      )}
      <Refresh />
    </div>
  );
}

export function RunnersPage({ view, supabase, signinError, terminal = null, answer = null, jobs: jobsTab = null, repos = null }: RunnersPageProps) {
  if (view.kind === 'closed' || view.kind === 'sign-in' || view.kind === 'no-workspace') {
    return <MemberGate kind={view.kind} closed={<Closed />} board="The Runners page" supabase={supabase} signinError={signinError} />;
  }
  if (view.kind === 'unreadable') {
    return <Notice title="Runners"><p className="ask-muted">The runners could not be read. Try again in a moment.</p></Notice>;
  }
  const runnerName = (id: string | null) => view.board.runners.find((runner) => runner.id === id)?.name ?? null;
  const now = new Date(view.now);
  const jobs: TerminalJob[] = view.board.jobs.map((job) => ({
    id: job.id, repo: job.repo, runner: runnerName(job.runner), status: job.status, children: childrenOf(job, view.board.jobs, now), lead: leadOf(job, view.board.jobs),
  }));
  // The job `?answer=` opens, once the board lists it; with it, the Terminal panel stays shut, so two panels never stack.
  const asked = listedAnswer(answer, view.board.jobs);
  const needJobs: NeedJob[] = view.board.jobs.map((job) => ({ id: job.id, repo: job.repo }));
  const drawers: RunnerRepos[] = view.board.runners.map((runner) => ({ name: runner.name, rows: repositoryRows(runner, view.board, view.fleets, now) }));
  return (
    <TerminalProvider initial={terminalOf(asked === null ? terminal : null)} jobs={jobs}>
      <NeedHumanProvider initial={asked} jobs={needJobs} demo={view.demoQuestions ?? null}>
        <RepositoriesProvider initial={repos} runners={drawers}>
          <Board board={view.board} fleets={view.fleets} prds={view.prds} retros={view.retros ?? {}} now={now} answered={view.answered} tab={jobTabOf(jobsTab)} supervisor={view.supervisor ?? null} />
        </RepositoriesProvider>
      </NeedHumanProvider>
    </TerminalProvider>
  );
}
