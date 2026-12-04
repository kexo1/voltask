import { useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import WorkspaceLoad from '../components/WorkspaceLoad'
import { useWorkspaceData } from './useWorkspaceData'
import {
  acceptTeamInvitation,
  declineTeamInvitation,
  getMyTeamInvitations,
} from './workspaceApi'

export default function MyTeamInvitations({ onResolved }: { onResolved: () => void }) {
  const loadInvitations = useCallback(() => getMyTeamInvitations(), [])
  const { state, reload } = useWorkspaceData(loadInvitations)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  async function respond(invitationId: string, accept: boolean) {
    if (busyId) return
    setBusyId(invitationId)
    setError('')
    setSuccess('')
    try {
      if (accept) {
        await acceptTeamInvitation(invitationId)
        setSuccess('Pozvánka bola prijatá.')
        onResolved()
      } else {
        await declineTeamInvitation(invitationId)
        setSuccess('Pozvánka bola odmietnutá.')
      }
      reload()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Pozvánku sa nepodarilo spracovať.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className="team-invitations app-card" aria-labelledby="my-invitations-title">
      <h2 id="my-invitations-title" className="app-card__title">
        Moje pozvánky
      </h2>
      {state.status === 'loading' && <p role="status">Načítavam pozvánky…</p>}
      {state.status === 'error' && (
        <WorkspaceLoad message={state.message} onRetry={reload} />
      )}
      {state.status === 'ready' &&
        (state.data.length ? (
          <ul className="team-invitations__list">
            {state.data.map((invitation) => (
              <li className="team-invitations__item" key={invitation.id}>
                <div>
                  <p>
                    Pozvánka do tímu <strong>{invitation.team.name}</strong>
                  </p>
                  <p className="team-invitations__meta">
                    Pozval vás {invitation.invitedBy.displayName} ({invitation.invitedBy.email})
                  </p>
                  <Link to={`/projects?team=${encodeURIComponent(invitation.teamId)}`}>
                    Zobraziť tím
                  </Link>
                </div>
                <div className="app-card__actions">
                  <button
                    className="app-button"
                    type="button"
                    disabled={Boolean(busyId)}
                    onClick={() => void respond(invitation.id, true)}
                    aria-label={`Prijať pozvánku do tímu ${invitation.team.name}`}
                  >
                    {busyId === invitation.id ? 'Spracúvam…' : 'Prijať'}
                  </button>
                  <button
                    className="app-button app-button--secondary"
                    type="button"
                    disabled={Boolean(busyId)}
                    onClick={() => void respond(invitation.id, false)}
                    aria-label={`Odmietnuť pozvánku do tímu ${invitation.team.name}`}
                  >
                    Odmietnuť
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p>Nemáte žiadne čakajúce pozvánky do tímov.</p>
        ))}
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
    </section>
  )
}
