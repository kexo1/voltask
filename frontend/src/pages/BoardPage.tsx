import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import Modal from '../components/Modal'
import OverflowMenu from '../components/OverflowMenu'
import ProjectMembers from '../components/ProjectMembers'
import ProjectsBackLink from '../components/ProjectsBackLink'
import WorkspaceLoad from '../components/WorkspaceLoad'
import {
  addTaskDependency,
  createTask,
  deleteTask,
  getTasks,
  removeTaskDependency,
  updateTask,
  updateTaskStatus,
  type ProjectTask,
  type TaskUpdateData,
} from '../features/kanban/data/taskApi'
import {
  deleteProject,
  getTeam,
  teamProjectsPath,
  canManageTeam,
  testProjectWebhook,
  updateProjectWebhook,
  WorkspaceRequestError,
  type Project,
  type ProjectMember,
} from './workspaceApi'
import { useWorkspaceData } from './useWorkspaceData'
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import BoardColumn from '../features/kanban/components/BoardColumn'
import TaskCard from '../features/kanban/components/TaskCard'
import TaskCreateForm, { type TaskCreateData } from '../features/kanban/components/TaskCreateForm'
import { COLUMNS, type Task, type TaskStatus } from '../features/kanban/types/task'
import TaskDetailPanel from '../features/kanban/components/TaskDetailPanel'
import { useRealtime } from '../features/realtime/useRealtime'

type Props = { project: Project; userId: string; teamContext?: string }

function isTaskStatus(value: unknown): value is TaskStatus {
  return value === 'TODO' || value === 'IN_PROGRESS' || value === 'DONE'
}

function isProjectTask(value: unknown): value is ProjectTask {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'projectId' in value &&
    typeof value.projectId === 'string' &&
    'title' in value &&
    typeof value.title === 'string' &&
    'status' in value &&
    isTaskStatus(value.status) &&
    'description' in value &&
    (typeof value.description === 'string' || value.description === null) &&
    'assigneeId' in value &&
    (typeof value.assigneeId === 'string' || value.assigneeId === null)
  )
}

// Povolené URL musia zostať zhodné s validátorom webhooku v backende.
function isValidDiscordWebhookUrl(value: string) {
  if (!value || value.length > 2048) return false

  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }

  if (
    url.protocol !== 'https:' ||
    !['discord.com', 'discordapp.com'].includes(url.hostname) ||
    url.username !== '' ||
    url.password !== '' ||
    (url.port !== '' && url.port !== '443') ||
    url.search !== '' ||
    url.hash !== ''
  ) {
    return false
  }

  const pathSegments = url.pathname.split('/')
  return (
    pathSegments.length === 5 &&
    pathSegments[0] === '' &&
    pathSegments[1] === 'api' &&
    pathSegments[2] === 'webhooks' &&
    /^[0-9]+$/.test(pathSegments[3]) &&
    /^[A-Za-z0-9_-]+$/.test(pathSegments[4])
  )
}

// Stavové kódy API prevedieme na zrozumiteľné správy pre vlastníka projektu.
function getDiscordRequestError(error: unknown, action: 'save' | 'delete' | 'test') {
  if (error instanceof WorkspaceRequestError) {
    if (error.status === 403) return 'Discord integráciu môže spravovať iba vlastník projektu.'
    if (action === 'test' && error.status === 409) {
      return 'Webhook nie je nastavený. Najskôr uložte jeho URL.'
    }
    if (action === 'test' && error.status === 502) {
      return 'Testovaciu správu sa nepodarilo doručiť do Discordu.'
    }
  }

  if (action === 'save') return 'Webhook sa nepodarilo uložiť. Skúste to znova.'
  if (action === 'delete') return 'Webhook sa nepodarilo odstrániť. Skúste to znova.'
  return 'Testovaciu správu sa nepodarilo odoslať. Skúste to znova.'
}

export default function BoardPage({ project, userId, teamContext }: Props) {
  const projectId = project.id
  const navigate = useNavigate()
  const { subscribe } = useRealtime()
  const teamId = project.team?.id
  const loadTeam = useCallback(
    () => (teamId ? getTeam(teamId) : Promise.resolve(null)),
    [teamId],
  )
  const { state: teamState, reload: reloadTeam } = useWorkspaceData(loadTeam)
  const [members, setMembers] = useState(project.members)
  const [tasks, setTasks] = useState<ProjectTask[]>([])
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)
  const [pendingTaskIds, setPendingTaskIds] = useState<Set<string>>(new Set())
  const [activeId, setActiveId] = useState<string | null>(null)
  const [createStatus, setCreateStatus] = useState<TaskStatus | null>(null)
  const [isCreating, setIsCreating] = useState(false)
  const [deletingTaskId, setDeletingTaskId] = useState<string | null>(null)
  const [deleteProjectOpen, setDeleteProjectOpen] = useState(false)
  const [isDeletingProject, setIsDeletingProject] = useState(false)
  const [deleteProjectError, setDeleteProjectError] = useState('')
  const [discordSettingsOpen, setDiscordSettingsOpen] = useState(false)
  const [discordWebhookUrl, setDiscordWebhookUrl] = useState('')
  const [hasDiscordWebhook, setHasDiscordWebhook] = useState(project.hasDiscordWebhook)
  const [discordFieldError, setDiscordFieldError] = useState('')
  const [discordActionError, setDiscordActionError] = useState('')
  const [discordSuccess, setDiscordSuccess] = useState('')
  const [discordAction, setDiscordAction] = useState<'save' | 'delete' | 'test' | null>(null)
  const suppressClickAfterDrag = useRef(false)
  const taskTrigger = useRef<HTMLElement | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let current = true

    getTasks(projectId)
      .then((loadedTasks) => {
        if (!current) return
        setTasks(loadedTasks)
        setLoadState('ready')
      })
      .catch((loadError: unknown) => {
        if (current) {
          setLoadState('error')
          setError(
            loadError instanceof Error ? loadError.message : 'Nástenku sa nepodarilo načítať.',
          )
        }
      })

    return () => {
      current = false
    }
  }, [projectId, reloadKey])

  useEffect(
    () =>
      subscribe((event) => {
        if (event.type === 'notification') return

        if (event.type === 'resync') {
          setReloadKey((key) => key + 1)
          return
        }

        if (event.type === 'deleted') {
          setTasks((current) =>
            current
              .filter((task) => task.id !== event.taskId)
              .map((task) => ({
                ...task,
                dependencies: task.dependencies?.filter(
                  (dependency) => dependency.dependsOnId !== event.taskId,
                ),
                dependents: task.dependents?.filter(
                  (dependent) => dependent.taskId !== event.taskId,
                ),
              })),
          )
          setSelectedTaskId((current) =>
            current === event.taskId ? null : current,
          )
          return
        }

        if (!isProjectTask(event.task) || event.task.projectId !== projectId) {
          setReloadKey((key) => key + 1)
          return
        }

        const receivedTask = event.task
        setTasks((current) => {
          const taskExists = current.some((task) => task.id === receivedTask.id)
          if (event.type === 'updated' && !taskExists) return current

          const next = taskExists
            ? current.map((task) =>
                task.id === receivedTask.id ? receivedTask : task,
              )
            : [receivedTask, ...current]

          return next.map((task) =>
            task.id === receivedTask.id
              ? task
              : {
                  ...task,
                  dependencies: task.dependencies?.map((dependency) =>
                    dependency.dependsOnId === receivedTask.id
                      ? {
                          ...dependency,
                          dependsOn: {
                            ...dependency.dependsOn,
                            status: receivedTask.status,
                          },
                        }
                      : dependency,
                  ),
                },
          )
        })
      }),
    [projectId, subscribe],
  )

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
  )

  const users = members.map(({ user }) => user)
  const usersById = new Map(users.map((user) => [user.id, user]))
  const boardTasks: Task[] = tasks.map((task) => ({
    ...task,
    assignee: task.assigneeId ? (usersById.get(task.assigneeId) ?? null) : null,
  }))
  const activeTask = boardTasks.find((task) => task.id === activeId) ?? null
  const selectedTask = boardTasks.find((task) => task.id === selectedTaskId) ?? null
  const canDeleteProject = project.team
    ? teamState.status === 'ready' &&
      teamState.data?.members.some(
        ({ role, user }) => canManageTeam(role) && user.id === userId,
      )
    : project.ownerId === userId

  function handleMembersChange(next: ProjectMember[], removedUserId?: string) {
    setMembers(next)
    if (removedUserId) {
      setTasks((current) =>
        current.map((task) =>
          task.assigneeId === removedUserId ? { ...task, assigneeId: null } : task,
        ),
      )
    }
  }

  function handleDragStart(event: DragStartEvent) {
    suppressClickAfterDrag.current = true
    setActiveId(String(event.active.id))
  }

  function openTaskDetail(card: HTMLElement) {
    const taskId = card.dataset.taskId
    if (!taskId) return

    setError('')
    taskTrigger.current = card
    setSelectedTaskId(taskId)
  }

  async function handleDragEnd(event: DragEndEvent) {
    setActiveId(null)
    window.setTimeout(() => {
      suppressClickAfterDrag.current = false
    }, 500)

    const taskId = String(event.active.id)
    const newStatus = COLUMNS.find(({ status }) => status === event.over?.id)?.status
    if (newStatus) await changeTaskStatus(taskId, newStatus)
  }

  async function changeTaskStatus(taskId: string, newStatus: TaskStatus) {
    const previousTask = tasks.find((task) => task.id === taskId)

    if (
      !previousTask ||
      previousTask.status === newStatus ||
      pendingTaskIds.has(taskId) ||
      deletingTaskId === taskId
    ) {
      return
    }

    const blockedCount = (previousTask.dependencies ?? []).filter(
      ({ dependsOn }) => dependsOn.status !== 'DONE',
    ).length
    if (blockedCount > 0 && (newStatus === 'IN_PROGRESS' || newStatus === 'DONE')) {
      setSuccess('')
      setError(
        `Úlohu nie je možné presunúť do stavu ${newStatus === 'DONE' ? 'Dokončené' : 'Prebieha'}, pretože má ${blockedCount} nedokončené závislosti.`,
      )
      return
    }

    setError('')
    setPendingTaskIds((ids) => new Set(ids).add(taskId))

    setTasks((current) =>
      current.map((task) => (task.id === taskId ? { ...task, status: newStatus } : task)),
    )

    try {
      const saved = await updateTaskStatus(projectId, taskId, newStatus)
      setTasks((current) => current.map((task) => {
        if (task.id === taskId) return saved
        return {
          ...task,
          dependencies: task.dependencies?.map((dependency) =>
            dependency.dependsOnId === taskId
              ? { ...dependency, dependsOn: { ...dependency.dependsOn, status: saved.status } }
              : dependency,
          ),
        }
      }))
    } catch (saveError: unknown) {
      setTasks((current) =>
        current.map((task) =>
          task.id === taskId ? { ...task, status: previousTask.status } : task,
        ),
      )
      setError(saveError instanceof Error ? saveError.message : 'Stav úlohy sa nepodarilo uložiť.')
    } finally {
      setPendingTaskIds((ids) => {
        const next = new Set(ids)
        next.delete(taskId)
        return next
      })
    }
  }

  async function handleCreateTask(data: TaskCreateData) {
    if (!createStatus) return
    setIsCreating(true)
    setError('')
    setSuccess('')
    try {
      const created = await createTask(projectId, { ...data, status: createStatus })
      setTasks((current) => {
        const alreadyReceived = current.some((task) => task.id === created.id)
        return alreadyReceived
          ? current.map((task) => (task.id === created.id ? created : task))
          : [created, ...current]
      })
      setCreateStatus(null)
    } finally {
      setIsCreating(false)
    }
  }

  async function handleUpdateTask(taskId: string, data: TaskUpdateData) {
    setError('')
    setSuccess('')
    setPendingTaskIds((ids) => new Set(ids).add(taskId))

    try {
      const updated = await updateTask(projectId, taskId, data)
      setTasks((current) => current.map((task) => (task.id === taskId ? updated : task)))
      setSuccess('Úloha bola aktualizovaná.')
    } catch (updateError: unknown) {
      setError(
        updateError instanceof Error ? updateError.message : 'Úlohu sa nepodarilo upraviť.',
      )
      throw updateError
    } finally {
      setPendingTaskIds((ids) => {
        const next = new Set(ids)
        next.delete(taskId)
        return next
      })
    }
  }

  async function handleAddDependency(taskId: string, dependsOnId: string) {
    setError('')
    setSuccess('')
    setPendingTaskIds((ids) => new Set(ids).add(taskId))

    try {
      const updated = await addTaskDependency(projectId, taskId, dependsOnId)
      setTasks((current) => current.map((task) => (task.id === taskId ? updated : task)))
      setSuccess('Závislosť bola pridaná.')
    } catch (depError: unknown) {
      setError(
        depError instanceof Error ? depError.message : 'Závislosť sa nepodarilo pridať.',
      )
    } finally {
      setPendingTaskIds((ids) => {
        const next = new Set(ids)
        next.delete(taskId)
        return next
      })
    }
  }

  async function handleRemoveDependency(taskId: string, dependsOnId: string) {
    setError('')
    setSuccess('')
    setPendingTaskIds((ids) => new Set(ids).add(taskId))

    try {
      const updated = await removeTaskDependency(projectId, taskId, dependsOnId)
      setTasks((current) => current.map((task) => (task.id === taskId ? updated : task)))
      setSuccess('Závislosť bola odstránená.')
    } catch (depError: unknown) {
      setError(
        depError instanceof Error ? depError.message : 'Závislosť sa nepodarilo odstrániť.',
      )
    } finally {
      setPendingTaskIds((ids) => {
        const next = new Set(ids)
        next.delete(taskId)
        return next
      })
    }
  }

  async function handleDeleteTask() {
    if (
      !selectedTask ||
      deletingTaskId ||
      pendingTaskIds.has(selectedTask.id) ||
      !window.confirm(`Naozaj chcete odstrániť úlohu "${selectedTask.title}"?`)
    ) {
      return
    }

    const taskId = selectedTask.id
    setDeletingTaskId(taskId)
    setError('')
    setSuccess('')

    try {
      await deleteTask(projectId, taskId)
      setTasks((current) => current.filter((task) => task.id !== taskId))
      setSelectedTaskId(null)
      addButton.current?.focus()
      setSuccess('Úloha bola odstránená.')
    } catch (deleteError: unknown) {
      setError(
        deleteError instanceof Error ? deleteError.message : 'Úlohu sa nepodarilo odstrániť.',
      )
    } finally {
      setDeletingTaskId(null)
    }
  }

  async function handleDeleteProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isDeletingProject) return

    setIsDeletingProject(true)
    setDeleteProjectError('')
    try {
      await deleteProject(projectId)
      const returnPath = teamContext ? teamProjectsPath(teamContext) : '/projects'
      navigate(returnPath, { replace: true })
    } catch (deleteError: unknown) {
      setDeleteProjectError(
        deleteError instanceof Error
          ? deleteError.message
          : 'Projekt sa nepodarilo odstrániť.',
      )
      setIsDeletingProject(false)
    }
  }

  function openDiscordSettings() {
    setDiscordWebhookUrl('')
    setDiscordFieldError('')
    setDiscordActionError('')
    setDiscordSuccess('')
    setDiscordSettingsOpen(true)
  }

  function closeDiscordSettings() {
    if (discordAction) return
    setDiscordSettingsOpen(false)
    setDiscordWebhookUrl('')
    setDiscordFieldError('')
    setDiscordActionError('')
    setDiscordSuccess('')
  }

  async function handleSaveDiscordWebhook(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (discordAction) return

    const url = discordWebhookUrl.trim()
    if (!isValidDiscordWebhookUrl(url)) {
      setDiscordFieldError(
        'Zadajte HTTPS URL vo formáte https://discord.com/api/webhooks/... alebo https://discordapp.com/api/webhooks/....',
      )
      setDiscordActionError('')
      setDiscordSuccess('')
      return
    }

    setDiscordAction('save')
    setDiscordFieldError('')
    setDiscordActionError('')
    setDiscordSuccess('')
    try {
      const result = await updateProjectWebhook(projectId, url)
      setHasDiscordWebhook(result.hasDiscordWebhook)
      setDiscordWebhookUrl('')
      setDiscordSuccess('Discord webhook bol uložený.')
    } catch (saveError: unknown) {
      if (saveError instanceof WorkspaceRequestError && saveError.status === 400) {
        setDiscordFieldError(
          'Zadajte platnú HTTPS Discord webhook URL na discord.com alebo discordapp.com.',
        )
      } else {
        setDiscordActionError(getDiscordRequestError(saveError, 'save'))
      }
    } finally {
      setDiscordAction(null)
    }
  }

  async function handleDeleteDiscordWebhook() {
    if (
      discordAction ||
      !hasDiscordWebhook ||
      !window.confirm('Naozaj chcete odstrániť Discord webhook tohto projektu?')
    ) {
      return
    }

    setDiscordAction('delete')
    setDiscordFieldError('')
    setDiscordActionError('')
    setDiscordSuccess('')
    try {
      const result = await updateProjectWebhook(projectId, null)
      setHasDiscordWebhook(result.hasDiscordWebhook)
      setDiscordWebhookUrl('')
      setDiscordSuccess('Discord webhook bol odstránený.')
    } catch (deleteError: unknown) {
      setDiscordActionError(getDiscordRequestError(deleteError, 'delete'))
    } finally {
      setDiscordAction(null)
    }
  }

  async function handleTestDiscordWebhook() {
    if (discordAction || !hasDiscordWebhook) return

    setDiscordAction('test')
    setDiscordFieldError('')
    setDiscordActionError('')
    setDiscordSuccess('')
    try {
      await testProjectWebhook(projectId)
      setDiscordSuccess('Testovacia správa bola odoslaná do Discordu.')
    } catch (testError: unknown) {
      setDiscordActionError(getDiscordRequestError(testError, 'test'))
    } finally {
      setDiscordAction(null)
    }
  }

  return (
    <>
      <header className="board__header">
        <div className="board__toolbar">
          <div className="board__navigation">
            <ProjectsBackLink teamId={teamContext} />
            <ProjectMembers
              project={project}
              userId={userId}
              members={members}
              onChange={handleMembersChange}
            />
          </div>
          {canDeleteProject && (
            <OverflowMenu label="Ďalšie možnosti projektu">
              <button
                className="app-overflow-menu__item"
                type="button"
                onClick={openDiscordSettings}
              >
                Discord integrácia
              </button>
              <button
                className="app-overflow-menu__item app-overflow-menu__item--danger app-overflow-menu__item--delete-project"
                type="button"
                onClick={() => {
                  setDeleteProjectError('')
                  setDeleteProjectOpen(true)
                }}
              >
                Odstrániť projekt
              </button>
            </OverflowMenu>
          )}
        </div>
        <div className="board__identity">
          <h1>{project.name}</h1>
          {project.team && <p className="board__team-context">Tím: {project.team.name}</p>}
        </div>
      </header>

      {discordSettingsOpen && canDeleteProject && (
        <Modal
          labelId="project-discord-title"
          busy={discordAction !== null}
          onClose={closeDiscordSettings}
        >
          <h2 id="project-discord-title" className="app-card__title">
            Discord integrácia
          </h2>
          <p>
            {hasDiscordWebhook
              ? 'Webhook je nastavený. Jeho URL sa z bezpečnostných dôvodov nezobrazuje.'
              : 'Webhook nie je nastavený.'}
          </p>
          <form
            className="app-form"
            noValidate
            onSubmit={(event) => void handleSaveDiscordWebhook(event)}
          >
            <label htmlFor="project-discord-webhook">
              {hasDiscordWebhook
                ? 'Nová webhook URL (nahradí aktuálnu)'
                : 'Webhook URL'}
            </label>
            <input
              id="project-discord-webhook"
              type="url"
              inputMode="url"
              value={discordWebhookUrl}
              onChange={(event) => {
                setDiscordWebhookUrl(event.target.value)
                setDiscordFieldError('')
              }}
              aria-invalid={Boolean(discordFieldError)}
              aria-describedby={discordFieldError ? 'project-discord-webhook-error' : undefined}
              disabled={discordAction !== null}
            />
            {discordFieldError && (
              <p
                id="project-discord-webhook-error"
                className="app-page__error"
                role="alert"
              >
                {discordFieldError}
              </p>
            )}
            <div className="app-card__actions">
              <button
                className="app-button"
                type="submit"
                disabled={discordAction !== null}
              >
                {discordAction === 'save' ? 'Ukladám…' : 'Uložiť'}
              </button>
              <button
                className="app-button app-button--secondary"
                type="button"
                disabled={discordAction !== null || !hasDiscordWebhook}
                onClick={() => void handleTestDiscordWebhook()}
              >
                {discordAction === 'test' ? 'Odosielam…' : 'Poslať testovaciu správu'}
              </button>
              <button
                className="app-button app-button--danger"
                type="button"
                disabled={discordAction !== null || !hasDiscordWebhook}
                onClick={() => void handleDeleteDiscordWebhook()}
              >
                {discordAction === 'delete' ? 'Odstraňujem…' : 'Odstrániť'}
              </button>
              <button
                className="app-button app-button--secondary"
                type="button"
                disabled={discordAction !== null}
                onClick={closeDiscordSettings}
              >
                Zavrieť
              </button>
            </div>
          </form>
          {discordActionError && (
            <p className="app-page__error" role="alert">
              {discordActionError}
            </p>
          )}
          {discordSuccess && (
            <p className="app-page__success" role="status">
              {discordSuccess}
            </p>
          )}
        </Modal>
      )}

      {project.team && teamState.status === 'error' && (
        <WorkspaceLoad message={teamState.message} onRetry={reloadTeam} />
      )}

      {success && (
        <p className="app-page__success" role="status">
          {success}
        </p>
      )}

      {loadState === 'loading' && (
        <p className="board__status" role="status">
          Načítavam nástenku…
        </p>
      )}

      {error && !selectedTask && (
        <div className="board__error" role="alert">
          <span>{error}</span>
          <button
            className="app-button app-button--secondary"
            type="button"
            disabled={pendingTaskIds.size > 0 || deletingTaskId !== null}
            onClick={() => {
              setSelectedTaskId(null)
              setLoadState('loading')
              setError('')
              setReloadKey((key) => key + 1)
            }}
          >
            {loadState === 'error' ? 'Skúsiť znova' : 'Obnoviť úlohy'}
          </button>
        </div>
      )}

      {createStatus && (
        <Modal
          labelId="task-create-form-title"
          busy={isCreating}
          onClose={() => setCreateStatus(null)}
        >
          <TaskCreateForm
            members={users}
            disabled={isCreating}
            onSubmit={handleCreateTask}
            onCancel={() => setCreateStatus(null)}
          />
        </Modal>
      )}

      {loadState === 'ready' && (
        <DndContext
          sensors={sensors}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => {
            setActiveId(null)
            suppressClickAfterDrag.current = false
          }}
        >
          <div
            className="board__columns"
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              const card = (event.target as HTMLElement).closest<HTMLElement>('[data-task-id]')
              if (card) {
                event.preventDefault()
                openTaskDetail(card)
              }
            }}
            onClick={(event) => {
              if (suppressClickAfterDrag.current) {
                suppressClickAfterDrag.current = false
                return
              }
              const card = (event.target as HTMLElement).closest<HTMLElement>('[data-task-id]')
              if (card) openTaskDetail(card)
            }}
          >
            {COLUMNS.map(({ status, label }) => (
              <BoardColumn
                key={status}
                status={status}
                label={label}
                tasks={boardTasks.filter((task) => task.status === status)}
                pendingTaskIds={pendingTaskIds}
                addButtonRef={status === COLUMNS[0].status ? addButton : undefined}
                onAddTask={() => setCreateStatus(status)}
              />
            ))}
          </div>

          {createPortal(
            <DragOverlay dropAnimation={null}>
              {activeTask && <TaskCard task={activeTask} isOverlay />}
            </DragOverlay>,
            document.body,
          )}
        </DndContext>
      )}

      <TaskDetailPanel
        task={selectedTask}
        members={users}
        allTasks={boardTasks}
        error={error}
        onClose={() => {
          setError('')
          setSelectedTaskId(null)
          const trigger = taskTrigger.current
          if (trigger?.isConnected) trigger.focus()
          else addButton.current?.focus()
        }}
        onDelete={() => void handleDeleteTask()}
        isDeleting={deletingTaskId !== null}
        isSaving={selectedTask ? pendingTaskIds.has(selectedTask.id) : false}
        onStatusChange={(status) => {
          if (selectedTask) void changeTaskStatus(selectedTask.id, status)
        }}
        onUpdateTask={(data) =>
          selectedTask ? handleUpdateTask(selectedTask.id, data) : Promise.resolve()
        }
        onAddDependency={(dependsOnId) =>
          selectedTask ? handleAddDependency(selectedTask.id, dependsOnId) : Promise.resolve()
        }
        onRemoveDependency={(dependsOnId) =>
          selectedTask ? handleRemoveDependency(selectedTask.id, dependsOnId) : Promise.resolve()
        }
        onSelectTask={(taskId) => {
          setError('')
          setSelectedTaskId(taskId)
        }}
      />

      {deleteProjectOpen && (
        <Modal
          labelId="delete-project-title"
          busy={isDeletingProject}
          onClose={() => setDeleteProjectOpen(false)}
        >
          <h2 id="delete-project-title" className="app-card__title">
            Odstrániť projekt „{project.name}“?
          </h2>
          <form onSubmit={(event) => void handleDeleteProject(event)}>
            <p>Spolu s projektom sa natrvalo odstránia všetky jeho úlohy a ich závislosti.</p>
            {deleteProjectError && (
              <p className="app-page__error" role="alert">
                {deleteProjectError}
              </p>
            )}
            <div className="app-card__actions">
              <button
                className="app-button app-button--secondary"
                type="button"
                onClick={() => setDeleteProjectOpen(false)}
                disabled={isDeletingProject}
              >
                Zrušiť
              </button>
              <button
                className="app-button app-button--danger"
                type="submit"
                disabled={isDeletingProject}
              >
                {isDeletingProject ? 'Odstraňujem…' : 'Odstrániť projekt'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
