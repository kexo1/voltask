import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import WorkspaceLoad from '../components/WorkspaceLoad'
import { loadProjectsAndTasks } from './projectTaskData'
import { useWorkspaceData } from './useWorkspaceData'
import {
  projectBoardPath,
  WorkspaceRequestError,
} from './workspaceApi'
import { COLUMNS, type TaskStatus } from '../features/kanban/types/task'

const STATUS_LABELS: Record<TaskStatus, string> = {
  TODO: 'K realizácii',
  IN_PROGRESS: 'Prebieha',
  DONE: 'Dokončené',
}

function getTasksErrorMessage(error: unknown) {
  if (error instanceof WorkspaceRequestError) {
    if (error.status === 401) return 'Vaše prihlásenie vypršalo. Prihláste sa znova.'
    if (error.status === 403) return 'Na zobrazenie úloh nemáte oprávnenie.'
    if (error.status === 404) return 'Úlohy sa nenašli.'
  }
  if (error instanceof TypeError) {
    return 'Nepodarilo sa spojiť so serverom. Skontrolujte pripojenie na internet.'
  }
  return 'Úlohy sa nepodarilo načítať. Skúste to znova.'
}

async function loadTasks() {
  try {
    return await loadProjectsAndTasks()
  } catch (error) {
    throw new Error(getTasksErrorMessage(error))
  }
}

export default function TasksPage() {
  const load = useCallback(() => loadTasks(), [])
  const { state, reload } = useWorkspaceData(load)
  const [selectedStatus, setSelectedStatus] = useState<TaskStatus | 'ALL'>('ALL')
  const filteredTasks =
    state.status === 'ready'
      ? state.data.tasks.filter(
          (task) => selectedStatus === 'ALL' || task.status === selectedStatus,
        )
      : []

  return (
    <main className="app-page">
      <div className="app-page__heading">
        <h1>Úlohy</h1>
      </div>

      {state.status === 'loading' && (
        <p role="status">Načítavam úlohy…</p>
      )}
      {state.status === 'error' && (
        <WorkspaceLoad message={state.message} onRetry={reload} />
      )}
      {state.status === 'ready' && state.data.tasks.length === 0 && (
        <p role="status">Nemáte žiadne úlohy.</p>
      )}
      {state.status === 'ready' && state.data.tasks.length > 0 && (
        <>
          <div className="app-task-filter" aria-label="Filter úloh podľa stavu">
            <button
              className={`app-button${selectedStatus === 'ALL' ? '' : ' app-button--secondary'} app-task-filter__button`}
              type="button"
              aria-pressed={selectedStatus === 'ALL'}
              onClick={() => setSelectedStatus('ALL')}
            >
              Všetky
            </button>
            {COLUMNS.map(({ status }) => (
              <button
                className={`app-button${selectedStatus === status ? '' : ' app-button--secondary'} app-task-filter__button`}
                type="button"
                aria-pressed={selectedStatus === status}
                onClick={() => setSelectedStatus(status)}
                key={status}
              >
                {STATUS_LABELS[status]}
              </button>
            ))}
          </div>
          {filteredTasks.length === 0 ? (
            <p role="status">V tomto stave nie sú žiadne úlohy.</p>
          ) : (
            <ul className="app-task-list">
              {filteredTasks.map((task) => {
                const project = state.data.projects.find(({ id }) => id === task.projectId)
                return (
                  <li className="app-card" key={task.id}>
                    <Link
                      className="app-task-list__link"
                      to={projectBoardPath(task.projectId, project?.team?.id)}
                    >
                      <div className="app-task-list__heading">
                        <h2 className="app-card__title">{task.title}</h2>
                        <span className={`app-task-status app-task-status--${task.status.toLowerCase()}`}>
                          {STATUS_LABELS[task.status]}
                        </span>
                      </div>
                      <p className="app-task-project">
                        Projekt: {project?.name ?? 'Neznámy projekt'}
                      </p>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </main>
  )
}
