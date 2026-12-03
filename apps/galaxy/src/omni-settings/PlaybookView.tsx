import { SettingsHeader, SettingsRow, SettingsSection } from '@omni/ui';
import type { PlaybookEditing } from './omni-settings.client';
import type { PlaybookPage, PlaybookPagesView } from './omni-settings.contract';
import { PlaybookEditor } from './PlaybookEditor';
import { SettingsRepositoryLine } from './SettingsRepositoryLine';

// Settings → Playbook drawn (PRD 2417, s6): the tech playbook of the workspace's settings repository,
// page by page. One card per page: its name, whose it is (the settings repository's own file, or the
// kit's first default) and its text. A workspace with no settings repository, or one the Omni app
// cannot read, says so with the one thing to do. Drawn on the server; only the edit needs the browser.
// A workspace owner gets each page's edit (s7, ./PlaybookEditor.tsx), which proposes a change as a pull
// request in the settings repository; every other member reads the pages only, with no edit control.

export const SOURCE_LABEL: Record<PlaybookPage['source'], string> = {
  settings: 'In your settings repository',
  kit: 'The kit’s first default',
};

/** What a workspace with no settings repository does about it: the owner chooses one, a member waits for them. */
export const NO_SETTINGS_REPOSITORY = 'Choose the repository that holds the playbook.';
export const NO_SETTINGS_REPOSITORY_MEMBER = 'The workspace’s owner chooses it.';

/** A form id as a page name: `definition-of-done` reads "Definition of done". */
export function pageTitle(form: string): string {
  const words = form.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/;

/** A page's text without its front matter, which is bookkeeping for the kit and not for the reader. */
export function pageBody(text: string): string {
  return text.replace(FRONT_MATTER, '').trim();
}

export function PlaybookView({ view, editing = null }: {
  view: Pick<PlaybookPagesView, 'repository' | 'commit' | 'reason' | 'pages' | 'choice'>;
  /** How an owner proposes a change; null for a member who is not an owner, who sees no edit control. */
  editing?: PlaybookEditing | null;
}) {
  const noRepository = view.repository === null;
  const owner = editing !== null;
  return (
    <div className="omni-settings">
      <SettingsHeader title="Playbook" description="The pages every repository’s agents read." />
      <SettingsSection title="Settings repository">
        {noRepository ? (
          <div className="omni-settings-empty" role="status">
            <SettingsRow label="No settings repository yet" readOnly={!owner}>
              {owner ? (
                <>
                  <p className="ask-muted">{NO_SETTINGS_REPOSITORY}</p>
                  <SettingsRepositoryLine choice={view.choice} editing={editing} />
                </>
              ) : <p className="ask-muted">{NO_SETTINGS_REPOSITORY_MEMBER}</p>}
            </SettingsRow>
          </div>
        ) : (
          <SettingsRow label="Read from" readOnly={!owner}>
            <SettingsRepositoryLine choice={view.choice} editing={editing} />
            {view.commit !== null && (
              <p className="ask-muted omni-settings-source">
                Read from <a href={`https://github.com/${view.repository}`}>{view.repository}</a> at <code>{view.commit.slice(0, 7)}</code>
              </p>
            )}
          </SettingsRow>
        )}
      </SettingsSection>
      {!noRepository && view.reason !== null && <p className="ask-muted omni-settings-empty" role="status">{view.reason}</p>}
      {view.pages.length > 0 && (
        <SettingsSection title="Pages">
          <ul className="omni-settings-pages" aria-label="Playbook pages">
            {view.pages.map((page) => (
              <li key={page.form} className="omni-settings-page" data-form={page.form} data-source={page.source}>
                <SettingsRow label={pageTitle(page.form)} readOnly={!owner}>
                  <span className={`omni-settings-source-tag omni-settings-source-${page.source}`}>{SOURCE_LABEL[page.source]}</span>
                  {editing !== null && view.repository !== null ? (
                    <PlaybookEditor form={page.form} title={pageTitle(page.form)} text={page.text} repository={view.repository} editing={editing}>
                      <pre className="omni-settings-text">{pageBody(page.text)}</pre>
                    </PlaybookEditor>
                  ) : (
                    <pre className="omni-settings-text">{pageBody(page.text)}</pre>
                  )}
                </SettingsRow>
              </li>
            ))}
          </ul>
        </SettingsSection>
      )}
    </div>
  );
}
