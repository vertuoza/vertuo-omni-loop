'use client';
import type { SubmitEvent } from 'react';
import { Button, Input, SettingsField, SettingsHeader, SettingsRow, SettingsSaveBar, SettingsSection } from '@omni/ui';
import { FleetCard, mascotSvg } from './FleetCard';
import { activeFleets, previewOf, retiredFleets, SWATCHES, type Draft, type DraftField, type Fleet, type FleetsState } from './model';
import type { Refusal } from './refusal';

// /app/settings/fleets drawn from its state (PRD 400 s3). The owner reads New fleet, the form (label, colour
// swatches or a hex, motto, a mascot or none, and the GitHub project board, PRD 2530) with a live card preview, Edit and Retire on each active
// fleet (Retire confirmed on the page), and the retired fleets under a fold with Restore. A member
// reads the same cards, read-only, and who may change them. A refusal from the fleet functions is
// shown next to its field; the fleet cap by the list; anything else on the form, or above the list
// when no form is open. Drawn on the server first; FleetsPage.tsx wires the handlers.

/** What a member reads instead of the controls. */
export const ONLY_OWNER = 'Only @owner can change fleets.';

const LIMITS = { label: 12, motto: 60 } as const;
const MAX_ACTIVE = 12;

export interface FleetsHandlers {
  create: () => void;
  edit: (name: string) => void;
  change: (field: DraftField, value: string) => void;
  cancel: () => void;
  save: () => void;
  askRetire: (name: string) => void;
  keep: () => void;
  retire: (name: string) => void;
  restore: (name: string) => void;
}

const IDLE: FleetsHandlers = { create() {}, edit() {}, change() {}, cancel() {}, save() {}, askRetire() {}, keep() {}, retire() {}, restore() {} };

export interface FleetsViewProps {
  state: FleetsState;
  owner: boolean;
  /** The mascot keys the owner may pick (fleet_mascots()). */
  mascots: readonly string[];
  on?: FleetsHandlers;
}

function Refused({ refusal, at }: { refusal: Refusal | null; at: Refusal['field'] }) {
  if (!refusal || refusal.field !== at) return null;
  return <p className="fleets-refusal" role="alert" id={`fleets-refusal-${at}`}>{refusal.message}</p>;
}

/** The words of a refusal of one field, for the settings field that says them, or none. */
const refused = (refusal: Refusal | null, at: DraftField) => (refusal?.field === at ? { error: refusal.message } : {});

function FleetForm({ draft, refusal, busy, mascots, on }: { draft: Draft; refusal: Refusal | null; busy: boolean; mascots: readonly string[]; on: FleetsHandlers }) {
  const submit = (e: SubmitEvent<HTMLFormElement>) => { e.preventDefault(); on.save(); };
  const color = draft.color.trim().toLowerCase();
  const preview = previewOf(draft);
  const mascotRefused = refusal?.field === 'mascot';
  return (
    <form className="fleets-form" onSubmit={submit}>
      <SettingsSection title={draft.name ? `Edit ${draft.label || draft.name}` : 'New fleet'}>
        <Refused refusal={refusal} at="form" />

        <div data-field="label">
          <SettingsField label="Label" help={`${draft.label.trim().length}/${LIMITS.label}`} {...refused(refusal, 'label')}>
            <Input name="label" value={draft.label} onChange={(e) => { on.change('label', e.target.value); }} />
          </SettingsField>
        </div>

        <div data-field="color">
          <SettingsRow label="Colour">
            <div className="fleets-swatches">
              {SWATCHES.map((s) => (
                <button key={s} type="button" className="fleets-swatch" data-swatch={s} style={{ background: s }}
                  aria-label={s} aria-pressed={color === s} onClick={() => { on.change('color', s); }} />
              ))}
            </div>
          </SettingsRow>
          <SettingsField label="Hex" {...refused(refusal, 'color')}>
            <Input name="color" value={draft.color} onChange={(e) => { on.change('color', e.target.value); }} />
          </SettingsField>
        </div>

        <div data-field="motto">
          <SettingsField label="Motto" help={`${draft.motto.trim().length}/${LIMITS.motto}`} {...refused(refusal, 'motto')}>
            <Input name="motto" value={draft.motto} onChange={(e) => { on.change('motto', e.target.value); }} />
          </SettingsField>
        </div>

        <div data-field="mascot">
          <SettingsRow label="Mascot">
            <div className="fleets-mascots" role="radiogroup" aria-label="Mascot" {...(mascotRefused ? { 'aria-invalid': true as const } : {})}>
              <label className="fleets-mascot">
                <input type="radio" name="mascot" value="" checked={draft.mascot === null} onChange={() => { on.change('mascot', ''); }} />
                <span dangerouslySetInnerHTML={{ __html: mascotSvg(null, preview.color, 'A hero in the fleet’s colour') }} />
                <span>None</span>
              </label>
              {mascots.map((m) => (
                <label key={m} className="fleets-mascot">
                  <input type="radio" name="mascot" value={m} checked={draft.mascot === m} onChange={() => { on.change('mascot', m); }} />
                  <span dangerouslySetInnerHTML={{ __html: mascotSvg(m, preview.color, m) }} />
                  <span>{m}</span>
                </label>
              ))}
            </div>
          </SettingsRow>
          <Refused refusal={refusal} at="mascot" />
        </div>

        <div data-field="project">
          <SettingsField label="GitHub project" help="The loop’s PRs land here." {...refused(refusal, 'project')}>
            <Input name="project" placeholder="https://github.com/orgs/…/projects/…" value={draft.project} onChange={(e) => { on.change('project', e.target.value); }} />
          </SettingsField>
        </div>

        <div className="fleets-preview" aria-label="Preview">
          <p>Preview</p>
          <FleetCard fleet={preview} />
        </div>

        <SettingsSaveBar state={busy ? 'saving' : refusal ? 'failed' : 'idle'} onSave={on.save} onRetry={on.save} />
        <Button onClick={on.cancel} disabled={busy}>Cancel</Button>
      </SettingsSection>
    </form>
  );
}

function ActiveFleet({ fleet, state, owner, on }: { fleet: Fleet; state: FleetsState; owner: boolean; on: FleetsHandlers }) {
  const asking = owner && state.confirming === fleet.name;
  return (
    <li>
      <FleetCard fleet={fleet}>
        {owner && !asking && (
          <div className="fleets-card-actions">
            <Button variant="quiet" size="sm" onClick={() => { on.edit(fleet.name); }} disabled={state.busy}>Edit</Button>
            <Button variant="quiet" size="sm" onClick={() => { on.askRetire(fleet.name); }} disabled={state.busy}>Retire</Button>
          </div>
        )}
      </FleetCard>
      {asking && (
        <div className="fleets-confirm" role="group" aria-label={`Retire ${fleet.label}?`}>
          <p><b>Retire {fleet.label}?</b> It leaves the arcade’s fleet step. Its players and its history keep its look, and you can restore it.</p>
          <Button variant="danger" onClick={() => { on.retire(fleet.name); }} disabled={state.busy}>Retire {fleet.label}</Button>
          <Button variant="quiet" onClick={on.keep} disabled={state.busy}>Keep it</Button>
        </div>
      )}
    </li>
  );
}

export function FleetsView({ state, owner, mascots, on = IDLE }: FleetsViewProps) {
  const active = activeFleets(state);
  const retired = retiredFleets(state);
  const draft = owner ? state.draft : null;
  return (
    <div className="fleets">
      <SettingsHeader title="Fleets"
        description={owner ? 'Your workspace’s fleets. Players pick one on the arcade’s fleet step, or play solo.' : ONLY_OWNER} />
      {owner && !draft && <Refused refusal={state.refusal} at="form" />}

      {draft && <FleetForm draft={draft} refusal={state.refusal} busy={state.busy} mascots={mascots} on={on} />}

      <SettingsSection title="Active fleets" description={`${active.length} of ${MAX_ACTIVE} active`}>
        <div className="fleets-active">
          {owner && !draft && <Button variant="primary" onClick={on.create} disabled={state.busy}>New fleet</Button>}
          {owner && <Refused refusal={state.refusal} at="fleets" />}
          {active.length === 0
            ? <p className="fleets-empty">No fleets yet. {owner ? 'Raise the first one: players pick it on the arcade’s fleet step.' : 'Until one is raised, everyone plays solo.'}</p>
            : <ul className="fleets-list">{active.map((f) => <ActiveFleet key={f.name} fleet={f} state={state} owner={owner} on={on} />)}</ul>}
        </div>
      </SettingsSection>

      {retired.length > 0 && (
        <SettingsSection title="Retired">
          <details className="fleets-retired">
            <summary>Retired fleets · {retired.length}</summary>
            <ul className="fleets-list">
              {retired.map((f) => (
                <li key={f.name}>
                  <FleetCard fleet={f}>
                    {owner && (
                      <div className="fleets-card-actions">
                        <Button variant="quiet" size="sm" onClick={() => { on.restore(f.name); }} disabled={state.busy}>Restore</Button>
                      </div>
                    )}
                  </FleetCard>
                </li>
              ))}
            </ul>
          </details>
        </SettingsSection>
      )}
    </div>
  );
}
