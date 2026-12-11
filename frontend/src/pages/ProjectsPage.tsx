import { useCallback, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import plusIcon from '../assets/icons/plus.svg'
import AppIcon from '../components/AppIcon'
import Modal from '../components/Modal'
import ProjectList from '../components/ProjectList'
import ProjectsBackLink from '../components/ProjectsBackLink'
import WorkspaceLoad from '../components/WorkspaceLoad'
import { loadProjectsAndTasks, type ProjectTaskProgress } from './projectTaskData'
import { useWorkspaceData } from './useWorkspaceData'
import {
  canManageTeam,
  getManagedTeams,
  getTeam,
  projectBoardPath,
  requestWorkspace,
  type Project,
} from './workspaceApi'

function CreateProject({
  userId,
  personal = false,
  contextTeamId,
  onClose,
  onCreated,
}: {
  userId: string
  personal?: boolean
  contextTeamId?: string
  onClose: () => void
  onCreated: (project: Project) => void
}) {
  const loadTeams = useCallback(
    () => (personal || contextTeamId ? Promise.resolve([]) : getManagedTeams(userId)),
    [contextTeamId, personal, userId],
  )
  const { state, reload } = useWorkspaceData(loadTeams)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [teamId, setTeamId] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (!name.trim()) {
      setError('Zadajte názov projektu.')
      return
    }

    setBusy(true)
    setError('')
    try {
      const project = await requestWorkspace<Project>('/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          teamId: contextTeamId || teamId || undefined,
        }),
      })
      onCreated(project)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Projekt sa nepodarilo vytvoriť.')
    } finally {
      setBusy(false)
    }
  }

  const content = (
    <>
      <h2 id="create-project-title" className="app-card__title">
        {personal ? 'Vytvoriť osobný projekt' : 'Vytvoriť projekt'}
      </h2>
      <form className="app-form" onSubmit={submit}>
        <label htmlFor="project-name">Názov projektu</label>
        <input
          id="project-name"
          autoFocus={Boolean(contextTeamId)}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={100}
          disabled={busy}
        />
        <label htmlFor="project-description">Opis (voliteľný)</label>
        <textarea
          id="project-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={5000}
          rows={4}
          disabled={busy}
        />
        {!personal && !contextTeamId && (
          <>
            <label htmlFor="project-team">Tím (voliteľný)</label>
            <select
              id="project-team"
              value={teamId}
              onChange={(e) => setTeamId(e.target.value)}
              disabled={busy || state.status !== 'ready'}
            >
              <option value="" aria-label="Žiadny tím"></option>
              {state.status === 'ready' &&
                state.data.map((team) => (
                  <option value={team.id} key={team.id}>
                    {team.name}
                  </option>
                ))}
            </select>
            {state.status === 'loading' && <p role="status">Načítavam tímy…</p>}
            {state.status === 'error' && <WorkspaceLoad message={state.message} onRetry={reload} />}
            {state.status === 'ready' && !state.data.length && (
              <p>Tímový projekt môže vytvoriť vlastník alebo správca tímu.</p>
            )}
          </>
        )}
        {error && (
          <p className="app-page__error" role="alert">
            {error}
          </p>
        )}
        <div className="app-card__actions">
          <button className="app-button" type="submit" disabled={busy}>
            {!busy && <AppIcon src={plusIcon} />}
            {busy ? 'Vytváram…' : 'Vytvoriť projekt'}
          </button>
          <button
            className="app-button app-button--secondary"
            type="button"
            onClick={onClose}
            disabled={busy}
          >
            Zrušiť
          </button>
        </div>
      </form>
    </>
  )

  return contextTeamId ? (
    <section className="app-card" aria-labelledby="create-project-title">
      {content}
    </section>
  ) : (
    <Modal labelId="create-project-title" busy={busy} onClose={onClose}>
      {content}
    </Modal>
  )
}

export default function ProjectsPage({ userId }: { userId: string }) {
  const [search] = useSearchParams()
  const teamId = search.get('team') || undefined
  return <ProjectsView key={teamId ?? ''} userId={userId} teamId={teamId} />
}

function ProjectsView({ userId, teamId }: { userId: string; teamId?: string }) {
  const [search, setSearch] = useSearchParams()
  const loadTeams = useCallback(
    async () => (teamId ? getTeam(teamId) : null),
    [teamId],
  )
  const { state, setState, reload } = useWorkspaceData(loadProjectsAndTasks)
  const { state: teamState, reload: reloadTeam } = useWorkspaceData(loadTeams)
  const [inlineOpen, setInlineOpen] = useState(false)
  const focusCreateTrigger = useRef(false)
  const [created, setCreated] = useState<Project | null>(null)
  const create = teamId ? null : search.get('create')
  const team = teamState.status === 'ready' ? teamState.data : null
  const managesTeam = team?.members.some(({ role, user }) => canManageTeam(role) && user.id === userId)

  function closeCreate() {
    setSearch(
      (previous) => {
        const next = new URLSearchParams(previous)
        next.delete('create')
        return next
      },
      { replace: true },
    )
  }

  function closeInlineCreate() {
    focusCreateTrigger.current = true
    setInlineOpen(false)
  }

  return (
    <section className="app-page">
      {teamId && (
        <div>
          <ProjectsBackLink toTeams />
        </div>
      )}
      <div className="app-page__heading">
        <h1>{team?.name ?? (teamId ? 'Tímové projekty' : 'Projekty')}</h1>
        {!teamId && (
          <button
            className="app-button"
            type="button"
            onClick={() => {
              setCreated(null)
              setSearch((previous) => {
                const next = new URLSearchParams(previous)
                next.set('create', 'project')
                return next
              })
            }}
          >
            <AppIcon src={plusIcon} />
            Vytvoriť projekt
          </button>
        )}
      </div>
      {teamId && managesTeam && !inlineOpen && (
        <div>
          <button
            className="app-button"
            type="button"
            disabled={state.status !== 'ready'}
            ref={(button) => {
              if (button && focusCreateTrigger.current) {
                button.focus()
                focusCreateTrigger.current = false
              }
            }}
            onClick={() => {
              setCreated(null)
              setInlineOpen(true)
            }}
          >
            <AppIcon src={plusIcon} />
            Nový projekt
          </button>
        </div>
      )}
      {created && (
        <div className="app-page__success app-page__success--with-action">
          <span role="status">Projekt „{created.name}“ bol vytvorený.</span>
          <Link className="app-button app-button--secondary" to={projectBoardPath(created.id, teamId)}>
            Otvoriť nástenku
          </Link>
        </div>
      )}
      {state.status === 'loading' && <WorkspaceLoad onRetry={reload} />}
      {state.status === 'error' && <WorkspaceLoad message={state.message} onRetry={reload} />}
      {teamId && teamState.status !== 'ready' && (
        <WorkspaceLoad
          message={teamState.status === 'error' ? teamState.message : undefined}
          onRetry={reloadTeam}
        />
      )}
      {teamId && inlineOpen && (
        <CreateProject
          userId={userId}
          contextTeamId={teamId}
          onClose={closeInlineCreate}
          onCreated={(project) => {
            setState((current) =>
              current.status === 'ready'
                ? {
                    status: 'ready',
                    data: {
                      ...current.data,
                      projects: [project, ...current.data.projects],
                      taskProgress: {
                        ...current.data.taskProgress,
                        [project.id]: { completed: 0, total: 0 },
                      },
                    },
                  }
                : current,
            )
            setCreated(project)
            closeInlineCreate()
          }}
        />
      )}
      {state.status === 'ready' && (!teamId || team) && (
        <>
          {!teamId && (
            <ProjectSection
              title="Osobné projekty"
              projects={state.data.projects.filter((project) => !project.team)}
              taskProgress={state.data.taskProgress}
              emptyMessage="Zatiaľ nemáte žiadne osobné projekty."
            />
          )}
          <ProjectSection
            title="Tímové projekty"
            projects={state.data.projects.filter((project) =>
              teamId ? project.team?.id === teamId : Boolean(project.team),
            )}
            taskProgress={state.data.taskProgress}
            teamId={teamId}
            emptyMessage={
              teamId
                ? 'V tomto tíme zatiaľ nemáte dostupné projekty.'
                : 'Zatiaľ nemáte žiadne tímové projekty.'
            }
          />
        </>
      )}
      {create && (
        <CreateProject
          key={create}
          userId={userId}
          personal={create === 'personal'}
          onClose={closeCreate}
          onCreated={(project) => {
            setCreated(project)
            closeCreate()
            reload()
          }}
        />
      )}
    </section>
  )
}

function ProjectSection({
  title,
  projects,
  taskProgress,
  teamId,
  emptyMessage,
}: {
  title: string
  projects: Project[]
  taskProgress: Record<string, ProjectTaskProgress>
  teamId?: string
  emptyMessage: string
}) {
  return (
    <section className="project-section">
      <h2 className="app-card__title">{title}</h2>
      {projects.length > 0 ? (
        <ProjectList projects={projects} taskProgress={taskProgress} teamId={teamId} />
      ) : (
        <p>{emptyMessage}</p>
      )}
    </section>
  )
}
