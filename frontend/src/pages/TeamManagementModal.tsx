import { useCallback, useState, type FormEvent } from 'react'
import trashIcon from '../assets/icons/trash.svg'
import AppIcon from '../components/AppIcon'
import Modal from '../components/Modal'
import TeamAvatar from '../components/TeamAvatar'
import WorkspaceLoad from '../components/WorkspaceLoad'
import { useWorkspaceData } from './useWorkspaceData'
import {
  cancelTeamInvitation,
  createTeamInvitation,
  getTeamInvitations,
  removeTeamMember,
  updateTeam,
  updateTeamMemberRole,
  type TeamDetail,
  type TeamRole,
} from './workspaceApi'

const roleLabels: Record<TeamRole, string> = {
  OWNER: 'Vlastník',
  ADMIN: 'Správca',
  MEMBER: 'Člen',
}

export default function TeamManagementModal({
  team,
  userId,
  onTeamUpdated,
  onClose,
}: {
  team: TeamDetail
  userId: string
  onTeamUpdated: (team: TeamDetail) => void
  onClose: () => void
}) {
  const [managedTeam, setManagedTeam] = useState(team)
  const [name, setName] = useState(team.name)
  const [email, setEmail] = useState('')
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const loadInvitations = useCallback(() => getTeamInvitations(team.id), [team.id])
  const { state: invitationsState, reload: reloadInvitations } =
    useWorkspaceData(loadInvitations)
  const busy = busyAction !== null

  function applyTeam(updated: TeamDetail) {
    setManagedTeam(updated)
    onTeamUpdated(updated)
  }

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !name.trim() || name.trim() === managedTeam.name) return
    setBusyAction('name')
    setError('')
    setSuccess('')
    try {
      const updated = await updateTeam(managedTeam.id, name.trim())
      applyTeam({ ...managedTeam, name: updated.name })
      setName(updated.name)
      setSuccess('Názov tímu bol upravený.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Názov tímu sa nepodarilo upraviť.')
    } finally {
      setBusyAction(null)
    }
  }

  async function changeRole(memberId: string, displayName: string, role: TeamRole) {
    if (
      busy ||
      !window.confirm(`Zmeniť rolu pre používateľa „${displayName}“ na „${roleLabels[role]}“?`)
    ) return
    setBusyAction(`role:${memberId}`)
    setError('')
    setSuccess('')
    try {
      const updated = await updateTeamMemberRole(managedTeam.id, memberId, role)
      applyTeam({
        ...managedTeam,
        members: managedTeam.members.map((member) =>
          member.user.id === memberId ? { ...member, role: updated.role } : member,
        ),
      })
      setSuccess('Rola člena bola upravená.')
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Rolu člena sa nepodarilo upraviť.')
    } finally {
      setBusyAction(null)
    }
  }

  async function deleteMember(memberId: string, displayName: string) {
    if (busy || !window.confirm(`Naozaj chcete odstrániť ${displayName} z tímu?`)) return
    setBusyAction(`member:${memberId}`)
    setError('')
    setSuccess('')
    try {
      await removeTeamMember(managedTeam.id, memberId)
      applyTeam({
        ...managedTeam,
        members: managedTeam.members.filter((member) => member.user.id !== memberId),
      })
      setSuccess(`${displayName} bol odstránený z tímu.`)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Člena sa nepodarilo odstrániť.')
    } finally {
      setBusyAction(null)
    }
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !email.trim()) return
    setBusyAction('invite')
    setError('')
    setSuccess('')
    try {
      await createTeamInvitation(managedTeam.id, email.trim())
      setEmail('')
      setSuccess('Pozvánka bola odoslaná.')
      reloadInvitations()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Pozvánku sa nepodarilo odoslať.')
    } finally {
      setBusyAction(null)
    }
  }

  async function cancelInvitation(invitationId: string, displayName: string) {
    if (
      busy ||
      !window.confirm(`Naozaj chcete zrušiť pozvánku pre ${displayName}?`)
    )
      return
    setBusyAction(`invitation:${invitationId}`)
    setError('')
    setSuccess('')
    try {
      await cancelTeamInvitation(managedTeam.id, invitationId)
      setSuccess(`Pozvánka pre ${displayName} bola zrušená.`)
      reloadInvitations()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Pozvánku sa nepodarilo zrušiť.')
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <Modal labelId="team-management-title" busy={busy} onClose={onClose}>
      <h2 id="team-management-title" className="app-card__title">
        Spravovať tím „{managedTeam.name}“
      </h2>

      <form className="app-form team-management__section" onSubmit={saveName}>
        <label htmlFor="managed-team-name">Názov tímu</label>
        <input
          id="managed-team-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={80}
          required
          disabled={busy}
        />
        <button
          className="app-button"
          type="submit"
          disabled={busy || !name.trim() || name.trim() === managedTeam.name}
        >
          Uložiť názov
        </button>
      </form>

      <section className="team-management__section" aria-labelledby="team-members-title">
        <h3 id="team-members-title" className="app-card__title">
          Členovia tímu
        </h3>
        <ul className="team-management__members">
          {managedTeam.members.map((member) => {
            const isCurrentUser = member.user.id === userId
            const isOwner = member.role === 'OWNER'
            return (
              <li className="team-management__member" key={member.user.id}>
                <div className="team-management__member-identity">
                  <TeamAvatar name={member.user.displayName} color={member.avatarColor} />
                  <span className="team-management__member-name">
                    {member.user.displayName}
                    {isCurrentUser && <small>Vy</small>}
                  </span>
                </div>
                {isOwner || isCurrentUser ? (
                  <span>{roleLabels[member.role]}</span>
                ) : (
                  <div className="team-management__role">
                    <select
                      aria-label={`Rola používateľa ${member.user.displayName}`}
                      value={member.role}
                      disabled={busy}
                      onChange={(event) =>
                        void changeRole(
                          member.user.id,
                          member.user.displayName,
                          event.target.value === 'ADMIN' ? 'ADMIN' : 'MEMBER',
                        )
                      }
                    >
                      <option value="ADMIN">Správca</option>
                      <option value="MEMBER">Člen</option>
                    </select>
                  </div>
                )}
                <button
                  className="app-button app-button--icon app-button--remove-member"
                  type="button"
                  disabled={busy || isCurrentUser || isOwner}
                  title={
                    isCurrentUser
                      ? 'Nemôžete sa odstrániť sami.'
                      : isOwner
                        ? 'Vlastníka tímu nie je možné odstrániť.'
                        : 'Odobrať člena'
                  }
                  aria-label={`Odobrať člena ${member.user.displayName}`}
                  onClick={() => void deleteMember(member.user.id, member.user.displayName)}
                >
                  <AppIcon src={trashIcon} />
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="team-management__section" aria-labelledby="invite-member-title">
        <h3 id="invite-member-title" className="app-card__title">
          Pozvať používateľa
        </h3>
        <form className="app-form" onSubmit={invite}>
          <label htmlFor="team-invite-email">E-mail používateľa</label>
          <input
            id="team-invite-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            maxLength={254}
            required
            disabled={busy}
          />
          <button className="app-button" type="submit" disabled={busy || !email.trim()}>
            {busyAction === 'invite' ? 'Odosielam…' : 'Odoslať pozvánku'}
          </button>
        </form>
      </section>

      <section className="team-management__section" aria-labelledby="pending-invitations-title">
        <h3 id="pending-invitations-title" className="app-card__title">
          Čakajúce pozvánky
        </h3>
        {invitationsState.status === 'loading' && <p role="status">Načítavam pozvánky…</p>}
        {invitationsState.status === 'error' && (
          <WorkspaceLoad message={invitationsState.message} onRetry={reloadInvitations} />
        )}
        {invitationsState.status === 'ready' &&
          (invitationsState.data.length ? (
            <ul className="team-invitations__list">
              {invitationsState.data.map((invitation) => (
                <li className="team-invitations__item" key={invitation.id}>
                  <div className="team-management__member-identity">
                    <TeamAvatar name={invitation.invitedUser.displayName} />
                    <span>
                      {invitation.invitedUser.displayName} ({invitation.invitedUser.email})
                    </span>
                  </div>
                  <button
                    className="app-button app-button--secondary"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void cancelInvitation(
                        invitation.id,
                        invitation.invitedUser.displayName,
                      )
                    }
                  >
                    {busyAction === `invitation:${invitation.id}` ? 'Ruším…' : 'Zrušiť pozvánku'}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>Tím nemá žiadne čakajúce pozvánky.</p>
          ))}
      </section>

      {error && (
        <p className="app-page__error" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="app-page__success" role="status">
          {success}
        </p>
      )}
      <div className="app-card__actions">
        <button
          className="app-button app-button--secondary"
          type="button"
          onClick={onClose}
          disabled={busy}
        >
          Zavrieť
        </button>
      </div>
    </Modal>
  )
}
