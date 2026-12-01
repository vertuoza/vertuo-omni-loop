import { memo } from 'react';
import { SettingsHeader, SettingsRow as UiSettingsRow, SettingsSaveBar, SettingsSection as UiSettingsSection } from '@omni/ui';
import { boardPath } from '../ideas/model';
import { productHomeHref } from '../products/model';
import { addable, allowedLabel, collectionLabel, hasNoAccess, listedOf, fixWhenAnsweredOf, phase0Of, removedLabel, removedOf, removeConfirm, skillsTitle, type Phase0, type RepositoriesState, type RepositoryRow, type SkillsBlock, type SkillsRead } from './model';

// Settings → Repositories drawn from its state (PRD 612 s1). One row per repository of the
// workspace: `owner/name`, when it was last collected, and its Tracked switch. The owner reads Add
// repository, which opens the repositories the workspace's Omni App installation can see that are not
// listed yet, one click each; a member reads the same list, read only. A repository the App cannot
// read says so, with a link to the installation's settings on GitHub, and stays tracked. A workspace
// with no installation reads a link to installing the App instead. Drawn on the server first;
// RepositoriesPage.tsx wires the handlers. Each row shows the products that link it as chips, each
// linking to that product's home, where its links are changed (PRD 1364 s11); a repository in no product
// shows none, and nothing says "Product". PRD 1246 s4: each row also links to the repository's ideas board and has its Public ideas switch,
// any member's to change: off, only the workspace's members read the board. PRD 1299 s1: each row has
// its Phase 0 on the server switch, the owner's only: on, a PRD born in it is approved on its PRD page
// rather than by a phase-0 pull request. PRD 2188 s1: the owner reads a quiet Remove after each card's
// switches; pressed, the browser asks first, naming the products the repository leaves and those that
// lose their plan repository, and a removed repository is no longer drawn in the list. PRD 2188 s2: under
// the list a closed Removed (n) line, absent at 0, names each removed repository and when; the owner adds it back.
// PRD 2270 s3: each row has its Fix on a runner once answered switch, on by default, the owner's only.
// PRD 2313 s3: each row ends with a Runner skills block, closed by default: opened, it reads the skills of
// the repository's default branch live, one line each with its description as the name's tooltip, an
// Allow on runner switch (the owner's only), who allowed it and when, and Gone for an allowed skill that
// left the branch; a failed read says why and keeps the allowed skills listed.

// The render tests walk this view's element tree and call each function component bare, which a hook
// (SettingsRow's useId) refuses and which visits a wrapper's children twice. A memo element is an object, not
// a function, so the walk reads its children once and stops: both parts are memoised here.
const SettingsRow = memo(UiSettingsRow);
const SettingsSection = memo(UiSettingsSection);

/** What a member reads instead of the controls. */
export const ONLY_OWNER = 'Only @owner can change repositories.';
export const NO_ACCESS = 'Omni App has no access';
export const MISSING_ONE = 'Missing one? Give the Omni App access on GitHub →';

/** What the page knows of the workspace's Omni App installation. */
export type Access =
  | { kind: 'none'; installUrl: string | null }
  /** `reachable`: the repositories the installation can see, or null when they could not be read.
   * `settingsUrl`: where its access is changed on GitHub, or null when it is not known. */
  | { kind: 'installed'; settingsUrl: string | null; reachable: string[] | null };

export interface RepositoriesHandlers {
  pick(): void;
  close(): void;
  add(fullName: string): void;
  setTracked(fullName: string, tracked: boolean): void;
  /** A row's Public ideas switch (PRD 1246 s4). */
  setPublicIdeas(fullName: string, on: boolean): void;
  /** A row's Phase 0 on the server switch (PRD 1299 s1). */
  setPhase0(fullName: string, phase0: Phase0): void;
  /** A row's Fix on a runner once answered switch (PRD 2270 s3). */
  setFixWhenAnswered(fullName: string, on: boolean): void;
  /** A card's Remove, once the person confirmed it (PRD 2188 s1). */
  remove(fullName: string): void;
  /** A card's Runner skills block opened or closed (PRD 2313 s3). */
  toggleSkills(fullName: string, open: boolean): void;
  /** A skill's Allow on runner switch (PRD 2313 s3). */
  setSkill(fullName: string, skill: string, allowed: boolean): void;
  /** The save bar's Retry: the save that was refused, sent again. */
  retry?(): void;
}

const IDLE: RepositoriesHandlers = { pick() {}, close() {}, add() {}, setTracked() {}, setPublicIdeas() {}, setPhase0() {}, setFixWhenAnswered() {}, remove() {}, toggleSkills() {}, setSkill() {}, retry() {} };

export interface RepositoriesViewProps {
  state: RepositoriesState;
  owner: boolean;
  access: Access;
  /** The time the collection lines are read at (the server's, so both renders agree). */
  now: number;
  /** The last save went through: the save bar says Saved. A save in flight says Saving, a refused one Not saved. */
  saved?: boolean;
  on?: RepositoriesHandlers;
}

/** The products that link the repository, each a chip to its home; nothing for a repository in none. */
function ProductChips({ row }: { row: RepositoryRow }) {
  if (row.products.length === 0) return null;
  return (
    <span className="repositories-products" aria-label={`Products of ${row.fullName}`}>
      <span className="ask-muted">Products that link it</span>
      {row.products.map((p) => <a key={p.id} className="repositories-product-chip" href={productHomeHref(p.id)}>{p.name}</a>)}
    </span>
  );
}

function Picker({ state, access, on }: { state: RepositoriesState; access: Extract<Access, { kind: 'installed' }>; on: RepositoriesHandlers }) {
  const offer = access.reachable ? addable(state.repositories, access.reachable) : null;
  return (
    <div className="repositories-picker">
      {offer === null && <p className="ask-muted">Couldn’t read the repositories the Omni App can see. Try again in a moment.</p>}
      {offer?.length === 0 && <p className="ask-muted">Every repository the Omni App can see is already listed.</p>}
      {offer && offer.length > 0 && (
        <ul className="repositories-offer">
          {offer.map((name) => (
            <li key={name}>
              <button type="button" className="ask-button quiet" onClick={() => { on.add(name); }} disabled={state.busy}>{name}</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="ask-button quiet" onClick={() => { on.close(); }} disabled={state.busy}>Close</button>
    </div>
  );
}

/** A switch of a row: its name beside it, and who may press it. */
function Switch({ name, label, on, disabled, press }: { name: string; label: string; on: boolean; disabled: boolean; press: () => void }) {
  return (
    <div className="repositories-switch">
      <span>{name}</span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className="repositories-toggle" onClick={press} disabled={disabled} />
    </div>
  );
}

/** A card's Remove, the owner's only: the browser asks first, as Delete draft does; cancelled, nothing changes. */
function RemoveButton({ row, busy, on }: { row: RepositoryRow; busy: boolean; on: RepositoriesHandlers }) {
  const press = () => { if (window.confirm(removeConfirm(row))) on.remove(row.fullName); };
  return <button type="button" className="ask-button quiet repositories-remove" aria-label={`Remove ${row.fullName}`} onClick={press} disabled={busy}>Remove</button>;
}

/** What a read of the skills says: why it failed, what is empty, or one line per skill with its switch. */
function SkillList({ row, read, disabled, on }: { row: RepositoryRow; read: SkillsRead; disabled: boolean; on: RepositoriesHandlers }) {
  return (
    <>
      {read.error && <p className="repositories-skills-error" role="status">Skills could not be read: {read.error}</p>}
      {!read.error && read.skills.length === 0 && <p className="ask-muted">No skills on the default branch.</p>}
      <ul className="repositories-skill-list">
        {read.skills.map((skill) => (
          <li key={skill.name} className="repositories-skill" data-skill={skill.name}>
            <span className="repositories-skill-what">
              <code title={skill.description ?? undefined}>/{skill.name}</code>
              {skill.gone && <span className="repositories-gone">Gone: no longer on {read.branch ?? 'the default branch'}</span>}
              {skill.allowed && <span className="ask-muted">{allowedLabel(skill.allowed)}</span>}
            </span>
            <Switch name="Allow on runner" label={`Allow /${skill.name} on a runner for ${row.fullName}`} on={skill.allowed !== null} disabled={disabled} press={() => { on.setSkill(row.fullName, skill.name, skill.allowed === null); }} />
          </li>
        ))}
      </ul>
    </>
  );
}

/** A card's Runner skills block (PRD 2313 s3): closed until its title is pressed; a member reads the switches disabled. */
function Skills({ row, block, owner, busy, on }: { row: RepositoryRow; block: SkillsBlock | undefined; owner: boolean; busy: boolean; on: RepositoriesHandlers }) {
  const read = block?.status === 'read' ? block.read : null;
  return (
    <section className="repositories-skills" data-skills={row.fullName} aria-label={`Runner skills of ${row.fullName}`}>
      <button type="button" className="repositories-skills-title" aria-expanded={block !== undefined} onClick={() => { on.toggleSkills(row.fullName, block === undefined); }}>
        {skillsTitle(block)}
      </button>
      {block?.status === 'loading' && <p className="ask-muted">Reading the skills…</p>}
      {read && <SkillList row={row} read={read} disabled={!owner || busy} on={on} />}
    </section>
  );
}

function Row({ row, owner, access, now, busy, skills, on }: { row: RepositoryRow; owner: boolean; access: Access; now: number; busy: boolean; skills: SkillsBlock | undefined; on: RepositoriesHandlers }) {
  const noAccess = access.kind === 'installed' && hasNoAccess(row, access.reachable);
  return (
    <SettingsRow label={row.fullName}>
      <ul className="repositories-row">
        <li className="repositories-controls" data-repository={row.fullName}>
          <div className="repositories-name">
            <span className="ask-muted repositories-collection">{collectionLabel(row, now)}</span>
            {noAccess && (
              <span className="repositories-no-access">
                {NO_ACCESS}
                {access.settingsUrl && <> · <a href={access.settingsUrl}>Give access on GitHub →</a></>}
              </span>
            )}
            <a className="repositories-ideas" href={boardPath(row.fullName)}>Ideas board →</a>
          </div>
          <ProductChips row={row} />
          <Switch name="Public ideas" label={`Public ideas board of ${row.fullName}`} on={row.publicIdeas} disabled={busy} press={() => { on.setPublicIdeas(row.fullName, !row.publicIdeas); }} />
          <Switch name="Phase 0 on the server" label={`Phase 0 on the server for ${row.fullName}`} on={phase0Of(row) === 'server'} disabled={!owner || busy} press={() => { on.setPhase0(row.fullName, phase0Of(row) === 'server' ? 'pr' : 'server'); }} />
          <Switch name="Fix on a runner once answered" label={`Fix on a runner once answered for ${row.fullName}`} on={fixWhenAnsweredOf(row)} disabled={!owner || busy} press={() => { on.setFixWhenAnswered(row.fullName, !fixWhenAnsweredOf(row)); }} />
          <Switch name="Tracked" label={`Track ${row.fullName}`} on={row.tracked} disabled={!owner || busy} press={() => { on.setTracked(row.fullName, !row.tracked); }} />
          {owner && <RemoveButton row={row} busy={busy} on={on} />}
          <Skills row={row} block={skills} owner={owner} busy={busy} on={on} />
        </li>
      </ul>
    </SettingsRow>
  );
}

/** Under the list: the removed repositories, closed by default and absent when there are none. Add back is the owner's. */
function Removed({ rows, owner, now, busy, on }: { rows: RepositoryRow[]; owner: boolean; now: number; busy: boolean; on: RepositoriesHandlers }) {
  if (rows.length === 0) return null;
  return (
    <details className="repositories-removed">
      <summary>Removed ({rows.length})</summary>
      <ul>
        {rows.map((r) => (
          <li key={r.fullName} className="repositories-removed-row" data-removed={r.fullName}>
            <strong>{r.fullName}</strong>
            <span className="ask-muted">{removedLabel(r, now)}</span>
            {owner && <button type="button" className="ask-button quiet" aria-label={`Add back ${r.fullName}`} onClick={() => { on.add(r.fullName); }} disabled={busy}>Add back</button>}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The page's save bar: a save running, a refused one with its retry, one just through; none otherwise. */
function SaveBar({ state, saved, on }: { state: RepositoriesState; saved: boolean; on: RepositoriesHandlers }) {
  const bar = state.busy ? 'saving' : state.refusal !== null ? 'failed' : saved ? 'saved' : null;
  return bar === null ? null : <SettingsSaveBar state={bar} onRetry={() => { on.retry?.(); }} />;
}

export function RepositoriesView({ state, owner, access, now, saved = false, on = IDLE }: RepositoriesViewProps) {
  const rows = listedOf(state.repositories);
  const removed = removedOf(state.repositories);
  const canAdd = owner && access.kind === 'installed';
  return (
    <div className="ask-col repositories">
      <SettingsHeader title="Repositories" description={owner ? 'Removing one keeps its history.' : ONLY_OWNER} />
      {state.refusal && <p className="repositories-refusal" role="alert">{state.refusal}</p>}
      <SaveBar state={state} saved={saved} on={on} />

      <SettingsSection title="Tracked" description="The repositories of the workspace, and what each one does.">
        {rows.length === 0
          ? <p className="repositories-empty">No repositories yet. {owner ? 'Add one from the repositories the Omni App can see.' : 'The workspace’s owner adds them.'}</p>
          : rows.map((r) => <Row key={r.fullName} row={r} owner={owner} access={access} now={now} busy={state.busy} skills={state.skills[r.fullName.toLowerCase()]} on={on} />)}
        <Removed rows={removed} owner={owner} now={now} busy={state.busy} on={on} />
      </SettingsSection>

      <SettingsSection title="Add a repository" description="Repositories are read through the workspace’s Omni App installation on GitHub.">
        {access.kind === 'none' && (
          <SettingsRow label="The Omni App is not installed">
            {access.installUrl && <a className="ask-button" href={access.installUrl}>Install the Omni App on GitHub →</a>}
          </SettingsRow>
        )}
        {access.kind === 'installed' && (
          <SettingsRow label="From the Omni App" readOnly={!owner} reason={ONLY_OWNER}>
            {canAdd && state.picking
              ? <Picker state={state} access={access} on={on} />
              : canAdd && <button type="button" className="ask-button" onClick={() => { on.pick(); }} disabled={state.busy}>Add repository</button>}
            {access.settingsUrl && <p className="repositories-missing"><a href={access.settingsUrl}>{MISSING_ONE}</a></p>}
          </SettingsRow>
        )}
      </SettingsSection>
    </div>
  );
}
