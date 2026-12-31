import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { MAX_PROJECT_LENGTH, MAX_TITLE_LENGTH } from '../shared/types';
import type { Project, Task, TaskFields } from '../shared/types';
import { formatDay, isCalendarDate } from '../shared/dates';
import { boardApi, errorMessage } from './api';

const RichTextEditor = lazy(() => import('./RichTextEditor'));

function Modal({ title, detail, onClose, children }: {
  title: string;
  detail?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="modal-heading"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="modal-header">
        <div>
          <h2 id="modal-heading">{title}</h2>
          {detail && <p>{detail}</p>}
        </div>
        <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function ProjectEditor({ project, onClose, onSave }: {
  project?: Project;
  onClose: () => void;
  onSave: (project: Project) => void;
}) {
  const [id] = useState(() => project?.id ?? crypto.randomUUID());
  const [name, setName] = useState(project?.name ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const close = () => { if (!busy) onClose(); };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      onSave(await boardApi.saveProject(id, name));
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(false);
    }
  }

  return (
    <Modal title={project ? 'Rename project' : 'New project'} onClose={close}>
      <form onSubmit={(event) => void submit(event)} className="editor-form">
        <label className="field">
          <span>Project name</span>
          <input data-initial-focus required maxLength={MAX_PROJECT_LENGTH} placeholder="e.g. Website refresh"
            value={name} onChange={(event) => setName(event.target.value)} disabled={busy} />
        </label>
        {error && <p role="alert" className="field-error">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="button secondary" onClick={close} disabled={busy}>Cancel</button>
          <button className="button primary" disabled={busy || !name.trim()}>{busy ? 'Saving…' : 'Save project'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function TaskEditor({ task, day, projectId, projects, onClose, onSave, onDelete, onProject }: {
  task?: Task;
  day: string;
  projectId: string | null;
  projects: Project[];
  onClose: () => void;
  onSave: (task: Task) => void;
  onDelete: (task: Task) => void;
  onProject: (project: Project) => void;
}) {
  const [id] = useState(() => task?.id ?? crypto.randomUUID());
  const [draft, setDraft] = useState<TaskFields>(() => task ?? {
    title: '',
    projectId,
    description: null,
    scheduledOn: day,
  });
  const [inline, setInline] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'save' | 'delete' | 'project' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const validDate = isCalendarDate(draft.scheduledOn);
  const close = () => { if (!busy) onClose(); };

  function setField<Key extends keyof TaskFields>(key: Key, value: TaskFields[Key]) {
    setDraft((previous) => ({ ...previous, [key]: value }));
  }

  async function saveInlineProject() {
    if (!inline?.name.trim() || busy) return;
    setBusy('project');
    setError('');
    try {
      const project = await boardApi.saveProject(inline.id, inline.name);
      onProject(project);
      setField('projectId', project.id);
      setInline(null);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(null);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || inline || confirmDelete || !validDate) return;
    setBusy('save');
    setError('');
    try {
      const saved = await boardApi.saveTask(id, {
        title: draft.title,
        projectId: draft.projectId,
        description: draft.description,
        scheduledOn: draft.scheduledOn,
      }, !task);
      onSave(saved);
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(null);
    }
  }

  async function deleteTask() {
    if (!task || busy) return;
    setBusy('delete');
    setError('');
    try {
      await boardApi.deleteTask(task.id);
      onDelete(task);
      onClose();
    } catch (failure) {
      setError(errorMessage(failure));
      setBusy(null);
    }
  }

  return (
    <Modal
      title={task ? 'Edit task' : 'New task'}
      detail={formatDay(validDate ? draft.scheduledOn : day, { weekday: 'long', month: 'long', day: 'numeric' })}
      onClose={close}
    >
      <form onSubmit={(event) => void submit(event)} className="editor-form">
        <fieldset disabled={busy !== null}>
          <label className="field">
            <span>Task title</span>
            <input data-initial-focus required value={draft.title} maxLength={MAX_TITLE_LENGTH}
              placeholder="What do you need to do?" onChange={(event) => setField('title', event.target.value)} />
          </label>
          <div className="field-row">
            <label className="field">
              <span>Date</span>
              <input required type="date" min="1000-01-01" max="9999-12-31" value={draft.scheduledOn}
                onChange={(event) => setField('scheduledOn', event.target.value)} />
            </label>
            <label className="field">
              <span>Project <span className="optional">Optional</span></span>
              <select
                value={inline ? 'new' : draft.projectId ?? ''}
                onChange={(event) => {
                  const value = event.target.value;
                  setError('');
                  if (value === 'new') {
                    setInline({ id: crypto.randomUUID(), name: '' });
                  } else {
                    setInline(null);
                    setField('projectId', value || null);
                  }
                }}
              >
                <option value="">No project</option>
                {projects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}
                <option value="new">+ New project…</option>
              </select>
            </label>
          </div>
          {inline && (
            <div className="inline-project">
              <label className="field">
                <span>New project name</span>
                <input autoFocus value={inline.name} maxLength={MAX_PROJECT_LENGTH} onChange={(event) =>
                  setInline({ ...inline, name: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void saveInlineProject();
                    }
                  }}
                />
              </label>
              <button type="button" className="button secondary" disabled={!inline.name.trim()}
                onClick={() => void saveInlineProject()}><Plus size={16} /> Add project</button>
            </div>
          )}
          <div className="field">
            <span id="description-label">Description <span className="optional">Optional</span></span>
            <Suspense fallback={<div className="editor-placeholder" aria-label="Loading description editor" />}>
              <RichTextEditor value={draft.description} onChange={(value) => setField('description', value)} />
            </Suspense>
          </div>
        </fieldset>
        {error && <p role="alert" className="field-error">{error}</p>}
        {confirmDelete && <p className="delete-message" role="status">Delete this task permanently?</p>}
        <div className="modal-actions">
          {task && !confirmDelete && (
            <button type="button" className="button text-danger push-left" onClick={() => setConfirmDelete(true)} disabled={busy !== null}>
              <Trash2 size={16} /> Delete
            </button>
          )}
          <button type="button" className="button secondary" disabled={busy !== null}
            onClick={confirmDelete ? () => setConfirmDelete(false) : close}>Cancel</button>
          {confirmDelete ? (
            <button type="button" className="button danger" onClick={() => void deleteTask()} disabled={busy !== null}>
              {busy === 'delete' ? 'Deleting…' : 'Delete task'}
            </button>
          ) : (
            <button className="button primary" disabled={busy !== null || !draft.title.trim() || !validDate || inline !== null}>
              {busy === 'save' ? 'Saving…' : 'Save task'}
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
