'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Card, CardHeader, Button, Badge, Alert } from '@arvo/ui';
import { saveScriptDraft, publishPromptVersion, rollbackToVersion } from '../actions';

interface PromptVersion {
  id: string;
  version: number;
  system_prompt: string;
  greeting: string | null;
  change_note: string | null;
  authored_by: string;
  approved_at: string | null;
  created_at: string;
}

/**
 * Script editor with version history (screen 22).
 *
 * Every save creates a new version rather than mutating the live one — the
 * brief requires versioning with rollback, and a conversation logged against
 * version 7 must stay traceable to the exact text that produced it.
 * Publishing (making a version live) is a distinct, explicit action from
 * saving, so a draft in progress can never accidentally go live.
 */
export function ScriptEditor({
  employeeId,
  activeVersionId,
  versions,
  canEdit,
}: {
  employeeId: string;
  activeVersionId: string | null;
  versions: PromptVersion[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeVersion = versions.find((v) => v.id === activeVersionId);
  const [selectedId, setSelectedId] = useState(activeVersionId ?? versions[0]?.id ?? '');
  const selected = versions.find((v) => v.id === selectedId) ?? activeVersion ?? versions[0];

  const [systemPrompt, setSystemPrompt] = useState(selected?.system_prompt ?? '');
  const [greeting, setGreeting] = useState(selected?.greeting ?? '');
  const [changeNote, setChangeNote] = useState('');

  const isEditingActive = selected?.id === activeVersionId;
  const dirty =
    systemPrompt !== (selected?.system_prompt ?? '') || greeting !== (selected?.greeting ?? '');

  function selectVersion(version: PromptVersion) {
    setSelectedId(version.id);
    setSystemPrompt(version.system_prompt);
    setGreeting(version.greeting ?? '');
    setChangeNote('');
    setError(null);
    setNotice(null);
  }

  function onSaveDraft() {
    setError(null);
    setNotice(null);

    const formData = new FormData();
    formData.set('employeeId', employeeId);
    formData.set('systemPrompt', systemPrompt);
    formData.set('greeting', greeting);
    formData.set('changeNote', changeNote);

    startTransition(async () => {
      const result = await saveScriptDraft(formData);
      if (result.ok) {
        setNotice('Draft saved. Publish it when you are ready to go live.');
        router.refresh();
      } else {
        setError(result.error.message);
      }
    });
  }

  function onPublish(versionId: string) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await publishPromptVersion(versionId, changeNote);
      if (result.ok) {
        setNotice('This version is now live.');
        router.refresh();
      } else {
        setError(result.error.message);
      }
    });
  }

  function onRollback(versionId: string) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const result = await rollbackToVersion(versionId);
      if (result.ok) {
        setNotice('Rolled back. This version is now live.');
        router.refresh();
      } else {
        setError(result.error.message);
      }
    });
  }

  if (versions.length === 0) {
    return (
      <Card>
        <CardHeader title="Script" />
        <p className="m-0 text-[14px] text-[var(--text-secondary)]">
          No script yet. Add products and knowledge, then generate one — or write
          your own below.
        </p>
      </Card>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[2fr_1fr]">
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="m-0 font-[family-name:var(--font-space-grotesk)] text-[19px] font-semibold text-[var(--text-primary)]">
              v{selected?.version}
            </h2>
            {isEditingActive ? (
              <Badge tone="teal">Live</Badge>
            ) : (
              <Badge tone="amber">Not live</Badge>
            )}
            {selected?.authored_by === 'ai_generated' && !selected.approved_at && (
              <Badge tone="steel">Needs your review</Badge>
            )}
          </div>
          {canEdit && (
            <Button variant="primary" size="sm" onClick={onSaveDraft} loading={pending}>
              Save as new version
            </Button>
          )}
        </div>

        {error && (
          <div className="mb-4">
            <Alert tone="coral" title="Could not save">
              {error}
            </Alert>
          </div>
        )}
        {notice && (
          <div className="mb-4">
            <Alert tone="teal" title="Done">
              {notice}
            </Alert>
          </div>
        )}

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="greeting"
              className="text-[13px] font-medium text-[var(--text-secondary)]"
            >
              Opening line
            </label>
            <input
              id="greeting"
              value={greeting}
              onChange={(e) => setGreeting(e.target.value)}
              disabled={!canEdit}
              className="h-10 rounded-md border px-3 text-[14px] text-[var(--text-primary)] outline-none disabled:opacity-60"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="systemPrompt"
              className="text-[13px] font-medium text-[var(--text-secondary)]"
            >
              Instructions
            </label>
            <textarea
              id="systemPrompt"
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              disabled={!canEdit}
              rows={16}
              className="resize-y rounded-md border p-3 font-[family-name:var(--font-plex-mono)] text-[13px] leading-[20px] text-[var(--text-primary)] outline-none disabled:opacity-60"
              style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
            />
          </div>

          {canEdit && (
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="changeNote"
                className="text-[13px] font-medium text-[var(--text-secondary)]"
              >
                What changed and why (optional)
              </label>
              <input
                id="changeNote"
                value={changeNote}
                onChange={(e) => setChangeNote(e.target.value)}
                placeholder="Softened the pricing objection response"
                className="h-9 rounded-md border px-3 text-[13px] text-[var(--text-primary)] outline-none"
                style={{ background: 'var(--surface-2)', borderColor: 'var(--border-hairline)' }}
              />
            </div>
          )}

          {dirty && (
            <p className="m-0 text-[12px] text-[var(--signal-amber)]">
              Unsaved changes — save as a new version to keep them.
            </p>
          )}

          {canEdit && !isEditingActive && !dirty && (
            <Button variant="primary" size="sm" onClick={() => onPublish(selected!.id)} loading={pending}>
              Publish this version
            </Button>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="Version history" />
        <ul className="m-0 list-none p-0">
          {versions.map((version) => {
            const isActive = version.id === activeVersionId;
            const isSelected = version.id === selected?.id;

            return (
              <li
                key={version.id}
                className="border-b py-3 last:border-0"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <button
                  type="button"
                  onClick={() => selectVersion(version)}
                  className="w-full cursor-pointer border-0 bg-transparent p-0 text-left"
                  style={{ opacity: isSelected ? 1 : 0.7 }}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="font-[family-name:var(--font-plex-mono)] text-[13px]"
                      style={{ color: isActive ? 'var(--circuit-teal)' : 'var(--text-primary)' }}
                    >
                      v{version.version}
                    </span>
                    {isActive && <Badge tone="teal">Live</Badge>}
                  </div>
                  <p className="m-0 mt-1 text-[12px] text-[var(--text-tertiary)]">
                    {version.authored_by === 'ai_generated' ? 'AI generated' : 'Edited'}
                    {' · '}
                    {new Date(version.created_at).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                    })}
                  </p>
                  {version.change_note && (
                    <p className="m-0 mt-1 text-[12px] text-[var(--text-secondary)]">
                      {version.change_note}
                    </p>
                  )}
                </button>

                {canEdit && !isActive && (
                  <div className="mt-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={pending}
                      onClick={() => onRollback(version.id)}
                    >
                      Restore this version
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
