import { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import AddMemberModal from '../components/AddMemberModal';
import CardModal from '../components/CardModal';
import KanbanBoard from '../components/KanbanBoard';
import ProjectSettingsModal from '../components/ProjectSettingsModal';
import type { SettingsTab } from '../components/ProjectSettingsModal';
import ProjectShell from '../components/ProjectShell';
import type { KanbanColumn, KanbanTag, Participant, ProjectDetails, TaskNode } from '../types';

function findPath(nodes: TaskNode[], id: number, trail: TaskNode[] = []): TaskNode[] | null {
  for (const node of nodes) {
    const next = [...trail, node];
    if (node.id === id) return next;
    const found = findPath(node.children, id, next);
    if (found) return found;
  }
  return null;
}

/** Экран ToDo-задачи: канбан-доска в том же изолированном окне проекта. */
export default function TodoPage() {
  const { projectId, todoId } = useParams();
  const pid = Number(projectId);
  const tid = Number(todoId);
  const [searchParams] = useSearchParams();

  const [project, setProject] = useState<ProjectDetails | null>(null);
  const [tree, setTree] = useState<TaskNode[]>([]);
  const [columns, setColumns] = useState<KanbanColumn[]>([]);
  const [tags, setTags] = useState<KanbanTag[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [openCardId, setOpenCardId] = useState<number | null>(null);
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(null);
  const [showAddMember, setShowAddMember] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, t, members, board, kt] = await Promise.all([
        api.projects.get(pid),
        api.tasks.tree(pid),
        api.projects.participants(pid),
        api.kanban.getBoard(tid),
        api.kanbanTags.listByProject(pid),
      ]);
      setProject(p);
      setTree(t);
      setParticipants(members);
      setColumns(board);
      setTags(kt);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось загрузить доску');
    } finally {
      setLoading(false);
    }
  }, [pid, tid]);

  useEffect(() => {
    setLoading(true);
    // ссылка из вкладки «Задачи» (?card=ID) сразу открывает нужную карточку
    const fromLink = Number(searchParams.get('card'));
    setOpenCardId(Number.isInteger(fromLink) && fromLink > 0 ? fromLink : null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  // Подтягиваем изменения других участников, пока доска открыта и вкладка активна
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible' && openCardId === null) load();
    }, 15000);
    return () => window.clearInterval(id);
  }, [load, openCardId]);

  if (loading) return <div className="pcontent muted">Загрузка…</div>;

  const path = findPath(tree, tid);
  const todo = path?.[path.length - 1];

  if (error || !project || !path || !todo || todo.type !== 'TODO') {
    return (
      <div className="pcontent">
        <div className="notice notice-err">
          {error || 'Доска не найдена'}{' '}
          <Link to={`/projects/${pid}`} className="link-btn">
            К RoadMap проекта
          </Link>
        </div>
      </div>
    );
  }

  const can = (permission: string) =>
    project.permissions.includes(permission) || project.permissions.includes('ADMIN');
  const canMove = can('WRITE'); // участник: двигать карточки, комментировать
  const canManage = can('EXECUTE'); // руководитель: колонки, карточки, теги, вложения

  const openCard = columns.flatMap((c) => c.cards).find((c) => c.id === openCardId) ?? null;

  const crumbs = [
    { label: 'Проекты', to: '/' },
    { label: project.title, to: `/projects/${pid}` },
    ...path.slice(1, -1).map((node) => ({
      label: node.title,
      to: `/projects/${pid}/roadmap/${node.id}`,
    })),
  ];

  return (
    <ProjectShell
      projectId={pid}
      graph={{ projectTitle: project.title, root: path[0], currentId: todo.id }}
      crumbs={crumbs}
      participants={participants}
      canInvite={can('ADMIN')}
      canSettings
      canManage={can('ADMIN')}
      onParticipants={() => setSettingsTab('members')}
      onAddMember={() => setShowAddMember(true)}
      onSettings={() => setSettingsTab('general')}
    >
      {actionError && (
        <div className="notice notice-err kboard-error" role="alert">
          {actionError}{' '}
          <button className="link-btn" onClick={() => setActionError('')}>
            Скрыть
          </button>
        </div>
      )}
      <div className={openCard ? 'todo-layout has-card' : 'todo-layout'}>
        <div className="todo-board">
          <KanbanBoard
            todoId={tid}
            title={todo.title}
            columns={columns}
            canMove={canMove}
            canManage={canManage}
            onReload={load}
            onOpenCard={(c) => setOpenCardId(c.id)}
            onError={setActionError}
          />
        </div>
        {openCard && (
          <CardModal
            key={openCard.id}
            card={openCard}
            projectId={pid}
            columns={columns}
            projectTags={tags}
            participants={participants}
            canEdit={canManage}
            canMove={canMove}
            canComment={canMove}
            isAdmin={can('ADMIN')}
            onChanged={load}
            onClose={() => setOpenCardId(null)}
          />
        )}
      </div>

      {settingsTab && (
        <ProjectSettingsModal
          project={project}
          initialTab={settingsTab}
          canManage={can('ADMIN')}
          onClose={() => setSettingsTab(null)}
          onSaved={load}
        />
      )}
      {showAddMember && (
        <AddMemberModal
          projectId={pid}
          onClose={() => setShowAddMember(false)}
          onInvited={async () => {
            await load();
          }}
        />
      )}
    </ProjectShell>
  );
}
