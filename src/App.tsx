import { branding } from '../shared/branding';
import { CalendarDays, ChevronLeft, ChevronRight, LayoutGrid, LogOut, Pencil, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { addDays, firstOfMonth, formatDay, formatWeek, mondayOf, calendarToday } from '../shared/dates';
import type { BoardData, Project, Task, TaskPlacement } from '../shared/types';
import { boardApi, errorMessage } from './api';
import { Board, ProjectDot } from './Board';
import { ProjectEditor, TaskEditor } from './Editors';
import { MonthCalendar } from './MonthCalendar';

type Editor = { kind: 'task'; day: string; task?: Task } | { kind: 'project'; project?: Project };
type Notice = { text: string; retry?: () => void };

function ProjectSidebar({ projects, selected, setSelected, onAdd, onRename }: {
  projects: Project[];
  selected: string | null;
  setSelected: (id: string | null) => void;
  onAdd: () => void;
  onRename: (project: Project) => void;
}) {
  const project = projects.find((item) => item.id === selected);
  return (
    <>
      <div className="sidebar-title"><h2>Projects</h2></div>
      <nav className="project-nav" aria-label="Filter by project">
        <button className={'project-select' + (!selected ? ' selected' : '')} aria-pressed={!selected}
          onClick={() => setSelected(null)}><LayoutGrid size={16} /> All tasks</button>
        {projects.map((entry) => (
          <div className={'project-row' + (entry.id === selected ? ' current-project' : '')} key={entry.id}>
            <button className="project-select" aria-pressed={entry.id === selected}
              onClick={() => setSelected(entry.id)} title={entry.name}>
              <ProjectDot id={entry.id} /><span>{entry.name}</span>
            </button>
            <button className="icon-button rename-button" aria-label={'Rename ' + entry.name}
              title={'Rename ' + entry.name} onClick={() => onRename(entry)}><Pencil size={14} /></button>
          </div>
        ))}
        <button className="add-project" onClick={onAdd}><Plus size={17} /> New project</button>
      </nav>
      <div className="mobile-projects">
        <label className="sr-only" htmlFor="project-filter">Filter by project</label>
        <select id="project-filter" value={selected ?? ''} onChange={(event) => setSelected(event.target.value || null)}>
          <option value="">All tasks</option>
          {projects.map((entry) => <option value={entry.id} key={entry.id}>{entry.name}</option>)}
        </select>
        {project && <button type="button" className="icon-button outline" aria-label={'Rename ' + project.name}
          onClick={() => onRename(project)}><Pencil size={16} /></button>}
        <button type="button" className="button secondary" onClick={onAdd}><Plus size={17} /> Project</button>
      </div>
    </>
  );
}

export function App() {
  const [today, setToday] = useState(calendarToday);
  const [viewWeek, setViewWeek] = useState<string | null>(null);
  const [browsedMonth, setBrowsedMonth] = useState<string | null>(null);
  const [board, setBoard] = useState<BoardData | null>(null);
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [filter, setFilter] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [todayJump, setTodayJump] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const activeLoad = useRef<AbortController | null>(null);

  const currentWeek = mondayOf(today);
  const week = viewWeek ?? currentWeek;
  const current = week === currentWeek;
  const month = browsedMonth ?? firstOfMonth(current ? today : week);
  const projects = board?.projects ?? [];

  useEffect(() => {
    const refreshDate = () => setToday(calendarToday());
    window.addEventListener('focus', refreshDate);
    const interval = window.setInterval(refreshDate, 60_000);
    return () => {
      window.removeEventListener('focus', refreshDate);
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    activeLoad.current = controller;
    setLoadError('');
    void boardApi.board(week, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      setBoard(data);
      setToday(data.today);
    }, (error: unknown) => {
      if (!controller.signal.aborted) setLoadError(errorMessage(error));
    });
    return () => controller.abort();
  }, [week, today, revision]);

  useEffect(() => {
    if (!notice || notice.retry) return;
    const timer = window.setTimeout(() => setNotice(null), 4400);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function reload() {
    activeLoad.current?.abort();
    setRevision((previous) => previous + 1);
  }

  function saveProject(project: Project) {
    setBoard((data) => data && {
      ...data,
      projects: [...data.projects.filter((entry) => entry.id !== project.id), project]
        .sort((a, b) => a.name.localeCompare(b.name)),
    });
    reload();
  }

  function acceptTask(saved: Task, remove = false, position?: 'bottom' | { relativeTo: string; placement: TaskPlacement }) {
    setBoard((data) => {
      if (!data) return data;
      const tasks = data.tasks.filter((task) => task.id !== saved.id);
      const overdue = data.overdue.filter((task) => task.id !== saved.id);
      if (remove) return { ...data, tasks, overdue };
      if (data.weekStart === mondayOf(data.today) && saved.scheduledOn < data.today && !saved.completed) {
        overdue.push(saved);
        overdue.sort((a, b) => a.scheduledOn.localeCompare(b.scheduledOn));
      } else if (mondayOf(saved.scheduledOn) === data.weekStart) {
        if (position === 'bottom') return { ...data, tasks: [...tasks, saved], overdue };
        const originalIndex = data.tasks.findIndex((task) =>
          task.id === saved.id && task.scheduledOn === saved.scheduledOn);
        const anchor = position ? tasks.findIndex((task) =>
          task.id === position.relativeTo && task.scheduledOn === saved.scheduledOn) : -1;
        const index = anchor >= 0
          ? anchor + (position?.placement === 'after' ? 1 : 0)
          : originalIndex;
        tasks.splice(index === -1 ? tasks.length : index, 0, saved);
      }
      return { ...data, tasks, overdue };
    });
    reload();
  }

  async function runTaskChange(id: string, change: () => Promise<void>, message: string) {
    setPendingIds((ids) => new Set(ids).add(id));
    setNotice(null);
    try {
      await change();
      setNotice({ text: message });
    } catch (error) {
      setNotice({ text: errorMessage(error), retry: () => void runTaskChange(id, change, message) });
    } finally {
      setPendingIds((ids) => {
        const next = new Set(ids);
        next.delete(id);
        return next;
      });
    }
  }

  function changeTask(task: Task, change: () => Promise<Task>, message: string, position?: 'bottom') {
    return runTaskChange(task.id, async () => acceptTask(await change(), false, position), message);
  }

  function changeOrder(task: Task, relativeTo: Task, placement: TaskPlacement) {
    const destination = relativeTo.scheduledOn;
    const message = destination === task.scheduledOn
      ? 'Task reordered.'
      : 'Moved to ' + formatDay(destination, { weekday: 'short', month: 'short', day: 'numeric' }) + '.';
    return runTaskChange(task.id, async () => {
      await boardApi.placeTask(task, relativeTo, placement);
      acceptTask({ ...task, scheduledOn: destination }, false, { relativeTo: relativeTo.id, placement });
    }, message);
  }

  const show = (task: Task) => filter === null || task.projectId === filter;
  const tasks = board?.tasks.filter(show) ?? [];
  const overdue = board?.overdue.filter(show) ?? [];
  const ready = board?.weekStart === week;
  const addTask = (day: string) => setEditor({ kind: 'task', day });
  const closeEditor = () => setEditor(null);
  const go = (target: string, monthToKeep: string | null = null) => {
    setViewWeek(target === currentWeek ? null : target);
    setBrowsedMonth(monthToKeep);
  };

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <img src={branding.logoPath} alt={branding.name} width="154" height="26" />
          <span className="brand-divider" />
          <span className="app-name">{branding.appName}</span>
        </div>
        <div className="topbar-actions">
          {board?.boardSignIn && (
            <form action="/auth/sign-out" method="post">
              <button className="button secondary sign-out" type="submit" aria-label="Sign out" title="Sign out">
                <LogOut size={16} /><span>Sign out</span>
              </button>
            </form>
          )}
          <button type="button" className="button primary top-add" disabled={!board}
            onClick={() => addTask(current ? today : week)}><Plus size={18} strokeWidth={2.2} /> New task</button>
        </div>
      </header>
      <div className="workspace">
        <aside className="sidebar" aria-label="Calendar and projects">
          <MonthCalendar month={month} week={week} today={today} onMonthChange={setBrowsedMonth}
            onSelectDate={(date) => go(mondayOf(date), month)} />
          <ProjectSidebar projects={projects} selected={filter} setSelected={setFilter}
            onAdd={() => setEditor({ kind: 'project' })}
            onRename={(project) => setEditor({ kind: 'project', project })} />
        </aside>
        <main className="main">
          <div className="board-heading">
            <div className="week-heading">
              <h1>{current ? 'This week' : 'Weekly board'}</h1>
              <p className="week-range" aria-live="polite"><CalendarDays size={16} />{formatWeek(week)}</p>
            </div>
            <div className="week-controls" role="group" aria-label="Week navigation">
              <button className="button secondary today-button" onClick={() => {
                setToday(calendarToday());
                setViewWeek(null);
                setBrowsedMonth(null);
                setTodayJump((previous) => previous + 1);
                reload();
              }}>Today</button>
              <div className="arrow-group">
                <button className="icon-button" onClick={() => go(addDays(week, -7))}
                  aria-label="Previous week" title="Previous week"><ChevronLeft size={20} /></button>
                <button className="icon-button" onClick={() => go(addDays(week, 7))}
                  aria-label="Next week" title="Next week"><ChevronRight size={20} /></button>
              </div>
            </div>
          </div>
          {loadError && (
            <div className="load-error" role="alert">
              <span>{loadError}</span>
              <button type="button" className="button secondary" onClick={reload}>Retry</button>
            </div>
          )}
          <div aria-busy={!ready && !loadError}>
            {(ready || !loadError) && (
              <Board key={week} weekStart={week} today={today} tasks={ready ? tasks : []} overdue={ready ? overdue : []}
                projects={projects} pendingIds={pendingIds} todayJump={todayJump}
                onAdd={addTask}
                onOpen={(task) => setEditor({ kind: 'task', day: task.scheduledOn, task })}
                onToggle={(task) => void changeTask(task, () => boardApi.completeTask(task.id, !task.completed),
                  task.completed ? 'Task reopened.' : 'Task completed.', task.completed ? undefined : 'bottom')}
                onMove={(task, day) => void changeTask(task, () => boardApi.moveTask(task.id, day),
                  'Moved to ' + formatDay(day, { weekday: 'short', month: 'short', day: 'numeric' }) + '.')}
                onReorder={(task, relativeTo, placement) => void changeOrder(task, relativeTo, placement)}
              />
            )}
          </div>
        </main>
      </div>
      <div className="notices" aria-live="polite" aria-atomic="true">
        {notice && (
          <div className={"notice" + (notice.retry ? ' notice-error' : '')}>
            <span>{notice.text}</span>
            {notice.retry && <button className="button secondary" onClick={notice.retry}>Retry</button>}
            <button className="icon-button" aria-label="Dismiss message" onClick={() => setNotice(null)}><X size={16} /></button>
          </div>
        )}
      </div>
      {editor?.kind === 'project' && <ProjectEditor project={editor.project} onClose={closeEditor}
        onSave={(project) => { saveProject(project); setNotice({ text: editor.project ? 'Project renamed.' : 'Project added.' }); }} />}
      {editor?.kind === 'task' && (
        <TaskEditor task={editor.task} day={editor.day} projectId={filter} projects={projects} onClose={closeEditor}
          onProject={saveProject}
          onSave={(task) => {
            acceptTask(task);
            setNotice({ text: 'Saved for ' + formatDay(task.scheduledOn, { weekday: 'short', month: 'short', day: 'numeric' }) + '.' });
          }}
          onDelete={(task) => { acceptTask(task, true); setNotice({ text: 'Task deleted.' }); }} />
      )}
    </>
  );
}
