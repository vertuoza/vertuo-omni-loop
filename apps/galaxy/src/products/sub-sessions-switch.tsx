'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { SegmentedControl } from '@omni/ui';
import {
  followLine, OWNER_ONLY, PRODUCT_OPTIONS, PRODUCT_TITLE, REFUSED, stateLabel, SWITCH_LEDE, WORKSPACE_OPTIONS, WORKSPACE_TITLE,
  type ProductSubSessions, type SwitchOption, type WorkspaceSubSessions,
} from './sub-sessions-switch.model';
import { switchSubSessions, type SwitchSource, type SwitchTarget } from './sub-sessions-switch.port';

// The two sub-sessions switches (PRD omni-loop-36 s9; the screens products and product-knowledge-settings):
// `Sub-sessions for every product` (Off, On) above the list on /app/products, and `Sub-sessions` (Follow the
// workspace, On, Off) in a product's Settings. Every member sees both; only the workspace's owner switches
// them, through the database's owner-only setters called as the signed-in person. Any other member reads
// the value and who may change it. A refused write puts the switch back and says why.

/** The workspace's default, as the Products page draws it. */
export interface WorkspaceSwitchView {
  workspace: string;
  value: WorkspaceSubSessions;
  owner: boolean;
  source: SwitchSource;
}

/** A product's own value and its workspace's, as the product's Settings draws them. */
export interface ProductSwitchView {
  product: string;
  value: ProductSubSessions;
  workspaceValue: WorkspaceSubSessions;
  owner: boolean;
  source: SwitchSource;
}

interface CardProps<V extends string> {
  id: string;
  title: string;
  /** The state beside the title, when the card shows one. */
  state?: string;
  line: string;
  options: readonly SwitchOption<V>[];
  value: V;
  owner: boolean;
  onPick: (value: V) => Promise<boolean>;
}

function SwitchCard<V extends string>({ id, title, state, line, options, value, owner, onPick }: CardProps<V>) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);
  const pick = async (next: V) => {
    if (busy || next === value) return;
    setBusy(true);
    setRefused(false);
    const done = await onPick(next);
    setBusy(false);
    if (!done) { setRefused(true); return; }
    router.refresh();
  };
  const chosen = options.find((option) => option.id === value)?.label ?? '';
  return (
    <section className="ask-card products-section" aria-labelledby={id} data-sub-sessions={value}>
      <h2 id={id}>{title}{state === undefined ? null : <> <span className="ask-muted" data-sub-sessions-state>{state}</span></>}</h2>
      <p className="ask-muted">{line}</p>
      {owner ? (
        <SegmentedControl
          label={title}
          size="sm"
          value={value}
          options={options}
          onChange={(next) => { const option = options.find((o) => o.id === next); if (option) void pick(option.id); }}
        />
      ) : (
        <p className="ask-muted" data-sub-sessions-read-only>{chosen}. {OWNER_ONLY}</p>
      )}
      {refused ? <p role="alert" className="ask-muted">{REFUSED}</p> : null}
    </section>
  );
}

/** Writes `target`; on success the switch shows its value, else it stays as it was. */
function useSwitch<V extends string>(source: SwitchSource, initial: V, targetOf: (value: V) => SwitchTarget) {
  const [value, setValue] = useState(initial);
  const onPick = async (next: V) => {
    const done = await switchSubSessions(source, targetOf(next));
    if (done) setValue(next);
    return done;
  };
  return { value, onPick };
}

export function WorkspaceSubSessionsSwitch({ view }: { view: WorkspaceSwitchView }) {
  const { value, onPick } = useSwitch<WorkspaceSubSessions>(view.source, view.value, (v) => ({ scope: 'workspace', workspace: view.workspace, value: v }));
  return (
    <SwitchCard
      id="sub-sessions-workspace-title" title={WORKSPACE_TITLE} state={stateLabel(value)} line={SWITCH_LEDE}
      options={WORKSPACE_OPTIONS} value={value} owner={view.owner} onPick={onPick}
    />
  );
}

export function ProductSubSessionsSwitch({ view }: { view: ProductSwitchView }) {
  const { value, onPick } = useSwitch<ProductSubSessions>(view.source, view.value, (v) => ({ scope: 'product', product: view.product, value: v }));
  return (
    <SwitchCard
      id="sub-sessions-product-title" title={PRODUCT_TITLE}
      line={followLine(view.workspaceValue)} options={PRODUCT_OPTIONS} value={value} owner={view.owner} onPick={onPick}
    />
  );
}
