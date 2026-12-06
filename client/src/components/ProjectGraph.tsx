import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, MouseEvent, PointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { readPreference, writePreference } from '../platform/runtime';
import type { TaskNode } from '../types';
import { layoutProjectBranches, projectBranchPath } from '../utils/projectBranches';
import { GRAPH_NODE_HEIGHT, GRAPH_NODE_WIDTH, layoutProjectGraph, projectGraphEdge } from '../utils/projectGraph';
import Icon from './Icon';
import './project-graph.css';

export interface ProjectGraphProps {
  projectId: number;
  projectTitle: string;
  root: TaskNode;
  currentId: number;
}

const ZOOM_LEVELS = [0.5, 0.65, 0.8, 1, 1.25, 1.5];
const FORMAT_ZOOM = new Intl.NumberFormat('ru', { style: 'percent', maximumSignificantDigits: 3 });
const VIEW_KEY = 'vector_project_graph_view';
type GraphView = 'branches' | 'cards';

function storedGraphView(): GraphView {
  try {
    return readPreference(VIEW_KEY) === 'cards' ? 'cards' : 'branches';
  } catch {
    return 'branches';
  }
}

export default function ProjectGraph(props: ProjectGraphProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="rail-btn"
        title="Граф проекта"
        aria-label="Граф проекта"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Icon name="project-graph" />
      </button>
      {open && <GraphDialog {...props} onDismiss={() => setOpen(false)} />}
    </>
  );
}

function GraphDialog({ projectId, projectTitle, root, currentId, onDismiss }: ProjectGraphProps & {
  onDismiss: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<HTMLDivElement>(null);
  const centeredId = useRef(currentId);
  const zoomAnchor = useRef<{ x: number; y: number } | null>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | null>(null);
  const [view, setView] = useState(storedGraphView);
  const [zoom, setZoom] = useState(1);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const nextZoomIn = ZOOM_LEVELS.find((level) => level > zoom);
  const nextZoomOut = ZOOM_LEVELS.filter((level) => level < zoom).pop();
  const zoomLabel = FORMAT_ZOOM.format(zoom);
  const layout = useMemo(
    () => view === 'branches' ? { view, ...layoutProjectBranches(root) } : { view, ...layoutProjectGraph(root) },
    [root, view],
  );
  const { nodes, width, height } = layout;
  const currentPath = useMemo(() => {
    const ids = new Set<number>();
    for (let node = nodes.find(({ task }) => task.id === currentId); node; node = node.parent ?? undefined) {
      ids.add(node.task.id);
    }
    return ids;
  }, [nodes, currentId]);
  const search = query.trim().toLocaleLowerCase();
  const matches = useMemo(
    () => search ? nodes.filter(({ task }) => task.title.toLocaleLowerCase().includes(search)) : [],
    [nodes, search],
  );
  const resultsVisible = searchOpen && Boolean(search);

  function centerNode(id: number, focus = false) {
    const viewport = viewportRef.current;
    const link = viewport?.querySelector<HTMLAnchorElement>(`[data-node-id="${id}"]`);
    if (!viewport || !link) return;

    centeredId.current = id;
    const view = viewport.getBoundingClientRect();
    const node = (link.querySelector('.project-graph-branch-label') ?? link).getBoundingClientRect();
    viewport.scrollLeft += node.left + node.width / 2 - view.left - viewport.clientWidth / 2;
    viewport.scrollTop += node.top + node.height / 2 - view.top - viewport.clientHeight / 2;
    if (focus) link.focus({ preventScroll: true });
  }

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    if (!dialog.open) dialog.showModal();
    centeredId.current = currentId;
  }, [currentId]);

  useLayoutEffect(() => {
    centerNode(centeredId.current);
  }, [currentId, view]);

  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    if (!anchor) return;
    const viewport = viewportRef.current!;
    const plot = plotRef.current!.getBoundingClientRect();
    const view = viewport.getBoundingClientRect();
    viewport.scrollLeft += plot.left + anchor.x * plot.width - view.left - viewport.clientWidth / 2;
    viewport.scrollTop += plot.top + anchor.y * plot.height - view.top - viewport.clientHeight / 2;
    zoomAnchor.current = null;
  }, [zoom]);

  function changeZoom(nextZoom: number | undefined) {
    if (nextZoom === undefined || nextZoom === zoom) return;
    const viewport = viewportRef.current!;
    const view = viewport.getBoundingClientRect();
    const plot = plotRef.current!.getBoundingClientRect();
    zoomAnchor.current = {
      x: (view.left + viewport.clientWidth / 2 - plot.left) / plot.width,
      y: (view.top + viewport.clientHeight / 2 - plot.top) / plot.height,
    };
    setZoom(nextZoom);
  }

  function fitGraph() {
    const viewport = viewportRef.current!;
    const nextZoom = Math.min(1, (viewport.clientWidth - 2) / width, (viewport.clientHeight - 2) / height);
    setZoom(nextZoom);
  }

  function changeView(nextView: GraphView) {
    setView(nextView);
    try {
      writePreference(VIEW_KEY, nextView);
    } catch {
      // Переключение работает и при недоступном хранилище браузера.
    }
  }

  function close() {
    dialogRef.current?.close();
    onDismiss();
  }

  function selectResult(id: number) {
    setQuery('');
    setSearchOpen(false);
    centerNode(id, true);
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (matches[0]) selectResult(matches[0].task.id);
  }

  function openNode(event: MouseEvent<HTMLAnchorElement>, id: number) {
    if (event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    if (id === currentId) event.preventDefault();
    close();
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse' || event.button !== 0 || (event.target as Element).closest('a')) return;
    const viewport = event.currentTarget;
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      left: viewport.scrollLeft,
      top: viewport.scrollTop,
    };
    viewport.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const origin = drag.current;
    if (!origin || origin.pointerId !== event.pointerId) return;
    event.currentTarget.scrollLeft = origin.left + origin.x - event.clientX;
    event.currentTarget.scrollTop = origin.top + origin.y - event.clientY;
  }

  const projectUrl = `/projects/${projectId}`;

  return (
    <dialog
      ref={dialogRef}
      className="project-graph-dialog"
      aria-label="Граф проекта"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="project-graph">
        <header className="project-graph-header">
          <span className="project-graph-emblem"><Icon name="project-graph" size={22} /></span>
          <div className="project-graph-heading">
            <h2>Граф проекта</h2>
            <p title={projectTitle}>{projectTitle}</p>
          </div>
          <button type="button" className="icon-btn project-graph-close" onClick={close} aria-label="Закрыть граф" autoFocus>
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="project-graph-toolbar">
          <form
            className="project-graph-search"
            role="search"
            onSubmit={submitSearch}
            onFocus={() => setSearchOpen(true)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false);
            }}
          >
            <div className="project-graph-search-field">
              <Icon name="search" size={17} />
              <input
                type="search"
                aria-label="Найти этап или доску"
                placeholder="Поиск по графу"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            {resultsVisible && (
              <div className="project-graph-results">
                {matches.length === 0 && <p role="status">Ничего не найдено</p>}
                {matches.map(({ task, parent }) => (
                  <button type="button" key={task.id} onClick={() => selectResult(task.id)}>
                    <Icon name={task.type === 'TODO' ? 'tasks' : 'roadmap'} size={16} />
                    <span>
                      <strong>{task.title}</strong>
                      <small>{task.type === 'TODO' ? 'ToDo' : 'RoadMap'}{parent && ` · ${parent.task.title}`}</small>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </form>

          <div className="project-graph-view-switch" role="group" aria-label="Вид графа">
            <button type="button" aria-pressed={view === 'branches'} onClick={() => changeView('branches')}>
              Ветки
            </button>
            <button type="button" aria-pressed={view === 'cards'} onClick={() => changeView('cards')}>
              Карточки
            </button>
          </div>

          <div className="project-graph-toolbar-actions">
            <button type="button" className="project-graph-current" onClick={() => centerNode(currentId, true)}>
              <Icon name="graph-target" size={17} />
              <span>К текущему</span>
            </button>
            <button type="button" className="project-graph-current" aria-label="Вместить граф" title="Вместить граф" onClick={fitGraph}>
              <Icon name="graph-fit" size={17} />
            </button>
            <div className="project-graph-zoom" role="group" aria-label="Масштаб">
              <button type="button" aria-label="Уменьшить масштаб" disabled={nextZoomOut === undefined} onClick={() => changeZoom(nextZoomOut)}>
                <Icon name="minus" size={16} />
              </button>
              <button type="button" className="project-graph-scale" aria-label={`Масштаб ${zoomLabel}. Сбросить масштаб`} onClick={() => changeZoom(1)}>
                {zoomLabel}
              </button>
              <button type="button" aria-label="Увеличить масштаб" disabled={nextZoomIn === undefined} onClick={() => changeZoom(nextZoomIn)}>
                <Icon name="plus" size={16} />
              </button>
            </div>
          </div>
        </div>

        <div
          ref={viewportRef}
          className="project-graph-viewport"
          role="region"
          aria-label="Ветки RoadMap и ToDo"
          tabIndex={0}
          onPointerDown={beginDrag}
          onPointerMove={moveDrag}
          onLostPointerCapture={() => { drag.current = null; }}
        >
          <div className="project-graph-stage">
            <div ref={plotRef} className="project-graph-frame" style={{ width: width * zoom, height: height * zoom }}>
              <div className="project-graph-plot" style={{ width, height, transform: `scale(${zoom})` }}>
                <svg className="project-graph-connections" width={width} height={height} aria-hidden="true">
                  {layout.view === 'cards' && layout.nodes.map((node) => node.parent && (
                    <path
                      key={node.task.id}
                      d={projectGraphEdge(node.parent, node)}
                      className={currentPath.has(node.task.id)
                        ? 'is-current'
                        : node.task.type === 'TODO' ? 'is-todo' : undefined}
                    />
                  ))}
                  {layout.view === 'branches' && layout.nodes.map((branch) => (
                    <path
                      key={branch.task.id}
                      d={projectBranchPath(branch)}
                      className={branch.task.type === 'TODO' ? 'project-graph-line is-todo' : 'project-graph-line'}
                    />
                  ))}
                  {layout.view === 'branches' && layout.nodes.filter(({ task }) => currentPath.has(task.id)).map((branch, index, path) => (
                    <path
                      key={branch.task.id}
                      d={projectBranchPath(branch, path[index + 1]?.forkX ?? branch.x + branch.labelWidth)}
                      className={branch.task.type === 'TODO' ? 'project-graph-line is-todo is-current' : 'project-graph-line is-current'}
                    />
                  ))}
                </svg>
                {nodes.map((node) => {
                  const { task, x, y } = node;
                  const isTodo = task.type === 'TODO';
                  const isCurrent = task.id === currentId;
                  const to = task.id === root.id ? projectUrl : `${projectUrl}/${isTodo ? 'todo' : 'roadmap'}/${task.id}`;
                  const branch = 'endX' in node ? node : null;
                  return (
                    <Link
                      key={task.id}
                      to={to}
                      data-node-id={task.id}
                      className={`${branch ? 'project-graph-branch' : 'project-graph-node'} ${isTodo ? 'is-todo' : 'is-roadmap'}`}
                      aria-current={isCurrent ? 'page' : undefined}
                      aria-label={branch ? `${task.title} · ${isTodo ? 'ToDo' : 'RoadMap'}` : undefined}
                      style={branch ? { left: x, top: y, width: branch.endX - x } : {
                        left: x, top: y - GRAPH_NODE_HEIGHT / 2, width: GRAPH_NODE_WIDTH, height: GRAPH_NODE_HEIGHT,
                      }}
                      title={task.title}
                      onClick={(event) => openNode(event, task.id)}
                    >
                      {branch ? (
                        <span className="project-graph-branch-label" style={{ maxWidth: branch.labelWidth }}>
                          {task.title}
                        </span>
                      ) : (
                        <>
                          <span className="project-graph-node-icon"><Icon name={isTodo ? 'tasks' : 'roadmap'} size={18} /></span>
                          <span className="project-graph-node-copy">
                            <span className="project-graph-node-type">
                              {isTodo ? 'ToDo' : 'RoadMap'}
                              {isCurrent && <span className="project-graph-node-current">Текущий</span>}
                            </span>
                            <strong>{task.title}</strong>
                          </span>
                        </>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <footer className="project-graph-footer">Перетащите схему или прокрутите, чтобы увидеть другие ветки</footer>
      </div>
    </dialog>
  );
}
