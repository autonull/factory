import { useEffect, useRef, useState } from 'react';
import { PROMPT_VARIABLES } from '@factory/shared';
import { call } from '../realtime';
import { useArmed } from '../hooks';
import { ArmedButton, errorMessage } from '../lib';

export type PromptFieldKey = 'continuationPrompt' | 'reviewPrompt' | 'maintenancePrompt';

const promptFields = [
  {
    key: 'continuationPrompt', template: 'continue',
    label: 'Work prompt — plan files',
    hint: 'Runs against the queued plan file. Empty = built-in.',
  },
  {
    key: 'reviewPrompt', template: 'review',
    label: 'Review prompt',
    hint: 'Runs only when Review is enabled below. Empty = built-in.',
  },
  {
    key: 'maintenancePrompt', template: 'maintenance',
    label: 'Prompt-job wrapper',
    hint: 'Wraps every Prompt job. Most people leave this built-in. Empty = built-in.',
  },
] as const;

/** Prompts section of lane Workflow settings (extracted from
 * `Settings.tsx`, `.7` P1-6): the three stage-prompt textareas with
 * Load-built-in/Clear/Preview, caret variable insertion, and the
 * server-rendered preview. Owns preview/active-field/ref state;
 * the parent bumps `adoptKey` exactly where its adopt-effect used
 * to clear preview state inline (clean forms only — a dirty form
 * never adopts), so an external save resets previews without
 * remounting or stealing focus. */
export function PromptFields({
  projectId, values, onChange, defaults, armed, busy, adoptKey,
}: {
  projectId: string;
  values: Record<PromptFieldKey, string | undefined>;
  onChange: (key: PromptFieldKey, value: string) => void;
  defaults: Record<string, string> | undefined;
  armed: ReturnType<typeof useArmed>;
  busy: boolean;
  adoptKey: number;
}) {
  const [preview, setPreview] = useState<string>();
  const [previewFor, setPreviewFor] = useState<string>();
  const [previewUnknown, setPreviewUnknown] = useState<string[]>([]);
  const [activeField, setActiveField] = useState<PromptFieldKey>('continuationPrompt');
  const promptRefs = useRef<Partial<Record<string, HTMLTextAreaElement | null>>>({});

  useEffect(() => {
    setPreview(undefined);
    setPreviewFor(undefined);
    setPreviewUnknown([]);
  }, [adoptKey]);

  // Insert at the caret (the old append-at-end buried variables after
  // long built-in prompts), spacing off word characters, then restore
  // focus + caret after the inserted token.
  const insertVariable = (variable: string) => {
    const field = promptRefs.current[activeField];
    const value = values[activeField] ?? '';
    const start = field?.selectionStart ?? value.length;
    const end = field?.selectionEnd ?? start;
    const pad = (ch: string | undefined) => (ch && /[\w}]/.test(ch) ? ' ' : '');
    const text = `${pad(value[start - 1])}{{${variable}}}${pad(value[end])}`;
    onChange(activeField, `${value.slice(0, start)}${text}${value.slice(end)}`);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(start + text.length, start + text.length);
    });
  };

  const showPreview = async (template: string, prompt: string, fieldKey: string) => {
    setPreviewFor(fieldKey);
    try {
      const result = await call<{ prompt: string; unknown: string[] }>('prompt.preview', {
        projectId,
        template,
        ...(prompt.trim() ? { prompt } : {}),
      });
      setPreview(result.prompt);
      setPreviewUnknown(result.unknown);
    } catch (failure) {
      setPreview(`Preview failed: ${errorMessage(failure)}`);
      setPreviewUnknown([]);
    }
  };

  return (
    <section className="panel form">
      <h2>Prompts</h2>
      <p className="muted small">
        Stage order: Work → Review → Verification → Commit check → Next in queue.
      </p>
      {promptFields.map((field) => (
        <div className="stack" key={field.key} style={{ gap: 6 }}>
          <label>
            {field.label}
            <textarea
              ref={(el) => { promptRefs.current[field.key] = el; }}
              rows={field.key === 'continuationPrompt' ? 8 : 5}
              value={values[field.key]}
              placeholder="Empty = built-in prompt."
              onFocus={() => setActiveField(field.key)}
              onChange={(event) => onChange(field.key, event.target.value)}
            />
          </label>
          <div className="row spread">
            <span className="muted small">{field.hint}</span>
            <span className="row">
              {defaults && (values[field.key] ?? '') === defaults[field.template] ? (
                <button type="button" disabled title="Already the built-in prompt">Load built-in</button>
              ) : (values[field.key] ?? '') ? (
                <ArmedButton
                  armed={armed}
                  armKey={`load-builtin:${field.key}`}
                  busy={busy}
                  label="Load built-in"
                  confirmLabel="Confirm replace"
                  title="Replace this prompt with the built-in (then Save to keep it)"
                  confirmTitle="Click again to replace this prompt with the built-in"
                  onConfirm={() => onChange(field.key, defaults?.[field.template] ?? '')}
                />
              ) : (
                <button
                  type="button"
                  disabled={!defaults}
                  onClick={() => onChange(field.key, defaults?.[field.template] ?? values[field.key] ?? '')}
                >
                  Load built-in
                </button>
              )}
              <button type="button" onClick={() => onChange(field.key, '')}>
                Clear
              </button>
              <button type="button" onClick={() => void showPreview(field.template, values[field.key] ?? '', field.key)}>
                Preview
              </button>
            </span>
          </div>
          {preview && previewFor === field.key ? (
            <div>
              <div className="muted small">
                Preview (example task){previewUnknown.length > 0
                  ? ` — unknown variables render blank: ${previewUnknown.map((name) => `{{${name}}}`).join(', ')}`
                  : ''}
              </div>
              <pre className="output">{preview}</pre>
            </div>
          ) : null}
        </div>
      ))}
      <details>
        <summary className="small muted">
          Insert a variable into the focused prompt (now:{' '}
          {promptFields.find((field) => field.key === activeField)?.label})
        </summary>
        <div className="row" style={{ marginTop: 8 }}>
          {PROMPT_VARIABLES.map((variable) => (
            <button
              key={variable}
              type="button"
              className="small"
              onClick={() => insertVariable(variable)}
            >
              {`{{${variable}}}`}
            </button>
          ))}
        </div>
      </details>
    </section>
  );
}
