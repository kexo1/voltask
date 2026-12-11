import { useState, type FormEvent } from 'react'
import Modal from '../components/Modal'
import TeamAvatar from '../components/TeamAvatar'
import { updateMyTeamAvatarColor } from './workspaceApi'

export default function TeamAvatarColorModal({
  teamId,
  displayName,
  initialColor,
  onSave,
  onClose,
}: {
  teamId: string
  displayName: string
  initialColor: string | null
  onSave: (color: string | null) => void
  onClose: () => void
}) {
  const [color, setColor] = useState(initialColor)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || color === initialColor) return

    setBusy(true)
    setError('')
    try {
      const result = await updateMyTeamAvatarColor(teamId, color)
      onSave(result.avatarColor)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Farbu avatara sa nepodarilo uložiť.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal labelId="team-avatar-color-title" busy={busy} onClose={onClose}>
      <h2 id="team-avatar-color-title" className="app-card__title">Farba môjho avatara</h2>
      <form className="app-form" onSubmit={save}>
        <label htmlFor="my-team-avatar-color">Farba avatara v tíme</label>
        <div className="team-management__avatar-picker">
          <TeamAvatar name={displayName} color={color} />
          <input
            id="my-team-avatar-color"
            type="color"
            value={color ?? '#1d4ed8'}
            disabled={busy}
            onChange={(event) => setColor(event.target.value)}
          />
          <button
            className="app-button app-button--secondary"
            type="button"
            disabled={busy || color === null}
            onClick={() => setColor(null)}
          >
            Predvolená
          </button>
        </div>
        {error && <p className="app-page__error" role="alert">{error}</p>}
        <div className="app-card__actions">
          <button className="app-button app-button--secondary" type="button" disabled={busy} onClick={onClose}>
            Zrušiť
          </button>
          <button className="app-button" type="submit" disabled={busy || color === initialColor}>
            {busy ? 'Ukladám…' : 'Uložiť'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
