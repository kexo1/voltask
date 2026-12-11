import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import plusIcon from '../assets/icons/plus.svg'
import AppIcon from '../components/AppIcon'
import Modal from '../components/Modal'
import OverflowMenu from '../components/OverflowMenu'
import TeamAvatar from '../components/TeamAvatar'
import WorkspaceLoad from '../components/WorkspaceLoad'
import MyTeamInvitations from './MyTeamInvitations'
import TeamAvatarColorModal from './TeamAvatarColorModal'
import TeamManagementModal from './TeamManagementModal'
import { useWorkspaceData } from './useWorkspaceData'
import {
  canManageTeam,
  getTeam,
  getTeams,
  leaveTeam,
  requestWorkspace,
  teamProjectsPath,
  type Team,
  type TeamDetail,
} from './workspaceApi'

async function loadTeams() {
  const teams = await getTeams()
  return Promise.all(teams.map((team) => getTeam(team.id)))
}

export default function TeamsPage({ userId }: { userId: string }) {
  const { state, setState, reload } = useWorkspaceData(loadTeams)
  const [action, setAction] = useState<{ type: 'create' } | { type: 'delete' | 'leave'; team: Team } | null>(
    null,
  )
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [busy, setBusy] = useState(false)
  const [managedTeam, setManagedTeam] = useState<TeamDetail | null>(null)
  const [avatarTeamId, setAvatarTeamId] = useState<string | null>(null)
  const avatarTeam = state.status === 'ready' ? state.data.find(({ id }) => id === avatarTeamId) : undefined
  const avatarMember = avatarTeam?.members.find(({ user }) => user.id === userId)
  const isLeaving = action?.type === 'leave'
  const submitLabel = isLeaving ? 'Opustiť tím' : action?.type === 'delete' ? 'Odstrániť tím' : 'Vytvoriť tím'
  const pendingLabel = isLeaving ? 'Opúšťam…' : action?.type === 'delete' ? 'Odstraňujem…' : 'Vytváram…'

  function open(next: NonNullable<typeof action>) {
    setName('')
    setError('')
    setSuccess('')
    setAction(next)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!action || busy) return
    if (action.type === 'create' && !name.trim()) {
      setError('Zadajte názov tímu.')
      return
    }

    setBusy(true)
    setError('')
    try {
      if (action.type === 'create') {
        const team = await requestWorkspace<Team>('/teams', {
          method: 'POST',
          body: JSON.stringify({ name: name.trim() }),
        })
        setSuccess(`Tím „${team.name}“ bol vytvorený.`)
      } else if (action.type === 'leave') {
        await leaveTeam(action.team.id)
        setSuccess(`Opustili ste tím „${action.team.name}“.`)
      } else {
        await requestWorkspace(`/teams/${encodeURIComponent(action.team.id)}`, { method: 'DELETE' })
        setSuccess(`Tím „${action.team.name}“ bol odstránený.`)
      }
      setAction(null)
      reload()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Zmenu tímu sa nepodarilo uložiť.')
    } finally {
      setBusy(false)
    }
  }

  function updateManagedTeam(team: TeamDetail) {
    setManagedTeam(team)
    updateTeamList(team)
  }

  function updateTeamList(team: TeamDetail) {
    setState((current) =>
      current.status === 'ready'
        ? { ...current, data: current.data.map((item) => (item.id === team.id ? team : item)) }
        : current,
    )
  }

  return (
    <section className="app-page">
      <div className="app-page__heading">
        <h1>Tímy</h1>
        <button
          className="app-button"
          type="button"
          onClick={() => open({ type: 'create' })}
        >
          <AppIcon src={plusIcon} />
          Vytvoriť tím
        </button>
      </div>
      {success && (
        <p className="app-page__success" role="status">
          {success}
        </p>
      )}
      <MyTeamInvitations onResolved={reload} />
      {state.status === 'loading' && <WorkspaceLoad onRetry={reload} />}
      {state.status === 'error' && <WorkspaceLoad message={state.message} onRetry={reload} />}
      {state.status === 'ready' &&
        (state.data.length ? (
          <ul className="app-page__team-list">
            {state.data.map((team) => {
              const role = team.members.find(({ user }) => user.id === userId)?.role
              return (
                <li key={team.id} className="app-page__team-item">
                  <Link
                    className="app-page__team-link"
                    to={teamProjectsPath(team.id)}
                  >
                    <span className="app-page__team-title">{team.name}</span>
                    <span className="app-page__team-summary">
                      <span className="app-page__team-members" aria-label={`${team.members.length} členov`}>
                        {team.members.slice(0, 4).map(({ user, avatarColor }) => (
                          <TeamAvatar key={user.id} name={user.displayName} color={avatarColor} />
                        ))}
                      </span>
                      <span>{team.members.length} členov</span>
                      <span>{team.projects.length} projektov</span>
                    </span>
                  </Link>
                  <OverflowMenu label={`Možnosti tímu ${team.name}`}>
                    <button
                      className="app-overflow-menu__item"
                      type="button"
                      onClick={() => setAvatarTeamId(team.id)}
                    >
                      Farba môjho avatara
                    </button>
                    {role && canManageTeam(role) && (
                      <button
                        className="app-overflow-menu__item"
                        type="button"
                        onClick={() => setManagedTeam(team)}
                      >
                        Spravovať tím
                      </button>
                    )}
                    {(role === 'MEMBER' || role === 'ADMIN') && (
                      <button
                        className="app-overflow-menu__item app-overflow-menu__item--danger"
                        type="button"
                        onClick={() => open({ type: 'leave', team })}
                      >
                        Opustiť tím
                      </button>
                    )}
                    {role === 'OWNER' && (
                      <button
                        className="app-overflow-menu__item app-overflow-menu__item--danger"
                        type="button"
                        onClick={() => open({ type: 'delete', team })}
                      >
                        Odstrániť tím
                      </button>
                    )}
                  </OverflowMenu>
                </li>
              )
            })}
          </ul>
        ) : (
          <p>Zatiaľ nie ste členom žiadneho tímu.</p>
        ))}
      {action && (
        <Modal labelId="team-action-title" busy={busy} onClose={() => setAction(null)}>
          <h2 id="team-action-title" className="app-card__title">
            {action.type === 'create' ? submitLabel : `${submitLabel} „${action.team.name}“?`}
          </h2>
          <form className="app-form" onSubmit={submit}>
            {action.type === 'create' ? (
              <>
                <label htmlFor="team-name">Názov tímu</label>
                <input
                  id="team-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                  required
                  disabled={busy}
                />
              </>
            ) : isLeaving ? (
              <p>Po odchode stratíte prístup k projektom tohto tímu a zrušia sa vaše priradenia k úlohám v nich.</p>
            ) : (
              <p>Spolu s tímom sa natrvalo odstránia všetky jeho projekty a úlohy.</p>
            )}
            {error && (
              <p className="app-page__error" role="alert">
                {error}
              </p>
            )}
            <div className="app-card__actions">
              <button
                className="app-button app-button--secondary"
                type="button"
                onClick={() => setAction(null)}
                disabled={busy}
              >
                Zrušiť
              </button>
              <button
                className={action.type === 'create' ? 'app-button' : 'app-button app-button--danger'}
                type="submit"
                disabled={busy}
              >
                {action.type === 'create' && <AppIcon src={plusIcon} />}
                {busy ? pendingLabel : submitLabel}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {avatarTeam && avatarMember && (
        <TeamAvatarColorModal
          teamId={avatarTeam.id}
          displayName={avatarMember.user.displayName}
          initialColor={avatarMember.avatarColor ?? null}
          onSave={(color) => {
            updateTeamList({
              ...avatarTeam,
              members: avatarTeam.members.map((member) =>
                member.user.id === userId ? { ...member, avatarColor: color } : member,
              ),
            })
            setAvatarTeamId(null)
          }}
          onClose={() => setAvatarTeamId(null)}
        />
      )}
      {managedTeam && (
        <TeamManagementModal
          team={managedTeam}
          userId={userId}
          onTeamUpdated={updateManagedTeam}
          onClose={() => setManagedTeam(null)}
        />
      )}
    </section>
  )
}
