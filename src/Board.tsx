import { DndContext, DragOverlay, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from '@dnd-kit/core';
import type { CollisionDetection, DragEndEvent } from '@dnd-kit/core';
import { AlertCircle, Check, GripVertical, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/core';
import type { Project, Task, TaskPlacement } from '../shared/types';
import { addDays, dateForDisplay, formatDay, isCalendarDate } from '../shared/dates';

export function ProjectDot({ id }: { id: string }) {
  const color = Number.parseInt(id.slice(0, 4), 16) % 7;
  return <span aria-hidden="true" className={'project-dot color-' + color} />;
}

function notePreview(description: JSONContent): string {
  if (description.text) return description.text;
  const separator = description.type === 'paragraph' ? '' : ' ';
  return description.content?.map(notePreview).join(separator) ?? '';
}

type CardProps = {
  task: Task;
  project?: Project;
  overdue?: boolean;
  pending?: boolean;
  onOpen: (task: Task) => void;
  onToggle: (task: Task) => void;
  onEarlier?: () => void;
  onLater?: () => void;
};

function CardText({ task, project, overdue }: Pick<CardProps, 'task' | 'project' | 'overdue'>) {
  const preview = task.description && notePreview(task.description).trim();
  return (
    <>
      <span className="task-title">{task.title}</span>
      {preview && <span className="task-preview">{preview}</span>}
      {project && <span className="task-project"><ProjectDot id={project.id} />{project.name}</span>}
      {overdue && <time className="original-date" dateTime={task.scheduledOn}>
        {formatDay(task.scheduledOn, { month: 'short', day: 'numeric', year: 'numeric' })}
      </time>}
    </>
  );
}

function CardDropTarget({ task, placement, disabled }: { task: Task; placement: TaskPlacement; disabled?: boolean }) {
  const { setNodeRef, isOver } = useDroppable({
    id: placement + ':' + task.id,
    data: { taskId: task.id, day: task.scheduledOn, placement },
    disabled,
  });
  return <span ref={setNodeRef} aria-hidden="true"
    className={'card-drop-target ' + placement + (isOver ? ' is-over' : '')} />;
}

const boardCollision: CollisionDetection = (args) => {
  const collisions = pointerWithin(args);
  const source = args.active.data.current;
  const card = collisions.find(({ data }) => {
    const target = data?.droppableContainer.data.current;
    return target?.taskId && target.taskId !== args.active.id && (!source?.overdue || target.day !== source.day);
  });
  return card ? [card] : collisions.filter(({ id }) => isCalendarDate(id));
};

function TaskCard({ task, project, overdue, pending, onOpen, onToggle, onEarlier, onLater }: CardProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: task.id,
    data: { day: task.scheduledOn, overdue },
    disabled: pending,
  });

  return (
    <li
      ref={setNodeRef}
      className={'task-card' + (task.completed ? ' is-complete' : '') + (isDragging ? ' is-dragging' : '')}
    >
      <label className="check-control" title={task.completed ? 'Reopen task' : 'Complete task'}>
        <input type="checkbox" checked={task.completed} disabled={pending} onChange={() => onToggle(task)}
          aria-label={task.completed ? 'Reopen ' + task.title : 'Complete ' + task.title} />
        <span aria-hidden="true"><Check size={12} strokeWidth={2.6} /></span>
      </label>
      <button className="task-content" onClick={() => onOpen(task)} disabled={pending}>
        <CardText task={task} project={project} overdue={overdue} />
      </button>
      <button {...attributes} {...listeners} ref={setActivatorNodeRef}
        className="drag-handle" disabled={pending} onClick={() => onOpen(task)}
        onKeyDown={(event) => {
          if (!event.altKey) return;
          const move = event.key === 'ArrowUp' ? onEarlier : event.key === 'ArrowDown' ? onLater : undefined;
          if (!move) return;
          event.preventDefault();
          move();
        }}
        aria-keyshortcuts={overdue ? undefined : 'Alt+ArrowUp Alt+ArrowDown'}
        aria-label={'Move ' + task.title}
        title={overdue ? 'Drag to another day or click to change the date' : 'Drag to reorder or reschedule. Alt+↑ or Alt+↓ reorders.'}>
        <GripVertical size={16} />
      </button>
      {!overdue && <>
        <CardDropTarget task={task} placement="before" disabled={pending} />
        <CardDropTarget task={task} placement="after" disabled={pending} />
      </>}
    </li>
  );
}

type BoardActions = {
  onAdd: (day: string) => void;
  onOpen: (task: Task) => void;
  onToggle: (task: Task) => void;
  onMove: (task: Task, day: string) => void;
  onReorder: (task: Task, relativeTo: Task, placement: TaskPlacement) => void;
};

type LaneProps = {
  tasks: Task[];
  projects: Map<string, Project>;
  pendingIds: ReadonlySet<string>;
  onOpen: BoardActions['onOpen'];
  onToggle: BoardActions['onToggle'];
  onReorder: BoardActions['onReorder'];
};

function LaneCards({ tasks, projects, pendingIds, onOpen, onToggle, onReorder, overdue }: LaneProps & { overdue?: boolean }) {
  if (!tasks.length) return null;
  return <ul className="task-list">
    {tasks.map((task, index) => <TaskCard key={task.id} task={task} project={projects.get(task.projectId ?? '')}
      overdue={overdue} pending={pendingIds.has(task.id)} onOpen={onOpen} onToggle={onToggle}
      onEarlier={!overdue && index > 0 ? () => onReorder(task, tasks[index - 1], 'before') : undefined}
      onLater={!overdue && index < tasks.length - 1 ? () => onReorder(task, tasks[index + 1], 'after') : undefined} />)}
  </ul>;
}

function DayLane({ day, today, onAdd, ...props }: LaneProps & {
  day: string;
  today: string;
  onAdd: BoardActions['onAdd'];
}) {
  const name = formatDay(day, { weekday: 'long', month: 'long', day: 'numeric' });
  const { isOver, setNodeRef } = useDroppable({ id: day });
  return (
    <section
      ref={setNodeRef}
      data-day={day}
      data-weekday={dateForDisplay(day).getUTCDay()}
      aria-label={name}
      className={'lane' + (day === today ? ' lane-today' : '') + (isOver ? ' lane-drop' : '')}
      onDoubleClick={(event) => {
        if (!(event.target as HTMLElement).closest('button, label, .task-card')) onAdd(day);
      }}
    >
      <header className="lane-header">
        <h2>{formatDay(day, { weekday: 'long' })}</h2>
        <div className="lane-date">
          <time dateTime={day}>{formatDay(day, { month: 'short', day: 'numeric' })}</time>
          {day === today && <span className="today-pill">Today</span>}
        </div>
      </header>
      <div className="lane-body">
        <LaneCards {...props} />
        <button className="lane-add" aria-label={'Add task for ' + name} onClick={() => onAdd(day)}>
          <Plus size={15} strokeWidth={2} /> Task
        </button>
      </div>
    </section>
  );
}

export function Board({ weekStart, today, tasks, overdue, projects, pendingIds, todayJump, onAdd, onOpen, onToggle, onMove, onReorder }: BoardActions & {
  weekStart: string;
  today: string;
  tasks: Task[];
  overdue: Task[];
  projects: Project[];
  pendingIds: ReadonlySet<string>;
  todayJump: number;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const lastJump = useRef(todayJump);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const lookup = new Map(projects.map((project) => [project.id, project]));
  const days = Array.from({ length: 7 }, (_, index) => addDays(weekStart, index));
  const visible = [...tasks, ...overdue];
  const dragging = visible.find((task) => task.id === activeId);
  const laneProps = { projects: lookup, pendingIds, onOpen, onToggle, onReorder };

  useEffect(() => {
    const board = scroller.current;
    const lane = board?.querySelector<HTMLElement>('.lane-today');
    if (!board || !lane) return;
    const visibleBounds = board.getBoundingClientRect();
    const laneBounds = lane.getBoundingClientRect();
    const requested = todayJump !== lastJump.current;
    const beyondView = laneBounds.left < visibleBounds.left || laneBounds.right > visibleBounds.right;
    if (requested || beyondView) {
      board.scrollLeft += laneBounds.left - visibleBounds.left - 1;
    }
    lastJump.current = todayJump;
  }, [today, todayJump]);

  function finishDrag(event: DragEndEvent) {
    setActiveId(null);
    const task = visible.find((item) => item.id === event.active.id);
    if (!task || !event.over) return;
    const drop = event.over.data.current;
    const anchor = tasks.find((item) => item.id === drop?.taskId);
    if (anchor && (drop?.placement === 'before' || drop?.placement === 'after')) {
      if (anchor.scheduledOn !== task.scheduledOn) {
        onReorder(task, anchor, drop.placement);
        return;
      }
      const lane = tasks.filter((item) => item.scheduledOn === task.scheduledOn);
      const index = lane.indexOf(task);
      const neighbour = lane[index + (drop.placement === 'before' ? 1 : -1)];
      if (neighbour !== anchor) onReorder(task, anchor, drop.placement);
    } else if (typeof event.over.id === 'string' && days.includes(event.over.id) && task.scheduledOn !== event.over.id) {
      onMove(task, event.over.id);
    }
  }

  return (
    <DndContext sensors={sensors} collisionDetection={boardCollision}
      onDragStart={(event) => setActiveId(String(event.active.id))}
      onDragCancel={() => setActiveId(null)} onDragEnd={finishDrag}>
      <div ref={scroller} className="board-scroll" tabIndex={0} role="region" aria-label="Weekly task board">
        <div className={'board-lanes' + (overdue.length ? ' with-overdue' : '')}>
          {overdue.length > 0 && (
            <section className="lane lane-overdue" aria-label="Overdue">
              <header className="lane-header">
                <h2>Overdue <AlertCircle size={15} /></h2>
                <span className="lane-date">{overdue.length} {overdue.length === 1 ? 'task' : 'tasks'}</span>
              </header>
              <div className="lane-body"><LaneCards {...laneProps} overdue tasks={overdue} /></div>
            </section>
          )}
          {days.map((day) => <DayLane key={day} {...laneProps} day={day} today={today} onAdd={onAdd}
            tasks={tasks.filter((task) => task.scheduledOn === day)} />)}
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {dragging && <div className="task-card task-overlay">
          <div className="task-content">
            <CardText task={dragging} project={lookup.get(dragging.projectId ?? '')} />
          </div>
          <GripVertical size={16} />
        </div>}
      </DragOverlay>
    </DndContext>
  );
}
