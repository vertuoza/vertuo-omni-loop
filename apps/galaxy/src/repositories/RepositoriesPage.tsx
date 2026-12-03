'use client';
import { useReducer, useRef, useState } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '../../../../supabase/database.types.ts';
import { initialState, repositoriesReducer, type RepositoryRow } from './model';
import { RepositoriesView, type Access, type RepositoriesHandlers } from './RepositoriesView';
import { databaseRepositories, demoRepositoriesPort, type RepositoriesPort, type Saved } from './store';

// Settings → Repositories in the browser (PRD 612 s1): keeps the page's state (model.ts) and calls the
// repository functions as the signed-in person (store.ts), one call at a time; the view draws each
// step. PRD 1246 s4 adds the ideas board's switch, PRD 1299 s1 the phase 0 switch, PRD 2188 s1 Remove,
// whose answer takes the card off the list, PRD 2313 s3 the Runner skills block (its live read and its switches). In the demo, the same rules run in memory.

export type RepositoriesSource =
  | { kind: 'demo' }
  | { kind: 'database'; url: string; key: string; workspace: string };

export interface RepositoriesPageProps {
  source: RepositoriesSource;
  owner: boolean;
  repositories: RepositoryRow[];
  access: Access;
  now: number;
}

export function RepositoriesPage({ source, owner, repositories, access, now }: RepositoriesPageProps) {
  const [state, dispatch] = useReducer(repositoriesReducer, repositories, initialState);
  const port = useRef<RepositoriesPort | null>(null);
  const getPort = () => (port.current ??= source.kind === 'demo'
    ? demoRepositoriesPort(repositories)
    : databaseRepositories(createBrowserClient<Database>(source.url, source.key), source.workspace));

  const [saved, setSaved] = useState(false);
  const last = useRef<(() => Promise<void>) | null>(null);

  const run = async (call: (p: RepositoriesPort) => Promise<Saved>, done: 'saved' | 'removed' = 'saved') => {
    if (state.busy) return;
    const again = () => run(call, done);
    last.current = again;
    setSaved(false);
    dispatch({ type: 'busy' });
    const result = await call(getPort());
    dispatch(result.ok ? { type: done, repository: result.repository } : { type: 'refused', message: result.message });
    setSaved(result.ok);
  };

  const on: RepositoriesHandlers = {
    retry: () => { void last.current?.(); },
    pick: () => { setSaved(false); dispatch({ type: 'pick' }); },
    close: () => { dispatch({ type: 'close' }); },
    add: (fullName) => void run((p) => p.add(fullName)),
    setTracked: (fullName, tracked) => void run((p) => p.setTracked(fullName, tracked)),
    setPublicIdeas: (fullName, on) => void run((p) => p.setPublicIdeas(fullName, on)),
    setPhase0: (fullName, phase0) => void run((p) => p.setPhase0(fullName, phase0)),
    setFixWhenAnswered: (fullName, on) => void run((p) => p.setFixWhenAnswered(fullName, on)),
    remove: (fullName) => void run((p) => p.remove(fullName), 'removed'),
    toggleSkills: (fullName, open) => {
      if (!open) { dispatch({ type: 'skills-close', repository: fullName }); return; }
      dispatch({ type: 'skills-open', repository: fullName });
      void getPort().skills(fullName).then((read) => { dispatch({ type: 'skills-read', repository: fullName, read }); });
    },
    setSkill: (fullName, skill, allowed) => {
      if (state.busy) return;
      dispatch({ type: 'busy' });
      void getPort().setSkill(fullName, skill, allowed).then((saved) => {
        dispatch(saved.ok ? { type: 'skills-read', repository: fullName, read: saved.read } : { type: 'refused', message: saved.message });
      });
    },
  };

  return <RepositoriesView state={state} owner={owner} access={access} now={now} saved={saved} on={on} />;
}
